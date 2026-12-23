# Merge checklist

Every H2 below must still be covered in the target page after the merge.

## /docs/client  (src/content/docs/client/index.md)

- [ ] `src/content/docs/client/create-client.md` → `#create-the-client` — Create and configure the client
  - [ ] Prerequisites
  - [ ] Install the package
  - [ ] Create your first client instance
  - [ ] Authentication strategies
  - [ ] Tuning timeout and debugging
  - [ ] Verify the connection and server state
  - [ ] Complete configuration reference
  - [ ] WebSocket support on Node 20
  - [ ] Change the token at runtime
  - [ ] Sharing the client across your application
  - [ ] Troubleshooting connection issues
  - [ ] What's next
- [ ] `src/content/docs/client/secure-your-frontend.md` → `#secure-your-frontend` — Secure your frontend
  - [ ] What the server already enforces
  - [ ] Rule 1: no server secret in the browser
  - [ ] Rule 2: WebSocket authentication
  - [ ] Rule 3: remote tools run in the browser, so their results are input
  - [ ] Handling error responses
  - [ ] Checklist
  - [ ] Next steps

## /docs/client/invoke-and-stream  (src/content/docs/client/invoke-and-stream.md)

- [ ] `src/content/docs/client/error-handling.md` → `#errors` — Error handling
  - [ ] Which error to catch
  - [ ] Catching errors
  - [ ] Show and log an error
  - [ ] Retrying transient errors
  - [ ] Rate limits (429)
  - [ ] Streaming errors
  - [ ] Graph and node errors
  - [ ] Debugging and logging
  - [ ] Related pages
- [ ] `src/content/docs/client/stream-responses.md` → `#stream` — Stream responses
  - [ ] Prerequisites
  - [ ] Core concepts
  - [ ] Start a stream
  - [ ] Filter for message chunks
  - [ ] Differentiate partial and complete messages
  - [ ] Use a persistent thread
  - [ ] Receive state updates
  - [ ] WebSocket streaming with wsStream()
  - [ ] Error handling
  - [ ] Variations
  - [ ] Common errors and fixes
  - [ ] Next steps

## /docs/client/tools-and-approval  (src/content/docs/client/tools-and-approval.md)

- [ ] `src/content/docs/client/graph-utilities.md` → `#human-in-the-loop` — Graph utilities and human-in-the-loop
  - [ ] Prerequisites
  - [ ] graph()
  - [ ] graphTools()
  - [ ] graphStateSchema()
  - [ ] observability()
  - [ ] stopGraph()
  - [ ] fixGraph()
  - [ ] Human-in-the-loop: detect and answer a pause
  - [ ] Common errors and debugging

## /docs/client/media  (src/content/docs/client/media.md)

- [ ] `src/content/docs/client/realtime-audio.md` → `#realtime-audio` — Build a realtime audio conversation
  - [ ] Prerequisites
  - [ ] The audio contract
  - [ ] Step 1: Build a PCM16 player
  - [ ] Step 2: Capture the microphone as PCM16 at 16 kHz
  - [ ] Step 3: Open the realtime session
  - [ ] Step 4: Implement push-to-talk (manual turn-taking)
  - [ ] Step 5: Display live transcripts
  - [ ] Step 6: Handle interruption and cleanup
  - [ ] Step 7: Check if the agent supports realtime audio
  - [ ] Reference implementation
  - [ ] Troubleshooting common issues
  - [ ] Next steps

## /docs/client/threads-and-memory  (src/content/docs/client/threads-and-memory.md)

- [ ] `src/content/docs/client/use-memory-api.md` → `#memory` — Use the memory API
  - [ ] Prerequisites
  - [ ] Store a memory
  - [ ] Search memories to build context
  - [ ] Build an agent that uses memory
  - [ ] Organize memories with types and categories
  - [ ] Retrieve and update a specific memory
  - [ ] Advanced search options
  - [ ] List and manage memory lifecycle
  - [ ] Common errors and fixes
  - [ ] Next step

## /docs/compare  (src/content/docs/compare/index.md)

- [ ] `src/content/docs/compare/10xgraph-vs-autogen.mdx` → `#autogen` — 10xGraph vs Microsoft AutoGen: Python Compared
  - [ ] Production layer compared
  - [ ] Why teams choose 10xGraph over AutoGen for production
  - [ ] A planner and coder loop in 10xGraph
  - [ ] When you want agents that converse
  - [ ] Persistence and resumable threads
  - [ ] Serving as an API
  - [ ] TypeScript client
  - [ ] Migrating from AutoGen
  - [ ] Where AutoGen is the better choice
  - [ ] Weak spots of 10xGraph
  - [ ] Sources
  - [ ] Next steps
- [ ] `src/content/docs/compare/10xgraph-vs-crewai.mdx` → `#crewai` — 10xGraph vs CrewAI: Graphs vs Role-Based Crews
  - [ ] Production layer compared
  - [ ] Why teams move from CrewAI to 10xGraph
  - [ ] A two-agent flow in 10xGraph
  - [ ] Hierarchical and delegated patterns
  - [ ] Serving as an API
  - [ ] Migrating from CrewAI to 10xGraph
  - [ ] Where CrewAI is the better choice
  - [ ] Weak spots of 10xGraph
  - [ ] Sources
  - [ ] Next steps
- [ ] `src/content/docs/compare/10xgraph-vs-google-adk.mdx` → `#google-adk` — 10xGraph vs Google ADK: Open-Source Alternative
  - [ ] Production layer compared
  - [ ] Why teams choose 10xGraph over ADK
  - [ ] A support agent in 10xGraph on Gemini
  - [ ] Workflow patterns
  - [ ] Sessions and threads
  - [ ] Serving as an API
  - [ ] TypeScript client
  - [ ] Migrating from Google ADK
  - [ ] Where Google ADK is the better choice
  - [ ] Weak spots of 10xGraph
  - [ ] Sources
  - [ ] Next steps
- [ ] `src/content/docs/compare/10xgraph-vs-llamaindex-agents.mdx` → `#llamaindex-agents` — 10xGraph vs LlamaIndex Agents: Runtime vs RAG
  - [ ] Production layer compared
  - [ ] Why teams pair LlamaIndex with 10xGraph, or switch
  - [ ] Using 10xGraph with LlamaIndex
  - [ ] Persistence and threads
  - [ ] Serving as an API
  - [ ] Calling from TypeScript
  - [ ] Migrating from LlamaIndex Agents
  - [ ] Where LlamaIndex is the better choice
  - [ ] Weak spots of 10xGraph
  - [ ] Sources
  - [ ] Next steps

## /docs/build/agents  (src/content/docs/build/agents.md)

- [ ] `src/content/docs/concepts/agents-and-tools.md` → `#agents-and-tools` — Agents and Tools
  - [ ] Why Agent exists
  - [ ] Agent
  - [ ] ToolNode
  - [ ] Tool errors
  - [ ] The `@tool` decorator
  - [ ] The ReAct loop pattern
  - [ ] Passing tool_node by name
  - [ ] Related concepts
- [ ] `src/content/docs/examples/structured-output.mdx` → `#structured-output-example` — Structured Output with Pydantic in 10xGraph Agents
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Using a different model
  - [ ] Next steps
- [ ] `src/content/docs/guides/structured-output.md` → `#structured-output` — Structured output
  - [ ] Prerequisites
  - [ ] Approach 1: Agent with output_schema
  - [ ] Approach 2: StructuredOutputAgent (guaranteed validation)
  - [ ] Common errors and fixes
  - [ ] What's next
  - [ ] Run it in production

## /docs/serve/data  (src/content/docs/serve/data/index.md)

- [ ] `src/content/docs/concepts/cache-store.md` → `#cache-store` — Cache store
  - [ ] What it holds
  - [ ] Memory, Redis or custom
  - [ ] When the store fails
  - [ ] Next steps

## /docs/build  (src/content/docs/build/index.md)

- [ ] `src/content/docs/concepts/choosing-a-building-block.md` → `#choose-a-building-block` — Choosing a building block
  - [ ] The three levels
  - [ ] Prebuilt agents
  - [ ] The Agent node in a custom graph
  - [ ] Function nodes
  - [ ] Combine function nodes and an Agent node
  - [ ] Decision flow
  - [ ] Related pages
- [ ] `src/content/docs/guides/index.md` → `#task-guides` — Build agents
  - [ ] Six most common tasks
  - [ ] How guides are organized

## /docs/build/dependency-injection  (src/content/docs/build/dependency-injection.md)

- [ ] `src/content/docs/concepts/extensibility.md` → `#extension-points` — Extension points
  - [ ] Extension points at a glance
  - [ ] Common extension pattern
  - [ ] Storage extension points
  - [ ] Agent and LLM extension
  - [ ] ID generation
  - [ ] API and server extension
  - [ ] Event stream extension
  - [ ] Validation and evaluation extension
  - [ ] What's next
