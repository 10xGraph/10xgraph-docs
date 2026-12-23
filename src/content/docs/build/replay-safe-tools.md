---
title: Replay-safe tools
seoTitle: "Idempotent tool calls: crash-safe AI agents"
description: "Make agent tool calls idempotent: a resumed 10xGraph run skips tool calls that already finished, so a crash does not charge a card or send an email twice."
section: "Build"
group: "Reliability"
order: 410
updated: "2026-12-23"
faq:
  - q: Does 10xGraph guarantee a tool runs exactly once?
    a: No. It guarantees that a tool call recorded in the checkpointer's ledger is not executed again. A crash in the short window after a tool finishes but before its record is written can still run it again, and a tool that crashes or times out before returning is not recorded. Pass your own idempotency key to the external service for those cases.
  - q: Which checkpointers support replay-safe tools?
    a: PgCheckpointer stores the ledger durably in PostgreSQL. SqliteCheckpointer stores it in the database file. InMemoryCheckpointer keeps it in process memory, so it only protects replays inside the same process.
  - q: Do I need to change my tool code to make it replay-safe?
    a: No. The check happens around the tool call, not inside it. Write the tool as a normal function. Add an idempotency key to calls to payment or email providers as a second layer of protection.
  - q: What happens when a replayed tool call is skipped?
    a: 10xGraph returns the result that was recorded when the tool first ran, so the model still sees a normal tool result and the run continues from where it was interrupted.
  - q: If the process crashes after the charge, will the customer be charged again?
    a: Not when the call was recorded. The charge result is written to the checkpointer ledger as soon as the tool returns, and a resumed run reuses it. A crash in the short window between the provider acting and that write can still run the tool again, which is why the tool also sends an idempotency key to the payment provider.
  - q: Why is interrupt() the first line of the tool and the charge the last?
    a: On resume the tool runs again from the top, so any code before interrupt() runs twice. Everything with a side effect goes after it.
  - q: "Why did my AI agent send the email twice?"
    a: "Usually the run resumed after a crash and the email tool ran again. A call recorded in the checkpointer's ledger is not re-run, but a call that never finished is closed with an error result on resume and the model may call the tool again. Send an idempotency key derived from stable inputs to the email provider to cover that case."
---

Replay-safe tools help keep tool calls idempotent when a run resumes after a crash. Each finished tool call is recorded in the checkpointer as soon as it returns, so replayed runs use the recorded result instead of calling the tool again.

This page covers the failure it prevents, how it works, its limits, how to enable and maintain the ledger, and a payment tool example that combines approval, the ledger and an idempotency key.

## On this page

