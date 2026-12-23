---
title: Platform overview
seoTitle: "10xGraph platform: what runs around your code"
description: "What 10xGraph provides as infrastructure for AI applications, what is opt-in or not provided, and how a served agent is built: request path, state and logs."
section: "Serve & operate"
group: "Platform"
order: 600
label: Platform overview
updated: "2026-12-23"
faq:
  - q: "Is 10xGraph production ready?"
    a: "The server enforces reach-scoped thread access (own thread by default), permission checks, input limits, run limits and production-mode checks by default, and stores state durably when you use `PgCheckpointer` (Postgres). You still own auth configuration, secrets, TLS, backups and the checks inside your tools. The limits page lists what it does not protect."
  - q: "Do I have to write the API server myself?"
    a: "No. You write the graph and point 10xgraph.json at it. 10xgraph-api generates the REST and WebSocket server, and 10xgraph build generates the Dockerfile, compose file and Kubernetes manifest."
  - q: "Which parts of a served 10xGraph agent are stateless?"
    a: "The API workers. Conversation state lives in the checkpointer (Postgres, with an optional Redis hot cache), so any worker can serve any request and you need no sticky sessions. The stores behind the workers are the stateful part."
  - q: "Where does a thread's history live?"
    a: "In the checkpointer you pass to graph.compile(). With PgCheckpointer, Postgres holds versioned state and Redis holds a cache of the latest state. A `checkpointer` key in 10xgraph.json is refused at startup."
  - q: "What happens if two requests run on the same thread at once?"
    a: "The server takes a per-thread run lock before the graph starts. A second run waits up to 30 seconds and then gets a 409. Postgres writes are also version-checked, so a stale write is rejected with a 409 instead of overwriting newer state."
---

10xGraph is open-source, self-hosted infrastructure for AI applications. You write the agents, tools and tasks; 10xGraph runs them behind an API server with authentication, role-based access, tenant isolation, durable state in Postgres and Redis, background jobs, metrics and tracing, and generates Docker and Kubernetes deploy files. MIT licensed, by 10xScale.

## Capabilities

"Available in 1.0" means it ships and, once the server is configured, runs without extra setup. "Opt-in" means the config key or install that turns it on. "Not provided" means 10xGraph does not do it; the [control mapping](/docs/serve/platform/control-mapping) lists every gap in full.

