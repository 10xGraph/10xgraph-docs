import type { APIRoute } from 'astro';
import { SITE } from '../lib/site';
import { absolute, docMarkdownHref } from '../lib/content';

// /prompt.md: build starter instructions behind the "Build with AI" button.
// Every command, flag, import and config key matches main in 10xGraph and 10xgraph-api.
const doc = (id: string) => absolute(docMarkdownHref(id));
const fence = '```';

const INIT_QUESTIONS = `| # | Question | Choices (recommended first) | Flag or action |
|---|---|---|---|
| 1 | Project name | Free text | \`--name\` |
| 2 | Model provider | Google (recommended), OpenAI, Anthropic | \`--provider google\\|openai\\|anthropic\` |
| 3 | What kind of agent | Tool-calling assistant (recommended), fixed JSON output, answers from documents, multi-step planner, several agents, voice | Edit \`graph/agent.py\` from the agent table below |
| 4 | Who calls it, and how users log in | Your own app issues tokens with JWT (recommended), identity provider with a public key (JWT), JWKS URL or non-JWT scheme (custom), local demo only (none) | \`--auth jwt\\|custom\\|none\` |
| 5 | Where conversations are kept | Postgres + Redis (recommended), Postgres + Redis + long-term memory, SQLite (one process), memory (quick try) | \`--storage postgres\\|postgres-memory\\|sqlite\\|memory\` |
| 6 | Background jobs or schedules | None (recommended), Redis, RabbitMQ, Kafka | \`--worker none\\|redis\\|rabbitmq\\|kafka\` |
| 7 | Rate limiting | On (recommended), off | \`--rate-limit\` / \`--no-rate-limit\` |
| 8 | Tracing | Off (recommended), OTLP env config on (for Phoenix, Logfire or LangSmith, configure the \`observability\` block in \`10xgraph.json\`) | \`--otel\` / \`--no-otel\` |
| 9 | Tests and evals | Both (recommended), tests only, evals only, none | \`--tests\` / \`--no-tests\`, \`--evals\` / \`--no-evals\` |
| 10 | Frontend protocol | Plain REST and stream (recommended), WebSocket, AG-UI | \`--websocket\`, \`--ag-ui\` |
| 11 | Coding assistant to set up | Claude Code, Codex, GitHub Copilot, none | Run \`10xgraph skills --agent <claude\\|codex\\|github>\` after \`init\` |`;

const LAYOUT_TREE = `<project>/
├── 10xgraph.json          # server config: agent, auth, cache_store, injectq, observability, test, evaluation
├── .env.example           # every env var the project reads, with safe example values (committed)
├── .env                   # real values (never committed; in .gitignore)
├── pyproject.toml         # dependencies
├── .python-version
├── .pre-commit-config.yaml
├── AGENTS.md              # written by init; updated with the 10xGraph block by \`10xgraph skills --agent codex\`
├── CLAUDE.md              # written by \`10xgraph skills --agent claude\` (or add \`@AGENTS.md\`)
├── graph/
│   ├── __init__.py
│   ├── agent.py           # wiring only: checkpointer, store, container, agent, \`app = agent.compile(...)\`
│   ├── state.py           # custom AgentState subclass: fields only, no logic
│   ├── prompts.py         # optional module you add for system prompts as constants
│   ├── tools/
│   │   ├── __init__.py
│   │   └── <domain>.py    # one module per domain (orders.py, billing.py); plain typed functions with docstrings
│   ├── agents/            # only for a multi-agent setup; one module per sub-agent
│   └── validators/
│       ├── __init__.py
│       ├── validators.py  # input validators (PromptInjectionValidator and custom ones)
│       ├── lifecyle.py    # GraphLifecycleHook classes (matches the template filename imported by manager.py)
│       └── manager.py     # CallbackManager registering validators and hooks
├── auth/                  # only with \`--auth custom\`
│   ├── __init__.py
│   └── agent_auth.py
├── worker/                # only with \`--worker redis|rabbitmq|kafka\`
│   ├── __init__.py
│   └── tasks.py           # @broker.task functions
├── tests/                 # only with \`--tests\`
│   ├── __init__.py
│   ├── conftest.py        # env defaults so the graph imports without real services
│   ├── test_graph_nodes.py
│   ├── test_catalog_tools.py
│   ├── test_agent_eval.py
│   └── test_tools_<domain>.py  # add tests mirroring your modules in graph/tools/
├── evals/                 # only with \`--evals\`
│   ├── __init__.py
│   └── <flow>_eval.py     # discovered by \`10xgraph eval\` (*_eval.py or eval_*.py)
└── extra_api/             # optional: separate FastAPI service for routes the server lacks; calls the graph via 10xgraph-client`;

