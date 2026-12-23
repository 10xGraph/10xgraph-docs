---
title: AI Agent Glossary
seoTitle: "AI agent glossary: definitions and examples"
description: "Plain definitions of AI agent terms, from ReAct agents and state graphs to MCP, RAG, durable execution and idempotent tool calls, with Python examples."
section: "Reference"
group: "Glossary"
order: 800
label: Glossary
updated: "2026-12-23"
faq:
  - q: "What is the difference between agent memory and a database?"
    a: "A database stores structured data retrieved by exact queries. Agent memory covers three types: in-context memory (the LLM's working context), episodic memory (conversation threads retrieved by thread ID), and semantic memory (facts retrieved by similarity, not exact match). All three can be backed by databases but serve different retrieval patterns."
  - q: "Does 10xGraph support persistent memory out of the box?"
    a: "Yes. 10xGraph ships with InMemoryCheckpointer for development (state is lost when the process stops) and PgCheckpointer for production (dual-layer Redis + Postgres persistence). When running via the API server (`10xgraph dev` or the production image), the checkpointer the graph is compiled with is applied automatically to all requests."
  - q: "How does 10xGraph handle multiple users in the same agent?"
    a: "Each conversation is scoped to a thread_id. Different users get different thread IDs and their memory is completely isolated. The checkpointer stores state keyed by thread_id, so threads do not share memory. The API server uses thread IDs from each request."
  - q: "What is checkpointing in the context of AI agents?"
    a: "Checkpointing is the practice of saving the full graph state after each processing step to persistent storage. If the server crashes mid-conversation, the state can be restored from the checkpoint. 10xGraph's PgCheckpointer saves to Redis (fast, for active sessions) and Postgres (durable, for long-term history)."
  - q: "Can I clear an agent's memory?"
    a: "Yes. Delete the thread from storage to clear its episodic memory. Via the API: DELETE /v1/threads/{thread_id}. The next invocation with that thread_id will start fresh. For semantic memory stored in a vector store, delete the namespace or specific items."
  - q: "What is NDJSON streaming?"
    a: "NDJSON (newline-delimited JSON) sends one JSON object per line over a single HTTP response. The client reads the body as it arrives and parses each line as a chunk. It is simpler than WebSockets for one-directional streaming, but unlike Server-Sent Events it has no built-in reconnection, so the client starts a new request if the connection drops."
  - q: "Does streaming work with AI agent tool calls?"
    a: "Yes. Tool activity arrives as ordinary message chunks whose content blocks are tool_call and tool_result. When the LLM calls a tool, a chunk with a tool_call block is streamed; when the tool finishes, a chunk with a tool_result block follows; then token streaming resumes for the next LLM response. This lets the frontend show what the agent is doing in real time."
  - q: "How do I stop a stream mid-generation?"
    a: "Abort the HTTP request from the client, for example with an AbortController on fetch. The server stops sending once the connection closes. See the TypeScript client guide for stream options."
  - q: "Can I stream to multiple clients simultaneously?"
    a: "Yes. 10xGraph's API server is fully async and handles concurrent streams. Each stream is scoped to a thread_id, so multiple users can stream simultaneously without interference."
  - q: "Does streaming affect the agent's response quality?"
    a: "No. Streaming only changes when tokens are delivered to the client, progressively instead of all at once after completion. The content of the answer is the same."
  - q: "What is the difference between an AI agent and an LLM?"
    a: "An LLM is a model that generates text given a prompt. An AI agent is a program built on top of an LLM that can also call tools, maintain state across multiple steps, and take actions in a loop until it completes a goal. An LLM is a component inside an AI agent, not the agent itself."
  - q: "What programming language is best for building AI agents?"
    a: "Python is the dominant language for AI agent development because all major LLM provider SDKs (OpenAI, Anthropic, Google) have first-class Python support and most agent frameworks (10xGraph, LangGraph, CrewAI, AutoGen) are Python-native. TypeScript is used for frontend agent clients and increasingly for Node.js agent runtimes."
  - q: "How do AI agents use tools?"
    a: "The LLM inside an agent can request tool calls by returning a structured response that names the tool and provides the arguments. The agent runtime executes the tool (a Python function), sends the result back to the LLM, and the LLM continues reasoning. 10xGraph's ToolNode runs multiple tool calls from one model response in parallel."
  - q: "What is the difference between an AI agent and a workflow?"
    a: "A workflow has fixed, pre-determined steps. An AI agent decides dynamically which steps to take based on the LLM's reasoning. In practice, most production systems use both: deterministic graph structure (workflow) with LLM-powered decision points (agent) at nodes where human-like reasoning is needed."
  - q: "Can AI agents remember previous conversations?"
    a: "Yes, with the right persistence layer. 10xGraph uses a thread ID system. Each conversation gets a thread ID, and the full message history is stored by the checkpointer you configure (in memory, SQLite, or Redis plus Postgres). When you invoke the agent again with the same thread ID, it has access to the full conversation history."
  - q: "Does the audit log store prompts and replies?"
    a: "No. 10xGraph audit events carry metadata only, such as who, what action, which resource and the outcome. They hold no message content."
  - q: "Where is the audit log stored?"
    a: "Not in 10xGraph. It emits events to the sinks you configure, such as a logger or your publisher, and you keep and protect them in your own system."
  - q: "Is an audit log a compliance certificate?"
    a: "No. It is evidence you can show an auditor. 10xGraph is built for teams going through SOC 2 and ISO 27001 audits, and your own environment is what gets audited."
  - q: "Is durable execution the same as checkpointing?"
    a: "Checkpointing is one part of it. A checkpoint saves state so a run can resume. Durable execution also has to decide what happens to work that was in flight when the process died, which is why side effects such as tool calls need their own record of what already ran."
  - q: "Does durable execution make a run exactly-once?"
    a: "Not by itself. Most systems resume by re-running the interrupted step, which gives at-least-once behavior. To get effectively-once results, side effects must be recorded or made idempotent, ideally both."
  - q: "Do I need a workflow engine to get durable execution for an agent?"
    a: "Not always. Workflow engines such as Temporal provide it as a general platform. An agent framework can provide a narrower form itself by persisting state per step and recording tool calls, as 10xGraph does with a checkpointer. Which fits depends on how much of your system is outside the agent."
  - q: "Which 10xGraph features make an agent durable?"
    a: "A durable checkpointer such as PgCheckpointer, replay-safe tools (a ledger of finished tool calls), versioned state writes so concurrent runs cannot overwrite each other, and node and tool timeouts."
  - q: "What is an idempotency key?"
    a: "An idempotency key is a unique value a client sends with a request. The server stores the result under that key and returns the stored result if it sees the same key again, instead of repeating the operation. Many payment APIs support one."
  - q: "Is a read-only tool automatically idempotent?"
    a: "Calling it repeatedly has no side effects, so repeating it is safe. Results can still differ between calls if the underlying data changes, but nothing is duplicated."
  - q: "Does 10xGraph make my tools idempotent?"
    a: "No. It stops a recorded tool call from being executed again on replay, which protects most crash cases. It cannot cover a crash before a tool returns, so tools with external side effects should still pass an idempotency key."
  - q: "How do I choose an idempotency key for a tool call?"
    a: "Derive it from stable inputs that identify the intended action, such as the order id and refund reason, or the thread and tool call id. Do not generate a fresh random value inside the tool, because a retry would then produce a different key."
  - q: "Who created the Model Context Protocol?"
    a: "MCP was created by Anthropic and released as an open standard in November 2024. It has since been adopted by many AI frameworks and tools, including 10xGraph, LangGraph, Claude Desktop, Cursor, and GitHub Copilot."
  - q: "Do I need MCP to give my agent tools?"
    a: "No. You can give your agent plain Python functions as tools. This is simpler and requires no MCP server. MCP is useful when you want to share tools across multiple agents, use tools from another language or service, or adopt the growing ecosystem of pre-built MCP servers for common services (GitHub, Slack, databases)."
  - q: "Is MCP the same as function calling?"
    a: "No. Function calling is the LLM mechanism for requesting tool execution: the LLM returns a structured response naming a function and its arguments. MCP is the transport and discovery protocol for how the agent finds and calls those functions. MCP sits on top of function calling: the LLM still uses function calling, but the available functions come from MCP servers."
  - q: "What MCP servers are available?"
    a: "The MCP ecosystem includes official servers from Anthropic (filesystem, web search, memory) and a growing community registry. Major services like GitHub, Google Drive, Slack, and PostgreSQL have published MCP servers. You connect any of them to 10xGraph by pointing a `fastmcp` `Client` at the server."
  - q: "Can I filter which MCP tools are available to an agent?"
    a: "Yes. MCP servers can tag their tools, and the `tools_tags` option on the agent limits the agent to tools with those tags. This is useful when a server exposes many tools but you only want the agent to use a subset."
  - q: "What is the difference between a supervisor agent and a swarm?"
    a: "A supervisor agent has explicit control: it receives the task, decides which agent handles it, and aggregates results. A swarm uses peer-to-peer handoffs: each agent decides whether to handle the request or pass it to a more appropriate peer. Supervisors are easier to debug; swarms are more flexible for open-ended routing."
  - q: "How do agents share state in a multi-agent system?"
    a: "In 10xGraph, agents in the same graph share a single AgentState object that flows through the graph. Each agent reads from and writes to this shared state. For agents running in separate graphs, state is passed through the message payload at handoff time."
  - q: "Can multi-agent systems run agents in parallel?"
    a: "Yes. 10xGraph's StateGraph supports parallel branches: you can fan out to multiple agent nodes simultaneously and merge results. The graph engine handles concurrent execution via Python's async runtime."
  - q: "Is multi-agent orchestration the same as LangGraph's multi-agent support?"
    a: "Both LangGraph and 10xGraph support multi-agent orchestration using graph-based routing. 10xGraph includes the production stack (API server, TypeScript client) needed to deploy these systems without additional configuration. See the 10xGraph vs LangGraph comparison for a detailed breakdown."
  - q: "When should I use a single agent vs multiple agents?"
    a: "Use a single agent for tasks with fewer than 10 to 15 tool calls that fit in one context window. Use multiple agents when: the task decomposes naturally into specialist roles, some subtasks can run in parallel, different subtasks need different models (cheap vs powerful), or one agent's context gets too long to reason well."
  - q: "Is multi-tenancy the same as user isolation?"
    a: "No. User isolation separates one person's threads from another's. Multi-tenancy adds a group level, such as an organization or project, so many users in one tenant can share data that other tenants cannot see."
  - q: "Is 10xGraph multi-tenant out of the box?"
    a: "No. By default a caller reaches only their own data. You declare tenant columns on the checkpointer and store and map tenant claims in auth, and isolation then applies to those columns."
  - q: "Do I need row-level security for multi-tenancy?"
    a: "No. The storage filter is always on once tenant columns are declared. Postgres row-level security is an opt-in second layer."
  - q: "What is the difference between direct and indirect prompt injection?"
    a: "Direct injection is in text the user types, such as \"ignore all previous instructions\". Indirect injection is hidden in content the agent reads on its own, such as a web page, a document or a tool result."
  - q: "Can a validator stop prompt injection?"
    a: "Only partly. Pattern matching catches known tricks and costs little, but a rephrased attack can pass. Treat validators as one layer, and limit what a successful injection can do with narrow tool permissions."
  - q: "Does 10xGraph cover indirect injection?"
    a: "Not by validators. Input validators check what the user sends, not what a tool fetches. Validate tool results inside your tools, and keep side-effecting tools behind scopes or human approval."
  - q: "Is prompt injection a bug in the model provider?"
    a: "No. A model reads instructions and data in the same stream of text, so it cannot reliably tell them apart. That is a property of the current approach, which is why defenses focus on limiting impact."
  - q: "What is the difference between RAG and a database query?"
    a: "A database query retrieves rows that exactly match a condition (WHERE user_id = 123). RAG retrieves documents by semantic similarity; it finds passages that are conceptually related to a query even if they don't share exact keywords. This is done by embedding both the query and the documents as vectors and finding the nearest neighbors in vector space."
  - q: "What is a vector store?"
    a: "A vector store is a database optimized for storing and searching dense vector embeddings. When you add a document to a vector store, it is first converted to a numerical vector (embedding) by an embedding model. Search finds documents whose vectors are closest to the query vector. Popular vector stores include Qdrant, Pinecone, Weaviate, and PgVector."
  - q: "How many documents should I retrieve in a RAG query?"
    a: "The standard starting point is top-5 to top-10 documents. Too few means relevant information may be missed; too many fills the context with irrelevant text and degrades answer quality. The optimal number depends on document length, LLM context window size, and how tightly clustered your knowledge base is."
  - q: "Can RAG work with 10xGraph's multi-turn conversations?"
    a: "Yes. When using 10xGraph's checkpointer for thread persistence, each turn builds on previous turns. The RAG retrieval can use both the current query and the conversation history to retrieve more relevant documents for follow-up questions."
  - q: "What is the difference between RAGAgent and a ReAct agent with a search tool?"
    a: "A ReAct agent with a search tool retrieves documents on demand; the LLM decides when to search. RAGAgent retrieves documents at the start of every turn as a mandatory first step, then generates with the context pre-loaded. RAGAgent is better for Q&A over a fixed knowledge base; a ReAct agent with a search tool is better for open-ended tasks where search is one of many possible actions."
  - q: "Where does the name ReAct come from?"
    a: "ReAct stands for Reasoning and Acting. It was introduced in the paper 'ReAct: Synergizing Reasoning and Acting in Language Models' by Shunyu Yao et al., published in 2022 (arXiv:2210.03629). The paper showed that combining chain-of-thought reasoning with tool-use actions significantly outperforms either approach alone."
  - q: "How is a ReAct agent different from chain-of-thought prompting?"
    a: "Chain-of-thought prompting lets an LLM reason step-by-step but only in text. It cannot take actions or look up external information. A ReAct agent can call real tools (APIs, databases, code execution) between reasoning steps and incorporate the real results into its next reasoning step."
  - q: "What happens if a ReAct agent calls too many tools?"
    a: "Agent loops are bounded by a recursion limit, the maximum number of graph steps (each node execution counts as one, so one Reason-Act cycle uses two). Set it with config={'recursion_limit': 10} in the invoke call. The default is 25. When the limit is exceeded, 10xGraph raises GraphRecursionError."
  - q: "Can a ReAct agent call multiple tools in parallel?"
    a: "Yes. When the LLM returns multiple tool calls in a single response, 10xGraph executes them concurrently using asyncio.gather. The results come back in the original call order. This significantly speeds up tasks that require multiple lookups."
  - q: "Is ReactAgent in 10xGraph the same as create_react_agent in LangGraph?"
    a: "They implement the same ReAct loop pattern. 10xGraph's ReactAgent uses 10xGraph's own AgentState and Message types. The prebuilt is simple to configure, and the API server and TypeScript client work with it without extra setup."
  - q: "Is 10xGraph's StateGraph the same as LangGraph's StateGraph?"
    a: "They share the same design pattern and mental model; both are graph-based agent runtimes with typed state, nodes, and conditional edges. 10xGraph's StateGraph is an independent implementation with its own Message and AgentState types, no LangChain dependency, and a built-in production API server included."
  - q: "Can a state graph have cycles?"
    a: "Yes. Cycles are essential for agent loops. The ReAct pattern requires a cycle from the AGENT node back through the TOOLS node. 10xGraph's StateGraph is a cyclic graph engine; it supports arbitrary cycles with a configurable recursion limit to prevent infinite loops."
  - q: "What is the difference between a node and an edge in a state graph?"
    a: "A node is a function that receives state and returns updated state; it does the work (LLM call, tool execution, data transformation). An edge is a connection between nodes that determines execution order. A conditional edge is a routing function that inspects state and returns the name of the next node to run."
  - q: "Can I add custom nodes to a state graph?"
    a: "Yes. Any Python function that takes state and returns state (or a partial state dict) can be a node. This lets you add validation nodes, logging nodes, human-in-the-loop approval nodes, or any custom processing step anywhere in the graph."
  - q: "How do I debug a state graph?"
    a: "10xGraph's state graph execution is fully traceable: each step produces a checkpoint in Redis/Postgres that records the input state, node name, and output state. You can replay any step, inspect the state at any point, and the playground UI visualizes the graph traversal in real time."
  - q: "Is thread isolation the same as authentication?"
    a: "No. Authentication proves who the caller is. Thread isolation uses that identity to decide which threads the caller may touch. A server can authenticate every user and still let one user read another's conversation if it never checks ownership."
  - q: "What does a 404 on a thread mean?"
    a: "The caller is signed in, but the thread belongs to someone else or does not exist. By default the server answers 404 for both, so a caller cannot probe which ids exist. A 403 means the caller lacks a permission for the route."
  - q: "Is thread isolation on by default in 10xGraph?"
    a: "When auth is configured or MODE is production, every thread query is scoped to the caller's reach. With the default reach `own`, only the owner can read or run a thread; reach `tenant` or `all` widens reads, lists and deletes but never runs. With auth off in development there is no identity, so nothing is isolated."
  - q: "Does isolation stop a user from changing their own thread?"
    a: "No. A user may write to their own thread. Restrict that with permissions such as threads:write, and with runs.state_keys, which lists the only state fields a caller may set (none by default)."
