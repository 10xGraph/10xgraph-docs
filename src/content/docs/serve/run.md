---
title: "Create, configure and run the API server"
seoTitle: "Run the 10xGraph API server"
description: "Create a 10xGraph project with 10xgraph init, configure 10xgraph.json, run the API server in development and production, use the CLI and the playground."
section: "Serve & operate"
group: "Run and call"
order: 20
label: Run the API Server
updated: "2026-12-23"
faq:
  - question: "Can I use 10xgraph dev in production?"
    answer: "No. The 10xgraph dev command runs a single-worker development server with reload. There is no separate production command. For production, use Docker with Gunicorn and multiple Uvicorn workers (10xgraph build --docker-compose), or one Uvicorn process per pod on Kubernetes (10xgraph build --k8s)."
  - question: "How do I check if the server is running?"
    answer: 'Call the /ping endpoint via curl. It returns `{"data": "pong", "metadata": {...}}` and needs no authentication.'
  - question: "Why does my server restart when I save a file?"
    answer: "Auto-reload is enabled by default in development. Files are watched and the server reloads when any Python file changes. Disable it with --no-reload."
  - question: "What is the difference between the Quick and Full setups?"
    answer: "Quick generates a minimal graph with 10xgraph.json and environment template. Full adds tests, evaluations, auth stubs, and a full project structure, and writes the recommended config: JWT auth with owner-only data, an audit log, and a cache store with rate limiting and token revocation. The default Full storage is Postgres with a Redis cache store; `--storage memory` or `sqlite` use a memory cache store."
  - question: "Can I change the setup or auth choice after scaffolding?"
    answer: "Yes, re-run 10xgraph init with --force to regenerate, or edit 10xgraph.json directly. See server/configure for full config reference."
  - question: "When should I choose a memory cache store instead of Redis?"
    answer: "A memory cache store works for single instances only. Use Redis when running multiple server replicas or containers that need shared counters, locks and token revocation."
  - question: "Is the playground hosted locally or on the web?"
    answer: "The playground UI is hosted by 10xScale on the web. Your agent runs locally, and the browser communicates with your local API server via the backendUrl parameter."
  - question: "Can I use the playground in production?"
    answer: "No. The playground is designed for interactive development and testing. For production, expose your API directly or build a custom UI with the TypeScript client and your own frontend."
  - question: "How do I troubleshoot playground connection errors?"
    answer: "See the Playground Troubleshooting page for detailed diagnosis steps, including how to verify your API is running, check the backendUrl, and inspect browser and API logs."
  - question: "How does the server find my graph?"
    answer: "10xgraph.json has an agent field in module:attribute form, for example graph.agent:app. The server imports that module from the project directory and serves the CompiledGraph it finds there."
  - question: "What is the difference between /v1/graph/invoke and /v1/graph/stream?"
    answer: "invoke waits for the run to finish and returns the final messages in one JSON body. stream returns the same run as newline-delimited JSON chunks as they are produced, which suits chat UIs."
  - question: "Do I need a checkpointer to serve an agent?"
    answer: "Yes for multi-turn threads. The server keeps each conversation under the thread_id you send, and the checkpointer stores it. InMemoryCheckpointer loses threads on restart, so use PgCheckpointer in production."
  - question: "Are the old 10xgraph api and 10xgraph play commands still there?"
    answer: "No. The current CLI has one server command, 10xgraph dev. It starts the API and opens the hosted playground. Add --no-open to run only the API."
---

This page takes a project from scaffold to a running API server. It covers creating a project with `10xgraph init`, configuring `10xgraph.json`, running the server with `10xgraph dev` for development and in production, the other CLI commands, the hosted playground, and a complete example that serves an agent over REST and SSE.

`10xgraph dev` runs the same API server that production runs, locally, with reload on.