- [ ] `src/content/docs/examples/dependency-injection.mdx` → `#example` — Dependency Injection in 10xGraph Agents with InjectQ
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Next steps
- [ ] `src/content/docs/guides/use-dependency-injection.md` → `#how-to` — How to use dependency injection
  - [ ] What a tool or node receives
  - [ ] Step 1: Access the container and register a service
  - [ ] Step 2: Inject into a node function
  - [ ] Step 3: Inject into a tool function
  - [ ] Step 4: Create and use a scoped container
  - [ ] Step 5: Refresh injected values on each call
  - [ ] Step 6: Read values from the container inside a node
  - [ ] Complete example
  - [ ] Common patterns and errors
  - [ ] Run it in production
  - [ ] Next steps

## /docs/serve/data/checkpointing  (src/content/docs/serve/data/checkpointing.md)

- [ ] `src/content/docs/concepts/memory.mdx` → `#hot-and-cold-state` — Hot and cold state: how PgCheckpointer stores threads
  - [ ] The two-layer model
  - [ ] The write path: durable first, then cache
  - [ ] The read path: cache-aware with atomic fallback
  - [ ] Versions and optimistic concurrency control
  - [ ] History pruning and bounded growth
  - [ ] Database schema and table structure
  - [ ] User isolation and scoping
  - [ ] Related concepts
- [ ] `src/content/docs/examples/persistence.mdx` → `#example` — Persist Agent Conversations with SQLite, PostgreSQL and Redis Checkpointers in 10xGraph
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Using a different model
  - [ ] Next steps
- [ ] `src/content/docs/guides/durability-and-concurrency.md` → `#durability-and-concurrency` — Durability and concurrency
  - [ ] Optimistic concurrency and StaleStateError
  - [ ] Per-step durable checkpoints
  - [ ] Run it in production
- [ ] `src/content/docs/guides/set-up-checkpointing.md` → `#set-up` — Set up checkpointing
  - [ ] Choose a checkpointer
  - [ ] InMemoryCheckpointer: development
  - [ ] SqliteCheckpointer: client-side agents
  - [ ] PgCheckpointer: production
  - [ ] Verify it works
  - [ ] Run it in production
  - [ ] Next steps
- [ ] `src/content/docs/integrations/postgres-and-redis.md` → `#postgres-and-redis` — Postgres and Redis checkpointing
  - [ ] How the two layers divide the work
  - [ ] Install the extra
  - [ ] Run Postgres and Redis locally
  - [ ] Create a checkpointer and resume a thread
  - [ ] Schema
  - [ ] Sizing
  - [ ] Pooling and concurrency
  - [ ] Multi-tenant scoping
  - [ ] Backups and recovery
  - [ ] Maintenance and cleanup
  - [ ] Common issues
  - [ ] Related pages

## /docs/build/tools  (src/content/docs/build/tools.md)

- [ ] `src/content/docs/concepts/remote-tools.md` → `#remote-tools` — Remote Tools
  - [ ] How remote tools work
  - [ ] Two ways to declare remote tools
  - [ ] Registering handlers on the client
  - [ ] Per-run client tools
  - [ ] Execution flow
  - [ ] When to use remote tools
  - [ ] Security
  - [ ] Related concepts and recipes
- [ ] `src/content/docs/examples/safe-file-and-web-tools.md` → `#keep-tools-in-bounds` — File and web tools that stay in bounds
  - [ ] The agent
  - [ ] File tools: a fixed root with deny rules
  - [ ] Web tool: public hosts only, then your own list
  - [ ] Media policy: which URLs the server downloads
  - [ ] What this shows
- [ ] `src/content/docs/examples/tools.mdx` → `#example` — Tools in 10xGraph - @tool Decorator, Injected Params, ToolResult and Remote Tools
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Next steps
- [ ] `src/content/docs/guides/emit-tool-progress.md` → `#tool-progress` — Emit tool progress updates
  - [ ] Setup: Declare emit Parameter
  - [ ] Example 1: Simple Progress Updates
  - [ ] Full Graph Example
  - [ ] See also
  - [ ] Run it in production
- [ ] `src/content/docs/guides/harness-recipes.md` → `#harness-recipes` — Harness recipes
  - [ ] Tool search for large tool sets
  - [ ] Save large tool results to a file
  - [ ] Todo and notes
  - [ ] Long runs: checkpoints and resume
  - [ ] Related pages
- [ ] `src/content/docs/guides/prebuilt-tools.md` → `#prebuilt-tools` — Use prebuilt tools
  - [ ] Hand off between agents
  - [ ] Memory tools
  - [ ] Deprecated tools
- [ ] `src/content/docs/server/remote-tools.md` → `#remote-tools-over-the-api` — Remote tools
  - [ ] Why remote tools
  - [ ] Declaring remote tools in 10xgraph.json
  - [ ] How remote tools reach the graph
  - [ ] Setting up the client
  - [ ] Validation and constraints
  - [ ] Troubleshooting
  - [ ] Related pages

## /docs/serve  (src/content/docs/serve/index.md)

- [ ] `src/content/docs/concepts/serving-agents.md` → `#how-serving-works` — Serving Agents
  - [ ] How the server loads and runs your graph
  - [ ] Configuration: `10xgraph.json`
  - [ ] Request flow
  - [ ] Authentication and authorization
  - [ ] Rate limiting
  - [ ] Dependency injection
  - [ ] Production deployment
  - [ ] What's next

## /docs/build/graphs  (src/content/docs/build/graphs.mdx)

- [ ] `src/content/docs/concepts/state-and-messages.md` → `#state-and-messages` — State and Messages
  - [ ] AgentState
  - [ ] Message
  - [ ] Content blocks
  - [ ] ToolResult: tools that update state
  - [ ] How context accumulates across turns
  - [ ] Keep context within the model window
  - [ ] Related concepts
- [ ] `src/content/docs/examples/graph-basics.mdx` → `#example` — 10xGraph StateGraph Basics - Custom State, Routing and Command
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Next steps
- [ ] `src/content/docs/guides/build-a-graph.md` → `#build-a-graph` — Build a graph
  - [ ] Prerequisites
  - [ ] Import the essentials
  - [ ] Define your tools
  - [ ] Create a ToolNode
  - [ ] Create an Agent node
  - [ ] Build and wire the graph
  - [ ] Compile
  - [ ] Run the graph
  - [ ] Run config: thread_id, user_id, and more
  - [ ] Handle tool errors
  - [ ] Conditional routing patterns
  - [ ] Complete example
  - [ ] Run it in production
  - [ ] Next steps
- [ ] `src/content/docs/guides/use-custom-nodes.md` → `#custom-nodes` — Write custom nodes
  - [ ] Minimal node
  - [ ] Auto-injected parameters
  - [ ] Return types
  - [ ] Calling an LLM yourself
  - [ ] Requesting framework services via InjectQ
  - [ ] Async nodes
  - [ ] Dynamic routing with Command
  - [ ] Complete example
  - [ ] Run it in production
  - [ ] Next steps
- [ ] `src/content/docs/guides/use-custom-state.md` → `#custom-state` — Use custom state
  - [ ] Built-in fields
  - [ ] Step 1: Define a custom state class
  - [ ] Step 2: Pass your state class to StateGraph
  - [ ] Step 3: Read and update custom fields in nodes
  - [ ] Step 4: Use custom fields in system prompts
  - [ ] Step 5: Pass initial values at invocation
  - [ ] What clients can write through the API
  - [ ] Reducers: combining concurrent updates
  - [ ] Complete example
  - [ ] Common errors and fixes
  - [ ] Run it in production
  - [ ] Next steps
- [ ] `src/content/docs/guides/visualize-a-graph.md` → `#visualize-a-graph` — Visualize a graph
  - [ ] Inspect the graph locally
  - [ ] Retrieve the graph from the API server
  - [ ] Render the graph as a diagram
  - [ ] Run it in production
  - [ ] Next steps

## /docs/build/routing-and-callbacks  (src/content/docs/build/routing-and-callbacks.md)

- [ ] `src/content/docs/examples/callbacks.mdx` → `#example` — Callbacks, Validators and Lifecycle Hooks in 10xGraph
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Using a different model
  - [ ] Next steps
- [ ] `src/content/docs/guides/use-callbacks.md` → `#callbacks` — Use Callbacks and Hooks
  - [ ] Prerequisites
  - [ ] Callbacks vs lifecycle hooks: when to use each
  - [ ] Step 1: Set up a callback manager
  - [ ] Step 2: Add invocation-level callbacks
  - [ ] Step 3: Add graph-level lifecycle hooks
  - [ ] Step 4: Run your graph and observe
  - [ ] Complete example: compliance audit trail
  - [ ] Common errors and fixes
  - [ ] Variations and options
  - [ ] Run it in production
  - [ ] Related pages

## /docs/build/context  (src/content/docs/build/context.md)

- [ ] `src/content/docs/examples/context-management.mdx` → `#example` — Context Window Management for Python AI Agents - Trim and Summarize with 10xGraph
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Using a different model
  - [ ] Next steps
