---
title: "Durable execution for AI agents"
seoTitle: "Durable execution for AI agents in Python"
description: "How 10xGraph makes a Python agent resume after a crash: per-step checkpoints, replay-safe tools, interrupts that survive restarts, stop and retries."
section: "Build"
group: "Reliability"
order: 405
updated: "2026-12-23"
faq:
  - q: How do I resume an AI agent after a crash?
    a: "Compile the graph with a durable checkpointer (SqliteCheckpointer or PgCheckpointer) and pass a thread_id on every call. After the crash, call the graph again with the same thread_id and no new user message. The run continues at the node that was running when the process died. Nodes that finished before it do not run again."
  - q: Does a resumed agent run the same tool call twice?
    a: "Not when the call was recorded. Each finished tool call is written to the checkpointer's tool ledger as soon as it returns, and a resumed run reuses that result. A tool that was still running when the process died has no record, so send an idempotency key to any external service that moves money or sends messages."
  - q: Is InMemoryCheckpointer durable?
    a: "No. It keeps state in process memory, so a crash or restart loses every thread. compile() uses it when you pass no checkpointer and logs a warning. Use SqliteCheckpointer for a single process or PgCheckpointer for servers."
  - q: Do I need Temporal or another workflow engine for durable execution of an agent?
    a: "Not for the agent run itself. 10xGraph saves state after every node and records tool calls, so a run can resume after a crash. Work that runs outside the graph, such as scheduled or long background jobs, still needs a durable queue, which the 10xGraph worker provides."
---

Durable execution means an agent run survives the process that runs it. If the server crashes, is redeployed or is killed for using too much memory, the run continues from where it stopped instead of starting over, and side effects that already happened are not repeated. 10xGraph provides durable execution through its checkpointer: state is saved after every node, finished tool calls are recorded, and pauses and stop requests live in storage instead of process memory.

This page explains what that means for an agent, which parts 10xGraph handles, and where its guarantees end. Each mechanism has its own page; this one links to them.

## On this page