For a production setup see the [production checklist](/docs/serve/deploy/production-checklist); stopping the server without losing runs is covered in [Graceful shutdown](/docs/serve/deploy#graceful-shutdown).

## On this page

- [Prerequisites](#prerequisites)
- [Development: start the server](#development-start-the-server)
- [Verify the server is running](#verify-the-server-is-running)
- [Explore the API with interactive docs](#explore-the-api-with-interactive-docs)
- [Development options and flags](#development-options-and-flags)
- [Disable API documentation](#disable-api-documentation)
- [Troubleshooting](#troubleshooting)
- [Create a project with 10xgraph init](#create-a-project)
- [Configure 10xgraph.json](#configure)
- [CLI commands](#cli)
- [Use the playground](#playground)
- [Example: serve an agent as a REST and SSE API](#example)
- [Next steps](#next-steps)

## Prerequisites

Verify that your project has a valid `10xgraph.json` config file and a graph module that can be imported:

```bash
# Check the config file
cat 10xgraph.json

# Verify the graph module exists and is importable
python -c "from graph.react import app; print(app)"
```

Both commands must succeed without errors. If they fail, see [Configure the server](#configure) for the config format and [Project setup](#create-a-project) to scaffold a new project.

## Development: start the server

From the folder containing `10xgraph.json`, run the server with auto-reload enabled:

```bash
10xgraph dev --no-open
```

The server binds to `http://127.0.0.1:8000` and restarts whenever you edit any Python file. This is the fastest way to iterate on your graph locally. Auto-reload is the default; to disable it, pass `--no-reload`.

`10xgraph dev` opens the hosted playground in your browser once the API responds. Pass `--no-open` to start the server only, as above. To open the playground, leave the flag out:

```bash
10xgraph dev
```

Flags: `--config`/`-c`, `--host`/`-H`, `--port`/`-p`, `--reload/--no-reload`, `--open/--no-open`, `--verbose`/`-v` and `--quiet`/`-q`.

### Run `10xgraph dev` against Docker backends

When Postgres, Redis or Qdrant run in Docker Compose and `10xgraph dev` runs on your host, the host reaches them through published ports. Publish each port on `127.0.0.1` only, so nothing else on your network can connect:

```yaml
services:
  postgres:
    image: postgres:17-alpine
    ports:
      - "127.0.0.1:5432:5432"
  redis:
    image: redis:7-alpine
    ports:
      - "127.0.0.1:6379:6379"
  qdrant:
    image: qdrant/qdrant:latest
    ports:
      - "127.0.0.1:6333:6333"
      - "127.0.0.1:6334:6334"
```

In `.env`, use `localhost` as the host, not the compose service names. `postgres`, `redis` and `qdrant` resolve only inside the Docker network, that is, for a container of the same compose project:

```bash
# On the host (10xgraph dev)
DATABASE_URL=postgresql://<user>:<password>@localhost:5432/<database>
REDIS_URL=redis://:<password>@localhost:6379/0
QDRANT_URL=http://localhost:6333

# Inside a container on the compose network
# DATABASE_URL=postgresql://<user>:<password>@postgres:5432/<database>
```

If the URLs still use a service name, the [startup check](/docs/serve/deploy/production-checklist#startup-check) fails at boot and names the unreachable `host:port`. See [Backend unreachable at startup](/docs/troubleshooting#api-server).

## Verify the server is running

Open another terminal and ping the server to confirm it is reachable:

```bash
curl http://127.0.0.1:8000/ping
```

Expected response:

```json
{"data": "pong", "metadata": {"request_id": "...", "timestamp": "...", "message": "OK"}}
```

The `/ping` endpoint requires no authentication and is designed for health checks (load balancers, monitoring systems).

## Explore the API with interactive docs

When running locally, the server exposes interactive API documentation that lets you test endpoints without writing code. Open either of these in your browser:

- **Swagger UI** (recommended): `http://127.0.0.1:8000/docs`
- **ReDoc** (alternative): `http://127.0.0.1:8000/redocs`

Both show the full endpoint list, parameters, request/response shapes, and authentication requirements. You can click "Try it out" on any endpoint to test it directly.

### Example: invoke the graph

1. Open `http://127.0.0.1:8000/docs`
2. Find the `POST /v1/graph/invoke` endpoint and expand it
3. Click "Try it out"
4. In the request body, enter sample input:

```json
{
  "messages": [{"role": "user", "content": [{"type": "text", "text": "Hello"}]}]
}
```

Leave `config` out. The server starts a new thread and returns its id in `data.thread_id`. By default it refuses a `thread_id` that does not exist yet.

5. Click "Execute"

## Development options and flags

### Bind to a different host or port

By default, the server binds to `127.0.0.1:8000`. To accept connections from other machines (e.g., in Docker or on a network), bind to `0.0.0.0`:

```bash
10xgraph dev --no-open --host 0.0.0.0 --port 8000
```

To use a different port:

```bash
10xgraph dev --no-open --port 8001
```

### Logging verbosity

`--verbose` and `--quiet` change the CLI's own output. The server's log level comes from `LOG_LEVEL`, and `LOG_FORMAT=json` writes JSON lines; see [Observability](/docs/serve/observability#logs).

## Disable API documentation

The interactive docs (`/docs` and `/redocs`) expose your endpoint structure. If you want to hide them (often a production concern), set the env vars before starting:

```bash
export DOCS_PATH=""
export REDOCS_PATH=""
10xgraph dev --no-open --no-reload
```

When `MODE=production`, these paths default to empty unless explicitly set. In other modes, they are enabled by default.

`10xgraph dev` is a single-worker development server. Production runs Gunicorn with Uvicorn workers in the image that `10xgraph build` generates, or one Uvicorn process (`python -m tenxgraph_api.src.app.serve`) with `--k8s`; see [Deploy](/docs/serve/deploy#docker-and-kubernetes) and [Kubernetes](/docs/serve/deploy#kubernetes).

## Troubleshooting

### Port already in use

If `Address already in use` appears, either choose a different port or kill the process holding the current port:

```bash
# Use a different port
10xgraph dev --no-open --port 8001

# Or find and kill the process on port 8000
lsof -ti :8000 | xargs kill -9
```

### Graph import fails: "ModuleNotFoundError"

The server cannot import your graph module. Check:

1. Verify the import path in `10xgraph.json` is correct (format: `"module:attribute"`)
2. Verify the module is installed or on the Python path
3. Test manually: `python -c "from graph.react import app"`

If still failing, check that the project root is in `sys.path` and that all dependencies are installed.

### "Connection refused" or cannot reach the server

Confirm that:

1. The server is running (check the terminal where you started it)
2. The host and port are correct (default: `http://127.0.0.1:8000`)
3. In Docker or on a VM, networking is properly configured (ensure `--host 0.0.0.0` and the port is exposed)

Test with: `curl http://127.0.0.1:8000/ping`

If the server itself exits at boot with `Refusing to start: ... backend(s) unreachable`, a configured Postgres, store or cache store (Redis) is down or its URL is wrong. See [Backend unreachable at startup](/docs/troubleshooting#api-server).

<a id="create-a-project"></a>

## Create a project with 10xgraph init

`10xgraph init` scaffolds an agent project: a graph, `10xgraph.json`, and for the Full setup tests, evals and a production config.

### Prerequisites

Install the 10xgraph CLI package:

```bash
pip install 10xgraph-api
```

### Quickstart: interactive mode

Navigate to an empty directory and run:

```bash
10xgraph init
```

The command asks for the setup (Quick or Full), the agent name and the AI provider. Full also asks where state is stored, how the API is secured, whether to run a background worker, and which extras to add (evals, tests, WebSocket, AG-UI, OpenTelemetry).

To scaffold in a specific directory without entering it:

```bash
10xgraph init --path ./my-agent-project
```

### Non-interactive mode: CLI flags

For CI pipelines or scripted setup, provide all arguments upfront:

```bash
10xgraph init --yes --name MyWeatherBot --mode full --provider openai --storage postgres
```

Passing `--yes` or `--non-interactive` skips all prompts. Any value you omit takes its default (the Quick setup, and for Full the recommended setup). The auth, cache store, rate limit and token revocation flags are only valid with `--mode full`.

#### Flags reference

| Flag | Short | Values | Default | Notes |
|---|---|---|---|---|
| `--path` | `-p` | Directory path | `.` | Project root |
| `--name` | | String | Directory name of `--path`, or `MyAgent` for `.` | Agent name and display label |
| `--mode` | | `quick` \| `full` | Prompted, or `quick` with `--yes` / `--non-interactive` | Dev (`quick`) or team/deployment mode. `--template quick-start\|production` is an alias |
| `--provider` | | `google` \| `openai` \| `anthropic` | Prompted | AI provider for the starter agent |
| `--auth` | | `none` \| `jwt` \| `custom` | `jwt` | Requires `--mode full` |
| `--storage` | | `memory` \| `sqlite` \| `postgres` \| `postgres-memory` | `postgres` | Requires `--mode full`. Picks the checkpointer (and the store for `postgres-memory`) |
| `--cache-store` | | `memory` \| `redis` | Follows `--storage`: `memory` for `memory` and `sqlite`, `redis` for `postgres` and `postgres-memory`. `redis` when `--worker` is set | Requires `--mode full`. `memory` with a worker is refused |
| `--rate-limit` / `--no-rate-limit` | | Flag | On | Adds or leaves out `cache_store.rate_limit` |
| `--token-revocation` / `--no-token-revocation` | | Flag | On with auth | Adds or leaves out `cache_store.token_revocation`. Ignored with `--auth none` |
| `--websocket` / `--no-websocket` | | Flag | Off | Writes `websocket.enabled` |

Full also takes `--worker`, `--evals/--no-evals`, `--tests/--no-tests`, `--ag-ui/--no-ag-ui` and `--otel/--no-otel`. Every flag is in the [CLI commands reference](/docs/reference/api-cli/commands).

### What init generates

#### Quick setup

Minimal setup for rapid prototyping:

```
10xgraph.json
.env.example
.gitignore
AGENTS.md
requirements.txt
graph/
  __init__.py
  agent.py
```

- **10xgraph.json**: Server config with the agent path, env file, auth off, and AG-UI and WebSocket off.
- **graph/agent.py**: A starter ReAct agent built with `ReactAgent`, with a sample weather tool and an `app` variable for the server.
- **.env.example**: API key placeholders. Copy to `.env`, fill in your credentials.
- **requirements.txt**: `10xgraph[<provider extra>]` and `10xgraph-api`, the packages the agent needs. `10xgraph build` installs from it, and add extras such as `jwt` here when you turn a feature on.

Run with:

```bash
pip install -r requirements.txt
cp .env.example .env
# Add your provider API key to .env
10xgraph dev
```

#### Full setup

Complete project structure with auth, a cache store, tests, and evaluations:

```
.pre-commit-config.yaml
.env.example
.python-version
10xgraph.json
pyproject.toml
graph/
  __init__.py
  agent.py
  state.py
  tools/
    __init__.py
    weather_tool.py (example tool)
  validators/
    __init__.py
    lifecyle.py
    manager.py
    validators.py
auth/                       # only if --auth custom
  __init__.py
  agent_auth.py
worker/                     # only if --worker is not none
  __init__.py
  tasks.py
tests/                      # unless tests are turned off
  __init__.py
  conftest.py
  test_graph_nodes.py
  test_catalog_tools.py
  test_agent_eval.py
evals/                      # unless evals are turned off
  __init__.py
  weather_agents_eval.py
  user_simulator_eval.py
```

### How 10xgraph.json is generated

Init builds your config from your answers, not a static template. Examples:

**Quick (minimal):**

```json
{
  "agent": "graph.agent:app",
  "env": ".env",
  "auth": null,
  "thread_name_generator": null,
  "ag_ui": {"enabled": false},
  "websocket": {"enabled": false}
}
```

**Full (the default for `--mode full`, which means `--storage postgres`, so the cache store is `redis`; `--storage memory` or `--storage sqlite` write `memory`):**

```json
{
  "agent": "graph.agent:app",
  "env": ".env",
  "auth": {"method": "jwt"},
  "thread_name_generator": "first_message",
  "ag_ui": {"enabled": false, "allow_client_tools": false},
  "websocket": {"enabled": false},
  "remote_tools": [],
  "injectq": "graph.agent:container",
  "cache_store": {
    "type": "redis",
    "rate_limit": {
      "enabled": true,
      "requests": 100,
      "window": 60,
      "by": "user",
      "trusted_proxy_headers": false,
      "fail_open": false,
      "exclude_paths": ["/ping", "/docs", "/redocs", "/openapi.json"]
    },
    "token_revocation": true
  },
  "audit": {"enabled": true, "sinks": ["log"], "include_reads": true},
  "test": {"path": "tests", "coverage": true, "coverage_threshold": 70},
  "evaluation": {
    "directory": "evals",
    "output_dir": "eval_reports",
    "threshold": 0.75,
    "parallel": false,
    "max_concurrency": 4,
    "timestamp_files": true
  }
}
```

The Redis cache store has no `url`, so Redis comes from the `REDIS_URL` environment variable. A `worker` block is added when you choose a background worker, and `"store": "graph.agent:store"` when you choose Postgres memory storage. The `test` and `evaluation` blocks are left out when tests or evals are turned off.

**Full with `--auth none`:** the same file with `"auth": null` and no token revocation. Rate limiting is then counted `by` `ip`.

**Thread names.** Full writes `"thread_name_generator": "first_message"`. Quick leaves it `null`, which means none: threads are saved without a name. The other choices are `random`, or a `module:attr` path to your own `ThreadNameGenerator` subclass. See [Generate readable thread names](#generate-readable-thread-names).

See [What is on by default](#what-is-on-by-default).

### Overwrite and force flags

**To regenerate a project's files:**

```bash
10xgraph init --force
```

This re-runs init in your current directory and overwrites all template files (graph code, tests, validators, auth stub) and `10xgraph.json`. **Use with care.** Without `--force`, init asks before overwriting at a terminal (default No) and stops without a terminal.

### After init: next steps

#### 1. Set up your environment

```bash
cp .env.example .env
# Edit .env and add your provider API key(s)
# If using JWT auth, add JWT_SECRET_KEY (32+ characters) and JWT_ALGORITHM
# If using Redis rate limiting, add REDIS_URL
```

#### 2. Install coding-assistant skills (optional but recommended)

```bash
10xgraph skills
```

Installs the bundled 10xGraph skills for Codex, Claude Code or GitHub Copilot (pick one with `--agent` or use `--all`), so your coding assistant knows the framework.

#### 3. (Full only) Set up Git hooks

```bash
pre-commit install
```

Lints your code automatically on each commit.

#### 4. Start the server

```bash
10xgraph dev
```

Starts the API on `localhost:8000` and opens the web playground.

### Troubleshooting

**"ModuleNotFoundError: No module named 'graph'"** after init

The graph module didn't load when the server started. Check:

- Is `graph/agent.py` present and syntactically valid?
- Does `graph/agent.py` define an `app` variable that is a compiled `StateGraph`?
- Are all imports in `graph/agent.py` installed? (e.g., `pip install "10xgraph[google-genai]"`)
- Run `python -c "from graph.agent import app; print(app)"` to get a detailed error.

**"Invalid mode" or "Invalid auth mode"**

You passed an unrecognized value to `--mode`, `--auth`, or `--cache-store`. Valid values:

- `--mode`: `quick`, `full` (the alias `--template` takes `quick-start`, `production`)
- `--auth`: `none`, `jwt`, `custom`
- `--cache-store`: `memory`, `redis`

Auth, cache store, rate-limit and token-revocation flags only work with `--mode full`.

**Agent name contains special characters**

Init slugifies your agent name (e.g. `My Agent 2024` becomes `my-agent-2024`). Use alphanumerics, hyphens, and spaces; other characters may be stripped or cause module import errors.

### Related pages

- [Configure](#configure): Full reference for every 10xgraph.json key and environment variable.
- [Run the server](/docs/serve/run): Starting the API server in development and production.
- [Authentication](/docs/serve/security/auth): Authentication and authorization setup.

<a id="configure"></a>

## Configure 10xgraph.json

The `10xgraph.json` file tells the API server which graph to load, how to persist state, who can access it, and how to manage resources. This section covers the keys you need to configure for a working deployment. For a complete list of every key, type and default, see the [configuration reference](/docs/reference/api-cli/configuration).

### Minimal configuration

Only the `agent` key is required. It is a `module:attribute` path that resolves to a compiled graph:

```json
{
  "agent": "graph.react:app",
  "env": ".env"
}
```

The module is imported when the server starts. The `app` variable must be the result of calling `state_graph.compile()`. If the import fails, the server refuses to start with a clear error. Test your module path by hand before deploying:

```bash
python -c "from graph.react import app; print(type(app))"
```

The `env` key names a dotenv file that the server loads before importing your graph module. Use it for local development secrets (API keys, database URLs). Never commit `.env` files to version control. In production, pass variables through your container or orchestration platform instead, so sensitive values never touch the filesystem.

### Enable thread persistence with a checkpointer

The API server persists conversation history in a checkpointer that you wire into your graph at compile time. Pass it to `compile()` in your graph module:

```python
# graph/dependencies.py
from tenxgraph.storage.checkpointer import PgCheckpointer

my_checkpointer = PgCheckpointer(
    postgres_dsn="postgresql://user:password@localhost/10xgraph",
    redis_url="redis://localhost:6379/0",
)
```

```python
# graph/react.py
from graph.dependencies import my_checkpointer

app = state_graph.compile(checkpointer=my_checkpointer)
```

The server uses the compiled graph's checkpointer. A `checkpointer` key in `10xgraph.json` was removed and is refused at startup, so delete it if it is present.

Without an explicit checkpointer, `compile()` falls back to `InMemoryCheckpointer`, which keeps threads in memory while the process runs. This is fine for local development and testing, but in production it means:

- Conversations are lost when the process restarts.
- Each replica maintains its own separate history; the same user hitting a different pod sees a different thread history.

For production, use `PgCheckpointer` (Postgres + Redis). It requires `pip install "10xgraph[pg_checkpoint]"` and maintains thread history durably in Postgres while using Redis as a fast cache layer. See [Set up checkpointing](/docs/serve/data/checkpointing#set-up) for the full setup, including SQLite for single-machine deployments.

### Set up the memory store

The `store` key points at a `BaseStore` instance (not a class). Without it, the `/v1/store/*` endpoints report that no store is configured. The store powers long-term memory for your agents:

```python
# graph/dependencies.py
from tenxgraph.storage.store import QdrantStore
from tenxgraph.storage.store.embedding import OpenAIEmbedding

# needs: pip install "10xgraph[qdrant,openai]"
my_store = QdrantStore(embedding=OpenAIEmbedding(), path="./qdrant_data")
```

```json
{
  "agent": "graph.react:app",
  "store": "graph.dependencies:my_store"
}
```

The loader validates that the attribute is a `BaseStore` instance and fails at startup with a clear error if not. For tests, use `tenxgraph.qa.testing.InMemoryStore`, which satisfies the same interface.

Reference: [BaseStore](/docs/reference/python/memory-stores) · Source: [base_store.py](https://github.com/10xGraph/10xGraph/blob/main/tenxgraph/storage/store/base_store.py)

### Wire up dependency injection

The `injectq` key points at an InjectQ container. Use it to inject services at startup that your nodes and tools need, such as a database session factory, an HTTP client, or configuration objects:

```python
# graph/dependencies.py
import os

from injectq import InjectQ

class MyDatabase:
    def __init__(self, dsn: str) -> None:
        self.dsn = dsn

container = InjectQ()
container.bind_instance(MyDatabase, MyDatabase(dsn=os.environ["DATABASE_URL"]))
```

```json
{
  "agent": "graph.react:app",
  "injectq": "graph.dependencies:container"
}
```

The server loads your container at startup and uses it as its own. Build the graph with the same container, `StateGraph(container=container)`, or leave both `injectq` and `container=` unset to use the global container: the server refuses to start when the graph's container is a different one. Your services land in the same container as the server's internal bindings.

### Generate readable thread names

`thread_name_generator` takes `none` (the default, also when the key is unset or `null`; threads stay unnamed but are saved), `random` (a random name), `first_message` (the user's first message, whitespace collapsed, cut to at most 60 characters on a word boundary) or a `module:attr` path to your own generator. The server saves every generated name after the run. To write your own, subclass `ThreadNameGenerator`. It gets the user's messages first, then the replies:

```python
# graph/thread_name_generator.py
from tenxgraph_api.src.app.utils.thread_name_generator import ThreadNameGenerator

class MyThreadNameGenerator(ThreadNameGenerator):
    async def generate_name(self, messages: list[str]) -> str:
        # Generate a name based on the first message, an LLM call, or your own logic.
        return "thoughtful-conversation"
```

```json
{
  "agent": "graph.react:app",
  "thread_name_generator": "graph.thread_name_generator:MyThreadNameGenerator"
}
```

To pick a built-in choice, set `"thread_name_generator": "first_message"`.

Thread names appear in the `/v1/threads` response.

### Enable authentication and authorization

These features have their own guides and require coordination:

| Feature | Guide | What it controls |
|---|---|---|
| `auth` | [Authentication](/docs/serve/security/auth) | Who can call the server (JWT, custom), what each role may do, and how far each role sees (`own`, `tenant`, `all`) |
| `cache_store.rate_limit` | [Rate limiting](/docs/serve/security/protect-the-server#rate-limiting) | How many requests per window |
| `cache_store.token_revocation` | [Authentication](/docs/serve/security/auth) | Refuse tokens you revoked |

A minimally secured production config looks like this:

```json
{
  "agent": "graph.react:app",
  "auth": "jwt",
  "cache_store": {
    "type": "redis",
    "rate_limit": {
      "enabled": true,
      "requests": 100,
      "window": 60,
      "by": "user"
    },
    "token_revocation": true
  }
}
```

- `"auth": "jwt"` needs `JWT_SECRET_KEY` (32+ bytes for HS*; shorter keys stop boot in production). `JWT_ALGORITHM` defaults to `HS256`.
- With auth on, threads, memories and files are private to their owner (reach `own`). See [Authentication](/docs/serve/security/auth).
- `"cache_store": {"type": "redis"}` gives the API a Redis cache store, which shares the rate limit (and the run locks, caps and revocations) across all replicas. Without it the counters live in each process, so three replicas allow three times the configured limit, which is unsuitable for production.

### Choose the cache store (rate limits, run locks, token revocation)

The API keeps everything it shares between workers in one **cache store**: the per-thread run lock, run and WebSocket caps, idempotency state, token revocation and rate-limit counters. One `cache_store` object picks it and also holds the two settings the store backs, `rate_limit` and `token_revocation`:

| Key | Meaning |
|---|---|
| `type` | `memory` (default, also when `cache_store` or `type` is absent), `redis` or `custom`. |
| `url` | Type `redis` only, optional. Empty uses the `REDIS_URL` environment variable. A value you set wins, as a literal or `$VAR` / `${VAR}`; an unset variable stops startup. |
| `path` | Type `custom` only, required. A `module:attr` path to your `BaseCacheStore` (an instance or a zero-argument factory). See [Bring your own backend](/docs/serve/data/your-database). |
| `rate_limit` | The rate limit object. See [Rate limiting](/docs/serve/security/protect-the-server#rate-limiting). |
| `token_revocation` | `true`, `false` or an object. See [Authentication](/docs/serve/security/auth). |

Reference: [BaseCacheStore](/docs/reference/api-cli/configuration#cache-store) · Source: [base.py](https://github.com/10xGraph/10xgraph-api/blob/main/tenxgraph_api/src/app/core/cache_store/base.py)

```json
{
  "agent": "graph.react:app",
  "cache_store": {
    "type": "redis",
    "url": "${CACHE_REDIS_URL}"
  }
}
```

Leave out `url` to read `REDIS_URL`. `REDIS_URL` alone never selects Redis: a setup with no `cache_store` uses the in-memory store even when the variable is set. Top-level `redis`, `rate_limit` and `token_revocation` keys do not exist; a config that has one stops at load with an error that says where the setting goes.

The server logs one INFO line at boot that names the store and the config key it came from. Valkey, Dragonfly and KeyDB work through the Redis URL. With an in-memory store, each replica keeps its own locks, caps, rate-limit counters and token revocations, so use a shared store once you run more than one worker.

### What is on by default

This table shows what each setting does when its key is absent from `10xgraph.json`, and what `10xgraph init` writes for each setup.

| Setting | Key absent | Quick setup | Full setup |
|---|---|---|---|
| Auth | Off: every request is accepted | `null` (off) | `jwt` |
| Roles and reach | Default permission set (all but `admin:*`), reach `own`, when auth is on. Nothing when auth is off | not written | not written (default set, reach `own`) |
| Cache store | In-memory, per process | not written (in-memory) | `memory` with Memory or SQLite storage, `redis` (URL from `REDIS_URL`) with Postgres storage or a worker |
| Rate limiting | Off | off | on: 100 requests per 60 seconds, by user (by IP with auth none), `fail_open` false |
| Token revocation | Off | off | on |
| ID generator | The graph's own generator | not written | not written |
| Thread naming | `none`: threads are saved without a name | not written (none) | `first_message` |
| WebSocket | Routes `/v1/graph/ws` and `/v1/graph/live` mounted; a warning if no WebSocket library is installed | `enabled: false` | `enabled: false` unless you pass `--websocket` |
| AG-UI | Off | `enabled: false` | `enabled: false` |
| Startup checks | On: checkpointer and store are fatal if unreachable; the cache store is fatal only with token revocation on (and auth set) or a rate limit with `fail_open` false, otherwise one warning | same | same |

Set `STARTUP_CHECKS=false` to skip the startup check. `10xgraph config` edits every row. See the [production checklist](/docs/serve/deploy/production-checklist#startup-check) for the startup check and `/health/ready`.

### Set test and evaluation defaults

The optional `test` and `evaluation` blocks supply defaults for the `10xgraph test` and `10xgraph eval` commands. CLI flags always override these defaults:

```json
{
  "agent": "graph.react:app",
  "test": {
    "path": "tests",
    "coverage": true,
    "coverage_threshold": 80
  },
  "evaluation": {
    "directory": "evals",
    "output_dir": "eval_reports",
    "threshold": 0.9
  }
}
```

With this configuration, `10xgraph test` runs tests from `tests/` with coverage reporting. Pass a different path to override:

```bash
10xgraph test tests/unit/            # uses tests/unit/ instead
10xgraph test --coverage             # enables coverage (default is on here)
10xgraph eval --output ci_reports/   # overrides output_dir
10xgraph eval --threshold 0.95       # overrides threshold
```

Test criteria come from your test files. Evaluation criteria come from a `confeval.py` file in your evals directory. See [Run evals](/docs/testing/run-evals) for details.

### Enable AG-UI for client-side agents

The `ag_ui` key exposes an AG-UI endpoint so frameworks like CopilotKit can run your agent in a browser or desktop context:

```json
{
  "agent": "graph.react:app",
  "ag_ui": {
    "enabled": true,
    "allow_client_tools": true
  }
}
```

This needs `pip install "10xgraph-api[ag-ui]"`. See [Serve over AG-UI](/docs/serve/call-your-agent#ag-ui) for `allow_client_tools` and the rest.

### Control WebSocket connections

The `websocket` key manages connection limits for `/v1/graph/ws` (streaming) and `/v1/graph/live` (realtime):

```json
{
  "agent": "graph.react:app",
  "websocket": {
    "max_connections": 1000,
    "max_connections_per_user": 10,
    "realtime_models": ["gemini-3.8-live"],
    "realtime_client_overrides": ["voice", "modalities", "vad"]
  }
}
```

- `max_connections` caps the concurrent WebSocket connections (default 1000).
- `max_connections_per_user` prevents a single authenticated user from hogging all slots (default 10). Set to `0` or `null` for unlimited.
- `realtime_models` lists the models a `/v1/graph/live` client may request (empty by default, meaning clients cannot choose).
- `realtime_client_overrides` lists the session options a `/v1/graph/live` client may set in its init frame: any of `voice`, `modalities`, `vad` and `system_prompt`. The default is `["voice", "modalities", "vad"]`. `system_prompt` replaces the agent's instructions, so list it only when every caller is trusted to rewrite them.
- `enabled` set to `false` leaves `/v1/graph/ws` and `/v1/graph/live` out of the app.

When a shared cache store is configured (`cache_store` of type `redis` or `custom`), the connection caps are shared by all workers and replicas. Without one, each process counts its own connections, so the real cap is the limit times the number of workers. If a worker dies, its slots expire on their own. If the cache store is unreachable, each process counts its own connections until it is back.

### Limit concurrent runs per user

`runs.max_concurrent_per_user` caps the graph runs (invoke, stream, AG-UI) one verified user can have in flight (default 10). Over the cap, the request gets `429`. Set it to `0` or `null` for no cap. Requests with no verified user (auth off) are not capped. Like the WebSocket caps, the count is shared across workers and replicas through the cache store when a shared one is configured, and per process otherwise.

```json
{
  "agent": "graph.react:app",
  "runs": { "max_concurrent_per_user": 10 }
}
```

### Control who can read the graph structure

`GET /v1/graph`, `GET /v1/graph/tools` and `GET /v1/graph:StateSchema` expose node names, tool schemas and the state schema. They need the `graph:read` permission. The default permission set includes it. To hide the graph structure from a role, leave `graph:read` out of that role's `permissions` in `auth.roles`; a refusal is `403`. With auth off there is no identity, so these routes stay open.

The old `graph_introspection` key refuses to boot.

### Keys the server owns in request config

A client can send a `config` object with a run, and your nodes and tools can read its keys. The server drops the keys it owns, such as `user`, `credential` and `remote_tools`, and identity comes from the verified token, never from config. Which other keys a client may send in `config` and in state is set by `runs.config_keys` and `runs.state_keys`; see [runs](/docs/reference/api-cli/configuration#runs).

### Configure per environment

Use separate config files and select one at startup:

```
config/
  dev.json
  staging.json
  prod.json
```

```bash
# Development: auto-reload, all features open
10xgraph dev --no-open --config config/dev.json

# Production-like local run: no reload, production checks on
# (for real deployments use `10xgraph build`, see the deploy guide)
MODE=production 10xgraph dev --no-open --config config/prod.json --no-reload
```

A typical dev config:

```json
{
  "agent": "graph.agent:app",
  "env": ".env"
}
```

A typical prod config:

```json
{
  "agent": "graph.agent:app",
  "env": ".env",
  "auth": "jwt",
  "store": "graph.dependencies:store",
  "cache_store": {
    "type": "redis",
    "rate_limit": {
      "enabled": true,
      "requests": 100,
      "window": 60,
      "by": "user",
      "trusted_proxy_headers": true,
      "trusted_proxy_hops": 1,
      "fail_open": true
    },
    "token_revocation": true
  }
}
```

Before you deploy, go through the [production checklist](/docs/serve/deploy/production-checklist).

### Common configuration issues

| Symptom | Solution |
|---|---|
| `ModuleNotFoundError` or import fails | The module path is spelled correctly and exists in your project. Test with `python -c "from module import attr"`. |
| `AttributeError: module has no attribute` | `graph.react:app` expects an `app` variable in the `graph/react.py` file. Check the name and that it is a compiled graph. |
| Checkpointer connection fails | The Postgres DSN is correct and the database is reachable. Test: `psql <dsn>`. The Redis URL is reachable: `redis-cli -u <url> ping`. |
| 500 `JWT_SETTINGS_NOT_CONFIGURED` on requests | `JWT_SECRET_KEY` is not set. Export it, or set `"env": ".env"` and add it there. |
| Rate limiting not working on multi-replica setup | Set `"cache_store": {"type": "redis"}` (with `REDIS_URL` set, or a `url`) so the cache store is shared. Ensure all replicas point to the same Redis instance. |
| Threads visible to users who did not create them | Check that `auth` is on and that no role has reach `tenant` or `all` for them. `GET /v1/me` shows the resolved reach. Check that all replicas use the same config. |
| Refuses to boot naming `authorization` | The key is removed. See [Upgrade to 1.0](/docs/project/upgrade-to-1.0). |

For a complete list of configuration keys, defaults, and types, see the [configuration reference](/docs/reference/api-cli/configuration).

<a id="cli"></a>

## CLI commands

The `10xgraph` command (package `10xgraph-api`) scaffolds, runs, tests, evaluates and packages a 10xGraph project.

### Install the CLI

```bash
pip install 10xgraph-api
```

Verify the installation:

```bash
10xgraph --help
```

The CLI requires Python 3.12+. It depends on the core framework (`10xgraph`), which is installed automatically.

### What each command does

| Command | Purpose |
| --- | --- |
| [`10xgraph init`](#create-a-project) | Scaffold a new agent project interactively |
| [`10xgraph dev`](#development-start-the-server) | Start the development server with reload and open the [playground](#playground) (`--no-open` to skip) |
| [`10xgraph build`](/docs/serve/deploy#docker-and-kubernetes) | Generate Docker files, with worker and scheduler services for background jobs |
| [`10xgraph worker`](/docs/serve/jobs#worker) | Run background tasks |
| [`10xgraph scheduler`](/docs/serve/jobs#worker) | Send scheduled tasks |
| [`10xgraph skills`](/docs/get-started/coding-assistants) | Install coding-agent skills (Claude, Codex, GitHub) |
| [`10xgraph test`](/docs/testing/unit-tests#run-tests) | Run the project test suite (pytest wrapper) |
| [`10xgraph eval`](/docs/testing/run-evals) | Run agent evaluations and generate reports |
| `10xgraph audit` | Verify environment and project compatibility |
| `10xgraph config` | Edit `10xgraph.json` in a browser UI |
| `10xgraph demo` | Preview CLI animations |
| `10xgraph version` | Show CLI and core framework versions |

Each command accepts `--help` to show its full options. Detailed flags and parameters are documented in the [CLI commands reference](/docs/reference/api-cli/commands).

### Development workflow

#### Create a new project

Start with `10xgraph init` to scaffold your agent project. It asks for the setup (Quick or Full), the agent name and the AI provider; Full also asks for storage, auth, a background worker and extras. See [Initialize a project](#create-a-project).

If any file init would write already exists, it asks before overwriting (default No) and writes nothing on No. Without a terminal (`--yes`, `--non-interactive`, CI) it stops before writing and lists the files; pass `--force` to overwrite them. `--dry-run` marks the files that already exist.

```bash
10xgraph init
```

The scaffold generates a `10xgraph.json` configuration file, graph code, and optional evals and tests. Every question has a matching flag, and flags such as `--auth`, `--cache-store`, `--rate-limit` and `--token-revocation` override parts of the Full setup, so the same scaffold can be reproduced in CI or by coding agents without interaction:

```bash
10xgraph init --name MyAgent --mode full --provider google --auth jwt --storage postgres --yes --non-interactive
```

`--mode quick|full` picks the setup. `--template quick-start|production` still works as an alias of `--mode`.

#### Run locally during development

`10xgraph dev` is the usual choice while building your agent. It starts the server on `127.0.0.1:8000`, enables auto-reload on file changes, and opens the hosted playground in your browser once the API responds.

```bash
10xgraph dev
```

Change any of these with flags:

```bash
10xgraph dev --no-open --port 9000 --no-reload
```

`10xgraph dev` is the only server command. It reloads on file changes by default and opens the playground unless you pass `--no-open`. Production runs Gunicorn in the image that `10xgraph build` generates (one Uvicorn process with `--k8s`).

#### Test and evaluate

After building a graph, run your test suite with `10xgraph test`. It wraps pytest and reads optional defaults from `10xgraph.json`:

```bash
10xgraph test                          # Run all tests
10xgraph test --coverage               # Report code coverage
10xgraph test -k "test_routing"        # Run tests matching a pattern
```

Evaluate your agent's behavior with `10xgraph eval`. The command discovers eval files, runs all cases, and writes JSON and HTML reports to `eval_reports/`, then opens the HTML report in your browser:

```bash
10xgraph eval                          # Run all evals
10xgraph eval --parallel               # Run cases concurrently
10xgraph eval --threshold 0.9         # Fail if pass rate below 90%
```

Pass `--no-open` to skip the browser (it is also skipped with `--no-report`, `-q`, `--format json`, `--non-interactive`, when `CI` is set, or when stdout is not a terminal). The playground can still open the JSON report: Evals > Open report file.

See [Run tests](/docs/testing/unit-tests#run-tests) and [Run evaluations](/docs/testing/run-evals) for detailed guides.

### Deployment and operations

#### Containerize for production

`10xgraph build` generates a Dockerfile that runs your agent on Gunicorn with Uvicorn workers (`WEB_CONCURRENCY` sets the worker count). Optionally generate docker-compose.yml for local multi-service deployments or k8s.yaml for Kubernetes:

```bash
10xgraph build                         # Generate Dockerfile
10xgraph build --docker-compose        # Also generate docker-compose.yml
10xgraph build --k8s                   # Also generate k8s.yaml (Deployment + Service)
10xgraph build --worker --scheduler    # Also run the background worker and scheduler
10xgraph build --python-version 3.12   # Specify Python version (default: 3.13)
```

See [Deployment guide](/docs/serve/deploy#docker-and-kubernetes) for more.

#### Configure the server

`10xgraph config` opens a browser-based editor for `10xgraph.json`. It validates every field using the same parser the server uses, preserves unknown keys, and keeps secrets in your `.env` file:

```bash
10xgraph config                        # Edit ./10xgraph.json (created on first save)
10xgraph config --port 8765 --no-open  # Use a custom port, don't open browser
```

See the [command reference](/docs/reference/api-cli/commands#config).

The editor is loopback-only for security. See [Configure the server](#configure) for the full configuration schema.

#### Verify the environment

Before deploying, use `10xgraph audit` to run a read-only check: the Python interpreter, installed packages, evaluation API compatibility, `10xgraph.json` syntax and agent key, remote-tool definitions, and whether port 8000 is free. The check exits with code 1 on failure (helping with CI gates) and 0 on warnings only:

```bash
10xgraph audit                         # Run all checks
10xgraph audit --config production.json
10xgraph --format json audit           # Machine-readable output for CI
```

### Additional commands

#### Install coding-agent skills

`10xgraph skills` installs bundled skills for Codex, Claude Code, and GitHub. Install skills interactively or by agent name:

```bash
10xgraph skills                        # Interactive menu
10xgraph skills --agent claude         # Install Claude skill
10xgraph skills --all                  # Install for all agents
10xgraph skills --validate ./skills    # Check skills against the spec
```

See [Integrate with coding assistants](/docs/get-started/coding-assistants).

#### Show version information

`10xgraph version` prints the CLI and core framework versions. Both are resolved from installed package metadata (not from files):

```bash
10xgraph version
```

Output example:

```
10xgraph-api
  Version: 1.0.0
10xgraph (core)
  Version: 1.0.0
```

#### Preview animations

`10xgraph demo` previews CLI animations without changing your project:

```bash
10xgraph demo --style eval
```

Styles: `typing`, `network`, `init`, `build`, `eval`, or `all` (default).

### Global options

Root flags apply to every command and go before the command name:

```bash
10xgraph --format json audit           # Output as JSON
10xgraph --no-color dev                # Disable color
10xgraph --cwd ../other-agent eval     # Run in a different directory
10xgraph --yes init --non-interactive   # Accept defaults, fail instead of prompting
```

Every global flag, with defaults, is listed in [Global options](/docs/reference/api-cli/commands#global-options).

Flags specific to a command (like `--coverage` for `test`) are documented in that command's help:

```bash
10xgraph eval --help
```

<a id="playground"></a>

## Use the playground

`10xgraph dev` starts your API server and opens the playground in your browser, so you can chat with your agent and inspect its threads and runs without building a frontend. Pass `--no-open` to start the server without opening the browser. The playground connects to your local API over the network, so you can see messages, trace execution, inspect state, and debug tools in real time without writing any client code.

### Prerequisites

- A `10xgraph.json` file in your project with a valid `agent` field pointing to your compiled graph
- A compiled graph module ready to run (see [Build a graph](/docs/build/graphs#build-a-graph))
- A local API server not already running on your chosen port (default 8000)

### Start the playground

From the directory containing your `10xgraph.json`, run:

```bash
10xgraph dev --host 127.0.0.1 --port 8000
```

The command validates `10xgraph.json`, starts the API server with auto-reload on, and opens the hosted playground in your browser once the API responds. The terminal shows a progress timeline and then a line like:

```
Playground opened: https://play.10xgraph.com?backendUrl=http%3A%2F%2F127.0.0.1%3A8000
```

If the browser tab does not open automatically, copy the playground URL from the terminal output and paste it into your browser's address bar. You can also open [play.10xgraph.com](https://play.10xgraph.com) directly and enter your server URL on the Connect page.

### Allow the playground to reach your local server

The playground is a public HTTPS page and your server runs on your own machine. Chrome's Local Network Access feature therefore asks you for permission the first time the page calls `localhost`, and the playground makes one early request to your server so the prompt appears on the Connect page. Click Allow.

Chrome keeps two separate permissions: one for your own machine (loopback addresses such as `localhost` and `127.0.0.1`, the Permissions API name `loopback-network`) and one for the local network (`local-network`). Both appear in the site settings. For `10xgraph dev` on `127.0.0.1`, the loopback one must be Allowed.

If you dismissed or denied the prompt, the Connect page shows **Your browser blocked the local server**. To fix it:

1. Click the site settings icon left of the address bar.
2. Find the local network or loopback access entry and set it to Allow. Chrome may label it differently by version.
3. Reload the page and click Try again.
4. Check that `10xgraph dev` is still running (`curl http://127.0.0.1:8000/ping`).

The server must also allow the playground origin: the API answers the browser's private-network preflight only for origins in `ORIGINS` (see [CORS](/docs/serve/security/protect-the-server#cors-and-security-headers)). A server reached over a public HTTPS URL does not need any of this.

### Verify the playground works

Once your browser opens the playground, you should land on the **Connect** page. The playground has already received your local API URL from the `backendUrl` query parameter, so the connection is usually pre-filled.

Confirm that the playground is connected by checking the status on the Connect page:

1. The **backend URL** field should show your local API address (e.g., `http://127.0.0.1:8000`)
2. Pick the auth mode that matches your server's `10xgraph.json`:
   - **None** for local dev with auth disabled (the default)
   - **Bearer token / JWT** for `"auth": "jwt"` or a token-reading `BaseAuth`
   - **Basic** for custom `BaseAuth` that decodes `Authorization: Basic`
   - **Custom header** for custom auth reading a custom header (like `X-API-Key`)
3. Click Connect (or the button to confirm if it auto-filled)
4. Wait for the capability chips to appear: `stream`, `ws`, `live`, `store`, `checkpointer`, `mcp`. These show what your graph supports.

Once connected, navigate to the **Chat** page (`/chat`), send a test message, and watch your agent's reply appear in real time. If your graph is working correctly in the terminal, it should work in the playground.

### The playground pages

The playground is organized into pages in a left navigation rail:

| Group | Page | Route | What it does |
|---|---|---|---|
| - | Connect | `/` | Add and test backend connections (required before using other pages) |
| Interact | Chat | `/chat` | Send messages and receive replies; choose between streaming, invoke, or WebSocket transport |
| Interact | Live | `/live` | Voice-to-voice sessions for realtime agents (Gemini live, Claude realtime, etc.) |
| Inspect | Thread Inspector | `/threads` | Browse saved threads, messages, and checkpointed state |
| Inspect | Run trace | `/trace` | Trace spans, event timelines, and token cost for a run |
| Inspect | Evals | `/evals` | View evaluation runs and drill into individual cases |
| Inspect | Memory Inspector | `/memory` | Search and browse the memory store |
| Build | Graph | `/graph` | Render the compiled graph as a node-and-edge canvas with live node highlighting during runs |
| Build | Tools & MCP | `/tools` | List all tools the graph exposes, with sources and client-side tool authoring |
| Build | Files | `/files` | File upload (marked "Soon"; use the API or TypeScript client instead) |
| - | Settings | `/settings` | Saved connections and appearance preferences |

#### Chat: turn-based testing

Send a message and watch the reply arrive. Use the transport selector to choose:

| Mode | Endpoint | When to use |
|---|---|---|
| `stream` (default) | `POST /v1/graph/stream` | See partial responses as they arrive; faster perceived feedback |
| `invoke` | `POST /v1/graph/invoke` | See the complete final response all at once |
| `ws` | `WS /v1/graph/ws` | Test the WebSocket transport |

Open the **Inspector** toggle in the connection bar to see the exact request (as a cURL command you can copy to a terminal), run details, and options like `initial_state` and `thread_id` for the next message.

Chat is turn-based, so it blocks realtime agents: if you connect a live graph, Chat shows a notice to use the Live page instead. Tool calls and their results appear inline in the message list.

#### Live: voice sessions for realtime agents

A voice-to-voice session over `WS /v1/graph/live`, for agents rooted at a realtime model (Gemini live, Claude realtime, etc.). Press Start, then tap the mic to speak and tap again to stop your turn. The agent's reply plays back and both sides stream in as text.

Live requires two conditions to work:

1. An active connection (connect first from the Connect page)
2. A graph that reports `is_realtime: true` (from `GET /v1/graph`)

If either is missing, the page explains why rather than opening a socket the server would immediately close. For the same connection, Chat and Live are exclusive: connect a live agent and Chat shows a notice to use Live instead.

Build a realtime agent with [Use realtime audio](/docs/build/media#realtime-audio).

#### Inspect: thread, observability, evals, and memory

**Thread Inspector** lists all saved threads (if your graph has a checkpointer). Select one to see its messages, state, and checkpoint data in three tabs: Messages, State & checkpoint, and Raw JSON. Threads can be deleted from here.

**Run trace** shows a span timeline (root → node → llm | tool), an event list, and token cost. Click any span or event to see details. It reads the active thread, so send a message in Chat first; with no runs recorded, it shows a placeholder.

> **Run trace is a development tool.** It exists for the playground. It is turned off in production mode: nothing is recorded, and the endpoint returns `enabled: false`.
>
> The data comes from a small in-memory store that the server creates only when `MODE` is not `production`, and a restart clears it. For production tracing, use OTEL, LangSmith or Logfire through [publishers](/docs/serve/observability/events#publishers). See [Observability](/docs/serve/observability#logs) for the endpoint.

**Evals** opens a report file written by `10xgraph eval` (file picker or drag and drop) and shows per-case drilldown. Viewing is local and needs no server. It can also download a Markdown report.

**Memory Inspector** searches and browses the memory store (if configured on the server). Narrow results by memory type (episodic, semantic, procedural, entity, relationship, declarative, custom), pick a retrieval strategy and similarity metric, and open any memory record to see its full content.

#### Build: graph, tools, and files

**Graph** renders the compiled graph from `GET /v1/graph` as a node-and-edge canvas. Select a node to see its details. An info pane shows graph-level facts (node count, edge count, checkpointer type, interrupt points, state type). While Chat is streaming a run, the currently executing node is highlighted, which makes routing and state machine bugs obvious.

**Tools & MCP** lists every tool the graph exposes, grouped by source: Python functions, MCP tools, or client-registered remote tools. You can also author a client-side tool here and register it against the backend to test the remote-tool loop without building a full app.

**Files** is a placeholder in the playground rail; file upload is not wired in the playground UI. Upload files over the API endpoint `POST /v1/files/upload` or with the TypeScript client (see [Files and multimodal](/docs/client/media)).

### Stopping the playground

Press `Ctrl+C` in the terminal where `10xgraph dev` is running to stop both the API server and the playground. The browser tab remains open but shows "Connection failed" since the API is no longer available.

### Sharing your agent with others

If you want others to test your agent in the playground:

1. Deploy your API to a public HTTPS endpoint (e.g., on a cloud provider)
2. Share the playground URL with the `backendUrl` query parameter:
   ```
   https://play.10xgraph.com?backendUrl=https://your-api.example.com
   ```
3. Others can open this URL and test your agent in their browsers

The agent runs on your server, so make sure authentication is properly configured in your `10xgraph.json` `auth` field. See [Authentication](/docs/serve/security/auth) for setup details.

### Troubleshooting

If the playground does not connect or load correctly, see [Playground Troubleshooting](/docs/troubleshooting#playground) for diagnosis steps. That page covers connection errors, browser security issues, feature availability gates, and verification checklists.

### Next steps

- **Test with tools**: Add tools to your graph and invoke them from the Chat page to confirm they work correctly
- **Check persistence**: Enable a checkpointer (`compile(checkpointer=...)`) and verify threads persist across server restarts in Thread Inspector
- **Trace execution**: Send a message, then open the Run trace page to see the span timeline and token usage
- **Deploy**: Use `10xgraph build --docker-compose` to generate a Dockerfile and deploy to production

### Related pages

- [Run the API server](/docs/serve/run)
- [Configure the server](#configure)
- [Playground troubleshooting](/docs/troubleshooting#playground)
- [Create a client](/docs/client#create-the-client)

<a id="example"></a>

## Example: serve an agent as a REST and SSE API

You do not write server code to put a 10xGraph agent behind HTTP. You compile the graph, point `10xgraph.json` at it, and the `10xgraph-api` package serves REST and streaming endpoints. This example serves a small travel assistant on Anthropic `claude-sonnet-5-5` and calls it with curl and with the TypeScript client.

### What you will build

A small travel assistant on Anthropic `claude-sonnet-5-5`, compiled into a graph, and served by the `10xgraph-api` package. You get REST and streaming endpoints, a Dockerfile and a TypeScript client call, without writing server code.

The project is two files: `graph/agent.py` builds the graph, and `10xgraph.json` tells the server where to find it. `client.ts` is the optional TypeScript caller.

### Key concepts

- `ReactAgent(...).compile(checkpointer=...)`: builds the agent graph. The compiled graph must be a module-level variable.
- `10xgraph.json`: the server config. `"agent": "graph.agent:app"` points at that variable.
- `/v1/graph/invoke`: runs the graph and returns the final messages.
- `/v1/graph/stream`: runs the graph and streams chunks as newline-delimited JSON.
- `thread_id` in `config`: keeps a conversation across requests, through the checkpointer.
- `10xgraph-client`: the npm package that wraps these endpoints.

### Run it

Run everything from the example folder, because the `graph.agent` import path is relative to it.

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph/agentflow
pip install "10xgraph[anthropic]" 10xgraph-api python-dotenv
export ANTHROPIC_API_KEY=...        # or put it in a .env file next to 10xgraph.json
npm install 10xgraph-client         # only for the TypeScript example

cd examples/serving
python graph/agent.py               # optional: check the graph without the server
10xgraph dev --no-open              # API only, on http://127.0.0.1:8000
10xgraph dev                        # API plus the hosted playground in your browser
10xgraph build --docker-compose     # writes Dockerfile, .dockerignore and docker-compose.yml
```

Docker is needed only for `10xgraph build` output.

Call the running server:

```bash
curl -s http://127.0.0.1:8000/ping

curl -s http://127.0.0.1:8000/v1/graph/invoke \
  -H 'Content-Type: application/json' \
  -d '{
        "messages": [{"role": "user", "content": [{"type": "text", "text": "Weather in Lisbon?"}]}],
        "config": {"thread_id": "demo-1"}
      }'

curl -N http://127.0.0.1:8000/v1/graph/stream \
  -H 'Content-Type: application/json' \
  -d '{
        "messages": [{"role": "user", "content": [{"type": "text", "text": "And the local time there?"}]}],
        "config": {"thread_id": "demo-1"}
      }'
```

Message content is a list of typed blocks, so a plain string is rejected. Reusing `thread_id` continues the same conversation.

The TypeScript version is in `client.ts`:

```bash
npx tsx client.ts
```

### How the code works

#### graph/agent.py

The server imports this module once at startup. Two tools are plain functions, and their docstrings become the tool descriptions the model sees:

```python
def get_weather(location: str) -> str:
    """Get the current weather for a location."""
    return f"The weather in {location} is sunny, 24 C"
```

The agent and the compiled graph:

```python
agent = ReactAgent(
    model="claude-sonnet-5-5",
    system_prompt=[
        {
            "role": "system",
            "content": (
                "You are a concise travel assistant. Use tools for weather and local time. "
                f"Today is {date.today().isoformat()}."
            ),
        }
    ],
    tools=[get_weather, get_time],
)

app = agent.compile(checkpointer=InMemoryCheckpointer())
```

`app` must be a module-level variable, because the config refers to it by name. The checkpointer is what lets the server keep a thread between requests. `InMemoryCheckpointer` is fine for a demo, but it loses threads on restart and is not shared between workers. Switch to `PgCheckpointer` (the `pg_checkpoint` extra) before running more than one process.

The `main()` at the bottom runs the graph once without the server, so you can check the agent before wiring it up.

#### 10xgraph.json

This is the only wiring the server needs:

```json
{
  "agent": "graph.agent:app",
  "env": ".env",
  "auth": null,
  "remote_tools": []
}
```

`agent` is `module:attribute`. `env` names the dotenv file loaded before the graph is imported. `auth: null` leaves the API open for local work. For anything reachable from a network, set `"auth": "jwt"` and `JWT_SECRET_KEY`. `10xgraph init` scaffolds a project with the same layout, including a Full setup with auth, rate limiting and tests.

The server wraps results in an envelope. An invoke response looks like `{"data": {"messages": [...]}, "metadata": {...}}`. The stream endpoint sends one JSON object per line, each with an `event` (`message`, `state`, `updates` or `error`), and the message chunks carry the assistant text.

#### client.ts

The TypeScript client makes the same two calls. `invoke` waits for the answer:

```ts
const result = await client.invoke([Message.text_message('Weather in Lisbon?', 'user')], {
  config: { thread_id: 'ts-demo' },
});
```

`stream` is an async iterator, one chunk per line of the server response:

```ts
for await (const chunk of stream) {
  if (chunk.event === 'message') {
    console.log(chunk.message?.content);
  }
}
```

If you set `"auth"` in `10xgraph.json`, pass the token with the commented `authToken` option.

### Full code

#### graph/agent.py

```python
"""The graph the 10xGraph API server serves.

`10xgraph.json` points at `app` below (`"agent": "graph.agent:app"`). The server
imports this module once at startup and exposes the compiled graph over REST and SSE.
Check it locally without a server: python graph/agent.py   (from examples/serving)
"""

import asyncio
from datetime import date

from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer

load_dotenv()

def get_weather(location: str) -> str:
    """Get the current weather for a location."""
    return f"The weather in {location} is sunny, 24 C"

def get_time(city: str) -> str:
    """Get the local time for a city."""
    return f"It is 14:30 in {city}"

agent = ReactAgent(
    model="claude-sonnet-5-5",
    system_prompt=[
        {
            "role": "system",
            "content": (
                "You are a concise travel assistant. Use tools for weather and local time. "
                f"Today is {date.today().isoformat()}."
            ),
        }
    ],
    tools=[get_weather, get_time],
)

# The server needs a checkpointer to keep threads between requests. The in-memory one
# loses them on restart; use PgCheckpointer (pg_checkpoint extra) for real deployments.
app = agent.compile(checkpointer=InMemoryCheckpointer())

async def main() -> None:
    result = await app.ainvoke(
        {"messages": [Message.text_message("Weather in Lisbon?")]},
        config={"thread_id": "local-check"},
    )
    print("assistant:", result["messages"][-1].text())

if __name__ == "__main__":
    asyncio.run(main())
```

#### 10xgraph.json

```json
{
  "agent": "graph.agent:app",
  "env": ".env",
  "auth": null,
  "remote_tools": []
}
```

#### client.ts

```ts
// Call the served graph from TypeScript with the 10xgraph-client npm package.
// Install: npm install 10xgraph-client
// Run (Node 20+): npx tsx client.ts   (with `10xgraph dev --no-open` running on :8000)
import { TenxGraphClient, Message } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  // authToken: process.env.TENXGRAPH_TOKEN, // only when "auth" is set in 10xgraph.json
});

// One request, one answer. Reuse the same thread_id to continue a conversation.
const result = await client.invoke([Message.text_message('Weather in Lisbon?', 'user')], {
  config: { thread_id: 'ts-demo' },
});
console.log(result.messages);

// Same call, streamed. Each chunk is one line of the server's /v1/graph/stream response.
const stream = client.stream([Message.text_message('And the local time there?', 'user')], {
  config: { thread_id: 'ts-demo' },
});
for await (const chunk of stream) {
  if (chunk.event === 'message') {
    console.log(chunk.message?.content);
  }
}
```

Source on GitHub: [examples/serving](https://github.com/10xGraph/10xGraph/tree/main/agentflow/examples/serving)

### Expected output

Illustrative; text and ids will differ.

```text
$ curl -s http://127.0.0.1:8000/ping
{"data":"pong", ...}

$ curl -s http://127.0.0.1:8000/v1/graph/invoke ...
{"data":{"messages":[{"role":"assistant","content":[{"type":"text","text":"It is sunny in Lisbon, 24 C."}], ...}]}, ...}
```

> **Tip: Using a different model.** Change the model string in `graph/agent.py` and install the matching extra. For OpenAI use `model="gpt-5-mini"` with `pip install "10xgraph[openai]"` and `OPENAI_API_KEY`; for Google use `model="gemini-2.5-flash"` with `pip install "10xgraph[google-genai]"` and `GEMINI_API_KEY`. The server, config and curl calls do not change.

### Next steps

- [Evaluation](/docs/testing/evaluation-example) runs the same kind of agent through `10xgraph eval`.
- [Testing](/docs/testing/unit-tests#example) covers offline tests for the graph before you deploy it.

## Next steps

- **Configure the server:** See [Configure the server](#configure) for auth, checkpointing, rate limiting, and per-environment settings.
- **Deploy to production:** See [Deploy the server](/docs/serve/deploy#docker-and-kubernetes) for Docker, Kubernetes, and production hardening.
- **Monitor and debug:** See [Observability](/docs/serve/observability#logs) for logs, metrics, tracing, and error handling.
- **Call the server from code:** See [Invoke and stream](/docs/serve/call-your-agent) for REST endpoint details, and [TypeScript client](/docs/client#create-the-client) for client library usage.
