---
title: "Bring your own backend, backup and restore"
seoTitle: "Custom checkpointer, store and cache store"
description: "The storage classes behind a 10xGraph server, how to plug in a custom one, the BaseCacheStore contract, and how to back up and restore the Postgres state."
section: "Serve & operate"
group: "Data and state"
order: 220
label: "Bring your own database"
updated: "2026-12-23"
faq:
  - question: "Do I need a custom cache store to use Valkey, Dragonfly or KeyDB?"
    answer: "No. They speak the Redis protocol, so set `cache_store.type` to `redis` and point `cache_store.url` (or REDIS_URL) at them and RedisCacheStore works. Write a BaseCacheStore only for a store that does not speak the Redis protocol."
  - question: "Which Redis eviction policy is safe?"
    answer: "noeviction or a volatile-* policy. Any other policy can drop a lock or a revocation before its TTL, which lets two workers run the same thread."
  - question: "Can the server start if the cache store is down?"
    answer: "Yes, unless a fail-closed feature uses it: token_revocation is on, or rate_limit is on with fail_open set to false. Otherwise the server logs one warning and starts, with locks and caps per process."
  - question: "What happens if I restore an old Postgres backup with Redis still running?"
    answer: "The Redis cache can hold state newer than the restored database. Postgres is the source of truth and a failed version check invalidates the cache entry, but clear the checkpointer cache keys before restoring so no stale entries survive."
  - question: "Can I restore a single thread without a full restore?"
    answer: "Yes. Restore the dump into a scratch database, then copy that thread's rows from the thread tables into production using SQL."
  - question: "How often should I test my restore process?"
    answer: "At least quarterly, or before any schema-changing release."
---

A 10xGraph server keeps its state in three places, and each one is an abstract class you can replace. This page lists them, shows how to select a custom one, documents the rules a replacement must keep, and ends with how to back up and restore the state they hold. The default for each is enough for most deployments; read on when your infrastructure is different, for example a database the built-in classes do not cover.

Valkey, Dragonfly and KeyDB speak the Redis protocol, so you do not need any of this for them: set `cache_store.type` to `redis` and point its URL at the server, and the built-in classes work.

## The three classes

| Class | Package | Default | Holds |
|---|---|---|---|
| `BaseCheckpointer` | `10xgraph` | `PgCheckpointer` (Postgres plus its own Redis hot cache) | Threads, messages and state |
| `BaseStore` | `10xgraph` | `PgVectorStore` or `QdrantStore` | Long-term memory |
| `BaseCacheStore` | `10xgraph-api` | `InMemoryCacheStore`; `RedisCacheStore` with `cache_store.type` `redis` | Everything the API shares between workers |

Each of the three has an abstract `aping()`. The server calls it at startup and on `/health/ready`, so a replacement tells the server whether it is usable in the same way as a built-in.

### What the cache store backs

| Feature | What it keeps | If the store raises an error |
|---|---|---|
| Per-thread run lock | A timed slot, limit 1 | Falls back to a per-process lock and logs a warning |
| Run cap (`runs.max_concurrent_per_user`) | Timed slots | Falls back to a per-process count |
| WebSocket caps (`websocket.max_connections`, `max_connections_per_user`) | Timed slots | Falls back to a per-process count |
| Idempotency | The running lease and the stored records | Fails open |
| Token revocation | Keys with a TTL; a per-user cutoff that only moves forward | Fails closed: the request gets `503` |
| Rate limiting | Timed slots that are never released | Follows `rate_limit.fail_open` (default `true`); `false` answers `503` `RATE_LIMIT_UNAVAILABLE` with `Retry-After: 5` |

## Select a custom backend