const LIFECYCLE_MAP = `| Task | The 10xGraph way | Not this |
|---|---|---|
| Start a project | \`10xgraph init --mode full\` with flags | Creating files and folders by hand |
| Add an agent | A prebuilt agent in \`graph/agent.py\` (see Agent choice below) | A hand-written agent loop, a new package layout |
| Add a tool | A typed function with a docstring in \`graph/tools/<domain>.py\` | Tools defined inside \`agent.py\`, classes wrapping \`ToolNode\` |
| Business logic and data access | Inside the tool module (or a helper next to it in \`graph/tools/\`); shared clients bound in the InjectQ container in \`graph/agent.py\` and injected with \`Inject[...]\` | Module globals for clients, data code inside graph nodes, a new \`services/\` or \`core/\` package |
| Change settings | \`10xgraph config\` (browser UI) or \`10xgraph.json\` | Settings hard-coded in Python, a second config file |
| Run locally | \`10xgraph dev\` (serves on \`127.0.0.1:8000\` and opens the playground) | \`uvicorn ...\`, a hand-written FastAPI \`main.py\` |
| Call the agent from a frontend or another service | \`10xgraph-client\` (\`TenxGraphClient\`), or the documented REST and WebSocket routes | Raw \`fetch\` to guessed URLs |
| An endpoint the server does not have | A separate FastAPI service (in \`extra_api/\`) that calls the graph through \`TenxGraphClient\` | Mounting routes into the generated server (not supported) |
| Authentication | \`"auth": "jwt"\` (or \`{"method": "jwt"}\`) | A custom \`BaseAuth\` for normal JWT tokens |
| Roles and access | \`roles\`, \`default_role\`, \`roles_claim\`, \`tenant_claims\` in \`10xgraph.json\`; tools read the verified user from \`config\` | Permission checks hand-written in routes or tools, \`user_id\` arguments on tools |
| Conversation state | \`PgCheckpointer\` passed to \`compile(checkpointer=...)\` | A \`checkpointer\` key in \`10xgraph.json\` (refuses to boot), \`InMemoryCheckpointer\` in production |
| Long-term memory | \`MemoryConfig\` with \`PgVectorStore\` (or \`QdrantStore\` if the user runs Qdrant) | Hand-rolled vector DB code |
| Files and media | The media store and file routes (\`/v1/files\`) | Own file storage code |
| Human approval | \`interrupt()\` (\`from tenxgraph.utils import interrupt\`) and resume | A hand-written approval loop |
| MCP tools | \`ToolNode(client=...)\` with \`mcp_auth=\` for per-user servers | A hand-written MCP client, \`user_id\` or tenant arguments on MCP tools |
| Choose between models per run | \`Agent(model=..., model_registry={...})\` and \`config={"model": name}\` | Several graphs, or \`if\` branches on the model name |
| Background jobs and schedules | \`from tenxgraph_api.jobs import broker\` in \`worker/tasks.py\`; \`10xgraph worker\`, \`10xgraph scheduler\` | Celery, cron, \`asyncio.create_task\` inside a request |
| Unit tests | \`TestAgent\`, \`QuickTest\`, \`MockToolRegistry\` (\`tenxgraph.qa.testing\`); \`10xgraph test\` | Tests that call the real model |
| Quality evaluation | \`10xgraph eval\` with files in \`evals/\` | Hand-written scoring scripts |
| Check the environment | \`10xgraph audit\` | Guessing versions |
| Logs | \`LOG_LEVEL\` (\`INFO\` in production; \`DEBUG\` only while debugging because it shows message text) | \`print\`, own logging setup in the server |
| Traces and metrics | The \`observability\` block in \`10xgraph.json\` (Phoenix, OTLP, LangSmith, Logfire), the \`metrics\` block, and the \`audit\` log | Hand-wired OpenTelemetry, a custom metrics endpoint |
| Rate limits | \`cache_store.rate_limit\` in \`10xgraph.json\` | Custom middleware |
| Prompt-injection checks | Validators in \`graph/validators/\` registered on \`CallbackManager\` | Ad hoc string checks in tools |
| Deploy | \`10xgraph build --docker-compose\` or \`10xgraph build --k8s\` separately (add \`--worker\`, \`--scheduler\` when used) | Combining \`--docker-compose\` and \`--k8s\`, or hand-written Dockerfiles, Compose files or manifests |
| Before production | The [production checklist](${doc('server/production-checklist')}) | Ad hoc environment variables |`;

