---
title: "Human approval and interrupts"
seoTitle: "Human-in-the-loop approval for AI agents"
description: "Human-in-the-loop for AI agents: pause a graph with interrupt() or interrupt_before, read the pending request, and resume the thread from Python or the API."
order: 220
section: "Build"
group: "Control flow"
updated: "2026-12-23"
faq:
  - q: "Does interrupt() need a checkpointer?"
    a: "Yes. The paused thread is saved by the checkpointer so it can be resumed later, even from another process. interrupt_before and interrupt_after need one too."
  - q: "How do I resume a paused run?"
    a: "Call invoke or ainvoke on the same thread_id with a dict holding a resume key. Add resume_interrupt_id with the pending interrupt's id so a stale or repeated answer cannot approve a later prompt."
  - q: "Why does my tool code run twice?"
    a: "On resume the interrupted tool or node runs again from the start, and interrupt() returns the resume value instead of pausing. Put side effects such as payments after the interrupt() call."
  - q: "What is the difference between interrupt() and interrupt_before?"
    a: "interrupt() pauses from inside code you write and carries a payload, message and optional response schema. interrupt_before pauses the graph before a named node runs, with no code change in that node."
  - q: What does interrupt_id protect against?
    a: A retried or stale request cannot answer a different prompt. If the thread is not paused at that interrupt, the server answers 409 before anything runs.
  - q: Can I send a new message to a paused thread?
    a: No. The server answers 409 and tells you to resume. A paused thread waits for an answer to one specific question.
  - q: "How do I make an agent wait for approval before running a tool?"
    a: "Call interrupt() as the first line of the tool, before any side effect, and compile with a checkpointer. The run pauses until you resume the same thread_id with the answer; the tool then runs again from the top and interrupt() returns that answer. To pause before a whole node instead, pass its name in interrupt_before."
---

Human-in-the-loop patterns pause a graph mid-execution to collect human input: an approval, a correction, a choice, or confirmation. 10xGraph provides two interrupt mechanisms: the `interrupt()` function for pauses inside your code, and `interrupt_before`/`interrupt_after` for pauses at fixed node boundaries.

This page explains how interrupts work, then shows how to add an approval step to a tool, how a frontend drives it over the HTTP API, and a runnable Python example.

## On this page

