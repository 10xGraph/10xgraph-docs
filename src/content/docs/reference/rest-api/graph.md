---
title: "Graph, AG-UI and live endpoints"
seoTitle: "Graph REST API reference"
description: "Reference for the REST and WebSocket endpoints that invoke, stream, stop and inspect a graph, plus the AG-UI endpoint and the live audio WebSocket."
section: "Reference"
group: "REST API"
order: 310
label: Graph
updated: "2026-12-23"
faq:
  - q: Is POST /v1/ag-ui always available?
    a: "No. It is mounted only when 10xgraph.json has \"ag_ui\" set to {\"enabled\": true} and the ag-ui extra is installed. Without it the route returns 404."
  - q: Does the AG-UI endpoint work in production?
    a: Yes. It is mounted in every mode once enabled, and it goes through the same auth, ownership check and rate limiter as the other graph routes.
---

The graph endpoints run your compiled graph over HTTP and WebSocket: invoke it for a complete result, stream it chunk by chunk, stop or repair a thread, and inspect the graph's nodes, tools, and state schema.

Responses use the [standard envelope](/docs/reference/rest-api/overview#base-url-and-response-envelope).

It also covers the [AG-UI endpoint](#ag-ui) and the [live WebSocket](#live-websocket) for realtime audio.

## On this page

- [Route summary](#route-summary)
- [POST /v1/graph/invoke](#post-v1graphinvoke)
- [POST /v1/graph/stream](#post-v1graphstream)
- [POST /v1/graph/stop](#post-v1graphstop)
- [GET /v1/graph](#get-v1graph)
- [GET /v1/graph/tools](#get-v1graphtools)
- [POST /v1/graph/fix](#post-v1graphfix)
- [WS /v1/graph/ws](#ws-v1graphws)
- [GET /v1/graph:StateSchema](#get-v1graphstateschema)
- [POST /v1/ag-ui (AG-UI)](#ag-ui)
- [WS /v1/graph/live](#live-websocket)

## Route summary

| Method | Path | Permission |
| --- | --- | --- |
| `POST` | `/v1/graph/invoke` | `graph:invoke` |
| `POST` | `/v1/graph/stream` | `graph:stream` |
| `POST` | `/v1/graph/stop` | `graph:stop` |
| `POST` | `/v1/graph/fix` | `graph:fix` |
| `GET` | `/v1/graph` | `graph:read` |
| `GET` | `/v1/graph/tools` | `graph:read` |
| `GET` | `/v1/graph:StateSchema` | `graph:read` |
| `GET` | `/v1/observability/{thread_id}` | `graph:read` |
| `WS` | `/v1/graph/ws` | `graph:stream` |
| `WS` | `/v1/graph/live` | `graph:stream` |

`/v1/observability/{thread_id}` is documented in [Observability](/docs/reference/rest-api/overview#observability-endpoints) and `WS /v1/graph/live` in [Live WebSocket](#live-websocket).

---

## POST /v1/graph/invoke

Run the graph and return the complete result when all nodes finish.

**Request body:**

```json
{
  "messages": [
    {
      "role": "user",
      "content": [{"type": "text", "text": "What is the capital of France?"}]
    }
  ]
}
```

`content` is a list of content blocks, not a plain string. A string gets `422`. The example sends no `config.thread_id`, so the server starts a new thread and returns its id in `data.thread_id`. Send that id as `config.thread_id` in the next request to continue the thread. With the default `runs.thread_ids` of `server`, naming an id that does not exist answers `404`.

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `messages` | array | yes, unless `resume` is set | One or more messages to append to state before invoking. |
| `resume` | any | no | Answer for a thread paused by [`interrupt()`](/docs/build/human-approval#add-approval). The paused node runs again and `interrupt()` returns this value; `null` means cancelled. Send it only to resume a paused thread. Nested no deeper than 64 levels by default (`MAX_NESTING_DEPTH`). |
| `interrupt_id` | string | no | The `id` of the interrupt `resume` answers. Take it from `execution_meta.interrupt_data.interrupt.id` in the thread state. If the thread is not paused, or is paused at a different interrupt, the request gets `409` before anything runs. Ignored without `resume`. |
| `on_busy` | string | no | `wait` (default) or `cancel`. What to do when another run is active on the thread (see [One run per thread](#one-run-per-thread)). |
| `initial_state` | object | no | Initial state for the run. Only keys listed in `runs.state_keys` are accepted, none by default; built-in fields never are (see input rules below). Nested no deeper than 64 levels by default (`MAX_NESTING_DEPTH`). |
| `config` | object | no | Run configuration. Nested no deeper than 64 levels by default (`MAX_NESTING_DEPTH`). |
| `config.thread_id` | string | no | Id of an existing thread to continue. Must match `^[A-Za-z0-9._:@-]{1,128}$`, else `422`. When absent or blank, the server starts a new thread, generates its id and persists it; the id comes back in `data.thread_id`. With the default `runs.thread_ids` of `server`, an id that does not exist answers `404`. See [`runs.thread_ids`](/docs/reference/api-cli/configuration#thread_ids). |
| `config.model` | string | no | Name of a model the graph's Agent registers in its `model_registry`. Take the names from [`info.models`](#infomodels) of `GET /v1/graph`. No name means the default model. A name that is not registered answers `422` before the run starts, with the registered names in the message, in production too. A node can read another key (`config_key` in `info.models`). |
| `recursion_limit` | integer | no | Maximum graph iterations. Default `25`, at least `1`. A value above `runs.max_recursion_limit` (default `100`) gets `422`. |
| `response_granularity` | string | no | `full`, `partial`, or `low`. Default `low`. |

Server-owned `config` keys (for example `user`, `user_id`, `remote_tools`, `collection`, and any key starting with `_`) are dropped, not refused; see [Conventions](/docs/reference/rest-api/overview).

**Input rules.** The server refuses these with `422`:

- A message with role `assistant` or `system`. Clients send user messages only.
- A `tool` message that is not made of `tool_result` blocks, or that does not answer a remote tool call waiting for a result.
- A key in `initial_state` that is not listed in `runs.state_keys` (an empty list by default). `current_node` needs listing too.
- `context_summary` or `execution_meta` in `initial_state`. Clients can never write these built-in fields.
- A `current_node` in `initial_state` that is not a node in the graph.
- A state value whose type does not match the state field. The error names the field.
- An `initial_state`, `config` or `resume` value nested deeper than 64 levels by default (`MAX_NESTING_DEPTH`). The answer is `422` with code `VALIDATION_ERROR`.

Custom state fields are denied unless the operator lists them in `runs.state_keys` in `10xgraph.json`; only listed keys are accepted. The server replaces any `message_id` you send with its own and keeps yours in the message's `metadata.client_message_id` (a `client_message_id` you write into `metadata` yourself is dropped; `"0"` or no id records none). A user message whose `message_id` the thread already stores is a retry. If it is the thread's latest user message and that run did not finish (it failed, conflicted, was cancelled, stopped, or the server crashed), the run continues from where it stopped without storing the message again; tools that already ran are not run again. If the run completed, or the message is not the latest user message, the request gets `409` `MESSAGE_ALREADY_PROCESSED`. If the thread is paused for input (`interrupt()`, a static interrupt or a client tool), it gets `409`: resume the thread instead. The same rules apply to `POST /v1/graph/stream` and the WebSocket.

**Size limits.** At most 500 messages per request, 100 content blocks per message, and 1,000,000 characters of text in total across text blocks. A request over a limit gets `422` with a message that names the limit, in development and production alike. The limits are fixed and apply to invoke, stream and the WebSocket (`messages` and `tool_result`), and to `PUT /v1/threads/{id}/state` `context` and `POST /v1/threads/{id}/messages`. [AG-UI](/docs/reference/rest-api/graph#ag-ui) applies them to the trailing turn.

Messages may carry image and document content blocks referencing an uploaded `file_id`. Those references are resolved before the graph runs; see [Multimodal and vision](/docs/serve/call-your-agent#files).

**Response:**

```json
{
  "data": {
    "messages": [
      {"role": "user", "content": [{"type": "text", "text": "What is the capital of France?"}]},
      {"role": "assistant", "content": [{"type": "text", "text": "The capital of France is Paris."}]}
    ]
  },
  "metadata": {"request_id": "...", "timestamp": "...", "message": "OK"}
}
```

| `data` field | Description |
| --- | --- |
| `messages` | Final processed messages from the graph. Always present. |
| `state` | State from the run, or `null`. |
| `context` | Context messages, or `null`. |
| `summary` | Summary text, or `null`. |
| `thread_id` | Thread of the run, the same name every stream event carries. |
| `run_id` | Run id, the same name every stream event carries. |
| `meta` | Run metadata (`is_new_thread`, `thread_id`), or `null`. How much is filled in depends on `response_granularity`. |

### One run per thread

The server runs one graph run at a time on a thread. A second run on a busy thread waits up to 30 seconds for the first to finish, then the request is rejected with `409` in the standard error body and a `Retry-After: 5` header:

```json
{
  "error": {"code": "HTTPException", "message": "thread is busy", "details": []},
  "metadata": {"request_id": "...", "timestamp": "...", "message": "thread is busy"}
}
```

On invoke and stream, this answer comes before the response starts. A new thread (no `thread_id` in the request) is locked as soon as its id exists. The lock is shared across processes when the cache store is shared, and per process otherwise. It expires on its own if a worker dies, and is released when the run ends, fails, is cancelled or the client disconnects. `/v1/graph/live` takes the same lock for the whole session; a busy thread ends the session with a fatal `thread_busy` error and close code `1013`.

Set `on_busy` to `"cancel"` to stop the running run (the same mechanism as [`POST /v1/graph/stop`](#post-v1graphstop)) and start the new one. The 30-second wait limit and the `409` still apply if the old run does not stop in time.

On invoke, a run that passes its recursion limit answers `422` (`GRAPH_RECURSION_000`).

### Idempotency keys

Send an `Idempotency-Key` header (1 to 255 printable ASCII characters, else `422`) on `POST /v1/graph/invoke`, `POST /v1/graph/stream` and [`POST /v1/ag-ui`](#ag-ui), or `idempotency_key` in the [WebSocket](#ws-v1graphws) run frame, so a gateway retry after a timeout does not run the tools twice. The header is opt-in: a request without it behaves as before. The key is scoped to the authenticated user.

| Situation | Answer |
| --- | --- |
| First request with the key | Runs normally. |
| Same key while that run is still going | `409` with `Retry-After: 5`. |
| Same key after the run finished, invoke | The stored result, as the first call returned it. |
| Same key after the run finished, stream | The final state line plus the `done` line, replayed as NDJSON. |
| Same key after the run finished, AG-UI and WebSocket | `409`. Their event output is not stored. |
| Same key with a different body | `422`. |
| The first run failed | Nothing is stored, so the key can be retried. |
| A result over 1 MiB | Not stored; later requests with the key answer `409`. |

A finished run is remembered for `IDEMPOTENCY_TTL_SECONDS` (default 86400). Records live in the cache store, so they are per process unless it is shared (Redis). If the cache store cannot be reached the request runs without idempotency.

### Resume answers

A resume that does not fit the thread fails before the graph runs:

| Status | Cause |
| --- | --- |
| `409` | `interrupt_id` was sent and the thread is not paused, or is paused at a different interrupt (`INTERRUPT_001`). |
| `409` | `resume` was sent to a thread that is not paused at an `interrupt()` (`INTERRUPT_003`, `NothingToResumeError`). |
| `409` | A plain new message was sent to a thread that is paused at an `interrupt()` (`INTERRUPT_004`, `InterruptPendingError`). Resume it with `resume`. |
| `422` | The answer fails the interrupt's `response_schema` (`INTERRUPT_002`). |

The schema check supports `type`, `enum`, `properties`, `required` and `items`. Other keywords are ignored. A `null` answer (cancel) is never checked. See [Interrupts](/docs/build/human-approval#bind-a-resume-to-its-interrupt).

---

## POST /v1/graph/stream

Run the graph and stream one JSON-encoded `StreamChunk` per line.

**Request body:** Same as `/v1/graph/invoke`, including `resume`, `interrupt_id`, `on_busy` and the size limits.

A repeated `Idempotency-Key` is answered the same way (see [Idempotency keys](#idempotency-keys)). Errors found before the stream starts (busy thread `409`, per-user run cap `429`, bad resume `409`, client gone `499`) are normal HTTP errors; later failures arrive as an `error` chunk. With `MODE=production` the text of an `error` chunk is replaced by a generic message.

**Response:** `Content-Type: application/x-ndjson`

NDJSON, one `StreamChunk` per line (not SSE). A blank line is sent every 15 seconds while silent; skip empty lines.

```
{"event": "message", "message": {"role": "assistant", "content": [{"type": "text", "text": "The capital"}]}, "thread_id": "t1", ...}
{"event": "message", "message": {"role": "assistant", "content": [{"type": "text", "text": " of France is Paris."}]}, "thread_id": "t1", ...}
{"event": "updates", "data": {"status": "done"}, "thread_id": "t1", ...}
```

### StreamChunk fields

| Field | Type | Description |
| --- | --- | --- |
| `event` | `string` | Chunk discriminator. One of `message`, `state`, `updates`, `error`. |
| `message` | `object \| null` | Populated when `event` is `message`. A full `Message` with a `content` block list. |
| `state` | `object \| null` | Populated when `event` is `state`. The current `AgentState`. |
| `data` | `object \| null` | Populated for `updates` (for example `{"status": "done"}`) and `error` (for example `{"reason": "...", "code": "..."}`). |
| `thread_id` | `string \| null` | Thread this chunk belongs to. |
| `run_id` | `string \| null` | Run this chunk belongs to. |
| `metadata` | `object \| null` | Additional per-chunk metadata. |
| `timestamp` | `number` | UNIX timestamp of chunk creation. |

A run that is refused because the graph is closing ends with a terminal `error` chunk whose `data` has `code: "SERVICE_UNAVAILABLE"`, a `reason` and `retry_after_seconds` (the same hint as the HTTP 503 `Retry-After`). No `done` chunk follows. Treat it as "retry on another replica", not as a failed run.

A stream that finishes without an error ends with a terminal `updates` chunk whose `data` is `{"status": "done"}`. A client that waits for it can tell a finished stream from a cut one. If the server shuts down while the stream is open, the stream ends with a final chunk that says the run was interrupted and that the thread is saved: send a new request on the same `thread_id` to continue.

---

## POST /v1/graph/stop

Cancel an in-progress graph execution.

**Request body:**

```json
{
  "thread_id": "my-thread-1",
  "config": {}
}
```

**Response:**

```json
{
  "data": {"ok": true, "running": true},
  "metadata": {"request_id": "...", "timestamp": "...", "message": "OK"}
}
```

The request records a stop flag on the thread, and the running graph checks it between nodes, so the current node finishes first. When nothing is running the call returns `200` with `ok: false` and `reason` `no-state` or `no-checkpointer`. A thread outside the caller's reach is `404`. Stopping needs a checkpointer.

---

## GET /v1/graph

Get metadata about the loaded graph: its nodes, edges, and an `info` block describing how the server is wired.

**Response:**

```json
{
  "data": {
    "info": {
      "node_count": 2,
      "edge_count": 3,
      "is_realtime": false,
      "realtime_options": null,
      "checkpointer": true,
      "checkpointer_type": "PgCheckpointer",
      "publisher": false,
      "store": false,
      "interrupt_before": null,
      "interrupt_after": null,
      "context_type": null,
      "id_generator": "SnowFlakeIdGenerator",
      "id_type": "BIGINT",
      "state_type": "AgentState",
      "state_fields": ["context", "context_summary"],
      "models": {
        "MAIN": {
          "default": "openai",
          "names": ["openai", "gemini", "vllm"],
          "config_key": "model"
        }
      }
    },
    "nodes": [
      {"id": "MAIN", "name": "MAIN"},
      {"id": "TOOL", "name": "TOOL"}
    ],
    "edges": [
      {"id": "MAIN-TOOL", "source": "MAIN", "target": "TOOL"}
    ],
    "conditional_edges": []
  },
  "metadata": {"request_id": "...", "timestamp": "...", "message": "OK"}
}
```

### `conditional_edges`

`conditional_edges` lists conditional routes that have no `path_map`, so their destinations are not known when the graph is exported. Each item is `{"source": "<node>", "targets_known": false}`. These routes are not in `edges`. The list is `[]` when there are none.

### `info.is_realtime`

`is_realtime` is `true` when the compiled graph is rooted at a live (realtime) agent. Clients use it to decide which socket to open:

| `is_realtime` | Use |
| --- | --- |
| `false` | `POST /v1/graph/invoke`, `POST /v1/graph/stream`, `WS /v1/graph/ws` |
| `true` | `WS /v1/graph/live` |

Connecting to the wrong one sends an error and closes with code `1008`. For a live graph `info.realtime_options` lists the init options `/v1/graph/live` honors (`client_overrides`, `models`, `model_selectable`, `tools_tags`).

### `info.models`

`models` maps each agent node that has a `model_registry` to the models a run may pick. It is `{}` when no node has a registry. It holds names only, never model strings, keys or URLs.

| Field | Meaning |
| --- | --- |
| `default` | The entry used when the run config names none. |
| `names` | The registered names a client may pick. |
| `config_key` | The `config` key that carries the name. `model` unless the Agent sets `model_config_key`. |

Build a model dropdown from `names`, and send the choice as `config[config_key]` on invoke, stream or the WebSocket run frame:

```json
{"messages": [...], "config": {"thread_id": "t1", "model": "vllm"}}
```

An unregistered name answers `422` on invoke and stream, before the run starts. On the WebSocket the server sends an `error` chunk before the run. The message names the registered models and is not replaced in production. The registry in your code is the allowlist. See [Model registry](/docs/reference/python/agent#model-registry).

---

## GET /v1/graph/tools

List the tools exposed by every `ToolNode` in the graph, grouped by node.

**Response:**

```json
{
  "data": {
    "node_count": 1,
    "tool_count": 2,
    "nodes": [
      {
        "node_name": "TOOL",
        "tool_count": 2,
        "tools": [
          {
            "name": "get_weather",
            "description": "Look up the current weather for a city.",
            "source": "local",
            "parameters": {"type": "object", "properties": {"city": {"type": "string"}}}
          },
          {
            "name": "search_repos",
            "description": "Search GitHub repositories.",
            "source": "mcp",
            "parameters": {"type": "object", "properties": {"query": {"type": "string"}}}
          }
        ]
      }
    ]
  },
  "metadata": {"request_id": "...", "timestamp": "...", "message": "OK"}
}
```

| Field | Description |
| --- | --- |
| `node_count` | Number of `ToolNode`s in the graph |
| `tool_count` | Total tools across all tool nodes |
| `nodes[].node_name` | Name of the tool node in the graph |
| `nodes[].tools[].source` | `local` (a Python function on the node), `mcp` (from a connected MCP server), or `remote` (declared in `10xgraph.json` and executed by a client) |
| `nodes[].tools[].parameters` | JSON Schema for the tool's parameters, in OpenAI function-calling shape |

Tool collection is best-effort per node: an MCP server that fails to respond is logged and its node contributes no tools, rather than failing the whole request.

---

## POST /v1/graph/fix

Repair a thread whose history is broken because a run stopped after the model asked for tools but before the results were saved.

The repair works in two steps:

1. An assistant message is removed when any of its tool calls has no matching tool result. Calls and results are matched by tool call id.
2. Tool result messages whose call no longer exists, including results left over from a message removed in step 1, are then removed. Every remaining result has its call.

If the thread is paused (an `interrupt()`, a client tool call waiting for its result, or a human-approval pause), the unanswered calls of the latest assistant message are kept, because the pause is waiting on them. Earlier dangling calls are still removed. Messages without tool calls are never touched.

When nothing needs fixing, the response has `removed_count: 0` and the state is not written.

**Request body:**

```json
{
  "thread_id": "my-thread-1",
  "config": {}
}
```

`thread_id` is required and must not be blank.

**Response:**

```json
{
  "data": {
    "success": true,
    "message": "Removed 1 message with unanswered tool calls",
    "removed_count": 1,
    "state": {}
  },
  "metadata": {"request_id": "...", "timestamp": "...", "message": "OK"}
}
```

---

## WS /v1/graph/ws

Turn-based streaming over a WebSocket. Same payloads as `POST /v1/graph/stream`, but the connection stays open across runs, which is what makes client-side tool execution possible without a second HTTP request.

**Mounted unless `websocket.enabled` is `false`.** Serving it needs the `websocket` extra. Concurrent connections are capped (shared by all workers when the cache store is shared, per process otherwise) by [`websocket.max_connections`](/docs/reference/api-cli/configuration#websocket-ag_ui-and-observability) and `max_connections_per_user`; a refused handshake closes with code `1013`.

**Authentication.** See [Conventions](/docs/reference/rest-api/overview#authentication).

**Fresh run.** Client sends:

```json
{
  "invoke_type": "fresh",
  "messages": [{"role": "user", "content": [{"type": "text", "text": "What is the weather in Paris?"}]}],
  "config": {"thread_id": "my-thread-1"}
}
```

`messages` must be non-empty, unless the frame carries `resume`. A frame may carry `idempotency_key` (see [Idempotency keys](#idempotency-keys)); a repeat of the key (while the run is going or after it finished) or a different body with the same key gets an `error` chunk, and the connection stays open. `config.thread_id` is optional; omit it, or send `"new"`, to start a new thread. The server picks the id and sends it on each chunk. A `thread_id` that does not exist gets an `error` chunk, the same as an unauthorized one, unless `runs.thread_ids` is `client`.

**Answer an `interrupt()` pause.** A `fresh` frame accepts `resume` (any JSON value, `null` to cancel) and an optional `interrupt_id`, with the same meaning as on invoke. No `messages` are needed:

```json
{
  "invoke_type": "fresh",
  "resume": {"approved": true},
  "interrupt_id": "int_abc123...",
  "config": {"thread_id": "my-thread-1"}
}
```

**Resume after a remote tool call.** When the stream contains a remote tool call, the client executes the tool and sends:

```json
{
  "invoke_type": "resume",
  "tool_result": [{"role": "tool", "content": [{"type": "tool_result", "call_id": "call-abc123", "output": "24 degrees and sunny"}]}],
  "config": {"thread_id": "my-thread-1"}
}
```

`tool_result` must be non-empty and `config.thread_id` is required, so the server can resume the right checkpoint. Each message must be a `tool` message of `tool_result` blocks that answers a pending remote tool call, and `call_id` must match that call.

Both frames also accept `initial_state`, `recursion_limit`, `on_busy` and `response_granularity` with the same meaning as `POST /v1/graph/invoke`, and the same input rules.

**Server frames.** The server sends `StreamChunk` JSON messages, identical to the HTTP stream, followed by a terminator:

```json
{"event": "updates", "data": {"status": "done"}}
```

The server does not inspect chunks for tool calls; detecting a remote tool call is the client's job. `invoke_type` is used only for validation and logging.

Close codes are listed in [Conventions](/docs/reference/rest-api/overview#websocket-close-codes). Recoverable problems (an invalid frame, an unauthorized `thread_id`, a busy thread, a resume that does not match the open interrupt) are sent as an `error` `StreamChunk` and the connection stays open for the next request.

---

## GET /v1/graph:StateSchema

Get the JSON schema for the graph's state class.

**Response:**

```json
{
  "data": {
    "type": "object",
    "properties": {
      "context": {"type": "array"},
      "user_id": {"type": "string"}
    }
  },
  "metadata": {"request_id": "...", "timestamp": "...", "message": "OK"}
}
```

<a id="ag-ui"></a>

## POST /v1/ag-ui (AG-UI)

`POST /v1/ag-ui` runs your graph over the [AG-UI protocol](https://docs.ag-ui.com). It takes an AG-UI `RunAgentInput` and streams the run back as AG-UI events, so any AG-UI client can drive the graph, including CopilotKit through its `HttpAgent`. For the CopilotKit frontend, see [10xGraph with CopilotKit](/docs/client/frameworks#copilotkit). For the steps to turn the endpoint on, see [Serve your agent over AG-UI](/docs/serve/call-your-agent#ag-ui).

### Enabling the endpoint

The route is off by default. It exists only when `ag_ui.enabled` is `true` and the `ag-ui` extra is installed; see [Serve your agent over AG-UI](/docs/serve/call-your-agent#ag-ui).

| Key | Default | Effect |
| --- | --- | --- |
| `ag_ui.enabled` | `false` | Mounts `POST /v1/ag-ui` |
| `ag_ui.allow_client_tools` | `true` | Offers the tools the client sends with each run to the model. Set `false` to accept only the tools declared under [`remote_tools`](/docs/reference/api-cli/configuration#remote_tools) |

If `ag_ui.enabled` is `true` but the extra is missing, the server refuses to start and prints the install command.

---

### POST /v1/ag-ui

**Request headers:** `Content-Type: application/json`, plus `Authorization: Bearer <token>` when auth is configured.

**Request body:** an AG-UI `RunAgentInput`. Field names are camelCase.

| Field | Required | Description |
| --- | --- | --- |
| `threadId` | yes | The 10xGraph thread, matching `^[A-Za-z0-9._:@-]{1,128}$` (else `422`). Runs on the same `threadId` share the checkpoint. Send a blank or `"new"` to have the server create the thread; the id comes back in `RUN_STARTED`. An id the server never issued gets `404` unless `runs.thread_ids` is `client` |
| `runId` | yes | Client-chosen id, echoed on `RUN_STARTED` and `RUN_FINISHED` |
| `messages` | yes | The conversation as the client sees it. Only the new trailing user turn, or tool results for a pending browser tool call, reach the graph |
| `state` | no | Initial application state for the run. The keys `context`, `context_summary` and `execution_meta` are dropped. Every other key must be listed in `runs.state_keys` in `10xgraph.json`, or the request answers `422` |
| `tools` | no | Browser tools offered to the model for this run only. See [Client tools](#client-tools) |
| `context` | no | Accepted and validated, not passed to the graph |
| `forwardedProps` | no | Accepted and validated, not passed to the graph |
| `resume` | no | Answers to an open `interrupt()`. Each entry has `interruptId`, `status` (`resolved` or `cancelled`) and an optional `payload` |
| `parentRunId`, `protocolVersion` | no | Accepted and validated, not used |

Messages with role `assistant`, `system` or `developer` are never forwarded to the graph.

User message `content` is a string or a list of parts. Supported parts are `text` and the media parts `image`, `audio`, `video` and `document`, whose `source` is `{"type": "data" | "url" | "file", "value": ..., "mimeType": ...}`. A `file` source takes a `file_id` from [`POST /v1/files/upload`](/docs/reference/rest-api/memory-and-files#files). The legacy `binary` part that older CopilotKit versions send is converted to the matching media part.

```bash
curl -N http://127.0.0.1:8000/v1/ag-ui \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $TOKEN" \
  -d '{
    "threadId": "t1",
    "runId": "r1",
    "messages": [{"id": "u1", "role": "user", "content": "What is the weather in Paris?"}]
  }'
```

**Response (200):** a server-sent event stream (`Content-Type: text/event-stream`). Each event is one `data: {...}` line holding an AG-UI event as camelCase JSON.

```text
data: {"type":"RUN_STARTED","threadId":"t1","runId":"r1"}

data: {"type":"STEP_STARTED","stepName":"MAIN"}

data: {"type":"TEXT_MESSAGE_START","messageId":"m1","role":"assistant"}

data: {"type":"TEXT_MESSAGE_CONTENT","messageId":"m1","delta":"It is sunny"}

data: {"type":"TEXT_MESSAGE_END","messageId":"m1"}

data: {"type":"STEP_FINISHED","stepName":"MAIN"}

data: {"type":"RUN_FINISHED","threadId":"t1","runId":"r1"}
```

---

### Event stream

Every stream starts with `RUN_STARTED` and ends with exactly one `RUN_FINISHED` or `RUN_ERROR`. Each `START` comes before its `CONTENT` and `END`, and everything open is closed before the terminal event.

| Graph activity | AG-UI events |
| --- | --- |
| Run start and end | `RUN_STARTED`, `RUN_FINISHED` |
| A node runs (except `START` and `END`) | `STEP_STARTED`, `STEP_FINISHED` with the node name |
| Assistant text, streamed or whole | `TEXT_MESSAGE_START`, `TEXT_MESSAGE_CONTENT`, `TEXT_MESSAGE_END` |
| Reasoning summaries | `REASONING_START`, `REASONING_MESSAGE_START`, `REASONING_MESSAGE_CONTENT`, `REASONING_MESSAGE_END`, `REASONING_END` |
| A tool call from the model | `TOOL_CALL_START`, `TOOL_CALL_ARGS`, `TOOL_CALL_END`, sent together once the call is complete |
| A server tool result | `TOOL_CALL_RESULT` |
| A failed tool | `TOOL_CALL_RESULT` with `Error: <message>`, and the run continues |
| Application state changes | `STATE_SNAPSHOT` with the fields you added to `AgentState` (not `context`, `context_summary` or `execution_meta`), sent only when they change |
| `interrupt()` | `RUN_FINISHED` with an `interrupt` outcome |
| Graph error | `RUN_ERROR` with code `GRAPH_ERROR` |

`RUN_FINISHED` carries an `outcome` only for an interrupt.

A run whose `messages` contain nothing new, for example a client syncing state, still gets `RUN_STARTED` and `RUN_FINISHED`, with a `STATE_SNAPSHOT` of the thread's state in between when it differs from the client's.

---

### Interrupts

When the graph calls [`interrupt()`](/docs/build/human-approval#add-approval), the run ends with:

```json
{
  "type": "RUN_FINISHED",
  "threadId": "t1",
  "runId": "r1",
  "outcome": {
    "type": "interrupt",
    "interrupts": [{
      "id": "int-123",
      "reason": "tool_approval",
      "message": "Approve a refund of $40?",
      "toolCallId": "call-1",
      "metadata": { "value": { "amount": 40 }, "node": "TOOL" }
    }]
  }
}
```

`reason` defaults to `input_required`. The interrupt's `value` and node name travel in `metadata`.

Resume by sending a new run on the same thread with a `resume` entry:

```json
{
  "threadId": "t1",
  "runId": "r2",
  "messages": [],
  "resume": [{ "interruptId": "int-123", "status": "resolved", "payload": { "approved": true } }]
}
```

`interrupt()` returns `payload` for `resolved` and `None` for `cancelled`. While the thread is paused, a run without a matching `resume` (a new chat message, for example) reports the same interrupt again without running the graph. A `resume` for a different interrupt id, or for a thread that is not paused, ends the run with `RUN_ERROR` and code `INVALID_INPUT`. Each `resume` entry names its `interruptId`, so an AG-UI resume is always bound to the interrupt it answers. If the `payload` fails the interrupt's `response_schema`, the run also ends with `RUN_ERROR`.

---

### Client tools

Tools in `RunAgentInput.tools` are offered to the model for that run only, next to the server's tools. The graph needs a `ToolNode`. When the model calls a browser tool, the stream sends the `TOOL_CALL_*` events and ends with `RUN_FINISHED`, leaving the call unanswered. The client runs the tool and starts a new run on the same thread with a `tool` message whose `toolCallId` matches.

Each run's tool list is checked before anything runs:

| Limit | Value |
| --- | --- |
| Tools per run | 64 |
| Name | 1 to 64 letters, digits, `_` or `-`, unique within the run |
| Description | 4096 characters |
| Parameters schema | 16 KB as JSON |

With `ag_ui.allow_client_tools` true, a client tool named like a server tool (a local or MCP tool of the graph) is refused with 422 before the run starts (`tools[1]: 'get_weather' is the name of a server tool`). A client tool that repeats a name declared under `remote_tools` is accepted.

With `ag_ui.allow_client_tools` set to `false`, tools sent by the client are ignored and only [`remote_tools`](/docs/reference/api-cli/configuration#remote_tools) from `10xgraph.json` are offered.

---

### Authentication

The route uses `RequirePermission("graph", "stream")`, the same permission as [`POST /v1/graph/stream`](/docs/reference/rest-api/graph). When auth is configured, the server also checks that the caller may run on `threadId` through the [authorization backend](/docs/reference/api-cli/configuration#auth), so one user cannot run on another user's thread. AG-UI follows [`runs.thread_ids`](/docs/reference/api-cli/configuration#thread_ids) like REST. Under the default `server`, a `threadId` the server never issued gets `404`. A blank or `"new"` `threadId` makes the server create the thread, and the new id comes back in `RUN_STARTED`. Frontends that make their own ids (CopilotKit does by default) must set `runs.thread_ids` to `client`.

Browsers should not hold the API token. With CopilotKit, set the `Authorization` header in the Next.js route handler through `HttpAgent`'s `headers` option, so the token stays on the server.

The route counts against [`cache_store.rate_limit`](/docs/reference/api-cli/configuration#rate-limiting) like any other path.

---

### Error responses

Errors found before the stream starts return a normal HTTP error. See [Conventions](/docs/reference/rest-api/overview) for the error body.

| Status | Cause |
| --- | --- |
| `401` | Auth is configured and no valid token was sent |
| `403` | The caller lacks `graph:stream` |
| `404` | The endpoint is not enabled (`ag_ui.enabled` is not `true`), or the `threadId` is unknown or not visible to the caller (including an id the server never issued under `runs.thread_ids: server`) |
| `400` | A media URL in the request is blocked by the media policy |
| `409` | Another run is still active on this `threadId` after 30 seconds (see [One run per thread](#one-run-per-thread)), or an `Idempotency-Key` was repeated |
| `422` | The body is not JSON, is not a valid `RunAgentInput`, has no `threadId`, breaks a [client tool limit](#client-tools), or breaks a [request size limit](#request-size-limits). Also an `Idempotency-Key` that is malformed or reused with a different body |
| `429` | The user has more than `runs.max_concurrent_per_user` runs in flight (`Retry-After: 5`) |

Once the stream has started, failures arrive as a `RUN_ERROR` event instead:

| `code` | Cause |
| --- | --- |
| `INVALID_INPUT` | A `resume` that does not match the open interrupt |
| `GRAPH_ERROR` | The graph reported an error. With `MODE=production` the message is generic, like invoke; development shows the details |
| `AG_UI_ERROR` | Any other failure. The message is generic and details go to the server log |

---

### One run per thread

See [One run per thread](/docs/reference/rest-api/graph#one-run-per-thread). AG-UI has no `on_busy` field, so it always waits and never cancels the running run.

---

### Idempotency

See [Idempotency keys](/docs/reference/rest-api/graph#idempotency-keys). A repeated key after the run finished answers `409`, because the event stream is not stored.

### Request size limits

AG-UI clients resend the whole conversation on every run, so the limits work differently here than on invoke and stream:

- The messages after the last assistant message (the trailing turn, which is what reaches the graph) get the normal [size limits](/docs/reference/rest-api/graph#post-v1graphinvoke): at most 500 messages, 100 content blocks per message and 1,000,000 characters of text in total.
- The full history gets a looser cap of 10,000 messages, plus the 100 blocks per message cap.

A request over a limit returns `422`.

---

`MESSAGES_SNAPSHOT` is not sent; load history from [`GET /v1/threads/{thread_id}/messages`](/docs/reference/rest-api/threads).

<a id="live-websocket"></a>

## WS /v1/graph/live

`WS /v1/graph/live` is a WebSocket bridge between a client (browser, SDK, native app) and a `CompiledGraph` rooted at a `LiveAgent` (built with `AudioAgent`).

The route accepts only a graph rooted at a `LiveAgent`; any other graph gets a fatal `not_live` event and close `1008`. It is not mounted when `websocket.enabled` is `false`. Check `info.is_realtime` on `GET /v1/graph` to decide which socket to open.

### Authentication

Auth is the same as for [WS /v1/graph/ws](/docs/reference/rest-api/overview#authentication); permission `graph:stream`. An auth failure closes with `1008` before `accept()`.

The token is checked again after the init frame and every 30 seconds; on failure the server sends a fatal `session_expired` event and closes with `1008`. Reconnect with a fresh token.

---

### Connection limits

Handshake limits (`cache_store.rate_limit`, `websocket.max_connections`, `websocket.max_connections_per_user`) are described in [WebSockets](/docs/serve/call-your-agent#websockets). A refusal closes with `1013` before `accept()`.

---

### Init frame (client -> server, first frame)

The first frame from the client must be a JSON text frame. It configures the session and optionally overrides the agent's build-time `RealtimeConfig` values. All fields are optional. `voice`, `modalities` and `vad` apply by default; others per `websocket.realtime_client_overrides`.

```json title="init frame"
{
  "thread_id": "session-001",
  "model": "gemini-3.8-live",
  "voice": "Puck",
  "modalities": ["AUDIO"],
  "system_prompt": "You are a terse voice assistant.",
  "tools_tags": ["weather"],
  "vad": {
    "enabled": true
  }
}
```

| Field | Type | Maps to | Description |
|---|---|---|---|
| `thread_id` | string | (none) | Thread identifier for persistence and resume. Reuse to resume a previous session. `"new"`, blank or missing starts a fresh thread. |
| `model` | string | `RealtimeConfig.model` | Override the live model. Honored only if listed in `websocket.realtime_models`; otherwise it is ignored and the agent's own model is used. |
| `voice` | string | `RealtimeConfig.voice` | Override the voice (e.g. `"Puck"`). |
| `modalities` | array or string | `RealtimeConfig.response_modalities` | Override the response modalities. Exactly one entry; `["AUDIO"]` or `["TEXT"]`. A bare string (`"AUDIO"`) is coerced to a one-element list. |
| `system_prompt` | string | `RealtimeConfig.system_instruction` | Applied only when `system_prompt` is listed in `websocket.realtime_client_overrides` (off by default); otherwise ignored. |
| `tools_tags` | array | `RealtimeConfig.tools_tags` | Narrow the tools exposed to this session by tag. It can only narrow the agent's own tag filter, never widen it; tags outside that filter are dropped. |
| `vad` | object | `RealtimeConfig.vad` | Override `VADConfig` fields for this session. |

Fields not present in the init frame keep the agent's compiled values. An invalid init frame (not JSON, or JSON that is not an object) closes the socket with code `1003`.

**Thread handling.** `thread_id` is optional. When it is absent, blank or `"new"` the server generates an id for the session and persists the thread record before the first event is pumped; the generated id is sent in the `session_started` event, so a client that needs to resume later keeps it and sends it back. With the default `runs.thread_ids` of `server`, an id the server never issued is refused like a thread owned by someone else. Set `runs.thread_ids` to `client` to let the caller name a new thread. A `thread_id` the caller cannot run on (another user's, or unknown under `runs.thread_ids: server`) is refused with a fatal `THREAD_NOT_FOUND` error event and close code `1008`.

---

### Upstream frames (client -> server)

After the init frame, the client sends a mix of binary audio frames and JSON control frames.

#### Binary frame: audio input

Raw PCM16 audio at 16 kHz, mono. Each frame is forwarded to `LiveInputQueue.send_audio()`.

```text
Frame: <binary PCM16 bytes>
Format: 16-bit signed integer, little-endian, mono, 16000 Hz
```

100 ms chunks (~3200 bytes) are a typical packet size. There is no minimum, but the bridge enforces three bounds because WebSocket frames never pass through the HTTP request-size middleware:

| Bound | Value | Behaviour when exceeded |
|---|---|---|
| Maximum single frame | 1 MiB (`REALTIME_MAX_FRAME_BYTES`) | The frame is dropped and a warning is logged. The session continues; no error event is sent. |
| Upstream queue depth | 1000 frames (`REALTIME_INPUT_QUEUE_MAXSIZE`) | The oldest queued frame is dropped to make room. |
| Buffered input per session | 16 MiB (`REALTIME_INPUT_QUEUE_MAX_BYTES`) | A frame that would push the buffered input past the budget is dropped and a warning is logged. The session continues; no error event is sent. |

#### JSON control frames

Send a JSON text frame with a `type` field to inject non-audio input.

**Text turn**

```json
{"type": "text", "text": "What is the weather in Paris?"}
```

Injects a text turn as user input. The model responds in audio (or text if modality is `"TEXT"`).

**Manual VAD: activity start**

```json
{"type": "activity_start"}
```

Signals the start of user speech. Only meaningful when `vad.enabled=false` (push-to-talk). The model will not respond until `activity_end` is received.

**Manual VAD: activity end**

```json
{"type": "activity_end"}
```

Signals the end of user speech.

**Close**

```json
{"type": "close"}
```

Ends the session gracefully. The server closes the input queue and gives the model up to 30 seconds (`REALTIME_DRAIN_TIMEOUT`) to drain its in-flight response before cancelling and closing the socket. The same grace period applies when the client simply disconnects.

---

### Downstream frames (server -> client)

The server sends a mix of binary audio frames and JSON event frames.

#### Binary frame: audio output

Raw PCM16 model audio at 24 kHz, mono. Corresponds to `AudioDeltaEvent`.

```text
Frame: <binary PCM16 bytes>
Format: 16-bit signed integer, little-endian, mono, 24000 Hz
```

#### JSON event frames

All `RealtimeEvent` types other than `audio_delta` are serialized to JSON text frames. The `type` field discriminates the event.

**Session started**

```json
{"type": "session_started", "thread_id": "01J9..."}
```

The first server event of every session. `thread_id` is the id from the init frame, or the one the server created when the init frame had none (absent, blank or `"new"`). Keep it and send it as `thread_id` in the init frame of a reconnect to continue the thread.

**Input transcript (partial)**

```json
{"type": "input_transcript", "text": "What's the weath", "finished": false}
```

**Input transcript (complete)**

```json
{"type": "input_transcript", "text": "What's the weather in Paris?", "finished": true}
```

**Output transcript (partial)**

```json
{"type": "output_transcript", "text": "The weather in Par", "finished": false}
```

**Output transcript (complete)**

```json
{"type": "output_transcript", "text": "The weather in Paris is 24 degrees and sunny.", "finished": true}
```

**Tool call**

```json
{"type": "tool_call", "id": "call-abc123", "name": "get_weather", "args": {"location": "Paris"}}
```

**Tool result**

```json
{"type": "tool_result", "id": "call-abc123", "result": "24 degrees and sunny", "status": "success", "duration_ms": 120.0}
```

**Turn complete**

```json
{"type": "turn_complete"}
```

The model finished speaking for this turn.

**Interrupted (barge-in)**

```json
{"type": "interrupted"}
```

The user spoke while the model was talking.

**Session update**

```json
{"type": "session_update", "resumption_handle": "<opaque-handle>"}
```

The provider issued a session-resumption handle. The server stores this in the checkpointer thread metadata.

**Go away**

```json
{"type": "go_away", "time_left": "5s"}
```

The provider will rotate the connection soon. The server reconnects automatically; clients will see a brief gap in audio events but no explicit close.

**Agent changed**

```json
{"type": "agent_changed", "author": "billing-agent"}
```

The active agent or persona for the session changed. `author` identifies the new agent.

**Error (non-fatal)**

```json
{"type": "error", "code": null, "message": "provider rate limit", "fatal": false}
```

Transient error; the session continues.

**Error (fatal)**

```json
{"type": "error", "code": "reconnect_failed", "message": "realtime session lost and could not be resumed after 5 attempts", "fatal": true}
```

Fatal error; the session ended. The server closes the WebSocket after emitting this event.

#### Error event codes

Codes the bridge itself emits, in addition to any provider code passed through:

| `code` | `fatal` | Meaning | Followed by close |
|---|---|---|---|
| `not_live` | `true` | The configured graph is not a live agent. Use `WS /v1/graph/ws`. | `1008` |
| `THREAD_NOT_FOUND` | `true` | The `thread_id` in the init frame belongs to another user (or does not exist), or (with `runs.thread_ids: server`, the default) was never issued by the server. | `1008` |
| `session_expired` | `true` | The token expired or was revoked during the session. Reconnect with a fresh token. | `1008` |
| `invalid_config` | `true` | The init frame produced an invalid `RealtimeConfig` (for example an unusable `modalities` value). | `1000` |
| `forbidden` | `true` | The caller may not stream on this thread. | `1008` |
| `VALIDATION_ERROR` | `true` | `thread_id` breaks the id rule. | `1003` |
| `thread_busy` | `true` | Another run or session holds this thread. | `1013` |
| `too_many_runs` | `true` | The user is over `runs.max_concurrent_per_user`. | `1013` |

---

### WebSocket close codes

Close codes are listed in [Conventions](/docs/reference/rest-api/overview#websocket-close-codes). Beyond those, `1003` also closes an invalid init frame and `1009` an init frame over 1 MiB; `1013` also answers `thread_busy`, `too_many_runs` and a client that stopped reading.

---

### Scope: audio and text only

Exactly one `LiveAgent` must be present in the graph; multiple live agents per graph are not supported.

For a runnable Python client, see [Use realtime audio](/docs/build/media#realtime-audio).
