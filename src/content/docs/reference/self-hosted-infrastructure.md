---
title: "Self-hosted AI agent infrastructure"
seoTitle: "Self-hosted AI agent infrastructure reference"
description: "What self-hosted AI agent infrastructure is and the pieces 10xGraph provides: API server, auth, tenant isolation, Postgres and Redis, jobs, tracing, deploy."
section: "Reference"
group: "CLI and configuration"
order: 405
label: Self-hosted infrastructure
updated: "2026-12-23"
faq:
  - q: "What is self-hosted AI agent infrastructure?"
    a: "It is the backend that runs your AI agents on servers you control: an API, authentication, access control, stored conversation state, background jobs, monitoring and deploy files. You supply the models and keys. No vendor hosts your data."
  - q: "Do I need a paid platform to self-host AI agents with 10xGraph?"
    a: "No. 10xgraph and 10xgraph-api are MIT licensed and install from PyPI. You run them on your own machine, VPS or Kubernetes cluster with your own Postgres and Redis. No license key or hosted service is involved."
  - q: "Which databases does 10xGraph need in production?"
    a: "Postgres for durable thread state and long-term memory, and Redis for hot state and the shared cache store. Pass PgCheckpointer to graph.compile and set cache_store to redis. The default in-memory checkpointer loses threads on restart."
  - q: "How do I deploy AI agents on my own servers with 10xGraph?"
    a: "Run 10xgraph build --docker-compose to write a Dockerfile and docker-compose.yml, or --k8s for a Kubernetes manifest. Then start it on your host. The self-host walkthrough covers auth, Postgres, Redis and a smoke test."
---

Self-hosted AI agent infrastructure is the backend that runs your agents on servers you control: an API in front of the agents, a way to identify and limit callers, durable storage for conversations and memory, background jobs, monitoring and deploy files. 10xGraph provides these as open-source, MIT licensed packages. You write the agents and tools. 10xGraph runs them. For the step-by-step setup see [Self-host an agent server with auth](/docs/serve/deploy/self-host).

## What 10xGraph provides

Each row names the piece, how you turn it on and where the details live. Config keys are in `10xgraph.json`.

| Piece | What it does | Config or command | Details |
|---|---|---|---|
| API server | Serves your compiled graph over REST, SSE and WebSocket | `10xgraph dev`, key `agent` (`module:attribute`) | [Run the server](/docs/serve/run) |
| Authentication | Verifies the caller on every route with JWT or your own `BaseAuth` class | key `auth` | [Authentication](/docs/serve/security/auth) |
| Roles and permissions | Per-route permissions and reach `own`, `tenant` or `all` | `auth.roles` | [RBAC reference](/docs/reference/rbac) |
| Tenant isolation | Storage filters every query by the caller's tenant columns | `auth.tenant_claims`, `tenant_columns` on the checkpointer and store | [Tenancy and access](/docs/serve/security/tenancy) |
| Thread state | Durable threads in Postgres with Redis as the hot layer | `PgCheckpointer` passed to `graph.compile(checkpointer=...)` | [Checkpointing](/docs/serve/data/checkpointing) |
| Long-term memory | Vector memory in the same Postgres, or Qdrant | key `store` (`module:attr`), `PgVectorStore` or `QdrantStore` | [Data and state](/docs/serve/data) |
| Cache store | Rate-limit counters, token revocation, WebSocket limits shared across workers | key `cache_store` (`type` memory or redis) | [Configuration](/docs/reference/api-cli/configuration#cache_store) |
| Background jobs | TaskIQ tasks and schedules, run by a worker and a scheduler | key `worker`, `10xgraph worker`, `10xgraph scheduler` | [Background jobs](/docs/serve/jobs) |
| Rate limits | Sliding-window limits per user or address | `cache_store.rate_limit` | [Configuration](/docs/reference/api-cli/configuration#rate_limit) |
| AI tracing | Spans to Logfire, LangSmith, Phoenix or any OTLP endpoint | key `observability` | [Observability](/docs/serve/observability) |
| Metrics | Prometheus scrape or OTLP push for requests, tasks and LLM calls | key `metrics`, extra `10xgraph-api[metrics]` | [Observability](/docs/serve/observability) |
| Audit log | Metadata-only JSON events for access, auth failures and changes | key `audit` | [Audit log](/docs/serve/security/audit-log) |
| Deploy files | Dockerfile, `docker-compose.yml` or `k8s.yaml`, with optional worker and scheduler | `10xgraph build --docker-compose` or `--k8s` | [Deploy](/docs/serve/deploy) |
| Config check | Read-only validation of `10xgraph.json`, auth rules and the security check | `10xgraph audit` | [CLI reference](/docs/reference/api-cli/commands#audit) |

## What stays your job

10xGraph does not host anything. You provide the machines, the Postgres and Redis instances, TLS, backups, model provider keys and the token issuer. 10xGraph verifies tokens and reads claims. It does not issue them. Auth is off until you configure it, so set `auth` before exposing the server. The [production checklist](/docs/serve/deploy/production-checklist) lists what to set before go-live.

For security reviews, [SOC 2, ISO 27001 and GDPR control mapping](/docs/serve/platform/control-mapping) maps these pieces to controls. It is a mapping, not a certification.

## A minimal production shape

```json title="10xgraph.json"
{
  "agent": "graph.react:app",
  "auth": "jwt",
  "cache_store": {"type": "redis"},
  "audit": {"enabled": true},
  "metrics": {"enabled": true, "export": "prometheus"}
}
```

```bash
10xgraph audit                     # validate the file and the auth rules
10xgraph build --docker-compose    # write Dockerfile and docker-compose.yml
```

Pass `PgCheckpointer` to `graph.compile()` in your graph module. A `checkpointer` key in `10xgraph.json` refuses to boot. JWT needs `JWT_SECRET_KEY` in the environment. Scale out by running several API replicas on the same Postgres and Redis. A worker needs a non-`memory` `worker` key and `--worker` on `build`.

## See also

- [Self-host an agent server with auth](/docs/serve/deploy/self-host): the how-to.
- [Deploy with Docker and Kubernetes](/docs/serve/deploy): flags and generated files.
- [Configuration reference](/docs/reference/api-cli/configuration): every key.
- [CLI reference](/docs/reference/api-cli/commands): every command.
