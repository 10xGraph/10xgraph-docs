---
title: "10xGraph vs LangGraph, CrewAI, AutoGen: Compared"
seoTitle: "10xGraph compared with other agent frameworks"
description: "Sourced comparisons of 10xGraph with CrewAI, AutoGen, LlamaIndex Agents and Google ADK: production layer, code, migration, and where each is the better pick."
section: "Start"
group: "Compare"
order: 200
label: Overview
updated: "2026-12-23"
faq:
  - q: "Can I run CrewAI tools inside a 10xGraph graph?"
    a: "Any Python callable can be wrapped as a tool in a ToolNode. You typically rewrite the tool definition rather than re-using CrewAI's tool classes directly."
  - q: "Does 10xGraph support hierarchical agents like CrewAI's Process.hierarchical?"
    a: "You can build the same delegate-at-runtime behavior with a router node and handoff tools (create_handoff_tool). The routing stays an explicit graph you can inspect, instead of a manager agent decision."
  - q: "How does 10xGraph handle long-term memory compared to CrewAI?"
    a: "The 10xGraph checkpointer persists full graph state per thread_id, so chat history and intermediate state are durable. For semantic recall, pair it with a vector store such as pgvector or Qdrant, which 10xGraph supports as memory stores (`PgVectorStore`, `QdrantStore`)."
  - q: "Is 10xGraph good for non-chat workflows like research pipelines?"
    a: "Yes. The graph runtime does not assume a chat surface, and you can run a compiled graph from any Python entry point, not just the API server."
  - q: "Is 10xGraph free for commercial use?"
    a: "Yes. 10xGraph, including the API server, CLI and TypeScript client, is MIT-licensed. CrewAI's open-source framework is MIT-licensed too, and its AMP platform has its own plans."
  - q: "Is AutoGen still actively developed?"
    a: "According to the AutoGen repository, AutoGen is in maintenance mode. It receives no new features and is community managed, and Microsoft recommends Microsoft Agent Framework for new projects."
  - q: "Can I get AutoGen-style agents that talk to each other in 10xGraph?"
    a: "Yes. Model the conversation as a router plus handoff tools. Each handoff is a tool call you can log and inspect, and routing can be a plain Python function or an LLM router."
  - q: "Does 10xGraph support OpenAI, Azure OpenAI, and Anthropic like AutoGen does?"
    a: "10xGraph ships providers for OpenAI, Anthropic (direct, Vertex AI, Bedrock) and Google (Gemini and Vertex AI), and works with OpenAI-compatible endpoints. See the providers section of the docs."
  - q: "How does the 10xGraph API server compare to AutoGen Studio?"
    a: "AutoGen Studio is a prototyping UI that its own README says is not meant to be a production-ready app. 10xGraph's CLI generates a REST, NDJSON streaming and WebSocket server with JWT auth and owner-only threads from a compiled graph."
  - q: "Can 10xGraph handle human-in-the-loop reviews?"
    a: "Yes. The graph supports interrupts and resumable threads. You can pause at a node, show state to a reviewer, and resume on the same thread_id."
  - q: "Can I use my LlamaIndex indexes inside a 10xGraph agent?"
    a: "Yes. Wrap your query engine in a Python function, hand it to a ToolNode, and the agent calls it like any other tool. Your indexing and retrieval stack stays the same."
  - q: "Does 10xGraph have its own retrieval or indexing?"
    a: "10xGraph does not bundle an indexing framework. Pair it with LlamaIndex, LangChain retrievers, raw vector clients such as Qdrant or pgvector, or your own retriever. It has PgVectorStore and Qdrant long-term memory stores."
  - q: "How does memory in 10xGraph compare to LlamaIndex's Context?"
    a: "LlamaIndex serializes a Context object that you save and restore yourself. 10xGraph checkpoints the full graph state per thread_id to SQLite or to Postgres with a Redis cache, so threads survive restarts without extra code."
  - q: "Does LlamaIndex have a production server for agents?"
    a: "LlamaIndex documents a workflow server that exposes workflows as REST endpoints with streaming, run locally with llamactl serve and deployed to LlamaCloud or self-hosted. 10xGraph generates a different server, with JWT auth and owner-only threads, from a compiled graph."
  - q: "Is 10xGraph free for commercial use?"
    a: "Yes. 10xGraph, including the API server, CLI and TypeScript client, is MIT-licensed. llama-index-core is MIT-licensed too."
  - q: "Does 10xGraph support Vertex AI as well as Google AI Studio?"
    a: "Yes. The 10xGraph Google provider supports both the Gemini API and Vertex AI. Switch with use_vertex_ai=True on the Agent or the GOOGLE_GENAI_USE_VERTEXAI environment variable. See the providers/google docs for the configuration."
  - q: "Can I run 10xGraph on Google Cloud Run or GKE?"
    a: "Yes. The API server is a standard Python ASGI app, and 10xGraph build generates a Dockerfile, a Docker Compose file and a Kubernetes manifest. Package it and deploy it on Cloud Run, GKE or any Kubernetes cluster."
  - q: "Does 10xGraph have anything like ADK's SequentialAgent, ParallelAgent and LoopAgent?"
    a: "These patterns are graph primitives in 10xGraph. Sequential is a chain of edges, parallel is a fan-out and fan-in, and a loop is a self-edge capped by recursion_limit."
  - q: "Is ADK limited to Gemini?"
    a: "No. ADK documents LiteLLM integration for models from other providers such as OpenAI and Anthropic, alongside first-party Gemini support. 10xGraph also supports several providers behind one model string."
  - q: "Is 10xGraph free for commercial use?"
    a: "Yes. 10xGraph, including the API server, CLI and TypeScript client, is MIT-licensed. ADK is Apache-2.0 licensed per its PyPI metadata."
---

This page compares **10xGraph** with other Python agent frameworks, written by the 10xGraph team. Every claim about a competitor links to its official documentation or package metadata, and each section lists its sources with the date they were checked (2026-10-06). Each section also says where the other framework is the better choice, and where 10xGraph is weaker. Use it when you are choosing a framework or planning a migration.

## On this page

