// Where every docs page goes in the restructure.
//
// Rules (see the plan's part 2):
// - One task = one page. Small pages become a section (#anchor) of a bigger owner page.
// - Nothing is dropped: every old page is kept, moved or merged; out/merge-checklist.md lists
//   every H2 of every merged page so each merge can be checked.
// - Kept apart on purpose: each prebuilt agent's detail page, the tutorial steps, complete-app examples.
// - Folder = section = URL.
// - Sections whose slug already fits keep their URLs, to keep redirects to a minimum:
//   get-started, client, testing, examples, reference, troubleshooting, glossary, compare, project.
// - Two new section folders: build/ (concepts + guides) and serve/ (server, platform, security,
//   data, jobs, observability, deploy).
//
// Actions:
//   keep   same id, no redirect
//   move   new id, content moves as is
//   merge  content goes into another page (`to`, which must be kept or moved there), section `#anchor`
//   delete page removed, redirect to `to`
// `review: true` marks a call that needs a human look.

// Folders kept as they are unless a page is listed in PLAN below.
export const KEEP_FOLDERS = ['get-started', 'client', 'testing', 'reference', 'troubleshooting', 'glossary', 'compare', 'project'];

// Section landing pages (/docs/<slug>) after the restructure.
export const LANDINGS = {
  '/docs/concepts': '/docs/build',
  '/docs/guides': '/docs/build',
  '/docs/integrations': '/docs/build/models',
  '/docs/server': '/docs/serve',
  '/docs/production': '/docs/serve/platform',
  '/docs/security': '/docs/serve/security',
  '/docs/data': '/docs/serve/data',
  '/docs/jobs': '/docs/serve/jobs',
  '/docs/observability': '/docs/serve/observability',
  '/docs/deploy': '/docs/serve/deploy',
};

// The /build pages (top menu "Build" becomes "Examples").
export const BUILD_TO_EXAMPLES = {
  index: 'examples',
  'production-react-agent': 'examples/production-react-agent',
  'multi-tenant-support-agent': 'examples/multi-tenant-support-agent',
  'refund-with-human-approval': 'examples/refund-with-human-approval',
  'ship-to-kubernetes': 'examples/ship-to-kubernetes',
};

const move = (to, extra = {}) => ({ action: 'move', to, ...extra });
const merge = (to, anchor, extra = {}) => ({ action: 'merge', to, anchor, ...extra });
const keep = (extra = {}) => ({ action: 'keep', ...extra });

