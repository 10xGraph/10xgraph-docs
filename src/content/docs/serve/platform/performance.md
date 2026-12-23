---
title: "Scaling, reliability and performance"
seoTitle: "Scaling and reliability for a 10xGraph agent"
description: "How to scale and tune a 10xGraph server: what Redis shares across workers, failure behaviour, measured capacity, and where the time goes in each request."
section: "Serve & operate"
group: "Platform"
order: 610
updated: "2026-12-23"
faq:
  - q: "Do I need Redis to run more than one worker?"
    a: "You can run without it, but the per-thread run lock, the per-user run cap, WebSocket caps, idempotency, rate limits and token revocation then live in each process (the in-memory cache store). A cap of 10 across 4 workers becomes up to 40. Configure Redis, or your own cache store, for any multi-worker deployment."
  - q: "Is there a queue for long runs?"
    a: "An interactive run (invoke or stream) executes in the API worker that received the request, bounded by runs.timeout. For work that should outlive a request, enqueue a background job: the API sends it to a TaskIQ broker and a separate 10xgraph worker process runs it. Scale the job workers independently of the API."
  - q: "How much time does 10xGraph add to a request?"
    a: "In our test on one CPU, 96 ms at the median and 178 ms at p99 with 10 concurrent users, and 188 ms at the median and 1,387 ms at p99 with 100 users. Each request made two model calls and one tool call, with a floor of 4.30 s."
  - q: "Do these numbers include a real model?"
    a: "No. The model was a mock with a fixed 2.0 s delay, so everything above the 4.30 s floor is time added by 10xGraph, the API and the storage behind them."
---

You scale a served 10xGraph agent by running more stateless API workers behind a load balancer, with Postgres for durable state and a shared cache store (Redis, or a custom shared store) for the things workers must share: locks, caps, rate limits and caches. Work that should not hold a request open goes to a separately scaled job worker tier.

## On this page

