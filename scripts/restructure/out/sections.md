# 6টা section + Reference: কোনটায় কয়টা পাতা

> `page-plan.mjs` থেকে তৈরি (`node scripts/restructure/sections.mjs`)। Plan বদলালে আবার চালান।

| # | Section | আজ | merge হয়ে মিশছে | মোছা | শেষে থাকবে |
|---|---|---|---|---|---|
| 1 | **Start** | 22 | −7 | −1 | **14** |
| 2 | **Build** | 74 | −51 | 0 | **23** |
| 3 | **Serve & operate** | 62 | −41 | 0 | **21** |
| 4 | **Client (TypeScript)** | 14 | −8 | 0 | **6** |
| 5 | **Test & evaluate** | 15 | −9 | 0 | **6** |
| 6 | **Examples** | 11 | −0 | 0 | **11** |
| — | **Reference** | 87 | −54 | 0 | **33** |
| | **মোট** | 285 | −170 | −1 | **114** |

আজ docs-এ 281টা পাতা + /build-এ 4টা = 285।

**খোলা সিদ্ধান্ত:** Compare (Start-এ) আর Glossary, Project, Troubleshooting (Reference-এ) এখনো পুরনো URL-এ আছে: `/docs/compare`, `/docs/glossary`, `/docs/project`, `/docs/troubleshooting`। "Folder = section = URL" নিয়ম পুরো মানতে হলে এগুলো `/docs/get-started/compare/...` আর `/docs/reference/glossary/...` ইত্যাদিতে সরবে, তাতে আরও ৩৬টা পাতার redirect লাগবে। না সরালে sidebar-এ ঠিক জায়গায় দেখাবে, শুধু URL আলাদা থাকবে।

## Start (14)

**/docs/compare** (2)

- `compare` — 10xGraph vs LangGraph, CrewAI, AutoGen: Compared
  - ⤷ merge: `compare/10xgraph-vs-autogen → #autogen`
  - ⤷ merge: `compare/10xgraph-vs-crewai → #crewai`
  - ⤷ merge: `compare/10xgraph-vs-google-adk → #google-adk`
  - ⤷ merge: `compare/10xgraph-vs-llamaindex-agents → #llamaindex-agents`
- `compare/10xgraph-vs-langgraph` — 10xGraph vs LangGraph: Production Python Alternative

**/docs/get-started** (5)

- `get-started` — Get Started
- `get-started/coding-assistants` — Coding assistants · আগে: `integrations/coding-assistants`
- `get-started/first-agent` — Quickstart
  - ⤷ merge: `examples/quickstart → #example`
  - ⤷ merge: `get-started/project-structure → #project-structure`
- `get-started/installation` — Installation
- `get-started/why-10xgraph` — Why 10xGraph: you write the AI logic, it runs the infrastructure

**/docs/get-started/tutorial** (6)

- `get-started/tutorial/build-a-graph` — Build a graph by hand
  - ⤷ merge: `get-started/tutorial/mental-model → #mental-model`
- `get-started/tutorial/call-from-your-app` — Call from your app
- `get-started/tutorial/serve-and-inspect` — Serve and inspect
- `get-started/tutorial/stream-and-approve` — Stream and approve
- `get-started/tutorial/test-and-evaluate` — Test and evaluate
- `get-started/tutorial/threads-and-memory` — Add Memory with Threads

**/docs** (1)

- `/docs` — Introduction

## Build (23)

**/docs/build** (18)

- `build` — Concepts · আগে: `concepts`
  - ⤷ merge: `concepts/choosing-a-building-block → #choose-a-building-block`
  - ⤷ merge: `guides → #task-guides`
- `build/agents` — How to configure Agent · আগে: `guides/configure-agent`
  - ⤷ merge: `concepts/agents-and-tools → #agents-and-tools`
  - ⤷ merge: `examples/structured-output → #structured-output-example`
  - ⤷ merge: `guides/structured-output → #structured-output`
