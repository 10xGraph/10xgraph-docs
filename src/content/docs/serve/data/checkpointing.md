---
title: Checkpointing and Threads
seoTitle: "Checkpointing: durable agent threads in Python"
description: "How checkpointers save and reload thread state, how to set up InMemory, SQLite or Postgres and Redis checkpointers, and how PgCheckpointer handles concurrency."
section: "Serve & operate"
group: "Data and state"
order: 210
updated: "2026-12-23"
label: "How threads work"
faq:
  - q: What happens when the Redis cache expires or Redis restarts?
    a: Nothing is lost. PostgreSQL holds the authoritative state, so the next read misses the cache, loads the latest version from PostgreSQL and writes it back to Redis. The cache TTL defaults to 86400 seconds (24 hours).
  - q: How much history does PgCheckpointer keep?
    a: It keeps the 20 most recent state snapshots per thread by default and prunes older ones on every durable write. Change this with the state_history_limit argument. Messages are stored in their own table.
  - q: What happens when two runs write to the same thread at the same time?
    a: PgCheckpointer uses optimistic concurrency control. Each write performs a version check. If another run committed a new version since this run started, the write fails with StaleStateError and the cache is invalidated to prevent the thread from staying stuck on stale data.
  - q: "Which checkpointer should I use?"
    a: "InMemoryCheckpointer for tests and demos, SqliteCheckpointer for a single-user app or a local agent with one database file, and PgCheckpointer (PostgreSQL plus Redis) for servers that run several processes or need durable shared state."
  - q: "How does a conversation continue across runs?"
    a: "Pass the same thread_id in the run config. The graph loads the saved state for that thread, appends the new user message, and saves the result again."
  - q: "Why does PgCheckpointer need Redis?"
    a: "PostgreSQL is the durable store. Redis caches hot thread state so frequent reads during a run do not hit the database. You provide both connection settings."
  - q: "Do I have to call setup before using a checkpointer?"
    a: "SqliteCheckpointer and PgCheckpointer create their tables on first use. Calling await checkpointer.asetup() makes that explicit, and it is safe to repeat."
  - q: "Does PgCheckpointer work without Redis?"
    a: "No. The constructor raises a ValueError unless you pass redis_url, redis_pool or a redis client, and it raises an ImportError if the redis package is missing. Redis only holds a cache, so losing it does not lose data."
  - q: "What is the Postgres DSN format?"
    a: "Use a plain asyncpg-style DSN such as postgresql://user:password@host:5432/dbname. The value goes straight to asyncpg.create_pool, so SQLAlchemy driver suffixes like postgresql+asyncpg:// are not accepted."
  - q: "What happens if I do not pass a thread_id?"
    a: "The compiled graph generates a random thread_id and logs a warning. That run cannot be resumed or stopped later, because your code does not know the id."
  - q: "How do I resume an AI agent after the server restarts?"
    a: "Compile the graph with a durable checkpointer, SqliteCheckpointer or PgCheckpointer, and call it again with the same thread_id. The default InMemoryCheckpointer keeps state only inside one process, so a restart loses it."
---

Checkpointing makes agent threads durable: a **checkpointer** saves state as the graph runs and reloads it at the start of the next call for the same **thread**. This page explains threads and the three checkpointers, then shows how to set one up, run `PgCheckpointer` on Postgres and Redis, how it stores state internally, how it handles concurrent writers, and a runnable example. `compile()` creates an `InMemoryCheckpointer` when you pass none, so state persists within one process but is lost on restart. Pass a durable checkpointer for anything that must survive.

## On this page

