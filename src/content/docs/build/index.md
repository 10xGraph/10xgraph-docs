---
title: Build
description: "What the Build section covers: the three layers, how a graph runs, choosing between a prebuilt agent, an Agent node and a function node, and task guides."
section: "Build"
order: 1
updated: "2026-12-23"
faq:
  - q: "Do I need the API server and TypeScript client to use 10xGraph?"
    a: "No. The Python library works on its own, so you can run a compiled graph in a script or embed it in your own app. Add the API server to serve it over HTTP and the client to call it from a frontend."
  - q: "What is the difference between a node and an edge?"
    a: "A node is a function that does work and returns a message or state update. An edge connects two nodes and decides which one runs next, either always (static) or based on the state (conditional)."
  - q: When should I use a prebuilt agent instead of building my own graph?
    a: Use a prebuilt agent when your workflow matches one of its patterns (react loop, plan-act-reflect, RAG, structured output, supervisor, swarm, audio) and you do not need extra nodes or custom routing. Switch to an Agent node in your own StateGraph when you need nodes before or after the model, several agents, or non-standard edges.
  - q: Can I mix prebuilt agents, Agent nodes, and function nodes in one graph?
    a: You can mix Agent nodes and function nodes freely in one StateGraph. A prebuilt agent is already a complete graph with its own entry point, so it is used on its own rather than as a node.
---

This section covers the code you write: graphs, agents, tools, state and the patterns around them. Read this page to see how the pieces fit, pick the right building block for your agent, and find the task guide for what you want to do next. For what the server gives you once your agent is built (auth, limits, durability, scaling), go to [Platform](/docs/serve/platform).

10xGraph is open-source, self-hosted infrastructure for AI applications. You write the agents, tools and tasks; 10xGraph runs them behind an API server with authentication, role-based access, tenant isolation, durable state in Postgres and Redis, background jobs, metrics and tracing, and generates Docker and Kubernetes deploy files. Around your code sit the API server, [security and access](/docs/serve/security/tenancy), [data and state](/docs/serve/data/checkpointing), [background jobs](/docs/serve/jobs), [observability](/docs/serve/observability/events) and deployment.

## Three-layer architecture

10xGraph is built in three independent layers. You can use just the Python library for agents in a script, or add the API server and TypeScript client to serve agents over HTTP.

```mermaid
flowchart TB
  subgraph "Python library (10xgraph)"
    Graph[StateGraph · Agent · ToolNode]
    Storage[Checkpointer · Memory Store · Media Store]
  end
  subgraph "API and CLI (10xgraph-api)"
    CLI["10xgraph CLI"]
    API[FastAPI Server]
  end
  subgraph "TypeScript client (10xgraph-client)"
    SDK[TenxGraphClient]
  end
  SDK -->|HTTP / SSE / WS| API
  CLI --> API
  API --> Graph
  Graph <--> Storage
```

| Layer | Package | What it does |
|-------|---------|-------------|
| **Core library** | `10xgraph` (import `tenxgraph`) | Graph engine, agents, tools, state, checkpointing, memory stores, media handling, publishers. Use this to build agents locally or embed graphs in your own apps. |
| **API server & CLI** | `10xgraph-api` (import `tenxgraph_api`, command `10xgraph`) | FastAPI server that wraps your compiled graph, REST and WebSocket endpoints, auth, authorization, rate limiting, thread management. Use this to serve agents over HTTP. |
| **TypeScript client** | `10xgraph-client` (npm `10xgraph-client`) | Typed HTTP wrapper for browser and Node.js, handles auth, streaming, thread management, file uploads. Use this to call the server from your frontend or backend. |