- `build/context` — Context management · আগে: `concepts/context-management`
  - ⤷ merge: `examples/context-management → #example`
  - ⤷ merge: `guides/use-context-manager → #context-manager`
- `build/dependency-injection` — Dependency Injection · আগে: `concepts/dependency-injection`
  - ⤷ merge: `concepts/extensibility → #extension-points`
  - ⤷ merge: `examples/dependency-injection → #example`
  - ⤷ merge: `guides/use-dependency-injection → #how-to`
- `build/errors-and-limits` — Errors and limits · আগে: `concepts/errors-and-limits`
  - ⤷ merge: `examples/resilience → #retries-and-fallbacks`
- `build/graphs` — StateGraph · আগে: `concepts/state-graph`
  - ⤷ merge: `concepts/state-and-messages → #state-and-messages`
  - ⤷ merge: `examples/graph-basics → #example`
  - ⤷ merge: `guides/build-a-graph → #build-a-graph`
  - ⤷ merge: `guides/use-custom-nodes → #custom-nodes`
  - ⤷ merge: `guides/use-custom-state → #custom-state`
  - ⤷ merge: `guides/visualize-a-graph → #visualize-a-graph`
- `build/human-approval` — Interrupts: human-in-the-loop · আগে: `concepts/interrupts`
  - ⤷ merge: `examples/human-approval-over-api → #over-the-api`
  - ⤷ merge: `examples/human-in-the-loop → #example`
  - ⤷ merge: `guides/add-human-approval → #add-approval`
- `build/mcp` — Use MCP tools in agents · আগে: `guides/use-mcp`
  - ⤷ merge: `examples/mcp → #example`
  - ⤷ merge: `examples/mcp-github → #github-mcp-server`
  - ⤷ merge: `examples/mcp-xquik → #xquik-mcp-server`
- `build/media` — Media and Files · আগে: `concepts/media-and-files`
  - ⤷ merge: `examples/multimodal → #example`
  - ⤷ merge: `examples/realtime-audio → #realtime-audio-example`
  - ⤷ merge: `guides/send-media → #send-media`
  - ⤷ merge: `guides/use-realtime-audio → #realtime-audio`
- `build/memory` — Long-term Memory · আগে: `concepts/memory-and-store`
  - ⤷ merge: `examples/long-term-memory → #example`
  - ⤷ merge: `guides/prebuilt/memory-tools → #memory-tools`
  - ⤷ merge: `guides/use-memory-store → #set-up-a-store`
  - ⤷ merge: `guides/use-pgvector-store → #pgvectorstore`
- `build/models` — Model providers · আগে: `integrations/models`
  - ⤷ merge: `examples/providers → #example`
  - ⤷ merge: `integrations → #overview`
  - ⤷ merge: `integrations/anthropic → #anthropic`
  - ⤷ merge: `integrations/google → #google`
  - ⤷ merge: `integrations/openai → #openai`
- `build/multi-agent` — Route between agents with handoff · আগে: `guides/handoff-between-agents`
  - ⤷ merge: `examples/multi-agent → #patterns`
- `build/prebuilt-agents` — Choose and use prebuilt agents · আগে: `guides/prebuilt-agents`
- `build/replay-safe-tools` — Replay-safe tools · আগে: `concepts/replay-safe-tools`
  - ⤷ merge: `examples/payment-tool-replay-safe → #payment-tool`
- `build/routing-and-callbacks` — Routing, Command and callbacks · আগে: `concepts/callbacks-and-command`
  - ⤷ merge: `examples/callbacks → #example`
  - ⤷ merge: `guides/use-callbacks → #callbacks`
- `build/skills` — Give an agent Agent Skills · আগে: `guides/use-skills`
  - ⤷ merge: `examples/skills → #example`
- `build/streaming` — Streaming · আগে: `concepts/streaming`
  - ⤷ merge: `examples/streaming → #example`
  - ⤷ merge: `guides/stream-graph → #stream-a-graph`
