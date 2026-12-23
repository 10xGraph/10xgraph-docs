---
title: "Invoke and stream"
seoTitle: "Invoke and stream with the TS client"
description: "Call a 10xGraph agent from TypeScript: invoke() for one result, stream() and wsStream() for chunks, threads, granularity, and which errors to catch or retry."
section: "Client"
group: "Basics"
order: 20
label: "Invoke and stream"
updated: "2026-12-23"
faq:
  - question: "How do I keep conversation history between calls?"
    answer: "Omit thread_id on the first call and read the id the server picked from result.thread_id. Pass that thread_id in the config object on later calls. The same thread_id replays messages in order and maintains state, so the agent has context from earlier turns."
  - question: "What's the difference between response_granularity values?"
    answer: "'low' returns only messages (fastest, production); 'partial' adds context and summary; 'full' adds the graph state (debugging). Use 'low' unless you need the extra data."
  - question: "How do I see what the agent is doing step by step?"
    answer: "Pass an onPartialResult callback to invoke(). It fires after each iteration, telling you if tool calls were made and when the run completes."
---

`client.invoke()` sends messages to your agent and waits for the final result, running client-side tool rounds for you. The call runs under the caller's identity, so a thread belongs to the user whose token sent it.

This page covers the three ways to run the agent from the client: `invoke()` when you want the final result, [`stream()` and `wsStream()`](#stream) when your UI shows output as it arrives, and [how to catch and retry errors](#errors) for both.

## On this page

- [Build and send a message](#build-and-send-a-message), [extract the text](#extract-the-response-text) and [keep history with threads](#keep-conversation-history-with-threads)
- [Control response size](#control-response-size-with-granularity) and [monitor progress](#monitor-progress-with-partial-results)
- [Handle errors on invoke](#handle-errors-gracefully) and a [complete example](#complete-working-example)
- [Stream responses](#stream) over HTTP or WebSocket
- [Handle errors](#errors): error classes, retries, rate limits

## Prerequisites

You need a configured `TenxGraphClient` instance and a 10xGraph API server with a compiled graph running. Set up both in [Create a client](/docs/client#create-the-client) first.

## Build and send a message

Messages are the fundamental unit of communication with the agent. Create a message using `Message.text_message()`, then pass it to `client.invoke()` in an array:

```ts
import { Message, TenxGraphClient } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: { type: 'bearer', token: 'your-token' },
});

const response = await client.invoke([
  Message.text_message('What is the capital of France?'),
]);
```

The call blocks until the agent completes, including all tool calls. The return value is an `InvokeResult` containing the final `messages` array, `thread_id`, `run_id`, `meta` (thread info), `all_messages` (every message across tool iterations), `iterations`, and optionally `state`, `context` and `summary` depending on `response_granularity`.

The server accepts only `user` messages from a client; a `system` or `assistant` message answers 422. Set the system prompt in the agent on the server.

## Extract the response text

The reply is the last message of `result.messages`. `text()` joins its text blocks:

```ts
console.log(response.messages.at(-1)?.text());
```

For images, audio or documents in a reply, read each block's `type` in `content`.

## Keep conversation history with threads

By default, each `invoke()` call without a `thread_id` starts a new thread. To keep conversation history, send the id of that thread back in the `config` object on later calls.

Do not invent the id. Omit `thread_id` on the first call. The server starts a thread and returns its id in `result.thread_id`:

```ts
// First turn: no thread_id, so the server starts a new thread
const first = await client.invoke([Message.text_message('Tell me about Paris.')]);
console.log(first.messages.at(-1)?.text());
const threadId = first.thread_id;

// Second turn: the agent sees the first message and response automatically
const second = await client.invoke(
  [Message.text_message('And its history?')],
  { config: { thread_id: threadId } }
);
```

The result includes `result.thread_id` (the ID used), `result.run_id` and `result.meta.is_new_thread` (true when the server just started the thread).

<aside class="callout callout-warning" role="note"><p class="callout-title">Unknown thread ids get 404</p>
<p>By default the server only accepts the id of a thread that already exists. An id you made up answers <code>404</code>, the same as another user's thread. Store the id the server returns and reuse it. Operators can change this with <a href="/docs/reference/api-cli/configuration#thread_ids"><code>runs.thread_ids</code></a>.</p></aside>

## Control response size with granularity

`response_granularity` sets how much comes back: `'low'` returns messages only, `'partial'` adds `context` and `summary`, and `'full'` adds `state`. `invoke()` defaults to `'full'`; pass `'low'` when your UI shows only messages:

```ts
const response = await client.invoke([Message.text_message('Summarize this document.')], {
  response_granularity: 'low',
});
```

## Monitor progress with partial results

When the agent makes multiple tool calls, you can see each step with the `onPartialResult` callback. It fires after every iteration:

```ts
const response = await client.invoke(
  [Message.text_message('Research the latest breakthroughs in quantum computing.')],
  {
    onPartialResult(partial) {
      console.log(`Iteration ${partial.iteration}:`);
      console.log(`  Tool calls: ${partial.has_tool_calls}`);
      if (partial.is_final) {
        console.log('  Agent finished.');
      }
    },
  }
);
console.log(`Completed in ${response.iterations} steps.`);
```

The `InvokePartialResult` gives you iteration count, whether tool calls were made, and whether the run is complete.

## Handle errors gracefully

Failures are thrown as `TenxGraphError` subclasses, including timeouts and network errors:

```ts
import { AuthenticationError, NotFoundError, TenxGraphError } from '10xgraph-client';

try {
  const response = await client.invoke([Message.text_message('Hello')], {
    config: threadId ? { thread_id: threadId } : undefined,
  });
} catch (err) {
  if (err instanceof AuthenticationError) {
    redirectToLogin(); // token missing, expired or revoked
  } else if (err instanceof NotFoundError) {
    threadId = undefined; // unknown thread: the next call starts a new one
  } else if (err instanceof TenxGraphError) {
    console.error(`${err.statusCode} ${err.errorCode}: ${err.message}`);
  } else {
    throw err;
  }
}
```

Which errors to retry: [Handle errors](#errors).

## Complete working example

This example creates a client, invokes the agent in a loop to simulate a conversation, and extracts text from each response:

```ts
import {
  TenxGraphClient,
  Message,
  TenxGraphError,
} from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  auth: { type: 'bearer', token: process.env.API_TOKEN || '' },
});

async function askAgent(
  question: string,
  threadId?: string
): Promise<{ text: string; threadId: string } | null> {
  try {
    const result = await client.invoke(
      [Message.text_message(question)],
      {
        // Omit thread_id on the first call. The server starts a thread and returns its id.
        config: threadId ? { thread_id: threadId } : undefined,
        response_granularity: 'low',
      }
    );

    return { text: result.messages.at(-1)?.text() ?? '', threadId: result.thread_id };
  } catch (err) {
    if (err instanceof TenxGraphError) {
      console.error(`Agent error [${err.statusCode}]: ${err.message}`);
    } else {
      console.error('Unexpected error:', err);
    }
    return null;
  }
}

// Example usage
(async () => {
  const first = await askAgent('What is quantum entanglement?');
  console.log('Agent:', first?.text);

  // Continue on the thread the server started
  const second = await askAgent('Can you explain it more simply?', first?.threadId);
  console.log('Agent:', second?.text);
})();
```

<a id="stream"></a>

## Stream responses

`client.stream()` and `client.wsStream()` let you process the agent's response as it arrives, chunk by chunk, instead of waiting for the complete response. This section shows how to consume streams, handle different event types, and manage long-running operations.

### Prerequisites

- A configured client. See [Create the client](/docs/client#create-the-client).
- The 10xGraph API server running.

### Core concepts

The stream methods return an `AsyncGenerator` that yields `StreamChunk` objects as the server emits them. Each chunk carries:

- `event`: The type of update (`message`, `updates`, `state`, `error`)
- `message`: Partial or complete model response (when event is `message`)
- `state`: Graph state, on `state` chunks (`'partial'` and `'full'` granularity)
- `data`: Extra payload for `updates` and `error` events (for example `{ status: ... }`)
- `thread_id`: Thread this chunk belongs to
- `run_id`, `timestamp` and `metadata`: Execution metadata (thread ID, run ID, timestamp)

The stream starts when you iterate with `for await`. A single run may emit dozens or hundreds of chunks, and the generator completes when the graph finishes.

### Start a stream

Call `client.stream()` with a list of messages. The method returns immediately; the request begins only when you start iterating:

```ts
import { TenxGraphClient, Message, StreamEventType } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });

const stream = client.stream([
  Message.text_message('Write a haiku about mountains.'),
]);

for await (const chunk of stream) {
  console.log('Event:', chunk.event);
  console.log('Data:', chunk);
}
```

### Filter for message chunks

The majority of chunks you receive have `event === 'message'`. To extract and display token-by-token output, filter for message events and check the `delta` field:

When a message is streaming, the server sends many chunks with `message.delta === true`. After the message completes, it sends one final chunk with `delta === false`. Reasoning arrives as `{ type: 'reasoning' }` blocks in `content`, ordered before the text. A delta carries only the new piece of reasoning; the final message carries the full reasoning block.

### Differentiate partial and complete messages

Most use cases require separate handling for partial tokens (e.g., display them in a text buffer) and complete messages (e.g., save them to state or swap out a loading placeholder):

```ts
let currentMessage = '';

for await (const chunk of stream) {
  if (chunk.event !== 'message' || chunk.message?.role !== 'assistant') continue;

  const text = chunk.message.text();

  if (chunk.message.delta === true) {
    // Partial token: append to current buffer and update UI
    currentMessage += text;
    updateStreamingUI(currentMessage);
  } else {
    // Final message: all tokens received, can now save or finalize
    currentMessage = text;
    saveToHistory(currentMessage);
    currentMessage = '';
  }
}
```

The distinction matters because partial chunks may be truncated mid-word or mid-token (especially with non-ASCII text), so you should not assume a partial chunk is a complete logical unit.

### Use a persistent thread

Omit `config.thread_id` on the first call. The server starts a new thread, picks its id and sends it on every chunk. Pass that id as `config.thread_id` on later calls to keep the conversation on the same thread:

```ts
let threadId: string | undefined;

const stream = client.stream(
  [Message.text_message('What can you do?')],
  { response_granularity: 'low' }
);

for await (const chunk of stream) {
  if (chunk.thread_id) threadId = chunk.thread_id;
  if (chunk.event === 'message' && chunk.message?.delta) {
    const text = chunk.message.content
      .filter(b => b.type === 'text')
      .map(b => (b as any).text as string)
      .join('');
    process.stdout.write(text);
  }
}
```

The thread ID appears on every chunk as `chunk.thread_id` and `chunk.metadata?.thread_id`. Store it and send it back on the next call. Do not invent an id: by default the server answers `404` for a thread that does not exist.

### Receive state updates

At the default `'low'` granularity you get `message` and `error` chunks plus pause updates. `'partial'` adds a `state` chunk after each node; `'full'` adds every `updates` chunk and a final summary chunk:

```ts
const stream = client.stream(
  [Message.text_message('Summarise the conversation.')],
  { response_granularity: 'full' }
);

for await (const chunk of stream) {
  if (chunk.event === 'message' && chunk.message) {
    const text = chunk.message.content
      .filter(b => b.type === 'text')
      .map(b => (b as any).text as string)
      .join('');
    console.log('Text token:', text);
  } else if (chunk.event === 'updates') {
    // Lifecycle update: node started or finished, pause, final summary
    console.log('Update:', chunk.data?.status);
  } else if (chunk.event === 'state') {
    // Full state snapshot at this point in execution
    console.log('Full state:', chunk.state);
  } else if (chunk.event === 'error') {
    console.error('Graph error:', chunk.data);
    break;
  }
}
```

### WebSocket streaming with wsStream()

`client.wsStream()` is a drop-in replacement for `client.stream()` that uses WebSocket instead of HTTP. The API is identical; the chunks, events, and options are the same. Only the underlying transport differs:

```ts
const stream = client.wsStream(
  [Message.text_message('Explain quantum computing.')],
  { response_granularity: 'low' } // no thread_id: the server starts a thread
);

for await (const chunk of stream) {
  if (chunk.event === 'message' && chunk.message?.delta) {
    const text = chunk.message.content
      .filter(b => b.type === 'text')
      .map(b => (b as any).text as string)
      .join('');
    process.stdout.write(text);
  }
}
```

`wsStream()` keeps one socket open for the whole call, so client-side tool rounds do not open new HTTP requests. Use it when the graph calls [client-side tools](/docs/client/tools-and-approval) often; otherwise `stream()` is enough.

Socket authentication and the `ws` package on Node 20 are covered in [Secure your frontend](/docs/client#secure-your-frontend) and [Create the client](/docs/client#create-the-client).

### Error handling

The stream ends gracefully if the graph completes successfully. If an error occurs, an `'error'` event is emitted:

```ts
for await (const chunk of stream) {
  if (chunk.event === 'error') {
    // chunk.data describes the failure, for example { status, node, reason } or { status: 'tool_failed', tool_name, ... }
    console.error('Graph error:', chunk.data);
    break; // Stop processing
  }

  if (chunk.event === 'message' && chunk.message?.delta) {
    // Process tokens as normal
  }
}
```

Common errors:

- **`AuthenticationError` (401)**: Missing or invalid token. Thrown before any chunk arrives.
- **`ValidationError`**: Invalid message format or state schema, or a request over the size limits. Thrown before any chunk arrives.
- **`ConflictError` (409)**: The thread is busy with another run, or `interrupt_id` does not match the open interrupt. Thrown before any chunk arrives.
- **`'error'` chunk**: A node or tool failed mid-run. Read `chunk.data` for the status and reason.

In production, the text in an `'error'` chunk is a generic message; development shows the details.

To control what happens when the thread is busy, pass `on_busy` (`'wait'`, the server default, or `'cancel'`). Answering an `interrupt()` pause is covered in [Graph utilities](/docs/client/tools-and-approval#human-in-the-loop).

An `'error'` chunk is yielded, not thrown. HTTP errors, a timeout (`RequestTimeoutError`) and a stream cut mid-chunk (`StreamError`) are thrown by the generator, so also wrap the `for await` loop in `try/catch`.

### Variations

#### Timeout and cancellation

The client `timeout` is an idle timeout on a stream: it fires when no data arrives for that long, not when the whole run takes long. To cancel, pass `signal` from an `AbortController`, or break out of the loop; both close the connection. To be sure the run stops on the server, also call `stopGraph(threadId)` ([Graph utilities](/docs/client/tools-and-approval#human-in-the-loop)).

### Common errors and fixes

**No output appears**

- Check that the server is running and `baseUrl` is correct.
- Enable `debug: true` in the client config to see verbose logs.
- Verify the message is not empty and the graph is defined.

**"No WebSocket implementation available"**

- You are on Node 20 and did not pass `webSocketImpl`.
- Install `npm install ws` and pass it in the config.

**Thread ID is undefined**

- Catch the thread ID from the first chunk: `if (chunk.thread_id) threadId = chunk.thread_id;`
- Pass the id of an existing thread in `config` to continue it. Do not make up a new one.

### Next steps

- [Create the client](/docs/client#create-the-client): configure and initialize the client.
- [Invoke the agent](#build-and-send-a-message): one request, one result.
- [Manage threads](/docs/client/threads-and-memory): list, inspect and delete threads.
- [Graph utilities](/docs/client/tools-and-approval#human-in-the-loop): stop a run, answer a pause.
- [Next.js and React](/docs/client/frameworks): streaming in React components.
- [Streaming concepts](/docs/build/streaming): chunk model and granularity.

<a id="errors"></a>

## Handle errors

Every client call throws a `TenxGraphError` subclass when it fails, including timeouts and network failures. This section shows which classes to catch and when to retry.

### Which error to catch

| Class | When | What to do |
|---|---|---|
| `AuthenticationError` (401) | Token missing, invalid, expired or revoked. `errorCode` is `EXPIRED_TOKEN`, `INVALID_TOKEN` or `REVOKED_TOKEN` when the server says which. | Refresh the token once on `EXPIRED_TOKEN`; otherwise sign the user in again. |
| `PermissionError` (403) | The caller's role lacks the permission. | Do not retry. |
| `NotFoundError` (404) | The thread, message, memory or file does not exist or is outside the caller's reach. `errorCode` is `THREAD_NOT_FOUND` for a thread. | For a new conversation, omit `thread_id` and use the id the server returns. |
| `ConflictError` (409) | The thread is still busy after the server's 30 second wait, or a resume's `interrupt_id` does not match. | Retry later, or send `on_busy: 'cancel'`. The client never retries it. |
| `ValidationError` (422) | Bad request body, a size limit, or a resume value that fails `response_schema`. | Fix the request. |
| `RateLimitError` (429) | The rate limit window is used up, or the user has too many runs in flight. | Wait, then retry. See [Rate limits](#rate-limits-429). |
| `ServerError` (500 to 504), `TransientStorageError` (503) | Server failure, gateway error or a storage outage. | Retry with backoff. |
| `RequestTimeoutError`, `NetworkError` (`statusCode` 0) | The client timeout fired, or no HTTP reply arrived. | Retry with backoff. |
| `StreamError`, `WebSocketError` | A stream or socket broke after it started. | Retry the call. |

`GraphError`, `NodeError`, `GraphRecursionError` and the storage classes are picked from the server's error code before the status. The full list, with fields, is in [Client errors](/docs/reference/client/client#errors).

### Catching errors

Wrap `invoke()` or `stream()` in a try-catch block:

```ts
import { TenxGraphClient, Message, TenxGraphError, TransientStorageError } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  authToken: process.env.TENXGRAPH_TOKEN,
});

try {
  const result = await client.invoke([Message.text_message('Hello', 'user')]);
  console.log('Response:', result.messages);
} catch (err) {
  if (err instanceof TransientStorageError) {
    console.log('Storage temporarily unavailable. Try again in a moment.');
  } else if (err instanceof TenxGraphError) {
    console.error(`Request failed: ${err.message}`);
    console.error(`Request ID: ${err.requestId}`);
    console.error(`Status: ${err.statusCode}`);
  } else {
    // Network or other non-API error
    console.error('Unexpected error:', err);
  }
}
```

### Show and log an error

`err.getUserMessage()` returns the message plus a recovery hint when the class has one. `err.toJSON()` returns every field and the stack trace for your logs; do not show it to users. `err.requestId` matches the server's log line for the request.

### Retrying transient errors

Some errors are temporary and safe to retry. The client itself does not retry automatically, but you can implement retry logic in your application.

**Transient errors** are those where the problem is temporary and will likely resolve on its own:
- `TransientStorageError` (503): the checkpointer or memory store is momentarily unavailable
- `ServerError` with status 502/504: a gateway or upstream service is temporarily down
- `RequestTimeoutError` and `NetworkError`: the client timeout fired, or no reply arrived
- `RateLimitError` (429): retry after `retryAfterSeconds`, not immediately (see [Rate limits](#rate-limits-429))

**Non-transient errors** should not be retried the same way:
- `AuthenticationError` (401): fix your token before retrying
- `ValidationError` (422): fix your request before retrying
- `ConflictError` (409): the client never retries it. A busy thread already waited 30 seconds on the server, so retry only if your app can wait, or use `on_busy: 'cancel'`
- `NotFoundError` (404): the resource does not exist or is outside the caller's reach
- `PermissionError` (403): the role lacks the permission

Here's a helper function for exponential backoff retry:

```ts
import { ServerError, TransientStorageError } from '10xgraph-client';

async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  maxAttempts: number = 3,
  baseDelayMs: number = 500
): Promise<T> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const isTransient =
        err instanceof TransientStorageError ||
        (err instanceof ServerError && [502, 504].includes(err.statusCode));

      if (!isTransient || attempt === maxAttempts) {
        throw err; // Re-throw non-transient errors and final attempt
      }

      const delayMs = baseDelayMs * Math.pow(2, attempt - 1);
      console.log(`Attempt ${attempt} failed. Retrying in ${delayMs}ms...`);
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
}

// Usage
const result = await retryWithBackoff(() =>
  client.invoke([Message.text_message('Query', 'user')])
);
```

### Rate limits (429)

The server returns 429 when the `rate_limit` window is used up, or when one user has more graph runs in flight than `runs.max_concurrent_per_user` allows (default 10). The rate-limit response includes a `Retry-After` header in seconds and ends its message with `Retry after <n>s.` The run-cap response has no `Retry-After` header. The client throws `RateLimitError`. Its `retryAfterSeconds` holds the `Retry-After` value (or the body's `retry_after_seconds`) and is `undefined` for the run cap.

If the server's cache store (Redis) is down and `fail_open` is `false`, it answers `503` with `RATE_LIMIT_UNAVAILABLE` and `Retry-After: 5` instead. The client throws `ServerError` with `statusCode` 503; read the delay from `err.responseHeaders['retry-after']`.

```ts
import { RateLimitError } from '10xgraph-client';

async function withRateLimitBackoff<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof RateLimitError) || attempt === maxAttempts) throw err;
      const seconds = err.retryAfterSeconds ?? 2 ** attempt;
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    }
  }
}
```

For server-side setup see [Rate limiting](/docs/reference/api-cli/configuration#rate-limiting).

### Streaming errors

An `'error'` chunk is yielded like any other chunk, and the stream then ends. Failures before the first chunk (401, 409, 422 and so on), a timeout and a broken stream are thrown, so handle both. Example: [Stream error handling](#error-handling).

### Graph and node errors

When a node raises, `invoke()` throws `NodeError` or `GraphError`, picked from the server's error code (status 500). A tool that raises does not fail the run: the model gets a failed tool result and can retry or answer.

```ts
try {
  const result = await client.invoke([Message.text_message('Search for X', 'user')]);
} catch (err) {
  if (err instanceof NodeError) {
    console.error('Node failed:', err.message);
  } else if (err instanceof GraphError) {
    console.error('Graph execution failed:', err.message);
  }
}
```

### Debugging and logging

Set `debug: true` in the client config to enable detailed logging:

```ts
const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  debug: true, // Logs every request, response, and chunk
});
```

### Related pages

- [Create and configure a client](/docs/client#create-the-client)
- [Invoke the agent](#build-and-send-a-message)
- [Client reference: errors](/docs/reference/client/client#errors)
- [Troubleshooting: client issues](/docs/troubleshooting#client)
- [API server error codes](/docs/reference/error-codes)

## Next steps

- Stream responses token-by-token in [Stream responses](#stream).
- Manage multiple conversations with [Manage threads](/docs/client/threads-and-memory).
- Run tools on the client side in [Remote tools](/docs/client/tools-and-approval).
- Build forms and UIs around invoke in [Next.js and React](/docs/client/frameworks).
