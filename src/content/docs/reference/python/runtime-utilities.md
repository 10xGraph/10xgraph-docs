---
title: "Runtime utilities"
seoTitle: "Python runtime utilities reference"
description: "tenxgraph.utils helpers: graceful shutdown, secret redaction, sync or async calls, metrics, plus BackgroundTaskManager, ID generators and StreamEmitter."
order: 180
group: "Python library"
section: "Reference"
updated: "2026-12-23"
---

The `tenxgraph.utils` package holds the small helpers that 10xGraph applications use around the graph: graceful shutdown on SIGINT and SIGTERM, secret redaction for logs, calling sync or async functions, converting state to LLM message dicts, reading `@tool` metadata, and in-process metrics with optional OpenTelemetry export.

It also covers three runtime services: the [background task manager](#background-tasks), [ID generators](#id-generator) and [`StreamEmitter`](#stream-emitter) for live tool updates.

## On this page

- [Graceful shutdown](#graceful-shutdown)
- [Logging and secret redaction](#logging-and-secret-redaction)
- [Async and sync calling](#async-and-sync-calling)
- [Message conversion](#message-conversion)
- [Tool metadata](#tool-metadata)
- [Metrics instrumentation](#metrics-instrumentation)
- [BackgroundTaskManager](#background-tasks)
- [ID generators](#id-generator)
- [StreamEmitter](#stream-emitter)
- [Import paths](#import-paths)

## Graceful shutdown

Signal handling and controlled shutdown for asyncio applications. Use these helpers to finish in-flight work and clean up resources when the process receives SIGINT or SIGTERM.

### GracefulShutdownManager

Manager for coordinating graceful shutdown of asyncio applications. It registers SIGINT and SIGTERM handlers on the event loop that set `shutdown_requested` and run your callbacks, and it protects critical sections from interruption. On Windows, loop signal handlers are not supported, so registration logs a warning instead of failing.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `shutdown_timeout` | `float` | `30.0` | Default timeout for cleanup operations in seconds. |

| Method | Parameters | Returns | Description |
|---|---|---|---|
| `register_signal_handlers(loop)` | `loop`: `asyncio.AbstractEventLoop \| None` = `None` | `None` | Register SIGINT/SIGTERM handlers. If `loop` is `None`, uses the running loop. |
| `unregister_signal_handlers()` | | `None` | Restore original signal handlers. |
| `add_shutdown_callback(callback)` | `callback`: `Callable` | `None` | Add a synchronous callback invoked when a signal arrives. It should not block; exceptions are logged and do not stop other callbacks. |
| `protect_section()` | | `DelayedKeyboardInterrupt` | Return a context manager for protecting critical sections. |
| `wait_for_shutdown(check_interval)` | `check_interval`: `float` = `0.1` | Coroutine returning `None` | Poll every `check_interval` seconds until shutdown is requested. |

| Attribute | Type | Description |
|---|---|---|
| `shutdown_requested` | `bool` | Flag indicating if shutdown has been requested. |
| `shutdown_timeout` | `float` | Default timeout for cleanup operations in seconds. |

Example:

```python title="shutdown_demo.py"
import asyncio
from tenxgraph.utils import GracefulShutdownManager


async def main():
    manager = GracefulShutdownManager(shutdown_timeout=10.0)
    manager.add_shutdown_callback(lambda: print("Signal received"))
    manager.register_signal_handlers()

    try:
        # Protect initialization from interruption
        with manager.protect_section():
            await asyncio.sleep(0.1)  # stand-in for real setup

        # Run until SIGINT or SIGTERM sets shutdown_requested
        await manager.wait_for_shutdown()
        print("Shutting down")
    finally:
        manager.unregister_signal_handlers()
        # Protect cleanup from a second signal
        with manager.protect_section():
            await asyncio.sleep(0.1)  # stand-in for real cleanup


asyncio.run(main())
```

### DelayedKeyboardInterrupt

Context manager that delays SIGINT and SIGTERM handling. Use it to protect critical sections: the signal is recorded, and the original handler runs when the context exits. It installs handlers with `signal.signal`, so use it from the main thread only, and keep protected sections short.

Example:

```python
from tenxgraph.utils import DelayedKeyboardInterrupt

with DelayedKeyboardInterrupt():
    # Critical section, for example writing a file in two steps
    print("writing")
# If SIGINT/SIGTERM was received, it is handled here
```

### delayed_keyboard_interrupt()

Functional form of `DelayedKeyboardInterrupt`, built with `contextlib.contextmanager`. It takes no arguments and yields the `DelayedKeyboardInterrupt` instance.

Example:

```python
from tenxgraph.utils import delayed_keyboard_interrupt

with delayed_keyboard_interrupt():
    # Critical section
    print("writing")
```

### setup_exception_handler(loop)

Install an exception handler on the event loop that suppresses benign errors raised during shutdown (`ConnectionResetError`, and `OSError` with the Windows invalid-handle code). Any other exception is logged as an error with its traceback.

| Parameter | Type | Description |
|---|---|---|
| `loop` | `asyncio.AbstractEventLoop` | The asyncio event loop. |

Example:

```python
import asyncio
from tenxgraph.utils import setup_exception_handler

async def main():
    setup_exception_handler(asyncio.get_running_loop())
    await asyncio.sleep(0.1)


asyncio.run(main())
```

### shutdown_with_timeout(coro_or_task, timeout, task_name)

Await a coroutine, task, or future for at most `timeout` seconds. A coroutine is wrapped in a task. On timeout the task is cancelled. The function never raises for these outcomes: it reports them in the returned dict.

| Parameter | Type | Description |
|---|---|---|
| `coro_or_task` | Coroutine, Task, or Future | Required. The awaitable to wait for. |
| `timeout` | `float` | Required. Maximum time to wait in seconds. |
| `task_name` | `str` | `"task"`. Name used in log messages. |

Returns: `dict[str, Any]` with `status` (`"completed"`, `"timeout"` or `"error"`) and `duration` in seconds. The `"error"` result also has an `error` string.

Example:

```python
import asyncio
from tenxgraph.utils import shutdown_with_timeout

async def cleanup():
    await asyncio.sleep(0.5)


async def main():
    result = await shutdown_with_timeout(cleanup(), timeout=10.0, task_name="cleanup")
    print(result)  # for example {'status': 'completed', 'duration': 0.5}


asyncio.run(main())
```

### install_shutdown_signals(graph, ...)

Connect SIGTERM and SIGINT to `graph.aclose()` on the running event loop. It is opt-in: 10xGraph never installs signal handlers by itself.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `graph` | `CompiledGraph` | Required | The graph to close. |
| `loop` | `asyncio.AbstractEventLoop \| None` | `None` | The running loop. `None` uses the running loop. |
| `signals` | `tuple[int, ...]` | `(SIGTERM, SIGINT)` | Signals to handle. |
| `grace` | `float \| None` | `None` | Passed to `aclose()`. |
| `stop_timeout` | `float \| None` | `None` | Passed to `aclose()`. |
| `timeout` | `float \| None` | `None` | Passed to `aclose()`. |

Returns a `SignalShutdown` with `uninstall()` to remove the handlers, `wait()` to await the stats dict of the close that a signal started (`None` if none ran), and the `close_task` attribute (`None` until a signal arrives).

Call it once, from the main thread, inside the running loop. From another thread it raises `RuntimeError`. It is not available on Windows event loops (the signal is skipped and a log line is written). It replaces the default Ctrl+C behavior while installed. The first signal starts `aclose()`; later signals are ignored. A server that already handles SIGTERM, such as Uvicorn or Gunicorn, should call `graph.aclose()` from its shutdown hook instead.

Example:

```python
from tenxgraph.utils import install_shutdown_signals

async def main():
    graph = build_graph().compile(checkpointer=checkpointer, shutdown_timeout=30)
    shutdown = install_shutdown_signals(graph)
    try:
        await serve(graph)
    finally:
        shutdown.uninstall()
```

## Logging and secret redaction

Redact credentials from log output. Redaction is heuristic, so treat it as a safety net and avoid logging secrets in the first place.

### mask_secrets(text)

Redact common credential formats from a string. Masks OpenAI/Google/GitHub/Slack/AWS keys, `Bearer` tokens, `key=value` secrets, and signed-URL credential query parameters.

| Parameter | Type | Description |
|---|---|---|
| `text` | `str` | The string to redact. |

Returns: `str` with secrets replaced by `***REDACTED***`. Empty input is returned unchanged. The `Bearer` scheme and `key=value` names are kept; only the value is replaced.

Example:

```python
from tenxgraph.utils import mask_secrets

text = "Authorization: Bearer sk-proj-abc123xyz"
masked = mask_secrets(text)
print(masked)  # "Authorization: Bearer ***REDACTED***"
```

### SecretRedactionFilter

`logging.Filter` subclass that redacts secrets from a record's formatted message and always lets the record through. Add it to a handler to cover every logger that propagates to that handler. Adding it to a logger only covers records emitted directly on that logger, not its children.

Example:

```python
import logging
from tenxgraph.utils import SecretRedactionFilter

handler = logging.StreamHandler()
handler.addFilter(SecretRedactionFilter())
logger = logging.getLogger("myapp")
logger.setLevel(logging.INFO)
logger.addHandler(handler)

logger.info("Token: sk-1234567890abcdef")  # Token: ***REDACTED***
```

### install_secret_redaction(logger_name)

Attach one `SecretRedactionFilter` to a logger and to each handler that logger has at call time. Call it after configuring handlers. For child loggers, add the filter to your handlers directly.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `logger_name` | `str` | `"tenxgraph"` | Name of the logger to configure. |

Returns: `SecretRedactionFilter` instance.

Example:

```python
import logging
from tenxgraph.utils import install_secret_redaction

# Configure your logging first
logging.basicConfig(level=logging.INFO)

# Install redaction on the root logger and its handlers
install_secret_redaction("")
logging.getLogger("myapp").info("password=hunter2hunter2")  # password=***REDACTED***
```

## Async and sync calling

Helpers for crossing the sync and async boundary. `call_sync_or_async` is for code already inside an event loop, and `run_coroutine` is for plain synchronous code.

### call_sync_or_async(func, *args, **kwargs)

Call a function that may be sync or async and return its result. Async functions are awaited directly. Sync functions run in a worker thread through `asyncio.to_thread`, so they do not block the event loop, and an awaitable result is awaited before it is returned. This is an `async def`, so you must `await` it.

| Parameter | Type | Description |
|---|---|---|
| `func` | `Callable` | The function to call (sync or async). |
| `*args` | | Positional arguments for the function. |
| `**kwargs` | | Keyword arguments for the function. |

Returns: The result of the function call.

Example:

```python
import asyncio
from tenxgraph.utils import call_sync_or_async

def sync_work(x: int) -> int:
    return x * 2

async def async_work(x: int) -> int:
    await asyncio.sleep(0.1)
    return x * 3

async def main():
    a = await call_sync_or_async(sync_work, 5)
    b = await call_sync_or_async(async_work, 5)
    print(a, b)  # 10 15

asyncio.run(main())
```

### run_coroutine(func)

Run a coroutine from synchronous code and return its result. With no running loop it uses `asyncio.run()`. If a loop is already running in this thread it uses `asyncio.run_coroutine_threadsafe()` and blocks on the result, which deadlocks when called from the loop's own thread, so call it from a different thread or a plain script.

| Parameter | Type | Description |
|---|---|---|
| `func` | `Coroutine` | The coroutine to run. |

Returns: The result of the coroutine.

Example:

```python
import asyncio
from tenxgraph.utils import run_coroutine

async def async_task():
    await asyncio.sleep(0.1)
    return "done"

result = run_coroutine(async_task())
print(result)  # "done"
```

## Message conversion

Build the list of message dicts you send to an LLM from system prompts, the state's context, and any extra messages.

### convert_messages(system_prompts, state, extra_messages)

Convert system prompts, agent state, and extra messages into one list of dicts. The order is: system prompts, then `state.context_summary` (as an `assistant` message) if set, then each message in `state.context`, then `extra_messages`. System prompt strings and `extra_messages` text may use `{field}` placeholders, filled from `state.model_dump()`. A missing field or bad placeholder stays as written, the rest is still filled, and a warning is logged. Use `{{` and `}}` for literal braces. Messages with multimodal content get OpenAI-style content parts.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `system_prompts` | `list[dict[str, Any]]` | Required | List of system prompt dicts with `role` and `content`. |
| `state` | `AgentState \| None` | `None` | Agent state containing context and summary. |
| `extra_messages` | `list[Message] \| None` | `None` | Extra messages to include. |

Returns: `list[dict[str, Any]]` of message dicts ready for an LLM API.

Raises: `ValueError` if `system_prompts` is `None`.

Example:

```python
from tenxgraph.core.state import AgentState, Message
from tenxgraph.utils import convert_messages

state = AgentState(context=[Message.text_message("Hello")])
messages = convert_messages(
    system_prompts=[{"role": "system", "content": "You are helpful."}],
    state=state,
)
print(len(messages))  # 2 (system prompt + the context message)
```

## Tool metadata

Read back the metadata that the `@tool` decorator attaches to a function. Both helpers are importable from `tenxgraph.utils`, as is `tool` itself.

### get_tool_metadata(func)

Return the tool metadata stored on a function as a dict. It works on any callable: an undecorated function yields `None` values (and `True` for `record_tool_result`) and an empty `tags` set.

| Parameter | Type | Description |
|---|---|---|
| `func` | `Callable` | A function that may have been decorated with `@tool`. |

Returns: `dict` with keys `description`, `tags`, `provider`, `capabilities`, `metadata` and `parameters`. `tags` is a `set` (empty when unset). The other values are `None` when unset.

Example:

```python
from tenxgraph.utils import tool, get_tool_metadata

@tool(tags=["math"])
def add(a: int, b: int) -> int:
    """Add two numbers."""
    return a + b

metadata = get_tool_metadata(add)
print(metadata["tags"])      # {'math'}
print(metadata["description"])  # Add two numbers.
```

### has_tool_decorator(func)

Return whether a function carries `@tool` metadata. Use it to separate decorated tools from plain callables.

| Parameter | Type | Description |
|---|---|---|
| `func` | `Callable` | The function to check. |

Returns: `bool`.

Example:

```python
from tenxgraph.utils import tool, has_tool_decorator

@tool
def decorated():
    """A tool."""
    pass

def not_decorated():
    pass

print(has_tool_decorator(decorated))      # True
print(has_tool_decorator(not_decorated))  # False
```

## Metrics instrumentation

An in-process metrics registry with no required dependencies. Counters and timers live in a thread-safe module-level registry and can be exported through OpenTelemetry when you call `setup_otel_metrics`. These functions live in `tenxgraph.utils.metrics`, not `tenxgraph.utils`.

### counter(name)

Get or create the counter registered under `name`. Repeated calls with the same name return the same object. Increment it with `.inc(amount=1, attributes=None)`; `attributes` are used only for OpenTelemetry export.

| Parameter | Type | Description |
|---|---|---|
| `name` | `str` | Unique name for the counter (e.g., `"requests_total"`). |

Returns: `Counter` instance.

Example:

```python
from tenxgraph.utils.metrics import counter

requests = counter("requests_total")
requests.inc()
requests.inc(5, attributes={"endpoint": "/api"})
```

### timer(name, attributes)

Return a context manager that times a block in milliseconds. Attributes become OpenTelemetry histogram dimensions, and an `outcome` attribute (`"ok"` or `"error"`) is added automatically. Exceptions raised in the block are not suppressed.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `name` | `str` | Required | Unique name for the timer (e.g., `"db_query_ms"`). |
| `attributes` | `dict[str, Any] \| None` | `None` | OTEL histogram dimensions. |

Returns: Context manager.

Example:

```python
from tenxgraph.utils.metrics import timer

with timer("db_query_ms", attributes={"table": "users"}):
    total = sum(range(1000))  # stand-in for a real query
```

### setup_otel_metrics(meter)

Bridge the registry to OpenTelemetry. Call it once at startup to export counters and timers through your configured MeterProvider. Install the `otel` extra to get OpenTelemetry.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `meter` | `Any` | `None` | An OTEL Meter. If `None`, one named `10xgraph` is obtained from the global MeterProvider. |

Returns: `bool`. `True` if the bridge was installed; `False` if OpenTelemetry is not installed.

Example:

```python
from tenxgraph.utils.metrics import counter, timer, setup_otel_metrics

# Enable OTEL export (returns False if OpenTelemetry is not installed)
installed = setup_otel_metrics()

# All counter/timer calls now export
counter("events_total").inc()
with timer("latency_ms"):
    total = sum(range(1000))  # stand-in for real work
```

### snapshot()

Return a thread-safe copy of every registered metric.

Returns: `dict` with `counters` (name to integer value) and `timers` (name to a dict with `count`, `avg_ms` and `max_ms`).

Example:

```python
from tenxgraph.utils.metrics import counter, snapshot

counter("total").inc(10)
print(snapshot())
# {'counters': {'total': 10}, 'timers': {}}
```

### enable_metrics(value)

Turn metric recording on or off for the process. Recording is on by default. When it is off, `Counter.inc` and `timer` observations return at once, so nothing is kept in the in-process registry and nothing is sent to OpenTelemetry. It affects only the core library's counters and timers, such as the node, tool and LLM timing that 10xGraph records through this registry. The API server's HTTP request metrics come from FastAPI instrumentation and are not affected.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `value` | `bool` | Required | `False` turns recording off, `True` turns it back on. |

Returns: `None`.

Example:

```python
from tenxgraph.utils.metrics import counter, enable_metrics, snapshot

enable_metrics(False)
counter("skipped_total").inc()  # not recorded
print(snapshot())  # {'counters': {'skipped_total': 0}, 'timers': {}}
```

<a id="background-tasks"></a>

## BackgroundTaskManager

`BackgroundTaskManager` launches fire-and-forget async operations from inside a node without blocking the graph response. It tracks each task, applies an optional timeout, logs failures, caps the number of in-flight tasks, and cancels everything on shutdown. Use it for slow I/O such as webhook posts or telemetry flushes. For worked examples, see [Run background tasks](/docs/serve/jobs#in-process).

### Import path

```python
from tenxgraph.utils.background_task_manager import BackgroundTaskManager, TaskMetadata
# also available from:
from tenxgraph.utils import BackgroundTaskManager
```

### Getting the instance

`StateGraph` creates one `BackgroundTaskManager` and binds it in the dependency container, so you receive it by declaring a parameter with an `Inject[BackgroundTaskManager]` default in any node function:

```python
import asyncio

from injectq import Inject
from tenxgraph.utils.background_task_manager import BackgroundTaskManager
from tenxgraph.utils.injection import fresh


async def send_webhook(user_id: str | None) -> None:
    # Stand-in for slow I/O such as an HTTP POST
    await asyncio.sleep(2)


async def my_node(
    state,
    config: dict,
    task_manager: BackgroundTaskManager = Inject[BackgroundTaskManager],
):
    task_manager = fresh(task_manager)
    # Fire and forget: the node returns without waiting for the webhook
    task_manager.create_task(
        send_webhook(config.get("user_id")),
        name="send_webhook",
        timeout=15.0,
    )
    return state
```

---

### `BackgroundTaskManager`

#### Constructor

```python
manager = BackgroundTaskManager(
    default_shutdown_timeout=30.0,
    max_pending_tasks=1000,
)
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `default_shutdown_timeout` | `float` | `30.0` | Seconds to wait when draining tasks during `shutdown()`. |
| `max_pending_tasks` | `int` | `1000` | Cap on in-flight tasks. Beyond this, new tasks are dropped rather than queued. Set to `0` to disable the cap (unbounded). |

#### Properties

| Property | Type | Description |
|---|---|---|
| `pending_count` | `int` | Number of tasks currently in flight. |
| `dropped_count` | `int` | Number of tasks dropped so far because of backpressure. |

#### `create_task`

```python
task = manager.create_task(
    coro,
    name="my_task",
    timeout=None,
    context=None,
)
```

Create and track an async task. Returns the created `asyncio.Task`, or `None` if dropped due to backpressure. `name`, `timeout` and `context` are keyword-only. Call it from a running event loop.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `coro` | `Coroutine` | required | The coroutine to execute in the background. Must be a coroutine object, not a function. |
| `name` | `str` | `"background_task"` | Human-readable label appearing in logs and task info. |
| `timeout` | `float or None` | `None` | Cancel the task after this many seconds. `None` (or `0`) means no timeout. A warning is logged on timeout. |
| `context` | `dict or None` | `None` | Extra key/value pairs attached to debug logs and returned by `get_task_info()`. |

##### Backpressure and task dropping

Background tasks are fire-and-forget, so an unbounded queue can grow until the process runs out of memory if the sink is slow. `max_pending_tasks` bounds this. Once that limit is reached, `create_task` drops the newest task and returns `None`. The coroutine is closed to avoid a "coroutine was never awaited" warning.

Treat the return value as optional:

```python
task = manager.create_task(send_webhook(user_id), name="send_webhook")
if task is None:
    ...  # task was dropped due to backpressure
```

Drops are counted on the `background_task_manager.tasks_dropped` metric and logged at warning level, at most once every 5 seconds. The newest task is dropped on purpose: cancelling running tasks would lose work already in progress.

#### `get_task_count`

```python
n = manager.get_task_count()  # returns int
```

Number of tracked tasks still in flight. Same value as `pending_count`.

#### `get_task_info`

```python
infos = manager.get_task_info()  # returns list[dict]
```

Information about all active tasks. Each dict contains:

| Key | Type | Description |
|---|---|---|
| `name` | `str` | Task name. |
| `age_seconds` | `float` | Seconds elapsed since creation. |
| `timeout` | `float or None` | Configured timeout. |
| `context` | `dict` | Context passed at creation. |
| `done` | `bool` | Whether the task has finished. |
| `cancelled` | `bool` | Whether the task was cancelled (meaningful only when `done=True`). |

#### `wait_for_all`

```python
await manager.wait_for_all(timeout=30.0, return_exceptions=False)
```

Wait for all tracked tasks to complete. Returns `None`. If the timeout is exceeded, it logs a warning and returns without raising; the tasks keep running.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `timeout` | `float or None` | `None` | Max seconds to wait, or `None` to wait forever. |
| `return_exceptions` | `bool` | `False` | If `True`, a task's exception does not propagate out of the wait. If `False`, the first exception is raised to the caller. |

#### `cancel_all`

```python
await manager.cancel_all()
```

Request cancellation of every tracked task, then sleep 0.1 seconds so cancellations can start to propagate. It does not wait for the tasks to finish.

#### `shutdown`

```python
stats = await manager.shutdown(timeout=30.0)
```

Shut the manager down: cancels all tasks, waits up to `timeout` seconds (default `default_shutdown_timeout`), then cancels any that remain. Only the first call does work. Returns a stats dict:

| Key | Type | Description |
|---|---|---|
| `status` | `str` | `"completed"`, `"timeout"`, or `"already_shutdown"`. |
| `initial_tasks` | `int` | Number of tasks at shutdown start. |
| `completed_tasks` | `int` | Tasks that finished cleanly. |
| `remaining_tasks` | `int` | Tasks still in flight after timeout. |
| `duration_seconds` | `float` | Total shutdown duration. |

A repeat call returns only `{"status": "already_shutdown", "tasks_remaining": 0}`.

#### Async context manager

The manager supports `async with`. On exit it calls `shutdown()` and does not suppress exceptions.

```python
import asyncio

from tenxgraph.utils.background_task_manager import BackgroundTaskManager


async def main() -> None:
    async with BackgroundTaskManager(max_pending_tasks=10) as manager:
        manager.create_task(asyncio.sleep(1), name="demo")
        print(manager.get_task_count())  # 1
    # shutdown() has run here


asyncio.run(main())
```

---

### `TaskMetadata`

Dataclass holding per-task tracking info. The manager stores one per task; `get_task_info()` exposes its values as dicts.

| Field | Type | Description |
|---|---|---|
| `name` | `str` | Task name. |
| `created_at` | `float` | Unix timestamp of creation. |
| `timeout` | `float or None` | Configured timeout. |
| `context` | `dict or None` | Extra context. Defaults to `None`; the manager stores `{}` when none is given. |

---

### Lifecycle and shutdown

`BackgroundTaskManager` is created once per `StateGraph` and passed to the compiled graph at `compile()`. When you call `aclose()`, the first step of the shutdown sequence is `task_manager.shutdown(timeout=shutdown_timeout)`, which cancels outstanding background tasks and waits for them. Tasks are cancelled, not drained, so do not rely on a pending task finishing during shutdown. Use `wait_for_all()` first if it must complete.

```python
app = graph.compile(shutdown_timeout=30.0)

# In your process teardown:
stats = await app.aclose()  # cancels background tasks, waits up to 30 s
# stats["background_tasks"] holds the shutdown stats dict from above
```

---

### Common errors and fixes

| Error | Cause | Fix |
|---|---|---|
| Background task never starts | Coroutine function passed instead of coroutine object. | Use `create_task(send(x))` not `create_task(send)`. |
| Task fails and nothing seems to happen | Exceptions in fire-and-forget tasks are not raised to your node. | Look for `ERROR` log lines from the `tenxgraph.utils` logger and the `background_task_manager.tasks_failed` metric. |
| `create_task` returns `None` | The `max_pending_tasks` cap was reached and the task was dropped. | Check `dropped_count`, speed up the sink, or raise the cap. |
| Tasks still running at process exit | `aclose()` was not called. | Call `await app.aclose()` during process exit. |

<a id="id-generator"></a>

## ID generators

An ID generator decides the format of the identifiers 10xGraph creates for threads, runs and messages. Pass one to `StateGraph(id_generator=...)`, or subclass `BaseIDGenerator` to write your own. This section lists `IDType`, the base interface, every built-in generator, and how generated IDs reach your nodes.

### Import path

```python
from tenxgraph.utils.id_generator import (
    AsyncIDGenerator,
    BaseIDGenerator,
    BigIntIDGenerator,
    DefaultIDGenerator,
    HexIDGenerator,
    IDType,
    IntIDGenerator,
    ShortIDGenerator,
    TimestampIDGenerator,
    UUIDGenerator,
)
```

### Choose a generator

`StateGraph` takes `id_generator: BaseIDGenerator | None = None` and falls back to `DefaultIDGenerator()` when you pass nothing. The prebuilt agents (`ReactAgent`, `SwarmAgent` and others) also accept `id_generator` and forward it to their graph.

| Generator | `id_type` | Output | Use it when |
|---|---|---|---|
| `DefaultIDGenerator` | `STRING` | UUID v4, 36 characters | You want globally unique IDs with no coordination (the default). |
| `UUIDGenerator` | `STRING` | UUID v4 | Deprecated alias of `DefaultIDGenerator`, removed in 2.0. |
| `AsyncIDGenerator` | `STRING` | UUID v4, produced by an `async` method | Deprecated, removed in 2.0. Subclass `BaseIDGenerator` with an `async def generate()` instead. |
| `HexIDGenerator` | `STRING` | 32 hex characters | You want UUID-like randomness without hyphens. |
| `ShortIDGenerator` | `STRING` | 8 alphanumeric characters | You want readable IDs for low volumes. |
| `BigIntIDGenerator` | `BIGINT` | Nanosecond Unix time as an integer | You need time-ordered integers for a `bigint` column. |
| `TimestampIDGenerator` | `BIGINT` | Microsecond Unix time as an integer | You need time-ordered integers that are shorter. |
| `IntIDGenerator` | `INTEGER` | Random integer, 0 to 2,147,483,647 (fits a signed 32-bit column) | You need compact IDs at very low volume. |

### `IDType`

`IDType` is a `str` enum that declares what kind of value a generator returns. The framework reads it to pick a fallback when a generator returns an empty value.

| Member | Value |
|---|---|
| `IDType.STRING` | `"string"` |
| `IDType.INTEGER` | `"integer"` |
| `IDType.BIGINT` | `"bigint"` |

The enum is a label, not a validator. The framework does not check that `generate()` returns a value within a range for the declared type.

### `BaseIDGenerator`

`BaseIDGenerator` is the abstract base class for all generators. It has two abstract members, and a subclass that omits either cannot be instantiated.

| Member | Signature | Description |
|---|---|---|
| `id_type` | `@property -> IDType` | The type of ID this generator returns. |
| `generate` | `() -> str \| int \| Awaitable[str \| int]` | Returns a new unique ID. May be a plain method or an `async def`. |

### Built-in generators

Every built-in generator takes no constructor arguments. Each section shows the value `generate()` returns.

#### `DefaultIDGenerator`

`DefaultIDGenerator` returns `str(uuid.uuid4())`, a 36-character string such as `"550e8400-e29b-41d4-a716-446655440000"`. This is the generator `StateGraph` uses when you pass none.

```python
from tenxgraph import StateGraph
from tenxgraph.utils.id_generator import DefaultIDGenerator

graph = StateGraph(id_generator=DefaultIDGenerator())
```

| Property | Value |
|---|---|
| `id_type` | `IDType.STRING` |
| `generate()` returns | `str` (UUID v4) |

#### `UUIDGenerator`

`UUIDGenerator` is a deprecated alias of `DefaultIDGenerator`. It warns with a `DeprecationWarning` when constructed and is removed in 2.0. Use `DefaultIDGenerator`.

```python
from tenxgraph import StateGraph
from tenxgraph.utils.id_generator import DefaultIDGenerator

graph = StateGraph(id_generator=DefaultIDGenerator())
```

| Property | Value |
|---|---|
| `id_type` | `IDType.STRING` |
| `generate()` returns | `str` (UUID v4) |

#### `AsyncIDGenerator`

`AsyncIDGenerator` is deprecated and removed in 2.0. It still works and warns with a `DeprecationWarning` when constructed. Its `generate()` is a coroutine that returns a UUID v4 string and performs no real I/O. For an external or async id source, see [Write an async generator](#write-an-async-generator).

| Property | Value |
|---|---|
| `id_type` | `IDType.STRING` |
| `generate()` returns | `Awaitable[str]` (UUID v4) |

#### `HexIDGenerator`

`HexIDGenerator` returns 32 hexadecimal characters built from 16 cryptographically random bytes (`secrets.token_hex(16)`), for example `"1a2b3c4d5e6f7890abcdef1234567890"`.

```python
from tenxgraph import StateGraph
from tenxgraph.utils.id_generator import HexIDGenerator

graph = StateGraph(id_generator=HexIDGenerator())
```

| Property | Value |
|---|---|
| `id_type` | `IDType.STRING` |
| `generate()` returns | `str` (32 characters, `0-9a-f`) |

#### `ShortIDGenerator`

`ShortIDGenerator` returns 8 characters chosen at random from 62 letters and digits, for example `"Ab3XyZ9k"`. That gives 62^8, about 2.18 x 10^14, combinations.

```python
from tenxgraph import StateGraph
from tenxgraph.utils.id_generator import ShortIDGenerator

graph = StateGraph(id_generator=ShortIDGenerator())
```

| Property | Value |
|---|---|
| `id_type` | `IDType.STRING` |
| `generate()` returns | `str` (8 characters) |

<aside class="callout callout-warning" role="note"><p class="callout-title">Not for high-volume primary keys</p>

Eight characters is enough for human-readable IDs in URLs and logs, but the chance of a collision grows with volume. Use `DefaultIDGenerator` or `HexIDGenerator` for database primary keys.

</aside>

#### `BigIntIDGenerator`

`BigIntIDGenerator` returns `int(time.time() * 1_000_000_000)`, the Unix time in nanoseconds, typically 19 digits. IDs sort by creation time and fit a PostgreSQL `bigint` column.

```python
from tenxgraph import StateGraph
from tenxgraph.utils.id_generator import BigIntIDGenerator

graph = StateGraph(id_generator=BigIntIDGenerator())
```

| Property | Value |
|---|---|
| `id_type` | `IDType.BIGINT` |
| `generate()` returns | `int` |

<aside class="callout callout-warning" role="note"><p class="callout-title">Time-based IDs can collide</p>

The value comes from a floating-point clock, so the lowest digits are not true nanosecond precision, and two calls in the same clock tick return the same ID. It is also not coordinated across processes. For several nodes or workers, use a Snowflake generator (see [Distributed deployments](#distributed-deployments)).

</aside>

#### `TimestampIDGenerator`

`TimestampIDGenerator` returns `int(time.time() * 1000000)`, the Unix time in microseconds, typically 16 digits. It sorts by creation time like `BigIntIDGenerator` but is shorter and has the same collision risk.

```python
from tenxgraph import StateGraph
from tenxgraph.utils.id_generator import TimestampIDGenerator

graph = StateGraph(id_generator=TimestampIDGenerator())
```

| Property | Value |
|---|---|
| `id_type` | `IDType.BIGINT` |
| `generate()` returns | `int` |

The value exceeds 2^31, so `PgCheckpointer` creates a 64-bit `bigint` column for it (1.1; before 1.1 it was declared `INTEGER` and could not be stored in Postgres).

#### `IntIDGenerator`

`IntIDGenerator` returns `secrets.randbits(31)`, a random integer from 0 to 2,147,483,647, so every id fits a signed 32-bit column. Collisions become likely at moderate volume, so use it only for small, non-critical workloads.

```python
from tenxgraph import StateGraph
from tenxgraph.utils.id_generator import IntIDGenerator

graph = StateGraph(id_generator=IntIDGenerator())
```

| Property | Value |
|---|---|
| `id_type` | `IDType.INTEGER` |
| `generate()` returns | `int` |

### Write a custom generator

Subclass `BaseIDGenerator`, implement `id_type` and `generate()`, and pass an instance to `StateGraph`. Use this when you need a prefix, a different alphabet or an external source.

#### Write a synchronous generator

A synchronous generator defines `generate()` as a normal method.

```python
# prefixed_ids.py
import uuid

from tenxgraph import StateGraph
from tenxgraph.utils.id_generator import BaseIDGenerator, IDType


class PrefixedIDGenerator(BaseIDGenerator):
    """Generates string IDs such as 'session_<uuid>'."""

    def __init__(self, prefix: str = "run") -> None:
        self.prefix = prefix

    @property
    def id_type(self) -> IDType:
        return IDType.STRING

    def generate(self) -> str:
        return f"{self.prefix}_{uuid.uuid4()}"


graph = StateGraph(id_generator=PrefixedIDGenerator("session"))
```

#### Write an async generator

An async generator subclasses `BaseIDGenerator` and defines `async def generate()`, for example to read from a database sequence or an external id service. The framework awaits the result when it creates message, thread and run IDs.

```python
# sequence_ids.py
from tenxgraph import StateGraph
from tenxgraph.utils.id_generator import BaseIDGenerator, IDType


class DatabaseSequenceGenerator(BaseIDGenerator):
    """Takes IDs from a PostgreSQL sequence through an asyncpg pool."""

    def __init__(self, pool) -> None:
        self.pool = pool  # an asyncpg.Pool you created elsewhere

    @property
    def id_type(self) -> IDType:
        return IDType.BIGINT

    async def generate(self) -> int:
        async with self.pool.acquire() as conn:
            return await conn.fetchval("SELECT nextval('my_id_sequence')")


# pool = await asyncpg.create_pool("postgresql://user:pass@host/db")
# graph = StateGraph(id_generator=DatabaseSequenceGenerator(pool))
```

### Read the generated ID in a node

`StateGraph` binds the `BaseIDGenerator` in its InjectQ container, and also the keys `"generated_id"` (a factory that calls your generator each time it is resolved) and `"generated_id_type"` (the generator's `IDType`) for nodes that inject them. The framework itself reads only the `BaseIDGenerator` binding. A node can request the keys with `Inject`.

```python
# nodes.py
from injectq import Inject


async def my_node(
    state,
    config: dict,
    generated_id=Inject["generated_id"],
    generated_id_type=Inject["generated_id_type"],
):
    # IDType is a str enum, so it compares equal to "string", "integer" or "bigint".
    print(f"New ID: {generated_id} (type: {generated_id_type.value})")
    return state
```

### Distributed deployments

For several nodes or workers, the API package provides `SnowFlakeIdGenerator` in `tenxgraph_api.src.app.utils.snowflake_id_generator`. It subclasses `BaseIDGenerator`, returns `IDType.BIGINT`, has an `async` `generate()`, and raises `ImportError` if the optional `snowflakekit` package is missing.

Its constructor takes seven optional integers: `snowflake_epoch`, `total_bits`, `snowflake_time_bits`, `snowflake_node_bits`, `snowflake_node_id`, `snowflake_worker_id` and `snowflake_worker_bits`. Pass none, and it reads `SNOWFLAKE_EPOCH`, `SNOWFLAKE_TOTAL_BITS`, `SNOWFLAKE_TIME_BITS`, `SNOWFLAKE_NODE_BITS`, `SNOWFLAKE_NODE_ID`, `SNOWFLAKE_WORKER_ID` and `SNOWFLAKE_WORKER_BITS` from the environment. Pass all seven, or none: a partial set is silently ignored. See [Configure an ID generator](/docs/serve/deploy#id-generators) for setup.

### Common errors

| Symptom | Cause | Fix |
|---|---|---|
| `TypeError: Can't instantiate abstract class` | A subclass of `BaseIDGenerator` is missing `id_type` or `generate`. | Implement both members. |
| Unique constraint violation on IDs | `IntIDGenerator`, `ShortIDGenerator` or a time-based generator produced a duplicate. | Switch to `DefaultIDGenerator`, `HexIDGenerator` or a Snowflake generator. |
| Column type mismatch | The generator returns `int` but the column is `varchar`, or the reverse. | Match the generator's `IDType` to your schema. |
| Integer overflow on insert | `TimestampIDGenerator` or `BigIntIDGenerator` value exceeds a 32-bit column. | Use a `bigint` column. |
| `thread_id` is a coroutine object | An async generator was used without an explicit `thread_id`. | Pass `thread_id` in the run config. |

<a id="stream-emitter"></a>

## StreamEmitter

`StreamEmitter` lets a tool send live updates to the caller of `app.stream(...)` or `app.astream(...)` while the tool is still running. The runtime creates one per tool call and injects it into any tool that declares an `emit` parameter. During `invoke()` and `ainvoke()` the tool receives `emit=None`.

### Import

```python
from tenxgraph.core.state.stream_emitter import StreamEmitter
# also exported from the package: from tenxgraph.core.state import StreamEmitter
```

### Declare the emitter in a tool

You never construct `StreamEmitter` yourself. Add a parameter named `emit` with a default of `None` and guard every call, because the value is `None` when the graph runs through `invoke()` or `ainvoke()`.

```python
from tenxgraph.core.state.stream_emitter import StreamEmitter


def my_tool(location: str, emit: StreamEmitter | None = None) -> str:
    # emit is None outside streaming runs, so always check it.
    if emit:
        emit.progress("Starting work...", data={"step": 1})
    return "result"
```

`emit` is a reserved injectable name and is not exposed to the model in the tool schema. The other injectable parameters (`tool_call_id`, `state`, `config`) are covered in [Dependency Injection](/docs/build/dependency-injection).

### Methods

All four methods return `None`, take effect immediately, and never interrupt the tool. Each puts a `StreamChunk` on the stream. The first three differ in the `status` value and the stream event they use.

| Method | `status` in chunk data | Stream event | Use for |
|---|---|---|---|
| `progress(message, data=None)` | `"tool_progress"` | `StreamEvent.MESSAGE` | Steps, retries, percentages |
| `error(message, data=None)` | `"tool_failed"` | `StreamEvent.ERROR` | Recoverable failures you want the client to see |
| `message(message, data=None)` | `"tool_message"` | `StreamEvent.MESSAGE` | General informational text |
| `update(data)` | none (set your own in `data`) | `StreamEvent.UPDATES` | Structured metrics without a message |

#### progress

Signature: `progress(message: str, data: dict | None = None) -> None`

Reports an intermediate step. Because it uses the `MESSAGE` event, it is visible at every `ResponseGranularity` level, including the default `LOW`.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `message` | `str` | required | Human-readable description of the current step |
| `data` | `dict \| None` | `None` | Extra keys merged into the chunk data |

```python
from tenxgraph.core.state.stream_emitter import StreamEmitter


def search_with_retries(query: str, emit: StreamEmitter | None = None) -> str:
    for attempt in range(3):
        if emit:
            emit.progress(
                f"Attempt {attempt + 1} of 3",
                data={"attempt": attempt + 1, "max_attempts": 3},
            )
        if attempt == 2:  # stand-in for a call that eventually succeeds
            return f"results for {query}"
    return ""
```

#### error

Signature: `error(message: str, data: dict | None = None) -> None`

Reports a failure or warning without stopping the tool. The tool keeps running and its result is returned normally. Raising an exception is how you actually fail a tool; `error()` only informs the client.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `message` | `str` | required | Human-readable description of the error |
| `data` | `dict \| None` | `None` | Extra keys merged into the chunk data |

```python
from tenxgraph.core.state.stream_emitter import StreamEmitter


def fetch_data(url: str, emit: StreamEmitter | None = None) -> str:
    try:
        raise TimeoutError("upstream timed out")  # stand-in for a real request
    except TimeoutError:
        if emit:
            emit.error("Timeout, using cached data", data={"cache_age_seconds": 3600})
        return "cached value"
```

#### message

Signature: `message(message: str, data: dict | None = None) -> None`

Sends plain informational text that is neither progress nor an error.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `message` | `str` | required | Message text |
| `data` | `dict \| None` | `None` | Extra keys merged into the chunk data |

```python
from tenxgraph.core.state.stream_emitter import StreamEmitter


def process_file(filename: str, emit: StreamEmitter | None = None) -> str:
    if emit:
        emit.message(f"Processing file: {filename}")
        emit.message("File processing complete", data={"lines_processed": 1000})
    return "done"
```

#### update

Signature: `update(data: dict) -> None`

Sends a data-only chunk with no `message` key and no default `status`. Include `"status"` in `data` if your client switches on it.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `data` | `dict` | required | Keys merged into the chunk data |

```python
from tenxgraph.core.state.stream_emitter import StreamEmitter


def batch_processor(items: list[str], emit: StreamEmitter | None = None) -> int:
    processed = 0
    for _ in items:
        processed += 1
        if emit:
            emit.update(
                {
                    "status": "batch_progress",
                    "processed_count": processed,
                    "total_count": len(items),
                }
            )
    return processed
```

### Attributes

The runtime fills these in when it creates the emitter. They are stored internally with a leading underscore, so treat them as informational rather than a stable public API.

| Attribute | Type | Meaning |
|---|---|---|
| `tool_name` | `str` | Name of the tool being executed |
| `tool_call_id` | `str` | Identifier of this tool call |
| `node_name` | `str` | Name of the graph node running the tool |
| `thread_id` | `str \| None` | Thread from the run config |
| `run_id` | `str \| None` | Run from the run config |

### Chunk shape

Every emit becomes a `StreamChunk` whose `data` always contains `tool_name`, `tool_call_id` and `node` (the node name), then your `data` keys, then `status` and `message` for `progress`, `error` and `message`. The chunk also carries the run's `thread_id` and `run_id`. Your own `data` keys are applied before `status` and `message` for those three methods, so they cannot override them. With `update()` your keys are applied last and can override the base keys.

```python
# Example chunk from emit.progress("Fetching...", data={"location": "Paris"})
{
    "event": "message",
    "data": {
        "tool_name": "get_weather",
        "tool_call_id": "call_abc123",
        "node": "TOOL",
        "location": "Paris",
        "status": "tool_progress",
        "message": "Fetching...",
    },
    "thread_id": "12345",
    "run_id": "run_123",
}
```

### Streaming versus invoke

In `app.stream()` and `app.astream()` the stream handler creates the emitter and yields each chunk to the caller as soon as the tool emits it, before the tool returns. In `app.invoke()` and `app.ainvoke()` no emitter exists, nothing is streamed, and only the final result is returned. For the full stream chunk model see [Streaming](/docs/build/streaming).

### Thread safety

Emit methods schedule work with `loop.call_soon_threadsafe`, so they are safe to call from async tools and from sync tools that run in a worker thread. You do not need locks.

### Complete example

This graph wires a tool that emits progress into a streaming run. It needs `pip install "10xgraph[google-genai]"` and a Google API key in your environment (see [Models and providers](/docs/build/models)). It follows `examples/react_stream/stream_sync.py` in the core repo.

```python
# stream_progress.py
import time

from tenxgraph.core import Agent, StateGraph, ToolNode
from tenxgraph.core.state import AgentState, Message
from tenxgraph.core.state.stream_emitter import StreamEmitter
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils.constants import END


def get_weather(location: str, emit: StreamEmitter | None = None) -> str:
    """Get the current weather for a location."""
    if emit:
        emit.progress("Fetching weather data...", data={"location": location})
    time.sleep(1)  # simulate a slow API call
    if emit:
        emit.progress("Finalizing response...", data={"location": location})
    return f"The weather in {location} is sunny"


tool_node = ToolNode([get_weather])

main_agent = Agent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[
        {
            "role": "system",
            "content": "Always call the get_weather tool for weather questions.",
        }
    ],
    tool_node=tool_node,
)


def route(state: AgentState) -> str:
    """Go to the tool node when the last assistant message has tool calls."""
    if not state.context:
        return END
    last = state.context[-1]
    if last.role == "assistant" and getattr(last, "tools_calls", None):
        return "TOOL"
    return END


graph = StateGraph(AgentState())
graph.add_node("MAIN", main_agent)
graph.add_node("TOOL", tool_node)
graph.add_conditional_edges("MAIN", route, {"TOOL": "TOOL", END: END})
graph.add_edge("TOOL", "MAIN")
graph.set_entry_point("MAIN")

app = graph.compile(checkpointer=InMemoryCheckpointer())

inp = {"messages": [Message.text_message("What is the weather in Paris?")]}
config = {"thread_id": "12345", "recursion_limit": 10, "is_stream": True}

for chunk in app.stream(inp, config=config):
    print(chunk.model_dump())  # tool_progress chunks appear before the final answer
```

### Related pages

- [Streaming](/docs/build/streaming): stream chunks, events and `ResponseGranularity`.
- [Tools reference](/docs/reference/python/tools): defining and registering tools with `ToolNode`.
- [Dependency Injection](/docs/build/dependency-injection): how `emit`, `tool_call_id`, `state` and `config` reach tools.

## Import paths

All utilities are exported from `tenxgraph.utils`:

```python
from tenxgraph.utils import (
    # Shutdown
    GracefulShutdownManager,
    DelayedKeyboardInterrupt,
    delayed_keyboard_interrupt,
    setup_exception_handler,
    shutdown_with_timeout,
    # Logging
    SecretRedactionFilter,
    install_secret_redaction,
    mask_secrets,
    # Async/sync
    call_sync_or_async,
    run_coroutine,
    # Messages
    convert_messages,
    # Tool metadata
    get_tool_metadata,
    has_tool_decorator,
)
from tenxgraph.utils.metrics import (
    counter,
    timer,
    setup_otel_metrics,
    snapshot,
    enable_metrics,
)
```
