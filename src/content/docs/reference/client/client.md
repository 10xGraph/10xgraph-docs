---
title: "TenxGraphClient"
seoTitle: "TenxGraphClient reference (TypeScript)"
description: "Reference for TenxGraphClient in 10xgraph-client: install, TenxGraphConfig fields, methods, client authentication options and every error class it throws."
section: "Reference"
group: "TypeScript client"
order: 460
label: "TenxGraphClient"
updated: "2026-12-23"
---

`TenxGraphClient` is the main class of the `10xgraph-client` package. It wraps the 10xGraph REST and WebSocket endpoints in one typed object, so a TypeScript or JavaScript app can invoke, stream, manage threads, use memory and files, and run client-side tools without writing fetch code.

The package also exports tool, authentication and error types, plus request and response types for every endpoint. The class lives in `src/client.ts` of the client source.

This page also holds the full [client authentication](#auth) reference and the [error class](#errors) reference.

## On this page

- [Installation](#installation)
- [Import](#import)
- [Constructor](#constructor)
- [Method Overview](#method-overview)
- [Tool registration and execution](#tool-registration-and-execution)
- [Authentication](#authentication)
- [Client authentication options](#auth)
- [Error handling](#error-handling)
- [Error classes](#errors)
- [Request helpers](#request-helpers)
- [Summary](#summary)
- [Next steps](#next-steps)

## Installation

Install the package with npm or any compatible package manager. The class keeps its code name, `TenxGraphClient`.

```bash
npm install 10xgraph-client
```

## Import

Every class, function and type on this page is a named export of the package root.

```ts
import { TenxGraphClient } from '10xgraph-client';
```

## Constructor

The constructor takes one `TenxGraphConfig` object. Only `baseUrl` is required. Settings are fixed for the life of the instance, except the bearer token: `setAuthToken()` replaces it and `clearAuth()` drops `authToken` and `auth`.

```ts
new TenxGraphClient(config: TenxGraphConfig)
```

### `TenxGraphConfig`

| Field | Type | Required | Default | Description |
|---|---|---|---|---|
| `baseUrl` | `string` | Yes | none | Full base URL of your 10xGraph API server, e.g. `http://localhost:8000`. Trailing slashes are stripped. |
| `authToken` | `string \| null \| (() => string \| null \| undefined)` | No | `undefined` | Convenience shorthand for `Bearer` token auth. Equivalent to `auth: { type: 'bearer', token: '...' }`. If both `authToken` and `auth` are set, `auth` wins for HTTP and WebSocket requests. A function is called before every request, so a short-lived token can be refreshed. |
| `auth` | `TenxGraphAuth \| null` | No | `undefined` | Structured auth configuration. See [Client auth](#auth) and the Authentication section below. |
| `headers` | `HeadersInit` | No | `undefined` | Additional HTTP headers appended to every request. Use this for custom tracing headers or API gateway keys. |
| `credentials` | `RequestCredentials` | No | `undefined` | The `credentials` option forwarded to the underlying `fetch` call (e.g. `'include'` for cookie-based sessions). |
| `timeout` | `number` | No | `300000` | Per-request timeout in milliseconds (default 5 minutes). A falsy value such as `0` falls back to the default. Set a lower value in latency-sensitive UIs. |
| `debug` | `boolean` | No | `false` | Enable verbose `console.debug` / `console.info` logging of every request and response. Useful during development; disable in production. |
| `webSocketImpl` | `typeof WebSocket` | No | `undefined` | WebSocket implementation for `wsStream()` and `realtime()`. Browsers and Node 22 or later have a global `WebSocket` and need nothing here; on Node 20 pass the [`ws`](https://www.npmjs.com/package/ws) package. |

<aside class="callout callout-note" role="note"><p class="callout-title">Auth on WebSocket routes</p>

`wsStream()` and `realtime()` send only a bearer token, as the `10xgraph-bearer` WebSocket subprotocol (never in the URL). `auth` takes precedence over `authToken`, as for HTTP. If `auth` is `basic` or `header`, no bearer token is sent on the socket, so use a bearer token for these methods.

</aside>

### Create a client

This example builds a client with bearer auth and a shorter timeout. Run it in Node 20 or later, or a browser.

```ts
import { TenxGraphClient } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: { type: 'bearer', token: process.env.API_TOKEN! },
  timeout: 120_000, // 2 minutes
  debug: false,
});

console.log((await client.ping()).data); // server pong string
```

## Method Overview

`TenxGraphClient` groups its public methods into eight areas. The tables below list each method with its return type; the linked reference pages give the request and response shapes.

### Graph control

| Method | Returns | Description |
|---|---|---|
| `ping()` | `Promise<PingResponse>` | Health check. Returns `{ data, metadata }` where `data` is the server's pong string. |
| `me()` | `Promise<MeResponse>` | Who the caller is: `{ user_id, tenant, roles, permissions, reach }`, or `{ auth: 'off' }` when the server has auth off. See [Client authentication](/docs/reference/client/client#auth). |
| `graph()` | `Promise<GraphResponse>` | Fetch graph metadata including `id_type`, `id_generator`, and state schema information. |
| `graphStateSchema()` | `Promise<StateSchemaResponse>` | Fetch the schema of the graph's state type. |
| `stopGraph(threadId, config?)` | `Promise<StopGraphResponse>` | Interrupt a running graph execution for `threadId`. |
| `fixGraph(threadId, config?)` | `Promise<FixGraphResponse>` | Remove assistant messages whose tool calls have no result, and orphaned tool results, from a thread's state (useful after an interrupted run). |
| `graphTools()` | `Promise<GraphToolsResponse>` | List the tools every tool node exposes, grouped by node, each tagged `local`, `mcp`, or `remote`. |
| `observability(threadId, runId?)` | `Promise<ObservabilityResponse>` | Fetch the reconstructed trace (spans, events, token usage) for a thread's latest run, or a specific `runId`. |

See [Graph](/docs/reference/client/calls#graph-control) for full details on the graph-control methods.

### Invoke and stream

| Method | Returns | Description |
|---|---|---|
| `invoke(messages, options?)` | `Promise<InvokeResult>` | Send messages and receive the final result. Runs remote tool call loops automatically. See [Invoke](/docs/reference/client/calls). |
| `stream(messages, options?)` | `AsyncGenerator<StreamChunk>` | Send messages and receive a stream of chunks as they are produced. See [Stream](/docs/reference/client/calls#stream). |
| `wsStream(messages, options?)` | `AsyncGenerator<StreamChunk>` | Same options and chunks as `stream()`, but over one persistent WebSocket (`/v1/graph/ws`), which avoids a new HTTP request for each remote tool-call round. |

### Realtime audio

| Method | Returns | Description |
|---|---|---|
| `realtime(init, options?)` | `RealtimeSession` | Open a transport-only audio session over `/v1/graph/live`. Send PCM16 in, receive PCM16 out, with transcripts, tool calls, and auto reconnect/resume. See [Realtime](/docs/reference/client/calls#realtime). |

### Threads and state

| Method | Returns | Description |
|---|---|---|
| `threads(request?)` | `Promise<ThreadsResponse>` | List threads. `request` is `{ search?, offset?, limit?, filters? }`. |
| `threadDetails(threadId)` | `Promise<ThreadDetailsResponse>` | Fetch metadata for a single thread. |
| `threadState(threadId)` | `Promise<ThreadStateResponse>` | Fetch the full state snapshot for a thread. |
| `updateThreadState(threadId, config, state)` | `Promise<UpdateThreadStateResponse>` | Write a new state snapshot for a thread. |
| `clearThreadState(threadId)` | `Promise<ClearThreadStateResponse>` | Delete all checkpointed state for a thread. |
| `threadMessages(threadId, request?)` | `Promise<ThreadMessagesResponse>` | List messages in a thread with optional search and pagination. |
| `updateThreadMessageFeedback(threadId, messageId, feedback)` | `Promise<UpdateThreadMessageFeedbackResponse>` | Set `metadata.feedback` on a message. |
| `singleMessage(threadId, messageId)` | `Promise<ThreadMessageResponse>` | Fetch a single message by ID. |
| `deleteMessage(threadId, messageId, config?)` | `Promise<DeleteThreadMessageResponse>` | Delete a message by ID. |
| `deleteThread(threadId, config?)` | `Promise<DeleteThreadResponse>` | Delete a thread and all its state and messages. |

See [Threads](/docs/reference/client/data) for full details.

### Memory store

| Method | Returns | Description |
|---|---|---|
| `storeMemory(request)` | `Promise<StoreMemoryResponse>` | Store a new memory entry. |
| `searchMemory(request)` | `Promise<SearchMemoryResponse>` | Vector or keyword search over stored memories. |
| `getMemory(memoryId, options?)` | `Promise<GetMemoryResponse>` | Fetch a single memory by ID. |
| `updateMemory(memoryId, content, options?)` | `Promise<UpdateMemoryResponse>` | Update an existing memory. |
| `deleteMemory(memoryId, options?)` | `Promise<DeleteMemoryResponse>` | Delete a memory by ID. |
| `listMemories(options?)` | `Promise<ListMemoriesResponse>` | List stored memories with `limit` and `offset` paging (`has_more`, `next_offset`). |
| `forgetMemories(options?)` | `Promise<ForgetMemoriesResponse>` | Bulk-delete memories by type, category, or filter. |

See [Memory](/docs/reference/client/data#memory) for full details.

### Files and media

| Method | Returns | Description |
|---|---|---|
| `uploadFile(file)` | `Promise<FileUploadResponse>` | Upload an image, audio, or document file. Returns `file_id` and access URL. |
| `getFile(fileId)` | `Promise<Blob>` | Download a file by ID as a raw `Blob`. |
| `listFiles(params?)` | `Promise<ListFilesResponse>` | List the caller's files with `limit` and `offset`; 501 when the store cannot list. |
| `getFileInfo(fileId)` | `Promise<FileInfoResponse>` | Fetch metadata (MIME type, size, extracted text) for a stored file. |
| `deleteFile(fileId)` | `Promise<DeleteFileResponse>` | Delete a file. Needs the `files:delete` permission; the uploader, or a caller whose reach covers the file, may delete it, else 404. |
| `getFileAccessUrl(fileId)` | `Promise<FileAccessUrlResponse>` | Get the best access URL for a file (signed URL for cloud storage, or a direct API URL). |
| `getMultimodalConfig()` | `Promise<MultimodalConfigResponse>` | Fetch the server's multimodal configuration (storage backend, max size, etc.). |

See [Files](/docs/reference/client/data#files) for full details.

### Background tasks

| Method | Returns | Description |
|---|---|---|
| `runTask(name, { args?, kwargs? })` | `Promise<RunTaskResponse>` | Run an `http=True` task now. `data.task_id` is the id. |
| `scheduleTask(name, { args?, kwargs?, schedule })` | `Promise<ScheduleTaskResponse>` | Schedule a task. `schedule` is exactly one of `{ cron }`, `{ at }` or `{ every }` (seconds). `data.schedule_id` is the id. 501 without Redis. |
| `getTask(id)` | `Promise<GetTaskResponse>` | Read a task (`status`, `progress`, `result`, `error`) or a schedule. |
| `rescheduleTask(scheduleId, schedule)` | `Promise<RescheduleTaskResponse>` | Change a schedule's time; arguments stay. |
| `cancelTask(id)` | `Promise<CancelTaskResponse>` | Cancel a task, or delete a schedule. |

`status` is one of `queued`, `running`, `success`, `failure` or `cancelled`. A task you do not own or
that is not `http=True` answers 404 (`NotFoundError`); a reserved argument answers 422
(`ValidationError`). The client does not poll; call `getTask` until `status` is final.

```ts
const { data } = await client.runTask('web_add', { kwargs: { a: 1, b: 2 } });
const task = await client.getTask(data.task_id);

const { data: sched } = await client.scheduleTask('web_add', {
  kwargs: { a: 1, b: 2 },
  schedule: { every: 60 },
});
await client.rescheduleTask(sched.schedule_id, { cron: '0 * * * *' });
await client.cancelTask(sched.schedule_id);
```

See [Run background tasks with a worker](/docs/serve/jobs#worker) for defining tasks and running the worker.

### Remote tools

| Method | Returns | Description |
|---|---|---|
| `registerToolHandler(name, handler, options?)` | `void` | Register only the client-side handler for a tool whose schema is declared in the server config. `options` takes `validate` and `maxArgsBytes`, as in `registerTool()`. |
| `registerTool(registration)` | `void` | Register a handler with optional `node`, `description` and `parameters` metadata, which stay local. |

See [Remote tools](/docs/client/tools-and-approval) for the how-to guide.

## Tool registration and execution

The client owns a `ToolExecutor` that stores your remote tool handlers and runs them when the server returns a remote tool call. You normally use `registerToolHandler()` and never touch the executor; it is exported for custom setups.

### ToolExecutor

```ts
export class ToolExecutor {
  constructor(tools?: ToolDefinition[]);
  registerTool(registration: ToolRegistration): void;
  getToolsForNode(node: string): ToolDefinition[];
  all_tools(): Tool[];
  executeToolCalls(messages: Message[]): Promise<Message[]>;
}
```

`executeToolCalls` finds `remote_tool_call` blocks in the messages and runs each handler. It returns tool messages with status `completed`, or `failed` when the handler throws, the tool name is unknown, the arguments are refused or too large, or a call id repeats. `all_tools()` returns the registered tools in OpenAI function format, filling missing parameter schemas with `{ type: 'object', properties: {}, required: [] }`.

### ToolRegistration

`ToolRegistration` is the object passed to `registerTool()`. Only `name` and `handler` are required.

```ts
export interface ToolRegistration {
  node?: string;                      // optional node name
  name: string;                       // tool name
  description?: string;               // user-facing description
  parameters?: ToolParameter;         // JSON Schema for arguments
  handler: ToolHandler;               // async (args) => Promise<any>
  validate?: (args: any) => boolean | void | Promise<boolean | void>; // false or throw refuses the call
  maxArgsBytes?: number;              // default 1 MiB
}
```

### ToolDefinition

`ToolDefinition` is the stored form of a tool: a callable handler with metadata properties attached.

```ts
export interface ToolDefinition extends ToolHandler {
  name: string;
  description?: string;
  parameters?: ToolParameter;
  node?: string;
}

export interface ToolHandler {
  (args: any): Promise<any>;
}
```

## Authentication

The client supports bearer, basic and custom-header authentication through the `TenxGraphAuth` union. The package also exports the helpers `bearerAuth(token)`, `basicAuth(username, password)` and `headerAuth(name, value, prefix?)` that build these objects.

### TenxGraphAuth types

```ts
// Bearer token
export interface TenxGraphBearerAuth {
  type: 'bearer';
  token: string;
}

// HTTP Basic
export interface TenxGraphBasicAuth {
  type: 'basic';
  username: string;
  password: string;
}

// Custom header
export interface TenxGraphHeaderAuth {
  type: 'header';
  name: string;
  value: string;
  prefix?: string | null;  // sent as `${prefix} ${value}` when set
}

export type TenxGraphAuth = TenxGraphBearerAuth | TenxGraphBasicAuth | TenxGraphHeaderAuth;
```

### Pass auth in the config

Set `auth` in the client config. Bearer and basic set the `Authorization` header; header auth sets the header you name.

```ts
import { TenxGraphClient } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: {
    type: 'bearer',
    token: process.env.API_TOKEN!,
  },
});
```

Or use the shorthand for Bearer tokens:

```ts
import { TenxGraphClient } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  authToken: process.env.API_TOKEN!,
});
```

<a id="auth"></a>

## Client authentication options

`TenxGraphClient` authenticates with a bearer token, HTTP Basic credentials or a custom header, set through the `auth` field of `TenxGraphConfig`. The `authToken` field is a shorthand for bearer tokens. This section lists each option, the header it sends, how HTTP and WebSocket requests resolve credentials, and common failures.

Source: `src/request.ts` and `src/ws.ts`.

### Import

```ts
import {
  TenxGraphClient,
  TenxGraphAuth,
  TenxGraphBearerAuth,
  TenxGraphBasicAuth,
  TenxGraphHeaderAuth,
  bearerAuth,
  basicAuth,
  headerAuth,
} from '10xgraph-client';
```

---

### `TenxGraphAuth` union type

```ts
type TenxGraphAuth =
  | TenxGraphBearerAuth
  | TenxGraphBasicAuth
  | TenxGraphHeaderAuth;
```

Pass a value of this type to `TenxGraphConfig.auth`. If both `authToken` and `auth` are set, `auth` takes precedence on HTTP requests.

The package also exports three small factory functions that return these objects:

| Function | Returns |
|---|---|
| `bearerAuth(token)` | `{ type: 'bearer', token }` |
| `basicAuth(username, password)` | `{ type: 'basic', username, password }` |
| `headerAuth(name, value, prefix?)` | `{ type: 'header', name, value, prefix }` |

```ts
// Equivalent to auth: { type: 'bearer', token: ... }
const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: bearerAuth(process.env.API_TOKEN!),
});
```

---

### Bearer token auth

#### `TenxGraphBearerAuth`

```ts
interface TenxGraphBearerAuth {
  type: 'bearer';
  token: string;
}
```

Adds the header:

```
Authorization: Bearer <token>
```

This is the dominant auth method when the server is configured with `"auth": "jwt"` or a custom `BaseAuth` that reads the `Authorization: Bearer` header.

##### Example

```ts
const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: {
    type: 'bearer',
    token: process.env.API_TOKEN!,
  },
});
```

##### Shorthand

For bearer tokens you can also use the `authToken` convenience field:

```ts
const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  authToken: process.env.API_TOKEN,
});
```

Both examples produce the same `Authorization` header. Use `auth: { type: 'bearer', token }` when you want to keep all auth logic in one place.

---

### Basic auth

#### `TenxGraphBasicAuth`

```ts
interface TenxGraphBasicAuth {
  type: 'basic';
  username: string;
  password: string;
}
```

Adds the header:

```
Authorization: Basic <base64(username:password)>
```

The client encodes the credentials as UTF-8 base64, using `Buffer` when it exists and `btoa()` otherwise.

##### Example

```ts
const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: {
    type: 'basic',
    username: 'admin',
    password: process.env.ADMIN_PASSWORD!,
  },
});
```

<aside class="callout callout-warning" role="note"><p class="callout-title">Warning</p>

Basic auth sends credentials with every request. Always use HTTPS in production.

</aside>

---

### Custom header auth

#### `TenxGraphHeaderAuth`

```ts
interface TenxGraphHeaderAuth {
  type: 'header';
  name: string;     // Header name, e.g. 'X-API-Key'
  value: string;    // Header value
  prefix?: string | null;  // Optional prefix prepended to the value, e.g. 'ApiKey'
}
```

Sends a custom header with the specified name and value. If `prefix` is set, the header value is `<prefix> <value>`.

##### Example: API key header

```ts
const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: {
    type: 'header',
    name: 'X-API-Key',
    value: process.env.API_KEY!,
  },
});
// Sends: X-API-Key: <API_KEY>
```

##### Example: with prefix

```ts
const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: {
    type: 'header',
    name: 'Authorization',
    value: process.env.API_KEY!,
    prefix: 'ApiKey',
  },
});
// Sends: Authorization: ApiKey <API_KEY>
```

---

### No auth

When the server is configured with `"auth": null` (no auth / open endpoint), omit `auth` and `authToken` entirely:

```ts
const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  // No auth fields: appropriate for local development or
  // internal services behind a gateway
});
```

---

### Additional headers

All three auth strategies can be combined with `headers` for custom per-request headers such as tracing IDs or gateway credentials:

```ts
const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: { type: 'bearer', token: process.env.TOKEN! },
  headers: {
    'X-Request-Source': 'web-app',
    'X-Tenant-ID': 'tenant-abc',
  },
});
```

The `headers` map is merged with the auth header and any default headers on every request. Header names are compared case-insensitively. If a key in `headers` conflicts with a key set by `auth`, the `auth` value wins.

---

### Auth header precedence

For HTTP requests, `auth` always wins over `authToken`, and `authToken` never overwrites an `Authorization` header you set in `headers`. The table lists each combination.

| Config | Result |
|---|---|
| Only `authToken` | Sends `Authorization: Bearer <token>` |
| Only `auth` (bearer) | Sends `Authorization: Bearer <token>` |
| Both `authToken` and `auth` | `auth` wins; `authToken` is ignored |
| `headers['Authorization']` and `auth` | `auth` wins when it sets `Authorization` |
| `headers['Authorization']` and `authToken` only | The `headers` value is sent, `authToken` is ignored |
| `headers['Authorization']` and no auth fields | Custom header is sent |

<aside class="callout callout-note" role="note"><p class="callout-title">WebSocket routes use the same priority, bearer only</p>

`wsStream()` and `realtime()` resolve the token with `resolveBearerToken()` in `src/ws.ts`, which applies the same priority as HTTP: `auth` first, then `authToken`. If `auth` is set to `basic` or `header`, no bearer token is found and none is sent as a subprotocol.

Only bearer tokens reach a WebSocket in a browser, because browsers cannot attach headers to a WebSocket handshake. On Node, the resolved `Authorization` header (including Basic) is also passed. Use a bearer token if you need WebSocket streaming or realtime audio.

</aside>

---

### WebSocket authentication

Browsers cannot set request headers on a WebSocket, so the client sends the bearer token as a WebSocket subprotocol: the socket is opened with `['10xgraph-bearer', '<token>']` and the server reads the second entry. WebSocket bearer auth with this client needs a `10xgraph-api` with the same major.minor as the client, because the client no longer sends the old `agentflow-bearer` name. HTTP endpoints work with older servers. The token is never placed in the URL. On Node runtimes whose `WebSocket` constructor accepts an options argument, an `Authorization: Bearer ...` header is passed as well.

`wsStream()` and `realtime()` do this for you. The pieces are also exported, for building your own socket against the same server:

| Export | Signature | Description |
|---|---|---|
| `WS_BEARER_SUBPROTOCOL` | `'10xgraph-bearer'` | The subprotocol token the server recognises for bearer auth. |
| `resolveBearerToken` | `(context: { authToken?, auth? }) => string \| null` | Returns `auth.token` when `auth` is bearer, `null` when `auth` is another type, else `authToken`, else `null`. |
| `buildWsUrl` | `(context: { baseUrl }, path: string) => string` | Converts `http:` to `ws:` and `https:` to `wss:`, strips a trailing slash, and appends `path`. |
| `openWebSocket` | `(url: string, context: WsAuthContext) => WebSocket` | Opens the socket with the subprotocol pair, adding the `Authorization` header on Node. Throws `No WebSocket implementation available` when there is no global `WebSocket` and no `webSocketImpl`. |
| `WebSocketImpl` | `new (url, protocols?, options?) => WebSocket` | The constructor shape shared by the browser `WebSocket` and the Node `ws` package. This is the type of the `webSocketImpl` config field. |
| `WsAuthContext` | interface | The fields the helpers read: `baseUrl`, `authToken`, `auth`, `headers`, `credentials`, `debug`, `webSocketImpl`. |

```ts
import {
  buildWsUrl,
  openWebSocket,
  resolveBearerToken,
  WS_BEARER_SUBPROTOCOL,
} from '10xgraph-client';

const context = {
  baseUrl: 'https://api.10xgraph.com',
  authToken: process.env.API_TOKEN,
};

resolveBearerToken(context);                     // the token, or null
buildWsUrl(context, '/v1/graph/ws');             // 'wss://api.10xgraph.com/v1/graph/ws'

const socket = openWebSocket(buildWsUrl(context, '/v1/graph/ws'), context);
// equivalent to: new WebSocket(url, [WS_BEARER_SUBPROTOCOL, token])
```

If a reverse proxy in front of your API strips `Sec-WebSocket-Protocol`, the handshake arrives unauthenticated and is rejected. Configure the proxy to forward it.

---

### Matching client auth to server auth configuration

Use the following table to choose the right client-side auth type based on the `auth` field in `10xgraph.json`:

| Server `10xgraph.json` auth | Recommended client auth |
|---|---|
| `null` (no auth) | Omit `auth` entirely |
| `"jwt"` | `{ type: 'bearer', token: jwtToken }` |
| `{ "method": "custom", "path": "..." }` with API key check | `{ type: 'header', name: 'X-API-Key', value: apiKey }` |
| `{ "method": "custom", "path": "..." }` with bearer check | `{ type: 'bearer', token: apiToken }` |

See [Server auth](/docs/serve/security/auth) and the [API reference](/docs/reference/api-cli/configuration#auth) for how to generate JWT tokens and implement custom auth handlers.

---

### Obtaining a JWT token

When the server is configured with `"auth": "jwt"`, obtain a signed token with PyJWT on the server side and pass it to the client:

```python
# Python: generate a test token
# pip install PyJWT
import datetime
import os

import jwt

token = jwt.encode(
    {
        "sub": "user-123",
        "exp": datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=24),
    },
    os.environ["JWT_SECRET_KEY"],
    algorithm=os.environ.get("JWT_ALGORITHM", "HS256"),
)
print(token)
```

```ts
// TypeScript: use the token
const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: {
    type: 'bearer',
    token: process.env.API_TOKEN!, // the token printed by the script above,
  },
});
```

---

### Who am I: `me()`

`client.me()` calls `GET /v1/me` and returns the caller's identity, so a UI can hide actions the server would refuse.

```ts
import { TenxGraphClient, isAuthOff } from '10xgraph-client';

const { data } = await client.me();

if (isAuthOff(data)) {
  // Server runs with "auth": null. Show everything.
} else {
  console.log(data.user_id, data.roles, data.reach); // reach: 'own' | 'tenant' | 'all'
  const canInvoke = data.permissions.includes('*') || data.permissions.includes('graph:invoke');
}
```

`data` is a union:

| Type | Shape |
|---|---|
| `MeIdentity` | `{ user_id: string; tenant: Record<string, string>; roles: string[]; permissions: string[]; reach: 'own' \| 'tenant' \| 'all' }` |
| `MeAuthOff` | `{ auth: 'off' }` |

`permissions` is sorted and uses `resource:action` names (for example `graph:invoke`, `threads:read`). An identity with no permission list is unrestricted and reports `['*']`. A missing or invalid token gives a 401 `AuthenticationError`.

---

### Cookie credentials

For browser apps that rely on session cookies (e.g. an API gateway that sets a cookie), configure `credentials`:

```ts
const client = new TenxGraphClient({
  baseUrl: 'https://api.10xgraph.com',
  credentials: 'include',
  // No auth field: the cookie is sent automatically by the browser
});
```

`credentials` is forwarded directly to the `fetch` call. Valid values are `'omit'`, `'same-origin'`, and `'include'`.

---

### Common errors

| Error | Cause | Fix |
|---|---|---|
| `TenxGraphError` status `401` | Missing or invalid token. | Check the `auth` config and the server `JWT_SECRET_KEY` / custom auth handler. |
| `TenxGraphError` status `403` | Token is valid but lacks permission for the requested operation. | Check the roles and permissions in the server's `auth` config. Call `client.me()` to see what the token grants. |
| `TypeError: Failed to fetch` | CORS blocked due to missing credentials or wrong origin. | Set `credentials: 'include'` and verify CORS headers on the server. |
| WebSocket rejected while HTTP works | Non-bearer auth in a browser, or a proxy stripping `Sec-WebSocket-Protocol`. | Use a bearer token, and forward the subprotocol header through the proxy. |

---

### What you learned

- Use `auth: { type: 'bearer', token }` for JWT auth (the most common case).
- Use `auth: { type: 'header', name, value }` for API-key header auth.
- Use `auth: { type: 'basic', username, password }` for HTTP Basic auth.
- Omit `auth` entirely for open/no-auth servers.
- `credentials` controls cookie handling in browser environments.
- WebSocket routes authenticate with the `10xgraph-bearer` subprotocol, never a URL parameter, and resolve `auth` before `authToken`, the same as HTTP.

### Next step

See [Remote tools](/docs/client/tools-and-approval) to learn how to register client-side tools that the graph can invoke remotely.

## Error handling

Every method throws an `TenxGraphError` (or a specific subclass) when the server returns a non-2xx response. The error carries structured information for logging and recovery logic.

### TenxGraphError properties

| Property | Type | Description |
|---|---|---|
| `statusCode` | `number` | HTTP status code. |
| `errorCode` | `string` | Machine-readable code from the server body. |
| `requestId` | `string` | Server request id from the body or the `x-request-id` header, else `'unknown'`. |
| `timestamp` | `string` | ISO timestamp of the failure. |
| `details` | `ErrorDetail[]` | Field-level validation failures (empty if none). |
| `endpoint` | `string \| undefined` | Endpoint that failed. |
| `method` | `string \| undefined` | HTTP method used. |
| `context` | `Record<string, any> \| undefined` | Extra context from the server. |
| `recoverySuggestion` | `string \| undefined` | Human-readable hint for specific error types. |

### Helper methods

| Method | Returns | Description |
|---|---|---|
| `getUserMessage()` | `string` | Message with `recoverySuggestion` appended. Safe to show in a UI. |
| `toJSON()` | `Record<string, any>` | All fields plus `name` and `stack`, for structured logging. |

### Catch and retry errors

This example retries once on a transient storage error and logs any other client error. It assumes `client` from above.

```ts
import { TenxGraphError, Message, TransientStorageError } from '10xgraph-client';

const userMessage = Message.text_message('Hello', 'user');

try {
  await client.invoke([userMessage]);
} catch (err) {
  if (err instanceof TransientStorageError) {
    // Safe to retry: call invoke again, ideally after a short delay
    await client.invoke([userMessage]);
  } else if (err instanceof TenxGraphError) {
    console.error(err.getUserMessage());
    logger.error(err.toJSON());
  } else {
    throw err;
  }
}
```

For the complete error taxonomy and helper functions, see [Error classes](#errors).

<a id="errors"></a>

## Error classes

When the server returns a non-2xx response, `TenxGraphClient` throws a `TenxGraphError` or one of its subclasses. The class is chosen from the response's error code first, then from the HTTP status. Network failures and client timeouts throw `NetworkError` and `RequestTimeoutError`, subclasses with `statusCode` 0.

**Import:** `import { TenxGraphError } from '10xgraph-client';`

For the practical guide (retries, stream errors), see [Handle errors](/docs/client/invoke-and-stream#errors). For the codes the server can return, see [Error codes](/docs/reference/error-codes).

### How the client picks an error class

The client reads the JSON error body, then matches the error `code` by prefix, then falls back to the HTTP status. A `RECURSION_001` code returned with status 500 therefore arrives as `GraphRecursionError`, not `ServerError`.

| Order | Match | Class |
|---|---|---|
| 1 | Code starts with `RECURSION` or `GRAPH_RECURSION` | `GraphRecursionError` |
| 2 | Code starts with `GRAPH` | `GraphError` |
| 3 | Code starts with `NODE` | `NodeError` |
| 4 | Code starts with `STORAGE_TRANSIENT` or `TRANSIENT_STORAGE` | `TransientStorageError` |
| 5 | Code starts with `STORAGE_SCHEMA` or `SCHEMA_VERSION` | `SchemaVersionError` |
| 6 | Code starts with `STORAGE_SERIALIZATION` or `SERIALIZATION` | `SerializationError` |
| 7 | Code starts with `STORAGE` | `StorageError` |
| 8 | Code starts with `METRICS` | `MetricsError` |
| 9 | Code is `VALIDATION_ERROR` (or the older `AGENTFLOW_VALIDATION_ERROR`) | `ValidationError` |
| 10 | Status 400, 401, 403, 404, 409, 422 | `BadRequestError`, `AuthenticationError`, `PermissionError`, `NotFoundError`, `ConflictError`, `ValidationError` |
| 11 | Status 429 | `RateLimitError` |
| 12 | Status 500, 502, 503, 504 | `ServerError` |
| 13 | Any other status | `TenxGraphError` with code `UNKNOWN_ERROR` (unless the body gave one) |

If the body is not JSON or cannot be parsed, the same status mapping applies; `requestId` comes from the `x-request-id` header, else `'unknown'`.

<aside class="callout callout-note" role="note"><p class="callout-title">Subclass-only fields are not filled by the client</p>

`context`, `nodeName`, `recursionLimit`, `expectedVersion` and `actualVersion` exist on the classes, but the client's own response parsing never sets them. They are `undefined` on errors the client throws; they are set only if you construct these classes yourself.

</aside>

### TenxGraphError (base class)

`TenxGraphError` extends the built-in `Error`; every other class on this page extends it. Check it last in an `instanceof` chain, after the specific subclasses.

| Property | Type | Description |
|---|---|---|
| `message` | `string` | Server error message, or the fallback message. |
| `statusCode` | `number` | HTTP status code. |
| `errorCode` | `string` | Machine-readable code, e.g. `VALIDATION_ERROR`. |
| `requestId` | `string` | `metadata.request_id` from the response, or `'unknown'`. |
| `timestamp` | `string` | `metadata.timestamp`, or the client's ISO 8601 time when missing. |
| `details` | `ErrorDetail[]` | Field-level details from the server. Empty array by default. |
| `context` | `Record<string, any> \| undefined` | Extra context (see the note above). |
| `endpoint` | `string \| undefined` | API path. Set only for unmapped status codes, and only if passed in. |
| `method` | `string \| undefined` | HTTP method. Same condition as `endpoint`. |
| `recoverySuggestion` | `string \| undefined` | Hint on how to fix the error. Set by the graph, node, storage, metrics, schema and serialization classes. |

Two methods are available on every error:

| Method | Returns | Description |
|---|---|---|
| `getUserMessage()` | `string` | `message`, plus `"\n\nSuggestion: ..."` when `recoverySuggestion` is set. |
| `toJSON()` | `Record<string, any>` | `name`, `message`, `statusCode`, `errorCode`, `requestId`, `timestamp`, `details`, `context`, `endpoint`, `method`, `recoverySuggestion` and `stack`. |

`toJSON()` includes the stack trace, so log it on the server but do not send it to end users.

```ts title="log-error.ts"
import { TenxGraphClient, TenxGraphError, Message } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });

try {
  await client.invoke([Message.text_message('Hi')]);
} catch (err) {
  if (err instanceof TenxGraphError) {
    // Log structured details, show a safe message to the user.
    console.error(`Error ${err.statusCode} (${err.errorCode}): ${err.getUserMessage()}`);
    console.error(JSON.stringify(err.toJSON()));
  } else {
    throw err; // not a client error
  }
}
```

### HTTP status errors

These six classes map to one status each. They carry no recovery suggestion, so read `message` and `details`.

| Class | Status | Error code | Thrown when |
|---|---|---|---|
| `BadRequestError` | 400 | `BAD_REQUEST` | The server rejects the request as malformed. |
| `AuthenticationError` | 401 | `AUTHENTICATION_FAILED` | Credentials are missing, invalid or expired. |
| `PermissionError` | 403 | `PERMISSION_ERROR` | The caller is authenticated but not allowed to perform the action. |
| `NotFoundError` | 404 | `RESOURCE_NOT_FOUND` | The thread, message, memory or file does not exist or is outside the caller's reach (a thread gives `errorCode` `THREAD_NOT_FOUND`). |
| `ConflictError` | 409 | `CONFLICT` | The thread is still busy with another run after the server's 30 second wait, or a resume's `interrupt_id` does not match the open interrupt. The client never retries it. |
| `ValidationError` | 422 | `VALIDATION_ERROR` | The request body fails schema validation, is over a size limit (500 messages, 100 blocks per message, 1,000,000 characters of text), or a resume answer fails the interrupt's `response_schema`. The message names the size limit that was hit; `details` lists the failing fields (development only). |

```ts title="http-status-errors.ts"
import {
  TenxGraphClient,
  AuthenticationError,
  NotFoundError,
  ValidationError,
} from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });

try {
  await client.threadDetails('thread-123');
} catch (err) {
  if (err instanceof AuthenticationError) {
    window.location.href = '/login'; // token missing or expired
  } else if (err instanceof NotFoundError) {
    console.error('Thread not found.');
  } else if (err instanceof ValidationError) {
    // Each detail is { loc?, msg?, type? }.
    for (const detail of err.details) {
      console.error(`Field ${detail.loc?.join('.')}: ${detail.msg}`);
    }
  } else {
    throw err;
  }
}
```

#### Handle a busy thread

The server runs one graph run at a time on a thread. A second call on a busy thread waits up to 30 seconds and then fails with `ConflictError`. Retry later, or send `on_busy: 'cancel'` to stop the running run and take its place:

```ts title="busy-thread.ts"
import { ConflictError, Message } from '10xgraph-client';

try {
  await client.invoke([Message.text_message('Hi')], {
    config: { thread_id: 'order-42' },
  });
} catch (err) {
  if (err instanceof ConflictError) {
    // Busy thread, or interrupt_id did not match. Check err.message.
    await client.invoke([Message.text_message('Hi')], {
      config: { thread_id: 'order-42' },
      on_busy: 'cancel',
    });
  } else {
    throw err;
  }
}
```

The same class covers a resume whose `interrupt_id` does not match the open interrupt. Do not retry that one with `on_busy`: read the thread state and send the current id.

`errorCode` carries the server's code when the body has one (for example `EXPIRED_TOKEN`, `THREAD_NOT_FOUND`), else the class default above.

#### Rate limit and run cap (429)

The server answers 429 in two cases: the `rate_limit` sliding window is exhausted, or one user already has `runs.max_concurrent_per_user` graph runs in flight (default 10). Both arrive as `RateLimitError`.

- Rate limit: the body has `error.code` `RATE_LIMIT_EXCEEDED`, so `errorCode` is `RATE_LIMIT_EXCEEDED`, and the message ends with `Retry after <n>s.` The response also carries a `Retry-After` header (seconds).
- Run cap: the body is the standard envelope with `error.code` `HTTPException`, so `errorCode` is `HTTPException`. The message says too many runs are in progress for this user. There is no `Retry-After` header; wait for a run to finish.

`retryAfterSeconds` holds the `Retry-After` header (or the body's `retry_after_seconds`), and is `undefined` when the server sent neither. `responseHeaders` holds every response header.

```ts title="rate-limit.ts"
import { RateLimitError } from '10xgraph-client';

try {
  await client.invoke([Message.text_message('Hi')]);
} catch (err) {
  if (err instanceof RateLimitError) {
    // Wait err.retryAfterSeconds (when set), then retry.
  } else {
    throw err;
  }
}
```

#### Rate limiter backend down (503)

When the server's cache store is unreachable and `fail_open` is `false`, it answers 503 with `error.code` `RATE_LIMIT_UNAVAILABLE` and `Retry-After: 5`, not 429. The client throws a `ServerError` with `statusCode` 503. Retry after a short delay, as for 429.

#### ServerError

`ServerError` covers status 500, 502, 503 and 504 when the error code does not match a more specific class. Its `errorCode` is the server's code, or `INTERNAL_SERVER_ERROR` when absent, and `statusCode` is the actual status.

Treat 502, 503 and 504 as usually transient and retry them with backoff. Do not retry a 500 blindly: it is often a bug in a node or tool.

```ts title="server-error.ts"
import { TenxGraphClient, Message, ServerError } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });

try {
  await client.invoke([Message.text_message('Hi')]);
} catch (err) {
  if (err instanceof ServerError && [502, 503, 504].includes(err.statusCode)) {
    console.warn('Gateway or availability problem, retry later.');
  } else {
    throw err;
  }
}
```

### Graph and node errors

These classes mean the graph failed while running. Each has status 500 and its own recovery suggestion.

| Class | Error code | Extra property | Recovery suggestion |
|---|---|---|---|
| `GraphError` | `GRAPH_ERROR` | none | Check your graph configuration and ensure all nodes are properly connected. |
| `NodeError` | `NODE_ERROR` | `nodeName?: string` | Review the node implementation and ensure all required inputs are provided. |
| `GraphRecursionError` | `GRAPH_RECURSION_ERROR` | `recursionLimit?: number` | Consider increasing the recursion_limit parameter or check for infinite loops in your graph. |

`GraphRecursionError` means a run exceeded its step limit. `invoke` sends `recursion_limit` (default 25) with each request, so raise it in the options if the graph legitimately needs more steps.

```ts title="graph-errors.ts"
import { TenxGraphClient, GraphRecursionError, Message, NodeError } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });

try {
  await client.invoke([Message.text_message('Plan my trip')], { recursion_limit: 50 });
} catch (err) {
  if (err instanceof GraphRecursionError) {
    console.error('Run exceeded its step limit. Check the graph for loops.');
  } else if (err instanceof NodeError) {
    console.error('A node failed:', err.message);
  } else {
    throw err;
  }
}
```

### Storage errors

Storage errors mean the checkpointer or memory store failed. The two classes differ in whether a retry helps.

| Class | Status | Error code | Retry | Recovery suggestion |
|---|---|---|---|---|
| `StorageError` | 500 | `STORAGE_ERROR` | No | Check your storage configuration and ensure the storage backend is accessible. |
| `TransientStorageError` | 503 | `TRANSIENT_STORAGE_ERROR` | Yes, with backoff | This is a temporary issue. Please retry your request after a short delay. |

`TransientStorageError` is matched before `StorageError`: the server sends `STORAGE_TRANSIENT_000` (the older `TRANSIENT_STORAGE` prefix is also accepted).

```ts title="storage-errors.ts"
import { TenxGraphClient, StorageError, TransientStorageError } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });

async function loadState(threadId: string) {
  try {
    return await client.threadState(threadId);
  } catch (err) {
    if (err instanceof TransientStorageError) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return client.threadState(threadId); // one retry after a short delay
    }
    if (err instanceof StorageError) {
      console.error('Storage backend is unavailable:', err.message);
    }
    throw err;
  }
}
```

### Serialization, schema and metrics errors

These three classes cover data format, version and telemetry failures.

| Class | Status | Error code | Thrown when | Recovery suggestion |
|---|---|---|---|---|
| `SerializationError` | 500 | `SERIALIZATION_ERROR` | A payload cannot be serialized or deserialized. | Ensure your data format is compatible with the API schema. |
| `SchemaVersionError` | 422 | `SCHEMA_VERSION_ERROR` | Client and server schema versions disagree. Has `expectedVersion?` and `actualVersion?` (`string`). | Update your client to match the server schema version or contact support. |
| `MetricsError` | 500 | `METRICS_ERROR` | Metrics collection or reporting failed. | Check your metrics configuration. This error typically doesn't affect core functionality. |

`SchemaVersionError` shares status 422 with `ValidationError`; the code prefix is what separates them. A `MetricsError` may mean the operation itself worked, so log it and decide per call whether to treat it as fatal.

```ts title="schema-errors.ts"
import { TenxGraphClient, MetricsError, SchemaVersionError } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });

try {
  await client.updateThreadState('thread-1', {}, { context: [] });
} catch (err) {
  if (err instanceof SchemaVersionError) {
    console.error('Client and server schemas differ. Update the client.');
  } else if (err instanceof MetricsError) {
    console.warn('Metrics failed; the request may have succeeded.');
  } else {
    throw err;
  }
}
```

### A complete recovery strategy

Check specific subclasses first and the base class last. This handler routes each failure to the right response: log in again, show field errors, retry once, or surface a safe message.

```ts title="handle-errors.ts"
import {
  TenxGraphClient,
  TenxGraphError,
  AuthenticationError,
  GraphRecursionError,
  Message,
  TransientStorageError,
  ValidationError,
} from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function ask(text: string, attempt = 0): Promise<unknown> {
  try {
    return await client.invoke([Message.text_message(text)]);
  } catch (err) {
    if (err instanceof AuthenticationError) {
      window.location.href = '/login';
    } else if (err instanceof ValidationError) {
      console.error('Invalid request:', err.details);
    } else if (err instanceof TransientStorageError && attempt < 3) {
      await sleep(1000 * 2 ** attempt); // exponential backoff
      return ask(text, attempt + 1);
    } else if (err instanceof GraphRecursionError) {
      console.error('Step limit exceeded. Raise recursion_limit or fix the loop.');
    } else if (err instanceof TenxGraphError) {
      console.error(err.getUserMessage());
    } else {
      throw err; // not a client error
    }
  }
}

await ask('Hello');
```

### Build errors in your own proxy

`parseErrorResponse` and `createErrorFromResponse` are exported for code that calls the API itself, for example a server route that proxies requests. Use them to get the same error classes the client produces.

| Function | Parameters | Returns |
|---|---|---|
| `parseErrorResponse` | `response: Response` | `Promise<ApiErrorResponse \| null>`. `null` if the content type is not JSON or parsing fails. |
| `createErrorFromResponse` | `response: Response`, `fallbackMessage?: string`, `endpoint?: string`, `method?: string` | `Promise<TenxGraphError>`, the most specific subclass. |

```ts title="app/api/invoke/route.ts"
import { createErrorFromResponse } from '10xgraph-client';

export async function POST(req: Request) {
  const upstream = await fetch('http://localhost:8000/v1/graph/invoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: await req.text(),
  });

  if (!upstream.ok) {
    const error = await createErrorFromResponse(
      upstream,
      'Invoke failed',
      '/v1/graph/invoke',
      'POST'
    );
    // Return a safe subset. toJSON() includes the stack trace.
    return Response.json(
      { code: error.errorCode, message: error.message, requestId: error.requestId },
      { status: error.statusCode }
    );
  }

  return Response.json(await upstream.json());
}
```

### Response shapes

These exported types describe the error body the server sends and the field-level detail entries.

```ts
interface ErrorDetail {
  loc?: string[]; // field path, e.g. ['body', 'messages']
  msg?: string;   // human-readable message
  type?: string;  // failure type, e.g. 'value_error'
}

interface ApiErrorResponse {
  metadata: { message: string; request_id: string; timestamp: string };
  error: { code: string; message: string; details: ErrorDetail[] };
}
```

### Related pages

- [Handle errors](/docs/client/invoke-and-stream#errors): retries, error blocks and error chunks in streams.
- [Create a client](/docs/client#create-the-client): configuration, auth and timeout.
- [Error codes](/docs/reference/error-codes): the codes the server returns.

## Request helpers

The package exports `RequestContext`, `parseErrorResponse` and `createErrorFromResponse` for code that calls the API with `fetch` directly, for example a proxy server. `parseErrorResponse` returns the JSON error body or `null`; `createErrorFromResponse` turns a failed response into a typed `TenxGraphError`.

```ts
export interface RequestContext {
  baseUrl: string;
  authToken?: string | null;
  auth?: TenxGraphAuth | null;
  headers?: HeadersInit;
  credentials?: RequestCredentials;
  timeout: number;
  debug: boolean;
  webSocketImpl?: WebSocketImpl;
}

export async function parseErrorResponse(response: Response): Promise<ApiErrorResponse | null>;
export async function createErrorFromResponse(
  response: Response,
  fallbackMessage?: string,
  endpoint?: string,
  method?: string
): Promise<TenxGraphError>;
```

Use `createErrorFromResponse()` to build typed errors from a failed `fetch` response:

```ts
import { createErrorFromResponse } from '10xgraph-client';

const base = 'http://localhost:8000';
const init: RequestInit = {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ messages: [] }),
};

const response = await fetch(`${base}/v1/graph/invoke`, init);
if (!response.ok) {
  throw await createErrorFromResponse(response, 'Invoke failed', '/v1/graph/invoke', 'POST');
}
```

## Summary

The `TenxGraphClient` class wraps the 10xGraph REST API and WebSocket endpoints in a single, strongly typed interface. The package also exports `ToolExecutor` and related types for client-side tool execution, `TenxGraphAuth` types for three authentication methods, request/response structures for every endpoint, and error classes with recovery suggestions.

## Next steps

Start with [Create a client](/docs/client#create-the-client) to set up and configure the client. Then:

- [Invoke](/docs/reference/client/calls) for the `invoke()` method.
- [Stream](/docs/reference/client/calls#stream) for streaming chunks.
- [Threads](/docs/reference/client/data) for thread and state management.
- [Graph utilities](/docs/client/tools-and-approval#human-in-the-loop) for `stopGraph()`, `fixGraph()` and observability.
- [Error classes](#errors) for the full error taxonomy.
