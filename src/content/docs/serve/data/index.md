---
title: Data and state
description: "Where 10xGraph keeps agent state: thread checkpoints, long-term memory and the API cache store, and how Postgres and Redis back each one in production."
section: "Serve & operate"
group: "Data and state"
order: 200
updated: "2026-12-23"
faq:
  - q: "Do I need Redis?"
    a: "Not for one process in development. The default memory store is per process. Use Redis when you run several workers or pods, or the worker for background jobs, so they share locks, counters and revocations."
  - q: "What happens if Redis goes down?"
    a: "It depends on the feature. Token revocation fails closed with 503, and an unreachable cache store refuses to boot when revocation is on. Rate limiting allows requests by default (fail_open true) and denies with 503 when you set it to false."
---

This section covers where 10xGraph keeps agent state: checkpoints for threads, long-term memory, shared server state and the databases behind them. Use Postgres and Redis by default, SQLite for local work, and any database through BaseCheckpointer, BaseStore and BaseCacheStore.

Reference: [BaseCheckpointer](/docs/reference/python/checkpointers) · Source: [base_checkpointer.py](https://github.com/10xGraph/10xGraph/blob/main/tenxgraph/storage/checkpointer/base_checkpointer.py)

Reference: [BaseStore](/docs/reference/python/memory-stores) · Source: [base_store.py](https://github.com/10xGraph/10xGraph/blob/main/tenxgraph/storage/store/base_store.py)

Reference: [BaseCacheStore](/docs/reference/api-cli/configuration#cache-store) · Source: [base.py](https://github.com/10xGraph/10xgraph-api/blob/main/tenxgraph_api/src/app/core/cache_store/base.py)

## In this section

- [Checkpointing and threads](/docs/serve/data/checkpointing): How threads, checkpoints and state history work.
- [Checkpointer internals](/docs/serve/data/checkpointing#hot-and-cold-state): How PgCheckpointer keeps hot state in Redis and durable state in Postgres.
- [Long-term memory](/docs/build/memory): How the memory store, search and agent-level memory fit together.
- [Set up checkpointing](/docs/serve/data/checkpointing#set-up): Choose and configure a checkpointer for state persistence, from development to production.
- [Durability and concurrency](/docs/serve/data/checkpointing#durability-and-concurrency): Thread isolation, state history, optimistic concurrency, and idempotent tool calls.
- [Memory store](/docs/build/memory#set-up-a-store): Use PgVectorStore and QdrantStore for long-term memory and enable agent-level memory with MemoryConfig.
- [PgVectorStore](/docs/build/memory#pgvectorstore): Keep long-term memory and RAG in the same Postgres as your checkpointer.
- [Memory tools](/docs/build/memory#memory-tools): Give an agent tools to save, search and forget memories.
- [Cache store](#cache-store): What the API server keeps in its cache store, which backend to use, and how each feature behaves when the store fails.
- [Postgres and Redis](/docs/serve/data/checkpointing#postgres-and-redis): Set up PgCheckpointer for durable, resumable agent threads, with schema, pooling and operations.
- [Bring your own database](/docs/serve/data/your-database): The storage classes behind a 10xGraph server and how to plug in a custom one.
- [Backup and restore](/docs/serve/data/your-database#backup-and-restore): What 10xGraph persists and how to back up, restore or roll back a running deployment safely.

<a id="cache-store"></a>
## The API cache store

The API keeps everything it must share between its own processes in one object, the **cache store**. It is separate from the checkpointer and the long-term store: those hold your data, and the cache store holds short-lived coordination state.

### What it holds

- **Run locks and caps**: the per-thread run lock, and the limits on runs and WebSocket connections per user.
- **Idempotency**: the state the server uses to recognize a repeated request.
- **Token revocation**: revoked tokens and users, checked on every permission check and during long sessions.
- **Rate-limit counters**: one window per key (by IP, user or global).
- **Background task state**: status records, cancel flags and schedules for the [worker](/docs/serve/jobs).

### Memory, Redis or custom

You pick the store with `cache_store.type`:

| Type | Use it for | Shared between processes |
| --- | --- | --- |
| `memory` (default) | Development and a single process | No, each process has its own |
| `redis` | Production with several workers or pods. Valkey, Dragonfly and KeyDB work through the URL. | Yes |
| `custom` | A backend that does not speak the Redis protocol; `path` points to a `BaseCacheStore` | Depends on your backend |

Reference: [BaseCacheStore](/docs/reference/api-cli/configuration#cache-store) · Source: [base.py](https://github.com/10xGraph/10xgraph-api/blob/main/tenxgraph_api/src/app/core/cache_store/base.py)

With `memory`, a lock taken in one process is invisible to another, a rate limit of 100 requests becomes 100 per process, and a revocation applies only where it was made. The Redis URL comes from `cache_store.url` or the `REDIS_URL` environment variable. `REDIS_URL` alone does not select Redis; set the type. The Full setup writes rate limiting and token revocation with a memory store by default; it writes a Redis store with `--storage postgres`, `--storage postgres-memory` or `--worker`.

### When the store fails

- **Token revocation** fails closed: a store error answers 503, and a store that is unreachable at boot refuses to start.
- **Rate limiting** follows `cache_store.rate_limit.fail_open`. The default is `true`, which lets requests through during an outage. Set it to `false` to answer 503 instead.
- **A type `redis` without the `redis` package** refuses to boot.

Choose these on purpose: fail open favors availability, fail closed favors enforcement.

### Next steps

- [Configure the server](/docs/serve/run#configure): the `cache_store` key, `rate_limit` and `token_revocation`.
- [Extension points](/docs/build/dependency-injection#extension-points): the `BaseCacheStore` contract.
- [Serving agents](/docs/serve#how-serving-works): where rate limiting fits in the request path.