export const PLAN = {
  // ======================= 1. START (get-started, + compare) =======================
  // Final: /docs, get-started, installation, first-agent, why-10xgraph, coding-assistants,
  //        6 tutorial steps, compare, compare/10xgraph-vs-langgraph  = 14
  'get-started/coming-from-agentflow': { action: 'delete', to: 'get-started/installation', review: true, note: 'Decided: page removed. Target is an open question (Installation or the Start landing).' },
  'integrations/coding-assistants': move('get-started/coding-assistants', { note: 'Build with AI belongs to onboarding.' }),
  'examples/quickstart': merge('get-started/first-agent', 'example', { note: 'Duplicate of the Quickstart.' }),
  'get-started/project-structure': merge('get-started/first-agent', 'project-structure'),
  'get-started/tutorial/mental-model': merge('get-started/tutorial/build-a-graph', 'mental-model', { note: 'Becomes the opening of step 1.' }),
  // Compare: one page with a section per framework; LangGraph keeps its own page (most searched).
  'compare/10xgraph-vs-crewai': merge('compare', 'crewai'),
  'compare/10xgraph-vs-autogen': merge('compare', 'autogen'),
  'compare/10xgraph-vs-llamaindex-agents': merge('compare', 'llamaindex-agents'),
  'compare/10xgraph-vs-google-adk': merge('compare', 'google-adk'),

  // ======================= 2. BUILD (concepts + guides) =======================
  // Final 23: build, graphs, agents, tools, mcp, prebuilt-agents + 5 prebuilt, routing-and-callbacks,
  // human-approval, streaming, multi-agent, context, dependency-injection, media, skills,
  // errors-and-limits, replay-safe-tools, memory, models
  concepts: move('build', { note: 'Section intro.' }),
  guides: merge('build', 'task-guides', { note: 'Second section intro.' }),
  'concepts/choosing-a-building-block': merge('build', 'choose-a-building-block'),

  'concepts/state-graph': move('build/graphs', { note: 'Graphs and state.' }),
  'guides/build-a-graph': merge('build/graphs', 'build-a-graph'),
  'guides/use-custom-nodes': merge('build/graphs', 'custom-nodes'),
  'guides/visualize-a-graph': merge('build/graphs', 'visualize-a-graph'),
  'examples/graph-basics': merge('build/graphs', 'example'),
  'concepts/state-and-messages': merge('build/graphs', 'state-and-messages'),
  'guides/use-custom-state': merge('build/graphs', 'custom-state'),

  'guides/configure-agent': move('build/agents'),
  'concepts/agents-and-tools': merge('build/agents', 'agents-and-tools', { review: true, note: 'Tools half may fit build/tools better.' }),
  'guides/structured-output': merge('build/agents', 'structured-output'),
  'examples/structured-output': merge('build/agents', 'structured-output-example'),

  'guides/use-tool-decorator': move('build/tools'),
  'guides/emit-tool-progress': merge('build/tools', 'tool-progress'),
  'examples/tools': merge('build/tools', 'example'),
  'examples/safe-file-and-web-tools': merge('build/tools', 'keep-tools-in-bounds', { review: true }),
  'guides/harness-recipes': merge('build/tools', 'harness-recipes', { review: true }),
  'guides/prebuilt-tools': merge('build/tools', 'prebuilt-tools'),
  'concepts/remote-tools': merge('build/tools', 'remote-tools'),
  'server/remote-tools': merge('build/tools', 'remote-tools-over-the-api', { review: true }),

  'guides/use-mcp': move('build/mcp'),
  'examples/mcp': merge('build/mcp', 'example'),
  'examples/mcp-github': merge('build/mcp', 'github-mcp-server'),
  'examples/mcp-xquik': merge('build/mcp', 'xquik-mcp-server'),

  'guides/prebuilt-agents': move('build/prebuilt-agents', { note: 'Owner intro: every prebuilt agent in 4-5 lines plus a link.' }),
  'guides/prebuilt/react-agent': move('build/prebuilt/react-agent'),
  'guides/prebuilt/rag-agent': move('build/prebuilt/rag-agent', { note: 'RAG owner page.' }),
  'examples/rag': merge('build/prebuilt/rag-agent', 'example'),
  'guides/prebuilt/plan-act-reflect-agent': move('build/prebuilt/plan-act-reflect-agent'),
  'guides/prebuilt/supervisor-team-agent': move('build/prebuilt/supervisor-team-agent'),
  'guides/prebuilt/swarm-agent': move('build/prebuilt/swarm-agent'),

  'concepts/callbacks-and-command': move('build/routing-and-callbacks'),
  'guides/use-callbacks': merge('build/routing-and-callbacks', 'callbacks'),
  'examples/callbacks': merge('build/routing-and-callbacks', 'example'),

  'concepts/interrupts': move('build/human-approval'),
  'guides/add-human-approval': merge('build/human-approval', 'add-approval'),
  'examples/human-in-the-loop': merge('build/human-approval', 'example'),
  'examples/human-approval-over-api': merge('build/human-approval', 'over-the-api'),

  'concepts/streaming': move('build/streaming'),
  'guides/stream-graph': merge('build/streaming', 'stream-a-graph'),
  'examples/streaming': merge('build/streaming', 'example'),

  'guides/handoff-between-agents': move('build/multi-agent'),
  'examples/multi-agent': merge('build/multi-agent', 'patterns'),

  'concepts/context-management': move('build/context'),
  'guides/use-context-manager': merge('build/context', 'context-manager'),
  'examples/context-management': merge('build/context', 'example'),

  'concepts/dependency-injection': move('build/dependency-injection', { note: 'Dependencies and extension points.' }),
  'guides/use-dependency-injection': merge('build/dependency-injection', 'how-to'),
  'examples/dependency-injection': merge('build/dependency-injection', 'example'),
  'concepts/extensibility': merge('build/dependency-injection', 'extension-points'),

  'concepts/media-and-files': move('build/media', { note: 'Media, files and realtime audio.' }),
  'guides/send-media': merge('build/media', 'send-media'),
  'examples/multimodal': merge('build/media', 'example'),
  'guides/use-realtime-audio': merge('build/media', 'realtime-audio'),
  'examples/realtime-audio': merge('build/media', 'realtime-audio-example'),

  'guides/use-skills': move('build/skills'),
  'examples/skills': merge('build/skills', 'example'),

  'concepts/errors-and-limits': move('build/errors-and-limits'),
  'examples/resilience': merge('build/errors-and-limits', 'retries-and-fallbacks'),

  'concepts/replay-safe-tools': move('build/replay-safe-tools'),
  'examples/payment-tool-replay-safe': merge('build/replay-safe-tools', 'payment-tool'),

  'concepts/memory-and-store': move('build/memory'),
  'guides/use-memory-store': merge('build/memory', 'set-up-a-store'),
  'guides/use-pgvector-store': merge('build/memory', 'pgvectorstore'),
  'guides/prebuilt/memory-tools': merge('build/memory', 'memory-tools'),
  'examples/long-term-memory': merge('build/memory', 'example'),

  'integrations/models': move('build/models'),
  integrations: merge('build/models', 'overview', { note: 'Section intro.' }),
  'integrations/openai': merge('build/models', 'openai'),
  'integrations/google': merge('build/models', 'google'),
  'integrations/anthropic': merge('build/models', 'anthropic'),
  'examples/providers': merge('build/models', 'example'),

  // ======================= 3. SERVE & OPERATE =======================
  // Final 21 (one task = one page): see the plan's part 3.1.
  server: move('serve', { note: 'What the server does and how serving works.' }),
  'concepts/serving-agents': merge('serve', 'how-serving-works', { review: true }),

  'server/run-the-server': move('serve/run', { note: 'Create, run and configure a project.' }),
  'server/project-setup': merge('serve/run', 'create-a-project'),
  'server/cli': merge('serve/run', 'cli'),
  'server/configure': merge('serve/run', 'configure'),
  'server/playground': merge('serve/run', 'playground'),
  'examples/serving': merge('serve/run', 'example'),

  'server/invoke-and-stream': move('serve/call-your-agent', { note: 'REST, SSE, WebSocket, AG-UI, files.' }),
  'server/websockets': merge('serve/call-your-agent', 'websockets'),
  'server/ag-ui': merge('serve/call-your-agent', 'ag-ui'),
  'server/files-and-multimodal': merge('serve/call-your-agent', 'files'),

  'integrations/fastapi': move('serve/embed-in-fastapi'),

  security: move('serve/security', { note: 'The whole security picture: what we do, what you own.' }),
  'production/security-model': merge('serve/security', 'security-model'),
  'production/shared-responsibility': merge('serve/security', 'shared-responsibility'),
  'server/auth': move('serve/security/auth'),
  'guides/authorization-scopes': merge('serve/security/auth', 'scopes'),
  'guides/call-services-as-the-user': merge('serve/security/auth', 'call-services-as-the-user'),
  'examples/serve-with-auth': merge('serve/security/auth', 'example'),
  'concepts/tenancy-and-access': move('serve/security/tenancy'),
  'guides/multi-tenant-data': merge('serve/security/tenancy', 'tenant-data'),
  'examples/multi-user-isolation': merge('serve/security/tenancy', 'example', { note: 'Linked from the home page today.' }),
  'security/zero-trust-agents': move('serve/security/zero-trust-agents'),
  'concepts/security-and-validators': move('serve/security/protect-the-server', { note: 'Validators, rate limits, headers, mTLS.' }),
  'guides/protect-against-prompt-injection': merge('serve/security/protect-the-server', 'prompt-injection'),
  'server/rate-limiting': merge('serve/security/protect-the-server', 'rate-limiting'),
  'server/cors-and-security-headers': merge('serve/security/protect-the-server', 'cors-and-security-headers'),
  'security/use-mutual-tls': merge('serve/security/protect-the-server', 'mutual-tls'),
  'server/audit-log': move('serve/security/audit-log'),

  data: move('serve/data'),
  'concepts/cache-store': merge('serve/data', 'cache-store'),
  'concepts/checkpointing-and-threads': move('serve/data/checkpointing'),
  'guides/set-up-checkpointing': merge('serve/data/checkpointing', 'set-up'),
  'concepts/memory': merge('serve/data/checkpointing', 'hot-and-cold-state', { note: 'Despite the id, this page is about how PgCheckpointer stores threads.' }),
  'integrations/postgres-and-redis': merge('serve/data/checkpointing', 'postgres-and-redis'),
  'guides/durability-and-concurrency': merge('serve/data/checkpointing', 'durability-and-concurrency'),
  'examples/persistence': merge('serve/data/checkpointing', 'example'),
  'server/bring-your-own-backend': move('serve/data/your-database'),
  'server/backup-and-restore': merge('serve/data/your-database', 'backup-and-restore'),

  jobs: move('serve/jobs'),
  'server/background-tasks': merge('serve/jobs', 'worker'),
  'guides/run-background-tasks': merge('serve/jobs', 'in-process', { review: true }),

  observability: move('serve/observability', { note: 'Logs, metrics and traces.' }),
  'server/observability': merge('serve/observability', 'logs'),
  'guides/metrics-prometheus-grafana': merge('serve/observability', 'metrics'),
  'guides/send-traces': merge('serve/observability', 'traces'),
  'concepts/events-and-observability': move('serve/observability/events'),
  'guides/use-publishers': merge('serve/observability/events', 'publishers'),
  'examples/observability': merge('serve/observability/events', 'example'),

  deploy: move('serve/deploy', { note: 'Docker, Kubernetes, IDs, shutdown.' }),
  'server/deploy': merge('serve/deploy', 'docker-and-kubernetes'),
  'server/kubernetes': merge('serve/deploy', 'kubernetes'),
  'guides/configure-id-generator': merge('serve/deploy', 'id-generators'),
  'guides/graceful-shutdown': merge('serve/deploy', 'graceful-shutdown'),
  'examples/graceful-shutdown': merge('serve/deploy', 'graceful-shutdown-example'),
  'server/production-checklist': move('serve/deploy/production-checklist'),

  production: move('serve/platform'),
  'production/architecture': merge('serve/platform', 'architecture'),
  'production/scaling': move('serve/platform/performance', { note: 'Speed and scale.' }),
  'production/where-the-time-goes': merge('serve/platform/performance', 'where-the-time-goes'),
  'production/control-mapping': move('serve/platform/control-mapping'),

  // ======================= 4. CLIENT (TypeScript) =======================
  // Final 6: client, invoke-and-stream, threads-and-memory, media, tools-and-approval, frameworks
  'client/create-client': merge('client', 'create-the-client'),
  'client/secure-your-frontend': merge('client', 'secure-your-frontend'),
  'client/invoke-agent': move('client/invoke-and-stream'),
  'client/stream-responses': merge('client/invoke-and-stream', 'stream'),
  'client/error-handling': merge('client/invoke-and-stream', 'errors'),
  'client/manage-threads': move('client/threads-and-memory'),
  'client/use-memory-api': merge('client/threads-and-memory', 'memory'),
  'client/files-and-multimodal': move('client/media', { note: 'Files, multimodal and realtime audio.' }),
  'client/realtime-audio': merge('client/media', 'realtime-audio'),
  'client/remote-tools': move('client/tools-and-approval'),
  'client/graph-utilities': merge('client/tools-and-approval', 'human-in-the-loop'),
  'client/nextjs-and-react': move('client/frameworks'),
  'integrations/copilotkit': merge('client/frameworks', 'copilotkit', { review: true, note: 'Overlaps examples/copilotkit-agui.' }),

  // ======================= 5. TEST & EVALUATE =======================
  // Final 6: testing, before-production, unit-tests, evaluation, run-evals, user-simulation
  'testing/run-tests': merge('testing/unit-tests', 'run-tests'),
  'examples/testing': merge('testing/unit-tests', 'example'),
  'testing/eval-sets': merge('testing/evaluation', 'eval-sets'),
  'testing/criteria': merge('testing/evaluation', 'criteria'),
  'testing/presets': merge('testing/evaluation', 'presets'),
  'examples/evaluation': merge('testing/evaluation', 'example'),
  'testing/evals-in-pytest': merge('testing/run-evals', 'in-pytest'),
  'testing/reports': merge('testing/run-evals', 'reports'),
  'examples/security-regression-evals': merge('testing/before-production', 'security-regressions'),

  // ======================= 6. EXAMPLES: complete apps only =======================
  // Final 11: index + 6 apps + 4 from /build
  examples: keep(),
  'examples/coding-agent': keep(),
  'examples/customer-support': keep(),
  'examples/data-extraction-agent': keep(),
  'examples/research-assistant': keep(),
  'examples/rag-assistant': keep(),
  'examples/copilotkit-agui': keep(),

  // ======================= REFERENCE (+ troubleshooting, glossary, project) =======================
  // Python 28 -> 15
  'reference/python/llm': merge('reference/python/agent', 'llm-utilities'),
  'reference/python/adapters': merge('reference/python/agent', 'response-adapters'),
  'reference/python/control-flow': merge('reference/python/graph', 'control-flow'),
  'reference/python/messages': merge('reference/python/state', 'messages'),
  'reference/python/prebuilt-tools': merge('reference/python/tools', 'prebuilt-tools'),
  'reference/python/callback-manager': move('reference/python/callbacks'),
  'reference/python/lifecycle-callbacks': merge('reference/python/callbacks', 'lifecycle-callbacks'),
  'reference/python/realtime': merge('reference/python/media', 'realtime'),
  'reference/python/background-tasks': merge('reference/python/runtime-utilities', 'background-tasks'),
  'reference/python/id-generator': merge('reference/python/runtime-utilities', 'id-generator'),
  'reference/python/stream-emitter': merge('reference/python/runtime-utilities', 'stream-emitter'),
  'reference/python/evaluation-criteria': merge('reference/python/evaluation', 'criteria'),
  'reference/python/evaluation-harness': merge('reference/python/evaluation', 'harness'),
  'reference/python/exceptions': merge('reference/error-codes', 'python-exceptions', { note: 'One errors page: codes and exceptions.' }),
  // TypeScript client 11 -> 4
  'reference/client/auth': merge('reference/client/client', 'auth'),
  'reference/client/errors': merge('reference/client/client', 'errors'),
  'reference/client/invoke': move('reference/client/calls', { note: 'invoke, stream, realtime, graph control.' }),
  'reference/client/stream': merge('reference/client/calls', 'stream'),
  'reference/client/realtime': merge('reference/client/calls', 'realtime'),
  'reference/client/graph': merge('reference/client/calls', 'graph-control'),
  'reference/client/threads': move('reference/client/data', { note: 'threads, memory, files.' }),
  'reference/client/memory': merge('reference/client/data', 'memory'),
  'reference/client/files': merge('reference/client/data', 'files'),
  // REST API 10 -> 4
  'reference/rest-api/conventions': move('reference/rest-api/overview', { note: 'Conventions, health, config, observability endpoints.' }),
  'reference/rest-api/ping': merge('reference/rest-api/overview', 'health-check'),
  'reference/rest-api/config': merge('reference/rest-api/overview', 'configuration-endpoints'),
  'reference/rest-api/observability': merge('reference/rest-api/overview', 'observability-endpoints'),
  'reference/rest-api/live': merge('reference/rest-api/graph', 'live-websocket'),
  'reference/rest-api/ag-ui': merge('reference/rest-api/graph', 'ag-ui'),
  'reference/rest-api/memory-store': move('reference/rest-api/memory-and-files'),
  'reference/rest-api/files': merge('reference/rest-api/memory-and-files', 'files'),
  // CLI and configuration 6 -> 2
  'reference/api-cli/environment': merge('reference/api-cli/configuration', 'environment-variables'),
  'reference/api-cli/auth': merge('reference/api-cli/configuration', 'auth'),
  'reference/api-cli/rate-limiting': merge('reference/api-cli/configuration', 'rate-limiting'),
  'reference/api-cli/cache-store': merge('reference/api-cli/configuration', 'cache-store'),
  // Troubleshooting 6 -> 1 (one page, one section per area; searchable by error text)
  'troubleshooting/installation': merge('troubleshooting', 'installation'),
  'troubleshooting/providers': merge('troubleshooting', 'providers'),
  'troubleshooting/api-server': merge('troubleshooting', 'api-server'),
  'troubleshooting/client': merge('troubleshooting', 'client'),
  'troubleshooting/playground': merge('troubleshooting', 'playground'),
  // Glossary 15 -> 1 (every term stays, as a short section with a link to its owner page)
  'glossary/what-is-an-ai-agent': merge('glossary', 'ai-agent'),
  'glossary/what-is-a-react-agent': merge('glossary', 'react-agent'),
  'glossary/what-is-a-state-graph': merge('glossary', 'state-graph'),
  'glossary/what-is-agent-memory': merge('glossary', 'agent-memory'),
  'glossary/what-is-agent-streaming': merge('glossary', 'agent-streaming'),
  'glossary/what-is-an-audit-log': merge('glossary', 'audit-log'),
  'glossary/what-is-an-idempotent-tool-call': merge('glossary', 'idempotent-tool-call'),
  'glossary/what-is-durable-execution': merge('glossary', 'durable-execution'),
  'glossary/what-is-model-context-protocol': merge('glossary', 'model-context-protocol'),
  'glossary/what-is-multi-agent-orchestration': merge('glossary', 'multi-agent-orchestration'),
  'glossary/what-is-multi-tenancy': merge('glossary', 'multi-tenancy'),
  'glossary/what-is-prompt-injection': merge('glossary', 'prompt-injection'),
  'glossary/what-is-retrieval-augmented-generation': merge('glossary', 'retrieval-augmented-generation'),
  'glossary/what-is-thread-isolation': merge('glossary', 'thread-isolation'),
  // Project 9 -> 4: project, contributing, security (policy links stay stable), upgrade
  'project/roadmap': merge('project', 'roadmap'),
  'project/stability': merge('project', 'stability-and-deprecation'),
  'project/support': merge('project', 'getting-help'),
  'project/upgrade-to-1.1': move('project/upgrade', { note: 'One upgrade guide, newest first.' }),
  'project/upgrade-to-1.0': merge('project/upgrade', 'from-0-x-to-1-0'),
  'project/upgrade-to-0.9': merge('project/upgrade', 'to-0-9'),
};
