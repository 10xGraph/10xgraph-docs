---
title: Deploy
seoTitle: "Deploy AI agents: Docker, Kubernetes, self-host"
description: "Deploy a 10xGraph server with Docker Compose or Kubernetes: what 10xgraph build generates, production settings, graceful shutdown and ID generators."
section: "Serve & operate"
group: "Deploy"
order: 500
updated: "2026-12-23"
faq:
  - q: Why does the generated config wait so long to shut down?
    a: An agent run can take minutes, and Gunicorn's default 30 second graceful timeout would kill runs mid-flight on every rolling deploy. The generated files use a 600 second graceful timeout, a 660 second worker timeout, a 660 second Compose stop grace period and a 675 second Kubernetes grace period.
  - q: Can I change the image name in k8s.yaml?
    a: Yes. The manifest uses the placeholder image registry.example.com/<service>:1.0.0. Build and push your own image, then set the image field to its version tag or digest before applying.
  - q: Does build read my 10xgraph.json?
    a: No. It looks for a requirements file or pyproject.toml, and the container reads 10xgraph.json at runtime, so your code and config must be copied into the image.
  - q: The 10xgraph-api package contains CLI code, project templates and a browser config editor. Is that a security risk in production?
    a: No. The server never imports the CLI half, and the generated Dockerfile strips it from the image.
  - question: "Why does the termination grace period need to be so long?"
    answer: "Agent runs are not typical web requests. An LLM call alone can take minutes, and tools add more time. Kubernetes default 30-second termination grace period kills pods mid-run. The server waits up to 540 seconds for open runs on shutdown, so the termination window must exceed that."
  - question: "Do I need to scale horizontally?"
    answer: "Start with 2 replicas for redundancy. Scale up for concurrent demand. All replicas share Postgres and Redis, so scaling is straightforward. Configure your load balancer idle timeout for long streaming connections."
  - question: "What if I want to use the generated manifest as-is?"
    answer: "You must pin the container image tag and set a real CORS origin. Production mode refuses to start with wildcard CORS and credentials enabled. API keys and secrets must come from Kubernetes Secrets."
  - q: "What does graph.aclose() do, and in what order?"
    a: "It refuses new runs (they raise GraphClosedError), lets active runs finish for a grace period, asks the rest to stop and save, cancels what is left, drains background tasks, then releases the checkpointer, the publisher and the store. The times default to a 50/25/25 split of shutdown_timeout and can be set with grace, stop_timeout and timeout. It returns a dict with runs and background_tasks stats and one entry per component. A second call returns a dict with status already_closed."
  - q: "Do I need GracefulShutdownManager if I use async with graph?"
    a: "They solve different problems. async with graph guarantees aclose() runs when the block exits. GracefulShutdownManager turns SIGINT and SIGTERM into a flag your loop can check, so the process leaves the block on purpose instead of being killed mid-run."
  - q: "How does this work in Kubernetes or Docker?"
    a: "Both send SIGTERM first and SIGKILL after a grace period. Set terminationGracePeriodSeconds (Kubernetes) or stop_grace_period (Docker Compose) to more than your longest job plus shutdown_timeout, and make sure the Python process receives the signal."
  - q: "How do I self-host a 10xGraph agent server?"
    a: "Run 10xgraph build --docker-compose for one host or 10xgraph build --k8s for Kubernetes, fill in the production settings and ship the image. The server speaks plain HTTP, so put a TLS proxy or load balancer in front of it."
---

To self-host and deploy AI agents with Docker or Kubernetes, `10xgraph build` writes the deployment files for your project. You pick a target, fill in the production settings, and ship an image that runs the API in `MODE=production`. The server speaks plain HTTP, so a TLS proxy or load balancer always sits in front of it.

## Choose a path

