---
title: Agent
seoTitle: "Agent class API reference (Python)"
description: "Reference for the Agent class: constructor, providers, retry, fallback, reasoning and memory, plus the LLM utilities and response converters underneath it."
section: "Reference"
group: "Python library"
order: 30
label: Agent
updated: "2026-12-23"
---

The `Agent` class is a graph node that calls an LLM through the native OpenAI, Google, or Anthropic SDK. It handles message conversion, tool calls, memory retrieval, skills, streaming, and retries for you. Add it to a `StateGraph` as a node, and the graph supplies state and routing.

The lower layers are documented here too: the [LLM utilities](#llm-utilities) that detect providers and build SDK clients, and the [response adapters](#response-adapters) that turn provider responses into `Message` objects.

## On this page

- [Import path](#import-path)
- [Agent](#agent)
- [Supported providers](#supported-providers)
- [Retry configuration](#retry-configuration)
- [Reasoning models](#reasoning-models)
- [Fallback models](#fallback-models)
- [Model registry](#model-registry)
- [Memory-augmented agent](#memory-augmented-agent)
- [Multimodal config](#multimodal-config)
- [LLM provider utilities](#llm-utilities)
- [Response converters](#response-adapters)
- [Common errors](#common-errors)
- [Related pages](#related-pages)

## Import path

```python
from tenxgraph.core.graph import Agent, RetryConfig, StateGraph, ToolNode
```

---

## Agent

Initializes an LLM-calling graph node for use in a StateGraph.

### Signature

```python
def __init__(
    self,
    model: str,
    output_type: str = "text",
    system_prompt: list[dict[str, Any]] | None = None,
    tool_node: str | ToolNode | None = None,
    extra_messages: list[Message] | None = None,
    trim_context: bool = False,
    tools_tags: set[str] | None = None,
    reasoning_config: dict[str, Any] | bool | None = True,
    skills: SkillConfig | None = None,
    memory: MemoryConfig | None = None,
    retry_config: RetryConfig | bool | None = True,
    fallback_models: list[str | tuple[str, str]] | None = None,
    multimodal_config: MultimodalConfig | None = None,
    output_schema: type[BaseModel] | None = None,
    model_registry: dict[str, dict[str, Any]] | None = None,
    model_config_key: str = "model",
    **kwargs,
) -> None
```

### Parameters

| Parameter | Type | Default | Description |
|---|---|---|---|
| `model` | `str` | **required** | Model identifier. Examples: `"gpt-4o"`, `"gemini-2.5-flash"`, `"claude-sonnet-5"`. A recognized provider prefix (`openai/`, `gpt/`, `google/`, `gemini/`, `anthropic/`, `claude/`) selects the provider and is stripped. Any other name is sent as is to the OpenAI-compatible client. |
| `provider` | `str \| None` | `None` | (via kwargs) Provider name: `"openai"`, `"google"`, `"anthropic"`. If omitted, inferred from model name. |
| `output_type` | `str` | `"text"` | Output modality: `"text"`, `"image"`, `"video"`, `"audio"`, or `"json"` (legacy, prefer `output_schema`). Support depends on the provider: Anthropic allows only `"text"` and `"json"`, OpenAI has no `"video"`. |
| `system_prompt` | `list[dict] \| None` | `None` | System prompt as list of message dicts: `[{"role": "system", "content": "..."}]`. Supports state field interpolation with `{field_name}` placeholders filled from the state at run time. A missing field stays as written and the rest is still filled. |
| `tool_node` | `str \| ToolNode \| None` | `None` | Tools for the agent. Pass a `ToolNode` instance or a string naming a graph node whose `func` is a `ToolNode`. Resolved at execution time. |
| `extra_messages` | `list[Message] \| None` | `None` | Additional messages sent after the conversation history on each LLM call. Text supports `{field}` state placeholders, like `system_prompt`. See [Per-request context and prompt caching](/docs/build/agents#per-request-context-and-prompt-caching). |
| `trim_context` | `bool` | `False` | Trim conversation history to fit within the model's context window. |
| `tools_tags` | `set[str] \| None` | `None` | Filter ToolNode tools by tag. Only tools with matching tags are offered to the LLM. |
| `api_style` | `str` | `"responses"`, or `"chat"` when `base_url` is set | (via kwargs) OpenAI API style: `"chat"` (Chat Completions) or `"responses"` (Responses API). An explicit value always wins. With `"responses"` and a `base_url`, a server that rejects the Responses API is probed once, then the Agent uses Chat Completions for its lifetime. Any other value raises `ValueError`. |
| `reasoning_config` | `dict \| bool \| None` | `True` | Reasoning config for models supporting extended thinking. `True` (or unset) turns reasoning on at each provider's lowest effort (OpenAI `"minimal"`, Anthropic `"low"`, Google `"low"`), `False` or `None` disables, a dict sets model-specific options. See [Reasoning models](#reasoning-models). |
| `skills` | `SkillConfig \| None` | `None` | Agent Skills configuration per agentskills.io spec. Injects skill catalog and activation/read tools. See [`skills`](/docs/reference/python/skills). |
| `memory` | `MemoryConfig \| None` | `None` | Long-term memory config for retrieving relevant context before each LLM call. See [Memory](#memory-augmented-agent). |
| `retry_config` | `RetryConfig \| bool \| None` | `True` | Retry logic for transient API errors. `True` uses defaults; `False` or `None` disables; pass `RetryConfig` for tuning. See [Retry configuration](#retry-configuration). |
| `fallback_models` | `list[str \| tuple[str, str]] \| None` | `None` | Ordered fallback models to try if primary exhausts retries. Each entry: model string (inherits provider) or `(model, provider)` tuple. A string that is a `model_registry` name is that entry. |
| `multimodal_config` | `MultimodalConfig \| None` | `None` | Image and document handling limits for multimodal requests. See [`media`](/docs/reference/python/media#multimodalconfig). |
| `output_schema` | `type[BaseModel] \| None` | `None` | Pydantic model that the final text output must conform to. Not allowed with `"image"`, `"video"`, or `"audio"` output. |
| `model_registry` | `dict[str, dict] \| None` | `None` | Named models a run can pick from, as `{name: entry}`. With a registry, `model` names the default entry. See [Model registry](#model-registry). |
| `model_config_key` | `str` | `"model"` | The run config key that names the entry for a run. Used only with `model_registry`. |
| `use_vertex_ai` | `bool` | `False` | (via kwargs) Google provider only. Route Gemini through Vertex AI instead of Gemini API. Defaults to true when `GOOGLE_GENAI_USE_VERTEXAI=true`. For Claude it selects the Vertex backend. |
| `base_url` | `str \| None` | `None` | (via kwargs) Base URL for OpenAI-compatible APIs (Ollama, vLLM, OpenRouter, DeepSeek, etc.). |
| `http_client` | `httpx2.AsyncClient \| httpx.AsyncClient \| None` | `None` | (via kwargs) Your own async HTTP client for the provider SDK, for example one with a client certificate (mTLS) or a proxy. OpenAI, Anthropic and Google (Gemini API and Vertex AI). Use `httpx2.AsyncClient` for openai 3.x and anthropic 1.x, `httpx.AsyncClient` for openai 1.x/2.x and google-genai 1.x/2.x (google-genai 3.x takes either). A fallback on the same provider reuses it. A `(model, provider)` fallback on another provider raises `ValueError`: use a `model_registry` entry with its own `http_client`. See [Use mutual TLS](/docs/serve/security/protect-the-server#mutual-tls). |
| `**kwargs` | any | none | Provider-specific settings, named as the provider SDK names them (`temperature`, `max_tokens`, `top_p`, `top_k`, `service_tier`, `cache_control`, `seed`, ...). Forwarded only when the SDK being called defines them. See [Provider-specific settings](#provider-specific-settings). |

### Provider-specific settings

Keyword arguments that `Agent` does not read itself are kept in `llm_kwargs` and passed to the provider call. `ReactAgent(...)` forwards its extra keyword arguments to `Agent`. Name each one as the provider SDK does:

| Provider | Examples | Checked against |
|---|---|---|
| Anthropic | `cache_control`, `service_tier`, `inference_geo`, `metadata` | the parameters of `messages.create` / `messages.stream` |
| OpenAI (Responses API, the default) | `prompt_cache_key`, `prompt_cache_retention`, `service_tier` | the parameters of `responses.create` / `chat.completions.create` |
| Google | `seed`, `safety_settings`, `cached_content`, `top_k` | the fields of `types.GenerateContentConfig` |

10xGraph forwards a setting only if the SDK being called defines it. Otherwise it is not sent and a warning names the key and the provider. This means one agent can carry settings for several providers, which works when the model is picked at runtime or a fallback model switches provider. A parameter added in a newer SDK works after you upgrade the SDK, with no 10xGraph release.

The check is by name only. If the SDK accepts the name but the API or model refuses the value (a wrong value, a model without that feature, or a name two SDKs share with different meanings such as `metadata` or `service_tier`), the provider returns its error as usual. With a [model registry](#model-registry), put such a name in the entry of the one provider that means it.

Settings 10xGraph reads itself (`provider`, `base_url`, `api_key`, `api_style`, `use_vertex_ai`, `anthropic_backend`, `anthropic_cache`, `stream_idle_timeout`) are not forwarded. Anthropic prompt caching is on by default; `anthropic_cache=False` turns it off. See [Anthropic](/docs/build/models#anthropic). OpenAI and Gemini cache on the provider side, with nothing to switch on.

### Returns

`None`. The constructor builds the node. When the graph runs it, the agent reads the state, calls the model, and appends the response to the message list.

### Raises

| Exception | Condition |
|---|---|
| `ImportError` | Required provider SDK not installed (e.g., `google-genai`, `openai`, `anthropic` packages). |
| `ValueError` | `output_type` is not supported by the resolved provider, `output_schema` is combined with image, video, or audio output, `api_style` is not `"chat"` or `"responses"`, or an explicit `provider` is not `google`, `openai`, or `anthropic`. A `model_registry` that is empty, has an entry without a `model` string, does not contain the name given as `model`, or is combined with `provider`, `base_url`, `api_key`, `api_style`, `use_vertex_ai` or `anthropic_backend` on the Agent also raises `ValueError`. |

### Example

```python
from tenxgraph.core.graph import Agent, StateGraph, ToolNode
from tenxgraph.utils import END

# Define tools (set OPENAI_API_KEY and install "10xgraph[openai]" first)
def get_weather(location: str) -> str:
    """Get weather for a location."""
    return f"Sunny in {location}"

def get_time() -> str:
    """Get current time."""
    return "3:00 PM"

# Create agent with tools
tool_node = ToolNode([get_weather, get_time])
agent = Agent(
    model="gpt-4o",
    system_prompt=[{"role": "system", "content": "You are a helpful assistant."}],
    tool_node=tool_node,
)

# Use in a graph
graph = StateGraph()
graph.add_node("MAIN", agent)
graph.add_node("TOOL", tool_node)
graph.set_entry_point("MAIN")

# Route: call tools if requested, else end
def should_continue(state):
    last = state.context[-1]
    if last.role == "assistant" and getattr(last, "tools_calls", None):
        return "TOOL"
    return END

graph.add_conditional_edges("MAIN", should_continue, {"TOOL": "TOOL", END: END})
graph.add_edge("TOOL", "MAIN")

app = graph.compile()
```

---

## Supported providers

| Provider | Backend | Models |
|---|---|---|
| [`"openai"`](/docs/build/models#openai) | OpenAI API | `gpt-4o`, `gpt-4o-mini`, `o1`, `o3`, `o4-mini`, plus OpenAI-compatible models via `base_url` |
| [`"google"`](/docs/build/models#google) | Gemini API or Vertex AI | `gemini-2.5-flash`, `gemini-2.5-pro`, `gemini-2.0-flash` |
| [`"anthropic"`](/docs/build/models#anthropic) | Claude API (direct, Vertex AI, or Bedrock) | `claude-*` models, for example `claude-sonnet-5` |

The `"google"` provider supports both Gemini API and Vertex AI. Toggle Vertex AI with `use_vertex_ai=True` on the agent or set `GOOGLE_GENAI_USE_VERTEXAI=true`.

### Provider inference

If `provider` is omitted, the library infers it from the `model` string, after stripping a recognized `provider/` prefix:

| Model name | Provider |
|---|---|
| Starts with `claude-` or `anthropic.` | `"anthropic"` |
| Starts with `gemini-`, `imagen-`, `veo-`, or `chirp` | `"google"` |
| Starts with `gpt-`, `o1-`, `o3-`, or `o4-` | `"openai"` |
| Anything else | `"openai"` (logged at info level) |

With `use_vertex_ai=True`, every non-Claude model resolves to `"google"`. Pass `provider` explicitly for names that do not match, such as `provider="google"` for a custom Gemini deployment.

For Anthropic, the `anthropic_backend` kwarg selects the backend: `None` (direct Claude API, default), `"vertex"` (Vertex AI), or `"bedrock"` (AWS Bedrock). Bedrock model IDs keep the `anthropic.` prefix.

---

## Retry configuration

By default, `Agent` retries transient API errors (429, 500, 502, 503, 529) with exponential back-off. Configure with `retry_config`:

```python
from tenxgraph.core.graph.agent_internal.constants import RetryConfig

# Enable with defaults
agent = Agent(model="gpt-4o", retry_config=True)

# Customize retry behavior
agent = Agent(
    model="gpt-4o",
    retry_config=RetryConfig(
        max_retries=5,
        initial_delay=2.0,
        max_delay=60.0,
        backoff_factor=2.0,
    ),
)

# Disable retries
agent = Agent(model="gpt-4o", retry_config=False)
```

### RetryConfig fields

| Field | Default | Description |
|---|---|---|
| `max_retries` | `3` | Attempts against the primary model before trying fallbacks. |
| `initial_delay` | `1.0` | Seconds before the first retry. |
| `max_delay` | `30.0` | Upper bound on exponential back-off delay. |
| `backoff_factor` | `2.0` | Multiplier after each retry. |
| `retryable_status_codes` | `{429, 500, 502, 503, 529}` | HTTP status codes treated as transient. |
| `circuit_breaker_enabled` | `False` | Track consecutive failures per (provider, model) pair and skip open circuits. |
| `circuit_breaker_threshold` | `5` | Consecutive failures that open a circuit. |
| `circuit_breaker_reset_timeout` | `30.0` | Seconds a circuit stays open before retrying. |
| `jitter` | `0.25` | Fraction of each back-off delay that is randomised, so parallel runs do not retry in step. `0` disables it. |
| `max_concurrent_calls` | `None` | Opt-in cap on in-flight LLM requests per provider for one `Agent`. |
| `distributed_max_concurrent_calls` | `None` | Opt-in cap on in-flight requests per (provider, model) shared by every process on the same Redis. Off by default; fails open with a WARNING when Redis is down. Needs `distributed_redis` or `distributed_redis_url`. |
| `distributed_redis` | `None` | Async Redis client for the shared cap. |
| `distributed_redis_url` | `None` | Redis URL used to build a client when none is passed. |
| `distributed_lease_seconds` | `300.0` | How long a slot is held before it counts as abandoned. A running call renews the lease every third of this time, so it only has to outlast a crashed process. |
| `distributed_key_prefix` | `""` | Prefix for the Redis key. |

If the cap is set with neither a client nor a URL, 10xGraph logs a warning and the shared cap stays off. For a streaming call, the cap covers opening the stream, not reading it. Waiting for a free slot has no timeout of its own, so keep `distributed_lease_seconds` close to your real call time.

When `circuit_breaker_enabled=True`, consecutive failures to a (provider, model) pair open its circuit, causing calls to skip it and try the next fallback for `circuit_breaker_reset_timeout` seconds. After the timeout, one trial is allowed; success closes the circuit.

```python
agent = Agent(
    model="gpt-4o",
    fallback_models=["gpt-4o-mini"],
    retry_config=RetryConfig(
        circuit_breaker_enabled=True,
        circuit_breaker_threshold=5,
        circuit_breaker_reset_timeout=30.0,
    ),
)
```

---

## Reasoning models

Reasoning-capable models (for example OpenAI o-series and Gemini thinking models) are controlled with `reasoning_config`. Reasoning is on by default at each provider's lowest effort that still reasons (OpenAI `"minimal"`, Anthropic `"low"`, Google `"low"`, which is `thinking_budget=512`). The values are in `DEFAULT_REASONING_EFFORT_BY_PROVIDER` and are resolved per request, so a fallback model on another provider gets its own value. Pass a dict such as `{"effort": "medium"}` for more:

```python
# Enable reasoning with default effort
agent = Agent(model="o4-mini", reasoning_config=True)

# Disable reasoning (False or None)
agent = Agent(model="o4-mini", reasoning_config=False)

# OpenAI: effort level
agent = Agent(model="o4-mini", reasoning_config={"effort": "high"})

# Google: explicit thinking budget (tokens)
agent = Agent(model="gemini-2.5-pro", reasoning_config={"thinking_budget": 8000})
```

`effort` applies to all providers, `summary` is OpenAI-only, and `thinking_budget` is Google-only and overrides `effort`. For Gemini, `effort` maps to a budget: `"low"` is 512 tokens, `"medium"` is 8192, `"high"` is 24576.

---

## Fallback models

When the primary model fails (after exhausting retries), try fallbacks in order:

```python
agent = Agent(
    model="gpt-4o",
    fallback_models=[
        "gpt-4o-mini",                    # same provider
        ("gemini-2.5-flash", "google"),   # explicit provider
    ],
)
```

---

## Model registry

One Agent can run on several models, each with its own provider, base URL, key and settings. Register them by name, then pick one per run. The registry you write is the allowlist: a run can only choose a name you registered.

```python
from tenxgraph.core.graph import Agent

agent = Agent(
    model="openai",  # the default entry
    model_registry={
        "openai": {"model": "gpt-5-mini"},
        "gemini": {"model": "gemini-2.5-flash", "safety_settings": [...]},
        "vllm": {
            "provider": "openai",
            "model": "deepseek-r1",
            "base_url": "http://gpu1:8000/v1",
            "api_style": "chat",
        },
    },
    fallback_models=["gemini"],
)

# Default entry
await app.ainvoke(state, config={"thread_id": "t1"})
# Another entry
await app.ainvoke(state, config={"thread_id": "t2", "model": "vllm"})
```

### Entries

An entry is a plain dict. It takes the keys the Agent takes for a model:

| Key | Notes |
|---|---|
| `model` | Required. The model string sent to the provider. |
| `provider` | `"openai"`, `"google"` or `"anthropic"`. Inferred from `model` when omitted, as for a single model. |
| `base_url`, `api_key`, `api_style`, `use_vertex_ai`, `anthropic_backend` | Endpoint and credentials of this entry only. `api_style` defaults to `"chat"` when `base_url` is set, else `"responses"`. |
| `reasoning_config`, `retry_config` | This entry's own setting. |
| Provider keywords | `temperature`, `service_tier`, `safety_settings` and so on, filtered by the entry's SDK. See [Provider-specific settings](#provider-specific-settings). |

### Defaults and shared settings

- `model=` names the default entry. A run that names no entry, or `None`, uses it.
- With a registry, `provider`, `base_url`, `api_key`, `api_style`, `use_vertex_ai` or `anthropic_backend` on the Agent as well raises `ValueError`. Put them in the entries.
- Provider keywords and `reasoning_config` on the Agent are shared defaults for every entry. An entry's own keys win.
- Each call filters the keywords against that entry's SDK, so a default meant for one provider does not break another.

### Pick a model per run

Put the entry name in the run config under `model`, or under the key you set with `model_config_key`:

```python
await app.ainvoke(state, config={"thread_id": "t1", "model": "vllm"})
```

- A name that is not registered, or a value that is not a string, raises `ModelNotFoundError` before the model is called. The message lists the registered names: `model 'x' is not registered on agent node 'MAIN'; registered: openai, gemini, vllm`.
- A raw model string is never accepted. `config={"model": "gpt-5"}` fails unless `"gpt-5"` is a registry name.
- An Agent without a registry ignores the key.
- Every Agent node with a registry in the graph reads its own key. Give a supervisor and a worker different `model_config_key` values, such as `"supervisor_model"` and `"worker_model"`, to pick them separately.

`ModelNotFoundError` is in `tenxgraph.core.exceptions` and is a subclass of `ValueError`. It carries no keys or URLs.

### Clients and concurrent runs

Each entry gets its own client, built once on first use, with only that entry's `api_key` and `base_url`. The Agent is not changed by a run, so concurrent runs on different entries do not affect each other.

### Fallbacks

A string in `fallback_models` that is a registry name is that entry, with its own client and settings. Any other string, and `(model, provider)` tuples, work as before and use the default entry's provider and credentials.

### Switching models in a thread

You can switch entries between runs of the same thread. There is a cost: the earlier reasoning of the other provider is not replayed, and the prompt cache starts cold.

### Prebuilt agents

`ReactAgent`, `PlanActReflectAgent`, `StructuredOutputAgent` and `SupervisorTeamAgent` pass `model_registry` and `model_config_key` to their inner Agents.

- `PlanActReflectAgent`: `plan_model` and `reflect_model` may be entry names.
- `SupervisorTeamAgent`: pass them as keyword arguments, they go to the supervisor Agent. `supervisor_model` is an entry name. Workers are Agents you build, so give them their own registry if they need one.
- `StructuredOutputAgent` chooses its Gemini two-step path (schema and tools in separate calls) from the default entry when the graph is built. A run that switches to a Gemini entry does not use it.

### List the choices

`generate_graph()["info"]["models"]` lists, per Agent node with a registry, the default, the names and the config key. It never holds model strings, keys or URLs:

```python
app.generate_graph()["info"]["models"]
# {"MAIN": {"default": "openai", "names": ["openai", "gemini", "vllm"], "config_key": "model"}}
```

The API returns the same under `info.models` of [`GET /v1/graph`](/docs/reference/rest-api/graph#get-v1graph), so a frontend can build a model dropdown from it. See [Model providers](/docs/build/models#choose-the-model-per-run).

---

## Memory-augmented agent

Pass a `MemoryConfig` as `memory` to give the agent long-term memory. Here `my_qdrant_store` stands for a `BaseStore` you have created (see the memory stores reference):

```python
from tenxgraph.storage.store import MemoryConfig, ReadMode

memory_config = MemoryConfig(
    store=my_qdrant_store,
    retrieval_mode=ReadMode.POSTLOAD,
    limit=5,
)

agent = Agent(
    model="gpt-4o",
    system_prompt=[{"role": "system", "content": "You are a helpful assistant."}],
    memory=memory_config,
)

# Provide the store when compiling the graph
app = graph.compile(store=my_qdrant_store)
```

`retrieval_mode` is a `ReadMode`: `NO_RETRIEVAL`, `PRELOAD`, or `POSTLOAD` (the `MemoryConfig` default). With `POSTLOAD`, the agent also exposes user and agent memory tools to the model. `MemoryConfig` fields are `store`, `retrieval_mode`, `limit`, `score_threshold`, `max_tokens`, `inject_system_prompt`, `config`, `user_memory`, and `agent_memory`. Defaults: `limit=5`, `score_threshold=0.0`, `inject_system_prompt=True`. With `PRELOAD`, memories are added to the latest user message for that request only, not to the system prompt ([why](/docs/build/memory#why-memories-are-not-system-text)). See [`memory-stores`](/docs/reference/python/memory-stores) for details.

---

## Multimodal config

Use `multimodal_config` to limit image and document processing for multimodal requests:

```python
from tenxgraph.storage.media.config import MultimodalConfig

agent = Agent(
    model="gpt-4o",
    multimodal_config=MultimodalConfig(
        max_image_size_mb=10.0,
        max_image_dimension=2048,
    ),
)
```

`MultimodalConfig` fields: `max_image_size_mb` (default 10.0), `max_image_dimension` (default 2048) and `supported_image_types`. `image_handling`, `document_handling` and `supported_doc_types` are deprecated and removed in 2.0: nothing reads them.

---

<a id="llm-utilities"></a>

## LLM provider utilities

The `tenxgraph.core.llm` module is the provider layer under `Agent`. It detects the provider from a model name, makes single-turn calls to Google, OpenAI, or Anthropic, builds native async SDK clients, and sets the default request timeout.

### When to use this

`tenxgraph.core.llm` is the thin provider layer that `Agent` and the evaluation judges sit on. Use it directly when you need a single-turn LLM call outside a graph, when you want a raw provider SDK client, or when you need to change the default request timeout process-wide.

For agent behaviour inside a graph, use [`Agent`](/docs/reference/python/agent) instead. This module has no state, no tools, and no retries. For batch jobs, call the provider SDK's batch API directly.

### Import paths

```python
from tenxgraph.core.llm import (
    DEFAULT_LLM_TIMEOUT_SECONDS,
    call_llm,
    create_llm_client,
    detect_provider,
    get_default_llm_timeout,
    resolve_provider_and_model,
    set_default_llm_timeout,
)
```

---

### `call_llm`

```python
async def call_llm(
    model: str,
    prompt: str,
    *,
    system_prompt: str | None = None,
    max_tokens: int = 1024,
    temperature: float = 0.3,
    json_mode: bool = False,
    use_vertex_ai: bool = False,
    api_style: Literal["responses", "chat"] = "responses",
    **llm_kwargs: Any,
) -> tuple[str, int, int, int]
```

Single-turn call with provider auto-detection. The provider and model name are resolved with `resolve_provider_and_model`, a client is created for the provider, and the request is dispatched to the matching backend (Google, OpenAI, or Anthropic).

| Parameter | Type | Default | Description |
|---|---|---|---|
| `model` | `str` | **required** | Model identifier, e.g. `"gemini-2.0-flash"`, `"gpt-4o-mini"`, `"claude-haiku-4-5"`. A recognised `provider/` prefix is stripped before the request is sent. |
| `prompt` | `str` | **required** | The user-turn content. |
| `system_prompt` | `str \| None` | `None` | System instruction prepended to the request. |
| `max_tokens` | `int` | `1024` | Maximum tokens to generate. |
| `temperature` | `float` | `0.3` | Sampling temperature. |
| `json_mode` | `bool` | `False` | Ask for JSON output. Google and OpenAI use their native JSON modes. Anthropic has no equivalent, so an instruction is appended to the system prompt. |
| `use_vertex_ai` | `bool` | `False` | Use the Google Vertex AI client for Google models. Claude model names still resolve to Anthropic. |
| `api_style` | `"responses" \| "chat"` | `"responses"` | OpenAI only. `"responses"` uses `client.responses.create`. Use `"chat"` for models that only support the legacy Chat Completions endpoint. |
| `**llm_kwargs` | any | none | Provider-specific parameters forwarded to the underlying API call. `anthropic_backend` is consumed here to pick the Anthropic backend. |

For Anthropic, `temperature` is dropped for current Claude models that reject it, so it has no effect there.

**Returns:** the plain tuple `(text, input_tokens, output_tokens, cache_read_tokens)`. Token counts are `0` when the provider does not report them.

```python
import asyncio

from tenxgraph.core.llm import call_llm


async def main() -> None:
    text, in_tokens, out_tokens, cached = await call_llm(
        "gemini-2.5-flash",
        "Summarise this ticket in one sentence.",
        system_prompt="You are terse.",
        max_tokens=128,
    )
    print(text, in_tokens, out_tokens, cached)


asyncio.run(main())  # needs GEMINI_API_KEY or GOOGLE_API_KEY
```

#### Provider-specific `llm_kwargs`

| Provider | Key | Effect |
|---|---|---|
| Google | `cached_content="cachedContents/abc123"` | Attach an explicit Gemini context cache created through the Google SDK. |
| OpenAI | `prompt_cache_key="my-agent-v1"` | Improve cache hit rates across requests that share a long system-prompt prefix. |
| OpenAI | `prompt_cache_retention="24h"` | Extend cache retention on models that support it (the source notes gpt-5.5 and later). The default is in-memory and short-lived. |

---

### `resolve_provider_and_model`

```python
def resolve_provider_and_model(
    model: str,
    use_vertex_ai: bool = False,
) -> tuple[str, str]
```

Resolves a model string into a concrete `(provider, model)` pair suitable for passing to a client. Unlike `detect_provider`, this also returns the model name to send to the provider.

A recognised `provider/` prefix (`gemini`, `google`, `openai`, `gpt`, `anthropic`, `claude`) is stripped because the provider is selected from the prefix. An unrecognised prefix is kept intact; it may be an OpenAI-compatible or HuggingFace-style identifier where the slash is part of the real model name, e.g. `meta-llama/Llama-3-70b`. Such models always resolve to the `openai` provider.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `model` | `str` | **required** | Model identifier, optionally prefixed with `"provider/"`. |
| `use_vertex_ai` | `bool` | `False` | When True, selects `"google"` unless the model is a Claude model. |

**Returns:** A `(provider, model)` tuple where provider is `"google"`, `"openai"`, or `"anthropic"`.

```python
provider, model = resolve_provider_and_model("gemini/gemini-2.5-flash")
# ("google", "gemini-2.5-flash")

provider, model = resolve_provider_and_model("openai/qwen-2.5-72b")
# ("openai", "qwen-2.5-72b")

provider, model = resolve_provider_and_model("meta-llama/Llama-3-70b")
# ("openai", "meta-llama/Llama-3-70b")  -- unrecognised prefix kept intact
```

---

### `detect_provider`

```python
def detect_provider(model: str, use_vertex_ai: bool = False) -> str
```

Infers the provider from a model name. Returns `"google"`, `"openai"`, or `"anthropic"`. It returns only the provider; use `resolve_provider_and_model` when you also need the model name to send.

Resolution order:

1. A recognised `provider/` prefix wins: `gemini/`, `google/` map to `"google"`; `openai/`, `gpt/` map to `"openai"`; `anthropic/`, `claude/` map to `"anthropic"`. An unrecognised prefix is stripped and detection continues on the remainder.
2. Names starting with `claude-` or `anthropic.` map to `"anthropic"`, even when `use_vertex_ai=True`.
3. `use_vertex_ai=True` returns `"google"`.
4. Names starting with `gemini-`, `imagen-`, `veo-`, or `chirp` map to `"google"`.
5. Names starting with `gpt-`, `o1-`, `o3-`, or `o4-` map to `"openai"`.
6. Anything else defaults to `"openai"`, logged at info level.

```python
detect_provider("gemini-2.5-flash")        # "google"
detect_provider("claude-haiku-4-5")        # "anthropic"
detect_provider("openai/qwen-2.5-72b")     # "openai"
detect_provider("llama-3.3-70b")           # "openai" (fallback, logged)
```

---

### `create_llm_client`

```python
def create_llm_client(
    provider: str,
    *,
    use_vertex_ai: bool = False,
    base_url: str | None = None,
    api_key: str | None = None,
    anthropic_backend: str | None = None,
    **extra_kwargs: Any,
) -> Any
```

Creates a native async SDK client for the given provider.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `provider` | `str` | **required** | `"google"`, `"openai"`, or `"anthropic"`. Anything else raises `ValueError`. |
| `use_vertex_ai` | `bool` | `False` | Google only. Builds a Vertex AI client from `GOOGLE_CLOUD_PROJECT` and `GOOGLE_CLOUD_LOCATION`. Has no effect on other providers. |
| `base_url` | `str \| None` | `None` | Custom base URL, for example for OpenAI-compatible APIs such as Ollama or vLLM. For Google it sets `HttpOptions.base_url`. |
| `api_key` | `str \| None` | `None` | Explicit API key. Falls back to the provider's environment variable when omitted. |
| `anthropic_backend` | `str \| None` | `None` | Anthropic only. Backend selector: `None` (Claude API), `"vertex"` (Anthropic on Vertex AI), or `"bedrock"` (Anthropic on AWS Bedrock). |
| `**extra_kwargs` | any | none | Forwarded to the OpenAI or Anthropic SDK constructor. Only recognised constructor keys (for example `timeout`, `max_retries`, `default_headers`, `http_client`) are passed through; others are ignored. The Google client reads only `timeout` and `http_client`. `http_client` is an `httpx2.AsyncClient` for openai 3.x and anthropic 1.x, an `httpx.AsyncClient` for google-genai 1.x and 2.x (3.x takes either). See [Use mutual TLS](/docs/serve/security/protect-the-server#mutual-tls). |

**Raises:** `ImportError` when the provider SDK is not installed, `ValueError` for an unsupported provider, an unsupported `anthropic_backend`, or missing required configuration (for example `GOOGLE_CLOUD_PROJECT` for Vertex AI, or no Gemini key for Google).

The Anthropic extras are `10xgraph[anthropic]`, `10xgraph[anthropic-vertex]`, and `10xgraph[anthropic-bedrock]`.

```python
from tenxgraph.core.llm import create_llm_client

# OpenAI-compatible local server
client = create_llm_client(
    "openai",
    base_url="http://localhost:11434/v1",
    api_key="ollama",
)

# Claude on AWS Bedrock (needs the anthropic-bedrock extra)
client = create_llm_client(
    "anthropic",
    anthropic_backend="bedrock",
)
```

---

### Request timeout

#### `DEFAULT_LLM_TIMEOUT_SECONDS`

The built-in default, `600.0` seconds.

#### `get_default_llm_timeout`

```python
def get_default_llm_timeout() -> float
```

Returns the timeout in seconds actually in effect. First match wins:

1. An override set through `set_default_llm_timeout`.
2. The `TENXGRAPH_LLM_TIMEOUT` environment variable, in seconds (invalid or non-positive values are ignored with a warning). The old `AGENTFLOW_LLM_TIMEOUT` is still read as a deprecated fallback when `TENXGRAPH_LLM_TIMEOUT` is unset or empty. If `TENXGRAPH_LLM_TIMEOUT` is set but invalid or not positive, it is ignored with a warning and the built-in default applies; the old variable is not consulted.
3. `DEFAULT_LLM_TIMEOUT_SECONDS`.

#### `set_default_llm_timeout`

```python
def set_default_llm_timeout(seconds: float | None) -> None
```

Overrides the default timeout process-wide. Pass `None` to clear the override and fall back to the environment variable or built-in default. Raises `ValueError` when `seconds` is not positive.

```python
from tenxgraph.core.llm import get_default_llm_timeout, set_default_llm_timeout

set_default_llm_timeout(120.0)
get_default_llm_timeout()  # 120.0

set_default_llm_timeout(None)
get_default_llm_timeout()  # 600.0, or TENXGRAPH_LLM_TIMEOUT if set
```

This bounds the provider request only. Node and tool execution have their own deadlines: see `node_timeout` and `tool_timeout` in the [graph reference](/docs/reference/python/graph#execution-deadlines). If you set `node_timeout`, keep it above the LLM default (600s), so a slow LLM call fails with its own error instead of being masked by the node deadline.

---

### Common errors

| Error | Cause | Fix |
|---|---|---|
| `ValueError: Unsupported provider: '...'` | A provider other than `"google"`, `"openai"`, or `"anthropic"` was passed to `create_llm_client`. | Use one of the three. Reach other models through an OpenAI-compatible `base_url`. |
| `ValueError: Unsupported anthropic_backend` | `anthropic_backend` is not `None`, `"vertex"`, or `"bedrock"`. | Use a supported value. |
| `ImportError: google-genai SDK is required` | Google provider selected without the SDK. | `pip install "10xgraph[google-genai]"`. |
| `ImportError` on the OpenAI client | OpenAI provider selected without the SDK. | `pip install "10xgraph[openai]"`. |
| `ValueError: LLM timeout must be a positive number of seconds.` | `set_default_llm_timeout` called with `0` or a negative value. | Pass a positive number, or `None` to clear the override. |
| Wrong provider auto-detected | Model name matches no known prefix, so detection falls back to `"openai"`. | Prefix the model, e.g. `"gemini/my-model"`, or call `create_llm_client` with the provider directly. |

---

### Related docs

- [Agent reference](/docs/reference/python/agent)
- [Integrations and models](/docs/build/models)

<a id="response-adapters"></a>

## Response converters

Response adapters convert provider SDK responses into the 10xGraph `Message` object. Each provider has a converter that extracts text, reasoning, tool calls, media and token usage, for both complete and streaming responses. Use them directly when you call a provider SDK yourself and want 10xGraph messages back.

```python
from tenxgraph.runtime.adapters.llm import (
    AnthropicConverter,
    BaseConverter,
    ConverterType,
    GoogleGenAIConverter,
    OpenAIConverter,
    OpenAIResponsesConverter,
)
```

Install the extra for the provider you use: `pip install "10xgraph[openai]"`, `"10xgraph[google-genai]"` or `"10xgraph[anthropic]"`. For the `Message` type these converters return, see [Messages](/docs/reference/python/state#messages).

### ConverterType

`ConverterType` is a string enum that names the converter kinds. Its values are the lowercase strings shown below.

| Member | Value | Provider API |
|---|---|---|
| `ConverterType.OPENAI` | `"openai"` | OpenAI Chat Completions |
| `ConverterType.OPENAI_RESPONSES` | `"openai_responses"` | OpenAI Responses API |
| `ConverterType.ANTHROPIC` | `"anthropic"` | Anthropic Messages API |
| `ConverterType.GOOGLE` | `"google"` | Google Generative AI |
| `ConverterType.CUSTOM` | `"custom"` | Your own `BaseConverter` subclass |

### BaseConverter

`BaseConverter` is the abstract base class every converter extends. Subclass it to support another provider. It stores an optional `AgentState` on `self.state` and requires two async methods.

```python
class BaseConverter(ABC):
    def __init__(self, state: AgentState | None = None) -> None: ...

    @abstractmethod
    async def convert_response(self, response: Any) -> Message: ...

    @abstractmethod
    async def convert_streaming_response(
        self,
        config: dict,
        node_name: str,
        response: Any,
        meta: dict | None = None,
    ) -> AsyncGenerator[EventModel | Message]: ...
```

#### Constructor parameters

| Parameter | Type | Default | Description |
|---|---|---|---|
| `state` | `AgentState \| None` | `None` | Optional agent state, kept as `self.state` for context during conversion. |

#### convert_response

`convert_response` turns one complete provider response into a single `Message`.

| Parameter | Type | Description |
|---|---|---|
| `response` | `Any` | The raw response object from the provider SDK. |

Returns a `Message`. The base implementation raises `NotImplementedError`.

#### convert_streaming_response

`convert_streaming_response` is an async generator that consumes a provider stream and yields messages as it goes.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `config` | `dict` | required | Node configuration. The built-in converters read `thread_id` from it for message metadata. |
| `node_name` | `str` | required | Name of the node processing the response, recorded in metadata. |
| `response` | `Any` | required | The raw streaming response from the provider SDK. |
| `meta` | `dict \| None` | `None` | Extra metadata merged into the yielded messages. |

Yields `Message` chunks. The built-in converters yield partial messages with `delta=True` while the stream runs and a final message with `delta=False` when it completes. The base implementation raises `NotImplementedError`.

### OpenAIConverter

`OpenAIConverter` converts OpenAI Chat Completions responses, complete or streamed. It extracts content, reasoning, tool calls, audio, images and token usage. If you pass it a Responses API object, it delegates to `OpenAIResponsesConverter` automatically. It raises `ImportError` if the `openai` package is not installed.

```python
class OpenAIConverter(BaseConverter):
    async def convert_response(self, response: ChatCompletion) -> Message: ...

    async def convert_streaming_response(
        self, config: dict, node_name: str, response: Any, meta: dict | None = None
    ) -> AsyncGenerator[Message]: ...
```

The constructor is inherited from `BaseConverter` (`state` is optional).

```python title="openai_adapter.py"
import asyncio

from openai import AsyncOpenAI

from tenxgraph.runtime.adapters.llm import OpenAIConverter


async def main() -> None:
    client = AsyncOpenAI()  # reads OPENAI_API_KEY from the environment
    converter = OpenAIConverter()

    # Complete response
    response = await client.chat.completions.create(
        model="gpt-4o",
        messages=[{"role": "user", "content": "Hello"}],
    )
    message = await converter.convert_response(response)
    print(message.text())

    # Streaming response
    stream = await client.chat.completions.create(
        model="gpt-4o",
        messages=[{"role": "user", "content": "Hello"}],
        stream=True,
    )
    async for chunk in converter.convert_streaming_response(
        config={"thread_id": "user-123"},
        node_name="agent",
        response=stream,
    ):
        print(chunk.delta, chunk.text())


asyncio.run(main())
```

### OpenAIResponsesConverter

`OpenAIResponsesConverter` converts OpenAI Responses API objects, which use an `output` list of items and semantic stream events instead of Chat Completions choices. `OpenAIConverter` uses it for you when it detects a Responses object, so create it directly only when you always use that API.

```python
class OpenAIResponsesConverter(BaseConverter):
    async def convert_response(self, response: Any) -> Message: ...

    async def convert_streaming_response(
        self, config: dict, node_name: str, response: Any, meta: dict | None = None
    ) -> AsyncGenerator[Message]: ...
```

For a stream it yields a `delta=True` message per event and a final `delta=False` message when the stream completes. For a non-iterable Responses object it yields one converted message. Any other non-iterable input raises `TypeError`.

```python title="openai_responses_adapter.py"
import asyncio

from openai import AsyncOpenAI

from tenxgraph.runtime.adapters.llm import OpenAIResponsesConverter


async def main() -> None:
    client = AsyncOpenAI()
    converter = OpenAIResponsesConverter()

    # The Responses API takes `input`, not `messages`
    response = await client.responses.create(
        model="gpt-4o",
        input="What is 2 + 2?",
    )
    message = await converter.convert_response(response)
    print(message.text())


asyncio.run(main())
```

### GoogleGenAIConverter

`GoogleGenAIConverter` converts `GenerateContentResponse` objects from the `google-genai` SDK. It reads candidate parts for text, reasoning (thought) parts, function calls, inline and file media, and token usage. If you pass `convert_streaming_response` a complete `GenerateContentResponse`, it yields one message; anything else is treated as a stream.

```python
class GoogleGenAIConverter(BaseConverter):
    async def convert_response(self, response: GenerateContentResponse) -> Message: ...

    async def convert_streaming_response(
        self, config: dict, node_name: str, response: Any, meta: dict | None = None
    ) -> AsyncGenerator[Message]: ...
```

```python title="google_adapter.py"
import asyncio

from google import genai

from tenxgraph.runtime.adapters.llm import GoogleGenAIConverter


async def main() -> None:
    client = genai.Client()  # reads GEMINI_API_KEY or GOOGLE_API_KEY
    converter = GoogleGenAIConverter()

    # Complete response
    response = await client.aio.models.generate_content(
        model="gemini-2.5-flash",
        contents="Hello",
    )
    message = await converter.convert_response(response)
    print(message.text())

    # Streaming response
    stream = await client.aio.models.generate_content_stream(
        model="gemini-2.5-flash",
        contents="Hello",
    )
    async for chunk in converter.convert_streaming_response(
        config={"thread_id": "user-123"},
        node_name="agent",
        response=stream,
    ):
        print(chunk.delta, chunk.text())


asyncio.run(main())
```

### AnthropicConverter

`AnthropicConverter` converts Anthropic Messages API responses. It extracts text, extended-thinking reasoning, tool calls and token usage (including cache token counts), builds a message for refusals, and handles server-provided tool results. Tool call arguments are assembled across stream fragments and only parsed when each content block ends.

```python
class AnthropicConverter(BaseConverter):
    async def convert_response(self, response: Any) -> Message: ...

    async def convert_streaming_response(
        self, config: dict, node_name: str, response: Any, meta: dict | None = None
    ) -> AsyncGenerator[Message]: ...
```

The streaming method accepts either the object returned by `client.messages.stream(...)` or the iterator returned by `client.messages.create(..., stream=True)`.

```python title="anthropic_adapter.py"
import asyncio

from anthropic import AsyncAnthropic

from tenxgraph.runtime.adapters.llm import AnthropicConverter


async def main() -> None:
    client = AsyncAnthropic()  # reads ANTHROPIC_API_KEY from the environment
    converter = AnthropicConverter()

    # Complete response
    response = await client.messages.create(
        model="claude-sonnet-4-5",
        max_tokens=1024,
        messages=[{"role": "user", "content": "Hello"}],
    )
    message = await converter.convert_response(response)
    print(message.text())

    # Streaming response (messages.stream is not awaited)
    stream = client.messages.stream(
        model="claude-sonnet-4-5",
        max_tokens=1024,
        messages=[{"role": "user", "content": "Hello"}],
    )
    async for chunk in converter.convert_streaming_response(
        config={"thread_id": "user-123"},
        node_name="agent",
        response=stream,
    ):
        print(chunk.delta, chunk.text())


asyncio.run(main())
```

### Related pages

- [Messages](/docs/reference/python/state#messages) describes the `Message` object and its content blocks.
- [State](/docs/reference/python/state) describes `AgentState`, which converters accept as optional context.

## Common errors

| Error | Cause | Fix |
|---|---|---|
| `AuthenticationError` | Missing or invalid API key. | Set `OPENAI_API_KEY`, `GOOGLE_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, or Vertex AI credentials. See [Models and providers](/docs/build/models) and [provider troubleshooting](/docs/troubleshooting#providers). |
| `ValueError: GOOGLE_CLOUD_PROJECT environment variable must be set` | Vertex AI enabled without a GCP project. | Export `GOOGLE_CLOUD_PROJECT` and ensure Application Default Credentials are configured. |
| `ImportError: google-genai SDK is required` | Google provider extra not installed. | Install: `pip install "10xgraph[google-genai]"` or `pip install google-genai`. |
| `ImportError: openai SDK is required` | OpenAI provider extra not installed. | Install: `pip install "10xgraph[openai]"` or `pip install openai`. |
| `ImportError: anthropic SDK is required` | Anthropic provider extra not installed. | Install: `pip install "10xgraph[anthropic]"` or `pip install anthropic`. |
| `ModelNotFoundError` | The run config names a model that is not in the Agent's `model_registry`. | Use a registered name. See [Model registry](#model-registry). |
| `ValueError: Invalid api_style` | `api_style` is not `"chat"` or `"responses"`. | Use one of the two supported values. |
| `ValueError: ... doesn't support output_type` | The provider cannot generate that output, for example image output on Anthropic. | Use a provider that supports it, or switch to `output_type="text"`. |

---

## Related pages

- [How to configure an agent](/docs/build/agents)
- [How to use tools](/docs/build/tools)
- [Build a graph](/docs/build/graphs#build-a-graph)
- [ToolNode reference](/docs/reference/python/tools)
- [Prebuilt agents](/docs/build/prebuilt-agents)
- [Agent Skills](/docs/reference/python/skills)
