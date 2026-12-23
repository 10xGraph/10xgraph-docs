---
title: Errors, limits and retries
seoTitle: "Errors, limits and retries in graph runs"
description: "10xGraph errors and limits: GraphError, NodeError and storage errors, timeouts, recursion limits, retries, fallback models, circuit breaker and client errors."
updated: "2026-12-23"
order: 400
section: "Build"
group: "Reliability"
faq:
  - q: How do I retry a failed node?
    a: Set retry_config on your Agent. LLM calls that fail with a transient error (429, 500, 502, 503, 529, or a connection or timeout error) retry with exponential back-off; other errors surface immediately.
  - q: What causes a GraphRecursionError?
    a: The default recursion limit is 25 steps. Each node execution counts as one step. Increase it when invoking, or redesign your graph to use fewer steps per run.
  - q: What should I do about StaleStateError?
    a: This is a write conflict when two runs update the same thread simultaneously. The API returns HTTP 409. Reload the latest state and retry, or serialize access to the thread.
  - q: "How do I fall back to a model from a different provider?"
    a: "Pass a (model, provider) tuple in fallback_models, for example (\"gpt-5-mini\", \"openai\"). A plain string reuses the primary agent's provider, so a bare \"gpt-5-mini\" on a Claude agent would be sent to Anthropic."
  - q: "Which errors are retried?"
    a: "HTTP status codes in RetryConfig.retryable_status_codes (429, 500, 502, 503, 529 by default) and connection or timeout errors. Any other error skips the remaining retries for that model and moves straight to the next fallback."
  - q: "What does the circuit breaker do?"
    a: "When circuit_breaker_enabled is true, consecutive failed attempt cycles for a (provider, model) pair open its circuit. While it is open the agent skips that model and goes to the next fallback, until circuit_breaker_reset_timeout passes and one trial call is allowed."
  - q: "How do I stop an agent that loops forever?"
    a: "Set recursion_limit in the run config (default 25). When the step count is reached, the graph raises GraphRecursionError, which you can catch."
---

This page covers what goes wrong in a graph run and how to bound it: the exception types, the limits on steps, time, size and cost, retries and fallback models for model calls, and what callers see over a stream or the REST API. It ends with a runnable retry, fallback and recursion-limit example.

## On this page

