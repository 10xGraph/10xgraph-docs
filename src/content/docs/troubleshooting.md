---
title: Troubleshooting
seoTitle: "Troubleshooting 10xGraph: find your problem"
description: "Symptoms, causes and fixes for 10xGraph problems: install failures, provider keys and limits, server startup, client connections and the playground."
section: "Reference"
group: "Troubleshooting"
order: 700
label: Overview
updated: "2026-12-23"
faq:
  - q: "Where do I find error codes like RECURSION_000?"
    a: "Go to the Error codes reference page. It lists every code with its cause, the exception class, and the structured error response the server returns."
  - q: "Should I check the error codes page or a troubleshooting guide?"
    a: "If a message contains an error code, go straight to the error codes page. Otherwise, start from the symptom table on this page to find the matching troubleshooting guide."
  - q: "My problem is not in the symptom table. What do I do?"
    a: "Check the Before you report an issue section below. Reproduce it with a minimal agent and 10xgraph.json, gather version info, and either search GitHub issues or open a new one."
  - q: "Which Python version does 10xGraph need?"
    a: "Python 3.12 or newer. Both the 10xgraph core package and the 10xgraph-api package declare requires-python >=3.12, so pip refuses or fails to resolve on older interpreters."
  - q: "How do I check that my environment is set up correctly?"
    a: "Run `10xgraph audit`. It reports the Python interpreter, the installed 10xgraph-api and 10xgraph versions, whether 10xgraph.json is valid, and whether the default port is free."
  - q: "Why does the old agentflow package conflict with 10xgraph?"
    a: "The old 10xscale-agentflow and 10xscale-agentflow-cli packages each ship an agentflow module, which collides with the deprecated alias shipped by the new packages. Uninstall the old ones before installing 10xgraph-api."
  - q: "Which SDK extra do I need?"
    a: "Install the extra for your provider: 10xgraph[openai], 10xgraph[google-genai] or 10xgraph[anthropic]. For Claude on Vertex AI or Bedrock use 10xgraph[anthropic-vertex] or 10xgraph[anthropic-bedrock]."
  - q: "Why does my LLM call time out?"
    a: "The default request timeout is 600 seconds. Raise it with the TENXGRAPH_LLM_TIMEOUT environment variable (in seconds), or pass timeout to Agent for OpenAI and Anthropic."
  - q: "Do I need to enable retries for rate limits?"
    a: "No. Agent retries 429, 500, 502, 503 and 529 responses by default with exponential backoff. Pass a RetryConfig to change the limits."
  - q: "Why does the server refuse to start with \"routes are not protected\"?"
    a: "Every route except /ping and the two eval report routes must carry a RequirePermission guard. The check runs at startup so a forgotten guard cannot ship as an open endpoint. Add the dependency to the handler."
  - q: "Why do /ping and the health check pass but graph requests fail?"
    a: "The server started, but the graph fails when invoked. Read the runtime logs for bad provider keys, missing packages or tool errors."
  - q: "Why do threads disappear after a restart?"
    a: "The in-memory checkpointer is still in use. Switch to a durable checkpointer such as PgCheckpointer."
  - q: "Why does my browser request fail when curl works?"
    a: "The usual cause is CORS. The server's ORIGINS setting must include the exact origin of your web app, and credentials must be allowed consistently. Check the preflight OPTIONS request in the browser Network tab."
  - q: "Why does my agent forget earlier messages?"
    a: "Every call after the first must send the thread_id the server returned (result.thread_id, or thread_id on each stream chunk), and the server must have a checkpointer. Without either, each request starts a fresh thread."
  - q: "Why does my WebSocket close with code 1008?"
    a: "1008 means the server rejected the connection by policy: the graph type does not match the endpoint, the token is invalid, or the user is not authorized for the thread."
---

10xGraph problems fall into five areas: installation, LLM providers, the API server, the TypeScript client, and the playground. This page has one section per area, each listing symptoms, causes and fixes. Start from the symptom table below, jump to the matching section, and work through it top to bottom. If you see an error code like `RECURSION_000`, go to the [Error codes reference](/docs/reference/error-codes) instead.

## On this page