- `build/tools` — How to use the @tool decorator · আগে: `guides/use-tool-decorator`
  - ⤷ merge: `concepts/remote-tools → #remote-tools`
  - ⤷ merge: `examples/safe-file-and-web-tools → #keep-tools-in-bounds`
  - ⤷ merge: `examples/tools → #example`
  - ⤷ merge: `guides/emit-tool-progress → #tool-progress`
  - ⤷ merge: `guides/harness-recipes → #harness-recipes`
  - ⤷ merge: `guides/prebuilt-tools → #prebuilt-tools`
  - ⤷ merge: `server/remote-tools → #remote-tools-over-the-api`

**/docs/build/prebuilt** (5)

- `build/prebuilt/plan-act-reflect-agent` — PlanActReflectAgent · আগে: `guides/prebuilt/plan-act-reflect-agent`
- `build/prebuilt/rag-agent` — RAGAgent · আগে: `guides/prebuilt/rag-agent`
  - ⤷ merge: `examples/rag → #example`
- `build/prebuilt/react-agent` — ReactAgent · আগে: `guides/prebuilt/react-agent`
- `build/prebuilt/supervisor-team-agent` — SupervisorTeamAgent · আগে: `guides/prebuilt/supervisor-team-agent`
- `build/prebuilt/swarm-agent` — SwarmAgent · আগে: `guides/prebuilt/swarm-agent`

## Serve & operate (21)

**/docs/serve** (5)

- `serve` — API server overview · আগে: `server`
  - ⤷ merge: `concepts/serving-agents → #how-serving-works`
- `serve/call-your-agent` — Invoke and stream over REST · আগে: `server/invoke-and-stream`
  - ⤷ merge: `server/ag-ui → #ag-ui`
  - ⤷ merge: `server/files-and-multimodal → #files`
  - ⤷ merge: `server/websockets → #websockets`
- `serve/embed-in-fastapi` — Embed a graph in FastAPI · আগে: `integrations/fastapi`
- `serve/jobs` — Background jobs · আগে: `jobs`
  - ⤷ merge: `guides/run-background-tasks → #in-process`
  - ⤷ merge: `server/background-tasks → #worker`
- `serve/run` — Run the API Server · আগে: `server/run-the-server`
  - ⤷ merge: `examples/serving → #example`
  - ⤷ merge: `server/cli → #cli`
  - ⤷ merge: `server/configure → #configure`
  - ⤷ merge: `server/playground → #playground`
  - ⤷ merge: `server/project-setup → #create-a-project`

**/docs/serve/data** (3)

- `serve/data` — Data and state · আগে: `data`
  - ⤷ merge: `concepts/cache-store → #cache-store`
- `serve/data/checkpointing` — Checkpointing and Threads · আগে: `concepts/checkpointing-and-threads`
  - ⤷ merge: `concepts/memory → #hot-and-cold-state`
  - ⤷ merge: `examples/persistence → #example`
  - ⤷ merge: `guides/durability-and-concurrency → #durability-and-concurrency`
  - ⤷ merge: `guides/set-up-checkpointing → #set-up`
  - ⤷ merge: `integrations/postgres-and-redis → #postgres-and-redis`
- `serve/data/your-database` — Bring your own backend · আগে: `server/bring-your-own-backend`
  - ⤷ merge: `server/backup-and-restore → #backup-and-restore`

**/docs/serve/deploy** (2)

- `serve/deploy` — Deploy · আগে: `deploy`
  - ⤷ merge: `examples/graceful-shutdown → #graceful-shutdown-example`
  - ⤷ merge: `guides/configure-id-generator → #id-generators`
  - ⤷ merge: `guides/graceful-shutdown → #graceful-shutdown`
  - ⤷ merge: `server/deploy → #docker-and-kubernetes`
  - ⤷ merge: `server/kubernetes → #kubernetes`
- `serve/deploy/production-checklist` — Production Deployment Checklist · আগে: `server/production-checklist`

