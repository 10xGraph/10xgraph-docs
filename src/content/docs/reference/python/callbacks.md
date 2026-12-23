---
title: "Callbacks and lifecycle hooks"
seoTitle: "Callbacks API reference (Python)"
description: "Reference for CallbackManager, InvocationType, CallbackContext, callback base classes, input validators and graph lifecycle hooks such as GraphLifecycleHook."
section: "Reference"
group: "Python library"
order: 140
label: Callback Manager
updated: "2026-12-23"
---

`CallbackManager` is the registry that runs your hooks around every model call, tool call, MCP call and skill call, and that runs input validators on incoming messages. You register callbacks per `InvocationType`, then pass the manager to `graph.compile(callback_manager=...)`. For worked patterns see [Use callbacks](/docs/build/routing-and-callbacks#callbacks).

For hooks that run at structural points of a run (start, end, error, interrupt, resume, checkpoint), see [Lifecycle callbacks](#lifecycle-callbacks).

## On this page

- [Import paths](#import-paths)
- [CallbackManager](#callbackmanager)
- [InvocationType](#invocationtype)
- [CallbackContext](#callbackcontext)
- [BeforeInvokeCallback](#beforeinvokecallback)
- [AfterInvokeCallback](#afterinvokecallback)
- [OnErrorCallback](#onerrorcallback)
- [BaseValidator](#basevalidator)
- [ValidationError](#validationerror)
- [PromptInjectionValidator](#promptinjectionvalidator)
- [MessageContentValidator](#messagecontentvalidator)
- [register_default_validators](#register_default_validators)
- [Graph lifecycle hooks](#lifecycle-callbacks)
- [Common errors](#common-errors)

## Import paths

All names below are exported from `tenxgraph.utils`. The validators are also available from `tenxgraph.utils.validators`.

```python
# Callback system
from tenxgraph.utils import (
    CallbackManager,
    InvocationType,
    CallbackContext,
    BeforeInvokeCallback,
    AfterInvokeCallback,
    OnErrorCallback,
    BaseValidator,
)

# Validators
from tenxgraph.utils.validators import (
    PromptInjectionValidator,
    MessageContentValidator,
    ValidationError,
    register_default_validators,
)
```

## CallbackManager

`CallbackManager()` takes no arguments and starts with empty registries. Callbacks for the same type run in registration order, each receiving the output of the previous one.

```python
from tenxgraph.utils import CallbackManager

cbm = CallbackManager()
# app = graph.compile(callback_manager=cbm)
```

### Registration methods

| Method | Signature | Description |
|---|---|---|
| `register_before_invoke` | `(invocation_type, callback) -> None` | Run `callback` before an invocation of that type. |
| `register_after_invoke` | `(invocation_type, callback) -> None` | Run `callback` after an invocation of that type. |
| `register_on_error` | `(invocation_type, callback) -> None` | Run `callback` when an invocation of that type fails. |
| `register_input_validator` | `(validator: BaseValidator) -> None` | Add a validator for incoming messages. |
| `register_lifecycle_hook` | `(hook: GraphLifecycleHook) -> None` | Add a graph lifecycle hook. See [Lifecycle callbacks](#lifecycle-callbacks). |
| `clear_callbacks` | `(invocation_type: InvocationType \| None = None) -> None` | Remove before, after and error callbacks for one type, or for all types when `None`. Validators are not cleared. |
| `get_callback_counts` | `() -> dict[str, dict[str, int]]` | Counts per invocation type value, with keys `before_invoke`, `after_invoke` and `on_error`. |

Each `callback` may be an instance of the matching abstract class or a plain function (sync or async) with the same arguments.

### Execution methods

The framework calls these for you. You only call them directly in tests.

| Method | Signature | Returns |
|---|---|---|
| `execute_before_invoke` | `async (context, input_data)` | The input after all before callbacks. |
| `execute_after_invoke` | `async (context, input_data, output_data)` | The output after all after callbacks. |
| `execute_on_error` | `async (context, input_data, error)` | A `Message` from an error callback, or `None`. |
| `execute_validators` | `async (messages: list[Message], config: dict \| None = None)` | `True` when every validator passes. |

If a before or after callback raises, the manager runs the error callbacks for that type and then re-raises the exception. If an error callback itself raises, the failure is logged and the next error callback runs.

## InvocationType

`InvocationType` is a string enum that selects which kind of call a callback fires on.

| Value | Fires when |
|---|---|
| `InvocationType.AI` | The model provider is called. |
| `InvocationType.TOOL` | A local Python tool function is called. |
| `InvocationType.MCP` | An MCP tool call is made. |
| `InvocationType.INPUT_VALIDATION` | Deprecated. Nothing fires it, so a callback registered for it never runs, and registering one emits a `DeprecationWarning`. Removed in 2.0. Validators registered with `register_input_validator` do not use it. |
| `InvocationType.SKILL` | The model calls a skill tool. `context.function_name` is the tool name. Skill tools fire `SKILL` instead of `TOOL`. |

## CallbackContext

`CallbackContext` is a pydantic model (keyword arguments only) passed as the first argument to every callback.

| Field | Type | Default | Description |
|---|---|---|---|
| `invocation_type` | `InvocationType` | required | The kind of call that fired the callback. |
| `node_name` | `str` | required | Name of the graph node that is executing. |
| `function_name` | `str \| None` | `None` | Name of the tool or skill function, when applicable. |
| `metadata` | `dict[str, Any] \| None` | `None` | Extra context from the framework. |

## BeforeInvokeCallback

`BeforeInvokeCallback` runs before the call and may modify its input. Implement `async __call__(self, context, input_data)` and return the input to use, which can be the same object. Raise an exception to stop the call.

```python
from tenxgraph.utils import (
    BeforeInvokeCallback,
    CallbackContext,
    CallbackManager,
    InvocationType,
)


class BlockEmptyInput(BeforeInvokeCallback):
    """Reject a model call that has no messages."""

    async def __call__(self, context: CallbackContext, input_data):
        if not input_data:
            raise ValueError(f"Empty input at node {context.node_name}")
        return input_data  # always return the input, modified or not


cbm = CallbackManager()
cbm.register_before_invoke(InvocationType.AI, BlockEmptyInput())
```

| Parameter | Type | Description |
|---|---|---|
| `context` | `CallbackContext` | Invocation metadata. |
| `input_data` | `Any` | The data about to be sent to the model, tool or MCP server. |

Returns the (possibly modified) input. Raises any exception to abort the invocation; the error callbacks run first.

To block a local or MCP tool call by policy, raise [`ToolDenied`](/docs/reference/error-codes#python-exceptions) from a `before_invoke` callback for `InvocationType.TOOL` or `InvocationType.MCP`. The tool does not run, `on_error` recovery is skipped, and the model gets a failed result `"Denied by policy: <tool>. <reason>"`. A `before_invoke` callback of a tool or MCP call may also call `interrupt()`. `CallbackContext.node_name` for a tool call is the graph node that runs the tool.

## AfterInvokeCallback

`AfterInvokeCallback` runs after a successful call and may modify its output. Implement `async __call__(self, context, input_data, output_data)` and return the output to use.

```python
from tenxgraph.utils import (
    AfterInvokeCallback,
    CallbackContext,
    CallbackManager,
    InvocationType,
)


class AuditLogger(AfterInvokeCallback):
    """Log every completed model call."""

    async def __call__(self, context: CallbackContext, input_data, output_data):
        print(f"[audit] node={context.node_name} type={context.invocation_type.value}")
        return output_data  # keep the same type the framework expects


cbm = CallbackManager()
cbm.register_after_invoke(InvocationType.AI, AuditLogger())
```

| Parameter | Type | Description |
|---|---|---|
| `context` | `CallbackContext` | Invocation metadata. |
| `input_data` | `Any` | The input that was sent. |
| `output_data` | `Any` | The result returned by the call. |

Returns the (possibly modified) output. Return the same type you received, or the graph may fail downstream.

## OnErrorCallback

`OnErrorCallback` runs when an invocation fails. Implement `async __call__(self, context, input_data, error)`. Return a `Message` to offer a recovery value, or `None` to leave the error unhandled. Any other return value is ignored with a warning.

```python
from tenxgraph.core.state import Message
from tenxgraph.utils import (
    CallbackContext,
    CallbackManager,
    InvocationType,
    OnErrorCallback,
)


class FriendlyFallback(OnErrorCallback):
    """Substitute a plain message when a model call fails."""

    async def __call__(self, context: CallbackContext, input_data, error: Exception):
        print(f"Error in {context.node_name}: {error}")
        return Message.text_message("Sorry, something went wrong.", role="assistant")


cbm = CallbackManager()
cbm.register_on_error(InvocationType.AI, FriendlyFallback())
```

| Parameter | Type | Description |
|---|---|---|
| `context` | `CallbackContext` | Invocation metadata. |
| `input_data` | `Any` | The input that caused the error. |
| `error` | `Exception` | The exception that occurred. |

Returns `Message | None`. When several error callbacks run, the manager keeps the last `Message` returned. A later callback that returns `None` does not clear an earlier recovery message.

## BaseValidator

`BaseValidator` is the abstract base for message validators. A validator needs one method, `async validate(self, messages: list[Message]) -> bool`, which returns `True` when the messages are acceptable and raises (usually `ValidationError`) when they are not. Validators run on new input messages before the graph executes.

```python
from tenxgraph.core.state import Message
from tenxgraph.utils import BaseValidator, CallbackManager
from tenxgraph.utils.validators import ValidationError


class TopicPolicyValidator(BaseValidator):
    """Reject messages that mention a blocked term."""

    async def validate(self, messages: list[Message]) -> bool:
        for msg in messages:
            if "competitor" in msg.text().lower():
                raise ValidationError(
                    "Off-topic content detected",
                    "topic_policy",
                    {"content": msg.text()[:100]},
                )
        return True


cbm = CallbackManager()
cbm.register_input_validator(TopicPolicyValidator())
```

## ValidationError

`ValidationError` is the exception validators raise. Its constructor is `ValidationError(message: str, violation_type: str, details: dict[str, Any] | None = None)`.

| Attribute | Type | Description |
|---|---|---|
| `violation_type` | `str` | Category of the failure, for example `"injection_pattern"`, `"length_exceeded"`, `"encoding_attack"`, `"suspicious_keywords"`, `"payload_splitting"`, `"invalid_role"` or `"too_many_blocks"`. |
| `details` | `dict[str, Any]` | Extra context such as the matched pattern or a content sample. Empty dict when not given. |

The human-readable message is available through `str(error)`.

## PromptInjectionValidator

`PromptInjectionValidator` checks message text against built-in patterns for prompt injection, jailbreak phrases, role manipulation, system prompt leakage, delimiter confusion and template injection (OWASP LLM01:2025). It also checks for oversized input, encoded payloads (base64, hex, heavy non-ASCII), several suspicious keywords in one message, and payload splitting markers.

```python
from tenxgraph.utils import CallbackManager
from tenxgraph.utils.validators import PromptInjectionValidator

validator = PromptInjectionValidator(
    strict_mode=True,                        # raise ValidationError on a violation
    max_length=10000,                        # longest allowed message text
    blocked_patterns=[r"(?i)internal\s+only"],  # extra regex patterns
    suspicious_keywords=["exfiltrate"],      # extra keywords
)

cbm = CallbackManager()
cbm.register_input_validator(validator)
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `strict_mode` | `bool` | `True` | `True` raises `ValidationError`. `False` logs a warning and lets the message through. |
| `max_length` | `int` | `10000` | Maximum message text length in characters. |
| `blocked_patterns` | `list[str] \| None` | `None` | Extra regex patterns, added to the built-in set. |
| `suspicious_keywords` | `list[str] \| None` | `None` | Extra keywords, added to the built-in list. |

`validate(messages)` returns `True` or raises `ValidationError`. The built-in patterns are broad, so expect some false positives on legitimate text (for example words like "sudo" or very long tokens). Test with your real traffic before enabling strict mode in production.

## MessageContentValidator

`MessageContentValidator` checks message structure: the role must be allowed, and list content may not exceed a block limit.

```python
from tenxgraph.utils import CallbackManager
from tenxgraph.utils.validators import MessageContentValidator

validator = MessageContentValidator(
    allowed_roles=["user", "assistant", "system", "tool"],
    max_content_blocks=50,
)

cbm = CallbackManager()
cbm.register_input_validator(validator)
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `allowed_roles` | `list[str] \| None` | `["user", "assistant", "system", "tool"]` | Roles accepted in input messages. |
| `max_content_blocks` | `int` | `50` | Maximum number of content blocks in one message. |

Raises `ValidationError` with `violation_type` `"invalid_role"` or `"too_many_blocks"`.

## register_default_validators

`register_default_validators(callback_manager, strict_mode=True)` registers a `PromptInjectionValidator` (with the given `strict_mode`) and a `MessageContentValidator` (with defaults) on the manager in one call.

```python
from tenxgraph.utils import CallbackManager
from tenxgraph.utils.validators import register_default_validators

cbm = CallbackManager()
register_default_validators(cbm, strict_mode=True)
# app = graph.compile(callback_manager=cbm)
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `callback_manager` | `CallbackManager` | required | The manager to register on. |
| `strict_mode` | `bool` | `True` | Passed to `PromptInjectionValidator`. |

<a id="lifecycle-callbacks"></a>

## Graph lifecycle hooks

A lifecycle hook is a class that runs code at structural points of a graph run: start, end, error, interrupt, resume, checkpoint and each state update. Subclass `GraphLifecycleHook`, override the methods you need, and register it on a `CallbackManager`. For per-LLM, tool and MCP call hooks, see [Callback Manager](/docs/reference/python/callbacks). For patterns, see [Use callbacks](/docs/build/routing-and-callbacks#callbacks).

### Import

```python
from tenxgraph.utils.callbacks import GraphLifecycleHook, GraphLifecycleContext
from tenxgraph.core.state import AgentState, Message
```

### GraphLifecycleContext

Passed to every hook with metadata about the current execution.

**Fields:**

| Field | Type | Description |
|---|---|---|
| `config` | `dict[str, Any]` | Full config dict passed to `invoke()` or `stream()`. |

**Properties:**

| Property | Type | Returns |
|---|---|---|
| `thread_id` | `str` | `config.get("thread_id", "")`, conversation ID or empty string. |
| `run_id` | `str` | `config.get("run_id", "")`, execution ID or empty string. |

---

### GraphLifecycleHook

Base class whose methods are all no-ops that return `None`. Override only the methods you need.

#### on_graph_start

Fires after state is loaded but before the first node executes.

**Signature:**

```python
async def on_graph_start(
    self,
    context: GraphLifecycleContext,
    state: AgentState,
) -> AgentState | None:
```

**Parameters:**

| Param | Type | Description |
|---|---|---|
| `context` | `GraphLifecycleContext` | Execution context with thread_id, run_id, config. |
| `state` | `AgentState` | Loaded or freshly created initial state. |

**Returns:** `AgentState | None`
- Return `None` to use original state unchanged.
- Return modified `AgentState` to replace initial state before graph execution.

**Example:**

```python
class TraceStartHook(GraphLifecycleHook):
    async def on_graph_start(self, context, state):
        print(f"Starting: thread={context.thread_id} run={context.run_id}")
        return state  # or None to keep unchanged
```

---

#### on_graph_end

Fires after execution loop completes successfully, before final persistence.

**Signature:**

```python
async def on_graph_end(
    self,
    context: GraphLifecycleContext,
    final_state: AgentState,
    messages: list[Message],
    total_steps: int,
) -> AgentState | None:
```

**Parameters:**

| Param | Type | Description |
|---|---|---|
| `context` | `GraphLifecycleContext` | Execution context. |
| `final_state` | `AgentState` | State after execution completes. |
| `messages` | `list[Message]` | All messages produced during the run. |
| `total_steps` | `int` | Final step count. |

**Returns:** `AgentState | None`
- Return `None` to persist unchanged.
- Return modified `AgentState` to persist and return modified state.

**Example:**

```python
class MetricsEndHook(GraphLifecycleHook):
    async def on_graph_end(self, context, final_state, messages, total_steps):
        print(f"Completed: {total_steps} steps, {len(messages)} messages")
        return None
```

---

#### on_graph_error

Fires when an unhandled exception escapes the execution loop. **Cannot suppress the error.** The exception is always re-raised after the hook completes.

**Signature:**

```python
async def on_graph_error(
    self,
    context: GraphLifecycleContext,
    error: Exception,
    partial_state: AgentState,
    messages: list[Message],
    step: int,
    node_name: str,
) -> tuple[AgentState, str] | None:
```

**Parameters:**

| Param | Type | Description |
|---|---|---|
| `context` | `GraphLifecycleContext` | Execution context. |
| `error` | `Exception` | The unhandled exception. |
| `partial_state` | `AgentState` | State at error point (after `state.error()`). |
| `messages` | `list[Message]` | Messages collected before error. |
| `step` | `int` | Step number where error occurred. |
| `node_name` | `str` | The node that failed. |

**Returns:** `tuple[AgentState, str] | None`
- Return `None` to persist unchanged; re-raise original error message.
- Return `(AgentState, str)` to persist modified state and error message, then re-raise.

**Example:**

```python
class ErrorAlertHook(GraphLifecycleHook):
    async def on_graph_error(self, context, error, partial_state, messages, step, node_name):
        print(f"Error at {node_name}: {error}")
        return None  # or modify state before re-raising
```

---

#### on_interrupt

Fires when graph execution pauses at an interrupt point.

**Signature:**

```python
async def on_interrupt(
    self,
    context: GraphLifecycleContext,
    interrupted_node: str,
    interrupt_type: str,
    state: AgentState,
) -> AgentState | None:
```

**Parameters:**

| Param | Type | Description |
|---|---|---|
| `context` | `GraphLifecycleContext` | Execution context. |
| `interrupted_node` | `str` | The node where execution paused. |
| `interrupt_type` | `str` | `"before"`, `"after"`, `"stop"`, `"remote_tool"` or `"interrupt"`. |
| `state` | `AgentState` | State at interrupt point. |

**Returns:** `AgentState | None`
- Return `None` to persist unchanged.
- Return modified `AgentState` to persist modified state.

**Example:**

```python
class InterruptNotificationHook(GraphLifecycleHook):
    async def on_interrupt(self, context, interrupted_node, interrupt_type, state):
        print(f"Paused at {interrupted_node} ({interrupt_type})")
        return state
```

---

#### on_resume

Fires when a previously interrupted graph is resumed.

**Signature:**

```python
async def on_resume(
    self,
    context: GraphLifecycleContext,
    resumed_node: str,
    state: AgentState,
    resume_data: dict[str, Any],
) -> AgentState | None:
```

**Parameters:**

| Param | Type | Description |
|---|---|---|
| `context` | `GraphLifecycleContext` | Execution context. |
| `resumed_node` | `str` | The node being resumed. |
| `state` | `AgentState` | The loaded interrupted state (before clearing interrupt). |
| `resume_data` | `dict[str, Any]` | Mutable dict with data passed to `ainvoke()` on resume. |

**Returns:** `AgentState | None`
- Return `None` to continue with loaded state.
- Return modified `AgentState` to continue with modified state.

**Example:**

```python
class ResumeValidationHook(GraphLifecycleHook):
    async def on_resume(self, context, resumed_node, state, resume_data):
        print(f"Resumed at {resumed_node}")
        return state
```

---

#### on_checkpoint

Fires immediately before state/messages are persisted to the checkpointer. Fires every time state is persisted, including during interrupts, stops, and errors.

**Signature:**

```python
async def on_checkpoint(
    self,
    context: GraphLifecycleContext,
    state: AgentState,
    messages: list[Message],
    is_context_trimmed: bool,
) -> tuple[AgentState, list[Message]] | AgentState | None:
```

**Parameters:**

| Param | Type | Description |
|---|---|---|
| `context` | `GraphLifecycleContext` | Execution context. |
| `state` | `AgentState` | State about to be persisted. |
| `messages` | `list[Message]` | Messages about to be persisted. |
| `is_context_trimmed` | `bool` | Whether context compression was applied. |

**Returns:** `tuple[AgentState, list[Message]] | AgentState | None`
- Return `None` to persist unchanged.
- Return `AgentState` to persist returned state with current messages.
- Return `(AgentState, list[Message])` to persist both returned values.

**Example:**

```python
class CheckpointHook(GraphLifecycleHook):
    async def on_checkpoint(self, context, state, messages, is_context_trimmed):
        print(f"Checkpointing {len(messages)} messages")
        return None
```

---

#### on_state_update

Fires after each node transition, after a node executes and state is merged. Most granular graph-level hook.

**Signature:**

```python
async def on_state_update(
    self,
    context: GraphLifecycleContext,
    node_name: str,
    old_state: AgentState,
    new_state: AgentState,
    step: int,
) -> AgentState | None:
```

**Parameters:**

| Param | Type | Description |
|---|---|---|
| `context` | `GraphLifecycleContext` | Execution context. |
| `node_name` | `str` | The node that just executed. |
| `old_state` | `AgentState` | Copy of state **before** node ran. Fields are copied, messages are shared: do not edit a message in place. |
| `new_state` | `AgentState` | State after node result merged. |
| `step` | `int` | Current step number. |

**Returns:** `AgentState | None`
- Return `None` to use `new_state` unchanged.
- Return modified `AgentState` to replace `new_state` for rest of graph.

**Example:**

```python
class ObserveTransitionHook(GraphLifecycleHook):
    async def on_state_update(self, context, node_name, old_state, new_state, step):
        msg_delta = len(new_state.messages) - len(old_state.messages)
        print(f"Step {step}: {node_name} (+{msg_delta} messages)")
        return None
```

To react to one tool's result, read `ToolResultBlock.name` on the messages the node added:

```python
from tenxgraph.core.state.message_block import ToolResultBlock

class SearchResultHook(GraphLifecycleHook):
    async def on_state_update(self, context, node_name, old_state, new_state, step):
        for message in new_state.context[len(old_state.context):]:
            for block in message.content:
                if isinstance(block, ToolResultBlock) and block.name == "search":
                    print(f"search finished (error={block.is_error})")
        return None
```

---

#### on_turn_start and on_turn_end

Realtime sessions only. Fire when a conversation turn begins or completes. A turn spans one model generation; `turn_index` is 1-based. Never fire for turn-based `invoke` or `stream` runs.

**Signatures:**

```python
async def on_turn_start(
    self,
    context: GraphLifecycleContext,
    state: AgentState,
    turn_index: int,
) -> AgentState | None:

async def on_turn_end(
    self,
    context: GraphLifecycleContext,
    state: AgentState,
    turn_index: int,
) -> AgentState | None:
```

**Parameters:**

| Param | Type | Description |
|---|---|---|
| `context` | `GraphLifecycleContext` | Execution context. |
| `state` | `AgentState` | Current state. |
| `turn_index` | `int` | 1-based turn number. |

**Returns:** `AgentState | None`
- Return modified `AgentState` to replace current state, or `None` to keep it.

**Example:**

```python
class TurnLogHook(GraphLifecycleHook):
    async def on_turn_end(self, context, state, turn_index):
        print(f"Turn {turn_index} ended")
        return None
```

---

### Register a hook

Register a hook with `CallbackManager` and pass the manager to `compile()`:

```python
from tenxgraph.core.graph import StateGraph
from tenxgraph.core.state import AgentState
from tenxgraph.utils.callbacks import CallbackManager, GraphLifecycleHook

class MyLifecycleHook(GraphLifecycleHook):
    async def on_graph_start(self, context, state):
        print(f"Run {context.run_id} started")
        return None


cbm = CallbackManager()
cbm.register_lifecycle_hook(MyLifecycleHook())

graph = StateGraph(AgentState)
# Add your nodes and edges here, then compile with the manager.
app = graph.compile(callback_manager=cbm)

# Hooks fire automatically during invoke/stream
# result = await app.ainvoke({"messages": [Message.text_message("Hi")]})
```

---

### Common errors

| Error | Cause | Fix |
|---|---|---|
| Lifecycle hook never fires | Hook not registered on `CallbackManager` passed to `compile()`. | Call `cbm.register_lifecycle_hook(MyHook())` before `compile()`. |
| `on_graph_error` doesn't suppress error | By design; the exception always re-raises. | Use node-level `on_error` callbacks in [Callback Manager](/docs/reference/python/callbacks) for error recovery. |
| `on_interrupt` not called | Interrupt not triggered; node completed successfully. | Set `interrupt_before` or `interrupt_after` on `compile()`, or call `stop()` through the API. |

## Common errors

| Symptom | Cause | Fix |
|---|---|---|
| Callbacks never fire | The manager was not passed to `compile()`. | Call `graph.compile(callback_manager=cbm)`. |
| `ValidationError` escapes to the caller | Validators raise before the graph runs. | Wrap `invoke`, `ainvoke` or `astream` in `try/except ValidationError`. |
| Before callback sees an empty input | The call has no messages or arguments. | Check for empty `input_data` before iterating. |
| Graph breaks after an after callback | The callback returned a different type than `output_data`. | Return the same type you received. |
| Error callback result has no effect | It returned something other than a `Message` or `None`. | Return a `Message` to recover, or `None`. |
| Skill calls do not reach the `TOOL` callback | Skill tools fire `InvocationType.SKILL`. | Register the callback for `SKILL` as well. |