- [The interrupt() function](#the-interrupt-function-for-decisions-inside-code)
- [What interrupt() saves in the checkpoint](#what-interrupt-saves-in-the-checkpoint)
- [Resume: how it works](#resume-how-it-works)
- [Bind a resume to its interrupt](#bind-a-resume-to-its-interrupt)
- [Fixed-point interrupts](#fixed-point-interrupts-with-interrupt_before-and-interrupt_after)
- [The Interrupt and GraphInterrupt classes](#the-interrupt-and-graphinterrupt-classes)
- [When to use which mechanism](#when-to-use-interrupt-vs-interrupt_beforeafter-vs-callbacks)
- [Add human approval to a tool](#add-approval)
- [Example: human approval over the API](#over-the-api)
- [Example: approve a refund and review tool calls in Python](#example)
- [Limitations and gotchas](#limitations-and-gotchas)

## The interrupt() function for decisions inside code

Call `interrupt()` inside a node or tool whenever your code needs outside input. The graph pauses, reports the request, saves its state, and ends the run. You then resume the same thread with the answer, and `interrupt()` returns that value.

```python
from tenxgraph.utils import interrupt

# issue_refund is your own function that performs the refund.
async def refund_tool(amount: float) -> str:
    """A tool that asks for approval before issuing a refund."""
    decision = interrupt(
        value={"amount": amount},
        message=f"Approve a refund of ${amount}?",
        reason="tool_approval",
        response_schema={
            "type": "object",
            "properties": {"approved": {"type": "boolean"}}
        },
    )
    if not decision or not decision.get("approved"):
        return "Refund declined"
    return issue_refund(amount)
```

When this tool runs, the graph calls `interrupt()`, which raises `GraphInterrupt` internally. The graph catches it, saves the pending request, and returns control. Later, you resume with the answer:

```python
from tenxgraph import Message
from tenxgraph.utils import ResponseGranularity

# First run: pauses at interrupt()
config = {"thread_id": "refund-123"}
result = await graph.ainvoke(
    {"messages": [Message.text_message("Please refund my order")]},
    config=config,
    response_granularity=ResponseGranularity.FULL,  # include "state" in the result
)

# The thread is paused; inspect what it's waiting for
from tenxgraph.utils import pending_interrupt
request = pending_interrupt(result["state"])
print(request.message)  # "Approve a refund of $150?"
print(request.value)    # {"amount": 150}

# Resume with the answer
result = await graph.ainvoke(
    {"resume": {"approved": True}},
    config=config
)
# The refund_tool runs again; interrupt() now returns {"approved": True}
```

### Arguments and return value

`interrupt()` takes four optional parameters:

| Parameter | Type | Purpose |
|---|---|---|
| `value` | Any | Data for the person answering: what to approve, what to choose from, context they need. |
| `message` | str | Human-readable prompt shown by UI frameworks (CopilotKit and similar). |
| `reason` | str | Machine-readable pause reason, e.g. `"tool_approval"`, `"user_choice"`, `"input_required"` (default). |
| `response_schema` | dict | JSON Schema the resume value must match. Helps UIs build forms. The resume is checked against it (see below). |

The function returns the resume value on the next run (or `None` if the client cancelled).

### Control flow and side effects

The interrupted node or tool runs twice: once until `interrupt()`, and again from the top on resume. Keep side effects (database writes, API calls, payment processing) **after** the `interrupt()` call:

```python
async def refund_tool(amount: float) -> str:
    # This code runs twice
    audit_log(f"Refund requested for ${amount}")  # WRONG: runs twice
    
    decision = interrupt({"amount": amount}, message=f"Approve ${amount}?")
    
    # This code runs only after resume
    if decision and decision.get("approved"):
        issue_refund(amount)  # CORRECT: only after approval
    return "refund complete"
```

If you call `interrupt()` multiple times in one node or tool, they are answered in order. Each resume answers one call:

```python
async def complex_approval() -> str:
    step1 = interrupt({"step": 1}, message="Approve step 1?")
    # Run pauses. Resume with an answer.
    # The node re-runs from the top, step1 now has the answer.
    
    if step1:
        step2 = interrupt({"step": 2}, message="Approve step 2?")
        # Run pauses again. Resume with the next answer.
```

In a `ToolNode` running parallel tools, tool calls that already completed on the first run are not re-executed; their results come from the tool-result ledger during the second run.

## What interrupt() saves in the checkpoint

When `interrupt()` is called, the graph saves the pause as part of the thread's checkpoint:

- **`interrupted_node`**: The node that was running.
- **`interrupt_reason`**: Always `"interrupt"` (`INTERRUPT_REASON`). The `reason` you passed is inside `interrupt_data`.
- **`interrupt_data`**: A JSON-serialized `Interrupt` object with the id, message, value, reason, schema, and tool_call_id.
- **`status`**: Set to `ExecutionStatus.INTERRUPTED_BEFORE` (the node will re-run when resumed).

The pause is part of the saved state, so it survives a restart when the checkpointer is durable.

## Resume: how it works

Resuming is an `invoke()` or `stream()` call with a `resume` key in the input instead of `messages`, as in the first example on this page.

On resume, the graph:
1. Loads the checkpointed thread.
2. Re-enters the interrupted node with resume values stored in the node's scope.
3. Re-executes the node from the start.
4. When `interrupt()` is reached, it returns the resume value instead of pausing.
5. The node continues normally.

A client that cancels instead of answering sends `{"resume": null}`. The `interrupt()` call returns `None`, allowing code to detect the cancellation.

## Bind a resume to its interrupt

A plain `{"resume": value}` answers whatever prompt the thread is paused at. That is risky when a request is retried or a second tab sends a stale answer: it could answer the next prompt of a node that calls `interrupt()` twice, before anyone has seen it.

To prevent this, name the interrupt you are answering. Add the key `resume_interrupt_id` (the constant `RESUME_INTERRUPT_ID_KEY` in `tenxgraph.utils.interrupt`) with the `id` of the pending interrupt:

```python
request = pending_interrupt(result["state"])

result = await graph.ainvoke(
    {"resume": {"approved": True}, "resume_interrupt_id": request.id},
    config=config,
)
```

The key is optional. Without it, the resume answers the pending interrupt as before.

Four errors can reject a resume or the input meant for a paused thread. Nothing is recorded when one is raised, and all are also `ValueError`s, so existing handlers for a bad resume keep working. The API server answers 409 for `INTERRUPT_001`, `INTERRUPT_003` and `INTERRUPT_004`, and 422 for `INTERRUPT_002`.

| Exception | Code | Raised when |
|---|---|---|
| `InterruptMismatchError` | `INTERRUPT_001` | `resume_interrupt_id` is not the id of the pending interrupt. |
| `ResumeValidationError` | `INTERRUPT_002` | The resume value fails the interrupt's `response_schema`. |
| `NothingToResumeError` | `INTERRUPT_003` | A `resume` was sent to a thread that is not paused at an `interrupt()`. |
| `InterruptPendingError` | `INTERRUPT_004` | A plain new message was sent to a thread that is paused at an `interrupt()`. Resume it with a `resume` value. |

A resume of `None` (a cancel) is never checked against the schema. To let a user cancel, accept a cancel option in `response_schema` or send `{"resume": null}`.

### The schema subset

The check uses a small built-in validator, so no JSON Schema library is needed. It supports these keywords:

- `type`: a type name or a list of names (`string`, `boolean`, `integer`, `number`, `null`, `array`, `object`).
- `enum`
- `properties` and `required`
- `items`, as a single schema

Any other keyword (`oneOf`, `pattern`, `minimum` and so on) is ignored. A schema that uses only those keywords is checked only for the ones above.

## Fixed-point interrupts with interrupt_before and interrupt_after

Instead of pausing inside code, pause the graph at node boundaries using `compile()` parameters:

```python
graph = StateGraph(AgentState)
# ... add nodes and edges ...
compiled = graph.compile(
    interrupt_before=["approval_node", "user_input_node"],
    interrupt_after=["agent", "tool_node"],
)
```

With `interrupt_before=["approval_node"]`, the graph pauses **before** that node runs on any execution. With `interrupt_after=["tool_node"]`, it pauses **after** the node completes.

This differs from `interrupt()`: fixed-point interrupts trigger at the boundary regardless of code logic. Use them for workflows with fixed gates (e.g. always ask for approval before a specific node) or when integrating with external approval systems.

These pauses are not `interrupt()` pauses: `state.is_interrupted()` is true, but `pending_interrupt(state)` returns `None` and there is no resume value to send. To continue, invoke the same thread again with new input; sending `{"resume": ...}` raises a `ValueError`.

## The Interrupt and GraphInterrupt classes

The `Interrupt` class represents a pending pause:

```python
from tenxgraph.utils import Interrupt

request = pending_interrupt(state)
print(request.id)            # Unique pause id
print(request.node)          # Node that paused
print(request.message)       # Human prompt
print(request.reason)        # Machine-readable reason
print(request.value)         # Payload passed to interrupt()
print(request.response_schema)  # JSON Schema for validation
print(request.tool_call_id)  # Set if interrupt() ran inside a tool
```

`GraphInterrupt` is a `BaseException` subclass raised by `interrupt()` to stop the graph. It derives from `BaseException` (not `Exception`) so tool and node error handlers that catch `except Exception` pass it through untouched, preventing false "tool error" reports.

## When to use interrupt() vs interrupt_before/after vs callbacks

| Mechanism | Use when | Example |
|---|---|---|
| `interrupt()` | You need to pause inside code logic, after a calculation, conditionally. | "Ask for approval only if the refund is over $1000." |
| `interrupt_before` / `interrupt_after` | You always pause at fixed node boundaries. | "Every time this approval node runs, pause." |
| Callbacks (not interrupts) | You want to observe or modify execution without pausing. | "Log every node execution" or "validate input before running." |

For a per-tool approval gate without writing `interrupt()` yourself, use `ToolGuard(approval={"tool_name"})`; see [Human approval](/docs/serve/security/zero-trust-agents#human-approval).

<a id="add-approval"></a>
## Add human approval to a tool

A step-by-step guide: pause a tool for approval, detect the pause, resume, and serve it to a UI. Over the API only the thread's owner can resume, so the resume value is the requester's own answer, not an approval by someone else (see [Who is allowed to approve](#who-is-allowed-to-approve)).

### Overview

`interrupt()` pauses a graph from inside a node or tool while it is running, saving the state and waiting for outside input. The next time you run the same thread with a `resume` value, the paused node resumes and `interrupt()` returns that value. Use this when the decision belongs in the middle of a node's logic, for example approving a refund, choosing among options, or asking for clarification.

To pause at a fixed node boundary, use [`interrupt_before` and `interrupt_after` on `compile()`](#fixed-point-interrupts-with-interrupt_before-and-interrupt_after). To require approval for a whole tool without writing `interrupt()` yourself, use `ToolGuard(approval={"refund"})`; see [Human approval](/docs/serve/security/zero-trust-agents#human-approval).

### Basic example: Tool approval

Define a tool that asks for approval before taking action:

```python
from tenxgraph.utils import interrupt

async def issue_refund_to_bank(amount: float) -> str:
    # Stand-in for your payment call.
    return "ok"

async def refund(amount: float) -> str:
    """Issue a refund, but ask for approval first."""
    decision = interrupt(
        {"amount": amount},
        message=f"Approve a refund of ${amount}?",
        reason="tool_approval",
        response_schema={
            "type": "object",
            "properties": {
                "approved": {
                    "type": "boolean",
                    "description": "Whether to proceed with the refund"
                }
            },
            "required": ["approved"]
        },
    )
    
    # interrupt() returns the resume value on the second run.
    # If the user declined (sent None or {"approved": False}), return early.
    if not decision or not decision.get("approved"):
        return f"Refund of ${amount} declined by user."
    
    # Only now, after approval, issue the refund.
    result = await issue_refund_to_bank(amount)
    return f"Refund of ${amount} issued: {result}"
```

Register `refund` in a `ToolNode` like any other tool, compile the graph with a checkpointer (the default `InMemoryCheckpointer` works for local runs), and always pass a `thread_id` so the thread can be resumed.

`interrupt()` takes `value`, and keyword-only `message`, `reason` (default `"input_required"`) and `response_schema`; see [Arguments and return value](#arguments-and-return-value).

### Running the graph until the pause

Run the graph normally with `ainvoke()` or `astream()`. The first time `interrupt()` is called, it stops the graph immediately and saves the state. Here is how to detect the pause:

#### Using `ainvoke()` with `pending_interrupt()`

```python
from tenxgraph.utils import pending_interrupt
from tenxgraph.utils.constants import ResponseGranularity
from tenxgraph.core.state import Message

config = {"thread_id": "order-42"}

# Run the graph. When interrupt() is called, it saves state and returns.
result = await app.ainvoke(
    {"messages": [Message.text_message("Refund my order, it was $25")]},
    config=config,
    response_granularity=ResponseGranularity.FULL,
)

# Check if the graph is paused waiting for input.
pending = pending_interrupt(result["state"])
if pending:
    print(f"Message: {pending.message}")       # "Approve a refund of $25?"
    print(f"Value: {pending.value}")           # {"amount": 25}
    print(f"Reason: {pending.reason}")         # "tool_approval"
    print(f"Tool call ID: {pending.tool_call_id}")  # Set if interrupt() was in a tool
    print(f"Schema: {pending.response_schema}")     # The JSON Schema
```

The `pending_interrupt()` helper extracts the `Interrupt` object from the state's execution metadata. If there is no active interrupt, it returns `None`.

#### Using `astream()` for real-time detection

If you stream the graph execution, the pause arrives as a stream chunk:

```python
from tenxgraph.core.state import Message
from tenxgraph.core.state.stream_chunks import StreamEvent

config = {"thread_id": "order-42"}

async for chunk in app.astream(
    {"messages": [Message.text_message("Refund my order, it was $25")]},
    config=config,
):
    if chunk.event == StreamEvent.UPDATES:
        # Check if this is an interrupt event.
        if chunk.data.get("status") == "interrupted":
            interrupt_data = chunk.data.get("interrupt")
            print(f"Paused: {interrupt_data['message']}")
            print(f"Value: {interrupt_data['value']}")
            break  # Stop streaming once paused.
```

The pause chunk reaches the stream at every granularity.

### Resuming the execution

Once the human has provided their decision, resume the paused thread by calling `ainvoke()` again with the same thread ID and a `"resume"` key:

```python
# User approved the refund.
result = await app.ainvoke(
    {"resume": {"approved": True}},
    config=config,
)

print(result["messages"][-1].text())  # Final response after the refund tool ran.
```

The paused node runs again from the start (not from the interrupt call), and this time `interrupt()` returns the resume value instead of stopping the graph. The execution continues normally after that. A node that calls `interrupt()` several times pauses at each one; each resume answers the next call in order.

#### Name the interrupt you are answering

A retried request or a stale tab can send an answer after the prompt has already moved on. To make a resume safe, add the `id` of the pending interrupt under `resume_interrupt_id`:

```python
from tenxgraph.utils import pending_interrupt

request = pending_interrupt(result["state"])

result = await app.ainvoke(
    {"resume": {"approved": True}, "resume_interrupt_id": request.id},
    config=config,
)
```

If the id is not the pending interrupt's, the call raises `InterruptMismatchError` (`INTERRUPT_001`) and records nothing. If the value fails the interrupt's `response_schema`, it raises `ResumeValidationError` (`INTERRUPT_002`). Both are also `ValueError`s. The schema check supports `type`, `enum`, `properties`, `required` and `items`, and ignores other keywords. A `None` resume is never checked. See [Concepts: Interrupts](#bind-a-resume-to-its-interrupt).

#### Handling cancellation

If the user declines or cancels the approval, resume with `None`:

```python
result = await app.ainvoke(
    {"resume": None},
    config=config,
)
```

### Keep side effects after the pause

On resume the paused node or tool runs again from the top, so code before `interrupt()` runs twice. Put payments, writes and emails after it, as `refund` does above. In a `ToolNode` with parallel calls, siblings that already finished are not run again: their results come from the tool ledger under `invoke` and `stream` alike. `interrupt()` raises `GraphInterrupt`, a `BaseException`, so `except Exception` does not catch it; never wrap it in `except BaseException`. Details: [Control flow and side effects](#control-flow-and-side-effects).

### Using `interrupt()` over the REST API

Send `resume` instead of `messages` to `/v1/graph/invoke`, `/v1/graph/stream` or the WebSocket, with the thread id in `config`. Add `interrupt_id` (the pending interrupt's `id`) to bind the answer; the server passes it to core as `resume_interrupt_id`. A thread that is not paused, or is paused at another interrupt, answers 409; an answer that fails `response_schema` answers 422 (an error chunk on stream and WebSocket). With `"response_granularity": "full"` the invoke response holds the pending interrupt under `state.execution_meta.interrupt_data.interrupt`; a stream sends it as an `updates` chunk with `status` `interrupted`, at every granularity. A full walkthrough with curl and the TypeScript client is in [Example: human approval over the API](#over-the-api). Request and response examples: [Pause and resume over the API](/docs/serve/call-your-agent#human-in-the-loop-pause-and-resume).

### Integration with AG-UI and CopilotKit

The [AG-UI](/docs/serve/call-your-agent#ag-ui) endpoint (off by default; it needs the `ag-ui` extra and a config key) supports pauses from `interrupt()`, and so does [CopilotKit](https://docs.copilotkit.ai/) on top of it:

- When the graph pauses at `interrupt()`, the run ends with an `"interrupt"` outcome.
- The UI receives the `message`, `value`, `response_schema`, and other fields from the `Interrupt` object.
- CopilotKit's `useInterrupt()` hook handles the pause and presents the prompt to the user.
- The user's response is sent back to resume the thread. The interrupt event carries the interrupt `id`, and AG-UI matches the answer to it.

See [10xGraph with CopilotKit](/docs/client/frameworks#copilotkit) for a complete example.

### Who is allowed to approve

Over the API, only the thread's owner can resume a paused run. A role with reach `tenant` or `all` does not change this: runs always stay on the caller's own threads. So the resume value comes from whoever owns the thread, which is usually the requester.

That matters for the refund example. If the customer who asked for the refund owns the thread, the customer's own `{"approved": true}` is what `interrupt()` returns. Do not treat that value as authorization for something the requester must not approve for themselves.

- **Keep the decision out of client-writable state.** Clients can set `initial_state` on a run and, with `threads:write`, `PUT` the thread state. Do not store "approved" there and trust it.
- **For a separate approver** (support agent, manager), record the decision in your own store, from a run or endpoint that checks the approver's role and tenant. The paused run reads that record when it resumes, instead of trusting the resume value.

### Troubleshooting

#### Graph does not pause

Check that the code path reaches `interrupt()`, that it is called inside a running node or tool (outside one it raises `RuntimeError`), and that no `except BaseException` swallows `GraphInterrupt`.

#### Resume value not received

Ensure you pass the `resume` key in the next invocation. The value must match the `response_schema` if one is defined. Check the error response: a 422 means the answer failed the schema, and a 409 means `interrupt_id` did not match the open interrupt or the thread is not paused. In Python, these are `ResumeValidationError` and `InterruptMismatchError`.

### Run it in production

Under `10xgraph dev` the pause surfaces as an interrupt in the HTTP response, and the client resumes by posting to the same thread. Use a durable checkpointer such as `PgCheckpointer`, passed to `compile()`, so a pending approval survives a restart. See [Pause and resume over the API](/docs/serve/call-your-agent#human-in-the-loop-pause-and-resume) and [Scaling and reliability](/docs/serve/platform/performance).

### See also

- [How interrupts work](#the-interrupt-function-for-decisions-inside-code): arguments, re-execution, fixed-point pauses
- [Zero-trust agents: Human approval](/docs/serve/security/zero-trust-agents#human-approval): per-tool approval with `ToolGuard`
- [Guide: Stream a graph](/docs/build/streaming#stream-a-graph): streaming graph execution
- [Integration: CopilotKit](/docs/client/frameworks#copilotkit): building UIs with pause/resume

<a id="over-the-api"></a>
## Example: human approval over the API

An agent that can move money should ask first. This example puts `interrupt()` inside a refund tool, serves the graph with `10xgraph-api`, and walks through the HTTP calls a frontend makes: start a run, read the open request, answer it, and handle the errors the server returns. Every response shown was captured from a running server.

**Needs:** `pip install "10xgraph[openai]" "10xgraph-api[jwt]"` and `OPENAI_API_KEY` for the model (or the Google or Anthropic equivalents). `JWT_SECRET_KEY` for auth. The `issue_refund` body is a placeholder for your payment code.

### The graph

```python title="graph/agent.py"
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils import interrupt, tool


@tool
def issue_refund(order_id: str, amount_cents: int) -> str:
    """Refund part or all of an order. A person must approve every refund."""
    decision = interrupt(
        {"order_id": order_id, "amount_cents": amount_cents},
        message=f"Approve a refund of {amount_cents / 100:.2f} for order {order_id}?",
        reason="tool_approval",
        response_schema={
            "type": "object",
            "properties": {"approved": {"type": "boolean"}},
            "required": ["approved"],
        },
    )
    if not decision or not decision.get("approved"):
        return "Refund declined."
    return f"Refunded {amount_cents} cents for order {order_id}"  # call your payment API here


app = ReactAgent(
    model="gpt-4o-mini",
    provider="openai",
    system_prompt=[{"role": "system", "content": "You are a support agent. Refund orders when asked."}],
    tools=[issue_refund],
).compile(checkpointer=InMemoryCheckpointer())  # use PgCheckpointer in production
```

```json title="10xgraph.json"
{ "agent": "graph.agent:app", "auth": "jwt" }
```

```bash
10xgraph dev --no-open
```

### 1. Start a run and read the open request

Ask for `"response_granularity": "full"`; the default does not include the state that holds the request.

```bash
curl -s http://127.0.0.1:8000/v1/graph/invoke \
  -H "Authorization: Bearer $ALICE" -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":[{"type":"text","text":"Refund order 1042, 59.00"}]}],
       "response_granularity":"full"}'
```

The run ends without a final answer. In the response, `data.thread_id` names the thread and `data.state.execution_meta` holds the pause:

```json
{
  "current_node": "TOOL",
  "status": "interrupted_before",
  "interrupted_node": "TOOL",
  "interrupt_data": {
    "interrupt": {
      "id": "int_710c73f7a4a1479881718d9ad18a3c55",
      "key": "tool:c1:0",
      "node": "TOOL",
      "value": { "order_id": "1042", "amount_cents": 5900 },
      "message": "Approve charging 59.00 for order 1042?",
      "reason": "tool_approval",
      "response_schema": { "type": "object", "properties": { "approved": { "type": "boolean" } }, "required": ["approved"] },
      "tool_call_id": "c1"
    }
  }
}
```

Your UI renders `message` and `value`, and can build its form from `response_schema`. The `id` is what you send back. (This block was captured from a test graph with the same tool shape, so its `message` and `tool_call_id` differ from what your model-driven run produces.) When you stream (`/v1/graph/stream`), the pause arrives as an `updates` event with `status: "interrupted"`.

### 2. Resume

Send `resume` and `interrupt_id` with the thread id. `messages` is not needed.

```bash
curl -s http://127.0.0.1:8000/v1/graph/invoke \
  -H "Authorization: Bearer $ALICE" -H "Content-Type: application/json" \
  -d '{"resume":{"approved":true},
       "interrupt_id":"int_710c73f7a4a1479881718d9ad18a3c55",
       "config":{"thread_id":"<thread_id from step 1>"}}'
```

The paused tool runs again from its first line, `interrupt()` returns `{"approved": true}`, the refund runs once, and the model writes its answer. To refuse, send `{"approved": false}`. To cancel, send `"resume": null`; `interrupt()` returns `None` and a cancel is never checked against the schema.

The same call with the TypeScript client:

```ts
import { TenxGraphClient, Message, ConflictError, ValidationError } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://127.0.0.1:8000', authToken: token });

const first = await client.invoke([Message.text_message('Refund order 1042, 59.00')], {
  response_granularity: 'full',
});
// The client's AgentState type does not declare interrupt_data yet, so read it loosely.
const meta = (first.state as any)?.execution_meta;
const pending = meta?.interrupt_data?.interrupt;
const threadId = first.thread_id;

if (pending) {
  try {
    const done = await client.invoke([], {
      resume: { approved: true },
      interrupt_id: pending.id,
      config: { thread_id: threadId },
    });
    console.log(done.messages.at(-1));
  } catch (err) {
    if (err instanceof ConflictError) {
      // 409: the thread moved on, or another tab already answered.
    } else if (err instanceof ValidationError) {
      // 422: the answer does not match response_schema.
    } else {
      throw err;
    }
  }
}
```

### 3. The errors, as the server returns them

| Situation | Status | Message |
|---|---|---|
| `interrupt_id` is not the open interrupt | 409 | `interrupt_id 'int_nope' does not match the open interrupt 'int_710c...'` |
| Resume sent to a thread that is not paused (also a repeated resume) | 409 | `Nothing to resume: this thread is not paused at an interrupt` |
| The answer breaks the schema (`"approved": "yes"`) | 422 | `Resume value does not match the response schema of interrupt '...': $.approved: expected boolean, got str` |
| A new message sent to the paused thread | 409 | `Thread is paused at interrupt '...' in node 'TOOL'. Resume it with {'resume': value}.` |
| Another user's token on this thread | 404 | `Thread not found` |
| Another run is active on the thread for more than 30 s | 409 | `thread is busy` |

A rejected resume records nothing, so the thread stays paused and you can send a corrected answer.

#### When the thread is busy

One run at a time executes per thread. A second request on the same thread waits up to 30 seconds for the first, then gets `409 thread is busy` in the standard error envelope. Send `"on_busy": "cancel"` to ask the active run to stop first, then run this request; the default is `"wait"`. With the TypeScript client this is `ConflictError`, and the option is `on_busy: 'cancel'` on `invoke`.

### What this shows

- The pause is part of the checkpoint, so the person can answer later and a server restart in between loses nothing (with a durable checkpointer). See [Interrupts](#the-interrupt-function-for-decisions-inside-code).
- The answer is bound to the question: `interrupt_id` stops a stale or repeated request from answering the next prompt, and `response_schema` rejects malformed answers before the tool runs. See [Security model](/docs/serve/security#security-model).
- Only the thread's owner can resume it; the check happens before the graph starts. See [Auth](/docs/serve/security/auth).
- One run per thread, with a bounded wait, keeps concurrent tabs from corrupting a thread. See [Scaling and reliability](/docs/serve/platform/performance).
- Combine this with the [payment example](/docs/build/replay-safe-tools#payment-tool) when the approved action moves money.

<a id="example"></a>
## Example: approve a refund and review tool calls in Python

Some actions should not run until a person says yes. This example shows two ways to pause a 10xGraph agent and resume it: calling `interrupt()` inside a tool, and compiling the graph with `interrupt_before`. Both use OpenAI `gpt-5-mini` through the prebuilt `ReactAgent`.

### What you will build

Two ways to put a person in charge of an agent. In `approval_interrupt.py`, a refund tool calls `interrupt()` with a JSON schema. The run pauses, the script reads the pending interrupt, and resumes once with an approval and once with a rejection. In `interrupt_before.py`, the graph is compiled to stop before the tool node, so a reviewer can inspect the tool calls and then continue.

Both need a checkpointer.

### Key concepts

- `interrupt(value, message=, reason=, response_schema=)`: pauses the graph from a node or tool and returns the resume value when the thread is resumed.
- `pending_interrupt(state)`: returns the `Interrupt` a paused thread is waiting on (`id`, `node`, `value`, `message`, `response_schema`, `tool_call_id`), or `None`.
- `ResponseGranularity.FULL`: makes `ainvoke` return the whole `state`, which you pass to `pending_interrupt`.
- `{"resume": value, "resume_interrupt_id": id}`: the input that resumes a paused thread.
- `ResumeValidationError` / `InterruptMismatchError`: raised when the answer breaks the schema or names the wrong interrupt. Nothing is recorded and the thread stays paused.
- `compile(interrupt_before=[...])`: pauses before the named nodes. `ReactAgent` names its tool node `"TOOL"`.
- `InMemoryCheckpointer`: stores the paused thread. Use a database checkpointer when the approver is a different process.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph/agentflow
pip install "10xgraph[openai]" python-dotenv
export OPENAI_API_KEY="..."

python examples/human_in_the_loop/approval_interrupt.py
python examples/human_in_the_loop/interrupt_before.py
```

### How the code works

#### `approval_interrupt.py`

**A tool that asks for approval.**

```python
DECISION_SCHEMA = {
    "type": "object",
    "properties": {"approved": {"type": "boolean"}, "note": {"type": "string"}},
    "required": ["approved"],
}
```

The schema describes what a valid answer looks like. It supports `type`, `enum`, `properties`, `required` and `items`.

```python
    decision: dict[str, Any] | None = interrupt(
        {"order_id": order_id, "amount": amount},
        message=f"Approve a ${amount:.2f} refund for order {order_id}?",
        reason="tool_approval",
        response_schema=DECISION_SCHEMA,
    )
    if not decision or not decision.get("approved"):  # None means the client cancelled
        return f"Refund rejected. Reviewer note: {(decision or {}).get('note', 'none')}"
    return f"Refund of ${amount:.2f} issued for order {order_id}."
```

`interrupt()` raises `GraphInterrupt`, a `BaseException`, so the tool error handling does not turn the pause into a failed tool result. The graph saves the thread and `ainvoke` returns without an assistant answer. On resume the function runs again from the top and `interrupt()` returns the decision, so keep side effects after the call. If the client cancels, the tool receives `None`, which the code treats as a rejection.

**Read the pending interrupt.**

```python
    result = await graph.ainvoke(
        {"messages": [Message.text_message("Refund $42.50 for order A-1001, it arrived broken.")]},
        config,
        response_granularity=ResponseGranularity.FULL,
    )
    request = pending_interrupt(result["state"])
    if request is None:
        print("no approval needed:", result["messages"][-1].text())
        return
```

`FULL` granularity returns the whole state, which holds the pending interrupt. `request.value` is the payload for your UI, `request.message` is the prompt, and `request.id` identifies this pause. With streaming, the same data arrives as an update event with `status="interrupted"`.

**Resume: approve or reject.**

```python
    try:
        await graph.ainvoke({"resume": {"approved": "yes"}}, config)
    except ResumeValidationError as exc:
        print(f"[{thread_id}] bad resume refused:", exc.context["errors"])
```

A wrong shape is rejected before anything is recorded, and the thread stays paused.

```python
    final = await graph.ainvoke(
        {"resume": decision, "resume_interrupt_id": request.id},
        config,
    )
    print(f"[{thread_id}] assistant:", final["messages"][-1].text())
```

Naming the interrupt id stops a stale or duplicated click from answering a later prompt. `decision` is `{"approved": True, ...}` on one thread and `{"approved": False, ...}` on the other. The tool runs again, `interrupt()` returns the decision, and the agent writes the final message.

**Wiring.**

```python
    graph = agent.compile(checkpointer=InMemoryCheckpointer())
    async with graph:
        await run_case(graph, "refund-approve", {"approved": True, "note": "photo received"})
        await run_case(graph, "refund-reject", {"approved": False, "note": "outside return window"})
```

`interrupt()` needs a checkpointer because the paused thread is stored there. `async with graph` closes the graph at the end.

#### `interrupt_before.py`

```python
    graph = agent.compile(checkpointer=InMemoryCheckpointer(), interrupt_before=["TOOL"])
```

`"TOOL"` is the name `ReactAgent` gives its tool node. The tools need no change.

```python
        state = paused["state"]
        print("paused before node:", state.execution_meta.interrupted_node)
        for call in state.context[-1].tools_calls or []:
            fn = call["function"]
            print("  wants to call:", fn["name"], json.loads(fn["arguments"]))
```

The model has decided to call `delete_account`, but the tool has not run. The last message in `state.context` holds the proposed calls in OpenAI format.

```python
        final = await graph.ainvoke({"messages": []}, config)
        print("assistant:", final["messages"][-1].text())
```

Invoking the same thread with an empty message list continues from the saved node. This form approves or inspects. To reject with a reason, use `interrupt()` inside the tool as in the first file.

### Full code

#### Full code: approval_interrupt.py

```python
"""Ask a person to approve a refund from inside a tool, then resume the same thread.

issue_refund() calls interrupt() with a response_schema. The run pauses and is saved
by the checkpointer. We read the pending interrupt, then resume once with an
approval and once with a rejection. Run: python examples/human_in_the_loop/approval_interrupt.py
"""

import asyncio
from typing import Any

from dotenv import load_dotenv

from tenxgraph.core.exceptions import ResumeValidationError
from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils import ResponseGranularity, interrupt, pending_interrupt


load_dotenv()

DECISION_SCHEMA = {
    "type": "object",
    "properties": {"approved": {"type": "boolean"}, "note": {"type": "string"}},
    "required": ["approved"],
}


def issue_refund(order_id: str, amount: float) -> str:
    """Refund an order. A human must approve it first."""
    # On the first run interrupt() raises and the graph pauses here. On resume this
    # function runs again from the top and interrupt() returns the resume value, so
    # keep side effects AFTER the call.
    decision: dict[str, Any] | None = interrupt(
        {"order_id": order_id, "amount": amount},
        message=f"Approve a ${amount:.2f} refund for order {order_id}?",
        reason="tool_approval",
        response_schema=DECISION_SCHEMA,
    )
    if not decision or not decision.get("approved"):  # None means the client cancelled
        return f"Refund rejected. Reviewer note: {(decision or {}).get('note', 'none')}"
    return f"Refund of ${amount:.2f} issued for order {order_id}."


async def run_case(graph, thread_id: str, decision: dict[str, Any]) -> None:
    config = {"thread_id": thread_id, "user_id": "support-agent-1"}
    # FULL granularity returns the whole state, which holds the pending interrupt.
    result = await graph.ainvoke(
        {"messages": [Message.text_message("Refund $42.50 for order A-1001, it arrived broken.")]},
        config,
        response_granularity=ResponseGranularity.FULL,
    )
    request = pending_interrupt(result["state"])
    if request is None:
        print("no approval needed:", result["messages"][-1].text())
        return
    print(f"[{thread_id}] paused:", request.message)
    print(f"[{thread_id}] payload:", request.value, "| interrupt id:", request.id)

    # A wrong shape is rejected before anything is recorded; the thread stays paused.
    try:
        await graph.ainvoke({"resume": {"approved": "yes"}}, config)
    except ResumeValidationError as exc:
        print(f"[{thread_id}] bad resume refused:", exc.context["errors"])

    # Naming the interrupt id stops a stale or duplicated click from answering a later prompt.
    final = await graph.ainvoke(
        {"resume": decision, "resume_interrupt_id": request.id},
        config,
    )
    print(f"[{thread_id}] assistant:", final["messages"][-1].text())


async def main() -> None:
    agent = ReactAgent(
        model="gpt-5-mini",
        system_prompt=[
            {"role": "system", "content": "You handle refund requests. Use issue_refund."}
        ],
        tools=[issue_refund],
    )
    # interrupt() needs a checkpointer: the paused thread is stored there.
    graph = agent.compile(checkpointer=InMemoryCheckpointer())
    async with graph:
        await run_case(graph, "refund-approve", {"approved": True, "note": "photo received"})
        await run_case(graph, "refund-reject", {"approved": False, "note": "outside return window"})


if __name__ == "__main__":
    asyncio.run(main())
```

#### Full code: interrupt_before.py

```python
"""Review the tool calls an agent wants to make before any of them run.

compile(interrupt_before=["TOOL"]) pauses the graph just before the tool node. We print
the pending calls, then continue the same thread. No code change is needed in the
tools. Run: python examples/human_in_the_loop/interrupt_before.py
"""

import asyncio
import json

from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils import ResponseGranularity


load_dotenv()


def delete_account(user_id: str) -> str:
    """Permanently delete a user account."""
    return f"Account {user_id} deleted."


async def main() -> None:
    agent = ReactAgent(
        model="gpt-5-mini",
        system_prompt=[{"role": "system", "content": "You manage user accounts. Use your tools."}],
        tools=[delete_account],
    )
    # "TOOL" is the name ReactAgent gives its tool node. A checkpointer is required so the
    # paused thread can be loaded again.
    graph = agent.compile(checkpointer=InMemoryCheckpointer(), interrupt_before=["TOOL"])
    config = {"thread_id": "review-1", "user_id": "ops-1"}

    async with graph:
        paused = await graph.ainvoke(
            {"messages": [Message.text_message("Please delete the account for user u-381.")]},
            config,
            response_granularity=ResponseGranularity.FULL,
        )
        state = paused["state"]
        print("paused before node:", state.execution_meta.interrupted_node)
        for call in state.context[-1].tools_calls or []:
            fn = call["function"]
            print("  wants to call:", fn["name"], json.loads(fn["arguments"]))

        # The reviewer approves by running the thread again. The input carries no new
        # message: the paused node and its pending tool calls are picked up from the checkpoint.
        final = await graph.ainvoke({"messages": []}, config)
        print("assistant:", final["messages"][-1].text())


if __name__ == "__main__":
    asyncio.run(main())
```


Source on GitHub: [examples/human_in_the_loop](https://github.com/10xGraph/10xGraph/tree/main/agentflow/examples/human_in_the_loop)

### Expected output

Illustrative. Wording from the model and interrupt ids will differ.

```text
[refund-approve] paused: Approve a $42.50 refund for order A-1001?
[refund-approve] payload: {'order_id': 'A-1001', 'amount': 42.5} | interrupt id: int_3f9a...
[refund-approve] bad resume refused: ['$.approved: expected boolean, got str']
[refund-approve] assistant: The refund of $42.50 for order A-1001 has been issued.
[refund-reject] paused: Approve a $42.50 refund for order A-1001?
[refund-reject] assistant: I could not issue the refund. The reviewer noted: outside return window.
```

### Using a different model

Change `model="gpt-5-mini"` in `ReactAgent(...)` and install the matching extra, for example `model="claude-sonnet-5-5"` with `pip install "10xgraph[anthropic]"` and `ANTHROPIC_API_KEY`, or `model="gemini-2.5-flash"` with `pip install "10xgraph[google-genai]"`.

### Next steps

- [Persistence](/docs/serve/data/checkpointing#example): keep paused threads in SQLite or Postgres so another process can resume them.
- [Resilience](/docs/build/errors-and-limits#retries-and-fallbacks): retries, fallbacks and recursion limits.
- [Graceful shutdown](/docs/serve/deploy#graceful-shutdown-example): flush pending checkpoint writes before the process exits.

## Limitations and gotchas

- **Requires checkpointing:** Interrupts must save the thread state, so a checkpointer is required. `compile()` creates an `InMemoryCheckpointer` by default, which loses the pause on restart; use `PgCheckpointer` in production.
- **Serialization:** The Interrupt object is JSON-serialized in the checkpoint. Custom Python objects in `value` or `response_schema` must be JSON-serializable.
