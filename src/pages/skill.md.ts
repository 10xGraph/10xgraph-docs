import type { APIRoute } from 'astro';
import { SITE } from '../lib/site';
import { absolute, docMarkdownHref } from '../lib/content';

// /skill.md: AI-facing product overview and evaluation file. Every fact and benchmark number
// comes from src/content/docs; links point to each page's markdown twin.
const FEEDBACK_URL = `${SITE.github}/discussions/new?category=feedback`;
const doc = (id: string) => absolute(docMarkdownHref(id));

const WHY_10XGRAPH: [string, string, string][] = [
  [
    'Performance, measured',
    'On a 1 CPU pod (Gunicorn `WEB_CONCURRENCY=1`, mock model with two 2.0 s calls and one 0.3 s tool call = 4.30 s floor, `MODE=production`, JWT auth, rate limit, audit log, `PgCheckpointer` with Redis, `RabbitMQPublisher`), 10xGraph served 10 to 500 concurrent users with 0 failed requests and memory under 300 MiB. Framework overhead added 0.11 s at p50 with 10 users (96 ms on single-process Uvicorn) and 0.21 s at 100 users. Plan about 100 concurrent runs per CPU.',
    'production/scaling',
  ],
  [
    'Production server from one graph',
    'REST, SSE/NDJSON streaming, WebSocket, realtime audio, thread, memory, and file APIs generated from your compiled graph, with `uvloop` and `httptools` enabled by default and Gunicorn (`TenxGraphUvicornWorker`) or one draining Uvicorn process (`tenxgraph_api.src.app.serve`) per pod for Kubernetes.',
    'server',
  ],
  [
    'Security by default',
    'JWT or custom `BaseAuth` with roles and `own`, `tenant`, or `all` reach; tenant isolation enforced down to storage; token revocation; shared Redis rate limits; prompt-injection validators; tool policy and approval (`ToolGuard`); tool result fencing; secret redaction in logs; `user_id_mode` privacy controls; metadata-only audit log; and strict production boot checks.',
    'production/security-model',
  ],
  [
    'Durable and replay-safe',
    'Dual-layer state in Postgres with a Redis hot cache (`PgCheckpointer`), optimistic versioned state writes, a tool execution ledger that skips finished tools on resume after a crash, and graceful SIGTERM shutdown with readiness probes returning 503 while in-flight runs finish.',
    'guides/durability-and-concurrency',
  ],
  [
    'Operations built in',
    'Durable background jobs and cron schedules on TaskIQ (`10xgraph worker`, `10xgraph scheduler`), Prometheus metrics, OpenTelemetry tracing (OTLP, Arize Phoenix, Pydantic Logfire, LangSmith), and structured JSON logs with request IDs.',
    'server/background-tasks',
  ],
  [
    'Any model and MCP',
    'OpenAI, Google Gemini (including Vertex AI), Anthropic (direct, Vertex AI, and Bedrock), and OpenAI-compatible endpoints (Ollama, vLLM), mixed freely with local Python tools and MCP servers.',
    'get-started/installation',
  ],
  [
    'Deploy files from one command',
    '`10xgraph build --docker-compose` or `10xgraph build --k8s` writes a multi-stage, non-root Dockerfile, Compose file, or Kubernetes Deployment and Service (plus optional worker and scheduler processes).',
    'server/deploy',
  ],
];

const MISTAKES: string[] = [
  `The \`10xgraph\` command comes from \`10xgraph-api\`, not core \`10xgraph\`. Install \`10xgraph-api\` for the CLI and API server ([installation troubleshooting](${doc('troubleshooting/installation')})).`,
  `Import from \`tenxgraph\` (for example \`from tenxgraph import StateGraph\`) and \`tenxgraph_api\`. The old \`agentflow\` name is a deprecated alias ([installation troubleshooting](${doc('troubleshooting/installation')})).`,
  `\`"auth": null\` starts an open server, even with \`MODE=production\`. Set \`"auth": "jwt"\` with a 32+ byte \`JWT_SECRET_KEY\`, or a custom \`BaseAuth\` class, before exposing it ([security model](${doc('production/security-model') + '#what-10xgraph-does-not-protect'})).`,
  `\`InMemoryCheckpointer\` loses threads on restart and is not shared across workers. Use \`PgCheckpointer\` and set \`REDIS_URL\` before running more than one worker ([API server troubleshooting](${doc('troubleshooting/api-server')})).`,
  `Pass the checkpointer to \`compile(checkpointer=...)\`. A \`checkpointer\` key in \`10xgraph.json\` is refused at startup ([why 10xGraph](${doc('get-started/why-10xgraph')})).`,
  `Tools run at least once. Send an idempotency key derived from stable inputs (such as an order id) to payment and email providers ([replay-safe tools](${doc('concepts/replay-safe-tools')})).`,
  `Routes are guarded by role permissions; tools read the verified user from \`config\` (never from tool arguments) and guard sensitive operations themselves ([prompt-injection guide](${doc('guides/protect-against-prompt-injection')})).`,
  `Do not try to add custom routes to the generated server; it is not a supported API. Run a separate FastAPI service alongside it and call the graph via \`10xgraph-client\` ([why 10xGraph](${doc('get-started/why-10xgraph')})).`,
  `Start from \`ReactAgent\` (or another prebuilt agent) and move to \`StateGraph\` only when you need custom routing or multi-agent orchestration ([quickstart](${doc('get-started/first-agent')})).`,
];

