---
title: "TypeScript client"
description: "10xgraph-client, the typed TypeScript SDK for 10xGraph: transports, creating and configuring the client, auth options, and keeping secrets out of the browser."
section: "Client"
order: 10
updated: "2026-12-23"
faq:
  - question: "What are the transport options?"
    answer: "invoke() for the final result, stream() for chunks over HTTP, wsStream() for the same chunks over one WebSocket that also carries client-side tool rounds, and realtime() for voice with a live agent."
  - question: "Do I need a WebSocket library in Node?"
    answer: "Node 22 and later have a global WebSocket. On Node 20, install the `ws` package and pass it as `webSocketImpl` in the client config."
  - question: "Can the client run tools locally?"
    answer: "Yes. Register handlers for remote tools declared in the server's 10xgraph.json and the client executes them without the server owning the implementation."
  - question: "How do I rotate the API token?"
    answer: "Call `client.setAuthToken(newToken)`, or pass a function as `authToken` so every request reads the current token. Nothing needs a rebuild."
  - question: "Can I use the same client instance across my app?"
    answer: "Yes. Create the client once at module level and import it wherever needed."
  - question: "Can I put the API token in a NEXT_PUBLIC variable?"
    answer: "No. NEXT_PUBLIC variables are written into the JavaScript bundle at build time, so every visitor can read them and they cannot hold a per-user value. Keep a shared token on a server, or issue each user a short-lived token at runtime after they log in."
  - question: "How does a browser authenticate a WebSocket?"
    answer: "Browsers cannot set headers on a WebSocket. The client sends the bearer token as the second entry of the Sec-WebSocket-Protocol list, after the 10xgraph-bearer sentinel. The token never goes in the URL."
  - question: "Does the client retry a 429 for me?"
    answer: "No. It throws RateLimitError; wait retryAfterSeconds (when the server sent one) before you retry."
---

`10xgraph-client` is the typed TypeScript client for a running 10xGraph API server, for browser and Node.js apps. It covers invoke, streaming over HTTP and WebSocket, realtime audio, threads, memory, files, background tasks and client-side tools.