- [What the comparisons focus on](#what-the-comparisons-focus-on)
- [**10xGraph vs LangGraph**](/docs/compare/10xgraph-vs-langgraph) (separate page). Graph runtimes compared on the production layer
- [**10xGraph vs CrewAI**](#crewai). Role-based crews vs typed graphs
- [**10xGraph vs AutoGen**](#autogen). AutoGen (now in maintenance mode) vs 10xGraph
- [**10xGraph vs LlamaIndex Agents**](#llamaindex-agents). Retrieval-first agents vs a runtime-first server
- [**10xGraph vs Google ADK**](#google-adk). Google's Agent Development Kit vs 10xGraph
- [Where to start](#where-to-start)

## What the comparisons focus on

Most agent frameworks give you a graph or a crew. The comparisons start with what happens after that, because it is where the frameworks differ most. 10xGraph generates, in the open-source install under the MIT license:

- **A production server.** REST, NDJSON streaming, WebSocket and realtime-audio endpoints from the compiled graph, with JWT or custom auth, role scopes and owner-only threads
- **Rate limits and deploy files.** Memory or Redis rate limiting, and `10xgraph build --docker-compose` or `10xgraph build --k8s` for Docker Compose and Kubernetes manifests
- **Correct behavior under failure.** Replay-safe tool calls, versioned (compare-and-swap) state writes, and node and tool timeouts
- **A typed TypeScript client.** `10xgraph-client` for invoking and streaming from any frontend

Table stakes such as graph orchestration, multi-provider models, MCP, streaming and checkpointing are listed at the bottom of each table, because the frameworks here have them too.

<a id="crewai"></a>

## 10xGraph vs CrewAI

> **Tip:** **10xGraph vs CrewAI.** CrewAI models work as role-based crews. 10xGraph models it as a typed graph and generates the secured production server around it.

This comparison is written by the 10xGraph team, so read it with that in mind. Claims about CrewAI link to CrewAI's documentation or package metadata, checked on 2026-10-06.

**CrewAI** is an MIT-licensed Python framework built around agents with roles and goals, tasks, and crews that run them under a process ([PyPI](https://pypi.org/project/crewai/)). It also has Flows for event-driven orchestration ([Flows docs](https://docs.crewai.com/en/concepts/flows)). **10xGraph** models a workflow as a typed state graph and ships the server layer (endpoints, auth, thread ownership, rate limits, deploy files) in the open-source install.

### Production layer compared

The first rows are where the two differ most. Orchestration basics are at the bottom.

| | 10xGraph | CrewAI |
|---|---|---|
| Production server (REST, NDJSON streaming, WebSocket) in the open-source install | Yes. The `10xgraph-api` server generates REST, NDJSON streaming, WebSocket and realtime-audio endpoints from the compiled graph | Not documented for the open-source package. CrewAI AMP exposes deployed crews through REST endpoints ([AMP docs](https://docs-platform.crewai.com/platform/en/introduction)). AMP has a free Basic plan limited to 50 workflow executions per month, and a custom-priced Enterprise plan ([pricing](https://www.crewai.com/pricing)) |
| Auth (JWT or custom) | JWT (`"auth": "jwt"`) or a custom `BaseAuth` subclass | SSO and role-based access control are listed as Enterprise features ([pricing](https://www.crewai.com/pricing)). Not documented for the open-source package |
| Authorization | Role permissions (such as `graph:invoke`, `threads:read`) with reach, or a custom `BaseAuth.authorize` | Role-based access control is listed as an Enterprise feature ([pricing](https://www.crewai.com/pricing)) |
| Thread ownership isolation | Built in: with auth on, every storage query is scoped to the caller, so another user's thread answers 404 | Not documented |
| Security and isolation defaults when served | The server refuses to start if any non-public route lacks a permission guard. With auth on or `MODE=production`, threads are owner-only. In production it refuses wildcard `ORIGINS`, and replaces 5xx error messages with a generic text. `auth: null` still starts an open server ([limits](/docs/serve/security#security-model)) | See their docs |
| Rate limiting | Memory or Redis sliding-window limits on the API, set in `10xgraph.json` | `max_rpm` on an agent limits requests per minute to avoid LLM rate limits ([agents docs](https://docs.crewai.com/en/concepts/agents)). That is outbound, not an API rate limit |
| Replay-safe tool calls after a crash | Tool ledger in the checkpointer: a tool that already ran is not executed again on resume. Needs a checkpointer | Flows can persist state with `@persist`. The Flows docs do not address tool call replay ([Flows docs](https://docs.crewai.com/en/concepts/flows)) |
| Versioned (compare-and-swap) state writes | Optimistic version check on durable writes in `PgCheckpointer` | Not documented |
| Node and tool timeouts | `node_timeout` and `tool_timeout`, off until you set them | `max_execution_time` on an agent, optional with no default ([agents docs](https://docs.crewai.com/en/concepts/agents)) |
| Docker Compose and Kubernetes manifests | `10xgraph build --docker-compose` or `--k8s` writes `Dockerfile`, `docker-compose.yml`, or `k8s.yaml` | Not documented for the open-source package. AMP lists cloud, dedicated VPC and self-hosted options ([pricing](https://www.crewai.com/pricing)) |
| License | MIT, including API/CLI and client | MIT ([PyPI](https://pypi.org/project/crewai/)). AMP plans are commercial ([pricing](https://www.crewai.com/pricing)) |
| TypeScript client | Typed `10xgraph-client` | Not documented |
| Orchestration model | Typed `StateGraph` with nodes, conditional edges | Crews run tasks under a sequential or hierarchical process. In hierarchical mode a manager agent delegates ([processes docs](https://docs.crewai.com/en/concepts/processes)) |
| State persistence | `InMemoryCheckpointer`, `PgCheckpointer` (Postgres plus Redis), SQLite, keyed by `thread_id` | Flows `@persist` with SQLite as the default backend and custom backends supported ([Flows docs](https://docs.crewai.com/en/concepts/flows)) |
| Python version | 3.12 or newer | 3.10 to 3.13 ([PyPI](https://pypi.org/project/crewai/)) |

### Why teams move from CrewAI to 10xGraph

1. **The server layer is part of the install.** With CrewAI, serving a crew over HTTP with managed auth goes through AMP. With 10xGraph, the `10xgraph-api` server generates the endpoints and the auth, ownership and rate-limit settings live in `10xgraph.json`.
2. **Control flow is explicit.** Nodes and edges show where a run goes next. In CrewAI's hierarchical process, a manager agent decides at runtime ([processes docs](https://docs.crewai.com/en/concepts/processes)), which suits prototypes and is harder to audit.
3. **Side effects survive crashes.** If a worker dies after a tool returns, 10xGraph reads its tool ledger on resume and skips tools that already ran. See [replay-safe tools](/docs/build/replay-safe-tools).
4. **State is typed and inspectable.** `AgentState` carries a list of typed `Message` objects you can log and migrate.

### A two-agent flow in 10xGraph

A triage agent classifies a support ticket, then a resolver drafts the reply. The order is fixed by edges:

```python title="graph/support.py"
from tenxgraph.core.graph import Agent, StateGraph
from tenxgraph.core.state import AgentState
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils import END

triage = Agent(
    model="google/gemini-2.5-flash",
    system_prompt=[{
        "role": "system",
        "content": "Classify the ticket as billing, shipping or other. Reply with the label and one sentence of reasoning.",
    }],
)

resolver = Agent(
    model="google/gemini-2.5-flash",
    system_prompt=[{
        "role": "system",
        "content": "Use the classification in context to draft a short, polite reply to the customer.",
    }],
)

graph = StateGraph(AgentState)
graph.add_node("TRIAGE", triage)
graph.add_node("RESOLVE", resolver)
graph.set_entry_point("TRIAGE")
graph.add_edge("TRIAGE", "RESOLVE")
graph.add_edge("RESOLVE", END)

app = graph.compile(checkpointer=InMemoryCheckpointer())
```

To add tools such as `lookup_order(order_id: str)` and `refund_order(order_id: str, amount: float)`, give the agent a `ToolNode`. See [add a tool](/docs/get-started/tutorial/build-a-graph). For the CrewAI equivalent, see CrewAI's [Agents](https://docs.crewai.com/en/concepts/agents) and [Processes](https://docs.crewai.com/en/concepts/processes) docs.

### Hierarchical and delegated patterns

CrewAI's hierarchical process uses a manager agent that plans, delegates and reviews ([processes docs](https://docs.crewai.com/en/concepts/processes)). In 10xGraph, delegation is a router node plus handoff tools:

```python
from tenxgraph.core.graph import Agent, ToolNode
from tenxgraph.prebuilt.tools import create_handoff_tool

router_tools = ToolNode([
    create_handoff_tool("billing", "Send the ticket to the billing specialist"),
    create_handoff_tool("shipping", "Send the ticket to the shipping specialist"),
])

router = Agent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[{"role": "system", "content": "Route the ticket to the right specialist."}],
    tool_node="ROUTER_TOOLS",
)
```

Add `ROUTER`, `BILLING` and `SHIPPING` nodes to a `StateGraph` and let the router hand off control. The full pattern is in [the handoff how-to](/docs/build/multi-agent). When routing is deterministic, use a plain Python function as the router and skip the extra model call.

### Serving as an API

```bash
pip install 10xgraph 10xgraph-api
10xgraph init --yes --mode full --auth jwt --storage postgres
10xgraph dev --host 0.0.0.0 --port 8000 --no-open
10xgraph build --docker-compose  # or --k8s separately
```

`10xgraph.json` points at your compiled graph:

```json
{"agent": "graph.support:app", "auth": "jwt"}
```

You get `POST /v1/graph/invoke`, `POST /v1/graph/stream` (NDJSON), a WebSocket endpoint and thread state endpoints, with JWT checks and owner-only threads in front of them.

### Migrating from CrewAI to 10xGraph

1. Each CrewAI `Agent(role=..., goal=..., backstory=...)` becomes a 10xGraph `Agent(model=..., system_prompt=[{"role": "system", "content": "<role, goal, backstory>"}])`.
2. Each `Task` becomes either a `Message` pushed into the graph state or a node that prepares the prompt for the next agent.
3. `Process.sequential` becomes a chain of `add_edge` calls. `Process.hierarchical` becomes a router node with handoff tools.
4. `crew.kickoff(inputs=...)` becomes `app.invoke({"messages": [...]}, config={"thread_id": "..."})`.
5. CrewAI memory maps onto a checkpointer, plus a vector retrieval tool if you need semantic recall.

### Where CrewAI is the better choice

- **Role-based prototypes.** If you want a researcher, writer and editor defined in a few declarative objects, CrewAI's model matches that directly.
- **You want a managed platform.** AMP offers a visual studio, tracing and hosted deployment, with a free Basic plan for small usage ([pricing](https://www.crewai.com/pricing)).
- **You prefer roles and tasks to nodes and edges.** That is a legitimate preference about how to think about the problem.
- **You need Python 3.10 or 3.11.** 10xGraph requires 3.12 or newer.
- **Community size.** CrewAI has a larger user base and more examples.

### Weak spots of 10xGraph

- Smaller community and fewer integrations.
- Renamed from Agentflow, so the 10xGraph name has limited search history.
- No visual studio. The playground is a test chat, not a no-code builder.
- Code-first only, and Python 3.12 or newer.

### Sources

Verified on 2026-10-06.

- [crewai on PyPI](https://pypi.org/project/crewai/)
- [CrewAI pricing](https://www.crewai.com/pricing)
- [CrewAI AMP introduction](https://docs-platform.crewai.com/platform/en/introduction)
- [CrewAI Flows (persistence)](https://docs.crewai.com/en/concepts/flows)
- [CrewAI Agents (max_rpm, max_execution_time)](https://docs.crewai.com/en/concepts/agents)
- [CrewAI Processes](https://docs.crewai.com/en/concepts/processes)

### Next steps

- [Get started with 10xGraph](/docs/get-started): Install, build an agent, expose an API, connect from TypeScript.
- [Multi-agent handoff patterns](/docs/build/multi-agent): Map CrewAI hierarchical flows to routers and handoff tools.
- [Persistence and threads](/docs/serve/data/checkpointing): How state survives across calls.

<a id="autogen"></a>

## 10xGraph vs AutoGen

> **Warning:** **AutoGen is in maintenance mode.** The AutoGen repository says AutoGen "will not receive new features or enhancements and is community managed going forward", and recommends Microsoft Agent Framework for new users ([microsoft/autogen](https://github.com/microsoft/autogen)). Checked 2026-10-06.

This comparison is written by the 10xGraph team, so read it with that in mind. Claims about AutoGen link to its repository, docs or package metadata, checked on 2026-10-06.

**AutoGen** is a Microsoft framework for conversational multi-agent systems, dual-licensed under MIT and CC-BY-4.0 per its [repository](https://github.com/microsoft/autogen). Its AgentChat layer offers teams such as `RoundRobinGroupChat`, `SelectorGroupChat`, `Swarm` and `GraphFlow` ([teams docs](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/teams.html)). **10xGraph** models work as a typed state graph and ships the production server layer in the open-source install.

Microsoft describes [Microsoft Agent Framework](https://github.com/microsoft/agent-framework) as the successor to AutoGen: MIT-licensed, for Python and .NET, with checkpointing and several hosting options. If you are choosing between a maintained Microsoft framework and 10xGraph, compare against that project too.

### Production layer compared

The first rows are where the two differ most. Orchestration basics are at the bottom.

| | 10xGraph | AutoGen |
|---|---|---|
| Production server (REST, NDJSON streaming, WebSocket) in the open-source install | Yes. The `10xgraph-api` server generates REST, NDJSON streaming, WebSocket and realtime-audio endpoints from the compiled graph | No production server documented. AutoGen Studio is a prototyping UI that its README says is "not meant to be a production-ready app" ([README](https://github.com/microsoft/autogen/tree/main/python/packages/autogen-studio)) |
| Auth (JWT or custom) | JWT (`"auth": "jwt"`) or a custom `BaseAuth` subclass | Not documented for the framework. The Studio README tells developers to implement authentication and security themselves ([README](https://github.com/microsoft/autogen/tree/main/python/packages/autogen-studio)) |
| Authorization | Role permissions (such as `graph:invoke`, `threads:read`) with reach, or a custom `BaseAuth.authorize` | Not documented |
| Thread ownership isolation | Built in: with auth on, every storage query is scoped to the caller, so another user's thread answers 404 | Not documented |
| Security and isolation defaults when served | The server refuses to start if any non-public route lacks a permission guard. With auth on or `MODE=production`, threads are owner-only. In production it refuses wildcard `ORIGINS`, and replaces 5xx error messages with a generic text. `auth: null` still starts an open server ([limits](/docs/serve/security#security-model)) | See their docs |
| Rate limiting | Memory or Redis sliding-window limits on the API, set in `10xgraph.json` | Not documented |
| Replay-safe tool calls after a crash | Tool ledger in the checkpointer: a tool that already ran is not executed again on resume. Needs a checkpointer | Not documented. State is saved and loaded with `save_state()` and `load_state()` ([state docs](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/state.html)) |
| Versioned (compare-and-swap) state writes | Optimistic version check on durable writes in `PgCheckpointer` | Not documented. AutoGen returns state as a serializable dictionary and leaves storage to you ([state docs](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/state.html)) |
| Node and tool timeouts | `node_timeout` and `tool_timeout`, off until you set them | `TimeoutTermination` stops a team after a duration in seconds ([termination docs](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/termination.html)) |
| Docker Compose and Kubernetes manifests | `10xgraph build --docker-compose` or `--k8s` writes `Dockerfile`, `docker-compose.yml`, or `k8s.yaml` | Not documented |
| License | MIT, including API/CLI and client | MIT and CC-BY-4.0 dual license per the repository ([repository](https://github.com/microsoft/autogen)). `autogen-agentchat` on PyPI lists MIT ([PyPI](https://pypi.org/project/autogen-agentchat/)) |
| TypeScript client | Typed `10xgraph-client` | Not documented |
| Project status | 1.0, actively developed | Maintenance mode, community managed ([repository](https://github.com/microsoft/autogen)) |
| Orchestration | Typed `StateGraph` with conditional edges | Group chat teams, including `SelectorGroupChat` where a model picks the next speaker, and `GraphFlow` for structured workflows ([teams docs](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/teams.html)) |
| State persistence | `InMemoryCheckpointer`, `PgCheckpointer` (Postgres plus Redis), SQLite, keyed by `thread_id` | `save_state()` and `load_state()` on agents and teams, with no built-in database persistence ([state docs](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/state.html)) |
| Python version | 3.12 or newer | 3.10 or newer ([PyPI](https://pypi.org/project/autogen-agentchat/)) |

### Why teams choose 10xGraph over AutoGen for production

1. **The server layer is included.** AutoGen's own README points developers to build their own application with authentication and security. 10xGraph generates the endpoints and the auth, ownership and rate-limit settings.
2. **Side effects survive crashes.** 10xGraph's tool ledger skips tools that already ran when a run resumes. See [replay-safe tools](/docs/build/replay-safe-tools).
3. **One state, one history.** Every node reads the same `AgentState`, and the checkpointer stores it per thread.
4. **Active development.** 10xGraph is at 1.0 and under active development, while AutoGen is in maintenance mode.

### A planner and coder loop in 10xGraph

A two-agent flow with an order of execution fixed by edges:

Install with `pip install "10xgraph[google-genai]"` and set `GEMINI_API_KEY` or `GOOGLE_API_KEY`.

```python title="graph/plan_code.py"
from tenxgraph.core.graph import Agent, StateGraph
from tenxgraph.core.state import AgentState
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils import END

planner = Agent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[{"role": "system", "content": "Break the task into 3 numbered steps."}],
)

coder = Agent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[{"role": "system", "content": "Use the plan in context to write Python code that implements it."}],
)

graph = StateGraph(AgentState)
graph.add_node("PLAN", planner)
graph.add_node("CODE", coder)
graph.set_entry_point("PLAN")
graph.add_edge("PLAN", "CODE")
graph.add_edge("CODE", END)

app = graph.compile(checkpointer=InMemoryCheckpointer())
```

To turn this into a loop (plan, code, review, re-plan if the reviewer says no), add a conditional edge from a `REVIEW` node back to `PLAN`. For the AutoGen version of a team with termination conditions, see AutoGen's [teams](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/teams.html) and [termination](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/termination.html) docs.

### When you want agents that converse

AutoGen's selector team lets a model pick the next speaker ([teams docs](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/teams.html)). In 10xGraph, the same idea is a router plus handoff tools:

```python title="graph/handoff_fragment.py"
from tenxgraph.core.graph import Agent, StateGraph, ToolNode
from tenxgraph.core.state import AgentState
from tenxgraph.prebuilt.tools import create_handoff_tool

# The handoff tool transfers control to the node named "critic"
author_tools = ToolNode([create_handoff_tool("critic", "Send the draft to the critic")])

author = Agent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[{"role": "system", "content": "Draft and revise the customer reply."}],
    tool_node="AUTHOR_TOOLS",
)

graph = StateGraph(AgentState)
graph.add_node("AUTHOR", author)
graph.add_node("AUTHOR_TOOLS", author_tools)
# Add the "critic" node and the edges as shown in the handoff guide
```

Each handoff is a tool call you can log and cap with `recursion_limit`. See [the handoff how-to](/docs/build/multi-agent) for the full graph.

### Persistence and resumable threads

Install the Postgres checkpointer extra (`pip install "10xgraph[pg_checkpoint,google-genai]"`) and reuse the `graph` from the planner example. Calling again with the same `thread_id` continues the stored thread.

```python title="graph/resume_thread.py"
import asyncio

from tenxgraph.core.state import Message
from tenxgraph.storage.checkpointer import PgCheckpointer

async def main() -> None:
    checkpointer = PgCheckpointer(
        postgres_dsn="postgresql://user:password@localhost:5432/agents",
        redis_url="redis://localhost:6379/0",
    )
    await checkpointer.asetup()  # creates the schema

    app = graph.compile(checkpointer=checkpointer)
    await app.ainvoke(
        {"messages": [Message.text_message("Continue from the last revision.")]},
        config={"thread_id": "session-42"},
    )

asyncio.run(main())
```

### Serving as an API

```bash
pip install 10xgraph 10xgraph-api
10xgraph init --yes --mode full --auth jwt --storage postgres
10xgraph dev --host 0.0.0.0 --port 8000 --no-open
10xgraph build --docker-compose  # or --k8s separately
```

Endpoints include:

- `POST /v1/graph/invoke`: run the graph and return final messages
- `POST /v1/graph/stream`: newline-delimited JSON (NDJSON) for streaming
- `GET /v1/threads/{thread_id}`: fetch persisted state

### TypeScript client

```typescript
import { TenxGraphClient, Message, StreamEventType, bearerAuth } from "10xgraph-client";

const client = new TenxGraphClient({
  baseUrl: "http://127.0.0.1:8000",
  auth: bearerAuth(token),
});

for await (const chunk of client.stream(
  [Message.text_message("Plan and write a script that exports yesterday's refunds.")],
  { config: { thread_id: "ts-stream-1" } },
)) {
  if (chunk.event === StreamEventType.MESSAGE && chunk.message) {
    process.stdout.write(chunk.message.text());
  }
}
```

### Migrating from AutoGen

1. Each `AssistantAgent` becomes a `tenxgraph.core.graph.Agent` with the same `system_message` content as its `system_prompt`.
2. `RoundRobinGroupChat` becomes a chain of `add_edge` calls.
3. `SelectorGroupChat` becomes a router node, either a plain Python function or an LLM router.
4. `TextMentionTermination` and similar conditions become a conditional edge that returns `END` when a flag is set, or a `recursion_limit` in the invoke config.
5. AutoGen tools become `ToolNode([fn, fn, ...])` with regular Python functions.
6. Per-agent message lists become the shared `AgentState.messages`.

### Where AutoGen is the better choice

- **Research on multi-agent conversation.** AutoGen's team types, including selector and Magentic-One teams, are built for exploring agent dialogue ([teams docs](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/teams.html)).
- **Existing AutoGen code you do not need to change.** If it works and you do not need new features, staying put costs nothing.
- **A Microsoft stack.** If you are on .NET or Azure, look at Microsoft Agent Framework, which supports Python and .NET ([repository](https://github.com/microsoft/agent-framework)).
- **Python 3.10 or 3.11.** 10xGraph requires 3.12 or newer.

### Weak spots of 10xGraph

- Smaller community and fewer integrations than the Microsoft ecosystem.
- Renamed from Agentflow, so the 10xGraph name has limited search history.
- No Studio-style visual builder. The playground is a test chat.
- Code-first only, and Python 3.12 or newer.

### Sources

Verified on 2026-10-06.

- [microsoft/autogen repository](https://github.com/microsoft/autogen) (maintenance mode, licenses)
- [AutoGen Studio README](https://github.com/microsoft/autogen/tree/main/python/packages/autogen-studio)
- [autogen-agentchat on PyPI](https://pypi.org/project/autogen-agentchat/)
- [AgentChat teams](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/teams.html)
- [AgentChat state](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/state.html)
- [AgentChat termination conditions](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/termination.html)
- [microsoft/agent-framework repository](https://github.com/microsoft/agent-framework)

### Next steps

- [Get started with 10xGraph](/docs/get-started): Install, build, expose, and connect a typed client.
- [Handoff between agents](/docs/build/multi-agent): Explicit, debuggable agent-to-agent control flow.
- [Streaming and async patterns](/docs/build/streaming): How async streams work end-to-end.

<a id="llamaindex-agents"></a>

## 10xGraph vs LlamaIndex Agents

> **Tip:** **10xGraph vs LlamaIndex Agents.** LlamaIndex is built around retrieval over your data. 10xGraph is the runtime and server around an agent. Many teams use both.

This comparison is written by the 10xGraph team, so read it with that in mind. Claims about LlamaIndex link to its documentation or package metadata, checked on 2026-10-06.

**LlamaIndex** started as a framework for connecting LLMs to your data and is MIT-licensed ([PyPI](https://pypi.org/project/llama-index-core/)). Its agent layer includes `FunctionAgent` and `AgentWorkflow` ([agents docs](https://developers.llamaindex.ai/python/framework/understanding/agent/)), and its LlamaAgents toolkit adds a workflow server, a `llamactl` CLI and LlamaCloud document services ([overview](https://developers.llamaindex.ai/python/llamaagents/overview/)). **10xGraph** is a graph runtime that also generates a secured production server, with retrieval handled by whatever you plug in as a tool.

### Production layer compared

The first rows are where the two differ most. Orchestration and retrieval basics are at the bottom.

| | 10xGraph | LlamaIndex |
|---|---|---|
| Production server (REST, NDJSON streaming, WebSocket) in the open-source install | Yes. The `10xgraph-api` server generates REST, NDJSON streaming, WebSocket and realtime-audio endpoints from the compiled graph | The workflow server wraps workflows as REST endpoints with event streaming. `llamactl serve` runs it locally, and LlamaCloud or self-hosted infrastructure are the documented deployment options ([workflow server docs](https://developers.llamaindex.ai/python/llamaagents/llamactl/workflow-api/), [overview](https://developers.llamaindex.ai/python/llamaagents/overview/)) |
| Auth (JWT or custom) | JWT (`"auth": "jwt"`) or a custom `BaseAuth` subclass | Local development runs unprotected. Cloud deployments use a LlamaCloud API token ([workflow server docs](https://developers.llamaindex.ai/python/llamaagents/llamactl/workflow-api/)) |
| Authorization | Role permissions (such as `graph:invoke`, `threads:read`) with reach, or a custom `BaseAuth.authorize` | Not documented |
| Thread ownership isolation | Built in: with auth on, every storage query is scoped to the caller, so another user's thread answers 404 | Not documented |
| Security and isolation defaults when served | The server refuses to start if any non-public route lacks a permission guard. With auth on or `MODE=production`, threads are owner-only. In production it refuses wildcard `ORIGINS`, and replaces 5xx error messages with a generic text. `auth: null` still starts an open server ([limits](/docs/serve/security#security-model)) | See their docs |
| Rate limiting | Memory or Redis sliding-window limits on the API, set in `10xgraph.json` | Not documented |
| Replay-safe tool calls after a crash | Tool ledger in the checkpointer: a tool that already ran is not executed again on resume. Needs a checkpointer | Not documented. The docs mention durable workflows without detail ([workflow server docs](https://developers.llamaindex.ai/python/llamaagents/llamactl/workflow-api/)) |
| Versioned (compare-and-swap) state writes | Optimistic version check on durable writes in `PgCheckpointer` | Not documented |
| Node and tool timeouts | `node_timeout` and `tool_timeout`, off until you set them | Not documented |
| Docker Compose and Kubernetes manifests | `10xgraph build --docker-compose` or `--k8s` writes `Dockerfile`, `docker-compose.yml`, or `k8s.yaml` | Not documented |
| License | MIT, including API/CLI and client | `llama-index-core` is MIT ([PyPI](https://pypi.org/project/llama-index-core/)). LlamaParse is credit-priced with Free, Starter, Pro and Enterprise tiers ([pricing](https://www.llamaindex.ai/pricing)) |
| TypeScript | Typed `10xgraph-client` for the 10xGraph API | LlamaIndex.TS, a separate MIT-licensed TypeScript framework ([repository](https://github.com/run-llama/LlamaIndexTS)), and React UI hooks in LlamaAgents ([overview](https://developers.llamaindex.ai/python/llamaagents/overview/)) |
| Retrieval and indexing | Bring your own, exposed as a tool | The core of the framework: indexes, query engines, parsing ([PyPI](https://pypi.org/project/llama-index-core/)) |
| Orchestration | Typed `StateGraph` with conditional edges | `FunctionAgent`, `AgentWorkflow`, and event-driven Workflows ([agents docs](https://developers.llamaindex.ai/python/framework/understanding/agent/)) |
| State persistence | `InMemoryCheckpointer`, `PgCheckpointer` (Postgres plus Redis), SQLite, keyed by `thread_id` | A serializable `Context` that you save and restore, for example with `to_dict` and `from_dict` ([state docs](https://developers.llamaindex.ai/python/framework/understanding/agent/state/)) |
| Python version | 3.12 or newer | 3.10 or newer ([PyPI](https://pypi.org/project/llama-index-core/)) |

### Why teams pair LlamaIndex with 10xGraph, or switch

1. **Retrieval is one tool, not the whole app.** Agent products also call APIs, issue refunds and route between specialists. 10xGraph models the whole flow as a graph, and retrieval is one tool.
2. **Auth and isolation are generated.** The workflow server docs describe an API token for LlamaCloud deployments and an unprotected local server. 10xGraph's Full setup adds JWT auth, owner-only threads and a Redis rate limit.
3. **Side effects survive crashes.** 10xGraph's tool ledger skips tools that already ran when a run resumes. See [replay-safe tools](/docs/build/replay-safe-tools).
4. **Threads persist without extra code.** The checkpointer stores state per `thread_id`, so you do not serialize a context yourself.

### Using 10xGraph with LlamaIndex

Keep your LlamaIndex index and expose it as a tool. LlamaIndex persists and reloads an index with `StorageContext` and `load_index_from_storage` ([storing docs](https://developers.llamaindex.ai/python/framework/module_guides/storing/save_load/)):

```python title="graph/tools.py"
from llama_index.core import StorageContext, load_index_from_storage

storage = StorageContext.from_defaults(persist_dir="./index_store")
index = load_index_from_storage(storage)
query_engine = index.as_query_engine()

def search_policies(query: str) -> str:
    """Search the returns and refund policy documents."""
    return str(query_engine.query(query))
```

Then give it to a 10xGraph agent next to the tools that act on orders:

```python title="graph/agent.py"
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer

from graph.tools import search_policies

def lookup_order(order_id: str) -> dict:
    """Return status and total for an order."""
    return {"order_id": order_id, "status": "delivered", "total": 59.0}

def refund_order(order_id: str, amount: float) -> str:
    """Refund part or all of an order."""
    return f"Refunded {amount} on {order_id}"

agent = ReactAgent(
    model="google/gemini-2.5-flash",
    provider="google",
    system_prompt=[{
        "role": "system",
        "content": "Answer from search_policies and cite the source. Confirm the order before refunding.",
    }],
    tools=[search_policies, lookup_order, refund_order],
)

app = agent.compile(checkpointer=InMemoryCheckpointer())
```

Your indexing pipeline does not change. For the LlamaIndex agent version, see LlamaIndex's [agent docs](https://developers.llamaindex.ai/python/framework/understanding/agent/).

### Persistence and threads

```python
from tenxgraph.core.state import Message
from tenxgraph.storage.checkpointer import PgCheckpointer

checkpointer = PgCheckpointer(
    postgres_dsn="postgresql://user:password@localhost:5432/agents",
    redis_url="redis://localhost:6379/0",
)
checkpointer.setup()

app = agent.compile(checkpointer=checkpointer)

app.invoke(
    {"messages": [Message.text_message("What did you tell me earlier about the refund window?")]},
    config={"thread_id": "user-42"},
)
```

### Serving as an API

```bash
pip install "10xgraph[google-genai,pg_checkpoint]" 10xgraph-api llama-index
10xgraph init --yes --mode full --auth jwt --storage postgres
10xgraph dev --host 0.0.0.0 --port 8000 --no-open
10xgraph build --docker-compose  # or --k8s separately
```

You get REST and NDJSON streaming endpoints for invoke, stream and thread state, plus a WebSocket endpoint, with JWT checks and owner-only threads in front of them.

### Calling from TypeScript

```typescript
import { TenxGraphClient, Message, bearerAuth } from "10xgraph-client";

const client = new TenxGraphClient({
  baseUrl: "http://127.0.0.1:8000",
  auth: bearerAuth(token),
});

const result = await client.invoke(
  [Message.text_message("What is the refund window for opened items?")],
  { config: { thread_id: "ts-rag-1" } },
);
console.log(result.messages.at(-1)?.text());
```

### Migrating from LlamaIndex Agents

1. Keep your LlamaIndex indexes and retrievers. Wrap them as Python functions.
2. Replace `FunctionAgent` or `AgentWorkflow` with a 10xGraph `ReactAgent`, or an `Agent` plus a `ToolNode` and conditional edges.
3. Replace Workflow events with explicit graph nodes and `add_conditional_edges`.
4. Replace saved `Context` objects with a checkpointer and `thread_id`.
5. Replace your server with `10xgraph-api`.

### Where LlamaIndex is the better choice

- **Retrieval is the product.** For document chat or corpus search, LlamaIndex's indexing, parsing and query engines are the core of the framework, and 10xGraph has none of them.
- **A single retrieval agent.** A `FunctionAgent` over a query engine is a short path to a working assistant. 10xGraph pays off once you add side-effect tools, persistent threads or a separate frontend.
- **Managed document services.** LlamaCloud offers Parse, Extract and Classify as hosted services ([overview](https://developers.llamaindex.ai/python/llamaagents/overview/)). 10xGraph does not replace them.
- **A TypeScript-first stack.** LlamaIndex.TS is a full TypeScript framework, where 10xGraph's TypeScript package is a client.
- **Python 3.10 or 3.11.** 10xGraph requires 3.12 or newer.

### Weak spots of 10xGraph

- Smaller community and fewer integrations.
- Renamed from Agentflow, so the 10xGraph name has limited search history.
- No built-in retrieval stack and no visual tooling. The playground is a test chat.
- Code-first only, and Python 3.12 or newer.

### Sources

Verified on 2026-10-06.

- [llama-index-core on PyPI](https://pypi.org/project/llama-index-core/)
- [LlamaAgents overview](https://developers.llamaindex.ai/python/llamaagents/overview/)
- [Workflow server](https://developers.llamaindex.ai/python/llamaagents/llamactl/workflow-api/)
- [Building agents](https://developers.llamaindex.ai/python/framework/understanding/agent/)
- [Agent state](https://developers.llamaindex.ai/python/framework/understanding/agent/state/)
- [Persisting and loading indexes](https://developers.llamaindex.ai/python/framework/module_guides/storing/save_load/)
- [LlamaIndex pricing](https://www.llamaindex.ai/pricing)
- [LlamaIndex.TS repository](https://github.com/run-llama/LlamaIndexTS)

### Next steps

- [Get started with 10xGraph](/docs/get-started): Install, build an agent, expose an API, connect from TypeScript.
- [Add a tool](/docs/get-started/tutorial/build-a-graph): Wrap any retriever as a tool the agent can call.
- [Memory and store](/docs/build/memory): Persistence patterns for agent state.
- [RAG agent reference architecture](/docs/build/prebuilt/rag-agent#example): Production-shaped agentic RAG with hybrid search and citations.

<a id="google-adk"></a>

## 10xGraph vs Google ADK

> **Tip:** **10xGraph vs Google ADK.** ADK is Google's agent framework with a path to Google Cloud. 10xGraph generates a secured server, with auth and owner-only threads, that runs on any infrastructure.

This comparison is written by the 10xGraph team, so read it with that in mind. Claims about ADK link to its documentation or package metadata, checked on 2026-10-06.

**Google Agent Development Kit (ADK)** is an Apache-2.0 licensed, code-first framework for building, evaluating and deploying agents ([PyPI](https://pypi.org/project/google-adk/)). It has Python, TypeScript, Java and Go variants, an `adk api_server` command and several deployment paths ([API server docs](https://adk.dev/runtime/api-server/), [deployment docs](https://adk.dev/deploy/)). **10xGraph** is a graph runtime that also generates a secured production server, in the open-source install, under the MIT license.

### Production layer compared

The first rows are where the two differ most. Orchestration basics are at the bottom.

| | 10xGraph | Google ADK |
|---|---|---|
| Production server (REST, NDJSON streaming, WebSocket) in the open-source install | Yes. The `10xgraph-api` server generates REST, NDJSON streaming, WebSocket and realtime-audio endpoints from the compiled graph | Yes, REST and SSE. `adk api_server` exposes session endpoints and `/run` and `/run_sse` ([API server docs](https://adk.dev/runtime/api-server/)) |
| Auth (JWT or custom) | JWT (`"auth": "jwt"`) or a custom `BaseAuth` subclass | Not documented on the API server page ([API server docs](https://adk.dev/runtime/api-server/)) |
| Authorization | Role permissions (such as `graph:invoke`, `threads:read`) with reach, or a custom `BaseAuth.authorize` | Not documented |
| Thread ownership isolation | Built in: with auth on, every storage query is scoped to the caller, so another user's thread answers 404 | Not documented |
| Security and isolation defaults when served | The server refuses to start if any non-public route lacks a permission guard. With auth on or `MODE=production`, threads are owner-only. In production it refuses wildcard `ORIGINS`, and replaces 5xx error messages with a generic text. `auth: null` still starts an open server ([limits](/docs/serve/security#security-model)) | See their docs |
| Rate limiting | Memory or Redis sliding-window limits on the API, set in `10xgraph.json` | Not documented |
| Replay-safe tool calls after a crash | Tool ledger in the checkpointer: a tool that already ran is not executed again on resume. Needs a checkpointer | Not documented |
| Versioned (compare-and-swap) state writes | Optimistic version check on durable writes in `PgCheckpointer` | `DatabaseSessionService` uses in-process locking, and row-level locking on PostgreSQL and MySQL, to prevent races ([sessions docs](https://adk.dev/sessions/session/)) |
| Node and tool timeouts | `node_timeout` and `tool_timeout`, off until you set them | Not documented |
| Docker Compose and Kubernetes manifests | `10xgraph build --docker-compose` or `--k8s` writes `Dockerfile`, `docker-compose.yml`, or `k8s.yaml` | Documented deployment targets are Agent Runtime, Cloud Run, GKE and any container host ([deployment docs](https://adk.dev/deploy/)) |
| License | MIT, including API/CLI and client | Apache-2.0 ([PyPI](https://pypi.org/project/google-adk/)) |
| TypeScript | Typed `10xgraph-client` for the 10xGraph API | ADK for TypeScript, an agent framework for Node.js and browsers, Apache-2.0 ([adk-js](https://github.com/google/adk-js)). It is a framework, not a client for a Python server |
| Model providers | OpenAI, Anthropic (direct, Vertex AI, Bedrock), Google (Gemini, Vertex AI), OpenAI-compatible endpoints | Gemini first-party, plus OpenAI, Anthropic and others through LiteLLM ([LiteLLM docs](https://adk.dev/agents/models/litellm/)) |
| Orchestration | Typed `StateGraph` with conditional edges | `SequentialAgent`, `ParallelAgent` and `LoopAgent` workflow agents ([workflow agents docs](https://adk.dev/agents/workflow-agents/)) |
| Sessions and persistence | `InMemoryCheckpointer`, `PgCheckpointer` (Postgres plus Redis), SQLite, keyed by `thread_id` | `InMemorySessionService`, `VertexAiSessionService`, `DatabaseSessionService` for PostgreSQL, MySQL and SQLite ([sessions docs](https://adk.dev/sessions/session/)) |
| Python version | 3.12 or newer | 3.10 or newer ([PyPI](https://pypi.org/project/google-adk/)) |

### Why teams choose 10xGraph over ADK

1. **Auth and isolation are generated.** The `adk api_server` page documents session and run endpoints but no authentication ([API server docs](https://adk.dev/runtime/api-server/)). 10xGraph's Full setup turns on JWT auth, owner-only threads and a Redis rate limit in `10xgraph.json`.
2. **Side effects survive crashes.** 10xGraph's tool ledger skips tools that already ran when a run resumes. See [replay-safe tools](/docs/build/replay-safe-tools).
3. **Compare-and-swap on durable writes.** `PgCheckpointer` checks a state version on write and guards the Redis cache write by version, so a stale run cannot overwrite a newer one.
4. **Deploy files for two targets.** `10xgraph build --docker-compose` or `10xgraph build --k8s` writes the files you would otherwise write by hand.

### A support agent in 10xGraph on Gemini

```python title="graph/agent.py"
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer

def lookup_order(order_id: str) -> dict:
    """Return status and total for an order."""
    return {"order_id": order_id, "status": "delivered", "total": 59.0}

def refund_order(order_id: str, amount: float) -> str:
    """Refund part or all of an order."""
    return f"Refunded {amount} on {order_id}"

agent = ReactAgent(
    model="google/gemini-2.5-flash",  # add use_vertex_ai=True to route through Vertex AI
    provider="google",
    system_prompt=[{"role": "system", "content": "You are a support agent. Confirm the order before refunding."}],
    tools=[lookup_order, refund_order],
)

app = agent.compile(checkpointer=InMemoryCheckpointer())
```

The model string selects the provider, so the same graph and tools can run on another provider by changing the string and installing its extra. See [the Google provider docs](/docs/build/models#google) for Vertex AI configuration. For the ADK version, see ADK's [documentation](https://adk.dev/).

### Workflow patterns

ADK's workflow agents run sub-agents in sequence, in parallel or in a loop ([docs](https://adk.dev/agents/workflow-agents/)). The 10xGraph equivalents use graph primitives:

| ADK pattern | 10xGraph equivalent |
|---|---|
| `SequentialAgent` | `add_edge("A", "B"); add_edge("B", "C")` |
| `ParallelAgent` | Two nodes that both write to state, joined by a fan-in node |
| `LoopAgent` | A self-looping node plus `recursion_limit` in the invoke config |
| Sub-agents and transfer | Router node plus `create_handoff_tool` |

### Sessions and threads

ADK keys conversations by session. 10xGraph keys them by `thread_id` with a checkpointer:

```python
from tenxgraph.core.state import Message
from tenxgraph.storage.checkpointer import PgCheckpointer

checkpointer = PgCheckpointer(
    postgres_dsn="postgresql://user:password@localhost:5432/agents",
    redis_url="redis://localhost:6379/0",
)
checkpointer.setup()

app = agent.compile(checkpointer=checkpointer)
app.invoke(
    {"messages": [Message.text_message("Where is my refund for order A-1042?")]},
    config={"thread_id": "user-42"},
)
```

### Serving as an API

```bash
pip install 10xgraph 10xgraph-api google-genai
10xgraph init --yes --mode full --auth jwt --storage postgres
10xgraph dev --host 0.0.0.0 --port 8000 --no-open
10xgraph build --docker-compose  # or --k8s separately
```

Endpoints include `POST /v1/graph/invoke`, `POST /v1/graph/stream` (NDJSON), a WebSocket endpoint and thread state endpoints. The server is a container you can run on Cloud Run, GKE or any other host.

### TypeScript client

```typescript
import { TenxGraphClient, Message, StreamEventType, bearerAuth } from "10xgraph-client";

const client = new TenxGraphClient({
  baseUrl: "http://127.0.0.1:8000",
  auth: bearerAuth(token),
});

for await (const chunk of client.stream(
  [Message.text_message("Where is order A-1042?")],
  { config: { thread_id: "ts-stream-1" } },
)) {
  if (chunk.event === StreamEventType.MESSAGE && chunk.message) {
    process.stdout.write(chunk.message.text());
  }
}
```

### Migrating from Google ADK

1. `LlmAgent(model=..., instruction=..., tools=[...])` becomes `Agent(model="google/gemini-2.5-flash", system_prompt=[{"role": "system", "content": ...}], tool_node="TOOL")`, or `ReactAgent` for a tool-calling loop.
2. Tool functions go into `ToolNode([fn])`.
3. `SequentialAgent` becomes a chain of `add_edge` calls, `ParallelAgent` becomes fan-out and fan-in nodes, and `LoopAgent` becomes a self-loop with `recursion_limit`.
4. A session service becomes a checkpointer (`PgCheckpointer`, or `InMemoryCheckpointer` for development) plus `thread_id` in the config.
5. Deployment becomes the container files from `10xgraph build`. Keep the Google provider configuration and route it through Vertex AI with `use_vertex_ai=True`.

### Where Google ADK is the better choice

- **You are invested in Google Cloud.** ADK documents Agent Runtime, Cloud Run and GKE deployment, and a Vertex AI session service ([deployment docs](https://adk.dev/deploy/), [sessions docs](https://adk.dev/sessions/session/)). 10xGraph has no managed Google runtime.
- **You want a managed agent runtime.** Agent Runtime is a managed, auto-scaling service for ADK agents ([deployment docs](https://adk.dev/deploy/)).
- **You want the same framework in several languages.** ADK documents Python, TypeScript, Java and Go variants ([API server docs](https://adk.dev/runtime/api-server/)). 10xGraph's core is Python only.
- **You need Python 3.10 or 3.11.** 10xGraph requires 3.12 or newer.

### Weak spots of 10xGraph

- Smaller community and fewer integrations.
- Renamed from Agentflow, so the 10xGraph name has limited search history.
- No Google-managed runtime or visual tooling. The playground is a test chat.
- Code-first only, and Python 3.12 or newer.

### Sources

Verified on 2026-10-06.

- [google-adk on PyPI](https://pypi.org/project/google-adk/) (license, Python version)
- [ADK API server](https://adk.dev/runtime/api-server/)
- [ADK deployment](https://adk.dev/deploy/)
- [ADK sessions](https://adk.dev/sessions/session/)
- [ADK workflow agents](https://adk.dev/agents/workflow-agents/)
- [ADK with LiteLLM](https://adk.dev/agents/models/litellm/)
- [ADK for TypeScript](https://github.com/google/adk-js)

### Next steps

- [Get started with 10xGraph](/docs/get-started): Install, build an agent, expose an API, connect from TypeScript.
- [Google provider configuration](/docs/build/models#google): Gemini API and Vertex AI.
- [Deployment guide](/docs/serve/deploy#docker-and-kubernetes): Run 10xGraph in production on any cloud.

## Where to start

If you are migrating, start with [Get started](/docs/get-started). Each comparison section has a migration part that maps the other framework's concepts to 10xGraph.