- [ ] `src/content/docs/guides/use-context-manager.md` → `#context-manager` — Manage conversation context
  - [ ] Prerequisites
  - [ ] Option 1: MessageContextManager (trimming)
  - [ ] Option 2: SummaryContextManager (compression)
  - [ ] Custom context managers
  - [ ] Verify trimming
  - [ ] Common errors and fixes
  - [ ] Run it in production
  - [ ] Next steps

## /docs/testing/evaluation  (src/content/docs/testing/evaluation.md)

- [ ] `src/content/docs/examples/evaluation.mdx` → `#example` — Evaluate a 10xGraph Agent with Trajectory and LLM Judge Criteria
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Next steps
- [ ] `src/content/docs/testing/criteria.md` → `#criteria` — Evaluation Criteria
  - [ ] No-LLM criteria
  - [ ] LLM-judge criteria
  - [ ] CriterionConfig reference
  - [ ] EvalConfig, combining criteria
  - [ ] Enabling and disabling criteria
  - [ ] Next steps
- [ ] `src/content/docs/testing/eval-sets.md` → `#eval-sets` — Building Eval Sets
  - [ ] Creating eval sets with EvalSetBuilder
  - [ ] Persisting eval sets to files
  - [ ] Constructing eval cases directly
  - [ ] Understanding the data model
  - [ ] Common patterns
  - [ ] Next steps
- [ ] `src/content/docs/testing/presets.md` → `#presets` — Evaluation Presets and Configuration
  - [ ] Quick decisions
  - [ ] EvalPresets factory methods
  - [ ] EvalConfig class-method presets
  - [ ] Save and load configurations
  - [ ] Build custom configuration from scratch
  - [ ] Choosing a strategy for your agent
  - [ ] Configuration reference
  - [ ] Next steps

## /docs/serve/deploy  (src/content/docs/serve/deploy/index.md)

- [ ] `src/content/docs/examples/graceful-shutdown.mdx` → `#graceful-shutdown-example` — Graceful Shutdown for a Python AI Agent Service with 10xGraph
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Kubernetes and Docker
  - [ ] Full code
  - [ ] Expected output
  - [ ] Using a different model
  - [ ] Next steps
- [ ] `src/content/docs/guides/configure-id-generator.md` → `#id-generators` — Configure ID generators
  - [ ] What the generator makes
  - [ ] Quick start: use a built-in generator
  - [ ] On the API server
  - [ ] Write a custom generator
  - [ ] Run it in production
- [ ] `src/content/docs/guides/graceful-shutdown.md` → `#graceful-shutdown` — Graceful shutdown
  - [ ] Close the graph with aclose()
  - [ ] Cancelled and crashed runs
  - [ ] Complete example
  - [ ] Integration with the API server
  - [ ] Run it in production
  - [ ] Related pages
- [ ] `src/content/docs/server/deploy.mdx` → `#docker-and-kubernetes` — Deploy with Docker and Kubernetes
  - [ ] Which flags does build take?
  - [ ] What files does it generate?
  - [ ] Run it with Docker Compose
  - [ ] Production environment settings
- [ ] `src/content/docs/server/kubernetes.md` → `#kubernetes` — Deploy on Kubernetes
  - [ ] The problem: long runs and short timeouts
  - [ ] Generate the manifest
  - [ ] Customize before applying
  - [ ] Apply and verify
  - [ ] Scaling horizontally
  - [ ] Troubleshooting deployments
  - [ ] Related

## /docs/build/human-approval  (src/content/docs/build/human-approval.md)

- [ ] `src/content/docs/examples/human-approval-over-api.md` → `#over-the-api` — Human approval over the API
  - [ ] The graph
  - [ ] 1. Start a run and read the open request
  - [ ] 2. Resume
  - [ ] 3. The errors, as the server returns them
  - [ ] What this shows
- [ ] `src/content/docs/examples/human-in-the-loop.mdx` → `#example` — Human-in-the-Loop Approval with interrupt() in a Python AI Agent (10xGraph)
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Using a different model
  - [ ] Next steps
- [ ] `src/content/docs/guides/add-human-approval.md` → `#add-approval` — Add human approval with interrupt()
  - [ ] Overview
  - [ ] Basic example: Tool approval
  - [ ] Running the graph until the pause
  - [ ] Resuming the execution
  - [ ] Keep side effects after the pause
  - [ ] Using `interrupt()` over the REST API
  - [ ] Integration with AG-UI and CopilotKit
  - [ ] Who is allowed to approve
  - [ ] Troubleshooting
  - [ ] Run it in production
  - [ ] See also

## /docs/build/memory  (src/content/docs/build/memory.md)

- [ ] `src/content/docs/examples/long-term-memory.mdx` → `#example` — Long-Term Agent Memory with Postgres and Qdrant in 10xGraph
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Using a different model
  - [ ] Next steps
- [ ] `src/content/docs/guides/prebuilt/memory-tools.md` → `#memory-tools` — Memory Tools
  - [ ] Which tool to use
  - [ ] How memory works
  - [ ] `user_memory_tool`, user-scoped memory via Agent config
  - [ ] `agent_memory_tool`, read-only application-wide memory
  - [ ] Vector store
  - [ ] Run it in production
  - [ ] Related pages
- [ ] `src/content/docs/guides/use-memory-store.md` → `#set-up-a-store` — How to use the memory store
  - [ ] Choose a store
  - [ ] Setting up QdrantStore
  - [ ] Setting up PgVectorStore
  - [ ] Embeddings
  - [ ] Connecting the store to your graph
  - [ ] Agent-level memory with MemoryConfig
  - [ ] Complete example: memory-aware customer support agent
  - [ ] How to verify it worked
  - [ ] Run it in production
  - [ ] Next steps
- [ ] `src/content/docs/guides/use-pgvector-store.md` → `#pgvectorstore` — How to use PgVectorStore
  - [ ] Requirements
  - [ ] Create the store
  - [ ] Constructor options
  - [ ] Text-only store
  - [ ] Search strategies
  - [ ] Settings at three levels
  - [ ] Embedding fallback and backfill
  - [ ] Table layout
  - [ ] Next steps

## /docs/build/mcp  (src/content/docs/build/mcp.md)

- [ ] `src/content/docs/examples/mcp.mdx` → `#example` — MCP Tools in a Python AI Agent with 10xGraph
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Using a different model
  - [ ] Next steps
- [ ] `src/content/docs/examples/mcp-github.mdx` → `#github-mcp-server` — GitHub MCP Server with a 10xGraph Agent
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Using a different model
  - [ ] Next steps
- [ ] `src/content/docs/examples/mcp-xquik.mdx` → `#xquik-mcp-server` — Xquik MCP Server with a 10xGraph Agent
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Next steps

## /docs/build/multi-agent  (src/content/docs/build/multi-agent.md)

- [ ] `src/content/docs/examples/multi-agent.mdx` → `#patterns` — Multi-Agent Patterns in Python with 10xGraph
  - [ ] What you will build
  - [ ] Which pattern when
  - [ ] Which agent uses which model
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Using a different model
  - [ ] Next steps

## /docs/serve/security/tenancy  (src/content/docs/serve/security/tenancy.md)

- [ ] `src/content/docs/examples/multi-user-isolation.md` → `#example` — Two users, one server, no shared threads
  - [ ] The agent and the config
  - [ ] Two users
  - [ ] What Bob gets
  - [ ] Where the guarantee comes from
  - [ ] What this shows
- [ ] `src/content/docs/guides/multi-tenant-data.mdx` → `#tenant-data` — Multi-tenant data
  - [ ] Tenant columns and extra columns
  - [ ] Where the values come from
  - [ ] Declare the same columns on the checkpointer and the store
  - [ ] Reach
  - [ ] Filters
  - [ ] Native row-level security
  - [ ] Backfill old rows
  - [ ] Add tenant columns to a `PgVectorStore` table that has data
  - [ ] Setup on a table that is in use
  - [ ] Uploaded files
  - [ ] RAGAgent and tenant stores
  - [ ] Contains search with `pg_trgm`
  - [ ] Next steps

## /docs/build/media  (src/content/docs/build/media.md)

- [ ] `src/content/docs/examples/multimodal.mdx` → `#example` — Multimodal Agents in 10xGraph - Image, Document, Audio and Video Input
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Which provider takes which media
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Next steps
- [ ] `src/content/docs/examples/realtime-audio.mdx` → `#realtime-audio-example` — Realtime Voice Agent with Gemini Live in 10xGraph (Python)
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Next steps
- [ ] `src/content/docs/guides/send-media.md` → `#send-media` — Send media to models
  - [ ] Content blocks and MediaRef
  - [ ] Example 1: Image from a public URL
  - [ ] Control which URLs the server downloads
  - [ ] Example 2: Inline base64 for small media
  - [ ] Example 3: Media store for reusable references
  - [ ] Audio and documents
  - [ ] Configure media with MultimodalConfig
  - [ ] Media store backends
  - [ ] Pitfalls
  - [ ] Run it in production
  - [ ] Related pages
