---
title: Multi-agent graphs and handoff
seoTitle: "Multi-agent systems in Python: handoffs, teams"
description: "Route between agents with handoff tools or Command, run a sub-workflow as a tool, and build supervisor, swarm and plan-act-reflect teams on mixed models."
section: "Build"
group: "Control flow"
order: 230
updated: "2026-12-23"
faq:
  - q: "When should I use this instead of SwarmAgent?"
    a: "Use manual handoff when you need full control over graph topology or custom routing logic. Use SwarmAgent when all agents are peers and you want automatic handoff tool injection."
  - q: "Can handoff tools route to agents that do not exist?"
    a: "The handoff is detected and routed before tool execution, so the target node must exist in the graph. A target that is not a node raises a GraphError with code GRAPH_007."
  - q: "Can I put a compiled graph inside another graph as a node?"
    a: "No. 10xGraph does not support nested graphs. add_node raises ValueError: Invalid arguments for add_node when given a compiled graph. Wrap the sub-workflow as a tool: the tool runs it, keeps the full data in a custom state field and returns a short summary to the model."
  - q: "How do I prevent routing loops?"
    a: "Ensure at least one agent has a conditional edge that routes to END when no handoff is called, breaking the cycle. `recursion_limit` (default 25) stops a loop that slips through."
  - q: "Can agents in the same graph use different LLM providers?"
    a: "Yes. Each worker or member is a separate Agent with its own model string, so one graph can mix OpenAI, Anthropic, Google and OpenAI-compatible endpoints such as DeepSeek."
  - q: "What is the difference between SupervisorTeamAgent and SwarmAgent?"
    a: "In a supervisor team one model decides which worker runs next and control returns to it after each worker. In a swarm the agents hand work directly to each other with transfer_to tools and no central router."
  - q: "How do I give one agent a custom base_url without affecting the others?"
    a: "Set base_url and api_key on that Agent when you build it. SupervisorTeamAgent and SwarmAgent take pre-built Agent instances, so settings stay per agent. PlanActReflectAgent shares extra keyword arguments across its phases."
  - q: "Does PlanActReflectAgent call a model in the act step?"
    a: "No. ACT is a ToolNode that runs the tools the planner chose. Only PLAN and REFLECT call a model, so plan_model and reflect_model are the two per-phase settings."
  - q: "How do I make one AI agent hand off a task to another agent?"
    a: "Give the agent a handoff tool made with create_handoff_tool, named transfer_to_<agent>. When the model calls it, 10xGraph routes to that agent's node without running the tool body. SwarmAgent adds these tools for you."
---

In a multi-agent system, agents often need to delegate tasks to specialists. 10xGraph provides two patterns to route control: the **handoff tool** convention, where handoff tools made with `create_handoff_tool` (named `transfer_to_<agent>`) intercept the LLM's tool calls and navigate the graph directly, and the **Command** mechanism, where a node function explicitly routes to another agent. The handoff tool's body never runs; the call is answered with a short "Transferred to <agent>" tool result so the target never inherits an unanswered tool call. Command routing gives you programmatic control over navigation and state updates.

This page covers both patterns, sub-workflows run as tools, and a runnable set of four team shapes (supervisor, swarm, manual handoff, plan-act-reflect) where each agent uses a different provider.

## On this page