**/docs/serve/observability** (2)

- `serve/observability` — Observability · আগে: `observability`
  - ⤷ merge: `guides/metrics-prometheus-grafana → #metrics`
  - ⤷ merge: `guides/send-traces → #traces`
  - ⤷ merge: `server/observability → #logs`
- `serve/observability/events` — Events and observability · আগে: `concepts/events-and-observability`
  - ⤷ merge: `examples/observability → #example`
  - ⤷ merge: `guides/use-publishers → #publishers`

**/docs/serve/platform** (3)

- `serve/platform` — Platform overview · আগে: `production`
  - ⤷ merge: `production/architecture → #architecture`
- `serve/platform/control-mapping` — SOC 2, ISO 27001 and GDPR control mapping · আগে: `production/control-mapping`
- `serve/platform/performance` — Scaling and reliability · আগে: `production/scaling`
  - ⤷ merge: `production/where-the-time-goes → #where-the-time-goes`

**/docs/serve/security** (6)

- `serve/security` — Security and access · আগে: `security`
  - ⤷ merge: `production/security-model → #security-model`
  - ⤷ merge: `production/shared-responsibility → #shared-responsibility`
- `serve/security/audit-log` — Audit log · আগে: `server/audit-log`
- `serve/security/auth` — Set up API authentication and authorization · আগে: `server/auth`
  - ⤷ merge: `examples/serve-with-auth → #example`
  - ⤷ merge: `guides/authorization-scopes → #scopes`
  - ⤷ merge: `guides/call-services-as-the-user → #call-services-as-the-user`
- `serve/security/protect-the-server` — Security and Validators · আগে: `concepts/security-and-validators`
  - ⤷ merge: `guides/protect-against-prompt-injection → #prompt-injection`
  - ⤷ merge: `security/use-mutual-tls → #mutual-tls`
  - ⤷ merge: `server/cors-and-security-headers → #cors-and-security-headers`
  - ⤷ merge: `server/rate-limiting → #rate-limiting`
- `serve/security/tenancy` — Tenancy and access · আগে: `concepts/tenancy-and-access`
  - ⤷ merge: `examples/multi-user-isolation → #example`
  - ⤷ merge: `guides/multi-tenant-data → #tenant-data`
- `serve/security/zero-trust-agents` — Build zero-trust agents with 10xGraph · আগে: `security/zero-trust-agents`

## Client (TypeScript) (6)

**/docs/client** (6)

- `client` — TypeScript client
  - ⤷ merge: `client/create-client → #create-the-client`
  - ⤷ merge: `client/secure-your-frontend → #secure-your-frontend`
- `client/frameworks` — Call 10xGraph from Next.js and React · আগে: `client/nextjs-and-react`
  - ⤷ merge: `integrations/copilotkit → #copilotkit`
- `client/invoke-and-stream` — Invoke the agent · আগে: `client/invoke-agent`
  - ⤷ merge: `client/error-handling → #errors`
  - ⤷ merge: `client/stream-responses → #stream`
- `client/media` — Work with files and multimodal messages · আগে: `client/files-and-multimodal`
  - ⤷ merge: `client/realtime-audio → #realtime-audio`
- `client/threads-and-memory` — Manage threads · আগে: `client/manage-threads`
  - ⤷ merge: `client/use-memory-api → #memory`
- `client/tools-and-approval` — Remote tools · আগে: `client/remote-tools`
  - ⤷ merge: `client/graph-utilities → #human-in-the-loop`

## Test & evaluate (6)

**/docs/testing** (6)

- `testing` — Testing and evaluation
- `testing/before-production` — Test before production
  - ⤷ merge: `examples/security-regression-evals → #security-regressions`
- `testing/evaluation` — Evaluation
  - ⤷ merge: `examples/evaluation → #example`
  - ⤷ merge: `testing/criteria → #criteria`
  - ⤷ merge: `testing/eval-sets → #eval-sets`
  - ⤷ merge: `testing/presets → #presets`