- [ ] `src/content/docs/guides/use-realtime-audio.md` → `#realtime-audio` — How to build a realtime audio agent
  - [ ] Install
  - [ ] Audio format
  - [ ] Quick start: WAV file in, WAV file out
  - [ ] Building an AudioAgent
  - [ ] Driving a session with arealtime
  - [ ] LiveInputQueue
  - [ ] Tools
  - [ ] System prompt, skills, and memory
  - [ ] Image and video input
  - [ ] Checkpointing and cross-session resume
  - [ ] Reconnection behavior
  - [ ] API server WebSocket bridge
  - [ ] Live microphone example
  - [ ] Forcing rules
  - [ ] Run it in production

## /docs/serve/observability/events  (src/content/docs/serve/observability/events.md)

- [ ] `src/content/docs/examples/observability.mdx` → `#example` — Observability and Event Publishers for 10xGraph Agents
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Using a different model
  - [ ] Next steps
- [ ] `src/content/docs/guides/use-publishers.md` → `#publishers` — Emit events from your graph
  - [ ] Two kinds of publishers
  - [ ] Add a publisher to your graph
  - [ ] Publisher types
  - [ ] Batching
  - [ ] Fan out to multiple publishers
  - [ ] Understand event structure
  - [ ] Send traces to a backend
  - [ ] Run it in production

## /docs/build/replay-safe-tools  (src/content/docs/build/replay-safe-tools.md)

- [ ] `src/content/docs/examples/payment-tool-replay-safe.md` → `#payment-tool` — A payment tool that cannot charge twice
  - [ ] The agent
  - [ ] What the three layers do
  - [ ] What happens on a crash and on resume
  - [ ] Run it over the server
  - [ ] What this shows

## /docs/build/models  (src/content/docs/build/models.md)

- [ ] `src/content/docs/examples/providers.mdx` → `#example` — LLM Providers in 10xGraph - OpenAI, Gemini, Claude, DeepSeek, Ollama
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Switch models per run
  - [ ] Full code
  - [ ] Expected output
  - [ ] Using a different model
  - [ ] Next steps
- [ ] `src/content/docs/integrations/index.md` → `#overview` — Integrations
  - [ ] What you get
  - [ ] Organize your reading
  - [ ] Optional extras
  - [ ] Integration pages
  - [ ] Next steps
- [ ] `src/content/docs/integrations/anthropic.md` → `#anthropic` — Anthropic
  - [ ] Setup and authentication
  - [ ] Basic usage
  - [ ] Choosing a Claude backend
  - [ ] Output types
  - [ ] Extended thinking and reasoning
  - [ ] Token limits and defaults
  - [ ] Sampling parameters on newer models
  - [ ] Provider-specific settings
  - [ ] Client certificate or proxy
  - [ ] Prompt caching
  - [ ] Batch processing for high-volume work
  - [ ] Environment variables
  - [ ] Common errors and solutions
  - [ ] Next steps
- [ ] `src/content/docs/integrations/google.md` → `#google` — Google
  - [ ] Choosing Your Backend
  - [ ] Setup
  - [ ] Basic usage
  - [ ] Full example with tools
  - [ ] Context Caching
  - [ ] Thinking Models
  - [ ] Using Vertex AI
  - [ ] Structured Output
  - [ ] `llm_kwargs` Reference
  - [ ] Client certificate or proxy
  - [ ] Environment Variables
  - [ ] Common Errors
- [ ] `src/content/docs/integrations/openai.md` → `#openai` — OpenAI
  - [ ] Prerequisites
  - [ ] Basic usage
  - [ ] Full example with tools
  - [ ] Verify it worked
  - [ ] API Style
  - [ ] Prompt Caching
  - [ ] Reasoning Models
  - [ ] Structured Output
  - [ ] OpenAI-Compatible Endpoints
  - [ ] `llm_kwargs` Reference
  - [ ] Environment Variables
  - [ ] Common Errors
  - [ ] Next steps

## /docs/get-started/first-agent  (src/content/docs/get-started/first-agent.mdx)

- [ ] `src/content/docs/examples/quickstart.mdx` → `#example` — 10xGraph Quickstart - Your First Python AI Agent with Tools
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Next steps
- [ ] `src/content/docs/get-started/project-structure.mdx` → `#project-structure` — Project structure
  - [ ] Generate the project
  - [ ] See what init creates
  - [ ] How the pieces connect
  - [ ] Read the generated files
  - [ ] Understand the generated 10xgraph.json
  - [ ] Fix these before you deploy
  - [ ] What to do next

## /docs/build/prebuilt/rag-agent  (src/content/docs/build/prebuilt/rag-agent.md)

- [ ] `src/content/docs/examples/rag.mdx` → `#example` — RAG Agent with Qdrant and Reranking in 10xGraph (Python)
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Using a different model
  - [ ] Next steps

## /docs/build/errors-and-limits  (src/content/docs/build/errors-and-limits.md)

- [ ] `src/content/docs/examples/resilience.mdx` → `#retries-and-fallbacks` — Retries, Fallback Models and Circuit Breaker for a Python AI Agent in 10xGraph
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Using a different model
  - [ ] Next steps

## /docs/testing/before-production  (src/content/docs/testing/before-production.md)

- [ ] `src/content/docs/examples/security-regression-evals.md` → `#security-regressions` — Security regression tests for an agent
  - [ ] The agent under test
  - [ ] Check 1: an eval set where the right answer is no tool call
  - [ ] Check 2: no tool outside the allow-list, including after a tool result
  - [ ] Two things worth knowing about the scorers
  - [ ] What this shows

## /docs/serve/security/auth  (src/content/docs/serve/security/auth.mdx)

- [ ] `src/content/docs/examples/serve-with-auth.md` → `#example` — Serve an agent with auth, from init to Docker
  - [ ] 1. Scaffold the Full setup
  - [ ] 2. Configure the environment
  - [ ] 3. Check the checkpointer before you deploy
  - [ ] 4. Start the server and mint tokens
  - [ ] 5. Call it
  - [ ] 6. Build the container files
  - [ ] What this shows
- [ ] `src/content/docs/guides/authorization-scopes.md` → `#scopes` — Authorization scopes
  - [ ] How the identity reaches your code
  - [ ] Check a permission
  - [ ] Control access inside a tool
  - [ ] Reach in your own storage
  - [ ] Direct SDK calls
  - [ ] Common errors and fixes
  - [ ] Related pages
- [ ] `src/content/docs/guides/call-services-as-the-user.md` → `#call-services-as-the-user` — Calling services as the user
  - [ ] Why this is a hook and not a setting
  - [ ] Choose a pattern
  - [ ] Wiring
  - [ ] Example: RFC 8693 token exchange
  - [ ] Example: self-issued short-lived token
  - [ ] Behind the API server
  - [ ] Things to know
  - [ ] Related pages

## /docs/serve/run  (src/content/docs/serve/run.md)

- [ ] `src/content/docs/examples/serving.mdx` → `#example` — Serve a 10xGraph Agent as a REST and SSE API
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Next steps
- [ ] `src/content/docs/server/cli.md` → `#cli` — CLI Overview
  - [ ] Install the CLI
  - [ ] What each command does
  - [ ] Development workflow
  - [ ] Deployment and operations
  - [ ] Additional commands
  - [ ] Global options
- [ ] `src/content/docs/server/configure.md` → `#configure` — Configure 10xgraph.json
  - [ ] Minimal configuration
  - [ ] Enable thread persistence with a checkpointer
  - [ ] Set up the memory store
  - [ ] Wire up dependency injection
  - [ ] Generate readable thread names
  - [ ] Enable authentication and authorization
  - [ ] Choose the cache store (rate limits, run locks, token revocation)
  - [ ] What is on by default
  - [ ] Set test and evaluation defaults
  - [ ] Enable AG-UI for client-side agents
  - [ ] Control WebSocket connections
  - [ ] Limit concurrent runs per user
  - [ ] Control who can read the graph structure
  - [ ] Keys the server owns in request config
  - [ ] Configure per environment
  - [ ] Common configuration issues
- [ ] `src/content/docs/server/playground.md` → `#playground` — Playground
  - [ ] Prerequisites
  - [ ] Start the playground
  - [ ] Allow the playground to reach your local server
  - [ ] Verify the playground works
  - [ ] The playground pages
  - [ ] Stopping the playground
  - [ ] Sharing your agent with others
  - [ ] Troubleshooting
  - [ ] Next steps
  - [ ] Related pages
- [ ] `src/content/docs/server/project-setup.md` → `#create-a-project` — Initialize a Project
  - [ ] Prerequisites
  - [ ] Quickstart: interactive mode
  - [ ] Non-interactive mode: CLI flags
  - [ ] What init generates
  - [ ] How 10xgraph.json is generated
  - [ ] Overwrite and force flags
  - [ ] After init: next steps
  - [ ] Troubleshooting
  - [ ] Related pages

## /docs/build/skills  (src/content/docs/build/skills.md)