- [What durable execution means for an agent](#what-durable-execution-means-for-an-agent)
- [How 10xGraph makes a run durable](#how-10xgraph-makes-a-run-durable)
- [Example: crash a run and resume it](#example)
- [What 10xGraph does and what you own](#what-10xgraph-does-and-what-you-own)
- [What is not durable](#what-is-not-durable)
- [Related pages](#related-pages)

## What durable execution means for an agent

An agent run is a loop: call the model, run tools, call the model again. A long run can take minutes and touch several external systems. A crash in the middle raises three questions:

1. **Where does the run continue?** Starting over wastes model calls and can repeat work. The run should continue at the step that was cut off.
2. **What about work that already happened?** A refund or an email sent before the crash must not be sent again on resume.
3. **What about a run that was waiting?** A run paused for human approval may wait for days. A restart in between must not lose the pause.

A system has durable execution when it answers all three. Saving the conversation is only the first part. For the general term, see [Durable execution](/docs/glossary#durable-execution) in the glossary.

## How 10xGraph makes a run durable

### State is saved after every node

The run loop records the node it is about to run, and after each node finishes it saves the state together with the name of the next node. A process killed mid-run therefore replays at most one node, not the whole graph. This is on by default; `durable_checkpoint_every_step=False` in the run config saves only at the end of the run. Details: [Per-step durable checkpoints](/docs/serve/data/checkpointing#durability-and-concurrency).

### A crashed thread is repaired and resumed

Every live run keeps a marker on its thread and refreshes it every 20 seconds. The marker expires 60 seconds after the process dies. When the next call on the thread finds a state still marked running with no live run behind it, 10xGraph repairs the thread: it closes unfinished tool calls and saves the thread as interrupted with reason `crashed`. A call with no new user message then resumes at the saved node. A call with a new user message starts a new turn on the repaired history. The full rules are in [Cancelled and crashed runs](/docs/serve/deploy#graceful-shutdown).

### Finished tool calls are not run again

When a node is replayed, the tools it already called would normally run again. 10xGraph records each tool result in the checkpointer's tool ledger as soon as the tool returns, and a replayed call reuses the recorded result. This is at-most-once protection for recorded calls, not an exactly-once guarantee. See [Replay-safe tools](/docs/build/replay-safe-tools) for the gaps and how to cover them with an idempotency key.

### Interrupts survive a restart

`interrupt()` and `interrupt_before` / `interrupt_after` save the pause in the thread's checkpoint. With a durable checkpointer, the server can restart while a person decides, and the answer resumes the run with `{"resume": value}`. A plain new message on a thread that waits on `interrupt()` raises `InterruptPendingError`. See [Human approval](/docs/build/human-approval#resume-how-it-works).

### Stop works across processes

`astop({"thread_id": ...})` stops a run in the same process at once. For a run in another process, it records the stop request through the checkpointer, and the run picks it up within about a second. The thread is saved as stopped, so it can continue later. See [Stop a stream early](/docs/build/streaming#stop-a-stream-early).

### Transient failures are retried

An `Agent` retries model calls on 429, 500, 502, 503 and 529 responses and on connection errors, three times by default with exponential backoff, and can fall back to other models. Set `node_timeout` and `tool_timeout` in the run config so a hung call does not hold a worker forever; neither has a default. See [Retry and fallback behavior](/docs/build/errors-and-limits#retry-and-fallback-behavior) and [Timeouts](/docs/build/errors-and-limits#timeouts).

<a id="example"></a>
## Example: crash a run and resume it

This graph has two nodes and no model, so it runs without an API key. The first run kills its own process inside `publish`, which no cleanup code survives. The second run resumes the thread from the SQLite file.

```bash
pip install "10xgraph[sqlite_checkpoint]"
```

```python title="resume_after_crash.py"
import asyncio
import os
import sys

from tenxgraph.core.graph import StateGraph
from tenxgraph.core.state import ExecutionStatus, Message
from tenxgraph.storage.checkpointer import SqliteCheckpointer
from tenxgraph.utils import END


def draft(state):
    print("draft: running")
    return Message.text_message("Draft ready.", role="assistant")


def publish(state):
    if os.environ.get("CRASH") == "1":
        print("publish: the process dies here", flush=True)
        os._exit(1)  # no cleanup code runs, as with SIGKILL or an out-of-memory kill
    print("publish: running")
    return Message.text_message("Report published.", role="assistant")


graph = StateGraph()
graph.add_node("draft", draft)
graph.add_node("publish", publish)
graph.set_entry_point("draft")
graph.add_edge("draft", "publish")
graph.add_edge("publish", END)

checkpointer = SqliteCheckpointer("durable_demo.db")
app = graph.compile(checkpointer=checkpointer)
config = {"thread_id": "weekly-report"}


async def main():
    if sys.argv[1:] == ["resume"]:
        meta = (await checkpointer.aget_state(config)).execution_meta
        print("saved:", meta.status, "at node", meta.current_node)
        if meta.status == ExecutionStatus.COMPLETED:
            return await app.aclose()  # finished: an empty call would start a new turn
        # No new user message, so the run continues at the saved node.
        result = await app.ainvoke({"messages": []}, config=config)
    else:
        result = await app.ainvoke(
            {"messages": [Message.text_message("Write and publish the weekly report.")]},
            config=config,
        )
    print([m.text() for m in result["messages"]])
    await app.aclose()  # flush background work and close the SQLite connection


asyncio.run(main())
```

Run it three times:

```bash
CRASH=1 python resume_after_crash.py   # crashes inside publish
python resume_after_crash.py resume     # resumes at publish
python resume_after_crash.py resume     # thread is complete, nothing to do
```

Output (log lines omitted):

```text
draft: running
publish: the process dies here

saved: running at node publish
publish: running
['Report published.']

saved: completed at node publish
```

### What this shows

- `draft` finished before the crash, so the per-step save named `publish` as the next node, and the resumed run did not run `draft` again.
- The resume call sends no new message. The same works whether it comes within the 60 seconds the dead run's marker lives or after the thread was repaired.
- A completed thread is checked before resuming, because an empty call on a completed thread starts a new turn from the entry node.
- `await app.aclose()` closes the checkpointer. Without it, the open SQLite connection keeps the process alive after the run.
- With a model and tools in place of these nodes, a replayed tool node reuses ledger results for tools that already finished. See [Replay-safe tools](/docs/build/replay-safe-tools#payment-tool) for that example with `PgCheckpointer`.

## What 10xGraph does and what you own

| Concern | 10xGraph does | You own |
|---|---|---|
| Saving progress | Saves state after every node with a durable checkpointer | Choosing `SqliteCheckpointer` or `PgCheckpointer`, and backing up the database |
| Finding the run | Loads the thread by `thread_id` | Storing the `thread_id` and sending it on every call |
| Resuming after a crash | Repairs the thread and resumes at the saved node | Calling the thread again after a restart (nothing resumes on its own) |
| Repeated tool calls | Reuses recorded results from the tool ledger | Idempotency keys for calls with external side effects |
| Waiting for people | Stores the pause and checks the answer against its `response_schema`, if set | Showing the request and sending the answer back |
| Stopping a run | Delivers the stop to the run in any process that shares the checkpointer | Calling `astop` with the right `thread_id` |
| Transient model errors | Retries with backoff and falls back to other models | Setting `node_timeout` and `tool_timeout` |
| Concurrent writers | `PgCheckpointer` rejects a stale write with `StaleStateError` | Retrying the turn with the same message ids |

## What is not durable

- **`InMemoryCheckpointer`.** It is the default when `compile()` gets no checkpointer, and it logs a warning. State, pauses, stop requests and the tool ledger all live in process memory and are lost on restart. See [Choose a checkpointer](/docs/serve/data/checkpointing#set-up).
- **`SqliteCheckpointer` across machines.** It survives a restart, but it is one file with one writer. Several workers or servers need `PgCheckpointer`.
- **The interrupted node.** A replayed node runs again from its first line. Code before the crash point runs twice, and an interrupted model call is made again, which costs tokens and can return a different answer.
- **A tool that was running at the crash.** It has no ledger record. On repair its call gets an error result saying it did not finish, and the model may call it again. Its side effect may already have happened.
- **The last turn on `PgCheckpointer` if Redis is lost too.** Repair reads the cached state, so a crash that also loses Redis loses that one turn.
- **Per-step saves turned off.** With `durable_checkpoint_every_step=False`, a crash loses the progress of the whole run.
- **Background work in the graph process.** Tasks on `BackgroundTaskManager` and publisher events are lost on a crash. Work that must finish belongs on the [10xGraph worker](/docs/serve/jobs), which keeps tasks on a broker.
- **Automatic restart.** 10xGraph resumes a thread when it is called again. It does not scan for crashed threads and restart them on its own.

## Related pages

- [Checkpointing and threads](/docs/serve/data/checkpointing)
- [Replay-safe tools](/docs/build/replay-safe-tools)
- [Human approval](/docs/build/human-approval)
- [Streaming and stop](/docs/build/streaming#stop-a-stream-early)
- [Errors, retries and limits](/docs/build/errors-and-limits)
- [Shut down gracefully](/docs/serve/deploy#graceful-shutdown)
- [Background jobs](/docs/serve/jobs)
- [Glossary: durable execution](/docs/glossary#durable-execution)
