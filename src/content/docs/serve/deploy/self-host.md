---
title: "Self-host an agent server with auth"
seoTitle: "Self-host an AI agent server with auth"
description: "Take a 10xGraph agent from your laptop to your own VPS or cloud VM: JWT auth, Postgres and Redis persistence, Docker Compose and a curl smoke test."
section: "Serve & operate"
group: "Deploy"
order: 505
updated: "2026-12-23"
faq:
  - q: "Can I self-host an AI agent server without a paid platform?"
    a: "Yes. The 10xgraph-api package that runs the server is MIT licensed and installs from PyPI. You run it on your own machine, VPS or Kubernetes cluster with your own Postgres and Redis, and no hosted service or license key is involved."
  - q: "How do I add authentication to a self-hosted agent API?"
    a: "Install 10xgraph-api with the jwt extra, set \"auth\": \"jwt\" in 10xgraph.json and put a JWT_SECRET_KEY of at least 32 bytes in .env. Every request then needs an Authorization Bearer token with exp and user_id claims, and each user only sees their own threads."
  - q: "Do I need Kubernetes to deploy an agent on AWS or a VPS?"
    a: "No. One VM with Docker Compose is enough for a first production run. 10xgraph build --docker-compose writes the Dockerfile and compose file. Move to 10xgraph build --k8s when you need several replicas and rolling deploys."
---

This walkthrough shows how to self-host an agent server: you take a 10xGraph graph that runs on your laptop and serve it as an authenticated HTTP API on a server you control, such as a VPS or an AWS EC2 instance. Threads persist in Postgres, Redis holds the shared cache, and Docker Compose runs the container.

The API server ships in `10xgraph-api`, which is MIT licensed like the `10xgraph` core library. Everything below runs on your own infrastructure, and no hosted service is required.

Each step is short and links to the page that owns the details.

## Before you start

- A working graph in a Python module, for example `graph/agent.py` that exposes a compiled graph named `app`. See [Run the API server](/docs/serve/run) if you have not built one yet.
- A Postgres database and a Redis instance that the server can reach. Managed services (for example RDS and ElastiCache on AWS) or containers on the same host both work.
- A Linux host with Docker and Docker Compose, and a domain name for TLS.

If you already have a FastAPI service and want the agent inside it instead of beside it, read [Embed a graph in FastAPI](/docs/serve/embed-in-fastapi) first.

## 1. Point 10xgraph.json at the graph

The server finds your graph through the `agent` key in `10xgraph.json`, written as `module:attribute`. `env` names the file it loads environment variables from.

```json title="10xgraph.json"
{
  "agent": "graph.agent:app",
  "env": ".env"
}
```

Start the development server and check it answers:

```bash
10xgraph dev
curl http://127.0.0.1:8000/ping
```

`10xgraph dev` binds `127.0.0.1:8000` by default and reloads on code changes. It is for your laptop only. Flags, the playground and troubleshooting are in [Run the API server](/docs/serve/run).

## 2. Turn on JWT auth

With `"auth": null`, or no `auth` key, the server accepts every request, in production too. Turn auth on before the server leaves your laptop.

1. **Install the extra**

   ```bash
   pip install "10xgraph-api[jwt]"
   ```

2. **Add a signing secret to `.env`**

   ```bash title=".env"
   JWT_SECRET_KEY=<at least 32 bytes, e.g. python -c 'import secrets; print(secrets.token_urlsafe(48))'>
   JWT_ALGORITHM=HS256
   ```

   In production the server refuses to start with a short HMAC secret.

3. **Enable it in `10xgraph.json`**

   ```json title="10xgraph.json"
   {
     "agent": "graph.agent:app",
     "env": ".env",
     "auth": "jwt"
   }
   ```

10xGraph verifies tokens; it does not issue them. Your login service or identity provider signs tokens with the same secret, and each token needs `exp` and `user_id` claims. The `user_id` becomes the owner of every thread that token creates. Roles, permissions, custom `BaseAuth` classes and key rotation are covered in [Authentication, roles and permissions](/docs/serve/security/auth).

## 3. Persist threads in Postgres and Redis

`10xgraph.json` has no `checkpointer` key, and the server refuses to start if you add one. You pass the checkpointer to `compile()` in your graph module. Without one you get `InMemoryCheckpointer`, which loses every thread on restart and is not shared between the two Gunicorn workers the image runs.

```bash
pip install "10xgraph[pg_checkpoint]"
```

```python title="graph/agent.py"
import os

from tenxgraph.storage.checkpointer import PgCheckpointer

checkpointer = PgCheckpointer(
    postgres_dsn=os.getenv("DATABASE_URL"),
    redis_url=os.getenv("REDIS_URL"),
)

app = graph.compile(checkpointer=checkpointer)
```

The server creates the tables at startup, so a fresh database needs no migration step.

Also move the server's own cache store to Redis, so run locks, rate-limit counters and token revocations are shared by all workers instead of kept per process:

```json title="10xgraph.json"
{
  "agent": "graph.agent:app",
  "env": ".env",
  "auth": "jwt",
  "cache_store": { "type": "redis" }
}
```