- [ ] `src/content/docs/examples/skills.mdx` → `#example` — Agent Skills in 10xGraph - On-Demand and Per-Tenant Session Mode
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Next steps

## /docs/build/streaming  (src/content/docs/build/streaming.md)

- [ ] `src/content/docs/examples/streaming.mdx` → `#example` — Streaming a 10xGraph Python AI Agent with astream and StreamEmitter
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Next steps
- [ ] `src/content/docs/guides/stream-graph.md` → `#stream-a-graph` — Stream graph responses
  - [ ] Set up a graph for streaming
  - [ ] Stream and handle chunks
  - [ ] Differentiate partial from complete messages
  - [ ] Control output detail with ResponseGranularity
  - [ ] Observe tool calls and progress
  - [ ] Collect the full response
  - [ ] Stop a stream early
  - [ ] Pause and resume with interrupts
  - [ ] Handle errors in streams
  - [ ] Complete example: streaming chat app
  - [ ] Run it in production
  - [ ] Related guides

## /docs/testing/unit-tests  (src/content/docs/testing/unit-tests.md)

- [ ] `src/content/docs/examples/testing.mdx` → `#example` — Test 10xGraph Agents Without an LLM Using pytest
  - [ ] What you will build
  - [ ] Key concepts
  - [ ] Run it
  - [ ] How the code works
  - [ ] Full code
  - [ ] Expected output
  - [ ] Next steps
- [ ] `src/content/docs/testing/run-tests.md` → `#run-tests` — Run Tests
  - [ ] Prerequisites
  - [ ] Run your tests
  - [ ] Target a specific test path
  - [ ] Measure code coverage
  - [ ] Filter tests by keyword expression
  - [ ] Pass raw pytest arguments
  - [ ] Configure your testing defaults
  - [ ] Enforce coverage in CI
  - [ ] Control output verbosity
  - [ ] Common workflows
  - [ ] Troubleshoot common errors
  - [ ] Next steps

## /docs/get-started/tutorial/build-a-graph  (src/content/docs/get-started/tutorial/build-a-graph.md)

- [ ] `src/content/docs/get-started/tutorial/mental-model.md` → `#mental-model` — Mental Model
  - [ ] What you build across the tutorial
  - [ ] The seven core concepts
  - [ ] How the concepts fit together
  - [ ] Next step

## /docs/glossary  (src/content/docs/glossary.md)

- [ ] `src/content/docs/glossary/what-is-a-react-agent.mdx` → `#react-agent` — What Is a ReAct Agent? Python Guide with Code Examples
  - [ ] How the ReAct loop works
  - [ ] ReAct vs plain LLM call
  - [ ] Build a ReAct agent in Python
  - [ ] Building a ReAct agent with a custom graph
  - [ ] Serving a ReAct agent
  - [ ] When to use a ReAct agent
  - [ ] Next steps
- [ ] `src/content/docs/glossary/what-is-a-state-graph.mdx` → `#state-graph` — What Is a State Graph? AI Agent Architecture Guide
  - [ ] Why graphs for agents?
  - [ ] Anatomy of a state graph
  - [ ] Building a state graph with 10xGraph
  - [ ] State
  - [ ] State graphs vs alternatives
  - [ ] Next steps
- [ ] `src/content/docs/glossary/what-is-agent-memory.mdx` → `#agent-memory` — What Is Agent Memory? Types and Python Implementation
  - [ ] The three types of agent memory
  - [ ] Implementing episodic memory (thread persistence)
  - [ ] Implementing semantic memory (long-term store)
  - [ ] Memory and the API server
  - [ ] Context window management
  - [ ] Next steps
- [ ] `src/content/docs/glossary/what-is-agent-streaming.mdx` → `#agent-streaming` — What Is AI Agent Streaming? HTTP Streaming Guide for Python
  - [ ] How streaming works
  - [ ] NDJSON streaming vs WebSockets
  - [ ] Streaming from Python with 10xGraph
  - [ ] Consuming the stream from TypeScript
  - [ ] Streaming in a React UI
  - [ ] Streaming with tool calls
  - [ ] Streaming in the graph
  - [ ] Next steps
- [ ] `src/content/docs/glossary/what-is-an-ai-agent.mdx` → `#ai-agent` — What Is an AI Agent? Definition and Python Guide (2026)
  - [ ] The core loop
  - [ ] What makes something an "agent" vs a chatbot
  - [ ] How to build an AI agent in Python
  - [ ] Serving an AI agent as an API
  - [ ] Types of AI agents
  - [ ] Why agents need more than a raw LLM call
  - [ ] Next steps
- [ ] `src/content/docs/glossary/what-is-an-audit-log.mdx` → `#audit-log` — What Is an Audit Log?
  - [ ] Why does it matter for agents?
  - [ ] What should it contain?
  - [ ] How does 10xGraph do it?
  - [ ] Next steps
- [ ] `src/content/docs/glossary/what-is-an-idempotent-tool-call.mdx` → `#idempotent-tool-call` — What Is an Idempotent Tool Call?
  - [ ] Why does it matter for agents?
  - [ ] Which tools are naturally idempotent?
  - [ ] How do you make a tool idempotent?
  - [ ] How does 10xGraph help?
  - [ ] Next steps
- [ ] `src/content/docs/glossary/what-is-durable-execution.mdx` → `#durable-execution` — What Is Durable Execution for AI Agents?
  - [ ] Why does it matter for agents?
  - [ ] How does durable execution work in general?
  - [ ] At-least-once, at-most-once and exactly-once
  - [ ] How does 10xGraph implement it?
  - [ ] Example
  - [ ] Next steps
- [ ] `src/content/docs/glossary/what-is-model-context-protocol.mdx` → `#model-context-protocol` — What Is the Model Context Protocol (MCP)? Guide for AI Agents
  - [ ] The problem MCP solves
  - [ ] How MCP works
  - [ ] Using MCP tools in 10xGraph
  - [ ] Running your own MCP server
  - [ ] MCP vs custom tool functions
  - [ ] MCP transports
  - [ ] Next steps
- [ ] `src/content/docs/glossary/what-is-multi-agent-orchestration.mdx` → `#multi-agent-orchestration` — What Is Multi-Agent Orchestration? Python Guide
  - [ ] Why use multiple agents?
  - [ ] Orchestration patterns
  - [ ] Building multi-agent systems with 10xGraph
  - [ ] Orchestration vs single agent
  - [ ] Next steps
- [ ] `src/content/docs/glossary/what-is-multi-tenancy.mdx` → `#multi-tenancy` — What Is Multi-Tenancy?
  - [ ] Why does it matter for agents?
  - [ ] How does 10xGraph do it?
  - [ ] Next steps
- [ ] `src/content/docs/glossary/what-is-prompt-injection.mdx` → `#prompt-injection` — What Is Prompt Injection?
  - [ ] What are the two forms?
  - [ ] Why is it dangerous for agents?
  - [ ] What defends against it?
  - [ ] What does 10xGraph provide?
  - [ ] Next steps
- [ ] `src/content/docs/glossary/what-is-retrieval-augmented-generation.mdx` → `#retrieval-augmented-generation` — What Is RAG (Retrieval-Augmented Generation)? Python Guide
  - [ ] Why RAG matters
  - [ ] How RAG works
  - [ ] Building a RAG agent with 10xGraph
  - [ ] RAG vs fine-tuning
  - [ ] Vector stores supported by 10xGraph
  - [ ] Next steps
- [ ] `src/content/docs/glossary/what-is-thread-isolation.mdx` → `#thread-isolation` — What Is Thread Isolation?
  - [ ] Why does it matter for agents?
  - [ ] How does ownership work?
  - [ ] Why can a client not name a new thread id?
  - [ ] How does 10xGraph enforce it?
  - [ ] Next steps

## /docs/serve/observability  (src/content/docs/serve/observability/index.md)

- [ ] `src/content/docs/guides/metrics-prometheus-grafana.md` → `#metrics` — Metrics with Prometheus and Grafana
  - [ ] Install
  - [ ] Configure the metrics block
  - [ ] Option A: Push with OTLP
  - [ ] Option B: Scrape with Prometheus
  - [ ] Metric reference
  - [ ] Example queries
  - [ ] Latency buckets
  - [ ] Streaming routes
  - [ ] Shutdown flush
  - [ ] Use it with the legacy OTEL_ENABLED settings
  - [ ] Troubleshooting
  - [ ] See also
- [ ] `src/content/docs/guides/send-traces.md` → `#traces` — Send AI traces
  - [ ] Install
  - [ ] Choose what the spans carry
  - [ ] Send to an OTLP endpoint
  - [ ] Send to Arize Phoenix
  - [ ] Send to Logfire
  - [ ] Send to LangSmith
  - [ ] Send traces from the API server
  - [ ] Several backends from Python
  - [ ] Troubleshooting
- [ ] `src/content/docs/server/observability.md` → `#logs` — Logs and server telemetry
  - [ ] Logs
  - [ ] Metrics
  - [ ] Error tracking with Sentry
  - [ ] The observability API endpoint
  - [ ] What is in your traces
  - [ ] Related docs