This page gives the overview, then shows how to [create and configure the client](#create-the-client) and how to [secure your frontend](#secure-your-frontend). Start here before any other client page.

The server checks identity, thread ownership and rate limits on every request, so the part left to your frontend is to carry credentials without leaking them. Read [Secure your frontend](#secure-your-frontend) before you ship, and see [Production readiness](/docs/serve/platform) for what the server enforces.

## What you need

Install Node 20 or later and the package:

```bash
npm install 10xgraph-client
```

On Node 20, `wsStream()` and `realtime()` also need the `ws` package; see [WebSocket support on Node 20](#websocket-support-on-node-20).

## Transport modes

| Method | Transport | Returns | Use it for |
|---|---|---|---|
| `invoke()` | HTTP POST | The final result | Background calls, simple chat |
| `stream()` | HTTP, NDJSON body | Chunks as they arrive | Chat UIs that show tokens |
| `wsStream()` | WebSocket | The same chunks as `stream()` | Graphs that call client-side tools often |
| `realtime()` | WebSocket, binary audio | A `RealtimeSession` | Voice conversations with a live agent |

With a `thread_id`, the server loads the thread's history, so you send only the new message.

## Core concepts

**Threads**: Omit `thread_id` to start a thread. The server picks the id and returns it in `result.thread_id` (or on each stream chunk). Pass it back to maintain a conversation across multiple API calls. The checkpointer on the server persists the full agent state, so each new request picks up where the last one stopped.

**Remote tools**: Tool schemas live on the server (in `10xgraph.json`), but implementation runs in your client. This lets you call browser APIs (clipboard, geolocation), keep secrets local, or run integrations the server cannot access.

## Pages in this section

### Basics

- [Create and configure a client](#create-the-client) (on this page): Set auth tokens, timeout, proxy headers, and environment-specific URLs
- [Secure your frontend](#secure-your-frontend) (on this page): Proxy or short-lived tokens, WebSocket auth, remote tool trust, and 401, 403, 409, 429
- [Invoke and get results](/docs/client/invoke-and-stream): Call the agent and await the final response
- [Stream responses](/docs/client/invoke-and-stream#stream): Consume token-by-token or message-by-message as they arrive
- [Manage threads](/docs/client/threads-and-memory): List threads, fetch history, update state, delete old conversations

### Features

- [Run client-side tools](/docs/client/tools-and-approval): Register handlers; the client runs them during invoke and stream
- [Send files and media](/docs/client/media): Upload images, audio, documents; send them in messages
- [Use the memory API](/docs/client/threads-and-memory#memory): Store and search long-term memory (semantic, metadata, facts)
- [Graph utilities](/docs/client/tools-and-approval#human-in-the-loop): Inspect the graph, stop and repair runs, answer pauses, read run traces
- [Realtime audio](/docs/client/media#realtime-audio): Voice-to-voice audio over the `/v1/graph/live` WebSocket bridge
- [Handle errors](/docs/client/invoke-and-stream#errors): Catch and retry transient failures, parse error details

### Frameworks

- [Next.js and React](/docs/client/frameworks): Route handler proxy (keep tokens server-side), streaming React components, abort patterns


## Create the client

This section installs `10xgraph-client` and sets its server URL, credentials, timeout and WebSocket support. The client runs in Node.js and browsers.

### Prerequisites

- Node.js 20 or newer, or a browser.
- A 10xGraph API server running locally (`10xgraph dev`) or deployed to a remote host.
- Access to API credentials if the server requires authentication (bearer token, basic auth, or custom API key).

### Install the package

```bash
npm install 10xgraph-client
```

### Create your first client instance

A minimal client needs only the API server URL:

```ts
import { TenxGraphClient } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
});

// Verify the server is reachable
const response = await client.ping();
console.log(response.data); // 'pong'
```

The `baseUrl` is the root of your server, without a path. The client adds the routes and strips a trailing slash.

### Authentication strategies

If your server requires authentication, configure one of three strategies in the client. Each strategy sets a different HTTP header or encoding. Choose the one your server expects.

#### Bearer token (JWT)

The most common strategy for REST APIs. The client sends `Authorization: Bearer <token>` on every request.

```ts
import { TenxGraphClient, bearerAuth } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: bearerAuth(process.env.API_TOKEN!),
});
```

You can also pass the object literal directly if you prefer not to import the helper:

```ts
const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: { type: 'bearer', token: process.env.API_TOKEN! },
});
```

#### HTTP Basic authentication

Encodes a username and password as `Authorization: Basic <base64>`. Use it when a gateway in front of the server, or your custom `BaseAuth`, expects Basic credentials. The built-in `jwt` method expects a bearer token.

```ts
import { TenxGraphClient, basicAuth } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: basicAuth('admin', process.env.ADMIN_PASSWORD!),
});
```

The equivalent object literal:

```ts
auth: { type: 'basic', username: 'admin', password: '...' }
```

#### Custom header

When the server uses a non-standard header or a proprietary scheme, send a custom header with an optional prefix.

```ts
import { TenxGraphClient, headerAuth } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  // Sends: X-API-Key: my-secret-key
  auth: headerAuth('X-API-Key', process.env.API_KEY!),
});
```

To add a prefix (for schemes like `ApiKey` or `Bearer`), pass it as the third argument:

```ts
// Sends: Authorization: ApiKey my-secret-key
auth: headerAuth('Authorization', process.env.API_KEY!, 'ApiKey')
```

`auth` is applied after the extra `headers` you pass, so it replaces a header of the same name. `authToken` never replaces an `Authorization` header you set in `headers`. All combinations: [Auth header precedence](/docs/reference/client/client#auth).

### Tuning timeout and debugging

By default, requests wait up to 5 minutes (300,000 milliseconds) for a response. For interactive UIs, lower the timeout to fail fast and provide better feedback:

```ts
const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: bearerAuth(process.env.API_TOKEN!),
  timeout: 60_000,    // 1 minute
  debug: true,        // Log requests during development
});
```

With `debug: true` the client logs request payloads, including message text, and responses to the console. Keep it off in production. The default is `false`.

### Verify the connection and server state

Before sending agent requests, fetch metadata about the graph to confirm the server loaded your graph correctly:

```ts
const info = await client.graph();
console.log('Nodes:', info.data.nodes.map(n => n.name));
console.log('Checkpointer:', info.data.info.checkpointer_type);
console.log('ID generator:', info.data.info.id_type);
```

A successful call confirms that:

- The server is running and reachable.
- 10xgraph.json was found and parsed without errors.
- The graph compiled and is ready to invoke.

### Complete configuration reference

Every config field with its type and default is in [TenxGraphConfig](/docs/reference/client/client#tenxgraphconfig).

### WebSocket support on Node 20

`wsStream()` and `realtime()` use WebSocket. Browsers and Node 22 or later have a global `WebSocket`. On Node 20, install the `ws` package and pass it to the client:

```bash
npm install ws
```

```ts
import WebSocket from 'ws';
import { TenxGraphClient, bearerAuth } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: bearerAuth(process.env.API_TOKEN!),
  webSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket,
});

// Now wsStream() and realtime() work
```

Other methods like `invoke()`, `stream()`, and thread/memory operations use `fetch` and work without `ws` on any Node version.

### Change the token at runtime

`authToken` takes a string or a function. A function is called before every request and on every realtime reconnect, so a short-lived token can be refreshed without a new client:

```ts
const client = new TenxGraphClient({
  baseUrl: 'https://agents.example.com',
  authToken: () => session.accessToken, // read before every request
});

client.setAuthToken(newToken); // replace the token
client.clearAuth();            // drop authToken and auth, for example on sign-out
```

`setAuthToken()` does not change a stream or socket that is already open. Where a browser app may keep tokens, and why never in a `NEXT_PUBLIC_` variable: [Secure your frontend](#secure-your-frontend).

### Sharing the client across your application

Create the client once at module level and import it wherever you need it. In browser code, do not pass a server secret here (see [Secure your frontend](#secure-your-frontend)):

```ts
// lib/agent-client.ts
import { TenxGraphClient, bearerAuth } from '10xgraph-client';

export const agentClient = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: bearerAuth(process.env.API_TOKEN!),
  timeout: 60_000,
});
```

### Troubleshooting connection issues

| Symptom | Likely cause | Solution |
|---|---|---|
| `NetworkError` (`statusCode` 0) | Server is not running, the address is wrong, or the browser blocked the request (CORS). | Start the server with `10xgraph dev` and verify the `baseUrl` is correct. |
| `AuthenticationError` (401) | Authentication failed (missing, invalid, or expired token). | Check the token passed to `auth` or `authToken`. Verify it matches the server's secret (`JWT_SECRET_KEY` in `.env`). |
| CORS error in a browser | The server's CORS policy blocks your origin. | On the server, set `ORIGINS` to include your app's origin. |
| `No WebSocket implementation available` | `wsStream()` or `realtime()` called on Node 20 without `webSocketImpl`. | Install `ws` and pass it to the client as shown above. |

### What's next

Now that you have a working client, you can:

- [Invoke agents](/docs/client/invoke-and-stream) and send your first message.
- [Stream responses](/docs/client/invoke-and-stream#stream) for real-time output.
- [Manage threads](/docs/client/threads-and-memory) to keep conversation history.
- [Use the memory API](/docs/client/threads-and-memory#memory) to store and retrieve facts about users.


## Secure your frontend

A browser is an untrusted place. Anything you ship to it, including environment variables, can be read by the person using it. The server side of 10xGraph is built around that: the server checks every request against the caller's identity, and the client's job is to carry that identity safely. This section covers how to do that.

### What the server already enforces

You do not need to rebuild these in your frontend. With `auth` configured and `MODE=production`, `10xgraph-api` does the following (details in the [security model](/docs/serve/security#security-model)):

- Rejects requests without valid credentials with `401`.
- Lets a user reach only their own threads. A foreign `invoke` or `stream` is refused with `404` before it reaches the graph, and an id the server did not create is refused too (`runs.thread_ids` defaults to `server`).
- Applies the `rate_limit` window and a per-user cap on runs in flight with `429`.
- Accepts a client message only with the `user` role, and a `tool` message only as the answer to a pending client tool call.

The frontend must still get the credential to the server without leaking it.

### Rule 1: no server secret in the browser

A shared API key or service token gives anyone who copies it the same access as your whole app. It must never reach browser code. You have two safe patterns.

#### Option A: a server-side proxy (recommended)

Your browser calls a route on your own backend. That route checks the user's session, adds the token from a server-only variable, and forwards the call to 10xGraph. The browser never learns the token or the 10xGraph URL. The [Next.js and React guide](/docs/client/frameworks) shows the full pattern with a route handler that streams the response back.

#### Option B: short-lived tokens issued per user

If the browser must call the 10xGraph server directly, for example to open a WebSocket, issue each user their own short-lived token from your login endpoint. With `"auth": "jwt"` the token carries a `user_id` claim, and the server derives ownership from it. Fetch the token at runtime after the user signs in, hold it in memory, and refresh it before it expires. Pass a function as `authToken`, or call `setAuthToken()`, to refresh it ([Change the token at runtime](#change-the-token-at-runtime)). To cut a token off before it expires, configure `token_revocation` (see [auth](/docs/serve/security/auth)).

Never put a token in a `NEXT_PUBLIC_` variable. Those values are compiled into the bundle at build time, so every visitor gets the same one and anyone can read it.

Also set `ORIGINS` on the server to your exact frontend origins. With `MODE=production`, the server refuses to start when `ORIGINS` is `*`.

### Rule 2: WebSocket authentication

A browser cannot set an `Authorization` header on a WebSocket. `wsStream()` therefore opens the socket with the subprotocol list `['10xgraph-bearer', '<token>']`. The server reads the token from the entry after the sentinel and echoes the sentinel back, which the browser requires to finish the handshake. The token is never placed in the URL, so it stays out of access logs.

- Use a `10xgraph-api` with the same major.minor as the client.
- On Node the client also sets an `Authorization` header.
- With `auth` set to `basic` or `header`, nothing is sent on the socket; use a bearer token for `wsStream()` and `realtime()`.
- The server re-checks revocation before every WebSocket run when `token_revocation` is configured.

If the handshake fails, see [client troubleshooting](/docs/troubleshooting#client).

### Rule 3: remote tools run in the browser, so their results are input

[Client-side tools](/docs/client/tools-and-approval) keep the schema on the server and the implementation in the browser. That is useful, and it also means the result comes from a place the user controls. The server treats it that way: a `tool` message is accepted only as the answer to a remote tool call the graph has pending. A client cannot inject a tool result on its own, and it cannot send `assistant` or `system` messages.

Still treat the result as untrusted data in your graph. Validate it before it drives a payment or a write, the same way you would validate a form field. To refuse bad arguments in the browser too, register the tool with `registerTool({ name, handler, validate })`; see [Remote tools](/docs/client/tools-and-approval).

### Handling error responses

Each status maps to a class from `10xgraph-client`. Full table: [Handle errors](/docs/client/invoke-and-stream#errors).

| Status | Class | What it means for your UI |
|---|---|---|
| `401` | `AuthenticationError` | Token missing, invalid, expired or revoked. Refresh the token once, then send the user to sign in. |
| `403` | `PermissionError` | The caller's role lacks the permission. Do not retry. |
| `404` | `NotFoundError` | The `thread_id` does not exist or belongs to another user. For a new conversation, omit `thread_id` and use the id the server returns. |
| `409` | `ConflictError` | The thread is busy with another run, or a resume's `interrupt_id` does not match. Wait and retry, or send `on_busy: 'cancel'` to stop the running turn first. The default `on_busy: 'wait'` holds the request up to 30 seconds before it answers `409`. |
| `429` | `RateLimitError` | The rate limit window is used up, or the user has too many runs in flight. |

For `429`, wait `err.retryAfterSeconds` when it is set (the run cap sends none), then retry with a delay that grows each attempt, and stop after a few tries. Example: [Rate limits (429)](/docs/client/invoke-and-stream#errors).

```ts
import { RateLimitError } from '10xgraph-client';

try {
  await client.invoke(messages, { config: { thread_id } });
} catch (err) {
  if (err instanceof RateLimitError) {
    // wait, then retry with backoff; do not loop immediately
  } else {
    throw err;
  }
}
```

### Checklist

- No token in any `NEXT_PUBLIC_` variable or committed file.
- Browser calls go through your proxy, or use a short-lived per-user token fetched at runtime.
- `ORIGINS` lists your real frontend origins.
- Client and server share the same major.minor version.
- Your UI handles `401`, `403`, `404`, `409` and `429` as above.
- You ran the [pre-production smoke tests](/docs/testing/before-production).

### Next steps

- [Production readiness](/docs/serve/platform): what you get when you serve with `10xgraph-api`.
- [Production checklist](/docs/serve/deploy/production-checklist): server-side settings to confirm before launch.
- [What 10xGraph does not protect](/docs/serve/security#security-model): including running with `auth: null`.