The checkpointer, store and media store are passed to `compile()` in your graph module. The server does not read the `checkpointer` or `store` keys to build them for you (see [Configure the server](/docs/serve/run#configure)):

```python title="graph/agent.py"
app = graph.compile(checkpointer=MyCheckpointer(), store=MyStore())
```

The cache store is the one backend chosen by the `cache_store` object in `10xgraph.json`. Its `type` picks the store:

1. `"memory"` (the default, also when `cache_store` is absent): `InMemoryCacheStore`, correct for one process only.
2. `"redis"`: `RedisCacheStore`. `url` is optional: empty uses the `REDIS_URL` environment variable, and a value you set (a literal or `${VAR}`) wins.
3. `"custom"`: your own store. `path` is a `module:attr` path to a `BaseCacheStore` instance, or a zero-argument factory (a class or function) that returns one.

Reference: [BaseCacheStore](/docs/reference/api-cli/configuration#cache-store) · Source: [base.py](https://github.com/10xGraph/10xgraph-api/blob/main/tenxgraph_api/src/app/core/cache_store/base.py)

`REDIS_URL` alone never selects Redis.

```json title="10xgraph.json"
{
  "agent": "graph.agent:app",
  "cache_store": {
    "type": "custom",
    "path": "graph.cache:store"
  }
}
```

```python title="graph/cache.py"
from my_company.cache import MyCacheStore

store = MyCacheStore("https://cache.internal")
```

The server logs one INFO line at boot that names the store and the config key it came from, for example `Cache store: RedisCacheStore (cache_store.url, localhost:6379)`. A store can add its own endpoint to that line by implementing `describe()`, which returns a string such as `host:port` and never credentials.

## The `aping()` rules

All three classes use the same pattern:

- Return when the backend is reachable and usable. Raise any exception when it is not.
- Be read-only and cheap. The server may call it on every readiness probe, which is every few seconds. Do not write data, create tables or take locks.
- An in-process implementation just returns.

`PgCheckpointer.aping()` is the reference: it runs `SELECT 1`, raises `RuntimeError` when the recorded schema version is older than the code expects, and pings its own Redis. It never creates the schema; the server runs `asetup()` at boot.

`aping()` is abstract on `BaseCheckpointer`, `BaseStore` and `BaseCacheStore`. A subclass without it raises `TypeError` when created.

What a failed ping does:

| Component | Fatal at startup | Fails `/health/ready` |
|---|---|---|
| Checkpointer | Yes | Yes |
| Store (when one is bound) | Yes | Yes |
| Cache store | Only when a fail-closed feature uses it: `cache_store.token_revocation` is on, or `cache_store.rate_limit` is on with `fail_open` set to `false` | Under the same rule |

When the cache store is down and no fail-closed feature uses it, the server logs one WARNING and starts, with locks and caps per process. The readiness response then reports `"cache": "fail"` and still answers `200`. See [Ping and health](/docs/reference/rest-api/overview#health-check) and the [startup check](/docs/serve/deploy/production-checklist#startup-check).

## The `BaseCacheStore` contract

Two primitives cover every feature above. **Timed slots** (`acquire`, `renew`, `release`) are a set of expiring slots per key, capped at `limit`. A lock is a slot set with `limit=1`; a rate limit is a slot set whose slots are never released and expire after the window. **Keys with a TTL** (`get`, `set`, `delete`) hold values such as idempotency records and revocations.

The full method list, the `SlotResult` fields and the rules an implementation must keep (atomic `acquire`, no early TTL expiry, one key per call, raise on errors) are in the [cache store reference](/docs/reference/api-cli/configuration#cache-store). The contract test suite checks them.

### Built-in stores

`RedisCacheStore` uses Lua scripts on sorted sets for the slots, `SET` with `PX` for values, and a small script for `if_greater`. It applies `REDIS_KEY_PREFIX` and keeps the Redis key layouts of earlier releases, except for the rate limiter, which uses the `10xgraph:ratelimit2` namespace. Its connection limits come from the `REDIS_*` settings; see the [environment reference](/docs/reference/api-cli/configuration#environment-variables).

`InMemoryCacheStore` keeps everything in one process. It is correct for a single worker and wrong for several: locks, caps and revocations do not cross processes. To bound memory it caps slot keys at 50,000 and plain values at 10,000 and evicts the least recently used entry at the cap, with a warning. That is its one exception to "TTLs are never dropped early". It never evicts lease keys (`concurrency:`) or revocation keys (`revoked:`) while they are live, so a lock or a revoked token cannot disappear.

## A minimal skeleton

This skeleton shows the shape. The comments say what each method must do on your backend.

```python title="my_company/cache.py"
from typing import Literal

from tenxgraph_api import BaseCacheStore, SlotResult


class MyCacheStore(BaseCacheStore):
    def __init__(self, url: str) -> None:
        self._url = url
        self._client = ...  # your async client

    async def aping(self) -> None:
        # Read-only and cheap: one round trip. Raise if the backend does not answer.
        ...

    async def now(self) -> float:
        # The backend's own clock, not time.time() on this pod.
        ...

    async def acquire(self, key: str, limit: int, ttl: float) -> SlotResult:
        # One atomic step: drop expired slots, count live ones, add a slot only if
        # count < limit. Never add on denial. Return the count after the call, the
        # oldest live expiry on the store's clock, and the new slot id when granted.
        ...

    async def renew(self, key: str, slot_id: str, ttl: float) -> bool:
        # Move the expiry of a slot that still exists. Return False if it is gone.
        ...

    async def release(self, key: str, slot_id: str) -> None:
        # Remove the slot; a missing slot is fine.
        ...

    async def get(self, key: str) -> bytes | None:
        ...

    async def set(
        self,
        key: str,
        value: bytes,
        ttl: float | None,
        mode: Literal["always", "if_absent", "if_greater"] = "always",
    ) -> bool:
        # "if_absent": write only if missing. "if_greater": atomic compare of two
        # decimal numbers. Return True when you wrote.
        ...

    async def delete(self, key: str) -> None:
        ...

    def describe(self) -> str | None:
        return "cache.internal:443"  # no credentials

    async def aclose(self) -> None:
        ...
```

Select it with `"cache_store": {"type": "custom", "path": "my_company.cache:store"}` as shown above. `store` can be an instance or a function that takes no arguments and returns one.

## Test it with the contract suite

`tenxgraph_api.testing.cache_store_contract` ships the checks the built-in stores pass: `aping`, the slot limit, 50 concurrent `acquire` calls granting exactly the limit, `release` and `renew`, slot expiry, `get`, `set` and `delete` with all three modes (including 50 concurrent `if_greater` writes leaving the maximum), the clock, and keys with odd characters. Each check opens its own store from your factory, works under its own keys and closes the store, so it is safe to run against a shared server.

As a pytest mixin, subclass `CacheStoreContract` and implement `make_store()`:

```python title="tests/test_my_cache.py"
from tenxgraph_api.testing.cache_store_contract import CacheStoreContract

from my_company.cache import MyCacheStore


class TestMyCacheStore(CacheStoreContract):
    def make_store(self):
        return MyCacheStore("https://cache.internal")
```

Or call it from any async code:

```python
from tenxgraph_api.testing.cache_store_contract import run_cache_store_contract

await run_cache_store_contract(lambda: MyCacheStore("https://cache.internal"))
```

`make_store()` and the factory can return a store or an awaitable of one. A failed check raises `AssertionError`. The timing checks use TTLs of a few hundred milliseconds, so the store must answer well within that.

## Custom checkpointers and stores

A custom `BaseCheckpointer` implements every abstract async method, including `aping()`, and `aget_thread_owner` when auth is on. A custom `BaseStore` implements its methods and `aping()`. Both are passed to `compile()`. Implement the cache methods (`aput_cache_value`, `aget_cache_value`, `aclear_cache_value`) too when the server runs more than one worker: a stop sent to another worker reaches the run only through them. The method lists are in the [checkpointer reference](/docs/reference/python/checkpointers#writing-a-custom-checkpointer) and the [store reference](/docs/reference/python/memory-stores), and [Extension points](/docs/build/dependency-injection#extension-points) shows where every extension class is wired.

Reference: [BaseCheckpointer](/docs/reference/python/checkpointers) · Source: [base_checkpointer.py](https://github.com/10xGraph/10xGraph/blob/main/tenxgraph/storage/checkpointer/base_checkpointer.py)

Reference: [BaseStore](/docs/reference/python/memory-stores) · Source: [base_store.py](https://github.com/10xGraph/10xGraph/blob/main/tenxgraph/storage/store/base_store.py)

<a id="backup-and-restore"></a>
## Back up and restore your data

Whichever backend you run, Postgres holds the durable state. This section covers what to back up, how to restore or roll back a running deployment, and how to delete data.

### What is durable and what is not

10xGraph persists agent conversations and execution state across two storage layers, each serving a different purpose.

For how durable state supports restarts and multiple replicas, see [scaling and reliability](/docs/serve/platform/performance).

| Layer | Contents | Durable | Back up |
| --- | --- | --- | --- |
| **Postgres** | Threads, state, messages, tool-execution ledger, schema version | Yes | **Yes** |
| **Redis** | Checkpointer hot cache of recent state, default TTL 24h. If it is also your API cache store: token revocations, rate-limit counters, run locks, idempotency state | Cache: no. Cache store: revocations are lost on a flush | Cache: no. Cache store: snapshot it if you need to keep revocations |
| **Vector store** (PgVectorStore, Qdrant) | Long-term memories | PgVectorStore: yes, in your Postgres (back it up like any table). Qdrant: in that system | Yes, with the database's or that system's own tooling |
| **Media store** | Uploaded files | Depends on backend | Yes, if local disk |

### The cache and the version guard

Redis is a read-through cache in front of Postgres, not a second source of truth. It holds the most recent state for each thread and expires entries after 24 hours by default. If Redis disappears, the next read refills it from Postgres: no data loss, only latency.

However, restoring Postgres from an older snapshot while Redis and workers are still running is unsafe. Each state row has a per-thread `version` that increases on every write, and writes are compare-and-swap: a write that expected a version the database no longer has is rejected with `StaleStateError` (HTTP 409 from the API). Reads of the latest state come from Postgres, and the checkpointer drops the cached entry when it hits a conflict. Even so, a run that started before the restore can fail, and cached entries can still reflect pre-restore state until they expire.

Flush the checkpointer cache before restoring. The checkpointer writes its cache keys under `state_cache:` and `generic_cache:` (with the `redis_key_prefix` option in front, if you set one). Delete only those, so nothing else in Redis is touched:

```bash
redis-cli -u "$REDIS_URL" --scan --pattern 'state_cache:*' | xargs -r redis-cli -u "$REDIS_URL" DEL
redis-cli -u "$REDIS_URL" --scan --pattern 'generic_cache:*' | xargs -r redis-cli -u "$REDIS_URL" DEL
```

If you set `redis_key_prefix`, put it in front of each pattern.

`FLUSHDB` also works, but it clears the whole Redis database selected by the URL. When the API server uses the same Redis as its cache store, that database also holds token revocations, rate-limit counters, run locks and idempotency state. A flush therefore un-revokes every revoked token and user (a revoked token is accepted again until it expires) and resets rate limits. Only run `FLUSHDB` on a database dedicated to the checkpointer cache. If you did flush a shared one, revoke the affected tokens and users again with `revoke_user` / `revoke_token`, or restore the cache store data from your own Redis snapshot.

### Tables and schema

10xGraph stores all data in five tables owned by `PgCheckpointer`. With the default `public` schema, they are:

| Table | Purpose | Key columns |
| --- | --- | --- |
| `threads` | Thread metadata and ownership | `thread_id` (PK), `user_id` (indexed) |
| `states` | Serialized graph state snapshots | `thread_id`, `version` (unique together) |
| `messages` | Conversation history | `thread_id` (indexed), `message_id` (PK) |
| `tool_executions` | Idempotency ledger | `(thread_id, tool_call_id)` (composite PK) |
| `schema_version` | Schema migration history | `version` (PK), `applied_at` |

The `version` column in `states` is the linchpin of optimistic concurrency control. It is a per-thread counter that increases on every state write. Any two concurrent writes to the same thread will have seen different versions as their expected baseline, so one will collide on the unique `(thread_id, version)` constraint and fail. The losing write is rejected with `StaleStateError`.

#### Schema versioning

The schema version is stored in the `schema_version` table. If you pass a custom `schema=` to `PgCheckpointer`, the tables are schema-qualified (e.g., `myschema.threads`), and your backup must target that schema:

```bash
pg_dump "$DATABASE_URL" --format=custom \
  --schema myschema --exclude-schema public \
  --file=custom-schema.dump
```

Schema migrations apply automatically on the first startup of an upgraded server. Always back up before upgrading so you can roll back if a migration causes problems.

#### User isolation

The `threads` table carries a `user_id` column (`states`, `messages` and `tool_executions` reference their thread through `thread_id`). By default, `PgCheckpointer` enforces user isolation: a request cannot read or delete another user's threads even if they know the `thread_id`.

If you have disabled user isolation (`enforce_user_isolation=False`), the `user_id` column still exists but is ignored for access control. Backup and restore procedures are unaffected.

---

### Back up

#### Routine backups

Take full backups regularly using the custom format, which supports parallel restore and per-table restoration:

```bash
pg_dump "$DATABASE_URL" \
  --format=custom \
  --file="10xgraph-$(date +%Y%m%d-%H%M).dump"
```

If your database is shared with other applications, back up only the tables 10xGraph owns to avoid unnecessary data:

```bash
pg_dump "$DATABASE_URL" --format=custom \
  --table=threads \
  --table=states \
  --table=messages \
  --table=tool_executions \
  --table=schema_version \
  --file=10xgraph-tables-$(date +%Y%m%d-%H%M).dump
```

Always verify a backup is readable before you trust it:

```bash
pg_restore --list 10xgraph-tables.dump | head
```

#### Before a release upgrade

Always back up before applying a schema migration. Migrations run automatically on the first startup of a new version:

```bash
# Full dump before upgrading
pg_dump "$DATABASE_URL" --format=custom > 10xgraph-pre-upgrade.dump

# Then upgrade your server
pip install --upgrade "10xgraph[pg_checkpoint]"
10xgraph dev --no-open
```

If something goes wrong during migration, you can restore from the pre-upgrade dump. See [Upgrade to 1.0](/docs/project/upgrade-to-1.0).

---

### Restore

#### Full restoration

Restoring production data under live traffic corrupts state. Ensure all workers are stopped before you restore.

Runs in flight hold the state version they read. If you restore Postgres to a point before that version was written, their next write fails the optimistic concurrency check, and cached entries may still reflect pre-restore state.

This is the safe restore procedure:

```bash
# 1. Stop all traffic. Scale workers to zero instead of draining gracefully.
kubectl scale deployment/my-agent --replicas=0

# 2. Clear the checkpointer cache so it cannot serve stale versions.
#    Do not use FLUSHDB on a Redis shared with the cache store: it also clears
#    token revocations and rate-limit counters.
redis-cli -u "$REDIS_URL" --scan --pattern 'state_cache:*' | xargs -r redis-cli -u "$REDIS_URL" DEL
redis-cli -u "$REDIS_URL" --scan --pattern 'generic_cache:*' | xargs -r redis-cli -u "$REDIS_URL" DEL

# 3. Restore the dump.
pg_restore --clean --if-exists --no-owner \
  --dbname "$DATABASE_URL" 10xgraph-tables.dump

# 4. Verify the schema version matches the code you are running.
psql "$DATABASE_URL" -c "SELECT version FROM schema_version ORDER BY version DESC LIMIT 1;"

# 5. Bring up one worker and smoke-test an existing thread.
kubectl scale deployment/my-agent --replicas=1
# Test: invoke an existing thread and confirm it continues the conversation

# 6. Scale up once confident.
kubectl scale deployment/my-agent --replicas=3
```

The `--clean` flag drops tables before restoring, preventing primary key collisions if you restore over partial data. `--if-exists` suppresses errors if tables do not exist yet (safe idempotency).

#### Restore a single thread

Full restores are often overkill. To recover a single conversation from a backup:

1. Restore the dump into a scratch database:

```bash
createdb 10xgraph_scratch
pg_restore --no-owner --dbname 10xgraph_scratch 10xgraph-tables.dump
```

2. Export the thread and its history to CSV:

```sql
-- From the scratch database
\copy (SELECT * FROM threads WHERE thread_id = 'thr_abc123') TO 'threads.csv' CSV HEADER
\copy (SELECT * FROM states WHERE thread_id = 'thr_abc123') TO 'states.csv' CSV HEADER
\copy (SELECT * FROM messages WHERE thread_id = 'thr_abc123') TO 'messages.csv' CSV HEADER
```

3. Import into production, **only if the thread is not currently running**:

```bash
psql "$DATABASE_URL" <<EOF
-- Import from the CSV files
\copy threads FROM 'threads.csv' CSV HEADER
\copy states FROM 'states.csv' CSV HEADER
\copy messages FROM 'messages.csv' CSV HEADER
EOF
```

Keep the `version` column intact. Editing or rewriting it defeats the concurrency guard and can cause future writes to fail mysteriously. If you must restore a specific version, use `UPDATE` and ensure the new version is higher than any version in production for that thread.

---

### Retention and data deletion

#### Delete a user's data

Threads carry a `user_id` field indicating the owner. The `states`, `messages` and `tool_executions` tables reference `threads` with `ON DELETE CASCADE`, so deleting the thread rows removes everything else:

```sql
DELETE FROM threads WHERE user_id = 'user-123';
```

Then handle related data outside Postgres:

1. **Redis:** Deleting a thread through the checkpointer clears its cache entry. If you delete rows with SQL, remove the cached keys yourself (the `state_cache:` and `generic_cache:` keys), not the whole database.
2. **Vector store:** Delete the user's memories with `store.aforget_memory(...)` (or `POST /v1/store/memories/forget`), or with that system's own tooling for Qdrant.
3. **Media store:** Delete uploaded files from cloud storage or local disk.

These deletions are not transactional with Postgres, so implement a retry strategy for media deletion.

#### State history pruning

By default, `PgCheckpointer` keeps the 20 most recent state snapshots per thread and deletes older ones on write. This is the `state_history_limit` parameter. Older snapshots are dropped to prevent unbounded table growth but kept long enough for typical retries and concurrency conflicts.

To change the limit (e.g., keep 50 states):

```python
checkpointer = PgCheckpointer(
    postgres_dsn="postgresql://...",
    redis_url="redis://...",
    state_history_limit=50
)
```

Large state_history_limit values trade storage for more history available during retries. The table will grow proportionally.

---

### Test your restore

Test at least once per quarter or before any major release.

1. Restore the latest backup into a scratch database (not production).
2. Point a staging server at the scratch database.
3. Invoke an existing thread and send a follow-up message.
4. Verify the response includes context from before the restore (the model references earlier messages).

If step 4 fails, your backup is incomplete. Usually, the `messages` table was excluded from a table-scoped dump.

---

### Related

- [Configuring checkpointing](/docs/serve/data/checkpointing#set-up)
- [Durability and concurrency](/docs/serve/data/checkpointing#durability-and-concurrency)
- [Deploy on Kubernetes](/docs/serve/deploy#kubernetes)
- [Production checklist](/docs/serve/deploy/production-checklist)
- [Environment variables](/docs/reference/api-cli/configuration#environment-variables)

## See also

- [Production checklist](/docs/serve/deploy/production-checklist) for the startup check and the Redis settings
- [Rate limiting](/docs/serve/security/protect-the-server#rate-limiting) for the limiter that uses the cache store
- [Scaling and reliability](/docs/serve/platform/performance) for what the cache store shares across workers