- `testing/run-evals` — Run Evaluations
  - ⤷ merge: `testing/evals-in-pytest → #in-pytest`
  - ⤷ merge: `testing/reports → #reports`
- `testing/unit-tests` — Unit Testing
  - ⤷ merge: `examples/testing → #example`
  - ⤷ merge: `testing/run-tests → #run-tests`
- `testing/user-simulation` — User Simulation

## Examples (11)

**/docs/examples** (11)

- `examples` — 10xGraph examples
- `examples/coding-agent` — Build a Coding AI Agent in Python
- `examples/copilotkit-agui` — CopilotKit Frontend for a 10xGraph Agent over AG-UI
- `examples/customer-support` — Customer Support Swarm with Human Approval and Memory in 10xGraph
- `examples/data-extraction-agent` — Build a Data Extraction AI Agent in Python
- `examples/multi-tenant-support-agent` — Serve a support agent to many customers without leaking data · আগে: `/build/multi-tenant-support-agent`
- `examples/production-react-agent` — Build a production-grade ReAct agent in Python · আগে: `/build/production-react-agent`
- `examples/rag-assistant` — Docs Assistant with RAG, Qdrant and a React Chat UI (10xGraph)
- `examples/refund-with-human-approval` — Let an agent propose refunds that a human approves · আগে: `/build/refund-with-human-approval`
- `examples/research-assistant` — Research Assistant with Plan-Act-Reflect and a Structured Report in 10xGraph
- `examples/ship-to-kubernetes` — Ship an agent to Kubernetes with the files 10xgraph generates · আগে: `/build/ship-to-kubernetes`

## Reference (33)

**/docs/glossary** (1)

- `glossary` — AI Agent Glossary
  - ⤷ merge: `glossary/what-is-a-react-agent → #react-agent`
  - ⤷ merge: `glossary/what-is-a-state-graph → #state-graph`
  - ⤷ merge: `glossary/what-is-agent-memory → #agent-memory`
  - ⤷ merge: `glossary/what-is-agent-streaming → #agent-streaming`
  - ⤷ merge: `glossary/what-is-an-ai-agent → #ai-agent`
  - ⤷ merge: `glossary/what-is-an-audit-log → #audit-log`
  - ⤷ merge: `glossary/what-is-an-idempotent-tool-call → #idempotent-tool-call`
  - ⤷ merge: `glossary/what-is-durable-execution → #durable-execution`
  - ⤷ merge: `glossary/what-is-model-context-protocol → #model-context-protocol`
  - ⤷ merge: `glossary/what-is-multi-agent-orchestration → #multi-agent-orchestration`
  - ⤷ merge: `glossary/what-is-multi-tenancy → #multi-tenancy`
  - ⤷ merge: `glossary/what-is-prompt-injection → #prompt-injection`
  - ⤷ merge: `glossary/what-is-retrieval-augmented-generation → #retrieval-augmented-generation`
  - ⤷ merge: `glossary/what-is-thread-isolation → #thread-isolation`

**/docs/project** (4)

- `project` — Project and releases
  - ⤷ merge: `project/roadmap → #roadmap`
  - ⤷ merge: `project/stability → #stability-and-deprecation`
  - ⤷ merge: `project/support → #getting-help`
- `project/contributing` — Contributing
- `project/security` — Security policy
- `project/upgrade` — Upgrade from 1.0 to 1.1 · আগে: `project/upgrade-to-1.1`
  - ⤷ merge: `project/upgrade-to-0.9 → #to-0-9`
  - ⤷ merge: `project/upgrade-to-1.0 → #from-0-x-to-1-0`

**/docs/reference** (2)

- `reference` — API reference
- `reference/error-codes` — Error Codes Reference
  - ⤷ merge: `reference/python/exceptions → #python-exceptions`

**/docs/reference/api-cli** (2)

