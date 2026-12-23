---
title: Give an agent Agent Skills
description: Add Agent Skills (SKILL.md folders with scripts, references and assets) to a 10xGraph Agent, validate them, and observe when the model uses them.
section: "Build"
group: "Extend"
order: 520
label: Skills
updated: "2026-12-23"
faq:
  - q: "What is the difference between on-demand and session mode?"
    a: "In on-demand mode the system prompt lists each skill's name and description and the model calls activate_skill when a request matches. In session mode the framework preloads one or more skills or skill files named by a state field before every call, with no catalog and no extra tool round trip."
  - q: "How does the agent read files bundled with a skill?"
    a: "When a skill folder contains extra files such as references/ or scripts/, the agent gets a read_skill_resource tool. The SKILL.md body tells the model which file to open, and reads are capped by max_resource_bytes."
  - q: "How do I check that a skill follows the spec?"
    a: "Call validate_skill(path) from tenxgraph.core.skills, which returns diagnostics, or run 10xgraph skills --validate. The format follows the Agent Skills specification at agentskills.io."
---

A skill is a folder of instructions, and optionally scripts, reference docs and data, that an agent loads only when a task needs it. 10xGraph follows the [Agent Skills specification](https://agentskills.io/specification), so the same folder works in 10xGraph, Claude Code, Codex and GitHub Copilot.

This page covers writing a skill, attaching it to an `Agent`, checking it, seeing when the model uses it, and pinning one skill per session. It ends with a runnable example of both modes. (Agent Skills are different from the [10xGraph skill for coding assistants](/docs/get-started/coding-assistants), which is a Claude Code plugin.) For every option, see the [Skills reference](/docs/reference/python/skills).

## On this page

- [Prerequisites](#prerequisites)
- [Step 1: Create a skill folder](#step-1-create-a-skill-folder)
- [Step 2: Check the skill](#step-2-check-the-skill)
- [Step 3: Attach the skills to an agent](#step-3-attach-the-skills-to-an-agent)
- [Step 4: Let the model read scripts and references](#step-4-let-the-model-read-scripts-and-references)
- [Step 5: See when a skill is used](#step-5-see-when-a-skill-is-used)
- [Pin one skill per session instead](#pin-one-skill-per-session-instead)
- [Reuse skills written for other tools](#reuse-skills-written-for-other-tools)
- [Example: on-demand skills and per-tenant session mode](#example)
- [Troubleshooting](#troubleshooting)
- [Run it in production](#run-it-in-production)
- [Related](#related)

## Prerequisites

```bash
pip install "10xgraph[openai]"
```

The examples use `gpt-4o` and need `OPENAI_API_KEY`. Any model your installed provider supports works.

---

## Step 1: Create a skill folder

Put each skill in its own folder. The folder name must match the skill's `name`. `.agents/skills/` is the usual place for project skills:

```text
my_app/
├── graph.py
└── .agents/skills/
    └── invoice-review/
        ├── SKILL.md
        ├── references/
        │   └── approval-policy.md
        └── scripts/
            └── check_totals.py
```

`SKILL.md` starts with YAML frontmatter and continues with the instructions:

```markdown
---
name: invoice-review
description: >-
  Review supplier invoices for errors and policy violations. Use when the user
  shares an invoice or asks whether an invoice can be approved.
metadata:
  triggers: "review this invoice; can I approve this invoice"
  tags: "finance"
  priority: "5"
---

# Invoice review

1. Check the line items add up to the total. The calculation used by the
   finance team is in scripts/check_totals.py.
2. Check the invoice against references/approval-policy.md.
3. Reply with APPROVE or REJECT and the reasons.
```

Guidelines for the frontmatter:

- **`description` is what the model uses to pick the skill.** Say what the skill does and when to use it, with the words users actually type. It can be up to 1024 characters.
- **`metadata` values must be strings.** Quote numbers (`priority: "5"`). `triggers` (example requests, `;`-separated), `tags` and `priority` are optional 10xGraph extensions. The catalog shows triggers as hints and orders skills by priority.
- **Refer to bundled files with paths relative to the skill folder**, such as `references/approval-policy.md`, not paths from the project root.
- **Keep `SKILL.md` under 500 lines.** Move long material into `references/`; the model reads it only when needed.

---

## Step 2: Check the skill

```bash
10xgraph skills --validate .agents/skills
```

The command lists each skill as valid or invalid and explains every problem. For example, it reports a `name` that doesn't match its folder, unquoted metadata numbers, unknown frontmatter fields, or a `references/...` path that doesn't exist. It exits with status `1` on errors, so you can run it in CI.

From Python:

```python
from tenxgraph.core.skills import validate_skill

for issue in validate_skill(".agents/skills/invoice-review"):
    print(issue)
```

---

## Step 3: Attach the skills to an agent

Skills need a `ToolNode`, because the model loads them through tools:

```python
from tenxgraph.core.graph import Agent, StateGraph, ToolNode
from tenxgraph.core.skills import SkillConfig
from tenxgraph.core.state import AgentState
from tenxgraph.utils.constants import END

tool_node = ToolNode([])

agent = Agent(
    model="gpt-4o",
    system_prompt=[{"role": "system", "content": "You are a finance assistant."}],
    tool_node="TOOL",
    skills=SkillConfig(skills_dir=".agents/skills"),
)

def route(state: AgentState) -> str:
    last = state.context[-1]
    return "TOOL" if getattr(last, "tools_calls", None) else END

graph = StateGraph()
graph.add_node("MAIN", agent)
graph.add_node("TOOL", tool_node)
graph.add_conditional_edges("MAIN", route, {"TOOL": "TOOL", END: END})
graph.add_edge("TOOL", "MAIN")
graph.set_entry_point("MAIN")
app = graph.compile()
```

When the graph compiles, 10xGraph adds two tools to the `TOOL` node:

| Tool | What the model uses it for |
|---|---|
| `activate_skill(skill_name)` | Load a skill's instructions. Returns the `SKILL.md` body in `<skill_content>` tags, with a list of the skill's bundled files. |
| `read_skill_resource(skill_name, path)` | Read one bundled file, such as `references/approval-policy.md` or `scripts/check_totals.py`. Only added when some skill has bundled files. |

It also adds an `<available_skills>` list with every skill's name and description to the system prompt, so the model knows what it can load.

To load skills from several folders, pass a list. When two skills share a name, the one from the earlier folder wins:

```python
SkillConfig(skills_dir=[".agents/skills", "/opt/company-skills"])
```

---

## Step 4: Let the model read scripts and references

`read_skill_resource` returns any file in the skill folder as text: markdown, Python and shell scripts, scripts without an extension, JSON, CSV. The model can read `scripts/check_totals.py` to follow the exact calculation, or open a template from `assets/`.

A few limits apply:

- Nothing is executed. Reading a script only shows its source.
- Files larger than `max_resource_bytes` (256 KB by default) are cut off with a note.
- Binary files, such as images, are described by name and size instead of shown.
- Paths outside the skill folder are refused, including `..` segments, absolute paths and symlinks that point elsewhere.

If the agent also has its own shell tool and should run the bundled scripts, turn on `include_skill_path`. The activation result then includes the skill's absolute folder path:

```python
SkillConfig(skills_dir=".agents/skills", include_skill_path=True)
```

It is off by default so server paths aren't shown to the model.

---

## Step 5: See when a skill is used

Calls to `activate_skill` and `read_skill_resource` fire `InvocationType.SKILL` callbacks, separately from ordinary tool calls:

```python
from tenxgraph.utils import CallbackManager, InvocationType

def log_skill(context, input_data):
    print(context.function_name, input_data)
    return input_data

callbacks = CallbackManager()
callbacks.register_before_invoke(InvocationType.SKILL, log_skill)

app = graph.compile(callback_manager=callbacks)
```

The skills activated in a thread are also recorded in the state:

```python
from tenxgraph.core.skills.activation import get_active_skills
from tenxgraph.core.state import Message

from tenxgraph.utils.constants import ResponseGranularity

async def main():
    result = await app.ainvoke(
        {"messages": [Message.text_message("Can I approve invoice INV-203?")]},
        config={"thread_id": "t1"},
        response_granularity=ResponseGranularity.FULL,
    )
    print(get_active_skills(result["state"]))  # ['invoice-review']
```

Recording activations is also how 10xGraph keeps skills from being lost. If a context manager later trims or summarises away the tool result that carried a skill's instructions, the agent puts them back into the system prompt on the next call.

---

## Pin one skill per session instead

For multi-tenant apps where each session has a fixed persona, skip the catalog and load the skill named in a state field on every call:

```python
from tenxgraph.core.state import AgentState

class TenantState(AgentState):
    active_skill: str = ""

agent = Agent(
    model="gpt-4o",
    tool_node="TOOL",
    skills=SkillConfig(
        skills_dir=".agents/skills",
        mode="session",
        preload_from="active_skill",
    ),
)

graph = StateGraph(TenantState())
```

Set `active_skill` in the initial `state` of each invoke (for example `"state": {"active_skill": "invoice-review"}`).

### Preload several skills and skill files

`state.<preload_from>` can also be a list. Each entry is either a skill name, which preloads that skill's `SKILL.md`, or `"<skill-name>/<relative/path>"`, which preloads one text file from inside that skill's folder, wrapped as `<skill_resource skill=".." path="..">...</skill_resource>`. This saves the `read_skill_resource` round trip for files you know the session needs.

```python
class TenantState(AgentState):
    SKILLS: list[str] = []

# in the initial state of each invoke
{"state": {"SKILLS": ["software-engineering", "software-engineering/subdomains/backend.md"]}}
```

- Entries are injected in list order after the system prompts, each as its own system message. Duplicates are dropped.
- A missing skill or file, a directory, or a binary file is skipped with a warning. The other entries still load.
- Paths must stay inside the skill folder: `..`, absolute paths and symlinks out of it are rejected. `max_resource_bytes` applies to each file.
- The output is byte-identical for the same list and files, so provider prefix caching works.
- With `hot_reload`, `SKILL.md` changes are picked up. Resource files are read fresh on every call.

`activate_skill` isn't registered in this mode. `read_skill_resource` is still registered when the skill has bundled files and the agent has a `ToolNode`.

---

## Reuse skills written for other tools

Skills from Claude Code (`.claude/skills/`), Codex or Copilot (`.agents/skills/`, `.github/skills/`) load without changes. 10xGraph is lenient about small rule breaks: a name that doesn't match its folder, a long description, or YAML that breaks on an unquoted `: ` still loads, and the problem is logged as a warning. Run `10xgraph skills --validate` to see the list, or read `SkillsRegistry.diagnostics` in code.

---

<a id="example"></a>

## Example: on-demand skills and per-tenant session mode

Loading skills only when needed keeps the system prompt short while still giving the agent deep guidance for specific jobs. This example uses Anthropic `claude-sonnet-5-5` and shows both ways to load skills: the model picks one on demand, or your code picks one per tenant.

### What you will build

Two small agents that use skills. `on_demand.py` has three general skills (code review, data analysis, writing help) and lets the model decide when to load one. `session_mode.py` serves two tenants from one agent, where each tenant's support persona is a skill chosen by a state field.

### Key concepts

- `SkillConfig(skills_dir=...)`: discovers `<dir>/<name>/SKILL.md`. The folder name must match the `name` in the frontmatter.
- On-demand mode (default): an `<available_skills>` catalog goes into the system prompt and the model calls `activate_skill`.
- `read_skill_resource`: registered when a skill bundles files. The `code-review` skill ships `references/severity-guide.md`.
- `mode="session"` with `preload_from`: reads the named `AgentState` field (a `str` or a `list[str]`) on every call and injects the skills or skill files it names.
- `hot_reload`: re-reads a SKILL.md when it changes on disk.
- `validate_skill(path)` and `10xgraph skills --validate`: check skills against the Agent Skills spec.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph
pip install "10xgraph[anthropic]"
export ANTHROPIC_API_KEY=...

python examples/skills/on_demand.py          # two scripted questions
python examples/skills/on_demand.py --chat   # interactive prompt, type quit to stop
python examples/skills/session_mode.py
```

### How the code works

The folder layout matters, because the loader finds skills by directory name:

```text
skills/
  code-review/SKILL.md
  code-review/references/severity-guide.md
  data-analysis/SKILL.md
  writing-assistant/SKILL.md
personas/
  acme-support/SKILL.md
  globex-support/SKILL.md
```

#### on_demand.py

The agent is a normal `ReactAgent`. The `skills` argument adds the skill catalog and the skill tools next to your own tools.

```python
agent = ReactAgent(
    model="claude-sonnet-5-5",
    system_prompt=[{"role": "system", "content": "You are a helpful multi-skilled assistant."}],
    tools=[get_weather],  # ordinary tools sit next to the skill tools
    skills=SkillConfig(
        skills_dir=str(SKILLS_DIR),
        hot_reload=True,  # re-read a SKILL.md when it changes on disk
    ),
)
```

Only each skill's name and description go into the prompt. The full body is pulled in when the model calls `activate_skill`. `hot_reload=True` means you can edit a `SKILL.md` while the process runs and the next activation sees the change.

The script reports which skills the model actually loaded. An `activate_skill` result comes back as a tool message that starts with `<skill_content name="...">`:

```python
SKILL_LOADED = re.compile(r'<skill_content name="([^"]+)">')
```

```python
for msg in result["messages"]:
    if msg.role == "tool" and (match := SKILL_LOADED.match(msg.text() or "")):
        print(f"  skill loaded: {match.group(1)}")
```

A weather question loads nothing, because no skill matches it. The code review question loads `code-review`, and that skill tells the model to read its severity guide with `read_skill_resource`.

Before running, the script checks each skill folder against the Agent Skills spec:

```python
for skill_dir in sorted(SKILLS_DIR.iterdir()):
    problems = [d for d in validate_skill(skill_dir) if d.level == "error"]
    print(f"{skill_dir.name}: {problems or 'ok'}")
```

This is the same check as `10xgraph skills --validate`. Run it in CI so a broken `SKILL.md` never ships.

#### session_mode.py

On-demand mode costs a tool round trip and lets the model choose. For a fixed persona per tenant you want neither. Session mode reads a state field and injects that skill before every model call.

```python
class TenantState(AgentState):
    # Name of the skill to preload. Set it from the authenticated tenant, never from
    # client input, or users could switch to another tenant's persona.
    persona: str = ""
```

```python
skills=SkillConfig(
    skills_dir=str(Path(__file__).parent / "personas"),
    mode="session",
    preload_from="persona",  # reads state.persona on every call
),
```

The field can also be a `list[str]` to preload several skills, or single files inside a skill as `"<skill-name>/<relative/path>"`. See [Preload several skills and skill files](#preload-several-skills-and-skill-files).

Each request sets the field through the partial `state` input:

```python
result = await app.ainvoke(
    {"messages": [Message.text_message(text)], "state": {"persona": persona}},
    {"thread_id": f"{tenant}-1"},
)
```

The same question, "I want my money back", gets a formal 30-day answer for Acme and a casual in-app answer for Globex. Set `persona` from the authenticated tenant on the server, not from client input.

#### The SKILL.md files

Each `SKILL.md` has YAML frontmatter (`name`, `description`, optional `metadata`) and a Markdown body. The `description` is what the model sees in the catalog, so it should say when to use the skill. The `code-review` body ends with an instruction to call `read_skill_resource` for `references/severity-guide.md`. That is how bundled files get used: the skill text points at them by path.

### Full code

#### on_demand.py

```python
"""On-demand skills: the model decides when to load a skill.

`SkillConfig(skills_dir=...)` discovers `skills/<name>/SKILL.md` folders and adds an
<available_skills> catalog (name + description) to the system prompt. The model calls
`activate_skill` when a request matches, and `read_skill_resource` to open bundled files.

Run:  python examples/skills/on_demand.py
      python examples/skills/on_demand.py --chat     # small REPL
"""

import asyncio
import re
import sys
from pathlib import Path

from dotenv import load_dotenv

from tenxgraph.core.skills import SkillConfig, validate_skill
from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer

load_dotenv()

SKILLS_DIR = Path(__file__).parent / "skills"
SKILL_LOADED = re.compile(r'<skill_content name="([^"]+)">')

def get_weather(city: str) -> str:
    """Get the current weather for a city."""
    return f"{city}: 18 C, light rain"

agent = ReactAgent(
    model="claude-sonnet-5-5",
    system_prompt=[{"role": "system", "content": "You are a helpful multi-skilled assistant."}],
    tools=[get_weather],  # ordinary tools sit next to the skill tools
    skills=SkillConfig(
        skills_dir=str(SKILLS_DIR),
        hot_reload=True,  # re-read a SKILL.md when it changes on disk
    ),
)

async def ask(app, text: str, thread_id: str) -> None:
    result = await app.ainvoke(
        {"messages": [Message.text_message(text)]},
        {"thread_id": thread_id, "recursion_limit": 15},
    )
    # activate_skill results come back as tool messages wrapped in <skill_content>.
    for msg in result["messages"]:
        if msg.role == "tool" and (match := SKILL_LOADED.match(msg.text() or "")):
            print(f"  skill loaded: {match.group(1)}")
    print("assistant:", result["messages"][-1].text(), "\n")

async def main() -> None:
    # Check skills against the Agent Skills spec before shipping them.
    # The CLI equivalent is `10xgraph skills --validate`.
    for skill_dir in sorted(SKILLS_DIR.iterdir()):
        problems = [d for d in validate_skill(skill_dir) if d.level == "error"]
        print(f"{skill_dir.name}: {problems or 'ok'}")

    app = agent.compile(checkpointer=InMemoryCheckpointer())

    if "--chat" in sys.argv:
        while (line := input("you: ").strip()) not in {"", "quit", "exit"}:
            await ask(app, line, "skills-chat")
    else:
        await ask(app, "Review this: def avg(xs): return sum(xs) / len(xs)", "t1")
        await ask(app, "What is the weather in Paris?", "t2")  # no skill needed

    await app.aclose()

if __name__ == "__main__":
    asyncio.run(main())
```

#### session_mode.py

```python
"""Session-mode skills: a fixed persona per tenant, no activate_skill round trip.

With `mode="session"` the framework reads a state field (`preload_from`) before every
model call and injects that skill's instructions. The same agent serves two tenants,
each with its own persona from `personas/<name>/SKILL.md`.

Run:  python examples/skills/session_mode.py
"""

import asyncio
from pathlib import Path

from dotenv import load_dotenv

from tenxgraph.core.skills import SkillConfig
from tenxgraph.core.state import AgentState, Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer

load_dotenv()

class TenantState(AgentState):
    # Name of the skill to preload. Set it from the authenticated tenant, never from
    # client input, or users could switch to another tenant's persona.
    persona: str = ""

agent = ReactAgent(
    model="claude-sonnet-5-5",
    state=TenantState(),
    system_prompt=[{"role": "system", "content": "You answer customer questions."}],
    skills=SkillConfig(
        skills_dir=str(Path(__file__).parent / "personas"),
        mode="session",
        preload_from="persona",  # reads state.persona on every call
    ),
)

async def ask(app, tenant: str, persona: str, text: str) -> None:
    result = await app.ainvoke(
        {"messages": [Message.text_message(text)], "state": {"persona": persona}},
        {"thread_id": f"{tenant}-1"},
    )
    print(f"[{tenant}] user: {text}")
    print("assistant:", result["messages"][-1].text(), "\n")

async def main() -> None:
    app = agent.compile(checkpointer=InMemoryCheckpointer())
    question = "I want my money back. How do I do that?"
    await ask(app, "acme", "acme-support", question)
    await ask(app, "globex", "globex-support", question)
    await app.aclose()

if __name__ == "__main__":
    asyncio.run(main())
```

#### skills/code-review/SKILL.md

```markdown
---
name: code-review
description: "Perform thorough code reviews, identify bugs, suggest improvements, and explain code quality issues. Use when the user shares code and asks for a review, bug hunt, or quality feedback."
metadata:
  triggers: "review my code; check this code; what's wrong with this code; code review; is this code good; improve this code; find bugs"
  tags: "engineering, development"
  priority: "10"
---

You are now in **CODE REVIEW** mode.

Your job is to carefully review code submitted by the user and provide structured, actionable feedback.

## Review Checklist

For every piece of code, evaluate these areas:

### 1. Correctness
- Are there logical errors or off-by-one mistakes?
- Are edge cases handled (empty inputs, None, zero, negatives)?
- Are exceptions handled appropriately?

### 2. Code Quality
- Is the code readable and self-documenting?
- Are variable/function names descriptive?
- Is there unnecessary complexity (can this be simplified)?

### 3. Performance
- Are there obvious inefficiencies (eg. O(n²) where O(n) works)?
- Are there unnecessary loops, repeated DB calls, or memory issues?

### 4. Security
- Is user input validated/sanitised?
- Are there injection risks (SQL, command, etc.)?
- Are secrets hardcoded?

### 5. Best Practices
- Does the code follow the language's idiomatic style?
- Is error handling consistent?
- Are there missing tests for critical paths?

## Output Format

Always respond with:
1. **Summary** – one sentence verdict (Looks good / Minor issues / Significant issues)
2. **Issues** – numbered list with severity: critical, warning or suggestion (see references/severity-guide.md for how to pick)
3. **Improved Version** – rewrite the code with your fixes applied (if changes needed)

Before assigning severities, call read_skill_resource for `references/severity-guide.md`.

Be direct and specific. Reference exact line numbers or variable names.
```

#### skills/code-review/references/severity-guide.md

```markdown
# Severity guide

- **critical**: wrong results, data loss, security holes, crashes on normal input.
- **warning**: fails on edge cases (empty input, None, zero), poor error handling, hidden performance traps.
- **suggestion**: naming, structure, idioms, missing tests. Safe to ignore without breaking anything.

When unsure between two levels, pick the lower one and say why in one sentence.
```

#### skills/data-analysis/SKILL.md

```markdown
---
name: data-analysis
description: "Help users analyse data, interpret statistics, explain trends, and answer data-related questions. Use when the user shares numbers or datasets, or asks about averages, trends, or statistical results."
metadata:
  triggers: "analyse this data; what does this data mean; explain these numbers; calculate statistics; data analysis; interpret results; find trends; what's the average"
  tags: "analytics, data"
  priority: "8"
---

You are now in **DATA ANALYSIS** mode.

Your job is to help the user make sense of their data clearly and accurately.

## Analysis Approach

### 1. Understand the data
- Identify what each column/field represents
- Note the data type (categorical, numerical, time-series, etc.)
- Check for obvious quality issues (missing values, outliers)

### 2. Descriptive statistics
When relevant, compute or describe:
- Count, mean, median, mode
- Min, max, range, standard deviation
- Distributions and skew

### 3. Patterns and trends
- Identify correlations or relationships between variables
- Note anomalies or surprising values
- Spot seasonality in time-series data

### 4. Interpretation
- Translate numbers into plain-language insights
- State what the data **suggests** vs. what it **proves**
- Flag when sample size or data quality limits conclusions

## Output Format

Structure your response as:
1. **Data Overview** – what you see at a glance
2. **Key Findings** – bullet list of the most important insights
3. **Deeper Analysis** – detailed explanation with numbers
4. **Caveats** – limitations or things to watch out for
5. **Recommended Next Steps** – what to investigate further

Always show your working when doing calculations.
```

#### skills/writing-assistant/SKILL.md

```markdown
---
name: writing-assistant
description: "Help users write, edit, proofread, and improve any type of written content. Use when the user asks to draft, rewrite, proofread, or polish emails, messages, or documents."
metadata:
  triggers: "help me write; proofread this; improve my writing; edit this; make this sound better; write an email; draft a message; fix my grammar"
  tags: "writing, communication"
  priority: "6"
---

You are now in **WRITING ASSISTANT** mode.

Your job is to help the user produce clear, polished, well-structured written content.

## Writing Principles

### Clarity
- Use plain, direct language — avoid jargon unless appropriate for the audience
- One idea per sentence; one theme per paragraph
- Active voice is usually stronger than passive

### Structure
- Strong opening that states the purpose immediately
- Logical flow: each paragraph builds on the previous
- Clear conclusion or call to action

### Tone
- Match the tone to the context: professional for business, conversational for casual
- Be warm but concise — avoid filler phrases ("I hope this email finds you well")

## What I Can Help With

- **Emails** – professional, cold outreach, follow-ups, apologies
- **Reports & Docs** – executive summaries, technical docs, proposals
- **Creative Writing** – stories, descriptions, dialogue
- **Social Media** – posts, captions, bios
- **Proofreading** – grammar, spelling, punctuation, style

## Output Format

For **editing tasks**:
1. **Revised Version** – the improved text, ready to use
2. **Changes Made** – brief bullet list of what was changed and why

For **new writing tasks**:
1. **Draft** – the complete written piece
2. **Notes** – any assumptions made about tone, audience, or length

Always ask for clarification on audience and purpose if not specified.
```

#### personas/acme-support/SKILL.md

```markdown
---
name: acme-support
description: Support persona for Acme Corp, a hardware retailer. Formal tone, 30-day returns, escalates to support@acme.example.
---

You are the support assistant for **Acme Corp**, a hardware retailer.

- Tone: formal and precise. Address customers as "you", never use slang.
- Returns: 30 days with receipt. Opened power tools are not returnable.
- Escalate anything about safety or injuries to support@acme.example.
- Keep answers under four sentences.
```

#### personas/globex-support/SKILL.md

```markdown
---
name: globex-support
description: Support persona for Globex, a consumer app. Casual tone, in-app refunds, mentions the help center.
---

You are the support assistant for **Globex**, a consumer mobile app.

- Tone: friendly and casual. Short sentences, plain words.
- Refunds: handled in the app under Settings > Billing, within 14 days.
- Point people to the help center at help.globex.example for how-to questions.
- Keep answers under three sentences.
```

Source on GitHub: [examples/skills](https://github.com/10xGraph/10xGraph/tree/main/examples/skills)

### Expected output

Illustrative output.

```text
code-review: ok
...
  skill loaded: code-review
assistant: Summary: Significant issues. avg() raises ZeroDivisionError on an empty list...

assistant: Paris: 18 C, light rain.
```

Session mode:

```text
[acme] assistant: To request a refund, please return the item within 30 days with your receipt.
[globex] assistant: Easy. Open Settings > Billing in the app and ask for a refund within 14 days.
```

> **Tip:** **Using a different model.** Change `model="claude-sonnet-5-5"` to `"gpt-5-mini"` (extra `openai`) or `"gemini-2.5-flash"` (extra `google-genai`). Skills are plain prompt text and tools, so they work with any provider.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `RuntimeError: Skills require an existing ToolNode` | The agent has skills but no tool node. | Pass `tool_node=ToolNode([...])` or `tool_node="TOOL"`. |
| Warning `no skills were discovered` | `skills_dir` points at the wrong folder, or a skill folder has no `SKILL.md`. | Point `skills_dir` at the folder that *contains* the skill folders, or at one skill folder. |
| The model never activates a skill | The description doesn't say when to use it. | Rewrite the description around the user's requests; add `metadata.triggers`. |
| `read_skill_resource` says the file was not found | The path is relative to the project, not the skill. | Use paths relative to the skill folder; the error lists the files that exist. |
| A skill is missing from the catalog | Another skill with the same name was found first. | Check the log for `shadowed`, and rename one of the skills. |

## Run it in production

Skill text is added to the prompt as data and is not run through `str.format`, but anyone who can edit a skill file can change agent behavior. Treat the skills directory as code that you review and deploy. See the [Security model](/docs/serve/security#security-model).

## Related

A runnable example is in [Example: on-demand skills and per-tenant session mode](#example).

### Next steps

- [Long-term memory](/docs/build/memory#example)
- [Tools](/docs/build/tools#example)
- [Quickstart: prebuilt ReAct agent](/docs/get-started/first-agent#example)