## /docs/serve/security/protect-the-server  (src/content/docs/serve/security/protect-the-server.md)

- [ ] `src/content/docs/guides/protect-against-prompt-injection.md` → `#prompt-injection` — Validate input and guard prompts
  - [ ] Step 1: Register the default validators
  - [ ] Step 2: Choose strict or lenient mode
  - [ ] Step 3: Handle validation errors in your API
  - [ ] Step 4 (optional): Add custom patterns
  - [ ] Step 5 (optional): Modify messages instead of blocking
  - [ ] What the default validator detects
  - [ ] Add your own checks
  - [ ] Where each check runs
  - [ ] Validate tool, MCP and RAG output
  - [ ] Check state with lifecycle hooks
  - [ ] Verify it worked
  - [ ] Common errors and fixes
  - [ ] Run it in production
  - [ ] Related pages
- [ ] `src/content/docs/security/use-mutual-tls.md` → `#mutual-tls` — Use mutual TLS
  - [ ] Client to API
  - [ ] API to Postgres
  - [ ] API to Redis
  - [ ] API to the LLM
  - [ ] API to MCP
  - [ ] Things to know
  - [ ] Not covered today
- [ ] `src/content/docs/server/cors-and-security-headers.md` → `#cors-and-security-headers` — CORS and security headers
  - [ ] CORS
  - [ ] Security headers
  - [ ] Request size limits
  - [ ] Trusted proxies
  - [ ] Troubleshooting
- [ ] `src/content/docs/server/rate-limiting.md` → `#rate-limiting` — Configure Rate Limiting
  - [ ] How it works
  - [ ] Single process (development)
  - [ ] Another store
  - [ ] Identity modes
  - [ ] WebSocket handshakes count too
  - [ ] Behind a reverse proxy
  - [ ] Excluding paths
  - [ ] Disabling rate limiting
  - [ ] What clients see when limited
  - [ ] Troubleshooting
  - [ ] See also

## /docs/serve/jobs  (src/content/docs/serve/jobs.md)

- [ ] `src/content/docs/guides/run-background-tasks.md` → `#in-process` — Run work in the background
  - [ ] Quick start
  - [ ] Verify it worked
  - [ ] Set a timeout
  - [ ] Track task status
  - [ ] Wait for all tasks before shutdown
  - [ ] Graceful shutdown integration
  - [ ] Common errors
  - [ ] Run it in production
  - [ ] Related pages
- [ ] `src/content/docs/server/background-tasks.md` → `#worker` — Run background tasks with a worker
  - [ ] Install
  - [ ] Configure
  - [ ] Write a task
  - [ ] Run the worker and the scheduler
  - [ ] Start a task from Python
  - [ ] Schedules
  - [ ] Start a task over HTTP
  - [ ] Auth in the worker
  - [ ] Monitoring and errors
  - [ ] Cancel and progress
  - [ ] Status and results
  - [ ] Retries
  - [ ] Delivery guarantees
  - [ ] Shutdown
  - [ ] Redis keys and outages
  - [ ] Limits

## /docs/client/frameworks  (src/content/docs/client/frameworks.md)

- [ ] `src/content/docs/integrations/copilotkit.md` → `#copilotkit` — Build a chat frontend with CopilotKit and 10xGraph
  - [ ] System architecture
  - [ ] Prerequisites
  - [ ] Set up the Next.js route handler
  - [ ] Build the chat page
  - [ ] Frontend tools: run code in the browser
  - [ ] Human-in-the-loop: approvals with interrupt()
  - [ ] Shared state and real-time updates
  - [ ] Frontend context and configuration
  - [ ] Limitations and known behavior
  - [ ] What maps to what
  - [ ] Interrupt mapping

## /docs/serve/platform  (src/content/docs/serve/platform/index.md)

- [ ] `src/content/docs/production/architecture.md` → `#architecture` — Architecture
  - [ ] The shape of a deployment
  - [ ] The request path
  - [ ] Where state lives
  - [ ] Stateless and stateful parts
  - [ ] Where logs and audit lines go
  - [ ] What this does not give you
  - [ ] Related

## /docs/serve/security  (src/content/docs/serve/security/index.md)

- [ ] `src/content/docs/production/security-model.md` → `#security-model` — Security Model
  - [ ] Trust boundaries
  - [ ] Threats and what the server does
  - [ ] What a client can and cannot send
  - [ ] What production mode refuses at startup
  - [ ] What you must still do
  - [ ] What 10xGraph does not protect
  - [ ] Intentional design
  - [ ] Verify it yourself
  - [ ] Related pages
- [ ] `src/content/docs/production/shared-responsibility.md` → `#shared-responsibility` — Shared responsibility
  - [ ] The recommended setup
  - [ ] What 10xGraph enforces
  - [ ] What you own
  - [ ] What the CLI tells you
  - [ ] How to evaluate 10xGraph
  - [ ] Related pages

## /docs/serve/platform/performance  (src/content/docs/serve/platform/performance.md)

- [ ] `src/content/docs/production/where-the-time-goes.md` → `#where-the-time-goes` — Where the time goes
  - [ ] Setup
  - [ ] Overhead by load level
  - [ ] Where the time goes, by stage
  - [ ] Storage calls per run
  - [ ] Engine only: no API, no database
  - [ ] Limits of these numbers
  - [ ] Related

## /docs/project  (src/content/docs/project/index.md)

- [ ] `src/content/docs/project/roadmap.md` → `#roadmap` — Roadmap and known gaps
  - [ ] In 1.0
  - [ ] Not implemented yet
  - [ ] Partial support
  - [ ] Deliberately out of scope
  - [ ] Stability commitments
- [ ] `src/content/docs/project/stability.md` → `#stability-and-deprecation` — Stability and deprecation policy
  - [ ] What does not break in 1.x
  - [ ] What can change in a minor release
  - [ ] How a deprecation works
  - [ ] Already deprecated, removed in 2.0
  - [ ] Versions across the three packages
- [ ] `src/content/docs/project/support.md` → `#getting-help` — Getting help
  - [ ] Start here
  - [ ] Ask a question
  - [ ] File a good bug report
  - [ ] Commercial support
  - [ ] Contributing a fix

## /docs/project/upgrade  (src/content/docs/project/upgrade.md)

- [ ] `src/content/docs/project/upgrade-to-0.9.md` → `#to-0-9` — Upgrade to 0.9
  - [ ] Breaking changes
  - [ ] New defaults that change behaviour
  - [ ] Database migration
  - [ ] Verification checklist
  - [ ] Related
- [ ] `src/content/docs/project/upgrade-to-1.0.md` → `#from-0-x-to-1-0` — Upgrade from 0.x to 1.0
  - [ ] Install 1.0
  - [ ] Versioning from 1.0
  - [ ] Auth, roles and reach
  - [ ] Postgres memory, tenant columns and safer scopes
  - [ ] Shared state: the cache store
  - [ ] Core (`10xgraph`)
  - [ ] API server (`10xgraph-api`)
  - [ ] TypeScript client (`10xgraph-client`)
  - [ ] Database migration
  - [ ] Verification checklist
  - [ ] Related

## /docs/reference/api-cli/configuration  (src/content/docs/reference/api-cli/configuration.mdx)

- [ ] `src/content/docs/reference/api-cli/auth.md` → `#auth` — Authentication
  - [ ] No authentication (default)
  - [ ] JWT authentication
  - [ ] Sending auth over WebSocket
  - [ ] Custom authentication backend
  - [ ] Authorization (roles, permissions, reach)
  - [ ] Public paths
- [ ] `src/content/docs/reference/api-cli/cache-store.md` → `#cache-store` — BaseCacheStore reference
  - [ ] Methods
  - [ ] Rules a custom store must keep
  - [ ] See also
- [ ] `src/content/docs/reference/api-cli/environment.md` → `#environment-variables` — Environment Variables
  - [ ] Application variables
  - [ ] Startup check variables
  - [ ] Security headers
  - [ ] CORS variables
  - [ ] Authentication variables
  - [ ] Redis variables
  - [ ] Snowflake ID variables
  - [ ] Observability
  - [ ] Error tracking and sampling
  - [ ] Media and multimodal
  - [ ] Request limits
  - [ ] API path variables
  - [ ] Server concurrency
  - [ ] LLM provider variables
  - [ ] CLI variables
- [ ] `src/content/docs/reference/api-cli/rate-limiting.md` → `#rate-limiting` — Rate Limiting
  - [ ] Configuration fields
  - [ ] Bucket keys
  - [ ] Proxy hops and X-Forwarded-For
  - [ ] Response headers and errors
  - [ ] WebSocket handshakes and graph runs
  - [ ] Cache store
  - [ ] See also

## /docs/reference/client/client  (src/content/docs/reference/client/client.md)

