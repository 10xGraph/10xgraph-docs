---
title: Events and observability
description: "How 10xGraph emits EventModel events from a run, how to publish them to Kafka, Redis, RabbitMQ or OTEL with publishers, and a runnable example for each sink."
updated: "2026-12-23"
order: 410
section: "Serve & operate"
group: "Observability"
faq:
  - q: "How do I export events to LangSmith or Logfire?"
    a: "Enable `langsmith` or `logfire` in the `observability` block of `10xgraph.json`, or pass a `LangsmithPublisher` or `LogfirePublisher` to `StateGraph(publisher=...)`. Set `LANGSMITH_API_KEY` or `LOGFIRE_TOKEN` in the environment."
  - q: "What is the difference between metrics and tracing?"
    a: "Metrics are aggregated counters and histograms (message count, latency percentiles), dimensioned, dashboarded data. Tracing captures individual request flows as spans with attributes and hierarchy, useful for debugging. 10xGraph records both; metrics need `setup_otel_metrics()` or the server's `metrics` block to leave the process."
  - q: "Can I publish events to multiple backends at once?"
    a: "Yes. Pass a list of publishers to `StateGraph(publisher=[...])`, or wrap them in a `CompositePublisher`, to fan out to Console, Redis, Kafka, RabbitMQ, and OTEL at once."
  - q: "How do I add a publisher to a ReactAgent?"
    a: "Pass publisher= to the ReactAgent constructor, either one publisher or a list. ReactAgent forwards it to the StateGraph it builds. With a hand-built graph, use StateGraph(publisher=...)."
  - q: "Can I use more than one publisher?"
    a: "Yes. Pass a list, and 10xGraph wraps it in a CompositePublisher. Every publisher receives every event, and a failure in one does not stop the others."
  - q: "Why call aclose() at the end of a script?"
    a: "Events are published from background tasks. aclose() waits for them to finish and closes the publisher connections, so short scripts do not exit with events still queued."
  - q: "Does OtelPublisher send prompts and responses?"
    a: "At ObservabilityLevel.FULL, the default. SPANS sends timing and structure, STANDARD adds token counts, model names and the graph state on node spans (which can contain the conversation), and FULL adds prompts, responses and tool input and output, which may contain personal data."
label: "How it works"
---

When a 10xGraph agent executes, it emits structured events. Event consumers (Kafka, Redis, RabbitMQ or your own publisher) get a short stream of domain events: a run starts, nodes finish, tools start and finish, and the run ends. Tracing backends get more detail, such as each model call, so they can build spans. Each event carries execution context (thread ID, run ID, user ID, timestamps) and semantic content type (text, tool call, error). You can publish events to external systems for logging, distributed tracing, metrics, and real-time monitoring.

## On this page

