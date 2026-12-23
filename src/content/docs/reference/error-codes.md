---
title: "Error codes and exceptions"
description: "Look up every 10xGraph exception by error code, such as NODE_TIMEOUT_001, with its retryable flag, HTTP status, fix and each class signature in core.exceptions."
group: "Errors"
section: "Reference"
order: 570
label: Error Codes
updated: "2026-12-23"
faq:
  - q: "Which 10xGraph errors can I retry?"
    a: "TransientStorageError (STORAGE_TRANSIENT_000) is retryable with backoff. StaleStateError (STORAGE_CONFLICT_000) is retryable: send the same message again, and the retry reads the latest state. NodeTimeoutError is sometimes retryable, depending on whether the hang was transient."
  - q: "Do all 10xGraph exceptions have an error code?"
    a: "No. GraphError, NodeError, GraphRecursionError, NodeTimeoutError, the storage errors and MetricsError carry an error_code. GraphStopRequested, UnsupportedMediaInputError and ValidationError do not."
  - q: "What HTTP status does the API server return for a 10xGraph error?"
    a: "Validation and schema version errors return 422, TransientStorageError returns 503, and the other graph, node, recursion, storage and metrics errors return 500."
---

10xGraph raises typed exceptions. Most carry a stable `error_code` such as `NODE_TIMEOUT_000` and a `context` dictionary, so you can branch on the code in your own handlers, filter logs by it, and know which errors are safe to retry. This page lists every exception, its code, and its fix.