For what happens to one HTTP request, see [Serving agents](/docs/serve#how-serving-works); for streaming, see [Streaming](/docs/build/streaming).

## The execution model

Inside your code, an agent is a graph: nodes (functions, `Agent`, `ToolNode`) connected by edges, all reading and writing one shared state whose `context` holds the conversation as `Message` objects. Start with [StateGraph](/docs/build/graphs), then [State and messages](/docs/build/graphs#state-and-messages).

<a id="choose-a-building-block"></a>

## Which building block to use

Pick a prebuilt agent when your workflow is a standard pattern, an `Agent` node inside your own `StateGraph` when you need custom routing or extra steps around the model, and a plain function node for logic that does not call an LLM. This page compares the three and shows how to combine them.

### The three levels

10xGraph offers three levels of abstraction, and each trades convenience for control.

| Dimension | Prebuilt agent | `Agent` node in a graph | Function node |
|---|---|---|---|
| Setup | One constructor call, then `compile()` | You build a `StateGraph` and wire edges | A plain Python function you register |
| LLM call | Handled | Handled by `Agent` | You write it, or none |
| Graph shape | Fixed by the pattern | You define it | You define it |
| Routing control | Limited to constructor options | Full | Full, including `Command(goto=...)` |
| Dependency injection | Pass an InjectQ `container` to the constructor | Tools and other nodes can use `Inject[T]`; the `Agent` itself takes none | `Inject[T]` on any parameter |
| Best for | Standard patterns, prototypes | Most production agents | Non-LLM steps, custom providers |

### Prebuilt agents

A prebuilt agent is a complete graph behind one class. You construct it, call `compile()`, and get a `CompiledGraph`, with no edges to wire. All of them import from `tenxgraph.prebuilt`.

| Agent | Pattern | Use it when | Guide |
|---|---|---|---|
| `ReactAgent` | Think, call tools, observe, repeat | One agent answers questions using tools | [React agent](/docs/build/prebuilt/react-agent) |
| `PlanActReflectAgent` | Plan first, act, then reflect on results | Complex tasks that benefit from structured reasoning | [Plan-act-reflect agent](/docs/build/prebuilt/plan-act-reflect-agent) |
| `RAGAgent` | Retrieve documents, then synthesize an answer | Question answering over a knowledge base | [RAG agent](/docs/build/prebuilt/rag-agent) |
| `StructuredOutputAgent` | Forces the final answer into a schema | You need typed JSON from the model | [Structured output](/docs/build/agents#structured-output) |
| `SupervisorTeamAgent` | A supervisor routes work to specialist workers | Several agents under one coordinator | [Supervisor team agent](/docs/build/prebuilt/supervisor-team-agent) |
| `SwarmAgent` | Peer agents hand control to each other | Several agents without a central coordinator | [Swarm agent](/docs/build/prebuilt/swarm-agent) |
| `AudioAgent` | Realtime audio over a live connection | Low-latency voice conversations | [Use realtime audio](/docs/build/media#realtime-audio) |

`RAGAgent` also accepts a reranker. `tenxgraph.prebuilt` exports `BaseReranker` (the interface for your own), `CohereReranker` and `CrossEncoderReranker`. For parameters of every agent see the [prebuilt agents reference](/docs/reference/python/prebuilt-agents), and for a side-by-side tour see the [prebuilt agents guide](/docs/build/prebuilt-agents).

#### Build and run a prebuilt agent

The example creates a `ReactAgent` with one tool and runs it once. Install the provider extra first: `pip install "10xgraph[openai]"`, and set `OPENAI_API_KEY`.

```python title="prebuilt_react.py"
from tenxgraph.core.state import Message
from tenxgraph.prebuilt import ReactAgent

def get_weather(location: str) -> str:
    """Get the current weather for a location."""
    return f"The weather in {location} is sunny"

# One constructor call plus compile() gives a runnable CompiledGraph.
app = ReactAgent(
    model="gpt-4o",
    system_prompt=[{"role": "system", "content": "You are a helpful assistant."}],
    tools=[get_weather],
).compile()

result = app.invoke(
    {"messages": [Message.text_message("What is the weather in Paris?")]},
    config={"thread_id": "t1"},
)
print(result["messages"][-1].text())
```

#### When a prebuilt agent fits

Use one when the pattern matches exactly, when you are prototyping or shipping an MVP, and when the constructor options cover your configuration. Avoid it when you need:

- extra nodes before, after or around the agent,
- non-standard edges or your own routing,
- several agents with custom hand-off rules,
- input preprocessing or output postprocessing at the graph level.

### The Agent node in a custom graph

`Agent` is a single node, not a whole graph. You place it in a `StateGraph` next to other nodes and define the edges yourself, which makes it the most common choice for production agents.

`Agent` owns the model interaction: message conversion, provider selection, tool call handling, retries (`retry_config` is on by default), optional context trimming (`trim_context`), reasoning configuration, fallback models and multimodal output. You own the graph. See [Configure Agent](/docs/build/agents) for every option.

#### Wire an Agent node with a tool loop

The graph below sends the agent's tool calls to a `ToolNode` and loops back until the model answers without calling a tool. This is the same shape `ReactAgent` builds for you.

```python title="agent_in_graph.py"
from tenxgraph.core.graph import Agent, StateGraph, ToolNode
from tenxgraph.core.state import AgentState, Message
from tenxgraph.utils import END

def get_weather(location: str) -> str:
    """Get the current weather for a location."""
    return f"The weather in {location} is sunny"

tool_node = ToolNode([get_weather])

agent = Agent(
    model="gpt-4o",
    system_prompt=[{"role": "system", "content": "You are a helpful assistant."}],
    tool_node=tool_node,
    trim_context=True,
)

def should_use_tools(state: AgentState) -> str:
    """Route to the tool node when the last assistant message requests tools."""
    last = state.context[-1] if state.context else None
    if last and last.role == "assistant" and getattr(last, "tools_calls", None):
        return "TOOL"
    return END

graph = StateGraph()
graph.add_node("MAIN", agent)
graph.add_node("TOOL", tool_node)
graph.set_entry_point("MAIN")
graph.add_conditional_edges("MAIN", should_use_tools, {"TOOL": "TOOL", END: END})
graph.add_edge("TOOL", "MAIN")

app = graph.compile()
result = app.invoke(
    {"messages": [Message.text_message("What is the weather in Paris?")]},
    config={"thread_id": "t2"},
)
print(result["messages"][-1].text())
```

#### When an Agent node fits

Use it when the node's job is to call an LLM on a supported provider (OpenAI, Google or Anthropic), when you want built-in retries and fallback models, and when you want your own nodes around the call or several agents in one graph. Do not use it when the node makes no LLM call, when you must call an unsupported provider directly, or when you need full control of the request format. Those cases need a function node.

### Function nodes

A function node is a plain Python function, sync or async, registered with `add_node`. The framework passes `state` and `config` by name, and any other parameter can receive a registered service through `Inject[T]`.

Use function nodes for work that is not an LLM call: loading data, validating input, logging, calling external APIs, or routing. They can also wrap a model provider that `Agent` does not support.

A node may return a `str`, a `Message`, a list of messages, an `AgentState`, a `dict` of state field updates (the key `"messages"` appends messages), `None` (no change) or a `Command`. A `Command` combines a state update with `goto`, which names the next node and overrides the static edge.

The node below gets the store from the container. See [Use dependency injection](/docs/build/dependency-injection#how-to) for what can be injected.

```python title="injected_node.py"
from injectq import Inject

from tenxgraph.core.state import AgentState
from tenxgraph.storage.store import BaseStore

async def load_context(
    state: AgentState,
    config: dict,
    store: BaseStore | None = Inject[BaseStore],
) -> AgentState:
    """Runs before the agent; store is resolved from the container."""
    return state
```

### Combine function nodes and an Agent node

Most production graphs mix function nodes and an `Agent` node. The example adds a guard before the model and an audit step after it. The guard uses `Command(goto=END)` to stop early on empty input.

```python title="mixed_graph.py"
from tenxgraph.core.graph import Agent, StateGraph, ToolNode
from tenxgraph.core.state import AgentState, Message
from tenxgraph.utils import END, Command

def search_docs(query: str) -> str:
    """Search the documentation."""
    return f"Top result for {query}"

# Function node 1: reject empty input before spending a model call.
def guard_input(state: AgentState, config: dict) -> Command:
    last = state.context[-1] if state.context else None
    if last is None or not last.text().strip():
        return Command(update="Please send a question.", goto=END)
    return Command(goto="AGENT")

# Agent node: owns the model call and the tool loop.
tool_node = ToolNode([search_docs])
agent = Agent(model="gpt-4o", tool_node=tool_node)

def route(state: AgentState) -> str:
    last = state.context[-1] if state.context else None
    if last and last.role == "assistant" and getattr(last, "tools_calls", None):
        return "TOOL"
    return "AUDIT"

# Function node 2: log the final answer after the agent.
def audit_response(state: AgentState, config: dict) -> AgentState:
    print(f"[{config['thread_id']}] {state.context[-1].text()}")
    return state

graph = StateGraph()
graph.add_node("GUARD", guard_input)
graph.add_node("AGENT", agent)
graph.add_node("TOOL", tool_node)
graph.add_node("AUDIT", audit_response)

graph.set_entry_point("GUARD")
graph.add_edge("GUARD", "AGENT")
graph.add_conditional_edges("AGENT", route, {"TOOL": "TOOL", "AUDIT": "AUDIT"})
graph.add_edge("TOOL", "AGENT")
graph.add_edge("AUDIT", END)

app = graph.compile()
result = app.invoke(
    {"messages": [Message.text_message("How do I add a checkpointer?")]},
    config={"thread_id": "t3"},
)
```

### Decision flow

Work through these questions in order. The first yes decides the block.

```mermaid
flowchart TD
    A[Does a prebuilt agent match your pattern?] -->|Yes, default shape is enough| P[Use a prebuilt agent]
    A -->|No, or you need customization| B[Does the step call an LLM?]
    B -->|Yes, supported provider| C[Use an Agent node in a StateGraph]
    B -->|No, or unsupported provider| D[Use a function node]
    C --> E[Add function nodes for loading, routing, validation]
```

### Related pages

- [Prebuilt tools](/docs/build/tools#prebuilt-tools): memory and handoff tools you can add to any `ToolNode`.
- [Prebuilt agents guide](/docs/build/prebuilt-agents): overview and chooser for all prebuilt agents.
- [Build a graph](/docs/build/graphs#build-a-graph): construct, run and route a custom `StateGraph`.
- [Configure Agent](/docs/build/agents): constructor options for the `Agent` node.
- [Use custom nodes](/docs/build/graphs#custom-nodes): write and register function nodes.
- [Agents and tools](/docs/build/agents#agents-and-tools): how agents and tool nodes work together.

<a id="task-guides"></a>

## Guides by task

Guides are hands-on, task-oriented instructions that walk you through solving specific problems: build a graph, add tools, set up memory, handle errors, or deploy to production. Concept pages explain how 10xGraph works; guides show you how to do something. Guides assume you have read [Get started](/docs/get-started).

### Six most common tasks

Start here if you are building an agent for the first time. These cover the decisions you make in almost every project.

1. **[Build a graph](/docs/build/graphs#build-a-graph)**: Construct and wire nodes, edges, and routing logic. Shows when to use a custom `StateGraph` vs a prebuilt agent.

2. **[Configure an agent](/docs/build/agents)**: Choose a model and provider (OpenAI, Google, Anthropic, or an OpenAI-compatible server), set system prompts, reasoning, retries and fallbacks.

3. **[Add tools to an agent](/docs/build/tools)**: Write tool functions, understand how the LLM sees the schema (from your type hints and docstring), inject dependencies like `state` or `db`, and handle errors.

4. **[Set up checkpointing and memory](/docs/serve/data/checkpointing#set-up)**: Keep thread state across restarts: in-memory for development, SQLite for one server, Postgres and Redis for production.

5. **[Stream and monitor runs](/docs/build/streaming#stream-a-graph)**: Use `astream()` to send tokens and messages as they arrive.

6. **[Secure and serve your agent](/docs/serve/platform)**: Serve the graph with `10xgraph-api`, turn on auth and request limits, and work through the [production checklist](/docs/serve/deploy/production-checklist). Guides here end with a "Run it in production" section that links to the relevant server page.

### How guides are organized

#### Agents and graphs

Build the core graph logic. These guides cover the fundamental patterns: constructing graphs by hand, choosing when to use prebuilt agents, and customizing state and nodes.

- [Build a graph](/docs/build/graphs#build-a-graph): StateGraph, nodes, edges, and routing
- [Configure an agent](/docs/build/agents): Model selection, system prompts, provider options
- [Use custom state](/docs/build/graphs#custom-state): Extend AgentState with your own fields
- [Use custom nodes](/docs/build/graphs#custom-nodes): Write nodes that are not agents or tool dispatchers
- [Get structured output](/docs/build/agents#structured-output): Output a typed, validated schema from an agent
- [Visualize a graph](/docs/build/graphs#visualize-a-graph): Inspect and draw your compiled graph

#### Prebuilt agents

Seven prebuilt agents cover common patterns. The set is closed: new patterns are built with `StateGraph` and `Agent`.

- [Prebuilt agents overview](/docs/build/prebuilt-agents): Quick comparison and when to use each
- [ReactAgent](/docs/build/prebuilt/react-agent): The standard tool-calling loop
- [RAGAgent](/docs/build/prebuilt/rag-agent): Retrieval-augmented generation with vector stores
- [PlanActReflectAgent](/docs/build/prebuilt/plan-act-reflect-agent): Plan, act, reflect, revise cycle
- [SupervisorTeamAgent](/docs/build/prebuilt/supervisor-team-agent): Supervisor routing tasks to specialists
- [SwarmAgent](/docs/build/prebuilt/swarm-agent): Peer agents that hand off to each other
- [StructuredOutputAgent](/docs/build/agents#structured-output): Guaranteed typed output
- [AudioAgent](/docs/build/media#realtime-audio): Realtime audio input and streaming

#### Tools and MCP

Give your agents the ability to take action. Covers writing custom tools, using prebuilt tools, Model Context Protocol (MCP), and emitting progress during long-running operations.

- [Use the @tool decorator](/docs/build/tools): Write tools that the LLM can call
- [Prebuilt tools](/docs/build/tools#prebuilt-tools): Handoff and memory tools, plus the fetch, search, file and calculator tools deprecated in 1.1
- [Memory tools](/docs/build/memory#memory-tools): Store and retrieve long-term facts
- [Use MCP](/docs/build/mcp): Model Context Protocol servers and clients
- [Emit tool progress](/docs/build/tools#tool-progress): Show progress for long-running tools
- [Harness recipes](/docs/build/tools#harness-recipes): Tool search, large results in files, todo and notes state, long runs that resume

#### State, memory and context

Manage graph state, persistence, and memory. These guides cover how messages accumulate, how to keep history across threads, and when to trim old context.

- [Set up checkpointing](/docs/serve/data/checkpointing#set-up): Thread state and durability options
- [Durability and concurrency](/docs/serve/data/checkpointing#durability-and-concurrency): Optimistic concurrency and the per-step save
- [Use a memory store](/docs/build/memory#set-up-a-store): Long-term facts and retrieval
- [Use context managers](/docs/build/context#context-manager): Trim or summarize old messages automatically
- [Use dependency injection](/docs/build/dependency-injection#how-to): Inject user_id, db, config, and custom parameters into nodes and tools

#### Multi-agent and control flow

Coordinate multiple agents and implement advanced control flow. Covers handoff patterns, human-in-the-loop approval, and background tasks.

- [Handoff between agents](/docs/build/multi-agent): Agent A asks agent B to take over
- [Add human approval](/docs/build/human-approval#add-approval): Pause runs for human review before proceeding
- [Run background tasks](/docs/serve/jobs#in-process): Spawn work that does not block the run

#### Streaming, media and realtime

Streaming output, images and documents, and realtime audio.

- [Stream a graph](/docs/build/streaming#stream-a-graph): Emit messages or tokens as they arrive
- [Send media](/docs/build/media#send-media): Images, audio, and documents to models
- [Use realtime audio](/docs/build/media#realtime-audio): Bidirectional audio streaming

#### Safety

Protect against prompt injection and misuse. Covers input validation, guardrails, callbacks, and authorization scopes.

- [Validate input and guard prompts](/docs/serve/security/protect-the-server#prompt-injection): Prevent injection attacks
- [Zero-trust agents](/docs/serve/security/zero-trust-agents): `ToolGuard`, tool approval and result fencing
- [Use callbacks](/docs/build/routing-and-callbacks#callbacks): Hooks before/after invoke, on error, and on completion
- [Authorization scopes](/docs/serve/security/auth#scopes): Read user identity and scopes inside tools

#### Observability and operations

Monitor agents in production. Covers logging, tracing, metrics, graceful shutdown, and ID generation.

- [Use publishers](/docs/serve/observability/events#publishers): Stream events to observability platforms
- [Send AI traces](/docs/serve/observability#traces): OTLP, Arize Phoenix, Logfire and LangSmith
- [Metrics with Prometheus and Grafana](/docs/serve/observability#metrics): Request, task and LLM metrics by push or scrape
- [Configure ID generation](/docs/serve/deploy#id-generators): Snowflake IDs for distributed systems
- [Graceful shutdown](/docs/serve/deploy#graceful-shutdown): Finish inflight requests before stopping

#### Agent Skills

Give your own agent [Agent Skills](https://agentskills.io/specification): folders with a `SKILL.md` it loads on demand.

- [Give an agent Agent Skills](/docs/build/skills): Add, validate and observe skills on an `Agent`

### Concept pages

These pages explain how the engine works rather than walk through a task.

- Foundations: [StateGraph](/docs/build/graphs) (compile() and recursion limits), [State and messages](/docs/build/graphs#state-and-messages) (message structure, content blocks, reducers), [Agents and tools](/docs/build/agents#agents-and-tools) (why Agent exists, parallel ToolNode dispatch, MCP, tool errors), [Routing, Command and callbacks](/docs/build/routing-and-callbacks), [Interrupts](/docs/build/human-approval) (pause, checkpoint, resume), [Dependency injection](/docs/build/dependency-injection) (why DI vs globals, injectable parameters) and [Streaming](/docs/build/streaming) (granularity and transports).
- Reliability: [Context management](/docs/build/context) (trimming vs summarization), [Replay-safe tools](/docs/build/replay-safe-tools) (tool ledgers prevent duplicate execution on resume) and [Errors and limits](/docs/build/errors-and-limits) (exception types, recursion limits, timeouts, retry policies).
- Tools, media and extension: [Remote tools](/docs/build/tools#remote-tools), [Media and files](/docs/build/media) (media refs, offload policies, storage backends, provider file APIs) and [Extension points](/docs/build/dependency-injection#extension-points) (BaseAgent, BaseCheckpointer, BaseStore, BaseAuth and more).
- In other sections: data and state ([Checkpointing and threads](/docs/serve/data/checkpointing), [How PgCheckpointer works](/docs/serve/data/checkpointing#hot-and-cold-state), [Long-term memory](/docs/build/memory), [Cache store](/docs/serve/data#cache-store)), observability ([Events and observability](/docs/serve/observability/events)), security and access ([Tenancy and access](/docs/serve/security/tenancy), [Security and validators](/docs/serve/security/protect-the-server)) and the API server ([Serving agents](/docs/serve#how-serving-works)).

## Next steps

- [Get started](/docs/get-started): Build your first agent, step by step.
- [Build agents](#task-guides): Task guides for everything from custom nodes to prebuilt agents to production patterns.
- [API server](/docs/serve): Serve agents over HTTP with auth, rate limiting, and observability.
- [TypeScript client](/docs/client): Call the server from your app with the typed client.
- [Reference](/docs/reference): API signatures, CLI flags, environment variables, and error codes.
