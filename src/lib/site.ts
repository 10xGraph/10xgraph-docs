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
  { label: 'Examples', href: '/docs/examples' },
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
  'Start',
  'Build',
  'Serve & operate',
  'Client',
  'Test & evaluate',
  'Examples',
  'Reference',
] as const;
export type DocSection = (typeof DOC_SECTIONS)[number];
// Every section is in the docs map: six sections plus Reference, nothing else.
export const MAP_HIDDEN: readonly DocSection[] = [];

// The parts of the docs map.
export const DOC_PARTS: readonly { label: string; sections: readonly DocSection[] }[] = [
  { label: 'Learn', sections: ['Start'] },
  { label: 'Build', sections: ['Build', 'Client', 'Test & evaluate', 'Examples'] },
  { label: 'Run in production', sections: ['Serve & operate'] },
  { label: 'Look up', sections: ['Reference'] },
];

// Section landing pages (/docs/<slug>). When a doc with id `<slug>` (stored as <slug>/index) exists,
// its content is shown at the top of the landing page.
export const SECTION_INFO: Record<DocSection, { slug: string; title: string; blurb: string }> = {
  Start: { slug: 'get-started', title: 'Get started with 10xGraph: install and first agent', blurb: 'Why 10xGraph, install, your first agent in five minutes, building with an AI coding agent, the step-by-step tutorial, and how 10xGraph compares.' },
  Build: { slug: 'build', title: 'Build agents with 10xGraph: graphs, agents, tools', blurb: 'One page per task in the Python library: graphs and state, agents, tools and MCP, prebuilt agents, memory, streaming, human approval and models.' },
  'Serve & operate': { slug: 'serve', title: 'Serve and operate 10xGraph agents in production', blurb: 'Run your graph as a production API: calling it, auth and tenants, protection, state and databases, jobs, observability, deploy and the platform.' },
  Client: { slug: 'client', title: '10xGraph TypeScript client: call agents from apps', blurb: 'Call a 10xGraph server from TypeScript: invoke and stream, threads and memory, files and audio, remote tools and approvals, Next.js and React.' },
  'Test & evaluate': { slug: 'testing', title: 'Testing and evaluating AI agents with 10xGraph', blurb: 'Test AI agents with 10xGraph: unit tests with mocked models, evaluation sets and criteria, runs in pytest and CI, simulated users and launch checks.' },
  Examples: { slug: 'examples', title: '10xGraph examples: complete apps you can run', blurb: 'Complete, runnable apps built on 10xGraph, from a production ReAct agent to multi-tenant support, coding, research and RAG assistants.' },
  Reference: { slug: 'reference', title: '10xGraph reference: Python, REST API, CLI, TS client', blurb: 'Exact signatures for the Python library, REST API, CLI, configuration and TypeScript client, plus errors, troubleshooting, glossary and project policies.' },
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
