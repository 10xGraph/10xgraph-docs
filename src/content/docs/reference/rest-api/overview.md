---
title: "REST API overview"
description: "The 10xGraph REST API envelope, auth, permission table, status and close codes, plus the health check, multimodal config and observability endpoints."
section: "Reference"
group: "REST API"
order: 300
label: Conventions and permissions
updated: "2026-12-23"
---

Shared rules for every route: response envelope, authentication, the permission table, WebSocket close codes and HTTP status codes.

It also documents the small utility routes: [health checks](#health-check), the [configuration endpoint](#configuration-endpoints) and the [observability endpoint](#observability-endpoints).

## On this page

- [Base URL and response envelope](#base-url-and-response-envelope)
- [Resource ids](#resource-ids)
- [Request size limits](#request-size-limits)
- [Authentication](#authentication)
- [Permission model](#permission-model)
- [WebSocket close codes](#websocket-close-codes)
- [HTTP status codes](#http-status-codes)
- [Health checks](#health-check)
- [Configuration endpoint](#configuration-endpoints)
- [Observability endpoint](#observability-endpoints)

## Base URL and response envelope

Successful responses wrap the payload in `data` and add a `metadata` object with `request_id`, `timestamp` and `message`. Errors raised by the application return `error` instead, with the same `metadata`. The `details` list is empty unless the error carries extra context (validation errors, or the `context` of a graph or node error outside production).

Errors from `HTTPException` (permission denied, not found, empty upload) use the code `HTTPException`. Request validation failures use `VALIDATION_ERROR`. Data the database cannot store (a NUL character, a lone surrogate, a number out of range) uses `INVALID_REQUEST_DATA`. Authentication failures use `INVALID_TOKEN`, `EXPIRED_TOKEN` or `REVOKED_TOKEN`; see the [auth error codes](/docs/reference/api-cli/configuration#auth). The `413` (`REQUEST_TOO_LARGE`), `429` (`RATE_LIMIT_EXCEEDED`, `RATE_LIMIT_UNAVAILABLE`) and `state_conflict` `409` responses come from middleware and use their own body shape.

Run routes accept an opt-in `Idempotency-Key` header; see [Idempotency keys](/docs/reference/rest-api/graph#idempotency-keys). `IDEMPOTENCY_TTL_SECONDS` (default 86400) sets how long a finished run is remembered.

```json
{
  "data": {},
  "metadata": {
    "request_id": "550e8400-e29b-41d4-a716-446655440000",
    "timestamp": "2026-05-23T10:00:00",
    "message": "OK"
  }
}
```

```json
{
  "error": {
    "code": "EXPIRED_TOKEN",
    "message": "Token has expired, please login again",
    "details": []
  },
  "metadata": {
    "request_id": "550e8400-e29b-41d4-a716-446655440000",
    "timestamp": "2026-05-23T10:00:00",
    "message": "Token has expired, please login again"
  }
}
```

## Resource ids

Thread, message and memory ids must match `^[A-Za-z0-9._:@-]{1,128}$`: 1 to 128 letters, digits and `. _ : @ -`, with no spaces or slashes. This applies to the `thread_id`, `message_id` and `memory_id` path parameters and to `thread_id` and `config.thread_id` in request bodies. Any other id gets `422` with code `VALIDATION_ERROR`. Ids the server makes itself (Snowflake integers, UUIDs, store memory ids) always fit.

The same rule covers the WebSocket `config.thread_id`, the `thread_id` in the `/v1/graph/live` init frame and the AG-UI `threadId` (an error frame or `422`, code `VALIDATION_ERROR`).

## Request size limits

Client dicts and lists (`config`, `initial_state`, `resume`, `metadata`, `filters`, and the bodies of the store and checkpointer routes and WebSocket frames) are capped beside the nesting depth limit (64 levels by default, `MAX_NESTING_DEPTH`): at most 1000 keys per object, 10000 items per list and 200000 values in all. A body over a cap gets `422` `VALIDATION_ERROR`. The key, item and value caps are fixed and have no setting.

Text that the model or a tool produces is cleaned instead of refused: NUL is removed and a lone surrogate is replaced by `?`. The server does not limit the length of a single string inside `config`, message `metadata` or a non-text block; only the whole-body cap `MAX_REQUEST_SIZE` (10 MB unless changed) bounds those. For tighter rules, lower it, restrict client input with `runs.config_keys` and `runs.state_keys`, or write an input validator (see [Writing a validator](/docs/serve/security/protect-the-server#writing-a-validator)).

Server-owned keys in a client `config` are dropped, not refused: `user`, `user_id`, `credential`, `remote_tools`, `ag_ui`, `file_tool_root`, `workspace_root`, `tool_timeout`, `node_timeout`, `max_parallel_tool_calls`, `collection`, and any key starting with `_`.

## Authentication

When `auth` is configured in `10xgraph.json`, every endpoint except `/ping` and `/health/ready` needs a Bearer token. Send it as an `Authorization` header on HTTP routes. WebSocket clients that cannot set headers send the token in the `Sec-WebSocket-Protocol` header.

```text
Authorization: Bearer <token>
```

```javascript
// Preferred for browsers: the token rides in a request header, not the URL
new WebSocket("ws://host/v1/graph/ws", ["10xgraph-bearer", token]);
```

A `?token=` query parameter is not accepted. The older `agentflow-bearer` sentinel is accepted until 2.0.

If auth is not configured (`"auth": null`), credentials are not required. Missing, invalid or expired credentials return HTTP `401`. A permission failure returns `403`. On WebSocket routes both become close code `1008`. See [authentication](/docs/serve/security/auth) for setup.

## Permission model

Each endpoint declares one `(resource, action)` pair. On every request the server calls `authorize(identity, "resource:action", resource_id)` on your `BaseAuth`. The default implementation checks the permissions on the caller's `Identity`: everything except `admin:*` when no roles are configured, or what the caller's roles grant. A missing permission answers `403`; a thread, message, memory, file or run outside the caller's reach answers `404`. See [authentication and authorization](/docs/serve/security/auth).

### Permission reference

The table lists every `(resource, action)` pair the server enforces. `POST /v1/ag-ui` exists only when `ag_ui.enabled` is true in `10xgraph.json`, and the `/v1/tasks` routes only when background tasks are configured.

| Endpoint | Resource | Action |
| --- | --- | --- |
| `POST /v1/graph/invoke` | `graph` | `invoke` |
| `POST /v1/graph/stream` | `graph` | `stream` |
| `POST /v1/ag-ui` | `graph` | `stream` |
| `WebSocket /v1/graph/ws` | `graph` | `stream` |
| `WebSocket /v1/graph/live` | `graph` | `stream` |
| `GET /v1/graph` | `graph` | `read` |
| `GET /v1/graph/tools` | `graph` | `read` |
| `GET /v1/observability/{thread_id}` | `graph` | `read` |
| `GET /v1/graph:StateSchema` | `graph` | `read` |
| `POST /v1/graph/stop` | `graph` | `stop` |
| `POST /v1/graph/fix` | `graph` | `fix` |
| `GET /v1/threads/{id}/state` | `threads` | `read` |
| `PUT /v1/threads/{id}/state` | `threads` | `write` |
| `DELETE /v1/threads/{id}/state` | `threads` | `delete` |
| `GET /v1/threads/{id}/messages` | `threads` | `read` |
| `GET /v1/threads/{id}/messages/{msg}` | `threads` | `read` |
| `PUT /v1/threads/{id}/messages/{msg}` | `threads` | `write` |
| `DELETE /v1/threads/{id}/messages/{msg}` | `threads` | `delete` |
| `GET /v1/threads` | `threads` | `read` |
| `GET /v1/threads/{id}` | `threads` | `read` |
| `DELETE /v1/threads/{id}` | `threads` | `delete` |
| `POST /v1/store/memories` | `store` | `write` |
| `POST /v1/store/search` | `store` | `read` |
| `POST /v1/store/memories/{id}` | `store` | `read` |
| `POST /v1/store/memories/list` | `store` | `read` |
| `PUT /v1/store/memories/{id}` | `store` | `write` |
| `DELETE /v1/store/memories/{id}` | `store` | `delete` |
| `POST /v1/store/memories/forget` | `store` | `delete` |
| `POST /v1/files/upload` | `files` | `upload` |
| `GET /v1/files/{id}` | `files` | `read` |
| `GET /v1/files/{id}/info` | `files` | `read` |
| `GET /v1/files/{id}/url` | `files` | `read` |
| `GET /v1/files` | `files` | `read` |
| `DELETE /v1/files/{id}` | `files` | `delete` |
| `GET /v1/config/multimodal` | `config` | `read` |
| `GET /v1/tasks/{id}` | `tasks` | `read` |
| `POST /v1/tasks/{name}` and `PATCH /v1/tasks/{id}` | `tasks` | `trigger` |
| `POST /v1/tasks/{id}/cancel` | `tasks` | `cancel` |
| `GET /v1/me` | (identity only) | (none) |
| `GET /ping` | (none) | (none) |
| `GET /health/ready` | (none) | (none) |

`/ping` and `/health/ready` are the complete public allowlist. Every other route must carry a `RequirePermission` guard, and the server refuses to start if one does not.

## WebSocket close codes

WebSocket routes report failures with close codes instead of HTTP statuses.

| Code | Name | When |
| --- | --- | --- |
| `1000` | Normal closure | The client disconnected cleanly |
| `1003` | Unsupported data | The `/v1/graph/live` init frame is not a JSON object |
| `1008` | Policy violation | Authentication or authorization failed, the token expired or was revoked while the socket was open, or the graph type does not match the route |
| `1009` | Message too big | A frame is over `MAX_REQUEST_SIZE` (the live init frame limit is 1 MiB) |
| `1011` | Server error | Unexpected server error |
| `1012` | Service restart | The graph is closing; reconnect |
| `1013` | Try again later | Rate limit or connection cap exceeded at the handshake, or the client stopped reading |

## HTTP status codes

| Code | When |
| --- | --- |
| `200` | Success |
| `400` | Empty file upload, missing filename, malformed `Content-Length` (code `INVALID_CONTENT_LENGTH`), or an external media URL the media policy blocks |
| `401` | Missing, invalid, expired or revoked credentials (`INVALID_TOKEN`, `EXPIRED_TOKEN`, `REVOKED_TOKEN`) |
| `403` | Missing permission. An upload by an identity with no tenant value (when the checkpointer declares tenant columns) |
| `404` | File, thread, message or memory not found, or outside the caller's reach |
| `409` | A run on this thread is still active after 30 seconds (`message` is `thread is busy`), or a resume does not fit the thread: the `interrupt_id` does not match, the thread is not paused, or a plain message was sent to a thread paused at an `interrupt()`. The busy answer carries `Retry-After: 5`. The same status answers a repeated `Idempotency-Key` while its run is going (with `Retry-After: 5`), a finished key on AG-UI or WebSocket, and a stored thread whose node no longer exists (`GRAPH_NODE_MISSING_001`). Standard error body with code `HTTPException`. See [One run per thread](/docs/reference/rest-api/graph#one-run-per-thread) |
| `409` | Another run updated the thread while yours was in flight. Body is `{"error": "state_conflict", "detail": "...", "thread_id": ...}`. Reload the thread and retry |
| `413` | Request body over `MAX_REQUEST_SIZE` (default 10 MB), or upload over `MEDIA_MAX_SIZE_MB` (default 25) |
| `415` | Uploaded content type not allowed |
| `422` | Request validation error (malformed body or invalid parameter), a request over the [size limits](/docs/reference/rest-api/graph#post-v1graphinvoke), an `initial_state`, `config` or `resume` nested deeper than `MAX_NESTING_DEPTH` (64 by default) or over the [size caps](#request-size-limits), an `Idempotency-Key` that is malformed or reused with a different body, an upload with no `file` part, a resume answer that fails the interrupt's `response_schema`, or data the database cannot store, such as a NUL character, a lone surrogate or a number out of range (code `INVALID_REQUEST_DATA`) |
| `429` | Rate limit exceeded. Body has `error.code` `RATE_LIMIT_EXCEEDED`; the `Retry-After` and `X-RateLimit-*` headers say when to retry. The same status is returned when a user has more than `runs.max_concurrent_per_user` runs in flight (default 10); that body has code `HTTPException` and `Retry-After: 5`. The model provider rate limiting the server also returns `429`, with code `PROVIDER_RATE_LIMITED` and a `Retry-After` taken from the provider (5 seconds if it sends none) |
| `499` | The client closed the request while it waited for a busy thread. The response is never read |
| `500` | Unexpected server error. Body has code `INTERNAL_SERVER_ERROR`; in production the message is generic |
| `501` | The checkpointer cannot store message feedback, or the media store cannot list files |
| `503` | Checkpointer or storage temporarily unavailable (code `SERVICE_UNAVAILABLE` for a database or cache driver error that is not a data error), with `Retry-After`. A rate limiter whose backend is unreachable with `fail_open: false` also answers 503, with code `RATE_LIMIT_UNAVAILABLE` and `Retry-After: 5` |

<a id="health-check"></a>

## Health checks

`GET /ping` is the liveness probe; `GET /health/ready` is the readiness probe. It also checks the checkpointer, the store and the cache store.

### GET /ping

**Request:** no body, no headers required.

```bash title="Call the health check"
curl -i http://127.0.0.1:8000/ping
```

**Response (200):**

```json
{
  "data": "pong",
  "metadata": {
    "request_id": "<uuid>",
    "timestamp": "<server timestamp>",
    "message": "OK"
  }
}
```

The envelope is described in [Conventions](/docs/reference/rest-api/overview).

---

### GET /health/ready

The readiness probe. `/ping` says the process is alive; `/health/ready` says the server can do its job. It calls `aping()` on each component, concurrently and each with a 2 second limit:

- **checkpointer**: `aping()` of the checkpointer.
- **store**: `aping()` of the store, when one is bound.
- **cache**: `aping()` of the API's cache store (Redis, or your own `BaseCacheStore`). It is reported always, but it fails readiness only when a fail-closed feature uses it: `cache_store.token_revocation` is on (with auth), or `cache_store.rate_limit` is on with `fail_open` set to `false`. For everything else (locks, caps, idempotency) a cache store outage is reported and the server keeps taking traffic.

A component that is not configured, or has nothing to check, is left out of the response. The endpoint is public, so it returns only `ok` or `fail` per component and logs the reason on the server. Results are cached for 3 seconds.

```bash title="Call the readiness probe"
curl -i http://127.0.0.1:8000/health/ready
```

Response (200), not wrapped in the envelope:

```json title="Response (200)"
{ "status": "ready", "checks": { "checkpointer": "ok", "cache": "ok" } }
```

| Status | Meaning |
| --- | --- |
| `200` | Every component is reachable (or only the cache store is down and no fail-closed feature uses it). `status` is `ready`. |
| `503` | A required check is `fail`. `status` is `not_ready`. The checkpointer check fails when the database schema version is below what the code expects (an upgrade whose migration has not run). |
| `503` | The server is shutting down. `status` is `draining` and `checks` is empty. No component is checked. |

The same checks run once at boot; see [startup check](/docs/serve/deploy/production-checklist#startup-check).

---

### Authentication and middleware

`/ping` and `/health/ready` need no token, skip the trusted-host check and are never rate limited.

`10xgraph build` points the Kubernetes readiness probe at `/health/ready` and the liveness probe and Docker HEALTHCHECK at `/ping`; see [Kubernetes](/docs/serve/deploy#kubernetes).

Neither probe checks the model provider.

### Related

- [Kubernetes deployment](/docs/serve/deploy#kubernetes)
- [Deployment](/docs/serve/deploy#docker-and-kubernetes)
- [REST API conventions](/docs/reference/rest-api/overview)

<a id="configuration-endpoints"></a>

## Configuration endpoint

`GET /v1/config/multimodal` returns the server's media settings. It needs the `config:read` permission.

### Get the multimodal configuration

```bash
# Read the media configuration (replace $TOKEN with a valid bearer token)
curl http://127.0.0.1:8000/v1/config/multimodal \
  -H "Authorization: Bearer $TOKEN"
```

```json
{
  "data": {
    "media_storage_type": "local",
    "media_max_size_mb": 25.0,
    "document_handling": "extract_text"
  },
  "metadata": {
    "request_id": "<request id>",
    "timestamp": "<timestamp>",
    "message": "OK"
  }
}
```

### Response fields

Each field in `data` maps to one environment variable on the server. The defaults apply when the variable is unset.

| Field | Type | Env var | Default | Description |
| --- | --- | --- | --- | --- |
| `media_storage_type` | string | `MEDIA_STORAGE_TYPE` | `local` | Where uploaded files are stored: `memory` (in process, lost on restart), `local` (filesystem, path set by `MEDIA_STORAGE_PATH`) or `cloud` (configured with the `MEDIA_CLOUD_*` variables). |
| `media_max_size_mb` | number | `MEDIA_MAX_SIZE_MB` | `25.0` | Maximum upload size in megabytes. Larger uploads are rejected with `413`. |
| `document_handling` | string | `DOCUMENT_HANDLING` | `extract_text` | How uploaded documents are handled. One of `extract_text`, `pass_raw`, `skip`; returned as set, not validated. |

### Related

- [File upload endpoints](/docs/reference/rest-api/memory-and-files#files): upload files and fetch them by ID
- [Files and multimodal on the server](/docs/serve/call-your-agent#files): storage backends, size limits and signed URLs
- [Environment variables](/docs/reference/api-cli/configuration#environment-variables): every server setting

<a id="observability-endpoints"></a>

## Observability endpoint

`GET /v1/observability/{thread_id}` returns a reconstructed trace for a run on a thread: a span tree, a flat event list, aggregated token usage, and call counts. It needs the `graph:read` permission. It reads from an in-memory store that is only available outside production (`MODE` other than `production`), so use it for development and the playground, not for production tracing. In production nothing is recorded and the response carries `enabled: false`.

### GET /v1/observability/`{thread_id}`

**Path parameters:**

| Parameter | Type | Description |
| --- | --- | --- |
| `thread_id` | string | Thread whose runs to inspect |

**Query parameters:**

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `run_id` | string | latest run | Return this specific run instead of the most recent one |

**Example request:**

```bash
# Latest run for the thread
curl -H "Authorization: Bearer $TOKEN" \
  "http://localhost:8000/v1/observability/my-thread-1"

# A specific run
curl -H "Authorization: Bearer $TOKEN" \
  "http://localhost:8000/v1/observability/my-thread-1?run_id=run-a"
```

**Response:** the standard envelope, shown here with the `data` payload.

```json
{
  "data": {
    "thread_id": "my-thread-1",
    "run_count": 2,
    "run_ids": ["run-a", "run-b"],
    "run": {
      "run_id": "run-b",
      "thread_id": "my-thread-1",
      "status": "done",
      "started_at": 1775000000.0,
      "finished_at": 1775000004.2,
      "duration_ms": 4200.0,
      "spans": [
        {
          "id": "root",
          "name": "graph",
          "kind": "root",
          "parent": null,
          "start_ms": 0.0,
          "duration_ms": 4200.0
        },
        {
          "id": "s1",
          "name": "node: MAIN",
          "kind": "node",
          "parent": "root",
          "start_ms": 5.0,
          "duration_ms": 1800.0
        },
        {
          "id": "s2",
          "name": "llm.generate",
          "kind": "llm",
          "parent": "s1",
          "start_ms": 10.0,
          "duration_ms": 1700.0,
          "model": "gpt-4o-mini",
          "input_tokens": 812,
          "output_tokens": 143
        },
        {
          "id": "s3",
          "name": "tool: get_weather",
          "kind": "tool",
          "parent": "s1",
          "start_ms": 1750.0,
          "duration_ms": 45.0
        }
      ],
      "events": [
        {
          "id": "e1",
          "type": "message",
          "node": "MAIN",
          "offset_ms": 1710.0,
          "summary": "llm.generate · 955 tokens"
        }
      ],
      "usage": {
        "prompt_tokens": 812,
        "completion_tokens": 143,
        "reasoning_tokens": 0,
        "total_tokens": 955
      },
      "llm_calls": 1,
      "tool_calls": 1,
      "iterations": 2
    }
  },
  "metadata": {"request_id": "...", "timestamp": "...", "message": "OK"}
}
```

#### Top level

| Field | Type | Description |
| --- | --- | --- |
| `thread_id` | string | The thread that was queried |
| `run_count` | integer | Number of runs recorded for the thread |
| `run_ids` | string array | Every recorded run id, so a client can offer a run picker |
| `enabled` | boolean | `false` when run tracing is off on this server |
| `reason` | string or `null` | Why there is no run: `disabled_in_production`, `store_unavailable` or `no_runs` |
| `run` | object or `null` | The requested (or latest) run. `null` when the thread has no recorded runs. |

#### Run

| Field | Type | Description |
| --- | --- | --- |
| `run_id` | string | Run identifier |
| `thread_id` | string | Owning thread |
| `status` | string | `running`, `done`, `error`, or `stopped` |
| `started_at` | number or `null` | Unix timestamp (seconds, fractional) |
| `finished_at` | number or `null` | Unix timestamp (seconds, fractional) |
| `duration_ms` | number | Wall-clock run duration in milliseconds |
| `spans` | array | The span tree, see below |
| `events` | array | Flat event list, see below |
| `usage` | object | Aggregated token usage |
| `llm_calls` | integer | Number of `llm` spans |
| `tool_calls` | integer | Number of `tool` spans |
| `iterations` | integer | Number of node visits |
| `error` | string or `null` | First error text seen in the run |
| `model` | string or `null` | First model seen in the run |
| `models` | string array | Distinct models seen |
| `notes` | string array | Limits of the reconstruction |

#### Span

Spans form a tree rooted at a single `root` span covering the whole run.

| Field | Type | Description |
| --- | --- | --- |
| `id` | string | Span id, stable within the run. The root span is always `root`; the rest are `s1`, `s2`, and so on in emission order. |
| `name` | string | `graph` for the root, `node: <node>` for node spans, `llm.generate` for LLM spans, `tool: <tool_name>` for tool spans |
| `kind` | string | `root`, `node`, `llm`, or `tool` |
| `parent` | string or `null` | Parent span id. `null` for the root span. |
| `start_ms` | number | Offset from the run start, in milliseconds |
| `duration_ms` | number | Span duration in milliseconds |
| `status` | string | `ok`, `error` or `running` |
| `error` | string or `null` | Error text when `status` is `error` |
| `inputs` | object or `null` | What went in (root: `user_message`, node: `incoming_message`, tool: `args`; `llm` is always `null`) |
| `outputs` | object or `null` | What came out (root: `assistant_message`, node: emitted messages, llm: text and tool calls, tool: result) |
| `step` | integer or `null` | Graph step of the visit. Present on `node` spans. |
| `visit` | integer or `null` | 1-based visit count of this node name. Present on `node` spans. |
| `model` | string or `null` | Model name. Present on `llm` spans. |
| `input_tokens` | integer or `null` | Prompt tokens. Present on `llm` spans. |
| `output_tokens` | integer or `null` | Completion tokens. Present on `llm` spans. |
| `total_tokens` | integer or `null` | Total tokens. Present on `llm` spans. |
| `reasoning_tokens` | integer or `null` | Reasoning tokens. Present on `llm` spans. |
| `tool_name` | string or `null` | Tool name. Present on `tool` spans. |
| `tool_call_id` | string or `null` | Tool call id. Present on `tool` spans. |

#### Event

Events are returned **newest first**.

| Field | Type | Description |
| --- | --- | --- |
| `id` | string | Event id, `e<index>` in chronological order |
| `type` | string | `message`, `updates`, `state`, `error`, or `result` |
| `node` | string | Node the event is attributed to. Empty when not node-scoped. |
| `offset_ms` | number | Offset from the run start, in milliseconds |
| `summary` | string | One-line summary, for example `tool_call get_weather`, `llm.generate · 955 tokens`, `error`, or `delta` |

#### Token usage

| Field | Type |
| --- | --- |
| `prompt_tokens` | integer |
| `completion_tokens` | integer |
| `reasoning_tokens` | integer |
| `total_tokens` | integer |

---

### Availability

The store is in-memory and not durable, and a restart clears it. It keeps at most 200 threads, 20 runs per thread, and 2000 records per run, dropping the oldest first. Invoke and stream both record runs; an invoke trace is coarser.

#### Errors and empty results

A thread with no runs, or an unknown `run_id`, is not an error: the endpoint returns 200 with `run: null` (and `run_count` and `run_ids` for any runs that do exist). A missing or invalid token returns 401, and a token without `graph:read` returns 403. In development the thread is read through the caller's reach first, so a thread the caller cannot see returns 404. In production the thread is not checked and the answer is always `enabled: false`.

---

### See also

- [REST API: Graph](/docs/reference/rest-api/graph)
- [10xgraph.json configuration](/docs/reference/api-cli/configuration)
