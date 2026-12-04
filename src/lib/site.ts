// Single source of truth for site-wide facts. Keep in sync with POSITIONING.md at the repo root.

export const SITE = {
  name: '10xGraph',
  url: 'https://10xgraph.com',
  tagline: '10xGraph by 10xScale: graph engineering for production AI agents.',
  description:
    'Open-source, self-hosted infrastructure for AI applications: API server, auth and roles, tenant isolation, durable state, background jobs, metrics and deploy files.',
  // Canonical repo URLs. The docs repo moved from 10xHub/agentflow-docs; GitHub redirects the
  // old URL, but "Edit this page" links should not depend on the redirect.
  github: 'https://github.com/10xGraph/10xGraph',
  docsRepo: 'https://github.com/10xGraph/10xgraph-docs',
  docsBranch: 'main',
  // Hosted playground (agentflow-playground/, Cloudflare). `10xgraph dev` opens it by default; the
  // CLI's DEFAULT_PLAYGROUND_URL is this same URL.
  playground: 'https://play.10xgraph.com',
  version: '1.0.0',
  locale: 'en_US',
  org: { name: '10xScale', url: 'https://10xscale.ai' },
  formerName: 'Agentflow',
} as const;

export const NAV = [
  { label: 'Build', href: '/build' },
  { label: 'Docs', href: '/docs' },
  { label: 'Docs map', href: '/docs/map', wideOnly: true },
  { label: 'Blog', href: '/blog' },
] as const;

// Blog categories. Every post has exactly one `kind`; each kind with posts gets /blog/kind/<kind>.
// Rules for what belongs in each: CONTENT_GUIDE.md at the repo root.
export const BLOG_KINDS = {
  tutorial: { label: 'Tutorials', blurb: 'Problem-first builds with 10xGraph: real use cases for AI agents, with complete working code you can run yourself, each one tested end to end.' },
  paper: { label: 'Papers', blurb: 'Research papers on AI agents, implemented in 10xGraph and actually run, with the results we measured, what each run cost, and the limits we hit along the way.' },
  engineering: { label: 'Engineering', blurb: 'How 10xGraph works inside and why: engineering notes on failure modes, storage, auth and the agent runtime, and the reasoning behind each design.' },
  release: { label: 'Releases', blurb: 'What changed in notable 10xGraph releases of the core, API server and TypeScript client, and how to upgrade. Every published version is in the changelog.' },
  news: { label: 'News', blurb: 'Project announcements from the 10xGraph team: the rename from Agentflow, new packages, the GitHub org move and roadmap updates.' },
} as const;
export type BlogKind = keyof typeof BLOG_KINDS;

// Docs sections, in reading order: learn (install, concepts), build, run in production, look up,
// then the hidden ones. A doc picks its section with the `section` frontmatter field and,
// optionally, a `group`. DOC_PARTS below groups them for the docs map.
export const DOC_SECTIONS = [
  'Get started',
  'Concepts',
  'Build agents',
  'Testing and evaluation',
  'Integrations',
  'Examples',
  'TypeScript client',
  'Platform',
  'API server',
  'Security and access',
  'Data and state',
  'Background jobs',
  'Observability',
  'Deploy',
  'Reference',
  'Troubleshooting',
  'Glossary',
  'Compare',
  'Project',
] as const;
export type DocSection = (typeof DOC_SECTIONS)[number];
// Sections reached from the footer and in-page links, not the docs map.
export const MAP_HIDDEN: readonly DocSection[] = ['Glossary', 'Compare', 'Project'];

// The four parts of the docs map. Hidden sections are in no part.
export const DOC_PARTS: readonly { label: string; sections: readonly DocSection[] }[] = [
  { label: 'Learn', sections: ['Get started', 'Concepts'] },
  { label: 'Build', sections: ['Build agents', 'Testing and evaluation', 'Integrations', 'Examples', 'TypeScript client'] },
  { label: 'Run in production', sections: ['Platform', 'API server', 'Security and access', 'Data and state', 'Background jobs', 'Observability', 'Deploy'] },
  { label: 'Look up', sections: ['Reference', 'Troubleshooting'] },
];