The [exception classes](#python-exceptions) section gives the constructor signature, attributes and an example for each class.

## On this page

- [Exception hierarchy](#exception-hierarchy)
- [Import paths](#import-paths)
- [Quick reference](#quick-reference)
- [Graph errors](#graph-errors)
- [Node errors](#node-errors)
- [Recursion errors](#recursion-errors)
- [Storage errors](#storage-errors)
- [Resume errors](#resume-errors)
- [Control flow signals](#control-flow-signals)
- [Media errors](#media-errors)
- [Validation errors](#validation-errors)
- [Symptom lookup](#symptom-lookup)
- [HTTP status from the API server](#http-status-from-the-api-server)
- [Structured error responses](#structured-error-responses)
- [Handle errors in your code](#handle-errors-in-your-code)
- [Exception classes](#python-exceptions)
- [Related docs](#related-docs)

## Exception hierarchy

Graph and storage errors share a base class that carries `error_code`, `message` and `context`. Media, validation and stop signals are separate `Exception` subclasses with their own attributes.

```mermaid
graph TD
    Exception["Exception (built-in)"]
    Exception --> GraphError
    Exception --> StorageError
    Exception --> MetricsError
    Exception --> UnsupportedMediaInputError
    Exception --> ValidationError
    Exception --> GraphStopRequested

    GraphError --> NodeError
    NodeError --> NodeTimeoutError
    GraphError --> GraphRecursionError
    GraphError --> InterruptMismatchError
    GraphError --> ResumeValidationError

    StorageError --> TransientStorageError
    StorageError --> SerializationError
    StorageError --> SchemaVersionError
    StorageError --> ResourceNotFoundError
    StorageError --> StaleStateError
```

Note that `MetricsError` derives from `Exception` directly, not from `StorageError`.

## Import paths

All coded exceptions and `GraphStopRequested` come from `tenxgraph.core.exceptions`. The media and validation exceptions live elsewhere.

```python title="imports.py"
from tenxgraph.core.exceptions import (
    GraphError,
    GraphRecursionError,
    GraphStopRequested,
    InterruptMismatchError,
    MetricsError,
    NodeError,
    NodeTimeoutError,
    ResourceNotFoundError,
    ResumeValidationError,
    SchemaVersionError,
    SerializationError,
    StaleStateError,
    StorageError,
    TransientStorageError,
)
from tenxgraph.core.exceptions.media_exceptions import UnsupportedMediaInputError
from tenxgraph.utils import ValidationError
```

## Quick reference

Use this table to find an exception by its code prefix. Codes ending in `_000` are the defaults; a raiser may pass a higher number (for example `NODE_TIMEOUT_001` or `STORAGE_CONFLICT_001`) for a specific case.

| Code | Class | Retryable | API status |
|---|---|---|---|
| `GRAPH_000` | `GraphError` | No | 500 |
| `NODE_000` | `NodeError` | Depends on cause | 500 |
| `NODE_TIMEOUT_000` | `NodeTimeoutError` | Sometimes | 500 |
| `RECURSION_000` | `GraphRecursionError` | No, needs a config change | 500 |
| `INTERRUPT_001` | `InterruptMismatchError` | No, send the current interrupt id | 409 |
| `INTERRUPT_002` | `ResumeValidationError` | No, send an answer that fits the schema | 422 |
| `INTERRUPT_003` | `NothingToResumeError` | No, the thread is not paused; send a normal message | 409 |
| `INTERRUPT_004` | `InterruptPendingError` | No, resume the thread with a `resume` value | 409 |
| `GRAPH_CLOSED_001` | `GraphClosedError` | Yes, on another instance | 503 `SERVICE_UNAVAILABLE`, `Retry-After: 5` |
| `GRAPH_NODE_MISSING_001` | `StoredNodeMissingError` | No, add a `node_aliases` entry or start a new thread | 409 |
| `STATE_FORMAT_001` | `StateFormatVersionError` | No, upgrade `10xgraph` | 500 |
| `STORAGE_000` | `StorageError` | No | 500 |
| `STORAGE_TRANSIENT_000` | `TransientStorageError` | Yes, with backoff | 503 |
| `STORAGE_SERIALIZATION_000` | `SerializationError` | No | 500 |
| `STORAGE_SCHEMA_000` | `SchemaVersionError` | No, needs migration | 422 |
| `STORAGE_NOT_FOUND_000` | `ResourceNotFoundError` | No | 500 |
| `STORAGE_CONFLICT_000` | `StaleStateError` | Yes, retry the same message | 409 |
| `METRICS_000` | `MetricsError` | No | 500 |
| none | `UnsupportedMediaInputError` | No | not mapped by the server |
| none | `ModelNotFoundError` | No, use a registered model name | 422 |
| none | `ValidationError` | No | 422 |
| none | `GraphStopRequested` | Not applicable | never reaches the server |

## Graph errors

`GraphError` is the base for failures in graph execution. Its default code is `GRAPH_000`, it is not retryable, and everything below it in the hierarchy is a `GraphError` too, so one `except GraphError` catches them all.

```python title="raise_graph_error.py"
from tenxgraph.core.exceptions import GraphError

raise GraphError(
    message="Graph failed to initialize",
    error_code="GRAPH_000",
    context={"graph_name": "my_agent"},
)
```

Common causes: invalid graph configuration, node initialization failure, an edge routing error. Other codes such as `GRAPH_001` are conventions you pass in when you raise your own `GraphError`; the library does not assign meaning to them.

## Node errors

`NodeError` (default `NODE_000`) reports a failure inside one node. Whether it is retryable depends on the cause, so read `context` and the message before retrying.

```python title="raise_node_error.py"
from tenxgraph.core.exceptions import NodeError

raise NodeError(
    message="Node execution failed",
    error_code="NODE_000",
    context={"node_name": "process_data", "input_size": 100},
)
```

Common causes: a tool that raised, invalid node input, resource exhaustion.

### Node or tool timeout

`NodeTimeoutError` (default `NODE_TIMEOUT_000`, a subclass of `NodeError`) is raised when a node or tool call exceeds its deadline. There are no default deadlines: set `node_timeout` and `tool_timeout` to turn them on. A transient hang is worth a retry; a genuinely slow operation is not.

Without a deadline, a node that hangs on a half-open socket or an unresponsive MCP server blocks the graph forever: the loop never advances a step, so the recursion limit never trips and the between-nodes stop check is never reached. The timeout turns that hang into a normal node error the execution loop can persist and report.

Common causes: a custom tool that never returns, an unresponsive MCP server, or a node that legitimately works longer than its deadline.

Fix: raise `node_timeout` or `tool_timeout` in the run config, or fix the hanging call. Pass `None` or a non-positive number to disable a deadline. See [execution deadlines](/docs/reference/python/graph#execution-deadlines).

## Recursion errors

`GraphRecursionError` (default `RECURSION_000`) is raised when a run takes more steps than `recursion_limit`, which defaults to 25. It is not retryable because the same input will loop the same way.

```python title="raise_recursion_error.py"
from tenxgraph.core.exceptions import GraphRecursionError

raise GraphRecursionError(
    message="Recursion limit exceeded in graph execution",
    error_code="RECURSION_000",
    context={"recursion_depth": 100, "max_depth": 50},
)
```

Common causes: a routing loop with no path to `END`, a tool the model keeps calling, a missing termination condition.

Fix: make sure every path reaches `END`, or raise `recursion_limit` in the run config if the work genuinely needs more steps.

## Storage errors

`StorageError` (default `STORAGE_000`) is the base for persistence failures in checkpointers and stores. It is not retryable; the subclasses below say which failures are.

### Transient storage error

`TransientStorageError` (`STORAGE_TRANSIENT_000`) marks a temporary failure that may succeed on retry: a connection timeout, a network interruption, lock contention. Retry with exponential backoff (see the helper below).

```python title="raise_transient_error.py"
from tenxgraph.core.exceptions import TransientStorageError

raise TransientStorageError(
    message="Database connection timeout",
    error_code="STORAGE_TRANSIENT_000",
    context={"operation": "read_thread", "timeout_ms": 5000},
)
```

### Serialization error

`SerializationError` (`STORAGE_SERIALIZATION_000`) means state or a message could not be encoded or decoded. It is not retryable because the data itself is the problem: an invalid state schema, corrupt checkpoint data, or a value that is not JSON-serializable. Keep state to serializable types.

### Schema version error

`SchemaVersionError` (`STORAGE_SCHEMA_000`) means schema version detection or migration failed. The usual cause is upgrading 10xGraph without migrating the database, or a database out of sync with the installed version. It is not retryable. Check the stored schema version against the installed version and migrate.

### Stored thread errors

`StoredNodeMissingError` (`GRAPH_NODE_MISSING_001`) means a thread was stored at a node the deployed graph no longer has, because a deploy renamed or removed it. The message names the node and the thread, and the `context` has `node_name`, `thread_id` and `available_nodes`. Fix: compile with `node_aliases={"old_name": "new_name"}`, restore the node, or start the thread over with a new `thread_id`. The API answers 409.

`StateFormatVersionError` (`STATE_FORMAT_001`) means stored state was written in a newer format than this version reads, typically after a rollback. The `context` has `found`, `supported` and `thread_id`. The state is left untouched. Fix: upgrade `10xgraph` to the version that wrote it. It is not retryable. The API answers 500 with a message that says to upgrade.

### Resource not found

`ResourceNotFoundError` (`STORAGE_NOT_FOUND_000`) means the requested thread, checkpoint or other resource does not exist in storage. Check the `thread_id`, whether the thread was deleted, and that the graph was compiled with a `checkpointer`. It is not retryable.

```python title="raise_not_found.py"
from tenxgraph.core.exceptions import ResourceNotFoundError

raise ResourceNotFoundError(
    message="Thread not found",
    error_code="STORAGE_NOT_FOUND_000",
    context={"thread_id": "abc123"},
)
```

### Stale state

`StaleStateError` (`STORAGE_CONFLICT_000`; the Postgres checkpointer raises `STORAGE_CONFLICT_001` for a version mismatch on write) means a state write lost its optimistic-concurrency check. Another execution committed a newer state for the same thread first, and committing anyway would silently discard that work, so the write is rejected.

The `context` holds `thread_id`, `expected_version` and `current_version`. Common causes: two requests processing the same `thread_id` at once, several replicas serving one thread, or a retried request racing the original.

Fix: reload the latest state and retry the turn rather than overwriting blindly. On conflict the checkpointer invalidates its cache for the thread, so the next read comes from Postgres. The API server has no dedicated handler for this error, so it surfaces as a 500 from the generic `StorageError` handler. See [Durability and concurrency](/docs/serve/data/checkpointing#durability-and-concurrency).

### Metrics error

`MetricsError` (`METRICS_000`) reports a failed metrics emission. It is not retryable and is non-critical: a metrics failure should not interrupt a run.

## Resume errors

These errors come from resuming a thread paused by `interrupt()`, or from sending the wrong kind of input to one. Each is also a `ValueError`, and nothing is recorded when any of them is raised.

`InterruptMismatchError` (`INTERRUPT_001`): the resume input carried `resume_interrupt_id`, and it is not the id of the pending interrupt. Typical causes are a stale tab or a retried request after the first answer was consumed. The `context` has `expected` and `received`. Fix: read the pending interrupt again and send its id.

`ResumeValidationError` (`INTERRUPT_002`): the resume value fails the interrupt's `response_schema`. The `context` has `interrupt_id` and `errors`. Only `type`, `enum`, `properties`, `required` and `items` are checked. Fix: send a value that fits the schema. A `None` resume is never checked.

`NothingToResumeError` (`INTERRUPT_003`): a `resume` was sent to a thread that is not paused at an `interrupt()`. Fix: send a normal message instead.

`InterruptPendingError` (`INTERRUPT_004`): a plain new message was sent to a thread that is paused at an `interrupt()`. The paused node needs the answer. The message names the interrupt id and node. Fix: resume the thread with `{"resume": value}`.

The API server returns 409 for `INTERRUPT_001`, `INTERRUPT_003` and `INTERRUPT_004`, and 422 for `INTERRUPT_002`. See [Interrupts](/docs/build/human-approval#bind-a-resume-to-its-interrupt).

## Control flow signals

`GraphStopRequested` is not a failure. It is raised inside a node when a stop is requested mid-run. The execution loop catches it, marks the run stopped, persists that, and returns normally. It has no error code and one attribute, `node_name`, the node that was running when the stop arrived.

Do not catch it in node code or in a broad `except Exception` around `invoke`, or you turn a clean stop into an error.

## Media errors

`UnsupportedMediaInputError` is raised before the provider call when the model does not support the media type or no transport path exists. It has no error code.

| Attribute | Type | Description |
|---|---|---|
| `provider` | `str` | Provider identifier, for example `openai` |
| `model` | `str` | Model name |
| `media_type` | `str` | Kind of media, for example `image` or `document` |
| `source_kind` | `str` | How the media was supplied, for example `url` or `file_id` |
| `transports_attempted` | `list[MediaTransportMode]` | Transport modes tried before failing |

Its `to_dict()` returns `error_type`, `provider`, `model`, `media_type`, `source_kind`, `transports_attempted` and `message`; it has no `error_code` or `context`.

```python title="handle_media_error.py"
from tenxgraph.core.exceptions.media_exceptions import UnsupportedMediaInputError


async def run(app, messages):
    try:
        return await app.ainvoke({"messages": messages})
    except UnsupportedMediaInputError as e:
        # Switch to a model that accepts this media type, or drop the attachment
        print(f"{e.provider}/{e.model} does not support {e.media_type} inputs")
        raise
```

Fix: use a model that supports the media type, or remove the media input.

## Validation errors

`ValidationError` is raised by input validators when a message violates a policy. It has no error code. It carries `violation_type` (a string), `details` (a dict) and the message as its text.

Violation types raised by the built-in validators:

| `violation_type` | Raised by | Meaning |
|---|---|---|
| `length_exceeded` | `PromptInjectionValidator` | Input longer than `max_length` |
| `injection_pattern` | `PromptInjectionValidator` | Input matched a blocked injection pattern |
| `encoding_attack` | `PromptInjectionValidator` | Obfuscation through encoding detected |
| `suspicious_keywords` | `PromptInjectionValidator` | Too many attack-related keywords |
| `payload_splitting` | `PromptInjectionValidator` | Attack split across inputs |
| `invalid_role` | `MessageContentValidator` | Message role not in `allowed_roles` |
| `too_many_blocks` | `MessageContentValidator` | More content blocks than `max_content_blocks` |

Custom validators can raise any `violation_type` string. In `strict_mode=True` the prompt injection validator raises; otherwise it logs a warning and sanitizes.

```python title="handle_validation_error.py"
from tenxgraph.utils import ValidationError


async def run(app, messages):
    try:
        return await app.ainvoke({"messages": messages})
    except ValidationError as e:
        # Reject the input and report why
        print(f"Rejected: {e} (type={e.violation_type}, details={e.details})")
        raise
```

Fix: inspect `violation_type`, change the input, or tune the validator. Register validators on a `CallbackManager` passed to `compile(callback_manager=...)`.

## Symptom lookup

Start from what you see and jump to the code that explains it.

| Symptom | Likely error | What to do |
|---|---|---|
| Run stops on a step limit, repeated tool calls | `RECURSION_000` | Give every path a route to `END`, or raise `recursion_limit` |
| A node or tool hangs, then fails with a deadline error | `NODE_TIMEOUT_000` | Fix the hanging call, or set `node_timeout` / `tool_timeout` |
| Empty history or not-found for a thread | `STORAGE_NOT_FOUND_000` | Check the `thread_id` and that the graph has a `checkpointer` |
| Intermittent connection errors under load | `STORAGE_TRANSIENT_000` | Retry with backoff, check connection pool limits |
| Checkpoint fails to encode or decode | `STORAGE_SERIALIZATION_000` | Keep state to JSON-serializable types |
| Errors after upgrading the package | `STORAGE_SCHEMA_000` | Migrate the database |
| Concurrent writes to one thread fail | `STORAGE_CONFLICT_000` | Retry with the same message |
| Resume rejected with a wrong-interrupt message | `INTERRUPT_001` | Read the pending interrupt and send its id |
| Resume rejected for the answer's shape | `INTERRUPT_002` | Send a value that matches `response_schema` |
| `resume` sent to a thread that is not paused | `INTERRUPT_003` | Send a normal message |
| New message sent to a thread paused at `interrupt()` | `INTERRUPT_004` | Resume with `{"resume": value}` |
| `409 thread is busy` from the API server | none (not a core error) | Wait for the running run, or send `on_busy: "cancel"` |
| User input rejected | `ValidationError` | Inspect `violation_type`, tune the validator |
| Media input rejected | `UnsupportedMediaInputError` | Use a model that supports the media type |
| A tool or node raised | `NODE_000` | Read the tool error in the logs, test the tool alone |

Run limits are run-config keys, not `compile()` arguments:

```python title="run_config.py"
config = {
    "thread_id": "support-42",
    "recursion_limit": 50,  # max steps before GraphRecursionError (default 25)
    "node_timeout": 60,     # seconds per node (no default)
    "tool_timeout": 30,     # seconds per tool call (no default)
}
result = await app.ainvoke({"messages": [...]}, config)
```

## HTTP status from the API server

The server maps exceptions to responses in `tenxgraph_api/src/app/core/exceptions/handle_errors.py`. In production mode the message is sanitized.

| Exception | Status |
|---|---|
| `ValidationError` (input validators), `SchemaVersionError` | 422 |
| `GraphError`, `NodeError`, `GraphRecursionError`, `StorageError` (including `ResourceNotFoundError`), `SerializationError`, `MetricsError` | 500 |
| `TransientStorageError` | 503 |
| `InterruptMismatchError` and a resume `interrupt_id` that does not match | 409 |
| `StoredNodeMissingError` | 409 |
| `StaleStateError` | 409, body `{"error": "state_conflict", "detail": ..., "thread_id": ...}` |
| `StateFormatVersionError` | 500 (message says to upgrade) |
| `ResumeValidationError` | 422 |

`RATE_LIMIT_UNAVAILABLE` is a `503` from the rate limiter, not a core exception: the cache store behind the rate limiter raised an error and `fail_open` is `false`. It carries `Retry-After: 5`. The code `RATE_LIMIT_EXCEEDED` (429) stays for a real limit hit.

A `429` is not a core exception either. The server returns it when the `rate_limit` window is used up (`error.code` `RATE_LIMIT_EXCEEDED`, with a `Retry-After` header) or when one user has more than `runs.max_concurrent_per_user` runs in flight (standard body, code `HTTPException`, no `Retry-After`).

In production the message of a 5xx response is replaced by a generic text and the real error goes to the server log. Messages of 4xx `HTTPException` errors are kept. Handled 4xx errors are logged at `WARNING` with no traceback, and 5xx errors at `ERROR` with the traceback, so alert rules for 4xx traffic must match `WARNING`. A missing checkpointer answers `503` (`Checkpointer is not configured`), a thread state update with a bad `context` answers `422`, and a message id missing from a thread answers `404`.

A `409` with the message `thread is busy` is not a core exception. The server returns it when another run is still active on the thread after 30 seconds. It uses the standard error body (`error.code` `HTTPException`), not the `state_conflict` shape.

A `409` with `error.code` `MESSAGE_ALREADY_PROCESSED` is not a core exception either. The request resent a user message (same `message_id`) whose run already completed, or that is not the thread's latest user message. Send a new message with a new `message_id`, or resend with the same `Idempotency-Key` header to get the finished run's result. A resent latest message whose run did not finish (failed, `state_conflict`, cancelled, stopped or crashed) is not refused: the run continues from where it stopped without storing the message again.

## Structured error responses

Every coded exception has `to_dict()`, returning `error_type`, `error_code`, `message` and `context`. Use it for structured logs and API responses.

```python title="structured_error.py"
from tenxgraph.core.exceptions import GraphRecursionError

try:
    raise GraphRecursionError(
        message="Recursion limit exceeded",
        context={"recursion_depth": 100, "max_depth": 50},
    )
except GraphRecursionError as e:
    print(e.to_dict())
    # {'error_type': 'GraphRecursionError', 'error_code': 'RECURSION_000',
    #  'message': 'Recursion limit exceeded',
    #  'context': {'recursion_depth': 100, 'max_depth': 50}}
```

## Handle errors in your code

Catch the most specific class first, because subclasses must precede their bases.

```python title="handle_errors.py"
from tenxgraph.core.exceptions import (
    GraphError,
    GraphRecursionError,
    StaleStateError,
    StorageError,
    TransientStorageError,
)


async def run_turn(app, messages, config):
    try:
        return await app.ainvoke({"messages": messages}, config)
    except GraphRecursionError as e:
        print(f"Loop detected: {e.error_code}")  # fix routing or raise recursion_limit
        raise
    except StaleStateError:
        raise  # reload the thread state and retry the turn
    except TransientStorageError:
        raise  # safe to retry, see the backoff helper below
    except StorageError as e:
        print(f"Storage error: {e.error_code}")
        raise
    except GraphError as e:
        print(f"Graph error: {e.error_code}")
        raise
```

### Retry transient errors with backoff

This helper retries only `TransientStorageError`, doubling the delay each attempt, and re-raises after the last one.

```python title="retry.py"
import asyncio

from tenxgraph.core.exceptions import TransientStorageError


async def retry_with_backoff(func, max_retries=3, base_delay=1.0):
    for attempt in range(max_retries):
        try:
            return await func()
        except TransientStorageError:
            if attempt == max_retries - 1:
                raise
            await asyncio.sleep(base_delay * (2**attempt))


# Usage: result = await retry_with_backoff(lambda: app.ainvoke({"messages": msgs}, config))
```

<a id="python-exceptions"></a>

## Exception classes

10xGraph raises typed exceptions that distinguish retryable storage failures from permanent errors, execution faults from control flow, and capability mismatches from input corruption. Most carry an error code and a context dict, and serialize to a dictionary through `to_dict()`. This section lists every class in `tenxgraph.core.exceptions`, with signatures, defaults and examples.

```python
from tenxgraph.core.exceptions import (
    GraphError,
    GraphRecursionError,
    GraphStopRequested,
    InterruptMismatchError,
    MessageNotFoundError,
    MetricsError,
    ModelNotFoundError,
    NodeError,
    NodeTimeoutError,
    ResourceNotFoundError,
    ResumeValidationError,
    SchemaVersionError,
    SerializationError,
    StaleStateError,
    StorageError,
    ToolDenied,
    TransientStorageError,
)

# Not re-exported from the package, import it from its module
from tenxgraph.core.exceptions.media_exceptions import UnsupportedMediaInputError
```

### Exception hierarchy and API status codes

Most 10xGraph exceptions carry an `error_code`, a `message` and a `context` dict, and share a `to_dict()` method. Exception context is redacted in logs, but `err.context` keeps the real values, so do not forward it to a client unfiltered. For exceptions that are not 10xGraph's own, the text a client sees (the stream `ERROR` chunk `reason` and `state.error`) shows only the exception type; server logs keep the full text. When you run the API server, its error handlers map each class to an HTTP status, shown below. Subclasses fall under their parent's handler unless the table lists them.

```text
Exception
  GraphError
    NodeError
      NodeTimeoutError
    GraphRecursionError
    InterruptMismatchError (also ValueError)
    ResumeValidationError (also ValueError)
  GraphStopRequested
  StorageError
    TransientStorageError
    SerializationError
    SchemaVersionError
    StaleStateError
    ResourceNotFoundError
  MetricsError
  ToolDenied
  UnsupportedMediaInputError
  ModelNotFoundError (also ValueError)
  MessageNotFoundError (also IndexError and ValueError)
```

| Exception | HTTP status from the API server |
|---|---|
| GraphError, NodeError, NodeTimeoutError, GraphRecursionError | 500 |
| StorageError, SerializationError, ResourceNotFoundError | 500 |
| TransientStorageError | 503 |
| SchemaVersionError | 422 |
| StaleStateError | 409 |
| InterruptMismatchError | 409 (raised by a resume that names the wrong interrupt) |
| ResumeValidationError | 422 |
| MetricsError | 500 |
| ModelNotFoundError | 422, with its message kept in production |

`str(error)` returns `"[error_code] message"`. Each constructor also logs the error on the `tenxgraph.exceptions` logger.

### GraphError

Base exception for graph-related errors.

**Signature**

```python
class GraphError(Exception):
    def __init__(
        self,
        message: str,
        error_code: str = "GRAPH_000",
        context: dict[str, Any] | None = None,
    ) -> None: ...
```

**Parameters**

| Name | Type | Default | Description |
|---|---|---|---|
| message | str | Required | Human-readable description of the error. |
| error_code | str | `"GRAPH_000"` | Unique error code for categorization. |
| context | dict[str, Any] \| None | None | Additional contextual information (JSON-serializable). |

**Attributes**

| Name | Type | Description |
|---|---|---|
| message | str | The error message. |
| error_code | str | The error code. |
| context | dict[str, Any] | Contextual data. |

**Methods**

| Name | Return | Description |
|---|---|---|
| to_dict() | dict[str, Any] | Returns structured error with error_type, error_code, message, and context. |

**Example**

```python
from tenxgraph.core.exceptions import GraphError

try:
    raise GraphError(
        message="Invalid graph structure",
        error_code="GRAPH_001",
        context={"node_count": 5},
    )
except GraphError as e:
    print(e.to_dict())
    # {'error_type': 'GraphError', 'error_code': 'GRAPH_001', ...}
```

### NodeError

Exception for node-specific errors; inherits from GraphError.

**Signature**

```python
class NodeError(GraphError):
    def __init__(
        self,
        message: str,
        error_code: str = "NODE_000",
        context: dict[str, Any] | None = None,
    ) -> None: ...
```

**Parameters**

| Name | Type | Default | Description |
|---|---|---|---|
| message | str | Required | Description of the node error. |
| error_code | str | `"NODE_000"` | Unique error code for categorization. |
| context | dict[str, Any] \| None | None | Additional contextual information. |

**Base class**: GraphError

**Example**

```python
from tenxgraph.core.exceptions import NodeError

raise NodeError(
    message="Node failed to execute",
    error_code="NODE_001",
    context={"node_name": "process_data"},
)
```

### NodeTimeoutError

Raised when a node or tool exceeds its allotted execution time; inherits from NodeError.

Timing out a hanging node (a half-open socket in an MCP tool, a custom tool that never returns) converts indefinite hangs into recoverable node errors that the execution loop can persist and retry.

**Signature**

```python
class NodeTimeoutError(NodeError):
    def __init__(
        self,
        message: str,
        error_code: str = "NODE_TIMEOUT_000",
        context: dict[str, Any] | None = None,
    ) -> None: ...
```

**Parameters**

| Name | Type | Default | Description |
|---|---|---|---|
| message | str | Required | Description of the timeout. |
| error_code | str | `"NODE_TIMEOUT_000"` | Unique error code for categorization. |
| context | dict[str, Any] \| None | None | Additional contextual information. |

**Base class**: NodeError

**Example**

```python
from tenxgraph.core.exceptions import NodeTimeoutError

raise NodeTimeoutError(
    message="Node 'fetch' exceeded its 300s timeout",
    error_code="NODE_TIMEOUT_001",
    context={"node_name": "fetch", "timeout": 300.0},
)
```

### GraphRecursionError

Raised when graph execution exceeds the recursion limit; inherits from GraphError.

The default recursion limit is 25. Exceeding it typically indicates an infinite loop or misconfigured conditional routing.

**Signature**

```python
class GraphRecursionError(GraphError):
    def __init__(
        self,
        message: str,
        error_code: str = "RECURSION_000",
        context: dict[str, Any] | None = None,
    ) -> None: ...
```

**Parameters**

| Name | Type | Default | Description |
|---|---|---|---|
| message | str | Required | Description of the recursion error. |
| error_code | str | `"RECURSION_000"` | Unique error code for categorization. |
| context | dict[str, Any] \| None | None | Additional contextual information (e.g., recursion_depth, max_depth). |

**Base class**: GraphError

**Example**

```python
from tenxgraph.core.exceptions import GraphRecursionError

raise GraphRecursionError(
    message="Recursion limit exceeded",
    error_code="RECURSION_001",
    context={"recursion_depth": 26, "max_depth": 25},
)
```

### InterruptMismatchError

Raised when a resume names an interrupt that is not the one the thread is paused at. Inherits from `GraphError` and `ValueError`, so handlers for a bad resume keep working.

A resume can carry `resume_interrupt_id` (the `id` of the pending interrupt). If it differs from the pending id, for example in a stale tab or a retried request, the answer is rejected and nothing is recorded.

**Signature**

```python
class InterruptMismatchError(GraphError, ValueError):
    def __init__(
        self,
        message: str,
        error_code: str = "INTERRUPT_001",
        context: dict[str, Any] | None = None,
    ) -> None: ...
```

**Base classes**: GraphError, ValueError

**Example**

```python
from tenxgraph.core.exceptions import InterruptMismatchError

try:
    await app.ainvoke(
        {"resume": {"approved": True}, "resume_interrupt_id": "int_a"},
        config,
    )
except InterruptMismatchError as e:
    print(e.context)  # {"expected": "<pending id>", "received": "int_a"}
```

See [Interrupts](/docs/build/human-approval#bind-a-resume-to-its-interrupt).

### ResumeValidationError

Raised when a resume value does not satisfy the pending interrupt's `response_schema`. Nothing is recorded. Inherits from `GraphError` and `ValueError`. A `None` resume (a cancel) is never checked.

The check supports the JSON Schema keywords `type`, `enum`, `properties`, `required` and `items` (a single schema), and ignores any other keyword.

**Signature**

```python
class ResumeValidationError(GraphError, ValueError):
    def __init__(
        self,
        message: str,
        error_code: str = "INTERRUPT_002",
        context: dict[str, Any] | None = None,
    ) -> None: ...
```

**Base classes**: GraphError, ValueError

The `context` holds `interrupt_id` and `errors`, a list of problems such as `$.approved: expected boolean`.

### GraphStopRequested

Signals that a stop was requested while a node was still running; not a failure but control flow.

This is raised internally to distinguish a cooperative stop from a genuine error. The execution loop catches it, marks the run stopped, persists that state, and returns normally without raising.

**Signature**

```python
class GraphStopRequested(Exception):
    def __init__(self, node_name: str | None = None) -> None: ...
```

**Parameters**

| Name | Type | Default | Description |
|---|---|---|---|
| node_name | str \| None | None | Name of the node that was running when stop was requested. |

**Attributes**

| Name | Type | Description |
|---|---|---|
| node_name | str \| None | The name of the node, if known. |

**Example**

```python
from tenxgraph.core.exceptions import GraphStopRequested

# Typically raised by the execution loop during stop handling
raise GraphStopRequested(node_name="fetch_data")
```

### StorageError

Base exception for non-retryable storage layer errors; inherits from Exception.

Provides structured error handling with error codes and context. Subclasses distinguish retryable transient failures from permanent ones.

**Signature**

```python
class StorageError(Exception):
    def __init__(
        self,
        message: str,
        error_code: str = "STORAGE_000",
        context: dict[str, Any] | None = None,
    ) -> None: ...
```

**Parameters**

| Name | Type | Default | Description |
|---|---|---|---|
| message | str | Required | Description of the error. |
| error_code | str | `"STORAGE_000"` | Unique error code for categorization. |
| context | dict[str, Any] \| None | None | Additional contextual information. |

**Attributes**

| Name | Type | Description |
|---|---|---|
| message | str | The error message. |
| error_code | str | The error code. |
| context | dict[str, Any] | Contextual data. |

**Methods**

| Name | Return | Description |
|---|---|---|
| to_dict() | dict[str, Any] | Returns structured error with error_type, error_code, message, and context. |

**Example**

```python
from tenxgraph.core.exceptions import StorageError

raise StorageError(
    message="Database connection failed",
    error_code="STORAGE_001",
    context={"host": "db.example.com"},
)
```

### TransientStorageError

Retryable storage error (connection drops, timeouts); inherits from StorageError.

These errors indicate temporary failures that may succeed on retry. The caller should retry with exponential backoff. The API server returns HTTP 503 for it.

**Signature**

```python
class TransientStorageError(StorageError):
    def __init__(
        self,
        message: str,
        error_code: str = "STORAGE_TRANSIENT_000",
        context: dict[str, Any] | None = None,
    ) -> None: ...
```

**Parameters**

| Name | Type | Default | Description |
|---|---|---|---|
| message | str | Required | Description of the transient error. |
| error_code | str | `"STORAGE_TRANSIENT_000"` | Unique error code for categorization. |
| context | dict[str, Any] \| None | None | Additional contextual information. |

**Base class**: StorageError

**Example**

```python
from tenxgraph.core.exceptions import TransientStorageError

raise TransientStorageError(
    message="Redis connection timeout",
    error_code="STORAGE_TRANSIENT_001",
    context={"timeout": 5.0},
)
```

### SerializationError

Raised when serialization or deserialization of state and messages fails; inherits from StorageError.

This is a permanent failure in data marshaling, not a transient issue. It typically indicates corrupted data or a schema mismatch.

**Signature**

```python
class SerializationError(StorageError):
    def __init__(
        self,
        message: str,
        error_code: str = "STORAGE_SERIALIZATION_000",
        context: dict[str, Any] | None = None,
    ) -> None: ...
```

**Parameters**

| Name | Type | Default | Description |
|---|---|---|---|
| message | str | Required | Description of the serialization error. |
| error_code | str | `"STORAGE_SERIALIZATION_000"` | Unique error code for categorization. |
| context | dict[str, Any] \| None | None | Additional contextual information. |

**Base class**: StorageError

**Example**

```python
from tenxgraph.core.exceptions import SerializationError

raise SerializationError(
    message="Failed to deserialize message content",
    error_code="STORAGE_SERIALIZATION_001",
    context={"message_id": "msg_123"},
)
```

### SchemaVersionError

Raised when schema version detection or migration fails; inherits from StorageError.

This indicates a mismatch between the database schema and the code expectations, typically during startup or upgrade.

**Signature**

```python
class SchemaVersionError(StorageError):
    def __init__(
        self,
        message: str,
        error_code: str = "STORAGE_SCHEMA_000",
        context: dict[str, Any] | None = None,
    ) -> None: ...
```

**Parameters**

| Name | Type | Default | Description |
|---|---|---|---|
| message | str | Required | Description of the schema version error. |
| error_code | str | `"STORAGE_SCHEMA_000"` | Unique error code for categorization. |
| context | dict[str, Any] \| None | None | Additional contextual information. |

**Base class**: StorageError

**Example**

```python
from tenxgraph.core.exceptions import SchemaVersionError

raise SchemaVersionError(
    message="Database schema version 3 not supported by code version 2.0",
    error_code="STORAGE_SCHEMA_001",
    context={"db_version": 3, "code_version": 2},
)
```

### StaleStateError

Raised when a durable state write loses an optimistic-concurrency check; inherits from StorageError.

The writer based its update on a state version that is no longer current because another execution committed a newer state for the same thread in the meantime. Committing anyway would silently discard that other execution's work, so the write is rejected. The caller should reload the latest state and retry.

**Signature**

```python
class StaleStateError(StorageError):
    def __init__(
        self,
        message: str,
        error_code: str = "STORAGE_CONFLICT_000",
        context: dict[str, Any] | None = None,
    ) -> None: ...
```

**Parameters**

| Name | Type | Default | Description |
|---|---|---|---|
| message | str | Required | Description of the concurrency conflict. |
| error_code | str | `"STORAGE_CONFLICT_000"` | Unique error code for categorization. |
| context | dict[str, Any] \| None | None | Additional contextual information (e.g., thread_id, expected_version, actual_version). |

**Base class**: StorageError

**API response**: HTTP 409 Conflict

**Example**

```python
from tenxgraph.core.exceptions import StaleStateError

raise StaleStateError(
    message="State was updated by another execution",
    error_code="STORAGE_CONFLICT_001",
    context={"thread_id": "thread_abc", "expected_version": 5, "actual_version": 6},
)
```

### ResourceNotFoundError

Raised when a requested resource is not found in storage; inherits from StorageError.

**Signature**

```python
class ResourceNotFoundError(StorageError):
    def __init__(
        self,
        message: str,
        error_code: str = "STORAGE_NOT_FOUND_000",
        context: dict[str, Any] | None = None,
    ) -> None: ...
```

**Parameters**

| Name | Type | Default | Description |
|---|---|---|---|
| message | str | Required | Description of the not found error. |
| error_code | str | `"STORAGE_NOT_FOUND_000"` | Unique error code for categorization. |
| context | dict[str, Any] \| None | None | Additional contextual information (e.g., thread_id, resource_type). |

**Base class**: StorageError

**Example**

```python
from tenxgraph.core.exceptions import ResourceNotFoundError

raise ResourceNotFoundError(
    message="Thread not found",
    error_code="STORAGE_NOT_FOUND_001",
    context={"thread_id": "thread_xyz"},
)
```

### MessageNotFoundError

Raised by `aget_message` on every checkpointer when the thread has no message with that id. It is both an `IndexError` and a `ValueError`, so code that caught either one keeps working. The text is `"Message not found"` and does not say whether the thread exists or belongs to someone else.

**Signature**

```python
class MessageNotFoundError(IndexError, ValueError):
    def __init__(self) -> None: ...
```

**Example**

```python
from tenxgraph.core.exceptions import MessageNotFoundError

try:
    message = await checkpointer.aget_message(config, "missing-id")
except MessageNotFoundError:
    message = None
```

### ToolDenied

Blocks a tool call by policy. Raise it from a `before_invoke` callback for `InvocationType.TOOL` or `InvocationType.MCP`, or from the tool itself. The tool does not run, and `on_error` recovery is skipped, so a recovery result cannot turn a block into a success. The model gets a failed tool result, `"Denied by policy: <tool>. <reason>"`. The denial is logged with the tool name, user id and reason, never argument values. The tool event has status `denied`, the stream chunk has status `tool_denied`, and the trace span gets `tenxgraph.tool.denied`.

`reason` goes to the model, the logs and the events, so keep it short and free of secrets and argument values. `ToolGuard` raises it for you; see [Zero-trust agents](/docs/serve/security/zero-trust-agents).

**Signature**

```python
class ToolDenied(Exception):
    def __init__(self, reason: str = DEFAULT_DENIED_REASON, *, tool_name: str | None = None) -> None: ...
```

`reason` (default `"This tool call is not allowed."`) is kept as an attribute, safe to show to the model. `tool_name` is filled in by the tool node when you do not pass it.

**Example**

```python
from tenxgraph.core.exceptions import ToolDenied


async def no_deletes(context, input_data):
    if context.function_name.startswith("delete_"):
        raise ToolDenied("Deleting is turned off for this assistant.")
    return input_data
```

### MetricsError

Raised when metrics emission fails; inherits from Exception.

Metrics failures are typically non-critical and should be logged but not propagated. Catch and log it rather than letting it stop a run.

**Signature**

```python
class MetricsError(Exception):
    def __init__(
        self,
        message: str,
        error_code: str = "METRICS_000",
        context: dict[str, Any] | None = None,
    ) -> None: ...
```

**Parameters**

| Name | Type | Default | Description |
|---|---|---|---|
| message | str | Required | Description of the metrics error. |
| error_code | str | `"METRICS_000"` | Unique error code for categorization. |
| context | dict[str, Any] \| None | None | Additional contextual information. |

**Attributes**

| Name | Type | Description |
|---|---|---|
| message | str | The error message. |
| error_code | str | The error code. |
| context | dict[str, Any] | Contextual data. |

**Methods**

| Name | Return | Description |
|---|---|---|
| to_dict() | dict[str, Any] | Returns structured error with error_type, error_code, message, and context. |

**Example**

```python
from tenxgraph.core.exceptions import MetricsError

try:
    raise MetricsError(
        message="Failed to send metrics to collector",
        error_code="METRICS_001",
        context={"collector": "prometheus"},
    )
except MetricsError:
    # Log and continue; do not fail execution
    pass
```

### UnsupportedMediaInputError

Raised when a provider or model cannot accept a given media input; inherits from Exception.

This error is raised before the provider call when the target model does not support the media type or no viable transport path exists. If you omit `message`, one is built from the other parameters and ends with a suggestion, such as using a vision-capable model for images or uploading the file first for URLs.

**Signature**

```python
class UnsupportedMediaInputError(Exception):
    def __init__(
        self,
        provider: str,
        model: str,
        media_type: str,
        source_kind: str,
        transports_attempted: list[MediaTransportMode] | None = None,
        message: str | None = None,
    ) -> None: ...
```

**Parameters**

| Name | Type | Default | Description |
|---|---|---|---|
| provider | str | Required | Provider identifier (e.g. "openai", "google", "anthropic"). |
| model | str | Required | Model name (e.g. "gpt-4o", "gemini-1.5-pro"). |
| media_type | str | Required | Type of media (e.g. "image", "document", "audio"). |
| source_kind | str | Required | How the media was provided: "url", "file_id", "data", or "internal_ref". |
| transports_attempted | list[MediaTransportMode] \| None | None | List of transport modes that were tried before giving up. |
| message | str \| None | None | Custom error message; if None, one is built from the parameters. |

**Attributes**

| Name | Type | Description |
|---|---|---|
| provider | str | Provider identifier. |
| model | str | Model name. |
| media_type | str | Type of media. |
| source_kind | str | Source kind (url, file_id, data, internal_ref). |
| transports_attempted | list[MediaTransportMode] | The transports that were attempted. |
| message | str | The error message. |

**Methods**

| Name | Return | Description |
|---|---|---|
| to_dict() | dict[str, Any] | Returns error_type, provider, model, media_type, source_kind, transports_attempted (as a list of string values), and message. |

**Example**

```python
from tenxgraph.core.exceptions import UnsupportedMediaInputError
from tenxgraph.storage.media.capabilities import MediaTransportMode

raise UnsupportedMediaInputError(
    provider="openai",
    model="gpt-4o",
    media_type="audio",
    source_kind="url",
    transports_attempted=[MediaTransportMode.remote_url],
)
```

### ModelNotFoundError

Raised when the run config names a model that is not in the Agent's `model_registry`. It is a subclass of `ValueError`, has no error code, and is raised before the model is called. See [Model registry](/docs/reference/python/agent#model-registry).

**Signature**

```python
class ModelNotFoundError(ValueError):
    def __init__(self, name: object, node_name: str | None, registered: list[str]) -> None: ...
```

**Attributes**

| Name | Type | Description |
|---|---|---|
| name | object | The value the run config carried. |
| node_name | str \| None | The Agent node that read it. |
| registered | list[str] | The registered names. |

The message has the form `model 'x' is not registered on agent node 'MAIN'; registered: openai, gemini, vllm`. It lists names only, no keys or URLs, so the API server returns it as a `422` in production too.

**Example**

```python
from tenxgraph.core.exceptions import ModelNotFoundError

try:
    await app.ainvoke(state, config={"thread_id": "t1", "model": "gpt-5"})
except ModelNotFoundError as err:
    print(err.registered)
```

## Related docs

- [API server troubleshooting](/docs/troubleshooting#api-server): common server errors and fixes
- [Durability and concurrency](/docs/serve/data/checkpointing#durability-and-concurrency): handling `StaleStateError` and thread isolation
- [Production checklist](/docs/serve/deploy/production-checklist): production hardening and error recovery
- [Testing reference](/docs/reference/python/testing): test utilities and validation helpers