- `reference/api-cli/commands` — CLI reference
- `reference/api-cli/configuration` — 10xgraph.json configuration reference
  - ⤷ merge: `reference/api-cli/auth → #auth`
  - ⤷ merge: `reference/api-cli/cache-store → #cache-store`
  - ⤷ merge: `reference/api-cli/environment → #environment-variables`
  - ⤷ merge: `reference/api-cli/rate-limiting → #rate-limiting`

**/docs/reference/client** (4)

- `reference/client/calls` — invoke() · আগে: `reference/client/invoke`
  - ⤷ merge: `reference/client/graph → #graph-control`
  - ⤷ merge: `reference/client/realtime → #realtime`
  - ⤷ merge: `reference/client/stream → #stream`
- `reference/client/client` — TenxGraphClient
  - ⤷ merge: `reference/client/auth → #auth`
  - ⤷ merge: `reference/client/errors → #errors`
- `reference/client/data` — Threads · আগে: `reference/client/threads`
  - ⤷ merge: `reference/client/files → #files`
  - ⤷ merge: `reference/client/memory → #memory`
- `reference/client/message` — Message

**/docs/reference/python** (15)

- `reference/python/agent` — Agent
  - ⤷ merge: `reference/python/adapters → #response-adapters`
  - ⤷ merge: `reference/python/llm → #llm-utilities`
- `reference/python/callbacks` — Callback Manager · আগে: `reference/python/callback-manager`
  - ⤷ merge: `reference/python/lifecycle-callbacks → #lifecycle-callbacks`
- `reference/python/checkpointers` — Checkpointers
- `reference/python/context-manager` — Context Manager
- `reference/python/evaluation` — Evaluation
  - ⤷ merge: `reference/python/evaluation-criteria → #criteria`
  - ⤷ merge: `reference/python/evaluation-harness → #harness`
- `reference/python/graph` — Graph
  - ⤷ merge: `reference/python/control-flow → #control-flow`
- `reference/python/media` — Media
  - ⤷ merge: `reference/python/realtime → #realtime`
- `reference/python/memory-stores` — Memory stores
- `reference/python/prebuilt-agents` — Prebuilt agents
- `reference/python/publishers` — Publishers
- `reference/python/runtime-utilities` — Runtime utilities
  - ⤷ merge: `reference/python/background-tasks → #background-tasks`
  - ⤷ merge: `reference/python/id-generator → #id-generator`
  - ⤷ merge: `reference/python/stream-emitter → #stream-emitter`
- `reference/python/skills` — Skills
- `reference/python/state` — State
  - ⤷ merge: `reference/python/messages → #messages`
- `reference/python/testing` — Testing
- `reference/python/tools` — Tools
  - ⤷ merge: `reference/python/prebuilt-tools → #prebuilt-tools`

**/docs/reference/rest-api** (4)

- `reference/rest-api/graph` — Graph endpoints
  - ⤷ merge: `reference/rest-api/ag-ui → #ag-ui`
  - ⤷ merge: `reference/rest-api/live → #live-websocket`
- `reference/rest-api/memory-and-files` — Memory store endpoints · আগে: `reference/rest-api/memory-store`
  - ⤷ merge: `reference/rest-api/files → #files`
- `reference/rest-api/overview` — Conventions and permissions · আগে: `reference/rest-api/conventions`
  - ⤷ merge: `reference/rest-api/config → #configuration-endpoints`
  - ⤷ merge: `reference/rest-api/observability → #observability-endpoints`
  - ⤷ merge: `reference/rest-api/ping → #health-check`
- `reference/rest-api/threads` — Thread endpoints

**/docs/troubleshooting** (1)

- `troubleshooting` — Troubleshooting
  - ⤷ merge: `troubleshooting/api-server → #api-server`
  - ⤷ merge: `troubleshooting/client → #client`
  - ⤷ merge: `troubleshooting/installation → #installation`
  - ⤷ merge: `troubleshooting/playground → #playground`
  - ⤷ merge: `troubleshooting/providers → #providers`