// Section landing pages (/docs/<slug>). When a doc with id `<slug>/index` exists, its content
// is shown at the top of the landing page.
export const SECTION_INFO: Record<DocSection, { slug: string; title: string; blurb: string }> = {
  'Get started': { slug: 'get-started', title: 'Get started with 10xGraph: install and first agent', blurb: 'Install 10xGraph, build and serve a first agent, then follow the tutorial from a hand-built graph to a tested, served agent.' },
  Platform: { slug: 'production', title: '10xGraph platform: what runs around your code', blurb: 'What 10xGraph runs for you, how it is built, what it secures and scales, what you still own, and the SOC 2 and ISO 27001 control mapping.' },
  'Security and access': { slug: 'security', title: 'Security and access: auth, roles, tenancy, audit', blurb: 'Authentication, roles and reach, tenant isolation, rate limits, security headers, prompt-injection validators and the audit log.' },
  'Data and state': { slug: 'data', title: 'Data and state: threads, memory and your databases', blurb: 'Checkpointing, durability, long-term memory, the cache store, Postgres and Redis, your own database, and backup and restore.' },
  'Background jobs': { slug: 'jobs', title: 'Background jobs: worker, scheduler and tasks', blurb: 'Run Python tasks on a TaskIQ worker with schedules, progress and cancel, as the user who queued them, or in process for small jobs.' },
  Observability: { slug: 'observability', title: 'Observability: logs, metrics, traces and events', blurb: 'JSON logs and request ids, Prometheus metrics, OpenTelemetry traces to Phoenix, Logfire, LangSmith or OTLP, and event publishers.' },
  Deploy: { slug: 'deploy', title: 'Deploy 10xGraph: Docker, Compose and Kubernetes', blurb: 'Generate Docker, Compose and Kubernetes files with 10xgraph build, run many replicas safely, set ID generators, and shut down without losing runs.' },
  Concepts: { slug: 'concepts', title: '10xGraph concepts: graphs, state, agents, tools', blurb: 'How the engine works: graphs, state, messages, agents, tools, routing, interrupts, streaming, injection, context, errors, remote tools, media and extensions.' },
  'Build agents': { slug: 'guides', title: 'Build agents with 10xGraph: Python guides', blurb: 'Task guides for the Python library: agents and graphs, prebuilt agents and tools, MCP, memory, multi-agent flows, streaming, safety and observability.' },
  'API server': { slug: 'server', title: 'The 10xGraph API server: run, secure, deploy', blurb: 'Run your graph as a production API: configuration, auth, rate limits, streaming, WebSockets, AG-UI, files, observability and deployment.' },
  'TypeScript client': { slug: 'client', title: '10xGraph TypeScript client: call agents from apps', blurb: 'Call a 10xGraph server from TypeScript: invoke, stream, threads, remote tools, files, memory, realtime audio, errors and Next.js.' },
  'Testing and evaluation': { slug: 'testing', title: 'Testing and evaluating AI agents with 10xGraph', blurb: 'Test AI agents with 10xGraph: unit tests with mocked models, evaluation sets, criteria, simulated users, pytest evals, reports and quality gates in CI.' },
  Integrations: { slug: 'integrations', title: '10xGraph integrations: models, frameworks, storage', blurb: 'Use 10xGraph with OpenAI, Google and Anthropic models, FastAPI, CopilotKit, Postgres and Redis, and AI coding assistants.' },
  Examples: { slug: 'examples', title: '10xGraph examples: walkthroughs and use cases', blurb: 'Walkthroughs of the examples in the repository, from a single tool agent to MCP and multi-agent systems, plus complete use cases.' },
  Reference: { slug: 'reference', title: '10xGraph reference: Python, REST API, CLI, TS client', blurb: 'Exact signatures and options for the 10xGraph Python library, the REST API, the CLI and 10xgraph.json configuration, the TypeScript client and error codes.' },
  Troubleshooting: { slug: 'troubleshooting', title: 'Troubleshooting 10xGraph: install, server, client', blurb: 'Symptoms, causes and fixes for 10xGraph problems with installation, model providers, the API server, deployments, the TypeScript client and the playground.' },
  Glossary: { slug: 'glossary', title: 'AI agent glossary: key terms, explained', blurb: 'Plain definitions of AI agent terms: agents, ReAct, state graphs, memory, MCP, RAG, streaming, durable execution and idempotent tool calls.' },
  Compare: { slug: 'compare', title: '10xGraph compared with other agent frameworks', blurb: 'How 10xGraph compares with LangGraph, CrewAI, AutoGen, LlamaIndex agents and Google ADK, side by side, and when each one is the better pick for your agents.' },
  Project: { slug: 'project', title: '10xGraph project: roadmap, security, upgrades', blurb: 'How the 10xGraph project is run: roadmap, security policy, stability and versioning, upgrade guides to 1.0 and 1.1, maintainers, support and contributing.' },
};

// Project policies linked from the footer: the license file, plus the docs pages for contributing and security.
export const POLICIES = [
  { label: 'License (MIT)', href: 'https://github.com/10xGraph/10xGraph/blob/main/LICENSE' },
  { label: 'Contributing', href: '/docs/project/contributing' },
  { label: 'Security policy', href: '/docs/project/security' },
] as const;

// Packages that publish releases, with the names they are published under today.
export const PACKAGES = {
  core: { label: 'Core framework', registry: 'PyPI', name: '10xgraph', url: 'https://pypi.org/project/10xgraph/' },
  api: { label: 'API server and CLI', registry: 'PyPI', name: '10xgraph-api', url: 'https://pypi.org/project/10xgraph-api/' },
  client: { label: 'TypeScript client', registry: 'npm', name: '10xgraph-client', url: 'https://www.npmjs.com/package/10xgraph-client' },
} as const;
export type PackageKey = keyof typeof PACKAGES;