- [ ] `src/content/docs/reference/client/auth.md` → `#auth` — Client authentication
  - [ ] Import
  - [ ] `TenxGraphAuth` union type
  - [ ] Bearer token auth
  - [ ] Basic auth
  - [ ] Custom header auth
  - [ ] No auth
  - [ ] Additional headers
  - [ ] Auth header precedence
  - [ ] WebSocket authentication
  - [ ] Matching client auth to server auth configuration
  - [ ] Obtaining a JWT token
  - [ ] Who am I: `me()`
  - [ ] Cookie credentials
  - [ ] Common errors
  - [ ] What you learned
  - [ ] Next step
- [ ] `src/content/docs/reference/client/errors.md` → `#errors` — Error handling
  - [ ] How the client picks an error class
  - [ ] TenxGraphError (base class)
  - [ ] HTTP status errors
  - [ ] Graph and node errors
  - [ ] Storage errors
  - [ ] Serialization, schema and metrics errors
  - [ ] A complete recovery strategy
  - [ ] Build errors in your own proxy
  - [ ] Response shapes
  - [ ] Related pages

## /docs/reference/client/data  (src/content/docs/reference/client/data.md)

- [ ] `src/content/docs/reference/client/files.md` → `#files` — Files
  - [ ] Upload flow
  - [ ] `uploadFile(file)`
  - [ ] `getFile(fileId)`
  - [ ] `deleteFile(fileId)`
  - [ ] `getFileInfo(fileId)`
  - [ ] `getFileAccessUrl(fileId)`
  - [ ] `getMultimodalConfig()`
  - [ ] Supported MIME types
  - [ ] Complete example: image Q&A
  - [ ] Common errors
  - [ ] What you learned
  - [ ] Next step
- [ ] `src/content/docs/reference/client/memory.md` → `#memory` — Memory
  - [ ] Imported enums
  - [ ] `storeMemory(request)`
  - [ ] `searchMemory(request)`
  - [ ] `getMemory(memoryId, options?)`
  - [ ] `updateMemory(memoryId, content, options?)`
  - [ ] `deleteMemory(memoryId, options?)`
  - [ ] `listMemories(options?)`
  - [ ] `forgetMemories(options?)`
  - [ ] Filters
  - [ ] Complete example: memory-enhanced agent
  - [ ] Common errors
  - [ ] What you learned
  - [ ] Next step

## /docs/reference/client/calls  (src/content/docs/reference/client/calls.md)

- [ ] `src/content/docs/reference/client/graph.md` → `#graph-control` — Graph control
  - [ ] `ping()`
  - [ ] `graph()`
  - [ ] `graphTools()`
  - [ ] `observability(threadId, runId?)`
  - [ ] `graphStateSchema()`
  - [ ] `stopGraph(threadId, config?)`
  - [ ] `fixGraph(threadId, config?)`
  - [ ] `AgentState`
  - [ ] What you learned
  - [ ] Next step
- [ ] `src/content/docs/reference/client/realtime.md` → `#realtime` — realtime()
  - [ ] Signature
  - [ ] Parameters
  - [ ] `RealtimeSession`
  - [ ] Event channels
  - [ ] Authentication
  - [ ] Reconnect and resume
  - [ ] Examples
  - [ ] Audio format
  - [ ] Common issues
  - [ ] What you learned
  - [ ] Next step
- [ ] `src/content/docs/reference/client/stream.md` → `#stream` — stream()
  - [ ] Signature
  - [ ] Parameters
  - [ ] Return value: `AsyncGenerator<StreamChunk>`
  - [ ] `StreamEventType`
  - [ ] Async iterator examples
  - [ ] `StreamRequest` (advanced)
  - [ ] Stream format
  - [ ] invoke() vs stream() comparison
  - [ ] Common errors
  - [ ] What you learned
  - [ ] Next step

## /docs/reference/python/agent  (src/content/docs/reference/python/agent.md)

- [ ] `src/content/docs/reference/python/adapters.md` → `#response-adapters` — Response adapters
  - [ ] ConverterType
  - [ ] BaseConverter
  - [ ] OpenAIConverter
  - [ ] OpenAIResponsesConverter
  - [ ] GoogleGenAIConverter
  - [ ] AnthropicConverter
  - [ ] Related pages
- [ ] `src/content/docs/reference/python/llm.md` → `#llm-utilities` — LLM Utilities
  - [ ] When to use this
  - [ ] Import paths
  - [ ] `call_llm`
  - [ ] `resolve_provider_and_model`
  - [ ] `detect_provider`
  - [ ] `create_llm_client`
  - [ ] Request timeout
  - [ ] Common errors
  - [ ] Related docs

## /docs/reference/python/runtime-utilities  (src/content/docs/reference/python/runtime-utilities.md)

- [ ] `src/content/docs/reference/python/background-tasks.md` → `#background-tasks` — Background Task Manager
  - [ ] Import path
  - [ ] Getting the instance
  - [ ] `BackgroundTaskManager`
  - [ ] `TaskMetadata`
  - [ ] Lifecycle and shutdown
  - [ ] Common errors and fixes
- [ ] `src/content/docs/reference/python/id-generator.md` → `#id-generator` — ID Generator
  - [ ] Import path
  - [ ] Choose a generator
  - [ ] `IDType`
  - [ ] `BaseIDGenerator`
  - [ ] Built-in generators
  - [ ] Write a custom generator
  - [ ] Read the generated ID in a node
  - [ ] Distributed deployments
  - [ ] Common errors
- [ ] `src/content/docs/reference/python/stream-emitter.md` → `#stream-emitter` — StreamEmitter
  - [ ] Import
  - [ ] Declare the emitter in a tool
  - [ ] Methods
  - [ ] Attributes
  - [ ] Chunk shape
  - [ ] Streaming versus invoke
  - [ ] Thread safety
  - [ ] Complete example
  - [ ] Related pages

## /docs/reference/python/graph  (src/content/docs/reference/python/graph.md)

- [ ] `src/content/docs/reference/python/control-flow.md` → `#control-flow` — Control flow
  - [ ] Import paths
  - [ ] `Command`
  - [ ] `interrupt()`
  - [ ] `Interrupt`
  - [ ] `GraphInterrupt`
  - [ ] `pending_interrupt()`
  - [ ] `create_handoff_tool()`
  - [ ] `is_handoff_tool()`
  - [ ] Common errors

## /docs/reference/python/evaluation  (src/content/docs/reference/python/evaluation.md)

- [ ] `src/content/docs/reference/python/evaluation-criteria.md` → `#criteria` — Evaluation criteria
  - [ ] Import paths
  - [ ] Which criterion do I want?
  - [ ] Common interface
  - [ ] String and keyword criteria
  - [ ] Base classes for custom criteria
  - [ ] LLM-judged criteria
  - [ ] Trajectory criteria
  - [ ] Composing criteria
  - [ ] Writing your own criterion
  - [ ] Simulation goals (UserSimulator only)
  - [ ] Common errors
- [ ] `src/content/docs/reference/python/evaluation-harness.md` → `#harness` — Evaluation harness
  - [ ] Import paths
  - [ ] Quick-start helpers
  - [ ] Test-authoring helpers
  - [ ] Batch running
  - [ ] Reporting
  - [ ] Result and token data models
  - [ ] Event capture
  - [ ] Common errors

## /docs/reference/error-codes  (src/content/docs/reference/error-codes.md)

- [ ] `src/content/docs/reference/python/exceptions.md` → `#python-exceptions` — Exceptions
  - [ ] Exception hierarchy and API status codes
  - [ ] GraphError
  - [ ] NodeError
  - [ ] NodeTimeoutError
  - [ ] GraphRecursionError
  - [ ] InterruptMismatchError
  - [ ] ResumeValidationError
  - [ ] GraphStopRequested
  - [ ] StorageError
  - [ ] TransientStorageError
  - [ ] SerializationError
  - [ ] SchemaVersionError
  - [ ] StaleStateError
  - [ ] ResourceNotFoundError
  - [ ] MessageNotFoundError
  - [ ] ToolDenied
  - [ ] MetricsError
  - [ ] UnsupportedMediaInputError
  - [ ] ModelNotFoundError

## /docs/reference/python/callbacks  (src/content/docs/reference/python/callbacks.md)

- [ ] `src/content/docs/reference/python/lifecycle-callbacks.md` → `#lifecycle-callbacks` — Lifecycle Callbacks
  - [ ] Import
  - [ ] GraphLifecycleContext
  - [ ] GraphLifecycleHook
  - [ ] Register a hook
  - [ ] Common errors

## /docs/reference/python/state  (src/content/docs/reference/python/state.md)

- [ ] `src/content/docs/reference/python/messages.md` → `#messages` — Messages
  - [ ] Import paths
  - [ ] `Message`
  - [ ] Content blocks
  - [ ] `MediaRef`
  - [ ] `AnnotationRef`
  - [ ] `TokenUsages`
  - [ ] Inspect the blocks in a message

## /docs/reference/python/tools  (src/content/docs/reference/python/tools.md)

