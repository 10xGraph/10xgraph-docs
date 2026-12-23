---
title: Model providers
seoTitle: "Model providers: OpenAI, Gemini, Anthropic"
description: "Choose OpenAI, Google Gemini or Anthropic Claude for a 10xGraph Agent: provider detection, backends, setup, caching, reasoning and per-run model choice."
section: "Build"
group: "Core"
order: 50
label: Overview
updated: "2026-12-23"
faq:
  - q: "How does 10xGraph know which provider to use?"
    a: "It detects the provider from the model string. gpt-* goes to OpenAI, gemini-* to Google, claude-* and anthropic.* to Anthropic. An unknown model name uses the OpenAI client, which is how DeepSeek and Ollama work with base_url."
  - q: "How do I use Claude on Vertex AI or Amazon Bedrock?"
    a: "Set anthropic_backend=\"vertex\" or anthropic_backend=\"bedrock\" on the agent. Bedrock model ids keep the anthropic. prefix, for example anthropic.claude-sonnet-5-5. Region, project and AWS credentials come from the environment."
  - q: "How do I use Gemini through Vertex AI?"
    a: "Pass use_vertex_ai=True and set GOOGLE_CLOUD_PROJECT, and optionally GOOGLE_CLOUD_LOCATION. Authentication uses application default credentials instead of an API key."
  - q: "Do reasoning options work the same on every provider?"
    a: "reasoning_config is a single dict. effort applies to OpenAI, Google and Anthropic, summary is OpenAI only, and thinking_budget is Google only and overrides effort."
  - q: "Can one agent switch between OpenAI, Gemini and Claude per message?"
    a: "Yes. Give the agent a model_registry of named models and pass config={\"model\": name} on each run. The thread and its history stay the same while the model changes."
  - q: "Which OpenAI models work with 10xGraph?"
    a: "Any model your OpenAI account can call, for example gpt-4o, gpt-4o-mini and o4-mini. Names starting with gpt-, o1-, o3- or o4- are detected as OpenAI automatically. See platform.openai.com for the current list."
  - q: "How do I enable caching for OpenAI?"
    a: "Prompt caching is automatic on OpenAI, so there is nothing to switch on. Cache hits are logged at DEBUG level. Pass prompt_cache_key to Agent for stable cross-request hits."
  - q: "Do I need to change code to use the Responses API?"
    a: "No. The Responses API is the default for the Agent. With a base_url the default is Chat Completions. Pass api_style='chat' to use Chat Completions, or api_style='responses' to force the Responses API."
---

10xGraph talks to model providers through a unified `Agent` interface. You choose a model, and the library handles provider detection and SDK interaction. The three supported providers are OpenAI (including compatible endpoints), Google (Gemini and Vertex AI), and Anthropic (direct API, Vertex AI, and Bedrock). Once you select a provider, your graph code remains the same: you pass only the model name and optional configuration to the Agent.

Provider choice is a small decision in 10xGraph. The same tools, state, and checkpointer work across all providers. Your production infrastructure (API server, authentication, persistence) does not change when you switch models. This page covers provider selection and the capability matrix first, then the setup and options for each provider, a runnable example, and the optional extras for the rest of your stack.

## On this page

