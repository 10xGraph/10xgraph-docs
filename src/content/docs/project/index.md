---
title: Project, stability and support
seoTitle: "10xGraph project, stability and support"
description: "How 10xGraph is run: MIT license, 1.x stability and deprecation policy, roadmap and known gaps, and where to get help or file a good bug report."
section: "Reference"
group: "Project"
order: 900
label: Overview
updated: "2026-12-23"
---

This page covers 10xGraph as a project: who maintains it, what 1.0 commits to, what is missing, and where to get help. It is MIT licensed, maintained by 10xScale, at version 1.0, after its October 2026 rename from Agentflow.

## Start here

Read the [Changelog](/changelog) first to see what has shipped and which versions are current, then the [Roadmap](#roadmap) for what is missing, partial or deliberately out of scope. The roadmap is where the honest gaps are listed, so it is worth reading before you commit to the project.

If you plan to upgrade, [Upgrade guides](/docs/project/upgrade) cover 1.0 to 1.1 (behavior changes and deprecations), 0.x to 1.0 (what to migrate from 0.10 core, 0.9 API and 0.6 client) and 0.8 to 0.9. For the package rename (new PyPI and npm names, CLI and GitHub org), see [Coming from Agentflow](/docs/get-started/installation). If something breaks, [Getting help](#getting-help) explains what to collect for a bug report that gets fixed, and [Security](/docs/project/security) describes private vulnerability reporting. To send a fix or a doc improvement, start with [Contributing](/docs/project/contributing); the people involved are listed on [Maintainers](/maintainers).

| Where | Answers |
| --- | --- |
| [Changelog](/changelog) | What shipped, and which versions are current |
| [Stability and deprecation](#stability-and-deprecation) | What 1.0 commits to, and how a deprecation works |
| [Upgrade guides](/docs/project/upgrade) | What changes from 1.0 to 1.1, what breaks from 0.10, 0.9 and 0.6 to 1.0, and what broke from 0.8 to 0.9 |
| [Roadmap](#roadmap) | What is missing, partial, or deliberately out of scope |
| [Security](/docs/project/security) | How to report a vulnerability, and what is by design |
| [Getting help](#getting-help) | Where to ask, and how to file a report that gets fixed |
| [Contributing](/docs/project/contributing) | Local setup, conventions, and the checks that gate a merge |
| [Maintainers](/maintainers) | Who maintains 10xGraph, and who has contributed to it |

## At a glance

- **License:** MIT, for the framework, the API server and CLI, and the client. No paid tier and
  no hosted-service requirement.
- **Maintainer:** [10xScale](https://10xscale.ai), which runs 10xGraph in
  production across its own products.
- **Stability:** from 1.0 the public API does not break before 2.0. Anything removed is
  deprecated first and removed only in 2.0. See [Stability and deprecation](#stability-and-deprecation).
- **Requires:** Python 3.12 or newer; Node 20 or newer for the TypeScript client.

<a id="stability-and-deprecation"></a>

## Stability and deprecation policy

10xGraph reached 1.0 on 2026-11-16. The breaking changes that came with 1.0 are done, and the
[upgrade guide](/docs/project/upgrade-to-1.0) lists every one of them. From 1.0 on, the
public API does not change in a way that breaks your code until the next major version, 2.0.
Anything that has to go is deprecated first, keeps working while it is deprecated, and is
removed only in 2.0.

This applies to all three packages: `10xgraph`, `10xgraph-api` and `10xgraph-client`.

### What does not break in 1.x

| Package | Covered |
| --- | --- |
| `10xgraph` | Every documented class, function, argument and import path. A name that starts with `_` is private. |
| `10xgraph-api` | HTTP and WebSocket routes, request and response fields, error codes, `10xgraph.json` keys, CLI commands and their flags, environment variables, and the documented Python extension points such as `BaseAuth`. |
| `10xgraph-client` | Everything exported from the package entry point, and the entry points themselves. |

In a 1.x release we do not remove or rename anything in this table, change what an argument or
key means, or change a default in a way that makes working code fail. If we get one of these
wrong, it is a bug, and we fix it in a patch release.

### What can change in a minor release

Minor releases (1.1, 1.2, ...) add things. They can bring new classes, functions, optional
arguments, config keys, routes, response fields, error codes and trace attributes. Code
written for 1.0 keeps working on any 1.x release. Read new response fields as optional in
your own code, so that a newer server never breaks an older client.

Not covered by this policy: private names (a leading `_`), the wording of log lines and of
human-readable error messages (the error codes are covered), and the internals of the
Postgres schema, which the library migrates itself.

### How a deprecation works

1. The old name or behaviour is marked deprecated: a `DeprecationWarning` in Python, a
   `@deprecated` tag in TypeScript, a notice from the CLI, and a note in the docs. Each one
   names the replacement.
2. The changelog lists it under **Deprecated**, with the migration.
3. It keeps working for at least one minor release, and in practice until 2.0.
4. It is removed only in the next major version, listed under **Breaking** with the
   migration.

A module that moves keeps working at its old import path until 2.0.

### Already deprecated, removed in 2.0

- The `agentflow` import (use `tenxgraph`) and the `agentflow_cli` import (use
  `tenxgraph_api`).
- The `agentflow` CLI command (use `10xgraph`), `agentflow.json` (use `10xgraph.json`) and the
  `AGENTFLOW_*` CLI environment variables (use `TENXGRAPH_*`).
- The `agentflow-bearer` WebSocket subprotocol on the server (use `10xgraph-bearer`).
- The `AgentFlow*` aliases in the TypeScript client (use the `TenxGraph*` names).
- The module-level file tools and their root from the run config.
- `PgVectorStore.adrop_legacy_key_index()` and the legacy key index handling.
- The prebuilt tools `safe_calculator`, `fetch_url`, `google_web_search`, `vertex_ai_search`,
  `file_read`, `file_write`, `file_search` and the `create_*` factories for them, including
  `create_file_tools`. They are deprecated in 1.1.0, emit a `DeprecationWarning` and are removed
  in 2.0. Write your own `@tool` or use an MCP server.
- Config fields that nothing reads: `MultimodalConfig.image_handling`, `document_handling` and
  `supported_doc_types`; `VADConfig.start_sensitivity`, `end_sensitivity`, `prefix_padding_ms` and
  `silence_duration_ms`; `EvalConfig.mock_mode`; `UserSimulatorConfig.thinking_enabled`. They are
  deprecated in 1.1.0 and still accepted. Setting one to a non-default value emits a
  `DeprecationWarning`.

One exception: `AnthropicBatch`, `OpenAIBatch` and `BatchResult` were removed in 1.1.0 without a
deprecation period. They were unfinished and no part of the graph runtime used them. Call the
provider SDK's batch API directly.

### Versions across the three packages

- `major.minor` is the same for `10xgraph`, `10xgraph-api` and `10xgraph-client`.
  `10xgraph` 1.1.x works with `10xgraph-api` 1.1.x and `10xgraph-client` 1.1.x.
- A new feature in any package means all three release the next `X.Y.0` together. A package
  with no changes ships that release as "version alignment, no changes".
- Patch numbers move independently. A patch release contains only bug and security fixes.

Security fixes are released as a patch on the latest 1.x minor release; see
[Security](/docs/project/security). Every release is in the [changelog](/changelog).

<a id="roadmap"></a>

## Roadmap and known gaps

This section is the honest inventory: things that are announced, half-built, or
deliberately absent. It exists so you can tell whether 10xGraph fits your
project before you find out the hard way.

Dated planning and prioritisation happen in the open on GitHub:

- [Issues](https://github.com/10xGraph/10xGraph/issues) for tracked work
- [Discussions](https://github.com/10xGraph/10xGraph/discussions) for proposals
- [Releases](https://github.com/10xGraph/10xGraph/releases) for what actually shipped

Nothing in this section is a delivery commitment. If a gap blocks you, say so in an
issue: real demand reorders the list.

---

### In 1.0

These ship in 1.0.

- **Background jobs, worker and scheduler.** `10xgraph worker`, `10xgraph scheduler`, the `/v1/tasks` routes and the `worker` config key, on a TaskIQ broker. See [Run background tasks with a worker](/docs/serve/jobs#worker).
- **Audit log and JSON logs.** Metadata-only audit events (the `audit` config block) and `LOG_FORMAT=json`. 10xGraph writes the lines to stdout and stores nothing; your log pipeline keeps them. See [Audit log](/docs/serve/security/audit-log).

The [control mapping](/docs/serve/platform/control-mapping) lists what 10xGraph does and does not provide for SOC 2 and ISO 27001 audits. It is a docs page, not a product feature.

---

### Not implemented yet

#### Per-tool permissions

Role-based tool allow-lists are planned, so a role can allow one tool and deny another from configuration.

**Today:** routes are guarded by role permissions (for example `graph:invoke`), and tools receive the verified identity in `config` and check access themselves, for example with `can()`. See [authentication and authorization](/docs/serve/security/auth).

#### Agent-to-Agent (A2A) serving

The core package ships an optional `a2a_sdk` extra, but the API server does not
expose an A2A endpoint. The `a2a` routers were removed from the CLI package in a
recent release because they were commented out, never mounted, and shipping as
dead code in the wheel. They can be restored from git history when the surface is
actually built.

**Today:** agents talk to each other in-process through
[handoffs](/docs/build/multi-agent) and
[supervisor or swarm topologies](/docs/build/prebuilt/supervisor-team-agent).
Cross-process agent calls go over the normal REST API.

#### File attachments in the playground

The playground's **Files** page is a placeholder marked "Soon", and the paperclip
button in the chat composer is inert.

**Today:** file upload works over the REST API and the TypeScript client. See
[send images and documents](/docs/client/media).

#### Server-owned schemas for client tools

`registerToolHandler()` stores a handler locally. Tools the browser can execute
must be declared under `remote_tools` in server `10xgraph.json`.

See [register remote tools](/docs/client/tools-and-approval).

---

### Partial support

| Area | What works | What does not |
| --- | --- | --- |
| Gemini explicit context caching | Caching through the provider directly | `SummaryContextManager` does not accept `cached_content`, and caching is not wired through `CriterionConfig`. See [Google provider](/docs/build/models#google). |
| OpenAI evaluation judge | The judge calls `call_llm` normally | Extra kwargs are not forwarded from the judge configuration. See [OpenAI provider](/docs/build/models#openai). |
| `ExactMatchCriterion` | Usable by constructing it directly | Not reachable through `CriteriaConfig`, which forbids unknown keys and has no `exact_match` field. |
| Light theme on this docs site | Readable and complete | Tuned less carefully than the dark theme, which is canonical. |

---

### Deliberately out of scope

These are not gaps. They are decisions, and they are unlikely to change.

- **No hosted control plane.** 10xGraph is a library plus a server you run. There
  is no account, no telemetry phoning home, and no paid tier gating features.
- **No LangChain dependency.** Provider clients are implemented directly. That is
  why the dependency tree is small and why LangChain integrations do not drop in
  unchanged.
- **No sandboxing of tools.** Tools run with the privileges of the host process
  by design. Isolation is your deployment's job. See the
  [security policy](/docs/project/security).
- **No prompt-injection guarantee.** The framework gives you validators,
  per-tool authorization, and human-in-the-loop interrupts. It does not claim to
  make a language model safe to point at untrusted input.

---

### Stability commitments

From 1.0 on, the public API does not break before 2.0. Anything that has to go is
deprecated first, keeps working while deprecated, and is removed only in 2.0. Moved
modules keep working at their old import path. See
[Stability and deprecation policy](#stability-and-deprecation).


## Getting help

### Start here

Most problems have a page already:

| Symptom | Page |
| --- | --- |
| `pip install` fails, wrong Python version, `tenxgraph` not found | [Installation troubleshooting](/docs/troubleshooting#installation) |
| Server will not start, 401/403, CORS, rate limits | [API server troubleshooting](/docs/troubleshooting#api-server) |
| Streaming stalls, types missing, upload fails | [Client troubleshooting](/docs/troubleshooting#client) |
| Playground shows nothing, or a page is empty | [Playground troubleshooting](/docs/troubleshooting#playground) |
| You have an error code like `GRAPH_ROUTING_001` | [Error codes](/docs/reference/error-codes) |
| Something worked on 1.0 and broke on 1.1 | [Upgrade to 1.1](/docs/project/upgrade) |
| Something worked in 0.10 (core), 0.9 (API) or 0.6 (client) and broke on 1.0 | [Upgrade to 1.0](/docs/project/upgrade-to-1.0) |
| Something worked in 0.8 and broke after upgrading to 0.9 | [Upgrade to 0.9](/docs/project/upgrade-to-0.9) |

Search covers every page on this site. Press <kbd>Ctrl</kbd> + <kbd>K</kbd>.

### Ask a question

- **GitHub Discussions** on [10xGraph/10xGraph](https://github.com/10xGraph/10xGraph/discussions)
  for usage questions, design questions, and "is this the right approach"
  conversations.
- **GitHub Issues** on the repository for the package that misbehaves:
  the core library, the CLI and API server, or the TypeScript client.

For a security problem, do not use either. Follow the
[security policy](/docs/project/security).

### File a good bug report

A report that includes the following usually gets a fix in one round trip
instead of three.

```bash
# Versions of everything involved
10xgraph version
python --version
pip show 10xgraph 10xgraph-api | grep -E "Name|Version"
node --version && npm list 10xgraph-client @10xscale/agentflow-client
```

Then include:

1. **What you expected and what happened.** The full traceback or the failing
   HTTP response body, not a paraphrase.
2. **A minimal graph that reproduces it.** Strip the tools and prompts down to
   the smallest thing that still fails. Most bugs shrink to 20 lines.
3. **Your configuration.** The relevant part of `10xgraph.json`, which
   checkpointer and store you use, and whether you run with `MODE=production`.
   Redact secrets.
4. **Whether it reproduces without persistence.** Swapping `PgCheckpointer` for
   `InMemoryCheckpointer` separates a storage problem from a graph problem
   immediately.

If the run is long, enable structured logging and attach the records for the
failing run. They carry `run_id`, `thread_id`, and `node`, so a single run can be
extracted from a busy log:

```python
from tenxgraph.utils.logging import setup_structured_logging

setup_structured_logging()
```

### Commercial support

10xGraph is built and maintained by [10xScale](https://10xscale.ai). For
commercial support, architecture review, or production onboarding, contact
[contact@10xscale.ai](mailto:contact@10xscale.ai).

### Contributing a fix

Found the bug and know the fix? See [contributing](/docs/project/contributing).