- [Find your problem](#find-your-problem): symptom lookup table
- [Installation](#installation): install failures, missing packages, optional feature setup, environment variables and API keys
- [Provider errors](#providers): missing SDK extras, auth failures, unsupported models, rate limits, Vertex AI and Bedrock credentials, timeouts
- [API server](#api-server): startup failures, CORS and security rejections, port conflicts, auth scopes, WebSocket closes and route failures
- [TypeScript client](#client): request failures, browser vs curl differences, thread continuity, streaming vs invoke mismatches
- [Playground](#playground): connection failures, Live page issues, microphone not working
- [Before you report an issue](#before-you-report-an-issue) and [How to report an issue](#how-to-report-an-issue)

The [Error codes reference](/docs/reference/error-codes) lists every error code the system emits, with its exception class, cause and the structured response format the API server sends.

## Find your problem


| What you see | Go to |
|---|---|
| `pip install` fails, the CLI command is not found, imports fail, or a package is missing | [Installation troubleshooting](#installation) |
| An optional feature (PostgreSQL, Redis, Qdrant, etc.) needs a package you have not installed | [Installation troubleshooting](#installation), section on optional features |
| Provider API keys look unset, `.env` is ignored, or auth fails with a provider | [Provider errors](#providers) or [Installation troubleshooting](#installation), section on environment variables |
| The server will not start, refuses unprotected routes, rejects a CORS setting, or the port is in use | [API server troubleshooting](#api-server) |
| A request returns `403 Missing required permission`, WebSocket closes immediately, or `/ping` works but graph routes fail | [API server troubleshooting](#api-server) |
| The server refuses to start in production, or you are unsure it is locked down | [Test before production](/docs/testing/before-production) and the [production checklist](/docs/serve/deploy/production-checklist) |
| A request returns `429`, or errors show a generic message in production | [API server troubleshooting](#api-server) |
| Every client request fails, the browser fails but curl works, threads do not persist, or streaming behaves differently than invoke | [Client troubleshooting](#client) |
| The playground opens but cannot connect, the Live page will not start, or the microphone does not work | [Playground troubleshooting](#playground) |
| A run stops on a step limit, a node times out, a thread is not found, or a checkpoint fails to save | [Error codes reference](/docs/reference/error-codes), which has a symptom lookup table |
| A message contains a code like `RECURSION_000`, `NODE_TIMEOUT_000`, or `STORAGE_CONFLICT_000` | [Error codes reference](/docs/reference/error-codes) |

The error codes reference page lists every code the system emits, the exception class behind it, what causes it, and the structured error response format the API server returns.


## Installation

If 10xGraph fails before your app starts, the cause is almost always the Python version, the wrong active environment, a missing package or extra, or an unloaded `.env` file. This section lists each symptom with its likely causes and a fix, starting with the checks that rule out the most.

### Find the failing layer

Work from the interpreter outward: confirm the Python version, then the active environment, then the installed packages, then optional extras, and only then your own code. Each section below covers one of these layers.

```mermaid
flowchart TD
    A[Install or import fails] --> B[Check Python version]
    B --> C[Check active virtual environment]
    C --> D[Check installed packages]
    D --> E[Check optional extras and provider deps]
    E --> F[Retry import or command]
```

Two commands answer most questions at once:

```bash
# Interpreter version and where it lives
python --version
which python

# Installed 10xGraph packages and their versions
pip list | grep -i -E "10xgraph|agentflow"
```

### Fix a failed pip install

A failed install is usually an unsupported Python version, a stale virtual environment or a conflict with packages installed earlier. Check the version first, then retry in a fresh environment.

**Likely causes**

- Python older than 3.12
- a stale virtual environment with conflicting packages
- build tools or package resolution failing on an old pip

**Fix**

```bash
# Confirm Python 3.12 or newer
python3 --version

# Create and activate a clean environment
python3 -m venv .venv
source .venv/bin/activate

# Upgrade pip, then install with the provider extra you need
pip install --upgrade pip
pip install "10xgraph[google-genai]"
```

### Fix a missing 10xgraph command

The `10xgraph` command comes from the `10xgraph-api` package, not from the core `10xgraph` package. If your shell cannot find it, the CLI package is missing or the environment that holds it is not active.

```bash
# Install the API server and CLI
pip install 10xgraph-api

# Confirm the command resolves inside the active environment
which 10xgraph
10xgraph version

# Check interpreter, packages, project config and the default port
10xgraph audit
```

If `which 10xgraph` points somewhere unexpected, activate the correct environment and run it again. `10xgraph audit` reports the interpreter it runs under and the installed CLI and core versions, so it also exposes a CLI/core version mismatch. It exits with a non-zero code only when a required check fails; a missing `10xgraph.json` or a busy port is reported as a warning.

### Upgrade from the old agentflow packages

If you installed the project under its earlier names, remove those packages before installing the new ones. The old `10xscale-agentflow` and `10xscale-agentflow-cli` packages each ship an `agentflow` module, so leaving them installed next to `10xgraph` and `10xgraph-api` makes `agentflow` imports resolve to the wrong code.

```bash
# Remove the old distributions
pip uninstall 10xscale-agentflow-cli 10xscale-agentflow

# Install the renamed API package (it pulls in the 10xgraph core)
pip install 10xgraph-api
```

Then run `10xgraph` instead of `agentflow`. Until 2.0 the old `agentflow` command, `agentflow.json` and `agentflow_cli` imports keep working as deprecated aliases, so you can rename your config file and imports at your own pace.

### Fix import errors after installing

A `ModuleNotFoundError` or `ImportError` after a successful install usually means the package went into a different environment than the one running your code, or your code uses an outdated import path.

**Likely causes**

- package installed in a different environment than the one you run
- an optional dependency is not installed
- imports still use the old `agentflow` name

**Fix**

```bash
# Show which interpreter and which install of the core package you are using
python -c "import sys, tenxgraph; print(sys.executable); print(tenxgraph.__file__)"
```

If this fails, install into the environment printed by `which python`. Use `tenxgraph` for the core library and `tenxgraph_api` for the server, for example `from tenxgraph import StateGraph`.

### Fix optional features that fail at runtime

Provider SDKs and storage backends are optional extras, so the core installs and imports fine and then fails when you first use a feature. The error names a package that is not installed.

Install the extra that matches the feature you use:

| Feature | Install |
|---|---|
| Google GenAI | `pip install "10xgraph[google-genai]"` |
| OpenAI | `pip install "10xgraph[openai]"` |
| Anthropic | `pip install "10xgraph[anthropic]"` |
| Postgres and Redis checkpointer | `pip install "10xgraph[pg_checkpoint]"` |
| SQLite checkpointer | `pip install "10xgraph[sqlite_checkpoint]"` |
| MCP tools | `pip install "10xgraph[mcp]"` |

The full list of extras is in [Installation](/docs/get-started/installation). Provider-specific errors such as bad keys or unknown models are covered in [Provider troubleshooting](#providers).

### Fix environment variables that seem ignored

When provider keys look unset, the `.env` file is usually not being found. The CLI reads the file named by the `env` key in `10xgraph.json`, resolves a relative path against the folder that holds `10xgraph.json`, and skips it silently if the file does not exist.

**Likely causes**

- no `env` key in `10xgraph.json`
- the `.env` file is in a different directory than `10xgraph.json`
- variables exported in one shell while the server starts from another

**Fix**

```json title="10xgraph.json"
{
  "agent": "graph.react:app",
  "env": ".env"
}
```

Check that `.env` sits next to `10xgraph.json`, then start the server from the same shell. To rule out the file entirely, export the variable in the shell you start the server from and retry.

### Related docs

- [Installation](/docs/get-started/installation)
- [Configure 10xgraph.json](/docs/serve/run#configure)
- [Production checklist](/docs/serve/deploy/production-checklist)
- [Error codes reference](/docs/reference/error-codes)

### What you learned

- How to isolate an installation problem to the Python version, the active environment, the installed packages, or the config file.
- How to use `10xgraph audit` to check the interpreter, package versions and project config in one run.
- How to remove the old `agentflow` packages and install the extras a feature needs.

<a id="providers"></a>

## Provider errors

When an agent fails at the provider boundary, the cause is almost always one of six things: a missing SDK extra, a missing credential, a wrong model name, a rate limit, a Vertex AI or Bedrock setup gap, or a timeout. This section maps each error to its fix, verified against the 10xGraph client factory.

<aside class="callout callout-note" role="note"><p class="callout-title">Quick reference</p>

| Symptom | First step |
|---|---|
| `ImportError: ... SDK is required` | Install the provider extra, for example `pip install "10xgraph[openai]"` |
| `ValueError: GEMINI_API_KEY or GOOGLE_API_KEY ...` | Set `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) |
| 401 or authentication error from OpenAI or Anthropic | Set `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` |
| Model not found | Check the exact model id in the provider docs |
| 429 or 529 responses | Keep retries on, or tune `RetryConfig` |
| `GOOGLE_CLOUD_PROJECT environment variable must be set` | Export `GOOGLE_CLOUD_PROJECT` for Vertex AI |
| Request times out | Raise `TENXGRAPH_LLM_TIMEOUT` or pass `timeout` |

</aside>

### Fix a missing SDK extra

The `10xgraph` base package does not install any LLM SDK. Each provider is an optional extra, and the client factory raises `ImportError` with the install command when the SDK is absent.

| Provider | Install command |
|---|---|
| OpenAI (and OpenAI-compatible endpoints) | `pip install "10xgraph[openai]"` |
| Google Gemini (API key or Vertex AI) | `pip install "10xgraph[google-genai]"` |
| Anthropic, direct API | `pip install "10xgraph[anthropic]"` |
| Anthropic on Vertex AI | `pip install "10xgraph[anthropic-vertex]"` |
| Anthropic on Bedrock | `pip install "10xgraph[anthropic-bedrock]"` |

Install several at once with one command:

```bash
# Install the OpenAI, Gemini and Anthropic SDKs together
pip install "10xgraph[openai,google-genai,anthropic]"
```

Check the install by building an agent. The client is created in the constructor, so a missing SDK fails here rather than at the first request.

```python title="check_sdk.py"
from tenxgraph.core import Agent

# Raises ImportError immediately if the OpenAI SDK is not installed
agent = Agent(
    model="gpt-4o",
    system_prompt=[{"role": "system", "content": "You are helpful."}],
)
print("SDK found, provider:", agent.provider)
```

### Fix authentication and API key errors

Each provider reads its key from an environment variable. If the key is missing or wrong, the provider rejects the request, except for Google, where 10xGraph raises a `ValueError` at construction time.

| Provider | Variable | Behavior when unset |
|---|---|---|
| OpenAI | `OPENAI_API_KEY` | Logs a warning; requests fail unless you use a `base_url` that needs no key |
| Google (Gemini API) | `GEMINI_API_KEY`, falling back to `GOOGLE_API_KEY` | Raises `ValueError` |
| Anthropic | `ANTHROPIC_API_KEY` | Logs an info message; the SDK tries `ANTHROPIC_AUTH_TOKEN`, an `ant auth login` profile or workload identity federation |

Export the key in your shell, or load it from a `.env` file before you build the agent:

```python title="load_keys.py"
from dotenv import load_dotenv

# Reads OPENAI_API_KEY, GEMINI_API_KEY or ANTHROPIC_API_KEY from .env
load_dotenv()
```

```bash
export OPENAI_API_KEY="sk-..."
export GEMINI_API_KEY="your-key"
export ANTHROPIC_API_KEY="sk-ant-..."
```

You can also pass `api_key="..."` to `Agent` for a single agent. Prefer environment variables so keys stay out of source control. If an error persists, confirm the key belongs to the same provider as the model, since `gpt-*`, `gemini-*` and `claude-*` names are routed to different SDKs.

<aside class="callout callout-tip" role="note"><p class="callout-title">Gemini mode</p>

When `use_vertex_ai` is false, 10xGraph builds the Gemini client in API-key mode explicitly. A stray `GOOGLE_GENAI_USE_VERTEXAI=true` in your environment still sets the default of `use_vertex_ai` on `Agent`, so unset it if you want the API-key path.

</aside>

### Fix model name and access errors

A "model not found" error means the provider does not recognize the id, or your account cannot use it. 10xGraph picks the provider from the model name, so a typo can also route the request to the wrong SDK.

Provider detection follows these rules:

| Model name | Provider |
|---|---|
| Starts with `claude-` or `anthropic.` | Anthropic |
| Starts with `gemini-`, `imagen-`, `veo-` or `chirp` | Google |
| Starts with `gpt-`, `o1-`, `o3-` or `o4-` | OpenAI |
| `gemini/`, `google/`, `openai/`, `gpt/`, `anthropic/` or `claude/` prefix | The named provider; the prefix is stripped |
| Anything else | OpenAI, with the full name kept (for OpenAI-compatible servers) |

If the auto-detected provider is wrong, set it explicitly with `provider="openai"`, `"google"` or `"anthropic"`. Then check the id against the provider's model list, and confirm that your account tier has access to it. Model ids change over time, so always copy the current one from the provider docs. See [Models and providers](/docs/build/models) for how selection works.

### Handle rate limits and transient errors

Rate limit responses (HTTP 429) are temporary. `Agent` already retries them: `retry_config` defaults to `True`, which applies the default `RetryConfig` with exponential backoff.

The default retryable status codes are 429, 500, 502, 503 and 529. Tune the behavior with `RetryConfig`:

| Field | Default | Meaning |
|---|---|---|
| `max_retries` | `3` | Retries on the primary model before moving to a fallback |
| `initial_delay` | `1.0` | Seconds before the first retry |
| `max_delay` | `30.0` | Cap on the backoff delay, in seconds |
| `backoff_factor` | `2.0` | Multiplier applied after each retry |

```python title="retry.py"
from tenxgraph.core import Agent
from tenxgraph.core.graph import RetryConfig

# Retry up to 5 times, waiting 2s, 4s, 8s, ... capped at 60s
agent = Agent(
    model="gpt-4o",
    system_prompt=[{"role": "system", "content": "You are helpful."}],
    retry_config=RetryConfig(max_retries=5, initial_delay=2.0, max_delay=60.0),
)
```

If retries are exhausted, you are likely over your quota or tier limit. Reduce concurrency, move bulk work to the provider's batch API, or raise your account tier. Pass `retry_config=False` only if you want failures to surface immediately.

### Configure Vertex AI

Gemini on Vertex AI uses Application Default Credentials and a GCP project instead of an API key. Enable it with `use_vertex_ai=True`, or by setting `GOOGLE_GENAI_USE_VERTEXAI=true`.

| Variable | Required | Notes |
|---|---|---|
| `GOOGLE_CLOUD_PROJECT` | Yes | Missing value raises `ValueError: GOOGLE_CLOUD_PROJECT environment variable must be set for Vertex AI.` |
| `GOOGLE_CLOUD_LOCATION` | No | Defaults to `us-central1` |
| `GOOGLE_APPLICATION_CREDENTIALS` | Local machines | Path to a service account JSON key; not needed on GCP workloads with an attached service account |

```python title="vertex_gemini.py"
from tenxgraph.core import Agent

# Requires GOOGLE_CLOUD_PROJECT and Application Default Credentials
agent = Agent(
    model="gemini-2.5-flash",
    use_vertex_ai=True,
    system_prompt=[{"role": "system", "content": "You are helpful."}],
)
```

For a 403 `PermissionDenied`, grant the service account a role that allows Vertex AI predictions (`roles/aiplatform.user` is the usual choice) and enable the API:

```bash
# Enable the Vertex AI API on the project
gcloud services enable aiplatform.googleapis.com --project=PROJECT_ID

# Confirm Application Default Credentials resolve
gcloud auth application-default print-access-token
```

Claude models also run on Vertex AI, but you select that with `anthropic_backend="vertex"`, not `use_vertex_ai`. Claude model names always route to the Anthropic provider.

### Configure Claude on Vertex AI or Bedrock

Anthropic reaches three backends, chosen with `anthropic_backend`: `None` for the direct API, `"vertex"`, or `"bedrock"`. Any other value raises `ValueError: Unsupported anthropic_backend`.

| Backend | Install extra | Model id style |
|---|---|---|
| Direct API | `anthropic` | `claude-opus-5` |
| Vertex AI | `anthropic-vertex` | Bare id, `claude-opus-5` |
| Bedrock | `anthropic-bedrock` | Keeps the prefix, `anthropic.claude-opus-5` |

```python title="claude_backends.py"
from tenxgraph.core import Agent

prompt = [{"role": "system", "content": "You are helpful."}]

# Vertex AI: the SDK resolves project and region from the environment
vertex_agent = Agent(model="claude-opus-5", anthropic_backend="vertex", system_prompt=prompt)

# Bedrock: keep the anthropic. prefix on the model id
bedrock_agent = Agent(
    model="anthropic.claude-opus-5",
    anthropic_backend="bedrock",
    system_prompt=prompt,
)
```

10xGraph resolves region, project and AWS credentials through the Anthropic SDK unless you pass them in `llm_kwargs`. The accepted keys are `region`, `project_id`, `access_token` and `credentials` for Vertex, and `aws_access_key`, `aws_secret_key`, `aws_session_token`, `aws_region`, `aws_profile` and `api_key` for Bedrock. For example, `Agent(..., anthropic_backend="bedrock", aws_region="us-west-2", aws_profile="default")`.

For a Bedrock `ValidationException`, check that the model id keeps its `anthropic.` prefix, that the model is enabled for your AWS account in the chosen region, and that the IAM identity may invoke it. For authentication failures, confirm the AWS profile or credentials resolve outside 10xGraph first.

### Fix timeouts and slow responses

Every LLM client is built with a request timeout of 600 seconds. If a call exceeds it, the request fails; raise the limit when you use slow models or long outputs.

The timeout is resolved in this order, first match wins:

1. A value set with `set_default_llm_timeout(seconds)` from `tenxgraph.core.llm.client_factory`.
2. The `TENXGRAPH_LLM_TIMEOUT` environment variable, in seconds. Invalid or non-positive values are ignored with a warning. The old `AGENTFLOW_LLM_TIMEOUT` is still read as a deprecated fallback when `TENXGRAPH_LLM_TIMEOUT` is unset or empty. If `TENXGRAPH_LLM_TIMEOUT` is set but invalid or not positive, it is ignored with a warning and the built-in default applies; the old variable is not consulted.
3. The built-in default of 600 seconds.

```bash
# Allow up to 30 minutes per request
export TENXGRAPH_LLM_TIMEOUT=1800
```

For OpenAI and Anthropic you can also pass `timeout` to a single agent, which overrides the default for that client:

```python title="timeout.py"
from tenxgraph.core import Agent

# timeout is forwarded to the SDK client constructor (seconds)
agent = Agent(
    model="gpt-4o",
    system_prompt=[{"role": "system", "content": "You are helpful."}],
    timeout=1800,
)
```

The Google client always uses the global default, so use the environment variable or `set_default_llm_timeout` for Gemini. If calls are consistently slow, try a smaller model, shorten the prompt, or stream the response so users see output earlier.

### Related pages

- [Models and providers](/docs/build/models) explains provider selection and capabilities.
- [Anthropic](/docs/build/models#anthropic), [Google](/docs/build/models#google) and [OpenAI](/docs/build/models#openai) cover each provider in depth.
- [Troubleshooting installation](#installation) covers package install problems.


## API server

Use this section when `10xgraph dev` fails to start, rejects requests, or behaves differently in production than locally. Find your symptom under startup, request-time or production issues, then apply the fix. Each entry lists symptoms, the cause and a concrete fix verified against the server code.

### Server troubleshooting map

```mermaid
flowchart TD
    A[Server problem] --> B{Startup or request-time?}
    B -->|Startup| C[Check config import, env, port, dependencies]
    B -->|Request-time| D[Check auth, graph errors, persistence, logs]
    C --> E[Apply fix]
    D --> E
```

### Startup issues

#### Issue: server does not start

**Symptoms**

- command exits immediately
- stack trace appears before the server binds

**Likely causes**

- invalid `10xgraph.json`
- graph import failure
- missing required environment variables or provider keys

**Fix**

- verify the config file path
- test the graph import manually: `python -c "from graph.react import app; print(app)"`
- verify required provider keys and dependencies are installed before startup

#### Issue: backend unreachable at startup

**Symptoms**

- the server exits at boot after about 30 seconds (`STARTUP_CHECK_TIMEOUT_SECONDS`) with a message like:

```text
Refusing to start: 1 backend(s) unreachable after 30s:
  - cache (RedisCacheStore, cache_store.url, 127.0.0.1:6399, required by token_revocation): ConnectionError: Connection refused
Start the backend, fix its URL, or set STARTUP_CHECKS=false to skip this check.
```

- each line names the component (`checkpointer`, `store` or `cache`) and its class, for example `checkpointer (PgCheckpointer)`. The cache line also names where the setting came from (`cache_store.url` or `cache_store.path ...`) and the feature that needs it (`required by token_revocation` or `required by rate_limit.fail_open=false`)
- earlier log lines say `Startup check: ... is unreachable (attempt N)` while it retries
- only the checkpointer, the store and (when `cache_store.token_revocation` is on, or `cache_store.rate_limit` is on with `fail_open` set to `false`) the cache store stop the boot. With any other setup an unreachable cache store logs one WARNING and the server starts, with locks and caps per process. A leftover `REDIS_URL` therefore never blocks a server that does not need it

**Likely causes**

- the backend is not running or not published on the host and port named in the message
- running `10xgraph dev` on the host with `.env` URLs that use Docker service names (`postgres`, `redis`, `qdrant`), which resolve only inside the Docker network
- a wrong password, port or database in the connection string. The message shows `host:port` only, never credentials

**Fix**

- start the backend, or correct the URL. For Docker backends and `10xgraph dev` on the host, publish the ports on `127.0.0.1` and use `localhost` in `.env` (see [Run `10xgraph dev` against Docker backends](/docs/serve/run#run-10xgraph-dev-against-docker-backends))
- raise `STARTUP_CHECK_TIMEOUT_SECONDS` if the backends are slow to come up
- `STARTUP_CHECKS=false` skips the check; use it only when you accept that a down backend shows up at the first request instead
- with `10xgraph dev` (reload on), the reloader keeps waiting for a file change after the failure; fix the cause and save a file, or restart the command
- in production the orchestrator restarts the container until the backends are up. The same checks run behind `/health/ready`, which answers 503 at runtime while the checkpointer or store is down (and the cache store, when a fail-closed feature uses it)

#### Issue: `RuntimeError: Refusing to start: the following routes are not protected`

**Symptoms**

- startup aborts with a `RuntimeError` listing one or more routes

```
RuntimeError: Refusing to start: the following routes are not protected by RequirePermission.
Add the dependency, or add the path to the public allowlist if it is intentionally open:
  - POST /v1/my-new-endpoint
```

**Cause**

Every non-public route must carry a `RequirePermission` guard. The check runs once at startup and walks the entire dependency subtree of every route. This is deliberate: a forgotten guard would otherwise ship a silently open endpoint.

**Fix**

Add the dependency to the handler (the import path is `tenxgraph_api.src.app.core.auth.permissions`):

```python title="my_router.py"
from typing import Any

from fastapi import APIRouter, Depends

from tenxgraph_api.src.app.core.auth.permissions import RequirePermission

router = APIRouter()

@router.post("/v1/my-new-endpoint")
async def my_endpoint(
    user: dict[str, Any] = Depends(RequirePermission("graph", "read")),
):
    return {"ok": True}
```

Only `/ping` is public. Modifying the public allowlist requires editing the source code frozenset, which is intentional. Do not use it to silence this error on a route that handles user data.

#### Issue: `InsecureCorsConfigError` on startup

**Symptoms**

- the server refuses to start in production with a message beginning "Refusing to start: CORS is configured with ORIGINS='*'"

**Cause**

`ORIGINS="*"` combined with `CORS_ALLOW_CREDENTIALS=true` while `MODE=production`. Starlette reflects the caller's `Origin` back alongside `Access-Control-Allow-Credentials: true`, which makes every origin a trusted, credentialed one.

In development the same combination only logs a warning, so this failure usually appears the first time a working local config is promoted to production.

**Fix**

Pick one:

```bash
# Name the origins explicitly (the usual answer)
ORIGINS=https://yourapp.com,https://api.yourapp.com
```

```bash
# Or serve a public, non-credentialed API (production also needs the strict checks off)
CORS_ALLOW_CREDENTIALS=false
STRICT_PRODUCTION_CHECKS=false
```

#### Issue: `Refusing to start: MODE=production with insecure settings`

**Symptoms**

- the server exits at startup in production and lists one or more lines that start with a warning sign

**Cause**

`STRICT_PRODUCTION_CHECKS` is on by default in production. It stops startup on a wildcard `ALLOWED_HOST` (including `*` with spaces around it), a wildcard `ORIGINS`, or an enabled `DOCS_PATH` or `REDOCS_PATH`. Generated `.env.example`, compose and Kubernetes files use placeholder values, so a file you did not edit also trips it.

**Fix**

- set `ALLOWED_HOST` and `ORIGINS` to your real hosts and origins, and leave `DOCS_PATH` and `REDOCS_PATH` empty
- or set `STRICT_PRODUCTION_CHECKS=false` to start with warnings only

#### Issue: `Invalid MODE` on startup

**Symptoms**

- the server, or `10xgraph dev`, exits with a message that starts with `Invalid MODE` and lists the accepted values
- `10xgraph dev` exits with code 2

**Cause**

`MODE` is trimmed and lowercased, then must be one of `production`, `prod`, `development`, `dev` or `local`. Anything else, such as `prodution`, is refused so a typo cannot run with the development defaults. Unset means `development`.

**Fix**

- correct the spelling, or remove the variable for development

#### Issue: runs fail with 504 or a `runs.timeout` error

**Symptoms**

- invoke returns `504` with `Graph run passed the runs.timeout limit of 300s and was cancelled`
- a stream, WebSocket or AG-UI run ends with an error chunk that carries the same text

**Cause**

In production, `runs.timeout` is 300 seconds when you do not set it. Development has no limit.

**Fix**

- set a larger number in `10xgraph.json`, for example `"runs": {"timeout": 900}`
- or set `"timeout": null` to remove the limit

#### Issue: port already in use

**Symptoms**

- startup fails with address already in use

**Cause**

- another process already listens on the chosen port

**Fix**

- change the port with `--port 8001`
- stop the conflicting process: `lsof -i :8000 | tail -1 | awk '{print $2}' | xargs kill`

#### Issue: auto-reload causes unstable behavior

**Symptoms**

- repeated restarts
- duplicate workers
- unstable behavior in Docker or remote filesystems

**Cause**

- reload watcher is not appropriate for that environment

**Fix**

```bash
10xgraph dev --no-reload
```

Use reload only for active local development.

### Request-time issues

#### Issue: `/ping` works but graph routes fail

This is the most common request-time symptom: the server is up, but the graph fails when it runs. The production entry "deployment starts but requests fail immediately" below covers the deploy-specific causes.

**Symptoms**

- health check succeeds
- `/v1/graph/invoke` returns 500 or import-related errors

**Likely cause**

- the server itself started, but graph dependencies fail when invoked (bad provider keys, network issues with external services, tool initialization errors)

**Fix**

- inspect runtime logs: the error appears there
- verify graph dependencies, provider keys, and tool integrations work outside the server
- test with a minimal invoke payload (e.g., no tools)

#### Issue: `403 Missing required permission: <resource>:<action>`

**Symptoms**

- an authenticated user is rejected on a specific endpoint while others work

**Cause**

The caller's permissions do not include this endpoint's `"<resource>:<action>"` pair. With no roles configured, every authenticated caller holds everything except `admin:*`. With roles, the caller holds what their roles grant. A token `scope` or `scopes` claim can only narrow that set. A custom `BaseAuth.authorize` can also refuse.

A common case: adding a role table. A user whose role is absent from `roles`, with no `default_role`, holds no permissions and is denied everything.

**Fix**

- Add the permission to the role's `permissions` in the `auth` object, or set `default_role`
- Confirm the token's `roles_claim` matches a key in the `roles` table
- Call `GET /v1/me` with the token to see the permissions and reach the server resolved

A `404` is a different problem: the thread, message, memory, file or run is not visible to the caller (unknown, or owned by someone else).

#### Issue: requests are unexpectedly public

**Symptoms**

- protected routes work without credentials

**Cause**

- auth is disabled in `10xgraph.json` or config change did not reload into the running process

**Fix**

- set `auth` in `10xgraph.json` (for example `"auth": "jwt"`)
- set `JWT_SECRET_KEY` in your environment
- restart the server
- verify with an unauthenticated curl request: `curl -v http://localhost:8000/v1/graph/invoke 2>&1 | grep 401`

#### Issue: WebSocket closes immediately

**Symptoms**

- the socket opens and closes before any application frame is exchanged

**Cause and fix by close code**

| Code | Cause | Fix |
| --- | --- | --- |
| `1008` | Auth or authorization rejected at the handshake, or the wrong socket for the graph type | Check the token transport; browsers should offer `["10xgraph-bearer", token]` as the subprotocol. Call `GET /v1/graph` and read `info.is_realtime` to pick between `/v1/graph/ws` (turn-based) and `/v1/graph/live` (realtime). |
| `1013` | The global rate limit or `websocket.max_connections` was exceeded | Handshakes share the REST rate-limit bucket. Raise the limit, increase `max_connections`, or back off and retry. |
| `1003` | Invalid init frame on `/v1/graph/live`: not JSON, or JSON that is not an object | Send the init control frame as a JSON object first, before any audio |
| `1011` | Unexpected server error during the session | Check server logs; this is not an auth or config rejection |

A `404` on `POST /v1/ag-ui` means `ag_ui.enabled` is not `true` in `10xgraph.json`. The threads, store, and files routers are always mounted.

A `1008` accompanied by an `error` event with `code: "not_live"` or `"THREAD_NOT_FOUND"` tells you which of the two `1008` causes applies.

#### Issue: `422` with `initial_state keys not allowed by this server`

**Symptoms**

- invoke, stream, the WebSocket or AG-UI answers `422` with `initial_state keys not allowed by this server: <key>. List them in runs.state_keys in 10xgraph.json to allow them`
- `PUT /v1/threads/{id}/state` answers the same with `state keys not allowed ...`

**Cause**

`runs.state_keys` denies by default. A client may set only the state keys it lists, and an unset or empty list allows none. AG-UI `state` follows the same rule.

**Fix**

- list the keys your client sends in `10xgraph.json`:

```json
{
  "agent": "graph.react:app",
  "runs": { "state_keys": ["preferences"] }
}
```

- do not list a key that a tool or node trusts for access decisions, such as `role`
- `context` in `PUT` state is always allowed and needs no entry
- the setting can also be edited in `10xgraph config`, under **Client state keys**

#### Issue: `429 Too Many Requests`

**Symptoms**

- requests fail with status `429` after a burst of calls
- the body has `error.code` `RATE_LIMIT_EXCEEDED` and the message ends with `Retry after <n>s.`, or the message says there are too many runs in progress for this user

**Cause**

Two different limits answer 429:

- the `cache_store.rate_limit` window: the response carries `Retry-After` (seconds) and `X-RateLimit-*` headers. Behind a reverse proxy, every client may share one bucket if `trusted_proxies` is not set (see the `X-Forwarded-For` entry below)
- the per-user run cap `runs.max_concurrent_per_user` (default 10): one verified user already has that many invoke, stream or AG-UI runs in flight. The body is the standard error envelope with code `HTTPException` and there is no `Retry-After` header

**Fix**

- wait for the `Retry-After` interval, or for a running request to finish, then retry
- raise `cache_store.rate_limit.requests` or `runs.max_concurrent_per_user` in `10xgraph.json` if the traffic is legitimate
- set `trusted_proxies` when the server sits behind a proxy
- a rate limiter whose Redis is down answers `503 RATE_LIMIT_UNAVAILABLE` (not 429) when `fail_open` is `false`; see the entry below
- on the TypeScript client this is a plain `TenxGraphError` with `statusCode` 429; see [Error handling](/docs/client/invoke-and-stream#errors)

#### Issue: `503 RATE_LIMIT_UNAVAILABLE`

**Symptoms**

- requests fail with status `503`, `error.code` `RATE_LIMIT_UNAVAILABLE`, the message `Rate limiter unavailable: its backend could not be reached.` and `Retry-After: 5`

**Cause**

`cache_store.rate_limit.fail_open` is `false` and the API's cache store (Redis by default) raised an error. This is an outage, not a limit hit; a real limit hit stays `429 RATE_LIMIT_EXCEEDED`.

**Fix**

- restore the cache store (the Redis from `cache_store.url` or `REDIS_URL`) and retry after `Retry-After`
- clients that retry on 429 should retry on 503 too
- set `fail_open` to `true` to let requests through during an outage. `/ping` and `/health/ready` are never rate limited

#### Issue: the error message is generic in production

**Symptoms**

- a 5xx response says "An error occurred processing your request." or "An error occurred executing the graph." instead of the real cause
- the same request shows the real exception text locally

**Cause**

With `MODE=production` the server replaces the message of every 5xx error with a generic one, because exception text can contain internals. The full error is written to the server log with the request id. Messages of 4xx `HTTPException` errors (401, 403, 404, 413, 429) are written for the client and are kept. Request validation errors (422) use the generic text "The request data is invalid. Please check your input." in production, except size-limit messages, which are kept. `execution_meta.internal_data.error` in `GET /v1/threads/{id}/state` also carries the generic text in production.

**Fix**

- take the `request_id` from the response metadata and search the server log for it
- reproduce in development (`MODE=development`) to see the raw message
- handled 4xx errors are logged at `WARNING` (one line, no traceback), not `ERROR`. If an alert rule matched `ERROR` for 401 or 404 responses, change it to match `WARNING`

#### Issue: thread endpoints fail

**Symptoms**

- `/v1/threads` returns errors or empty results unexpectedly

**Likely causes**

- no checkpointer configured (the thread routes answer `503` with `Checkpointer is not configured`)
- checkpointer backend unavailable (Postgres, Redis, or SQLite)
- inconsistent `thread_id` usage
- a `thread_id` that does not exist, which answers `404` by default (`runs.thread_ids` is `server`)
- a state update whose `context` is not a list of messages, or that sets built-in fields or keys not listed in `runs.state_keys` (an empty list by default), which answers `422`
- a message id that is not in the thread, which answers `404` (`Message not found`)

**Fix**

- pass a checkpointer to `graph.compile(checkpointer=...)`. The server uses that one; a `checkpointer` key in `10xgraph.json` is refused at startup
- verify backend connectivity and health
- use the `thread_id` the server returned on the first call (do not generate a new one per request, and do not make one up: the server refuses ids it did not create)

For more details, see [Checkpointing and threads](/docs/serve/data/checkpointing).

### Production and deployment issues

#### Issue: deployment starts but requests fail immediately

**Symptoms**

- `/ping` works but graph routes fail
- first invoke request returns 500
- logs mention import or dependency errors

**Likely causes**

- graph import path is wrong in `10xgraph.json`
- environment variables required by the graph are missing
- production image does not include all dependencies

**Fix**

- verify the graph import works: `python -c "from graph.react import app; print(app)"`
- verify all deploy-time secrets and API keys are present
- verify the image or runtime installed all required Python packages (including provider extras like `google-genai`)

#### Issue: threads vanish after restart

**Symptoms**

- conversation history works until the process restarts
- `/v1/threads` becomes empty after deployment recycle

**Likely cause**

- `InMemoryCheckpointer` is still being used

**Fix**

- switch to a durable shared checkpointer such as `PgCheckpointer`
- verify restart behavior before re-releasing

#### Issue: one replica sees thread history and another does not

**Symptoms**

- state appears inconsistent across instances
- one request remembers context, the next does not

**Likely cause**

- instances are not sharing the same persistence backend

**Fix**

- point all replicas to the same Postgres/Redis-backed checkpointer
- confirm the same `thread_id` is being used by the caller
- verify the backend (Postgres, Redis) is reachable from all replicas

#### Issue: auth works in curl but fails in browser clients

**Symptoms**

- curl with bearer token succeeds: `curl -H "Authorization: Bearer $TOKEN" http://localhost:8000/v1/graph/invoke`
- frontend requests fail or never send credentials

**Likely causes**

- browser client is not attaching the auth header
- reverse proxy strips or corrupts the `Authorization` header
- CORS configuration blocks browser requests

**Fix**

- inspect the browser network tab to confirm the header is sent
- verify frontend client config (token is set correctly)
- verify reverse proxy configuration forwards `Authorization` header unchanged
- verify `ORIGINS` includes the real frontend origin
- confirm `CORS_ALLOW_CREDENTIALS=true` if the frontend sends credentials

#### Issue: `X-Forwarded-For` is ignored behind a proxy

**Symptoms**

- rate limiting sees the proxy's IP instead of the client's
- requests through a reverse proxy are affected

**Cause**

Rate limiting ignores `X-Forwarded-For` unless you opt in. `cache_store.rate_limit.trusted_proxy_headers` defaults to `false`, so behind a proxy every client appears to share the proxy's IP.

**Fix**

Enable the option in `10xgraph.json` only when the app sits behind a proxy you control, and list the proxy networks so direct clients cannot spoof the header:

```json
{
  "cache_store": {
    "rate_limit": {
      "trusted_proxy_headers": true,
      "trusted_proxy_hops": 1,
      "trusted_proxies": ["10.0.0.0/8"]
    }
  }
}
```

`trusted_proxies` takes the IPs or CIDR ranges the proxy connects from. `X-Forwarded-For` is ignored for any other source. See [Configure the server](/docs/serve/run#configure) for the full `cache_store.rate_limit` block.

#### Issue: requests time out only in production

**Symptoms**

- local requests are fine
- deployed requests are slow or timing out

**Likely causes**

- external tools or providers are slower in the deployed environment
- reverse proxy timeouts are too aggressive
- graph is making too many sequential tool calls

**Fix**

- inspect server logs for slow nodes or tools
- tune reverse proxy timeout settings (for example Nginx `proxy_connect_timeout`, `proxy_send_timeout`, `proxy_read_timeout`)
- prefer streaming where appropriate
- reduce expensive tool-call chains if possible

#### Issue: production deployment exposes too much

**Symptoms**

- the Swagger and ReDoc pages (default paths `/docs` and `/redocs`) are publicly reachable
- cross-origin browser access is broader than intended

**Likely causes**

- `DOCS_PATH` or `REDOCS_PATH` set explicitly (in production they default to empty, which disables the pages and the OpenAPI schema; the server logs a warning when either is set)
- `MODE` is not `production`, so the development defaults apply
- `ORIGINS=*` still set (production refuses it unless `STRICT_PRODUCTION_CHECKS=false`)

**Fix**

- set `MODE=production` and remove explicit `DOCS_PATH` and `REDOCS_PATH` values, or set both to empty strings
- replace wildcard origins with explicit domains: `ORIGINS=https://yourapp.com,https://api.yourapp.com`

#### Issue: `10xgraph dev` works locally but deployed users cannot connect

**Symptoms**

- local playground sessions are fine
- deployed frontend or shared users fail to connect reliably

**Likely cause**

- `10xgraph dev` was used as a testing tool, but the deployed system needs a proper hosted API endpoint and browser-safe networking setup

**Fix**

- deploy the image from `10xgraph build`, which runs Gunicorn (one Uvicorn process with `--k8s`), behind HTTPS and with correct CORS and auth settings
- treat `10xgraph dev` (a Uvicorn development server with reload) as an interactive test path, not the deployment architecture. `10xgraph api` and `10xgraph play` no longer exist (removed in 0.9.0)

### Error codes

For a complete list of error codes and their meanings, see [Error codes reference](/docs/reference/error-codes).

### Related docs

- [Run the API Server](/docs/serve/run)
- [Configure the server](/docs/serve/run#configure)
- [Auth and Authorization](/docs/serve/security/auth)
- [Observability and logging](/docs/serve/observability#logs)
- [Checkpointing and threads](/docs/serve/data/checkpointing)

### What you learned

- How to separate startup failures from request-time failures
- How to trace common API issues back to config, reload mode, auth, or persistence
- How to troubleshoot production failures by isolating runtime, config, network, auth, and persistence layers

<a id="client"></a>

## TypeScript client

Use this section when the TypeScript client (`TenxGraphClient`) or a hand-written HTTP client cannot invoke, stream or connect to a 10xGraph API server. It walks from a quick client-versus-server triage to the five most common failures, each with symptoms, causes and a tested fix, then lists WebSocket close codes.

### Decide whether the client or the server is at fault

Start by sending the same request with curl. If curl works, the problem is in the client configuration (`baseUrl`, CORS, auth, thread id). If curl fails too, debug the server first with [API server troubleshooting](#api-server).

```mermaid
flowchart TD
    A[Client request fails] --> B{Does curl against the same URL work?}
    B -->|Yes| C[Client issue: check baseUrl, CORS, auth, config shape]
    B -->|No| D[Server issue: check server logs and /ping]
    C --> E{Only in the browser?}
    E -->|Yes| F[CORS or HTTPS mismatch]
    E -->|No| G[Check thread_id, endpoint and transport]
```

Run this health check before anything else. The server answers `/ping` without authentication.

```bash
# Health check: expect HTTP 200 and a body containing "pong"
curl -i http://localhost:8000/ping
```

### Fix requests that fail immediately

If every call fails with a connection error, the client is not reaching the server. Typical messages are `ECONNREFUSED`, `ENOTFOUND`, `EHOSTUNREACH`, "socket hang up" or a timeout.

**Likely causes**

- Wrong `baseUrl`, a typo in the host or port, or the server is not running.
- A reverse proxy or firewall routes to a different place than the one you configured.
- The base URL points at the backend while the app sits behind a proxy (or the reverse).

**Fix**

Confirm the exact URL with the curl check above, then make the client use it. The client also has a `ping()` method and a `debug` flag that logs each request and response.

```ts title="check-connection.ts"
import { TenxGraphClient } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000', // no trailing path, must match the curl URL
  debug: true, // logs request and response details to the console
});

// Throws if the server is unreachable or answers with an error status.
console.log(await client.ping());
```

If the API runs behind a proxy, `baseUrl` must point at the proxy address that browsers and services actually use.

### Fix 429 responses

A `RateLimitError` (`statusCode` 429) means the server refused the call to limit load. There are two causes:

- **Rate limit.** `errorCode` is `RATE_LIMIT_EXCEEDED` and the message ends with `Retry after <n>s.` Read the seconds from `error.retryAfterSeconds` (taken from the `Retry-After` header).
- **Per-user run cap.** One user has `runs.max_concurrent_per_user` runs in flight (default 10). `errorCode` is `HTTPException` and there is no `Retry-After`. Wait for a run to finish, for example close streams you no longer read.

A related case is `503` with `errorCode` `RATE_LIMIT_UNAVAILABLE`: the server's cache store (where the rate limiter keeps its counters) raised an error and `fail_open` is `false`. It is an outage, not a limit hit; retry after about 5 seconds.

The client does not retry 429 on its own. Back off in your app (see [Error handling](/docs/client/invoke-and-stream#errors)). If every user hits the limit at once from behind a proxy, the server is counting the proxy's IP: set `trusted_proxies` on the server ([API server troubleshooting](#api-server)).

### Fix browser requests that fail while curl works

When the browser console shows "CORS error", "net::ERR_FAILED" or "Failed to fetch" but curl succeeds, the browser is blocking the response. Browsers enforce CORS, curl does not.

**Likely causes**

- The server's `ORIGINS` setting does not include the page's origin. The server default is `*`.
- Credentials are sent to a server that allows any origin. The server setting `CORS_ALLOW_CREDENTIALS` defaults to `true`, and in production the combination of `ORIGINS="*"` with credentials is refused at startup. A wildcard `ORIGINS` alone is also refused in production unless `STRICT_PRODUCTION_CHECKS=false`.
- The page is served over `https://` while the API is on `http://` (mixed content is blocked).
- The auth header never reaches the server because the token is missing in the client.

**Fix**

List explicit origins on the server, then open the browser DevTools Network tab and inspect the failing request and its preflight `OPTIONS` call. The response must carry `Access-Control-Allow-Origin` with your page's origin.

```bash
# Server environment: comma-separated origins, never * in production
export ORIGINS=https://my-app.com,https://www.my-app.com
```

Then configure the client with the token and, only if you rely on cookies, `credentials`.

```ts title="browser-client.ts"
import { TenxGraphClient } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'https://api.my-app.com', // same scheme (https) as the page
  authToken: 'your-jwt-token', // sent as a Bearer token
  credentials: 'include', // only needed when you use cookies
});
```

Do not expose long-lived tokens in browser code. See [Create a client](/docs/client#create-the-client) for auth options.

### Fix lost conversations and thread continuity

If each request feels like a new conversation, the server is not seeing the same thread or is not saving state. The server needs both the same `config.thread_id` on every call after the first and a checkpointer. The server picks the id of a new thread, so the client reads it from the first response.

**Likely causes**

- `thread_id` is missing from the second call onward, so each call starts a new thread.
- You sent an id you made up. By default the server refuses an id that does not exist with `404` (`NotFoundError`), the same as another user's thread. Omit `thread_id` on the first call and use the one the server returns.
- `thread_id` is nested in the wrong place. The API reads `config.thread_id` at the top level of `config`. A LangGraph style `config.configurable.thread_id` is not read.
- The server has no checkpointer, so nothing is persisted between calls.
- Reading a thread that does not exist returns `STORAGE_NOT_FOUND_000`.

**Fix**

Build messages with `Message.text_message`, omit `thread_id` on the first call, and reuse the returned `thread_id` for the rest of the conversation.

```ts title="thread-continuity.ts"
import { TenxGraphClient, Message } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });

// First call has no thread_id, so the server starts a thread and returns its id.
const first = await client.invoke([Message.text_message('My name is Sam.')]);
const threadId = first.thread_id;

// Second call reuses the same thread, so the agent can recall the name.
const result = await client.invoke([Message.text_message('What is my name?')], {
  config: { thread_id: threadId }, // top level of config
});
console.log(result.messages);
console.log(result.thread_id, result.meta.is_new_thread); // is_new_thread is false here
```

Check whether the server has a checkpointer with `graph()`. The response holds `data.info.checkpointer` (a boolean) and `data.info.checkpointer_type`.

```ts title="check-checkpointer.ts"
import { TenxGraphClient } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });
const graph = await client.graph();
console.log(graph.data.info.checkpointer, graph.data.info.checkpointer_type);
```

If `checkpointer` is `false`, configure one: see [Set up checkpointing](/docs/serve/data/checkpointing#set-up).

### Fix streaming that behaves differently from invoke

`invoke()` returns one result, while `stream()` yields chunks as the graph runs. When one works and the other does not, the cause is usually the endpoint, a parser that expects the wrong wire format, or a proxy that buffers or cuts long responses.

**Likely causes**

- Different routes: `invoke()` calls `POST /v1/graph/invoke`, `stream()` calls `POST /v1/graph/stream`.
- A hand-written parser expects SSE `data:` frames. The stream endpoint is sent with `Content-Type: application/x-ndjson`, and the client parses it as newline-delimited JSON chunks.
- A proxy buffers the response or times out long-lived connections.

**Fix**

Use the client methods, which parse the stream for you.

```ts title="stream-vs-invoke.ts"
import { TenxGraphClient, Message } from '10xgraph-client';

const client = new TenxGraphClient({ baseUrl: 'http://localhost:8000' });
const messages = [Message.text_message('Hello')];

// One response, after the graph finishes.
const result = await client.invoke(messages);
console.log(result.messages);

// Chunks as they are produced.
for await (const chunk of client.stream(messages)) {
  if (chunk.event === 'message') {
    console.log(chunk.message?.content);
  }
}
```

To isolate the transport from your client code, read the raw stream with curl. Each line of output should be one JSON object.

```bash
# --no-buffer prints chunks as they arrive
curl --no-buffer -X POST http://localhost:8000/v1/graph/stream \
  -H "Content-Type: application/json" \
  -d '{"messages": [{"role": "user", "content": [{"type": "text", "text": "Hello"}]}]}'
```

If curl streams but your app receives everything at once or loses the tail, a proxy is buffering or timing out. Disable response buffering and raise the read timeout for the stream route (for nginx, `proxy_buffering off` and a larger `proxy_read_timeout`). See [Stream responses](/docs/client/invoke-and-stream#stream) for chunk types.

### Fix WebSocket connection failures

`wsStream()` (turn-based, `/v1/graph/ws`) and `realtime()` (audio, `/v1/graph/live`) share the same auth and similar failure modes. Most failures are a missing WebSocket implementation, the wrong endpoint for the graph type, or an auth problem.

#### Provide a WebSocket implementation on Node 20

Browsers and Node 22 or later have a global `WebSocket`. On Node 20 the client reports that no WebSocket implementation is available. Install `ws` and pass it in.

```bash
npm install ws
```

```ts title="node-websocket.ts"
import WebSocket from 'ws';
import { TenxGraphClient, Message } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  authToken: 'your-jwt-token',
  webSocketImpl: WebSocket as never, // needed on Node 20
});

for await (const chunk of client.wsStream([Message.text_message('Hello')])) {
  console.log(chunk.event);
}
```

#### Read the WebSocket close code

When a socket closes right after opening, the numeric close code tells you why. These codes are set by the server in `/v1/graph/ws` and `/v1/graph/live`.

| Code | Endpoint | Cause | Fix |
|------|----------|-------|-----|
| 1008 | `/v1/graph/live` | The graph is not a live (realtime) agent. An `error` event with `code: 'not_live'` arrives first. | Use `stream()` or `wsStream()`. `graph()` shows the graph type. |
| 1008 | `/v1/graph/ws` | The graph is a live agent, or the token expired or was revoked after the socket opened. | Use `realtime()` for live agents, or refresh the token. |
| 1008 | Either | Not authorized for the requested `thread_id` (on `/live`, an error event with `code: 'THREAD_NOT_FOUND'` arrives first). | Check the token and that the thread belongs to that user. |
| 1003 | `/v1/graph/live` | The init frame was not valid JSON or not a JSON object. | Only relevant if you write the protocol by hand. The client sends valid frames. |
| 1013 | Either | Rate limit or `websocket.max_connections` cap exceeded (default 1000 per server process). | Back off and retry, or raise the cap in the server config. |
| 1011 | `/v1/graph/ws` | Unexpected server error. | Check the server logs. |

#### Send the token through the subprotocol

The bearer token never goes in the URL. In browsers it travels in the `Sec-WebSocket-Protocol` header as a subprotocol pair, and on Node the client also sets an `Authorization` header. This client sends the `10xgraph-bearer` subprotocol, so use a `10xgraph-api` with the same major.minor as the client. A 0.x server before the rename only knows `agentflow-bearer` and rejects the WebSocket handshake; upgrade the server.

If a reverse proxy strips `Sec-WebSocket-Protocol`, the browser handshake arrives without a token and is rejected. Configure the proxy to forward upgrade headers, including `Sec-WebSocket-Protocol`.

#### Tune realtime reconnection

`realtime()` reconnects automatically after an unexpected drop and resumes the same `thread_id`. `wsStream()` does not reconnect. The delay before attempt `n` is `min(baseDelay * 2^(n-1), maxDelay)` seconds. Defaults are `enabled: true`, `baseDelay: 0.5`, `maxDelay: 10` and `maxAttempts: 5`.

After `maxAttempts` failures the session emits a fatal `error` event with `code: 'reconnect_failed'`. No reconnect happens after you call `close()` or after any fatal error. Set `reconnect: { enabled: false }` to turn it off.

```ts title="realtime-reconnect.ts"
import { TenxGraphClient } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  authToken: 'your-jwt-token',
});

const session = client.realtime(
  { thread_id: 'voice-session-1' },
  { reconnect: { enabled: true, baseDelay: 1, maxDelay: 30, maxAttempts: 10 } }
);

session.on('reconnecting', (attempt) => console.log(`Reconnecting, attempt ${attempt}`));
session.on('reconnected', () => console.log('Reconnected'));
session.on('error', (e) => {
  if (e.fatal) console.log(`Giving up: ${e.code ?? e.message}`);
});

await session.ready; // resolves when the session is open
```

See [Realtime audio](/docs/client/media#realtime-audio) for sending and receiving audio.

### Error code quick reference

These codes appear in error responses the client surfaces as typed errors. The full catalog is in [Error codes](/docs/reference/error-codes).

| Error code | Meaning | Action |
|------------|---------|--------|
| `STORAGE_NOT_FOUND_000` | The thread or stored resource does not exist. | Check the `thread_id` and that a checkpointer is enabled. |
| `STORAGE_TRANSIENT_000` | A temporary storage failure, such as an unreachable database. | Retry after a short delay. |
| `VALIDATION_ERROR` | The request body failed validation (HTTP 422). | Check the message format and `config` shape against [Invoke and stream](/docs/client/invoke-and-stream). |
| `RATE_LIMIT_UNAVAILABLE` | The rate limiter's backend is unreachable and `fail_open` is `false` (HTTP 503, `Retry-After: 5`). | Retry after a short delay and restore the server's rate-limit Redis. See [Fix 429 responses](#fix-429-responses). |
| `RATE_LIMIT_EXCEEDED` | The server's rate limit is used up (HTTP 429). Arrives as `RateLimitError`. | Wait for the `Retry-After` interval, which the message also states, then retry. See [Fix 429 responses](#fix-429-responses). |

### Related pages

- [Create a client](/docs/client#create-the-client)
- [Invoke an agent](/docs/client/invoke-and-stream)
- [Stream responses](/docs/client/invoke-and-stream#stream)
- [Manage threads](/docs/client/threads-and-memory)
- [Client error handling](/docs/client/invoke-and-stream#errors)
- [API server troubleshooting](#api-server)
- [Set up checkpointing](/docs/serve/data/checkpointing#set-up)

### What you learned

- How to separate client problems from server problems with curl and `/ping`.
- Why CORS, `ORIGINS` and HTTPS decide whether browser requests succeed.
- Why `thread_id` belongs at the top level of `config`, and how to confirm a checkpointer exists.
- How `invoke()` and `stream()` differ on the wire and how to debug a stream.
- What each WebSocket close code means and how realtime reconnection behaves.


## Playground

When the hosted playground opened by `10xgraph dev` will not connect, fails silently, or shows a page as unavailable, the cause is usually the local API, the `backendUrl`, or a missing capability on your graph. This section lists each symptom with its likely causes and a fix, then a short checklist.

### How `10xgraph dev` works

```mermaid
flowchart LR
    A[10xgraph dev] --> B[Local API server starts]
    B --> C[Browser opens hosted playground]
    C --> D[Playground uses backendUrl]
    D --> E[Requests local API]
```

The playground is hosted externally. `10xgraph dev` does not run a separate local frontend.

### Issue: browser opens but playground cannot connect

**Symptoms**

- playground UI loads
- connection status is red or failed

**Likely causes**

- local API did not start correctly
- `backendUrl` points to the wrong host or port
- browser cannot reach the local API

**Fix**

- verify the server terminal shows a running API URL
- test that URL with `curl http://127.0.0.1:8000/ping` (use your own host and port)
- verify the browser URL contains the correct `backendUrl`

### Issue: "Your browser blocked the local server"

**Symptoms**

- the Connect page shows **Your browser blocked the local server**
- or the connection fails with `Connection failed ... (network or CORS)`
- the browser console shows `Permission was denied for this request to access the `loopback` address space`
- `curl http://127.0.0.1:8000/ping` works from the terminal

**Cause**

Chrome's Local Network Access blocks a public page (`https://play.10xgraph.com`) from calling your machine until you allow it. Chrome has two separate permissions, one for your own machine (loopback: `localhost`, `127.0.0.1`; Permissions API name `loopback-network`) and one for the local network (`local-network`). For `10xgraph dev` on `127.0.0.1` the loopback one must be Allowed.

**Fix**

1. Click the site settings icon left of the address bar.
2. Set the local network or loopback access entry to Allow. Chrome may label it differently by version; both permissions show in the site settings.
3. Reload the playground and click Try again.
4. If it still fails, confirm the playground origin is in the server's `ORIGINS`. The API answers the private-network preflight only for listed origins.

See [Allow the playground to reach your local server](/docs/serve/run#playground).

### Issue: playground loads but requests fail silently

**Symptoms**

- UI appears connected
- sending a message does not work or stalls

**Likely causes**

- graph invocation is failing server-side
- auth or CORS behavior blocks the request
- the graph is slow or looping unexpectedly

**Fix**

- inspect browser devtools network panel
- inspect API logs in the terminal running `10xgraph dev`
- test the same request against the API directly with curl

### Issue: every page says you are not connected

**Symptoms**

- the playground opens on the Connect page
- Chat, Live, and the Inspect pages refuse to do anything

**Cause**

- there is no active connection. The playground is connect-first by design: `/` is the Connection page, and the other routes need an active backend before they will load anything.

**Fix**

- open Connect (`/`), confirm the backend URL, pick the auth mode that matches the server's `10xgraph.json`, and connect
- `10xgraph dev` pre-fills the URL, so this usually means the connection attempt failed rather than that it was never made. Check the capability chips and the error shown on the Connect page

### Issue: the Live page will not start a session

**Symptoms**

- the Live page shows "Live not available for this agent" instead of a session
- or it shows "Not connected" with a button back to Connect

**Cause**

- the connected graph is not a realtime agent. The playground derives a `live` capability chip from `info.is_realtime` in `GET /v1/graph` and gates the page on it, rather than opening a socket that `/v1/graph/live` would close with code `1008` for a non-live graph.

**Fix**

- connect an agent whose graph is rooted at a live agent (for example a Gemini live model)
- for a turn-based graph, use Chat instead. The reverse gate also exists: connect a live agent and the **Chat** page refuses, because `WS /v1/graph/ws` rejects a realtime graph (close code `1008`) and points you to `/v1/graph/live`

### Issue: the microphone does not work on the Live page

**Symptoms**

- tapping the mic shows "Microphone unavailable" or a similar error
- no browser permission prompt appears

**Likely causes**

- the permission prompt was denied, so `getUserMedia` rejects
- the page is not in a secure context. `getUserMedia` requires HTTPS or `localhost`
- another application holds the microphone

**Fix**

- re-allow microphone access for the site in the browser's site settings and reload
- access the playground over `localhost` or HTTPS
- close whatever else is using the mic

Denial is handled, not fatal: the session stays open and the turn is ended cleanly, so you can grant permission and tap the mic again.

### Issue: the paperclip in the chat composer does nothing

**Cause**

- file attachments are not implemented in the playground. The paperclip button in the chat composer is inert, and the **Files** page in the rail is a placeholder marked "Soon".

**Fix**

- there is no playground workaround. File upload works over the API and the TypeScript client; see [How to send images and documents](/docs/client/media)

### Issue: an Inspect page is empty

**Symptoms**

- Thread Inspector lists nothing
- Observability says no runs were captured
- Memory Inspector is empty

**Likely causes**

- Thread Inspector and the checkpoint views need the graph to be compiled with a checkpointer
- Observability reads the active thread, and shows a placeholder until a run has been recorded for it
- Memory Inspector needs a store configured on the server

**Fix**

- check the capability chips on the connection bar: `checkpointer` and `store` report what the backend actually has
- send a message in Chat first, then open Observability for that thread

### Issue: mixed-content or browser security warnings

**Symptoms**

- browser warns about insecure content
- playground is HTTPS, backend is HTTP, and browser blocks requests

**Cause**

- hosted playground is secure, but your backend URL may not be treated as safe in that browser/network context

**Fix**

- use a local setup that your browser allows for development
- if sharing with others, deploy the API behind HTTPS rather than relying on local HTTP access

### Issue: connection works locally but not when sharing the URL

**Symptoms**

- you can use the playground on your machine
- another user cannot connect using the shared playground URL

**Likely cause**

- the backend URL points at your localhost or a private network address only your browser can reach

**Fix**

- deploy the API to a reachable HTTPS endpoint
- share a playground URL that uses the deployed `backendUrl`

### Verification checklist

1. run `10xgraph dev --host 127.0.0.1 --port 8000`
2. confirm the server terminal shows the local API URL
3. run `curl http://127.0.0.1:8000/ping`
4. confirm the browser URL contains the same host and port in `backendUrl`
5. connect on the Connect page and check the capability chips
6. send a simple test message in Chat

### Related docs

- [Open the Playground](/docs/serve/run#playground)
- [API Server Troubleshooting](#api-server)

### What you learned

- How to troubleshoot the hosted playground by separating browser connectivity from API health.
- Why `10xgraph dev` is a testing path and not a separate frontend runtime.
- That the playground is connect-first, and that Live, Chat, and the Inspect pages gate themselves on capabilities read from `GET /v1/graph`.
- That file attachments are not implemented in the playground yet.

## Before you report an issue

To get help effectively, reproduce the problem with the smallest possible agent and `10xgraph.json` file. Gather:

- Python version (3.12 or newer is required)
- Installed version of `10xgraph` (run `pip show 10xgraph`)
- Installed version of `10xgraph-api` if you are using the server (run `pip show 10xgraph-api`)
- The full error message or error code
- Steps to reproduce starting from a fresh environment

Remove all secrets, API keys and file paths before sharing anything publicly.

## How to report an issue

Check the [GitHub issues](https://github.com/10xGraph/10xGraph/issues) first. Your problem may already have a fix, workaround or explanation. If not, open a new issue with the minimal reproduction case, the versions listed above, what you expected and what actually happened.

For security problems, do not file a public issue. Follow the [security policy](/docs/project/security) instead.

For other help, see the [support page](/docs/project#getting-help).
