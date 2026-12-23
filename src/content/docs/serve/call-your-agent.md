---
title: "Call your agent over the API"
seoTitle: "Call an AI agent over REST and WebSocket"
description: "Call a 10xGraph agent over the API: invoke and stream over REST, manage threads, stop or fix runs, stream over WebSocket, upload files and serve AG-UI."
order: 30
section: "Serve & operate"
group: "Run and call"
updated: "2026-12-23"
faq:
  - q: How do I restrict which file types my agent accepts?
    a: Set MEDIA_ALLOWED_CONTENT_TYPES to a comma-separated list of MIME types or wildcards (e.g., image/*,application/pdf). Empty (the default) accepts all types.
  - q: What happens to documents when they are uploaded?
    a: If DOCUMENT_HANDLING=extract_text (the default), the server extracts plain text at upload time and caches it. When the client later references that file, the document block is replaced with the cached text before your graph runs.
  - q: Should I use local or cloud storage?
    a: Use cloud storage (S3 or GCS) for any multi-worker deployment. Local storage needs a filesystem every worker shares; memory storage loses everything on restart.
  - q: "Do I need AG-UI to build a frontend for 10xGraph?"
    a: "No. The TypeScript client over /v1/graph/stream is the standard path. Use AG-UI when your frontend already speaks it, such as CopilotKit."
  - q: "Why does POST /v1/ag-ui return 404?"
    a: "The endpoint is off by default. Enable it by setting ag_ui in 10xgraph.json with enabled true, install the ag-ui extra, and restart."
  - q: "How do I stop a running agent?"
    a: "POST the thread_id to /v1/graph/stop. A run in the same worker process stops at once. A run in another worker needs a shared checkpointer and sees the stop flag within about a second, and the running node or tool call is cancelled."
  - q: "Why does sending a message to a thread return 409?"
    a: "Either the thread is busy and another run was still active after 30 seconds, or the thread is paused at an interrupt and the server refuses new messages with code INTERRUPT_004. For a paused thread, send a resume request instead of new messages."
---

The 10xGraph API server lets you call an AI agent over REST and WebSocket. It puts an authenticated HTTP interface in front of your graph: synchronous invoke, streaming, per-user threads and run control. This page covers the REST routes first, then the other ways to call the same graph: [WebSocket streaming and realtime audio](#websockets), [files and multimodal input](#files), and the [AG-UI endpoint](#ag-ui) for AG-UI-compatible frontends.

## On this page

- [Invoke and wait for results](#invoke-and-wait-for-results)
- [Stream results in real time](#stream-results-in-real-time)
- [One run per thread](#one-run-per-thread)
- [Use threads for conversation memory](#use-threads-for-conversation-memory)
- [Stop a running execution](#stop-a-running-execution)
- [Fix corrupted graph state](#fix-corrupted-graph-state)
- [Human-in-the-loop: pause and resume](#human-in-the-loop-pause-and-resume)
- [Error handling](#error-handling)
- [Common issues](#common-issues)
- [Stream over WebSocket and realtime audio](#websockets)
- [Send files and multimodal input](#files)
- [Serve your agent over AG-UI](#ag-ui)
- [Next steps](#next-steps)

## Invoke and wait for results

Use POST `/v1/graph/invoke` to call the graph and wait for the final result. The server processes all nodes and returns the complete output when done.

```bash
curl -X POST http://localhost:8000/v1/graph/invoke \
  -H "Content-Type: application/json" \
  -d '{
    "messages": [
      {
        "role": "user",
        "content": [{"type": "text", "text": "What is the capital of France?"}]
      }
    ]
  }'
```

Message `content` is a list of content blocks, not a plain string. The response wraps the graph output in a `data` envelope with request `metadata`:

```json
{
  "data": {
    "messages": [
      {
        "message_id": "msg-1",
        "role": "assistant",
        "content": [{"type": "text", "text": "The capital of France is Paris."}]
      }
    ],
    "state": null,
    "context": null,
    "summary": null,
    "thread_id": "conv-xyz",
    "run_id": "...",
    "meta": {
      "thread_id": "conv-xyz",
      "is_new_thread": true
    }
  },
  "metadata": {
    "request_id": "abc123",
    "message": "OK"
  }
}
```

Each message also carries fields such as `timestamp`, `usages` and `metadata`; they are trimmed here.

### Request parameters

The request body is a JSON object with these fields:

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `messages` | array | `[]` | List of user messages to send to the graph. At least one message is required unless `resume` is provided. Roles `assistant` and `system` return 422. |
| `config` | object | `{}` | Optional configuration for the run, such as `thread_id` for continuing an existing conversation. Omit it to start a new thread. |
| `initial_state` | object | `null` | Optional initial state for the graph execution. Only keys listed in `runs.state_keys` are accepted (none by default; any other key returns 422), and `current_node` must be listed too. `context_summary` and `execution_meta` always return 422. |
| `response_granularity` | string | `low` | How much to return: `low`, `partial` or `full`. `state` in the response is filled only at `full`. |
| `recursion_limit` | integer | 25 | Maximum depth of graph execution, at least 1. The server rejects a value above `runs.max_recursion_limit` (default 100) with 422. See [`runs`](/docs/reference/api-cli/configuration#runs). |
| `resume` | any | `null` | Set this to resume a paused thread (see human-in-the-loop section below). |
| `interrupt_id` | string | `null` | The id of the interrupt `resume` answers. Optional. A mismatch returns 409. |
| `on_busy` | string | `wait` | What to do if another run is active on the thread: `wait` or `cancel` (see [One run per thread](#one-run-per-thread)). |

### What the server accepts from clients

The server refuses some input with `422`, on invoke, stream and the WebSocket:

- Messages with role `assistant` or `system`. Clients send user messages only.
- A `tool` message that is not `tool_result` blocks answering a pending remote tool call.
- A key in `initial_state` that is not listed in `runs.state_keys`. The list is empty by default. The message names the key.
- `context_summary` or `execution_meta` in `initial_state`. These built-in fields are never client-writable.
- An unknown `current_node`.
- A state value that does not match its field type. The error names the field.

Requests are also limited in size: at most 500 messages, 100 content blocks per message and 1,000,000 characters of text in total. `initial_state`, `config` and `resume` may be nested no deeper than 64 levels by default (`MAX_NESTING_DEPTH`); deeper gets `422` with code `VALIDATION_ERROR`. A request over a limit gets `422` with a message that names the limit, in development and production alike. The count and text limits are fixed; the nesting depth is the `MAX_NESTING_DEPTH` setting.

A frontend can pass a selected ID straight into state, once you list its key in `runs.state_keys` in `10xgraph.json` (for example `"runs": {"state_keys": ["selected_job_id"]}`). Without it, clients can set no state key. The server ignores any `message_id` you send and generates its own.

### Response fields

The `data` object has these fields:

| Field | Type | Description |
|-------|------|-------------|
| `messages` | array | Final messages from the graph after all processing. |
| `state` | object or null | The graph's final state. Returned only with `response_granularity: "full"`. |
| `context` | array or null | Context messages, when the graph produces them. |
| `summary` | string or null | A summary, when the graph produces one. |
| `thread_id` | string | Thread of the run. The same name every stream event carries. |
| `run_id` | string | Run id. The same name every stream event carries. |
| `meta` | object | Metadata: `is_new_thread` and `thread_id` (the same id as the top-level field). |

## Stream results in real time

Use POST `/v1/graph/stream` to get results as they are produced. The response body is NDJSON (newline-delimited JSON), one chunk per line. The `Content-Type` header is `application/x-ndjson`. Lines are plain JSON, not `data:` frames. While the run is silent the server sends a blank line every 15 seconds so a proxy does not cut the connection; skip empty lines. A stream that finishes without an error ends with an `updates` chunk whose `data` is `{"status": "done"}`.

```bash
curl -X POST http://localhost:8000/v1/graph/stream \
  -H "Content-Type: application/json" \
  -d '{
    "messages": [
      {
        "role": "user",
        "content": [{"type": "text", "text": "Generate a short story"}]
      }
    ]
  }'
```

The stream emits chunks as the graph runs (fields trimmed for readability):

```json
{"event":"updates","data":{"status":"invoking_graph","step":0},"thread_id":"thread-abc123","run_id":"run-123"}
{"event":"message","message":{"role":"assistant","delta":true,"content":[{"type":"text","text":"Once upon"}]},"thread_id":"thread-abc123","run_id":"run-123"}
{"event":"message","message":{"role":"assistant","delta":true,"content":[{"type":"text","text":" a time..."}]},"thread_id":"thread-abc123","run_id":"run-123"}
{"event":"updates","data":{"status":"graph_invoked","reason":"Graph execution completed successfully"},"thread_id":"thread-abc123","run_id":"run-123"}
```

Each line is a separate JSON object (a `StreamChunk`). Your client must parse each line independently. Message chunks carry the message in the `message` field, and `delta` is `true` for partial text. Chunks also carry `metadata` and `timestamp`. A stream that finishes without an error ends with an `updates` chunk whose `data.status` is `done`.

### Stream event types

The `event` field in each chunk is one of four values:

| Event | When emitted | Where the content is |
|-------|--------------|----------------------|
| `message` | The graph produces a message or a partial message | `message` field (a message object; `delta` marks partial text). |
| `updates` | Progress and lifecycle changes | `data.status`, for example `invoking_graph`, `invoking_node`, `graph_invoked`, `interrupted`, plus `node`, `step` and `reason`. |
| `state` | The graph emits its state | `state` field. |
| `error` | An error occurred | `data.reason` (a sanitized message in production). |

A stop request ends the stream with an `updates` chunk whose `data.reason` is `Graph execution stopped by request`.

## One run per thread

A thread runs one graph run at a time. Two runs on one thread would both load the state, both run and both save, so tools would run twice and the history would interleave (a double click on Send, or two tabs). The server prevents this on invoke, stream, the WebSocket and AG-UI.

A second run on a busy thread waits up to 30 seconds for the first to finish. If the thread is still busy, the request is rejected with `409`:

```json
{
  "error": {"code": "HTTPException", "message": "thread is busy", "details": []},
  "metadata": {"request_id": "abc123", "timestamp": "2026-10-27T10:00:00", "message": "thread is busy"}
}
```

On invoke and stream, this comes before the response starts, as a normal HTTP error. On the WebSocket it is an `error` chunk with `"reason": "thread is busy"`, and the socket stays open. AG-UI always waits.

To replace the running run instead of waiting, send `"on_busy": "cancel"`. The server asks the running run to stop (the same mechanism as the stop endpoint below) and starts yours once the thread is free. The 30-second limit and the `409` still apply.

A few details:

- A new thread is locked as soon as its id exists, so the first run on it is covered too.
- With a Redis cache store, the lock is shared across processes. Without it, the lock is per process.
- The lock expires by itself if a worker dies, and is released when the run ends, fails, is cancelled or the client disconnects.
- If the cache store fails, the lock falls back to a per-process lock.
- `/v1/graph/live` holds the lock for the whole session.

## Use threads for conversation memory

A thread is a persistent conversation context. Use `thread_id` in the config to keep messages and state across multiple calls, so your graph can remember previous exchanges. The server makes the id of a new thread. You do not pick it.

### Start a new thread

Leave `thread_id` out and the server starts a new thread and generates its id:

```bash
curl -X POST http://localhost:8000/v1/graph/invoke \
  -H "Content-Type: application/json" \
  -d '{
    "messages": [{"role":"user","content":[{"type":"text","text":"Hello"}]}],
    "config":{}
  }'
```

The response includes `data.thread_id`:

```json
{
  "data": {
    "messages": [...],
    "thread_id": "thread-abc123",
    "run_id": "...",
    "meta": {
      "thread_id": "thread-abc123"
    }
  },
  "metadata": {"request_id": "abc123", "message": "OK"}
}
```

### Continue on the same thread

Pass the returned `thread_id` in the next request to continue the conversation:

```bash
curl -X POST http://localhost:8000/v1/graph/invoke \
  -H "Content-Type: application/json" \
  -d '{
    "messages": [{"role":"user","content":[{"type":"text","text":"What did I say before?"}]}],
    "config":{
      "thread_id":"thread-abc123"
    }
  }'
```

The graph now sees all previous messages in the thread, so it can answer contextually. The checkpointer (passed to `graph.compile(checkpointer=...)` in your graph code) stores the thread state durably.

By default (`runs.thread_ids` is `"server"`), a `thread_id` that does not exist answers `404`, the same as an id another user owns. Do not invent an id for a new conversation. See [`runs.thread_ids`](/docs/reference/api-cli/configuration#thread_ids).

With `"client"`, any request may start a thread under an id it picks. With owner-only access the first user to write an id owns it. A user who claims a guessable id such as `default` first locks out its intended owner, and an unknown id answers differently from a taken one. Use `"client"` only if you accept that. Frontends that make their own ids, such as CopilotKit by default, need it.

### Read thread history

To see all messages in a thread without running the graph, use GET `/v1/threads/{thread_id}/messages`:

```bash
curl http://localhost:8000/v1/threads/thread-abc123/messages
```

Returns the thread messages:

```json
{
  "data": {
    "messages": [
      {"role":"user","content":[{"type":"text","text":"Hello"}]},
      {"role":"assistant","content":[{"type":"text","text":"Hi there"}]}
    ]
  },
  "metadata": {"request_id": "abc123", "message": "OK"}
}
```

The endpoint also accepts `search`, `offset` and `limit` query parameters.

## Stop a running execution

If a graph is running and you want to halt it, POST to `/v1/graph/stop` with the thread_id:

```bash
curl -X POST http://localhost:8000/v1/graph/stop \
  -H "Content-Type: application/json" \
  -d '{
    "thread_id":"thread-abc123"
  }'
```

Stop is a request flag. The server marks the thread. A run in the same worker process stops at once; a run in another worker sees the flag within about a second, even in the middle of a node, and the running node or tool call is cancelled. The flag belongs to the run it was made for: starting a new run on the thread does not clear a stop meant for a run that is still going. The response reports whether a run was active:

```json
{
  "data": {"ok": true, "running": true},
  "metadata": {"request_id": "abc123", "message": "OK"}
}
```

If nothing is running, `running` is `false` (or `ok` is `false` with a `reason` such as `no-state` or `no-checkpointer`). A stopped graph exits cleanly and the checkpoint is saved. You can continue the thread later by sending a new invoke or stream request with the same thread_id.

## Fix corrupted graph state

A run that is cut off (disconnect, shutdown, crash) is repaired on the next request: send your message again on the same `thread_id`. See [Cancelled and crashed runs](/docs/serve/deploy#graceful-shutdown). If the history still holds an assistant message whose tool calls never got results, use POST `/v1/graph/fix` to remove it:

```bash
curl -X POST http://localhost:8000/v1/graph/fix \
  -H "Content-Type: application/json" \
  -d '{
    "thread_id":"thread-abc123"
  }'
```

The response shows how many messages were removed (`removed_count: 0` when nothing needed fixing). A thread that is paused on an interrupt, a client tool call or a human approval keeps the unanswered calls of its latest assistant message. See [POST /v1/graph/fix](/docs/reference/rest-api/graph#post-v1graphfix) for the rules. `state` is the updated state serialized as a JSON string.

```json
{
  "data": {
    "success": true,
    "message": "Successfully removed 2 message(s)",
    "removed_count": 2,
    "state": "..."
  },
  "metadata": {"request_id": "abc123", "message": "OK"}
}
```

After fixing, the thread is safe to resume. Unanswered tool calls typically occur when:
- A tool was called but the client disconnected before sending the result.
- An interrupt happened while a tool was running.
- A network error cut off the tool response.

## Human-in-the-loop: pause and resume

If your graph calls `interrupt()` to pause for human approval, the stream ends with an `updates` chunk whose `data.status` is `interrupted`, with the `node` that paused and the `interrupt` payload. To resume, send a `resume` request with your approval:

```bash
curl -X POST http://localhost:8000/v1/graph/invoke \
  -H "Content-Type: application/json" \
  -d '{
    "resume":{"approved":true,"comment":"Looks good"},
    "config":{
      "thread_id":"thread-abc123"
    }
  }'
```

The graph resumes from the paused node with your response. The `resume` value is passed directly to the `interrupt()` call, so shape it however your node expects.

### Bind the resume to its interrupt

Add `interrupt_id` to say which interrupt you are answering. This stops a retried or stale request from answering the next prompt unseen.

```bash
curl -X POST http://localhost:8000/v1/graph/invoke \
  -H "Content-Type: application/json" \
  -d '{
    "resume":{"approved":true},
    "interrupt_id":"int_abc123",
    "config":{"thread_id":"thread-abc123"}
  }'
```

Get the id from the thread state, at `execution_meta.interrupt_data.interrupt.id` (invoke with `"response_granularity": "full"` to see it in the response `state`), or from the `interrupt` object of the `interrupted` update chunk. On AG-UI, the interrupt event carries it.

| Status | Cause |
|--------|-------|
| 409 | The thread is not paused, or is paused at a different interrupt. Checked before anything runs. |
| 422 | The answer fails the interrupt's `response_schema`. |

On stream and WebSocket, both arrive as an `error` chunk. `interrupt_id` is optional: without it, the resume answers whatever the thread is paused at. The WebSocket also accepts `resume` and `interrupt_id` now. See [Interrupts](/docs/build/human-approval#bind-a-resume-to-its-interrupt) for the schema subset and the Python-side errors.

## Error handling

If an error occurs during execution, the response will include an error chunk:

```json
{"event":"error","data":{"reason":"Tool call failed"},"run_id":"run-123"}
```

In production (`MODE=production`), the text in an `error` chunk is replaced by a generic message, the same as invoke returns, so a failing node cannot leak a connection string or a path. Development shows the details. The same applies on the WebSocket and AG-UI.

An `error` chunk can also carry a `code` in `data`. `INVALID_REQUEST_DATA` means the database refused data in the request (a NUL character, a lone surrogate or a number out of range); the message is the same as the HTTP 422 answer. Other codes are `VALIDATION_ERROR`, the not-found code for a missing thread and `SERVICE_UNAVAILABLE` while the server shuts down.

Failures during a stream arrive as an `error` chunk, because the HTTP status is already 200 once streaming starts. Authentication, authorization and validation errors are returned before the stream begins. For synchronous invoke, the call fails with an HTTP error status:

| Status | Meaning |
|--------|---------|
| 422 | Invalid request (bad schema, missing messages, invalid input, a request over the size limits, or a resume answer that fails the interrupt's `response_schema`). |
| 401 | Authentication required (token missing or invalid). |
| 403 | Permission denied (a required permission is missing). |
| 404 | The thread does not exist for this caller (unknown, or owned by someone else). |
| 409 | The thread is busy (another run was still active after 30 seconds), or `interrupt_id` does not match the open interrupt. |
| 429 | Rate limit exceeded. Retry after the `Retry-After` header. |
| 500 | Internal server error (bug in your graph or infrastructure failure). |

## Common issues

**Validation error: "messages must contain at least one message" (422)**

You sent an empty messages array. Include at least one message, or use `resume` to continue an interrupted thread.

**404 on a thread you expect to own**

With auth on, a thread belongs to the user who created it. Check that the token carries the same `user_id` as the original request.

**Stream stops abruptly**

Your graph may have crashed or the server restarted. Check server logs and the thread checkpoint to diagnose. Send your message again on the same `thread_id`; the server repairs a cut-off run. Use `/v1/graph/fix` only if the thread still fails.

<a id="websockets"></a>

## Stream over WebSocket and realtime audio

The API server offers two WebSocket endpoints, `/v1/graph/ws` for turn-based runs and `/v1/graph/live` for realtime audio. Both use the same token check and handshake rate limit as HTTP. WebSockets keep a persistent connection open so the server can stream responses token-by-token, the client can resume from checkpoints, and (for realtime agents) both sides can exchange audio in near-real-time.

WebSocket auth and connection limits are part of the [security model](/docs/serve/security#security-model).

### When to use WebSocket

Use WebSocket when the client needs true bidirectional streaming or low-latency two-way communication. For simple invoke-and-wait workflows, REST's `/v1/graph/invoke` is simpler. For streaming where the client reads until done, REST's `/v1/graph/stream` (NDJSON) is also sufficient and works in more environments (proxies, browsers without WebSocket support).

Use WebSocket for:

- **Resume workflows**: the client detects a remote tool call in the stream, executes it, and resumes the same run without losing context.
- **Realtime audio** over `/v1/graph/live`.
- **Long-lived connections**: applications that keep one socket open for many sequential runs over hours.

### Authentication

Both endpoints use the same credential methods as REST APIs. The bearer token can come from one of two places:

1. **`Authorization` HTTP header** (standard): `Authorization: Bearer <token>`
2. **`10xgraph-bearer` Sec-WebSocket-Protocol** (recommended for browsers): browsers cannot set an `Authorization` header on a WebSocket, and this keeps the token out of the URL

A `?token=` query parameter is not accepted, because a token in the URL lands in access logs, proxy logs and trace spans.

At the WebSocket handshake, the server verifies the token. Before every graph run on `/v1/graph/ws` (the client can send several messages on one socket), the token is verified again: if it expires or is revoked between runs, the server sends an error chunk and closes the socket with code 1008.

On `/v1/graph/live` there is no run boundary, so the token is checked again after the init frame and then every 30 seconds for as long as the session lasts. The checks cover expiry and revocation, and they fail closed: if the cache store that holds revocations cannot answer, the token counts as revoked. When a check fails, the server sends a fatal `session_expired` error event and closes the socket with code 1008. Reconnect with a fresh token.

**Setting the subprotocol** (if using `10xgraph-bearer`): offer two subprotocols, the sentinel first and the raw token second.

```javascript
const socket = new WebSocket(
  "wss://api.10xgraph.com/v1/graph/ws",
  ["10xgraph-bearer", TOKEN]
);
```

The server accepts both `10xgraph-bearer` and the legacy `agentflow-bearer` (deprecated until 2.0), and echoes the sentinel back as the accepted subprotocol.

### Turn-based streaming: `/v1/graph/ws`

This endpoint streams graph execution as the agent runs step-by-step. The client sends one message, the server streams back chunks, and when done, the client can send another message or close the connection. It is suitable for turn-based agents (ReactAgent, PlanActReflect, etc.) where each user message is a complete turn.

#### Protocol

**Fresh run (start a new thread or run on an existing one):**

```json
Client → Server:
{
  "invoke_type": "fresh",
  "messages": [
    {"role": "user", "content": [{"type": "text", "text": "What is 2 + 2?"}]}
  ],
  "config": {
    "thread_id": "existing-thread-id-or-omit-for-new-thread"
  }
}

Server → Client (StreamChunk JSON, the same format as POST /v1/graph/stream):
{"event": "updates", "data": {"status": "invoking_graph", ...}}
{"event": "message", "message": {...}}
...
{"event": "updates", "data": {"status": "done"}}
```

The final `{"event": "updates", "data": {"status": "done"}}` chunk is sent by the server after every run on the socket. The socket stays open for the next frame.

**Resume after remote tool call:**

When a run ends on a remote (client-executed) tool call, the client executes the tool (for example in the browser) and sends the result back. The server does not inspect chunks for tool calls; detecting them is the client library's job. The `resume` frame needs `tool_result` and `config.thread_id`. Each `tool_result` message must be a `tool` message of `tool_result` blocks that answers a pending remote tool call, or the server returns 422:

```json
Client → Server:
{
  "invoke_type": "resume",
  "tool_result": [
    {"role": "tool", "content": [{"type": "tool_result", "call_id": "call-abc123", "output": "result here"}]}
  ],
  "config": {
    "thread_id": "same-thread-from-checkpoint"
  }
}

Server → Client:
(same format: StreamChunk lines, ending with updates/status:done)
```

**Resume a human-in-the-loop pause:**

A `fresh` frame can also answer an `interrupt()` pause. Send `resume` (any JSON value, including `null` to cancel) with the thread's `config.thread_id`. No `messages` are needed. Add `interrupt_id` to bind the answer to the interrupt it belongs to:

```json
Client → Server:
{
  "invoke_type": "fresh",
  "resume": {"approved": true},
  "interrupt_id": "int_abc123...",
  "config": {"thread_id": "same-thread-from-checkpoint"}
}
```

Get the id from the `interrupt` object of the `interrupted` update chunk, or from the thread state at `execution_meta.interrupt_data.interrupt.id`. If the thread is not paused, or is paused at a different interrupt, the server sends an `error` chunk and runs nothing. A `resume` that fails the interrupt's `response_schema` also gets an `error` chunk. The socket stays open. See [Interrupts](/docs/build/human-approval#bind-a-resume-to-its-interrupt).

#### Thread IDs

- Omit `thread_id` or send `"new"` to start a new thread. The server picks the id and puts it on each chunk as `thread_id`.
- Send an existing `thread_id` to resume that thread's conversation.
- A blank or missing `thread_id` also means "start a new thread".
- With the default `runs.thread_ids` of `"server"`, a `thread_id` that does not exist is refused like a thread you do not own. Do not invent ids. See [`runs.thread_ids`](/docs/reference/api-cli/configuration#thread_ids).
- `resume` runs require `config.thread_id`.
- When auth is enabled, the thread is read through the caller's scope before each run. A foreign or unknown thread gets an `error` chunk with code `THREAD_NOT_FOUND` and the socket stays open.

#### One run per thread

The server runs one graph run at a time on a thread, and each run on the socket takes the thread's lock first. A run that finds the thread busy waits up to 30 seconds. After that the server sends an `error` chunk and the socket stays open:

```json
{"event": "error", "data": {"reason": "thread is busy"}}
```

To stop the running run and take its place, add `"on_busy": "cancel"` to the frame (the default is `"wait"`). New threads are locked as soon as their id exists. When a shared cache store is configured, the lock is shared across processes. `/v1/graph/live` holds the thread's lock for the whole session.

#### Request limits and error text

A frame is limited to 500 messages (in `messages` or `tool_result`), 100 content blocks per message and 1,000,000 characters of text in total. An oversized frame gets 422 from the schema check, as does an `initial_state`, `config` or `resume` nested deeper than 64 levels by default (`MAX_NESTING_DEPTH`). In production (`MODE=production`), `error` chunks from a failing node or tool carry a generic message instead of the raw exception text. Development shows the details.

#### Rate limiting and concurrency

Every WebSocket handshake and every graph run on the socket counts against the global rate limit: the same bucket as REST requests, when `rate_limit` is configured.

- A handshake over the limit is refused before `accept()` with close code 1013.
- A run over the limit gets an `error` chunk whose `data` has `reason` and `retry_after_seconds`. The run is skipped and the socket stays open; the check runs again on the next frame.

A run refused because the graph is closing gets an `error` frame whose `data` has `code: "SERVICE_UNAVAILABLE"`, a `reason` and `retry_after_seconds`, and no `done` frame. The server then closes the socket with code 1012 (service restart). Reconnect, which lands on another replica.

A frame that fails to parse or validate also counts against the rate limit. After 20 invalid frames in a row the server closes the socket with code 1008. A valid frame resets the count.

A socket that sits idle is not kept past its token's expiry. When the token expires, the server checks the credential again, and if it no longer verifies it sends an `error` chunk ("Session expired. Reconnect with a valid token.") and closes with code 1008. Reconnect with a fresh token.

Connection caps apply at the handshake only: `websocket.max_connections` and `websocket.max_connections_per_user`. Over either cap, the handshake is refused with close code 1013. Live sessions on `/v1/graph/live` count against `websocket.max_connections_per_user` like any other socket.

### Realtime audio: `/v1/graph/live`

This endpoint bridges a WebSocket to a **realtime agent** (a graph rooted at a live agent, driven through `CompiledGraph.arealtime()`), enabling true two-way audio conversation. The client and server exchange audio frames and control messages in real-time, with minimal latency.

Realtime is only for agents built for it: connecting to `/v1/graph/ws` with a realtime agent closes immediately with code 1008 (use `/v1/graph/live` instead). The reverse also holds: a turn-based graph on `/v1/graph/live` is closed with 1008.

#### Protocol

**Init frame (JSON, the first frame sent):** a flat object. All keys are optional; the keys the server reads are `thread_id`, `model`, `voice`, `modalities`, `vad`, `system_prompt` and `tools_tags`.

```json
Client → Server:
{
  "model": "gemini-3.8-live",
  "voice": "Puck",
  "modalities": ["AUDIO"],
  "vad": {
    "enabled": true
  },
  "thread_id": "optional-thread-id"
}
```

`/v1/graph/live` follows `runs.thread_ids` like the other routes. With the default `"server"`, a `thread_id` the server never issued is refused with a `THREAD_NOT_FOUND` error event and close code `1008`. Omit `thread_id` (or send `"new"` or a blank value) and the server creates the thread. Every session starts with a `session_started` event that carries the id, so send that id back on reconnect to continue the thread. The TypeScript client does this for you and exposes the id as `session.threadId`.

The `model` override is honored only if it is listed in `websocket.realtime_models`; otherwise it is ignored and the agent's own model is used. A bad value (for example an invalid `modalities` entry) returns a fatal `error` event with code `invalid_config`.

**Downstream (Server → Client):**
- **Binary frames**: PCM16 audio deltas from the model
- **JSON text frames**: every other event (transcripts, turn complete, interrupted, tool calls, errors)

**Upstream (Client → Server):**
- **Binary frames**: PCM16 audio input from the user/environment
- **JSON text frames**: `{"type": "activity_start"}`, `{"type": "activity_end"}`, `{"type": "text", "text": "..."}`, `{"type": "close"}`

Refer to the [realtime audio guide](/docs/build/media#realtime-audio) for details and examples.

### Configuration

Connection caps and realtime options are under `websocket` in `10xgraph.json`; see [Control WebSocket connections](/docs/serve/run#configure).

### Close codes

WebSocket close codes follow RFC 6455. The server sends these in specific situations:

| Code | Meaning | Retry? |
|---|---|---|
| 1000 | Normal closure (client initiated or clean shutdown) | No |
| 1003 | Unsupported data: the `/v1/graph/live` init frame is not a JSON object or could not be parsed | No |
| 1008 | Policy violation: wrong endpoint for the agent type, token expired/revoked between runs (or during a live session), or auth/authorization failure at the handshake | No |
| 1011 | Unexpected server error during run | May retry after brief delay |
| 1012 | Service restart: the server is shutting down | Yes, reconnect |
| 1013 | Try again later: rate limit or connection cap exceeded at the handshake | Yes, after a delay |

On `/v1/graph/ws`, an `error` chunk is sent before closing for the wrong-agent-type and expired-token cases. Handshake rejections (auth failure, rate limit, connection cap) close before the socket is accepted, so no chunk is sent.

### Proxy settings

If the API server is behind a reverse proxy (Nginx, HAProxy, CloudFlare, etc.), the proxy must be configured to preserve the WebSocket connection and pass through the upgrade headers.

#### Proxy compatibility

- The proxy must support HTTP/1.1 upgrade requests (WebSocket handshake).
- Connection and Upgrade headers must be forwarded as-is.
- Most reverse proxies support this by default; confirm in their documentation.

**Nginx example** (snippet):

```nginx
location /v1/graph/ws {
  proxy_pass http://backend:8000;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_read_timeout 86400s;  # Allow long-lived sockets
}
```

For client IPs behind a proxy, see [Behind a reverse proxy](/docs/serve/security/protect-the-server#rate-limiting).

### Example: TypeScript client

Here's a minimal example using the 10xGraph TypeScript client:

```typescript
import { TenxGraphClient, Message } from "10xgraph-client";

const client = new TenxGraphClient({
  baseUrl: "http://localhost:8000",
  authToken: "your-jwt-token",
});

// wsStream() has the same signature as stream(), but runs over /v1/graph/ws.
// Omit thread_id to start a new thread. The server picks it and sends it on each chunk.
const stream = client.wsStream([Message.text_message("What is 2 + 2?")]);

let threadId: string | undefined;
for await (const chunk of stream) {
  if (chunk.thread_id) threadId = chunk.thread_id;
  if (chunk.event === "message") {
    console.log("Message:", chunk.message);
  }
}
```

`wsStream()` handles remote tool calls for you: it runs registered client-side tools and sends the `resume` frame on the same socket. Use `client.stream()` for the HTTP equivalent. See [Client streaming](/docs/client/invoke-and-stream#stream).

### Example: Raw WebSocket in JavaScript

If you prefer to manage the WebSocket directly:

```javascript
const token = "your-jwt-token";
const socket = new WebSocket("wss://api.10xgraph.com/v1/graph/ws", ["10xgraph-bearer", token]);

socket.onopen = () => {
  console.log("Connected");
  socket.send(JSON.stringify({
    invoke_type: "fresh",
    messages: [
      { role: "user", content: [{ type: "text", text: "Hello" }] }
    ]
  }));
};

socket.onmessage = (event) => {
  const chunk = JSON.parse(event.data);
  console.log("Chunk:", chunk.event, chunk.data);

  if (chunk.event === "updates" && chunk.data.status === "done") {
    // Run finished
    socket.close(1000);
  }
};

socket.onerror = (event) => {
  console.error("WebSocket error:", event);
};

socket.onclose = (event) => {
  console.log(`Closed: code=${event.code}, reason=${event.reason}`);
};
```

### Troubleshooting

**Connection refused or 403 forbidden**
- Check that your token is valid and not expired. Verify it is passed via the `Authorization` header or the `10xgraph-bearer` subprotocol (a `?token=` query is ignored). A rejected handshake closes with code 1008.
- Confirm authentication is enabled and configured in `10xgraph.json` (`"auth": "jwt"` or custom).

**Socket closes with code 1008**
- If the message is "This graph is a live agent...", you're using `/v1/graph/ws` on a realtime agent. Switch to `/v1/graph/live`.
- If the message is "Session expired...", your token has expired or was revoked. On `/v1/graph/live` this can happen mid-session, and the server sends a `session_expired` error event first. Reconnect with a fresh token.

**Socket closes with code 1013**
- Rate limit or connection cap exceeded at the handshake. Wait and reconnect.
- Check `websocket.max_connections` and `websocket.max_connections_per_user` in your config.

**Proxy forwarding issues**
- Confirm the proxy forwards the `Upgrade` and `Connection` headers. Most proxies do by default.
- Increase proxy timeouts: WebSocket connections can be long-lived, so set read/write timeouts to several minutes or higher.

**Audio glitches or delays on `/v1/graph/live`**
- Set `vad.enabled` to `false` and drive turns yourself if automatic detection cuts speech or reacts to background noise. The other `vad` keys (`start_sensitivity`, `end_sensitivity`, `prefix_padding_ms`, `silence_duration_ms`) are deprecated, have no effect and are removed in 2.0.
- Check network latency; realtime is sensitive to round-trip time.

### Related pages

- [Invoke and stream over REST](/docs/serve/call-your-agent) covers HTTP POST endpoints for the same operations.
- [Realtime audio guide](/docs/build/media#realtime-audio) provides complete examples and configuration for audio agents.
- [Client streaming](/docs/client/invoke-and-stream#stream) documents the TypeScript client's streaming API.
- [Authentication](/docs/serve/security/auth) explains JWT setup and token validation.

<a id="files"></a>

## Send files and multimodal input

The API server stores uploads with an owner recorded for each file and resolves file references before model calls, so clients send a `file_id` instead of raw bytes. Upload once, reference by ID, and rely on the server to resolve the reference before model calls. This works the same way across REST (`/v1/graph/invoke`, `POST /v1/graph/stream`) and WebSocket (`WS /v1/graph/ws`), with built-in ownership enforcement so users cannot reference each other's files.

Upload ownership and size limits are part of the [security model](/docs/serve/security#security-model).

### How it works

The file pipeline flows in four steps:

1. **Upload**: Client calls `POST /v1/files/upload` with binary data; the server stores it and returns a `file_id`.
2. **Reference**: Client includes the `file_id` in a content block (image, audio, or document) on a message sent to the graph.
3. **Rewrite**: Before execution, the server resolves the reference:
   - **Images and audio** → converted to `graph://media/{file_id}` URLs, resolved by model adapters at call time.
   - **Documents** → replaced with extracted plain text if extraction was cached at upload; otherwise the block is rewritten to a `graph://media/{file_id}` reference like images and audio.
4. **Execute**: Your graph receives the rewritten messages with fully resolved media.

This rewrite happens in the same input-preparation step for all three endpoints, so behavior is identical whether the client sends over REST, WebSocket, or the server-to-server AG-UI protocol. Ownership is checked at every step: when user B downloads or inspects a file uploaded by user A, the API returns `404`, never `403`. When user B references it in a message, the request fails with a "File not found" error (`422` on invoke). Either way the API never confirms that a foreign `file_id` exists.

The rewrite is a no-op when no media service is configured, so development without file uploads requires no extra setup.

**Note:** WebSocket live streaming (`WS /v1/graph/live`) is audio-only and does not use the file upload API; see [its documentation](#realtime-audio-v1graphlive).

### Upload a file

To upload a file, send a multipart POST to `/v1/files/upload` with the binary data:

```bash
curl -X POST http://127.0.0.1:8000/v1/files/upload \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@invoice.png"
```

The server responds with metadata and a unique `file_id`:

```json
{
  "data": {
    "file_id": "a8f2k9x1m5p3",
    "mime_type": "image/png",
    "size_bytes": 184320,
    "filename": "invoice.png",
    "extracted_text": null,
    "url": "/v1/files/a8f2k9x1m5p3",
    "direct_url": null,
    "direct_url_expires_at": null
  },
  "metadata": {"request_id": "...", "timestamp": "...", "message": "OK"}
}
```

#### Filenames

The server cleans the filename once, at upload. It keeps only the base name (a path in either style is dropped), removes control, zero-width and Unicode bidi control characters and `<>:"/\|?*`, removes `..`, strips leading and trailing spaces and dots, caps the length at 255 characters (keeping the extension), and falls back to `unnamed` if nothing is left. Ordinary names such as accents, CJK and spaces are unchanged. A client UI should still escape the filename when it renders it. A request with more than one `file` part is refused with `422`.

#### Permissions and ownership

The uploading user is automatically recorded as the file's owner. Every read operation (for files that have an owner, which is every file uploaded in production), including retrieval, metadata queries, and message rewriting, checks ownership and rejects requests from other users (`404` on the file routes, a "File not found" error on message references). This owner recording is immutable and survives as long as the file does.

The server reads uploads in 1 MiB chunks, so oversized files are rejected before the entire body is buffered in memory. Two HTTP status codes signal problems:

| Status | Meaning |
|---|---|
| `415 Unsupported Media Type` | The file's MIME type is not in `MEDIA_ALLOWED_CONTENT_TYPES`. |
| `415 Unsupported Media Type` (content check) | The first bytes of the file do not match its declared type. The detail is `file content does not match <type>`. |
| `413 Payload Too Large` | The file exceeds `MEDIA_MAX_SIZE_MB`. The limit is checked during streaming, so rejection occurs before the full body is loaded. |
| `413 Payload Too Large` (PDF) | A PDF is over `MEDIA_MAX_PDF_MB` (default 10) or `MEDIA_MAX_PDF_PAGES` (default 500). Checked before text extraction, while `DOCUMENT_HANDLING=extract_text`. |
| `413 Payload Too Large` (image) | An image has more than `MEDIA_MAX_IMAGE_PIXELS` pixels (default 50 million). Needs Pillow; without it the check is skipped. |
| `413 Payload Too Large` (quota) | The user is at `MEDIA_MAX_FILES_PER_USER` files or `MEDIA_MAX_USER_STORAGE_MB` of storage. Both default to `0`, which means no limit. On the cloud store the quota counts files through the per-owner index, so files stored before `10xgraph` 1.0, or with no owner, are not counted. |

#### Content check on upload

The type of an upload comes from the client's `Content-Type` header, so the server also compares the first bytes of the file with that type. A file labelled `image/png` must start like a PNG. The check covers PNG, JPEG, GIF, WebP, BMP, TIFF, ICO, PDF, Office files (ZIP-based and legacy OLE formats), MP3, WAV, OGG, FLAC, MP4 and WebM. A mismatch returns `415`. Types with no reliable signature, such as plain text, JSON and CSV, are accepted as before. EXIF data in images is kept.

#### Content-type restrictions

By default, all MIME types are allowed. Before exposing the upload endpoint to untrusted callers, set `MEDIA_ALLOWED_CONTENT_TYPES` to restrict what can be uploaded:

```bash
# Exact types
MEDIA_ALLOWED_CONTENT_TYPES=image/png,image/jpeg,application/pdf

# Wildcard subtypes
MEDIA_ALLOWED_CONTENT_TYPES=image/*,application/pdf

# Any image type
MEDIA_ALLOWED_CONTENT_TYPES=image/*
```

Matching is case-insensitive and ignores charset parameters in the Content-Type header. A rejected upload returns `415 Content type not allowed: <mime>`.

### Reference a file in a message

Once uploaded, use the `file_id` in a content block. Send the message to the graph with `/v1/graph/invoke`, `/v1/graph/stream`, or over `WS /v1/graph/ws`:

```json
{
  "messages": [
    {
      "role": "user",
      "content": [
        {
          "type": "text",
          "text": "What is the total on this invoice?"
        },
        {
          "type": "image",
          "media": {
            "kind": "file_id",
            "file_id": "a8f2k9x1m5p3"
          }
        }
      ]
    }
  ]
}
```

The server rewrites this block to `graph://media/a8f2k9x1m5p3` before execution. Your graph receives the rewritten reference, and the model adapter resolves it when needed.

If you resend a message that already contains a `graph://media/` URL, it is left untouched, so retries are safe.

#### Block types

You can reference files in image, audio, or document blocks:

```json
{
  "type": "image",
  "media": {"kind": "file_id", "file_id": "..."}
}
```

```json
{
  "type": "audio",
  "media": {"kind": "file_id", "file_id": "..."}
}
```

```json
{
  "type": "document",
  "media": {"kind": "file_id", "file_id": "..."}
}
```

### Document extraction and caching

Documents (PDFs, Word files, HTML, etc.) are handled differently from images and audio because most models expect text input, not binary files.

#### Extraction at upload time

When you upload a document and `DOCUMENT_HANDLING=extract_text` (the default), the server extracts plain text immediately and returns it in the `extracted_text` field of the upload response. This extraction is cached:

- **In-process cache** (per worker): immediate lookups for the same file.
- **Checkpointer cache** (if configured): shared across workers with a 24-hour TTL in the `media:extraction` namespace.

Extractable MIME types are listed below. HTML, XML, CSV, Markdown, JSON and plain-text files over 5 MiB are not parsed: they are stored without extracted text, so `extracted_text` is `null` and a warning is logged. The upload still succeeds. At most 2 extractions run at the same time.

Extractable MIME types:

- `application/pdf` (PDF documents)
- `application/msword` (legacy Word .doc)
- `application/vnd.openxmlformats-officedocument.wordprocessingml.document` (Word .docx)
- `text/html`, `text/xml`, `application/xml` (markup)
- `text/markdown`, `text/csv`, `application/json`, `text/plain` (text formats)

Document extraction requires the `media` extra:

```bash
pip install "10xgraph-api[media]"
```

With `DOCUMENT_HANDLING=extract_text` (the default) and no `media` extra, an upload answers 422 with a message that names the extra. Install it, or set `DOCUMENT_HANDLING` to `pass_raw` or `skip`.

#### Document handling modes

Three modes control what happens to document blocks when referenced:

| Mode | Behavior |
|---|---|
| `extract_text` | Extract text at upload and replace the document block with the cached text on reference. Default. |
| `pass_raw` | No extraction at upload; the document block stays a media reference for your graph or model adapter to handle. |
| `skip` | No extraction at upload; documents are not turned into text. |

Set the mode via the `DOCUMENT_HANDLING` environment variable.

#### Multi-worker extraction

If you run multiple workers without a checkpointer, each worker maintains its own in-process extraction cache. A document uploaded through worker A may be re-extracted on worker B, wasting CPU. Configure a checkpointer (PostgreSQL + Redis recommended for production) to share the extraction cache across workers.

### External media URLs

A client can send a media block with a URL instead of a `file_id`. Before the run starts, the server checks every external URL (`http(s)://`, `gs://` and so on) in client input against the graph's media fetch policy. This covers invoke, stream, WebSocket, AG-UI and `PUT /v1/threads/{thread_id}/state`. A blocked URL returns `400` with the policy's message. On the WebSocket it comes back as an error chunk. The check touches no network.

The policy is `MediaFetchPolicy` from core. You set it in code with `graph.compile(media_policy=...)`, and the API has no setting for it. Without one, the default policy applies: `http` and `https` to public hosts only. A client `gs://` URL is refused unless its bucket is listed in `allowed_gcs_buckets`, because on Vertex AI the server reads `gs://` with its own credentials. Your own graph code may still pass any `gs://` URL. All fields, the rules that cannot be disabled and an example are in [Sending media from Python](/docs/build/media#send-media).

### Delete a file and file lifecycle

`DELETE /v1/files/{file_id}` deletes a file and its metadata. Only the uploader can delete it. A missing file, or a file that belongs to someone else, returns `404`, never `403`. The route needs the `files:delete` permission, which roles granted `"*"` have.

```bash
curl -X DELETE http://127.0.0.1:8000/v1/files/a8f2k9x1m5p3 \
  -H "Authorization: Bearer $TOKEN"
```

```json
{
  "data": {"file_id": "a8f2k9x1m5p3", "deleted": true},
  "metadata": {"request_id": "...", "timestamp": "...", "message": "OK"}
}
```

You rarely need it, because uploaded files are cleaned up with the conversations that use them:

- When an accepted message references `graph://media/<key>`, the server adds the thread id to the file's `threads` metadata. Only files the caller owns are tracked.
- Deleting a message removes the link, but only when no other message in that thread still uses the file. Deleting a thread removes its links.
- A file with no thread left is deleted.
- A file shared by two threads stays until both are gone.
- Files uploaded before this tracking existed have no `threads` record and are never deleted automatically.
- With auth off, uploads have no owner and nothing is tracked, so nothing is deleted automatically.
- A cleanup failure is logged. It never fails the delete of the message or thread.

To keep files after their messages and threads are gone, set `media.delete_with_thread` to `false` in `10xgraph.json`. The server still records the links but never deletes a file automatically. The default is `true`. You can also edit it in `10xgraph config`.

```json
{
  "media": {
    "delete_with_thread": false
  }
}
```

Where the bytes live is your choice: set `MEDIA_STORAGE_TYPE` to `memory`, `local` or `cloud` (see [Storage backends](#storage-backends)).

### Query the server's media configuration

Clients can call `GET /v1/config/multimodal` to discover what the server accepts without hard-coding assumptions:

```bash
curl -H "Authorization: Bearer $TOKEN" \
  http://127.0.0.1:8000/v1/config/multimodal
```

```json
{
  "data": {
    "media_storage_type": "local",
    "media_max_size_mb": 25.0,
    "document_handling": "extract_text"
  },
  "metadata": {"request_id": "...", "timestamp": "...", "message": "OK"}
}
```

This requires the `config:read` permission. The response intentionally omits the content-type allowlist; treat HTTP `415` as the signal that a type is refused.

### Storage backends

Configure where and how uploaded files are stored via environment variables. Three backends are available: in-memory (development only), local filesystem (single-server), and cloud (S3 or GCS, recommended for production).

#### Memory storage

```bash
MEDIA_STORAGE_TYPE=memory
```

All files are held in RAM and lost on restart. Use only for local development and testing. A worker restart or crash loses all uploads.

#### Local filesystem storage

```bash
MEDIA_STORAGE_TYPE=local
MEDIA_STORAGE_PATH=./uploads
```

Files are written to the configured directory. The default is `./uploads` relative to the working directory. Directories are created with mode `0700` and files with `0600`, so only the user running the server can read them. A different OS user or service that serves or reads uploads (for example a web server) loses access, so run it as the same user or share the files another way. Existing files and folders keep their mode, and this has no effect on Windows. This backend assumes a shared filesystem across workers (e.g., NFS or attached storage), so each worker can read files uploaded by any other worker. Without shared storage, files uploaded to one worker are not visible to the others.

#### Cloud storage (AWS S3 or Google Cloud Storage)

```bash
MEDIA_STORAGE_TYPE=cloud
MEDIA_CLOUD_PROVIDER=aws
MEDIA_CLOUD_BUCKET=my-bucket
MEDIA_CLOUD_REGION=us-east-1
MEDIA_CLOUD_PREFIX=10xgraph-media
```

Files are uploaded to S3 or GCS, accessible to all workers instantly. This is the recommended setup for multi-worker deployments.

##### AWS S3 credentials

Provide credentials one of three ways:

**Via environment variables:**

```bash
MEDIA_CLOUD_ACCESS_KEY_ID=AKIA...
MEDIA_CLOUD_SECRET_ACCESS_KEY=...
```

**Via temporary AWS session token:**

```bash
MEDIA_CLOUD_ACCESS_KEY_ID=ASIA...
MEDIA_CLOUD_SECRET_ACCESS_KEY=...
MEDIA_CLOUD_SESSION_TOKEN=...
```

**Via IAM role (recommended):** Omit credentials and rely on the instance's attached IAM role.

##### Google Cloud credentials

Provide a service account JSON key:

```bash
MEDIA_CLOUD_PROVIDER=gcp
MEDIA_CLOUD_PROJECT_ID=my-project
MEDIA_CLOUD_CREDENTIALS_JSON='{"type": "service_account", ...}'
```

Or set `GOOGLE_APPLICATION_CREDENTIALS` and omit `MEDIA_CLOUD_CREDENTIALS_JSON`.

### Cloud listing, quotas and thread delete

On S3 and GCS the cloud store keeps a per-owner index object (`{prefix}/owners/<hash>.index.json`), updated on every store and delete. `GET /v1/files`, the per-user quotas and the release of a thread's files on thread delete use it. Files stored before `10xgraph` 1.0, or stored without an owner, are not in the index, so they are not listed, counted or released. The orphan sweeper (`MEDIA_SWEEP_INTERVAL_SECONDS`) does not run on the cloud store, because the library cannot list blobs.

Listing with reach `tenant` or `all` needs every key in the bucket, and the cloud storage library cannot list a bucket. On the cloud store those callers get `501` from `GET /v1/files`, and the server logs one warning line. Reach `own` keeps working through the owner index. The index object is deleted when its owner's last file is deleted.

#### Keep the bucket private

Object keys are random 128-bit ids. They are not namespaced by tenant: the owner and tenant are recorded in each file's metadata, and the API enforces access from that. Never make the bucket public, and do not share it with other writers or other applications.

Thread links on a file are updated atomically on the local and memory stores. On the cloud store each update re-reads the metadata just before it writes and retries up to 5 times, which leaves a small window where two writers racing at that instant can lose an update. Several workers sharing one local media folder serialize through a `.meta.lock` file in that folder (POSIX only).

### Signed URLs and direct access

With a cloud storage backend, clients can request signed direct URLs to bypass the API server. With `local` or `memory` storage there is no direct URL, and `url` is the API path `/v1/files/{file_id}`. The signed URL's file extension comes from the stored metadata. `expires_at` is a Unix timestamp in seconds.

```bash
curl -H "Authorization: Bearer $TOKEN" \
  http://127.0.0.1:8000/v1/files/{file_id}/url
```

```json
{
  "data": {
    "url": "https://s3.amazonaws.com/bucket/10xgraph-media/abc123?X-Amz-Algorithm=...",
    "file_id": "a8f2k9x1m5p3",
    "expires_at": 1791470000,
    "mime_type": "image/png"
  },
  "metadata": {"request_id": "...", "timestamp": "...", "message": "OK"}
}
```

Signed URLs are useful for large files or direct browser downloads. Ownership is checked before issuing a URL, but the signed URL itself is a bearer link: anyone who holds it can download the file until it expires. Keep the expiry short.

#### Signed URL configuration

| Variable | Default | Purpose |
|---|---|---|
| `MEDIA_SIGNED_URL_TTL_SECONDS` | `3600` | Lifetime of a signed URL (1 hour). |
| `MEDIA_SIGNED_URL_REFRESH_BUFFER_SECONDS` | `60` | Re-sign this many seconds before expiry instead of handing out a URL about to die. |

The server caches the signed URL and reuses it until fewer than `MEDIA_SIGNED_URL_REFRESH_BUFFER_SECONDS` remain, then signs a new one. With the defaults, a client always receives a URL with at least 60 seconds of validity left.

### Production deployment checklist

Before shipping to production, configure the following:

- **Content types**: Set `MEDIA_ALLOWED_CONTENT_TYPES` to only the types your agent handles. Do not leave it empty.
- **File size**: Set `MEDIA_MAX_SIZE_MB` to the smallest value that works for your use case. This is independent of `MAX_REQUEST_SIZE` (10 MB by default), which applies to entire HTTP request bodies.
- **Per-user limits**: Set `MEDIA_MAX_FILES_PER_USER` and `MEDIA_MAX_USER_STORAGE_MB` if users upload freely. Both are off (`0`) by default; set either to a positive number (for example `MEDIA_MAX_FILES_PER_USER=100`) to turn it on. With a quota on, every upload reads the metadata of each stored file to count the user's files, so the cost grows with the number of stored files. `MEDIA_INLINE_MAX_BYTES` (default 50000, `0` is off) moves large inline base64 media in a run request into the store, and `MEDIA_SWEEP_INTERVAL_SECONDS` (default 3600, `0` is off) cleans up files a crash left in the local store.
- **Storage backend**: Use `cloud` storage (S3 or GCS) for any deployment with multiple workers. The `local` backend requires a shared filesystem and is not suitable for containerized deployments. Memory storage is development-only.
- **Extraction cache**: Configure a checkpointer (PostgreSQL + Redis recommended) to share document extraction cache across workers. Without it, the same document is extracted per worker per process, wasting CPU.
- **Ownership enforcement**: Set `MEDIA_REQUIRE_OWNER=true` if you need absolute certainty that no file without a recorded owner can be accessed. `MEDIA_REQUIRE_OWNER` is on by default with `MODE=production`. In development, files uploaded before ownership tracking was enabled have no owner and are allowed with a warning.
- **Signed URL TTL**: Adjust `MEDIA_SIGNED_URL_TTL_SECONDS` based on how long clients hold URLs (longer for downloads from slow connections, shorter for security).

### See also

- [REST API: Files reference](/docs/reference/rest-api/memory-and-files#files)
- [REST API: Graph endpoints](/docs/reference/rest-api/graph) (invoke, stream, stop, fix)
- [Environment variables](/docs/reference/api-cli/configuration#environment-variables)
- [Media concepts](/docs/build/media) (sender side)
- [Production checklist](/docs/serve/deploy/production-checklist) (full hardening guide)

<a id="ag-ui"></a>

## Serve your agent over AG-UI

AG-UI is an open event protocol that connects agent backends to chat frontends. The API server can expose AG-UI at `/v1/ag-ui` (off by default), so chat frontends such as CopilotKit connect under the same authentication and permission checks as the other routes. If you are building a custom frontend, the [TypeScript client](/docs/client) over `/v1/graph/stream` is the direct path. This guide covers the server side of AG-UI. For frontend integration with CopilotKit, see [10xGraph with CopilotKit](/docs/client/frameworks#copilotkit). For complete endpoint and event documentation, see the [AG-UI endpoint reference](/docs/reference/rest-api/graph#ag-ui).

### Install the AG-UI extra

The endpoint is not built by default. Install it with the `ag-ui` extra:

```bash
pip install "10xgraph-api[ag-ui]"
```

### Enable the endpoint in 10xgraph.json

Add the `ag_ui` key to your `10xgraph.json` configuration:

```json
{
  "agent": "graph.agent:app",
  "ag_ui": { "enabled": true }
}
```

Then start the server:

```bash
10xgraph dev --no-open
```

The endpoint `POST /v1/ag-ui` is now ready and appears in Swagger at `/docs` under the **AG-UI** tag. If you enable AG-UI without installing the extra, the server exits at startup and prints the install command.

### Test the endpoint

Use curl to verify the endpoint is working. The request must include `threadId`, `runId`, and `messages`:

```bash
curl -N http://127.0.0.1:8000/v1/ag-ui \
  -H 'content-type: application/json' \
  -d '{
    "threadId": "t1",
    "runId": "r1",
    "messages": [{"id": "u1", "role": "user", "content": "hello"}]
  }'
```

You should see server-sent event (SSE) lines starting with `data: `, beginning with `RUN_STARTED` and ending with `RUN_FINISHED`. The output is in AG-UI event format.

If you have authentication enabled, add the authorization header:

```bash
curl -N http://127.0.0.1:8000/v1/ag-ui \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $TOKEN" \
  -d '{"threadId": "t1", "runId": "r1", "messages": [{"id": "u1", "role": "user", "content": "hello"}]}'
```

| Response | Meaning |
|---|---|
| `data: {"type": "RUN_STARTED"...` followed by events and `data: {"type": "RUN_FINISHED"...` | Endpoint is working |
| `404` | AG-UI is not enabled in 10xgraph.json, or the server was not restarted |
| `401` | Authentication is required and the token is missing or invalid |
| `403` | The token lacks the permission for the route (`graph:stream`) |
| `404` | The thread does not exist for this caller (unknown, or owned by someone else) |
| `422` | The request body is invalid. Check that `threadId`, `runId`, and `messages` are present and properly formatted |
| `data: {"type": "RUN_ERROR"...` in the stream | The run started but encountered an error. Check the server logs for details |

### Connect your frontend

Point your AG-UI client to the endpoint. With CopilotKit, you create an `HttpAgent` in a Next.js route handler on the server side, so the browser never sees the API token:

```ts
import { HttpAgent } from "@ag-ui/client";

const agent = new HttpAgent({
  url: process.env.TENXGRAPH_API_URL + "/v1/ag-ui",
  headers: { Authorization: `Bearer ${process.env.TENXGRAPH_API_TOKEN}` },
});
```

By handling the connection on your server, the token stays server-side and you do not need to configure CORS for the frontend's origin. The full Next.js route handler and page component are documented in [10xGraph with CopilotKit](/docs/client/frameworks#copilotkit).

### Configure for production

The endpoint is mounted whenever enabled, in every `MODE`.

#### Persistent checkpointing

AG-UI clients identify the conversation by `threadId`, which the server maps to a 10xGraph thread. AG-UI follows `runs.thread_ids` like REST. With the default `"server"`, a `threadId` the server never issued gets `404`; send a blank or `"new"` `threadId` to have the server create the thread, and read the id from `RUN_STARTED`. CopilotKit makes its own ids by default, so a CopilotKit frontend needs `"runs": {"thread_ids": "client"}` in `10xgraph.json`. An existing thread is scoped to the caller as usual, so another user's thread answers `404`. The server reads the checkpoint to determine which messages are new and only sends those to the graph. With an in-memory checkpointer:

- Threads are lost when the server restarts
- State is not shared across replicas

Use a persistent checkpointer (Postgres or SQLite). See [Set up checkpointing](/docs/serve/data/checkpointing#set-up) for configuration.

#### Message ids

The server gives every user and tool message its own id from the id generator, as REST does. It does not keep the client's message id. The client's id is stored in the message's `metadata["client_message_id"]`, and a retry that resends the same id is not stored twice. This keeps a client such as CopilotKit, which sends uuids, working under an integer id generator like Snowflake.

#### Authentication and authorization

Without authentication, anyone can access anyone's thread. Enable auth with `"auth": "jwt"` or a custom `BaseAuth` subclass. With auth on, each user reaches only their own threads by default (reach `own`).

```json
{
  "auth": "jwt"
}
```

Environment: set `JWT_SECRET_KEY` to a strong random string (32+ characters).

See [Auth](/docs/serve/security/auth) for full configuration.

#### Client tools policy

By default, AG-UI clients can send tools with each request. The model is offered those tools for that run only. Client tools run in the browser, cannot overwrite server-side tools, and are size-limited. You can disable them if you only use server-side tools:

```json
{
  "ag_ui": {
    "enabled": true,
    "allow_client_tools": false
  }
}
```

With `allow_client_tools: false`, only tools declared in `remote_tools` are offered, and tools the client sends are ignored.

With `allow_client_tools` true, a client tool whose name equals a server tool (a local tool or an MCP tool of the graph) is refused with 422 before the run starts, for example `tools[1]: 'get_weather' is the name of a server tool`. A client tool that repeats a name declared under `remote_tools` is accepted.

#### Rate limiting

The endpoint counts against `cache_store.rate_limit` like any route; see [Rate limiting](/docs/serve/security/protect-the-server#rate-limiting).

#### One run per thread and request limits

The server runs one graph run at a time on a thread. A second AG-UI run on a busy thread waits up to 30 seconds, then gets `409` with `thread is busy`. AG-UI always waits; it cannot ask the running run to stop. With a Redis cache store, the lock is shared across replicas.

Because AG-UI clients resend the whole conversation, the size limits (500 messages, 100 content blocks per message, 1,000,000 characters of text) apply to the trailing turn only. The full history is capped at 10,000 messages. Requests over a limit get `422`. See the [AG-UI endpoint reference](/docs/reference/rest-api/graph#ag-ui).

In production (`MODE=production`), error events carry a generic message. Details stay in the server log.

#### Stream buffering

The endpoint streams responses as server-sent events. Disable buffering on any reverse proxy or load balancer in front of the server:

- **nginx**: The response headers already include `X-Accel-Buffering: no` to disable nginx buffering.
- **Other proxies and load balancers**: Explicitly disable response buffering for `/v1/ag-ui`.
- **Connection timeout**: Set the idle timeout longer than your slowest graph run.

### Related

- [AG-UI endpoint reference](/docs/reference/rest-api/graph#ag-ui): complete request schema, event types, interrupts, and error codes
- [10xGraph with CopilotKit](/docs/client/frameworks#copilotkit): frontend integration example with tools and human approval
- [AG-UI configuration](/docs/reference/api-cli/configuration#websocket-ag_ui-and-observability): full `ag_ui` key documentation

## Next steps

- See [WebSocket streaming and realtime](#websockets) for WebSocket real-time updates and bidirectional communication.
- Learn how to [handle authentication](/docs/serve/security/auth) for production deployments.
- Read [stream and approve](/docs/get-started/tutorial/stream-and-approve) to add human-in-the-loop workflows.

