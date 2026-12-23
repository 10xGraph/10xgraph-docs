---
title: Streaming
seoTitle: "Agent execution modes and streaming"
description: "Stream agent output in Python: invoke versus astream, StreamChunk events, ResponseGranularity, tool progress, stopping a run, interrupts and transports."
section: "Build"
group: "Control flow"
order: 210
label: Streaming
updated: "2026-12-23"
faq:
  - q: 'When should I use astream() instead of ainvoke()?'
    a: 'Use astream() to display tokens as they arrive (lower latency in chat UIs), observe intermediate progress during long runs, or cancel execution early. Use ainvoke() when you need the final result and can wait for the entire graph to complete.'
  - q: 'What is the difference between chunk.message.delta and a complete message?'
    a: 'delta=True means the message is partial (token-by-token text arriving). delta=False means the complete message is ready. Both carry text in chunk.message.text().'
  - q: "What does astream yield?"
    a: "StreamChunk objects. Each has an event (message, state, updates or error), and for message events a Message that may be a partial delta of the model's text. Tool progress chunks carry a data dict instead of a message."
  - q: "How do I show progress from inside a tool?"
    a: "Add a parameter named emit typed StreamEmitter | None. During astream it is a StreamEmitter, so emit.progress(...) appears in the stream. During ainvoke it is None."
  - q: "Does astop need a checkpointer?"
    a: "Not for a run in the same process: astop sets that run's in-process stop flag, which acts at once. To stop a run in another process, astop records the request through the checkpointer, and the run polls it about every second; with no checkpointer and no local run it returns ok False with reason no-checkpointer."
---


10xGraph provides three execution modes for agents: **invoke** to wait for the final result, **stream** (sync generator) for incremental chunks in blocking code, and **astream** (async generator) for incremental chunks in async contexts. Streaming is essential for chat and realtime UIs where users expect to see model output appear token by token and tool results arrive as they complete.

This page explains the stream model, then shows how to stream a compiled graph with `astream()`, handle each chunk type, stop or pause a run, and pick a transport. It ends with a runnable example that streams a travel agent and stops a long run.

## On this page

