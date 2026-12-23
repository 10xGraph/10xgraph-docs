---
title: API server overview
seoTitle: "10xGraph API server"
description: "The 10xGraph API server handles FastAPI endpoints for invocation, streaming, threads, memory, media and observability, with auth, rate limiting and WebSocket."
section: "Serve & operate"
group: "Run and call"
order: 10
label: Overview
updated: "2026-12-23"
---

The Serve & operate section covers everything after your graph compiles: running it as an API server, calling it from clients, securing it, storing its data, deploying it and watching it in production. This page is the starting point. It lists what the server does for you, explains how it loads and runs your graph, and maps every API route.

The 10xGraph API server runs your compiled graph behind authentication, role-based access, per-user data isolation, durable thread state, rate limits, metrics and logs. Your graph code stays free of infrastructure code.

## What the server does for you

Running your graph behind `10xgraph-api` gives you these guarantees without code in your agent. Each row links to the page that explains it.

| Guarantee | What it means | Details |
| --- | --- | --- |
| Authentication | JWT or your own `BaseAuth` on every route except `/ping` and `/health/ready`. You must configure it: `auth: null` is allowed, even in production. | [Authentication](/docs/serve/security/auth) |
| Ownership isolation | With auth on, every query is filtered by the caller's role reach (`own` by default, or `tenant` / `all` if you configure it). A thread outside the caller's reach answers 404 before the model runs. Runs and state writes always stay on the caller's own threads. | [Thread ownership](/docs/serve/security/auth) |
| Scoped authorization | Per-route scopes, and a boot-time route guard that refuses to start if any non-public route has no permission check. | [Authorization scopes](/docs/serve/security/auth#scopes) |
| Input rules | Request size limit, client messages limited to the `user` role, built-in state fields not writable, `current_node` and state values validated. | [Invoke and stream](/docs/serve/call-your-agent), [CORS and security headers](/docs/serve/security/protect-the-server#cors-and-security-headers) |
| Rate limits and run caps | Sliding-window limits (counters in the cache store: memory or Redis) and a per-run timeout (300 s by default in production). | [Rate limiting](/docs/serve/security/protect-the-server#rate-limiting) |
| Production mode | `MODE=production` validates itself at startup, turns off `/docs`, and hides 5xx error text. | [Production checklist](/docs/serve/deploy/production-checklist) |
| Durable state | Threads, state and messages go through your checkpointer; with `PgCheckpointer` they survive restarts and are shared across replicas. | [Backup and restore](/docs/serve/data/your-database#backup-and-restore), [Kubernetes](/docs/serve/deploy#kubernetes) |
| Deploy files | `10xgraph build` writes a non-root Dockerfile and optional Compose and Kubernetes files. | [Deploy](/docs/serve/deploy#docker-and-kubernetes) |
| Observability | Metrics (off until you configure `metrics`), JSON logs with `LOG_FORMAT=json`, an optional audit log, Sentry and OpenTelemetry hooks, and per-thread run traces in development. | [Observability](/docs/serve/observability#logs) |

For the reasoning behind these and the limits of what the server protects, read [Production readiness](/docs/serve/platform), the [security model](/docs/serve/security#security-model) and [what 10xGraph does not protect](/docs/serve/security#security-model).

For how the server loads and runs your graph, read [How serving works](#how-serving-works) below.


## How serving works

The API server serves one compiled graph over HTTP and WebSocket. For the summary of what you get when you serve with `10xgraph-api`, see [Production readiness](/docs/serve/platform).

### How the server loads and runs your graph

```mermaid
flowchart TB
  subgraph "10xgraph server process"
    UV[Uvicorn ASGI]
    FA[FastAPI]
    RATE[RateLimitMiddleware]
    AUTH[BaseAuth.authenticate]
    AUTHZ[BaseAuth.authorize]
    SVC[GraphService]
    GRAPH["Compiled Graph\n(loaded once at startup)"]
  end
  REQ[HTTP Request] --> UV --> FA --> RATE --> AUTH --> AUTHZ --> SVC --> GRAPH
```

The API server is a Uvicorn ASGI process that loads your compiled graph **once at startup** and reuses it for every request. The graph itself is stateless; per-request isolation comes from the `thread_id` in the request. In development, `10xgraph dev` auto-restarts on file changes (`--no-reload` turns that off). In production, the image from `10xgraph build` runs Gunicorn with multiple workers (with `--k8s`, one Uvicorn process per pod: scale with replicas); put them behind a load balancer and use `PgCheckpointer` to share state across them.

### Configuration: `10xgraph.json`

`10xgraph.json` is the single file that wires everything together. The CLI and API server read it at startup to determine which graph to load, which auth to use, and how to configure every service.

Import paths are **dotted module paths** (`module:attribute`), resolved with `importlib`, not file paths.

**Minimal example:**

```json
{
  "agent": "graph.agent:get_compiled_graph",
  "auth": "jwt",
  "cache_store": {
    "rate_limit": {"requests": 100, "window": 60}
  }
}
```

Every key, with its type and default, is in the [configuration reference](/docs/reference/api-cli/configuration). The server does not load the `checkpointer` key; pass the checkpointer to `compile(checkpointer=...)` in your graph module.

Start it with `10xgraph dev`; see [Run the server](/docs/serve/run).

### Request flow

The routes are listed in [API routes by function](#api-routes-by-function).

When configured, rate limiting runs first as middleware. Each protected route then runs authentication (`BaseAuth.authenticate`) and authorization (`BaseAuth.authorize`, which defaults to the built-in role-based permission check) before the handler. If no `auth` is configured, authentication and authorization are skipped and every request runs as an anonymous user.

Execution events go to the publishers your graph was built with; see [Events and observability](/docs/serve/observability/events).

### Authentication and authorization

`auth` in `10xgraph.json` selects `none`, the built-in JWT auth (`"auth": "jwt"`) or your own `BaseAuth` subclass. After the caller is identified, every route checks one `resource:action` permission (for example `graph:invoke`) against the caller's role, and the caller's reach (`own`, `tenant`, `all`) limits which threads and memories it sees. See [Authentication and authorization](/docs/serve/security/auth) and [Tenancy and access](/docs/serve/security/tenancy).

### Rate limiting

Rate limiting keeps its counters in the API's cache store (`cache_store.rate_limit`). Use `"type": "redis"` when you run several workers. See [Rate limiting](/docs/serve/security/protect-the-server#rate-limiting).

### Dependency injection

The server runs one graph with one InjectQ container. Pass the same container to `StateGraph(container=...)` and name it in `injectq` in `10xgraph.json` (or set neither, and both use the global container); a mismatch refuses to boot. See [Dependency injection](/docs/build/dependency-injection).

### Production deployment

For production, `10xgraph build` generates the Docker files and the image runs Gunicorn with several workers (with `--k8s`, one Uvicorn process per pod, `python -m tenxgraph_api.src.app.serve`; scale with replicas); share state between them with `PgCheckpointer` and a Redis cache store. See [Deploy](/docs/serve/deploy#docker-and-kubernetes) and the [environment reference](/docs/reference/api-cli/configuration#environment-variables).

### What's next

Read the rest of this section for tasks like configuring auth, setting up multi-worker deployments, and monitoring production systems. See the [Memory](/docs/serve/data/checkpointing#hot-and-cold-state) page to understand checkpointing and the long-term store. The [Extensibility](/docs/build/dependency-injection#extension-points) page lists the extension points. Tracing is set up in [Observability](/docs/serve/observability#logs).

## API routes by function

The server organizes its endpoints into logical groups. Here is the complete route map:

| Group | Prefix | Auth required | What it does |
| --- | --- | --- | --- |
| **Health** | `/ping` | No | Unauthenticated liveness check (the Prometheus scrape path, when on, is also public); returns `200 OK` while the process is up. `/health/ready` (also unauthenticated) checks the backends and returns 200 or 503. Used by load balancers and orchestrators. |
| **Graph** | `/v1/graph/*` | Yes | Invoke and stream the graph (`invoke`, `stream`), read its structure (`GET /v1/graph`, `GET /v1/graph/tools`), manage runs (`stop`, `fix`), and read the state schema (`GET /v1/graph:StateSchema`). Streaming returns NDJSON (one event per line). |
| **Threads** | `/v1/threads/*` | Yes | List and delete threads; read, update and clear thread state; list, read and delete messages, and set message feedback. Requires a checkpointer; without one, threads are not persisted. |
| **Tasks** | `/v1/tasks/*` | Yes | Start, schedule, read and cancel background tasks run by `10xgraph worker`. Only on with a `worker` key in `10xgraph.json`; see [Background tasks](/docs/serve/jobs#worker). |
| **Store** | `/v1/store/*` | Yes | Semantic memory CRUD and search: save memories, list and retrieve them, forget specific entries, and search across all stored memories. Requires a store backend; see [Use memory store](/docs/build/memory#set-up-a-store). |
| **WebSocket** | `/v1/graph/ws`, `/v1/graph/live` | Yes | Two WebSocket endpoints for streaming: `/ws` for traditional streaming (events as JSON frames), `/live` for realtime audio and bidirectional messaging. Choose based on your transport needs. |
| **AG-UI** | `/v1/ag-ui` | Yes | Run the graph over the AG-UI protocol for CopilotKit and other AG-UI-compatible clients. Off by default; enable with `ag_ui.enabled: true` in `10xgraph.json`. Requires the `ag-ui` SDK extra. |
| **Media/Files** | `/v1/files/*` | Yes | Upload, retrieve, and introspect multimodal files (images, audio, documents): `POST /v1/files/upload`, `GET /v1/files`, `GET /v1/files/{id}`, `/info`, `/url` (signed URL) and `DELETE /v1/files/{id}`. |
| **Config** | `/v1/config/multimodal` | Yes | Read the server's multimodal configuration (supported MIME types, size limits, extraction settings). |
| **Observability** | `/v1/observability/{thread_id}` | Yes | Retrieve a reconstructed run trace for a thread (spans, events, token usage). Development only: returns empty in `MODE=production`. |

For detailed route signatures and response shapes, see the [REST API reference](/docs/reference/rest-api/overview).

What `MODE=production` changes is listed in the [production checklist](/docs/serve/deploy/production-checklist#already-done-by-the-server-in-production).