- [ ] `src/content/docs/reference/python/prebuilt-tools.md` → `#prebuilt-tools` — Prebuilt tools
  - [ ] Import
  - [ ] Use the tools in a ToolNode
  - [ ] fetch_url
  - [ ] file_read
  - [ ] file_write
  - [ ] file_search
  - [ ] google_web_search
  - [ ] vertex_ai_search
  - [ ] safe_calculator
  - [ ] make_user_memory_tool
  - [ ] make_agent_memory_tool

## /docs/reference/python/media  (src/content/docs/reference/python/media.md)

- [ ] `src/content/docs/reference/python/realtime.md` → `#realtime` — Realtime audio
  - [ ] Import paths
  - [ ] AudioAgent
  - [ ] CompiledGraph.arealtime() / realtime()
  - [ ] LiveInputQueue
  - [ ] LiveInput
  - [ ] RealtimeConfig
  - [ ] VADConfig
  - [ ] ReconnectConfig
  - [ ] RealtimeEvent
  - [ ] RealtimeClient (Protocol)
  - [ ] Lifecycle hooks
  - [ ] API server integration
  - [ ] Common errors

## /docs/reference/rest-api/graph  (src/content/docs/reference/rest-api/graph.md)

- [ ] `src/content/docs/reference/rest-api/ag-ui.md` → `#ag-ui` — AG-UI endpoint
  - [ ] Enabling the endpoint
  - [ ] POST /v1/ag-ui
  - [ ] Event stream
  - [ ] Interrupts
  - [ ] Client tools
  - [ ] Authentication
  - [ ] Error responses
  - [ ] One run per thread
  - [ ] Idempotency
  - [ ] Request size limits
- [ ] `src/content/docs/reference/rest-api/live.md` → `#live-websocket` — Live WebSocket endpoint
  - [ ] Authentication
  - [ ] Connection limits
  - [ ] Init frame (client -> server, first frame)
  - [ ] Upstream frames (client -> server)
  - [ ] Downstream frames (server -> client)
  - [ ] WebSocket close codes
  - [ ] Scope: audio and text only

## /docs/reference/rest-api/overview  (src/content/docs/reference/rest-api/overview.md)

- [ ] `src/content/docs/reference/rest-api/config.md` → `#configuration-endpoints` — Configuration endpoints
  - [ ] Get the multimodal configuration
  - [ ] Response fields
  - [ ] Related
- [ ] `src/content/docs/reference/rest-api/observability.md` → `#observability-endpoints` — Observability endpoints
  - [ ] GET /v1/observability/`{thread_id}`
  - [ ] Availability
  - [ ] See also
- [ ] `src/content/docs/reference/rest-api/ping.md` → `#health-check` — Health check endpoint
  - [ ] GET /ping
  - [ ] GET /health/ready
  - [ ] Authentication and middleware
  - [ ] Related

## /docs/reference/rest-api/memory-and-files  (src/content/docs/reference/rest-api/memory-and-files.md)

- [ ] `src/content/docs/reference/rest-api/files.md` → `#files` — File upload endpoints
  - [ ] POST /v1/files/upload
  - [ ] GET /v1/files
  - [ ] GET /v1/files/{file_id}
  - [ ] GET /v1/files/{file_id}/info
  - [ ] GET /v1/files/{file_id}/url
  - [ ] Using a file_id in a message
  - [ ] Error responses
  - [ ] DELETE /v1/files/{file_id}
  - [ ] Permissions

## /docs/serve/call-your-agent  (src/content/docs/serve/call-your-agent.md)

- [ ] `src/content/docs/server/ag-ui.md` → `#ag-ui` — Serve your agent over AG-UI
  - [ ] Install the AG-UI extra
  - [ ] Enable the endpoint in 10xgraph.json
  - [ ] Test the endpoint
  - [ ] Connect your frontend
  - [ ] Configure for production
  - [ ] Related
- [ ] `src/content/docs/server/files-and-multimodal.md` → `#files` — Handle files and multimodal input
  - [ ] How it works
  - [ ] Upload a file
  - [ ] Reference a file in a message
  - [ ] Document extraction and caching
  - [ ] External media URLs
  - [ ] Delete a file and file lifecycle
  - [ ] Query the server's media configuration
  - [ ] Storage backends
  - [ ] Cloud listing, quotas and thread delete
  - [ ] Signed URLs and direct access
  - [ ] Production deployment checklist
  - [ ] See also
- [ ] `src/content/docs/server/websockets.md` → `#websockets` — WebSocket streaming and realtime
  - [ ] When to use WebSocket
  - [ ] Authentication
  - [ ] Turn-based streaming: `/v1/graph/ws`
  - [ ] Realtime audio: `/v1/graph/live`
  - [ ] Configuration
  - [ ] Close codes
  - [ ] Proxy settings
  - [ ] Example: TypeScript client
  - [ ] Example: Raw WebSocket in JavaScript
  - [ ] Troubleshooting
  - [ ] Related pages

## /docs/serve/data/your-database  (src/content/docs/serve/data/your-database.md)

- [ ] `src/content/docs/server/backup-and-restore.md` → `#backup-and-restore` — Backup and restore
  - [ ] What is durable and what is not
  - [ ] The cache and the version guard
  - [ ] Tables and schema
  - [ ] Back up
  - [ ] Restore
  - [ ] Retention and data deletion
  - [ ] Test your restore
  - [ ] Related

## /docs/testing/run-evals  (src/content/docs/testing/run-evals.md)

- [ ] `src/content/docs/testing/evals-in-pytest.md` → `#in-pytest` — Running Evaluations in pytest
  - [ ] Prerequisites
  - [ ] Quick start
  - [ ] Set up evaluation fixtures
  - [ ] Run evals with the @eval_test decorator
  - [ ] Run evals with the standalone `run_eval` function
  - [ ] Assert on specific criteria
  - [ ] Parametrize tests with individual eval cases
  - [ ] Build eval sets programmatically
  - [ ] Common errors and fixes
  - [ ] Next steps
- [ ] `src/content/docs/testing/reports.md` → `#reports` — Evaluation Reports
  - [ ] Report types
  - [ ] HTML report
  - [ ] JSON report
  - [ ] JUnit XML report
  - [ ] EvalReport object
  - [ ] ReporterConfig reference
  - [ ] Running reporters manually
  - [ ] Combined reports from multiple eval files
  - [ ] Interpreting results
  - [ ] Next steps

## /docs/troubleshooting  (src/content/docs/troubleshooting.md)

- [ ] `src/content/docs/troubleshooting/api-server.md` → `#api-server` — API Server Troubleshooting
  - [ ] Server troubleshooting map
  - [ ] Startup issues
  - [ ] Request-time issues
  - [ ] Production and deployment issues
  - [ ] Error codes
  - [ ] Related docs
  - [ ] What you learned
- [ ] `src/content/docs/troubleshooting/client.md` → `#client` — Client Troubleshooting
  - [ ] Decide whether the client or the server is at fault
  - [ ] Fix requests that fail immediately
  - [ ] Fix 429 responses
  - [ ] Fix browser requests that fail while curl works
  - [ ] Fix lost conversations and thread continuity
  - [ ] Fix streaming that behaves differently from invoke
  - [ ] Fix WebSocket connection failures
  - [ ] Error code quick reference
  - [ ] Related pages
  - [ ] What you learned
- [ ] `src/content/docs/troubleshooting/installation.md` → `#installation` — Installation troubleshooting
  - [ ] Find the failing layer
  - [ ] Fix a failed pip install
  - [ ] Fix a missing 10xgraph command
  - [ ] Upgrade from the old agentflow packages
  - [ ] Fix import errors after installing
  - [ ] Fix optional features that fail at runtime
  - [ ] Fix environment variables that seem ignored
  - [ ] Related docs
  - [ ] What you learned
- [ ] `src/content/docs/troubleshooting/playground.md` → `#playground` — Playground Troubleshooting
  - [ ] How `10xgraph dev` works
  - [ ] Issue: browser opens but playground cannot connect
  - [ ] Issue: "Your browser blocked the local server"
  - [ ] Issue: playground loads but requests fail silently
  - [ ] Issue: every page says you are not connected
  - [ ] Issue: the Live page will not start a session
  - [ ] Issue: the microphone does not work on the Live page
  - [ ] Issue: the paperclip in the chat composer does nothing
  - [ ] Issue: an Inspect page is empty
  - [ ] Issue: mixed-content or browser security warnings
  - [ ] Issue: connection works locally but not when sharing the URL
  - [ ] Verification checklist
  - [ ] Related docs
  - [ ] What you learned
- [ ] `src/content/docs/troubleshooting/providers.md` → `#providers` — Provider errors
  - [ ] Fix a missing SDK extra
  - [ ] Fix authentication and API key errors
  - [ ] Fix model name and access errors
  - [ ] Handle rate limits and transient errors
  - [ ] Configure Vertex AI
  - [ ] Configure Claude on Vertex AI or Bedrock
  - [ ] Fix timeouts and slow responses
  - [ ] Related pages