- [The error model](#the-error-model)
- [Exception taxonomy](#exception-taxonomy)
- [Limits](#limits)
- [Retry and fallback behavior](#retry-and-fallback-behavior)
- [Error recovery in streams](#error-recovery-in-streams)
- [HTTP API error responses](#http-api-error-responses)
- [Example: retries, fallback models and a recursion limit](#retries-and-fallbacks)

## The error model

Graph execution raises structured exceptions when nodes fail, storage operations conflict, or limits are exceeded. Model calls retry transient errors (see [What gets retried](#what-gets-retried)); everything else is raised to the caller.

## Exception taxonomy

Graph-level exceptions (`GraphError`, `NodeError`, `NodeTimeoutError`, `GraphRecursionError`) live in `tenxgraph.core.exceptions`. Storage exceptions derive from `StorageError`, a separate base. Both bases carry an error code, a human-readable message, and a structured context dictionary.

### Graph and node errors

**GraphError** is the base exception for graph-related failures. It includes:
- `message`: Human-readable description
- `error_code`: Unique code (e.g., `GRAPH_000`)
- `context`: Dictionary with extra details (node name, input size, etc.)

**NodeError** is raised when a node fails to execute. This includes tool errors, user code exceptions inside a custom node, and LLM call failures that cannot be retried. The exception includes the node name in context so you can see which step failed.

**GraphRecursionError** occurs when the graph exceeds its recursion limit (default 25 steps). This is a safety mechanism to prevent infinite loops. Each node execution counts as one step, including a `ToolNode` run.

### What clients see

For an exception that is not one of 10xGraph's own, the text a client sees (the stream `ERROR` chunk `reason` and `state.error`) shows only the exception type, for example `ConnectionError`. The full text stays in the server logs. 10xGraph's own errors keep their message. The `context` of an exception is redacted in logs, but `err.context` in your code keeps the real values.

### Timeout errors

**NodeTimeoutError** (a subclass of `NodeError`) is raised when a node or tool execution exceeds its timeout. Without a bound, a hanging tool (a half-open socket in an MCP server, a custom tool that never returns, a database query with no read timeout) blocks the entire graph forever. The recursion limit never trips because no step completes.

Timing out the node converts that indefinite hang into a reportable error. Timeouts are off until you set them; see [Timeouts](#timeouts).

### Storage, resume and other errors

Storage failures derive from `StorageError`: `TransientStorageError` (retryable; `PgCheckpointer` retries connection drops itself first), `SerializationError`, `SchemaVersionError`, `StaleStateError` (two runs wrote the same thread; the API answers 409, reload and retry) and `ResourceNotFoundError`. A bad resume raises one of the `INTERRUPT_00x` errors (see [Interrupts](/docs/build/human-approval#bind-a-resume-to-its-interrupt)). The full list with codes is in [Error codes](/docs/reference/error-codes).

## Limits

### Recursion limit

The default recursion limit is 25 steps. Each node execution counts as one step. An Agent node and a `ToolNode` each count, so one model call plus one round of tool calls is two steps.

Legitimate multi-turn flows (a ReAct loop with several tool rounds, for example) can exceed it. Increase it per call:

```python
result = graph.invoke(
    {"messages": [...]},
    config={"thread_id": "t1", "recursion_limit": 50},
)
```

When the limit is hit, the run raises `GraphRecursionError`.

### Bounding cost

10xGraph has no per-run token budget and no cost cap, by design. These are the bounds that exist:

- **`recursion_limit`** caps the number of steps in one run (default 25). A run cannot loop forever, so in a typical agent loop (one model call per agent step) this is the run-level bound on model calls. A step you write yourself can call a model more than once, and the limit does not count those calls.
- **`max_tokens`** in the agent's `llm_kwargs` caps the output of each model call.
- **`node_timeout` and `tool_timeout`** bound how long one node or tool may run (see [Timeouts](#timeouts)).
- **Context managers** (`MessageContextManager`, `SummaryContextManager`) keep the input from growing every turn. See [Context management](/docs/build/context).
- **On the API server**, rate limits and the request size limits bound how much work one client can start.

Token usage is recorded per message. When the provider returns it, each assistant message carries `msg.usages`, a `TokenUsages` with `prompt_tokens`, `completion_tokens`, `total_tokens`, `reasoning_tokens`, `cache_read_input_tokens` and `cache_creation_input_tokens`. Read it from the messages in a result:

```python
result = graph.invoke(
    {"messages": [Message.text_message("Summarize the report")]},
    config={"thread_id": "t1", "recursion_limit": 15},
)

used = 0
for msg in result["messages"]:
    if msg.usages:
        used += msg.usages.total_tokens
        print(msg.message_id, msg.usages.prompt_tokens, msg.usages.completion_tokens)
print("tokens in this result:", used)
```

In a stream, the assistant message that ends each model call carries `usages` as well, so you can add it up as chunks arrive. The messages saved to the thread keep their `usages`, so you can total a thread later from the checkpointer. The same numbers go to your publishers: the LLM span's END event carries `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_creation_tokens` and `reasoning_tokens`. See [Streaming LLM spans](/docs/reference/python/publishers#llm-span-events).

To enforce a cap of your own, such as a token ceiling per user per day, keep the running total where you keep user data (a database, Redis) and check it before you start a run. Inside a run, a conditional edge can read `usages` from `state.context` and route to `END` when your threshold is passed.

### Timeouts

Neither timeout has a default. Set them to turn them on. A value you set applies to both invoke and stream:

| Config key | Default | Applies to |
|---|---|---|
| `node_timeout` | None (no limit) | One node execution |
| `tool_timeout` | None (no limit) | One tool call |

Set them per run. `None` or `0` means no limit. A timed-out node raises `NodeTimeoutError`:

```python
result = graph.invoke(
    {"messages": [...]},
    config={"thread_id": "t1", "node_timeout": 120, "tool_timeout": 60},
)
```

Defaults are in `tenxgraph/utils/constants.py`.

#### LLM stream idle timeout

A provider request has an overall timeout (600 seconds by default), but a stream that connects and then stops sending would wait that whole time. `stream_idle_timeout` bounds the wait for the next chunk. It has no default: nothing changes until you set it, in one of three places. The first one that is set wins:

1. Per agent, as a keyword argument that goes into `llm_kwargs`: `Agent(model="gpt-4o", stream_idle_timeout=30)`.
2. For the whole process: `set_default_stream_idle_timeout(30)` from `tenxgraph.core.llm` (pass `None` to clear it). It raises `ValueError` for a value that is not positive.
3. The environment variable `TENXGRAPH_LLM_STREAM_IDLE_TIMEOUT`, in seconds. A value that is not a positive number is ignored with a warning.

```python
from tenxgraph.core.graph import Agent
from tenxgraph.core.llm import set_default_stream_idle_timeout

set_default_stream_idle_timeout(45)                      # process default
agent = Agent(model="gpt-4o", stream_idle_timeout=20)    # this agent only
```

When a stream goes quiet for longer than the limit, 10xGraph closes the stream and raises `LLMStreamIdleTimeoutError` (error code `LLM_STREAM_IDLE_TIMEOUT_000`, with `stream_idle_timeout` in its context) from `tenxgraph.core.exceptions`. It is a subclass of `NodeTimeoutError`, so code that already handles node timeouts catches it. It applies to streaming calls on all four converters (OpenAI Chat Completions, OpenAI Responses, Anthropic and Google GenAI).

With `stream_idle_timeout` set, a stall before the first chunk is retried and can fall back to the next model like a connect timeout; a stall after any chunk raises `LLMStreamIdleTimeoutError` and is not retried, so streamed output is never duplicated.

### Parallel tool calls

When a model returns several tool calls in one message, the tool node runs them in parallel, at most 10 at a time. Set a different cap with `config["max_parallel_tool_calls"]` or the `TENXGRAPH_MAX_PARALLEL_TOOL_CALLS` environment variable (the config key wins). A value that is not an integer of at least 1 logs a warning and falls back to 10.

Checkpointer list calls return at most 1000 items per call; see [Checkpointers](/docs/reference/python/checkpointers).

### Tool failures and bad tool arguments

- **Unexpected tool errors are hidden from the model.** If a local or MCP tool raises, the model receives `Tool '<name>' failed with an internal error (reference <ref>)`. The full error and the same reference go to the server log, so an operator can match a user report to the failure. A raised `ValueError` is not shown verbatim either. To give the model a message it should act on, return it from the tool as a string. Tool timeouts, "Tool not found" and argument errors still reach the model.
- **Invalid tool arguments return a retryable error.** If the model's arguments are not a valid JSON object (for example, the response was cut off), the tool does not run. The model gets "Tool call arguments were not valid JSON (they may have been cut off). Call the tool again with a complete JSON object." and can try again.
- **`tools_tags` is enforced when the tool runs.** If an `Agent` is built with `tools_tags`, the tool node records which tools the model was shown and answers a call to any other tool with "Tool '<name>' not found." Hiding a tool from the model also stops it being executed.

### Per-turn loop counters

Round, iteration and retry budgets (such as `max_rounds` or `max_attempts` on the prebuilt agents) count one turn, not the whole thread. They are cleared when a new turn starts on a thread whose previous run finished. A resumed (paused) run keeps them. If you write your own multi-agent loop that keeps a counter in `internal_data`, register its key with `register_per_turn_key("my_counter")` from `tenxgraph.core.state.execution_state` at import time so it gets the same reset.

### Request size (API server)

The API server limits each request (message count, blocks per message, total text, nesting depth, keys and items in client dicts, total body size) and answers 422 over a limit. Model and tool text is cleaned of NUL and lone surrogates instead of refused. See [Request size limits](/docs/reference/rest-api/overview#request-size-limits).

### State and message size

There is no enforced maximum state size, but each state snapshot is persisted to the checkpointer. Storing very large state (gigabytes of uncompressed text) will stress your database. Trim context regularly with `MessageContextManager` or `SummaryContextManager` to keep state size reasonable. See [Context management](/docs/build/context).

## Retry and fallback behavior

The `Agent` class accepts `retry_config` and `fallback_models` parameters to control LLM call retry and fallback logic.

### RetryConfig

`RetryConfig` (a frozen pydantic model) controls retry behavior:

```python
from tenxgraph.core.graph import Agent, RetryConfig

retry = RetryConfig(
    max_retries=3,               # 3 retry attempts for the primary model
    initial_delay=1.0,           # Start with 1 second delay
    max_delay=30.0,              # Cap delay at 30 seconds
    backoff_factor=2.0,          # Double delay after each retry (1s, 2s, 4s, 8s...)
    retryable_status_codes=frozenset({429, 500, 502, 503, 529}),  # Retryable HTTP codes
    circuit_breaker_enabled=False,   # Optional: track failures per model
    circuit_breaker_threshold=5,     # Open circuit after 5 consecutive failures
    circuit_breaker_reset_timeout=30.0,  # Try again after 30 seconds
)

agent = Agent(
    model="openai/gpt-4o",
    retry_config=retry
)
```

Retries are on by default with `RetryConfig()` (3 retries, 1s initial delay, 2x backoff). Pass `retry_config=False` to disable them.

To cap in-flight calls per provider in one process or across processes through Redis, see `max_concurrent_calls` and `distributed_max_concurrent_calls` in [Configure an agent](/docs/build/agents).

### What gets retried

LLM calls retry on:
- HTTP status codes 429 (rate limit), 500 (server error), 502/503 (gateway/service unavailable), 529 (provider overloaded)
- Connection-level errors (`ConnectionError`, `TimeoutError`, `OSError`) and exceptions whose class name contains `timeout`, `connection` or `unavailable`

A 429 that reports a permanent quota or spend cap is not retried, and a `Retry-After` longer than `max_delay` skips to the next fallback.

### What does not retry

Anything outside the retryable set surfaces immediately:
- 401/403 (authentication/authorization failure): Fix credentials or permissions
- 404 (model not found): Use a valid model name
- User code exceptions in a custom node: Fix the code

### Fallback models

If retries are exhausted on the primary model, try fallbacks:

```python
agent = Agent(
    model="openai/gpt-4o",
    fallback_models=["gpt-4o-mini", ("gemini-2.0-flash", "google")],
    retry_config=RetryConfig(max_retries=2),
)
```

Fallback occurs after `max_retries` on the current model. Each entry is a model name or a `(model, provider)` tuple. Each fallback gets its own retry budget.

### Circuit breaker

The circuit breaker is off by default. When enabled, it tracks consecutive failures per (provider, model) pair. After `circuit_breaker_threshold` failures (default 5), the circuit opens and that model is skipped for `circuit_breaker_reset_timeout` (default 30s). This avoids repeatedly hammering a known-dead provider:

```python
retry = RetryConfig(
    circuit_breaker_enabled=True,
    circuit_breaker_threshold=3,
    circuit_breaker_reset_timeout=60.0,
)
```

## Error recovery in streams

When a run fails while you stream it with `astream()`, the stream first yields a `StreamChunk` with `event=StreamEvent.ERROR` and the failure text in `chunk.data["reason"]`, and then the original exception is raised. Wrap the loop in `try/except` to handle the exception type:

```python
from tenxgraph.core.exceptions import GraphRecursionError, NodeError, StaleStateError
from tenxgraph.core.state import Message, StreamEvent

try:
    async for chunk in app.astream(
        {"messages": [Message.text_message("Hello")]},
        config={"thread_id": "t1"},
    ):
        if chunk.event == StreamEvent.ERROR:
            print("run failed:", chunk.data["reason"])
except StaleStateError:
    # Another run updated this thread. Reload the thread and retry.
    ...
except GraphRecursionError:
    # Raise recursion_limit or simplify the graph.
    ...
except NodeError as e:
    print(e.error_code, e.message)
    raise
```

On failure, the error is recorded in the state and the state is persisted before the exception propagates.

## HTTP API error responses

The REST API maps these exceptions to HTTP statuses (409 for `StaleStateError`, a busy thread or a mismatched resume; 422 for validation; 503 for `TransientStorageError`). The status table and error body are in [HTTP status codes](/docs/reference/rest-api/overview#http-status-codes).

<a id="retries-and-fallbacks"></a>
## Example: retries, fallback models and a recursion limit

Model providers return 429s and 5xx errors, and agents sometimes loop without finishing. This example covers both. The first script answers on Anthropic `claude-sonnet-5-5`, retries transient failures, and fails over to OpenAI `gpt-5-mini` and then Gemini `gemini-2.5-flash`. The second needs no API key and shows `recursion_limit` stopping a runaway loop.

### What you will build

An agent that answers support questions on Anthropic `claude-sonnet-5-5`, retries transient failures with exponential backoff, and fails over to OpenAI `gpt-5-mini` and then Gemini `gemini-2.5-flash` if Anthropic stays down. A circuit breaker keeps the agent from hammering a provider that is already failing.

A second script, which needs no API key, shows the other half of resilience: capping a runaway loop with `recursion_limit` and handling the exceptions the library raises.

### Key concepts

- `RetryConfig`: `max_retries`, `initial_delay`, `backoff_factor`, `max_delay`, `retryable_status_codes`, and the circuit breaker fields `circuit_breaker_enabled`, `circuit_breaker_threshold`, `circuit_breaker_reset_timeout`.
- `retry_config=` on `ReactAgent` / `Agent`: `True` (default) uses `RetryConfig()`, `False` or `None` turns retries off.
- `fallback_models=`: ordered list of `"model"` strings (same provider as the primary) or `(model, provider)` tuples (any provider).
- `recursion_limit`: a run-config key that caps node steps.
- `tenxgraph.core.exceptions`: `GraphError` (base), `GraphRecursionError`, `NodeError`, `NodeTimeoutError`, `StorageError` and others. Each has `error_code`, `context` and `to_dict()`.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph/agentflow
pip install "10xgraph[anthropic,openai,google-genai]" python-dotenv
export ANTHROPIC_API_KEY="..."
export OPENAI_API_KEY="..."
export GEMINI_API_KEY="..."

python examples/resilience/retry_and_fallback.py
python examples/resilience/recursion_limit.py
```

`recursion_limit.py` needs only `pip install 10xgraph`. You only need keys for fallback providers you expect to reach.

### How the code works

#### `retry_and_fallback.py`

**Retry order.** For each LLM call the agent builds the attempt list: the primary model, then each fallback in order. For one model it makes up to `max_retries + 1` calls. After a retryable error it sleeps `initial_delay * backoff_factor ** n`, capped at `max_delay`.

```python
retry_config = RetryConfig(
    max_retries=2,  # up to 3 calls per model: 1 try + 2 retries
    initial_delay=1.0,  # wait 1s, then 2s (delay * backoff_factor ** n)
    backoff_factor=2.0,
    max_delay=20.0,  # cap on any single wait
    retryable_status_codes=frozenset({429, 500, 502, 503, 529}),  # the default set
```

With these settings the waits are 1 s, then 2 s. When a model runs out of retries, or raises an error that is not retryable (a 400 or 401, for example), the agent moves to the next model at once. If every model fails, the last exception is re-raised as the provider SDK raised it.

**Circuit breaker.**

```python
    circuit_breaker_enabled=True,
    circuit_breaker_threshold=3,
    circuit_breaker_reset_timeout=60.0,
)
```

Each `(provider, model)` pair gets a breaker, stored on the agent instance so its state lasts across calls. One failed attempt cycle counts as one failure. After `circuit_breaker_threshold` failures in a row the circuit opens and the agent skips that model without calling it. After `circuit_breaker_reset_timeout` seconds one trial call is allowed. Success closes the circuit, and another failure opens it again. The breaker is off by default.

**Fallback models across companies.**

```python
    agent = ReactAgent(
        model="claude-sonnet-5-5",
        system_prompt=[{"role": "system", "content": "You are a support assistant."}],
        tools=[get_ticket_status],
        retry_config=retry_config,
        # A bare string inherits the PRIMARY model's provider, so "gpt-5-mini" alone would be
        # sent to Anthropic. To cross companies, give a (model, provider) tuple.
        fallback_models=[
            ("gpt-5-mini", "openai"),
            ("gemini-2.5-flash", "google"),
        ],
    )
```

The provider for the primary model is detected from its name. A fallback given as a plain string inherits that provider, which is only right within one company. The tuple form is `(model, provider)` with provider `"openai"`, `"google"` or `"anthropic"`. The fallback client is created on first use, so the OpenAI and Google SDKs are only needed if a fallback is actually reached. Fallbacks also reuse the primary agent's `base_url`, so do not combine them with a custom endpoint unless it serves every model in the list.

**Error handling.**

```python
    except GraphError as exc:
        # Library errors carry a code and context you can log or return from an API.
        print("graph error:", exc.to_dict())
    except Exception as exc:
        print("all models failed:", type(exc).__name__, exc)
    finally:
        await graph.aclose()
```

Library errors derive from `GraphError`. Provider errors that survive every fallback come through unchanged. `aclose()` in `finally` releases the graph either way.

#### `recursion_limit.py`

No LLM is called. The graph is two plain nodes that route back and forth, which is what a confused agent loop looks like.

```python
def route(state: LoopState) -> str:
    # A real agent would stop when the task is done. This one never is.
    return "THINK"
```

The conditional edge always returns `"THINK"`, so the run never reaches `END`.

```python
    config = {"thread_id": "loop-1", "recursion_limit": 6}
    try:
        await app.ainvoke(inputs, config)
    except GraphRecursionError as exc:
        print("stopped by recursion limit")
        print("  code:   ", exc.error_code)  # RECURSION_001
        print("  context:", exc.context)  # max_steps, current_step, current_node
        print("  dict:   ", exc.to_dict())  # structured form, safe to return from an API
```

`recursion_limit` counts node steps (default 25). Lower it for cheap, fast failure. `GraphRecursionError` carries `max_steps`, `current_step` and `current_node`. The library also logs these errors with a traceback at ERROR level, so expect log noise.

```python
    try:
        await app.ainvoke(inputs, {"thread_id": "loop-2", "recursion_limit": 4})
    except GraphError as exc:
        print("caught as GraphError:", type(exc).__name__, "-", exc.message)
```

One `except GraphError` catches any library error.

```python
    saved = await app._checkpointer.aget_state({"thread_id": "loop-1", "user_id": "anonymous"})
    print("attempts recorded before the stop:", saved.attempts if saved else None)
```

The checkpointer keeps the state saved before the stop. The script reads it back from the private `_checkpointer` attribute.

### Full code

#### retry_and_fallback.py

```python
"""Keep an agent answering when its LLM provider fails.

Primary model is Anthropic. RetryConfig retries transient errors with exponential
backoff and adds a circuit breaker. fallback_models switches to OpenAI, then Google.
Run: python examples/resilience/retry_and_fallback.py
"""

import asyncio

from dotenv import load_dotenv

from tenxgraph.core.exceptions import GraphError
from tenxgraph.core.graph import RetryConfig
from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer

load_dotenv()

def get_ticket_status(ticket_id: str) -> str:
    """Return the status of a support ticket."""
    return f"Ticket {ticket_id} is open and assigned to the billing team."

retry_config = RetryConfig(
    max_retries=2,  # up to 3 calls per model: 1 try + 2 retries
    initial_delay=1.0,  # wait 1s, then 2s (delay * backoff_factor ** n)
    backoff_factor=2.0,
    max_delay=20.0,  # cap on any single wait
    retryable_status_codes=frozenset({429, 500, 502, 503, 529}),  # the default set
    # Circuit breaker, tracked per (provider, model) on this agent. After 3 failed
    # attempt cycles in a row the model is skipped for 60s, so a dead provider is not
    # retried on every request. After 60s one trial call is allowed.
    circuit_breaker_enabled=True,
    circuit_breaker_threshold=3,
    circuit_breaker_reset_timeout=60.0,
)

async def main() -> None:
    agent = ReactAgent(
        model="claude-sonnet-5-5",
        system_prompt=[{"role": "system", "content": "You are a support assistant."}],
        tools=[get_ticket_status],
        retry_config=retry_config,
        # A bare string inherits the PRIMARY model's provider, so "gpt-5-mini" alone would be
        # sent to Anthropic. To cross companies, give a (model, provider) tuple.
        fallback_models=[
            ("gpt-5-mini", "openai"),
            ("gemini-2.5-flash", "google"),
        ],
    )

    graph = agent.compile(checkpointer=InMemoryCheckpointer())
    config = {"thread_id": "ticket-7", "user_id": "demo-user"}
    try:
        result = await graph.ainvoke(
            {"messages": [Message.text_message("What is the status of ticket T-884?")]},
            config,
        )
        print("assistant:", result["messages"][-1].text())
    except GraphError as exc:
        # Library errors carry a code and context you can log or return from an API.
        print("graph error:", exc.to_dict())
    except Exception as exc:
        # When the primary and every fallback fail, the LAST provider's exception is
        # re-raised unchanged (an SDK error such as openai.APIStatusError or a
        # google.genai error). Handle it here, or let the caller retry later.
        print("all models failed:", type(exc).__name__, exc)
    finally:
        await graph.aclose()

if __name__ == "__main__":
    asyncio.run(main())
```

#### recursion_limit.py

```python
"""Stop a runaway graph with recursion_limit and catch GraphRecursionError.

No LLM is called: the graph is two plain nodes that route back and forth forever,
which is what a confused agent loop looks like. Also shows the library exception
hierarchy. Run: python examples/resilience/recursion_limit.py
"""

import asyncio

from tenxgraph.core.exceptions import GraphError, GraphRecursionError
from tenxgraph.core.graph import StateGraph
from tenxgraph.core.state import AgentState, Message
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils import END

class LoopState(AgentState):
    attempts: int = 0

def think(state: LoopState) -> LoopState:
    state.attempts += 1
    return state

def act(state: LoopState) -> Message:
    return Message.text_message(f"attempt {state.attempts}: not done yet", role="assistant")

def route(state: LoopState) -> str:
    # A real agent would stop when the task is done. This one never is.
    return "THINK"

def build_graph():
    graph = StateGraph(LoopState())
    graph.add_node("THINK", think)
    graph.add_node("ACT", act)
    graph.add_edge("THINK", "ACT")
    graph.add_conditional_edges("ACT", route, {"THINK": "THINK", END: END})
    graph.set_entry_point("THINK")
    return graph.compile(checkpointer=InMemoryCheckpointer())

async def main() -> None:
    app = build_graph()
    inputs = {"messages": [Message.text_message("solve it")]}

    # recursion_limit counts node steps (default 25). Lower it for cheap, fast failure.
    config = {"thread_id": "loop-1", "recursion_limit": 6}
    try:
        await app.ainvoke(inputs, config)
    except GraphRecursionError as exc:
        print("stopped by recursion limit")
        print("  code:   ", exc.error_code)  # RECURSION_001
        print("  context:", exc.context)  # max_steps, current_step, current_node
        print("  dict:   ", exc.to_dict())  # structured form, safe to return from an API

    # Every library error derives from GraphError, so one handler can catch them all.
    try:
        await app.ainvoke(inputs, {"thread_id": "loop-2", "recursion_limit": 4})
    except GraphError as exc:
        print("caught as GraphError:", type(exc).__name__, "-", exc.message)

    # The checkpointer still holds the work done before the stop.
    saved = await app._checkpointer.aget_state({"thread_id": "loop-1", "user_id": "anonymous"})
    print("attempts recorded before the stop:", saved.attempts if saved else None)

    await app.aclose()

if __name__ == "__main__":
    asyncio.run(main())
```

Source on GitHub: [examples/resilience](https://github.com/10xGraph/10xGraph/tree/main/agentflow/examples/resilience)

### Expected output

Illustrative. `recursion_limit.py` printed this when run locally (log lines omitted):

```text
stopped by recursion limit
  code:    RECURSION_001
  context: {'max_steps': 6, 'current_step': 6, 'current_node': 'ACT'}
  dict:    {'error_type': 'GraphRecursionError', 'error_code': 'RECURSION_001', ...}
caught as GraphError: GraphRecursionError - Graph execution exceeded recursion limit: 4
attempts recorded before the stop: 3
```

`retry_and_fallback.py` prints one line when it works:

```text
assistant: Ticket T-884 is open and assigned to the billing team.
```

### Using a different model

Change the `model` string and the first tuple entries. For example `model="gpt-5-mini"` with `pip install "10xgraph[openai]"`, and fallbacks `[("claude-sonnet-5-5", "anthropic"), ("gemini-2.5-flash", "google")]`.

### Next steps

- [Graceful shutdown](/docs/serve/deploy#graceful-shutdown-example): finish and flush work when the process is told to stop.
- [Human in the loop](/docs/build/human-approval#example): pause risky steps for approval.
- [Context management](/docs/build/context#example): keep long conversations under the token limit.

## Related pages

- [Checkpointing and threads](/docs/serve/data/checkpointing): Thread isolation and durability
- [Durability and concurrency](/docs/serve/data/checkpointing#durability-and-concurrency): Handling conflicts and concurrent access
- [Memory](/docs/serve/data/checkpointing#hot-and-cold-state): How PgCheckpointer stores state
- [Interrupts](/docs/build/human-approval): Pausing and resuming execution