- [How provider selection works](#how-provider-selection-works)
- [Provider backends and environments](#provider-backends-and-environments)
- [Capability matrix](#capability-matrix)
- [Other models: OpenAI-compatible endpoints](#other-models-openai-compatible-endpoints)
- [Choose the model per run](#choose-the-model-per-run)
- [OpenAI](#openai)
- [Google](#google)
- [Anthropic](#anthropic)
- [Example: one agent on every provider](#example)
- [Integrations and optional extras](#overview)
- [Next steps](#next-steps)

## How provider selection works

When you create an `Agent`, you pass a `model` string. The library detects the provider in three ways, in order:

### Explicit provider prefix

Use `provider/model` format to explicitly select a provider. The recognised prefixes are `gemini`, `google`, `openai`, `gpt`, `anthropic` and `claude`; the prefix is stripped from the model name before the request is sent:

```python
from tenxgraph import Agent

agent = Agent(model="openai/gpt-4o")
agent = Agent(model="gemini/gemini-2.5-flash")
agent = Agent(model="anthropic/claude-opus-5")
```

### Auto-detection from model name

If no prefix is given, `detect_provider()` infers the provider from the model name:

| Model prefix | Provider |
|---|---|
| `gemini-`, `imagen-`, `veo-`, `chirp` | `google` |
| `gpt-`, `o1-`, `o3-`, `o4-` | `openai` |
| `claude-`, `anthropic.` | `anthropic` |

Examples:

```python
agent = Agent(model="gpt-4o-mini")          # -> OpenAI
agent = Agent(model="gemini-2.5-pro")       # -> Google
agent = Agent(model="claude-opus-5")        # -> Anthropic
agent = Agent(model="anthropic.claude-3")   # -> Anthropic (Bedrock style)
```

### Fallback and unrecognized prefixes

If the model name does not match any known prefix and no explicit provider is given, the library defaults to `"openai"`. This allows OpenAI-compatible endpoints (Ollama, vLLM, OpenRouter, etc.) to work out of the box. The library logs that it defaulted to OpenAI:

```python
agent = Agent(
    model="my-custom-model",
    base_url="https://my-gateway.example.com/v1"
)
# Logs: "Could not auto-detect provider for model 'my-custom-model'. Defaulting to 'openai'."
```

An unrecognized `provider/` prefix is also treated as OpenAI-compatible, and the full string is kept as the model name:

```python
agent = Agent(model="meta-llama/Llama-3-70b")  # Unrecognized prefix -> OpenAI provider, name kept intact
```

## Provider backends and environments

Each provider supports different deployment environments and backend configurations.

### OpenAI (direct API)

```python
# Direct API (OpenAI)
agent = Agent(
    model="gpt-4o",
    provider="openai",
    api_key="sk-..."  # Falls back to OPENAI_API_KEY env var
)
```

- Credentials: `api_key` or `OPENAI_API_KEY` environment variable.
- Installation: `pip install "10xgraph[openai]"`

### Google (Gemini API and Vertex AI)

```python
# Gemini API (Google AI Studio)
agent = Agent(
    model="gemini-2.5-flash",
    provider="google",
    # Reads GEMINI_API_KEY or GOOGLE_API_KEY from the environment
)

# Google Cloud Vertex AI
agent = Agent(
    model="gemini-2.5-flash",
    provider="google",
    use_vertex_ai=True  # Uses GOOGLE_CLOUD_PROJECT and GOOGLE_CLOUD_LOCATION
)
```

- Credentials (Gemini API): `api_key` or the `GEMINI_API_KEY` / `GOOGLE_API_KEY` environment variables.
- Credentials (Vertex AI): Google Cloud authentication (ADC or service account).
- Installation: `pip install "10xgraph[google-genai]"`

The `use_vertex_ai=True` flag switches from Gemini API to Vertex AI. It also affects Anthropic when using Claude on Vertex AI (see below).

### Anthropic (Claude API, Vertex AI, and Bedrock)

```python
# Direct Claude API
agent = Agent(
    model="claude-opus-5",
    provider="anthropic",
    api_key="sk-ant-..."  # Falls back to ANTHROPIC_API_KEY env var
)

# Google Cloud Vertex AI
agent = Agent(
    model="claude-opus-5",
    provider="anthropic",
    anthropic_backend="vertex",
    # Uses Google Cloud authentication
)

# AWS Bedrock (Claude via Bedrock Messages API)
agent = Agent(
    model="anthropic.claude-opus-5",
    provider="anthropic",
    anthropic_backend="bedrock",
    # Uses AWS credentials (IAM role, environment variables, or config file)
)
```

- Credentials (Claude API): `api_key` or `ANTHROPIC_API_KEY` environment variable.
- Credentials (Vertex AI): Google Cloud authentication.
- Credentials (Bedrock): AWS authentication (IAM role, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, or profile).
- Installation: `pip install "10xgraph[anthropic]"` (Claude API), `pip install "10xgraph[anthropic-vertex]"` (Vertex), or `pip install "10xgraph[anthropic-bedrock]"` (Bedrock).

The `anthropic_backend` parameter selects the backend:
- `None` (default): Direct Claude API
- `"vertex"`: Claude on Google Cloud Vertex AI
- `"bedrock"`: Claude on AWS Bedrock (use model names like `"anthropic.claude-opus-5"`)

## Capability matrix

The table below shows which provider supports each capability. A check mark means the feature is available; a dash means it is not supported by that provider's current API.

| Feature | OpenAI | Google | Anthropic |
|---|---|---|---|
| **Tool calling** | Yes | Yes | Yes |
| **Structured output** (`output_schema`) | Yes | Yes (not combinable with tools) | Yes |
| **Streaming** | Yes | Yes | Yes |
| **Reasoning** (`reasoning_config`) | Yes | Yes (thinking) | Yes (adaptive thinking) |
| **Prompt caching** | Automatic | Implicit, plus explicit `cached_content` | `anthropic_cache` |
| **Multimodal input** | Image, audio, document | Image, video, audio, document | Image, PDF (audio and video are not supported) |
| **Other output types** (`output_type`) | image, audio | image, video, audio | none (text and json only) |

### Tools

All three providers support tool calling. When you attach tools to an Agent, the library converts the tool schema to the provider's format and handles the request/response cycle.

```python
from tenxgraph import Agent, ToolNode

tool_node = ToolNode([my_tool_1, my_tool_2])

agent = Agent(model="gpt-4o", tool_node=tool_node)
agent = Agent(model="gemini-2.5-flash", tool_node=tool_node)
agent = Agent(model="claude-opus-5", tool_node=tool_node)
```

`Agent` is a graph node, so add `tool_node` to your `StateGraph` as well. For a ready-made loop, use `ReactAgent(model=..., tools=[...])`.

### Structured output

Pass `output_schema` to the Agent to request a specific JSON structure from the model:

```python
from pydantic import BaseModel

from tenxgraph import Agent

class Summary(BaseModel):
    title: str
    bullet_points: list[str]

agent = Agent(
    model="gpt-4o",
    output_schema=Summary,
    # Or use output_type="json" for untyped JSON
)
```

- **OpenAI** routes `output_schema` through `responses.parse` (Responses API) or `chat.completions.parse` (Chat Completions).
- **Anthropic** sends the schema as `output_config.format`.
- **Google** sets a JSON response schema. Combining `output_schema` with tools raises a `ValueError`.
- `output_type` also selects image, video or audio generation where the provider supports it (see the matrix above).

### Streaming

All three providers support streaming. Streaming runs through the compiled graph, not the `Agent` node:

```python
from tenxgraph.core.state import Message

async for chunk in app.astream({"messages": [Message.text_message("Hello")]}):
    print(chunk)
```

Here `app` is your compiled graph.

### Reasoning models

Some models include explicit reasoning or thinking capabilities:

`reasoning_config` is on by default at each provider's lowest effort (OpenAI `"minimal"`, Anthropic `"low"`, Google `"low"`). Pass a dict such as `{"effort": "medium"}` for more, or pass `None` or `False` to turn it off.

- **OpenAI:** `effort` is sent as `reasoning_effort` (Chat Completions) or `reasoning` (Responses API).
- **Anthropic:** `effort` becomes `thinking={"type": "adaptive"}` plus `output_config={"effort": ...}`.
- **Google:** `effort` maps to a `thinking_budget`; you can also pass `thinking_budget` or `thinking_level`.

```python
agent = Agent(model="o4-mini", reasoning_config={"effort": "high"})
agent = Agent(model="claude-opus-5", reasoning_config={"effort": "high"})
agent = Agent(model="gemini-2.5-flash", reasoning_config=None)  # off
```

### Prompt caching

Caching reduces cost and latency for repeated requests with long context:

- **OpenAI:** Automatic prefix caching. Pass `prompt_cache_key` to improve hit rates.
- **Google:** Implicit caching is automatic; pass `cached_content` for an explicit cache.
- **Anthropic:** Pass `anthropic_cache=True` (or a `cache_control` dict) to cache the tools and system prompt.

See the [OpenAI](#openai), [Google](#google) and [Anthropic](#anthropic) sections for details.

### Multimodal input

Each provider supports different input types:

- **OpenAI:** Images, audio and documents. Attach via `ImageBlock`, `AudioBlock` or `DocumentBlock` in the message content. Video is passed as a text reference only.
- **Google:** Images, video, audio and documents, using the matching content block types.
- **Anthropic:** Images and documents (such as PDF) via `ImageBlock` or `DocumentBlock`. Audio and video parts are not sent.

See [`/docs/build/media#send-media`](/docs/build/media#send-media) for detailed examples.

### Batch API

For bulk jobs, call the provider SDK's batch API directly (`client.batches` for OpenAI, `client.messages.batches` for Anthropic). 10xGraph does not wrap it.

## Other models: OpenAI-compatible endpoints

Any model served behind an OpenAI-compatible API can be used with 10xGraph:

```python
agent = Agent(
    model="my-model",
    provider="openai",
    base_url="https://my-gateway.example.com/v1",
    api_key="...",
)
```

Common examples:

- **Ollama:** `base_url="http://localhost:11434/v1"`
- **vLLM:** `base_url="http://localhost:8000/v1"`
- **OpenRouter:** `base_url="https://openrouter.ai/api/v1"`
- **Self-hosted:** Any private gateway that mimics the OpenAI Chat Completions API.

Most gateways only support the legacy Chat Completions endpoint, so an Agent with a `base_url` uses Chat Completions by default. Pass `api_style="responses"` if your gateway implements the Responses API. To state the default explicitly:

```python
agent = Agent(
    model="my-model",
    provider="openai",
    base_url="https://legacy-gateway.example.com/v1",
    api_style="chat",
)
```

## Choose the model per run

To let a run choose between models, register them by name with `model_registry`. Each entry has its own provider, base URL, key and settings:

```python
from tenxgraph.core.graph import Agent

agent = Agent(
    model="openai",  # the default entry
    model_registry={
        "openai": {"model": "gpt-5-mini"},
        "gemini": {"model": "gemini-2.5-flash"},
        "vllm": {
            "provider": "openai",
            "model": "deepseek-r1",
            "base_url": "http://gpu1:8000/v1",
            "api_style": "chat",
        },
    },
)
```

A run picks an entry by name in its config. No name means the default entry:

```python
await app.ainvoke(state, config={"thread_id": "t1", "model": "vllm"})
```

- A name that is not registered raises `ModelNotFoundError`. A raw model string is never accepted, so the registry is the list of models a caller can use.
- Over the API, put the name in `config.model` of the invoke, stream or WebSocket request. An unknown name answers `422` before the run starts.
- `GET /v1/graph` lists the names in `info.models`, so a frontend can build its dropdown from it.
- With a registry, `provider`, `base_url`, `api_key`, `api_style`, `use_vertex_ai` and `anthropic_backend` go in the entries, not on the Agent.
- A single `Agent(model=...)` without a registry works as before.

See [Model registry](/docs/reference/python/agent#model-registry) for entry keys, shared defaults, fallbacks by name, prebuilt agents and the cost of switching models inside a thread.

## OpenAI

Run GPT-class models (`gpt-4o`, `gpt-4o-mini`) and reasoning models (`o3-mini`, `o4-mini`) through the OpenAI API. 10xGraph handles response conversion, tool calling, and prompt caching automatically.

### Prerequisites

Install the OpenAI provider extra:

```bash
pip install "10xgraph[openai]"
```

Get an API key from [platform.openai.com](https://platform.openai.com) and set it as an environment variable:

```bash
export OPENAI_API_KEY="sk-..."
```

Or load it from a `.env` file:

```bash
OPENAI_API_KEY=sk-...
```

Pass `api_key=` to the `Agent` instead if you prefer. Without a key, 10xGraph logs a warning and the call fails unless your `base_url` needs no authentication. 10xGraph detects the provider from the model name or an explicit `provider="openai"` parameter.

### Basic usage

`Agent` is a graph node, so put it in a `StateGraph`:

```python
from tenxgraph import Agent, END, Message, StateGraph

agent = Agent(
    model="gpt-4o",
    provider="openai",
    system_prompt=[{"role": "system", "content": "You are a helpful assistant."}],
)

graph = StateGraph()
graph.add_node("MAIN", agent)
graph.add_edge("MAIN", END)
graph.set_entry_point("MAIN")
app = graph.compile()

result = app.invoke({"messages": [Message.text_message("What is 2 + 2?")]})
for message in result["messages"]:
    print(f"{message.role}: {message.text()}")
```

The `provider="openai"` parameter is optional if your model name starts with `gpt-`, `o1-`, `o3-` or `o4-`. Both the Responses API (the default) and Chat Completions are supported; see [API style](#api-style) below.

### Full example with tools

Here is a complete example using ReactAgent with a weather tool:

```python
from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent

load_dotenv()

def get_weather(location: str) -> str:
    """Get the current weather for a location."""
    return f"The weather in {location} is sunny."

# Create a ReactAgent with OpenAI
react_agent = ReactAgent(
    model="gpt-4o",
    provider="openai",
    system_prompt=[
        {
            "role": "system",
            "content": "You are a helpful assistant. Use tools when they help answer the user.",
        }
    ],
    tools=[get_weather],
    trim_context=True,
)

if __name__ == "__main__":
    app = react_agent.compile()

    # Invoke the agent
    result = app.invoke(
        {"messages": [Message.text_message("What is the weather in New York City?")]},
        config={"thread_id": "openai-demo", "recursion_limit": 10},
    )

    # Print the messages in the result
    for message in result["messages"]:
        print(f"{message.role}: {message.content}")
```

Run the example:

```bash
python your_script.py
```

You should see the agent call the tool and summarize the weather.

### Verify it worked

After running, you will see:
1. A user message with your question.
2. An assistant message with a tool call to `get_weather`.
3. A tool result message with the weather data.
4. A final assistant message with the answer.

This confirms the agent is routing tool calls correctly.

### API Style

OpenAI exposes two distinct APIs for text generation. 10xGraph supports both.

| `api_style` | Underlying call | When to use |
|---|---|---|
| `"responses"` (default) | `client.responses.create` | The current OpenAI API and the default for the Agent class (unless `base_url` is set), `SummaryContextManager` and the evaluation judge. Required for function tools on some newer models when reasoning is on. |
| `"chat"` | `client.chat.completions.create` | Older models and OpenAI-compatible servers that only speak Chat Completions. Default for an Agent with `base_url`. |

#### Agent

```python
from tenxgraph import Agent

# Default, Responses API
agent = Agent(model="gpt-4o")

# Opt out to Chat Completions
agent = Agent(model="gpt-4o", api_style="chat")
```

#### SummaryContextManager

```python
from tenxgraph.core.state import SummaryContextManager

# Default is "responses" for the context manager
manager = SummaryContextManager(model="gpt-4o-mini", token_budget=8000)

# Older or third-party-hosted models that only support Chat Completions
manager = SummaryContextManager(
    model="gpt-4o-mini",
    api_style="chat",
    token_budget=8000,
)
```

#### Evaluation judge

The evaluation judge reads `api_style` from `CriterionConfig.api_style` (defaults to
`"responses"`). Set it per-criterion when using a model that only supports Chat Completions:

```python
from tenxgraph.qa.evaluation import CriterionConfig, EvalConfig, CriteriaConfig

config = EvalConfig(
    criteria=CriteriaConfig(
        llm_judge=CriterionConfig(
            judge_model="gpt-4o",
            api_style="chat",   # override if needed
        )
    )
)
```

### Prompt Caching

OpenAI caches the prompt prefix automatically, no code changes required. Cache hits are
reported back in `usage.input_tokens_details.cached_tokens` and logged at `DEBUG` level
by 10xGraph. You only need to act if you want to improve hit rates.

**How it works:** OpenAI hashes the first N tokens of your request (system prompt +
conversation history + tool definitions). Requests sharing an identical prefix are routed
to a server that already has the KV cache in GPU memory. You always send the full prompt;
OpenAI serves the cached computation.

**Minimum size:** 1,024 tokens. Requests below this threshold report zero cached tokens.

**TTL:** set by OpenAI (short, in-memory). Some models support extended retention through
`prompt_cache_retention="24h"`; check OpenAI's documentation for which.

#### `prompt_cache_key`

When multiple Agent instances (or multiple processes) share the same long system prompt,
pass a stable key to colocate them on the same cached server and raise the hit rate.

```python
agent = Agent(
    model="gpt-4o",
    system_prompt=[{"role": "system", "content": very_long_prompt}],
    prompt_cache_key="legal-analyst-v2",  # passed through llm_kwargs
)
```

This is an OpenAI request-level parameter. 10xGraph forwards it because the installed
`openai` SDK defines it on the method being called.

#### `prompt_cache_retention`

Requests extended cache retention. OpenAI only honours it on models that support it.

```python
agent = Agent(
    model="gpt-4o",
    system_prompt=[...],
    prompt_cache_key="assistant-v1",
    prompt_cache_retention="24h",
)
```

#### SummaryContextManager with caching

`SummaryContextManager` does not accept extra LLM keyword arguments, so it cannot
send `prompt_cache_key`. The implicit cache still applies when its prompt prefix is stable.

#### Evaluation judge with caching

Extra kwargs are not forwarded from `CriterionConfig` to the judge call. The implicit
cache still fires automatically when the judge prompt prefix is stable (same rubric, same model).

### Reasoning Models

Reasoning models such as `o4-mini` are controlled via `reasoning_config`. The default is
effort `"minimal"` (the lowest); pass a dict for more.

```python
# Enable with defaults (effort="minimal")
agent = Agent(model="o4-mini", reasoning_config=True)

# Set effort level
agent = Agent(
    model="o4-mini",
    reasoning_config={"effort": "high"},  # "low" | "medium" | "high"
)

# Disable
agent = Agent(model="o4-mini", reasoning_config=False)
```

On Chat Completions, `effort` is sent as `reasoning_effort`; on the Responses API the whole
dict is sent as `reasoning` (so `summary` is also allowed). When reasoning is on and you set no
`summary`, the Responses request asks for `summary: "auto"`. If the reasoning came from the default
and the model answers with a 400 that names the reasoning parameter (for example `gpt-4o`), the
call is retried once without it and the model is remembered for the process. An explicit
`reasoning_config` dict is never dropped and still raises, so pass `reasoning_config=None` for a
model that does not accept reasoning parameters.

### Structured Output

Force the model to return a Pydantic model by passing `output_schema`. The Agent routes
this through `responses.parse` with `api_style="responses"` and `chat.completions.parse` with
`api_style="chat"`. Either way the validated model is on `Message.parsed_content`. Streaming
is turned off for these calls.

```python
from pydantic import BaseModel

class MyOutput(BaseModel):
    answer: str
    confidence: float

agent = Agent(
    model="gpt-4o",
    output_schema=MyOutput,
    system_prompt=[...],
)
```

Caching still applies to both parse paths, cache hits are logged the same way.

### OpenAI-Compatible Endpoints

Any OpenAI-compatible server (ollama, vllm, LM Studio, etc.) can be used by setting
`base_url`:

```python
agent = Agent(
    model="llama3.2",
    base_url="http://localhost:11434/v1",
    api_style="chat",  # the default when base_url is set; shown for clarity
)
```

When `base_url` is set and you do not pass `api_style`, the Agent uses Chat Completions,
because most local servers only support it. If you pass `api_style="responses"` with a
`base_url`, the Agent tries the Responses API on the first call. If the server answers 404,
405 or 501 (no Responses API), the Agent logs one warning and uses Chat Completions for the rest
of its lifetime. Other errors, such as a 429 or a timeout, are raised and do not switch it.

Prompt caching params (`prompt_cache_key`, `prompt_cache_retention`) have no effect on
local servers unless the server explicitly implements them.

### `llm_kwargs` Reference

Pass any OpenAI request setting to `Agent(...)` (or `ReactAgent(...)`) as a keyword
argument, named as the `openai` SDK names it. Unrecognised keyword arguments land in
`self.llm_kwargs`. 10xGraph forwards a key only if the SDK method being called
(`responses.create` or `chat.completions.create`, and their `parse` variants) defines it.
Any other key is not sent, and a warning names the key and the provider. A new SDK
parameter works after you upgrade the SDK, with no 10xGraph release.

The check is by name only. If the SDK accepts the name but the API or model refuses the
value, or a name means something different on another provider (`service_tier`,
`metadata`), OpenAI returns its error as usual. Examples on the Responses API:
`prompt_cache_key`, `prompt_cache_retention`, `service_tier`.

| kwarg | Type | Applies to | Notes |
|---|---|---|---|
| `prompt_cache_key` | `str` | Chat + Responses | Improves cross-request cache hit rate |
| `prompt_cache_retention` | `"in_memory"` / `"24h"` | Chat + Responses | 24h only on supporting models |
| `temperature` | `float` | Chat + Responses | Sampling temperature (0.0-2.0) |
| `max_tokens` | `int` | Chat | Max output tokens |
| `max_output_tokens` | `int` | Responses | Max output tokens (Responses API name) |
| `reasoning_effort` | `str` | Chat | Normally derived from `reasoning_config`; dropped on the Responses API |
| `top_p` | `float` | Chat + Responses | Nucleus sampling |
| `frequency_penalty` | `float` | Chat | Penalise repeated tokens |
| `presence_penalty` | `float` | Chat | Penalise already-seen tokens |

Keys in `CALL_EXCLUDED_KWARGS` (`organization`, `project`, `timeout`, `max_retries`,
`default_headers`, `default_query`, `http_client`, `api_key`, `base_url`) are stripped
before the request is sent and must be passed to the client constructor instead. `http_client` must be an `httpx2.AsyncClient` with openai 3.x and an `httpx.AsyncClient` with openai 1.x and 2.x. See [Use mutual TLS](/docs/serve/security/protect-the-server#mutual-tls).

### Environment Variables

| Variable | Required | Description |
|---|---|---|
| `OPENAI_API_KEY` | yes | API key from platform.openai.com |

### Common Errors

| Error | Fix |
|---|---|
| `AuthenticationError` | `OPENAI_API_KEY` missing or invalid |
| `RateLimitError` | You hit a rate limit. Retries are on by default; tune them with `retry_config=RetryConfig(max_retries=5)` (`from tenxgraph.core import RetryConfig`) |
| `Model not found` | Check the model name; some models require tier-gated access |

## Google

Run Gemini models through Google GenAI. The same models and features work through two backends, so you choose based on your infrastructure: a single API key for quick development, or Google Cloud integration for enterprise security and compliance.

### Choosing Your Backend

Gemini models (for example `gemini-2.0-flash`, `gemini-2.5-flash` and `gemini-3-flash-preview`) run on two backends:

- **Gemini API** (Google AI Studio): fastest path to get started; authentication is a single API key.
- **Vertex AI**: same models routed through Google Cloud; includes IAM-scoped access, audit logs, regional data residency, and VPC Service Controls.

Both backends support the same advanced features: context caching, extended thinking, and structured output. Switch between them with a single flag: `use_vertex_ai=True` on the `Agent`, or `GOOGLE_GENAI_USE_VERTEXAI=true` in the environment. If both are set, the explicit argument on `Agent` wins.

### Setup

1. Install the Google provider extra, which pulls in the Google GenAI SDK:

    ```bash
    pip install "10xgraph[google-genai]"
    ```

2. Get an API key from [Google AI Studio](https://aistudio.google.com).

3. Export it:

    ```bash
    export GEMINI_API_KEY="your-key"
    ```

    Either `GEMINI_API_KEY` or `GOOGLE_API_KEY` works; `GEMINI_API_KEY` is preferred.

### Basic usage

Create an agent with a Gemini model. You need only the model name and provider; 10xGraph reads `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) from the environment. To pass a key in code, use `Agent(provider="google", api_key=...)`.

```python
from tenxgraph.core.graph import Agent

agent = Agent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[{"role": "system", "content": "You are a helpful assistant."}],
)
```

### Full example with tools

Build a complete agent with tools that the model can call to fetch information. This example uses the `ReactAgent` prebuilt agent, which handles the tool loop automatically.

```python
from dotenv import load_dotenv

from tenxgraph.core.state import AgentState, Message
from tenxgraph.prebuilt.agent import ReactAgent

load_dotenv()

def get_weather(
    location: str,
    tool_call_id: str | None = None,
    state: AgentState | None = None,
) -> str:
    return f"The weather in {location} is sunny."

react_agent = ReactAgent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[
        {
            "role": "system",
            "content": "You are a helpful assistant. Use tools when they help answer the user.",
        }
    ],
    tools=[get_weather],
    trim_context=True,
)

if __name__ == "__main__":
    app = react_agent.compile()

    result = app.invoke(
        {"messages": [Message.text_message("What is the weather in New York City?")]},
        config={"thread_id": "google-demo", "recursion_limit": 10},
    )

    for message in result["messages"]:
        print(message.role, message)
```

### Context Caching

Gemini offers two caching modes. Both reduce input token costs and latency for prompts
that repeat the same large prefix across requests.

#### Implicit Caching (Gemini 2.5+)

Enabled automatically on all Gemini 2.5 and later models. No code changes required.
Google detects matching prefixes on their infrastructure and passes on the savings.

Cache hit counts are read from `usage_metadata.cached_content_token_count` and logged at
`DEBUG` level by 10xGraph after every non-streaming response.

```python
from tenxgraph import Agent

long_system_prompt = "..."  # a large, stable prompt

# Implicit caching fires automatically, nothing to configure
agent = Agent(
    model="gemini-2.5-flash",
    system_prompt=[{"role": "system", "content": long_system_prompt}],
)
```

For implicit caching to hit consistently, the prompt prefix must be **stable across
requests**. In practice this means:
- `system_prompt` is set at Agent init time and does not change per request.
- Dynamic per-request context (user name, current date, state data) is kept out of the
  system prompt and injected into the conversation messages instead.

#### Explicit Caching

For guaranteed savings on very large static content (multi-page PDFs, long codebases,
reference documents), create a cache explicitly using the Google SDK and pass the cache
name to the Agent via `cached_content`.

**Step 1, create the cache outside the Agent:**

```python
import asyncio
from google import genai
from google.genai import types

client = genai.Client(api_key="...")

async def create_cache():
    cache = await client.aio.caches.create(
        config=types.CreateCachedContentConfig(
            model="gemini-2.5-flash",
            display_name="legal-docs-v1",
            system_instruction="You are a legal analyst...",
            contents=[
                types.Content(
                    role="user",
                    parts=[types.Part(text=large_document_text)],
                )
            ],
            ttl="7200s",  # 2 hours
        )
    )
    return cache.name  # e.g. "cachedContents/abc123"

cache_name = asyncio.run(create_cache())
```

**Step 2, pass the cache name to the Agent:**

```python
from tenxgraph import Agent

agent = Agent(
    model="gemini-2.5-flash",
    system_prompt=[],         # static instruction is already inside the cache
    cached_content=cache_name,  # forwarded through llm_kwargs
)
```

Google enforces a minimum cached token count per model; see the Gemini API documentation for current values.

**What can be cached:** system instructions, plain text, PDF documents, video files (via
GCS URIs). The cache is stored server-side; you reference it by name.

**Cache lifecycle:** 10xGraph does not manage it. Create, refresh and delete caches via
the Google SDK directly.

#### Mixing Static and Dynamic System Instructions

When using explicit caching, the Google SDK does not allow sending `system_instruction`
in `GenerateContentConfig` alongside `cached_content`, the static instruction already
lives inside the cache.

10xGraph handles this automatically:

- If `cached_content` is set, `system_instruction` is **excluded** from the config.
- Any dynamic additions to the system prompt, from memory injections, skill prompts, or
  per-request state, are **preserved** by prepending them as a leading user message in
  `contents` before the conversation history.

The recommended pattern:

```python
# Static instruction, goes into the cache at creation time
static_instruction = "You are a legal analyst. Reference the attached documents..."

agent = Agent(
    model="gemini-2.5-flash",
    system_prompt=[
        # Dynamic context injected per-request by memory/skill systems
        # e.g. {"role": "system", "content": "User preference: formal tone"}
    ],
    cached_content=cache_name,
)
```

#### SummaryContextManager with explicit caching

`call_llm` (a single-turn helper) accepts `cached_content` via `**llm_kwargs`.

```python
from tenxgraph.core.state import SummaryContextManager
from tenxgraph.core.llm import call_llm

# Inside an async function:
text, inp, out, cache = await call_llm(
    "gemini-2.5-flash",
    "Summarise the attached documents.",
    cached_content=cache_name,
)

# SummaryContextManager does not accept cached_content directly.
# Implicit cache on Gemini 2.5+ already benefits the summariser
# when its system prompt prefix is stable across calls.
manager = SummaryContextManager(
    model="gemini-2.5-flash",
    token_budget=8000,
)
```

#### Evaluation judge with caching

The evaluation judge calls `call_llm` via `LLMCallerMixin`. Implicit caching on Gemini
2.5+ fires automatically when the judge prompt prefix (rubric + instructions) is stable.
Explicit cache support is not wired through `CriterionConfig`.

```python
from tenxgraph.qa.evaluation import CriterionConfig, EvalConfig, CriteriaConfig

config = EvalConfig(
    criteria=CriteriaConfig(
        llm_judge=CriterionConfig.llm_judge(
            judge_model="gemini-2.5-flash",   # implicit cache fires automatically
        )
    )
)
```

### Thinking Models

Gemini thinking models support extended thinking. Control it via `reasoning_config`
(the default is effort `"low"`, which is `thinking_budget=512`; pass a dict for more). Thinking is not applied when `output_schema` is set
or `output_type` is not text or json.

```python
# Enable with defaults
agent = Agent(model="gemini-2.5-flash", reasoning_config=True)

# Set token budget explicitly (Gemini 2.5 style)
agent = Agent(
    model="gemini-2.5-flash",
    reasoning_config={"thinking_budget": 8000},  # tokens to spend on reasoning
)

# Set thinking level (Gemini 3 style)
agent = Agent(
    model="gemini-3-flash-preview",
    reasoning_config={"thinking_level": "high"},  # "minimal"|"low"|"medium"|"high"
)

# Map from effort string (works on both generations)
agent = Agent(
    model="gemini-2.5-flash",
    reasoning_config={"effort": "medium"},  # "low" | "medium" | "high"
)

# Disable
agent = Agent(model="gemini-2.5-flash", reasoning_config=False)
```

Effort-to-budget mapping used internally:

| effort | thinking_budget |
|---|---|
| `"low"` | 512 |
| `"medium"` | 8192 |
| `"high"` | 24576 |

### Using Vertex AI

Vertex AI runs the same Gemini models on Google Cloud, but authenticates with Application Default Credentials instead of an API key. Use it when you need:

- IAM-scoped access control instead of a shared API key
- Regional data residency (EU, Asia, etc.)
- GCP audit logging or VPC Service Controls
- To reuse the service account already attached to your GCP workload

All other configuration options (caching, thinking, structured output) work identically on both backends.

#### 1. Set up GCP credentials

1. Enable the **Vertex AI API** on your GCP project.
2. Create a service account with the `roles/aiplatform.user` role and download its JSON key.
3. Export the GCP environment variables:

    ```bash
    export GOOGLE_CLOUD_PROJECT="your-gcp-project-id"
    export GOOGLE_CLOUD_LOCATION="us-central1"           # optional
    export GOOGLE_APPLICATION_CREDENTIALS="./service_account.json"
    ```

   On GCP runtimes (Cloud Run, GKE, Compute Engine, etc.) the attached service account is picked up automatically, you only need `GOOGLE_CLOUD_PROJECT`.

#### 2. Enable Vertex AI

**Option A, pass `use_vertex_ai=True` on the agent:**

```python
agent = Agent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[{"role": "system", "content": "You are a helpful assistant."}],
    use_vertex_ai=True,
)
```

**Option B, set `GOOGLE_GENAI_USE_VERTEXAI=true` in the environment:**

```bash
export GOOGLE_GENAI_USE_VERTEXAI=true
```

With this set, every Google agent in your process uses Vertex AI without changing any code. Useful when the same code runs locally against Gemini API and on GCP against Vertex AI.

If both are set, the explicit `use_vertex_ai=True` argument wins.

### Structured Output

Force the model to return a specific JSON schema by passing `output_schema`. Google does
not support combining structured output with tool calls: a call with both raises a
`ValueError`.

```python
from pydantic import BaseModel

class ExtractedData(BaseModel):
    name: str
    amount: float
    currency: str

agent = Agent(
    model="gemini-2.5-flash",
    output_schema=ExtractedData,
    system_prompt=[...],
)
```

### `llm_kwargs` Reference

Pass any `GenerateContentConfig` setting to `Agent(...)` (or `ReactAgent(...)`) as a keyword
argument, named as the `google-genai` SDK names it. 10xGraph forwards a key only if it is a
field of `types.GenerateContentConfig` in the installed SDK. Any other key is not sent, and a
warning names the key and the provider. New config fields work after you upgrade the SDK, with
no 10xGraph release.

The check is by name only. If the field exists but the API or model refuses the value,
Gemini returns its error as usual.

### Client certificate or proxy

Pass `http_client=` to `Agent(...)` to send Gemini requests through your own async httpx client, for example one with a client certificate (mTLS). It works on the Gemini Developer API and on Vertex AI. Use an `httpx.AsyncClient` with google-genai 1.x and 2.x. Version 3.x also takes an `httpx2.AsyncClient`. Another type raises a validation error when the Agent is built. `base_url` and an explicit `api_key` are honoured too. See [Use mutual TLS](/docs/serve/security/protect-the-server#mutual-tls).

### Environment Variables

| Variable | Required | Description |
|---|---|---|
| `GEMINI_API_KEY` | yes (Gemini API) | API key from Google AI Studio (preferred name) |
| `GOOGLE_API_KEY` | - | Fallback name for the Gemini API key |
| `GOOGLE_GENAI_USE_VERTEXAI` | - | Set to `true` to route the Google provider through Vertex AI |
| `GOOGLE_CLOUD_PROJECT` | yes (Vertex AI) | GCP project ID with the Vertex AI API enabled |
| `GOOGLE_CLOUD_LOCATION` | - | Region for Vertex AI calls (default `us-central1`) |
| `GOOGLE_APPLICATION_CREDENTIALS` | - | Path to a service-account JSON key. Not required on GCP workloads with an attached service account |

### Common Errors

| Error | Fix |
|---|---|
| `ImportError: google-genai SDK is required` | `pip install "10xgraph[google-genai]"` |
| `ValueError: GEMINI_API_KEY or GOOGLE_API_KEY environment variable must be set` | Export one of the two variables |
| `ValueError: Google GenAI does not currently support combining tool calls ...` | Remove either `output_schema` or the tools from that agent |
| `Model not found` | Double-check the model name, Gemini model names are case-sensitive |
| `ValueError: GOOGLE_CLOUD_PROJECT environment variable must be set` | Export `GOOGLE_CLOUD_PROJECT` before creating the agent (Vertex AI only) |
| `PermissionDenied: Vertex AI API has not been used` | Enable the Vertex AI API on your GCP project |
| `403: caller does not have permission` | Grant the service account the `roles/aiplatform.user` role |

## Anthropic

Run Claude models through the Anthropic Messages API, or reach Claude on Google Cloud Vertex AI or Amazon Bedrock. 10xGraph manages all three backends with a single provider configuration, translating your graph code to Anthropic's API while handling defaults, sampling parameters, caching, and error recovery.

### Setup and authentication

Install the Anthropic extra:

```bash
pip install "10xgraph[anthropic]"
```

Get an API key from [console.anthropic.com](https://console.anthropic.com) and set it in your environment:

```bash
export ANTHROPIC_API_KEY="sk-ant-..."
```

Or save it in a `.env` file that 10xGraph will read:

```text
ANTHROPIC_API_KEY=sk-ant-...
```

An unset `ANTHROPIC_API_KEY` does not cause a failure when you construct an agent. The Anthropic SDK has multiple credential paths (profiles, workload identity federation, alternative token environment variables), so 10xGraph logs an informational message and lets the SDK attempt its own resolution. For Vertex AI and Bedrock, you use your cloud platform's credential chain instead (environment variables or service account files your platform expects).

### Basic usage

Create an Agent pointing to any Claude model:

```python
from tenxgraph import Agent, END, Message, StateGraph

agent = Agent(
    model="claude-opus-5",
    system_prompt=[{"role": "system", "content": "You are a helpful assistant."}],
)

graph = StateGraph()
graph.add_node("MAIN", agent)
graph.add_edge("MAIN", END)
graph.set_entry_point("MAIN")
app = graph.compile()

result = app.invoke({"messages": [Message.text_message("Say hello.")]})
print(result["messages"][-1].text())
```

The `provider` parameter is optional because model names starting with `claude-` or `anthropic.` are recognized automatically. You can also be explicit with a prefix: `"anthropic/claude-opus-5"` or `"claude/claude-opus-5"` both work. `Agent` is a graph node, so you run it through a compiled graph (`invoke`, `ainvoke`, `astream`). 10xGraph translates your messages to Anthropic's Messages API and the response back to the standard `Message` format.

### Choosing a Claude backend

Anthropic runs Claude models in three places, each with different infrastructure and pricing. Use the `anthropic_backend` parameter to select one; the default is the direct Claude API.

| Backend | Setting | SDK client | Extra | Best for |
|---|---|---|---|---|
| **Claude API** | `None` (default) | `AsyncAnthropic` | `anthropic` | Development, most production use cases |
| **Google Vertex AI** | `"vertex"` | `AsyncAnthropicVertex` | `anthropic-vertex` | Teams already on Google Cloud |
| **Amazon Bedrock** | `"bedrock"` | `AsyncAnthropicBedrockMantle` | `anthropic-bedrock` | Teams already on AWS |

Install the extra for your chosen backend if it is not the default:

```bash
# For Vertex AI
pip install "10xgraph[anthropic-vertex]"

# For Bedrock
pip install "10xgraph[anthropic-bedrock]"
```

Use the backend by passing it through the Agent constructor (`use_vertex_ai=True` also selects the Vertex backend when `anthropic_backend` is not set):

```python
# Direct Claude API (default)
agent = Agent(model="claude-opus-5")

# Google Cloud Vertex AI
agent = Agent(model="claude-opus-5", anthropic_backend="vertex")

# Amazon Bedrock (model ids keep their anthropic. prefix)
agent = Agent(model="anthropic.claude-opus-5", anthropic_backend="bedrock")
```

The Claude API backend uses your `ANTHROPIC_API_KEY`. Vertex AI and Bedrock use your cloud platform's standard credential chain: for Vertex, your Google Cloud credentials and project ID; for Bedrock, your AWS credentials and region. You can pass credentials explicitly through `llm_kwargs` if needed, but environment variables and service account files are resolved automatically by the SDKs.

The Bedrock client uses the Messages-API endpoint (`AsyncAnthropicBedrockMantle`), not the legacy `InvokeModel` client, so you get the same feature set as the direct API.

### Output types

The `output_type` parameter controls what your agent produces:

```python
agent = Agent(
    model="claude-opus-5",
    output_type="json",  # or "text" (default)
)
```

Anthropic supports `"text"` for conversational output and `"json"` for structured responses. Any other value raises a `ValueError` when you construct the agent. Claude's Messages API has no image, audio, or video generation endpoints, so those output types belong to other providers (like Google Gemini).

For structured output, consider using `output_schema` instead of `output_type="json"`, which gives you typed results with validation:

```python
from pydantic import BaseModel

class ReportResult(BaseModel):
    title: str
    summary: str
    key_findings: list[str]

agent = Agent(
    model="claude-opus-5",
    output_schema=ReportResult,
)
```

### Extended thinking and reasoning

Claude supports extended thinking (internal reasoning before responding) through the `reasoning_config` parameter. It is on by default at effort `"low"` (the lowest); pass a dict such as `{"effort": "medium"}` for more, or pass `None` or `False` to turn it off:

```python
agent = Agent(
    model="claude-opus-5",
    reasoning_config={"effort": "high"},
)
```

Internally, 10xGraph translates `reasoning_config={"effort": "high"}` to Anthropic's `thinking={"type": "adaptive"}` plus `output_config={"effort": "high"}`. This enables longer, more deliberate reasoning for complex problems.

The parameters `budget_tokens` and `thinking_budget` are not used. Newer Claude models reject these with a 400 error when combined with the model's adaptive reasoning control. 10xGraph detects these and logs a warning without sending them. Use the `effort` setting (`"low"`, `"medium"`, or `"high"`) to control reasoning depth.

#### Thinking blocks are kept and replayed

Anthropic signs each `thinking` block and returns `redacted_thinking` blocks for content it hides. A later turn that includes tool use must send these blocks back unchanged, or the API rejects the request. 10xGraph keeps them on the message as `ReasoningBlock` entries: `signature` holds the signature of a `thinking` block, and `redacted_data` holds the payload of a `redacted_thinking` block (its `summary` is empty). They are stored first in the message, in the order the model produced them, and sent back before the text and `tool_use` blocks on the next Anthropic call. Do not edit them.

Other providers never receive these blocks. A message saved before 1.0 has no signature, so its thinking is not replayed to Anthropic. See [`ReasoningBlock`](/docs/reference/python/state#messages).

#### Context managers and thinking signatures

Claude binds each signed thinking block to everything before it: the system prompt, the tools and the earlier messages. 10xGraph replays stored thinking blocks unchanged, so when a context manager removes or replaces earlier messages (`MessageContextManager` trimming old turns, `SummaryContextManager` replacing them with a summary, or `remove_tool_msgs=True` removing tool rounds), the kept blocks no longer verify. Changing the system prompt, for example a date line that changes each day, has the same effect. Anthropic then rejects the next request:

```
Error code: 400 - invalid_request_error: messages.1.content.2: Invalid `signature` in `thinking` block. The block is bound to a different conversation. Remove the block, or set `thinking.block_binding.prefix_mismatch_behavior` to "drop_block". Content that preceded this block when it was created is missing from this request, starting at `messages.0`.
```

The check is enforced by default for Anthropic accounts created on or after 2026-08-31 (Claude Fable 5.1, Opus 5.5, Sonnet 5.5). Older accounts are not enforced unless the request sets the field below.

No 10xGraph code change is needed. `Agent` (and `ReactAgent`, which forwards them) sends unknown keyword arguments straight to `client.messages.create`, and `reasoning_config` keeps a `thinking` value you pass (effort still comes from `reasoning_config`):

```python
agent = Agent(
    model="claude-sonnet-5-5",
    reasoning_config={"effort": "high"},
    trim_context=True,
    # Trimming or summarizing old turns invalidates Claude's stored thinking signatures.
    # drop_block tells the API to skip those blocks instead of returning a 400.
    thinking={"type": "adaptive", "block_binding": {"prefix_mismatch_behavior": "drop_block"}},
    extra_headers={"anthropic-beta": "thinking-binding-controls-2026-08-01"},
)
```

Multi-agent graphs need nothing extra. Each `Agent` node replays only the thinking blocks of its own replies (matched by `metadata["node_name"]`). Replies from other agent nodes keep their text and tool calls, so a second Claude agent with a different system prompt or tools reads the shared history without this error.

Pass the context manager to `StateGraph(context_manager=...)` as usual. Caveats:

- The header and the field go together. The field without the header is its own 400 (`block_binding: Extra inputs are not permitted`).
- Claude only. These arguments are sent to whatever provider the `Agent` uses, so do not set them for OpenAI or Google models, or when `fallback_models` includes a non-Claude model.
- Thinking must be on. Sonnet 5.5's `"between_tools"` thinking type rejects `block_binding`.
- The beta is offered on the Claude API, Claude Platform on AWS, Vertex AI and Bedrock, but only the direct Claude API was verified with 10xGraph. On Bedrock the beta is sent as an `anthropic_beta` body field rather than a header (not verified with 10xGraph).
- Effect: the model loses its earlier reasoning for the turns that were kept. Their text and tool calls stay, and new turns think normally.
- Avoid trimming in the middle of a tool round. `SummaryContextManager` with `trim_context=True` can, because its trigger counts messages or tokens, and the call in progress then loses its reasoning.

### Token limits and defaults

The Anthropic Messages API requires `max_tokens` on every request. 10xGraph provides sensible defaults that depend on the execution mode:

| Execution mode | Default `max_tokens` | Reason |
|---|---|---|
| Synchronous (invoke) | 16000 | Balances responsiveness and completeness |
| Streaming (astream) | 64000 | Streaming transfers tokens gradually; high limits are safe |

The streaming default is higher because a large `max_tokens` on a non-streaming request can exhaust your client's HTTP timeout waiting for the response. Override either default by passing `max_tokens` explicitly:

```python
agent = Agent(
    model="claude-opus-5",
    max_tokens=8000,
)
```

### Sampling parameters on newer models

Several recent Claude models (`claude-fable-5`, `claude-mythos-5`, `claude-opus-5`, `claude-opus-4-8`, `claude-opus-4-7`, and `claude-sonnet-5`) reject the traditional sampling parameters `temperature`, `top_p`, and `top_k` with a 400 error. 10xGraph automatically detects these models and strips those parameters before sending the request, logging a warning so you know it happened.

Older Claude models still accept these parameters, so they are stripped per-model rather than globally. The Bedrock model ID prefix (`anthropic.`) is stripped before checking the model name.

If your code passes sampling parameters and you see them silently dropped, switch to using `reasoning_config` with the `effort` parameter to control the model's reasoning depth, or use `temperature` on older models that accept it.

### Provider-specific settings

Pass any Messages API setting to `Agent(...)` (or `ReactAgent(...)`) as a keyword argument, named exactly as the Anthropic SDK names it, for example `service_tier`, `inference_geo`, `metadata` or `cache_control`:

```python
agent = Agent(
    model="claude-opus-5",
    service_tier="auto",
    metadata={"user_id": "u-123"},
)
```

10xGraph sends a setting only if the installed `anthropic` SDK defines it on the method being called. A name the SDK does not define is not sent, and a warning names the key and the provider. A new SDK parameter works after you upgrade the SDK, with no 10xGraph release. The check is by name only: if the SDK accepts the name but the API or model refuses the value, Anthropic returns its error as usual. See [`Agent` keyword arguments](/docs/reference/python/agent#provider-specific-settings).

### Client certificate or proxy

`http_client=` on `Agent(...)` passes your own async client to the Anthropic SDK. With the `anthropic` SDK 1.0 and later it must be an `httpx2.AsyncClient`. See [Use mutual TLS](/docs/serve/security/protect-the-server#mutual-tls).

### Prompt caching

Prompt caching is on by default. Each request carries a cache breakpoint on the last system block (or on the last tool when there is no system prompt), plus top-level automatic caching. The automatic marker caches the whole conversation so far and moves forward on every call, so a long thread keeps reusing its prefix.

Turn it off, or change the lifetime, with `anthropic_cache`:

```python
agent = Agent(model="claude-opus-5", anthropic_cache=False)  # no caching

agent = Agent(
    model="claude-opus-5",
    anthropic_cache={"type": "ephemeral", "ttl": "1h"},  # 1 hour TTL for both markers
)
```

Caching is a prefix match, so any change before the breakpoint invalidates the cache. The minimum cacheable length depends on the model; a shorter prefix is not cached and is not an error. A cache write costs more than normal input (1.25x for the 5 minute TTL) and a read costs much less, so a second call that reuses the prefix already pays off.

Check that it works through `usage.cache_read_input_tokens`. 10xGraph records it on `Message.usages.cache_read_input_tokens` and logs hits at `DEBUG` level on the `tenxgraph.agent` logger as `Cache hit: N cached tokens (Anthropic messages)`.

If you set `cache_control` yourself anywhere (a top-level keyword argument, on a system block, or on a tool), 10xGraph adds nothing and keeps yours. This gives you full control and avoids errors from mixing your breakpoints with automatic ones.

### Batch processing for high-volume work

For offline, asynchronous batch jobs, call the Anthropic SDK's batch API directly (`client.messages.batches`). 10xGraph does not wrap it.

### Environment variables

| Variable | Required | When used | Notes |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | No (see below) | Direct Claude API | API key from console.anthropic.com. The SDK also checks `ANTHROPIC_AUTH_TOKEN`, profiles, and workload identity. |

For the direct Claude API, you need at least one credential source to resolve. 10xGraph reads `ANTHROPIC_API_KEY` itself; all other resolution (tokens, profiles, federation) is handled by the SDK. For Vertex and Bedrock, 10xGraph reads no variables itself: the Anthropic SDK resolves the region, project and credentials. You can pass them explicitly as keyword arguments (for example `region` and `project_id` for Vertex, `aws_region` and `aws_profile` for Bedrock). See the Anthropic SDK documentation for the environment variables it reads.

### Common errors and solutions

| Error | Cause | Fix |
|---|---|---|
| `ImportError: anthropic SDK is required` | `anthropic` extra not installed | `pip install "10xgraph[anthropic]"` |
| `ImportError: ... Vertex support` | `anthropic-vertex` extra missing | `pip install "10xgraph[anthropic-vertex]"` |
| `ImportError: ... Bedrock support` | `anthropic-bedrock` extra missing | `pip install "10xgraph[anthropic-bedrock]"` |
| `ValueError: Unsupported anthropic_backend` | Typo or unsupported backend name | Use `None` (direct API), `"vertex"`, or `"bedrock"` |
| `ValueError: Anthropic provider doesn't support output_type=...` | Invalid output type | Use `"text"` or `"json"` only |
| `401 Unauthorized` | Invalid or missing API key | Set `ANTHROPIC_API_KEY` or provide credentials for your backend |
| 400 "Invalid `signature` in `thinking` block. The block is bound to a different conversation" | A context manager removed or replaced earlier messages (or the system prompt changed), so stored thinking signatures no longer verify | Set `block_binding` and the beta header on the `Agent`. See [Context managers and thinking signatures](#context-managers-and-thinking-signatures) |
| `Error: model not found` | Model name typo or not available in your region | Check the model name and ensure it is available in your backend region |

<a id="example"></a>
## Example: one agent on every provider

In 10xGraph the model is a string. The same `ReactAgent` and the same tool run on OpenAI, Google Gemini, Anthropic Claude, DeepSeek or a local Ollama model, and you switch by changing the model string and a few options. This example keeps one weather-tool agent and selects the provider from a command-line argument. It also shows reasoning options and a node that calls a provider SDK directly.

### What you will build

The same weather-tool ReactAgent running on nine provider setups, chosen by a command-line argument. You also get a reasoning example and a node that calls a provider SDK directly.

### Key concepts

- Model string: `gpt-5-mini`, `gemini-2.5-flash`, `claude-sonnet-5-5`. The provider is detected from it; do not pass `provider=`.
- `api_style="chat"`: use Chat Completions instead of the OpenAI Responses API (the default, except with `base_url`).
- `use_vertex_ai=True`: Gemini on Vertex AI.
- `anthropic_backend="vertex"` or `"bedrock"`: Claude on Vertex AI or Amazon Bedrock.
- `base_url` and `api_key`: any OpenAI-compatible server, such as DeepSeek or Ollama.
- `reasoning_config`: `effort`, `summary` (OpenAI), `thinking_budget` (Google).
- `GoogleGenAIConverter`, `OpenAIConverter`: turn raw SDK responses into a `Message`.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph
```

Install only the extras you need:

```bash
pip install "10xgraph[openai]"            # OpenAI, DeepSeek, Ollama
pip install "10xgraph[google-genai]"      # Gemini and Vertex AI
pip install "10xgraph[anthropic]"         # Claude (also anthropic-vertex, anthropic-bedrock)
```

Each config needs its own environment:

| Config | Model | Environment |
|---|---|---|
| `openai`, `openai-responses` | `gpt-5-mini` | `OPENAI_API_KEY` |
| `gemini` | `gemini-2.5-flash` | `GEMINI_API_KEY` |
| `gemini-vertex` | `gemini-2.5-flash` | `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION`, Google credentials |
| `claude` | `claude-sonnet-5-5` | `ANTHROPIC_API_KEY` |
| `claude-vertex` | `claude-sonnet-5-5` | Google credentials, `ANTHROPIC_VERTEX_PROJECT_ID`, `CLOUD_ML_REGION` |
| `claude-bedrock` | `anthropic.claude-sonnet-5-5` | AWS credentials and region |
| `deepseek` | `deepseek-chat` | `DEEPSEEK_API_KEY` |
| `ollama` | `llama3.1` | Ollama running on `localhost:11434` |

Then run:

```bash
python examples/providers/providers.py gemini
python examples/providers/providers.py claude
python examples/providers/reasoning.py openai
python examples/providers/custom_converter.py gemini
python examples/providers/model_registry.py
```

### How the code works

#### providers.py

One dict holds the `ReactAgent` arguments for each provider, with the model visible in each entry:

```python
CONFIGS: dict[str, dict] = {
    # --- OpenAI: pip install "10xgraph[openai]", OPENAI_API_KEY ---
    "openai": {"model": "gpt-5-mini"},  # Responses API (the default)
    "openai-responses": {"model": "gpt-5-mini", "api_style": "responses"},  # Responses API, explicit
    # --- Google: pip install "10xgraph[google-genai]", GEMINI_API_KEY ---
    "gemini": {"model": "gemini-2.5-flash"},
    "gemini-vertex": {"model": "gemini-2.5-flash", "use_vertex_ai": True},
    # --- Anthropic: pip install "10xgraph[anthropic]", ANTHROPIC_API_KEY ---
    "claude": {"model": "claude-sonnet-5-5"},
    "claude-vertex": {"model": "claude-sonnet-5-5", "anthropic_backend": "vertex"},
    "claude-bedrock": {"model": "anthropic.claude-sonnet-5-5", "anthropic_backend": "bedrock"},
```

Nothing is created until you pick one, so you only need the SDK and key for the provider you run. The provider comes from the model string, so there is no `provider=` argument. Everything else is an ordinary keyword argument for `ReactAgent`.

DeepSeek and Ollama are OpenAI-compatible servers. An unknown model name uses the OpenAI client together with `base_url`:

```python
"deepseek": {
    "model": "deepseek-chat",
    "base_url": "https://api.deepseek.com",
    "api_key": os.getenv("DEEPSEEK_API_KEY"),
    "reasoning_config": None,
},
```

`reasoning_config` is `None` because those models do not accept OpenAI reasoning options. The Ollama entry is the same shape with `base_url` set to `http://localhost:11434/v1` and a placeholder key that is ignored but required.

The selected entry is unpacked into the agent:

```python
agent = ReactAgent(
    **CONFIGS[name],
    system_prompt=[{"role": "system", "content": "You are a helpful assistant."}],
    tools=[get_weather],
)
app = agent.compile()
```

#### reasoning.py

`reasoning_config` is one dict for all providers. Each provider uses the keys it understands:

```python
"openai": {
    "model": "gpt-5-mini",
    "api_style": "responses",  # reasoning summaries come from the Responses API
    "reasoning_config": {"effort": "low", "summary": "auto"},
},
"gemini": {
    "model": "gemini-2.5-flash",
    "reasoning_config": {"thinking_budget": 2048},
},
"claude": {
    "model": "claude-sonnet-5-5",
    "reasoning_config": {"effort": "medium"},
},
```

For Google, `effort` maps to a thinking budget (low 512, medium 8192, high 24576), and `thinking_budget` sets it directly and overrides `effort`. For current Claude models, `effort` selects thinking depth and a token budget is ignored with a warning. Reasoning comes back as `ReasoningBlock` entries next to the text:

```python
for block in reply.content:
    if isinstance(block, ReasoningBlock):
        print("reasoning:", block.summary[:300])
```

#### custom_converter.py

Use this when you need an SDK feature the `Agent` class does not expose. A graph node calls the SDK itself, then hands the raw response to a converter:

```python
async with client.aio:
    response = await client.aio.models.generate_content(
        model="gemini-2.5-flash", contents=prompt
    )
    return await GoogleGenAIConverter().convert_response(response)
```

The converter turns text, tool calls and token usage into the same `Message` shape that `Agent` produces, so the rest of the graph does not care how the message was made. The OpenAI node does the same with `OpenAIConverter`. Both nodes close the SDK client with `async with`. The graph is just `START` to `MAIN` to `END`.

### Switch models per run

`model_registry.py` gives one `ReactAgent` a `model_registry` with three named entries: `claude` (`claude-haiku-5-5`), `gpt` (`gpt-5-mini`) and `gemini` (`gemini-2.5-flash`). Each message passes `config={"model": name}`, so one thread can move between providers. A commented fourth entry shows a self-hosted OpenAI-compatible server with `provider`, `base_url` and `api_style="chat"`.

```bash
python examples/providers/model_registry.py
```

Type a message to chat. Type `/model gpt` to switch the model and `/quit` to exit. An unknown name prints a `ModelNotFoundError` message and the chat continues. The entries need `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` and `GEMINI_API_KEY`, the same variables as the table above. You only need the key for the entries you use.

See [the model registry reference](/docs/reference/python/agent#model-registry) and [choose the model per run](#choose-the-model-per-run).

### Full code

#### providers.py

```python
"""Run the same ReactAgent on every supported model provider.

CONFIGS maps a name to the ReactAgent arguments that select a model and backend. Nothing is
created until you pick one, so you only need the SDK and key for the provider you run.

Run: python examples/providers/providers.py [name]   (default: openai; see CONFIGS)
"""

import asyncio
import os
import sys

from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent


load_dotenv()


def get_weather(location: str) -> str:
    """Get the current weather for a location."""
    return f"The weather in {location} is sunny, 22C."


# The provider is detected from the model string, so no provider= argument is needed.
# Anything else is an ordinary keyword argument for ReactAgent / Agent.
CONFIGS: dict[str, dict] = {
    # --- OpenAI: pip install "10xgraph[openai]", OPENAI_API_KEY ---
    "openai": {"model": "gpt-5-mini"},  # Responses API (the default)
    "openai-responses": {"model": "gpt-5-mini", "api_style": "responses"},  # Responses API, explicit
    # --- Google: pip install "10xgraph[google-genai]", GEMINI_API_KEY ---
    "gemini": {"model": "gemini-2.5-flash"},
    # Same model on Vertex AI. Needs GOOGLE_CLOUD_PROJECT (+ optional GOOGLE_CLOUD_LOCATION)
    # and application default credentials instead of an API key.
    "gemini-vertex": {"model": "gemini-2.5-flash", "use_vertex_ai": True},
    # --- Anthropic: pip install "10xgraph[anthropic]", ANTHROPIC_API_KEY ---
    "claude": {"model": "claude-sonnet-5-5"},
    # Claude through Google Vertex AI: "10xgraph[anthropic-vertex]". The SDK reads the
    # project and region from its own env vars (ANTHROPIC_VERTEX_PROJECT_ID, CLOUD_ML_REGION).
    "claude-vertex": {"model": "claude-sonnet-5-5", "anthropic_backend": "vertex"},
    # Claude through Amazon Bedrock: "10xgraph[anthropic-bedrock]", AWS credentials/region
    # from the environment. The Bedrock model id keeps its "anthropic." prefix.
    "claude-bedrock": {"model": "anthropic.claude-sonnet-5-5", "anthropic_backend": "bedrock"},
    # --- OpenAI-compatible servers: unknown model names use the OpenAI client + base_url ---
    # reasoning_config=None because these models do not take OpenAI reasoning options.
    "deepseek": {
        "model": "deepseek-chat",
        "base_url": "https://api.deepseek.com",
        "api_key": os.getenv("DEEPSEEK_API_KEY"),
        "reasoning_config": None,
    },
    # Local model served by Ollama (`ollama pull llama3.1`); the key is ignored but required.
    "ollama": {
        "model": "llama3.1",
        "base_url": "http://localhost:11434/v1",
        "api_key": "ollama",
        "reasoning_config": None,
    },
}


async def main() -> None:
    name = sys.argv[1] if len(sys.argv) > 1 else "openai"
    if name not in CONFIGS:
        raise SystemExit(f"Unknown provider '{name}'. Choose from: {', '.join(CONFIGS)}")

    agent = ReactAgent(
        **CONFIGS[name],
        system_prompt=[{"role": "system", "content": "You are a helpful assistant."}],
        tools=[get_weather],
    )
    app = agent.compile()

    print(f"provider config: {name} -> model {CONFIGS[name]['model']}")
    result = await app.ainvoke(
        {"messages": [Message.text_message("What is the weather in Paris?")]},
        config={"thread_id": f"providers-{name}"},
    )
    print("assistant:", result["messages"][-1].text())
    await app.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```

#### reasoning.py

```python
"""Turn on model reasoning per provider and read the reasoning back from the reply.

reasoning_config is one dict for all providers; each provider uses the keys it understands.
Run: python examples/providers/reasoning.py [openai|gemini|claude]
"""

import asyncio
import sys

from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.core.state.message_block import ReasoningBlock
from tenxgraph.prebuilt.agent import ReactAgent


load_dotenv()

REASONING: dict[str, dict] = {
    # effort goes to the model; summary asks OpenAI for a readable reasoning summary.
    "openai": {
        "model": "gpt-5-mini",
        "api_style": "responses",  # reasoning summaries come from the Responses API
        "reasoning_config": {"effort": "low", "summary": "auto"},
    },
    # thinking_budget is an exact token budget and overrides effort. Without it, effort maps
    # to a budget: low=512, medium=8192, high=24576. include_thoughts is set for you.
    "gemini": {
        "model": "gemini-2.5-flash",
        "reasoning_config": {"thinking_budget": 2048},
    },
    # For current Claude models effort selects adaptive thinking depth. A token budget is
    # not supported and is ignored with a warning.
    "claude": {
        "model": "claude-sonnet-5-5",
        "reasoning_config": {"effort": "medium"},
    },
}


async def main() -> None:
    name = sys.argv[1] if len(sys.argv) > 1 else "gemini"
    agent = ReactAgent(**REASONING[name])
    app = agent.compile()

    question = "A bat and a ball cost 1.10. The bat costs 1.00 more than the ball. Ball price?"
    result = await app.ainvoke(
        {"messages": [Message.text_message(question)]},
        config={"thread_id": f"reasoning-{name}"},
    )
    reply = result["messages"][-1]

    # Reasoning arrives as ReasoningBlock entries next to the TextBlock in reply.content.
    for block in reply.content:
        if isinstance(block, ReasoningBlock):
            print("reasoning:", block.summary[:300])
    print("answer:", reply.text())
    print("reasoning tokens:", reply.usages.reasoning_tokens if reply.usages else 0)
    await app.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```

#### custom_converter.py

```python
"""Call a provider SDK yourself inside a node and return a Message through a converter.

Use this when you need an SDK feature the Agent class does not expose. The converter turns
the raw SDK response (text, tool calls, usage) into the Message the graph expects.
Run: python examples/providers/custom_converter.py [gemini|openai]
"""

import asyncio
import os
import sys

from dotenv import load_dotenv

from tenxgraph.core.graph import StateGraph
from tenxgraph.core.state import AgentState, Message
from tenxgraph.runtime.adapters.llm import GoogleGenAIConverter, OpenAIConverter
from tenxgraph.utils.constants import END, START


load_dotenv()


async def gemini_node(state: AgentState, config: dict) -> Message:
    from google import genai

    prompt = state.context[-1].text()
    client = genai.Client(api_key=os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY"))
    async with client.aio:
        response = await client.aio.models.generate_content(
            model="gemini-2.5-flash", contents=prompt
        )
        return await GoogleGenAIConverter().convert_response(response)


async def openai_node(state: AgentState, config: dict) -> Message:
    from openai import AsyncOpenAI

    prompt = state.context[-1].text()
    async with AsyncOpenAI() as client:
        response = await client.chat.completions.create(
            model="gpt-5-mini",
            messages=[{"role": "user", "content": prompt}],
        )
        return await OpenAIConverter().convert_response(response)


NODES = {"gemini": gemini_node, "openai": openai_node}


async def main() -> None:
    name = sys.argv[1] if len(sys.argv) > 1 else "gemini"

    graph = StateGraph()
    graph.add_node("MAIN", NODES[name])
    graph.add_edge(START, "MAIN")
    graph.add_edge("MAIN", END)
    app = graph.compile()

    result = await app.ainvoke(
        {"messages": [Message.text_message("Write a haiku about Python.")]},
        config={"thread_id": "custom-converter"},
    )
    reply = result["messages"][-1]
    print("assistant:", reply.text())
    print("usage:", reply.usages)
    await app.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```

Source on GitHub: [examples/providers](https://github.com/10xGraph/10xGraph/tree/main/examples/providers)

### Expected output

Illustrative:

```text
provider config: gemini -> model gemini-2.5-flash
assistant: It is sunny and 22C in Paris.
```

### Using a different model

Every entry is just a model string plus options. To try another company, run another config name and install its extra.

<a id="overview"></a>
## Integrations and optional extras

10xGraph integrations connect the API server to the stack you already run: your LLM provider, backend framework, Postgres and Redis, and observability tools. The core library is provider-agnostic and supports optional integrations for persistence, memory, messaging, and tracing. This section lists what the library includes and where each integration is documented.

### What you get

10xGraph lets you choose every layer: the LLM provider (OpenAI, Google, Anthropic), the backend framework (FastAPI, your own service), the storage (Postgres, SQLite, or in-memory), and the observability tools (OTEL, Logfire, LangSmith). You install only what you use.

**LLM providers.** The library detects your model string and calls the provider SDK. Use `"openai/gpt-4o"`, `"gemini/gemini-2.5-flash"`, or `"claude-opus-5"` to switch providers in one line. Anthropic supports three backends: the direct API, Vertex AI, and Bedrock.

**Backend frameworks.** Serve graphs over the REST API (the `10xgraph-api` server), embed them directly in your FastAPI app, or call them from TypeScript with the `10xgraph-client` SDK. The API server handles auth, rate limiting, and streaming out of the box.

**Storage and memory.** Persist thread state to PostgreSQL with Redis as a hot cache, use SQLite for local development, or keep everything in memory for tests. Long-term memory integrations (PgVectorStore, Qdrant) store facts across sessions for your agents to retrieve.

**Observability and debugging.** Publish execution events to Redis, Kafka, or RabbitMQ. Send traces to OpenTelemetry, Logfire, or LangSmith. The API server writes application logs to stdout with secrets redacted and a request id on each request, and can write JSON logs and an audit log.

### Organize your reading

Pick your use case below, or read the categories in order: models first (to understand provider selection), then frameworks (how to wire in a backend), then storage (thread persistence), then coding assistants (if you're building for Claude Code).

#### I have a Python service and want to add agents

Start with [Models](#how-provider-selection-works) to see provider support and pick your LLM. Then choose how to serve:

- [FastAPI guide](/docs/serve/embed-in-fastapi): embed a graph in your existing app, with auth and streaming patterns for both embedded and sidecar deployments.
- [Postgres guide](/docs/serve/data/checkpointing#postgres-and-redis): set up durable threads with `PgCheckpointer` so runs survive restarts and crashes.

#### I have a frontend and want to call agents

Read [Models](#how-provider-selection-works) first. Then:

- [Next.js/React guide](/docs/client/frameworks): call the agent API from a Next.js route handler or React component, stream tokens, and keep threads between messages.
- [CopilotKit guide](/docs/client/frameworks#copilotkit): if you already use CopilotKit, serve your graph over the AG-UI protocol (off by default, needs an extra) to feed a CopilotKit chat with shared state and frontend tools.

#### I need to scale and persist state

- [Postgres and Redis guide](/docs/serve/data/checkpointing#postgres-and-redis): `PgCheckpointer` with connection pooling, schema setup, backup. Also gives the replay-safe tool ledger durable storage (see [Replay-safe tools](/docs/build/replay-safe-tools)).

#### I want to give agents long-term memory

- Vector stores: [pgvector](https://github.com/pgvector/pgvector) in your Postgres (`PgVectorStore`) or [Qdrant](https://qdrant.tech) store and retrieve agent facts across sessions.
- Storage guide: `/docs/build/memory#set-up-a-store` shows how to wire a store into your graph.

#### I want to observe and debug in production

- [Publishers guide](/docs/serve/observability/events#publishers): emit events to Redis, Kafka, RabbitMQ, or composite publishers.
- [Traces guide](/docs/serve/observability#traces): send AI traces to an OTLP endpoint, Arize Phoenix, Logfire or LangSmith. See also [Prometheus and Grafana metrics](/docs/serve/observability#metrics).
- [Observability reference](/docs/serve/observability#logs): logs, metrics, OTEL, and secret redaction on the API server.

#### I'm building Claude Code skills

- [Coding assistants guide](/docs/get-started/coding-assistants): how the `10xgraph skills` command installs your graph into Claude Code.

### Optional extras

The core library includes support for many backends. Install only the extras you use:

| What | Where | Extra | Install if |
|---|---|---|---|
| **Models** |
| OpenAI, GPT-4, o1, o3 | Direct API | `openai` | you use OpenAI models |
| Google Gemini, Flash | Direct API or Vertex AI | `google-genai` | you use Google GenAI or Vertex AI |
| Anthropic, Claude | Direct API, Vertex AI, or Bedrock | `anthropic`, `anthropic-vertex`, `anthropic-bedrock` | you use Anthropic models |
| Realtime audio | Google GenAI (Gemini Live) | `realtime` | you use realtime audio with Gemini |
| **Persistence** |
| PostgreSQL + Redis | Dual-layer: Redis (hot), Postgres (durable) | `pg_checkpoint` | threads must survive restarts |
| SQLite | Local file-based | `sqlite_checkpoint` | developing or running single-instance |
| In-memory | RAM (default) | - | tests or ephemeral runs |
| **Long-term memory** |
| PgVectorStore | Postgres with the pgvector extension | `pgvector` | agents need persistent facts and you already run Postgres |
| Qdrant | Vector database | `qdrant` | agents need persistent facts across sessions in a dedicated vector service |
| **Tools and protocols** |
| Model Context Protocol | MCP servers and clients | `mcp` | your tools run in separate processes |
| **Event publishing** |
| Redis Pub/Sub | Redis channels | `redis` | you have Redis and want local pub/sub |
| Kafka | Kafka topics | `kafka` | high-scale event streaming |
| RabbitMQ | AMQP queues | `rabbitmq` | traditional message broker |
| **Observability** |
| OpenTelemetry | Traces and metrics | `otel` | you use OTEL in your infrastructure |
| Logfire | Pydantic-hosted observability | `logfire` | you want a managed OTEL collector |
| LangSmith | LangChain's observability | `langsmith` | you already use LangSmith for tracing |
| Arize Phoenix | Open-source AI observability | `phoenix` | you want traces in a local or cloud Phoenix |
| OTLP endpoint | Traces to a collector, Tempo or Jaeger | `otlp` | you already run an OpenTelemetry backend |
| Prometheus and Grafana | Request, task and LLM metrics | `10xgraph-api[metrics]` | you want dashboards and alerts |
| **Multimodal** |
| Images | Processing and cloud offload | `images` | you send images to models or store them |
| Cloud storage | S3, GCS, Azure offload | `cloud-storage` | you offload media to cloud buckets |

Install with the extras you need:

```bash
# Anthropic + Postgres for production
pip install "10xgraph[anthropic,pg_checkpoint]"

# OpenAI + development stack
pip install "10xgraph[openai,sqlite_checkpoint,logfire]"

# All backends (development and testing)
pip install "10xgraph[all]"
```

### Integration pages

#### Models and providers

- [**Models**](#capability-matrix): capability matrix (tools, structured output, streaming, reasoning, caching, multimodal, batch), OpenAI-compatible models, Ollama.
- [**OpenAI**](#openai): configure models, keys, batching, common errors.
- [**Google**](#google): Gemini, Vertex AI, API keys, quotas.
- [**Anthropic**](#anthropic): direct API, Vertex AI, Bedrock, thinking models, model specifications.

#### Backend frameworks

- [**FastAPI**](/docs/serve/embed-in-fastapi): embed graphs in your FastAPI routes, lifespan management, streaming, auth patterns.
- [**CopilotKit**](/docs/client/frameworks#copilotkit): serve over AG-UI, shared state, frontend tools.

#### Storage and state

- [**Postgres and Redis**](/docs/serve/data/checkpointing#postgres-and-redis): `PgCheckpointer` configuration, connection pooling, schema, disaster recovery.

#### Tools and AI coding

- [**Coding assistants**](/docs/get-started/coding-assistants): `10xgraph skills` command, Claude Code integration, updating.

## Next steps

- [Configure an Agent](/docs/build/agents): model parameters, tools, reasoning modes, fallbacks, retries, and other provider-agnostic settings.
- [Agents and tools](/docs/build/agents#agents-and-tools): how Agent works with tool calling.
- [Structured output](/docs/build/agents#structured-output): typed responses with `output_schema`.
- [LLM utilities reference](/docs/reference/python/agent#llm-utilities): `detect_provider`, `create_llm_client`, and batch classes.
- [Installation and API keys](/docs/get-started/installation): get all providers and extras set up.
- Set up a checkpointer early: [choose a checkpointer](/docs/serve/data/checkpointing#set-up).
- For building in production: [server production checklist](/docs/serve/deploy/production-checklist).
- [MCP](/docs/build/mcp#example): tools served over MCP.
- [Dependency injection](/docs/build/dependency-injection#example): pass your own services to tools.
- [Quickstart](/docs/get-started/first-agent#example): the ReAct loop itself.