A `redis` cache store with no `url` reads `REDIS_URL`. Pool sizing, tenant columns and backups are in [Checkpointing](/docs/serve/data/checkpointing#postgres-and-redis).

## 4. Generate the Docker files

Pin your dependencies first. The generated Dockerfile installs from `requirements.txt` (or `pyproject.toml`), so list `10xgraph[pg_checkpoint]`, `10xgraph-api[jwt]` and your model provider SDK there.

Then, in the project root next to `10xgraph.json`:

```bash
10xgraph build --docker-compose
```

This writes a `Dockerfile`, a `.dockerignore` and a `docker-compose.yml`. The image runs as a non-root user in `MODE=production` under Gunicorn with long graceful timeouts so agent runs are not cut off on restart. `.env` stays out of the image. The full list of flags and what each file contains is on the [Deploy](/docs/serve/deploy#docker-and-kubernetes) page.

The compose file contains only the API service. It does not start Postgres or Redis. Point `DATABASE_URL` and `REDIS_URL` at your managed services, or add containers yourself; the [Checkpointing](/docs/serve/data/checkpointing#run-postgres-and-redis-locally) page has a Compose snippet for both.

## 5. Run it on your server

Copy the project to the host, then create `.env` there with your secrets and production settings:

```bash title=".env"
JWT_SECRET_KEY=...
DATABASE_URL=postgresql://user:pass@db-host:5432/agents
REDIS_URL=redis://redis-host:6379/0
ORIGINS=https://app.example.com
ALLOWED_HOST=agents.example.com
OPENAI_API_KEY=...
```

In production a wildcard `*` in `ORIGINS` or `ALLOWED_HOST` stops startup, so set real values. Use whichever model key your graph needs. Then start it:

```bash
docker compose up --build -d
```

The container publishes port 8000 on `127.0.0.1` only, because the server speaks plain HTTP. Put a TLS reverse proxy such as Caddy or nginx on the same host to face the internet, and set its idle timeout to at least 15 minutes so long streams are not closed mid-run. On AWS, an Application Load Balancer in front of the instance does the same job; open port 8000 only to it.

### When to move to Kubernetes

One VM with Compose is a fine first production setup. When you need several replicas, rolling deploys or autoscaling, run `10xgraph build --k8s` instead. The [Deploy](/docs/serve/deploy#kubernetes) page explains the manifest, and [Ship an agent to Kubernetes](/docs/examples/ship-to-kubernetes) walks through a full example with Postgres, Redis and secrets.

## 6. Smoke-test with curl

Run these from your laptop against the public HTTPS address.

Liveness and readiness. `/health/ready` checks the checkpointer, store and cache store, and answers 503 if one is down:

```bash
curl https://agents.example.com/ping
curl https://agents.example.com/health/ready
```

Auth is enforced. With no token the server answers 401 with code `INVALID_TOKEN`:

```bash
curl -i -X POST https://agents.example.com/v1/graph/invoke \
  -H "Content-Type: application/json" \
  -d '{"messages": [{"role": "user", "content": [{"type": "text", "text": "hello"}]}]}'
```

Mint a short-lived test token with the same secret, exported as `JWT_SECRET_KEY` in your shell (PyJWT comes with the `jwt` extra), then check who you are and run the graph:

```bash
export TOKEN=$(python -c "import jwt, time, os; print(jwt.encode({'user_id': 'alice', 'exp': int(time.time()) + 600}, os.environ['JWT_SECRET_KEY'], algorithm='HS256'))")

curl https://agents.example.com/v1/me -H "Authorization: Bearer $TOKEN"

curl -X POST https://agents.example.com/v1/graph/invoke \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"messages": [{"role": "user", "content": [{"type": "text", "text": "My name is Alice."}]}]}'
```

The response body has a `data` object with the reply `messages` and a `thread_id`. To prove persistence, send a second message with that id in `config`, restart the container with `docker compose restart`, and send a third. The agent should still remember the first turn:

```bash
curl -X POST https://agents.example.com/v1/graph/invoke \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"messages": [{"role": "user", "content": [{"type": "text", "text": "What is my name?"}]}], "config": {"thread_id": "<thread_id from the first call>"}}'
```

A token with a different `user_id` gets 404 for that thread, the same answer as for a thread that does not exist.

## 7. Run the production checklist

The steps above cover auth, persistence and packaging. Before real users arrive, go through the [production checklist](/docs/serve/deploy/production-checklist): secrets handling, rate limits, proxy buffering, media storage, backups and monitoring. Its [verification checklist](/docs/serve/deploy/production-checklist#verification-checklist) is a good release gate.

## See also

- [Deploy](/docs/serve/deploy): Docker, Compose and Kubernetes in depth.
- [Authentication, roles and permissions](/docs/serve/security/auth).
- [Checkpointing](/docs/serve/data/checkpointing).
- [Embed a graph in FastAPI](/docs/serve/embed-in-fastapi).
- [10xGraph vs LangGraph](/docs/compare/10xgraph-vs-langgraph): how the production layer compares if you are coming from LangGraph.