- [What failure does it prevent?](#what-failure-does-it-prevent)
- [How does it work?](#how-does-it-work)
- [What does it not guarantee?](#what-does-it-not-guarantee)
- [How do I enable it?](#how-do-i-enable-it)
- [When is the ledger cleared?](#when-is-the-ledger-cleared)
- [Prune old ledger rows](#prune-old-ledger-rows)
- [Turn recording off](#turn-recording-off)
- [Example: a payment tool that cannot charge twice](#payment-tool)
- [Related protections: versioned writes and timeouts](#related-protections-versioned-writes-and-timeouts)
- [Related pages](#related-pages)

## What failure does it prevent?

Agents call tools with side effects: refunds, emails, tickets, database writes. Consider a support agent that calls `refund_order`.

1. The model asks for `refund_order("1042", 59.0)`.
2. The tool runs and the refund goes through.
3. The process is killed (an out-of-memory kill, a deploy, a node failure) before the node finishes.
4. The run resumes. The run loop saved the current node before it started, so it runs that node again from the top.
5. Without protection, `refund_order` runs again and the customer is refunded twice.

## How does it work?

The logic lives in `tenxgraph/core/graph/utils/tool_runtime.py` and `tool_runner.py`. Four steps ensure tools do not run twice:

1. **Node is persisted first.** The run loop records the current node before it runs and advances only after completion. A killed process re-runs the interrupted node on resume.
2. **Each call gets a stable identity.** The ledger key combines the assistant message id (persisted and replayed) with the `tool_call_id`. Message id alone is stable across replays; tool call ids like `call_1` reuse on every turn. Together, the key stays unique and stable across restarts.
3. **The ledger is checked before invoking.** If the checkpointer holds a recorded result for that key, 10xGraph returns it immediately without calling the tool.
4. **Result is recorded immediately.** The record is written as soon as the tool returns, before the node completes. A crash later in the same node cannot re-fire it. Parallel tool calls in one node are tracked individually, so finished siblings are skipped on replay. `invoke` and `stream` run the same tool runner, so both get this protection.

## What does it not guarantee?

This provides at-most-once protection for recorded calls, not a global exactly-once guarantee. Gaps exist:

- **A crash before the tool returns.** If the process dies while the tool is running, nothing is recorded. On resume, 10xGraph closes the unfinished call with an error result ("tool call did not finish: the run was interrupted") instead of running it again, so the model may call the tool a second time. The external side effect may have already happened.
- **The gap after return.** A short window exists between the tool returning and the record being written. A crash inside it can run the tool again.
- **A failed record write.** If the checkpointer cannot store the record, 10xGraph logs an error but continues. A replay may then execute the call a second time.
- **A failed ledger read.** If the ledger cannot be read, the tool runs again with a warning logged. 10xGraph treats an unreadable entry as "no record" because skipping a tool that never ran is worse.
- **Timeouts.** A tool exceeding its timeout is cancelled and raises an error with nothing recorded. If the provider already acted, the call may run again.
- **Missing ids.** Without a `tool_call_id` or message id, no ledger key can be built and the tool is not protected.

For these cases, always send an idempotency key to your payment or email provider. Derive it from stable inputs such as the order id, never from a random value generated inside the tool.

## How do I enable it?

Replay safety requires two things: a checkpointer that implements the ledger, and a `thread_id` on every call. `compile()` uses an `InMemoryCheckpointer` when you pass none, which protects replays inside one process only.

| Checkpointer | Ledger | Survives a process restart |
|---|---|---|
| `PgCheckpointer` | Yes, in a PostgreSQL `tool_executions` table | Yes |
| `SqliteCheckpointer` | Yes, in an `af_tool_executions` table | Yes |
| `InMemoryCheckpointer` | Yes, in process memory | No |

`PgCheckpointer` scopes ledger reads to the thread's owner, the same way it scopes messages: with `enforce_user_isolation=True` (the default), or when the API server passes an identity in `config["user"]` (the caller's reach then decides what matches), a caller that names another user's `thread_id` finds no recorded result, and recording one into that thread raises an error. With `enforce_user_isolation=False` the read skips the ownership join. Behind the API server, a run on another user's thread is already refused before the graph starts, so this check matters when you call the checkpointer from your own code. See [Multi-user isolation](/docs/serve/data/checkpointing#set-up).

For production, install the extra and compile the graph with `PgCheckpointer`:

```bash
pip install "10xgraph[pg_checkpoint]"
```

```python
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import PgCheckpointer

def lookup_order(order_id: str) -> dict:
    """Look up an order by id and return its status and total."""
    return {"order_id": order_id, "status": "delivered", "total": 59.0}

def refund_order(order_id: str, amount: float) -> str:
    """Refund an order. Moves money, so it must not run twice for one request."""
    # Also pass an idempotency key to your payment provider, derived from
    # stable inputs, to cover the cases listed above.
    return f"Refunded {amount:.2f} for order {order_id}"

checkpointer = PgCheckpointer(
    postgres_dsn="postgresql://user:password@db/tenxgraph",
    redis_url="redis://redis:6379/0",
)

app = ReactAgent(
    model="google/gemini-2.5-flash",
    provider="google",
    system_prompt=[{"role": "system", "content": "You are a support agent for an online shop."}],
    tools=[lookup_order, refund_order],
).compile(checkpointer=checkpointer)
```

The API server uses the checkpointer carried by the compiled graph. For setup details, see [Production checklist](/docs/serve/deploy/production-checklist). After a crash, call the same thread with the same `thread_id` and the run resumes from the saved node.

## When is the ledger cleared?

After a run finishes with status completed (the whole loop is done), the graph clears that run's ledger rows in the background through its `BackgroundTaskManager`, so the response is not delayed. Only rows keyed on the run's own tool-calling messages are deleted, so rows a newer run on the same thread records before the clear executes stay; rows of a message trimmed out of the state earlier also stay until pruned. `graph.aclose()` waits for a pending clear. A failed clear logs a warning, and leftover rows are harmless.

The ledger is not cleared after an interrupt, a stop, a client-tool pause, an error or a cancel. Those runs may resume, and a resume must still find the results of tools that already finished.

You can clear one thread yourself. The call is scoped to the thread's owner and tenant like the other checkpointer calls:

```python
await checkpointer.aclear_tool_results(config)  # config carries thread_id; every row goes
await checkpointer.aclear_tool_results(config, ["msg-1"])  # only rows of these message ids
```

## Prune old ledger rows

A run that stopped and was never resumed leaves its rows behind. 10xGraph never prunes for you. Schedule `aprune_tool_results` as maintenance work. It deletes rows older than `older_than` across all threads and returns the count:

```python
from datetime import timedelta

deleted = await checkpointer.aprune_tool_results(older_than=timedelta(days=7))
```

As a scheduled worker job (see [Background tasks](/docs/serve/jobs#worker)), run with `10xgraph worker` and `10xgraph scheduler`:

```python
from datetime import timedelta
from typing import Annotated

from injectq.integrations.taskiq import InjectTaskiq
from tenxgraph.storage.checkpointer import BaseCheckpointer
from tenxgraph_api.jobs import broker

@broker.task(schedule=[{"cron": "0 3 * * *"}])
async def prune_tool_results(
    checkpointer: Annotated[BaseCheckpointer, InjectTaskiq(BaseCheckpointer)],
) -> int:
    return await checkpointer.aprune_tool_results(older_than=timedelta(days=7))
```

With `row_level_security=True` on `PgCheckpointer`, Postgres hides rows unless the tenant values are set, so a prune with the normal role sees nothing. Run it with a database role that bypasses RLS (a maintenance role). The checkpointer logs a warning when RLS is on and the role cannot see past it.

## Turn recording off

By default every finished tool call is recorded. Turn it off when a tool is safe to run twice.

- `@tool(record_tool_result=False)` skips recording and lookup for that tool. Use it for read-only tools such as search, weather and lookups. The default is `True`.
- `record_tool_result=False` on `InMemoryCheckpointer`, `SqliteCheckpointer` or `PgCheckpointer` records nothing for the whole graph. The checkpointer setting wins over the tool's. `compile()` logs one INFO line when it is off.
- MCP tools, skills and client tools have no flag. They are recorded unless the checkpointer flag is off.

```python
from tenxgraph.utils import tool

@tool(record_tool_result=False)
def get_weather(city: str) -> str:
    """Read-only lookup, safe to run twice."""
    return "sunny"
```

With recording off, a tool can run twice after a crash or on resume.

<a id="payment-tool"></a>
## Example: a payment tool that cannot charge twice

A refund or a charge is the case where a duplicate costs real money. This example gives a support agent a `charge_card` tool with three layers: a human approves the amount before anything happens, the result of a finished call is stored in the checkpointer ledger, and the payment provider receives an idempotency key derived from the order.

**Needs:** `pip install "10xgraph[openai,pg_checkpoint]"` and `OPENAI_API_KEY` (or swap `provider`/`model` for Google or Anthropic and set `GEMINI_API_KEY` or `ANTHROPIC_API_KEY`). A PostgreSQL DSN and a Redis URL for `PgCheckpointer`. The `PaymentsClient` below is a mock you replace with your provider's SDK.

### The agent

```python title="graph/agent.py"
import os

from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import PgCheckpointer
from tenxgraph.utils import interrupt, tool


class PaymentsClient:
    """Placeholder. Replace with your provider's SDK."""

    def charge(self, amount_cents: int, *, idempotency_key: str) -> str:
        # A real provider returns the original result when it sees the same key again.
        return f"ch_{idempotency_key}"


payments = PaymentsClient()


@tool
def lookup_order(order_id: str) -> dict:
    """Look up an order by id. Returns its status and total in cents."""
    return {"order_id": order_id, "status": "awaiting_payment", "total_cents": 5900}


@tool
def charge_card(order_id: str, amount_cents: int) -> str:
    """Charge the customer's saved card for an order. A person must approve first."""
    # Nothing with a side effect may run before this line: on resume the tool starts again
    # from the top, and interrupt() then returns the answer instead of pausing.
    decision = interrupt(
        {"order_id": order_id, "amount_cents": amount_cents},
        message=f"Approve charging {amount_cents / 100:.2f} for order {order_id}?",
        reason="tool_approval",
        response_schema={
            "type": "object",
            "properties": {"approved": {"type": "boolean"}},
            "required": ["approved"],
        },
    )
    if not decision or not decision.get("approved"):
        return "Charge declined by approver."

    # Derived from stable inputs, never random: the same order always sends the same key.
    charge_id = payments.charge(amount_cents, idempotency_key=f"charge-{order_id}")
    return f"Charged {amount_cents} cents for order {order_id} ({charge_id})"


checkpointer = PgCheckpointer(
    postgres_dsn=os.environ["DATABASE_URL"],
    redis_url=os.environ["REDIS_URL"],
)

app = ReactAgent(
    model="gpt-4o-mini",
    provider="openai",
    system_prompt=[
        {
            "role": "system",
            "content": "You are a billing assistant. Look up the order, then charge the "
            "amount shown in the order total. Never charge a different amount.",
        }
    ],
    tools=[lookup_order, charge_card],
).compile(checkpointer=checkpointer)
```

Point `10xgraph.json` at it with `"agent": "graph.agent:app"`. The server uses the checkpointer carried by the compiled graph, so there is no `checkpointer` key to set.

### What the three layers do

1. **Approval.** `interrupt()` raises `GraphInterrupt`, which the graph catches. The run saves its state and ends with the pause reported. No charge has happened.
2. **The ledger.** Each tool call is keyed by the assistant message id plus the `tool_call_id`, both of which are stable after a reload from the checkpoint. Before calling a tool, the node asks the checkpointer for a recorded result under that key. After the tool returns, the node writes the result immediately (`ToolRunner._handle_single_tool` in `tenxgraph/core/graph/utils/tool_runner.py`). A paused call has no result yet, so it is not recorded.
3. **The idempotency key.** It covers the gaps the ledger cannot: a crash after the provider acted but before the record was written, or a record write that failed.

### What happens on a crash and on resume

- **Pause, then answer.** The run stops at `interrupt()`. Your frontend shows the request, and the person answers minutes or days later. The pause is stored in the checkpoint, so a server restart in between loses nothing. The tool then runs again from its first line, `interrupt()` returns the answer, and the charge happens once.
- **Crash after a sibling tool finished.** The execution loop saves the current node before it runs and advances only after it completes, so a killed process runs that node again on resume. Tool calls already in the ledger are returned from the record and not called again. This was checked in a run with two tool calls in one node: one needed approval, the other finished first; after the answer, the finished one ran once (its result came from the ledger) and the charge ran once.
- **Crash after the charge, before the node finished.** If the record was written, the resumed node reuses it. If the process died inside the window between the provider charging and the record write, the call is closed with an error result; if the model calls the tool again, the provider returns the first charge because the key is the same.
- **Crash while the tool was running.** Nothing is recorded, so the call is closed with an error result and the model may call the tool again. Same protection: the idempotency key.

Limits you should know: the ledger check runs on the invoke and the streaming tool path alike (`astream` and `/v1/graph/stream` use it too). A tool that exceeds `tool_timeout` is cancelled with nothing recorded. `InMemoryCheckpointer` supports the ledger but loses it on restart; `SqliteCheckpointer` and `PgCheckpointer` keep it in the database. Details in [What does it not guarantee?](#what-does-it-not-guarantee).

### Run it over the server

```bash
10xgraph dev --no-open
```

Call `POST /v1/graph/invoke` with `"response_granularity": "full"`. The first response has `state.execution_meta.status` set to `interrupted_before` and the open request under `state.execution_meta.interrupt_data.interrupt` (with its `id`, `message`, `value` and `response_schema`). Answer it by sending `resume` and `interrupt_id` on the same thread; the full request and error cases are in [Human approval over the API](/docs/build/human-approval#over-the-api).

### What this shows

- A person approves the exact amount before the side effect, and the approval is validated against a schema. See [Interrupts](/docs/build/human-approval).
- A finished tool call is not run again on replay. See [How does it work?](#how-does-it-work) and [Scaling and reliability](/docs/serve/platform/performance).
- The guarantee has stated limits, so the payment call also sends an idempotency key. See [What 10xGraph does not protect](/docs/serve/security#security-model).
- Use `PgCheckpointer` in production so the pause and the ledger survive a restart. See [Set up checkpointing](/docs/serve/data/checkpointing#set-up).

## Related protections: versioned writes and timeouts

Replay safety works alongside two other mechanisms that handle related failure modes.

- **Versioned state writes.** `PgCheckpointer` keeps a per-thread version counter and uses optimistic compare-and-swap for durability. This prevents concurrent runs on the same thread from overwriting each other's state. Redis cache writes are guarded by the same version, so a stale run cannot regress the cache. The ledger protects side effects; versioned writes protect state.
- **Timeouts.** `node_timeout` and `tool_timeout` have no default. Set them to stop hung calls from blocking workers forever. Configure per run: `config={"thread_id": "t1", "tool_timeout": 60}`. A value you set applies to both invoke and stream. `None` or `0` means no limit.

## Related pages

- [Durable execution](/docs/build/durable-execution), how replay-safe tools fit with checkpoints, interrupts and crash recovery.
- [Your agent charged the card twice](/blog/your-agent-charged-the-card-twice), the engineering write-up.
- [What is durable execution for AI agents?](/docs/glossary#durable-execution)
- [What is an idempotent tool call?](/docs/glossary#idempotent-tool-call)
- [Production checklist](/docs/serve/deploy/production-checklist)
- [Checkpointing and threads](/docs/serve/data/checkpointing)