- [What the cache store shares across workers](#what-the-cache-store-shares-across-workers)
- [Workers and sizing](#workers-and-sizing)
- [Job workers](#job-workers)
- [Snowflake IDs](#snowflake-ids)
- [Reliability mechanisms](#reliability-mechanisms)
- [Failure behaviour](#failure-behaviour)
- [Measured capacity of one pod](#measured-capacity-of-one-pod)
- [Where the time goes in a request](#where-the-time-goes)
- [Performance tuning](#performance-tuning)
- [Choosing the server process](#choosing-the-server-process)

## What the cache store shares across workers

The API keeps shared state in its cache store. Set `cache_store.type` to `redis` (or `custom`) to share it; the default is per process and `REDIS_URL` alone does not select Redis. See [cache_store](/docs/reference/api-cli/configuration#cache_store).

| Feature | With Redis | Without Redis (per process) |
|---|---|---|
| Rate limit | One sliding window for all workers. | Each worker counts alone, so the real limit is `requests x workers`. |
| Per-thread run lock | One-slot lease shared by all workers. Renewed while the run is alive, expires if the worker dies. | Lock holds only for runs on the same worker. Two workers can run one thread at once, and the Postgres version check then rejects the later write with a 409. |
| Per-user run cap (`runs.max_concurrent_per_user`) | Leases shared by all workers. | Counted per process: up to `limit x workers`. |
| WebSocket caps (`websocket.max_connections`, `max_connections_per_user`) | Shared through the same lease limiter. | Counted per process. |
| Idempotency (running lease and stored records) | Shared, so a retry on another worker sees the first request. | Seen only by the worker that handled the first request. |
| Token revocation | `cache_store.token_revocation: true`: a revoked token is refused on every worker. | A revocation reaches only the process that holds it, and the server warns about it in production or when `WEB_CONCURRENCY` is above 1. |

The leases expire on their own, so a crashed worker cannot hold a thread or a user's slots forever.

## Workers and sizing

`10xgraph build` generates a Dockerfile that runs Gunicorn with Uvicorn workers, for the plain and `--docker-compose` builds. With `--k8s` the image runs one Uvicorn process instead (see below). For the Gunicorn image, the worker count comes from `WEB_CONCURRENCY`, set to `2` in the image; override it at deploy time, for example `-e WEB_CONCURRENCY=8`. `WEB_CONCURRENCY` does not apply to the `--k8s` image. The Gunicorn image runs `TenxGraphUvicornWorker` and sets a graceful timeout of 600 seconds and a worker timeout of 660 seconds, because an agent run can last minutes and the default 30 seconds would kill runs during a rolling deploy. With `--k8s`, the generated manifest sets `terminationGracePeriodSeconds` above that and a `preStop` sleep so the load balancer stops sending new traffic first.

On Kubernetes the generated image runs one Uvicorn process per pod, and you scale with replicas: see [Choosing the server process](#choosing-the-server-process).

Each in-flight run holds a connection open and waits on model calls, so size and autoscale on concurrent runs, not CPU alone. Choose the worker count and the per-user cap together: without a shared cache store the cap is per worker.

## Job workers

If you use [background jobs](/docs/serve/jobs#worker), run `10xgraph worker` as its own deployment next to the API workers, and one `10xgraph scheduler` process if you use schedules. Job workers are stateless like the API workers: they load the same graph, checkpointer, store and cache store, and take tasks from the TaskIQ broker (Redis Streams, RabbitMQ or Kafka). Scale them on queue depth and task duration, not on request rate, and size their count and the API's count separately. Delivery is at least once, so a task whose worker dies can run again on another worker; write tasks so a rerun is safe. The `worker` key in `10xgraph.json` sets the broker and options. `10xgraph build` can generate the worker and scheduler as their own Compose services or Kubernetes Deployments (`--worker`, `--scheduler`). With a Redis broker, run the broker and the cache store on separate Redis instances: on one shared Redis, an outage stops queueing and task status updates together (see [what happens when Redis is down](/docs/serve/jobs#worker)).

## Snowflake IDs

For time-ordered numeric ids set `"id_generator": "snowflake"` in `10xgraph.json` (needs the `snowflakekit` extra) and give each instance its own `SNOWFLAKE_NODE_ID` and `SNOWFLAKE_WORKER_ID`. See [ID generators](/docs/serve/deploy#id-generators).

## Reliability mechanisms

| Mechanism | What it guarantees |
|---|---|
| Replay-safe tool ledger | A tool call recorded in the checkpointer's ledger is not executed again when a run resumes after a crash. A crash between the tool finishing and its record being written can still repeat it, so pass idempotency keys to payment and email providers. [Details](/docs/build/replay-safe-tools) |
| Versioned state writes | With `PgCheckpointer`, each write is a new version under a row lock. A write based on a stale version is rejected, and the API returns 409 `state_conflict` instead of silently discarding another run's work. |
| Per-thread run lock | One run per thread, so a double click or a second tab does not interleave history. |
| Timeouts | `runs.timeout` bounds a whole run. Set `node_timeout` and `tool_timeout` (no default) so one stuck tool cannot hold a run forever. |
| Parallel tool cap | Tools run in parallel up to 10 by default. Change it with `runs.max_parallel_tool_calls` or `TENXGRAPH_MAX_PARALLEL_TOOL_CALLS`. |
| Graceful shutdown | On SIGTERM the worker marks the app as draining, so `/health/ready` answers 503 and the load balancer stops sending new requests. Open runs get up to `TENXGRAPH_GRACEFUL_SHUTDOWN_SECONDS` (540 by default) to finish. Open streams then end with a final "interrupted" chunk. The app calls `graph.aclose()` with `SHUTDOWN_GRACE_SECONDS`, `SHUTDOWN_STOP_SECONDS` and `SHUTDOWN_TIMEOUT_SECONDS` (10, 10 and 30 seconds by default), which also drains background work, and closes limiters and revocation. A run that was cut off leaves a thread the next message can use. See [Graceful shutdown](/docs/serve/deploy#graceful-shutdown). |
| Readiness probe | `GET /health/ready` returns 503 while a required backend is down or the worker is draining; `/ping` is liveness. See [Health API](/docs/reference/rest-api/overview#health-check). |

## Failure behaviour

| Failure | What happens |
|---|---|
| Redis down: rate limit | Follows `cache_store.rate_limit.fail_open`. Default `true` allows the request; set `false` to answer `503` `RATE_LIMIT_UNAVAILABLE` with `Retry-After: 5`. |
| Redis down: run lock, run cap, WebSocket caps, idempotency | Fail open. The request proceeds and the error is logged, because refusing every request would be an outage of its own. The Postgres version check still protects state. |
| Redis clock | Lease expiry for the run cap uses the Redis clock (`TIME`), not each pod's own, so clock skew between pods cannot trim a live lease. |
| Redis not answering | Every call fails after `REDIS_SOCKET_TIMEOUT` (5 seconds by default) instead of hanging the request. See [environment variables](/docs/reference/api-cli/configuration#environment-variables). |
| Redis down: token revocation | Fails closed: a 503, not a possibly revoked token served. |
| Redis down: readiness | `/health/ready` reports `cache: fail`. It returns 503 only when token revocation or a fail-closed rate limit uses the cache store; otherwise the pod stays in rotation. |
| Postgres down | Runs that need the checkpointer fail. `/health/ready` returns 503, so Kubernetes stops routing to the pod. `/ping` stays 200 so the pod is not restarted for a dependency outage. |
| Worker dies mid-run | Locks and caps held in Redis expire. Resume by sending the thread another request; finished tool calls are skipped. |

## Measured capacity of one pod

We load-tested one small pod to give a starting point for sizing. Your numbers will differ: they depend on your graph, model latency, tools, state size, publishers and infrastructure. Load-test your own agent before you commit to a size.

**Setup.** The API ran with 1 CPU, 2 GB memory limit and one Gunicorn worker (`WEB_CONCURRENCY=1`). It used `MODE=production`, JWT auth, the rate limiter, the audit log, `PgCheckpointer` with the Redis cache, a Redis cache store and one `RabbitMQPublisher`. Postgres, Redis and RabbitMQ ran outside the pod without limits. The model was a mock with fixed delays: each request made two model calls of 2.0 s and one tool call of 0.3 s, so a request cannot finish in less than 4.3 s. Every request started a new thread on `/v1/graph/invoke`. Users sent their next request as soon as the last one returned.

| Concurrent users | Requests/s | p50 latency | p99 latency | Added by 10xGraph (p50) |
|---|---|---|---|---|
| 10 | 2.3 | 4.41 s | 4.49 s | 0.11 s |
| 100 | 20.3 | 4.51 s | 5.65 s | 0.21 s |
| 300 | 38.4 | 6.96 s | 9.68 s | 2.66 s |
| 500 | 40.6 | 10.74 s | 17.81 s | 6.44 s |

No request failed at any level, and memory stayed under 300 MiB. Throughput stops at about 40 requests per second because the pod's CPU is full from about 300 users. Past that point, more users only add waiting time. Doubling the Postgres pool from 20 to 40 did not change the result, because the limit is the CPU, not the database.

**Recommended starting size**

- Plan for about 100 concurrent runs per CPU, with one Gunicorn worker per CPU.
- 512 MiB to 1 GiB of memory per worker is enough for short threads. Long threads hold more state in memory, so measure with your own data.
- Add replicas for more users instead of making one pod bigger. Autoscale on concurrent runs or latency, not on CPU alone (see [Workers and sizing](#workers-and-sizing)).
- If you use a broker publisher, raise its `queue_size`. With the default 2048, the RabbitMQ publisher dropped events from 300 users per pod. With `queue_size` 16384 and `batch_size` 500 it dropped none up to 500 users. Runs are not affected by dropped events, but your consumers miss them. See [Batching](/docs/serve/observability/events#publishers).

<a id="where-the-time-goes"></a>
## Where the time goes in a request

We measured how much time 10xGraph adds on top of the model call. Every request made two model calls of 2.0 s and one tool call of 0.3 s, so each had a floor of 4.30 s. On one CPU with 10 concurrent users, 10xGraph and the API added 96 ms at the median (2.2 percent of the floor) and 178 ms at p99. With 100 users the median was 188 ms (4.4 percent) and p99 was 1,387 ms, because the single CPU was busy and requests queued. These numbers are for this setup only; see [Limits of these numbers](#limits-of-these-numbers).

### Setup

| Item | Value |
|---|---|
| Model | A mock server (LLMock), not a real model. 2 calls of 2.0 s per request. |
| Tool | 1 call per request, 0.3 s |
| Floor | 2.0 + 0.3 + 2.0 = 4.30 s per request |
| API | One Uvicorn process limited to 1 CPU and 2 GiB, `MODE=production` |
| Auth | JWT with the tenant claim `org_id`, role-based access |
| Storage | `PgCheckpointer` (Postgres with a Redis cache), Redis cache store with rate limit and token revocation |
| Events and logs | One `RabbitMQPublisher`, audit log on, Prometheus metrics on |
| Load | Closed loop: each virtual user sends a request, waits for the answer, then sends the next. Every user is its own user and every request starts a new thread. |
| Machine | AMD Ryzen 5 5600G, 12 CPUs, 13 GiB RAM. Postgres 16, Redis 7.4 and RabbitMQ 4.1 ran on the same host without CPU limits. The load generator ran on the same host and Docker network. |
| Code | `10xgraph` and `10xgraph-api` as of 2026-11-28: the 1.1 code before the version number was bumped, so both report 1.0.0. Uvicorn 0.54.0 with uvloop and httptools. |
| Run | 30 s per load level, 10 to 500 users, on 2026-11-28 |

**Overhead** is the request latency minus the 4.30 s floor. It is everything that is not the model call or the tool call: the server, auth, rate limit, storage reads and writes, events and the audit log. The floor is the nominal delay. Direct calls to the mock took 2.022 s and 2.006 s, so a few tens of milliseconds of the overhead can be the mock itself.

The per-stage numbers below came from temporary timers in the code. They were in the build for this run and have been removed since.

### Overhead by load level

This is the recommended Kubernetes server: one Uvicorn process per pod. The last three columns are a second run with Gunicorn and one Uvicorn worker, the recommended VM and Compose setup.

| Users | Requests/s | Overhead p50 | Overhead p99 | Failed | Gunicorn: p50 | Gunicorn: p99 | Gunicorn: requests/s |
|---|---|---|---|---|---|---|---|
| 10 | 2.3 | 96 ms | 178 ms | 0 | 151 ms | 198 ms | 2.2 |
| 25 | 5.6 | 117 ms | 391 ms | 0 | 195 ms | 369 ms | 5.5 |
| 50 | 10.8 | 271 ms | 689 ms | 0 | 103 ms | 825 ms | 11.0 |
| 100 | 20.6 | 188 ms | 1,387 ms | 0 | 230 ms | 1,294 ms | 20.3 |
| 150 | 29.5 | 327 ms | 1,782 ms | 0 | 870 ms | 1,964 ms | 26.7 |
| 200 | 34.0 | 1,117 ms | 2,622 ms | 0 | 1,119 ms | 2,711 ms | 34.0 |
| 300 | 40.4 | 2,461 ms | 5,404 ms | 0 | 2,526 ms | 5,839 ms | 38.9 |
| 400 | 41.7 | 4,274 ms | 9,077 ms | 2 of 1,553 | 4,350 ms | 9,612 ms | 41.7 |
| 500 | 41.6 | 6,206 ms | 13,825 ms | 0 | 6,333 ms | 13,719 ms | 41.2 |

What the table shows:

- **p99 climbs first.** It passes 1 s at 100 users and keeps rising. The median stays under 330 ms up to 150 users, then rises from 200 users.
- **One CPU is the limit.** The API container used 3 percent of its CPU on average at 10 users, 61 percent at 100, 85 percent at 150 and 98 percent at 500. Requests per second stop rising at about 41 from 300 users. Past that point extra users only add waiting time.
- **Medians are noisy up to 150 users.** The two runs differ by 168 ms at 50 users (271 ms and 103 ms) and by 543 ms at 150 users (327 ms and 870 ms), and the median does not rise smoothly. Read them as a range, not as exact values.
- **The two server setups agree from 200 users up**, within a few percent on overhead and requests per second.
- **The two failures** at 400 users were a closed connection seen by the client (`ClientOSError` and `ServerDisconnectedError`).

More workers or more pods add CPU, so this limit moves with them. See [Choosing the server process](/docs/serve/platform/performance#choosing-the-server-process) for the four-server comparison and the server recommendation.

### Where the time goes, by stage

These are means per request, not percentiles. The data has no per-stage percentiles.

We use the 10-user level as the closest to the raw cost of a request, and the 100-user level next to it to show the effect of queueing on one CPU. Each value is the total time of a timer divided by the number of successful requests (70 at 10 users, 700 at 100 users). Where a stage runs more than once per request, the value is the sum over its calls and the calls per request are listed.

**Stages nest, so the rows do not add up.** A stage marked "inside" is already counted in the stage above it. Each group below is read on its own.

#### API layer

| Stage | 10 users | 100 users | Notes |
|---|---|---|---|
| Everything before the route handler runs | 4.2 ms | 14.0 ms | From the first middleware to the start of the handler. Contains the next three rows. |
| Inside: middleware chain | 1.3 ms | 4.1 ms | Request id, rate limit and the other middleware. Includes the rate limit row. |
| Inside: rate limit check (Redis) | 1.3 ms | 4.1 ms | |
| Inside: authentication and roles | 2.4 ms | 9.5 ms | Verify the token, resolve roles, check revocation. |
| Inside: token revocation check (Redis) | 2.3 ms | 9.4 ms | Almost all of the row above. |
| Prepare the run (API side) | 12.1 ms | 44.3 ms | Input handling, thread checks, saving the thread. Runs before the graph starts. |
| Inside: save the thread (Postgres) | 7.6 ms | 18.3 ms | |
| After the run: build the reply and write the audit log | 0.5 ms | 0.5 ms | Post-run steps 0.29 ms, response build 0.06 ms, output build 0.02 ms, audit write 0.11 ms (2 events per request), at both levels. |

#### Core engine

These stages run inside the graph call, which also holds the model and tool time.

| Stage | 10 users | 100 users | Notes |
|---|---|---|---|
| Start of the run | 7.9 ms | 63.2 ms | Load the thread's state, publish the start event, apply a resume. Contains the next row. |
| Inside: load the state | 7.7 ms | 63.0 ms | |
| Complete the run | 12.7 ms | 29.7 ms | After the last node: mark the run complete, run the end hook and save the final state. |
| Release the run | 3.6 ms | 10.3 ms | After the run ends: stop the heartbeat and release the run's stop scope in the checkpointer. |
| Check for a stop request (Redis) | 1.8 ms | 9.9 ms | 4 calls per request: 0.46 ms and 2.47 ms each. Runs inside the node loop. |
| Build events for publishers | 0.3 ms | 0.3 ms | 7 calls per request. |

For the whole graph call (the time the API waits for the engine) minus the 4.30 s floor, the means were 80 ms at 10 users and 270 ms at 100 users. For the whole HTTP request the means were 97 ms and 330 ms. At 100 users the mean is well above the 188 ms median because a minority of requests wait much longer.

#### Storage and events

These timers sit inside the stages above, so they are already counted there.

| Stage | 10 users | 100 users | Notes |
|---|---|---|---|
| Save a checkpoint (Postgres) | 35.2 ms | 93.8 ms | 4 saves per request: 8.8 ms and 23.5 ms each. |
| Save state to the Redis cache | 5.2 ms | 16.9 ms | 8 saves per request: 0.64 ms and 2.11 ms each. |
| Send a batch of events to RabbitMQ | 6.3 ms | 12.0 ms | 1.4 batch sends per request at 10 users, 0.9 at 100. Timed per batch send; the data does not show whether a send runs inside the request. |

#### What is biggest

- **Saving checkpoints to Postgres is the largest single cost:** 35 ms of the 96 ms median at 10 users, with four saves per request.
- **Starting and completing the run** (loading state, final save) and **preparing the run in the API** (including saving the thread) are next, at 8 to 13 ms each at 10 users.
- **Auth and the rate limit are small at 10 users** (about 2 ms and 1 ms), both mostly Redis round trips.
- **Under load, the same stages grow:** loading the state went from 7.7 to 63.0 ms and token revocation from 2.3 to 9.4 ms. The likely reason is that these calls wait for the single CPU between steps, and that waiting is counted in the stage. The data does not separate waiting from working.
- **The remaining stages** (input validation, authorization, run guard, resource id, response build) each cost 0.1 ms or less.

### Storage calls per run

Counted per completed request at 10 users and 100 users (the same at the other levels, within a few percent).

| Item | 10 users | 100 users |
|---|---|---|
| Postgres transactions per run | 12.8 | 12.9 |
| Redis commands per run | 59.3 | 58.8 |
| Postgres connections open | 12 | 21 |

The Redis commands per run at 100 users, by command, with the mean time each call took inside Redis:

| Command | Calls per run | Mean time per call |
|---|---|---|
| `GET` | 22.7 | 1.1 µs |
| `SETEX` | 9.0 | 2.0 µs |
| `EVAL` | 9.0 | 39.8 µs |
| `ZRANGE` | 4.0 | 1.2 µs |
| `EVALSHA` | 2.0 | 35.7 µs |
| `ZADD` | 2.0 | 3.4 µs |
| `ZREMRANGEBYSCORE` | 2.0 | 2.0 µs |
| `TIME` | 2.0 | 0.5 µs |
| `PEXPIREAT` | 2.0 | 0.8 µs |
| `ZCARD` | 2.0 | 0.3 µs |
| `DEL` | 1.0 | 1.3 µs |
| `ZREM` | 1.0 | 3.6 µs |

The mean time per call is in microseconds, so the 1 to 3 ms stage times above are mostly network round trips and waiting, not work inside Redis. The Lua script commands (`EVAL`, `EVALSHA`) are the slowest per call.

### Engine only: no API, no database

A 3-node graph of functions that do nothing, `InMemoryCheckpointer`, no model and no server. The time is for one `ainvoke` call on a thread that already holds the given number of messages. Measured on 2026-11-30 with the core benchmark test, as the median of 15 runs.

| Messages already in the thread | Time per run |
|---|---|
| 1 | 1.5 ms |
| 100 | 3.3 ms |
| 1,000 | 15.9 ms |

Before the 1.1 engine fixes, the 1,000-message run took 807 ms.

### Limits of these numbers

- **One machine.** One host ran the API, Postgres, Redis, RabbitMQ, the mock model and the load generator. A network between them adds time that is not in these numbers.
- **A mock model.** There is no token streaming, no provider latency and no provider variance.
- **Invoke only.** These runs used `/v1/graph/invoke`. We have no streaming numbers.
- **A new thread per request.** Each request created a thread and saved it. Requests on existing threads with long history behave differently; see the engine-only table for the engine part.
- **One graph.** Two model calls and one tool call. A graph with more steps pays the per-step costs (checkpoint saves, stop checks, events) more often.
- **Means for stages.** The per-stage values are means, and the data has no per-stage percentiles.
- **Timers in the build.** The temporary stage timers add a small cost of their own. The overhead percentiles come from the same runs.
- **Noise.** Two runs of the same setup differ at the median up to 150 users, as the level table shows.
- **A one CPU limit.** The 1 CPU limit sets where the p99 climbs. With more CPUs the same stages cost the same, and the climb moves to higher load.

Load-test your own graph, model and infrastructure before you size anything from this page.

## Performance tuning

Measured on the pod above. Your numbers will differ, so test your own graph.

**Postgres pool reset.** When a connection goes back to the pool, asyncpg by default sends `SELECT pg_advisory_unlock_all(); CLOSE ALL; UNLISTEN *; RESET ALL;`, one extra round trip per release. The pool that `PgCheckpointer` and `PgVectorStore` build from a DSN skips it (it also sets `command_timeout` 60 s and `timeout` 30 s). asyncpg still rolls back an open transaction first. 10xGraph's own code leaves no session state: row-level security values are set inside a transaction, and the setup lock is released by the setup code itself. Together with removing one duplicate state read, this halved Postgres transactions per run (about 27 to 13). On one pod it did not raise throughput, because the pod's CPU was the limit, but it lowers the load on a Postgres shared by many replicas.

A pool you pass in (`pg_pool=` for `PgCheckpointer`, `pool=` for `PgVectorStore`) keeps asyncpg's full reset. To skip it there, build the pool with a `reset` function (asyncpg 0.30.0 or later):

```python
import asyncpg

async def keep_session(conn):
    """Send nothing when a connection goes back to the pool."""

pool = await asyncpg.create_pool(dsn, reset=keep_session)
checkpointer = PgCheckpointer(pg_pool=pool, redis_url=redis_url)
```

If your own code uses the same pool and leaves session state behind (a session-level `SET`, `LISTEN`, session advisory locks, open cursors), restore the full reset on a pool 10xGraph builds with `pool_config={"reset": None}`.

**Event loop and HTTP parser.** `10xgraph-api` installs `uvloop` and `httptools`, and Uvicorn's default `auto` settings use them, so they are on by default. On the 1 CPU pod they raised peak throughput from about 36 to 41 requests/s and cut the added time at 100 users from about 1.0 s to 0.2 s, because each request costs less CPU. uvloop is skipped on Windows, Cygwin and PyPy, where Uvicorn uses asyncio.

To turn them off, set `TENXGRAPH_LOOP=asyncio` and/or `TENXGRAPH_HTTP=h11`. This applies to `10xgraph dev`, the Gunicorn image and the `--k8s` image. Do it if, for example, a uvloop bug affects your workload; Uvicorn falls back the same way on platforms without uvloop. The values are `auto` (default), `asyncio` or `uvloop` for the loop, and `auto`, `h11` or `httptools` for the parser. They are case-insensitive. Any other value refuses to start and the error names the variable and the allowed values. Uninstalling the packages also works, because `auto` falls back to asyncio and h11 when they are missing, but the environment variable is the simpler switch: the next install brings the packages back.

**Other tuning points**, each measured above:

- One Gunicorn worker per CPU.
- Postgres pool size was not the limit: 20 and 40 gave the same result.
- Broker publishers: raise `queue_size` (and `batch_size`) so events are not dropped.
- Server choice (Gunicorn, Uvicorn, Granian, Hypercorn) did not change throughput. See [Choosing the server process](#choosing-the-server-process).

## Choosing the server process

We ran the same load test against four server setups, to see whether the server changes throughput. The setup is the pod from [Measured capacity of one pod](#measured-capacity-of-one-pod): 1 CPU, 2 GB, one process or worker, the same app config and mock model (floor 4.3 s). The code was the same in all four runs, and uvloop 0.23.0 and httptools 0.9.0 were active in each. Load levels were 10, 25, 50, 100, 150, 200, 300, 400 and 500 concurrent users, 30 s per level, about 8,000 requests per run.

Versions: Uvicorn 0.54.0, Gunicorn 26.2.0, Granian 2.8.9 (`--interface asgi --loop uvloop`), Hypercorn 0.18.0 (`--worker-class uvloop`).

| Server | Requests/s at 100 / 300 / 400 / 500 users | p50 at 500 | p99 at 500 | Memory at 500 (mean) | Processes | Threads | Failed |
|---|---|---|---|---|---|---|---|
| Gunicorn with `TenxGraphUvicornWorker` (what plain and `--docker-compose` builds generate) | 20.3 / 38.9 / 41.7 / 41.2 | 10.63 s | 18.02 s | 267 MiB | 2 | 16 | 0 |
| Uvicorn alone, one process | 20.6 / 40.4 / 41.7 / 41.6 | 10.51 s | 18.12 s | 218 MiB | 1 | 13 | 2 of 8,114 at 400 users |
| Granian | 17.9 / 40.1 / 41.3 / 41.5 | 10.65 s | 18.09 s | 247 MiB | 2 | 18 | 0 |
| Hypercorn | 20.8 / 39.9 / 39.9 / 40.0 | 10.77 s | 18.42 s | 253 MiB | 3 | 15 | 0 |

The CPU was full (100%) from 300 users in every run. The two Uvicorn failures were requests where the client saw the connection close. Granian's 17.9 at 100 users was a one-off dip: earlier runs of the other setups showed similar dips at that level.

Throughput and latency are the same within noise. Nearly all the CPU per request goes to the app (graph, checkpointer, auth, publishers), not to the server, so a faster server does not raise throughput here. Uvicorn alone uses about 50 MiB less because there is no Gunicorn master process. These results are for this graph on one small pod. A graph that spends less CPU in the app per request, or many more short requests, may see a difference between servers, so load-test your own setup.

**What we recommend**

- **VM, Docker or Docker Compose:** Gunicorn with `TenxGraphUvicornWorker`, as `10xgraph build` generates. Gunicorn supervises the workers (it restarts a dead worker and runs `WEB_CONCURRENCY` workers on one machine), and the worker drains on SIGTERM.
- **Kubernetes:** one Uvicorn process per pod, and scale with replicas instead of workers. `10xgraph build --k8s` generates this image. Its start command is:

  ```bash
  python -m tenxgraph_api.src.app.serve --host 0.0.0.0 --port 8000
  ```

  Kubernetes already restarts the container and spreads the load across replicas, so the Gunicorn master adds nothing there and costs about 50 MiB per pod in our test. Throughput was the same.

- **Granian and Hypercorn:** we tested them and do not recommend them. They gave the same throughput with more memory and processes, and they run without the drain and stream interrupt described below.

**Use the serve module, not plain Uvicorn.** `tenxgraph_api.src.app.serve` runs one Uvicorn process with `DrainingServer`, the same server class the Gunicorn worker uses. On SIGTERM it does the same as the Gunicorn image:

- The app is marked as draining first, so `/health/ready` answers 503 on open keep-alive connections. The listener closes, so new connections are refused.
- Open NDJSON streams get the final "interrupted by shutdown" chunk 5 seconds before the deadline. The run's thread is saved, so the client can send a new request on the same `thread_id`.
- The deadline is `TENXGRAPH_GRACEFUL_SHUTDOWN_SECONDS` (540 by default). Keep-alive is 2 seconds, as in the Gunicorn image. `FORWARDED_ALLOW_IPS` is optional and defaults to `127.0.0.1,::1`, like Gunicorn.
- The process ends by signal 15 (exit code 143), which is normal for Kubernetes. An import error in your app exits with code 3.

A plain `uvicorn tenxgraph_api.src.app.main:app` command does not get this. It uses Uvicorn's own server: readiness turns 503 late, and streams cut at the deadline get no final chunk. Without `--timeout-graceful-shutdown`, it waits for open streams until SIGKILL and the graph close never runs. Use the serve module.

## Related

- [Architecture](/docs/serve/platform#architecture)
- [Where the time goes](#where-the-time-goes)
- [Production checklist](/docs/serve/deploy/production-checklist)
- [Kubernetes](/docs/serve/deploy#kubernetes)
- [Rate limiting](/docs/serve/security/protect-the-server#rate-limiting)
