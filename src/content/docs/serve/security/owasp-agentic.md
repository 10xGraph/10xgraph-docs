---
title: "OWASP Top 10 for Agentic Applications: 10xGraph control mapping"
seoTitle: "OWASP Top 10 for agentic apps: controls"
description: "Map each risk in the OWASP Top 10 for Agentic Applications (2026) to the 10xGraph controls that address it, and see what your team still owns for each one."
section: "Serve & operate"
group: "Security"
order: 145
label: "OWASP agentic mapping"
updated: "2026-12-23"
faq:
  - q: "Does 10xGraph make an agent compliant with the OWASP Top 10 for Agentic Applications?"
    a: "No. The OWASP list is a set of risks, not a certification. This page shows which 10xGraph controls reduce each risk and what you still have to do, such as writing the tool policy and running the sandbox."
  - q: "Which 10xGraph control covers the most OWASP agentic risks?"
    a: "ToolGuard. It checks every local and MCP tool call against an allow list, the caller's permissions and your argument rule, and can pause for a human yes. It helps with goal hijack, tool misuse, privilege abuse and rogue behaviour."
  - q: "Which OWASP agentic risks does 10xGraph not cover?"
    a: "10xGraph has no sandbox for running code (ASI05) and no agent-to-agent network protocol (ASI07). For both you bring your own runtime and its controls; the framework only connects to them."
---

The OWASP Top 10 for Agentic Applications (2026 edition) lists the ten risks that matter most when an LLM can plan, call tools and act. This page maps each risk to the 10xGraph controls that reduce it, and names what stays with you. It is a map, not a certification: no framework closes these risks on its own.

Source: [OWASP Top 10 for Agentic Applications for 2026](https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/), OWASP GenAI Security Project, published 9 December 2025. The IDs and names below are OWASP's. The one-line descriptions are short paraphrases; read the official text before you cite a risk in a review.