- [When to use each pattern](#when-to-use-each-pattern)
- [How handoff tools work](#how-handoff-tools-work)
- [Complete working example](#complete-working-example)
- [Alternative: explicit routing with Command](#alternative-explicit-routing-with-command)
- [Run a sub-workflow as a tool call](#run-a-sub-workflow-as-a-tool-call)
- [Example: supervisor, swarm, manual handoff and plan-act-reflect](#patterns)
- [Common errors and fixes](#common-errors-and-fixes)
- [Run it in production](#run-it-in-production)

## When to use each pattern

**Handoff tools** (`transfer_to_X`) are best when agents decide where to go next via tool calls. The LLM decides "I need to ask the researcher" and calls the corresponding tool. The tool node checks the call against the handoff tools registered on it, intercepts it before execution, and routes to the target node. This is lightweight and requires minimal setup per agent.

**Command routing** works when a dedicated node (often a router or condition function) makes routing decisions based on message content or logic you define. Return `Command(goto="TARGET_NODE")` from any custom node function to navigate explicitly. This is useful when routing decisions come from parsing outputs, matching patterns, or applying complex rules that the LLM should not see.

If your agents are all peers (equal, collaborative) and you want automatic handoff tool injection, consider [SwarmAgent](/docs/build/prebuilt/swarm-agent) instead. If you have a supervisor that delegates to workers, use [SupervisorTeamAgent](/docs/build/prebuilt/supervisor-team-agent). Use manual handoff when you need full control over the graph topology or custom routing. [Which pattern when](#patterns) compares all four shapes side by side.

**A sub-workflow as a tool** fits when one step is a workflow of its own and the model needs only its result. The tool runs it, keeps the full data in a custom state field and returns a short summary. See [Run a sub-workflow as a tool call](#run-a-sub-workflow-as-a-tool-call).

## How handoff tools work

When you call `create_handoff_tool("researcher")`, it returns a function named `transfer_to_researcher` with metadata flags that tell the graph this is a handoff. When an agent's tool node receives this tool call, the node handler checks whether that name is a handoff tool registered on this `ToolNode`. If it is, the handler runs the message's other tool calls first, answers the handoff call with a "Transferred to <agent>" result (a second handoff in the same message gets a "Not run" result), and routes to the target without running the tool body. A name that merely starts with `transfer_to_` is not enough: a call to a made-up `transfer_to_*` tool is an ordinary unknown tool call and gets a "Tool not found" result. So a model cannot steer the run to a node by inventing a call. A `Command(goto=...)` that names a node not in the graph raises `GraphError` with code `GRAPH_007`. The target sees the other tools' results and an answered handoff call.

```text
Agent LLM thinks: "I need the researcher to investigate."
    ↓
Agent calls tool: transfer_to_researcher
    ↓
Graph handler finds the name among the registered handoff tools
    ↓
Graph routes to the node named "researcher"
    (tool body never runs; the call gets a "Transferred to researcher" result)
```

## Complete working example

Install with `pip install "10xgraph[google-genai]"` and set `GEMINI_API_KEY` (or `GOOGLE_API_KEY`). Here's a fully runnable three-agent graph: a triage agent routes requests to a researcher or writer, and they can hand back to the triage agent or to each other.

```python
from tenxgraph.core import Agent, StateGraph, ToolNode, Message
from tenxgraph.core.state import AgentState
from tenxgraph.prebuilt.tools import create_handoff_tool
from tenxgraph.utils import END

def has_tool_calls(state: AgentState) -> bool:
    """Return True if the last message contains tool calls."""
    return bool(state.context and state.context[-1].tools_calls)

triage_tools = ToolNode([
    create_handoff_tool("researcher", "Hand off to researcher for fact-finding."),
    create_handoff_tool("writer", "Hand off to writer for drafting."),
])

researcher_tools = ToolNode([
    create_handoff_tool("triage", "Return to triage coordinator."),
    create_handoff_tool("writer", "Hand off to writer with research findings."),
])

writer_tools = ToolNode([
    create_handoff_tool("triage", "Return to triage coordinator."),
    create_handoff_tool("researcher", "Ask researcher for more information."),
])

triage_agent = Agent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[{
        "role": "system",
        "content": "You are a triage coordinator. Route user requests to the researcher for investigation or to the writer for content creation.",
    }],
    tool_node="triage_tools",
)

researcher_agent = Agent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[{
        "role": "system",
        "content": "You are a researcher. Investigate topics thoroughly. When done, hand off to the writer or return to triage.",
    }],
    tool_node="researcher_tools",
)

writer_agent = Agent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[{
        "role": "system",
        "content": "You are a writer. Draft content based on the materials provided. Ask for more info if needed, or return to triage.",
    }],
    tool_node="writer_tools",
)

graph = StateGraph()

# Add agent nodes
graph.add_node("triage", triage_agent)
graph.add_node("triage_tools", triage_tools)
graph.add_node("researcher", researcher_agent)
graph.add_node("researcher_tools", researcher_tools)
graph.add_node("writer", writer_agent)
graph.add_node("writer_tools", writer_tools)

# Set entry point
graph.set_entry_point("triage")

# Tool nodes route back to their agents
graph.add_edge("triage_tools", "triage")
graph.add_edge("researcher_tools", "researcher")
graph.add_edge("writer_tools", "writer")

# Agent routing: if tool call exists, go to tool node; otherwise end
graph.add_conditional_edges(
    "triage",
    lambda state: "triage_tools" if has_tool_calls(state) else END,
    {"triage_tools": "triage_tools", END: END},
)

graph.add_conditional_edges(
    "researcher",
    lambda state: "researcher_tools" if has_tool_calls(state) else END,
    {"researcher_tools": "researcher_tools", END: END},
)

graph.add_conditional_edges(
    "writer",
    lambda state: "writer_tools" if has_tool_calls(state) else END,
    {"writer_tools": "writer_tools", END: END},
)

app = graph.compile()

result = app.invoke({
    "messages": [Message.text_message("Find recent AI breakthroughs and write a summary article.")]
})

for msg in result["messages"]:
    print(f"{msg.role}: {msg.text()}")
```

The flow: triage receives the request, decides to call `transfer_to_researcher` to investigate. The graph intercepts this tool call, routes to the researcher node, and the researcher runs. When the researcher calls `transfer_to_writer`, the graph routes there. When the writer finishes (no handoff called), execution ends.

## Alternative: explicit routing with Command

If you prefer to control routing in code rather than via tool calls, return a `Command` from a custom node:

```python
from tenxgraph.utils import Command, END
from tenxgraph.core.state import AgentState

def router_node(state: AgentState, config: dict) -> Command:
    """Route based on message content."""
    last_msg = state.context[-1].text() if state.context else ""

    if "research" in last_msg.lower():
        return Command(goto="researcher")
    elif "write" in last_msg.lower():
        return Command(goto="writer")
    else:
        return Command(goto=END)

graph.add_node("router", router_node)
graph.set_entry_point("router")
```

`Command` lets you:
- **goto**: Route to any node name or `END`
- **update**: Apply state changes before navigating (e.g., add a message)
- **state**: Attach a full state object

Command routing is useful when decisions come from parsing outputs, applying business logic, or orchestrating multi-turn flows where the LLM should not see routing logic.

## Run a sub-workflow as a tool call

10xGraph does not support nested graphs. A compiled graph cannot be a node of another `StateGraph`: `add_node` accepts a function, a `ToolNode` or an `Agent`, and a compiled graph raises `ValueError: Invalid arguments for add_node`. There is no jump to a parent graph either.

When one step of your agent is a whole workflow of its own (research, data collection, a multi-step lookup), wrap it as a tool:

1. The tool runs the sub-workflow. It can be plain Python code, or a second compiled graph that the tool calls with `await sub_app.ainvoke(...)`.
2. The tool writes the full intermediate data to a custom state field.
3. The tool returns only a short summary to the model.

A custom state field is saved per thread with the checkpoint. The model does not see it unless you put it in the prompt (for example with a `{field}` placeholder in the system prompt), so the model context stays small however much data the sub-workflow produces. Later tools and nodes read the full data from `state`.

```python
from typing import Annotated

from pydantic import Field

from tenxgraph.core import Agent, Message, StateGraph, ToolNode
from tenxgraph.core.state import AgentState, ToolResult
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils import END
from tenxgraph.utils.decorators import tool


# The sub-workflow: its own small graph. Replace collect with your own steps or Agent nodes.
def collect(state: AgentState) -> Message:
    topic = state.context[-1].text()
    notes = [f"{topic}: finding {i}" for i in range(1, 21)]
    return Message.text_message("\n".join(notes), role="assistant")


sub = StateGraph()
sub.add_node("collect", collect)
sub.set_entry_point("collect")
sub.add_edge("collect", END)
research_app = sub.compile()


# Outer state: the sub-workflow's data lives in a custom field, not in the messages.
def merge_notes(left: dict, right: dict) -> dict:
    return {**left, **right}


class DeskState(AgentState):
    research_notes: Annotated[dict[str, list[str]], merge_notes] = Field(default_factory=dict)


@tool
async def research(topic: str, state: DeskState) -> ToolResult:
    """Research a topic. Returns a short summary; the full notes are kept in state."""
    result = await research_app.ainvoke({"messages": [Message.text_message(topic)]})
    notes = result["messages"][-1].text().splitlines()
    return ToolResult(
        message=f"Collected {len(notes)} notes on {topic}. First: {notes[0]}",
        state={"research_notes": {**state.research_notes, topic: notes}},
    )


agent = Agent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[{"role": "system", "content": "Use the research tool, then answer briefly."}],
    tool_node="tools",
)

graph = StateGraph(DeskState())
graph.add_node("agent", agent)
graph.add_node("tools", ToolNode([research]))
graph.set_entry_point("agent")
graph.add_conditional_edges(
    "agent",
    lambda state: "tools" if state.context and state.context[-1].tools_calls else END,
    {"tools": "tools", END: END},
)
graph.add_edge("tools", "agent")
app = graph.compile(checkpointer=InMemoryCheckpointer())

result = app.invoke(
    {"messages": [Message.text_message("Research solar and wind power.")]},
    config={"thread_id": "desk-1"},
)
for msg in result["messages"]:
    print(f"{msg.role}: {msg.text()}")
```

The model sees one summary line per tool call. The 20 notes per topic stay in `state.research_notes` and are saved with the thread. How it works:

- `state` is an injected parameter. The tool gets the current state, and the model never sees the parameter in the tool schema.
- `ToolResult(message=..., state=...)` returns the message to the model and sets the named state fields. A name that is not a field of the state is ignored.
- When the model makes several tool calls in one turn, they run in parallel and each call works on its own copy of the state. If two calls change the same field, the field's reducer combines the values. Without a reducer the last write wins and a warning is logged, so a field that several calls fill needs one (here `merge_notes`).

Keep these limits in mind when the sub-workflow is a compiled graph. It runs as a separate run inside the tool call. Its stream chunks and tool calls do not appear in the outer stream, client tools of the outer run (`config["remote_tools"]`) do not reach it, and an `interrupt()` inside it does not pause the outer run. Put human approval in the outer graph (see [Add human approval](/docs/build/human-approval#add-approval)). Compile the sub-workflow without a checkpointer, or give it its own: one checkpointer instance serves one state class.

If the specialists should talk to the user directly or take turns in one conversation, use Agent nodes and handoff tools in one graph, as in the examples above.

<a id="patterns"></a>
## Example: supervisor, swarm, manual handoff and plan-act-reflect

This example shows four multi-agent shapes: a supervisor team, a swarm, a manual handoff graph and a plan, act and reflect loop. In every file the agents run on models from different companies (Anthropic, OpenAI, Google and DeepSeek), because each agent is its own `Agent` with its own model string.

### What you will build

Four multi-agent systems, each with a different shape of control flow. A supervisor routes work to specialists. A swarm lets peers hand work to each other. A manual graph shows how to wire handoffs yourself. A plan, act and reflect loop separates planning from review.

In every file the agents run on models from different companies. That is possible because each agent is its own `Agent` with its own model string, and 10xGraph converts messages for each provider.

### Which pattern when

| Pattern | File | Use it when | Control flow |
|---|---|---|---|
| Supervisor team | `supervisor.py` | One coordinator should decide who works next and when to stop | Supervisor, worker, supervisor, ... until `FINISH` |
| Swarm | `swarm.py` | Specialists know best who should take over, and you want no central router | Agent hands off directly to a peer |
| Manual handoff | `handoff_manual.py` | You need custom edges, tool nodes or state beyond what `SwarmAgent` wires | `create_handoff_tool` on your own `StateGraph` |
| Plan, act, reflect | `plan_act_reflect.py` | A task needs tool use followed by a critique pass and possible retry | PLAN, ACT, REFLECT, repeat until `[DONE]` |

### Which agent uses which model

> **Note:** Every agent uses a different company's model. Within each file, the agents are spread across providers. The point is that one graph can mix OpenAI, Anthropic, Google and an OpenAI-compatible endpoint such as DeepSeek. It is a choice made in these examples, not a requirement.

| File | Agent | Company | Model |
|---|---|---|---|
| `supervisor.py` | Supervisor | Anthropic | `claude-sonnet-5-5` |
| | RESEARCHER | OpenAI | `gpt-5-mini` |
| | ANALYST | Google | `gemini-2.5-flash` |
| | WRITER | DeepSeek | `deepseek-chat` |
| `swarm.py` | TRIAGE | OpenAI | `gpt-5-mini` |
| | RESEARCHER | Anthropic | `claude-sonnet-5-5` |
| | WRITER | Google | `gemini-2.5-flash` |
| `handoff_manual.py` | coordinator | Google | `gemini-2.5-flash` |
| | researcher | DeepSeek | `deepseek-chat` |
| | writer | Anthropic | `claude-sonnet-5-5` |
| `plan_act_reflect.py` | PLAN | Anthropic | `claude-sonnet-5-5` |
| | ACT | none (runs tools) | not applicable |
| | REFLECT | Google | `gemini-2.5-flash` |

DeepSeek is reached through its OpenAI-compatible endpoint. 10xGraph treats an unknown model name as an OpenAI-style model, so `base_url` and `api_key` on the `Agent` are all it needs.

### Key concepts

- `SupervisorTeamAgent(supervisor_model=..., workers={...})`: builds the supervisor from a model string and accepts pre-built worker agents.
- `WorkerConfig(agent=..., description=...)`: a worker and the description the supervisor reads when choosing.
- `SwarmAgent(members={...}, entry=...)`: wires peer handoffs and injects a `transfer_to_<member>` tool into each member.
- `SwarmMemberConfig(agent=..., can_handoff_to=[...], description=...)`: one member and its allowed targets.
- `create_handoff_tool(name, description)`: a tool that moves control to the node `name` without running.
- `PlanActReflectAgent(model, plan_model=..., reflect_model=..., tools=[...], max_iterations=...)`: planner, tool step and reviewer loop.
- `Agent(model=..., base_url=..., api_key=...)`: per-agent provider settings.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph/agentflow
```

```bash
pip install "10xgraph[openai,anthropic,google-genai]" python-dotenv
export OPENAI_API_KEY="..."
export ANTHROPIC_API_KEY="..."
export GEMINI_API_KEY="..."
export DEEPSEEK_API_KEY="..."
```

The `openai` extra also covers DeepSeek. Each script needs only the keys for the models it uses, as listed in its docstring.

```bash
python examples/multi_agent/supervisor.py
python examples/multi_agent/swarm.py
python examples/multi_agent/handoff_manual.py
python examples/multi_agent/plan_act_reflect.py
```

Each script prints every assistant reply with the model that produced it.

### How the code works

#### supervisor.py

Workers are normal agents. Only the supervisor is built from a string.

```python
researcher = Agent(
    model="gpt-5-mini",  # OpenAI
    system_prompt=[
        {"role": "system", "content": "You research facts. Use web_search, then report findings."}
    ],
    tool_node=ToolNode([web_search]),
)
```

The researcher runs on OpenAI and the analyst on Google. Each has its own tool node and system prompt.

```python
writer = Agent(
    model="deepseek-chat",  # DeepSeek, through its OpenAI-compatible endpoint
    base_url="https://api.deepseek.com",
    api_key=os.environ["DEEPSEEK_API_KEY"],
    system_prompt=[
        {"role": "system", "content": "You write a concise summary from the work done so far."}
    ],
)
```

The writer uses DeepSeek through its OpenAI-compatible endpoint, so `base_url` and `api_key` are set on this agent only.

```python
team = SupervisorTeamAgent(
    supervisor_model="claude-sonnet-5-5",  # Anthropic
    workers={
        "RESEARCHER": WorkerConfig(agent=researcher, description="Finds facts with web search."),
        "ANALYST": WorkerConfig(agent=analyst, description="Does calculations and comparisons."),
        "WRITER": WorkerConfig(agent=writer, description="Writes the final answer for the user."),
    },
    max_rounds=6,  # Upper bound on supervisor -> worker hops per turn.
)
```

The supervisor runs on Anthropic. It replies with one worker name or `FINISH`, and its choice is not added to the conversation. The `description` of each worker is what it reads when choosing. A worker that has tools gets its own tool loop. `max_rounds` caps the hops per turn.

```python
    for msg in result["messages"]:
        if msg.role == "assistant" and msg.text():
            model = (msg.metadata or {}).get("model") or "unknown model"
            print(f"[{model}] {msg.text()[:300]}\n")
```

Each reply is printed with the model that produced it, read from `msg.metadata["model"]`. This is how you can see the mix of providers in one run.

#### swarm.py

Members are pre-built agents too: triage on OpenAI, researcher on Anthropic, writer on Google.

```python
swarm = SwarmAgent(
    members={
        "TRIAGE": SwarmMemberConfig(
            agent=triage,
            can_handoff_to=["RESEARCHER", "WRITER"],
            description="Routes requests to the right specialist.",
        ),
        "RESEARCHER": SwarmMemberConfig(
            agent=researcher,
            can_handoff_to=["WRITER"],
            description="Researches a topic and gathers facts.",
        ),
        # No can_handoff_to: the writer ends the run when it replies without a handoff.
        "WRITER": SwarmMemberConfig(agent=writer, description="Writes and saves articles."),
    },
    entry="TRIAGE",
)
```

`can_handoff_to` limits who each member can pass work to, and `None` (the default) means everyone else. Do not add handoff tools yourself, because `SwarmAgent` injects a `transfer_to_<member>` tool into every member. A member that replies without a handoff or tool call ends the run, so the writer finishes the conversation.

#### handoff_manual.py

Use this when `SwarmAgent`'s wiring is not what you need. The target name in `create_handoff_tool` must equal a node name in the graph and is used as written, so the nodes here are lowercase on purpose.

```python
def route_to(tool_node: str):
    """Go to the agent's tool node when the last reply has tool calls, else finish."""

    def route(state: AgentState) -> str:
        last = state.context[-1] if state.context else None
        return tool_node if last and last.role == "assistant" and last.tools_calls else END
```

This router sends control to the agent's tool node when the last reply has tool calls, and ends otherwise.

```python
    for name, (agent, tools) in agents.items():
        graph.add_node(name, agent)
        graph.add_node(f"{name}_tools", ToolNode(tools))
        graph.add_conditional_edges(
            name, route_to(f"{name}_tools"), {f"{name}_tools": f"{name}_tools", END: END}
        )
        # After a regular tool, return to the same agent. A transfer tool skips this edge
        # because its Command already names the next node.
        graph.add_edge(f"{name}_tools", name)
```

Each agent has a `ToolNode` holding its own tools and transfer tools. The tool node sees a `transfer_to_<name>` call and returns a jump to that node, so the transfer tool itself never runs. The `{name}_tools -> {name}` edge returns control to the same agent after an ordinary tool. A transfer tool skips that edge because its `Command` already names the next node.

```python
    graph.set_entry_point("coordinator")
    return graph
```

#### plan_act_reflect.py

```python
agent = PlanActReflectAgent(
    model="claude-sonnet-5-5",  # Fallback for any phase without its own model.
    plan_model="claude-sonnet-5-5",  # Anthropic plans and chooses tools.
    reflect_model="gemini-2.5-flash",  # Google reviews the result.
    tools=[search_flights, search_hotels],
    max_iterations=3,
)
```

`model` is the fallback for a phase with no override. PLAN is an LLM that decides which tools to call, ACT is the `ToolNode` that executes them with no model call, and REFLECT is an LLM that reviews the work. REFLECT ends the loop by including `[DONE]`, or sends it back to PLAN until `max_iterations`. Here Anthropic plans and Google reflects.

Extra keyword arguments such as `base_url` apply to both model phases, so pick providers that can share them. Use `supervisor.py` when each agent needs its own endpoint.

### Full code

#### supervisor.py

```python
"""Supervisor team: one model routes work to specialist workers, each from a different company.

SupervisorTeamAgent builds the supervisor itself from `supervisor_model` (Anthropic here).
Each worker is an ordinary Agent you construct, so it carries its own model, tools and
endpoint: OpenAI, Gemini and DeepSeek below. The supervisor answers with a worker name or
FINISH, and the graph follows.

Run: python examples/multi_agent/supervisor.py
     (needs ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY, DEEPSEEK_API_KEY)
"""

import asyncio
import os

from dotenv import load_dotenv

from tenxgraph.core.graph import Agent, ToolNode
from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import SupervisorTeamAgent, WorkerConfig

load_dotenv()

def web_search(query: str) -> str:
    """Search the web and return a short list of findings."""
    return (
        f"Findings for '{query}': global EV sales grew about 25% year over year; "
        "China accounts for roughly 60% of new registrations; battery pack prices fell 14%."
    )

def calculate_growth(start: float, end: float) -> str:
    """Return the percentage change from start to end."""
    return f"{(end - start) / start * 100:.1f}% change"

researcher = Agent(
    model="gpt-5-mini",  # OpenAI
    system_prompt=[
        {"role": "system", "content": "You research facts. Use web_search, then report findings."}
    ],
    tool_node=ToolNode([web_search]),
)

analyst = Agent(
    model="gemini-2.5-flash",  # Google
    system_prompt=[
        {"role": "system", "content": "You analyse numbers. Use calculate_growth when useful."}
    ],
    tool_node=ToolNode([calculate_growth]),
)

writer = Agent(
    model="deepseek-chat",  # DeepSeek, through its OpenAI-compatible endpoint
    base_url="https://api.deepseek.com",
    api_key=os.environ["DEEPSEEK_API_KEY"],
    system_prompt=[
        {"role": "system", "content": "You write a concise summary from the work done so far."}
    ],
)

team = SupervisorTeamAgent(
    supervisor_model="claude-sonnet-5-5",  # Anthropic
    workers={
        "RESEARCHER": WorkerConfig(agent=researcher, description="Finds facts with web search."),
        "ANALYST": WorkerConfig(agent=analyst, description="Does calculations and comparisons."),
        "WRITER": WorkerConfig(agent=writer, description="Writes the final answer for the user."),
    },
    max_rounds=6,  # Upper bound on supervisor -> worker hops per turn.
)

async def main() -> None:
    app = team.compile()
    result = await app.ainvoke(
        {"messages": [Message.text_message("Brief me on the electric vehicle market.")]},
        config={"thread_id": "supervisor-1", "recursion_limit": 40},
    )
    for msg in result["messages"]:
        if msg.role == "assistant" and msg.text():
            model = (msg.metadata or {}).get("model") or "unknown model"
            print(f"[{model}] {msg.text()[:300]}\n")
    await app.aclose()

if __name__ == "__main__":
    asyncio.run(main())
```

#### swarm.py

```python
"""Swarm: peer agents hand work to each other, and each peer runs on a different company's model.

SwarmAgent injects a `transfer_to_<member>` tool into every member. When a model calls
one, control moves to that member. No supervisor is involved. Triage runs on OpenAI, the
researcher on Anthropic and the writer on Gemini.

Run: python examples/multi_agent/swarm.py
     (needs OPENAI_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY)
"""

import asyncio

from dotenv import load_dotenv

from tenxgraph.core.graph import Agent, ToolNode
from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import SwarmAgent, SwarmMemberConfig

load_dotenv()

def web_search(query: str) -> str:
    """Search the web and return findings."""
    return f"Findings for '{query}': solid-state batteries promise 2x energy density by 2030."

def save_document(title: str, body: str) -> str:
    """Save a finished document."""
    return f"Saved '{title}' ({len(body)} characters)."

triage = Agent(
    model="gpt-5-mini",  # OpenAI
    system_prompt=[
        {
            "role": "system",
            "content": "Route the request. Research questions go to the researcher; "
            "writing-only requests go to the writer. Do not answer yourself.",
        }
    ],
)

researcher = Agent(
    model="claude-sonnet-5-5",  # Anthropic
    system_prompt=[
        {
            "role": "system",
            "content": "Research with web_search. When you have findings, hand off to the writer.",
        }
    ],
    tool_node=ToolNode([web_search]),
)

writer = Agent(
    model="gemini-2.5-flash",  # Google
    system_prompt=[
        {"role": "system", "content": "Write a short article from the conversation, then save it."}
    ],
    tool_node=ToolNode([save_document]),
)

swarm = SwarmAgent(
    members={
        "TRIAGE": SwarmMemberConfig(
            agent=triage,
            can_handoff_to=["RESEARCHER", "WRITER"],
            description="Routes requests to the right specialist.",
        ),
        "RESEARCHER": SwarmMemberConfig(
            agent=researcher,
            can_handoff_to=["WRITER"],
            description="Researches a topic and gathers facts.",
        ),
        # No can_handoff_to: the writer ends the run when it replies without a handoff.
        "WRITER": SwarmMemberConfig(agent=writer, description="Writes and saves articles."),
    },
    entry="TRIAGE",
)

async def main() -> None:
    app = swarm.compile()
    result = await app.ainvoke(
        {"messages": [Message.text_message("Write a short article on solid-state batteries.")]},
        config={"thread_id": "swarm-1", "recursion_limit": 30},
    )
    for msg in result["messages"]:
        if msg.role == "assistant" and msg.text():
            model = (msg.metadata or {}).get("model") or "unknown model"
            print(f"[{model}] {msg.text()[:300]}\n")
    await app.aclose()

if __name__ == "__main__":
    asyncio.run(main())
```

#### handoff_manual.py

```python
"""Manual handoff: wire agent-to-agent transfers on your own StateGraph with create_handoff_tool.

Use this when SwarmAgent's wiring is not what you need. Each agent gets a ToolNode that
holds its regular tools and transfer tools. When the model calls `transfer_to_<node>`,
the tool node returns a Command that jumps to that node without running the tool.
Agents: coordinator on Gemini, researcher on DeepSeek, writer on Anthropic.

Run: python examples/multi_agent/handoff_manual.py
     (needs GEMINI_API_KEY, DEEPSEEK_API_KEY, ANTHROPIC_API_KEY)
"""

import asyncio
import os

from dotenv import load_dotenv

from tenxgraph.core.graph import Agent, StateGraph, ToolNode
from tenxgraph.core.state import AgentState, Message
from tenxgraph.prebuilt.tools import create_handoff_tool
from tenxgraph.utils.constants import END

load_dotenv()

def search_web(query: str) -> str:
    """Search the web for information."""
    return (
        f"Results for '{query}': quantum computers use qubits; error correction is the main hurdle."
    )

def write_document(title: str, content: str) -> str:
    """Save a document."""
    return f"Document '{title}' saved ({len(content)} characters)."

# The target name in create_handoff_tool must equal a node name in the graph. It is used as
# written, so these nodes are lowercase on purpose.
coordinator = Agent(
    model="gemini-2.5-flash",  # Google
    system_prompt=[
        {
            "role": "system",
            "content": "You coordinate. Send research to the researcher and writing to the writer. "
            "When the writer returns, give the user a one-line wrap-up.",
        }
    ],
    tool_node="coordinator_tools",
)
researcher = Agent(
    model="deepseek-chat",  # DeepSeek
    base_url="https://api.deepseek.com",
    api_key=os.environ["DEEPSEEK_API_KEY"],
    system_prompt=[
        {"role": "system", "content": "Research with search_web, then transfer to the writer."}
    ],
    tool_node="researcher_tools",
)
writer = Agent(
    model="claude-sonnet-5-5",  # Anthropic
    system_prompt=[
        {
            "role": "system",
            "content": "Write a short article, save it with write_document, "
            "then transfer back to the coordinator.",
        }
    ],
    tool_node="writer_tools",
)

def route_to(tool_node: str):
    """Go to the agent's tool node when the last reply has tool calls, else finish."""

    def route(state: AgentState) -> str:
        last = state.context[-1] if state.context else None
        return tool_node if last and last.role == "assistant" and last.tools_calls else END

    return route

def build_graph() -> StateGraph:
    graph = StateGraph()
    agents = {
        "coordinator": (
            coordinator,
            [
                create_handoff_tool("researcher", "Hand off a research task."),
                create_handoff_tool("writer", "Hand off a writing task."),
            ],
        ),
        "researcher": (
            researcher,
            [search_web, create_handoff_tool("writer", "Hand off findings to the writer.")],
        ),
        "writer": (
            writer,
            [write_document, create_handoff_tool("coordinator", "Return to the coordinator.")],
        ),
    }
    for name, (agent, tools) in agents.items():
        graph.add_node(name, agent)
        graph.add_node(f"{name}_tools", ToolNode(tools))
        graph.add_conditional_edges(
            name, route_to(f"{name}_tools"), {f"{name}_tools": f"{name}_tools", END: END}
        )
        # After a regular tool, return to the same agent. A transfer tool skips this edge
        # because its Command already names the next node.
        graph.add_edge(f"{name}_tools", name)

    graph.set_entry_point("coordinator")
    return graph

async def main() -> None:
    app = build_graph().compile()
    result = await app.ainvoke(
        {
            "messages": [
                Message.text_message("Research quantum computing and write a short article.")
            ]
        },
        config={"thread_id": "handoff-1", "recursion_limit": 30},
    )
    for msg in result["messages"]:
        if msg.role == "assistant" and msg.text():
            model = (msg.metadata or {}).get("model") or "unknown model"
            print(f"[{model}] {msg.text()[:300]}\n")
    await app.aclose()

if __name__ == "__main__":
    asyncio.run(main())
```

#### plan_act_reflect.py

```python
"""Plan, act, reflect: a planner and a reviewer on different companies' models.

PlanActReflectAgent loops PLAN -> ACT -> REFLECT until the reflector says [DONE] or
`max_iterations` is reached. PLAN is an LLM that decides which tools to call. ACT is the
ToolNode that runs them (no model). REFLECT is an LLM that reviews the work. `plan_model`
and `reflect_model` set a model per phase: Anthropic plans and Gemini reflects.

Run: python examples/multi_agent/plan_act_reflect.py   (needs ANTHROPIC_API_KEY, GEMINI_API_KEY)
"""

import asyncio

from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import PlanActReflectAgent

load_dotenv()

def search_flights(origin: str, destination: str) -> str:
    """Search flights between two cities."""
    return f"{origin} -> {destination}: 08:10 at 240 EUR, 13:45 at 190 EUR, 19:30 at 165 EUR."

def search_hotels(city: str, nights: int) -> str:
    """Search hotels in a city."""
    return f"{city}, {nights} nights: Hotel Aurora 110 EUR/night, Casa Verde 85 EUR/night."

agent = PlanActReflectAgent(
    model="claude-sonnet-5-5",  # Fallback for any phase without its own model.
    plan_model="claude-sonnet-5-5",  # Anthropic plans and chooses tools.
    reflect_model="gemini-2.5-flash",  # Google reviews the result.
    tools=[search_flights, search_hotels],
    max_iterations=3,
)

async def main() -> None:
    app = agent.compile()
    result = await app.ainvoke(
        {
            "messages": [
                Message.text_message("Plan a 3-night trip from Berlin to Lisbon under 600 EUR.")
            ]
        },
        config={"thread_id": "par-1", "recursion_limit": 40},
    )
    for msg in result["messages"]:
        if msg.role == "assistant" and msg.text():
            model = (msg.metadata or {}).get("model") or "unknown model"
            print(f"[{model}] {msg.text()[:300]}\n")
    await app.aclose()

if __name__ == "__main__":
    asyncio.run(main())
```

Source on GitHub: [examples/multi_agent](https://github.com/10xGraph/10xGraph/tree/main/agentflow/examples/multi_agent)

### Expected output

Illustrative output of `supervisor.py`:

```text
[gpt-5-mini-2025-08-07] Findings: global EV sales grew about 25% year over year, with China at roughly 60%...

[gemini-2.5-flash] Growth of 25% on a base of 14M units implies about 3.5M additional vehicles...

[deepseek-chat] Electric vehicle sales are growing quickly, led by China. Battery costs fell 14%...
```

### Using a different model

Change the model string on any agent and install the matching extra. Swapping the supervisor to OpenAI is `supervisor_model="gpt-5-mini"` with `pip install "10xgraph[openai]"`. Swapping a worker to Gemini is `model="gemini-2.5-flash"` with `pip install "10xgraph[google-genai]"`.

### Next steps

- [Structured output](/docs/build/agents#structured-output-example) makes a worker return typed data.
- [Observability](/docs/serve/observability/events#example) shows which agent and model handled each step.
- [Callbacks](/docs/build/routing-and-callbacks#example) adds validation and cost tracking around every model call.
- [Research assistant](/docs/examples/research-assistant) and [Customer support](/docs/examples/customer-support) build on these patterns.

## Common errors and fixes

| Error | Cause | Fix |
|---|---|---|
| `GraphError` `GRAPH_007` | A handoff or `Command(goto=...)` names a node that is not in the graph | Match `create_handoff_tool("name")` to an `add_node("name", ...)` exactly (case-sensitive) |
| Handoff tool executes (logs show "should have been intercepted"). | Node handler is not the framework's built-in handler; you've replaced it with custom logic. | Use `Agent` and `ToolNode` directly; do not override node handlers. |
| Routing loop: agents keep handing off to each other infinitely. | No base-case conditional edge to `END`. | Add `END` as an option from at least one agent's conditional edges. Ensure an agent can finish without calling a handoff. |
| `Command.goto` is ignored. | `Command` returned from an `Agent` node instead of a custom function. | Return `Command` only from custom node functions, not from `Agent` instances. Agents return messages. |

## Run it in production

Handoffs are decided inside the graph, and only a handoff tool registered on the `ToolNode` can move a run to another node, so a prompt-injected `transfer_to_*` call is an ordinary failed tool call. A caller cannot choose the starting node: `current_node` lives in `execution_meta`, which the server never accepts from a client. See the [Security model](/docs/serve/security#security-model).

## Related pages

- [SwarmAgent](/docs/build/prebuilt/swarm-agent): Automate peer-to-peer handoff for multi-agent teams.
- [SupervisorTeamAgent](/docs/build/prebuilt/supervisor-team-agent): Use a supervisor LLM to route work to specialists.
- [Build a graph](/docs/build/graphs#build-a-graph): Fundamentals of building graphs and routing.
- [State graph](/docs/build/graphs): How StateGraph, nodes, and edges work.
- [Agents and tools](/docs/build/agents#agents-and-tools): Agent behavior and tool dispatch.
