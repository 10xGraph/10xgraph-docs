---
title: Observability
seoTitle: "Observability: logs, metrics and traces"
description: "Logs, metrics and traces for a 10xGraph server: JSON logs and levels, Sentry, Prometheus and Grafana metrics, and spans for OTLP, Phoenix, Logfire, LangSmith."
section: "Serve & operate"
group: "Observability"
order: 400
updated: "2026-12-23"
---

Observability covers what a running 10xGraph server and its graphs emit: logs and server telemetry, metrics for Prometheus and Grafana, traces sent to OTLP, Phoenix, Logfire or LangSmith, and events forwarded to message brokers.

## In this section

- [Events and observability](/docs/serve/observability/events): How events, traces and metrics fit together.
- [Logs and server telemetry](#logs): Set up structured logging, metrics collection, error tracking with Sentry, and inspect runs via the observability API.
- [Prometheus and Grafana](#metrics): Export request, task and LLM metrics from the 10xGraph API server and worker to Prometheus or Grafana, by OTLP push or by scrape.
- [AI tracing](#traces): Send graph, node, LLM and tool spans to an OTLP endpoint, Arize Phoenix, Logfire or LangSmith, from Python or the server.
- [Publishers (Kafka, Redis, RabbitMQ)](/docs/serve/observability/events#publishers): Forward structured events to observability systems using Redis, Kafka, RabbitMQ and more.

<a id="logs"></a>
## Logs and server telemetry

The API server writes application logs to stdout with a request id. Metrics are off until you add a `metrics` block to `10xgraph.json`. The audit log, Sentry and tracing are optional.

### Application logs

The API server writes its application logs to stdout, with secrets redacted (`LOG_REDACT_SECRETS`, on by default). `LOG_LEVEL` is the content switch: message text appears only at `DEBUG`, and `INFO` logs ids only. See [What the framework redacts, and what is yours](/docs/serve/observability/events#what-the-framework-redacts-and-what-is-yours). Each request gets an id, returned in the `X-Request-ID` response header and attached to the log lines of that request.

Set `LOG_FORMAT=json` to write every log line as one JSON object (`ts`, `level`, `logger`, `message`, plus `request_id`, `transport` and `user_id` when known and `exc_info` for an exception). The default is `text`. Use `json` in production so your log pipeline can parse and index the lines. `10xgraph build` sets `LOG_FORMAT=json` in the generated Dockerfile, Compose file and Kubernetes manifest.

```bash
LOG_FORMAT=json
LOG_LEVEL=INFO
```

#### Log levels

Core and the API follow one rule for levels.

| Level | What it carries | Volume |
|---|---|---|
| `DEBUG` | Everything needed to follow a run: each step, node (with duration), route and why it was taken, interrupts, saves, state loads (cache, Postgres or new thread), LLM calls (start, end, duration, finish reason, tokens), tool calls (start, end, status), ToolGuard decisions, and per-request API lines (run request, thread lock, idempotency, RBAC decisions, WebSocket sessions, job enqueue, start and end). Message text, tool arguments and model output appear only here. | As much as useful |
| `INFO` | Once per process or per run: the `Started:` summary and shutdown (API), setup lines with the settings in force (checkpointer, store, publishers; no URLs or credentials), `Graph run started` and `Graph run ended`, rare events (fallback model, crash recovery, stop), and refusals tied to limits (rate limit, request size, run and connection caps, busy thread). | About two lines per run |
| `WARNING` | The framework fell back, retried, dropped or ignored something and went on, such as a model retry, an open Redis breaker or a publisher drop. Auth refusals while the [audit log](/docs/serve/security/audit-log) is off. | Only when you should know |
| `ERROR` | A run, request, job or save failed. A 5xx carries the traceback. | Real failures only |

Handled 4xx errors log at `DEBUG`. Per-token and per-chunk lines are never logged; the chunk count goes in the run-end line.

#### One run at INFO and at DEBUG

At `INFO`, a run writes two core lines. The examples use the core library's own text format (the server's text format differs; see `LOG_FORMAT`); ids are made up:

```text
[2026-11-30 10:12:01,402] INFO tenxgraph.graph [run=r_8f2 thread=t_41 node=-]: Graph run started: thread_id=t_41, streaming=False, input_messages=1
[2026-11-30 10:12:03,118] INFO tenxgraph.graph [run=r_8f2 thread=t_41 node=-]: Graph run ended: thread_id=t_41, status=completed, steps=3, last_node=MAIN, duration=1.72s
```

`status` is `completed`, `interrupted`, `stopped`, `cancelled` or `failed`. At `DEBUG` the same run also shows the steps between them, with the message formats from the code:

```text
DEBUG tenxgraph.graph [run=r_8f2 thread=t_41 node=-]: Step 1 of 25: entering node 'MAIN'
DEBUG tenxgraph.agent [run=r_8f2 thread=t_41 node=MAIN]: LLM call start: provider=openai, model=gpt-4o, messages=2, tools=1, stream=False
DEBUG tenxgraph.agent [run=r_8f2 thread=t_41 node=MAIN]: LLM call ended: model=gpt-4o, duration=640ms, status=ok, finish_reason=tool_calls, ...
DEBUG tenxgraph.graph [run=r_8f2 thread=t_41 node=MAIN]: Node 'MAIN' ended: status=ok, duration=0.652s
DEBUG tenxgraph.graph [run=r_8f2 thread=t_41 node=-]: Route 'MAIN' -> 'TOOL': condition returned TOOL
DEBUG tenxgraph.graph.tool_node [run=r_8f2 thread=t_41 node=TOOL]: Executing tool 'get_weather' with 1 arguments
DEBUG tenxgraph.graph.tool_node [run=r_8f2 thread=t_41 node=TOOL]: Tool 'get_weather' ended: duration=12ms, status=ok
```

Every core record carries `run_id`, `thread_id`, `user_id` and `node`. The text format shows run, thread and node; the JSON format adds `user_id`.

#### Raise one area to DEBUG

Every core logger lives under `tenxgraph`, so stdlib levels work per area. In your own code:

```python
import logging

logging.getLogger("tenxgraph.checkpointer").setLevel(logging.DEBUG)
```

A child logger such as `tenxgraph.checkpointer.pg` follows its parent unless you set it. In the API server, `LOG_LEVEL` sets the level for the API loggers and for the core `tenxgraph` loggers together, so `LOG_LEVEL=DEBUG` shows core and API detail at once. The server's console handler is set to `LOG_LEVEL` too, so a single logger cannot go below it there; set `LOG_LEVEL=DEBUG` for the whole process, or raise one area in your own process as above.

#### Logger names

| Logger | Covers |
|---|---|
| `tenxgraph.graph` | Run loop, routing, nodes, compile |
| `tenxgraph.agent`, `tenxgraph.llm` | Agent and LLM calls, retries, fallback, rate limiter |
| `tenxgraph.graph.tool_node` | Tool execution, ToolGuard, MCP calls |
| `tenxgraph.state` | State load and merge, summaries |
| `tenxgraph.checkpointer`, `.pg`, `.sqlite` | Checkpointers |
| `tenxgraph.store`, `tenxgraph.store.pgvector` | Stores and PgVectorStore |
| `tenxgraph.publisher`, `tenxgraph.trace_export` | Event publishers and trace export |
| `tenxgraph.media` | Media storage, resolving and offload |
| `tenxgraph.realtime` | Realtime sessions |
| `tenxgraph.authz` | Permission checks in core |
| `tenxgraph.prebuilt.*` | Prebuilt agents |
| `10xgraph-api`, `tenxgraph_api` | API server, app lifecycle, auth, errors, rate limit, concurrency |
| `tenxgraph_api.jobs` | Background jobs, workers and the scheduler |
| `tenxgraph_api.media` | API media routes |
| `tenxgraph_api.audit` | The audit log sink |

#### What each level shows about people

- `DEBUG` shows content on purpose, so you can check a run: message text, tool arguments, model output, thread names and file names. Treat `DEBUG` logs as containing personal data.
- `INFO`, `WARNING` and `ERROR` carry ids, types, counts and durations, not that content. One exception: a tool denied by policy logs a `WARNING` with the tool name, the policy reason and the user id.
- Use `LOG_LEVEL=INFO` or higher in production and `DEBUG` only while you debug.
- The user id does not depend on the level. It follows `observability.user_id_mode` (`raw`, `hash` or `mask`) in the `user_id` field of every JSON record, in the API auth `WARNING` lines and in the API `DEBUG` lines that name a user. Some core `DEBUG` lines put a user id in the message text (checkpointer thread lines, `Permission ... denied for user`); core does not know the API's mode, so those are raw. The core `INFO` run lines carry the thread id, not the user id.
- Secrets are masked at every level unless `LOG_REDACT_SECRETS=false`.
- The [audit log](/docs/serve/security/audit-log) is separate and always keeps the real `user_id`.

See [What the framework redacts, and what is yours](/docs/serve/observability/events#what-the-framework-redacts-and-what-is-yours) for the full list.

Ship stdout to storage you retain and protect (Docker or Kubernetes logging, Fluent Bit, Vector, a SIEM). 10xGraph does not store logs. For a record of who accessed or changed which data, turn on the [audit log](/docs/serve/security/audit-log).

To configure logging in your own process (outside the server), see [Logging and secret redaction](/docs/reference/python/runtime-utilities#logging-and-secret-redaction).

### Metrics from OTEL_ENABLED

When `OTEL_ENABLED=true`, the API and the background worker do this for you: they install a `MeterProvider` that exports to `OTEL_EXPORTER_OTLP_ENDPOINT` (the console when it is unset outside production) and call `setup_otel_metrics()`, so the metrics below, and the task metrics in [background tasks](/docs/serve/jobs#worker), reach your collector along with the traces. To export metrics to Prometheus or Grafana without the legacy settings, use the `metrics` block instead. See [Metrics with Prometheus and Grafana](#metrics). When the block is enabled, it owns metrics and this path sends traces only.

The in-process metrics API (`counter`, `timer`, `snapshot`, `setup_otel_metrics`) is in [Metrics instrumentation](/docs/reference/python/runtime-utilities#metrics-instrumentation).

#### Framework-instrumented metrics

The 10xGraph framework automatically records these:

The `tool` attribute is the tool name only when the node can run that tool. A name the model made up is recorded as `"unknown"`, so unknown names cannot create new series.

| Metric | Type | Attributes |
|---|---|---|
| `tenxgraph.node.executions` | counter | `node` |
| `tenxgraph.node.errors` | counter | `node` |
| `tenxgraph.node.timeouts` | counter | `node` |
| `tenxgraph.node.stopped` | counter | `node` |
| `tenxgraph.node.duration` | timer | `node`, `outcome` |
| `tenxgraph.tool.calls` | counter | `node`, `tool` |
| `tenxgraph.tool.errors` | counter | `node`, `tool` |
| `tenxgraph.tool.timeouts` | counter | `node`, `tool` |
| `tenxgraph.tool.duration` | timer | `node`, `tool`, `outcome` |
| `tenxgraph.llm.duration` | timer | `provider`, `model`, `status` |
| `tenxgraph.llm.tokens` | counter | `provider`, `model`, `type` |
| `background_task_manager.tasks_created` | counter | - |
| `background_task_manager.tasks_completed` | counter | - |
| `background_task_manager.tasks_failed` | counter | - |
| `background_task_manager.tasks_dropped` | counter | - |
| `background_task_manager.tasks_cancelled` | counter | - |
| `background_task_manager.tasks_timed_out` | counter | - |
| `pg_checkpointer.save_state.attempts` | counter | - |
| `pg_checkpointer.save_state.success` | counter | - |
| `pg_checkpointer.save_state.error` | counter | - |
| `pg_checkpointer.save_state.conflict` | counter | - |
| `pg_checkpointer.save_state.duration` | timer | - |
| `pg_checkpointer.save_checkpoint.attempts` | counter | - |
| `pg_checkpointer.save_checkpoint.success` | counter | - |
| `pg_checkpointer.save_checkpoint.error` | counter | - |
| `pg_checkpointer.save_checkpoint.conflict` | counter | - |
| `pg_checkpointer.save_checkpoint.duration` | timer | - |
| `pg_checkpointer.save_state_cache.duration` | timer | - |
| `tenxgraph.publish.duration` | timer | `publisher` |
| `tenxgraph.publish.batches` | counter | `publisher` |
| `tenxgraph.publish.events` | counter | `publisher` |
| `tenxgraph.publish.dropped` | counter | `publisher` |

`pg_checkpointer.save_state.conflict` counts optimistic-concurrency rejections. `background_task_manager.tasks_dropped` counts events shed under backpressure.

`tenxgraph.publish.*` come from the Kafka, Redis and RabbitMQ publishers, which batch events. `tenxgraph.publish.dropped` counts events dropped because the publisher queue was full, so a rising value means the broker is slower than your event rate. `tenxgraph.publish.duration` times one batch for those publishers and one send for the others. `pg_checkpointer.save_state_cache.duration` times one state-cache write to Redis.

A trace backend that is down logs once, not once per batch: the `tenxgraph.trace_export` logger writes one WARNING naming the endpoint when exports start failing and one INFO when they recover. Other observability failures are logged at debug level and never propagate to the caller: a misconfigured exporter does not crash the API.

### Error tracking with Sentry

Sentry is optional. Install the extra:

```bash
pip install "10xgraph-api[sentry]"
```

Configure Sentry via environment variables:

| Variable | Default | Description |
|---|---|---|
| `SENTRY_DSN` | (none) | Sentry DSN. When unset or empty, Sentry is disabled. |
| `SENTRY_TRACES_SAMPLE_RATE` | 0.1 | Share of requests to trace (0.0 to 1.0). Higher rates incur tracing costs. |
| `SENTRY_PROFILES_SAMPLE_RATE` | 0.0 | Share of traces to profile (0.0 to 1.0). Profiling is expensive; 0.0 disables it. |

Example `.env` file:

```bash
SENTRY_DSN="https://key@sentry.io/project-id"
SENTRY_TRACES_SAMPLE_RATE=0.1
SENTRY_PROFILES_SAMPLE_RATE=0.01
```

When the API starts, Sentry initialization is best-effort: if the SDK is not installed or DSN is invalid, a warning is logged and the server continues. Only HTTP 5xx status codes are reported to Sentry; client errors (4xx) are not, preventing floods of validation error events. The error handlers log a handled 4xx at DEBUG (method, path, status, error code) without a traceback, and a 5xx as ERROR with the traceback. Only ERROR logs become Sentry events; warnings and info lines stay breadcrumbs. Request bodies are never sent to Sentry (`max_request_body_size="never"`), nor are local variables or default PII. Log text, exception values and request URLs go through the same secret redaction as stdout (`before_breadcrumb` and `before_send`), and `user_id` follows `observability.user_id_mode`. `LOG_REDACT_SECRETS=false` turns the secret redaction off in Sentry too. Message text still reaches Sentry if you log it, so keep `LOG_LEVEL` at `INFO` or above.

### The observability API endpoint

`GET /v1/observability/{thread_id}` rebuilds a run trace for a thread. It backs the playground's Run trace page and records nothing with `MODE=production`.

Query the latest run in a thread:

```bash
curl -H "Authorization: Bearer $TOKEN" \
  http://localhost:8000/v1/observability/thread-42
```

Or request a specific run:

```bash
curl -H "Authorization: Bearer $TOKEN" \
  "http://localhost:8000/v1/observability/thread-42?run_id=run_01ARZ3NDEKTSV4RRFFQ69G5FAV"
```

The response is wrapped in the standard envelope; `data` holds the thread's run list and the selected run's trace:

```json
{
  "data": {
    "thread_id": "thread-42",
    "run_count": 3,
    "run_ids": ["run_a", "run_b", "run_c"],
    "run": {
      "run_id": "run_c",
      "thread_id": "thread-42",
      "status": "done",
      "started_at": 1791469982.421,
      "finished_at": 1791469983.944,
      "duration_ms": 1523.0,
      "spans": [
        {
          "id": "s1",
          "name": "node: agent",
          "kind": "node",
          "parent": "root",
          "start_ms": 0.0,
          "duration_ms": 1420.0,
          "model": null,
          "input_tokens": null,
          "output_tokens": null
        }
      ],
      "events": [
        {
          "id": "e1",
          "type": "message",
          "node": "agent",
          "offset_ms": 1400.0,
          "summary": "assistant message"
        }
      ],
      "usage": {
        "prompt_tokens": 250,
        "completion_tokens": 89,
        "reasoning_tokens": 0,
        "total_tokens": 339
      },
      "llm_calls": 1,
      "tool_calls": 0,
      "iterations": 1
    }
  },
  "metadata": {}
}
```

`status` is one of `running`, `done`, `error` or `stopped`. Span `kind` is `root`, `node`, `llm` or `tool`. Event `type` is `message`, `updates`, `state`, `error` or `result`.

This endpoint is a development tool built for the playground's Run trace page. The traces come from an in-memory, process-local store that the server creates only when `MODE` is not `production`. With `MODE=production`, which the generated Docker files set, the store is never created: nothing is recorded, and the endpoint returns an empty result with `enabled: false` and `reason: "disabled_in_production"`. Other reasons are `store_unavailable` and `no_runs`. Use OTEL, LangSmith, Logfire or another publisher for production tracing. When enabled, it keeps at most 200 threads, 20 runs per thread and 2000 records per run, and a restart clears it. It is not a durable tracing backend. When no run exists for a thread, `run` is `null` and the endpoint still returns 200. It requires the `graph:read` permission, and with auth on the thread is read through the caller's scope, so a user can read traces only for their own threads by default. See [authorization](/docs/serve/security/auth) for how to set up access control.

The TypeScript client wraps this endpoint as `client.observability(threadId, runId?)`.

For spans sent to an OTLP endpoint, Phoenix, Logfire or LangSmith, see [Send AI traces](#traces). For Prometheus and Grafana, see [Metrics with Prometheus and Grafana](#metrics).

### What is in your traces

Spans carry `user_id`, `thread_id` and `run_id`. Set `"observability": {"user_id_mode": "hash"}` (or `"mask"`) in `10xgraph.json` to change how the user id appears. It applies to the server's OTEL publisher, for the `observability` block and for `OTEL_ENABLED`, and to the JSON log `user_id` field, the auth WARNING lines and Sentry. The audit log keeps the real id. `observability.level` defaults to `full`, which puts prompts, completions, tool I/O and graph state on spans; `standard` drops prompts, completions and tool I/O and keeps graph state on Phoenix node spans only, and `spans` carries neither. At `spans` errors carry only the exception type. Graph state never reaches plain OTLP, Logfire or LangSmith spans. See [What is in your traces and events](/docs/serve/observability/events#what-is-in-your-traces-and-events).

### Related docs

- [Send AI traces](#traces)
- [Authentication and authorization](/docs/serve/security/auth)
- [Production checklist](/docs/serve/deploy/production-checklist)
- [Logging utilities reference](/docs/reference/python/runtime-utilities)
- [Metrics and publishers reference](/docs/reference/python/publishers)

<a id="metrics"></a>
## Metrics with Prometheus and Grafana

The API server and the background worker can export metrics: request rate and latency, task throughput, node and tool timing, and LLM latency and token use. You turn this on with the `metrics` block in `10xgraph.json`. It is separate from AI tracing, which sends spans to Logfire, LangSmith, Phoenix or an OTLP endpoint.

| | AI tracing (`observability`) | Metrics (`metrics`) |
|---|---|---|
| What it carries | Graph, node, LLM and tool spans | Request rate, latency percentiles, errors, task throughput, LLM latency and tokens |
| Where it goes | Logfire, LangSmith, Phoenix, any OTLP trace endpoint | Prometheus (OTLP push or scrape), Grafana Cloud, an OpenTelemetry Collector |
| What it never carries | Metrics, HTTP request spans | AI traces |

A ready Grafana dashboard and a Docker Compose stack (Prometheus, Grafana and an example setup) are in the [`examples/observability`](https://github.com/10xGraph/10xgraph-api/tree/main/examples/observability) folder of the 10xgraph-api repository.

### Install

```bash
pip install '10xgraph-api[metrics]'
```

The `metrics` extra installs the OpenTelemetry SDK, the FastAPI instrumentation, the OTLP HTTP exporter, the Prometheus exporter and `prometheus-client`. If a package is missing, the server logs a warning with this install command and runs without metrics.

### Configure the metrics block

```json
{
  "metrics": {
    "enabled": true,
    "export": "otlp",
    "otlp": { "endpoint": "http://collector:4318" },
    "prometheus": { "path": "/metrics", "worker_port": 9464 },
    "latency_buckets_ms": [50, 100, 250, 500, 1000, 2500, 5000, 10000, 30000, 60000, 120000]
  }
}
```

Every key, with types and defaults, is in the [configuration reference](/docs/reference/api-cli/configuration#metrics). `export` is required when `enabled` is `true`. The scrape `path` must start with `/`, must not be `/` and must not match an API route; the server refuses to start and names the clashing route.

Unknown keys inside `metrics` are config errors. The config editor (`10xgraph config`) edits the same block under "Export metrics".

### Option A: Push with OTLP

The server pushes metrics over OTLP HTTP at a fixed interval (60 seconds by default, set with the standard `OTEL_METRIC_EXPORT_INTERVAL`, in milliseconds). Point it at an OpenTelemetry Collector, Grafana Alloy or Grafana Cloud:

```json
{
  "metrics": {
    "enabled": true,
    "export": "otlp",
    "otlp": { "endpoint": "http://collector:4318" }
  }
}
```

Prometheus can also take the push directly. Start it with `--web.enable-otlp-receiver` and use its OTLP base URL:

```json
{
  "metrics": {
    "enabled": true,
    "export": "otlp",
    "otlp": { "endpoint": "http://prometheus:9090/api/v1/otlp" }
  }
}
```

The Prometheus OTLP receiver has no authentication by default, so keep it on a private network.

Send credentials with the standard environment variable, never in the config file:

```bash
export OTEL_EXPORTER_OTLP_HEADERS="authorization=Bearer your-token"
```

Push works with any number of processes. Each process (every gunicorn worker, every TaskIQ worker) has its own `service.instance.id`, made of the host name and the process id, so their pushes do not overwrite each other. Prometheus turns that id into a `service_instance_id` label only when it is configured to promote it (`otlp: promote_resource_attributes: [service.instance.id]` in `prometheus.yml`; the example stack sets it). The `job` label is the process's `OTEL_SERVICE_NAME`, so give the API and the worker different values, for example `tenxgraph-api` and `tenxgraph-worker`, to tell them apart. Use push when you run `WEB_CONCURRENCY` above 1 or several TaskIQ worker processes.

### Option B: Scrape with Prometheus

```json
{
  "metrics": {
    "enabled": true,
    "export": "prometheus",
    "prometheus": { "path": "/metrics", "worker_port": 9464 }
  }
}
```

- The API serves the registry at `metrics.prometheus.path` on the API port.
- The worker serves it on `metrics.prometheus.worker_port`.

Example Prometheus scrape config:

```yaml
scrape_configs:
  - job_name: 10xgraph-api
    static_configs:
      - targets: ["api:8000"]
  - job_name: 10xgraph-worker
    static_configs:
      - targets: ["worker:9464"]
```

One scrape reads one process. The server logs a warning at start when `WEB_CONCURRENCY` is above 1 (an INFO line otherwise). With several gunicorn workers, a scrape hits whichever worker answers, so the numbers are partial. The worker's port can be bound by one process only: when TaskIQ starts more than one worker process, the others log a warning that the port is not available and are not scraped. In both cases use [Option A](#option-a-push-with-otlp), or run a single process.

The scrape route needs no token and is not subject to rate limiting or the trusted-host check, so Prometheus can reach it by pod IP or service name. Keep it on the private network and do not expose it through your public ingress.

### Metric reference

Names below are as Prometheus shows them. OpenTelemetry names turn dots into underscores, add the unit as a suffix (`_seconds`, `_milliseconds`) and add `_total` to counters. A histogram also has `_bucket`, `_sum` and `_count` series.

| Prometheus name | Type | Labels | What it measures |
|---|---|---|---|
| `http_server_request_duration_seconds` | histogram | `http_route`, `http_request_method`, `http_response_status_code` | API request duration. `http_route` is the route template, such as `/v1/threads/{thread_id}` |
| `http_server_active_requests` | gauge | `http_request_method`, `url_scheme` | Requests in flight |
| `tenxgraph_node_executions_total` | counter | `node` | Node runs |
| `tenxgraph_node_errors_total` | counter | `node` | Node errors |
| `tenxgraph_node_timeouts_total` | counter | `node` | Node timeouts |
| `tenxgraph_node_stopped_total` | counter | `node` | Nodes that were stopped |
| `tenxgraph_node_duration_milliseconds` | histogram | `node`, `outcome` | Node duration |
| `tenxgraph_tool_calls_total` | counter | `node`, `tool` | Tool calls. A tool name the node cannot run is recorded as `unknown` |
| `tenxgraph_tool_errors_total` | counter | `node`, `tool` | Tool errors |
| `tenxgraph_tool_timeouts_total` | counter | `node`, `tool` | Tool timeouts |
| `tenxgraph_tool_duration_milliseconds` | histogram | `node`, `tool`, `outcome` | Tool duration |
| `tenxgraph_llm_duration_milliseconds` | histogram | `provider`, `model`, `status` | LLM call duration. `status` is `success` or `error` |
| `tenxgraph_llm_tokens_total` | counter | `provider`, `model`, `type` | Tokens used. `type` is `input` or `output` |
| `tenxgraph_task_runs_total` | counter | `task`, `status` | Background task runs. `status` is `queued`, `success`, `failure` or `cancelled`. The API process counts `queued` when it enqueues a task; the worker counts the rest |
| `tenxgraph_task_duration_milliseconds` | histogram | `task` | Background task duration, once per attempt |

The framework also records checkpointer, publisher (`tenxgraph.publish.duration`, `tenxgraph.publish.dropped`), background-task-manager and run-recovery metrics. See [Observability](#framework-instrumented-metrics) for the full list. Task metrics are described in [Background tasks](/docs/serve/jobs#worker).

The names are the same whether Prometheus scrapes the exporter or receives the push through its OTLP receiver (directly or through a collector). HTTP also exports `http_server_request_body_size_bytes_*` and `http_server_response_body_size_bytes_*`, and Prometheus adds a `target_info` series with the resource attributes.

### Example queries

p95 request latency by route, without the streaming route:

```text
histogram_quantile(0.95,
  sum by (le, http_route) (
    rate(http_server_request_duration_seconds_bucket{http_route!="/v1/graph/stream"}[5m])
  )
)
```

Share of requests that return a 5xx status:

```text
sum(rate(http_server_request_duration_seconds_count{http_response_status_code=~"5.."}[5m]))
/
sum(rate(http_server_request_duration_seconds_count[5m]))
```

Task failure rate:

```text
sum by (task) (rate(tenxgraph_task_runs_total{status="failure"}[5m]))
/
sum by (task) (rate(tenxgraph_task_runs_total{status=~"success|failure"}[5m]))
```

LLM p95 latency by model:

```text
histogram_quantile(0.95,
  sum by (le, model) (rate(tenxgraph_llm_duration_milliseconds_bucket[5m]))
)
```

Tokens per minute by model and type:

```text
sum by (model, type) (rate(tenxgraph_llm_tokens_total[5m])) * 60
```

### Latency buckets

One setting, `metrics.latency_buckets_ms`, sets the buckets of every duration histogram. HTTP histograms use seconds, so the same bounds are divided by 1000 for them. A percentile can only be as precise as the buckets around it, so put bounds near the latencies you alert on. Fewer buckets mean fewer series.

### Streaming routes

A streaming request counts as one request for its whole life. `/v1/graph/stream` (and a WebSocket session) can last minutes, which pushes the p95 of any panel that includes it. Exclude the streaming routes from latency panels, as in the first query above, and chart them separately.

### Shutdown flush

On shutdown, the last step of the API and the worker is to push the final metrics and flush AI spans. Each is bounded to 5 seconds, and a timeout logs a warning instead of blocking shutdown. With a collector that does not answer, the process can still take up to the exporter timeout (10 seconds) to exit, after your leases and connections are released. Give your container stop grace period at least that long.

### Use it with the legacy OTEL_ENABLED settings

`OTEL_ENABLED=true` with `OTEL_EXPORTER_OTLP_ENDPOINT` still works as before: traces and metrics over OTLP gRPC. When the `metrics` block is enabled, it owns metrics. The legacy path then keeps sending traces only, and the server logs that metrics come from the metrics block. See [Server observability](#metrics-from-otel_enabled).

The server adds `http` to `OTEL_SEMCONV_STABILITY_OPT_IN` (keeping any other values you set, and leaving `http` or `http/dup` alone) to get the stable HTTP metric names used above. OpenTelemetry reads that variable once. If another library initialised instrumentation first, the server logs a warning that the HTTP metrics use the older names and units; set the variable in the environment to fix it.

### Troubleshooting

**No metrics appear and the log says packages are missing.** Run `pip install '10xgraph-api[metrics]'`.

**The server fails at start with a metrics error.** `export` is required when `enabled` is `true`, and `export: "otlp"` needs `metrics.otlp.endpoint`, `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` or `OTEL_EXPORTER_OTLP_ENDPOINT`. A `metrics.prometheus.path` that matches an API route (such as `/ping`) also stops the start.

**Numbers are too low or jump around with scrape.** A scrape sees one process. Switch to OTLP push.

**The worker logs "Metrics port 9464 is not available".** More than one worker process tried to bind the port. Use OTLP push or run the worker with `--workers 1`.

**Push fails.** Check the endpoint accepts metrics at `/v1/metrics`. For Prometheus, check it runs with `--web.enable-otlp-receiver` and that the URL ends in `/api/v1/otlp`. Set `OTEL_EXPORTER_OTLP_HEADERS` if the receiver needs a token.

**Route label is empty.** Requests that match no route (a 404, for example) have no `http_route` label. The example dashboard shows them as "(unmatched)".

**Another MeterProvider was installed.** If `opentelemetry-instrument`, Logfire or another module set the global provider first, the server logs a warning. 10xGraph and HTTP metrics still use the `metrics` block; other libraries use the other provider.

### See also

- [Send AI traces](#traces): AI traces to a collector, Tempo, Jaeger, Phoenix, Logfire or LangSmith.
- [Server observability](#logs): logs, the legacy OTEL path, Sentry error tracking and the framework metric list.
- [Background tasks](/docs/serve/jobs#worker): task metrics and the worker.
- [Configure the API server](/docs/reference/api-cli/configuration): all `metrics` and `observability` keys.

<a id="traces"></a>
## AI traces

10xGraph turns graph, node, LLM and tool events into OpenTelemetry spans. A tracing publisher sends them to one backend: `OtelPublisher` to any OTLP HTTP receiver (an OpenTelemetry Collector, Tempo, Jaeger, Grafana Cloud), `PhoenixPublisher` to Arize Phoenix, `LogfirePublisher` to Pydantic Logfire and `LangsmithPublisher` to LangSmith. The last three add the keys their backend reads; a plain `OtelPublisher` writes only `gen_ai.*` and `tenxgraph.*` attributes.

Tracing publishers receive AI spans only, not task lifecycle events or API errors. See [Publishers, AI tracing and metrics](/docs/serve/observability/events#publishers-ai-tracing-and-metrics). For request and task metrics, see [Metrics with Prometheus and Grafana](#metrics).

### Install

```bash
pip install '10xgraph[otlp]'           # any OTLP endpoint
pip install '10xgraph[phoenix]'        # Arize Phoenix
pip install '10xgraph[logfire]'        # Logfire
pip install '10xgraph[langsmith]'      # LangSmith
pip install '10xgraph[observability]'  # all of the above
```

The `phoenix`, `langsmith` and `otlp` extras install the OpenTelemetry SDK and the OTLP HTTP exporter, not the vendor SDKs. The `logfire` extra installs the Logfire SDK.

### Choose what the spans carry

Every tracing publisher takes `level` and `user_id_mode`, and so does the `observability` block of `10xgraph.json`.

`level` is `FULL` by default: prompts, completions, tool input and output and the system prompt reach the backend. `STANDARD` keeps token counts, model and request parameters; with `PhoenixPublisher` it also puts the graph state on node spans, which can contain the conversation. `SPANS` records structure and timing only; errors keep the exception type and drop the message and stack trace. Graph state is a Phoenix-only attribute: plain OTLP, Logfire and LangSmith spans never carry it. Log redaction (`install_secret_redaction()`) does not scrub spans. See [Observability levels](/docs/serve/observability/events#observability-levels).

#### Hide the user id in traces

Spans carry `user_id`, `thread_id` and `run_id`. `user_id_mode` changes how the user id appears:

| Mode | What the span carries |
|---|---|
| `raw` (default) | The id, unchanged. |
| `hash` | First 16 hex characters of SHA-256 of the id, so one user's spans still group together. With `TENXGRAPH_TRACE_USER_ID_KEY` set, HMAC-SHA256 with that key, which cannot be reversed by guessing short ids. |
| `mask` | Ids of 4 characters or fewer: `***`. 5 to 7 characters: `a***e`. 8 or more: `al***42`. |

An invalid value raises `ValueError`; on the API server it refuses to boot. On the API server the mode also applies to the JSON log `user_id` field, the auth WARNING lines and Sentry. The audit log and the Redis, RabbitMQ, Kafka and console events keep the raw id. Spans that the `fastmcp` and `mcp` libraries create are not governed by `level` or `user_id_mode`. See [What the framework redacts, and what is yours](/docs/serve/observability/events#what-the-framework-redacts-and-what-is-yours).

### Send to an OTLP endpoint

Set up the OpenTelemetry `TracerProvider` and exporter yourself, then pass an `OtelPublisher` to the graph:

```python
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

from tenxgraph.core.graph import Agent, StateGraph
from tenxgraph.runtime.publisher import ObservabilityLevel, OtelPublisher
from tenxgraph.utils import END

provider = TracerProvider()
provider.add_span_processor(
    BatchSpanProcessor(OTLPSpanExporter(endpoint="http://collector:4318/v1/traces"))
)
trace.set_tracer_provider(provider)

graph = StateGraph(publisher=OtelPublisher(level=ObservabilityLevel.STANDARD))
graph.add_node("MAIN", Agent(model="gpt-4o"))
graph.set_entry_point("MAIN")
graph.add_edge("MAIN", END)
app = graph.compile()
```

The receiver must accept traces; Prometheus takes metrics only. Credentials go in the standard OpenTelemetry variable, not in code or config:

```bash
export OTEL_EXPORTER_OTLP_HEADERS="authorization=Bearer your-token"
```

`OTEL_EXPORTER_OTLP_TRACES_HEADERS` applies to traces only. To add the keys of another backend, subclass `OtelPublisher` and override `span_attributes(role, phase, name, event, attrs)`: it runs once after a span starts and once before it ends, and returns `attrs` with your keys added.

### Send to Arize Phoenix

Run Phoenix locally (the UI is at `http://localhost:6006`, and a local Phoenix needs no key):

```bash
docker run -p 6006:6006 arizephoenix/phoenix:latest
```

Pass `PhoenixPublisher` to the graph:

```python
from tenxgraph.runtime.publisher import ObservabilityLevel, PhoenixPublisher

graph = StateGraph(
    publisher=PhoenixPublisher(project="my-agent", level=ObservabilityLevel.STANDARD)
)
```

It sends to `http://localhost:6006` unless you pass `endpoint` or set `PHOENIX_COLLECTOR_ENDPOINT`, and adds the OpenInference keys Phoenix reads (`session.id` for the thread, `user.id`, and `metadata` with `thread_id` and `run_id`). For Phoenix Cloud, use your space URL and a key:

```bash
export PHOENIX_COLLECTOR_ENDPOINT="https://app.phoenix.arize.com/s/<your-space>"
export PHOENIX_API_KEY="your-phoenix-api-key"
```

The project (`project=`, else `PHOENIX_PROJECT` or `PHOENIX_PROJECT_NAME`) is the resource attribute `openinference.project.name`, set only when 10xGraph creates the `TracerProvider`. If you pass your own `tracer_provider`, set `OTEL_RESOURCE_ATTRIBUTES="openinference.project.name=my-agent"` before that provider is created.

### Send to Logfire

Set `LOGFIRE_TOKEN`, then pass `LogfirePublisher`. It calls `logfire.configure(...)`, which installs the global `TracerProvider`; extra keyword arguments go to `logfire.configure()`.

```python
from tenxgraph.runtime.publisher import LogfirePublisher, ObservabilityLevel

graph = StateGraph(
    publisher=LogfirePublisher(service_name="my-agent", level=ObservabilityLevel.STANDARD)
)
```

To check spans locally without sending them, pass `send_to_logfire=False` and `console=logfire.ConsoleOptions()`: the spans print to the console as the graph runs.

### Send to LangSmith

Set `LANGSMITH_API_KEY`, then pass `LangsmithPublisher`. The project is sent as the `Langsmith-Project` header.

```python
from tenxgraph.runtime.publisher import LangsmithPublisher, ObservabilityLevel

graph = StateGraph(
    publisher=LangsmithPublisher(project="my-agent", level=ObservabilityLevel.STANDARD)
)
```

For another region, pass the base OTEL endpoint, for example `endpoint="https://eu.api.smith.langchain.com/otel"`; `/v1/traces` is appended.

All constructor arguments are in the [publishers reference](/docs/reference/python/publishers#otelpublisher).

### Send traces from the API server

On the server you do not create a publisher. Add an `observability` block to `10xgraph.json` with any mix of backends:

```json
{
  "observability": {
    "level": "standard",
    "user_id_mode": "hash",
    "otlp": { "enabled": true, "endpoint": "http://collector:4318" },
    "phoenix": { "enabled": true, "project": "my-agent" },
    "logfire": { "enabled": true, "service_name": "my-agent", "console": false },
    "langsmith": { "enabled": true, "project": "my-agent" }
  }
}
```

- The enabled backends share one `TracerProvider`, and each span is created once with the keys of every enabled backend.
- `level` defaults to `"full"`. If the graph already has a tracing publisher, the server reuses it, logs a warning and ignores the whole block, `level` included.
- Keep `LOGFIRE_TOKEN`, `LANGSMITH_API_KEY`, `PHOENIX_API_KEY` and OTLP headers in `.env`, never in `10xgraph.json`. A backend whose package or key is missing is skipped with a warning; the server still starts.
- `otlp.endpoint` `null` needs `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`. With an endpoint that takes traces and metrics (an OpenTelemetry Collector, Grafana Alloy), set `"use_metrics_endpoint": true` instead of an endpoint to reuse `metrics.otlp.endpoint`; it needs `metrics` enabled with `"export": "otlp"`.
- With Logfire enabled, the Phoenix project reaches Logfire's provider only on logfire 5 or newer; on older versions set `OTEL_RESOURCE_ATTRIBUTES` as above.
- HTTP request spans do not go to these backends (only the legacy `OTEL_ENABLED` path sends them). HTTP timing is in the metrics.

The same settings are on the Observability page of the `10xgraph config` editor. All keys are in the [configuration reference](/docs/reference/api-cli/configuration#observability).

### Several backends from Python

`StateGraph(publisher=[PhoenixPublisher(...), LogfirePublisher(...)])` works, but each tracing publisher builds its own span, once per backend. For several tracing backends, prefer the server's `observability` block. A list is the right tool to pair one tracing publisher with event publishers:

```python
from tenxgraph.runtime.publisher import ConsolePublisher, PhoenixPublisher

graph = StateGraph(publisher=[PhoenixPublisher(project="my-agent"), ConsolePublisher()])
```

### Troubleshooting

**Nothing arrives.** Check that the endpoint is reachable and that the publisher was passed to `StateGraph(publisher=...)`. Spans are exported in batches, so allow a few seconds and let the process exit cleanly. A backend that is down logs one `tenxgraph.trace_export` warning naming the endpoint.

**401 or 403.** The key or token is missing or wrong: `PHOENIX_API_KEY` (Phoenix Cloud only), `LOGFIRE_TOKEN`, `LANGSMITH_API_KEY`, or `OTEL_EXPORTER_OTLP_HEADERS` for OTLP.

**`ImportError`.** Install the extra for that backend from [Install](#traces).

**`ValueError: A LangSmith API key is required`.** Set `LANGSMITH_API_KEY` or pass `api_key=`.

**Server log "Observability setup skipped".** An enabled backend has no endpoint or key; the message names it.