For the general line between what 10xGraph enforces and what you own, see [Shared responsibility](/docs/serve/security#shared-responsibility). For SOC 2, ISO 27001 and GDPR, see [Control mapping](/docs/serve/platform/control-mapping).

## How to read the status

| Status | Meaning |
|---|---|
| Partly built in | 10xGraph gives you controls for part of the risk. The row names the rest. |
| Stays with you | 10xGraph has no control for the risk. It lives in your own runtime or process. |

No row is marked fully built in. Every agentic risk depends on a policy only you can write: which tools an agent gets, who may approve what, which content you trust.

## The mapping

| ID and risk | What it means | 10xGraph controls | You own |
|---|---|---|---|
| **ASI01 Agent Goal Hijack** | Partly built in. Injected text in a message, page, file or tool reply changes what the agent is trying to do. | Tool result fencing, on by default: tool output reaches the model as data, not instructions ([Tool result fencing](/docs/serve/security/zero-trust-agents#tool-result-fencing)). `PromptInjectionValidator` on incoming messages, in the Full setup by default, and `after_invoke` checks on tool, MCP and RAG output ([Prompt-injection checks](/docs/serve/security/protect-the-server#prompt-injection)). `ToolGuard` blocks the action a hijacked goal leads to ([ToolGuard](/docs/serve/security/zero-trust-agents#toolguard)). | Checks on every tool that reads untrusted content, tuning the keyword list, and the system prompt. Pattern checks and fences lower the odds; they do not stop every injection. |
| **ASI02 Tool Misuse and Exploitation** | Partly built in. The agent uses a legitimate tool in a harmful way: deletes data, runs up cost, leaks data. | `ToolGuard` with an allow list, per-tool permissions (`tools:<name>`), an argument check that fails closed, and approval patterns. A denied call never runs ([Zero-trust agents](/docs/serve/security/zero-trust-agents)). Result size caps (`max_result_chars`, `mcp_max_result_chars`). A cap on parallel tool calls per turn, and rate limits ([Rate limiting](/docs/serve/security/protect-the-server#rate-limiting)). The tool ledger stops a replay from running a finished call twice ([Replay-safe tools](/docs/build/replay-safe-tools)). | Which tools each agent gets, the argument rules, idempotency keys for payment and email providers. Client tools and skill tools are not seen by `ToolGuard`. |
| **ASI03 Identity and Privilege Abuse** | Partly built in. The agent acts with more rights than the user it serves, or reuses a credential beyond its scope. | The caller's verified `Identity` reaches every tool in `config["user"]`; the server never reads a user id from state or messages ([Security model](/docs/serve/security#security-model)). Roles, permissions and reach ([Authentication and roles](/docs/serve/security/auth)). Owner and tenant scoping in storage ([Tenancy](/docs/serve/security/tenancy)). `mcp_auth` and `UserCredential` send each user's own credential to MCP servers and services ([Call services as the user](/docs/serve/security/auth#call-services-as-the-user)). `ToolGuard(strict=True)` denies a guarded tool when there is no identity. | The identity provider, token lifetimes, token exchange, the role table, and the authorization checks inside your own tools. With `auth: null` there is no identity to check. |
| **ASI04 Agentic Supply Chain Vulnerabilities** | Partly built in. A tool, MCP server, prompt or plugin the agent loads at run time is compromised. | `mcp_include` and `mcp_exclude` limit which MCP tools are shown and callable. `mcp_max_description_chars` caps tool descriptions. `ToolGuard` and `after_invoke` checks apply to every MCP call ([Use MCP tools](/docs/build/mcp#tune-how-a-toolnode-uses-an-mcp-server)). MCP output is fenced like any tool result. | Choosing, pinning and reviewing MCP servers, packages and skills. 10xGraph does not verify where a server or package came from, and the tool list is cached until you refresh it. |
| **ASI05 Unexpected Code Execution (RCE)** | Stays with you. Text the model writes ends up executed as code. | 10xGraph has no code execution tool and no sandbox runtime. The built-in calculator parses arithmetic only. A sandbox behind MCP is an ordinary MCP tool, so `ToolGuard`, approvals and the audit log apply to the call ([Sandboxes](/docs/serve/security/zero-trust-agents#sandboxes-through-mcp-or-provider-tools)). | The sandbox itself (E2B, Modal, Docker or your own), its network and credentials. Code inside the sandbox that calls tools directly skips every 10xGraph check. |
| **ASI06 Memory & Context Poisoning** | Partly built in. Tampered memory or context changes the agent's behaviour long after the first conversation. | Every memory records its `origin`; trusted-only retrieval reads only `user` and `system` memories; `ttl` and `expires_at` expire them; `adelete_expired()` removes them ([Memory origin and expiry](/docs/build/memory#memory-origin-and-expiry)). Preloaded memories ride in a fenced block, never at system rank ([Why memories are not system text](/docs/build/memory#why-memories-are-not-system-text)). Clients cannot write `context_summary` or forge assistant turns. | Turning on trusted-only retrieval and a TTL, scheduling cleanup, validating what you write to the store and reviewing what the model saved. |
| **ASI07 Insecure Inter-Agent Communication** | Stays with you. Spoofed or altered messages between agents misdirect them. | 10xGraph has no agent-to-agent network protocol. Multi-agent teams run as nodes of one graph in one process, with one verified identity, and `SwarmMemberConfig(can_handoff_to=...)` limits who may hand off to whom ([Multi-agent graphs](/docs/build/multi-agent)). For links the app opens, see [mutual TLS](/docs/serve/security/protect-the-server#mutual-tls). | Authentication, message integrity and mTLS between agents that run as separate services, and what each agent accepts from another. |
| **ASI08 Cascading Failures** | Partly built in. One bad output or false signal spreads through automated steps and grows at each one. | `recursion_limit` (default 25 steps), a run timeout (300 s in production), a per-user cap on runs in flight, rate limits and a cap on parallel tool calls ([Security model](/docs/serve/security#security-model)). Model retries and fallbacks (`retry_config`, `fallback_models`). `stop` ends a running thread. | Budgets per run and per user, circuit breakers on your downstream services, and checks between steps that act on another agent's output. |
| **ASI09 Human-Agent Trust Exploitation** | Partly built in. A confident, polished answer convinces a person to approve a harmful action. | `ToolGuard(approval=...)` pauses before a tool runs and gives the reviewer the exact tool name and arguments, not the model's summary ([Human approval](/docs/serve/security/zero-trust-agents#human-approval)). `resume_interrupt_id` stops a stale answer from approving the next request ([Pause for human input](/docs/build/human-approval#add-approval)). The audit log records who approved or rejected each call ([Audit log](/docs/serve/security/audit-log)). | The review screen, who may approve, training reviewers, and showing the raw arguments rather than the model's text. |
| **ASI10 Rogue Agents** | Partly built in. An agent drifts from its purpose, hides what it does or acts on its own. | `ToolGuard` limits what it can do whatever its intent. The audit log records every server tool call with its outcome, including denials ([Audit log](/docs/serve/security/audit-log)). Denials are logged with the user id and marked on OTEL spans as `tenxgraph.tool.denied`. Rate limits, run caps and `stop` bound and end a run. | Monitoring and alerting on the audit stream, storing it with tamper protection, and evaluating agent behaviour before release. |

## Notes on the controls

- **ToolGuard is opt-in.** You register it on the `CallbackManager` you pass to `compile()`. Without it, every tool the model can see runs. It covers local and MCP tools; client tools, skill tools and provider server tools never pass through it.
- **Fencing and validators are not a wall.** They make injected text less likely to work. The guard and approvals behind them limit the damage when it does.
- **The audit log stores nothing.** It writes metadata-only lines (no prompts, arguments or results) to your sinks. Retention and tamper protection come from where you ship them.
- **The default cache store is per process.** Rate limits, run caps and revocations hold across workers only with a Redis or custom cache store.

## How to use this mapping

1. **Find your exposure.** For each risk, list the agents and tools it touches. An agent that only reads public docs has a different ASI02 row from one that can issue refunds.
2. **Turn on the controls.** Start from the Full setup (`10xgraph init --mode full`), then add `ToolGuard` with an allow list and `strict=True`, approvals on tools with side effects, trusted-only memory retrieval with a TTL, and a Redis cache store.
3. **Write down what you own.** Copy the "You own" column into your threat model or security review, and name an owner and a control for each line.
4. **Test it.** Send a known injection and confirm it is blocked, call a tool without its permission and confirm the denial, and check that each event reaches your audit sink. The [security model](/docs/serve/security#security-model) has checks you can run.
5. **Recheck on change.** Adding a tool, an MCP server, a memory scope or a new agent changes the rows. Review the mapping when you do, and when OWASP updates the list.

## Related pages

- [Security overview](/docs/serve/security): Security model and shared responsibility.
- [Zero-trust agents](/docs/serve/security/zero-trust-agents): ToolGuard, approvals and tool result fencing.
- [Protect the server](/docs/serve/security/protect-the-server): Validators, prompt-injection checks and rate limits.
- [Audit log](/docs/serve/security/audit-log): What is recorded and where it goes.
- [Replay-safe tools](/docs/build/replay-safe-tools): The tool ledger and its limits.
