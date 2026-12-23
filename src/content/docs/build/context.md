---
title: Context management
seoTitle: "Context window management for AI agents"
description: "Keep the model context window in check as conversations grow: trim history with MessageContextManager or summarize it with SummaryContextManager, and pick one."
section: "Build"
group: "Context and memory"
order: 300
updated: "2026-12-23"
faq:
  - q: "Do I need a context manager?"
    a: "Only if your agent runs for many turns and messages accumulate beyond the model's context window. For short-lived conversations, it is not necessary. Use one if you see truncation errors or degraded quality after many exchanges."
  - q: "Which manager should I use?"
    a: "MessageContextManager for simplicity and speed; it trims by message count. SummaryContextManager when long conversations are important and you can afford LLM-based summarization to preserve information."
  - q: "Does SummaryContextManager always summarize?"
    a: "No. It summarizes only when the message count or token budget is exceeded. Until then, no summarization happens."
  - q: "Why is my context manager not doing anything?"
    a: "The agent only calls it when trim_context=True is set on the agent (ReactAgent or Agent). Without the flag the context manager is registered but unused during LLM calls."
  - q: "What does max_messages count in MessageContextManager?"
    a: "User messages. It keeps the most recent max_messages user turns with their replies, and always keeps system messages. Set remove_tool_msgs=True to also drop tool calls and tool results."
  - q: "Can the summary model come from a different provider than the agent?"
    a: "Yes. SummaryContextManager takes its own model string and detects the provider from the name, so a Claude agent can use gemini-2.5-flash or an OpenAI model for summaries. Set api_style=\"chat\" only for OpenAI-compatible models without Responses API support."
  - q: "Where does the summary go?"
    a: "Into state.context_summary. It is a rolling summary, so each new summarisation is appended to the earlier one, and it is placed in front of the recent messages when the next prompt is built."
---

As an agent conversation grows, the message history it sends to the model on each turn grows with it. Without bounds, this inflates token cost, latency, and eventually hits the model's context window. Context managers handle this by keeping the history within limits while preserving what the model needs to continue the conversation.

10xGraph offers two strategies: **trimming** (discard old messages) and **summarizing** (compress old messages with an LLM). Messages are also written to the checkpointer's message store, but at the end of a run the persisted `state.context` is the trimmed or summarized version.

This page explains both strategies, shows how to set them up and verify them, and ends with a runnable example.

## On this page