| Capability | Available in 1.0 | Opt-in (what turns it on) | Not provided |
|---|---|---|---|
| [API server and streaming](/docs/serve) | REST, SSE streaming and WebSocket routes generated from your graph; liveness and readiness probes | Run with `10xgraph dev` or the image from `10xgraph build` | A hosted service |
| [Auth](/docs/serve/security/auth) | JWT and custom `BaseAuth`; the `10xgraph init` Full setup turns it on | `auth` in `10xgraph.json` (it is off until you set it) | An identity provider, user management |
| [RBAC and reach](/docs/serve/security/auth) | Permissions per route; reach `own`, `tenant` or `all` | `roles` and `tenant_claims` inside the `auth` object | Role design and assignment |
| [Tenant isolation](/docs/serve/security/tenancy#tenant-data) | Tenant columns you declare, filled from the verified identity | `tenant_columns` on `PgCheckpointer` and `PgVectorStore`; Postgres row-level security with `row_level_security` | Tenant isolation without declared tenant columns, or on SQLite and in-memory checkpointers |
| [Durable state](/docs/serve/data/checkpointing#set-up) | Versioned thread state in Postgres or SQLite; Redis as hot cache | Pass `PgCheckpointer` or the SQLite checkpointer to `compile()` | Backups and retention policy |
| [Long-term memory](/docs/build/memory#pgvectorstore) | pgvector store in the same Postgres, or Qdrant, served at `/v1/store` | Pass the store to `compile()`; install the `pgvector` or `qdrant` extra | Embeddings hosting |
| [Cache store](/docs/serve/data/your-database) | In-memory by default (per process) | `cache_store.type` `redis` or `custom` for run locks, caps, rate limits and revocation shared across workers | Eviction-safe Redis tuning |
| [Rate limiting](/docs/serve/security/protect-the-server#rate-limiting) | Sliding window by IP, user or global | `cache_store.rate_limit` | Network-edge or volumetric DDoS protection |
| [Replay-safe tools](/docs/build/replay-safe-tools) | Finished tool calls are recorded and skipped on resume | A ledger-capable checkpointer (`PgCheckpointer`) | Exactly-once for side effects; send idempotency keys |
| [Background jobs and scheduler](/docs/serve/jobs#worker) | TaskIQ broker, `10xgraph worker`, `10xgraph scheduler`, `/v1/tasks` routes | `worker` config and a broker (Redis Streams, RabbitMQ or Kafka); results and schedules live in Redis | Exactly-once delivery (it is at-least-once) |
| [Metrics (Prometheus)](/docs/serve/observability#metrics) | Scrape route or OTLP push for the API and the worker | `metrics` block in `10xgraph.json` | Dashboards and alert rules |
| [Tracing](/docs/serve/observability#logs) | [OTLP, Phoenix, Logfire and LangSmith](/docs/serve/observability#traces) through the tracing publishers | `OTEL_ENABLED` and the `otel` extra, or a publisher | A trace backend |
| [Audit log and JSON logs](/docs/serve/security/audit-log) | Metadata-only audit events and structured JSON log lines | `audit` block in `10xgraph.json` and `LOG_FORMAT=json`; the Full setup turns them on | Log storage, retention and [tamper protection](/docs/serve/security/audit-log#tamper-protection) (your log pipeline or sink does that) |
| [Deploy files](/docs/serve/deploy#docker-and-kubernetes) | Dockerfile, Compose and Kubernetes manifest from `10xgraph build` | `--docker-compose`, `--k8s` | Cluster, TLS, secrets and backups |
| [TypeScript client](/docs/client) | `10xgraph-client` covers the API: invoke, stream, threads, memory, files | `npm install 10xgraph-client` | React hooks |
| [Playground](/docs/serve/run#playground) | Opens with `10xgraph dev` | Not for production; run trace is off in production mode | Use by end users |
| [Evals](/docs/testing) | `10xgraph eval` writes JSON and HTML reports | Eval sets and criteria you write | Eval endpoints in the API |

For what the server enforces by default, see the [security model](/docs/serve/security#security-model); for the request path, see [Architecture](#architecture).

What the server does not do for you (auth off, secrets, TLS, backups, prompt injection) is listed in [What 10xGraph does not protect](/docs/serve/security#security-model).

## The path to production

1. **Start from the Full setup.** Run `10xgraph init --mode full --storage postgres`. It scaffolds the graph, evals, tests, and a `10xgraph.json` with JWT auth, Redis cache store, and rate limiting.
2. **Configure.** Set `auth`, pass a `PgCheckpointer` to `compile()`, set `MODE=production`, `ORIGINS`, `JWT_SECRET_KEY`, `DATABASE_URL` and `REDIS_URL`. Read [the quickstart auth section](/docs/get-started/first-agent#what-the-auth-setting-turned-on), then the [security model](/docs/serve/security#security-model), and test with [Test before production](/docs/testing/before-production).
3. **Build and deploy.** Run `10xgraph build --docker-compose` or `10xgraph build --k8s`, then follow the [production checklist](/docs/serve/deploy/production-checklist) and the [scaling guide](/docs/serve/platform/performance). For how the pieces fit, see [Architecture](#architecture).

<a id="architecture"></a>
## How a served agent is built

A served 10xGraph agent is a stateless FastAPI worker in front of a graph, with all durable state in the stores you attach: a checkpointer (Postgres, with an optional Redis cache), an optional vector memory store, and a media store.

### The shape of a deployment

```mermaid
flowchart LR
  C[Client] --> LB[Load balancer / TLS]
  LB --> W1[API worker]
  LB --> W2[API worker]
  LB --> W3[API worker]
  W1 & W2 & W3 --> PG[(Postgres: durable state)]
  W1 & W2 & W3 --> R[(Cache store: Redis or per process; locks, caps, revocation)]
  W1 & W2 & W3 --> V[(Vector store: long-term memory)]
  W1 & W2 & W3 --> M[(Media store)]
  W1 & W2 & W3 -- enqueue --> B[(Broker: TaskIQ)]
  B --> JW[Job worker]
  S[Scheduler] --> B
  JW --> PG
  JW --> R
  W1 & W2 & W3 -. audit and JSON log lines .-> L[stdout: your log pipeline]
  JW -. log lines .-> L
```

The job worker and the scheduler are separate processes (`10xgraph worker`, `10xgraph scheduler`) that you start only if you use [background jobs](/docs/serve/jobs#worker). The API enqueues a task on the TaskIQ broker, the worker runs it, and the scheduler enqueues scheduled ones. A job worker loads the same graph, checkpointer, store and cache store as the API.

Workers hold no conversation state between requests. With the in-memory cache store they hold per-process counters, which is why a shared cache store (Redis) matters once you run more than one worker. See [Scaling and reliability](/docs/serve/platform/performance) for exactly what it shares, and [Bring your own backend](/docs/serve/data/your-database) for replacing it.

### The request path

This is the order a request travels, outermost layer first. The middleware order comes from `setup_middleware.py`, which adds layers so that the response from any inner layer (a 429, a 413, a rejected Host) still passes back out through CORS, the request id and the security headers.

| Step | Layer | What it does |
|---|---|---|
| 1 | CORS | Applies your `ORIGINS`. In production, wildcard origins with credentials refuse to start. |
| 2 | Request id | Adds `X-Request-ID` and `X-Timestamp` to every response. |
| 3 | Security headers | Adds HSTS, frame, content-type and CSP headers when `SECURITY_HEADERS_ENABLED` is on. |
| 4 | Trusted host | Rejects Host headers outside `ALLOWED_HOST`. `/ping` and `/health/ready` skip this check so probes on `localhost` or a pod IP still work. |
| 5 | Rate limit | Runs only when `cache_store.rate_limit` is set in `10xgraph.json`. Counters live in the API's cache store (in-memory, Redis or your own). |
| 6 | Request size | Rejects bodies over `MAX_REQUEST_SIZE`. The upload route gets room for `MEDIA_MAX_SIZE_MB`. |
| 7 | Gzip | Compresses responses over 1000 bytes, except `/v1/graph/stream`, which must send data as it is produced. |
| 8 | Route guard | `RequirePermission` authenticates the caller (JWT or your `BaseAuth`), checks token revocation if configured (a cache store feature), then calls `BaseAuth.authorize` for the route's permission (403 if missing). Each thread route then reads the thread through the caller's reach (`own`, `tenant` or `all`), so by default a thread is visible only to its owner. A foreign thread is a 404 before the graph is touched. |
| 9 | Per-thread run lock | One run at a time on a thread. A busy thread is waited on for up to 30 seconds, then a 409. `on_busy: "cancel"` asks the active run to stop first. |
| 10 | Per-user run cap | `runs.max_concurrent_per_user` (default 10) bounds runs in flight for a user. Over the cap is a 429. |
| 11 | Graph run | Your compiled graph runs, bounded by `runs.timeout` if set (invoke returns 504, a stream ends with an error chunk). |
| 12 | Nodes and tools | Each node and tool call can have its own timeout (`node_timeout` and `tool_timeout`, no default), and tools run in parallel up to a cap (default 10). |
| 13 | Persistence | The checkpointer saves state at each step. Stores and media are read and written as the graph asks. |

Both lock and cap are taken before the response starts, so a busy or over-cap request gets a real 409 or 429 status, not an error halfway through a stream. See [Security model](/docs/serve/security#security-model) for what steps 3, 4, 8 and 9 protect against.

### Where state lives

10xGraph keeps state in layers, each with one owner.

| Layer | What it holds | Owner | Lifetime |
|---|---|---|---|
| Working state | The `AgentState` for the run in progress: messages, your custom fields. | The graph run, in the worker's memory | One run |
| Redis hot cache | A copy of each thread's latest state, so a resumed run does not read Postgres. | `PgCheckpointer` | TTL, 24 hours by default (`cache_ttl`) |
| Postgres | Durable thread history. Each write appends a new version under a per-thread row lock; a write based on an out-of-date version raises `StaleStateError` and the API returns 409. Also the tool-call ledger. | `PgCheckpointer` | Until you delete the thread |
| Vector memory store | Long-term memory across threads (PgVectorStore or Qdrant). | The `BaseStore` you pass to the graph, served at `/v1/store` | Until you delete it |
| Media store | Uploaded and generated files, referenced by `graph://media/` URLs. | The media store you configure | Until deleted; by default a file is deleted with the last thread that references it (`media.delete_with_thread`) |

Postgres is the source of truth. Redis is a cache and a coordination tool, not a second copy you must back up. The server uses the checkpointer you pass to `graph.compile(checkpointer=...)`; a `checkpointer` key in `10xgraph.json` is refused at startup. For the full model see [Checkpointing and threads](/docs/serve/data/checkpointing).

### Stateless and stateful parts

| Stateless (scale out freely) | Stateful (you operate and back up) |
|---|---|
| API workers (Gunicorn with Uvicorn workers, or one Uvicorn process with `--k8s`, in the `10xgraph build` image) | Postgres |
| Job workers (`10xgraph worker`), when you use background jobs | Redis, when you use it for cache, shared locks and caps; also task results and schedules |
| Your graph, tools and prompts, rebuilt from code on start | Job broker (Redis Streams, RabbitMQ or Kafka) |
| | Vector store, if you use long-term memory |
| | Media store |

Because a thread's state is in the checkpointer, a request can land on any worker, including after a deploy or a crash. A run in flight when a worker dies is resumed by sending the thread another request; finished tool calls are not run again (see [Replay-safe tools](/docs/build/replay-safe-tools)).

### Where logs and audit lines go

10xGraph does not store logs. The API and the job worker write to stdout: application logs in text, or one JSON object per line with `LOG_FORMAT=json`, and audit events as JSON lines on the `tenxgraph_api.audit` logger. Your container logging or log pipeline collects, keeps and protects them. The audit `publisher` sink also sends events through the configured events publisher (Kafka, Redis or RabbitMQ; tracing publishers are skipped).

### What this does not give you

- Interactive runs (invoke and stream) execute inside the API worker that received the request, so such a run is tied to its HTTP or WebSocket connection's process. For work that must outlive a request, or run on a schedule, enqueue a [background job](/docs/serve/jobs#worker) instead. Jobs are delivered at least once, so write them to be safe to rerun.

### Related

- [Scaling and reliability](/docs/serve/platform/performance)
- [Production checklist](/docs/serve/deploy/production-checklist)
- [Serving agents](/docs/serve#how-serving-works)
