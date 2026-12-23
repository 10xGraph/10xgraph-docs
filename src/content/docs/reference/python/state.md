---
title: "State and messages"
seoTitle: "AgentState and Message reference (Python)"
description: "Reference for AgentState, ExecutionState and reducers, plus Message, its content blocks, MediaRef and TokenUsages in tenxgraph.core.state, with examples."
section: "Reference"
group: "Python library"
order: 50
label: State
updated: "2026-12-23"
---

`AgentState` is the Pydantic model that every node in a 10xGraph graph reads and updates. It holds the message history (`context`), an optional rolling summary, and framework-managed execution metadata (`ExecutionState`). Subclass it to add your own fields. Reducer functions control how message lists and other values merge.

The [messages](#messages) section documents `Message` and every content block that state holds.

## On this page

- [Import](#import)
- [`AgentState`](#agentstate)
- [Subclass `AgentState` to add fields](#subclass-agentstate-to-add-fields)
- [How nodes update state](#how-nodes-update-state)
- [`ExecutionState`](#executionstate)
- [Reducers](#reducers)
- [Message and content blocks](#messages)

## Import

All names below are exported from `tenxgraph.core.state`. `Command` lives in `tenxgraph.utils.command` and `StateGraph` in `tenxgraph.core.graph`.

```python
from tenxgraph.core.state import (
    AgentState,
    ExecutionState,
    ExecutionStatus,
    Message,
    add_messages,
    append_items,
    remove_tool_messages,
    replace_messages,
    replace_value,
)
```

For the `Message` class and content blocks, see [Messages](#messages). For the concepts behind state, see [State and messages](/docs/build/graphs#state-and-messages), and for a walkthrough of custom fields see [Use custom state](/docs/build/graphs#custom-state).

## `AgentState`

`AgentState` is the default state class. It has three fields and a set of convenience methods that delegate to `execution_meta`. Subclasses keep all of them.

```python
class AgentState(BaseModel):
    context: Annotated[list[Message], add_messages] = Field(default_factory=list)
    context_summary: str | None = None
    execution_meta: ExecutionState = Field(default_factory=lambda: ExecutionState(current_node=START))
```

### Fields

| Field | Type | Default | Description |
|---|---|---|---|
| `context` | `list[Message]` (reducer `add_messages`) | `[]` | Message history. New messages are appended; messages whose `message_id` already exists are dropped. |
| `context_summary` | `str \| None` | `None` | Optional summary of earlier conversation, written by summary logic such as `SummaryContextManager`. |
| `execution_meta` | `ExecutionState` | `ExecutionState(current_node=START)` | Execution progress and interrupt data, managed by the runtime. |

### Methods

| Method | Returns | Description |
|---|---|---|
| `is_running()` | `bool` | `True` when `execution_meta.status` is `RUNNING`. |
| `is_interrupted()` | `bool` | `True` when the status is `INTERRUPTED_BEFORE` or `INTERRUPTED_AFTER`. |
| `is_stopped_requested()` | `bool` | `True` when a stop was requested for the run (see `CompiledGraph.stop`). |
| `set_interrupt(node, reason, status, data=None)` | `None` | Records an interrupt: `node: str`, `reason: str`, `status: ExecutionStatus`, `data: dict \| None`. |
| `clear_interrupt()` | `None` | Clears the interrupt fields and sets the status back to `RUNNING`. |
| `advance_step()` | `None` | Increments `execution_meta.step`. |
| `set_current_node(node)` | `None` | Sets `execution_meta.current_node` to `node: str`. |
| `complete()` | `None` | Sets the status to `COMPLETED`. |
| `error(error_msg)` | `None` | Sets the status to `ERROR` and stores `error_msg: str` in `execution_meta.internal_data["error"]`. |

The runtime calls the lifecycle methods (`set_interrupt`, `advance_step`, `complete`, `error`) for you. Application code normally only reads `is_running()`, `is_interrupted()` and `is_stopped_requested()`.

### Read state in a node

```python
from tenxgraph.core.state import AgentState, Message


# Nodes receive the current state and the run config.
def greet(state: AgentState, config: dict) -> list[Message]:
    # Read the last user message from the history.
    last = state.context[-1].text() if state.context else ""
    return [Message.text_message(f"You said: {last}", role="assistant")]
```

## Subclass `AgentState` to add fields

Inherit from `AgentState` to add application fields. `context`, `context_summary` and `execution_meta` are preserved, and the whole state, including your fields, is what checkpointers persist.

```python
from pydantic import BaseModel, Field

from tenxgraph.core.graph import StateGraph
from tenxgraph.core.state import AgentState, Message


class OrderState(AgentState):
    """State for an order-processing graph."""

    order_id: str | None = None
    cart: list[dict] = Field(default_factory=list)
    confirmed: bool = False


# Nodes mutate the state and return it, or return messages to append.
def process_order(state: OrderState, config: dict) -> list[Message]:
    state.confirmed = True
    return [Message.text_message(f"Order {state.order_id} confirmed", role="assistant")]


# Pass an instance of your class as the graph's initial state.
graph = StateGraph(OrderState())
graph.add_node("process_order", process_order)
```

## How nodes update state

A node changes state by returning a value, or by mutating the `state` object it was given and returning it. The runtime appends any new messages to `state.context` through `add_messages`.

| Node returns | Effect |
|---|---|
| `str` | Wrapped as an assistant text message and appended to `context`. |
| `Message` | Appended to `context` unless its `message_id` already exists. |
| `list` of `Message` or `str` | Each item is converted as above and appended. |
| `AgentState` (or subclass) | Becomes the new state; messages not seen before are reported as new. Use this to change custom fields. |
| `dict` | A partial state update: each key is a state field set to the value (validated against the field's type); `"messages"` appends a `Message` or list of messages. An unknown field raises `ValueError`. |
| `None` | No change. |
| `Command` | `Command(update=..., goto=...)`: the `update` is processed as above and `goto` picks the next node. |

Any other return type raises `ValueError` (the node fails with `NODE_001`). To change a custom field, return `{"field": value}` or set it on `state` and return `state`.

```python
from tenxgraph.core.state import AgentState, Message


class CounterState(AgentState):
    attempts: int = 0


def retry_node(state: CounterState, config: dict) -> CounterState:
    # Change a custom field in place, then return the state.
    state.attempts += 1
    state.context.append(Message.text_message(f"Attempt {state.attempts}", role="assistant"))
    return state
```

## `ExecutionState`

`ExecutionState` is the Pydantic model behind `AgentState.execution_meta`. It records which node is running, the step count, the status, and interrupt and stop data. Read it for diagnostics; let the runtime write it.

```python
class ExecutionState(BaseModel):
    current_node: str
    step: int = 0
    status: ExecutionStatus = ExecutionStatus.RUNNING
    interrupted_node: str | None = None
    interrupt_reason: str | None = None
    interrupt_data: dict[str, Any] | None = None
    thread_id: str | None = None
    stop_current_execution: StopRequestStatus = StopRequestStatus.NONE
    internal_data: dict[str, Any] = Field(default_factory=dict)
```

### Fields

| Field | Type | Default | Description |
|---|---|---|---|
| `current_node` | `str` | required | Node currently executing. |
| `step` | `int` | `0` | Number of steps taken. |
| `status` | `ExecutionStatus` | `RUNNING` | Current status. |
| `interrupted_node` | `str \| None` | `None` | Node where the last interrupt occurred. |
| `interrupt_reason` | `str \| None` | `None` | Reason recorded for the interrupt. |
| `interrupt_data` | `dict[str, Any] \| None` | `None` | Extra data attached to the interrupt. |
| `thread_id` | `str \| None` | `None` | Thread ID, if set. |
| `stop_current_execution` | `StopRequestStatus` | `NONE` | Stop flag: `NONE`, `STOP_REQUESTED` or `STOPPED`. |
| `internal_data` | `dict[str, Any]` | `{}` | Framework-managed data. `error()` stores its message under the `"error"` key. |

`StopRequestStatus` is defined in `tenxgraph.core.state.execution_state` and is not re-exported from `tenxgraph.core.state`.

### Methods

`ExecutionState` has the same methods as `AgentState` (`set_interrupt`, `clear_interrupt`, `is_interrupted`, `advance_step`, `set_current_node`, `complete`, `error`, `is_running`, `is_stopped_requested`) with identical parameters. It adds one class method:

| Method | Returns | Description |
|---|---|---|
| `ExecutionState.from_dict(data)` | `ExecutionState` | Builds an instance from a dict. `current_node` is required; `step`, `status` (default `"running"`), the interrupt fields and `thread_id` are optional. Internal data is read from the `_internal_data` key. |

### `ExecutionStatus`

`ExecutionStatus` is a `StrEnum` with these values.

| Member | Value |
|---|---|
| `RUNNING` | `"running"` |
| `INTERRUPTED_BEFORE` | `"interrupted_before"` |
| `INTERRUPTED_AFTER` | `"interrupted_after"` |
| `COMPLETED` | `"completed"` |
| `ERROR` | `"error"` |

### Inspect execution metadata

```python
from tenxgraph.core.state import AgentState

state = AgentState()
meta = state.execution_meta

print(meta.current_node)   # the start node until the run begins
print(meta.step)           # 0
print(meta.is_running())   # True

# After an interrupt, these fields tell you where and why it paused.
if state.is_interrupted():
    print(f"Paused at {meta.interrupted_node}: {meta.interrupt_reason}")
```

## Reducers

Reducers are functions of the form `(left, right) -> merged`. Declare one with `Annotated[type, reducer]` on a state field. The runtime always applies `add_messages` to `context` when a node produces messages. For custom fields, a reducer is used when parallel tool calls in one tool node change the same field: it combines their results instead of letting the last write win. Fields without a reducer keep the last write and log a warning on conflict.

### `add_messages`

```python
def add_messages(left: list[Message], right: list[Message]) -> list[Message]
```

Appends `right` to `left`, skipping messages whose `message_id` is already in `left` and messages with `delta=True`.

| Parameter | Type | Description |
|---|---|---|
| `left` | `list[Message]` | Existing messages. |
| `right` | `list[Message]` | New messages to add. |

Returns the combined `list[Message]`.

### `replace_messages`

```python
def replace_messages(left: list[Message], right: list[Message]) -> list[Message]
```

Returns `right` and ignores `left`. Use it on a field that should be overwritten by each update.

### `append_items`

```python
def append_items(left: list, right: list) -> list
```

Appends items from `right` whose `.id` is not already present in `left`. Every item in both lists must have an `id` attribute, otherwise an `AttributeError` is raised.

### `replace_value`

```python
def replace_value(left, right)
```

Returns `right` and ignores `left`.

### Declare reducers on custom fields

```python
from typing import Annotated

from pydantic import BaseModel, Field

from tenxgraph.core.state import AgentState, append_items, replace_value


class Finding(BaseModel):
    id: str
    text: str


class AnalysisState(AgentState):
    # Parallel tool calls that add findings are merged, deduplicated by id.
    findings: Annotated[list[Finding], append_items] = Field(default_factory=list)
    # The latest value wins.
    stage: Annotated[str, replace_value] = "start"
```

### `remove_tool_messages`

```python
def remove_tool_messages(messages: list[Message]) -> list[Message]
```

Removes completed tool interactions from a message list to shorten history. A sequence is completed only when an assistant message with `tools_calls` is followed by one or more `role="tool"` messages and then an assistant message without `tools_calls`. The assistant message with tool calls and the tool results are removed; the final assistant message is kept. Incomplete sequences are left untouched. An empty list is returned as is.

| Parameter | Type | Description |
|---|---|---|
| `messages` | `list[Message]` | Messages to filter. |

Returns the filtered `list[Message]`. It raises nothing.

```python
from tenxgraph.core.state import Message, ToolResultBlock, remove_tool_messages

messages = [
    Message.text_message("What is 2 + 2?", role="user"),
    # Assistant turn that requested a tool.
    Message(
        role="assistant",
        content=[],
        tools_calls=[{"id": "call_1", "type": "function", "function": {"name": "calc"}}],
    ),
    # Tool result for that call.
    Message.tool_message([ToolResultBlock(call_id="call_1", output="4")]),
    # Final assistant answer without tool calls.
    Message.text_message("The answer is 4.", role="assistant"),
]

cleaned = remove_tool_messages(messages)
print([m.role for m in cleaned])  # ['user', 'assistant']
```

If the last message were the tool result, the sequence would be incomplete and all four messages would be kept.

<a id="messages"></a>

## Message and content blocks

A `Message` is the unit of conversation in 10xGraph: a role plus an ordered list of typed content blocks (text, images, tool calls, reasoning and more). Graph nodes, the API and the TypeScript client all exchange this shape. This section lists every field, constructor and block. For the concepts, see [State and messages](/docs/build/graphs#state-and-messages).

### Import paths

```python
from tenxgraph.core.state import Message
from tenxgraph.core.state.message_block import (
    TextBlock, ImageBlock, AudioBlock, VideoBlock,
    DocumentBlock, DataBlock,
    ToolCallBlock, RemoteToolCallBlock, ToolResultBlock,
    ReasoningBlock, AnnotationBlock, ErrorBlock,
    MediaRef, AnnotationRef, ContentBlock,
)
from tenxgraph.core.state.message import TokenUsages, generate_id
```

Most of these names are also exported from `tenxgraph.core.state` (everything above except `RemoteToolCallBlock` and `generate_id`).

---

### `Message`

A Pydantic model holding one conversation turn. Conversations in graph state are `list[Message]`.

#### Fields

| Field | Type | Default | Description |
|---|---|---|---|
| `message_id` | `str \| int` | auto-generated | Unique message identifier. Generated by `generate_id`: an id you pass wins, otherwise the `BaseIDGenerator` bound in the dependency container makes it (a uuid4 string when none is bound). It is never the provider's response id, which is in `metadata["response_id"]`; all messages of one streamed response share one `message_id`. |
| `role` | `"user" \| "assistant" \| "system" \| "tool"` | **required** | Who sent the message. |
| `content` | `Sequence[ContentBlock]` | **required** | Ordered list of typed content blocks. |
| `delta` | `bool` | `False` | `True` for streaming intermediate chunks. |
| `tools_calls` | `list[dict] \| None` | `None` | Raw tool call dicts from the provider SDK. Used internally. |
| `timestamp` | `float \| None` | current time | UNIX timestamp of message creation. |
| `metadata` | `dict` | `{}` | Arbitrary key-value metadata. |
| `usages` | `TokenUsages \| None` | `None` | Token usage for this message's LLM call. |
| `raw` | `dict \| None` | `None` | The raw provider API response. |
| `parsed_content` | `dict \| BaseModel \| None` | `None` | Structured output parsed by the provider converter when the agent uses `output_schema`. Read it in preference to parsing the text block yourself. |

#### Constructors and helpers

Use these class methods to build messages without assembling blocks by hand. All of them generate a `message_id` through `generate_id` when you do not pass one.

| Method | Signature | Returns |
|---|---|---|
| `text_message` | `(content: str, role="user", message_id: str \| None = None)` | `Message` with one `TextBlock`. |
| `tool_message` | `(content: Sequence[ContentBlock], message_id: str \| None = None, meta: dict \| None = None)` | `Message` with `role="tool"`. |
| `image_message` | `(*, image_url=None, image_base64=None, mime_type="image/png", text=None, role="user", message_id=None)` | `Message` with an optional text block and an `ImageBlock`. Raises `ValueError` if neither `image_url` nor `image_base64` is given. |
| `multimodal_message` | `(content_blocks: Sequence[ContentBlock], role="user", message_id=None)` | `Message` from your own blocks. |
| `from_file` | `(file_path: str, mime_type=None, text=None, role="user", message_id=None)` | `Message` with the file base64-encoded inline. Raises `FileNotFoundError`. |
| `with_image` | `async (data: bytes, mime_type: str, store, text=None, role="user", message_id=None)` | `Message` whose image is saved to a media store, keeping only a `MediaRef`. |
| `with_file` | `async (file_path: str, store, mime_type=None, text=None, role="user", message_id=None)` | Same as `from_file`, but stored through a media store. Raises `FileNotFoundError`. |

`from_file` and `with_file` pick the block type from the MIME type: `image/*` gives `ImageBlock`, `audio/*` gives `AudioBlock`, `video/*` gives `VideoBlock`, anything else gives `DocumentBlock`. If the MIME type is not passed, it is guessed from the file extension, falling back to `application/octet-stream`. The `store` argument is a media store; see [Media](/docs/reference/python/media).

```python
from tenxgraph.core.state import Message

msg = Message.text_message("Hello")
msg = Message.text_message("Hello", role="assistant")
msg = Message.text_message("Hello", role="user", message_id="msg-001")
```

##### Instance methods

| Method | Returns | Description |
|---|---|---|
| `text()` | `str` | Concatenates the text of every `TextBlock` and `ToolResultBlock` in `content`. Non-string tool outputs are JSON-encoded. Other block types are skipped. |
| `attach_media(media: MediaRef, as_type)` | `None` | Appends an `ImageBlock`, `AudioBlock`, `VideoBlock` or `DocumentBlock` to `content`. `as_type` is `"image"`, `"audio"`, `"video"` or `"document"`; anything else raises `ValueError`. `content` must be a mutable list. |

##### Direct construction

```python
from tenxgraph.core.state import Message
from tenxgraph.core.state.message_block import TextBlock

msg = Message(
    role="user",
    content=[TextBlock(text="Hello, world!")],
    metadata={"source": "api"},
)
print(msg.text())  # Hello, world!
```

---

### Content blocks

Every item in `Message.content` is one of twelve block types. They share a `type` discriminator field with a fixed literal value, so you can narrow by checking `block.type`. The union is exported as `ContentBlock`.

#### `TextBlock`

```python
TextBlock(text="Hello, world!")
TextBlock(text="See reference [1].", annotations=[AnnotationRef(url="https://example.com", title="Source")])
```

| Field | Type | Description |
|---|---|---|
| `type` | `"text"` | Discriminator. |
| `text` | `str` | The text content. |
| `annotations` | `list[AnnotationRef]` | Citations or links embedded in the text. |

---

#### `ImageBlock`

```python
ImageBlock(media=MediaRef(kind="url", url="https://example.com/photo.jpg", mime_type="image/jpeg"))
ImageBlock(media=MediaRef(kind="file_id", file_id="file-abc123", mime_type="image/png"))
ImageBlock(media=MediaRef(kind="data", data_base64="...", mime_type="image/png"), alt_text="Chart")
```

| Field | Type | Description |
|---|---|---|
| `type` | `"image"` | Discriminator. |
| `media` | `MediaRef` | Reference to the image. |
| `alt_text` | `str \| None` | Accessibility text. |
| `bbox` | `list[float] \| None` | Bounding box `[x1, y1, x2, y2]`. |

---

#### `AudioBlock`

```python
AudioBlock(
    media=MediaRef(kind="url", url="https://example.com/recording.mp3"),
    transcript="Hello, this is a recording.",
)
```

| Field | Type | Description |
|---|---|---|
| `type` | `"audio"` | Discriminator. |
| `media` | `MediaRef` | Reference to the audio. |
| `transcript` | `str \| None` | Transcript of the audio content. |
| `sample_rate` | `int \| None` | Sample rate in Hz. |
| `channels` | `int \| None` | Number of audio channels. |

---

#### `VideoBlock`

```python
VideoBlock(
    media=MediaRef(kind="url", url="https://example.com/video.mp4"),
    thumbnail=MediaRef(kind="url", url="https://example.com/thumb.jpg"),
)
```

| Field | Type | Description |
|---|---|---|
| `type` | `"video"` | Discriminator. |
| `media` | `MediaRef` | Reference to the video. |
| `thumbnail` | `MediaRef \| None` | Thumbnail image reference. |

---

#### `DocumentBlock`

```python
DocumentBlock(
    media=MediaRef(kind="file_id", file_id="file-def456", mime_type="application/pdf"),
    excerpt="This report covers Q4 earnings...",
    pages=[1, 2, 3],
)
```

| Field | Type | Description |
|---|---|---|
| `type` | `"document"` | Discriminator. |
| `media` | `MediaRef` | Reference to the document file. |
| `text` | `str \| None` | Extracted full text content. |
| `pages` | `list[int] \| None` | Relevant page numbers. |
| `excerpt` | `str \| None` | Short excerpt/preview. |

---

#### `DataBlock`

```python
DataBlock(mime_type="application/json", data_base64="eyJrZXkiOiAidmFsdWUifQ==")
```

| Field | Type | Description |
|---|---|---|
| `type` | `"data"` | Discriminator. |
| `mime_type` | `str` | MIME type of the data. |
| `data_base64` | `str \| None` | Base64-encoded payload. |
| `media` | `MediaRef \| None` | External media reference. |

---

#### `ToolCallBlock`

Added by the agent when the LLM requests a tool call. Application code usually does not construct these directly.

```python
ToolCallBlock(id="call_abc", name="get_weather", args={"location": "London"})
```

| Field | Type | Description |
|---|---|---|
| `type` | `"tool_call"` | Discriminator. |
| `id` | `str` | Tool call ID (matches the corresponding `ToolResultBlock`). |
| `name` | `str` | Tool function name. |
| `args` | `dict` | Arguments dict. |
| `tool_type` | `str \| None` | Optional type hint e.g. `"web_search"`, `"computer_use"`. |

---

#### `RemoteToolCallBlock`

Sent by the server to the TypeScript client when a tool needs to run in the browser. Do not construct manually.

| Field | Type | Description |
|---|---|---|
| `type` | `"remote_tool_call"` | Discriminator. |
| `id` | `str` | Call ID. |
| `name` | `str` | Configured remote-tool name with a matching client handler. |
| `args` | `dict` | Arguments. |
| `tool_type` | `str` | Defaults to `"remote"`. |

---

#### `ToolResultBlock`

The result of a tool call execution. Constructed by `ToolNode` and returned to the LLM.

```python
ToolResultBlock(call_id="call_abc", output={"order_id": "A1001", "status": "shipped"}, is_error=False)
```

| Field | Type | Description |
|---|---|---|
| `type` | `"tool_result"` | Discriminator. |
| `call_id` | `str` | Matches the `ToolCallBlock.id` this is a response to. |
| `name` | `str \| None` | Name of the tool that produced the result. `ToolNode` sets it on every result; `None` on results saved before this field existed. |
| `output` | `Any` | The result returned by the tool (string, dict, `MediaRef` or a list of blocks). |
| `is_error` | `bool` | `True` if the tool execution failed. Default `False`. |
| `status` | `"completed" \| "failed" \| None` | Status of the tool call. |

---

#### `ReasoningBlock`

Exposes a reasoning model's thinking trace when the provider returns one.

| Field | Type | Description |
|---|---|---|
| `type` | `"reasoning"` | Discriminator. |
| `summary` | `str` | Summary of the reasoning. |
| `details` | `list[str] \| None` | Detailed reasoning steps. |
| `signature` | `str \| None` | Anthropic signature of a `thinking` block. Kept verbatim so the block can be replayed to Anthropic, which rejects an edited or unsigned one. |
| `redacted_data` | `str \| None` | Opaque payload of an Anthropic `redacted_thinking` block, kept verbatim for replay. `summary` is empty for these. |

Reasoning lives only as `ReasoningBlock`s in `content`; `Message` has no `reasoning` string. Converters order blocks reasoning, text, media, tool calls, in the non-stream response, in each streaming delta and in the final streamed message. A delta carries only the new piece of reasoning as a block; the final message carries the full block. Anthropic blocks are sent only to Anthropic. See [Thinking blocks are kept and replayed](/docs/build/models#anthropic).

---

#### `AnnotationBlock`

Structured annotation or citation attached to a text response.

| Field | Type | Description |
|---|---|---|
| `type` | `"annotation"` | Discriminator. |
| `kind` | `"citation" \| "note"` | Kind of annotation. Default `"citation"`. |
| `refs` | `list[AnnotationRef]` | Annotation references. |
| `spans` | `list[tuple[int, int]] \| None` | Spans covered by the annotation. |

---

#### `ErrorBlock`

Represents an error that occurred during execution.

| Field | Type | Description |
|---|---|---|
| `type` | `"error"` | Discriminator. |
| `message` | `str` | Error message. |
| `code` | `str \| None` | Optional error code. |
| `data` | `dict \| None` | Additional error data. |

---

### `MediaRef`

A reference to binary media that is stored by URL, provider file ID or inline base64. The `kind` field (default `"url"`) says which of `url`, `file_id` or `data_base64` holds the content.

```python
# By URL
MediaRef(kind="url", url="https://cdn.example.com/image.png", mime_type="image/png")

# By provider file ID (OpenAI/Gemini uploaded file)
MediaRef(kind="file_id", file_id="file-abc123", mime_type="image/png")

# Inline base64 (small files only; prefer a media store for larger ones)
MediaRef(kind="data", data_base64="iVBORw0KGgo...", mime_type="image/png")
```

#### Fields

| Field | Type | Description |
|---|---|---|
| `kind` | `"url" \| "file_id" \| "data"` | Reference type discriminator. |
| `url` | `str \| None` | HTTP(S) URL or `graph://media/{key}` for offloaded media. |
| `file_id` | `str \| None` | Provider-managed file ID (OpenAI Files API, Gemini File API). |
| `data_base64` | `str \| None` | Base64-encoded content. Use only for small payloads. |
| `mime_type` | `str \| None` | MIME type, e.g. `"image/jpeg"`, `"application/pdf"`. |
| `size_bytes` | `int \| None` | File size hint. |
| `sha256` | `str \| None` | Content hash for integrity verification. |
| `filename` | `str \| None` | Original filename. |
| `width` | `int \| None` | Image width in pixels. |
| `height` | `int \| None` | Image height in pixels. |
| `duration_ms` | `int \| None` | Audio/video duration in milliseconds. |
| `page` | `int \| None` | Page number for documents. |

---

### `AnnotationRef`

A pointer to the source of a citation or note, used by `TextBlock.annotations` and `AnnotationBlock.refs`.

```python
AnnotationRef(url="https://arxiv.org/abs/2303.08774", title="GPT-4 Technical Report", page=1)
```

| Field | Type | Description |
|---|---|---|
| `url` | `str \| None` | Source URL. |
| `file_id` | `str \| None` | File reference. |
| `page` | `int \| None` | Page number. |
| `index` | `int \| None` | Index position in the source. |
| `title` | `str \| None` | Display title. |

---

### `TokenUsages`

Token counts for a single LLM response, stored on `Message.usages`.

```python
usages = TokenUsages(
    completion_tokens=150,
    prompt_tokens=320,
    total_tokens=470,
)
```

| Field | Type | Default | Description |
|---|---|---|---|
| `completion_tokens` | `int` | required | Tokens generated in the response. |
| `prompt_tokens` | `int` | required | Tokens in the input prompt. |
| `total_tokens` | `int` | required | Total tokens for the call, as reported by the provider. |
| `reasoning_tokens` | `int` | `0` | Tokens used for extended reasoning (reasoning models). |
| `cache_creation_input_tokens` | `int` | `0` | Prompt cache write tokens (Anthropic-style). |
| `cache_read_input_tokens` | `int` | `0` | Prompt cache read tokens. |
| `image_tokens` | `int \| None` | `0` | Image modality tokens (multimodal models). |
| `audio_tokens` | `int \| None` | `0` | Audio modality tokens. |

---

### Inspect the blocks in a message

Check `block.type` to narrow a block to its class and read its fields. This example builds a message in memory so it runs without a model.

```python
from tenxgraph.core.state import Message
from tenxgraph.core.state.message_block import TextBlock, ToolCallBlock

msg = Message(
    role="assistant",
    content=[
        TextBlock(text="Checking the weather."),
        ToolCallBlock(id="call_1", name="get_weather", args={"location": "London"}),
    ],
)

for block in msg.content:
    if block.type == "text":
        print(block.text)
    elif block.type == "tool_call":
        print(f"Called {block.name}({block.args})")
```

With a compiled graph, the same loop works on the messages in the result: `result["messages"]` after `app.invoke(...)`. See [State](/docs/reference/python/state) for the state object.
