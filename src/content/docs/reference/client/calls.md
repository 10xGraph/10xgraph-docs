---
title: "invoke(), stream(), realtime() and graph control"
seoTitle: "Run and control graphs from TypeScript"
description: "Run the agent graph from TenxGraphClient with invoke(), stream() and realtime(), and inspect or control it with ping(), graph(), stopGraph() and fixGraph()."
section: "Reference"
group: "TypeScript client"
order: 490
label: "invoke()"
updated: "2026-12-23"
faq:
  - q: "When should I use invoke() instead of stream()?"
    a: "Use invoke() when you need the complete answer before updating your UI or returning from a function. Use stream() when you want tokens or messages as they are produced."
  - q: "How do I continue a conversation across invoke() calls?"
    a: "Omit thread_id on the first call. The server starts a thread and returns its id in result.thread_id. Pass that id at the top level of the config option on later calls."
  - q: "Why does invoke() make more than one HTTP request?"
    a: "When the agent asks for a remote tool, the client runs your registered handler locally and sends the result back in a new request. This repeats until no remote tool calls remain or recursion_limit is reached."
---

`client.invoke()` sends messages to the agent graph and resolves with the final result. If the agent asks for a remote tool, the client runs your registered handler and calls the server again, repeating until the agent answers or `recursion_limit` is reached. For incremental output, use [`stream()`](#stream).

**Endpoint:** `POST /v1/graph/invoke`

This page covers every client method that runs or controls a graph: `invoke()` (below), [`stream()`](#stream), [`realtime()`](#realtime) and the [graph control methods](#graph-control).

## On this page

- [Signature](#signature)
- [Parameters](#parameters)
- [Return value](#return-value)
- [Response granularity](#response-granularity)
- [Progress callback](#progress-callback)
- [Remote tool call loop](#remote-tool-call-loop)
- [InvokeRequest](#invokerequest)
- [Examples](#examples)
- [Common errors](#common-errors)
- [Streaming with stream()](#stream)
- [Realtime audio with realtime()](#realtime)
- [Graph control methods](#graph-control)
- [Related pages](#related-pages)

## Signature

`invoke()` takes an array of `Message` objects and an optional options object, and returns a promise of `InvokeResult`. It is a method of `TenxGraphClient`, so create a client first (see [Client](/docs/reference/client/client)).

```ts
import { TenxGraphClient, Message } from '10xgraph-client';

// client.invoke(messages, options?) => Promise<InvokeResult>
invoke(
  messages: Message[],
  options?: {
    initial_state?: Record<string, any>;
    config?: Record<string, any>;
    recursion_limit?: number;
    on_busy?: 'wait' | 'cancel';
    resume?: unknown;
    interrupt_id?: string;
    response_granularity?: 'full' | 'partial' | 'low';
    onPartialResult?: InvokeCallback;
    signal?: AbortSignal;
  }
): Promise<InvokeResult>
```

## Parameters

The first parameter carries the conversation input and the second tunes the run. Only `messages` is required.

### messages

`messages` is an array of `Message` objects. Send `user` messages only: a `system` or `assistant` message answers 422. Each message is serialised before sending. If `message_id` is `null` or `undefined`, the payload uses `"0"` and the server assigns a real id.

```ts
import { Message } from '10xgraph-client';

const userMsg = Message.text_message('What is 2 + 2?');
```

### options

All options are optional. The defaults below are the values the client applies when you omit the option.

| Option | Type | Default | Description |
|---|---|---|---|
| `initial_state` | `Record<string, any>` | none | State values to seed the graph. Sent only on the first request of a call, not on the follow-up requests that return tool results. |
| `config` | `Record<string, any>` | none | Run configuration. Put `thread_id` at the top level of this object to continue an existing thread. Omit it to start a new one. Put `model` there to pick an entry of the Agent's `model_registry`; the names are in `info.models` from [`graph()`](/docs/reference/client/calls#graph-control). An unknown name is a `ValidationError` (422). |
| `recursion_limit` | `number` | `25` | Maximum number of requests the client makes in one `invoke()` call. The server accepts values up to its `runs.max_recursion_limit` (default 100). |
| `on_busy` | `'wait' \| 'cancel'` | server default (`'wait'`) | What the server does when another run is active on the same thread. `'wait'` queues behind it for up to 30 seconds, then fails with `ConflictError`. `'cancel'` stops the running run and starts this one. Needs a `10xgraph-api` version that supports it. |
| `resume` | `unknown` | none | The answer to an `interrupt()` pause on the thread (any JSON value, `null` to cancel). Pass an empty `messages` array with it. |
| `interrupt_id` | `string` | none | The id of the interrupt `resume` answers. The client does not track ids: pass the one you got from the server (`execution_meta.interrupt_data.interrupt.id` in the thread state, or the `interrupt` object of the `interrupted` update). A mismatch fails with `ConflictError`. |
| `response_granularity` | `'full' \| 'partial' \| 'low'` | `'full'` | How much data the server returns per request. See [Response granularity](#response-granularity). |
| `onPartialResult` | `InvokeCallback` | none | Called after every request with that iteration's results. |
| `signal` | `AbortSignal` | none | Abort to cancel the request; rejects with the signal's `AbortError`. |

## Return value

`invoke()` resolves with an `InvokeResult`. The `messages`, `state`, `context`, `summary` and `meta` fields come from the last server response. `all_messages` collects everything across iterations.

| Field | Type | Description |
|---|---|---|
| `messages` | `Message[]` | Messages from the last response. |
| `state` | `AgentState` (optional) | Graph state, when the granularity includes it. |
| `context` | `Message[]` (optional) | Context messages, when the granularity includes them. |
| `summary` | `string \| null` (optional) | Conversation summary, when the granularity includes it. |
| `thread_id` | `string` | Thread the run used. The server picks it when you send none. Falls back to `meta.thread_id` on a server older than 1.1. |
| `run_id` | `string` (optional) | Run id of the last response. Absent on a server older than 1.1. |
| `meta` | `InvokeMetadata` | `thread_id` (string) and `is_new_thread` (boolean). Unchanged. |
| `all_messages` | `Message[]` | Every message from every iteration, including your tool results. |
| `iterations` | `number` | How many requests were made. |
| `recursion_limit_reached` | `boolean` | `true` when the limit stopped the loop with tool calls pending. |

`recursion_limit_reached` is `true` only when the limit stopped a loop that still had remote tool calls; the thread then waits for their results.

Use `thread_id` to continue a conversation in a later call:

```ts
// First turn: no thread_id, so the server starts a thread and picks its id
const first = await client.invoke([Message.text_message('Hi')]);

// Second turn: reuse the id reported by the server
const followUp = await client.invoke([Message.text_message('Tell me more')], {
  config: { thread_id: first.thread_id },
});
```

## Response granularity

`response_granularity` decides which parts of the graph output the server includes. Messages are always returned; the rest depends on the value.

| Value | Returns | When to use |
|---|---|---|
| `'full'` | Messages and full state | Debugging, or when your UI reads graph state. |
| `'partial'` | Messages, context and summary | When you need context or the summary but not the full state. |
| `'low'` | Messages only | Chat UIs that only render messages. Smallest payload. |

The client sends `'full'` when you omit the option. The server's own default is `low`, but a call through `TenxGraphClient` never relies on it.

## Progress callback

`onPartialResult` receives an `InvokePartialResult` after each request, before any tool handlers run. It is the way to show progress during a multi-step run without switching to streaming. The client awaits the callback, so an async callback delays the next iteration.

```ts
interface InvokePartialResult {
  iteration: number;
  messages: Message[];
  state?: AgentState;
  context?: Message[];
  summary?: string | null;
  meta: InvokeMetadata;
  has_tool_calls: boolean; // the response contains remote tool calls
  is_final: boolean;       // no remote tool calls, this is the last iteration
}

type InvokeCallback = (partial: InvokePartialResult) => void | Promise<void>;
```

```ts
// Log progress while the agent works
const result = await client.invoke([Message.text_message('Weather in Paris?')], {
  onPartialResult(partial) {
    if (partial.has_tool_calls) {
      console.log(`Iteration ${partial.iteration}: running tools`);
    }
    if (partial.is_final) {
      console.log('Final answer received');
    }
  },
});
```

## Remote tool call loop

The client resolves remote tool calls for you. When a response contains a `remote_tool_call` content block and a `ToolExecutor` is available (it is, on every `TenxGraphClient`), the client runs the matching handler and sends the results back.

1. The client posts your messages to `/v1/graph/invoke`.
2. If any response message holds a `remote_tool_call` block, the client passes those messages to its tool executor, which calls the handlers you registered with `client.registerToolHandler()`.
3. The tool result messages are added to `all_messages` and posted to the same endpoint as the next request.
4. Steps 2 and 3 repeat until a response has no remote tool calls or `recursion_limit` is reached.

Only the first request carries `initial_state`. `resume` and `interrupt_id` are sent on the first request of a call only, not on the follow-up requests that return tool results. `on_busy` is sent on every request.

Resume a paused thread like this:

```ts
const result = await client.invoke([], {
  config: { thread_id: 'order-42' },
  resume: { approved: true },
  interrupt_id: 'int_abc123',
});
```

 See [Register remote tools](/docs/client/tools-and-approval) for how to register handlers.

## InvokeRequest

`InvokeRequest` is the body type of one request. You only need it if you call the endpoint yourself. The client adds `messages` in serialised form and fills the other fields from your options.

```ts
interface InvokeRequest {
  messages: any[];                  // serialised Message objects
  initial_state?: Record<string, any>;
  config?: Record<string, any>;
  recursion_limit?: number;
  on_busy?: 'wait' | 'cancel';
  resume?: unknown;
  interrupt_id?: string;
  response_granularity?: 'full' | 'partial' | 'low';
}
```

## Examples

The examples assume a server running at `http://localhost:8000`.

### Minimal invoke

This call sends one user message and prints the first content block of the first returned message.

```ts
import { TenxGraphClient, Message } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });

const result = await client.invoke([
  Message.text_message('What is the capital of Japan?'),
]);

// Example output, the text depends on your agent
console.log(result.messages[0].content[0]);
// { type: 'text', text: 'The capital of Japan is Tokyo.' }
```

### Chat on a persistent thread

Reusing one `thread_id` makes the server load the saved state, so the agent remembers earlier turns. This needs a checkpointer on the server. Do not invent the id: the first call omits it and the server returns it. By default the server answers `404` for an id that does not exist.

```ts
import { TenxGraphClient, Message } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });
let threadId: string | undefined; // set from the first response

async function chat(userInput: string): Promise<string> {
  const result = await client.invoke([Message.text_message(userInput)], {
    config: threadId ? { thread_id: threadId } : undefined,
    response_granularity: 'low', // messages only
  });
  threadId = result.thread_id;

  // Pick the assistant's text block out of the returned messages
  const assistantMsg = result.messages.find((m) => m.role === 'assistant');
  const textBlock = assistantMsg?.content.find((b) => b.type === 'text');
  return (textBlock as { text?: string } | undefined)?.text ?? '';
}

await chat('Hello!');
console.log(await chat('What did I just say?')); // sees the previous turn
```

### Seed the graph with initial state

`initial_state` sets state keys before the run. Use keys that exist in your graph's state schema, and list each one in `runs.state_keys` in the server's `10xgraph.json` (for the example below, `"runs": {"state_keys": ["user_preferences"]}`). A key that is not listed gets 422. The server also answers 422 for `context_summary`, `execution_meta`, an unknown `current_node`, or a value of the wrong type. Do not put identity such as a user ID in state and trust it on the server, because any client can set it.

```ts
const result = await client.invoke([Message.text_message('Continue where we left off')], {
  initial_state: { user_preferences: { language: 'en', theme: 'dark' } },
});
```

## Common errors

A non-2xx response throws a subclass of `TenxGraphError`, chosen by status code. See [Errors](/docs/reference/client/client#errors) for the full list and the fields on each error.

| Error | Cause | Fix |
|---|---|---|
| `AuthenticationError` (401) | Missing or invalid credentials. | Set `authToken` or `auth` in the client config. |
| `ValidationError` (422) | The server rejected the payload, for example an empty `messages` array. | Send at least one message and check `config`. |
| `ConflictError` (409) | The thread is busy with another run (after the server waited 30 seconds), or `interrupt_id` does not match the open interrupt. | Wait and send again, set `on_busy: 'cancel'`, or fetch the current interrupt id. The client never retries it. |
| `ServerError` (500, 502, 503, 504) | The graph failed or the server is unavailable. | Check the server logs, then retry. |
| `RequestTimeoutError` (`Request timeout after <n>ms`) | One request exceeded the client `timeout` (default 300000 ms). | Raise `timeout` in the client config or shorten the graph. |
| `recursion_limit_reached: true` | The loop used all allowed iterations. | Raise `recursion_limit` (the server cap is `runs.max_recursion_limit`, default 100), or check that tools return and do not loop. |

<a id="stream"></a>

## Streaming with stream()

`client.stream()` sends a list of messages to the agent graph and returns an `AsyncGenerator` that yields `StreamChunk` objects as the server produces them. Use it to show incremental output (token by token, update by update) instead of waiting for the full response. For a single final result, use `invoke()`.

**Endpoint:** `POST /v1/graph/stream`  
**Source:** `src/endpoints/stream.ts`

```ts
import { TenxGraphClient, Message, StreamEventType } from '10xgraph-client';
```

### Signature

```ts
client.stream(
  messages: Message[],
  options?: StreamOptions
): AsyncGenerator<StreamChunk, void, unknown>
```

`stream()` is synchronous: it returns the generator immediately without making a network call. The HTTP request starts when you begin iterating with `for await`.

---

### Parameters

#### `messages`

Same as [`invoke()`](/docs/reference/client/calls#parameters). An array of `Message` objects.

#### `options` (optional)

| Field | Type | Default | Description |
|---|---|---|---|
| `initial_state` | `Record<string, any>` | `undefined` | Initial state values to seed the graph. Each key must be listed in the server's `runs.state_keys`, or it answers 422. |
| `config` | `Record<string, any>` | `undefined` | Run config. Set `thread_id` at the top level of this object to continue an existing thread. Omit it to start a new one; the server picks the id and sends it on each chunk as `thread_id`. |
| `recursion_limit` | `number` | `25` | Maximum recursion depth for the graph. |
| `on_busy` | `'wait' \| 'cancel'` | server default (`'wait'`) | What the server does when another run is active on the same thread. `'wait'` queues behind it for up to 30 seconds, then fails with `ConflictError`. `'cancel'` stops the running run and starts this one. |
| `resume` | `unknown` | none | The answer to an `interrupt()` pause on the thread (any JSON value, `null` to cancel). Pass an empty `messages` array with it. |
| `interrupt_id` | `string` | none | The id of the interrupt `resume` answers. The client does not track ids: pass the one you got from the server (`execution_meta.interrupt_data.interrupt.id` in the thread state, or the `interrupt` object of the `interrupted` update). A mismatch fails with `ConflictError`. |
| `response_granularity` | `'full' \| 'partial' \| 'low'` | `'low'` | Which chunks the server sends: `'low'` sends `message` and `error` chunks and pause updates, `'partial'` adds `state` chunks, `'full'` sends every chunk including all `updates` and a final summary. Streaming defaults to `'low'`, unlike `invoke()` which defaults to `'full'`. |
| `signal` | `AbortSignal` | none | Abort to cancel the request and close the open stream. |

---

### Return value: `AsyncGenerator<StreamChunk>`

The generator yields `StreamChunk` objects. Iteration ends when the server closes the stream.

#### `StreamChunk`

```ts
interface StreamChunk {
  event: StreamEventType | string;
  message?: Message | null;
  state?: AgentState | null;
  data?: any;
  thread_id?: string;
  run_id?: string;
  metadata?: StreamMetadata | Record<string, any>;
  timestamp?: number;
}

interface StreamMetadata {
  is_new_thread: boolean;
  thread_id: string;
  [key: string]: any;
}
```

---

### `StreamEventType`

The `event` field on a `StreamChunk` is a string matching one of these values (exported as the `StreamEventType` enum):

| Event | Enum value | Description |
|---|---|---|
| `'message'` | `StreamEventType.MESSAGE` | A new or updated `Message` from the agent. The `message` field contains the full `Message` object. On streaming models this fires multiple times with partial token content (`message.delta = true`), followed by a final chunk with `delta = false`. |
| `'updates'` | `StreamEventType.UPDATES` | A graph execution update, such as a node starting or finishing. Inspect `chunk.data`, `chunk.state` and `chunk.metadata` for details. |
| `'state'` | `StreamEventType.STATE` | A state snapshot in the `state` field. Sent at `'partial'` and `'full'` granularity. |
| `'error'` | `StreamEventType.ERROR` | An error occurred during graph execution. The `data` field contains the error details. |

---

### Async iterator examples

#### Basic streaming

```ts
import { TenxGraphClient, Message, StreamEventType } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });

const stream = client.stream([
  Message.text_message('Write me a short poem about the ocean.'),
]);

for await (const chunk of stream) {
  if (chunk.event === StreamEventType.MESSAGE && chunk.message) {
    const textBlock = chunk.message.content.find(b => b.type === 'text');
    if (textBlock && 'text' in textBlock) {
      process.stdout.write(textBlock.text);
    }
  }
}
console.log('\n--- Stream complete ---');
```

#### Streaming with state updates

```ts
const stream = client.stream(
  [Message.text_message('Analyse this dataset.')],
  {
    response_granularity: 'full',
  }
);

for await (const chunk of stream) {
  switch (chunk.event) {
    case StreamEventType.MESSAGE:
      if (chunk.message?.delta) {
        // Partial token: append to UI
        appendTokenToUI(chunk.message);
      } else if (chunk.message) {
        // Final message: replace partial content
        setFinalMessage(chunk.message);
      }
      break;

    case StreamEventType.UPDATES:
      console.log('State updated:', chunk.state);
      break;

    case StreamEventType.STATE:
      console.log('Full state snapshot:', chunk.state);
      break;

    case StreamEventType.ERROR:
      console.error('Stream error:', chunk.data);
      break;
  }
}
```

#### Streaming in a React component

```tsx
import { useState } from 'react';
import { TenxGraphClient, Message, StreamEventType } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });

function ChatBox() {
  const [output, setOutput] = useState('');

  async function sendMessage(text: string) {
    setOutput('');

    const stream = client.stream([Message.text_message(text)]);

    for await (const chunk of stream) {
      if (chunk.event === StreamEventType.MESSAGE && chunk.message?.delta) {
        const textBlock = chunk.message.content.find(b => b.type === 'text');
        if (textBlock && 'text' in textBlock) {
          setOutput(prev => prev + textBlock.text);
        }
      }
    }
  }

  return (
    <div>
      <button onClick={() => sendMessage('Hello!')}>Send</button>
      <pre>{output}</pre>
    </div>
  );
}
```

#### Collecting the full response from a stream

This helper reads only the final (`delta: false`) messages, so partial tokens are not counted twice:

```ts
async function streamToString(messages: Message[]): Promise<string> {
  const stream = client.stream(messages);
  let fullText = '';

  for await (const chunk of stream) {
    if (chunk.event === StreamEventType.MESSAGE && chunk.message && !chunk.message.delta) {
      for (const block of chunk.message.content) {
        if (block.type === 'text' && 'text' in block) {
          fullText += block.text;
        }
      }
    }
  }

  return fullText;
}
```

#### Stopping a stream mid-way

Breaking out of the loop closes the connection and the server stops the run. To stop a run you are not streaming (or from another tab), call `stopGraph()` with the thread ID:

```ts
const stream = client.stream([Message.text_message('Tell me a very long story')]);
let threadId: string | undefined; // the server picks it and sends it on each chunk
let wordCount = 0;

for await (const chunk of stream) {
  if (chunk.thread_id) threadId = chunk.thread_id;
  if (chunk.event === StreamEventType.MESSAGE && chunk.message) {
    const textBlock = chunk.message.content.find(b => b.type === 'text');
    if (textBlock && 'text' in textBlock) {
      wordCount += textBlock.text.split(' ').length;
    }
  }

  if (wordCount > 500) {
    // Request a server-side stop, then stop iterating locally
    if (threadId) await client.stopGraph(threadId);
    break;
  }
}
```

---

### `StreamRequest` (advanced)

The shape of the request body sent to `POST /v1/graph/stream`:

```ts
interface StreamRequest {
  messages: any[];
  initial_state?: Record<string, any>;
  config?: Record<string, any>;
  recursion_limit?: number;       // default 25
  on_busy?: 'wait' | 'cancel';
  resume?: unknown;
  interrupt_id?: string;
  response_granularity?: 'full' | 'partial' | 'low';
}
```

---

### Stream format

The server sends the stream as **NDJSON** (newline-delimited JSON) over HTTP. Each line is a JSON object matching the `StreamChunk` shape. The client's parser also handles concatenated JSON objects (no newlines) for compatibility with some proxy configurations.

The server sets the response header `Content-Type: application/x-ndjson`. The body is NDJSON, not Server-Sent Events framing. The client skips the blank keep-alive lines the server sends while a run is silent.

Example raw stream output:

```
{"event":"message","message":{"role":"assistant","content":[{"type":"text","text":"The"}],"delta":true},"thread_id":"abc123"}
{"event":"message","message":{"role":"assistant","content":[{"type":"text","text":" capital"}],"delta":true},"thread_id":"abc123"}
{"event":"message","message":{"role":"assistant","content":[{"type":"text","text":" of France is Paris."}],"delta":false},"thread_id":"abc123"}
{"event":"updates","data":{"node":"MAIN"},"thread_id":"abc123"}
```

#### Using curl

```bash
curl --no-buffer -X POST http://localhost:8000/v1/graph/stream \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer YOUR_TOKEN' \
  -d '{
    "messages": [{ "role": "user", "content": [{"type": "text", "text": "Hello"}], "message_id": "0" }],
    "response_granularity": "low"
  }'
```

---

### invoke() vs stream() comparison

| Aspect | `invoke()` | `stream()` |
|---|---|---|
| Network requests | One per loop iteration | One streaming connection per loop iteration |
| When result arrives | After full graph execution | Token by token in real time |
| Default `response_granularity` | `'full'` | `'low'` |
| Remote tool handling | Automatic loop | Automatic loop, chunks are still yielded as they arrive |
| Return type | `Promise<InvokeResult>` | `AsyncGenerator<StreamChunk>` |
| Best for | Background tasks, batch | Chat UIs, real-time displays |

---

### Common errors

| Error | Cause | Fix |
|---|---|---|
| `TenxGraphError` status `401` | Missing or invalid auth. | Set `auth` in the client config. See [auth](/docs/reference/client/client#auth). |
| `RequestTimeoutError` | No data arrived for the client `timeout` (an idle timeout on a stream). | Raise `timeout` in the client config or retry. |
| Stream stops mid-response | Server timeout or network issue. | Wrap the `for await` loop in try/catch and retry. |
| `ConflictError` (409) | The thread is busy with another run, or `interrupt_id` does not match the open interrupt. Thrown before any chunk arrives. | Wait and retry, set `on_busy: 'cancel'`, or fetch the current interrupt id. |
| `event: 'error'` chunks | Graph execution error. | Read `chunk.data` for the error message and check server logs. In production the message is generic. |

---

### What you learned

- `stream()` returns an `AsyncGenerator`: iterate it with `for await`.
- `StreamEventType.MESSAGE` with `delta: true` is a partial token; `delta: false` is the final message.
- `response_granularity` defaults to `'low'` for streaming; use `'full'` when you need state.
- Remote tool calls are executed automatically between stream iterations, up to `recursion_limit`.
- Use `stopGraph()` to stop a run from outside its stream.

### Next step

See [`reference/client/threads`](/docs/reference/client/data) to learn how to manage persistent conversation threads.

<a id="realtime"></a>

## Realtime audio with realtime()

`client.realtime()` opens a realtime, audio-to-audio session over the server's `/v1/graph/live` WebSocket and returns a `RealtimeSession`. You stream PCM16 microphone audio up and receive PCM16 model audio back, plus transcripts, tool calls, and lifecycle events.

The session is **transport only**: it moves bytes and events between your app and the server. Capturing microphone audio and playing back the model's audio are your application's responsibility, so the client deliberately ships no mic or speaker code so it stays small and runs unchanged in browsers, Node, and React Native.

**Endpoint:** `WS /v1/graph/live`  
**Source:** `src/endpoints/realtime.ts`  
**Server reference:** [`reference/rest-api/live`](/docs/reference/rest-api/graph#live-websocket)

The endpoint is only available when the graph configured in `10xgraph.json` is rooted at a `LiveAgent` (built with `AudioAgent`). Calling it against a non-live graph sends a fatal `{ type: 'error', code: 'not_live' }` event and closes the socket with code `1008`.

### Signature

```ts
client.realtime(
  init: RealtimeInit,
  options?: RealtimeOptions
): RealtimeSession
```

`realtime()` is synchronous: it returns the `RealtimeSession` immediately and opens the socket in the background. Await `session.ready` before sending input if you need the connection to be established first.

---

### Parameters

#### `init: RealtimeInit`

The session configuration, sent to the server as the first frame. Every field is optional. `voice`, `modalities`, `vad` and `system_prompt` apply only when listed in the server's `websocket.realtime_client_overrides` (default `voice`, `modalities`, `vad`); `model` only when listed in `websocket.realtime_models`.

| Field | Type | Description |
|---|---|---|
| `model` | `string` | The realtime model, e.g. `'gemini-3.8-live'`. Honoured only when the server lists it in `websocket.realtime_models`; otherwise the agent's own model is used. |
| `thread_id` | `string` | Conversation/thread id. If omitted, the server creates one and sends it in the `session_started` event; the client stores it in `session.threadId` and reuses it for reconnects so the conversation resumes from its checkpoint. With `runs.thread_ids: server` (the default) an id you invent is refused. |
| `voice` | `string` | Provider voice name (e.g. `'Puck'`). |
| `modalities` | `'AUDIO' \| 'TEXT' \| ('AUDIO' \| 'TEXT')[]` | Response modality. A realtime session is single-modality; a bare string is accepted and coerced server-side. Defaults to the agent's config (usually `'AUDIO'`). |
| `vad` | `RealtimeVADConfig` | Voice-activity-detection overrides. Disable for push-to-talk and drive turns with `activityStart()` / `activityEnd()`. |
| `system_prompt` | `string` | Per-session system instruction override. Ignored unless the operator lists `system_prompt` in `websocket.realtime_client_overrides`. |
| `tools_tags` | `string[]` | Restrict which tagged tools are available this session. It can only narrow the agent's own tag filter; tags outside it are dropped. |

Unknown keys are forwarded verbatim and ignored by servers that do not understand them, so the type is forward-compatible (`[k: string]: unknown`).

```ts
interface RealtimeVADConfig {
  enabled?: boolean;
  start_sensitivity?: string | null;
  end_sensitivity?: string | null;
  prefix_padding_ms?: number | null;
  silence_duration_ms?: number | null;
}
```

Only `enabled` has an effect. The other four keys are deprecated in core 1.1 (no provider reads them) and are removed in 2.0.

#### `options: RealtimeOptions` (optional)

| Field | Type | Default | Description |
|---|---|---|---|
| `reconnect` | `RealtimeReconnectOptions` | see below | Client-side reconnect/backoff policy for a dropped socket. |
| `onAudio` | `(pcm16: Uint8Array, sampleRate: number) => void` | none | Convenience handler, sugar for `session.on('audio', ...)`. |
| `onEvent` | `(e: RealtimeEvent) => void` | none | Convenience handler, sugar for `session.on('event', ...)`. |
| `onError` | `(e: Extract<RealtimeEvent, { type: 'error' }>) => void` | none | Convenience handler, sugar for `session.on('error', ...)`. |

```ts
interface RealtimeReconnectOptions {
  enabled?: boolean;     // default true
  baseDelay?: number;    // seconds, default 0.5
  maxDelay?: number;     // seconds, default 10
  maxAttempts?: number;  // default 5
}
```

---

### `RealtimeSession`

The object returned by `realtime()`. Long-lived and bidirectional, so it uses an event-emitter API rather than an async generator.

#### Properties

| Property | Type | Description |
|---|---|---|
| `ready` | `Promise<void>` | Resolves once the socket is open and the init frame has been sent. It does not wait for `session_started`: listen with `session.on('session_started', ...)` if you need the thread id first. Rejects if the initial connection fails. |
| `threadId` | `string \| null` | The thread id in use: the one you passed, or the one the server created. `null` until the `session_started` event arrives when you passed none. Sent back on reconnect so the same thread continues. |
| `resumptionHandle` | `string \| null` | The latest provider resumption handle seen on a `session_update` event. Sent back automatically on reconnect. |

#### Send methods

| Method | Description |
|---|---|
| `sendAudio(pcm16: Uint8Array \| ArrayBuffer)` | Send a chunk of input audio. Expected format: PCM16 mono @ 16 kHz. Sent as a raw binary frame. |
| `sendText(text: string)` | Send a text turn into the live session (`{type:"text"}`). |
| `activityStart()` | Push-to-talk / manual-VAD: mark the start of user activity (`{type:"activity_start"}`). |
| `activityEnd()` | Push-to-talk / manual-VAD: mark the end of user activity (`{type:"activity_end"}`). |
| `close()` | Send `{type:"close"}`, close the socket, and disable reconnect. Idempotent and safe to call once you are done. |

#### Subscription methods

| Method | Description |
|---|---|
| `on(event, listener)` | Subscribe to a channel. Returns the session for chaining. |
| `off(event, listener)` | Unsubscribe the exact listener reference. |

---

### Event channels

Subscribe with `session.on(channel, listener)`.

#### Audio and aggregate channels

| Channel | Listener signature | Fires when |
|---|---|---|
| `'audio'` | `(pcm16: Uint8Array, sampleRate: number) => void` | The server sends a chunk of model audio. Output is PCM16 mono @ 24 kHz (`sampleRate === 24000`). |
| `'event'` | `(e: RealtimeEvent) => void` | Any non-audio JSON event arrives. Use this for a single catch-all handler. |

#### Per-type event channels

Each variant of `RealtimeEvent` also has its own channel, so you can subscribe narrowly:

| Channel | Payload shape |
|---|---|
| `'session_started'` | `{ type: 'session_started'; thread_id: string }`. The first server event; `session.threadId` is set before listeners run. |
| `'input_transcript'` | `{ type: 'input_transcript'; text: string; finished: boolean }` |
| `'output_transcript'` | `{ type: 'output_transcript'; text: string; finished: boolean }` |
| `'tool_call'` | `{ type: 'tool_call'; id: string; name: string; args: Record<string, unknown> }` |
| `'tool_result'` | `{ type: 'tool_result'; id: string; result: unknown }` |
| `'turn_complete'` | `{ type: 'turn_complete' }` |
| `'interrupted'` | `{ type: 'interrupted' }` (barge-in; flush local playback) |
| `'session_update'` | `{ type: 'session_update'; resumption_handle?: string \| null }` |
| `'go_away'` | `{ type: 'go_away'; time_left?: string \| null }` |
| `'agent_changed'` | `{ type: 'agent_changed'; author: string }` |
| `'error'` | `{ type: 'error'; code?: string \| null; message: string; fatal: boolean }` |

#### Lifecycle channels

| Channel | Listener signature | Fires when |
|---|---|---|
| `'open'` | `() => void` | The socket opened and the init frame was sent. |
| `'close'` | `(code: number) => void` | The socket closed (with the close code). |
| `'reconnecting'` | `(attempt: number) => void` | A reconnect attempt is scheduled (1-based attempt number). |
| `'reconnected'` | `() => void` | A reconnect attempt re-opened the socket. |

#### `RealtimeEvent` type

```ts
type RealtimeEvent =
  | { type: 'session_started'; thread_id: string }
  | { type: 'input_transcript'; text: string; finished: boolean }
  | { type: 'output_transcript'; text: string; finished: boolean }
  | { type: 'tool_call'; id: string; name: string; args: Record<string, unknown> }
  | { type: 'tool_result'; id: string; result: unknown }
  | { type: 'turn_complete' }
  | { type: 'interrupted' }
  | { type: 'session_update'; resumption_handle?: string | null }
  | { type: 'go_away'; time_left?: string | null }
  | { type: 'agent_changed'; author: string }
  | { type: 'error'; code?: string | null; message: string; fatal: boolean };
```

---

### Authentication

The bearer token is sent using the browser-safe `10xgraph-bearer` WebSocket subprotocol, and it is never placed in the URL. On Node runtimes the `Authorization` header is also set. You provide the token the same way as for every other client call, via `authToken` or `auth` on the `TenxGraphClient` config (see [`reference/client/auth`](/docs/reference/client/client#auth)); `realtime()` reuses it automatically.

The server accepts the token via the `Authorization` header or the `10xgraph-bearer` subprotocol. A `?token=` query parameter is not accepted. The client uses the subprotocol so the token is never logged in a URL.

---

### Reconnect and resume

If the socket drops unexpectedly (not from your `close()` call and not after a `fatal` error event), the session reconnects automatically:

- Backoff: attempt `n` waits `min(baseDelay · 2^(n-1), maxDelay)` seconds. Defaults `0.5` / `10` / `5` mirror the Python core's `ReconnectConfig`.
- On each attempt the session emits `'reconnecting'` with the attempt number, then re-opens and re-sends the init frame with the same `thread_id`, so the conversation continues from its checkpoint. On success it emits `'reconnected'` and resets the attempt counter.
- The latest `resumptionHandle` (from `session_update`) is included in the reconnect init frame so the provider can resume server-side.
- After `maxAttempts` is exhausted, the session emits a single fatal error on both the `'error'` and `'event'` channels: `{ type: 'error', code: 'reconnect_failed', message: '...', fatal: true }`.

The session does **not** reconnect after an explicit `close()`, after receiving a `fatal` error event, or after the server closes the socket with code 1008 (for example an unknown thread id or an expired session); the client reports 1008 as a fatal error itself. Set `reconnect: { enabled: false }` to disable client reconnect entirely.

---

### Examples

#### Basic audio session

```ts
import { TenxGraphClient } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  authToken: process.env.API_TOKEN!,
});

// Placeholders you implement: audio playback and microphone capture.
declare function playback(pcm16: Uint8Array, sampleRate: number): void;
declare const micChunk: Uint8Array; // PCM16 mono @ 16 kHz

const session = client.realtime(
  { model: 'gemini-3.8-live', modalities: 'AUDIO' },
  { reconnect: { maxAttempts: 5 } }
);

session.on('audio', (pcm16, sampleRate) => playback(pcm16, sampleRate)); // PCM16 @ 24 kHz
session.on('output_transcript', (e) => console.log('model:', e.text));
session.on('input_transcript', (e) => console.log('you:', e.text));
session.on('error', (e) => console.error('realtime error:', e.message));

await session.ready;          // socket open + init sent

// Feed microphone audio (PCM16 @ 16 kHz). Capture is your responsibility.
session.sendAudio(micChunk);

// End the session gracefully.
session.close();
```

#### Push-to-talk (manual VAD)

```ts
declare const micChunk: Uint8Array; // PCM16 mono @ 16 kHz, from your capture code

const session = client.realtime({
  model: 'gemini-3.8-live',
  vad: { enabled: false },
});

await session.ready;

// While the user holds the talk button:
session.activityStart();
session.sendAudio(micChunk);   // send chunks as they arrive
// ...
// When the user releases:
session.activityEnd();
```

#### Handling tool calls and interruptions

```ts
// Placeholder you implement: stop and clear queued audio playback.
declare function stopPlayback(): void;

// `session` is the RealtimeSession from the basic example above.
session.on('tool_call', (e) => {
  console.log('tool requested:', e.name, e.args);
  // The live agent runs server-side tools itself; tool_call/tool_result are
  // emitted for observability.
});

session.on('interrupted', () => {
  // Barge-in: the user spoke over the model. Flush any queued playback.
  stopPlayback();
});

session.on('go_away', (e) => {
  console.log('server will rotate the connection soon:', e.time_left);
  // No action needed: the session reconnects and resumes automatically.
});
```

#### Single catch-all handler

```ts
// Placeholders you implement.
declare function playback(pcm16: Uint8Array, sampleRate: number): void;
declare function appendTranscript(text: string): void;

const session = client.realtime(
  { model: 'gemini-3.8-live' },
  {
    onAudio: (pcm16) => playback(pcm16, 24000),
    onEvent: (e) => {
      if (e.type === 'output_transcript') appendTranscript(e.text);
    },
    onError: (e) => console.error(e.message),
  }
);
```

#### Running on Node 20

Browsers and Node 22 or later have a global `WebSocket`. On Node 20, pass an implementation (the [`ws`](https://www.npmjs.com/package/ws) package) via `webSocketImpl` on the client config. It is used for both `realtime()` and `wsStream()`:

```ts
import WebSocket from 'ws';
import { TenxGraphClient } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  authToken: process.env.API_TOKEN!,
  webSocketImpl: WebSocket,
});
```

---

### Audio format

| Direction | Format |
|---|---|
| Input (`sendAudio`) | PCM16, mono, 16 kHz |
| Output (`'audio'`) | PCM16, mono, 24 kHz (`sampleRate === 24000`) |

Constants `REALTIME_INPUT_SAMPLE_RATE` (16000) and `REALTIME_OUTPUT_SAMPLE_RATE` (24000) are exported from the package. The maximum upstream frame size enforced by the server is 1 MiB; chunk your audio accordingly.

---

### Common issues

| Symptom | Cause | Fix |
|---|---|---|
| Socket closes with code `1008` immediately, after an `error` event with `code: 'not_live'` | The configured graph is not rooted at a `LiveAgent`. | Point `10xgraph.json` at an `AudioAgent`-based graph. |
| Socket closes with code `1008` after the init frame | Not authorized for the requested `thread_id`, or the thread is outside the caller's reach (the server treats it as not found). Preceded by an `error` event. | Check the token, the roles in the server's `auth` config (needs `graph:stream`) and the thread id. `client.me()` shows the resolved permissions and reach. |
| Socket closes with code `1008` in the middle of a session, after an `error` event with `code: 'session_expired'` | The token expired or was revoked. The server re-checks it every 30 seconds. | Reconnect with a fresh token. |
| Socket closes with code `1011` | An unexpected server-side error ended the session. | Check the server logs. |
| Socket closes with code `1003` | Invalid init frame (e.g. an unsupported `modalities` value). | Check `model` and `modalities`; read the `error` event for the reason. |
| `No WebSocket implementation available` thrown | Running on Node 20 without `webSocketImpl`. | Pass `webSocketImpl` (the `ws` package) in the client config. |
| No audio plays | The client is transport-only. | Wire the `'audio'` channel to your own audio output. |
| Repeated `'reconnecting'` then a fatal `reconnect_failed` | The server is unreachable past `maxAttempts`. | Check the server and network; raise `maxAttempts` or handle the fatal error. |

---

### What you learned

- `client.realtime(init, options?)` returns a transport-only `RealtimeSession` over `/v1/graph/live`.
- Send PCM16 @ 16 kHz with `sendAudio`; receive PCM16 @ 24 kHz on the `'audio'` channel; capture and playback are your responsibility.
- Subscribe to typed events (`output_transcript`, `tool_call`, `interrupted`, ...) with `session.on(...)`.
- Auth uses the browser-safe `10xgraph-bearer` subprotocol automatically (use a `10xgraph-api` with the client's major.minor); pass `webSocketImpl` on Node 20.
- The session auto-reconnects with backoff and resumes the same `thread_id`, unless you call `close()` or a fatal error occurs.

### Next step

See the server-side wire protocol in [`reference/rest-api/live`](/docs/reference/rest-api/graph#live-websocket), or the Python live-agent reference in [`reference/python/realtime`](/docs/reference/python/media#realtime).

<a id="graph-control"></a>

## Graph control methods

Seven methods on `TenxGraphClient` inspect the graph and control its execution. They check server health, retrieve the graph's topology, list available tools, fetch observability data for a run, return the state schema, and stop or repair a thread. All are imported from `10xgraph-client` and called on a client instance.

| Method | Endpoint | Purpose |
|---|---|---|
| `ping()` | `GET /ping` | Verify server connectivity |
| `graph()` | `GET /v1/graph` | Get graph topology and capabilities |
| `graphTools()` | `GET /v1/graph/tools` | List available tools |
| `observability(threadId, runId?)` | `GET /v1/observability/{thread_id}` | Retrieve traces and metrics for a run |
| `graphStateSchema()` | `GET /v1/graph:StateSchema` | Get the state schema as JSON Schema |
| `stopGraph(threadId, config?)` | `POST /v1/graph/stop` | Request graph to halt execution |
| `fixGraph(threadId, config?)` | `POST /v1/graph/fix` | Repair thread with unanswered tool calls |

Every response follows the same envelope: the payload under `data`, and `{ request_id, timestamp, message }` under `metadata`.

### `ping()`

```ts
ping(): Promise<PingResponse>
```

Liveness check. Use it to fail fast at startup instead of discovering a bad `baseUrl` on the first `invoke()`.

```ts
// Response type for ping()
interface PingResponse {
  data: string;                 // the server's pong payload
  metadata: ResponseMetadata;
}
```

```ts
import { TenxGraphClient } from '10xgraph-client';

const baseUrl = 'http://127.0.0.1:8000';
const client = new TenxGraphClient({ baseUrl });

// Fail fast at startup if the server is unreachable.
try {
  await client.ping();
} catch {
  throw new Error(`10xGraph API not reachable at ${baseUrl}`);
}
```

`ping()` does not require the graph to be healthy. It only proves the HTTP server is answering. Use `graph()` when you need to know the graph itself loaded.

---

### `graph()`

```ts
graph(): Promise<GraphResponse>
```

Returns the graph's topology and the server capabilities attached to it.

```ts
interface GraphResponse {
  data: {
    info: {
      node_count: number;
      edge_count: number;
      checkpointer: boolean;
      checkpointer_type: string;
      publisher: boolean;
      store: boolean;
      interrupt_before: string[] | null;
      interrupt_after: string[] | null;
      context_type: string;
      id_generator: string;
      id_type: string;
      state_type: string;
      state_fields: string[];
      models?: Record<string, GraphModelChoice>;
      realtime_options?: GraphRealtimeOptions | null;
    };
    nodes: Array<{ id: string; name: string }>;
    edges: Array<{ id: string; source: string; target: string }>;
  };
  metadata: ResponseMetadata;
}
```

`info` is the honest answer to "what can this deployment do":

| Field | Why it matters |
|---|---|
| `checkpointer` / `checkpointer_type` | `false` means `config.thread_id` will not persist anything between calls. |
| `store` | `false` means the memory methods have no backend. |
| `interrupt_before` / `interrupt_after` | Node names where the graph pauses for human input. See `execution_meta.status` below. |
| `id_type` / `id_generator` | How thread and message ids are minted on this server. |
| `state_fields` | The field names of the graph's state type; `graphStateSchema()` returns their full schema. |
| `models` | Per agent node with a `model_registry`, the model names a run may pick. Absent on older servers. See below. |

#### Model choices

```ts
interface GraphModelChoice {
  default: string;      // entry used when the run config names none
  names: string[];      // registered names a run may pick
  config_key: string;   // run config key that carries the name, "model" by default
}
```

`GraphInfo.models` is `Record<string, GraphModelChoice>`, keyed by node name. It holds names only. Build a dropdown from `names` and send the choice in the run config. An unregistered name answers `422`.

```ts
const { info } = (await client.graph()).data;
const choice = info.models?.MAIN;

if (choice) {
  await client.invoke(messages, {
    config: { thread_id: 't1', [choice.config_key]: choice.names[1] },
  });
}
```


The server also returns `info.is_realtime`, which is `true` when the graph is rooted at a live agent and therefore accepts `realtime()` over `WS /v1/graph/live` rather than `invoke`/`stream`/`wsStream`. It is a `boolean` on the `GraphInfo` TypeScript interface:

```ts
const { info } = (await client.graph()).data;
const liveCapable = info.is_realtime;
```

---

### `graphTools()`

```ts
graphTools(): Promise<GraphToolsResponse>
```

Lists every tool exposed by the graph's tool nodes, grouped by node, each tagged with where it came from.

```ts
type ToolSource = 'local' | 'mcp' | 'remote';

interface GraphTool {
  name: string;
  description: string;
  source: ToolSource;
  parameters: Record<string, any>;   // JSON Schema, OpenAI function-calling shape
}

interface GraphToolNode {
  node_name: string;
  tool_count: number;
  tools: GraphTool[];
}

interface GraphToolsResponse {
  data: {
    node_count: number;
    tool_count: number;
    nodes: GraphToolNode[];
  };
  metadata: ResponseMetadata;
}
```

| `source` | Origin |
|---|---|
| `local` | A Python function registered on the tool node. |
| `mcp` | Discovered from an MCP server attached to the node. |
| `remote` | Declared in server `10xgraph.json`, executed by a matching client handler. |

A graph with no tool nodes returns `nodes: []` and `tool_count: 0`. That is a valid graph, not an error.

See [graph-utilities](/docs/client/tools-and-approval#human-in-the-loop) for worked examples, including verifying that your remote tools registered.

---

### `observability(threadId, runId?)`

```ts
observability(threadId: string, runId?: string): Promise<ObservabilityResponse>
```

Returns the reconstructed trace for one run of a thread: a span tree, an event list, and aggregated token usage. Omitting `runId` returns the most recent run.

```ts
interface ObservabilityResponse {
  data: {
    thread_id: string;
    run_count: number;
    run_ids: string[];     // oldest first
    run: ObsRun | null;    // null when nothing has been recorded
    enabled?: boolean;     // false when the server's local trace store is off
    reason?: 'disabled_in_production' | 'store_unavailable' | 'no_runs' | null; // why run is null
  };
  metadata: ResponseMetadata;
}

interface ObsRun {
  run_id: string;
  thread_id: string;
  status: string;
  started_at: number | null;   // UNIX seconds
  finished_at: number | null;
  duration_ms: number;
  spans: ObsSpan[];
  events: ObsEvent[];
  usage: ObsTokenUsage;
  llm_calls: number;
  tool_calls: number;
  iterations: number;
  error?: string | null;
  model?: string | null;
  models?: string[];
  notes?: string[];
}

interface ObsSpan {
  id: string;
  name: string;
  kind: 'root' | 'node' | 'llm' | 'tool';
  parent: string | null;       // span id; null for the root
  start_ms: number;            // offset from the run start
  duration_ms: number;
  model?: string | null;       // set on 'llm' spans
  input_tokens?: number | null;
  output_tokens?: number | null;
  status?: 'ok' | 'error' | 'running';
  error?: string | null;
  inputs?: Record<string, unknown> | null;
  outputs?: Record<string, unknown> | null;
  step?: number | null;
  visit?: number | null;
  total_tokens?: number | null;
  reasoning_tokens?: number | null;
  tool_name?: string | null;
  tool_call_id?: string | null;
}

interface ObsEvent {
  id: string;
  type: string;
  node: string;
  offset_ms: number;           // offset from the run start
  summary: string;
}

interface ObsTokenUsage {
  prompt_tokens: number;
  completion_tokens: number;
  reasoning_tokens: number;
  total_tokens: number;
}
```

`threadId` is typed `string` here, unlike most thread methods which accept `string | number`.

Spans nest `root → node → llm | tool` via `parent`. `start_ms` and `offset_ms` are relative to the start of the run, so add `started_at * 1000` to place them on a wall clock.

When the server's local trace store is off, the call returns `run_count: 0`, `run: null`, `enabled: false` and a `reason` instead of raising. The store is off in production mode (`reason` `'disabled_in_production'`), so a production server never has a trace to return; use your tracing backend there.

---

### `graphStateSchema()`

```ts
graphStateSchema(): Promise<StateSchemaResponse>
```

Returns the JSON Schema of the graph's state type. Use it to build dynamic forms, validate an `initial_state` before invoking, or generate types.

```ts
interface StateSchemaResponse {
  data: {
    title?: string;
    description?: string;
    type?: string;
    properties: Record<string, FieldSchema>;
    required?: string[];
    $defs?: Record<string, any>;
    [key: string]: any;
  };
  metadata: ResponseMetadata;
}

interface FieldSchema {
  type?: string | string[];
  description?: string;
  default?: any;
  items?: any;
  properties?: Record<string, FieldSchema>;
  required?: string[];
  enum?: any[];
  $ref?: string;
  $defs?: Record<string, any>;
  anyOf?: any[];
  allOf?: any[];
  oneOf?: any[];
  [key: string]: any;
}
```

This is the schema of the state type the graph is compiled with, which may be a subclass of `AgentState` carrying your own fields.

---

### `stopGraph(threadId, config?)`

```ts
stopGraph(threadId: string, config?: Record<string, any>): Promise<StopGraphResponse>
```

Sets a stop flag on the thread. The graph checks it between nodes and halts before starting the next one.

```ts
interface StopGraphResponse {
  data: {
    ok: boolean;          // false when the thread has no checkpointer or no saved state
    running?: boolean;    // true when a run was active and a stop was requested
    reason?: string;      // 'not-running', 'no-state' or 'no-checkpointer'
  };
  metadata: ResponseMetadata;
}
```

`success`, `message`, `thread_id` and `stopped_at` remain on the type as deprecated fields; the server never sends them.

It is a request, not a guarantee: the currently executing node runs to completion, so one more message may still arrive. Stopping a thread that is not running is not an error.

Breaking out of a `for await` loop over `stream()` closes the connection, and the server then stops the run and saves the thread as interrupted. `stopGraph()` is for stopping a run from another tab or process, or one you are not streaming.

---

### `fixGraph(threadId, config?)`

```ts
fixGraph(threadId: string, config?: Record<string, any>): Promise<FixGraphResponse>
```

Repairs a thread whose history is broken because a run stopped after the model asked for tools but before the results were saved. It removes an assistant message when any of its tool calls has no matching tool result, then removes tool result messages whose call no longer exists. Messages without tool calls are never touched. See [Graph utilities](/docs/client/tools-and-approval#human-in-the-loop) for the full rules.

```ts
interface FixGraphResponse {
  data: {
    success: boolean;
    message: string;
    removed_count: number;
    state?: Record<string, any>;   // state after the repair, when available
  };
  metadata: ResponseMetadata;
}
```

`removed_count: 0` means nothing needed fixing, and the state is not written. If the thread has no saved state, the server returns `success: false` with `removed_count: 0`.

---

### `AgentState`

`AgentState` is the state container the graph carries between nodes. It is returned by `invoke()` (as `result.state`), by `stream()` on `state` chunks, and by `threadState()`.

```ts
class AgentState {
  context: Message[];
  context_summary: string | null;
  execution_meta: ExecutionMeta;
}
```

`ExecutionMeta` types the fields below. Its `interrupt`, `is_running`, `is_interrupted` and `is_stopped_requested` are deprecated: the server never sends them. Read these fields instead:

| Field | Description |
|---|---|
| `context` | The conversation as the graph sees it: every `Message` currently in the working window. |
| `context_summary` | A rolling summary of messages trimmed out of `context`, or `null` when nothing has been summarized. |
| `execution_meta.current_node` | Node the graph is at. |
| `execution_meta.step` | Steps executed in this run. Compare against `recursion_limit`. |
| `execution_meta.status` | One of `running`, `interrupted_before`, `interrupted_after`, `completed` or `error`. A value starting with `interrupted` means the graph is paused for human input. |
| `execution_meta.interrupted_node` | Node where the graph paused, or `null`. |
| `execution_meta.interrupt_reason` | Reason recorded for the pause, or `null`. |
| `execution_meta.interrupt_data` | Extra data attached to the pause, or `null`. |
| `execution_meta.stop_current_execution` | `none`, `stop_requested` or `stopped`, set by `stopGraph()`. |

`invoke()` and `stream()` return state only at `'full'` granularity (`stream()` also on `state` chunks at `'partial'`); `threadState()` always returns it.

The constructor takes a partial object and `Object.assign`s it, so a graph compiled with a custom state type carries its extra fields through at runtime even though they are not on the TypeScript class. Read `graphStateSchema()` for the authoritative field list of a given deployment.

#### Detecting a human-in-the-loop pause

An interrupt is not an error. The run ends normally and the state comes back paused:

```ts
import { TenxGraphClient, Message } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://127.0.0.1:8000' });

// Placeholder: replace with your own approval UI.
async function askUser(reason: string, data?: Record<string, any>): Promise<boolean> {
  console.log('Approval needed:', reason, data);
  return true;
}

const userMessage = Message.text_message('Delete the old reports', 'user');

// No thread_id: the server starts a thread and returns its id in result.thread_id.
const result = await client.invoke([userMessage], {
  response_granularity: 'full',
});

const meta = result.state?.execution_meta;

if (meta?.status?.startsWith('interrupted')) {
  // Show the approval UI. `interrupt_data` carries whatever the node attached.
  const approved = await askUser(meta.interrupt_reason ?? meta.interrupted_node, meta.interrupt_data ?? undefined);

  // Resume by invoking the same thread again.
  await client.invoke([Message.text_message(approved ? 'approved' : 'rejected', 'user')], {
    config: { thread_id: result.thread_id },
  });
}
```

`graph().data.info.interrupt_before` and `interrupt_after` tell you up front which nodes can pause, so a UI can be built for them before the first pause happens.

---

### What you learned

- `ping()` and `graph()` give you early feedback on server health and what the deployment supports.
- `graphTools()` shows what the model can actually call, tagged `local`, `mcp`, or `remote`.
- `observability()` reconstructs a run as spans and events with token usage, and `run_ids` lists all runs.
- `stopGraph()` halts execution cooperatively; `fixGraph()` removes assistant messages with unanswered tool calls, and their orphaned results, from a thread.
- `execution_meta.status` starting with `interrupted` tells you the graph is paused waiting for human input.

### Next step

See [graph-utilities](/docs/client/tools-and-approval#human-in-the-loop) for task-oriented recipes, or [remote-tools](/docs/client/tools-and-approval) for registering client-side tools that the server can invoke.

## Related pages

- [Invoke an agent](/docs/client/invoke-and-stream) walks through using `invoke()` in an app.
- [Register remote tools](/docs/client/tools-and-approval) explains handlers for the tool loop.
- [`stream()`](#stream) returns output incrementally.