- [The event model](#the-event-model)
- [Publishers: routing events to external systems](#publishers-routing-events-to-external-systems)
- [Publishers, AI tracing and metrics](#publishers-ai-tracing-and-metrics)
- [Metrics](#metrics)
- [Tracing: spans and attributes](#tracing-spans-and-attributes)
- [What is in your traces and events](#what-is-in-your-traces-and-events)
- [What the framework redacts, and what is yours](#what-the-framework-redacts-and-what-is-yours)
- [Where each sink is configured](#where-each-sink-is-configured)
- [Emit events with publishers](#publishers)
- [Publishing events from custom nodes](#publishing-events-from-custom-nodes)
- [Example: send run events to every sink](#example)

## The event model

Every execution event is an `EventModel`: a structured record with a source, phase, content, and metadata.

### Event sources and phases

Events come from these sources:

- **Graph execution**: The run itself (start, end, failure, pause, stop).
- **Node execution**: A node in the graph running (a step of work).
- **LLM call**: An agent or LLM node making a request to a model. Sent to tracing backends and the console only.
- **Tool execution**: A tool being invoked.
- **Realtime**: Audio/streaming media from a realtime endpoint.

Each event carries a phase that marks its place in the lifecycle:

- **START**: Execution is beginning.
- **RESULT**: A result is available (for example a realtime transcript).
- **END**: Execution is complete.
- **UPDATE**: Metadata changed (used by realtime events and custom events).
- **ERROR**: An error occurred.
- **INTERRUPTED**: Execution was paused or stopped.

The phase and source tell you what kind of event it is. For event publishers, the better key is the domain name in `metadata["event_name"]`; see [Domain events](#domain-events).

### Event content and metadata

Every event carries:

- **Content**: Textual or structured content blocks (text, tool calls, reasoning, images, audio, documents).
- **Content type**: Semantic tag (`TEXT`, `MESSAGE`, `TOOL_CALL`, `TOOL_RESULT`, `ERROR`, etc.).
- **Execution context**: `thread_id` (which conversation), `run_id` (which execution), `user_id` (who ran it), `timestamp` (when), `node_name` (which node).
- **Structured data**: A dictionary of additional fields specific to the event (model name, tokens, tool name, error message, etc.).
- **Metadata**: Extra attributes for consumers. Domain events carry their name in `metadata["event_name"]`.

## Publishers: routing events to external systems

The runtime publishes events to external systems via pluggable publishers. Each publisher implements a simple interface: `async def publish(event: EventModel)`. You can wire one or many publishers into your graph through the `publisher` argument of `StateGraph(...)`; a list of publishers is wrapped in a `CompositePublisher`.

### How events are routed

Every event has a tag, and every publisher has a `kind`. Together they decide who gets the event.

- A tag of `all` goes to event publishers (`kind="events"`: Kafka, Redis, RabbitMQ and custom publishers) and to observability publishers (`kind="observability"`: OTEL, Phoenix, LangSmith, Logfire).
- A tag of `observability` goes to observability publishers only. The runtime uses it for node starts, model calls (LLM_CALL start, end and error), node errors and the resume span event. Spans need them. Event consumers do not.
- `ConsolePublisher` gets every event, whatever its tag.
- `publish_event()` sends your own events with the tag `all` by default. Set `EventModel(tag=...)` to change it. The tag is used for routing only and is never serialized.
- If no bound publisher takes a tag, the event is not built at all. A graph with only a Kafka publisher does not build model call payloads.

The `kind` of a publisher is a class attribute and there is no setting to change the routing.

### Domain events

Event publishers receive these events. The name is in `metadata["event_name"]`. Switch on it instead of on `event` and `event_type`.

| Name | When it fires | Key payload | `data["state"]` | `node_name` |
|---|---|---|---|---|
| `run.started` | A run begins (also when it resumes a paused thread). | `metadata`: `current_node`, `step`, `is_interrupted`. No run config. | No | Empty |
| `node.completed` | Once per node, after the node returns (not for `__start__`). | `data["messages"]`: the messages this node added (not all run messages). `data["next_node"]`: set only when the node chose it (a `Command` or a handoff), else `None`. | No | The node |
| `tool.started` | A tool call begins (local, MCP or client tool). | `data`: `args`, `tool_call_id`, `function_name`. | No | The graph node that runs the tool |
| `tool.completed` | The tool call finished. | `data`: `status` (`"success"`), `duration_ms`, `message` (the result message). | No | The graph node that runs the tool |
| `tool.failed` | The tool raised, was denied, was not found, timed out, was cancelled or returned an error result. | `data`: `status` (`"error"`), `duration_ms`, `error` when there is an error text, `message` when there is a result message. | No | The graph node that runs the tool |
| `run.completed` | The run finished without a pause or stop. | `data["messages"]`: the final messages. `metadata`: `time_taken`, `total_input_tokens`, `total_output_tokens`, `total_reasoning_tokens`, `total_tokens`, `step`, `current_node`, `total_messages`. | Yes | Empty |
| `run.failed` | The run raised an error. Sent once. | `data["error"]`. `metadata`: `time_taken`, `step`, `current_node`. | Yes | Empty |
| `run.interrupted` | The run paused: `interrupt_before`, `interrupt_after`, an `interrupt()` call or a client tool. | `data`: `interrupted_node`, `interrupt_type` (`"before"`, `"after"`, `"interrupt"` or `"remote_tool"`), and `interrupt` (id and value of the request) for `interrupt()`. | Yes | The interrupted node |
| `run.stopped` | A stop request, or a cancelled run. A run cancelled after its last node finished is saved as completed and publishes no `run.stopped`. | `data`: `interrupted_node`, `reason`. `metadata["interrupt_type"]` is `"stop"` or `"cancel"`. | Yes | Empty |
| `run.recovered` | A new run found a thread whose previous run died, and repaired it. Sent before the new run's `run.started`. | `data["dead_run_id"]`. | No | Empty |
| `input.rejected` | An input validator refused the input, so the run never starts. | `data`: `error`, `rejected_count`. | No | Empty |

How to read the table:

- `data["state"]` is sent to event publishers on the run-end events only: `run.completed`, `run.failed`, `run.interrupted` and `run.stopped`. It is still bounded by `state_snapshot_limit` (see [Large state snapshots](/docs/reference/python/publishers#large-state-snapshots)). Observability publishers also get the state on node and run start events.
- Run-level events have an empty `node_name`. The node is in `metadata["current_node"]` (for a stop, in `data["interrupted_node"]`). `run.interrupted` keeps the interrupted node in `node_name`.
- Event publishers do not get `error_message` or `error_traceback`, because they can hold file paths, DSNs or SQL. Tracing backends do.
- A tool `status` of `"error"` also covers denied calls. The `metadata["status"]` text says which case it was.
- A `LiveAgent` (realtime) session sends `run.started`, then `run.completed`, `run.failed` or `run.stopped`.

A run with three nodes (model, tool, model) sends event publishers seven events:

```text
run.started
node.completed      (model, asks for a tool)
tool.started
tool.completed
node.completed      (tool)
node.completed      (model, final answer)
run.completed       (with data["state"])
```

A consumer switches on the name. This one reads the Redis stream from the guide:

```python
import json

def handle(raw: bytes) -> None:
    event = json.loads(raw)
    name = event["metadata"]["event_name"]
    if name == "run.started":
        print("run", event["run_id"], "started on thread", event["thread_id"])
    elif name == "tool.failed":
        print("tool", event["data"]["function_name"], "failed:", event["data"].get("error"))
    elif name == "run.completed":
        print("done in", event["metadata"]["time_taken"], "seconds,",
              event["metadata"]["total_tokens"], "tokens")
    elif name in ("run.failed", "run.stopped", "run.interrupted"):
        print(name, event["data"].get("error") or event["data"].get("reason"))
```

For RabbitMQ the message body is the same JSON, and for Kafka the message value is. See [Emit events from your graph](#publishers).

### Batching broker publishers

Redis, Kafka and RabbitMQ publishers send in batches, always. `publish_event` puts the event in a bounded queue and returns. One worker per publisher sends the queue, in order, every `batch_size` events or `flush_interval_ms` after the first queued event, whichever comes first.

`CompiledGraph.aclose()`, sync `invoke` and `stream`, and the publisher's `close()` flush the queue. With async `ainvoke` and `astream`, call `await graph.aclose()` before the process exits, or queued events can be lost.

Defaults (`batch_size` 100, `flush_interval_ms` 20, `queue_size` 2048), drop behaviour and the batching metrics are in [Publishers reference](/docs/reference/python/publishers#batching).

### Built-in publishers

| Publisher | Kind | Sends to |
|---|---|---|
| `ConsolePublisher` | console (every event) | stdout or the `tenxgraph.publisher` logger |
| `RedisPublisher` | events | Redis Pub/Sub channel or stream (default `tenxgraph.events`) |
| `KafkaPublisher` | events | Kafka topic, keyed by thread id |
| `RabbitMQPublisher` | events | RabbitMQ exchange (default `tenxgraph.events`) |
| `OtelPublisher` | observability | Spans through the global OTEL `TracerProvider` |
| `PhoenixPublisher`, `LangsmithPublisher`, `LogfirePublisher` | observability | Spans with each backend's own attribute keys |
| `CompositePublisher` | per child | Fans each event out to its children concurrently; one failure does not block the others |

Setup for each is in [Emit events from your graph](#publishers) and the [Publishers reference](/docs/reference/python/publishers).

### Configuring publishers

The API server's `10xgraph.json` has an `observability` block for the OTEL-based backends only (Phoenix, Logfire, LangSmith and OTLP). Console, Redis, Kafka and RabbitMQ publishers are not configured there; create them in your graph module.

```json
{
  "agent": "graph:app",
  "observability": {
    "level": "full",
    "logfire": {"enabled": true, "service_name": "my-agent"},
    "langsmith": {"enabled": true, "project": "my-agent"}
  }
}
```

Secrets stay in the environment: set `LOGFIRE_TOKEN` and `LANGSMITH_API_KEY`. With several backends enabled, the server creates each span once and writes the keys each backend reads (OpenInference for Phoenix, `langsmith.*`, `logfire.msg`). `otlp` alone gets the basic attributes only. The `level` value is one of `spans`, `standard` or `full` and falls back to `full` if unrecognized. `full` is the default and sends message content and graph state to the trace backend; set `standard` or `spans` to send less (see [Observability levels](#observability-levels)).

If the graph already has an observability publisher (for example a `PhoenixPublisher` passed to the graph or agent), the API server reuses it, logs a warning and does not apply the `observability` block, including its `level`.

In Python, a list of tracing publishers (or a `CompositePublisher` of them) works, but every tracing publisher creates its own span, so each span is built once per backend. For several tracing backends at once, prefer the `observability` block. A list or `CompositePublisher` is the way to combine one tracing publisher with event publishers (Redis, Kafka, RabbitMQ, console).

## Publishers, AI tracing and metrics

Three kinds of sink receive information. Event publishers (Kafka, Redis, RabbitMQ, console, or your own) are an event stream for your consumers. AI tracing backends (OTEL, Logfire, LangSmith, Phoenix) turn graph, node, LLM and tool events into spans. Metrics are counters and timers.

| What | Event publishers | AI tracing | Metrics | Logs |
|---|---|---|---|---|
| Run, node and tool events (the domain events) | Yes | Yes | Yes | Yes |
| Model call (LLM_CALL) events and node starts, including AI errors | No (console only) | Yes | Yes | Yes |
| Task lifecycle: queued, started, finished, saved, cancelled | Yes | No | Yes | Yes |
| Task failure | No, not published | No | `tenxgraph.task.runs{status="failure"}` | ERROR log |
| API HTTP errors | Not published | Not published | In the HTTP metrics | Yes |

Task lifecycle events are not graph runs, so AI tracing backends never get them. A failed task is counted and logged, but no event is sent.

Every publisher has a `kind` attribute. It is `"events"` by default, so a custom publisher is an event publisher. Built-in tracing publishers (`OtelPublisher`, `LogfirePublisher`, `LangsmithPublisher`, `PhoenixPublisher`) set `"observability"`. For a custom tracing backend, set it yourself:

```python
from tenxgraph.runtime.publisher import BasePublisher

class MyTracingPublisher(BasePublisher):
    kind = "observability"
    # publish, close and sync_close as usual
```

`publish_event(event, only="events")` sends an event to event publishers only (also inside a `CompositePublisher`); `only="observability"` does the reverse.

## Metrics

`tenxgraph.utils.metrics` keeps in-process counters and timers (`counter(name).inc()`, `with timer(name):`, `snapshot()`), and `setup_otel_metrics()` exports them through your OTEL `MeterProvider` (it returns `False` without OpenTelemetry). The framework records node, tool, checkpointer and publisher metrics such as `tenxgraph.node.duration` and `tenxgraph.tool.calls`. See [Metrics instrumentation](/docs/reference/python/runtime-utilities#metrics-instrumentation) and, on the server, [Observability](/docs/serve/observability#logs).

## Tracing: spans and attributes

Tracing captures the shape and timing of a request as a tree of spans. The `OtelPublisher` reconstructs this tree from EventModel events.

### How tracing works

Each execution event corresponds to a span. The event hierarchy maps to span parent-child relationships:

- Graph execution event → graph span (root).
- Node execution event → node span (child of graph).
- LLM call event → LLM span (child of node).
- Tool execution event → tool span (child of node).

Span timing is set from `EventModel.timestamp`. Attributes are derived from event data: model name, token counts, tool name, thread ID, user ID, etc. A plain `OtelPublisher` writes `gen_ai.*` and `tenxgraph.*` attributes; `PhoenixPublisher`, `LangsmithPublisher` and `LogfirePublisher` add their backend's keys.

### Observability levels

The `OtelPublisher` emits different amounts of data based on the `ObservabilityLevel`:

- **SPANS**: Structure and timing only. No input/output data on spans (fastest, smallest, safest). Errors carry only the exception type (`exception.type`) and the status `error`: no message, no stack trace and no interrupt reason, because these can hold user content. The `run.failed` and `input.rejected` events carry `error_type` for this.
- **STANDARD**: Adds token counts, model name and request parameters when available, and error messages and stack traces. With `PhoenixPublisher` it also adds the graph state on node spans (`input.value` state in, `output.value` state after); state can contain the conversation.
- **FULL** (default): Adds model input messages, output, tool I/O and the system prompt, on top of everything in `STANDARD`. It sends message content to the trace backend, and graph state too when the backend is Phoenix, and may contain PII. Choose `STANDARD` or `SPANS` to reduce what leaves your process; use `FULL` only where the backend is trusted to hold that data.

The default is `FULL`. Set the level when configuring OTEL:

```python
from tenxgraph.runtime.publisher import OtelPublisher, ObservabilityLevel

publisher = OtelPublisher(level=ObservabilityLevel.STANDARD)
graph = StateGraph(AgentState, publisher=publisher)
# ... add nodes and edges ...
compiled = graph.compile()
```

In `10xgraph.json`, the `observability.level` key sets the level for the backends in that block.

## What is in your traces and events

What leaves your process depends on the sink:

- **Redis, RabbitMQ and Kafka publishers** send the event as JSON, including message text and tool inputs and results, and the run state on run-end events. Send them only to systems you trust.
- **OTEL spans** (plain OTLP, Phoenix, Logfire and LangSmith) carry prompts, completions and tool I/O at `ObservabilityLevel.FULL`, which is the default. Graph state is on node spans only with `PhoenixPublisher` (or the `phoenix` entry of the `observability` block), at `FULL` and `STANDARD`. Plain OTLP, Logfire and LangSmith spans never carry the state. `SPANS` carries structure, timing and ids, and errors keep only their type.
- **Library spans.** Spans that the `fastmcp` and `mcp` libraries create on their own are not governed by `level` or `user_id_mode`. Check what your MCP client library emits before you send traces to a backend you do not control.
- **Ids.** Spans always carry `user_id`, `thread_id` and `run_id`. Events carry the same ids.
- **TLS.** We recommend TLS in production whenever you can, because events carry message and tool content. For Redis use a `rediss://` URL, for RabbitMQ an `amqps://` URL, and for Kafka the opt-in `security_protocol`, `ssl_*` and `sasl_*` config keys. See [Emit events from your graph](#publishers).
- **`user_id_mode`** changes how `user_id` appears on OTEL spans: `"raw"` (default, unchanged), `"hash"` or `"mask"`. On the API server it also applies to the `user_id` field of the JSON logs, the auth WARNING lines, the DEBUG lines that name a user, and the `user_id` of Sentry events. It does not change the audit log, which always keeps the real id, or the Redis, RabbitMQ, Kafka and Console event publishers. An unknown mode refuses to boot. See [Hide the user id in traces](/docs/serve/observability#traces).

## What the framework redacts, and what is yours

Four settings decide what leaves your process in traces and logs.

| Setting | Where | What it does |
|---------|-------|--------------|
| `observability.level` | `10xgraph.json`, or `level=` on a publisher | `full` (default), `standard` or `spans`. Decides whether traces carry message content, graph state (Phoenix only) and error text. See [Observability levels](#observability-levels). |
| `observability.user_id_mode` | `10xgraph.json`, or `user_id_mode=` on a publisher | `raw` (default), `hash` or `mask`. Applies to traces, the JSON log `user_id`, auth WARNING lines, DEBUG user id lines and Sentry. |
| `LOG_LEVEL` | API env | The content switch for logs. Message text (thread names taken from the first message, invalid tool arguments, supervisor replies, provider response bodies) is logged only at `DEBUG`. `INFO` and above log ids only. |
| `LOG_REDACT_SECRETS` | API env, default `true` | Redacts tokens, JWTs, passwords (`password=`), API keys, signed URL signatures (S3, GCS, Azure SAS) and DSN passwords (`scheme://user:***@host`) in the API logs and in Sentry, also inside tracebacks. Control characters are always escaped. |

What stays raw on purpose:

- The audit log keeps the real user id. It holds metadata only.
- The Redis, Kafka, RabbitMQ and Console event publishers carry the event as it is, including message text and the raw user id. They are internal pipelines. Whether to send them anywhere is your choice.
- The uvicorn access log filter always redacts, whatever `LOG_REDACT_SECRETS` says.

In your own process, `SecretRedactionFilter` and `mask_secrets` apply the same secret patterns to log records, tracebacks included, when the handler's formatter reuses the record's `exc_text` (the standard `logging.Formatter` does). See [Logging and secret redaction](/docs/reference/python/runtime-utilities#logging-and-secret-redaction).

**This is secret redaction, not PII redaction.** 10xGraph does not detect emails, phone numbers or other personal data in message text. That is your job, and the next section shows how.

### Debugging locally

To see everything while you debug, set `LOG_LEVEL=DEBUG`, `observability.level` to `full` and `LOG_REDACT_SECRETS=false`. Never do this in production. With `MODE=production` and `LOG_REDACT_SECRETS=false` the server logs one WARNING at boot.

### Redact other personal data yourself

Use a standard `logging.Filter` for logs, and an `after_invoke` callback for what a tool or node returns before it is stored. This sketch masks email addresses.

```python
import logging
import re

from tenxgraph.utils import CallbackContext, CallbackManager, InvocationType

EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")


class EmailFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.msg = EMAIL.sub("[email]", record.getMessage())
        record.args = ()
        return True


for handler in logging.getLogger().handlers:
    handler.addFilter(EmailFilter())


async def mask_emails(context: CallbackContext, input_data, output_data):
    # A tool's output_data is whatever the tool function returned.
    if isinstance(output_data, str):
        return EMAIL.sub("[email]", output_data)
    return output_data


callback_manager = CallbackManager()
callback_manager.register_after_invoke(InvocationType.TOOL, mask_emails)
app = graph.compile(callback_manager=callback_manager)
```

A filter on a handler covers every logger that reaches that handler. A filter on a logger covers only records logged on that exact logger. An `after_invoke` callback changes what is saved, and on a streamed run it cannot take back chunks the client already has. See [Callbacks and Command](/docs/build/routing-and-callbacks) and [Use callbacks](/docs/build/routing-and-callbacks#callbacks).

## Where each sink is configured

| Feature | Env var | Python API | 10xgraph.json |
|---------|---------|------------|---------------|
| Console output | - | `ConsolePublisher(config)` | - |
| Redis | - | `RedisPublisher({"url": ...})` | - |
| Kafka | - | `KafkaPublisher({"bootstrap_servers": ...})` | - |
| RabbitMQ | - | `RabbitMQPublisher({"url": ...})` | - |
| OTEL tracing | standard OTEL SDK variables | `OtelPublisher(level=..., user_id_mode=...)` | `observability.level`, `observability.user_id_mode` |
| LangSmith | `LANGSMITH_API_KEY` | `LangsmithPublisher(...)` | `observability.langsmith.enabled` |
| Logfire | `LOGFIRE_TOKEN` | `LogfirePublisher(...)` | `observability.logfire.enabled` |
| Phoenix | `PHOENIX_API_KEY` | `PhoenixPublisher(...)` | `observability.phoenix.enabled` |
| Metrics | - | `setup_otel_metrics()` | - |

<a id="publishers"></a>
## Emit events with publishers

This section is the how-to for the publishers described above: add one to a graph, configure each type, batch, fan out and run in production.

Publishers allow you to observe and audit agent execution by forwarding structured events to external systems. Every time your graph runs, event publishers (Kafka, Redis, RabbitMQ) receive a short stream of run, node and tool events, and tracing publishers receive the extra detail they need for spans, such as model calls. You can subscribe to these events in real-time to monitor your agent, log audits, trigger alerts, or analyze behavior. Publishers are optional: your graph runs without them.

<aside class="callout callout-note" role="note"><p class="callout-title">The set is closed</p>

The publishers listed on this page are a closed set, and new destinations are not being added. For another destination, write a [callback](/docs/build/routing-and-callbacks#callbacks), subclass `BasePublisher` (see [Writing a custom publisher](/docs/reference/python/publishers#writing-a-custom-publisher)), or send traces through the OTEL publisher to any OTLP backend (see [Send AI traces](/docs/serve/observability#traces)).

</aside>

### Two kinds of publishers

A publisher has a `kind`. An event publisher (`kind = "events"`) is an event stream for your own consumers: Kafka, Redis, RabbitMQ, the console, or a class you write. A tracing publisher (`kind = "observability"`) turns graph, node, LLM call and tool events into spans for Logfire, LangSmith, Phoenix or an OTLP endpoint. Event publishers get the domain events (`run.started`, `node.completed`, `tool.completed` and so on, see [Domain events](#domain-events)). Tracing publishers also get the model call events. The console prints everything. Each event has a tag (`all` or `observability`) that decides who gets it; see [How events are routed](#how-events-are-routed). Task lifecycle events from the API worker go to event publishers only. See [Publishers, AI tracing and metrics](#publishers-ai-tracing-and-metrics) for what each one receives.

A custom publisher is an event publisher unless you say otherwise. To write a custom tracing backend, set `kind = "observability"`. To send an app event to event publishers only, pass `only="events"` to `publish_event`:

```python
from tenxgraph.runtime.publisher import BasePublisher, publish_event


class MyTracingPublisher(BasePublisher):
    kind = "observability"
    # publish, close and sync_close as usual


# Reaches Kafka or Redis publishers, not tracing publishers
publish_event(event, only="events")
```

---

### Add a publisher to your graph

#### Prerequisites

Import the publisher class and install the optional dependency if needed:

```bash
# Console: no install needed
# Provider for the examples below: pip install "10xgraph[openai]"
# Redis: pip install "10xgraph[redis]"
# Kafka: pip install "10xgraph[kafka]"
# RabbitMQ: pip install "10xgraph[rabbitmq]"
```

#### Step 1: Create a publisher instance

Pick a transport and instantiate the publisher with its configuration. Here is Redis as an example:

```python
from tenxgraph.runtime.publisher import RedisPublisher

publisher = RedisPublisher({
    "url": "redis://localhost:6379/0",
    "mode": "stream",
    "stream": "agent.events",
    "maxlen": 50000,
})
```

#### Step 2: Pass it to StateGraph

When you instantiate your graph, pass the publisher:

```python
from tenxgraph.core.graph import StateGraph, Agent
from tenxgraph.core.state import Message

graph = StateGraph(publisher=publisher)
graph.add_node("MAIN", Agent(model="gpt-4o"))
graph.set_entry_point("MAIN")

app = graph.compile()
```

#### Step 3: Run your agent and verify

Invoke your agent normally. Events are queued and sent in the background in batches.

```python
import asyncio

async def main():
    result = await app.ainvoke(
        {"messages": [Message.text_message("Hello")]},
        config={"thread_id": "test"},
    )
    print(result["messages"][-1].text())
    await app.aclose()  # flush queued events, then shut down

asyncio.run(main())
```

For Redis Streams mode, you can read events in another terminal:

```python
import redis.asyncio as aioredis
import json

async def listen():
    r = aioredis.from_url("redis://localhost:6379/0")
    # Start from the earliest event
    for _stream, entries in await r.xread({"agent.events": "0"}, count=10):
        for _msg_id, fields in entries:
            event = json.loads(fields[b"data"])
            print(f"Event: {event['metadata']['event_name']} / node: {event['node_name']!r}")

asyncio.run(listen())
```

For a one-node agent you should see `run.started`, `node.completed` and `run.completed`, and `tool.started` and `tool.completed` for each tool call. Model call events do not reach Redis, because they are for tracing backends. See [Domain events](#domain-events) for every event and its fields.

---

### Publisher types

Redis, RabbitMQ and Kafka publishers send the full event, including message text and tool inputs and results. Send them only to systems you trust. 10xGraph never forces TLS, so it is your call: we recommend TLS in production whenever you can, and always on a network you do not control. A broker reachable only inside a network you secure yourself (a private subnet or VPC, or a service mesh that already encrypts traffic) can run without it. See [What is in your traces and events](#what-is-in-your-traces-and-events).

#### ConsolePublisher

Prints events to stdout or the `tenxgraph.publisher` logger. Good for debugging locally in development.

```python
from tenxgraph.runtime.publisher import ConsolePublisher

# Default: print to stdout
publisher = ConsolePublisher()

# Or route through the logger (better for servers)
publisher = ConsolePublisher(config={"use_logger": True})
```

**Use only in development.** Stdout is noisy and not suitable for production. Switch to a real transport (Redis, Kafka, RabbitMQ) before deploying.

---

#### RedisPublisher

Publishes events to a Redis channel or stream. Choose Pub/Sub for real-time subscribers or Streams for durable retention.

##### Pub/Sub mode

```python
from tenxgraph.runtime.publisher import RedisPublisher

publisher = RedisPublisher({
    "url": "redis://localhost:6379/0",
    "mode": "pubsub",
    "channel": "agent.events",
})

graph = StateGraph(publisher=publisher)
```

Subscribe in another process to receive live events:

```python
import redis.asyncio as aioredis
import asyncio

async def listen():
    r = aioredis.from_url("redis://localhost:6379/0")
    pubsub = r.pubsub()
    await pubsub.subscribe("agent.events")
    async for msg in pubsub.listen():
        if msg["type"] == "message":
            print(msg["data"].decode())  # raw JSON event

asyncio.run(listen())
```

##### Streams mode

```python
publisher = RedisPublisher({
    "url": "redis://localhost:6379/0",
    "mode": "stream",
    "stream": "agent.events",
    "maxlen": 50000,  # keep the last 50k events
})
```

Streams mode is preferred for audit logs because events are persisted and you can replay them. Use Pub/Sub if you only care about live subscribers.

Every key and its default is in the [RedisPublisher reference](/docs/reference/python/publishers#redispublisher).

For TLS, use a `rediss://` URL, for example `"url": "rediss://redis.example.com:6380/0"`.

---

#### KafkaPublisher

Publishes events to a Kafka topic. Use this if your organization already runs Kafka for event streaming.

```python
from tenxgraph.runtime.publisher import KafkaPublisher

publisher = KafkaPublisher({
    "bootstrap_servers": "localhost:9092",
    "topic": "agent-events",
    "client_id": "my-agent-service",
    "compression_type": "gzip",
})

graph = StateGraph(publisher=publisher)
```

The message key is the thread ID, so all events of one thread go to the same partition and stay in order. A consumer on the topic reads them like this:

```python
import asyncio
import json
from aiokafka import AIOKafkaConsumer

async def listen():
    consumer = AIOKafkaConsumer(
        "agent-events",
        bootstrap_servers="localhost:9092",
        value_deserializer=lambda m: json.loads(m.decode("utf-8")),
    )
    await consumer.start()
    try:
        async for record in consumer:
            print(f"Event: {record.value['metadata']['event_name']}")
    finally:
        await consumer.stop()

asyncio.run(listen())
```

Every key, including the TLS and SASL ones, is in the [KafkaPublisher reference](/docs/reference/python/publishers#kafkapublisher).

##### Kafka with TLS and SASL

```python
import os
from tenxgraph.runtime.publisher import KafkaPublisher

publisher = KafkaPublisher({
    "bootstrap_servers": "broker1.example.com:9093,broker2.example.com:9093",
    "topic": "agent-events",
    "security_protocol": "SASL_SSL",
    "ssl_cafile": "/etc/ssl/kafka/ca.pem",
    "sasl_mechanism": "SCRAM-SHA-512",
    "sasl_plain_username": "agent-service",
    "sasl_plain_password": os.environ["KAFKA_PASSWORD"],
})
```

---

#### RabbitMQPublisher

Publishes events to a RabbitMQ exchange. Use if RabbitMQ is part of your infrastructure.

```python
from tenxgraph.runtime.publisher import RabbitMQPublisher

publisher = RabbitMQPublisher({
    "url": "amqp://guest:guest@localhost/",
    "exchange": "agent.events",
    "routing_key": "agent.executions",
    "exchange_type": "topic",
    "durable": True,
})

graph = StateGraph(publisher=publisher)
```

Bind a queue to the exchange and consume:

```python
import asyncio
import json
from aio_pika import connect_robust

async def listen():
    connection = await connect_robust("amqp://guest:guest@localhost/")
    channel = await connection.channel()
    exchange = await channel.get_exchange("agent.events")
    queue = await channel.declare_queue(auto_delete=True)
    # The publisher sends every event with its routing_key ("agent.executions" here)
    await queue.bind(exchange, "agent.executions")
    
    async for message in queue.iterator():
        event = json.loads(message.body)
        print(event["metadata"]["event_name"], event["run_id"])

asyncio.run(listen())
```

Every key is in the [RabbitMQPublisher reference](/docs/reference/python/publishers#rabbitmqpublisher).

Redis, Kafka and RabbitMQ publishers accept `batch_size`, `flush_interval_ms`, `queue_size` and `publish_timeout`, and any publisher accepts `state_snapshot_limit`, in its config. See [Large state snapshots](/docs/reference/python/publishers#large-state-snapshots).

For TLS, use an `amqps://` URL, for example `"url": "amqps://user:pass@mq.example.com/"`.

---

### Batching

Redis, Kafka and RabbitMQ publishers send in batches. It is always on and you do not need to enable it. `publish_event` puts the event in a bounded queue and returns at once. One worker per publisher sends the queue in order, when it holds `batch_size` events or `flush_interval_ms` after the first queued event, whichever comes first.

```python
publisher = KafkaPublisher({
    "bootstrap_servers": "localhost:9092",
    "topic": "agent-events",
    "batch_size": 200,         # default 100
    "flush_interval_ms": 50,   # default 20
    "queue_size": 4096,        # default 2048
    "publish_timeout": 10,     # seconds for one batch, no default
})
```

How each broker sends a batch:

- **RabbitMQ** publishes the whole batch together and waits once for the broker confirms.
- **Kafka** calls `send()` for every event and then waits once for all deliveries. The message key is the thread ID, so events of one thread stay in order on one partition.
- **Redis** sends one pipeline without a transaction (Pub/Sub or stream, as configured).

If the queue is full, the new event is dropped. The counter `tenxgraph.publish.dropped` goes up and a warning is logged, at most once every 10 seconds. A batch that fails or times out is dropped as well, and counted the same way. Delivery stays at-most-once, with no retry.

Size the queue for your peak event rate. Each run publishes several events, so a busy pod can fill the default queue of 2048 when the broker answers slowly. In our load test the RabbitMQ publisher dropped events from 300 concurrent users per CPU with the defaults, and none up to 500 users with `queue_size` 16384 and `batch_size` 500. Watch `tenxgraph.publish.dropped`. If it rises, raise `queue_size` first. See [Measured capacity of one pod](/docs/serve/platform/performance#measured-capacity-of-one-pod).

Queued events are sent when you call `await app.aclose()`, when a sync `invoke` or `stream` returns, and when you call the publisher's `close()`. With `ainvoke` and `astream`, call `aclose()` before your process exits.

Three metrics help you size the batches: `tenxgraph.publish.duration` (time to send one batch), `tenxgraph.publish.batches` and `tenxgraph.publish.events`, each with a `publisher` attribute. `publisher.publish(event)` called by hand still sends one event at once.

---

### Fan out to multiple publishers

Send events to multiple transports simultaneously using `CompositePublisher`. Common patterns include console for development and Redis for real-time monitoring or an audit stream.

```python
from tenxgraph.runtime.publisher import CompositePublisher, ConsolePublisher, RedisPublisher

publisher = CompositePublisher([
    ConsolePublisher(config={"use_logger": True}),
    RedisPublisher({
        "url": "redis://localhost:6379/0",
        "mode": "stream",
        "stream": "audit.log",
    }),
])

graph = StateGraph(publisher=publisher)
```

You can also pass a list directly to `StateGraph`, and it wraps it automatically:

```python
graph = StateGraph(
    publisher=[
        ConsolePublisher(),
        RedisPublisher({"url": "redis://localhost:6379/0"}),
    ]
)
```

---

### Understand event structure

Every event is an `EventModel`. Consumers switch on `metadata["event_name"]` (for example `node.completed`); run-level events have an empty `node_name`, and custom events from `publish_event()` have no `event_name`. The fields and enums are in the [EventModel reference](/docs/reference/python/publishers#eventmodel), and every domain event with its fields is in [Domain events](#domain-events).

---

### Send traces to a backend

For OpenTelemetry tracing to an OTLP endpoint, Arize Phoenix, Logfire or LangSmith, see [Send AI traces](/docs/serve/observability#traces).

### Run it in production

Publishers carry run events to Kafka, Redis, RabbitMQ or OTEL outside the request path. Use TLS to the broker, and set `observability.user_id_mode` if user IDs should be hashed or masked. See [Observability](/docs/serve/observability#logs) and [Scaling and reliability](/docs/serve/platform/performance).

## Publishing events from custom nodes

If you write custom nodes or tools, you can emit your own events:

```python
from tenxgraph.runtime.publisher import ContentType, Event, EventModel, EventType, publish_event

async def my_custom_node(state, config: dict):
    # ... do work ...
    event = EventModel.default(
        config,
        data={"custom_metric": 1},
        content_type=[ContentType.DATA],
        event=Event.NODE_EXECUTION,
        event_type=EventType.UPDATE,
        node_name="my_custom_node",
    )
    publish_event(event)
```

The publisher (if configured) routes your event to every publisher that takes its tag. The tag is `all` unless you set `EventModel(tag="observability")`, so your event reaches event publishers and tracing publishers alike. Use `only="events"` to skip tracing backends. Your event has no `event_name`, so consumers that switch on it should ignore events without one.

<a id="example"></a>
## Example: send run events to every sink

### What you will build

The agent runs on OpenAI `gpt-5-mini`. Five scripts that send the events of a 10xGraph run to different places: your terminal, several sinks at once, OpenTelemetry, a message broker, and Logfire or LangSmith. Each script runs the same kind of OpenAI-backed ReAct agent with one small tool, so the only thing that changes is the publisher.

### Key concepts

- `BasePublisher`: base class for event sinks. Implement `publish`, `close` and `sync_close`.
- `ConsolePublisher`: prints events, or logs them to `tenxgraph.publisher` with `use_logger=True`.
- `CompositePublisher`: fans one event out to several publishers. A list passed as `publisher=` becomes one.
- `OtelPublisher` and `ObservabilityLevel`: map events to OpenTelemetry spans at `SPANS`, `STANDARD` or `FULL` detail.
- `RedisPublisher`, `KafkaPublisher`, `RabbitMQPublisher`: send JSON events to a broker from a config dict.
- `LogfirePublisher`, `LangsmithPublisher`, `PhoenixPublisher`: `OtelPublisher` subclasses that configure their own exporter and add their backend's span keys.
- `app.aclose()`: flushes background publish tasks and closes the publishers.

#### Event types

Each `EventModel` has an `event` (source), an `event_type` (phase) and a list of `content_type` values.

| Field | Values |
|---|---|
| `event` | `graph_execution`, `node_execution`, `llm_call`, `tool_execution`, `streaming`, `realtime` |
| `event_type` | `start`, `progress`, `result`, `end`, `update`, `error`, `interrupted` |
| `content_type` | `text`, `message`, `reasoning`, `tool_call`, `tool_result`, `image`, `audio`, `transcript`, `video`, `document`, `data`, `state`, `update`, `error` |

Events also carry `node_name`, `thread_id`, `run_id`, `user_id`, `timestamp`, `data` and `metadata`.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph/agentflow
```

```bash
pip install "10xgraph[openai]" python-dotenv
export OPENAI_API_KEY="your-key"
```

Extras per script:

| Script | Extra | Other requirements |
|---|---|---|
| `console_publisher.py`, `composite_publisher.py` | none | none |
| `otel_tracing.py` | `otel` | none |
| `brokers.py` | `redis`, `kafka` or `rabbitmq` | a running broker |
| `logfire_langsmith.py` | `logfire` or `langsmith` | `LOGFIRE_TOKEN` or `LANGSMITH_API_KEY` |

For example: `pip install "10xgraph[openai,otel]"`. The `observability` extra installs OpenTelemetry, Logfire and LangSmith support together, and `all_publishers` installs Redis, Kafka and RabbitMQ.

Local brokers for `brokers.py`:

```yaml
# docker-compose.yml
services:
  redis:
    image: redis:7
    ports: ["6379:6379"]
  rabbitmq:
    image: rabbitmq:3-management
    ports: ["5672:5672", "15672:15672"]
  kafka:
    image: apache/kafka:3.8.0
    ports: ["9092:9092"]
```

Start the one you need, for example `docker compose up redis`.

```bash
python examples/observability/console_publisher.py
python examples/observability/composite_publisher.py
python examples/observability/otel_tracing.py
BROKER=redis python examples/observability/brokers.py      # or kafka, rabbitmq
TRACE_BACKEND=logfire python examples/observability/logfire_langsmith.py   # or langsmith
```

### How the code works

#### console_publisher.py

```python
    agent = ReactAgent(
        model="gpt-5-mini",
        tools=[get_time],
        publisher=ConsolePublisher({"use_logger": True}),
    )
```

`ReactAgent` forwards `publisher` to the `StateGraph` it builds. With a hand-built graph you would write `StateGraph(publisher=...)` instead. With `use_logger=True` the events go to the `tenxgraph.publisher` logger, so standard logging configuration decides what you see.

```python
    await app.aclose()
```

Events are published from background tasks. `aclose()` waits for them and closes the publisher, so a short script does not exit with events still queued.

#### composite_publisher.py

`EventCounter` is a custom `BasePublisher` that tallies `event/event_type` pairs. `publish` is where each event arrives. `close` and `sync_close` mark the publisher as closed.

```python
class EventCounter(BasePublisher):
    """Custom publisher that tallies events by source and phase."""

    def __init__(self) -> None:
        super().__init__({})
        self.counts: Counter[str] = Counter()

    async def publish(self, event: EventModel) -> None:
        self.counts[f"{event.event}/{event.event_type}"] += 1

    async def close(self) -> None:
        self._is_closed = True

    def sync_close(self) -> None:
        self._is_closed = True
```

```python
    publishers: list[BasePublisher] = [ConsolePublisher({"use_logger": True}), counter]

    # A plain list works. CompositePublisher(publishers) is the explicit equivalent, and it
```

A plain list becomes a `CompositePublisher`. Each publisher receives every event, and one failing publisher does not block the others. `OtelPublisher` and its subclasses have `kind = "observability"`; the other publishers here are event publishers (`kind = "events"`). See [Publishers, AI tracing and metrics](#publishers-ai-tracing-and-metrics). `CompositePublisher(publishers)` is the explicit form and adds `add_publisher()` and `remove_publisher()` for changing sinks at runtime.

#### otel_tracing.py

```python
def configure_tracer_provider() -> None:
    # Swap ConsoleSpanExporter for an OTLP exporter to ship spans to Jaeger, Tempo, Datadog, etc.
    provider = TracerProvider()
    provider.add_span_processor(SimpleSpanProcessor(ConsoleSpanExporter()))
    trace.set_tracer_provider(provider)
```

Configure a `TracerProvider` as you would for any OpenTelemetry application. The console exporter prints spans. Swap it for an OTLP exporter to ship spans to Jaeger, Tempo or Datadog.

```python
    publisher = OtelPublisher(level=ObservabilityLevel.STANDARD)
```

`ObservabilityLevel.SPANS` sends timing and structure only. `STANDARD` adds token counts, model name, request parameters and the graph state on node spans, which can contain the conversation. `FULL` is the default and adds prompts, responses and tool input and output on top of that, which may contain personal data. Pass `STANDARD` or `SPANS` to send less.

```python
    agent = ReactAgent(model="gpt-5-mini", tools=[get_inventory], publisher=publisher)
```

Pass the publisher when the graph is created, with `StateGraph(publisher=...)` or the prebuilt agent's `publisher=` argument. A list of publishers becomes a `CompositePublisher`. `OtelPublisher` writes the OTEL GenAI `gen_ai.*` and `tenxgraph.*` attributes only; for Phoenix, LangSmith or Logfire keys use their own publishers. `OtelPublisher` also accepts `user_id_mode="hash"` or `"mask"` to keep raw user ids off spans.

#### brokers.py

```python
def build_publisher(broker: str) -> BasePublisher:
    if broker == "redis":
        # pip install "10xgraph[redis]". mode="stream" uses a Redis Stream instead of pub/sub.
        return RedisPublisher(
            {"url": "redis://localhost:6379/0", "mode": "pubsub", "channel": "tenxgraph.events"}
        )
    if broker == "kafka":
        # pip install "10xgraph[kafka]". TLS and SASL options are opt-in config keys.
        return KafkaPublisher({"bootstrap_servers": "localhost:9092", "topic": "tenxgraph.events"})
    if broker == "rabbitmq":
        # pip install "10xgraph[rabbitmq]". Use an amqps:// URL for TLS.
        return RabbitMQPublisher(
            {
                "url": "amqp://guest:guest@localhost/",
                "exchange": "tenxgraph.events",
                "routing_key": "tenxgraph.events",
            }
        )
    raise SystemExit(f"Unknown BROKER {broker!r}. Use redis, kafka or rabbitmq.")


async def main() -> None:
```

One publisher is built from a plain config dict, selected with the `BROKER` environment variable. Redis supports `mode` `pubsub` or `stream`, Kafka takes `bootstrap_servers` and `topic`, and RabbitMQ takes `url`, `exchange` and `routing_key`. Connections open on first use, so a missing broker shows up as a publish error in the logs, not at import.

#### logfire_langsmith.py

```python
def build_publisher(backend: str) -> OtelPublisher:
    # Secrets come from LOGFIRE_TOKEN / LANGSMITH_API_KEY, never from code.
    if backend == "logfire":
        # pip install "10xgraph[logfire]"
        return LogfirePublisher(service_name="support-agent", level=ObservabilityLevel.STANDARD)
    if backend == "langsmith":
        # pip install "10xgraph[langsmith]"
        return LangsmithPublisher(project="support-agent", level=ObservabilityLevel.STANDARD)
    raise SystemExit("TRACE_BACKEND must be logfire or langsmith")
```

`LogfirePublisher(service_name=...)`, `LangsmithPublisher(project=...)` and `PhoenixPublisher(project=...)` set up their backend's exporter in the constructor, behave like `OtelPublisher`, and add the keys their backend reads. Secrets come from `LOGFIRE_TOKEN`, `LANGSMITH_API_KEY` or `PHOENIX_API_KEY`, never from code. On the API server, the `observability` block of `10xgraph.json` does the same setup for one or several backends at once, and creates each span once. A list of tracing publishers creates one span per backend, so prefer the block for several backends. Combine one tracing publisher with event publishers (Redis, Kafka, RabbitMQ, console) in a list or a `CompositePublisher`.

### Full code

#### console_publisher.py

```python
"""ConsolePublisher: watch the events a 10xGraph run emits, in your terminal.

Every graph, node, LLM and tool step publishes an event. ConsolePublisher prints
them, which is the quickest way to see what the engine is doing while you develop.

Run: python examples/observability/console_publisher.py   (needs OPENAI_API_KEY)
"""

import asyncio
import logging

from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.runtime.publisher import ConsolePublisher


load_dotenv()


def get_time(city: str) -> str:
    """Return the local time in a city."""
    return f"It is 14:05 in {city}."


async def main() -> None:
    # use_logger=True sends events to the "tenxgraph.publisher" logger instead of stdout,
    # so you can route, filter or silence them with normal logging config.
    logging.basicConfig(level=logging.WARNING, format="%(message)s")
    logging.getLogger("tenxgraph.publisher").setLevel(logging.INFO)

    # ReactAgent forwards `publisher` to the StateGraph it builds. With a hand-built graph
    # you would write StateGraph(publisher=ConsolePublisher({"use_logger": True})) instead.
    agent = ReactAgent(
        model="gpt-5-mini",
        tools=[get_time],
        publisher=ConsolePublisher({"use_logger": True}),
    )
    app = agent.compile()

    result = await app.ainvoke(
        {"messages": [Message.text_message("What time is it in Tokyo?")]},
        config={"thread_id": "console-1"},
    )
    print("assistant:", result["messages"][-1].text())

    # Events are published from background tasks. aclose() waits for them and closes the publisher.
    await app.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```

#### composite_publisher.py

```python
"""Several publishers at once: print events and also count them with a custom publisher.

Pass a list to `publisher=` and 10xGraph wraps it in a CompositePublisher. Each
publisher gets every event, and one failing publisher does not block the others.
BasePublisher is the extension point for your own sink.

Run: python examples/observability/composite_publisher.py   (needs OPENAI_API_KEY)
"""

import asyncio
import logging
from collections import Counter

from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.runtime.publisher import (
    BasePublisher,
    CompositePublisher,
    ConsolePublisher,
    EventModel,
)


load_dotenv()


def get_stock_price(symbol: str) -> str:
    """Return a fake stock price."""
    return f"{symbol} is trading at 187.20 USD."


class EventCounter(BasePublisher):
    """Custom publisher that tallies events by source and phase."""

    def __init__(self) -> None:
        super().__init__({})
        self.counts: Counter[str] = Counter()

    async def publish(self, event: EventModel) -> None:
        self.counts[f"{event.event}/{event.event_type}"] += 1

    async def close(self) -> None:
        self._is_closed = True

    def sync_close(self) -> None:
        self._is_closed = True


async def main() -> None:
    logging.basicConfig(level=logging.WARNING, format="%(message)s")
    logging.getLogger("tenxgraph.publisher").setLevel(logging.INFO)

    counter = EventCounter()
    publishers: list[BasePublisher] = [ConsolePublisher({"use_logger": True}), counter]

    # A plain list works. CompositePublisher(publishers) is the explicit equivalent, and it
    # supports add_publisher() / remove_publisher() if you need to change sinks at runtime.
    agent = ReactAgent(model="gpt-5-mini", tools=[get_stock_price], publisher=publishers)
    app = agent.compile()

    result = await app.ainvoke(
        {"messages": [Message.text_message("What is ACME trading at?")]},
        config={"thread_id": "composite-1"},
    )
    print("assistant:", result["messages"][-1].text())
    await app.aclose()

    print("\nevents seen by EventCounter:")
    for key, count in sorted(counter.counts.items()):
        print(f"  {key:<32} {count}")

    # Same thing, built explicitly:
    _ = CompositePublisher([ConsolePublisher(), EventCounter()])


if __name__ == "__main__":
    asyncio.run(main())
```

#### otel_tracing.py

```python
"""OpenTelemetry tracing: turn a 10xGraph run into spans for any OTEL backend.

OtelPublisher rebuilds graph, node, LLM and tool spans from the event stream, with
token counts and model names as attributes. ObservabilityLevel controls how much data
goes on each span. This script prints spans to the console with the OTEL SDK.

Run: python examples/observability/otel_tracing.py   (needs OPENAI_API_KEY)
"""

import asyncio

from dotenv import load_dotenv
from opentelemetry import trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import ConsoleSpanExporter, SimpleSpanProcessor

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.runtime.publisher import ObservabilityLevel, OtelPublisher


load_dotenv()


def get_inventory(sku: str) -> str:
    """Return stock level for a SKU."""
    return f"SKU {sku}: 42 units in stock."


def configure_tracer_provider() -> None:
    # Swap ConsoleSpanExporter for an OTLP exporter to ship spans to Jaeger, Tempo, Datadog, etc.
    provider = TracerProvider()
    provider.add_span_processor(SimpleSpanProcessor(ConsoleSpanExporter()))
    trace.set_tracer_provider(provider)


async def main() -> None:
    configure_tracer_provider()

    # SPANS    -> timing and structure only
    # STANDARD -> adds token counts, model name and request parameters
    # FULL     -> adds prompts, responses and tool I/O (default). May contain personal data.
    publisher = OtelPublisher(level=ObservabilityLevel.STANDARD)

    # Pass the publisher when the graph is created: StateGraph(publisher=publisher), or
    # ReactAgent(publisher=publisher) as here. The publisher is bound into the dependency
    # injection container at that moment.
    agent = ReactAgent(model="gpt-5-mini", tools=[get_inventory], publisher=publisher)
    app = agent.compile()

    result = await app.ainvoke(
        {"messages": [Message.text_message("How many units of SKU-77 do we have?")]},
        config={"thread_id": "otel-1", "user_id": "user-123"},
    )
    print("assistant:", result["messages"][-1].text())

    # Flushes background publish tasks so the final spans are closed before exit.
    await app.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```

#### brokers.py

```python
"""Stream run events to Redis, Kafka or RabbitMQ so other services can consume them.

Pick a broker with the BROKER environment variable (redis, kafka or rabbitmq). Each
publisher takes a plain config dict and connects on first use. A consumer elsewhere
(a dashboard, an audit service, a billing job) reads the JSON events from the broker.

Run: BROKER=redis python examples/observability/brokers.py   (needs OPENAI_API_KEY and a broker)
"""

import asyncio
import os

from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.runtime.publisher import (
    BasePublisher,
    KafkaPublisher,
    RabbitMQPublisher,
    RedisPublisher,
)


load_dotenv()


def get_order_status(order_id: str) -> str:
    """Return the status of an order."""
    return f"Order {order_id} is out for delivery."


def build_publisher(broker: str) -> BasePublisher:
    if broker == "redis":
        # pip install "10xgraph[redis]". mode="stream" uses a Redis Stream instead of pub/sub.
        return RedisPublisher(
            {"url": "redis://localhost:6379/0", "mode": "pubsub", "channel": "tenxgraph.events"}
        )
    if broker == "kafka":
        # pip install "10xgraph[kafka]". TLS and SASL options are opt-in config keys.
        return KafkaPublisher({"bootstrap_servers": "localhost:9092", "topic": "tenxgraph.events"})
    if broker == "rabbitmq":
        # pip install "10xgraph[rabbitmq]". Use an amqps:// URL for TLS.
        return RabbitMQPublisher(
            {
                "url": "amqp://guest:guest@localhost/",
                "exchange": "tenxgraph.events",
                "routing_key": "tenxgraph.events",
            }
        )
    raise SystemExit(f"Unknown BROKER {broker!r}. Use redis, kafka or rabbitmq.")


async def main() -> None:
    broker = os.getenv("BROKER", "redis").lower()
    agent = ReactAgent(
        model="gpt-5-mini",
        tools=[get_order_status],
        publisher=build_publisher(broker),
    )
    app = agent.compile()

    result = await app.ainvoke(
        {"messages": [Message.text_message("Where is order 8841?")]},
        config={"thread_id": f"{broker}-1", "user_id": "user-123"},
    )
    print("assistant:", result["messages"][-1].text())
    print(f"events published to {broker}")

    # Waits for queued publishes and closes the broker connection.
    await app.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```

#### logfire_langsmith.py

```python
"""Send traces to Logfire or LangSmith by swapping in a pre-configured publisher.

LogfirePublisher and LangsmithPublisher are OtelPublisher subclasses. Creating one
configures the OTEL exporter, so there is no separate tracer setup. Pick a backend
with TRACE_BACKEND.

Run: TRACE_BACKEND=logfire python examples/observability/logfire_langsmith.py
     (needs OPENAI_API_KEY plus LOGFIRE_TOKEN or LANGSMITH_API_KEY)
"""

import asyncio
import os

from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.runtime.publisher import (
    LangsmithPublisher,
    LogfirePublisher,
    ObservabilityLevel,
    OtelPublisher,
)


load_dotenv()


def get_ticket(ticket_id: str) -> str:
    """Return the status of a support ticket."""
    return f"Ticket {ticket_id} is open and assigned to the billing team."


def build_publisher(backend: str) -> OtelPublisher:
    # Secrets come from LOGFIRE_TOKEN / LANGSMITH_API_KEY, never from code.
    if backend == "logfire":
        # pip install "10xgraph[logfire]"
        return LogfirePublisher(service_name="support-agent", level=ObservabilityLevel.STANDARD)
    if backend == "langsmith":
        # pip install "10xgraph[langsmith]"
        return LangsmithPublisher(project="support-agent", level=ObservabilityLevel.STANDARD)
    raise SystemExit("TRACE_BACKEND must be logfire or langsmith")


async def main() -> None:
    backend = os.getenv("TRACE_BACKEND", "logfire").lower()

    agent = ReactAgent(
        model="gpt-5-mini",
        tools=[get_ticket],
        publisher=build_publisher(backend),
    )
    app = agent.compile()

    result = await app.ainvoke(
        {"messages": [Message.text_message("What is the status of ticket T-311?")]},
        config={"thread_id": f"{backend}-1"},
    )
    print("assistant:", result["messages"][-1].text())
    await app.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```


Source on GitHub: [examples/observability](https://github.com/10xGraph/10xGraph/tree/main/agentflow/examples/observability)

### Expected output

Illustrative output of `composite_publisher.py` (console lines trimmed):

```text
1730123456.1 -> Source: MAIN.start:-> Payload: {...} -> {...}
...
assistant: ACME is trading at 187.20 USD.

events seen by EventCounter:
  graph_execution/end              1
  graph_execution/start            1
  llm_call/end                     2
  llm_call/start                   2
  node_execution/end               3
  tool_execution/progress          1
```

### Using a different model

Change the model string and install the matching extra. For Gemini use `model="gemini-2.5-flash"` with `pip install "10xgraph[google-genai]"` and `GEMINI_API_KEY`. For Anthropic use `model="claude-sonnet-5-5"` with `pip install "10xgraph[anthropic]"` and `ANTHROPIC_API_KEY`. Publishers do not depend on the model.

### Next steps

- [Callbacks](/docs/build/routing-and-callbacks#example) hooks into individual model and tool calls instead of the event stream.
- [Graceful shutdown](/docs/serve/deploy#graceful-shutdown-example) covers flushing publishers and checkpointers on SIGTERM.
- [Streaming](/docs/build/streaming#example) streams chunks to the caller of a single run.