| | Docker Compose | Kubernetes |
|---|---|---|
| Flag | `10xgraph build --docker-compose` | `10xgraph build --k8s` |
| Writes | `Dockerfile`, `.dockerignore`, `docker-compose.yml` | `Dockerfile`, `.dockerignore`, `k8s.yaml` |
| Good for | One host, a small team, a first production run | Several replicas, rolling deploys, autoscaling |
| Secrets | `.env` file read by Compose (`env_file`) | A Secret that the manifest reads |
| Default replicas | One container, `WEB_CONCURRENCY=2` Gunicorn workers | 2 replicas, one Uvicorn process each |
| Details | [Docker and Compose](#docker-and-kubernetes) | [Kubernetes](#kubernetes) |

With neither flag, `build` writes only the `Dockerfile` and `.dockerignore`. At a terminal it asks where you will deploy. Both targets accept `--worker` and `--scheduler` when your `10xgraph.json` has a `worker` key with a broker other than `memory`.

## What build generates

- A `Dockerfile` with a non-root user (uid 10001), `MODE=production`, a `/ping` healthcheck, and Gunicorn with `TenxGraphUvicornWorker` (with `--k8s`, one Uvicorn process via `python -m tenxgraph_api.src.app.serve`).
- A Gunicorn graceful timeout of 600 seconds and worker timeout of 660 seconds (the `--k8s` image uses a 540-second app deadline), because an agent run can last minutes. Compose and Kubernetes grace periods are set above that.
- A read-only root filesystem and dropped capabilities. Only `/tmp` and `/app/uploads` are writable.
- Optional `worker` and `scheduler` services built from the same image.

The image does not contain `.env`, keys or `10xgraph.json` secrets. Your code and `10xgraph.json` must be copied into it.

## Set before you go live

| Setting | Why |
|---|---|
| `auth` in `10xgraph.json` | With `auth: null` the server starts open, also in production. Set `"auth": "jwt"` or a custom `BaseAuth` class. |
| `JWT_SECRET_KEY` | 32 bytes or more, from a secret manager. |
| `ORIGINS` and `ALLOWED_HOST` | A wildcard `*` stops startup in production. |
| `cache_store.type: "redis"` and `REDIS_URL` | Without it, locks, caps, rate limits and revocations are per process. |
| A durable checkpointer such as `PgCheckpointer` | `InMemoryCheckpointer` loses threads on restart and replicas do not share it. |
| Pinned dependencies and image tag | The manifest uses the placeholder `registry.example.com/<service>:1.0.0`. Replace it. |

Then run the [production checklist](/docs/serve/deploy/production-checklist) and the [pre-production tests](/docs/testing/before-production).

## Replicas and workers

- API workers are stateless. Run more of them behind the load balancer, with Postgres for state and Redis for shared cache. Threads are not sticky.
- Size on concurrent runs, not CPU alone. A run holds a connection open while it waits on model calls.
- Set load balancer idle timeouts to at least 15 minutes, or long streams close mid-run.
- Job workers (`10xgraph worker`) are a separate deployment, scaled on queue depth. Run exactly one `10xgraph scheduler`.
- Details and failure behaviour: [Scaling and reliability](/docs/serve/platform/performance).

## Shutdown and ids

- On SIGTERM the worker marks the app as draining, `/health/ready` answers 503, and open runs get up to 540 seconds to finish by default. See [Graceful shutdown](#graceful-shutdown).
- With several replicas, use ids that cannot collide. The default uuid4 generator is safe. For time-ordered numeric ids use Snowflake with a distinct node id per instance. See [ID generators](#id-generators).

## On this page

- [Docker and Compose](#docker-and-kubernetes): flags, generated files and production settings.
- [Kubernetes](#kubernetes): manifest contents, security defaults, scaling and rollout checks.
- [Graceful shutdown](#graceful-shutdown): signals, draining and `aclose()`, with a [worked example](#graceful-shutdown-example).
- [ID generators for many replicas](#id-generators): built-in and custom generators.
- [Production checklist](/docs/serve/deploy/production-checklist): what to check before go-live.
- [Self-host walkthrough](/docs/serve/deploy/self-host): from a graph on your laptop to an authenticated API on your own VPS, step by step.

<a id="docker-and-kubernetes"></a>
## Docker and Compose

`10xgraph build` generates a `Dockerfile` and `.dockerignore` for your agent, and with flags also a `docker-compose.yml` and a `k8s.yaml` manifest. The images run Gunicorn with Uvicorn workers in `MODE=production`. This guide covers building, configuring, and shipping your deployment with a release checklist.

The image and manifests implement the behavior described in [scaling and reliability](/docs/serve/platform/performance). Draining runs on shutdown is covered in [Graceful shutdown](#graceful-shutdown).

1. **Generate the deployment files**

   Run it in the project root, next to `10xgraph.json`.

   ```bash
   10xgraph build --docker-compose
   ```

   For Kubernetes instead, run `10xgraph build --k8s` separately (combining `--docker-compose` and `--k8s` is refused because the Compose Dockerfile omits `CMD`).

2. **Pin your dependencies**

   The Dockerfile installs from the first of `requirements.txt`, `requirements/requirements.txt`, `requirements/base.txt` or `requirements/production.txt` that exists. With none of those, it reads `pyproject.toml` dependencies. With neither, it installs only `10xgraph-api`, so your own packages would be missing.

3. **Build and run**

   ```bash
   docker compose up --build
   ```

4. **Check health**

   ```bash
   curl http://localhost:8000/ping
   ```

### Which flags does build take?

| Flag | Default | Effect |
|---|---|---|
| `--output`, `-o` | `Dockerfile` | Dockerfile path |
| `--force`, `-f` | off | Overwrite existing files |
| `--python-version` | `3.13` | Base image `python:<version>-slim` |
| `--port`, `-p` | `8000` | Port to expose |
| `--docker-compose / --no-docker-compose` | off | Also write `docker-compose.yml` and omit `CMD` from the Dockerfile |
| `--k8s / --no-k8s` | off | Also write `k8s.yaml` |
| `--service-name` | `10xgraph-api` | Service name in compose and Kubernetes files |
| `--worker / --no-worker` | asked | Include a background worker. Needs a non-`memory` `worker` key in `10xgraph.json` |
| `--scheduler / --no-scheduler` | off | Include the scheduler. Needs the worker |

Without `--force`, `build` stops if the Dockerfile exists. It keeps an existing `.dockerignore` but appends any secret patterns it lacks (keys, certificates, cloud credential files), and errors on an existing `docker-compose.yml` or `k8s.yaml`.

#### Questions and background jobs

At an interactive terminal, `build` asks up to four questions and skips any that a flag answers or that do not apply:

1. **Where will you deploy?** Docker Compose, Kubernetes or Dockerfile only. Skipped when you pass `--docker-compose` or `--k8s`.
2. **Run a background worker?** Default yes. Asked only when `10xgraph.json` has a `worker` key whose broker is not `memory`, and the target is Compose or Kubernetes.
3. **Run the scheduler?** Default no. Asked only after a yes to the worker.
4. **Overwrite existing files?** Asked only when files exist and you did not pass `--force`. No stops without writing.

Pass `--yes` or `--non-interactive` to skip the questions. Without a terminal, the worker is included when the config has a non-`memory` `worker` key, and the scheduler only with `--scheduler`. `--worker` without a `worker` key, or with the `memory` broker, is an error, and so is `--scheduler` without a worker. With the `memory` broker no worker is generated, because tasks run inside the API, and `build` prints a note. `build` warns when your dependencies do not list `10xgraph-api` with the extra for the broker (`jobs`, `jobs-rabbitmq` or `jobs-kafka`).

### What files does it generate?

```text
your-project/
├── 10xgraph.json
├── Dockerfile           python:3.13-slim, non-root user (uid 10001), healthcheck on /ping
├── .dockerignore        excludes .env, keys and credential files, caches, venvs, .git,
│                        eval_reports, tests, evals and agent skill folders
├── docker-compose.yml   with --docker-compose, plus worker and scheduler services when you include them
└── k8s.yaml             with --k8s, plus worker and scheduler Deployments when you include them
```

The Dockerfile sets `MODE=production` and `WEB_CONCURRENCY=2`, installs `gunicorn` and `uvicorn`, removes the CLI-only files from the installed package, copies your project, drops to the non-root user `appuser` (fixed uid and gid 10001, set as `USER 10001:10001` so Kubernetes can verify it is not root), and defines a `HEALTHCHECK` that calls `/ping`. Its `CMD` runs `tenxgraph_api.src.app.main:app` under Gunicorn with the `TenxGraphUvicornWorker` class (`tenxgraph_api.src.app.uvicorn_worker.TenxGraphUvicornWorker`), `--graceful-timeout 600`, `--timeout 660` and `--no-control-socket` (the gunicorn control server would write `/app/.gunicorn`, and the root filesystem is read-only). The worker marks the app as draining on SIGTERM, so `/health/ready` answers 503 while open runs finish. `TENXGRAPH_GRACEFUL_SHUTDOWN_SECONDS` (default 540) sets how long uvicorn waits for open responses; see [Graceful shutdown](#graceful-shutdown). With `--k8s`, the `CMD` runs `python -m tenxgraph_api.src.app.serve` (one Uvicorn process) instead of Gunicorn; see [Kubernetes](#kubernetes).

The builder stage strips the CLI's templates and config editor and uninstalls the CLI-only libraries (typer, rich, questionary) unless your project needs them, so the image carries no CLI code paths.

### Run it with Docker Compose

The compose file defines one service with `build: .`, the production environment, the same Gunicorn command, `stop_grace_period: 660s` and `restart: unless-stopped`. It reads secrets and `ORIGINS`/`ALLOWED_HOST` from `.env` through `env_file`, so they never enter the image. Copy `.env.example` to `.env` and fill it in first.

If you included the worker, the file also has a `worker` service, and with the scheduler a `scheduler` service. Both are built from the same image as the API, read the same `.env`, use the same lockdown settings and publish no ports. They run `10xgraph worker` and `10xgraph scheduler` in the image. The worker waits up to 600 seconds for running tasks on shutdown. The scheduler carries a comment: run exactly one, and remove the service if you have no schedules. See [Background tasks](/docs/serve/jobs#worker).

```bash
docker compose up --build -d
```

The port is published on `127.0.0.1:8000` only: the server speaks plain HTTP, so a TLS reverse proxy (Caddy, nginx or a cloud load balancer) on the same host is what faces the internet. If the proxy runs on another host, remove the `127.0.0.1:` prefix and firewall the port to that host.

The container runs with `read_only: true`, `cap_drop: [ALL]` and `no-new-privileges`. Only `/tmp` (a tmpfs) and `/app/uploads` (the named volume `uploads`) are writable. If your graph writes elsewhere, for example a SQLite checkpointer file, mount a volume at that path.

For Kubernetes, see [Deploy on Kubernetes](#kubernetes).

### Production environment settings

The generated files set `MODE=production`. Add the following at runtime:

| Variable | Set to | Why |
|---|---|---|
| `ORIGINS` | Comma-separated list of your frontend origins | `k8s.yaml` reads it from the Secret; compose reads it from `.env`. A wildcard `*` stops startup in production unless `STRICT_PRODUCTION_CHECKS=false`, and is always refused when `CORS_ALLOW_CREDENTIALS` is true |
| `ALLOWED_HOST` | Your hostnames | Comma-separated. `k8s.yaml` reads it from the Secret; compose reads it from `.env`. A wildcard `*` stops startup in production unless `STRICT_PRODUCTION_CHECKS=false` |
| `JWT_SECRET_KEY` | 32+ bytes, from a secret manager | Required if `auth` is `jwt`. See [Add JWT authentication](/docs/serve/security/auth) |
| `JWT_ALGORITHM` | `HS256` (default) or your choice | Optional |
| `REDIS_URL` | Your Redis connection URL | Optional. The server uses it for a `cache_store` of type `redis` that has no `url`. Without such a `cache_store` the cache store is in-memory and per process |
| `WEB_CONCURRENCY` | Workers per container | Default 2. Tune for your CPU and load |

Full reference is in the [configuration](/docs/reference/api-cli/configuration) and [environment](/docs/reference/api-cli/configuration#environment-variables) pages.

Before release, run the [verification checklist](/docs/serve/deploy/production-checklist#verification-checklist).

<a id="kubernetes"></a>
## Deploy on Kubernetes

`10xgraph build --k8s` writes a Deployment and Service tuned so long agent runs finish during rolling deploys.

### The problem: long runs and short timeouts

Agent runs can last minutes. In production the server cancels a run after 300 seconds unless you set `runs.timeout` in `10xgraph.json`.

Kubernetes' default pod lifecycle is hostile to this. When you trigger a rolling deploy, the kubelet gives a pod 30 seconds to shut down gracefully before sending SIGKILL. If the app is still in an LLM call, the pod dies mid-request, and the client's stream breaks.

On SIGTERM the generated image answers `503` on `/health/ready` (`draining`) so the Service stops routing to the pod, gives open runs up to 540 seconds to finish, and ends open streams with an "interrupted" chunk the client can resume from. Details are in [Graceful shutdown](#graceful-shutdown).

`10xgraph build --k8s` generates a manifest that fixes this: it sets the termination grace period, pre-termination delay, and probe timeouts so that in-flight runs finish normally, even during deploys.

### Generate the manifest

Create a `Dockerfile` and Kubernetes manifest in one command:

```bash
10xgraph build --k8s --service-name my-agent --port 8000
```

This produces three files:

- `Dockerfile` with an image that runs one Uvicorn process: `python -m tenxgraph_api.src.app.serve --host 0.0.0.0 --port <port>`. There is no Gunicorn and no `WEB_CONCURRENCY`; scale with replicas.
- `.dockerignore`
- `k8s.yaml` containing a Deployment and a Service

The `--force` flag overwrites existing files. Do not add `--docker-compose` for an image you will run on Kubernetes: with that flag the `Dockerfile` omits its `CMD` and relies on the compose file's `command`. Generate the compose file in a separate run if you need it.

#### Why one process per pod

The image runs one Uvicorn process through the serve module, which drains and interrupts open streams the same way the Gunicorn image does. In our load test, one Uvicorn process gave the same throughput as Gunicorn with one worker and used about 50 MiB less memory, because there is no master process. Kubernetes already restarts the container and spreads load across replicas, so the Gunicorn master adds nothing here. See [Choosing the server process](/docs/serve/platform/performance#choosing-the-server-process).

#### Worker and scheduler

If your `10xgraph.json` has a `worker` key with a broker other than `memory`, `build --k8s` can also write a `<service>-worker` Deployment and, with `--scheduler`, a `<service>-scheduler` Deployment. They run `10xgraph worker` and `10xgraph scheduler` in the same image, have no Service and no HTTP probes, and use the same security context and Secret as the API. The scheduler has one replica and `strategy: Recreate`, so a rollout never runs two. See [Background tasks](/docs/serve/jobs#worker).

#### What the generated manifest includes

The manifest sets these values:

| Setting | Value | Purpose |
| --- | --- | --- |
| `terminationGracePeriodSeconds` | 675 | Exceeds the app's 540-second graceful deadline (`TENXGRAPH_GRACEFUL_SHUTDOWN_SECONDS`) plus the 15-second `preStop` sleep, which runs inside the same period. Ensures SIGKILL does not arrive until the app has fully drained. |
| `preStop` sleep | 15 seconds | Gives the load balancer time to notice the pod is terminating and stop routing new requests. Without it, new traffic arrives while the app shuts down. |
| `readinessProbe` | 10s interval, 5s initial delay | Removes unhealthy pods from the load balancer quickly. Checked via `GET /health/ready`. |
| `livenessProbe` | 30s interval, 30s initial delay, 5 failures | Deliberately slack. A worker handling a long run must not be restarted. Checked via `GET /ping`. |

The readiness probe is strict (10-second intervals) because false positives only temporarily remove a pod from rotation. The liveness probe is slack (30-second intervals, 5 consecutive failures required) because a false positive kills the pod mid-run. Readiness hits `/health/ready` (checkpointer, store and cache store reachable) and liveness hits `/ping`; neither requires authentication.

Default resource requests and limits are also set (500m CPU and 512 Mi memory requested; 2 CPU and 2 Gi memory as limits), but you should tune these based on your agents and deployment environment.

The manifest holds a Deployment with 2 replicas and a Service on port 80 that targets your container port.

#### Security defaults

The pod is locked down out of the box:

| Setting | Value | Purpose |
| --- | --- | --- |
| `automountServiceAccountToken` | `false` | The server never calls the Kubernetes API, so a compromised pod gets no cluster token. |
| `runAsNonRoot`, `runAsUser`, `runAsGroup`, `fsGroup` | `true`, 10001 | Matches the image's numeric `USER 10001:10001`. |
| `seccompProfile` | `RuntimeDefault` | Blocks syscalls a web server never needs. |
| `readOnlyRootFilesystem` | `true` | Code and dependencies cannot be modified at runtime. |
| `allowPrivilegeEscalation` | `false` | No setuid binaries can raise privileges. |
| `capabilities.drop` | `ALL` | The server binds a port above 1024 and needs no Linux capabilities. |
| `emptyDir` volumes | `/tmp`, `/app/uploads` | The only writable paths: scratch files and local media uploads. |
| `envFrom.secretRef` | `<service>-secrets` | Every secret comes from a Kubernetes Secret. |

If your graph writes to another path (a SQLite checkpointer file, for example), add a volume for it.

### Customize before applying

The manifest is not production-ready as-is. You must edit these values:

```yaml
containers:
  - name: my-agent
    image: registry.example.com/my-agent:1.0.0   # Replace with your own pinned image reference
    env:
      - name: MODE
        value: "production"             # Already set, but verify
```

#### Pin the image

The manifest uses `registry.example.com/<service>:1.0.0` as a placeholder image name. Build your own image from the generated `Dockerfile`, push it to your registry, and reference it immutably. A moving `latest` tag makes rollbacks ambiguous and makes image-related issues hard to debug.

#### Set CORS origins explicitly

The manifest does not set `ORIGINS` or `ALLOWED_HOST` as env entries. Both are read from the Secret (see [Mount secrets](#mount-secrets-do-not-bake-them)), because an env entry in the manifest would override the Secret. Put your actual frontend domain(s) in the Secret, comma-separated if there are multiple:

```bash
kubectl create secret generic my-agent-secrets \
  --from-literal=ORIGINS="https://app.example.com,https://app-staging.example.com" \
  --from-literal=ALLOWED_HOST="app.example.com"
```

With `MODE=production`, the server refuses to start if `ORIGINS` or `ALLOWED_HOST` is the wildcard `*`. The check is `STRICT_PRODUCTION_CHECKS`, which is on by default in production. Production refuses to start while either is missing, so add both to the Secret. If you truly need wildcard origins, set `CORS_ALLOW_CREDENTIALS=false` and `STRICT_PRODUCTION_CHECKS=false`, which is rare.

#### Mount secrets, do not bake them

API keys, database passwords, and JWT secrets must come from Kubernetes Secrets, never from plain values in the manifest or baked into the image. The generated manifest already reads every key of a Secret named after the service, and the pod does not start until that Secret exists:

```yaml
envFrom:
  - secretRef:
      name: my-agent-secrets
```

Create the secret in your cluster before deploying. The server reads `JWT_SECRET_KEY`, `REDIS_URL`, `ORIGINS` and `ALLOWED_HOST` itself; names such as the Postgres DSN variable below are whatever your graph module reads when it builds the checkpointer:

```bash
kubectl create secret generic my-agent-secrets \
  --from-literal=GOOGLE_API_KEY="..." \
  --from-literal=OPENAI_API_KEY="..." \
  --from-literal=JWT_SECRET_KEY="..." \
  --from-literal=ORIGINS="https://app.example.com" \
  --from-literal=ALLOWED_HOST="app.example.com" \
  --from-literal=POSTGRES_DSN="postgresql://..." \
  --from-literal=REDIS_URL="redis://..."
```

Use `--from-literal`, not `--from-env-file=.env`: `kubectl` keeps the quotes from a `.env` file as part of each value.

### Apply and verify

Once you have customized the manifest, apply it:

```bash
kubectl apply -f k8s.yaml
```

Monitor the rollout:

```bash
kubectl rollout status deployment/my-agent
kubectl get pods -l app=my-agent
```

Verify the service is reachable:

```bash
kubectl port-forward svc/my-agent 8000:80
curl http://127.0.0.1:8000/ping
```

If `/ping` returns a JSON body with `"data": "pong"`, the deployment is live.

#### Test graceful termination

The true test is that a long-running request survives a deploy. Start a streaming request:

```bash
# Terminal 1: Stream a request (this will take minutes)
curl -X POST http://127.0.0.1:8000/v1/graph/stream \
  -H "Content-Type: application/json" \
  -d '{"messages": [{"role": "user", "content": [{"type": "text", "text": "explain quantum physics in detail"}]}]}'
```

While that request is in flight, trigger a rolling restart in another terminal:

```bash
# Terminal 2: Rolling restart
kubectl rollout restart deployment/my-agent
```

The stream should continue and complete normally. If the connection closes or times out, one of these is true:

- `terminationGracePeriodSeconds` is shorter than your longest run
- The container is not running as PID 1 and not receiving SIGTERM
- Your load balancer's idle timeout is shorter than the grace period

### Scaling horizontally

The manifest defaults to 2 replicas. Scale up for higher concurrency:

```bash
kubectl scale deployment my-agent --replicas=5
```

Before scaling, understand how 10xgraph handles distributed state:

1. **Shared checkpointer is mandatory.** All replicas must read and write to the same Postgres and Redis. If they do not, the same thread will resolve differently depending on which pod answers, causing data loss. Use `PgCheckpointer` in production (see [Set up checkpointing](/docs/serve/data/checkpointing#set-up)).

   Set `"cache_store": {"type": "redis"}` (and `REDIS_URL`, or a `cache_store.url`) as well so the API's cache store is shared: the run locks, caps, idempotency state, token revocations and rate-limit counters all live there. The in-memory store is per pod.

2. **Threads are not sticky.** State lives in the checkpointer, not in the pod. You do not need (and should not use) session affinity. A client can invoke a thread on any replica.

3. **Streaming connections are long-lived.** If your load balancer (or ingress) has an idle timeout shorter than your longest run, the connection will close mid-stream even though the pod is healthy. Set idle timeouts to at least 15 minutes. For AWS ALB/NLB, increase `deregistration_delay`. For Nginx, increase `proxy_read_timeout`.

4. **Concurrent writes conflict.** With optimistic concurrency, two overlapping writes to the same thread raise a `StaleStateError`, and the API returns 409. Clients that fan out against a single `thread_id` should retry or serialize. Most clients do not do this; it only matters if you deliberately parallelize writes to the same thread.

### Troubleshooting deployments

| Symptom | Cause | Fix |
| --- | --- | --- |
| Runs truncate on every deploy | `terminationGracePeriodSeconds` is too short, or the process is not PID 1 | Increase to 675+ seconds. Ensure your Dockerfile uses `CMD` or `ENTRYPOINT`, not a shell wrapper. |
| Requests fail for a few seconds after a deploy | `preStop` sleep removed or load balancer does not respect endpoint removal | Restore the `preStop` sleep in the manifest. Increase your load balancer's connection drain time. |
| Pods restart during long runs | Liveness probe is too strict (failing too quickly) | Loosen the liveness probe (`periodSeconds: 30`, `failureThreshold: 5`). The readiness probe should be strict; the liveness probe should not. |
| Thread history disappears or threads resolve differently | Replicas do not share a checkpointer | Ensure the Postgres DSN and `REDIS_URL` your graph module uses point to shared instances. Do not use `InMemoryCheckpointer` in production. |
| Random 409 errors under high load | Two requests wrote to the same thread concurrently | This is expected with optimistic concurrency. Retry with exponential backoff, or serialize writes to the same thread. |
| Server exits at startup with a CORS or host error | `ORIGINS` or `ALLOWED_HOST` is `*` | Set both to your real values. If you need wildcard origins, set `CORS_ALLOW_CREDENTIALS=false` and `STRICT_PRODUCTION_CHECKS=false` (unusual). |
| Browser requests fail CORS checks | `ORIGINS` is missing from the Secret or holds the wrong domain | Set `ORIGINS` in the Secret to your real domain. |

### Related

- [Deployment](#docker-and-kubernetes) for the general container strategy and production decisions
- [Backup and restore](/docs/serve/data/your-database#backup-and-restore) for Postgres and Redis backup procedures
- [Observability](/docs/serve/observability#logs) for logging, metrics, and traces in production

<a id="graceful-shutdown"></a>
## Shut down gracefully

Shut a graph down with `await graph.aclose()`: it refuses new runs, lets active runs finish, stops or cancels the rest with their threads saved, and releases the checkpointer, publisher and store. Under the API server this happens for you on SIGTERM.

### Close the graph with aclose()

`await graph.aclose()` ends active runs in phases, then releases the graph's resources. You can pass `grace`, `stop_timeout` and `timeout` (seconds):

```python
stats = await graph.aclose(grace=10, stop_timeout=5, timeout=5)
```

1. New runs are refused. They raise `GraphClosedError` (`GRAPH_CLOSED_001`).
2. Active runs get `grace` seconds to finish on their own.
3. Runs still going get a stop request. Each saves its thread as INTERRUPTED (reason `stop_requested`). It waits up to `stop_timeout`.
4. Runs still going after that are cancelled. The cancel saves the thread as INTERRUPTED (reason `shutdown`).
5. Background tasks (publisher events, memory writes) are drained for the rest of `timeout`, then cancelled.
6. The checkpointer, publisher and store are released, following the resource ownership rules (`compile(owns_resources=...)`).

Without arguments, the times split `compile(shutdown_timeout=...)` (default 30 seconds): 50% for `grace`, 25% for `stop_timeout`, 25% for `timeout`. The result is a stats dict with `runs` (`active`, `finished`, `stopped`, `cancelled`), `background_tasks`, `cleanup_tasks` (cancel saves and run-marker releases that outlived their run, waited for within the drain budget) and one entry per released component. A second call returns `{"status": "already_closed"}`. `async with graph:` calls `aclose()` on exit.

#### Signals

10xGraph never installs signal handlers on its own. To close the graph on SIGTERM and SIGINT, call `install_shutdown_signals` once, from the main thread, inside the running event loop:

```python
from tenxgraph.utils.shutdown import install_shutdown_signals

shutdown = install_shutdown_signals(graph, grace=20, stop_timeout=5, timeout=5)
try:
    await serve(graph)
finally:
    shutdown.uninstall()
```

The first signal starts `aclose()`. Later signals are ignored. `await shutdown.wait()` returns the stats of that close. The helper replaces the default Ctrl+C behavior while it is installed, and it is not available on Windows event loops. If a server such as Uvicorn or Gunicorn already handles SIGTERM, call `graph.aclose()` from its shutdown hook instead.

#### Lower-level helpers

`tenxgraph.utils.shutdown` also has `GracefulShutdownManager` (a signal flag for your own main loop), `delayed_keyboard_interrupt()` (defers Ctrl+C around a critical block) and `shutdown_with_timeout(coro, timeout)`. You rarely need them with `aclose()` and `install_shutdown_signals`; see the [runtime utilities reference](/docs/reference/python/runtime-utilities).

### Cancelled and crashed runs

A run can end early: the client disconnects, the process is stopped by `aclose()`, or the process is killed. The thread stays usable.

- **Cancel or shutdown.** The cancel saves the thread as INTERRUPTED, with the user message and any completed steps. Unfinished tool calls are closed: a call with a recorded result in the tool ledger gets that result, and any other gets an error result saying the tool call did not finish.
- **Crash (SIGKILL, out of memory).** No code runs at the moment of the crash. The next request on the thread finds a RUNNING state with no live run behind it and repairs it from the cached state: it closes unfinished tool calls, marks the thread INTERRUPTED with reason `crashed`, and saves it durably. If Redis was lost too, that one turn is lost.
- **The next call.** A new user message after a cut-off run starts a new turn on the repaired context. A call with no new input resumes at the saved node.

#### Known limits

A tool that was running when the run was cut off may have finished its side effect without a recorded result. On the next turn the model sees an error result for it and may call it again. Make tools with side effects safe to repeat with an idempotency key. See [Replay-safe tools](/docs/build/replay-safe-tools).

#### Background work at exit

Publisher events are best-effort background work. Sync `invoke()` and `stream()` wait up to `shutdown_timeout` (default 30 s) for pending events, memory writes and thread naming before they return. The async `ainvoke()` and `astream()` do not wait: call `await graph.aclose()` before the process exits. See [Publishers](/docs/reference/python/publishers#delivery-guarantees).

### Complete example

```python
import asyncio

from tenxgraph.core.graph import StateGraph
from tenxgraph.core.state import Message
from tenxgraph.utils import END
from tenxgraph.utils.shutdown import install_shutdown_signals


async def slow(state):
    await asyncio.sleep(2)
    return Message.text_message("done", role="assistant")


graph = StateGraph()
graph.add_node("slow", slow)
graph.set_entry_point("slow")
graph.add_edge("slow", END)
app = graph.compile()


async def main():
    shutdown = install_shutdown_signals(app, grace=5, stop_timeout=2, timeout=2)
    try:
        n = 0
        while True:  # stands in for your server loop
            n += 1
            await app.ainvoke({"messages": [Message.text_message("hi")]}, {"thread_id": f"t-{n}"})
    except Exception:  # GraphClosedError once the signal starts aclose()
        pass
    finally:
        print(await shutdown.wait())  # stats of the close
        shutdown.uninstall()


asyncio.run(main())
```

Press Ctrl+C: the first signal starts `aclose()`, the next run raises `GraphClosedError`, and the stats show how runs ended.

### Integration with the API server

If you deploy your graph with the API server (Gunicorn or the serve module in the `10xgraph build` image, Uvicorn under `10xgraph dev`), the server process handles shutdown signals. Do not call `install_shutdown_signals` there.

The Gunicorn image (plain and `--docker-compose` builds) runs `TenxGraphUvicornWorker`. The `--k8s` image runs one Uvicorn process through `tenxgraph_api.src.app.serve`. Both do the following on SIGTERM, in order:

1. The app is marked as draining. `GET /health/ready` answers `503` with `status: draining`, so the load balancer stops sending new requests. `/ping` stays `200`. See [Health check endpoint](/docs/reference/rest-api/overview#health-check).
2. Open responses get up to `TENXGRAPH_GRACEFUL_SHUTDOWN_SECONDS` (540 by default) to finish. Five seconds before that deadline, open streams end with a final chunk saying the run was interrupted. The thread is saved, so the client can send a new request on the same `thread_id`.
3. The lifespan stops the media sweeper, then calls `graph.aclose(grace, stop_timeout, timeout)` once, with `SHUTDOWN_GRACE_SECONDS` (10), `SHUTDOWN_STOP_SECONDS` (10) and `SHUTDOWN_TIMEOUT_SECONDS` (30). Active runs finish, are stopped and saved, or are cancelled and saved; the graph drains its own background work and releases the checkpointer, publisher and store. Then the API waits for pending lease releases and closes its cache store.
   A run that starts on this replica after `aclose()` begins is refused with `503` `SERVICE_UNAVAILABLE` and `Retry-After: 5`, so the client retries on another replica.
4. Open WebSockets are closed with code `1012` (service restart). The run is saved INTERRUPTED and the client reconnects. A run refused while the graph is closing sends a terminal `error` chunk (stream) or frame (WebSocket) with `data.code = "SERVICE_UNAVAILABLE"` and `retry_after_seconds`, and no `done` chunk. On a WebSocket the server then closes with 1012.

The timers nest. Gunicorn's `--graceful-timeout` is 600 seconds in the Gunicorn image (the `--k8s` image uses the 540-second app deadline), and the Kubernetes `terminationGracePeriodSeconds` is 675 seconds (600 plus the 15 second `preStop` sleep plus a 60 second margin). The Compose `stop_grace_period` is 660 seconds. Keep each outer timer longer than the inner one.

If you embed the graph in your own FastAPI app, call `await graph.aclose()` from its lifespan shutdown; see [FastAPI](/docs/serve/embed-in-fastapi).

### Run it in production

The image from `10xgraph build` already sets the shutdown behavior this guide describes: the Compose file uses `stop_grace_period: 660s` and the Kubernetes manifest adds a `preStop` delay so the load balancer stops sending new requests first. Match your orchestrator's grace period to your longest run. See [Deploy](#docker-and-kubernetes) and [Scaling and reliability](/docs/serve/platform/performance).

### Related pages

- [Stream a graph](/docs/build/streaming#stream-a-graph)
- [Run the server](/docs/serve/run)
- [FastAPI](/docs/serve/embed-in-fastapi)
- [Replay-safe tools](/docs/build/replay-safe-tools)

<a id="graceful-shutdown-example"></a>
## Example: a service that shuts down cleanly

A service that runs for hours has to stop cleanly when it is told to. This example shows a job loop that finishes the job it is on, stops taking new ones on Ctrl+C or SIGTERM, and then calls `graph.aclose()` to flush checkpoint writes and release resources. The agent is a `ReactAgent` on Google `gemini-2.5-flash`.

### What you will build

A small support service that takes jobs from a list, answers each with a Gemini-backed `ReactAgent`, and appends the result to a ledger file. When you press Ctrl+C or the container receives SIGTERM, the service finishes the job it is on, stops taking new ones, and calls `graph.aclose()`. The stats dict that `aclose()` returns is printed so you can see what was flushed and released.

A second script shows the short form, `async with graph:`, which calls `aclose()` for you even when the body raises.

### Key concepts

- `GracefulShutdownManager.register_signal_handlers()`: installs asyncio handlers for SIGINT and SIGTERM that set `shutdown_requested`. They do not raise, so your loop chooses where to stop.
- `manager.wait_for_shutdown()`: awaitable that returns once a signal arrives. Wrap it in `asyncio.wait_for` for an interruptible idle sleep.
- `delayed_keyboard_interrupt()` / `DelayedKeyboardInterrupt`: a context manager that holds back SIGINT and SIGTERM for a short critical section and re-delivers them on exit.
- `compile(shutdown_timeout=...)`: the time budget `aclose()` has. The default is 30 seconds, split 50% grace, 25% stop and 25% cancel and drain.
- `await graph.aclose(grace=..., stop_timeout=..., timeout=...)`: ends active runs in phases, then releases everything the graph owns and returns a stats dict.
- `install_shutdown_signals(graph)`: an opt-in helper that calls `aclose()` on SIGTERM and SIGINT. Nothing installs signal handlers unless you call it. The repository example `signal_helper.py` shows it.
- `async with graph:`: calls `aclose()` on exit, including after an exception.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph
pip install "10xgraph[google-genai]" python-dotenv
export GEMINI_API_KEY="..."

python examples/graceful_shutdown/service_loop.py
# press Ctrl+C, or from another terminal: kill -TERM <pid>

python examples/graceful_shutdown/async_with.py
```

The signal demos need a POSIX event loop. On Windows, run them in WSL. On native Windows, use `async with graph:` or an explicit `await graph.aclose()`.

### How the code works

#### `service_loop.py`

**1. Turn signals into a flag.**

```python
    manager = GracefulShutdownManager(shutdown_timeout=20.0)
    # Installs asyncio signal handlers for SIGINT and SIGTERM. They only set
    # manager.shutdown_requested, so the loop below decides when to stop.
    manager.register_signal_handlers()
```

The handler only sets `manager.shutdown_requested = True`. The loop checks it between jobs, so a job that is already running is never cut off. Where the platform lacks `add_signal_handler` (Windows), the manager logs a warning instead of failing.

**2. Protect the critical section.**

```python
    with delayed_keyboard_interrupt(), LEDGER.open("a", encoding="utf-8") as f:
        f.write(json.dumps({"job": job, "answer": answer}) + "\n")
        f.flush()
        os.fsync(f.fileno())
```

Inside the block, SIGINT and SIGTERM are recorded instead of acted on. When the block exits, the original handler runs. The write and fsync either finish or never start, so the ledger never gets a half-written line. Keep these blocks short: a long one makes the service ignore shutdown requests.

**3. Compile with a shutdown budget.**

```python
    graph = agent.compile(checkpointer=InMemoryCheckpointer(), shutdown_timeout=20.0)
```

`shutdown_timeout` is the total time `aclose()` may spend ending runs, flushing and releasing. Runs get half of it to finish, a quarter to stop and save, and a quarter for the hard cancel and the background drain.

**4. The job loop.**

```python
        for number, job in enumerate(JOBS, start=1):
            if manager.shutdown_requested:
                break  # stop taking new jobs; the last one was already committed
            result = await graph.ainvoke(
                {"messages": [Message.text_message(job)]},
                {"thread_id": f"job-{number}", "user_id": "support-bot"},
            )
            answer = result["messages"][-1].text()
            commit_result(job, answer)
            print(f"[job {number}] {job} -> {answer}")

            # Idle between jobs, but wake up the moment a signal arrives.
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(manager.wait_for_shutdown(), timeout=3.0)
```

The flag is checked before each job. Each job gets its own `thread_id`. The idle wait wakes immediately on a signal and times out quietly after 3 seconds otherwise.

**5. Close the graph in `finally`.**

```python
    finally:
        print("Shutting down...")
        # Flushes background checkpoint writes, then releases checkpointer,
        # publisher and store. Returns one stats entry per component.
        stats = await graph.aclose()
        print(json.dumps(stats, indent=2, default=str))
        manager.unregister_signal_handlers()
```

`aclose()` runs in a fixed order:

1. **Refuse new runs.** A run started now raises `GraphClosedError`.
2. **Grace.** Active runs get `grace` seconds to finish on their own.
3. **Stop.** Runs still going get a stop request and save their thread as INTERRUPTED. This waits up to `stop_timeout`.
4. **Cancel.** Runs still going are cancelled. The cancel saves the thread as INTERRUPTED too.
5. **Background tasks.** The task manager drains pending work, mainly checkpoint writes and publisher events, then cancels what is left.
6. **Release.** The checkpointer, the publisher and the store are closed, following the resource ownership rules.

The order matters because the checkpointer has to stay open until the runs and the background writes that use it are done. A component that was not configured reports a status of `skipped`. A component that exceeds its time reports `timeout` and the next one still runs.

#### `async_with.py`

```python
    async with graph:
        result = await graph.ainvoke(
            {"messages": [Message.text_message("Why close a graph before exiting?")]},
            {"thread_id": "demo", "user_id": "demo-user"},
        )
        print("assistant:", result["messages"][-1].text())

    # aclose() is idempotent: a second call returns immediately.
    print(await graph.aclose())  # {'status': 'already_closed'}
```

`__aexit__` calls `aclose()` whether the body finishes, raises or is cancelled. Calling it again, by hand or through a nested block, returns `{'status': 'already_closed'}`.

### Kubernetes and Docker

Kubernetes sends SIGTERM when it stops a pod and sends SIGKILL after `terminationGracePeriodSeconds` (30 seconds by default). Docker does the same with `docker stop` and `stop_grace_period`. SIGKILL cannot be caught, so anything not flushed by then is lost.

- Set `terminationGracePeriodSeconds` higher than your longest job plus `shutdown_timeout`. The API image uses 675 seconds.
- Run the Python process as PID 1 with an exec-form `CMD ["python", "..."]`, or put an init such as `tini` in front. A shell wrapper may not forward SIGTERM.
- Stop accepting new work as soon as `shutdown_requested` is set, as the loop does here, and fail the readiness probe if you serve traffic.

### Full code

#### service_loop.py

```python
"""A long-running agent service that shuts down cleanly on SIGINT and SIGTERM.

Shows GracefulShutdownManager, a delayed_keyboard_interrupt critical section,
compile(shutdown_timeout=...) and the stats dict returned by graph.aclose().
Run: python examples/graceful_shutdown/service_loop.py   (then press Ctrl+C)
"""

import asyncio
import contextlib
import json
import os
import tempfile
from pathlib import Path

from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils.shutdown import GracefulShutdownManager, delayed_keyboard_interrupt


load_dotenv()

LEDGER = Path(tempfile.gettempdir()) / "10xgraph_shutdown_ledger.jsonl"
JOBS = [
    "Where is order A-1001?",
    "Where is order B-2002?",
    "Where is order C-3003?",
    "Where is order D-4004?",
]


def get_order_status(order_id: str) -> str:
    """Look up the shipping status of an order."""
    return f"Order {order_id} left the warehouse and arrives in 2 days."


def commit_result(job: str, answer: str) -> None:
    """Append one line to the ledger. A half-written line would corrupt the file."""
    # delayed_keyboard_interrupt() swaps in handlers that only record the signal.
    # If Ctrl+C or SIGTERM lands inside this block it is held back until the block
    # exits, so the write and fsync either finish or never start.
    with delayed_keyboard_interrupt(), LEDGER.open("a", encoding="utf-8") as f:
        f.write(json.dumps({"job": job, "answer": answer}) + "\n")
        f.flush()
        os.fsync(f.fileno())


async def main() -> None:
    manager = GracefulShutdownManager(shutdown_timeout=20.0)
    # Installs asyncio signal handlers for SIGINT and SIGTERM. They only set
    # manager.shutdown_requested, so the loop below decides when to stop.
    manager.register_signal_handlers()

    agent = ReactAgent(
        model="gemini-2.5-flash",
        system_prompt=[{"role": "system", "content": "You are an order-support assistant."}],
        tools=[get_order_status],
    )
    # shutdown_timeout is the total budget aclose() may spend flushing and releasing.
    graph = agent.compile(checkpointer=InMemoryCheckpointer(), shutdown_timeout=20.0)

    print("Service running. Press Ctrl+C (or send SIGTERM) to stop.")
    try:
        for number, job in enumerate(JOBS, start=1):
            if manager.shutdown_requested:
                break  # stop taking new jobs; the last one was already committed
            result = await graph.ainvoke(
                {"messages": [Message.text_message(job)]},
                {"thread_id": f"job-{number}", "user_id": "support-bot"},
            )
            answer = result["messages"][-1].text()
            commit_result(job, answer)
            print(f"[job {number}] {job} -> {answer}")

            # Idle between jobs, but wake up the moment a signal arrives.
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(manager.wait_for_shutdown(), timeout=3.0)
    finally:
        print("Shutting down...")
        # Flushes background checkpoint writes, then releases checkpointer,
        # publisher and store. Returns one stats entry per component.
        stats = await graph.aclose()
        print(json.dumps(stats, indent=2, default=str))
        manager.unregister_signal_handlers()


if __name__ == "__main__":
    asyncio.run(main())
```

#### async_with.py

```python
"""The short form: `async with graph:` calls aclose() for you.

Shows that the context manager releases the checkpointer, publisher and store even
when the body raises. Run: python examples/graceful_shutdown/async_with.py
"""

import asyncio

from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer


load_dotenv()


async def main() -> None:
    agent = ReactAgent(
        model="gemini-2.5-flash",
        system_prompt=[{"role": "system", "content": "Answer in one sentence."}],
    )
    graph = agent.compile(checkpointer=InMemoryCheckpointer(), shutdown_timeout=10.0)

    # __aexit__ runs aclose() whether the body finishes, raises or is cancelled.
    async with graph:
        result = await graph.ainvoke(
            {"messages": [Message.text_message("Why close a graph before exiting?")]},
            {"thread_id": "demo", "user_id": "demo-user"},
        )
        print("assistant:", result["messages"][-1].text())

    # aclose() is idempotent: a second call returns immediately.
    print(await graph.aclose())  # {'status': 'already_closed'}


if __name__ == "__main__":
    asyncio.run(main())
```


Source on GitHub: [examples/graceful_shutdown](https://github.com/10xGraph/10xGraph/tree/main/examples/graceful_shutdown)

### Expected output

Illustrative. Job text, timings and the answers will differ.

```text
Service running. Press Ctrl+C (or send SIGTERM) to stop.
[job 1] Where is order A-1001? -> Order A-1001 left the warehouse and arrives in 2 days.
[job 2] Where is order B-2002? -> Order B-2002 left the warehouse and arrives in 2 days.
^C
Shutting down...
{
  "background_tasks": {"status": "completed", "initial_tasks": 2, "completed_tasks": 2, "remaining_tasks": 0, "duration_seconds": 0.01},
  "checkpointer": {"status": "completed", "duration": 0.001},
  "publisher": {"status": "skipped", "reason": "no publisher"},
  "store": {"status": "skipped", "reason": "no store"},
  "total_duration": 0.02
}
```

### Using a different model

Change the model string in `ReactAgent(model=...)` and install the matching extra. For example `model="gpt-5-mini"` with `pip install "10xgraph[openai]"` and `OPENAI_API_KEY`, or `model="claude-sonnet-5-5"` with `pip install "10xgraph[anthropic]"` and `ANTHROPIC_API_KEY`.

### Next steps

- [Persistence](/docs/serve/data/checkpointing#example): checkpointers that need `aclose()` to release connections.
- [Resilience](/docs/build/errors-and-limits#retries-and-fallbacks): retries, fallbacks and recursion limits for runs that must not fail.
- [Human in the loop](/docs/build/human-approval#example): pause a run and resume it later, even after a restart.

<a id="id-generators"></a>
## Configure ID generators

By default, 10xGraph generates UUID v4 strings for threads, runs and messages. UUIDs are collision-resistant and require no coordination, but they are not sortable by time and may not fit your database schema. You can swap the ID generator to match your infrastructure.

### What the generator makes

It makes thread, run and message ids you do not supply. A `thread_id` or `run_id` you pass in `config`, or a message id you set, is used as given.

The built-in generators (`DefaultIDGenerator`, `HexIDGenerator`, `ShortIDGenerator`, `IntIDGenerator`, `TimestampIDGenerator`, `BigIntIDGenerator`) are compared in [Choose a generator](/docs/reference/python/runtime-utilities#id-generator). Import them from `tenxgraph.utils.id_generator`.

### Quick start: use a built-in generator

To replace the default UUID generator, pass `id_generator` to `StateGraph()`:

```python
from tenxgraph.core.graph import StateGraph
from tenxgraph.core.state import Message
from tenxgraph.utils.constants import END
from tenxgraph.utils.id_generator import BigIntIDGenerator

def echo(state):
    return Message.text_message("Hello back", role="assistant")

# Create a graph with timestamp-sortable integer IDs
graph = StateGraph(id_generator=BigIntIDGenerator())
graph.add_node("echo", echo)
graph.set_entry_point("echo")
graph.add_edge("echo", END)
app = graph.compile()

# Invoke without a thread_id; the generator supplies it (a 19-digit integer)
result = app.invoke({"messages": [Message.text_message("Hello")]})
```

Threads, runs and messages created without an explicit ID now use the new ID format. The generator does not affect how you invoke the graph.

### On the API server

When you serve the graph with the API server, you can instead set `"id_generator"` in `10xgraph.json` (`uuid`, `hex`, `short`, `int`, `bigint`, `timestamp`, `snowflake` or a `module:attr` path). Set it in one place only: the server refuses to boot when the graph code also sets a generator, or when the id columns of an existing `PgCheckpointer` table cannot hold the ids. New thread ids and run ids come from the generator bound in the shared container. A thread or message id from a path, body, WebSocket frame or AG-UI message is converted to the generator's type: `int` for Snowflake and the other integer generators (a non-numeric value gets 422), `str` otherwise. The checkpointer's id type follows the generator (default string, Snowflake gives bigint); its `id_type` argument is deprecated. See the [configuration reference](/docs/reference/api-cli/configuration#id_generator).

`PgCheckpointer` id columns follow the generator, and setup refuses existing tables of another type; keep the generator the tables were created with, or migrate the columns.

### Write a custom generator

Extend `BaseIDGenerator` to implement your own ID logic:

```python
import uuid

from tenxgraph.core.graph import StateGraph
from tenxgraph.utils.id_generator import BaseIDGenerator, IDType

class PrefixedUUIDGenerator(BaseIDGenerator):
    """Generates UUIDs with a prefix for filtering, e.g., 'run_550e8400-e29b-...'."""

    def __init__(self, prefix: str = "run"):
        self.prefix = prefix

    @property
    def id_type(self) -> IDType:
        return IDType.STRING

    def generate(self) -> str:
        return f"{self.prefix}_{uuid.uuid4()}"


# Use it:
graph = StateGraph(id_generator=PrefixedUUIDGenerator("sess"))
app = graph.compile()
```

Your generator receives no input and must produce a new, unique ID each time `generate()` is called. `generate()` may also be `async def` (for an external sequence); see [Write an async generator](/docs/reference/python/runtime-utilities#id-generator). `AsyncIDGenerator` and `UUIDGenerator` are deprecated and will be removed in 2.0; use `BaseIDGenerator` and `DefaultIDGenerator`.

For more details on the ID generator API, class hierarchy, and all built-in implementations, see the [ID generator reference](/docs/reference/python/runtime-utilities#id-generator).

### Run it in production

The API server runs several workers, so IDs must stay unique across processes. Pick a generator that does not depend on in-process counters, and configure the matching values in your environment as listed in [Configure the server](/docs/serve/run#configure). See [Scaling and reliability](/docs/serve/platform/performance).