export const GET: APIRoute = () => {
  const out = [
    `# Build with ${SITE.name}`,
    '',
    `You are building an application on ${SITE.name}. Follow these steps in order. Use the ${SITE.name} way for every task; do not hand-write what the CLI generates.`,
    '',
    '## 1. Ask first (before running `10xgraph init`)',
    '',
    'Ask the user these questions in one round before scaffolding. Mark the recommended choice first. Skip any question the user already answered in their request. If the user says "use the defaults", apply the recommended choices.',
    '',
    INIT_QUESTIONS,
    '',
    '`--cache-store` follows `--storage` (`redis` for `postgres`, `postgres-memory` or any `--worker` other than `none`; `memory` for `memory` and `sqlite`). Ask about `--cache-store` only if the user wants Redis without Postgres.',
    '',
    '## 2. Install, preview, and scaffold',
    '',
    'Install the core package with the chosen provider and storage extras, plus `10xgraph-api` (add `jwt` for JWT auth and `jobs` / `jobs-rabbitmq` / `jobs-kafka` when `--worker` is enabled):',
    '',
    `${fence}bash`,
    '# Swap google-genai for openai or anthropic; add pg_checkpoint, pgvector, or jobs as needed',
    'pip install "10xgraph[google-genai,pg_checkpoint]" "10xgraph-api[jwt]"',
    '',
    '# Preview the generated file list first with --dry-run and show it to the user',
    '10xgraph init --mode full --name <name> --provider <google|openai|anthropic> \\',
    '  --auth jwt --storage postgres --cache-store redis \\',
    '  --tests --evals --worker none --yes --non-interactive --dry-run',
    '',
    '# Generate the project (omit --dry-run once confirmed)',
    '10xgraph init --mode full --name <name> --provider <google|openai|anthropic> \\',
    '  --auth jwt --storage postgres --cache-store redis \\',
    '  --tests --evals --worker none --yes --non-interactive',
    '',
    '# Install the bundled coding skill and always-loaded block (unless the user chose none)',
    '10xgraph skills --agent <claude|codex|github>',
    fence,
    '',
    'Then have the user copy `.env.example` to `.env` and fill in secrets (`GOOGLE_API_KEY` or `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`, `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET_KEY`).',
    '',
    '## 3. Build inside the project layout',
    '',
    'Keep everything inside the generated layout:',
    '',
    `${fence}text`,
    LAYOUT_TREE,
    fence,
    '',
    'Layout rules:',
    '',
    '1. `graph/agent.py` holds wiring only. Import tools, prompts, state, and validators from their own modules.',
    '2. Tool signatures must not take `user` or `tenant` ids. Read the verified caller from `config` (an injectable parameter hidden from the model).',
    '3. Do not create a `services/` folder. Keep domain logic and data access in `graph/tools/<domain>.py` (or a helper module next to it in `graph/tools/`). Bind shared clients once in `graph/agent.py` on the `InjectQ` container (`"injectq": "graph.agent:container"` in `10xgraph.json`) and inject them into tools with `param: Service = Inject[Service]` (and `fresh(param)` from `tenxgraph.utils.injection` when containers are scoped). Never store shared clients in module globals.',
    '4. Optional directories (`auth/`, `worker/`, `tests/`, `evals/`) are created by `10xgraph init` when the feature is enabled. To add one later, copy the template layout rather than inventing new paths.',
    '5. One graph per server process (`"agent": "graph.agent:app"`). Put multiple specialist agents inside one graph under `graph/agents/`.',
    '6. Never add top-level `src/`, `app/`, `api/`, or `core/` packages unless the user explicitly asks.',
    '7. Keep configuration in `10xgraph.json` and secrets in `.env`. Add every new environment variable to `.env.example` in the same change.',
    '8. Keep tests mirroring source modules (for example `tests/test_tools_orders.py` for `graph/tools/orders.py`).',
    '',
    '## 4. Lifecycle map',
    '',
    LIFECYCLE_MAP,
    '',
    '## 5. Decisions',
    '',
    '### Agent choice (`tenxgraph.prebuilt.agent`)',
    '',
    '| User goal | Use | Notes |',
    '|---|---|---|',
    '| Tool-calling assistant (default) | `ReactAgent` | One agent unless the user asks for more |',
    '| Fixed JSON schema output | `StructuredOutputAgent` | Pass a Pydantic schema |',
    '| Answers from documents | `RAGAgent` | Pair with `PgVectorStore` or `QdrantStore` |',
    '| Long multi-step task with planning | `PlanActReflectAgent` | Only when planning is required |',
    '| Several specialists with a coordinator | `SupervisorTeamAgent` | Only when multiple agents are requested |',
    '| Peer-to-peer agent handoff | `SwarmAgent` | Only when peer handoff is requested |',
    '| Realtime voice | `AudioAgent` | Driven with `arealtime()` |',
    '| None of the above fits | `StateGraph`, `Agent`, `ToolNode`, `AgentState` | State clearly why no prebuilt agent fits |',
    '',
    '### Auth choice',
    '',
    '- App or backend issues tokens (shared secret): `"auth": "jwt"`, `JWT_SECRET_KEY` (32+ bytes in production), `HS256`.',
    '- Identity provider with a known public key (`RS*`, `ES*`, `PS*`, `EdDSA`): `"auth": "jwt"`, `JWT_ALGORITHM`, public key in `JWT_SECRET_KEY` (or `JWT_SECRET_KEYS` with `kid`), optional `JWT_ISSUER` and `JWT_AUDIENCE`.',
    '- JWKS URL key fetching or non-JWT auth (API keys, session cookie, mTLS headers): subclass `BaseAuth` in `auth/agent_auth.py` with `"auth": {"method": "custom", "path": "auth.agent_auth:AgentAuth"}`. Return at least `user_id` from `authenticate()`.',
    '- Local demo only: `"auth": null` (never expose publicly).',
    '- Configure RBAC and tenancy in `auth` (`roles`, `roles_claim`, `permissions_claim`, `default_role`, `tenant_claims`), never inside tool arguments.',
    '',
    '### Storage, memory, and cache',
    '',
    '- Production threads: `PgCheckpointer(postgres_dsn=os.environ["DATABASE_URL"], redis_url=os.environ["REDIS_URL"])` passed to `compile(checkpointer=...)`.',
    '- Single local process: `SqliteCheckpointer`. Quick prototype only: `InMemoryCheckpointer`.',
    '- Long-term memory: `MemoryConfig` with `PgVectorStore` (`dsn=os.environ["DATABASE_URL"]`) or `QdrantStore`, plus `"store": "graph.agent:store"` in `10xgraph.json`.',
    '- Multi-worker locks, rate limits, caps, idempotency, and token revocation: `"cache_store": {"type": "redis"}` in `10xgraph.json` with `REDIS_URL`.',
    '',
    '## 6. Tuned defaults: keep them',
    '',
    '1. Pass `postgres_dsn` on `PgCheckpointer` and `dsn` on `PgVectorStore`. Let 10xGraph build the asyncpg pool (it skips `RESET ALL` on release and sets timeouts). Only pass `pg_pool=` / `pool=` if you configure a no-op `reset` function.',
    '2. Set explicit `pool_config={"min_size": ..., "max_size": ...}` so `(checkpointer pool + store pool) * WEB_CONCURRENCY * replicas` stays under Postgres `max_connections` minus headroom for admin and migrations.',
    '3. Never use `InMemoryCheckpointer` or `SqliteCheckpointer` in production or with multiple workers.',
    '4. Never disable safety defaults to silence an error (`STRICT_PRODUCTION_CHECKS=false`, `ORIGINS="*"`, enabled `DOCS_PATH`/`REDOCS_PATH`, `fail_open: true` to hide Redis errors, `enforce_user_isolation=False`, `LOG_REDACT_SECRETS=false`, or `LOG_LEVEL=DEBUG` in production). Fix the root cause instead.',
    '5. Keep a `MessageContextManager` (or another context manager) on every agent so history sent to the model stays bounded.',
    '6. Compile the graph once at import time in `graph/agent.py`. Never compile inside a request or tool.',
    '7. Leave parallel tool execution enabled unless tools have ordering dependencies.',
    '8. Keep `recursion_limit` at the default 25 unless the normal flow requires more, and explain why if you raise it.',
    '',
    '## 7. Verify and finish',
    '',
    '1. Confirm every new environment variable is documented in `.env.example`.',
    '2. Run `10xgraph test` (and `10xgraph eval` if evals are enabled).',
    '3. Run `10xgraph audit` and fix any errors or warnings.',
    '4. Run `10xgraph dev --no-open` and verify at least one request.',
    '5. Generate deploy files with `10xgraph build --docker-compose` or `10xgraph build --k8s` (run them separately; add `--worker` and `--scheduler` when background tasks are used).',
    `6. Review the [production checklist](${doc('server/production-checklist')}) before shipping.`,
    '',
    '## 8. When something is not covered',
    '',
    `- Check [${SITE.url}/llms.txt](${absolute('/llms.txt')}) and markdown doc pages (\`${SITE.url}/docs/<page>.md\`) first.`,
    '- If 10xGraph has no built-in way for a requirement, tell the user before writing code and implement the simplest solution inside the project layout.',
    '- Never work around a suspected 10xGraph bug by subclassing `ToolNode` or overriding private methods; report it instead.',
    '',
  ];
  return new Response(out.join('\n'), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
};