---

The glossary defines the terms that come up most often when building Python AI agents, from the ReAct loop to the production concerns that decide whether an agent survives real traffic. Each entry gives a short definition, the key points, and how the concept works in [10xGraph](/docs/get-started), with a link to the page that covers it in depth.

## Start here

New to agents? Read [AI agent](#ai-agent), then [ReAct agent](#react-agent) for the tool-calling loop most agents are built on, and [State graph](#state-graph) for how 10xGraph models a workflow as nodes and edges.

If you are heading to production, two terms matter most. [Durable execution](#durable-execution) explains how a run can survive a crash and resume, and [Idempotent tool call](#idempotent-tool-call) explains how to avoid charging a card or sending an email twice when that resume happens. Both connect to [Replay-safe tools](/docs/build/replay-safe-tools), the 10xGraph mechanism that records finished tool calls so they are not re-executed.

For connecting an agent to the outside world, read [Model Context Protocol](#model-context-protocol), and for state across turns, [Agent memory](#agent-memory).

## All terms

| Term | Definition |
|------|-----------|
| [Agent memory](#agent-memory) | The mechanisms by which an AI agent stores and retrieves information across turns, sessions, and restarts |
| [Agent streaming](#agent-streaming) | Sending AI agent responses token-by-token to a frontend instead of waiting for the full response to complete |
| [AI agent](#ai-agent) | A program that uses an LLM to perceive inputs, reason, call tools, and take actions in a loop to complete multi-step tasks |
| [Audit log](#audit-log) | A record of who did what, to which resource and when, kept as metadata without message content |
| [Durable execution](#durable-execution) | Running a workflow so progress is saved and a crashed run resumes where it stopped instead of starting over |
| [Idempotent tool call](#idempotent-tool-call) | A tool call that can run more than once without repeating its side effect, such as a second charge or email |
| [Model Context Protocol (MCP)](#model-context-protocol) | An open standard that lets AI agents connect to external tools and data sources through a common interface |
| [Multi-agent orchestration](#multi-agent-orchestration) | Coordinating multiple specialized AI agents so they collaborate on a shared goal, with explicit handoffs and control flow |
| [Multi-tenancy](#multi-tenancy) | One deployment serving many organizations while each one's data stays invisible to the others, enforced by tenant columns and reach |
| [Prompt injection](#prompt-injection) | Text that makes a model follow an attacker's instructions instead of yours, directly or through content the agent reads |
| [RAG](#retrieval-augmented-generation) | Retrieval-Augmented Generation: a pattern where an agent retrieves relevant documents before generating a response |
| [ReAct agent](#react-agent) | An agent that alternates between Reasoning and Acting steps: calling tools, observing results, and reasoning again until it has an answer |
| [State graph](#state-graph) | A graph-based model for agent workflows where nodes are processing steps and edges define how state moves between them |
| [Thread isolation](#thread-isolation) | Each user can read and run only the conversation threads they own, enforced by the server on every request |


## Agent memory

**Agent memory is the set of mechanisms by which an AI agent stores and retrieves information: the current conversation context, facts from past sessions, and long-term knowledge about the user.** Without memory, each invocation starts from scratch. Most production agents use all three types:

| Type | What it is | In 10xGraph |
|---|---|---|
| Working memory (in-context) | The messages the model can see right now. Fastest, limited by the context window (from thousands to about a million tokens, depending on the model), gone when the session ends unless saved | `AgentState.context` |
| Episodic memory (thread history) | Past conversation saved per thread id and reloaded on the next call with that id; survives restarts with a durable checkpointer | A checkpointer. `PgCheckpointer` writes state to Redis (hot) and Postgres (durable) after every step; `InMemoryCheckpointer` and `SqliteCheckpointer` also exist |
| Semantic memory (vector store) | Long-term facts, documents or preferences retrieved by similarity; needs embedding at write time | The store abstraction (`BaseStore`) with `PgVectorStore` or `QdrantStore`, given to an agent through `MemoryConfig` |

- **Episodic:** compile with a checkpointer (`agent.compile(checkpointer=PgCheckpointer(postgres_dsn=..., redis_url=...))`, extra `10xgraph[pg_checkpoint]`) and pass the same `thread_id` on every call. A different thread id sees nothing from another thread.
- **Semantic:** `ReactAgent(..., memory=MemoryConfig(store=store))`, for example with `create_local_qdrant_store("./qdrant_data", OpenAIEmbedding())` (extras `qdrant,openai`). The agent either searches once per invocation and adds the memories to the user message (`preload`), or exposes memory tools so the model can search and save facts. User-scoped and agent-scoped memory are configured separately.
- **API server:** memory is automatic once the graph in `10xgraph.json` is compiled with a checkpointer. Leave the thread id out of the first request; the server returns it in `data.thread_id`, and you send it as `config.thread_id` to continue.
- **Context window:** set `trim_context=True` with a context manager. `MessageContextManager` keeps the last `max_messages` messages (default 10).

### Agent memory: code and diagrams

**Implementing episodic memory (thread persistence)**

```python title="episodic_memory.py"
from tenxgraph.storage.checkpointer import PgCheckpointer
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.core.state import Message

def get_weather(city: str) -> str:
    """Get weather for a city."""
    return f"22°C, sunny in {city}"

agent = ReactAgent(
    model="google/gemini-2.5-flash",
    tools=[get_weather],
)

checkpointer = PgCheckpointer(
    postgres_dsn="postgresql://user:password@localhost/graph_db",
    redis_url="redis://localhost:6379/0",
)

app = agent.compile(checkpointer=checkpointer)

# First turn
result1 = app.invoke(
    {"messages": [Message.text_message("What's the weather in Tokyo?")]},
    config={"thread_id": "user-123"},  # thread_id scopes the memory
)

# Second turn: agent remembers the first question
result2 = app.invoke(
    {"messages": [Message.text_message("And in London?")]},
    config={"thread_id": "user-123"},  # same thread = same memory
)
```

**Implementing semantic memory (long-term store)**

```python title="semantic_memory.py"
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.store import (
    MemoryConfig,
    OpenAIEmbedding,
    create_local_qdrant_store,
)

# Local Qdrant store with OpenAI embeddings
store = create_local_qdrant_store("./qdrant_data", OpenAIEmbedding())

agent = ReactAgent(
    model="google/gemini-2.5-flash",
    memory=MemoryConfig(store=store),
)
app = agent.compile()
```

**Memory and the API server**

```python title="graph/agent.py"
app = agent.compile(checkpointer=checkpointer)
```

```json title="10xgraph.json"
{
  "agent": "graph.agent:app"
}
```

```bash
curl -X POST http://localhost:8000/v1/graph/invoke \
  -H "Content-Type: application/json" \
  -d '{"messages": [{"role": "user", "content": [{"type": "text", "text": "Hello"}]}], "config": {"thread_id": "THREAD_ID"}}'
```

**Context window management**

```python title="trim_context.py"
from tenxgraph.prebuilt import MessageContextManager
from tenxgraph.prebuilt.agent import ReactAgent

agent = ReactAgent(
    model="google/gemini-2.5-flash",
    context_manager=MessageContextManager(max_messages=20),
    trim_context=True,  # trim old messages through the context manager
)
```

Related: [Memory](/docs/build/memory), [Checkpointing and threads](/docs/serve/data/checkpointing), [Set up checkpointing](/docs/serve/data/checkpointing#set-up), [Use the memory store](/docs/build/memory#set-up-a-store), [Add memory to your agent](/docs/get-started/tutorial/threads-and-memory).


## Agent streaming

**AI agent streaming sends the agent's output to the client chunk by chunk as the LLM generates it, instead of waiting for the full response.** Because tokens are generated one after another, the user sees the first ones almost immediately, which sharply reduces perceived latency.

- **Transport.** 10xGraph streams over one HTTP request, `POST /v1/graph/stream`, with content type `application/x-ndjson`: one JSON object per line, not `data:` frames. `WS /v1/graph/ws` is the bidirectional alternative, used for remote tool calls the client runs for the agent. NDJSON is server to client only and works with `fetch` streams; both need manual reconnection.
- **Chunks.** Incremental text arrives as `message` chunks with `delta: true`. The same message arrives once more with `delta: false` when complete, so filter on `delta` to avoid printing the answer twice.
- **Tool calls.** Text pauses while a tool runs. Tool activity is not a separate event type: it arrives as ordinary `message` chunks whose content blocks are `tool_call` and `tool_result`.
- **TypeScript.** `client.stream(messages, { config })` from `10xgraph-client` is an `AsyncGenerator`; check `chunk.event === StreamEventType.MESSAGE`. The package ships no React bindings, so call it from your own effect or handler.
- **Python, without the server.** `app.astream(...)` yields `StreamChunk` objects, not dicts. To push progress from inside a tool, take a `StreamEmitter` parameter (`from tenxgraph.core.state.stream_emitter import StreamEmitter`; see [StreamEmitter](/docs/reference/python/runtime-utilities#stream-emitter)).


### Agent streaming: code and diagrams

**How streaming works**

```
LLM generates tokens:  "The" → " weather" → " in" → " Tokyo" → "..."
                           │         │          │          │
                           ▼         ▼          ▼          ▼
NDJSON stream to client: chunk1   chunk2     chunk3     chunk4
                           │         │          │          │
                           ▼         ▼          ▼          ▼
UI renders:             "The"  "The weather"  "The weather in"  ...
```

**Streaming from Python with 10xGraph**

```bash
10xgraph dev  # starts REST + streaming + WebSocket server
```

```bash
curl -N -X POST http://localhost:8000/v1/graph/stream \
  -H "Content-Type: application/json" \
  -d '{
    "messages": [{"role": "user", "content": [{"type": "text", "text": "Explain neural networks"}]}],
    "config": {"thread_id": "demo-1"}
  }'
```

```
{"event": "message", "message": {"role": "assistant", "delta": true, "content": [{"type": "text", "text": "Neural"}]}}
{"event": "message", "message": {"role": "assistant", "delta": true, "content": [{"type": "text", "text": " networks"}]}}
...
```

**Consuming the stream from TypeScript**

```typescript
import { TenxGraphClient, Message, StreamEventType } from "10xgraph-client";

const client = new TenxGraphClient({ baseUrl: "http://localhost:8000" });

for await (const chunk of client.stream(
  [Message.text_message("Explain neural networks")],
  { config: { thread_id: "demo-1" } }
)) {
  if (chunk.event === StreamEventType.MESSAGE && chunk.message) {
    process.stdout.write(chunk.message.text());
  }
}
```

**Streaming in a React UI**

```tsx
import { useCallback, useState } from "react";
import { TenxGraphClient, Message, StreamEventType } from "10xgraph-client";

const client = new TenxGraphClient({ baseUrl: "http://localhost:8000" });

function Chat() {
  const [text, setText] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);

  const send = useCallback(async (prompt: string) => {
    setText("");
    setIsStreaming(true);
    try {
      const stream = client.stream([Message.text_message(prompt)], {
        config: { thread_id: "user-session-123" },
      });
      for await (const chunk of stream) {
        if (chunk.event === StreamEventType.MESSAGE && chunk.message?.delta) {
          setText((previous) => previous + chunk.message!.text());
        }
      }
    } finally {
      setIsStreaming(false);
    }
  }, []);

  return (
    <div>
      <p>{text}</p>
      {isStreaming && <span>...</span>}
      <button onClick={() => send("Tell me more")}>Send</button>
    </div>
  );
}
```

**Streaming with tool calls**

```json
{"event": "message", "message": {"role": "assistant", "content": [{"type": "tool_call", "name": "search_web", "args": {"query": "latest AI news"}}]}}
{"event": "message", "message": {"role": "tool", "content": [{"type": "tool_result", "call_id": "...", "output": "..."}]}}
{"event": "message", "message": {"role": "assistant", "delta": true, "content": [{"type": "text", "text": "Based"}]}}
{"event": "message", "message": {"role": "assistant", "delta": true, "content": [{"type": "text", "text": " on"}]}}
```

**Streaming in the graph**

```python
from tenxgraph.core.state import Message

async def stream_agent():
    async for chunk in app.astream(
        {"messages": [Message.text_message("Tell me about Python")]},
        config={"thread_id": "demo"},
    ):
        if chunk.event == "message" and chunk.message:
            print(chunk.message.text(), end="", flush=True)
```

Related: [Streaming concepts](/docs/build/streaming), [Stream responses from TypeScript](/docs/client/invoke-and-stream#stream), [Stream a graph](/docs/build/streaming#stream-a-graph), [React streaming tutorial](/docs/build/streaming#example).


## AI agent

**An AI agent is a program that uses a large language model (LLM) to perceive input, reason about it, and take actions, such as calling tools or querying databases, in a loop until a goal is met.** Unlike a single LLM call, an agent completes multi-step tasks by choosing each next action from intermediate results. The term is old in AI research, but since 2024 it has come to mean LLM-powered programs that use tools and keep state across steps.

- **The core loop:** perceive (a message or observation), reason (the LLM decides), act (call a tool, query, respond), observe the result, and repeat or stop when the goal is met. The most common implementation is the [ReAct pattern](#react-agent).
- **Agent vs chatbot:** a chatbot answers one message with one LLM call. An agent can call tools, runs in a loop, keeps task state, takes actions and can spawn sub-tasks, possibly making dozens of LLM and tool calls before it answers.
- **Types and 10xGraph prebuilts:** ReAct (`ReactAgent`), RAG (`RAGAgent`), supervisor (`SupervisorTeamAgent`), swarm (`SwarmAgent`), plan-act-reflect (`PlanActReflectAgent`) and structured output (`StructuredOutputAgent`).
- **More than an LLM call:** production agents also need persistent threads, tool execution, streaming, auth and rate limiting, and observability. 10xGraph ships these; `10xgraph init` then `10xgraph dev` serves a compiled agent with `POST /v1/graph/invoke`, `POST /v1/graph/stream` (NDJSON) and `GET /v1/threads/{thread_id}/state`, with no FastAPI code.


### AI agent: code and diagrams

**How to build an AI agent in Python**

```python
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.core.state import Message

def search_web(query: str) -> str:
    """Search the web and return a summary of results."""
    # Replace with a real search API call
    return f"Top results for '{query}': [result 1], [result 2]"

def get_weather(city: str) -> str:
    """Get current weather for a city."""
    return f"Weather in {city}: 22°C, sunny"

agent = ReactAgent(
    model="google/gemini-2.5-flash",
    system_prompt=[{"role": "system", "content": "You are a helpful assistant. Use tools when they help."}],
    tools=[search_web, get_weather],
)

app = agent.compile()

result = app.invoke(
    {"messages": [Message.text_message("What is the weather in Tokyo and latest AI news?")]},
    config={"thread_id": "demo-1"},
)
print(result["messages"][-1].text())
```

**Serving an AI agent as an API**

```bash
pip install "10xgraph[google-genai]" 10xgraph-api
10xgraph init
10xgraph dev
```

Related: [Quickstart](/docs/get-started/first-agent), [Agents and tools](/docs/build/agents#agents-and-tools), [Compare frameworks](/docs/compare).


## Audit log

**An audit log is an append-only record of who did what, to which resource, when, and with what result.** It answers questions after the fact: who read this thread, who deleted that file, who started this job.

- **Why agents need it:** an agent server acts for users and changes data in many places. Metrics show how the system performs; an audit log shows who acted. Auditors for SOC 2 and ISO 27001 ask for this evidence.
- **What it should contain:** the actor, the action, the resource id, the time and the outcome. Leave message content out, or the log becomes another store of sensitive data.
- **In 10xGraph:** the `audit` key in `10xgraph.json` (in `10xgraph-api`) takes `enabled`, `sinks` (`log`, `publisher` or `module:Class`) and `include_reads`. Events go to the `tenxgraph_api.audit` logger, and `LOG_FORMAT=json` makes them machine-readable. 10xGraph emits events and does not store them; retention and access control are yours.

Related: [Audit log guide](/docs/serve/security/audit-log), [Tenancy and access](/docs/serve/security/tenancy), [Events and observability](/docs/serve/observability/events).


## Durable execution

**Durable execution is a way of running a program so that its progress is saved as it goes, letting it resume after a crash, restart or deploy instead of starting over.** For an agent, a conversation or task survives a killed process and continues from its last saved step, without losing state or repeating completed side effects.

- **Why agents need it:** a run is a long chain of slow, costly steps (model calls, tool calls, waits for a human), and the host process can disappear at any point. Without durability you lose progress (paid model calls repeat) and, worse, repeat side effects: a repeated refund is a customer incident.
- **How it works in general:** persist state at step boundaries; record the position; resume by replay (the in-flight step re-runs, since nobody knows how far it got); handle side effects by recording finished effects or making them [idempotent](#idempotent-tool-call); guard concurrent writers with a version check. Workflow engines such as Temporal and AWS Step Functions offer this for any process; agent frameworks offer a narrower version for agent state and tool calls.
- **Delivery semantics:** at-least-once re-runs the step (risk: duplicates); at-most-once never re-runs a step that may have started (risk: a lost step); effectively-once re-runs but makes repeats harmless through recording or idempotency keys. True exactly-once across a process and an external service is not generally possible.
- **In 10xGraph:** a checkpointer (`PgCheckpointer`: hot state in Redis, durable history in PostgreSQL; the run loop saves the current node before running it); replay-safe tools (a ledger keyed by the issuing assistant message id plus the tool call id returns a finished call's saved result instead of running it again); versioned state writes (optimistic compare-and-swap on a per-thread version); and `node_timeout` and `tool_timeout`. The [durable execution](/docs/build/durable-execution) page shows how these fit together, with a crash-and-resume example.
- **Limits:** it is not a general workflow engine and does not claim exactly-once. A crash before a tool returns, or in the short gap before its record is written, leaves that call with an error result, and the model may call the tool again, so keep sending idempotency keys to external services. The ledger needs a checkpointer that implements it: `PgCheckpointer`, `SqliteCheckpointer` (a local file) or `InMemoryCheckpointer` (only for the life of the process).

With `ReactAgent(..., tools=[refund_order]).compile(checkpointer=PgCheckpointer(...))`, if the process dies after `refund_order` returns, resuming the same `thread_id` re-runs the node, finds the recorded call and skips the refund.

### Durable execution: code and diagrams

**Example**

```python title="durable_agent.py"
# pip install "10xgraph[google-genai,pg_checkpoint]"
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import PgCheckpointer


def refund_order(order_id: str, amount: float) -> str:
    """Refund an order."""
    return f"Refunded {amount:.2f} for order {order_id}"


app = ReactAgent(
    model="google/gemini-2.5-flash",
    provider="google",
    tools=[refund_order],
).compile(
    checkpointer=PgCheckpointer(
        postgres_dsn="postgresql://user:password@db/mydb",
        redis_url="redis://redis:6379/0",
    )
)
```

Related: [Replay-safe tools](/docs/build/replay-safe-tools), [Production checklist](/docs/serve/deploy/production-checklist), [How PgCheckpointer works](/docs/serve/data/checkpointing#hot-and-cold-state).


## Idempotent tool call

**An idempotent tool call is a tool call whose effect is the same whether it runs once or several times with the same input.** Reading an order is idempotent. Sending a refund is not, unless it carries an identifier that lets the receiving system recognize and ignore a repeat.

- **Why agents repeat calls:** crash and resume re-runs a step ([durable execution](#durable-execution)); timeouts and 5xx responses lead to retries without telling you whether the first attempt worked; a model may issue the same call twice; and parallel calls in one response can include duplicates.
- **Which tools are idempotent:** reads (`lookup_order`) and setting a value (`set_order_status(order_id, "shipped")`) are. Operations that append, increment or trigger an external action (`refund_order`, `send_email`, `create_ticket`) are not.
- **How to make a tool idempotent:** send a stable idempotency key (Stripe documents an `Idempotency-Key` header); check before acting (careful: check-then-act can race); use a uniqueness constraint in your database; prefer set over increment. Derive the key from stable inputs, such as `f"refund:{order_id}:{amount}"`. A random key generated inside the tool changes on every retry and protects nothing.
- **How 10xGraph helps:** it does not rewrite your tools. On replay, the checkpointer's ledger is checked before a tool is invoked, keyed by the issuing assistant message id plus the `tool_call_id` (so reused ids such as `call_1` do not collide across turns). A finished call is not executed again and its recorded result goes back to the model. This does not cover a crash while the tool is running, the gap before the record is written, or a timeout that cancels a tool after the provider acted, so the tool itself must still be idempotent. `PgCheckpointer` stores the ledger durably; `InMemoryCheckpointer` keeps it only for the life of the process.

### Idempotent tool call: code and diagrams

**How do you make a tool idempotent?**

```python
def refund_order(order_id: str, amount: float) -> str:
    """Refund an order once, even if the call is repeated."""
    key = f"refund:{order_id}:{amount}"
    # Pass `key` as the idempotency key to your payment provider's refund call.
    return f"Refunded {amount:.2f} for order {order_id} (key {key})"
```

Related: [Replay-safe tools](/docs/build/replay-safe-tools), [Use the tool decorator](/docs/build/tools), [Add human approval](/docs/build/human-approval#add-approval).

<a id="model-context-protocol"></a>

## Model Context Protocol (MCP)

**The Model Context Protocol (MCP) is an open standard developed by Anthropic that lets AI agents connect to external tools and data sources, such as files, databases and APIs, through a common client-server interface.** It was released in November 2024 and is supported by 10xGraph, LangGraph, Claude Desktop and major IDEs.

- **The problem it solves:** without it, every service needs its own wrapper, auth and serialization, integrations are rewritten when you switch frameworks, and agents cannot discover tools. An MCP server exposes tools, resources and prompts; any MCP client calls `list_tools()` to discover them and `call_tool(name, args)` to run them on the server.
- **In 10xGraph:** install `10xgraph[mcp]`, build a [`fastmcp`](https://gofastmcp.com) `Client`, and pass it as `client=` to `ReactAgent` or to a `ToolNode`. The tool list is fetched from the server before each LLM call, so new server tools show up without a restart.
- **Your own server:** 10xGraph ships no MCP server implementation. Write one with `fastmcp` (`FastMCP(name=...)`, `@mcp.tool()`, `mcp.run()`); any MCP client can then call it.
- **Transports:** stdio (the agent launches the server as a subprocess; best for local tools) or HTTP (streamable HTTP, or SSE on older servers; best for remote or long-running tools). The `Client` picks the transport from its argument: a command string, a URL, or an `{"mcpServers": {...}}` dict with per-server `url`, `headers` and `transport`.
- **MCP vs a plain function:** a function is simpler for a tool one Python agent uses. MCP fits when tools are shared across agents, frameworks, languages or applications, at the cost of running a server process.


### Model Context Protocol (MCP): code and diagrams

**How MCP works**

```
AI Agent (MCP Client)           MCP Server
        │                           │
        │─── list_tools() ─────────►│
        │◄── [tool1, tool2, ...]────│
        │                           │
        │─── call_tool(name, args) ─►│
        │◄── tool result ───────────│
```

**Using MCP tools in 10xGraph**

```python
from fastmcp import Client
from tenxgraph.prebuilt.agent import ReactAgent

# Connect to an MCP server. A command string starts it over stdio;
# a URL connects to a running HTTP server.
mcp_client = Client("python -m mcp_filesystem_server /data")

agent = ReactAgent(
    model="google/gemini-2.5-flash",
    tools=[],                 # local Python tools, if any
    client=mcp_client,        # MCP tools are discovered on top of them
    system_prompt=[{"role": "system", "content": "You can read files. Help the user."}],
)

app = agent.compile()
```

```python
from tenxgraph.core.graph import ToolNode

tool_node = ToolNode(tools=[], client=mcp_client)
```

**Running your own MCP server**

```python
from fastmcp import FastMCP

mcp = FastMCP(name="my-tools")

@mcp.tool()
def read_file(path: str) -> str:
    """Read a file at the given path."""
    with open(path) as f:
        return f.read()

@mcp.tool()
def list_files(directory: str) -> list[str]:
    """List files in a directory."""
    import os
    return os.listdir(directory)

if __name__ == "__main__":
    mcp.run()
```

**MCP transports**

```python
from fastmcp import Client

# stdio transport: the command string is launched as a subprocess
client = Client("node my-server.js")

# HTTP transport: point at a running server
client = Client("http://localhost:3000/mcp")

# Several servers at once, with per-server headers
client = Client({
    "mcpServers": {
        "github": {
            "url": "https://api.githubcopilot.com/mcp/",
            "headers": {"Authorization": "Bearer ..."},
            "transport": "streamable-http",
        },
    }
})
```

Related: [Use MCP tools](/docs/build/mcp) (also covers forwarding user context and filtering tools by tag), [MCP examples](/docs/build/mcp#example).


## Multi-agent orchestration

**Multi-agent orchestration is the practice of coordinating multiple AI agents, each with its own tools, expertise, and scope, so they collaborate on a shared goal through structured handoffs and explicit control flow.** Orchestration decides which agent handles what, when control passes between agents, and how results are combined.

- **Why more than one agent:** one agent with every tool shares one context window, loses focus, runs tool calls sequentially and uses an expensive model for simple subtasks. Specialists get scoped context and focused tools, can run in parallel, and can use cheaper models.
- **Patterns:** supervisor and specialists (the supervisor decomposes and delegates, and does no work itself); swarm (peers hand off directly, no central supervisor); parallel fan-out (a coordinator dispatches to several agents and an aggregator combines the results).
- **In 10xGraph:** `SupervisorTeamAgent(supervisor_model=..., workers={"RESEARCHER": WorkerConfig(agent=Agent(...), description=...)}, max_rounds=8)` builds the supervisor and routes by worker description. For explicit control, give an agent handoff tools from `create_handoff_tool("billing", "...")`: a call to `transfer_to_<name>` routes the graph to that node without running a tool body. `SwarmAgent` covers peer handoffs.
- **When to switch:** for most tasks under 10 tool calls a single ReAct agent is simpler. Move to multiple agents when you hit context limits, need parallel execution, or specialists have meaningfully different capabilities.

### Multi-agent orchestration: code and diagrams

**Supervisor + specialists**

```
User → Supervisor
           ├── Research agent (web search, summarize)
           ├── Code agent (write and run code)
           └── Writing agent (draft final output)
```

**Swarm (peer-to-peer handoffs)**

```
User → Customer support agent
           → (escalate) Billing agent
           → (technical) Engineering agent
```

**Parallel fan-out**

```
User query → Coordinator
    ├── Agent A (source 1)    ─┐
    ├── Agent B (source 2)    ─┤→ Aggregator → Final answer
    └── Agent C (source 3)    ─┘
```

**Supervisor pattern**

```python
# Supervisor routing to two specialist workers
from tenxgraph.core import Agent, ToolNode
from tenxgraph.prebuilt.agent import SupervisorTeamAgent, WorkerConfig


def search_web(query: str) -> str:
    """Search the web."""
    return f"Search results for: {query}"


def run_python(code: str) -> str:
    """Execute Python code in a sandbox."""
    return "Output: (execution result)"


team = SupervisorTeamAgent(
    supervisor_model="gemini-2.5-flash",
    workers={
        "RESEARCHER": WorkerConfig(
            agent=Agent(
                model="gemini-2.5-flash",
                provider="google",
                system_prompt=[{"role": "system", "content": "You are a research specialist."}],
                tool_node=ToolNode([search_web]),
            ),
            description="Searches the web and returns factual information.",
        ),
        "CODER": WorkerConfig(
            agent=Agent(
                model="gemini-2.5-flash",
                provider="google",
                system_prompt=[{"role": "system", "content": "You are a coding specialist."}],
                tool_node=ToolNode([run_python]),
            ),
            description="Writes and executes Python code.",
        ),
    },
    max_rounds=8,
)

app = team.compile()
```

**Explicit handoff between agents**

```python
# Triage agent that can hand off to a billing agent
from tenxgraph.core import Agent, StateGraph, ToolNode
from tenxgraph.core.state import AgentState
from tenxgraph.prebuilt.tools import create_handoff_tool
from tenxgraph.utils import END


def has_tool_calls(state: AgentState) -> bool:
    """Return True if the last message contains tool calls."""
    return bool(state.context and state.context[-1].tools_calls)


triage_tools = ToolNode([create_handoff_tool("billing", "Hand off billing questions.")])

triage_agent = Agent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[{"role": "system", "content": "Triage support requests. Hand off billing questions to billing."}],
    tool_node="triage_tools",
)

billing_agent = Agent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[{"role": "system", "content": "Handle billing questions."}],
)

graph = StateGraph()
graph.add_node("triage", triage_agent)
graph.add_node("triage_tools", triage_tools)
graph.add_node("billing", billing_agent)
graph.set_entry_point("triage")
graph.add_conditional_edges(
    "triage",
    lambda state: "triage_tools" if has_tool_calls(state) else END,
    {"triage_tools": "triage_tools", END: END},
)
graph.add_edge("billing", END)

app = graph.compile()
```

Related: [SupervisorTeamAgent](/docs/build/prebuilt/supervisor-team-agent), [SwarmAgent](/docs/build/prebuilt/swarm-agent), [Handoff between agents](/docs/build/multi-agent), [Multi-agent tutorial](/docs/build/multi-agent#patterns).


## Multi-tenancy

**Multi-tenancy means one deployment serves many organizations, called tenants, while each tenant's data stays invisible to the others.** If conversations, memories and files live in shared tables, one missing filter is enough to show one customer another's data. Agents read and write data every turn, across several stores, so the tenant boundary must hold everywhere and must come from the verified identity, never from a request field or model output.

In 10xGraph:

- **Tenant claims.** `auth.tenant_claims` names the token claims that identify the tenant, such as `org_id`. A token without them is rejected.
- **Tenant columns.** You declare matching columns on `PgCheckpointer` and `PgVectorStore`. Their values are filled only from the verified identity.
- **Reach.** A role's reach is `own`, `tenant` or `all`. `tenant` matches every user who shares the caller's tenant values.
- **Storage filtering.** Every query is filtered in storage, and data outside the caller's reach answers 404.
- **Row-level security.** Optional Postgres RLS enforces the same columns inside the database.

Multi-tenancy is not on by default. Declare the columns before you store tenant data, and backfill older rows.

Related: [Tenancy and access](/docs/serve/security/tenancy), [Multi-tenant data](/docs/serve/security/tenancy#tenant-data), [Auth and authorization](/docs/serve/security/auth), [Thread isolation](#thread-isolation).


## Prompt injection

**Prompt injection is text that makes a language model follow an attacker's instructions in place of the developer's.** The model reads your system prompt and the user's message as one stream of text, so "ignore all previous instructions" may work. OWASP lists it as LLM01 in its Top 10 for LLM applications.

- **Two forms.** Direct: the user types instructions to override your prompt, change the agent's role or reveal the system prompt. Indirect: the instructions sit in content the agent reads (a fetched web page, a retrieved document, an email, a tool result). Indirect is harder, because the agent trusts the tool it called.
- **Why it is dangerous for agents.** A tricked chatbot says something wrong; a tricked agent acts: sends a message, issues a refund, deletes a record, with whatever tools and permissions it has.
- **Defenses, layered.** Input validation; narrow tools with scope checks inside tools that change data; replay-safe, idempotent tools; human approval before risky tools; and identity taken only from the authenticated request, never from model output or message text.
- **In 10xGraph.** `PromptInjectionValidator` checks for excessive length, instruction overrides, role manipulation, system-prompt leakage requests, delimiter confusion and encoding tricks, and raises `ValidationError` before the model is called when `strict_mode` is on; register it with `register_default_validators`. Tool, MCP and RAG output is checked with an `after_invoke` callback that can check, edit or replace a result (and can reuse the validator). Graph-level checks go in a `GraphLifecycleHook`. Authorization is a separate layer: tools check access with the verified user.

Related: [Validate input and guard prompts](/docs/serve/security/protect-the-server#prompt-injection), [Security and validators](/docs/serve/security/protect-the-server), [What 10xGraph does not protect](/docs/serve/security#security-model), [Add human approval](/docs/build/human-approval#add-approval).

<a id="retrieval-augmented-generation"></a>

## Retrieval-augmented generation (RAG)

**Retrieval-Augmented Generation (RAG) is a pattern where an agent searches a knowledge base for documents relevant to the user's query and includes them in the LLM's context before generating a response.** It lets the agent answer about private data, real-time information, or document sets too large for the context window. It was introduced by Lewis et al. (Meta AI, 2020, arXiv:2005.11401).

- **Why it matters:** the model only knows its training data, and even a 1M-token window cannot hold a whole knowledge base. RAG retrieves only the relevant passages per query, from sources you can update at any time.
- **How it works:** embed the query, search the vector store for the top-K chunks, build a prompt with the chunks fenced as reference material (not instructions), and let the model answer grounded in them.
- **In 10xGraph:** the prebuilt `RAGAgent(store=..., agent=Agent(...), top_k=5, store_config=...)` adds retrieved chunks to the model request in a fenced reference block and never saves them into the thread ([how and why](/docs/build/prebuilt/rag-agent#how-it-works)). For a shared knowledge base, index and search with the same `user_id`, such as `system_user_id("knowledge_base")`, because `QdrantStore` filters by it. For full control, expose retrieval as a tool in a hand-built graph.
- **Vector stores:** `PgVectorStore` (`10xgraph[pgvector]`: vector, full-text or hybrid search in Postgres) and Qdrant (`10xgraph[qdrant]`: self-hosted or Qdrant Cloud).
- **RAG vs fine-tuning:** RAG updates in real time, keeps documents in your infrastructure, costs inference plus retrieval, and can cite sources. Fine-tuning needs retraining, bakes data into weights, has a high upfront cost, and suits style, format and domain reasoning. Most production systems use RAG for facts and optionally fine-tune for tone.

### Retrieval-augmented generation (RAG): code and diagrams

**How RAG works**

```
User query: "What is our refund policy?"
     │
     ▼
[Embed query] → vector representation
     │
     ▼
[Search vector store] → retrieve top-K relevant document chunks
     │                   e.g. ["Refund policy: 30-day window...", "Exceptions include..."]
     ▼
[Build prompt] → system prompt + user query, with the retrieved chunks
     │                fenced as reference material (not instructions)
     │
     ▼
[LLM generates answer] grounded in the retrieved documents
     │
     ▼
Response: "Our refund policy offers a 30-day window for..."
```

**Building a RAG agent with 10xGraph**

```python title="rag_agent.py"
import asyncio

from tenxgraph.core.graph.agent import Agent
from tenxgraph.core.state.message import Message
from tenxgraph.prebuilt.agent.rag import RAGAgent
from tenxgraph.storage import create_local_qdrant_store, system_user_id
from tenxgraph.storage.store.embedding import OpenAIEmbedding

# The knowledge base is shared data, so it is owned by the reserved system_user_id("knowledge_base").
# Search and indexing must use the same user_id, because QdrantStore filters by it.
CONFIG = {"user_id": system_user_id("knowledge_base")}

store = create_local_qdrant_store(
    path="./knowledge_base",
    embedding=OpenAIEmbedding(model="text-embedding-3-small"),
)


async def main():
    # Index a document chunk once; skip this step on later runs
    await store.astore(config=CONFIG, content="Returns are accepted within 30 days with a receipt.")

    rag = RAGAgent(
        store=store,
        agent=Agent(model="gpt-4o-mini", provider="openai"),
        top_k=5,
        store_config=CONFIG,  # passed to every store.asearch call
    )
    app = rag.compile()
    result = await app.ainvoke(
        {"messages": [Message.text_message("What is the refund policy?", role="user")]},
        config={"thread_id": "support-123"},
    )
    print(result["messages"][-1].text())


asyncio.run(main())
```

```python
from tenxgraph.core.graph import Agent, StateGraph, ToolNode
from tenxgraph.core.state import AgentState
from tenxgraph.utils import END

# Retrieval as a tool
def search_docs(query: str) -> str:
    """Search the knowledge base for relevant documents."""
    # Replace with your actual vector search implementation
    return "Relevant excerpt: Our return policy allows returns within 30 days."

tool_node = ToolNode([search_docs])
agent_node = Agent(
    model="gemini-2.5-flash",
    provider="google",
    tool_node=tool_node,
    system_prompt=[{
        "role": "system",
        "content": "Always search for relevant documents before answering. Cite what you find."
    }],
)

def route(state: AgentState) -> str:
    last = state.context[-1] if state.context else None
    if last and getattr(last, "tools_calls", None):
        return "RETRIEVE"
    return END

graph = StateGraph(AgentState)
graph.add_node("AGENT", agent_node)
graph.add_node("RETRIEVE", tool_node)
graph.add_conditional_edges("AGENT", route, {"RETRIEVE": "RETRIEVE", END: END})
graph.add_edge("RETRIEVE", "AGENT")
graph.set_entry_point("AGENT")

app = graph.compile()
```

Related: [RAGAgent](/docs/build/prebuilt/rag-agent), [RAG example](/docs/build/prebuilt/rag-agent#example), [Long-term memory example](/docs/build/memory#example), [Memory and store](/docs/build/memory).


## ReAct agent

**A ReAct agent (Reason + Act) is an AI agent that alternates between reasoning and acting: it calls tools, observes the results, and reasons again until it reaches a final answer.** It comes from "ReAct: Synergizing Reasoning and Acting in Language Models" by Yao et al. (2022, arXiv:2210.03629) and is the default architecture for most tool-calling agents. Models do better when they interleave reasoning with actions instead of planning everything up front.

- **The loop:** each cycle is a thought, an action and an observation. It ends when the model has enough to answer, or when the recursion limit is exceeded, which raises `GraphRecursionError`.
- **vs a plain LLM call:** one step, no tools, no lookups, stops after one response; a ReAct agent takes as many steps as it needs.
- **In 10xGraph:** `ReactAgent(model=..., tools=[...])` builds the loop. By hand, it is an `Agent` node and a `ToolNode` joined by a conditional edge: if the last assistant message has `tools_calls`, route to the tool node, otherwise to `END`, with an edge from the tool node back to the agent. Point `10xgraph.json` at the compiled app and run `10xgraph dev` to serve it with REST and NDJSON streaming.
- **When to use it:** the task needs external lookups, the number of tool calls is unknown, or the plan must adapt to intermediate results. Not when you need a guaranteed sequence (use a fixed graph), a specific output schema (`StructuredOutputAgent`), or several specialized agents (`SupervisorTeamAgent` or `SwarmAgent`).

Never pass model output to `eval()`: do arithmetic in a typed tool function.

### ReAct agent: code and diagrams

**How the ReAct loop works**

```
User input
    ↓
[Reason] LLM thinks: "I need the weather in Tokyo. I'll call get_weather."
    ↓
[Act]    Agent calls: get_weather(city="Tokyo")
    ↓
[Observe] Result: "22°C, sunny"
    ↓
[Reason] LLM thinks: "I have the answer. I can now respond."
    ↓
Final answer to user
```

**Build a ReAct agent in Python**

```python
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.core.state import AgentState, Message

def get_stock_price(ticker: str) -> str:
    """Get the current stock price for a ticker symbol."""
    # Replace with a real API call
    prices = {"AAPL": "182.50", "GOOG": "175.30", "MSFT": "420.10"}
    return f"${prices.get(ticker.upper(), 'not found')}"

def multiply(a: float, b: float) -> float:
    """Multiply two numbers."""
    return a * b

# Never pass model output to eval(): do the arithmetic in a typed function like this one.

agent = ReactAgent(
    model="google/gemini-2.5-flash",
    system_prompt=[{"role": "system", "content": "You are a financial assistant. Use tools to look up real data."}],
    tools=[get_stock_price, multiply],
)

app = agent.compile()

result = app.invoke(
    {"messages": [Message.text_message("What is 100 shares of AAPL worth?")]},
    config={"thread_id": "finance-1", "recursion_limit": 10},
)
print(result["messages"][-1].text())
# Agent will: call get_stock_price("AAPL") → get $182.50
# Then call: multiply(182.50, 100) → get 18250.0
# Then respond: "100 shares of AAPL are worth $18,250."
```

**Building a ReAct agent with a custom graph**

```python
from tenxgraph.core.graph import Agent, StateGraph, ToolNode
from tenxgraph.core.state import AgentState, Message
from tenxgraph.utils import END

tools = [get_stock_price, multiply]
tool_node = ToolNode(tools)

agent_node = Agent(
    model="google/gemini-2.5-flash",
    system_prompt=[{"role": "system", "content": "Financial assistant."}],
    tool_node="TOOLS",
)

def route(state: AgentState) -> str:
    last = state.context[-1] if state.context else None
    if last and getattr(last, "tools_calls", None) and last.role == "assistant":
        return "TOOLS"
    return END

graph = StateGraph(AgentState)
graph.add_node("AGENT", agent_node)
graph.add_node("TOOLS", tool_node)
graph.add_conditional_edges("AGENT", route, {"TOOLS": "TOOLS", END: END})
graph.add_edge("TOOLS", "AGENT")
graph.set_entry_point("AGENT")

app = graph.compile()
```

**Serving a ReAct agent**

```json title="10xgraph.json"
{
  "agent": "graph.agent:app",
  "env": ".env"
}
```

```bash
10xgraph dev
```

Related: [ReactAgent](/docs/build/prebuilt/react-agent), [Quickstart](/docs/get-started/first-agent), [Multi-agent orchestration](#multi-agent-orchestration).


## State graph

**A state graph is a graph-based model for AI agent workflows where nodes represent discrete processing steps (an LLM call, a tool execution, a validation step) and edges define how typed state moves between them.** State flows into a node, is transformed, and continues to the next node as routing decides. Every transition is a named node or edge you can test on its own.

- **Why graphs:** agents need cycles (back to the reasoning step after each tool call), conditional branching (on what the model decided) and state passed without globals. Graphs give back-edges, conditional edges and typed state objects.
- **Parts:** nodes (functions that take state and return updates), edges (direct connections), and conditional edges (routing functions that return the next node's name). In the ReAct shape, `add_edge("TOOLS", "AGENT")` is the back-edge that creates the cycle.
- **State:** `AgentState` holds `context` (the list of `Message` objects) and `context_summary`; subclass it to add fields such as `search_results: list[str] = Field(default_factory=list)`. `context` uses a reducer that appends, so a node returns only what it adds.
- **vs alternatives:** state graphs (10xGraph, LangGraph) make control flow explicit and every transition traceable. Role-based crews (CrewAI) hide routing in the process; conversation-driven systems (AutoGen) let the model pick the next speaker; a raw while loop is custom code. State graphs trade some flexibility for debuggability.


### State graph: code and diagrams

**Anatomy of a state graph**

```
     ┌──────────────┐
     │  AGENT node  │◄─────────────┐
     │ (LLM call)   │              │
     └──────┬───────┘              │
            │                      │
     conditional edge              │
      (has tool calls?)            │
            │                      │
     ┌──────▼───────┐              │
     │  TOOLS node  ├──────────────┘
     │ (run tools)  │   back-edge
     └──────────────┘
            │
           END (when no tool calls)
```

**Building a state graph with 10xGraph**

```python
from tenxgraph.core.graph import Agent, StateGraph, ToolNode
from tenxgraph.core.state import AgentState, Message
from tenxgraph.utils import END

# Define tools
def search(query: str) -> str:
    """Search the web."""
    return f"Results for: {query}"

def multiply(a: float, b: float) -> float:
    """Multiply two numbers."""
    return a * b

# Never pass model output to eval(): do the arithmetic in a typed function like this one.

# Create nodes
tool_node = ToolNode([search, multiply])
agent_node = Agent(
    model="google/gemini-2.5-flash",
    system_prompt=[{"role": "system", "content": "Helpful assistant. Use tools when needed."}],
    tool_node="TOOLS",
)

# Define routing logic
def route(state: AgentState) -> str:
    last = state.context[-1] if state.context else None
    if last and getattr(last, "tools_calls", None) and last.role == "assistant":
        return "TOOLS"
    return END

# Build the graph
graph = StateGraph(AgentState)
graph.add_node("AGENT", agent_node)
graph.add_node("TOOLS", tool_node)
graph.add_conditional_edges("AGENT", route, {"TOOLS": "TOOLS", END: END})
graph.add_edge("TOOLS", "AGENT")   # back-edge creates the cycle
graph.set_entry_point("AGENT")

app = graph.compile()
```

**State**

```python
from tenxgraph.core.state import AgentState, Message

# AgentState is the built-in state class
# It includes: context (the list of Message objects) and context_summary
# You can extend it with custom fields:

from tenxgraph.core.state import AgentState
from pydantic import Field

class MyState(AgentState):
    user_id: str = ""
    search_results: list[str] = Field(default_factory=list)
```

Related: [StateGraph](/docs/build/graphs), [Build a graph](/docs/build/graphs#build-a-graph), [Use custom state](/docs/build/graphs#custom-state), [10xGraph vs LangGraph](/docs/compare/10xgraph-vs-langgraph).


## Thread isolation

**Thread isolation means each user can read and run only the conversation threads they own.** If any signed-in user could name any thread id, anyone who learns or guesses an id could read another person's messages or continue their conversation. Threads hold private data and steer later turns, so the check has to happen on the server, not in the browser.

- **Ownership:** a first request without a thread id creates the thread, and the caller's `user_id` becomes its owner, which never changes. Every later request reads the thread through the caller's scope: running (invoke and stream), stopping a run, and reading, changing or deleting state and messages. To anyone else the thread does not exist, and the server answers `404` before the graph runs.
- **Server-created ids:** with `runs.thread_ids` set to `server` (the default), only the server creates thread ids, so users cannot collide on an id or claim one before its owner. A request naming an id the server did not create gets `404`.
- **In 10xGraph:** in `10xgraph-api`, whenever auth is configured every storage query is filtered by the caller's reach (`own` unless a role says otherwise). It is object-level and fails closed: a foreign thread, message, memory, file or run answers 404. The checkpointer stores the owner with the thread, and `PgCheckpointer` scopes reads by user (`enforce_user_isolation`). Reach `tenant` or `all` widens reads, lists and deletes only; runs and writes stay on the caller's own threads.
- **Not a substitute for permissions:** isolation answers "whose thread is this", permissions answer "what may this role do". Use both.

Try it with two tokens and `curl` in [the quickstart auth section](/docs/get-started/first-agent).

Related: [Security model](/docs/serve/security#security-model), [Auth and authorization](/docs/serve/security/auth), [Checkpointing and threads](/docs/serve/data/checkpointing), [Test before production](/docs/testing/before-production).

## Related

- [Compare frameworks](/docs/compare): 10xGraph vs LangGraph, CrewAI, AutoGen, Google ADK
- [Get started with 10xGraph](/docs/get-started): build your first agent in Python
- [Prebuilt agents](/docs/build/prebuilt/react-agent): ReactAgent, RAGAgent, SwarmAgent, and more