- [Threads and the config dict](#threads-and-the-config-dict)
- [How checkpointing works](#how-checkpointing-works)
- [Attaching a checkpointer](#attaching-a-checkpointer)
- [The three checkpointer implementations](#the-three-checkpointer-implementations)
- [Tool results](#tool-results)
- [Trade-offs and decision guide](#trade-offs-and-decision-guide)
- [Checkpointing beyond the graph](#checkpointing-beyond-the-graph)
- [Set up a checkpointer](#set-up)
- [Postgres and Redis in production](#postgres-and-redis)
- [How PgCheckpointer stores threads](#hot-and-cold-state)
- [Concurrency and per-step durability](#durability-and-concurrency)
- [Example: persist a conversation across processes](#example)

## Threads and the config dict

A **thread** is a persistent conversation identified by a unique `thread_id`. Every checkpointer method accepts a `config` dict that identifies which thread to operate on:

```python
config = {
    "thread_id": "conv-abc123",   # required, identifies the conversation
    "user_id": "user-42",         # required by PgCheckpointer, scopes thread ownership
}
```

`thread_id` is the primary key for all state, message, and metadata operations. `user_id` scopes thread ownership in a multi-tenant deployment. `PgCheckpointer` enforces it by default (`enforce_user_isolation=True`), so one user cannot read another's threads; the other checkpointers scope by the caller's identity (`config["user"]`, which the API server sets when auth is on) and follow its reach (`own`, `tenant` or `all`). In a multi-tenant deployment you can also declare `tenant_columns` (for example `org_id`) on `PgCheckpointer`, so isolation matches on those columns as well as `user_id`; see [Multi-tenant data](/docs/serve/security/tenancy#tenant-data). Each user can have many threads; each thread persists independently until explicitly deleted. When you call the compiled graph from Python, you choose the `thread_id`. Behind the API server, the server picks the id of a new thread (see [`runs.thread_ids`](/docs/reference/api-cli/configuration#thread_ids)), and clients send it back to continue.

## How checkpointing works

When you invoke a graph with a `config` containing a `thread_id`, the checkpointer follows this lifecycle:

```mermaid
flowchart LR
  NewCall["invoke with config<br/>(thread_id)"] --> Check{Thread exists?}
  Check -->|no| CreateState["Create fresh<br/>AgentState"]
  Check -->|yes| LoadState["Load saved<br/>AgentState"]
  CreateState --> RunGraph["Run graph nodes<br/>(node outputs update state)"]
  LoadState --> RunGraph
  RunGraph --> SaveState["Save updated<br/>AgentState"]
  SaveState --> Return["Return result to caller"]
```

On the first invoke for a thread, a fresh `AgentState` is created. On subsequent invokes with the same `thread_id`, the prior state is loaded and the new input (e.g., a new user message) is merged in. After the graph finishes, the updated state is persisted.

## Attaching a checkpointer

Pass the checkpointer to `graph.compile()`:

```python
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.core.state import AgentState, Message

checkpointer = InMemoryCheckpointer()
app = graph.compile(checkpointer=checkpointer)
```

Then provide `thread_id` in every call:

```python
config = {"thread_id": "session-1"}

# Turn 1
res = app.invoke(
    {"messages": [Message.text_message("What is 2 + 2?")]},
    config=config,
)

# Turn 2, same thread_id, resumes from saved state
res = app.invoke(
    {"messages": [Message.text_message("Now multiply that by 3.")]},
    config=config,
)
```

## The three checkpointer implementations

### InMemoryCheckpointer

`InMemoryCheckpointer` keeps state, messages and metadata in process memory. `compile()` uses it when you pass no checkpointer.

All data is lost when the process exits. Access is scoped by the caller's identity and reach only when `config["user"]` is set, as the API server does when auth is on.

### SqliteCheckpointer

`SqliteCheckpointer` stores everything in a single SQLite `.db` file: state, messages, threads, and metadata. I/O is fully async via `aiosqlite`, with a persistent WAL-mode connection:

```python
from tenxgraph.storage.checkpointer import SqliteCheckpointer

# Defaults to ~/.10xgraph/checkpointer.db; ":memory:" for ephemeral
checkpointer = SqliteCheckpointer("agent_state.db")
app = graph.compile(checkpointer=checkpointer)
```

Data survives process restarts because it is written to disk. However, SQLite serializes writes, only one writer can be active at a time, so it does not scale to multiple workers or servers.

Use it for client-side agents (desktop apps, CLI agents) where each user has their own process and database file.

Install the extra with:

```bash
pip install "10xgraph[sqlite_checkpoint]"
```

Call `await checkpointer.arelease()` at shutdown to clean up the connection.

### PgCheckpointer

`PgCheckpointer` uses a **dual-layer architecture**: PostgreSQL for durable state and message history, and Redis for a low-latency read cache. This design enables multi-worker production deployments:

```python
from tenxgraph.storage.checkpointer import PgCheckpointer

checkpointer = PgCheckpointer(
    postgres_dsn="postgresql://user:pass@localhost/mydb",
    redis_url="redis://localhost:6379/0",
)
await checkpointer.asetup()  # Migrate schema on first run
app = graph.compile(checkpointer=checkpointer)
```

On each read, the cache (Redis) is checked first. If missed, PostgreSQL is queried and the result is cached. Writes always go to both layers. The cache TTL (default 24 hours) is configurable with the `cache_ttl` keyword argument, in seconds.

Install with:

```bash
pip install "10xgraph[pg_checkpoint]"
```

`PgCheckpointer` also takes `tenant_columns` and `extra_columns`: real columns on the `threads` table that you name. Tenant columns (such as `org_id` and `project_id`) isolate data the way `user_id` does, and extra columns (such as `plan`) carry your own data and can be filtered in `alist_threads` and `GET /v1/threads`. Their values are set when the thread is created, never change, and come only from `config["user"]`, which your auth class fills. Declare the same tenant columns on `PgVectorStore` so threads and memories are isolated alike. The in-memory and SQLite checkpointers do not support them. See [Multi-tenant data](/docs/serve/security/tenancy#tenant-data).

`await checkpointer.asetup()` creates the schema and is safe to repeat. The API server calls it at boot (on failure it logs and retries on first use), so a fresh Postgres needs no manual step there. See [Set up a checkpointer](#set-up) for full configuration and [Postgres and Redis in production](#postgres-and-redis) for operations.

## Tool results

Every checkpointer also keeps a tool execution ledger: the result of each finished tool call. A node replayed after a crash, or resumed after a pause inside a tool node, reads the ledger and does not run those tools again. The graph clears a thread's ledger in the background once a run completes; `aclear_tool_results(config)` clears one thread yourself and `aprune_tool_results(older_than=...)` deletes old rows across threads. Recording can be turned off with `record_tool_result=False` on the checkpointer or on a `@tool`. See [Replay-safe tools](/docs/build/replay-safe-tools).

## Trade-offs and decision guide

| Criterion | InMemoryCheckpointer | SqliteCheckpointer | PgCheckpointer |
|---|---|---|---|
| State survives restart | No | Yes | Yes |
| Shared across multiple workers | No | No | Yes |
| Multi-tenant user scoping | Only under an API authorization policy | Only under an API authorization policy | Yes (via `user_id`, on by default) |
| External dependencies | None | None (single file) | PostgreSQL + Redis |
| Setup required | No | No | Yes (`asetup()`) |
| Read latency (cache-hit) | Fastest (in process) | Local disk | Redis round trip |
| Write throughput | Single-process | Single-writer | Multi-writer |
| Best for | Dev, tests | Client-side sidecar | Production multi-user |

**Start with InMemoryCheckpointer** while developing locally. When you need state to survive restarts, move to `SqliteCheckpointer` if you have a single process or a Python sidecar (e.g., desktop app). When you scale to multiple workers or need multi-tenant isolation, migrate to `PgCheckpointer`.

## Checkpointing beyond the graph

Beyond automatic use during `invoke` and `stream`, you can interact with a checkpointer directly to query, modify, or clean thread data. This is useful for admin operations, migrations, or custom REST endpoints. The detailed method signatures and examples live in [reference/python/checkpointers](/docs/reference/python/checkpointers).

For API server users, thread data is also exposed over HTTP via the `/v1/threads` routes. See [server/invoke-and-stream](/docs/serve/call-your-agent) and [reference/rest-api/threads](/docs/reference/rest-api/threads) for details.

Behind the API server, pass the checkpointer to `compile()` in the module that `agent` points at; the server uses it for every request (see [Configure the server](/docs/serve/run#configure)).

<a id="set-up"></a>
## Set up a checkpointer

A checkpointer persists your graph state after every node so that multi-turn conversations can resume across separate requests, and interrupted executions can pick up where they left off. This guide picks a checkpointer and configures it.

### Choose a checkpointer

| Scenario | Use | Key feature |
|---|---|---|
| Local development and testing | `InMemoryCheckpointer` | Fast, zero setup, state lost on restart |
| Client-side agents (Tauri, Electron, CLI) | `SqliteCheckpointer` | Single `.db` file per user, no server needed |
| Production APIs with multi-user state | `PgCheckpointer` | PostgreSQL + Redis, multi-user safe, horizontally scalable |

### InMemoryCheckpointer: development

`InMemoryCheckpointer` stores state in a Python dict and is the default when you pass no checkpointer to `compile()`. Use it for local development, unit tests, and single-process prototypes.

#### In-memory example

```python
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.core.state import Message

checkpointer = InMemoryCheckpointer()
# graph: a StateGraph built as in Build a graph
app = graph.compile(checkpointer=checkpointer)

# First turn
app.invoke(
    {"messages": [Message.text_message("My name is Alice.")]},
    config={"thread_id": "user-1"},
)

# Second turn: same thread_id resumes the conversation
result = app.invoke(
    {"messages": [Message.text_message("What is my name?")]},
    config={"thread_id": "user-1"},
)
print(result["messages"][-1].text())  # Your name is Alice.
```

State lives in the process and is lost when it exits. `compile()` with no checkpointer uses this one and logs a WARNING.

### SqliteCheckpointer: client-side agents

`SqliteCheckpointer` stores the entire graph state, message history, and thread metadata in a single local SQLite `.db` file. No PostgreSQL, no Redis. It is the right choice for agents that run embedded in a client app (desktop, mobile, or CLI) where each user has their own database file and there is exactly one writer.

#### Install

```bash
pip install "10xgraph[sqlite_checkpoint]"
```

#### SQLite example

```python
import asyncio
from tenxgraph.core.graph import StateGraph
from tenxgraph.storage.checkpointer import SqliteCheckpointer
from tenxgraph.core.state import Message

# Path defaults to ~/.10xgraph/checkpointer.db if not provided
checkpointer = SqliteCheckpointer("agent_state.db")

graph = StateGraph()
# ... add nodes and edges ...
app = graph.compile(checkpointer=checkpointer)

async def main():
    await checkpointer.asetup()  # optional; tables are created lazily if omitted

    # First turn
    await app.ainvoke(
        {"messages": [Message.text_message("The deadline is Friday.")]},
        config={"thread_id": "project-1"},
    )

    # Second turn: resumes from the checkpoint
    result = await app.ainvoke(
        {"messages": [Message.text_message("When is the deadline?")]},
        config={"thread_id": "project-1"},
    )
    print(result["messages"][-1].text())

    await checkpointer.arelease()  # close the connection at shutdown

asyncio.run(main())
```

The `.db` file persists between process restarts, so each user's agent resumes all threads from disk. Pass `":memory:"` as the path for a temporary, in-memory database (useful in tests).

`SqliteCheckpointer` also keeps the tool execution ledger, in the `af_tool_executions` table, and takes `record_tool_result=False` to turn it off. See [Replay-safe tools](/docs/build/replay-safe-tools).

Do not use it when multiple processes or users share one backend. SQLite serializes writes and is not designed for concurrent writers; use `PgCheckpointer` instead.

### PgCheckpointer: production

`PgCheckpointer` is a dual-layer checkpointer designed for production: Redis caches hot state in memory, and PostgreSQL provides durable persistence. Both are required. Use it when more than one process shares state.

#### Install

```bash
pip install "10xgraph[pg_checkpoint]"
```

#### Minimal setup

```python
from tenxgraph.storage.checkpointer import PgCheckpointer

checkpointer = PgCheckpointer(
    postgres_dsn="postgresql://user:pass@localhost:5432/mydb",
    redis_url="redis://localhost:6379/0",
)
```

`PgCheckpointer` keys state by `user_id` as well as `thread_id`. If you omit `user_id` from the config, 10xGraph fills in `"anonymous"`, so pass a real one in multi-user apps.

#### Configuration

Every constructor option (`cache_ttl`, `state_history_limit`, `ddl_lock_timeout`, `record_tool_result` and the rest) is in [Checkpointers](/docs/reference/python/checkpointers#pgcheckpointer). `id_type` is deprecated: the id type follows the id generator.

#### Schema setup

`asetup()` (or the sync `setup()` outside a running event loop) creates the PostgreSQL tables and applies pending migrations. It is idempotent. Behind the API server you do not need to call it: the server calls `asetup()` at boot, and if that fails it logs the error and the checkpointer retries on first use, so a fresh Postgres works without a manual step. Call it yourself when you run the graph outside the API server and want errors at startup.

```python
import asyncio
from tenxgraph.storage.checkpointer import PgCheckpointer

checkpointer = PgCheckpointer(
    postgres_dsn="postgresql://user:pass@localhost:5432/mydb",
    redis_url="redis://localhost:6379/0",
)

asyncio.run(checkpointer.asetup())
```
Each setup DDL statement waits at most `ddl_lock_timeout` seconds (default 10) for a table lock and then raises `SetupLockTimeoutError`; retry once the other transaction ends. Details are in [Multi-tenant data](/docs/serve/security/tenancy#tenant-data).


#### Check that the checkpointer is reachable

`await checkpointer.aping()` returns when the backends answer and raises when they do not. It never creates the schema, so call `asetup()` first. The server calls it at startup and on `/health/ready`. See [Checkpointers](/docs/reference/python/checkpointers#aping).

Reference: [BaseCheckpointer](/docs/reference/python/checkpointers) · Source: [base_checkpointer.py](https://github.com/10xGraph/10xGraph/blob/main/tenxgraph/storage/checkpointer/base_checkpointer.py)

#### Multi-user isolation

By default, `PgCheckpointer` treats `user_id` as an **ownership boundary**. Threads, state, messages, and the [tool ledger](/docs/build/replay-safe-tools) are scoped to the authenticated user, so even if an attacker knows another user's `thread_id`, they cannot read, write, or delete it.

If you run single-tenant (one user, or an internal service with no real user identity), you can set `enforce_user_isolation=False` to skip the ownership check and save a database join per query:

```python
# Single-tenant deployment
checkpointer = PgCheckpointer(
    postgres_dsn="...",
    redis_url="...",
    enforce_user_isolation=False,
)
```

<aside class="callout callout-note" role="note"><p class="callout-title">Interaction with authentication</p>

Isolation is only meaningful if a real `user_id` reaches the checkpointer. The API server derives `user_id` from the authenticated caller and falls back to `"anonymous"` when no auth is configured. To enable per-user isolation on the server, set [`"auth": "jwt"`](/docs/serve/security/auth) (or another auth backend) in your `10xgraph.json`. With auth on, the server scopes every thread query to the caller's reach regardless.

</aside>

#### Tenant and extra columns

For several organizations or projects in one database, declare columns on the `threads` table that you own:

```python
checkpointer = PgCheckpointer(
    postgres_dsn="...",
    redis_url="...",
    tenant_columns={"org_id": "uuid", "project_id": "text"},
    extra_columns={"plan": "text"},
)
```

- **Tenant columns** isolate data like `user_id` does. The caller's reach (`own`, `tenant` or `all`, set by the caller's role) decides which of `user_id` and the tenant columns a thread must match. Required on thread creation by default; types are `text`, `bigint`, `integer` or `uuid`.
- **Extra columns** carry your own data (any Postgres type) and can be filtered with `alist_threads(config, filters=...)` and `GET /v1/threads?filters=`.
- Values are set when the thread is created, never change, and come **only from `config["user"]`**, which your auth class fills. Never read them from request config, metadata, state or model output.
- Declare the same tenant columns on `PgVectorStore`. `compile()` refuses a mismatch under `MODE=production` unless you pass `allow_tenant_mismatch=True`.
- `InMemoryCheckpointer` and `SqliteCheckpointer` raise if you pass these options.

Native row-level security, the full `BaseAuth` example, isolation scopes and the filter reference are in [Multi-tenant data](/docs/serve/security/tenancy#tenant-data).

Reference: [BaseAuth](/docs/reference/api-cli/configuration#auth) · Source: [base_auth.py](https://github.com/10xGraph/10xgraph-api/blob/main/tenxgraph_api/src/app/core/auth/base_auth.py)

#### State history retention

`state_history_limit` (default 20) is how many state versions a thread keeps; older ones are pruned on each write.

#### Tool results

Finished tool calls are kept in a ledger so a replay does not run them twice ([Replay-safe tools](/docs/build/replay-safe-tools)). Clear or prune it:

```python
await checkpointer.aclear_tool_results(config)                         # one thread
await checkpointer.aprune_tool_results(older_than=timedelta(days=7))   # all threads, returns the count
```

10xGraph never calls `aprune_tool_results`. Schedule it for runs that stopped and were never resumed. With `row_level_security=True`, use a database role that bypasses RLS. To turn recording off, set `record_tool_result=False` here or on a single `@tool`; a tool can then run twice after a crash or on resume. The full example, the worker job and the rules are in [Replay-safe tools](/docs/build/replay-safe-tools#prune-old-ledger-rows).

#### Complete production example

```python
import asyncio
import os
from tenxgraph.core.graph import StateGraph
from tenxgraph.storage.checkpointer import PgCheckpointer
from tenxgraph.core.state import Message

# Read credentials from environment (set before starting the app)
checkpointer = PgCheckpointer(
    postgres_dsn=os.environ["DATABASE_URL"],
    redis_url=os.environ["REDIS_URL"],
)

graph = StateGraph()
# ... add nodes and edges ...
app = graph.compile(checkpointer=checkpointer)

async def main():
    await checkpointer.asetup()

    # First user's request
    await app.ainvoke(
        {"messages": [Message.text_message("Deadline: Friday.")]},
        config={"thread_id": "alice-proj-1", "user_id": "alice"},
    )

    # Alice's second turn resumes her thread
    result = await app.ainvoke(
        {"messages": [Message.text_message("When is it?")]},
        config={"thread_id": "alice-proj-1", "user_id": "alice"},
    )
    print(result["messages"][-1].text())

asyncio.run(main())
```

### Verify it works

After setting up a checkpointer, verify it by running two consecutive `invoke()` calls on the same `thread_id`. The second should recall information from the first.

```python
# First request
result1 = app.invoke(
    {"messages": [Message.text_message("Store: name = Alice")]},
    config={"thread_id": "test-thread"},
)

# Second request: should recall Alice
result2 = app.invoke(
    {"messages": [Message.text_message("What name was stored?")]},
    config={"thread_id": "test-thread"},
)

# Verify the agent has memory
assert "Alice" in result2["messages"][-1].text()
```

### Run it in production

The server uses the checkpointer you pass to `graph.compile(checkpointer=...)`. `10xgraph.json` has no `checkpointer` key; the server refuses to start when one is set. `compile()` with no checkpointer falls back to `InMemoryCheckpointer` and logs a WARNING. A graph logs one WARNING per graph on its first run with no `user_id`. Behind the API server in production, or with `WEB_CONCURRENCY` above 1, an in-memory or SQLite checkpointer (or no Redis) also logs a WARNING that threads and limits are per process. Use `PgCheckpointer` when you run more than one worker, since workers share state only through it. Run one graph per process or container. See [Scaling and reliability](/docs/serve/platform/performance) and [Backup and restore](/docs/serve/data/your-database#backup-and-restore).

### Next steps

- [Durability and concurrency](#durability-and-concurrency): concurrency, history and the tool ledger.
- [Add human approval](/docs/build/human-approval#add-approval): pause and resume.
- [Server production checklist](/docs/serve/deploy/production-checklist).

<a id="postgres-and-redis"></a>
## Postgres and Redis in production

`PgCheckpointer` stores every thread's graph state in Postgres, which is the durable source of truth, and caches the latest state in Redis for fast reads. Use it when conversations must survive restarts, deploys and multiple server processes. For a single process or local work, a lighter checkpointer is enough.

### How the two layers divide the work

Postgres holds all durable data: threads, state snapshots, messages and the tool execution ledger. Redis holds only a cached copy of the latest state per thread, with a time to live. If a Redis read fails or misses, the checkpointer reads from Postgres and refills the cache.

| Layer | Holds | Loss impact |
|---|---|---|
| Postgres | Threads, versioned state snapshots, messages, tool execution results | Thread history is lost unless restored from backup |
| Redis | Cached latest state, keyed `state_cache:<thread_id>:<user_id>`, TTL 86400 seconds by default | None; the next read falls back to Postgres |

Concurrent writers are serialized in Postgres, not Redis. Each durable write takes a row lock on the thread and checks a per-thread `version` number, so a stale run fails with `StaleStateError` instead of overwriting newer state. See [Durability and concurrency](#durability-and-concurrency) for that behavior.

### Install the extra

The `pg_checkpoint` extra installs the async Postgres driver and the Redis client.

```bash
# installs asyncpg>=0.29.0 and redis>=4.2
pip install "10xgraph[pg_checkpoint]"
```

Without the extra, constructing `PgCheckpointer` raises an `ImportError` that points back to this command. The example below also needs a model provider, so add one, for example `pip install "10xgraph[pg_checkpoint,google-genai]"`.

### Run Postgres and Redis locally

For development, run both services with Docker Compose.

```yaml
# docker-compose.yml
services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: tenx
      POSTGRES_PASSWORD: tenx
      POSTGRES_DB: tenx
    ports: ["5432:5432"]
    volumes: [pgdata:/var/lib/postgresql/data]

  redis:
    image: redis:7-alpine
    ports: ["6379:6379"]

volumes:
  pgdata:
```

Start them with `docker compose up -d`.

If you run `10xgraph dev` on the host, publish the ports on `127.0.0.1` (`"127.0.0.1:5432:5432"`) and use `localhost`, not the service name, in your connection URLs. The server's startup check fails at boot otherwise. See [Run `10xgraph dev` against Docker backends](/docs/serve/run#run-10xgraph-dev-against-docker-backends).

### Create a checkpointer and resume a thread

Pass the checkpointer to `compile`, then invoke the graph with the same `thread_id` to continue a conversation. The tables are created on first use, so no manual migration step is needed for a new database.

```python
# app.py
from dotenv import load_dotenv

from tenxgraph.core.state import AgentState, Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import PgCheckpointer

load_dotenv()

checkpointer = PgCheckpointer(
    # Plain DSN: it is passed directly to asyncpg.create_pool
    postgres_dsn="postgresql://tenx:tenx@localhost:5432/tenx",
    redis_url="redis://localhost:6379/0",
)

agent = ReactAgent(
    model="google/gemini-2.5-flash",
    provider="google",
    system_prompt=[{"role": "system", "content": "You are a helpful assistant."}],
    tools=[],
)
app = agent.compile(checkpointer=checkpointer)

# First turn on thread "user-42"
app.invoke(
    {"messages": [Message.text_message("My name is Alex.")]},
    config={"thread_id": "user-42", "user_id": "alex"},
)

# Later turn, even from another process: same thread_id and user_id
result = app.invoke(
    {"messages": [Message.text_message("What is my name?")]},
    config={"thread_id": "user-42", "user_id": "alex"},
)
print(result["messages"][-1])
```

The model's reply varies, but it can answer from the earlier turn because the state was loaded from the checkpointer. Thread ids survive process restarts and deploys because the data lives in Postgres.

A graph built directly with `StateGraph` takes the same argument: `graph.compile(checkpointer=checkpointer)`.

#### Constructor parameters

You must supply one Postgres source (`postgres_dsn` or `pg_pool`) and one Redis source (`redis_url`, `redis_pool` or `redis`), otherwise a `ValueError` is raised.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `postgres_dsn` | `str` | `None` | Postgres connection string for a pool the checkpointer creates |
| `pg_pool` | asyncpg `Pool` | `None` | Existing pool to use instead |
| `pool_config` | `dict` | `None` | Extra keyword arguments for `asyncpg.create_pool` (for example `min_size`, `max_size`). A pool built from `postgres_dsn` skips asyncpg's reset query on release; `{"reset": None}` restores it. See [Performance tuning](/docs/serve/platform/performance#performance-tuning) |
| `redis_url` | `str` | `None` | Redis URL for a pool the checkpointer creates |
| `redis` | Redis client | `None` | Existing `redis.asyncio.Redis` instance |
| `redis_pool` | `ConnectionPool` | `None` | Existing Redis connection pool |
| `redis_pool_config` | `dict` | `None` | Extra keyword arguments for the Redis pool, merged over the defaults. The pool is capped at `max_connections=50`, and a caller past the cap waits up to `timeout=5.0` seconds for a free connection. Override either key. |
| `redis_breaker_cooldown` | `float` (kwarg) | `5.0` | Seconds to skip Redis after a connection failure. The checkpointer falls back to Postgres (or no cache) at once during the cool-down, so a Redis outage does not slow every run step. `0` disables it. |
| `schema` | `str` | `"public"` | Postgres schema for the tables. Must match `^[a-zA-Z_][a-zA-Z0-9_]*$` |
| `cache_ttl` | `int` (kwarg) | `86400` | Redis cache lifetime in seconds |
| `state_history_limit` | `int` (kwarg) | `20` | State snapshots kept per thread; older ones are pruned on each durable write |
| `enforce_user_isolation` | `bool` (kwarg) | `True` | Scope threads, state and messages to the `user_id` in the config |
| `user_id_type` | `str` (kwarg) | `"string"` | Column type for `user_id`: `string`, `int` or `bigint` |
| `release_resources` | `bool` (kwarg) | `False` | Also close pools you passed in when `arelease()` runs |
| `tenant_columns` | `list` or `dict` (kwarg) | `None` | Columns on `threads` that isolate data, such as `{"org_id": "uuid"}`. Allowed types: `text`, `bigint`, `integer`, `uuid`. Values come only from `config["user"]` |
| `extra_columns` | `list` or `dict` (kwarg) | `None` | Your own data columns on `threads`, any Postgres type, filterable in `alist_threads` |
| `row_level_security` | `bool` (kwarg) | `False` | Also enforce tenant columns with Postgres row-level security. Needs `tenant_columns` |

### Schema

The checkpointer creates five tables in the configured schema and records the schema version in `schema_version`. Schema creation and upgrades run under a Postgres advisory lock, so several processes starting at once are safe, and the DDL is idempotent.

| Table | Purpose | Main columns |
|---|---|---|
| `threads` | One row per thread | `thread_id` (primary key), `thread_name`, `user_id`, `created_at`, `updated_at`, `meta` (jsonb), plus your tenant and extra columns |
| `states` | Versioned state snapshots | `state_id`, `thread_id`, `version` (bigint), `state_data` (jsonb), `created_at`, `updated_at`, `meta` |
| `messages` | Messages per thread | `message_id`, `thread_id`, `role` (enum), `content`, `tool_calls` (jsonb), `tool_call_id`, `total_tokens`, `usages` (jsonb), `meta` |
| `tool_executions` | Tool results keyed by `(thread_id, tool_call_id)`, so a replayed node does not re-run finished tools | `thread_id`, `tool_call_id`, `result` (jsonb), `created_at` |
| `schema_version` | Applied schema versions (currently 6) | `version`, `applied_at` |

Notes on the types:

- `states` has a unique index on `(thread_id, version)`. That index is what makes concurrent appends collide instead of duplicating a version.
- `messages.role` is a Postgres enum `message_role` with the values `user`, `assistant`, `system` and `tool`.
- `thread_id` is `VARCHAR(255)` by default. The id type follows the `generated_id_type` setting (`string`, `int` or `bigint`).
- `states` and `messages` reference `threads` with `ON DELETE CASCADE`, so deleting a thread row deletes its history.

### Sizing

These figures are planning estimates for your own load tests, not measured limits. State is stored as JSON, so row size follows your messages and custom state.

| Resource | Rule of thumb |
|---|---|
| Postgres storage | Rows per thread grow with turns, but `state_history_limit` caps snapshots at 20 per thread by default. Messages are not pruned. |
| Postgres connections | `(pools per process * WEB_CONCURRENCY * replicas) + worker pools + headroom` stays below Postgres `max_connections` (asyncpg defaults to `min_size=10, max_size=10` per pool when omitted) |
| Redis memory | One cached state document per active thread, expiring after `cache_ttl`. Multiply your typical serialized state size by active threads. |

When you use both `PgCheckpointer` and `PgVectorStore`, each worker process creates two Postgres pools (and Kubernetes `--k8s` runs one process per replica instead of `WEB_CONCURRENCY`). With asyncpg's default `max_size=10`, 2 pools across 2 Gunicorn workers and 2 replicas can open up to 80 connections before counting background workers, migrations, or admin sessions. Set explicit `pool_config={"min_size": ..., "max_size": ...}` bounds so the maximum sum stays comfortably under Postgres `max_connections`.

Watch p95 write latency and connection wait time rather than relying on a fixed instance size.

### Pooling and concurrency

By default the checkpointer builds its own asyncpg pool lazily on first use from `postgres_dsn`. Tune it with `pool_config`, whose keys are passed to `asyncpg.create_pool`. By default the pool skips asyncpg's reset query on release; set `{"reset": None}` to restore it (see [Performance tuning](/docs/serve/platform/performance#performance-tuning)).

```python
from tenxgraph.storage.checkpointer import PgCheckpointer

checkpointer = PgCheckpointer(
    postgres_dsn="postgresql://tenx:tenx@localhost:5432/tenx",
    redis_url="redis://localhost:6379/0",
    pool_config={"min_size": 5, "max_size": 20},  # asyncpg pool bounds
)
```

If your application already owns a pool, pass it as `pg_pool`. The checkpointer uses it and does not close it on `arelease()` unless you set `release_resources=True`.

```python
import asyncio

import asyncpg

from tenxgraph.storage.checkpointer import PgCheckpointer


async def main() -> None:
    # Shared pool owned by the application
    pool = await asyncpg.create_pool(
        "postgresql://tenx:tenx@localhost:5432/tenx", min_size=5, max_size=20
    )
    checkpointer = PgCheckpointer(pg_pool=pool, redis_url="redis://localhost:6379/0")
    try:
        ...  # compile a graph with this checkpointer and run it
    finally:
        await checkpointer.arelease()  # closes only what the checkpointer created (Redis here)
        await pool.close()


asyncio.run(main())
```

Replace the `...` line with your own graph run.

### Multi-tenant scoping

`enforce_user_isolation` is on by default, so every query is scoped to the `user_id` in the config. Knowing another user's `thread_id` is not enough to read or delete their thread. For several organizations or projects, declare `tenant_columns` (for example `org_id`) so isolation matches on those columns as well as `user_id`; they are set from `config["user"]`, which your auth class fills. See [Multi-tenant data](/docs/serve/security/tenancy#tenant-data). Without tenant columns, put the tenant in the thread id or the user id so tenants stay separate.

```python
config = {
    "thread_id": f"tenant-{tenant_id}:session-{session_id}",
    "user_id": f"{tenant_id}:{user_id}",  # ownership boundary enforced by the checkpointer
}
```

If you omit `user_id`, the compiled graph substitutes a shared anonymous id and logs a warning, so every caller without a user id shares one identity. Enable auth, or pass `user_id` yourself, for any multi-user deployment. Set `enforce_user_isolation=False` only for single-tenant apps with no real user identity. Then queries key on `thread_id` alone and the id must be treated as a secret.

### Backups and recovery

Back up Postgres; do not back up Redis. Use your managed service's automated backups with point-in-time recovery. If Postgres is lost, thread history is lost to the extent of your backup window.

Redis is a cache. If it restarts or evicts keys, reads fall through to Postgres and repopulate the cache. After restoring Postgres from a backup, flush the cached `state_cache:*` keys so Redis cannot serve state newer than the restored data.

### Maintenance and cleanup

Snapshots are pruned automatically, but threads and messages accumulate. Delete old threads in SQL; the cascade removes their states, messages and tool executions.

```sql
-- Remove threads idle for 90 days (cascades to states, messages, tool_executions)
DELETE FROM "public"."threads"
WHERE updated_at < NOW() - INTERVAL '90 days';
```

SQL deletes do not touch Redis. Cached entries expire on their own after `cache_ttl`. To remove one thread cleanly, including its cache key, call `await checkpointer.aclean_thread({"thread_id": "user-42", "user_id": "alex"})`.

Run autovacuum or a periodic `VACUUM` to reclaim space after large deletes.

### Common issues

| Symptom | Cause and fix |
|---|---|
| `ValueError: Either redis_url, redis_pool or redis instance must be provided.` | Redis is mandatory. Add a Redis source. |
| `ValueError: Either postgres_dsn or pg_pool must be provided.` | Pass a DSN or an asyncpg pool. |
| `ImportError` mentioning `asyncpg` or `redis` | Run `pip install "10xgraph[pg_checkpoint]"`. |
| Connection error with a `postgresql+asyncpg://` URL | Use `postgresql://`. The DSN goes directly to asyncpg. |
| Every call starts a fresh conversation | You did not pass a stable `thread_id`; a random one is generated per call. |
| Thread not found for a user who knows the id | Working as intended with `enforce_user_isolation=True`; the `user_id` must match the owner. |
| Large database | Messages are stored in full. Trim long outputs or keep large files in the media store. See [state and messages](/docs/build/graphs#state-and-messages). |
| `ValueError: Invalid schema name` | `schema` must match `^[a-zA-Z_][a-zA-Z0-9_]*$`. |

### Related pages

- [Checkpointing and threads](#threads-and-the-config-dict)
- [Long-term memory](/docs/build/memory)
- [How to use PgVectorStore](/docs/build/memory#pgvectorstore) (memory in the same Postgres)
- [Multi-tenant data](/docs/serve/security/tenancy#tenant-data)
- [Set up checkpointing](#set-up)
- [Durability and concurrency](#durability-and-concurrency)
- [Production checklist](/docs/serve/deploy/production-checklist)

<a id="hot-and-cold-state"></a>
## How PgCheckpointer stores threads

`PgCheckpointer` keeps thread state in two layers: a durable, versioned layer in PostgreSQL and a hot cache in Redis with a TTL.

This covers thread state only. For facts that last across threads, see [Long-term memory](/docs/build/memory).

### The two-layer model

| Layer | Purpose | Lifetime | Guarantees |
|---|---|---|---|
| Hot cache | Fast reads, reduces Postgres load | TTL (default 86400 seconds / 24 hours) | Best-effort; failures are logged, never raised |
| Durable storage | Persistent, versioned history | Until thread is deleted | Atomic, transactional, authoritative |

PostgreSQL is the source of truth. Redis is expendable: if it crashes or the cache entry expires, the next read simply falls back to Postgres.

### The write path: durable first, then cache

When the graph loop checkpoints state, it calls `PgCheckpointer.aput_checkpoint()` and then `aput_state_cache()`, two sequential operations:

#### 1. Durable write to PostgreSQL

State and messages are written in a single database transaction that:

1. Creates the thread row if absent and locks it (`SELECT ... FOR UPDATE`) to serialize writers, so concurrent workers on the same thread cannot collide. When isolation is active, it also rejects a thread owned by a different user.
2. Performs an optimistic version check: reads the highest version in the `states` table and, if the run recorded a version when it read the state, raises `StaleStateError` if the two differ because another run committed in the meantime
3. If the check passes, inserts a new row with `version = current_version + 1` and the serialized state data
4. Inserts any new messages into the `messages` table
5. Prunes states older than the `state_history_limit` window (default 20 rows)
6. Commits the transaction

If PostgreSQL fails before commit, the transaction is rolled back and no state is persisted. The run's thread is left unchanged.

#### 2. Cache refresh to Redis

After PostgreSQL commits, the graph loop writes the same state to Redis under the key `state_cache:{thread_id}:{user_id}` with the configured TTL. This cache write is atomic via a Lua script with a version guard: the script only writes if the incoming version is equal to or newer than the cached one, so a stale run cannot overwrite a newer cached state.

If the Redis write fails, the failure is logged and ignored. The durable state is safe in PostgreSQL, and the next read will fall back to Postgres and refresh the cache.

### The read path: cache-aware with atomic fallback

At the start of a run, the graph calls `PgCheckpointer.aget_state_cache()` (falling back to `aget_state()`) to retrieve the thread's latest state:

1. **Redis hit**: Read `state_cache:{thread_id}:{user_id}` from Redis and compare its embedded version (`__checkpoint_version__`) with the thread's current version in Postgres (one small `MAX(version)` read). If they match, restore it into `config['_checkpoint_version']` and return the state; if not, drop the cache entry and read from Postgres.

2. **Redis miss or error**: Execute a Postgres read:
   - Query `SELECT version, state_data FROM states WHERE thread_id = ? ORDER BY version DESC, state_id DESC LIMIT 1`, scoped to the owning user through the `threads` table when isolation is active
   - Deserialize the state and extract the version
   - Populate `config['_checkpoint_version']` with this version
   - Return the state

3. **Thread not found in Postgres**: Return `None`. The graph will initialize a fresh `AgentState` and use the incoming messages (if any) to populate it.

4. **Cache refreshed on miss**: If the Postgres read succeeded, immediately write the result back to the Redis cache (with TTL) so the next call to this thread hits the cache.

A cache hit skips loading and decoding the full state from Postgres.

### Versions and optimistic concurrency control

Every call to `aput_checkpoint()` or `aput_state()` performs a compare-and-swap:

1. The run reads a thread's state at the start and records its `version` in `config['_checkpoint_version']`
2. The run executes its graph
3. At each checkpoint, the write checks if that version still matches the thread's highest version in Postgres
4. If another run committed a new version in the meantime, the write raises `StaleStateError` instead of updating

The check runs inside the transaction, after the thread row is locked and before the insert. If the check fails:

- The transaction is rolled back (no state is persisted)
- The cached entry is invalidated (dropped from Redis) to prevent the thread from staying stuck on stale data
- `StaleStateError` is raised to the caller

This prevents lost updates: each run's writes are serialized by version number, and concurrent runs that started from the same version cannot both commit.

### History pruning and bounded growth

`PgCheckpointer` keeps the newest `state_history_limit` snapshots per thread (default 20) and deletes older ones in the same statement as each insert.

This prevents the `states` table from growing indefinitely. The 20-row window is enough for debugging the recent execution history but not an audit log. If you need to preserve all history, export it before it is pruned, or increase `state_history_limit` (at the cost of more Postgres storage).

Messages are stored separately in the `messages` table and are not automatically pruned by version limits (only by explicit deletion or thread cleanup).

### Database schema and table structure

The `PgCheckpointer.asetup()` method creates these tables (in the specified schema, default `public`):

| Table | Purpose |
|---|---|
| `threads` | Thread metadata: `thread_id`, `thread_name`, `user_id`, `created_at`, `updated_at`, `meta`, plus any tenant and extra columns you declare |
| `states` | Versioned state snapshots: `thread_id`, `version`, `state_data` (JSONB), `created_at`, `updated_at`, `meta` |
| `messages` | Message history: message id, `thread_id`, `role`, `content`, `tool_calls`, `tool_call_id`, token usage and `meta` columns |
| `tool_executions` | Tool call ledger for replay safety: `thread_id`, `tool_call_id`, `result`, `created_at` |
| `schema_version` | Tracks migrations |

The `states` table has a unique index on `(thread_id, version)` to enforce one row per version per thread. Writes lock the thread's row in `threads` to serialize concurrent writers.

### User isolation and scoping

By default, `enforce_user_isolation=True`. The `states` and `messages` tables carry no `user_id`; ownership lives on `threads`, so queries are scoped through it (`thread_id IN (SELECT thread_id FROM threads WHERE user_id = ?)`) using the `user_id` in the config dict. This prevents one user from reading or writing another user's thread, even if they know the `thread_id`. When the API server supplies an identity in `config["user"]`, the identity's reach (`own`, `tenant` or `all`) decides which rows a query can match.

`PgCheckpointer` raises a `ValueError` on a read or write if `user_id` is missing from the config. The API server fills `user_id` from the authenticated request (or sets it to `"anonymous"` if no auth is configured). Turn off isolation only for single-tenant deployments where all threads are logically shared.

For several organizations or projects in one database, declare `tenant_columns` (such as `org_id`) and `extra_columns` on `PgCheckpointer`. They are columns on `threads`, set once when the thread is created and read only from `config["user"]`. The same scoping then runs through the thread row, so a caller's reach can match on `org_id` and `project_id` as well as `user_id`. Threads created before you added a tenant column hold `NULL` there and are hidden from callers whose reach filters on it until you backfill them. See [Multi-tenant data](/docs/serve/security/tenancy#tenant-data).

### Related concepts

- **Durability and concurrency**: For handling StaleStateError, thread isolation, and optimistic concurrency patterns, see [Durability and concurrency](#durability-and-concurrency).
- **Thread lifecycle**: For the config dict, thread_id, and user_id, see [Checkpointing and threads](#threads-and-the-config-dict).
- **Multi-tenant data**: Tenant and extra columns on `threads`, reach and filters, see [Multi-tenant data](/docs/serve/security/tenancy#tenant-data).
- **Long-term memory**: The checkpointer is thread-scoped. For memories shared across threads, see [Long-term memory](/docs/build/memory).
- **Replay-safe tools**: How the tool ledger uses durable writes to prevent tools from running twice on resume, see [Replay-safe tools](/docs/build/replay-safe-tools).
- **Set up checkpointing**: Choosing and configuring a checkpointer, see [Set up checkpointing](#set-up).

<a id="durability-and-concurrency"></a>
## Concurrency and per-step durability

Several processes can advance the same thread. `PgCheckpointer` versions each thread's state so a stale writer fails instead of overwriting newer work, and saves after every step so a crash replays at most one node. This guide shows how to handle the conflict and tune the per-step save. Thread and user isolation and the state history limit are in [Set up checkpointing](#set-up); the tool ledger that stops a replayed tool from running twice is in [Replay-safe tools](/docs/build/replay-safe-tools).

### Optimistic concurrency and StaleStateError

When multiple server instances or processes try to advance the same thread concurrently, a collision is possible. For example, two API servers might both read the current state at version 5, and both try to write version 6 based on their work. The second write would silently overwrite the first, losing data (a lost update problem).

10xGraph prevents this using **optimistic concurrency control**. When a graph reads state, the checkpointer records the version number into `config["_checkpoint_version"]`. On the next write, the checkpointer performs a compare-and-swap: the write succeeds only if no other execution has advanced the version in the meantime. If another execution committed a newer version, the write is rejected with a `StaleStateError`.

`StaleStateError` has `error_code` `STORAGE_CONFLICT_001` when `PgCheckpointer` raises it (the class default is `STORAGE_CONFLICT_000`) and `context` with `thread_id`, `expected_version` and `current_version`.

When a `StaleStateError` occurs, the cached state for that thread is invalidated. The next read will fetch the current state from Postgres instead of a stale cache. The standard recovery is to re-read the thread's state and retry the turn.

This is what makes it safe to run several server instances or load-balanced workers against one `thread_id`: concurrent attempts will fail loudly instead of silently overwriting each other's work.

<aside class="callout callout-warning" role="warning"><p class="callout-title">Retrying on conflict</p>

You do not reload the thread by hand: a retry reads the latest state, because the version is tracked on an internal copy of `config`, never on the dict you pass. The failed attempt has already saved the user message to the thread (without a reply). Messages are saved by `message_id`, so build the input once and reuse the same `Message` on every retry. A new `Message` per retry (a new id) stores the user message twice.

Over the API a conflict answers `409` with `error` `state_conflict`. The server stores its own message ids, but it remembers the `message_id` you sent, so resend the same message with the same `message_id`: the run continues from where it stopped without saving the message again. The same works after a failed, cancelled or stopped run, or a server crash. Once the run completed, a resend gets `409` `MESSAGE_ALREADY_PROCESSED`. A message sent without a `message_id` (the TypeScript client sends none unless you set one) cannot be recognised and is stored twice. The server's [one run per thread](/docs/serve/call-your-agent#one-run-per-thread) lock keeps two API runs off one thread, so there the conflict only comes from a writer outside the API.

```python
import asyncio

from tenxgraph.core.exceptions import StaleStateError


async def safe_invoke(app, input_data, thread_id):
    # input_data is built once by the caller, so every attempt sends the same message ids.
    config = {"thread_id": thread_id}
    max_retries = 3
    for attempt in range(max_retries):
        try:
            return await app.ainvoke(input_data, config=config)
        except StaleStateError:
            if attempt == max_retries - 1:
                raise  # Give up after max retries
            await asyncio.sleep(0.1 * (2 ** attempt))  # Exponential backoff
```

</aside>

### Per-step durable checkpoints

By default, the runtime persists a durable checkpoint after every completed node. This means a process killed mid-execution will replay at most one node on recovery (not the entire graph from the start).

Only **new** messages not yet in the database are written during a checkpoint, so long-running graphs do not re-upsert their entire history on each step.

To trade crash granularity for fewer database writes, you can disable per-step checkpoints per run:

```python
result = app.invoke(
    input_data,
    config={
        "thread_id": "t-1",
        "durable_checkpoint_every_step": False,  # only checkpoint at the end
    },
)
```

Disabling this makes sense when you have many short nodes and the overhead of per-step writes matters. Enabling it (the default) is safer for long-running graphs because recovery only replays one node instead of the entire graph.

Tool calls that already finished are not run again when a node replays: see [Replay-safe tools](/docs/build/replay-safe-tools).

### Run it in production

The server returns `409` when a second run starts on a busy thread (or waits up to 30 seconds with `on_busy`), and `StaleStateError` surfaces as a conflict instead of a lost write. Run `PgCheckpointer` with the shared Postgres and Redis behind every worker, and back up Postgres. See [Scaling and reliability](/docs/serve/platform/performance) and [Backup and restore](/docs/serve/data/your-database#backup-and-restore).

<a id="example"></a>
## Example: persist a conversation across processes

A checkpointer saves an agent's conversation so it can continue by `thread_id`, even after the process restarts. This example runs the same weather agent against three checkpointers: in-memory, SQLite and PostgreSQL with Redis. The agent uses DeepSeek `deepseek-chat` through its OpenAI-compatible endpoint.

### What you will build

The same small weather agent, run against three checkpointers. Each script chats on a fixed `thread_id`, so a conversation continues where it left off. With SQLite and PostgreSQL you run the script twice, in two separate processes: the first run tells the agent your name and city, and the second run asks it to recall them. After each chat the script lists threads and reads the saved state and messages back.

### Key concepts

- `InMemoryCheckpointer()`: the default. Keeps state in the process, so nothing survives a restart.
- `SqliteCheckpointer(db_path)`: one SQLite file for state, messages and threads. Defaults to `~/.10xgraph/checkpointer.db` when `db_path` is omitted.
- `PgCheckpointer(postgres_dsn=..., redis_url=...)`: PostgreSQL for durable storage plus Redis for the hot cache. Other arguments are `pg_pool`, `redis`, `schema`, `pool_config` and `redis_pool_config`.
- `graph.compile(checkpointer=...)`: attaches the checkpointer to the graph.
- `thread_id` and `user_id` in the run config: `thread_id` selects the conversation, `user_id` scopes thread ownership.
- Read methods: `aget_state(config)`, `alist_messages(config, search=, offset=, limit=)`, `alist_threads(config, search=, offset=, limit=)`, `aget_thread(config)`.
- `aput_thread(config, ThreadInfo(...))`: optionally registers thread metadata such as a name.
- `await graph.aclose()`: flushes pending writes and releases connections.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph/agentflow
pip install "10xgraph[openai,sqlite_checkpoint,pg_checkpoint]" python-dotenv
export DEEPSEEK_API_KEY="..."
```

For `postgres.py`, start the services first (Docker required):

```bash
docker compose -f examples/persistence/docker-compose.yml up -d
```

`POSTGRES_DSN` and `REDIS_URL` override the defaults (`postgresql://tenx:tenx@localhost:5432/tenx` and `redis://localhost:6379/0`).

```bash
python examples/persistence/in_memory.py

python examples/persistence/sqlite.py   # run it twice
python examples/persistence/sqlite.py

python examples/persistence/postgres.py # run it twice
python examples/persistence/postgres.py
```

Delete `conversations.db` (created in the working directory) to start over with SQLite. For Postgres, use `docker compose ... down -v`.

### How the code works

#### Choosing a checkpointer

Only one line differs between the three scripts.

```python
    checkpointer = InMemoryCheckpointer()
```

```python
    checkpointer = SqliteCheckpointer("conversations.db")
```

```python
    checkpointer = PgCheckpointer(
        postgres_dsn=os.getenv("POSTGRES_DSN", "postgresql://tenx:tenx@localhost:5432/tenx"),
        redis_url=os.getenv("REDIS_URL", "redis://localhost:6379/0"),
    )
    await checkpointer.asetup()  # creates the tables on first use; safe to repeat
```

`PgCheckpointer` enforces user isolation by default, so reads with a different `user_id` do not see the thread. Pass `enforce_user_isolation=False` for a single-tenant app.

#### The agent and thread

```python
    agent = ReactAgent(
        model="deepseek-chat",  # DeepSeek through its OpenAI-compatible endpoint
        base_url="https://api.deepseek.com",
        api_key=os.environ["DEEPSEEK_API_KEY"],
        system_prompt=[{"role": "system", "content": "You are a friendly assistant."}],
        tools=[get_weather],
    )
    graph = agent.compile(checkpointer=checkpointer)
    # thread_id picks the conversation. user_id scopes ownership of the thread.
    config = {"thread_id": "customer-42", "user_id": "demo-user"}
```

`base_url` and `api_key` point the OpenAI client at DeepSeek. `compile(checkpointer=...)` attaches storage. The config is the same on every run, which is what makes the conversation continue.

#### Same thread, separate runs (`sqlite.py`, `postgres.py`)

```python
    saved = await checkpointer.alist_messages(config)
    print(f"Restored {len(saved)} message(s) for this thread.\n")
    if not saved:
        await chat(graph, "Hi, my name is Sam and I live in Lisbon.", config)
    else:
        await chat(graph, "What is my name, and what is the weather where I live?", config)
```

On the second process, the checkpointer returns the earlier messages before the agent runs, and the agent answers from them. `in_memory.py` cannot cross processes, so it makes both calls in one process on the same thread to show the same behaviour:

```python
    await chat(graph, "Hi, my name is Sam and I live in Lisbon.", config)
    print("--- second run, same thread_id ---")
    await chat(graph, "What is my name, and what is the weather where I live?", config)
```

#### Thread metadata

```python
    if await checkpointer.aget_thread(config) is None:
        info = ThreadInfo(
            thread_id=config["thread_id"], thread_name="Customer 42 chat", user_id=config["user_id"]
        )
        await checkpointer.aput_thread(config, info)
```

The graph writes state and messages itself. Thread metadata is separate: the scripts register a `ThreadInfo` so `alist_threads` has something to list. It is optional.

#### Reading back

```python
    state = await checkpointer.aget_state(config)
    print(f"\nstate: {len(state.context)} messages, step {state.execution_meta.step}")

    messages = await checkpointer.alist_messages(config)
    for m in messages:
        print(f"  [{m.role}] {m.text()[:70]}")

    threads = await checkpointer.alist_threads(config)
    print("threads:", [(t.thread_id, t.thread_name) for t in threads])
```

`aget_state` returns the full `AgentState`, `alist_messages` returns stored messages with paging, and `alist_threads` returns `ThreadInfo` records. `in_memory.py` prints `state.context` instead of `alist_messages`, because the in-memory checkpointer can return the messages of a finished run twice.

#### Closing

```python
    await graph.aclose()
```

This waits for background checkpoint writes and then releases the checkpointer's connections. See [graceful shutdown](/docs/serve/deploy#graceful-shutdown-example).

#### `docker-compose.yml`

It starts `postgres:16` with user, password and database all set to `tenx`, and `redis:7`, both with health checks. These match the default DSN and Redis URL in `postgres.py`. The `pgdata` volume keeps data between restarts.

### Full code

#### in_memory.py

```python
"""Persist conversation state in process memory with InMemoryCheckpointer.

Two calls on the same thread_id: the second remembers the first, but nothing survives
a restart. Then it lists threads and reads state and messages back.
Run: python examples/persistence/in_memory.py
"""

import asyncio
import os

from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils import ThreadInfo


load_dotenv()


def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"It is 21 C and sunny in {city}."


async def chat(graph, text: str, config: dict) -> None:
    result = await graph.ainvoke({"messages": [Message.text_message(text)]}, config)
    print("user:     ", text)
    print("assistant:", result["messages"][-1].text())


async def main() -> None:
    # The default checkpointer. Good for tests and demos; nothing survives a restart.
    checkpointer = InMemoryCheckpointer()

    agent = ReactAgent(
        model="deepseek-chat",  # DeepSeek through its OpenAI-compatible endpoint
        base_url="https://api.deepseek.com",
        api_key=os.environ["DEEPSEEK_API_KEY"],
        system_prompt=[{"role": "system", "content": "You are a friendly assistant."}],
        tools=[get_weather],
    )
    graph = agent.compile(checkpointer=checkpointer)
    # thread_id picks the conversation. user_id scopes ownership of the thread.
    config = {"thread_id": "customer-42", "user_id": "demo-user"}

    # An in-memory checkpointer lives as long as this process. Two separate runs are
    # simulated with two calls on the same thread_id and the same checkpointer object.
    await chat(graph, "Hi, my name is Sam and I live in Lisbon.", config)
    print("--- second run, same thread_id ---")
    await chat(graph, "What is my name, and what is the weather where I live?", config)

    # The graph saves state and messages by itself. Thread metadata, such as a display
    # name for a thread list, is registered explicitly. It is optional.
    if await checkpointer.aget_thread(config) is None:
        info = ThreadInfo(
            thread_id=config["thread_id"], thread_name="Customer 42 chat", user_id=config["user_id"]
        )
        await checkpointer.aput_thread(config, info)

    # Read what was stored. All of these take the same config dict.
    state = await checkpointer.aget_state(config)
    print(f"\nstate: {len(state.context)} messages, step {state.execution_meta.step}")

    # state.context is the conversation the agent will see on the next turn.
    for m in state.context:
        print(f"  [{m.role}] {m.text()[:70]}")

    threads = await checkpointer.alist_threads(config)
    print("threads:", [(t.thread_id, t.thread_name) for t in threads])
    info = await checkpointer.aget_thread(config)
    print("thread info:", info.thread_id if info else None)

    # Flushes background checkpoint writes and releases the connections.
    await graph.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```

#### sqlite.py

```python
"""Persist conversation state in one local SQLite file with SqliteCheckpointer.

Run it twice with the same thread_id: the second process continues the first. Then it
lists threads and reads state and messages back.
Run: python examples/persistence/sqlite.py
"""

import asyncio
import os

from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import SqliteCheckpointer
from tenxgraph.utils import ThreadInfo


load_dotenv()


def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"It is 21 C and sunny in {city}."


async def chat(graph, text: str, config: dict) -> None:
    result = await graph.ainvoke({"messages": [Message.text_message(text)]}, config)
    print("user:     ", text)
    print("assistant:", result["messages"][-1].text())


async def main() -> None:
    # One file holds state, messages and threads. Needs: pip install "10xgraph[sqlite_checkpoint]"
    # The default path (db_path=None) is ~/.10xgraph/checkpointer.db.
    checkpointer = SqliteCheckpointer("conversations.db")

    agent = ReactAgent(
        model="deepseek-chat",  # DeepSeek through its OpenAI-compatible endpoint
        base_url="https://api.deepseek.com",
        api_key=os.environ["DEEPSEEK_API_KEY"],
        system_prompt=[{"role": "system", "content": "You are a friendly assistant."}],
        tools=[get_weather],
    )
    graph = agent.compile(checkpointer=checkpointer)
    # thread_id picks the conversation. user_id scopes ownership of the thread.
    config = {"thread_id": "customer-42", "user_id": "demo-user"}

    # Run this script twice. The first run teaches the agent a fact and the second run
    # finds it again, because the thread was saved outside this process.
    saved = await checkpointer.alist_messages(config)
    print(f"Restored {len(saved)} message(s) for this thread.\n")
    if not saved:
        await chat(graph, "Hi, my name is Sam and I live in Lisbon.", config)
    else:
        await chat(graph, "What is my name, and what is the weather where I live?", config)

    # The graph saves state and messages by itself. Thread metadata, such as a display
    # name for a thread list, is registered explicitly. It is optional.
    if await checkpointer.aget_thread(config) is None:
        info = ThreadInfo(
            thread_id=config["thread_id"], thread_name="Customer 42 chat", user_id=config["user_id"]
        )
        await checkpointer.aput_thread(config, info)

    # Read what was stored. All of these take the same config dict.
    state = await checkpointer.aget_state(config)
    print(f"\nstate: {len(state.context)} messages, step {state.execution_meta.step}")

    messages = await checkpointer.alist_messages(config)
    for m in messages:
        print(f"  [{m.role}] {m.text()[:70]}")

    threads = await checkpointer.alist_threads(config)
    print("threads:", [(t.thread_id, t.thread_name) for t in threads])
    info = await checkpointer.aget_thread(config)
    print("thread info:", info.thread_id if info else None)

    # Flushes background checkpoint writes and releases the connections.
    await graph.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```

#### postgres.py

```python
"""Persist conversation state in PostgreSQL with a Redis cache using PgCheckpointer.

Run it twice with the same thread_id: the second process continues the first. Then it
lists threads and reads state and messages back.
Run: docker compose -f examples/persistence/docker-compose.yml up -d
     python examples/persistence/postgres.py
"""

import asyncio
import os

from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import PgCheckpointer
from tenxgraph.utils import ThreadInfo


load_dotenv()


def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"It is 21 C and sunny in {city}."


async def chat(graph, text: str, config: dict) -> None:
    result = await graph.ainvoke({"messages": [Message.text_message(text)]}, config)
    print("user:     ", text)
    print("assistant:", result["messages"][-1].text())


async def main() -> None:
    # Postgres is the durable store; Redis caches hot state. Start both with
    # `docker compose -f examples/persistence/docker-compose.yml up -d`.
    checkpointer = PgCheckpointer(
        postgres_dsn=os.getenv("POSTGRES_DSN", "postgresql://tenx:tenx@localhost:5432/tenx"),
        redis_url=os.getenv("REDIS_URL", "redis://localhost:6379/0"),
    )
    await checkpointer.asetup()  # creates the tables on first use; safe to repeat

    agent = ReactAgent(
        model="deepseek-chat",  # DeepSeek through its OpenAI-compatible endpoint
        base_url="https://api.deepseek.com",
        api_key=os.environ["DEEPSEEK_API_KEY"],
        system_prompt=[{"role": "system", "content": "You are a friendly assistant."}],
        tools=[get_weather],
    )
    graph = agent.compile(checkpointer=checkpointer)
    # thread_id picks the conversation. user_id scopes ownership of the thread.
    config = {"thread_id": "customer-42", "user_id": "demo-user"}

    # Run this script twice. The first run teaches the agent a fact and the second run
    # finds it again, because the thread was saved outside this process.
    saved = await checkpointer.alist_messages(config)
    print(f"Restored {len(saved)} message(s) for this thread.\n")
    if not saved:
        await chat(graph, "Hi, my name is Sam and I live in Lisbon.", config)
    else:
        await chat(graph, "What is my name, and what is the weather where I live?", config)

    # The graph saves state and messages by itself. Thread metadata, such as a display
    # name for a thread list, is registered explicitly. It is optional.
    if await checkpointer.aget_thread(config) is None:
        info = ThreadInfo(
            thread_id=config["thread_id"], thread_name="Customer 42 chat", user_id=config["user_id"]
        )
        await checkpointer.aput_thread(config, info)

    # Read what was stored. All of these take the same config dict.
    state = await checkpointer.aget_state(config)
    print(f"\nstate: {len(state.context)} messages, step {state.execution_meta.step}")

    messages = await checkpointer.alist_messages(config)
    for m in messages:
        print(f"  [{m.role}] {m.text()[:70]}")

    threads = await checkpointer.alist_threads(config)
    print("threads:", [(t.thread_id, t.thread_name) for t in threads])
    info = await checkpointer.aget_thread(config)
    print("thread info:", info.thread_id if info else None)

    # Flushes background checkpoint writes and releases the connections.
    await graph.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```

#### docker-compose.yml

```yaml
# Postgres (durable state) and Redis (hot-state cache) for postgres.py.
# Start: docker compose -f examples/persistence/docker-compose.yml up -d
services:
  postgres:
    image: postgres:16
    environment:
      POSTGRES_USER: tenx
      POSTGRES_PASSWORD: tenx
      POSTGRES_DB: tenx
    ports:
      - "5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U tenx"]
      interval: 5s
      retries: 10

  redis:
    image: redis:7
    ports:
      - "6379:6379"
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      retries: 10

volumes:
  pgdata:
```


Source on GitHub: [examples/persistence](https://github.com/10xGraph/10xGraph/tree/main/agentflow/examples/persistence)

### Expected output

Illustrative; model wording will differ.

First run of `sqlite.py`:

```text
Restored 0 message(s) for this thread.

user:      Hi, my name is Sam and I live in Lisbon.
assistant: Nice to meet you, Sam! Anything I can help with in Lisbon?

state: 2 messages, step 1
threads: [('customer-42', 'Customer 42 chat')]
```

Second run:

```text
Restored 2 message(s) for this thread.

user:      What is my name, and what is the weather where I live?
assistant: Your name is Sam. It is 21 C and sunny in Lisbon.
```

### Using a different model

Change `model`, and remove `base_url` and `api_key`. For example `model="gpt-5-mini"` with `pip install "10xgraph[openai]"` and `OPENAI_API_KEY`, or `model="claude-sonnet-5-5"` with `pip install "10xgraph[anthropic]"` and `ANTHROPIC_API_KEY`.

### Next steps

- [Human in the loop](/docs/build/human-approval#example): paused runs are stored by the checkpointer and can resume in another process.
- [Context management](/docs/build/context#example): keep long saved threads within the model's context window.
- [Graceful shutdown](/docs/serve/deploy#graceful-shutdown-example): release database connections cleanly on SIGTERM.

## Related concepts

- [Interrupts](/docs/build/human-approval): pause a run for human review, saved in a checkpoint
- [Durable execution](/docs/build/durable-execution): how checkpoints, replay-safe tools and interrupts together let a run survive a crash
- [Multi-tenant data](/docs/serve/security/tenancy#tenant-data): tenant and extra columns, reach, filters
- [Memory and store](/docs/build/memory): long-term memory vs. short-term thread state
- [State and messages](/docs/build/graphs#state-and-messages): what is stored in a checkpoint
- [Durability and concurrency](#durability-and-concurrency): thread isolation and optimistic locking
- [Reference: checkpointers](/docs/reference/python/checkpointers): full API reference for all methods