- [Why stream](#why-stream)
- [How it works](#how-it-works)
- [StreamChunk model](#streamchunk-model)
- [Response granularity](#response-granularity)
- [Asynchronous streaming](#asynchronous-streaming)
- [Stream a graph step by step](#stream-a-graph)
- [Transports](#transports)
- [TypeScript client](#typescript-client)
- [Example: stream a travel agent and stop a run](#example)
- [Related pages](#related-pages)

## Why stream

Invoking a graph end-to-end blocks the caller until every node finishes. For interactive experiences, streaming reveals progress to the user while the graph is still running. The stream emits structured chunks as the model generates text, tools execute in parallel, and nodes complete. Your UI can show tokens as they arrive, tool calls as they're made, and state updates as they occur, rather than waiting for silence.

## How it works

```mermaid
sequenceDiagram
  participant Client
  participant Graph

  Note over Client,Graph: invoke, wait for the full response
  Client->>Graph: invoke(input, config)
  Graph->>Graph: run all nodes
  Graph-->>Client: final result dict

  Note over Client,Graph: stream / astream, incremental chunks
  Client->>Graph: stream(input, config)
  Graph-->>Client: StreamChunk (message)
  Graph-->>Client: StreamChunk (message)
  Graph->>Graph: run remaining nodes
  Graph-->>Client: StreamChunk (state)
```

Use **invoke** or **ainvoke** when you need the full result before proceeding ([reference](/docs/reference/python/graph#invoke)). Use **stream** or **astream** when the client should see partial responses immediately as they arrive. `stream()` is the sync form of `astream()` for blocking code; it yields the same chunks.

## StreamChunk model

Every streaming event is a `StreamChunk` Pydantic model with a discriminated event type:

```python
from tenxgraph.core.state.stream_chunks import StreamChunk, StreamEvent

class StreamChunk(BaseModel):
    event: StreamEvent          # "message" | "state" | "error" | "updates"
    message: Message | None     # populated for StreamEvent.MESSAGE
    state: AgentState | None    # populated for StreamEvent.STATE
    data: dict | None           # populated for StreamEvent.ERROR / UPDATES
    thread_id: str | None
    run_id: str | None
    metadata: dict | None
    timestamp: float            # UNIX timestamp
```

The `event` field determines which of the four data fields is populated. Match on it to handle each event type:

| `StreamEvent` | Meaning | Populated field | Use |
|---|---|---|---|
| `MESSAGE` | Model or tool output | `message` | Render text tokens, display tool calls |
| `STATE` | State after a node's messages are added | `state` | Show execution progress, update context |
| `ERROR` | Execution failed | `data` | Handle errors in the stream |
| `UPDATES` | Progress notes (graph, node and tool status) and pause notices | `data` | Show progress; detect a pause (`data["status"] == "interrupted"`) |

## Response granularity

`response_granularity` decides which chunks a stream yields and which keys `invoke` returns:

```python
from tenxgraph.utils import ResponseGranularity
```

| Value | Stream yields | `invoke` returns |
|---|---|---|
| `LOW` (default) | `MESSAGE` and `ERROR` chunks, plus pause notices | `messages`, `token_usage` |
| `PARTIAL` | Adds `STATE` chunks | Adds `context`, `summary` |
| `FULL` | Every chunk, including `UPDATES` progress and a final summary chunk | `messages`, `state`, `token_usage` |

## Asynchronous streaming

Use `astream()` inside async contexts (FastAPI, async tests, async notebooks):

```python
import asyncio
from tenxgraph.core.state import Message
from tenxgraph.utils import ResponseGranularity
from tenxgraph.core.state.stream_chunks import StreamEvent

async def main():
    inp = {"messages": [Message.text_message("Call get_weather for Tokyo.")]}
    config = {"thread_id": "astream-1", "recursion_limit": 10}

    async for chunk in app.astream(inp, config, ResponseGranularity.PARTIAL):
        if chunk.event == StreamEvent.MESSAGE and chunk.message is not None:
            print(chunk.message.text(), end="", flush=True)
        elif chunk.event == StreamEvent.STATE and chunk.state is not None:
            print(f"\n[state received, step={chunk.state.execution_meta.step}]")

asyncio.run(main())
```

<a id="stream-a-graph"></a>

## Stream a graph step by step

`CompiledGraph.astream()` yields `StreamChunk` objects as the graph runs. The steps below build on the [StreamChunk model](#streamchunk-model) and [response granularity](#response-granularity) above.

### Set up a graph for streaming

Any compiled graph can be streamed. Install a provider extra, for example `pip install "10xgraph[openai]"`.

```python
from tenxgraph.core.graph import StateGraph, Agent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils import END

# Build a simple graph
agent = Agent(model="gpt-4o")
graph = StateGraph()
graph.add_node("MAIN", agent)
graph.set_entry_point("MAIN")
graph.add_edge("MAIN", END)

app = graph.compile(
    checkpointer=InMemoryCheckpointer(),
)
```


### Stream and handle chunks

Call `astream()` with your input and iterate over chunks. Every chunk is a `StreamChunk` with an `event` field that tells you what kind of data it carries.

```python
import asyncio
from tenxgraph.core.state import Message, StreamEvent
from tenxgraph.utils import ResponseGranularity

async def stream_chat(app, user_input: str, thread_id: str):
    """Stream a single turn of conversation."""
    print(f"User: {user_input}")
    print("Assistant: ", end="", flush=True)

    async for chunk in app.astream(
        input_data={"messages": [Message.text_message(user_input)]},
        config={"thread_id": thread_id},
        response_granularity=ResponseGranularity.LOW,
    ):
        # Always check chunk.event first
        if chunk.event == StreamEvent.MESSAGE and chunk.message:
            # The stream first echoes your input message; skip it
            if chunk.message.role == "user":
                continue
            # Print the text (whether partial or complete)
            print(chunk.message.text(), end="", flush=True)

    print()  # newline after stream ends

# Run a conversation
asyncio.run(stream_chat(app, "What is 2 + 2?", thread_id="session-1"))
```

**Key patterns:**
- Usually one of `chunk.message`, `chunk.state` and `chunk.data` is set, but not always. A tool result chunk has event `message` and carries both the tool `Message` and `chunk.data` (`status`, `tool_name`, `args`, `tool_call_id`). Branch on `chunk.event`, then check each field for `None` before you read it.
- The first `MESSAGE` chunk is an echo of your input messages (role `user`). Skip it if you do not want to display it.
- With the default `LOW` granularity you get `MESSAGE` and `ERROR` chunks, plus `UPDATES` chunks that announce a pause.


The chunk fields and event types are in [StreamChunk model](#streamchunk-model). Tool failures and denials arrive as `ERROR` chunks with `data["status"]` `tool_failed` or `tool_denied`.

### Differentiate partial from complete messages

The `chunk.message.delta` field is a boolean flag:
- `delta=True`: The message is partial; you are receiving tokens as they arrive. Append to your display buffer. A delta carries only the new piece of reasoning as a `ReasoningBlock` in `content`, ahead of the text; append it to the reasoning you already show.
- `delta=False`: The message is complete; replace any streaming placeholder with the final version. Its reasoning block holds the full reasoning, not a piece.

Both cases use `chunk.message.text()` to get the text:

```python
async for chunk in app.astream(
    {"messages": [Message.text_message("Explain gravity.")]},
    config={"thread_id": "physics-session"}
):
    if chunk.event != StreamEvent.MESSAGE or not chunk.message:
        continue

    if chunk.message.delta:
        # Partial message: update the live display buffer
        display_buffer.append(chunk.message.text())
        update_ui_stream("".join(display_buffer))
    else:
        # Complete message: finalize
        final_text = chunk.message.text()
        show_final_message(final_text)
        display_buffer.clear()
```


### Control output detail with ResponseGranularity

`response_granularity` adds chunks: `PARTIAL` adds `STATE` chunks, `FULL` adds `UPDATES` progress chunks and a final summary chunk. The full table is in [Streaming](#response-granularity).

```python
async for chunk in app.astream(
    {"messages": [Message.text_message("Summarize our conversation.")]},
    config={"thread_id": "session-2"},
    response_granularity=ResponseGranularity.FULL,
):
    if chunk.event == StreamEvent.STATE and chunk.state:
        # Full state; useful for complex client-side state management
        print(f"Context: {len(chunk.state.context)} messages")
        print(f"Summary: {chunk.state.context_summary}")
    elif chunk.event == StreamEvent.MESSAGE and chunk.message:
        # Still get message tokens
        print(chunk.message.text(), end="", flush=True)
```


### Observe tool calls and progress

`UPDATES` chunks are only yielded with `ResponseGranularity.FULL`. When the graph invokes a tool, you receive:
1. An `UPDATES` chunk when the tool starts (status = "invoking_tool").
2. A `MESSAGE` chunk with the tool result (role = "tool").
3. An `ERROR` chunk with status `tool_failed` (or `tool_denied` when a policy blocked it) instead of a result when the call failed.

The producing node name is in `chunk.metadata.get("node")` for state chunks and `chunk.data.get("node")` for update and error chunks:

```python
from tenxgraph.core.state import StreamEvent

async for chunk in app.astream(
    {"messages": [Message.text_message("What is 15 * 23?")]},
    config={"thread_id": "calc-session"},
    response_granularity=ResponseGranularity.FULL,
):
    # Extract node name (present in most chunks)
    node = (chunk.metadata or {}).get("node") or (chunk.data or {}).get("node") or "unknown"

    if chunk.event == StreamEvent.UPDATES and chunk.data:
        # Tool lifecycle event
        status = chunk.data.get("status")
        tool_name = chunk.data.get("tool_name", "")
        if status == "invoking_tool":
            print(f"[{node}] Invoking {tool_name}...")

    elif chunk.event == StreamEvent.MESSAGE and chunk.message:
        # Text or tool result
        if chunk.message.role == "tool":
            print(f"[{node}] Tool result: {chunk.message.text()}")
        elif chunk.message.role == "user":
            continue
        else:
            print(chunk.message.text(), end="", flush=True)

    elif chunk.event == StreamEvent.ERROR and chunk.data:
        reason = chunk.data.get("reason", "unknown error")
        print(f"[{node}] Error: {reason}")
```

If your tools emit progress with `StreamEmitter`, `emit.progress()` and `emit.message()` arrive as `MESSAGE` chunks (visible at every granularity), `emit.error()` as an `ERROR` chunk, and `emit.update()` as an `UPDATES` chunk.


### Collect the full response

If you want to display tokens during the stream but also keep the final messages for later use (e.g., saving to a database), collect them as chunks arrive:

```python
from tenxgraph.core.state import StreamEvent, Message

async def stream_to_messages(
    app,
    input_messages: list[Message],
    thread_id: str
) -> list[Message]:
    """Run streaming and return the final messages."""
    final_messages: list[Message] = []
    seen: set[str] = set()

    async for chunk in app.astream(
        {"messages": input_messages},
        config={"thread_id": thread_id},
    ):
        if chunk.event != StreamEvent.MESSAGE or not chunk.message:
            continue

        # Skip partial deltas and the echoed user input
        if chunk.message.delta or chunk.message.role == "user":
            continue

        # Avoid duplicates by message ID
        msg_id = str(chunk.message.message_id)
        if msg_id in seen:
            continue

        seen.add(msg_id)
        final_messages.append(chunk.message)

    return final_messages

# Use it
messages = await stream_to_messages(
    app,
    [Message.text_message("Generate a report.")],
    thread_id="report-session"
)
# messages now contains all final messages from the run
```


### Stop a stream early

To cancel a running stream (e.g., if the user closes the chat connection), call `astop()` from another task:

```python
import asyncio
from tenxgraph.core.state import Message, StreamEvent

thread_id = "long-running-session"

async def run_stream():
    """Stream a long-running query."""
    async for chunk in app.astream(
        {"messages": [Message.text_message("Write a 5000-word essay on climate change.")]},
        config={"thread_id": thread_id},
    ):
        if chunk.event == StreamEvent.MESSAGE and chunk.message:
            print(chunk.message.text(), end="", flush=True)

async def stop_after_delay():
    """Request stop after 10 seconds."""
    await asyncio.sleep(10.0)
    result = await app.astop({"thread_id": thread_id})
    print(f"\nStop requested: {result}")

async def main():
    # Run both concurrently
    await asyncio.gather(
        run_stream(),
        stop_after_delay()
    )

asyncio.run(main())
```

The sync equivalent is `app.stop(config)` for non-async contexts.

#### Stop behavior

- The run checks for a stop before and after each node, and polls about every second while a node runs. A stop cancels the running node or tool and saves the thread as stopped (interrupted). See the [reference](/docs/reference/python/graph#stop--astop).
- `astop()` returns `{"ok": True, "running": True}` when a stop was recorded, or `{"ok": True, "running": False, "reason": "not-running"}` when the thread is idle or paused. It works without a checkpointer for a run in the same process.
- Leaving the `async for` loop early (`break`) also saves the thread as interrupted.


### Pause and resume with interrupts

#### Compile with interrupts

```python
app = graph.compile(
    checkpointer=checkpointer,
    interrupt_before=["review_node"],   # pause before this node
    interrupt_after=["approval_node"],  # pause after this node
)
```

#### Run until the pause

```python
async for chunk in app.astream(
    {"messages": [Message.text_message("Start the review workflow.")]},
    config={"thread_id": "review-workflow-1"},
):
    if chunk.event == StreamEvent.MESSAGE and chunk.message:
        print(chunk.message.text(), end="", flush=True)

# Graph is now paused before "review_node"
print("\nPaused. Human review happening...")
```

#### Resume after approval

On the same `thread_id`, call `astream()` or `ainvoke()` again with new input. The graph resumes from the pause point. (If the pause came from an `interrupt()` call inside a node, resume with `{"resume": value}` instead; see [Add human approval](/docs/build/human-approval#add-approval).)

```python
# Resume on the same thread
async for chunk in app.astream(
    {"messages": [Message.text_message("Approved. Continue with execution.")]},
    config={"thread_id": "review-workflow-1"},
):
    if chunk.event == StreamEvent.MESSAGE and chunk.message:
        print(chunk.message.text(), end="", flush=True)

print("\nWorkflow completed.")
```


### Handle errors in streams

Tool failures emit `StreamEvent.ERROR` chunks. `chunk.data` holds `status`, `reason`, `error`, `tool_name`, `tool_call_id` and `node`.

```python
async for chunk in app.astream(
    {"messages": input_messages},
    config={"thread_id": "error-demo"},
):
    if chunk.event == StreamEvent.ERROR and chunk.data:
        reason = chunk.data.get("reason", "unknown error")
        print(f"Error occurred: {reason}")

    elif chunk.event == StreamEvent.MESSAGE and chunk.message:
        print(chunk.message.text(), end="", flush=True)
```

`ERROR` chunks report tool failures; the model sees the failed result and the run goes on. A node exception, or the recursion limit, ends the stream by raising from the `async for` loop (after one `ERROR` chunk for the recursion limit), so wrap the loop in `try/except`.


### Complete example: streaming chat app

```python
import asyncio
from tenxgraph.core.graph import StateGraph, Agent, ToolNode
from tenxgraph.core.state import AgentState, Message, StreamEvent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils import ResponseGranularity, END

# Define a tool
def get_current_time() -> str:
    from datetime import datetime
    return datetime.now().isoformat()

# Build the graph
tool_node = ToolNode([get_current_time])
agent = Agent(
    model="gpt-4o",
    system_prompt=[
        {
            "role": "system",
            "content": "You are a helpful assistant. Use tools when the user asks for the time."
        }
    ],
    tool_node=tool_node,
)

graph = StateGraph()
graph.add_node("MAIN", agent)
graph.add_node("TOOL", tool_node)

def should_use_tools(state: AgentState) -> str:
    if state.context and state.context[-1].role == "assistant":
        if state.context[-1].tools_calls:
            return "TOOL"
    return END

graph.add_conditional_edges("MAIN", should_use_tools, {"TOOL": "TOOL", END: END})
graph.add_edge("TOOL", "MAIN")
graph.set_entry_point("MAIN")

# Compile and stream
app = graph.compile(checkpointer=InMemoryCheckpointer())

async def chat_session():
    """Multi-turn streaming conversation."""
    thread_id = "user-session-1"

    async def turn(user_input: str):
        """Run a single conversation turn."""
        print(f"\nYou: {user_input}")
        print("Assistant: ", end="", flush=True)

        async for chunk in app.astream(
            {"messages": [Message.text_message(user_input)]},
            config={"thread_id": thread_id},
            response_granularity=ResponseGranularity.LOW,
        ):
            if chunk.event == StreamEvent.MESSAGE and chunk.message:
                if chunk.message.role == "user":
                    continue  # skip the echoed input
                print(chunk.message.text(), end="", flush=True)

        print()  # newline

    # Run multiple turns
    await turn("Hello! What's your name?")
    await turn("What time is it right now?")
    await turn("Thanks for your help!")

asyncio.run(chat_session())
```

Output varies by model. Each turn prints the assistant text as it streams, and the second turn also runs the `get_current_time` tool before the final answer.


### Run it in production

Over HTTP the same events arrive as NDJSON from the stream endpoint, or over WebSocket. Apply the rate limit to streams, since each one holds a connection open, and note that a stop request is bound to the run it was sent for. See [Invoke and stream](/docs/serve/call-your-agent), [WebSockets](/docs/serve/call-your-agent#websockets) and [Rate limiting](/docs/serve/security/protect-the-server#rate-limiting).

## Transports

Streaming is available over multiple transport layers. Choose based on your deployment and client type:

### REST (NDJSON)

The HTTP `/v1/graph/stream` endpoint streams responses as newline-delimited JSON (NDJSON), one `StreamChunk` per line. Use this when you need a simple HTTP transport that works with any HTTP client (curl, fetch, axios) and no bidirectional connection.

See [Invoke and stream over REST](/docs/serve/call-your-agent) for details and examples.

### WebSocket (turn-based)

The WebSocket `/v1/graph/ws` endpoint streams individual `StreamChunk` frames over a persistent WebSocket connection. Use this for lower-latency bidirectional communication on one persistent connection.

See [WebSocket streaming](/docs/serve/call-your-agent#websockets) for configuration, authentication, and close codes.

### WebSocket (realtime audio)

The WebSocket `/v1/graph/live` endpoint is a provider-neutral audio-to-audio bridge: binary frames carry PCM16 audio and JSON frames carry control messages and events, not `StreamChunk` objects. Use it only if your agent is built for continuous audio I/O.

See [Realtime audio agent](/docs/build/media#realtime-audio) for integration details.

### AG-UI

The POST `/v1/ag-ui` endpoint implements the AG-UI (agentic UI) protocol for frameworks like CopilotKit. It streams events and tool results in the AG-UI format, and handles browser tool execution.

This transport is off unless `ag_ui.enabled` is set in your `10xgraph.json`, and needs the `ag-ui` extra (`pip install "10xgraph-api[ag-ui]"`).

## TypeScript client

From TypeScript, `TenxGraphClient.stream()` (HTTP) and `TenxGraphClient.wsStream()` (WebSocket) return async iterators of stream chunks, so you do not parse NDJSON or manage WebSocket frames yourself.

See [Stream responses in TypeScript](/docs/client/invoke-and-stream#stream) for code examples.

<a id="example"></a>

## Example: stream a travel agent and stop a run

This example streams a travel agent with `astream`, shows progress reported from inside a tool, and then stops a long run from another task with `astop`. Both scripts use Anthropic `claude-sonnet-5-5`.

### What you will build

A travel agent whose tool reports progress while it works, streamed to the terminal with `astream`. A second script starts a long run and stops it from another task with `astop`.

Both use Anthropic `claude-sonnet-5-5`.

### Key concepts

- `astream(input, config)`: async generator of `StreamChunk`.
- `StreamEvent`: `MESSAGE`, `STATE`, `UPDATES`, `ERROR`.
- `Message.delta`: true for partial text; the complete message arrives later with `delta=False`.
- `StreamEmitter`: injected into tools via a parameter named `emit`; methods `progress`, `message`, `update`, `error`.
- `astop(config)`: asks a running thread to stop; needs the run's `thread_id`. A run in the same process stops without a checkpointer; a run in another process needs one.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph/agentflow
pip install "10xgraph[anthropic]" python-dotenv
export ANTHROPIC_API_KEY=...

python examples/streaming/stream_agent.py
python examples/streaming/stop_stream.py
```

### How the code works

#### stream_agent.py

The tool takes an `emit` parameter. It is injected by name and hidden from the model's schema. It is a `StreamEmitter` under `astream()` and `None` under `ainvoke()`, so always guard it.

```python
async def search_flights(
    origin: str,
    destination: str,
    emit: StreamEmitter | None = None,
) -> str:
    """Search for flights between two cities."""
    for step in ("Contacting airlines", "Comparing prices", "Ranking results"):
        if emit:
            emit.progress(step, data={"route": f"{origin}-{destination}"})
        await asyncio.sleep(0.5)
```

Each `emit.progress(...)` call puts a chunk into the stream while the tool is still running, so the user sees activity during slow work.

The `show` function handles each chunk by its event and content:

```python
if chunk.event == StreamEvent.MESSAGE:
    msg = chunk.message
    if msg is None:
        # No Message attached: this is a tool progress chunk built by StreamEmitter.
        if chunk.data and chunk.data.get("status") == "tool_progress":
            print(f"\n[progress] {chunk.data['tool_name']}: {chunk.data['message']}")
    elif msg.delta:
        # Partial text from the model. Print it without a newline as it arrives.
        print(msg.text(), end="", flush=True)
```

Progress chunks have `event=message` with `message=None` and a `data` dict whose `status` is `tool_progress`. Partial model text has `delta=True`. Tool calls arrive as assistant messages with `tools_calls`, and tool output arrives as `role == "tool"` messages. A final non-delta assistant message repeats text already printed from the deltas, so the example skips it.

The loop itself is short:

```python
async for chunk in app.astream(inp, config={"thread_id": "stream-1"}):
    show(chunk)
```

#### stop_stream.py

The graph is compiled with a checkpointer. `astop()` stops a run in the same process through an in-process flag, and records the stop request on the thread through the checkpointer, so a run in another process sees it too:

```python
).compile(
    checkpointer=InMemoryCheckpointer(),
)

CONFIG = {"thread_id": "stop-demo"}  # astop() finds the run by this thread_id
```

One task consumes the stream while the main task waits five seconds and then asks it to stop:

```python
reader = asyncio.create_task(consume())
await asyncio.sleep(5)  # let a few tool calls happen

status = await app.astop(CONFIG)
```

A stop in the same process acts at once: the running node or tool call is cancelled and the thread is saved as stopped. A stop from another process is picked up within about a second (the run polls the flag while a node runs, and before and after each node). `astop` returns `{"ok": True, "running": True}` when a run was active, and `{"ok": True, "running": False, "reason": "not-running"}` if it had already ended. With no checkpointer and no run in this process it returns `{"ok": False, "reason": "no-checkpointer"}`.

#### Using a different model

Change `model="claude-sonnet-5-5"`, for example to `"gpt-5-mini"` (`10xgraph[openai]`, `OPENAI_API_KEY`) or `"gemini-2.5-flash"` (`10xgraph[google-genai]`, `GEMINI_API_KEY`).

### Full code

#### stream_agent.py

```python
"""Stream a ReactAgent run with astream() and read the StreamChunk events.

Text arrives as delta messages; a tool reports progress through an injected StreamEmitter.

Run: python examples/streaming/stream_agent.py   (needs ANTHROPIC_API_KEY)
"""

import asyncio

from dotenv import load_dotenv

from tenxgraph.core.state import Message, StreamChunk, StreamEmitter, StreamEvent
from tenxgraph.prebuilt.agent import ReactAgent

load_dotenv()

async def search_flights(
    origin: str,
    destination: str,
    # Injected by name: `emit` is hidden from the model's tool schema. It is a
    # StreamEmitter under astream() and None under ainvoke(), so always guard it.
    emit: StreamEmitter | None = None,
) -> str:
    """Search for flights between two cities."""
    for step in ("Contacting airlines", "Comparing prices", "Ranking results"):
        if emit:
            emit.progress(step, data={"route": f"{origin}-{destination}"})
        await asyncio.sleep(0.5)
    return f"Cheapest {origin} to {destination}: $212 nonstop, departs 08:15."

app = ReactAgent(
    model="claude-sonnet-5-5",
    system_prompt=[{"role": "system", "content": "You are a travel assistant. Be brief."}],
    tools=[search_flights],
).compile()

def show(chunk: StreamChunk) -> None:
    # chunk.event is one of StreamEvent.MESSAGE / STATE / UPDATES / ERROR.
    if chunk.event == StreamEvent.MESSAGE:
        msg = chunk.message
        if msg is None:
            # No Message attached: this is a tool progress chunk built by StreamEmitter.
            if chunk.data and chunk.data.get("status") == "tool_progress":
                print(f"\n[progress] {chunk.data['tool_name']}: {chunk.data['message']}")
        elif msg.delta:
            # Partial text from the model. Print it without a newline as it arrives.
            print(msg.text(), end="", flush=True)
        elif msg.role == "assistant" and msg.tools_calls:
            names = [call["function"]["name"] for call in msg.tools_calls]
            print(f"\n[model asked for tools: {names}]")
        elif msg.role == "tool":
            print(f"[tool result] {msg.text()}")
        # A final non-delta assistant message repeats the text already printed from
        # the deltas, so it is skipped here.
    elif chunk.event == StreamEvent.ERROR:
        print(f"\n[error] {chunk.data}")

async def main() -> None:
    async with app:
        inp = {"messages": [Message.text_message("Find me a flight from Oslo to Rome.")]}
        async for chunk in app.astream(inp, config={"thread_id": "stream-1"}):
            show(chunk)
        print()

if __name__ == "__main__":
    asyncio.run(main())
```

#### stop_stream.py

```python
"""Stop a running stream from outside with astop().

A second task requests the stop for the same thread_id. A run in the same process
stops at once: the running node is cancelled and the thread is saved as stopped.

Run: python examples/streaming/stop_stream.py   (needs ANTHROPIC_API_KEY)
"""

import asyncio

from dotenv import load_dotenv

from tenxgraph.core.state import Message, StreamEvent
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer

load_dotenv()

async def slow_lookup(topic: str) -> str:
    """Look up one fact about a topic. Slow."""
    await asyncio.sleep(2)
    return f"Fact about {topic}: it is interesting."

app = ReactAgent(
    model="claude-sonnet-5-5",
    system_prompt=[
        {
            "role": "system",
            "content": "Call slow_lookup once for each of ten different topics, one at a time.",
        }
    ],
    tools=[slow_lookup],
).compile(
    # astop() stops a run in this process through an in-process flag, and records the
    # request through the checkpointer so a run in another process sees it too.
    checkpointer=InMemoryCheckpointer(),
)

CONFIG = {"thread_id": "stop-demo"}  # astop() finds the run by this thread_id

async def consume() -> None:
    inp = {"messages": [Message.text_message("Tell me facts about ten topics.")]}
    async for chunk in app.astream(inp, config=CONFIG):
        if chunk.event == StreamEvent.MESSAGE and chunk.message and not chunk.message.delta:
            print(f"{chunk.message.role}: {chunk.message.text()[:80]}")
    print("stream ended")

async def main() -> None:
    async with app:
        reader = asyncio.create_task(consume())
        await asyncio.sleep(5)  # let a few tool calls happen

        status = await app.astop(CONFIG)
        # {"ok": True, "running": True} when a run was active;
        # {"ok": True, "running": False, "reason": "not-running"} if it already ended.
        print("stop requested:", status)

        await reader

if __name__ == "__main__":
    asyncio.run(main())
```

Source on GitHub: [examples/streaming](https://github.com/10xGraph/10xGraph/tree/main/agentflow/examples/streaming)

### Expected output

Illustrative; text and timing will vary.

```text
[model asked for tools: ['search_flights']]
[progress] search_flights: Contacting airlines
[progress] search_flights: Comparing prices
[progress] search_flights: Ranking results
[tool result] Cheapest Oslo to Rome: $212 nonstop, departs 08:15.
The cheapest option is a $212 nonstop flight at 08:15.
```

## Related pages

### Related concepts

- [State and messages](/docs/build/graphs#state-and-messages): The data structures carried in `StreamChunk`
- [Agents and tools](/docs/build/agents#agents-and-tools): How agents emit messages during execution
- [Serving agents](/docs/serve#how-serving-works): Request lifecycle and the API server execution model

### Related guides

- [Add human approval](/docs/build/human-approval#add-approval): Use the `interrupt()` function for human-in-the-loop patterns.
- [Set up checkpointing](/docs/serve/data/checkpointing#set-up): Choose a checkpointer for production persistence.
- [Streaming](#why-stream): chunk model, granularity and transports.

### Next steps

- [Quickstart](/docs/get-started/first-agent#example): the non-streaming version.
- [Tools](/docs/build/tools#example): injected parameters and client-side tools.
- [Graph basics](/docs/build/graphs#example): how the graph routes between nodes.