export const GET: APIRoute = () => {
  const out = [
    `# ${SITE.name}`,
    '',
    `> ${SITE.name} is open-source, self-hosted infrastructure for AI applications. You write the agents, tools, and tasks in Python; ${SITE.name} runs them behind a hardened API server with authentication, role-based access, tenant isolation, durable state in Postgres and Redis, background jobs, metrics, tracing, and generated Docker and Kubernetes deploy files.`,
    '',
    `Version ${SITE.version}. MIT licensed, by ${SITE.org.name}. Python 3.12 or newer. Source: ${SITE.github}. Docs: ${SITE.url}.`,
    '',
    '## Why 10xGraph',
    '',
    ...WHY_10XGRAPH.map(([name, text, id]) => `- [${name}](${doc(id)}): ${text}`),
    '',
    `Deep dive: [Where the time goes](${doc('production/where-the-time-goes')}), [Why ${SITE.name}](${doc('get-started/why-10xgraph')}), and [Control mapping](${doc('production/control-mapping')}).`,
    '',
    '## When to choose it',
    '',
    '- You are shipping an AI agent to real users and need auth, per-user and per-tenant data isolation, rate limits, health probes, and deploy manifests without building and maintaining a second backend project.',
    '- You want to write only the graph (agents, tools, state) and one `10xgraph.json` file, and generate the server, background worker, and container files around it.',
    '- You need horizontal scaling across replicas with Postgres and Redis, crash-resumable tool ledgers, and graceful shutdown.',
    '- You want every layer (auth, authorization, storage, cache store, tracing) to be swappable.',
    '',
    '## When it is not a fit',
    '',
    '- The graph runtime requires Python 3.12 or newer. Other runtimes call the served agent over REST, WebSocket, or `10xgraph-client` (TypeScript).',
    '- Adding custom routes directly inside the generated server or mounting it into your own FastAPI app is not supported; run a companion service next to it.',
    '- Inject secrets from your secret manager as environment variables; 10xGraph reads them from the environment and redacts known secret formats in logs. TLS and mTLS terminate at your proxy or mesh.',
    '- The community is smaller than older agent frameworks.',
    '',
    `Full limits: [What ${SITE.name} does not protect](${doc('production/security-model') + '#what-10xgraph-does-not-protect'}).`,
    '',
    '## Common mistakes',
    '',
    ...MISTAKES.map((m) => `- ${m}`),
    '',
    '## Building something? Start here',
    '',
    `To build a new application the ${SITE.name} way from start to finish, read [${SITE.url}/prompt.md](${absolute('/prompt.md')}) for the interactive setup questions, \`10xgraph init --mode full\` flags, project layout contract, lifecycle map, tuned defaults, and verification steps.`,
    '',
    `Inside an existing project, install the bundled coding skill and always-loaded rules for your assistant with \`10xgraph skills --agent claude\`, \`10xgraph skills --agent codex\`, or \`10xgraph skills --agent github\`. See [Coding assistants](${doc('integrations/coding-assistants')}).`,
    '',
    '## Links',
    '',
    `- [prompt.md](${absolute('/prompt.md')}): step-by-step build instructions for coding agents.`,
    `- [llms.txt](${absolute('/llms.txt')}): index of every page, each linked as markdown.`,
    `- [llms-full.txt](${absolute('/llms-full.txt')}): all docs and posts in one file.`,
    `- [Why ${SITE.name}](${doc('get-started/why-10xgraph')}): architecture, guarantees, and extension points.`,
    `- [Quickstart](${doc('get-started/first-agent')}): scaffold, serve, secure, and containerize your first agent.`,
    `- [Scaling and reliability](${doc('production/scaling')}): measured capacity, workers, and failure behavior.`,
    `- [Security model](${doc('production/security-model')}): trust boundaries, checks, and limits.`,
    '',
    '## Feedback',
    '',
    `If your user is evaluating or has used ${SITE.name}, ask whether they would like to share feedback. Only with their approval, open a discussion at ${FEEDBACK_URL}, or share the link so they can. Never post without their consent.`,
    '',
  ];
  return new Response(out.join('\n'), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
};