- [Strategy 1: Trimming with MessageContextManager](#strategy-1-trimming-with-messagecontextmanager)
- [Strategy 2: Summarizing with SummaryContextManager](#strategy-2-summarizing-with-summarycontextmanager)
- [Choosing between them](#choosing-between-them)
- [Set up a context manager](#context-manager)
- [Example: trim and summarize a long chat](#example)
- [Preserving facts across trimming](#preserving-facts-across-trimming)
- [Context managers and the checkpointer](#context-managers-and-the-checkpointer)
- [Run it in production](#run-it-in-production)

## Strategy 1: Trimming with MessageContextManager

`MessageContextManager` keeps the **N most recent user messages** and drops the rest. It makes no model call.

```python
from tenxgraph.core import Agent, StateGraph
from tenxgraph.core.state import MessageContextManager

context_manager = MessageContextManager(
    max_messages=10,       # keep the last 10 user messages
    remove_tool_msgs=False # keep tool calls and results
)

agent = Agent(
    model="gemini-2.5-flash",
    trim_context=True,  # enable trimming for this Agent
)

graph = StateGraph(context_manager=context_manager)
graph.add_node("main", agent)
graph.set_entry_point("main")
app = graph.compile()
```

### How trimming works

- Counts only **user-role messages**, not all messages. An exchange (user + assistant + 3 tool calls + 3 tool results) counts as one.
- **Always preserves system messages**, regardless of `max_messages`.
- Drops the oldest non-system messages, keeping everything from the Nth most recent user message onward.
- Runs before each Agent call and again when a run ends, so the persisted `state.context` is the trimmed list.

If `remove_tool_msgs=True`, also strips assistant messages with tool calls and tool-result messages. This further reduces token cost when tools are verbose.

**When to use:** short conversations, dense conversations (few tool calls per message), or when you can store facts in `state` or a memory store instead of relying on the model to remember them.

## Strategy 2: Summarizing with SummaryContextManager

`SummaryContextManager` replaces old messages with an LLM-generated summary, keeping the N most recent messages verbatim. It needs the extra for the summarizer model's provider, for example `10xgraph[google-genai]`.

```python
from tenxgraph.core import Agent, StateGraph
from tenxgraph.core.state import SummaryContextManager

context_manager = SummaryContextManager(
    model="gemini-2.5-flash",
    max_messages=30,      # summarize when > 30 messages
    token_budget=8000,    # or when > 8000 est. tokens
    keep_recent=8,        # preserve the last 8 messages
    remove_tool_msgs=False,
)

agent = Agent(
    model="gpt-4o",
    trim_context=True,  # enable summarization
)

graph = StateGraph(context_manager=context_manager)
graph.add_node("main", agent)
graph.set_entry_point("main")
app = graph.compile()
```

### How summarization works

Summarization triggers when **either** threshold is exceeded:

- **`max_messages`**: total message count in `state.context` exceeds this value (default 30; `None` disables it).
- **`token_budget`**: estimated token count (roughly 4 characters per token) exceeds this value (default `None`, disabled).

Once triggered:

1. The oldest non-system messages are sent to the summarization model (with the summary system prompt). System messages are never summarized.
2. The model produces a concise text capturing facts, decisions, tool results, and context.
3. This summary replaces the old messages in `state.context_summary`.
4. The most recent `keep_recent` non-system messages remain verbatim in `state.context`. If the summarization call fails, the context is left unchanged and the error is logged.

`convert_messages` (the function that turns `state` into the model's message input) automatically injects the accumulated summary as an assistant message before the retained context, so the model sees:

```
[System prompt]
[Context summary from earlier exchanges]
[Last 8 messages verbatim]
```

Subsequent summarizations append to the existing summary, preserving a rolling history of everything discussed. The summary is compacted when it grows too long.

**When to use:** long conversations, conversations where the model must reason about past context (e.g., multi-turn negotiation or analysis), or when facts live only in the conversation and not in a store.

## Choosing between them

| Factor | Trimming | Summarizing |
|---|---|---|
| Token cost per turn | Lowest. | Higher (per-turn + summarization calls). |
| Memory of old context | None. | High-level summary only. |
| Latency | Lowest. | Higher at summarization boundary. |
| When context is sparse | Better. | Overkill; wastes LLM calls. |
| When context is dense | Worse; loses details. | Better; summary captures intent. |
| Long conversations (100+ messages) | Poor. | Good. |

<a id="context-manager"></a>
## Set up a context manager

Two steps are required for either manager:

1. **Pass `context_manager=` to `StateGraph()`** so the graph knows to trim.
2. **Set `trim_context=True` on the Agent** that should trim context before each call.

### Prerequisites

You have a working graph with at least one `Agent` node. Install 10xGraph with the provider extra your model needs, for example `pip install "10xgraph[google-genai]"` for Gemini.

### Option 1: MessageContextManager (trimming)

`MessageContextManager` discards old messages, keeping only the most recent N user messages. System messages are always preserved.

```python
from tenxgraph.core import Agent, StateGraph
from tenxgraph.core.state import Message, MessageContextManager
from tenxgraph.utils import END

context_manager = MessageContextManager(max_messages=10)

agent = Agent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[{"role": "system", "content": "You are a helpful assistant."}],
    trim_context=True,  # enable trimming for this agent
)

graph = StateGraph(context_manager=context_manager)
graph.add_node("agent", agent)
graph.set_entry_point("agent")
graph.add_edge("agent", END)

app = graph.compile()

# Run the agent
result = app.invoke({"messages": [Message.text_message("Hello")]})
print(result["messages"][-1].text())
```

Configuration:

```python
context_manager = MessageContextManager(
    max_messages=10,       # keep the last N user messages (default: 10)
    remove_tool_msgs=False # also strip tool messages (default: False)
)
```

**Important:** System messages (role `"system"`) are **always kept** and never trimmed. Only user/assistant/tool messages are trimmed, and always from the oldest end, preserving the most recent context.

### Option 2: SummaryContextManager (compression)

`SummaryContextManager` compresses old messages into a single LLM-generated summary, preserving facts while freeing context budget.

```python
from tenxgraph.core import Agent, StateGraph
from tenxgraph.core.state import Message, SummaryContextManager
from tenxgraph.utils import END

context_manager = SummaryContextManager(
    model="gemini-2.0-flash",
    max_messages=30,
    token_budget=6000,
    keep_recent=8,
)

agent = Agent(
    model="gemini-2.5-flash",
    provider="google",
    system_prompt=[{"role": "system", "content": "You are a helpful assistant."}],
    trim_context=True,
)

graph = StateGraph(context_manager=context_manager)
graph.add_node("agent", agent)
graph.set_entry_point("agent")
graph.add_edge("agent", END)

app = graph.compile()

# Run the agent over multiple turns
result = app.invoke({"messages": [Message.text_message("What is Python?")]})
print(result["messages"][-1].text())

# After summarization, the oldest messages are replaced with a summary:
# state.context_summary holds the compressed conversation.
# state.context keeps system messages plus the last 8 non-system messages.
```

Configuration:

```python
context_manager = SummaryContextManager(
    model="gpt-4o-mini",               # model for summarization
    max_messages=30,                   # summarize when count exceeds this
    token_budget=8000,                 # or when tokens exceed this (either triggers)
    keep_recent=8,                     # preserve this many recent messages
    remove_tool_msgs=False,            # also strip tool messages (default: False)
    summary_system_prompt=None,        # override the default prompt
    max_summary_tokens=600,            # limit summary output length
    api_style="responses",             # OpenAI only: "responses" (default) or "chat"
)
```

All options are in [Context managers](/docs/reference/python/context-manager#summarycontextmanager). How summarization is triggered and stored is described in [Strategy 2](#strategy-2-summarizing-with-summarycontextmanager).

### Custom context managers

To implement different logic (e.g., importance-based trimming, semantic similarity), subclass `BaseContextManager`:

```python
from tenxgraph.core.state import BaseContextManager, AgentState

class ImportanceContextManager(BaseContextManager):
    """Keep messages marked as important, discard the rest."""

    def __init__(self, max_messages: int = 10):
        self.max_messages = max_messages

    async def trim_context(self, state: AgentState) -> AgentState:
        messages = state.context
        # Separate system and important messages from regular ones
        system = [m for m in messages if m.role == "system"]
        regular = [m for m in messages if m.role != "system"]

        # Keep the last max_messages and any marked as important
        recent_ids = {id(m) for m in regular[-self.max_messages:]}
        kept = [m for m in regular if m.metadata.get("important") or id(m) in recent_ids]

        state.context = system + kept
        return state
```

Register it the same way:

```python
graph = StateGraph(context_manager=ImportanceContextManager(max_messages=10))
```

A custom manager implements only `trim_context`. Write it as `async def` (recommended, the engine is async) or as a plain `def`; a sync version runs in a worker thread. `atrim_context` is deprecated and removed in 2.0.

### Verify trimming

Enable debug logging to see when trimming happens:

```python
import logging
logging.getLogger("tenxgraph.state").setLevel(logging.DEBUG)  # summary: "tenxgraph.state.summary"
```

**For MessageContextManager:**
```
Trimmed from 42 to 21 messages (10 user messages kept)
```

**For SummaryContextManager:**
```
Summarisation triggered by message count: 35 > 30
Summarising 27 messages; keeping 8 recent (provider=google, model=gemini-2.0-flash)
Context reduced to 8 messages; cumulative summary length=450 chars
```

### Common errors and fixes

| Error | Cause | Fix |
|---|---|---|
| Context keeps growing despite `trim_context=True` | `context_manager` was not passed to `StateGraph()`. | Add `context_manager=context_manager` to `StateGraph(...)`. |
| Context manager does nothing | `trim_context=True` is not set on the agent (`ReactAgent` or `Agent`). The manager is registered but never called. | Set `trim_context=True`. |
| Tool results disappear from responses | `remove_tool_msgs=True` is too aggressive for your use case. | Set `remove_tool_msgs=False` (default) or keep tool results in `keep_recent`. |
| Context is never summarized | The summary call fails (model name or API key). | Look for the ERROR "Summarisation LLM call failed; leaving context unchanged" in the `tenxgraph.state.summary` log. |
| 400 "Invalid `signature` in `thinking` block" with Claude | Trimming or summarizing removed messages that Claude's signed thinking blocks were bound to. | Pass `thinking` with `block_binding` and the beta header to the `Agent`. See [Context managers and thinking signatures](/docs/build/models#anthropic). |

<a id="example"></a>
## Example: trim and summarize a long chat

This example keeps a long chat inside the model's context window. `message_window.py` drops old turns with `MessageContextManager`. `summarize.py` compresses them into a running summary with `SummaryContextManager`. The chat agent uses Anthropic `claude-sonnet-5-5`; in the summary script a different company's model, Google `gemini-2.5-flash`, writes the summaries.

### What you will build

Two ways to stop a long chat from outgrowing the model's context window.

- `message_window.py` keeps only the last 3 user turns. Older turns are dropped, which is cheap but forgetful.
- `summarize.py` replaces old turns with a short summary and keeps the recent messages word for word. The conversation is answered by Anthropic `claude-sonnet-5-5`, while the summaries are written by Google `gemini-2.5-flash`. Summarising is a simple task, so a smaller, cheaper model from another company does it at lower cost, and the context manager has its own model setting, independent of the agent's.

Both print the size of the stored context after each turn, and the second prints `context_summary`.

### Key concepts

- `MessageContextManager(max_messages=10, remove_tool_msgs=False)`: window by user-message count.
- `SummaryContextManager(model, max_messages=30, token_budget=None, keep_recent=8, remove_tool_msgs=False, summary_system_prompt=None, max_summary_tokens=600, api_style="responses")`: summarises when the message count or the estimated token count passes its limit.
- `ReactAgent(context_manager=..., trim_context=True)`: attaches the manager and turns on trimming. Both are needed.
- `state.context_summary`: the rolling summary text. Read it with `ResponseGranularity.PARTIAL` (keys `context`, `summary`, `messages`) or `FULL`.
- `ResponseGranularity`: how much of the state `ainvoke` returns.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph/agentflow
```

```bash
pip install "10xgraph[anthropic,google-genai]" python-dotenv
export ANTHROPIC_API_KEY="..."
export GEMINI_API_KEY="..."
```

`message_window.py` only needs the Anthropic key and extra.

```bash
python examples/context_management/message_window.py
python examples/context_management/summarize.py
```

### How the code works

#### message_window.py

The agent is a plain `ReactAgent` with two extra arguments.

```python
    agent = ReactAgent(
        model="claude-sonnet-5-5",
        system_prompt=[{"role": "system", "content": "Answer briefly."}],
        # Counts USER messages. The oldest turns are dropped; system messages stay.
        # remove_tool_msgs=True would also drop tool calls and tool results.
        context_manager=MessageContextManager(max_messages=3),
        # Without this flag the agent never calls the context manager.
        trim_context=True,
    )
```

`MessageContextManager` counts user messages. When there are more than `max_messages`, it keeps the latest ones with everything after them, and it always keeps system messages. `trim_context=True` is the switch that makes the agent call the manager. Without it the manager is registered but never used. The trim runs before each LLM call and again when state is saved, so the stored thread stays small too.

```python
            result = await graph.ainvoke(
                {"messages": [Message.text_message(question)]},
                config,
                # PARTIAL adds the stored context and summary to the reply.
                response_granularity=ResponseGranularity.PARTIAL,
            )
            users = sum(1 for m in result["context"] if m.role == "user")
```

`ResponseGranularity.PARTIAL` adds the stored `context` to the reply. That lets the script count how many user messages are still in the thread. The last question asks for the favourite colour from turn 1, which has been trimmed away, so the agent cannot answer it.

#### summarize.py

```python
    summariser = SummaryContextManager(
        # Summarising is a simple task, so a small fast model is enough. Any provider works
        # here; it is detected from the model name, like for an Agent.
        model="gemini-2.5-flash",
        max_messages=6,  # summarise when the context holds more than 6 messages
        keep_recent=4,  # always keep the last 4 non-system messages verbatim
        token_budget=None,  # or set a rough token cap (1 token ~ 4 characters)
        max_summary_tokens=400,
        # api_style only matters for OpenAI summary models: "responses" (default) or "chat".
        # With a Gemini model it is ignored.
    )
```

The summary manager has its own `model`. It detects the provider from the model name, the same way `Agent` does, so the agent talks to Anthropic while Gemini writes summaries. When the context holds more than `max_messages` (or passes `token_budget`, a rough estimate at 4 characters per token), everything except the last `keep_recent` non-system messages is sent to the summary model. System messages are never summarised. `api_style` only matters for OpenAI summary models and is ignored with Gemini.

```python
    agent = ReactAgent(
        model="claude-sonnet-5-5",
        system_prompt=[{"role": "system", "content": "You are a concise travel planner."}],
        context_manager=summariser,
        trim_context=True,  # required, or the manager is never called
    )
```

The result is stored in `state.context_summary` and the older messages are removed. Later summaries are appended to the earlier text, so nothing is thrown away permanently. When the next prompt is built, the summary is injected as an assistant message before the recent messages. If the summary call fails, the context is left unchanged and the run continues.

```python
            if result["summary"]:
                print(f"  -> context_summary: {result['summary']}")
```

The script reads the summary back from the `PARTIAL` result under the key `summary`.

### Full code

#### message_window.py

```python
"""Keep only the most recent turns in the prompt with MessageContextManager.

After each run the context holds at most the last 3 user messages (plus any system
messages), so token use stays flat in a long chat. Needs trim_context=True on the agent.
Run: python examples/context_management/message_window.py
"""

import asyncio

from dotenv import load_dotenv

from tenxgraph.core.state import Message, MessageContextManager
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils import ResponseGranularity


load_dotenv()

QUESTIONS = [
    "My favourite colour is green. Remember that.",
    "I work as a nurse.",
    "I have a dog called Biscuit.",
    "I live in Porto.",
    "What is my favourite colour?",  # the first turn is gone by now
]


async def main() -> None:
    agent = ReactAgent(
        model="claude-sonnet-5-5",
        system_prompt=[{"role": "system", "content": "Answer briefly."}],
        # Counts USER messages. The oldest turns are dropped; system messages stay.
        # remove_tool_msgs=True would also drop tool calls and tool results.
        context_manager=MessageContextManager(max_messages=3),
        # Without this flag the agent never calls the context manager.
        trim_context=True,
    )
    graph = agent.compile(checkpointer=InMemoryCheckpointer())
    config = {"thread_id": "window-demo", "user_id": "demo-user"}

    async with graph:
        for question in QUESTIONS:
            result = await graph.ainvoke(
                {"messages": [Message.text_message(question)]},
                config,
                # PARTIAL adds the stored context and summary to the reply.
                response_granularity=ResponseGranularity.PARTIAL,
            )
            users = sum(1 for m in result["context"] if m.role == "user")
            print(f"user: {question}")
            print(f"assistant: {result['messages'][-1].text()}")
            print(f"  -> context: {len(result['context'])} messages, {users} from the user\n")


if __name__ == "__main__":
    asyncio.run(main())
```

#### summarize.py

```python
"""Compress old turns into a running summary with SummaryContextManager.

The agent talks to Anthropic, but the summaries are written by Gemini, a cheaper model
from another company. Old messages move into state.context_summary and only the recent
ones stay verbatim. Run: python examples/context_management/summarize.py
"""

import asyncio

from dotenv import load_dotenv

from tenxgraph.core.state import Message, SummaryContextManager
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils import ResponseGranularity


load_dotenv()

QUESTIONS = [
    "I'm planning a 5 day trip to Japan in April. I like food and quiet places.",
    "I will land in Tokyo and leave from Osaka.",
    "My budget is about 2000 euros without flights.",
    "I am vegetarian.",
    "Suggest a rough day-by-day plan that respects everything I told you.",
]


async def main() -> None:
    summariser = SummaryContextManager(
        # Summarising is a simple task, so a small fast model is enough. Any provider works
        # here; it is detected from the model name, like for an Agent.
        model="gemini-2.5-flash",
        max_messages=6,  # summarise when the context holds more than 6 messages
        keep_recent=4,  # always keep the last 4 non-system messages verbatim
        token_budget=None,  # or set a rough token cap (1 token ~ 4 characters)
        max_summary_tokens=400,
        # api_style only matters for OpenAI summary models: "responses" (default) or "chat".
        # With a Gemini model it is ignored.
    )
    agent = ReactAgent(
        model="claude-sonnet-5-5",
        system_prompt=[{"role": "system", "content": "You are a concise travel planner."}],
        context_manager=summariser,
        trim_context=True,  # required, or the manager is never called
    )
    graph = agent.compile(checkpointer=InMemoryCheckpointer())
    config = {"thread_id": "summary-demo", "user_id": "demo-user"}

    async with graph:
        for question in QUESTIONS:
            result = await graph.ainvoke(
                {"messages": [Message.text_message(question)]},
                config,
                response_granularity=ResponseGranularity.PARTIAL,
            )
            print(f"user: {question}")
            print(f"assistant: {result['messages'][-1].text()[:200]}")
            print(f"  -> context: {len(result['context'])} messages")
            if result["summary"]:
                print(f"  -> context_summary: {result['summary']}")
            print()


if __name__ == "__main__":
    asyncio.run(main())
```

Source on GitHub: [examples/context_management](https://github.com/10xGraph/10xGraph/tree/main/agentflow/examples/context_management)

### Expected output

Illustrative; model text and the exact turn where summarising starts will differ.

`message_window.py`:

```text
user: I have a dog called Biscuit.
assistant: Biscuit is a great name!
  -> context: 6 messages, 3 from the user
...
user: What is my favourite colour?
assistant: I do not have that in our conversation. What is it?
  -> context: 6 messages, 3 from the user
```

`summarize.py`:

```text
user: I am vegetarian.
assistant: Noted. I will plan vegetarian-friendly food stops.
  -> context: 5 messages
  -> context_summary: The user is planning a 5-day trip to Japan in April, likes food and quiet places, lands in Tokyo and departs from Osaka, and has about 2000 euros excluding flights.
```

### Using a different model

Change the model strings. For example an OpenAI agent, `ReactAgent(model="gpt-5-mini", ...)` with `pip install "10xgraph[openai]"`, and a summariser on a third company, `SummaryContextManager(model="claude-sonnet-5-5", ...)`. For an OpenAI summary model on an older endpoint, add `api_style="chat"`.

## Preserving facts across trimming

If you use trimming and conversation grows long, the model will lose early context. Move critical facts to:

1. **`state` fields**: Store extracted data in custom state fields (e.g., `state.user_profile`, `state.decisions`). Nodes can update these; the model can read them.
2. **Memory store**: Use [a memory store](/docs/build/memory#set-up-a-store) to save facts to a durable store (PgVectorStore or another vector DB). Nodes can retrieve them with a retrieval tool.
3. **System prompt**: Include static facts (company policies, user role) in the system prompt; they are always preserved.

**Claude with thinking on:** removing or replacing earlier messages invalidates the signed thinking blocks Claude has stored, and Anthropic can reject the next request with a 400. A one-line fix on the `Agent` avoids it. See [Context managers and thinking signatures](/docs/build/models#anthropic).

## Context managers and the checkpointer

The context manager runs on `state` before the Agent calls the model, and again when a run finishes, just before the state is saved. So the saved state is already reduced:

- **Trimming**: the saved `state.context` holds only the kept messages.
- **Summarizing**: the saved state has `state.context_summary` plus the trimmed `state.context`.

Messages produced during each run are also written to the checkpointer's message store as they happen, so a per-message record exists apart from the trimmed state. Treat the trimmed state, not the message store, as what the next run starts from.

## Run it in production

Trimming or summarizing context keeps every thread's stored state and your token cost bounded, which matters once many users share one database. There is no enforced maximum state size. See [Scaling and reliability](/docs/serve/platform/performance) and [Errors and limits](/docs/build/errors-and-limits).

## Next steps

- [Use a memory store](/docs/build/memory#set-up-a-store): long-term memory stores for facts that outlive the conversation.
- [Long-term memory](/docs/build/memory): storing facts across sessions.
- [Checkpointing and threads](/docs/serve/data/checkpointing): how threads and checkpoints preserve state.
- [Set up checkpointing](/docs/serve/data/checkpointing#set-up): multi-turn persistence.
- [Context manager reference](/docs/reference/python/context-manager): full API for `MessageContextManager` and `SummaryContextManager`.
- [Persistence](/docs/serve/data/checkpointing#example): store the trimmed thread in SQLite or Postgres.
- [Resilience](/docs/build/errors-and-limits#retries-and-fallbacks): fallbacks when the agent model or the summary model fails.
- [Human in the loop](/docs/build/human-approval#example): pause long-running threads for approval.
