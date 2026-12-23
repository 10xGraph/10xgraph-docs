---
title: "Threads, memory and files"
seoTitle: "Thread, memory and file methods (TypeScript)"
description: "TenxGraphClient data methods: list, read and delete threads, store and search long-term memories, and upload, fetch and delete files, with HTTP routes."
section: "Reference"
group: "TypeScript client"
order: 520
label: Threads
updated: "2026-12-23"
---

A thread is one conversation stored by the server's checkpointer: an ordered list of messages plus a state snapshot. The `TenxGraphClient` thread methods list threads, read and edit their state and messages, and delete them. They all call the `/v1/threads` routes and need a checkpointer on the server.

```ts
import { TenxGraphClient, Message } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });
```

<aside class="callout callout-note" role="note"><p class="callout-title">A checkpointer is required</p>

`compile()` without a checkpointer uses an `InMemoryCheckpointer`, so threads live only in that process. A thread route answers 503 ("Checkpointer is not configured") only when no checkpointer is bound at all. To create a thread from the client, call invoke or stream without a `thread_id`. The server picks the id and returns it as `thread_id` (invoke) or `chunk.thread_id` (stream). See [Invoke](/docs/reference/client/calls) and [Checkpointing and threads](/docs/serve/data/checkpointing).

</aside>

