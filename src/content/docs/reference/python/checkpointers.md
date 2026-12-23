---
title: Checkpointers
seoTitle: "Checkpointers API reference (Python)"
description: "Persist graph state, messages and threads with BaseCheckpointer, InMemoryCheckpointer, PgCheckpointer and SqliteCheckpointer, with import paths and extras."
section: "Reference"
group: "Python library"
order: 210
label: Checkpointers
updated: "2026-11-28"
---

A checkpointer persists graph state, messages and thread metadata between requests, so conversations survive restarts and multi-turn runs stay coherent. 10xGraph ships four: the `BaseCheckpointer` abstract class, plus `InMemoryCheckpointer`, `SqliteCheckpointer` and `PgCheckpointer`. Pass one to `graph.compile(checkpointer=...)`.

For choosing between them, see [Checkpointing and threads](/docs/serve/data/checkpointing) and [Set up checkpointing](/docs/serve/data/checkpointing#set-up).

## Import paths

All four classes are exported from one package. `PgCheckpointer` and `SqliteCheckpointer` raise `ImportError` on construction if their optional dependencies are missing.

```python
from tenxgraph.storage.checkpointer import BaseCheckpointer, InMemoryCheckpointer
# Optional: requires the pg_checkpoint extra (asyncpg and redis)
from tenxgraph.storage.checkpointer import PgCheckpointer
# Optional: requires the sqlite_checkpoint extra (aiosqlite)
from tenxgraph.storage.checkpointer import SqliteCheckpointer
```

---

## `BaseCheckpointer[StateT]`

Abstract base class for all checkpointer implementations. It declares async methods and a sync wrapper for each one, so a custom backend only implements the async side.

### Abstract async methods

The methods below are abstract and must be implemented by a subclass:

| Method | Signature | Description |
|---|---|---|
| `asetup` | `async () -> Any` | Initialise the storage backend (create tables, connect pools). |
| `aput_state` | `async (config, state) -> StateT` | Persist a state snapshot for the thread in `config["thread_id"]`. |
| `aget_state` | `async (config) -> StateT \| None` | Load the latest state snapshot for the thread. |
| `aclear_state` | `async (config) -> Any` | Delete all state for the thread. |
| `aput_state_cache` | `async (config, state) -> Any` | Write to the fast cache (Redis or in-memory). |
| `aget_state_cache` | `async (config) -> StateT \| None` | Read from the fast cache. |
| `aput_messages` | `async (config, messages, metadata=None) -> Any` | Append messages for the thread. |
| `aget_message` | `async (config, message_id) -> Message` | Fetch a single message by ID. |
| `alist_messages` | `async (config, search=None, offset=None, limit=None) -> list[Message]` | List messages. |
| `adelete_message` | `async (config, message_id) -> Any \| None` | Delete a single message. |
| `aput_thread` | `async (config, thread_info) -> Any \| None` | Store thread metadata. |
| `aget_thread` | `async (config) -> ThreadInfo \| None` | Get thread metadata. |
| `alist_threads` | `async (config, search=None, offset=None, limit=None, filters=None) -> list[ThreadInfo]` | List threads. `filters` (column conditions, see [Multi-tenant data](/docs/serve/security/tenancy#tenant-data)) is supported by `PgCheckpointer`; `InMemoryCheckpointer` and `SqliteCheckpointer` raise `FilterError` for non-empty filters. |
| `aclean_thread` | `async (config) -> Any \| None` | Delete a thread and its state and messages. |
| `aping` | `async () -> None` | Return when the checkpointer's backends are reachable and usable, raise when they are not. Must be read-only (no writes, no table creation) and cheap, because the API server calls it on every readiness probe and at startup. An in-process checkpointer just returns. Abstract in 1.0: a subclass without it raises `TypeError` when created. |
| `arelease` | `async () -> Any \| None` | Release resources (close pools and connections). |

`alist_messages` and `alist_threads` apply `offset` and `limit` in the backend (in SQL on SQLite and Postgres). A negative `offset` or `limit` raises `ValueError`, and a `limit` above `MAX_LIST_LIMIT` (1000, in `tenxgraph.storage.checkpointer.base_checkpointer`) is lowered to it. With no `limit` (`None` or `0`) the whole list is returned, so code that reads a full thread, such as realtime history loading, still works.

### `aping`

`aping()` is the connectivity check. The API server calls it at startup and on `/health/ready`, so it must be read-only and cheap. `InMemoryCheckpointer.aping()` just returns, `SqliteCheckpointer.aping()` runs `SELECT 1`, and `PgCheckpointer.aping()` runs `SELECT 1`, compares the recorded schema version with the one the code expects (a `RuntimeError` that names both when it is older), and pings its Redis cache directly, so an outage is reported and the circuit breaker stays unchanged. It never creates the schema: the server runs `asetup()` at boot.

### Sync wrappers

For every `async axxx()` method there is a sync `xxx()` wrapper that runs the async method to completion. Use these only from non-async contexts such as a management script:

```python
checkpointer.put_state(config, state)
checkpointer.get_state(config)
```

### Tool results

Each checkpointer keeps a tool execution ledger: the result of every finished tool call, so a replayed or resumed node does not run finished tools again (Postgres `tool_executions`, SQLite `af_tool_executions`, process memory for `InMemoryCheckpointer`). See [Replay-safe tools](/docs/build/replay-safe-tools).

| Method | Signature | Description |
|---|---|---|
| `aclear_tool_results` | `async (config, origin_message_ids=None) -> int` | Clear one thread's ledger and return the number of rows deleted. With `origin_message_ids`, only rows issued by those assistant messages go (an empty list deletes nothing); `None` clears the whole thread. Scoped to the thread's owner and tenant. The graph calls it in the background after a run completes, with that run's message ids. |
| `aprune_tool_results` | `async (older_than: timedelta) -> int` | Delete ledger rows older than `older_than` across all threads and return the count. 10xGraph never calls it; schedule it yourself. With `row_level_security=True` on `PgCheckpointer`, run it with a role that bypasses RLS. |

`PgCheckpointer` schema version 7 adds an index on `tool_executions(created_at)`. `asetup()` applies it.

### Update message metadata

`aupdate_message_metadata` is not abstract. A backend overrides it to support feedback and other metadata updates.

| Method | Signature | Description |
|---|---|---|
| `aupdate_message_metadata` | `async (config, message_id, metadata) -> Message \| None` | Merge the keys of `metadata` into a stored message's metadata. A key that already exists is replaced. Returns the updated message, or `None` if the message is not in that thread. |
| `update_message_metadata` | `(config, message_id, metadata) -> Message \| None` | Sync wrapper. |

It applies the same owner isolation as `aget_message`. On `PgCheckpointer` it needs `thread_id` and a user in the config, else `ValueError`. `PgCheckpointer`, `SqliteCheckpointer` and `InMemoryCheckpointer` implement it. A custom checkpointer that does not override it raises `NotImplementedError`. The REST route `PUT /v1/threads/{thread_id}/messages/{message_id}` calls it to store feedback, and returns `501` when the checkpointer lacks it. This method needs `10xgraph` 1.0 or later.

```python
message = await checkpointer.aupdate_message_metadata(
    {"thread_id": "t1"}, "msg-001", {"feedback": {"rating": "up"}}
)
```

Optional, non-abstract async methods also exist on the base class, for example `aput_checkpoint`, `aput_cache_value`, `aput_cache_value_if_absent` (set a cache value only if the key is missing: Redis `SET NX`, one SQLite statement, in-memory under its lock; the base class falls back to get-then-put), `aget_cache_value`, `arequest_stop`, `aget_thread_owner` and `aget_thread_scope` (the thread's `user_id` plus tenant column values, not scoped to the caller, for authorization layers; the base class returns `{"user_id": owner}`). Backends override them as needed.

### Contract every checkpointer follows

`InMemoryCheckpointer`, `SqliteCheckpointer` and `PgCheckpointer` behave the same on these points. A custom checkpointer should too.

- **Thread record.** The first write of a thread (state, messages or a tool result) creates its record on `InMemoryCheckpointer` and `SqliteCheckpointer`, as `PgCheckpointer` already did. The name is `config["thread_name"]` (else `Thread <id>`) and the metadata is `config["thread_meta"]`. An existing record is never overwritten.
- **Missing message.** `aget_message` raises `MessageNotFoundError` (an `IndexError` and a `ValueError`) when the thread has no message with that id.
- **Message metadata.** `aput_messages(metadata=...)` is merged into each message's metadata, the message's own keys winning, and read back by `aget_message` and `alist_messages`.
- **Search.** `alist_messages(search=...)` matches the message text only. `alist_threads(search=...)` matches `thread_name` only. `%`, `_` and `\` in the query match literally.
- **Thread id.** `aput_thread` raises `ValueError` when `thread_info.thread_id` differs from `config["thread_id"]`.
- **Cache values.** `aclear_cache_value` returns `True` when a value was removed and `False` otherwise.
- **Bad text.** A write that holds the NUL character or a lone surrogate in text raises `ValueError` before anything is stored.
- **Clean up.** `aclean_thread` also removes the thread's stop request and active-run marker.
- **Id type.** `BaseCheckpointer.declared_id_type` is `None` by default, meaning the backend stores any id. Override it to return the `IDType` your id columns hold. `StateGraph.compile()` and the first run raise a `ValueError` when the bound id generator makes ids your checkpointer cannot store.
- **Cross-process stop.** A stop from another process is read with `aput_cache_value` and `aget_cache_value`. A custom checkpointer without them gets no cross-process stop.

### Stop requests and active runs

A stop request belongs to the run it targets. The base class tracks which run is active on each thread, so a new run cannot erase a stop meant for a run that is still going. It uses the generic cache (`aput_cache_value`, `aget_cache_value`, `aclear_cache_value`), so it works on every backend with no schema change.

| Method | Description |
|---|---|
| `abegin_run(config)` | Registers `config["run_id"]` as the active run on the thread and drops a stale stop request: one that targets no run, or a run that is no longer active. A request that targets the run still marked active is kept. |
| `aend_run(config)` | Marks the run as finished. Clears the active-run marker if it is still this run's, and drops a stop request that targeted this run. |
| `aget_active_run(config)` | Returns the id of the run marked active on the thread, or `None`. |
| `arequest_stop(config)` | Records a stop request that names the run active on the thread (`None` when none is known). |
| `ais_stop_requested(config)` | `True` only for a request that targets `config["run_id"]`. A config with no `run_id`, or an old untargeted request, still matches. |

`ainvoke` and `astream` call `abegin_run` when a run starts and `aend_run` when it ends, so a stop request for a finished run does not linger until its TTL. A custom checkpointer that implements the cache methods gets all of this without changes. One that leaves them as the base class no-ops cannot receive a stop from another process (another API worker or pod): `astop` there has nowhere to record it. A stop in the same process still works, through the run's in-process flag. The existing method signatures are unchanged.

### Wiring into a graph

Pass the checkpointer to `compile`. The same call works for every backend.

```python
from tenxgraph.storage.checkpointer import InMemoryCheckpointer

app = graph.compile(checkpointer=InMemoryCheckpointer())
```

---

## `InMemoryCheckpointer`

In-process dictionary-based storage. Zero dependencies.

```python
from tenxgraph.storage.checkpointer import InMemoryCheckpointer

checkpointer = InMemoryCheckpointer()
app = graph.compile(checkpointer=checkpointer)
```

**When to use:**
- Unit tests and CI.
- Local development when you don't need state to survive a restart.
- Ephemeral single-process jobs.

**When NOT to use:**
- Any multi-process or multi-worker deployment.
- Production applications where conversation history must survive crashes.

### Constructor parameters

| Parameter | Type | Default | Description |
|---|---|---|---|
| `record_tool_result` | `bool` | `True` | Record finished tool calls in the in-process tool execution ledger. `False` records nothing for the graph and wins over `@tool(record_tool_result=False)`. `compile()` logs one INFO line when it is off. |

### Storage behaviour

| Storage | Key | Data |
|---|---|---|
| `_states` | `thread_id` | Latest serialised state snapshot. |
| `_state_cache` | `thread_id` | Hot cache for the running execution. |
| `_messages` | `thread_id` | Ordered message list. |
| `_threads` | `thread_id` | Thread metadata (`name`, `created_at`, etc.). |
| tool results | `thread_id` | The tool execution ledger. Lost on restart. |

All access is guarded by per-bucket `asyncio.Lock` instances for safe concurrent use within a single process. The checkpointer stores and returns copies of the state, so changing a loaded state does not change the store until you save it. This costs one extra copy per state read and write.

---

## `PgCheckpointer`

PostgreSQL-backed checkpointer with a Redis cache for the hot state. Use it for production and multi-worker deployments. Both Postgres and Redis connection details are required.

<aside class="callout callout-note" role="note"><p class="callout-title">Optional dependency</p>

Requires both `asyncpg` and `redis`. Install them with the extra:

```bash
pip install "10xgraph[pg_checkpoint]"
```

</aside>

```python
from tenxgraph.storage.checkpointer import PgCheckpointer

checkpointer = PgCheckpointer(
    postgres_dsn="postgresql://user:pass@localhost:5432/mydb",
    redis_url="redis://localhost:6379/0",   # required unless redis or redis_pool is given
)

await checkpointer.asetup()   # creates tables if they don't exist
app = graph.compile(checkpointer=checkpointer)
```

### Constructor parameters

The constructor takes the connection arguments below as named parameters; the remaining options are read from keyword arguments. It raises `ValueError` if neither `postgres_dsn` nor `pg_pool` is given, or if none of `redis_url`, `redis_pool` or `redis` is given.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `postgres_dsn` | `str \| None` | `None` | PostgreSQL DSN. Required unless `pg_pool` is provided. |
| `pg_pool` | `asyncpg.Pool \| None` | `None` | Pre-created asyncpg connection pool. |
| `pool_config` | `dict \| None` | `None` | Config passed to `asyncpg.create_pool()` (`min_size`, `max_size`, etc.), merged over the defaults `command_timeout` 60, `timeout` 30 and `reset` skipped (no reset query on release). `{"reset": None}` restores asyncpg's reset. See [Performance tuning](/docs/serve/platform/performance#performance-tuning). |
| `redis_url` | `str \| None` | `None` | Redis URL for caching. One of `redis_url`, `redis` or `redis_pool` is required. |
| `redis` | `Redis \| None` | `None` | Pre-created Redis instance. |
| `redis_pool` | `ConnectionPool \| None` | `None` | Pre-created Redis connection pool. |
| `redis_pool_config` | `dict \| None` | `None` | Config passed to the Redis pool if creating a new one. Merged over the defaults: a bounded `BlockingConnectionPool` with `max_connections=50` and `timeout=5.0` (seconds a caller waits for a free connection), plus Redis socket timeouts (5 s connect, 10 s read). Override any key. |
| `schema` | `str` | `"public"` | PostgreSQL schema name where checkpointer tables live. Must match `^[a-zA-Z_][a-zA-Z0-9_]*$`, otherwise `ValueError`. |
| `redis_breaker_cooldown` (kwarg) | `float` | `5.0` | Seconds to skip Redis after a Redis connection failure. During the cool-down `PgCheckpointer` takes its usual fallback (Postgres, or no cache) at once instead of waiting for the connect timeout on every Redis call. `0` disables the circuit breaker. A cache entry whose invalidation was skipped is deleted when Redis is reachable again. |
| `cache_ttl` (kwarg) | `int` | `86400` | Redis cache TTL in seconds (24 hours). |
| `redis_key_prefix` (kwarg) | `str` | `""` | Text put in front of every Redis key the checkpointer writes: the state cache (`state_cache:*`) and the generic cache (`generic_cache:*`, which holds stop requests and active-run markers). Set it when deployments share one Redis. Include the separator yourself: with the API's `REDIS_KEY_PREFIX=prod`, pass `"prod:"`, and the server warns at boot when they differ. The default keeps the unprefixed names. |
| `state_history_limit` (kwarg) | `int` | `20` | Number of historical state snapshots to retain per thread. |
| `release_resources` (kwarg) | `bool` | `False` | On `arelease()`, close the Postgres and Redis resources even if you passed them in. By default only resources the checkpointer created itself are closed. |
| `enforce_user_isolation` (kwarg) | `bool` | `True` | Treat `user_id` as an ownership boundary. When enabled, threads and state are scoped to the requesting user. Set to `False` for single-tenant apps or when there is no real user identity. |
| `tenant_columns` (kwarg) | `list \| dict \| None` | `None` | Columns on `threads` that isolate data, such as `{"org_id": "uuid"}`. Types: `text`, `bigint`, `integer`, `uuid`. Required on thread creation by default. Values come only from `config["user"]`. Schema version 6 adds them. |
| `extra_columns` (kwarg) | `list \| dict \| None` | `None` | Your own data columns on `threads`, any Postgres type, optional by default and filterable in `alist_threads`. |
| `row_level_security` (kwarg) | `bool` | `False` | Also enforce tenant columns with native row-level security. Needs `tenant_columns`. |
| `record_tool_result` (kwarg) | `bool` | `True` | Record finished tool calls in the `tool_executions` table. `False` records nothing for the graph and wins over `@tool(record_tool_result=False)`. `compile()` logs one INFO line when it is off. |
| `ddl_lock_timeout` (kwarg) | `float \| None` | `10.0` | Seconds a setup DDL statement waits for a table lock; on timeout setup raises `tenxgraph.storage.columns.SetupLockTimeoutError`. `None` waits forever. Indexes on existing tables are built `CONCURRENTLY`. |

See [Multi-tenant data](/docs/serve/security/tenancy#tenant-data) for how the columns, isolation scopes and filters work. `InMemoryCheckpointer` and `SqliteCheckpointer` raise `ValueError` if you pass these three options.

### ID types

`PgCheckpointer` adapts its schema to the thread and message ID type:

| Id generator `id_type` | SQL column type |
|---|---|
| `string` (the default, uuid strings) | `VARCHAR(255)` |
| `int` | `SERIAL` |
| `bigint` (for example Snowflake) | `BIGSERIAL` |

The type follows the `BaseIDGenerator` bound in InjectQ when the schema is created on first use, so a generator the API binds after the checkpointer is built still counts. With no generator it is `string`. If the tables already exist with another type, setup raises `ValueError`: keep the generator the tables were created with, or migrate the `thread_id` and `message_id` columns. The `id_type` keyword argument is deprecated and removed in 2.0; passing it emits a `DeprecationWarning`. The `user_id` column type follows the `user_id_type` keyword argument (default `string`).

### Message ids and `thread_id`

Message ids are unique per thread. The primary key of the messages table is `(thread_id, message_id)`, so two threads can hold the same id. Saving a message again inside one thread still updates it. Because of this, `PgCheckpointer` `aget_message`, `alist_messages`, `adelete_message` and `aupdate_message_metadata` need both `thread_id` and a user (`user_id` or an identity) in the config. Without either they raise `ValueError`. `enforce_user_isolation=False` does not lift this: it only turns off the owner filter on the query, so any user can read the thread's messages, but the user must still be present.

### Schema migration

`asetup()` creates the required tables if they do not exist and applies pending schema migrations. It is idempotent and safe to call on every startup. A failed migration raises `SchemaVersionError`, a subclass of `StorageError`.

Schema version 4 changes the messages primary key to `(thread_id, message_id)`. The migration runs automatically the first time `asetup()` runs on an older schema, under the existing advisory lock. It needs `10xgraph` 1.0 or later.

---

## `SqliteCheckpointer`

Single-file SQLite checkpointer. Stores everything in one local `.db` file: durable state, the hot "realtime" state cache, generic TTL cache, messages, and threads. No Postgres, no Redis. Fully async via `aiosqlite`.

<aside class="callout callout-note" role="note"><p class="callout-title">Optional dependency</p>

Requires `aiosqlite`. Install with:

```bash
pip install "10xgraph[sqlite_checkpoint]"
```

</aside>

```python
from tenxgraph.storage.checkpointer import SqliteCheckpointer

# Defaults to ~/.10xgraph/checkpointer.db; pass a path to override.
checkpointer = SqliteCheckpointer("agent_state.db")

await checkpointer.asetup()   # creates tables (also runs lazily on first use)
app = graph.compile(checkpointer=checkpointer)
```

### Constructor parameters

| Parameter | Type | Description |
|---|---|---|
| `db_path` | `str \| Path \| None` | Path to the SQLite database file. Defaults to `~/.10xgraph/checkpointer.db`. Parent directories are created on setup. Pass `":memory:"` for an ephemeral in-process database (useful for tests). |
| `record_tool_result` | `bool` | Default `True`. Record finished tool calls in the `af_tool_executions` table. `False` records nothing for the graph and wins over `@tool(record_tool_result=False)`. `compile()` logs one INFO line when it is off. |

**When to use:**
- **Client-side / embedded agents.** A desktop app that ships a Python sidecar (Tauri, Electron, PyInstaller) or a local CLI agent. The checkpointer runs entirely on the user's machine, right next to the app.
- **Dedicated-room deployments.** Each user (or tenant, or session) has their own process and their own `.db` file, so there is exactly one writer per database.

**When NOT to use:**
- **Multi-user servers where many users share one backend.** SQLite serializes writers and does not scale horizontally. Reach for [`PgCheckpointer`](#pgcheckpointer) (Postgres + optional Redis) instead.

### Design notes

- **Owner-only files.** `SqliteCheckpointer` creates its database directory with mode 0o700 and the database file with mode 0o600. SQLite gives the `-wal` and `-shm` files the database file's mode, so they are owner-only too. An existing directory or file keeps its mode. The local media store uses the same modes. Cloud object stores are not affected; use their own access controls.
- **One file, no external services.** The realtime state cache lives in a separate SQLite table (`af_state_cache`) rather than Redis; durable state lives in `af_states`. Reads check the cache table first, then fall back to durable state. This is the same two-layer read path as `PgCheckpointer`, collapsed into one file.
- **Custom state is preserved.** State is serialized with an embedded `__class_path__` and reconstructed into its exact `AgentState` subclass on read, matching `PgCheckpointer`.
- **Concurrency.** A single persistent connection is opened lazily with `PRAGMA journal_mode=WAL`; writes are serialized behind an `asyncio.Lock`. Call `await checkpointer.arelease()` (or `checkpointer.release()`) at shutdown to close it.
- **Isolation.** Data is keyed purely by `thread_id`; `user_id` is not required. `alist_threads` returns every thread in the file, which matches the one-database-per-user model.

---

## Writing a custom checkpointer

```python
from typing import Any
from tenxgraph.storage.checkpointer import BaseCheckpointer
from tenxgraph.core.state import AgentState, Message
from tenxgraph.utils.thread_info import ThreadInfo

class DynamoDBCheckpointer(BaseCheckpointer):

    async def asetup(self) -> Any:
        # Create DynamoDB tables
        ...

    async def aput_state(self, config: dict, state: AgentState) -> AgentState:
        thread_id = config["thread_id"]
        # Serialise and PUT to DynamoDB
        ...
        return state

    async def aget_state(self, config: dict) -> AgentState | None:
        thread_id = config["thread_id"]
        # GET from DynamoDB and deserialise
        ...

    async def aclear_state(self, config: dict) -> Any:
        ...

    async def aping(self) -> None:
        ...  # raise if DynamoDB cannot be reached; read-only and cheap

    async def aput_state_cache(self, config: dict, state: AgentState) -> Any:
        ...  # in-memory dict, no external call

    async def aget_state_cache(self, config: dict) -> AgentState | None:
        ...

    async def aput_messages(
        self, config: dict, messages: list[Message], metadata: dict | None = None
    ) -> Any:
        ...

    async def aget_message(self, config: dict, message_id: str | int) -> Message:
        ...

    async def alist_messages(
        self,
        config: dict,
        search: str | None = None,
        offset: int | None = None,
        limit: int | None = None,
    ) -> list[Message]:
        ...

    async def adelete_message(self, config: dict, message_id: str | int) -> Any | None:
        ...

    # Optional: support message feedback over the REST API
    async def aupdate_message_metadata(
        self, config: dict, message_id: str | int, metadata: dict
    ) -> Message | None:
        ...  # merge metadata into the stored message; None if not found

    async def aput_thread(self, config: dict, thread_info: ThreadInfo) -> Any | None:
        ...

    async def aget_thread(self, config: dict) -> ThreadInfo | None:
        ...

    async def alist_threads(
        self,
        config: dict,
        search: str | None = None,
        offset: int | None = None,
        limit: int | None = None,
    ) -> list[ThreadInfo]:
        ...

    async def aclean_thread(self, config: dict) -> Any | None:
        ...

    async def arelease(self) -> Any | None:
        ...  # close connections
```

---

## Config dictionary

All checkpointer methods accept a `config` dict. The required key is:

```python
config = {"thread_id": "session-abc123"}
```

Optional keys:
- `user_id`: scopes message searches by user.
- `run_id`: tracks a specific invocation.

---

## Common errors

| Error | Cause | Fix |
|---|---|---|
| `StorageError` | Unrecoverable PostgreSQL error. | Check Postgres logs and DSN config. |
| `TransientStorageError` | Temporary Postgres failure. | Retry the call. |
| `ImportError: PgCheckpointer requires 'asyncpg'` or `'redis'` | `PgCheckpointer` used without both packages installed. | Run `pip install "10xgraph[pg_checkpoint]"`. |
| `ValueError: Either redis_url, redis_pool or redis instance must be provided.` | `PgCheckpointer` created without Redis details. | Pass `redis_url`, `redis` or `redis_pool`. |
| `SchemaVersionError` | A schema migration failed during `asetup()`. | Check database permissions and the `schema` name. |
| `ImportError: SqliteCheckpointer requires 'aiosqlite'` | `SqliteCheckpointer` used without `aiosqlite` installed. | Run `pip install "10xgraph[sqlite_checkpoint]"`. |
| State lost between requests | Using `InMemoryCheckpointer` with multiple workers. | Switch to `PgCheckpointer` or ensure a single-process deployment. |