Every method accepts `threadId` as `string | number`. Failed requests throw `TenxGraphError` (see [Errors](/docs/reference/client/client#errors)).

| Method | HTTP route | Purpose |
|---|---|---|
| `threads` | `GET /v1/threads` | List threads, with search and pagination |
| `threadDetails` | `GET /v1/threads/{thread_id}` | Fetch one thread's metadata |
| `threadState` | `GET /v1/threads/{thread_id}/state` | Read the state snapshot |
| `updateThreadState` | `PUT /v1/threads/{thread_id}/state` | Merge new values into the state |
| `clearThreadState` | `DELETE /v1/threads/{thread_id}/state` | Delete the state snapshot |
| `threadMessages` | `GET /v1/threads/{thread_id}/messages` | List messages |
| `singleMessage` | `GET /v1/threads/{thread_id}/messages/{message_id}` | Fetch one message |
| `updateThreadMessageFeedback` | `PUT /v1/threads/{thread_id}/messages/{message_id}` | Set feedback on a message |
| `deleteMessage` | `DELETE /v1/threads/{thread_id}/messages/{message_id}` | Delete one message |
| `deleteThread` | `DELETE /v1/threads/{thread_id}` | Delete a thread |

Every response has the shape `{ data, metadata }`, where `metadata` is a `ResponseMetadata`.

This page covers the three groups of data methods on the client: threads (below), [memory](#memory) and [files](#files).

## On this page

- [List and inspect threads](#list-and-inspect-threads)
- [Read and edit thread state](#read-and-edit-thread-state)
- [List and manage messages](#list-and-manage-messages)
- [Delete a thread](#delete-a-thread)
- [Validation rules](#validation-rules)
- [Examples](#examples)
- [Common errors](#common-errors)
- [Memory methods](#memory)
- [File methods](#files)
- [Next step](#next-step)

## List and inspect threads

`threads` returns a page of threads, optionally filtered by a search string. `threadDetails` returns the stored record for one thread.

### `threads`

```ts
client.threads(): Promise<ThreadsResponse>
client.threads(request: ThreadsRequest): Promise<ThreadsResponse>
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `search` | `string` | none | Search string passed to the checkpointer. |
| `offset` | `number` | none | Records to skip. Must be 0 or more. |
| `limit` | `number` | 100 | Page size. Must be above 0. The server caps it at 1000. |
| `filters` | `Filters` | none | Filter by column. Request-object form only. Sent as a JSON `filters` query parameter (at most 8192 characters); omitted when empty. |

Returns `ThreadsResponse`, with the threads at `response.data.threads`:

```ts
interface ThreadItem {
  thread_id: string;
  thread_name: string | null;
  user_id: string | null;
  metadata: Record<string, any> | null;
  updated_at: string | null;
  run_id: string | null;
}
```

`response.data` also has `has_more`, `offset` and `limit`.

```ts
// List threads with defaults, or with a request object
const first = await client.threads();
const searched = await client.threads({ search: 'paris', offset: 0, limit: 20 });
console.log(first.data.threads.length, searched.data.threads[0]?.thread_id);

// Filter by column. A bare value means equality; { op: value } picks an operator.
const pro = await client.threads({
  filters: { plan: { in: ['pro'] }, created_at: { gte: '2026-11-01T00:00:00Z' } },
});
```

`Filters` is `Record<string, FilterScalar | FilterCondition>`. Operators: `eq`, `ne`, `in`, `nin`, `like`, `ilike`, `is_null`, `gt`, `gte`, `lt`, `lte`. `in` and `nin` take arrays, `is_null` takes a boolean. The client does not check column names; the server answers 422 (`ValidationError`) for an unknown column, a wrong value type or a tenant column.

### `threadDetails`

```ts
client.threadDetails(threadId: string | number): Promise<ThreadDetailsResponse>
```

Returns the thread record at `response.data.thread_data.thread`, a `Record<string, any>`.

```ts
const response = await client.threadDetails('thread-123');
console.log(response.data.thread_data.thread);
```

## Read and edit thread state

The state snapshot holds the graph's `AgentState` for a thread. Read it with `threadState`, merge values into it with `updateThreadState`, and remove it with `clearThreadState`. The thread's messages are separate and are not touched by these calls.

### `threadState`

```ts
client.threadState(threadId: string | number): Promise<ThreadStateResponse>
```

Returns the snapshot at `response.data.state`.

```ts
const response = await client.threadState('thread-123');
console.log(response.data.state);
```

### `updateThreadState`

```ts
client.updateThreadState(
  threadId: string | number,
  config: Record<string, any>,
  state: any
): Promise<UpdateThreadStateResponse>
```

| Parameter | Type | Description |
|---|---|---|
| `threadId` | `string \| number` | The thread to update. |
| `config` | `Record<string, any>` | Config sent in the request body. Pass `{}` if you have nothing to add. |
| `state` | `any` | Partial state to merge in. |

The server merges `state` into the stored snapshot instead of replacing it. Dictionaries are deep-merged, other values overwrite, `null` values do not erase existing ones, and `context` messages are appended. The server answers 422 for `context_summary` or `execution_meta` in `state`, for `context` messages that are not user messages (a `tool` message is accepted only as `tool_result` blocks answering a pending client tool call), for `context` messages that carry tool calls, and for a value that does not match its state field type. Custom fields need the operator to list them in `runs.state_keys` (none by default; an unlisted key answers 422), except `context`, which is always allowed. Any `message_id` you send is replaced by the server. Returns the merged state at `response.data.state`.

```ts
// Merge one key into the stored state
const response = await client.updateThreadState('thread-123', {}, {
  user_preferences: { lang: 'fr' },
});
console.log(response.data.state);
```

### `clearThreadState`

```ts
client.clearThreadState(threadId: string | number): Promise<ClearThreadStateResponse>
```

Deletes the state snapshot. Returns `response.data` as `{ success, message, data }`, where `data` is a boolean.

```ts
const response = await client.clearThreadState('thread-123');
console.log(response.data.success);
```

## List and manage messages

Messages are the thread's conversation history. You can read them with search and pagination, set feedback on one, and delete single messages.

### `threadMessages`

```ts
client.threadMessages(threadId, request: { search?: string; offset?: number; limit?: number })
```

It returns `Promise<ThreadMessagesResponse>`, with the list at `response.data.messages`. `search`, `offset` and `limit` follow the same rules and defaults as `threads`.

```ts
// Search a thread's messages, 50 at a time
const response = await client.threadMessages('thread-123', {
  search: 'capital',
  offset: 0,
  limit: 50,
});
console.log(response.data.messages.length);
```

### `updateThreadMessageFeedback`

```ts
client.updateThreadMessageFeedback(
  threadId: string | number,
  messageId: string,
  feedback: Record<string, any>
): Promise<UpdateThreadMessageFeedbackResponse>
```

Sets `message.metadata.feedback` to the object you pass, replacing any earlier feedback. Nothing else on the message changes. Needs the `threads:write` permission. Returns the updated message at `response.data`, in the same shape as `singleMessage`.

The server answers HTTP 422 when `feedback` is larger than 8192 serialized bytes or nested deeper than 10 levels, 404 when the thread has no such message, and 501 when the checkpointer lacks `aupdate_message_metadata` (added in `10xgraph` 1.0).

```ts
const response = await client.updateThreadMessageFeedback('thread-123', 'msg-001', {
  rating: 'down',
  comment: 'Wrong city',
});
console.log(response.data.metadata?.feedback);
```

### `singleMessage`

```ts
client.singleMessage(threadId: string | number, messageId: string): Promise<ThreadMessageResponse>
```

Returns the message itself at `response.data`. The message ID must not be empty or whitespace.

```ts
const response = await client.singleMessage('thread-123', 'msg-001');
console.log(response.data.role, response.data.content);
```

### `deleteMessage`

```ts
client.deleteMessage(
  threadId: string | number,
  messageId: string,
  config?: Record<string, any>
): Promise<DeleteThreadMessageResponse>
```

Deletes one message. `config` is sent in the request body and defaults to `{}`. Returns `response.data` as `{ success, message, data }`.

```ts
await client.deleteMessage('thread-123', 'msg-001');
```

## Delete a thread

`deleteThread` removes the thread and cannot be undone. Use `clearThreadState` instead if you only want to drop the state snapshot.

```ts
client.deleteThread(threadId: string | number, config?: Record<string, any>): Promise<DeleteThreadResponse>
```

`config` is sent in the request body and defaults to `{}`. Returns `response.data` as `{ success, message, data }`.

```ts
await client.deleteThread('thread-123');
```

## Validation rules

The server checks these constraints and answers HTTP 422 when one fails.

| Input | Rule |
|---|---|
| `threadId` (string) | Not empty or whitespace. |
| `threadId` (number) | 1 or more. |
| `messageId` | Not empty or whitespace. |
| `offset` | 0 or more. |
| `limit` | Above 0. Values over 1000 are capped at 1000. |
| Messages and `context` you write | No tool calls. User messages only: `assistant` and `system` roles are refused, and a `tool` message must be `tool_result` blocks answering a pending client tool call. |
| State you write | No `context_summary` or `execution_meta`. Custom fields must match their state field types. |
| `feedback` | An object of at most 8192 serialized bytes and 10 levels deep. |

## Examples

### Page through every thread

```ts
import { TenxGraphClient } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });

// Yield threads page by page until a short page signals the end
async function* allThreads(pageSize = 50) {
  let offset = 0;
  while (true) {
    const response = await client.threads({ offset, limit: pageSize });
    const { threads } = response.data;
    yield* threads;
    if (threads.length < pageSize) break;
    offset += threads.length;
  }
}

for await (const thread of allThreads()) {
  console.log(thread.thread_id, thread.thread_name);
}
```

### Print a conversation

```ts
import { TenxGraphClient } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });

// Join the text blocks of each message into one line
const response = await client.threadMessages('thread-123', { offset: 0, limit: 100 });

for (const msg of response.data.messages) {
  const text = msg.content
    .filter((block) => block.type === 'text')
    .map((block) => (block as { text: string }).text)
    .join('');
  console.log(`[${msg.role}] ${text}`);
}
```

### Reset a thread

```ts
import { TenxGraphClient } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });

// Drop only the state snapshot, keep the thread and its messages
await client.clearThreadState('thread-123');

// Or delete the thread entirely
await client.deleteThread('thread-123');
```

## Common errors

| Status | Cause | Fix |
|---|---|---|
| 503 | No checkpointer is bound on the server. | Configure a checkpointer on the server. |
| 422 | A validation rule above failed, or a message carries a tool call. | Check the IDs, pagination values and message content. |

All of these surface as `TenxGraphError` with `statusCode` set. See [Errors](/docs/reference/client/client#errors).

<a id="memory"></a>

## Memory methods

The memory methods on `TenxGraphClient` store, search, read, update, delete and bulk-forget long-term memories on the server's configured store. Each memory has a type, a category and optional metadata, and you retrieve memories by similarity or, where the store supports it, a hybrid strategy. For a task-oriented walkthrough, see [Use the memory API](/docs/client/threads-and-memory#memory).

<aside class="callout callout-note" role="note"><p class="callout-title">Requires store</p>

The memory endpoints require the `store` field to be configured in `10xgraph.json`. Without a store, the server answers memory requests with status `503` ("Store is not configured").

</aside>

All endpoints live under the base path `/v1/store`. Every method also accepts `config` and `options` objects. The server forwards only `infer` and `replace_metadata` from `options` and drops the rest, and it drops server-owned `config` keys such as `user`, `user_id`, `credential` and `collection` (`RESERVED_CONFIG_KEYS`).

### Imported enums

```ts
import {
  MemoryType,
  RetrievalStrategy,
  DistanceMetric,
  MemoryOrigin,
} from '10xgraph-client';
```

#### `MemoryType`

| Value | Enum key | Use case |
|---|---|---|
| `'episodic'` | `EPISODIC` | Conversation memories and session events. |
| `'semantic'` | `SEMANTIC` | Facts, knowledge, and world-model information. |
| `'procedural'` | `PROCEDURAL` | How-to knowledge, workflows, and procedures. |
| `'entity'` | `ENTITY` | Information about specific entities (people, places, products). |
| `'relationship'` | `RELATIONSHIP` | Relationships between entities. |
| `'declarative'` | `DECLARATIVE` | Explicit facts and events recorded verbatim. |
| `'custom'` | `CUSTOM` | Custom memory types specific to your application. |

#### `RetrievalStrategy`

| Value | Description |
|---|---|
| `'similarity'` | Vector similarity search. Default for most use cases. |
| `'hybrid'` | Similarity plus keyword search. `PgVectorStore` only. |
| `'text'` | Keyword-only search. `PgVectorStore` only. |
| `'temporal'`, `'relevance'`, `'graph_traversal'` | In the enum, but no shipped store supports them: `PgVectorStore` refuses them and `QdrantStore` accepts only `'similarity'`. |

#### `DistanceMetric`

| Value | Description |
|---|---|
| `'cosine'` | Cosine similarity. Default. Best for semantic similarity in high-dimensional spaces. |
| `'euclidean'` | Euclidean distance. |
| `'dot_product'` | Dot product similarity. |
| `'manhattan'` | Manhattan (L1) distance. |

#### `MemoryOrigin`

Who wrote a memory. `TRUSTED_ORIGINS` is `[USER, SYSTEM]`. A memory with no recorded origin reads as `null`.

| Value | Enum key | Written by |
|---|---|---|
| `'user'` | `USER` | The user, through the app. |
| `'agent'` | `AGENT` | The model, through the memory tool. |
| `'tool'` | `TOOL` | A tool that saved external content. |
| `'system'` | `SYSTEM` | The developer's own code, such as seeded memory. |

---

### `storeMemory(request)`

Store a new memory entry.

**Endpoint:** `POST /v1/store/memories`

```ts
const response = await client.storeMemory({
  content: 'User prefers dark mode and monospace fonts.',
  memory_type: MemoryType.SEMANTIC,
  category: 'preferences',
  metadata: { source: 'user_settings', importance: 'high' },
});

console.log('Stored memory ID:', response.data.memory_id);
```

#### `StoreMemoryRequest`

| Field | Type | Required | Description |
|---|---|---|---|
| `content` | `string` | Yes | The text content to store as a memory. |
| `memory_type` | `MemoryType` | Yes | The type of memory. Controls how the store indexes and retrieves it. |
| `category` | `string` | Yes | Arbitrary category string for grouping related memories. |
| `metadata` | `Record<string, any>` | No | Optional key-value metadata stored alongside the memory. |
| `expires_at` | `string` | No | ISO 8601 expiry with a timezone offset, for example `2027-01-01T00:00:00Z`. The server rejects a time without an offset (422). Omit to keep the memory. |
| `config` | `Record<string, any>` | No | Optional store-level config (backend-specific). |
| `options` | `Record<string, any>` | No | Optional store-level options (backend-specific). The server forwards only `infer` and `replace_metadata`. |

#### `StoreMemoryResponse`

```ts
interface StoreMemoryResponse {
  data: {
    memory_id: string;
  };
  metadata: ResponseMetadata;
}
```

Save the `memory_id` to update or delete the memory later.

---

### `searchMemory(request)`

Search for memories by vector similarity, or a hybrid strategy where the store supports it.

**Endpoint:** `POST /v1/store/search`

```ts
const response = await client.searchMemory({
  query: 'What are the user\'s display preferences?',
  memory_type: MemoryType.SEMANTIC,
  category: 'preferences',
  limit: 5,
  retrieval_strategy: RetrievalStrategy.SIMILARITY,
  distance_metric: DistanceMetric.COSINE,
  score_threshold: 0.7,
});

for (const result of response.data.results) {
  console.log(`Score: ${result.score.toFixed(3)}, ${result.content}`);
}
```

#### `SearchMemoryRequest`

| Field | Type | Default | Description |
|---|---|---|---|
| `query` | `string` | - | The search query, at most 8,000 characters. Converted to a vector embedding by the store backend. |
| `memory_type` | `MemoryType` | none | Filter by memory type. Omitted from the request when unset, so no type filter applies. |
| `category` | `string` | none | Filter by category. Omitted from the request when unset, so no category filter applies. |
| `limit` | `number` | `10` | Maximum number of results to return. |
| `score_threshold` | `number` | none | Minimum similarity score. Results below this threshold are excluded. Omitted when unset. |
| `filters` | `Filters` | `{}` | Filter by column: `{ col: value }` or `{ col: { op: value } }`. See [Filters](#filters). |
| `retrieval_strategy` | `RetrievalStrategy` | `SIMILARITY` | Which retrieval algorithm to use. |
| `distance_metric` | `DistanceMetric` | `COSINE` | Which distance metric to use for vector search. |
| `max_tokens` | `number` | `4000` | Maximum total tokens to return across all results. At most 16000; more answers 422. |
| `origins` | `(MemoryOrigin \| null)[]` | none | Only memories written by these origins. `null` in the list also keeps memories of unknown origin. Omitted when unset. |
| `config` | `Record<string, any>` | `{}` | Store-level config. |
| `options` | `Record<string, any>` | `{}` | Store-level options. The server forwards only `infer` and `replace_metadata`. |

#### `SearchMemoryResponse`

```ts
interface SearchMemoryResponse {
  data: {
    results: MemoryResult[];
  };
  metadata: ResponseMetadata;
}

interface MemoryResult {
  id: string;
  content: string;
  score: number;              // Similarity score (0 to 1, higher is more similar)
  memory_type: string;
  metadata: Record<string, any>;
  vector: number[];           // The embedding vector (may be empty in some backends)
  user_id: string;
  thread_id: string;
  timestamp: string;          // ISO 8601 timestamp
  origin?: MemoryOrigin | string | null; // Who wrote it; null when unknown
  expires_at?: string | null; // ISO 8601 expiry; null when it does not expire
}
```

---

### `getMemory(memoryId, options?)`

Fetch a single memory by its ID. It returns the memory as a `MemoryResult` (the same shape search returns).

**Endpoint:** `POST /v1/store/memories/{memoryId}`

```ts
const response = await client.getMemory('mem-abc123');
console.log(response.data.memory.content);
console.log(response.data.memory.score);
```

#### Parameters

| Parameter | Type | Description |
|---|---|---|
| `memoryId` | `string` | The memory ID returned by `storeMemory()`. |
| `options.config` | `Record<string, any>` | Optional store-level config. |
| `options.options` | `Record<string, any>` | Optional store-level options. The server forwards only `infer` and `replace_metadata`. |

---

### `updateMemory(memoryId, content, options?)`

Replace the content of an existing memory. You can pass new metadata through `options.metadata`; the memory's type and category cannot be changed with this method.

**Endpoint:** `PUT /v1/store/memories/{memoryId}`

```ts
await client.updateMemory(
  'mem-abc123',
  'User prefers dark mode, monospace fonts, and large text size.',
  {
    metadata: { tags: ['display', 'accessibility'], revised: true },
  }
);
```

#### Parameters

| Parameter | Type | Description |
|---|---|---|
| `memoryId` | `string` | The memory ID. |
| `content` | `string` | The new text content. Replaces the previous content. |
| `options.config` | `Record<string, any>` | Optional store-level config. |
| `options.options` | `Record<string, any>` | Optional store-level options. The server forwards only `infer` and `replace_metadata`. |
| `options.metadata` | `Record<string, any>` | Updated metadata. Sent as `{}` when omitted. Whether it merges with or replaces existing metadata depends on the store backend. |
| `options.expires_at` | `string` | New ISO 8601 expiry with a timezone offset. Omit to leave it unchanged. |

#### `UpdateMemoryResponse`

```ts
interface UpdateMemoryResponse {
  data: {
    success: boolean;
    data: Record<string, any>;
  };
  metadata: ResponseMetadata;
}
```

---

### `deleteMemory(memoryId, options?)`

Delete a memory by ID.

**Endpoint:** `DELETE /v1/store/memories/{memoryId}`

```ts
const response = await client.deleteMemory('mem-abc123');
console.log('Deleted:', response.data.success);
```

#### Parameters

| Parameter | Type | Description |
|---|---|---|
| `memoryId` | `string` | The memory ID. |
| `options.config` | `Record<string, any>` | Optional store-level config. |
| `options.options` | `Record<string, any>` | Optional store-level options. The server forwards only `infer` and `replace_metadata`. |

#### `DeleteMemoryResponse`

```ts
interface DeleteMemoryResponse {
  data: {
    success: boolean;
    data: string;
  };
  metadata: ResponseMetadata;
}
```

---

### `listMemories(options?)`

List stored memories, up to a limit that defaults to 100. It returns `response.data.memories`, an array of `MemoryResult`, plus `has_more` and `next_offset` for paging.

**Endpoint:** `POST /v1/store/memories/list`

```ts
const response = await client.listMemories({ limit: 100 });

console.log(`Found ${response.data.memories.length} memories`);
for (const mem of response.data.memories) {
  console.log(`[${mem.memory_type}] ${mem.content.slice(0, 80)}`);
}

// Next page
if (response.data.has_more) {
  const next = await client.listMemories({ limit: 100, offset: response.data.next_offset ?? 0 });
}
```

#### Parameters

| Parameter | Type | Description |
|---|---|---|
| `options.limit` | `number` | Maximum number of memories to return. Default `100`, at most `1000`. |
| `options.offset` | `number` | Memories to skip, for paging. Pass `next_offset` from the previous page. Needs `10xgraph-api` with paging support. At most 100000. |
| `options.filters` | `Filters` | Filter by column. See [Filters](#filters). Omitted when empty. |
| `options.origins` | `(MemoryOrigin \| null)[]` | Only memories written by these origins. `null` in the list also keeps memories of unknown origin. |
| `options.config` | `Record<string, any>` | Optional store-level config. |
| `options.options` | `Record<string, any>` | Optional store-level options. The server forwards only `infer` and `replace_metadata`. |

---

### `forgetMemories(options?)`

Bulk-delete memories matching a type, category or metadata filter. It is one request instead of a `deleteMemory()` call per memory. Only the fields you pass are sent. The server applies every field you pass; with none, all of your memories are deleted. With `PgVectorStore`, `filters` on a tenant column or `user_id` is rejected (422).

**Endpoint:** `POST /v1/store/memories/forget`

```ts
// Delete all episodic memories in the 'session_temp' category
await client.forgetMemories({
  memory_type: MemoryType.EPISODIC,
  category: 'session_temp',
});

// Delete memories matching custom filters
await client.forgetMemories({
  filters: { expired: true },
});
```

A failed `forgetMemories()` call throws a `TenxGraphError` subclass (for example `ValidationError` for 422).

#### Parameters

| Parameter | Type | Description |
|---|---|---|
| `options.memory_type` | `MemoryType` | Filter by memory type. |
| `options.category` | `string` | Filter by category. |
| `options.filters` | `Filters` | Filter by column. See [Filters](#filters). |
| `options.config` | `Record<string, any>` | Optional store-level config. |
| `options.options` | `Record<string, any>` | Optional store-level options. The server forwards only `infer` and `replace_metadata`. |

#### `ForgetMemoriesResponse`

```ts
interface ForgetMemoriesResponse {
  data: {
    success: boolean;
    data: Record<string, any>;
  };
  metadata: ResponseMetadata;
}
```

---

### Filters

`searchMemory()`, `listMemories()` and `forgetMemories()` accept `filters`, and so does `threads()`. A filter is `{ column: value }` for equality, or `{ column: { op: value, ... } }`. Operators: `eq`, `ne`, `in`, `nin`, `like`, `ilike`, `is_null`, `gt`, `gte`, `lt`, `lte`. `in` and `nin` take arrays, `is_null` takes a boolean. Several operators on one column are combined.

```ts
import type { Filters } from '10xgraph-client';

const filters: Filters = {
  plan: { in: ['pro'] },
  created_at: { gte: '2026-11-01T00:00:00Z' },
};

const found = await client.searchMemory({ query: 'dark mode', filters });
const page = await client.listMemories({ limit: 50, filters });
await client.forgetMemories({ filters: { plan: { in: ['trial'] } } });
```

The client does not check column names or value types. The server validates them and answers 422 with a safe message for an unknown column, a wrong type or a tenant column. The exported types are `Filters`, `FilterCondition`, `FilterOperator` and `FilterScalar`.

---

### Complete example: memory-enhanced agent

This example searches memory before each call, passes the hits to the agent as a system message, then stores the question as an episodic memory. It assumes a running server with a configured store.

```ts title="memory-agent.ts"
import {
  TenxGraphClient,
  Message,
  MemoryType,
  RetrievalStrategy,
} from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });

// Before invoking the agent, retrieve relevant past memories
async function invokeWithMemory(userInput: string) {
  // 1. Search for relevant context
  const memories = await client.searchMemory({
    query: userInput,
    memory_type: MemoryType.SEMANTIC,
    limit: 3,
    score_threshold: 0.6,
    retrieval_strategy: RetrievalStrategy.SIMILARITY,
  });

  // 2. Build a system prompt with context
  const context = memories.data.results
    .map(r => `- ${r.content}`)
    .join('\n');

  const systemMsg = Message.text_message(
    `You are a helpful assistant. Relevant context from memory:\n${context}`,
    'system'
  );

  // 3. Invoke the agent
  const result = await client.invoke([
    systemMsg,
    Message.text_message(userInput),
  ]);

  // 4. Store the interaction as an episodic memory
  await client.storeMemory({
    content: `User asked: "${userInput}"`,
    memory_type: MemoryType.EPISODIC,
    category: 'conversations',
  });

  return result;
}

const result = await invokeWithMemory('What theme should the dashboard use?');
console.log(result.messages);
```

---

### Common errors

Failed requests throw `TenxGraphError` (or a subclass such as `ValidationError`) with a `statusCode`. See [Client errors](/docs/reference/client/client#errors) for the full error class.

| Error | Cause | Fix |
|---|---|---|
| status `404` | Memory not found (wrong ID or already deleted). | Check the ID returned by `storeMemory()`. |
| status `422` | `searchMemory()` was called with an empty `query`, a `query` over 8,000 characters, `limit` outside 1 to 100, or `storeMemory()` or `updateMemory()` was given string `content` over 100,000 characters. | Pass a non-empty query within the limits, and shorten or split long content. |
| status `503` | Store not configured or unavailable. | Check the `store` field in `10xgraph.json` and the store backend status. |

---

### What you learned

- Use `MemoryType` to categorize memories and filter on it when searching.
- `searchMemory()` with `RetrievalStrategy.SIMILARITY` performs vector search, so the store must support embeddings.
- `listMemories()` returns up to `limit` memories (default 100). Pass `offset` and follow `has_more` and `next_offset` to read further pages.
- `forgetMemories()` bulk-deletes by type, category or filter.

### Next step

See [Files](#files) to learn how to upload and reference media files in multimodal messages.

<a id="files"></a>

## File methods

The file methods on `TenxGraphClient` upload binary files to the server, then fetch the file, its metadata or a usable access URL. An upload returns a `file_id` and a `url` that you place in a `MediaRef` inside an `ImageBlock`, `AudioBlock` or `DocumentBlock`. For the task-oriented walkthrough, see [Files and multimodal](/docs/client/media).

**Package:** `10xgraph-client`  
**Import:** `import { TenxGraphClient } from '10xgraph-client';`

### Upload flow

1. Call `uploadFile(file)` with a `File`, `Blob`, or `{ data: Blob; filename: string }` object.
2. Receive a `file_id` and a `url` in the response.
3. Embed the access URL (or `file_id`) inside a `MediaRef` in the appropriate content block.
4. Send the message containing the block via `invoke()` or `stream()`.

---

### `uploadFile(file)`

Upload a file to the server.

**Endpoint:** `POST /v1/files/upload`

```ts
// From a browser file input
const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
const file = input.files![0];
const response = await client.uploadFile(file);

// From a Blob with a custom filename
const blob = new Blob([imageBytes], { type: 'image/png' });
const response = await client.uploadFile({ data: blob, filename: 'screenshot.png' });
```

#### Accepted input types

| Type | How file is named |
|---|---|
| `File` | Uses `file.name` automatically. |
| `Blob` | Fallback filename `'upload'` is used. Specify `{ data: blob, filename: '...' }` if the name matters. |
| `{ data: Blob; filename: string }` | Uses the `filename` field. |

#### `FileUploadResponse`

```ts
interface FileUploadResponse {
  data: {
    file_id: string;           // Unique identifier for the uploaded file
    mime_type: string;         // Detected MIME type (e.g. 'image/jpeg')
    size_bytes: number;        // File size in bytes
    filename: string;          // Name as stored on the server
    extracted_text: string | null; // Text extracted from documents, or null
    url: string;               // Access URL, use this in MediaRef
    direct_url?: string | null;       // Direct URL (e.g. S3 presigned URL) if cloud-backed
    direct_url_expires_at?: number | null; // Unix timestamp (seconds) when direct_url expires
  };
  metadata?: {
    request_id: string;
    timestamp: string;
    message: string;
  };
}
```

**Use the response in a message:**

```ts
const upload = await client.uploadFile(imageFile);

// Reference by URL (simplest)
const imageBlock = new ImageBlock(
  new MediaRef('url', upload.data.url),
  'Uploaded image'
);

// Reference by file_id (more portable; the server resolves the URL)
const mediaRef = new MediaRef('file_id');
mediaRef.file_id = upload.data.file_id;
mediaRef.mime_type = upload.data.mime_type;

const imageMsg = new Message('user', [
  new TextBlock('What is in this image?'),
  new ImageBlock(mediaRef),
]);

const result = await client.invoke([imageMsg]);
```

---

### `getFile(fileId)`

Download a file by its `file_id`. Returns a raw `Blob`.

**Endpoint:** `GET /v1/files/{fileId}`

```ts
const blob = await client.getFile('file-abc123');
const url = URL.createObjectURL(blob);
// Render in an <img> tag or download
```

#### Parameters

| Parameter | Type | Description |
|---|---|---|
| `fileId` | `string` | The file ID returned by `uploadFile()`. |

---

### `deleteFile(fileId)`

Delete a stored file and its metadata. The call needs the `files:delete` permission. The uploader may delete the file, and so may a caller whose reach (`tenant` or `all`) covers it.

**Endpoint:** `DELETE /v1/files/{fileId}`

```ts
const res = await client.deleteFile('file-abc123');
console.log(res.data.deleted); // true
```

#### Parameters

| Parameter | Type | Description |
|---|---|---|
| `fileId` | `string` | The file ID returned by `uploadFile()`. |

#### `DeleteFileResponse`

```ts
interface DeleteFileResponse {
  data: { file_id: string; deleted: boolean };
  metadata: ResponseMetadata;
}
```

The server returns `404` ("File not found") when the file does not exist or is outside the caller's reach, and the client throws. The uploader, or a caller whose reach (`tenant` or `all`) covers the file, may delete it. You rarely need this call: the server also deletes uploaded files when the last message or thread that references them is deleted (see [Delete a file and file lifecycle](/docs/serve/call-your-agent#files)).

---

### `getFileInfo(fileId)`

Fetch metadata about a stored file without downloading its contents.

**Endpoint:** `GET /v1/files/{fileId}/info`

```ts
const info = await client.getFileInfo('file-abc123');
console.log(info.data.mime_type);       // 'application/pdf'
console.log(info.data.size_bytes);      // 204800
console.log(info.data.extracted_text);  // Extracted text, or null
```

#### `FileInfoResponse`

```ts
interface FileInfoResponse {
  data: {
    file_id: string;
    mime_type: string;
    size_bytes: number;
    filename?: string | null;
    extracted_text: string | null;
    direct_url?: string | null;
    direct_url_expires_at?: number | null;
  };
  metadata?: ResponseMetadata;
}
```

---

### `getFileAccessUrl(fileId)`

Get the best access URL for a file. For cloud-backed storage (S3, GCS, Azure) this returns a time-limited signed URL. For local or memory-backed storage it returns the normal API file route.

**Endpoint:** `GET /v1/files/{fileId}/url`

```ts
const result = await client.getFileAccessUrl('file-abc123');
console.log(result.data.url);             // The best URL to use right now
console.log(result.data.expires_at);      // Unix timestamp (seconds), or null if permanent
console.log(result.data.mime_type);
```

#### `FileAccessUrlResponse`

```ts
interface FileAccessUrlResponse {
  data: {
    file_id: string;
    url: string;
    expires_at?: number | null;  // Unix timestamp in seconds; null = no expiry
    mime_type: string;
  };
  metadata?: ResponseMetadata;
}
```

<aside class="callout callout-tip" role="note"><p class="callout-title">Refreshing signed URLs</p>

If you display a file in the UI and the user might have the page open for a long time, poll `getFileAccessUrl()` before rendering to ensure the URL has not expired. The expires_at field is a Unix timestamp in seconds, so compare it with `Math.floor(Date.now() / 1000)`.

</aside>

---

### `getMultimodalConfig()`

Fetch the server's multimodal configuration: which storage backend is active, the max upload size, and how documents are handled.

**Endpoint:** `GET /v1/config/multimodal`

```ts
const config = await client.getMultimodalConfig();
console.log(config.data.media_storage_type);  // 'memory' | 'local' | 'cloud'
console.log(config.data.media_max_size_mb);   // 25 by default (MEDIA_MAX_SIZE_MB)
console.log(config.data.document_handling);   // 'extract_text' | 'pass_raw' | 'skip'
```

#### `MultimodalConfigResponse`

```ts
interface MultimodalConfigResponse {
  data: {
    media_storage_type: string;   // Storage backend identifier
    media_max_size_mb: number;    // Maximum file size in megabytes
    document_handling: string;    // 'extract_text' | 'pass_raw' | 'skip'
  };
  metadata?: ResponseMetadata;
}
```

---

### Supported MIME types

By default the server accepts any content type. An operator can restrict uploads with the `MEDIA_ALLOWED_CONTENT_TYPES` setting (comma-separated entries such as `image/*,application/pdf`); a rejected type returns status `415`. Separately, the graph can only use types that the underlying LLM supports. Typical choices:

| Category | MIME types |
|---|---|
| Images | `image/jpeg`, `image/png`, `image/gif`, `image/webp` |
| Audio | `audio/mpeg`, `audio/wav`, `audio/ogg`, `audio/webm` |
| Video | `video/mp4`, `video/webm` |
| Documents | `application/pdf`, `text/plain`, `text/markdown` |

Call `getMultimodalConfig()` to confirm the active storage settings and size limit before uploading.

---

### Complete example: image Q&A

```ts
import {
  TenxGraphClient,
  Message,
  ImageBlock,
  TextBlock,
  MediaRef,
} from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });

async function askAboutImage(imageFile: File, question: string) {
  // 1. Upload the image
  const upload = await client.uploadFile(imageFile);

  // 2. Build a multimodal message
  const userMsg = new Message('user', [
    new TextBlock(question),
    new ImageBlock(
      new MediaRef('url', upload.data.url),
      imageFile.name
    ),
  ]);

  // 3. Invoke and return the answer
  const result = await client.invoke([userMsg]);
  const answer = result.messages
    .filter(m => m.role === 'assistant')
    .flatMap(m => m.content)
    .filter(b => b.type === 'text')
    .map(b => (b as any).text)
    .join('');

  return answer;
}
```

---

### Common errors

| Error | Cause | Fix |
|---|---|---|
| `TenxGraphError` with `statusCode` `413` | File exceeds `media_max_size_mb`. | Check `getMultimodalConfig()` and reduce file size. |
| `TenxGraphError` with `statusCode` `415` | The server restricts content types and yours is not allowed, or the file's bytes do not match its declared type. | Upload an allowed type with the right `Content-Type`, or ask the operator to adjust `MEDIA_ALLOWED_CONTENT_TYPES`. |
| `NotFoundError` (`statusCode` `404`) | `file_id` not found, or outside the caller's reach. | Re-upload the file or check the ID. |
| `PermissionError` (`statusCode` `403`) on `deleteFile()` | The caller's role lacks the `files:delete` permission. | Ask the operator to grant it. |
| Signed URL expired | `expires_at` is in the past. | Call `getFileAccessUrl()` to refresh the URL. |

---

### What you learned

- `uploadFile()` accepts `File`, `Blob`, or `{ data, filename }`. It returns a `file_id` and `url`.
- Reference uploaded files in messages via `MediaRef('url', url)` or `MediaRef('file_id')` with `file_id` set.
- `getFileAccessUrl()` refreshes cloud-backed signed URLs; the expiry is a Unix timestamp in seconds.
- `getMultimodalConfig()` tells you the storage backend and max file size.

### Next step

See [`reference/client/auth`](/docs/reference/client/client#auth) to learn how to configure authentication for the client.

## Next step

For long-term memories that outlive a single thread, see the [Memory reference](#memory).
