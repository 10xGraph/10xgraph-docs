---
title: "Unit testing and running tests"
seoTitle: "Unit testing AI agents with 10xGraph"
description: "Write fast, deterministic agent tests with TestAgent, QuickTest and mock tools, run them with 10xgraph test and coverage gates, and copy a full example."
section: "Test & evaluate"
group: "Unit tests"
order: 20
label: "Unit testing"
updated: "2026-12-23"
faq:
  - question: "Do I need to write tests in a specific way for 10xgraph test?"
    answer: "No. `10xgraph test` is a wrapper around pytest, so any pytest test works as-is. Write tests with the test-building tools described on this page."
  - question: "Can I enforce coverage requirements in CI?"
    answer: "Yes. Set `coverage_threshold` in 10xgraph.json and run with coverage enabled (`--coverage`, or `coverage` set to true in the config). The run then fails if coverage drops below that percentage, so CI gates work."
  - question: "How do I run only specific tests?"
    answer: "Use `-k` to filter by name: `10xgraph test -k \"weather\"` runs only tests whose name contains 'weather'. Or pass a directory/file path to run tests in that location only."
  - question: "How do I test a 10xGraph agent without calling an LLM?"
    answer: "Replace the Agent node with TestAgent, which returns the responses you list. You can pass it to add_node, or swap it into an existing graph with override_node. The graph, routing, state and tool nodes all run for real."
  - question: "Can I check which tools an agent called?"
    answer: "Yes. MockToolRegistry wraps each function and records its calls, so you can use assert_called_with and assert_call_count. QuickTest.with_tools returns a TestResult with assert_tool_called."
  - question: "Why does pytest warn about TestAgent being collected?"
    answer: "Pytest collects classes named Test*. Import it under another name, for example 'from tenxgraph.qa.testing import TestAgent as CannedAgent', as these files do."
  - question: "Does MockMCPClient work end to end inside ToolNode?"
    answer: "ToolNode accepts it, but ToolNode drives a real fastmcp client (async context manager and tool objects). MockMCPClient only provides list_tools and call_tool, so use it to test the code around your MCP client rather than ToolNode's MCP execution."
---

Unit testing 10xGraph agents verifies that **graph logic, routing, tool selection, and memory management** work correctly without making expensive or slow LLM API calls. Tests run fast, produce consistent results, and stay deterministic.

The `tenxgraph.qa.testing` module provides six core utilities: `TestAgent` (mock LLM), `QuickTest` (minimal setup factory methods), `MockToolRegistry` (tool call tracking), `MockMCPClient` (mock MCP servers), `InMemoryStore` (mock memory and retrieval), and `TestContext` (isolated test environment setup). `TestResult` provides fluent assertions on graph outputs. Together they let you test any combination of agents, tools, and memory without external dependencies or live models.

This page covers those utilities, then how to [run tests with `10xgraph test`](#run-tests) and enforce coverage in CI, and ends with a [complete example suite](#example) that needs no API key.

## On this page

- [Installation](#installation)
- Test doubles: [TestAgent](#testagent), [QuickTest](#quicktest), [TestResult](#testresult), [MockToolRegistry](#mocktoolregistry), [MockMCPClient](#mockmcpclient), [InMemoryStore](#inmemorystore), [TestContext](#testcontext)
- [Complete pytest example](#complete-pytest-example)
- [Run tests with 10xgraph test](#run-tests): paths, coverage, filters, CI
- [Example: test agents without an LLM](#example)

## Installation

```bash
pip install pytest pytest-asyncio
```

`tenxgraph.qa.testing` is built into `10xgraph`, no extra install needed.

## TestAgent

`TestAgent` is a drop-in replacement for `Agent` as a graph node. Its constructor takes `model`, `system_prompt`, `responses`, `tools` and `simulate_tool_calls`, and it never calls an LLM. Instead it returns responses from a list you provide, cycling through them on repeated calls.

### Basic usage

Create a `TestAgent` with a list of predefined responses and use it exactly as you would an `Agent`:

```python
from tenxgraph.qa.testing import TestAgent
from tenxgraph.core.graph import StateGraph
from tenxgraph.utils.constants import END

test_agent = TestAgent(
    model="test-model",
    responses=["The weather in London is sunny."],
)

graph = StateGraph()
graph.add_node("MAIN", test_agent)
graph.set_entry_point("MAIN")
graph.add_edge("MAIN", END)
app = graph.compile()
```

### Override a node in an existing graph

Replace an Agent node in a production graph with a `TestAgent`:

```python
from tenxgraph.qa.testing import TestAgent

# `graph` is your existing StateGraph that already has a "MAIN" node
test_agent = TestAgent(responses=["Mocked response"])
graph.override_node("MAIN", test_agent)
app = graph.compile()
```

This pattern is useful when you have a production graph in a separate module and want to test only the graph logic without the LLM.

### Multiple responses

When an agent is called more than once (e.g., in a ReAct loop), `TestAgent` cycles through the `responses` list:

```python
agent = TestAgent(responses=["Calling tool...", "Final answer here"])
# First invoke → "Calling tool..."
# Second invoke → "Final answer here"
# Third invoke → "Calling tool..." (wraps around)
```

### Simulating tool calls

Pass a `tools` list (tool names or functions). The first call returns a tool-call message with the arguments `{"query": "test query"}` for each tool; subsequent calls return the predefined responses. Passing a non-empty `tools` list turns this on automatically; `simulate_tool_calls=True` is the explicit flag.

```python
agent = TestAgent(
    responses=["It is 22°C in London."],
    tools=["get_weather"],
    simulate_tool_calls=True,
)
```

### Assertion helpers

After running the graph, assert on `TestAgent` state:

```python
# Assert the agent was called at least once
agent.assert_called()

# Assert exact call count
agent.assert_called_times(2)

# Assert never called
agent.assert_not_called()

# Inspect the last prompt sent to the agent
messages = agent.get_last_messages()

# Reset between test cases
agent.reset()
```

## QuickTest

`QuickTest` removes boilerplate by building, compiling, and invoking a graph in one call. Every method returns a `TestResult` for assertions. All `QuickTest` methods are async, use `pytest-asyncio` or `asyncio.run()`.

### Single-turn test

Test a single user message and agent response:

```python
import pytest
from tenxgraph.qa.testing import QuickTest

@pytest.mark.asyncio
async def test_greeting():
    result = await QuickTest.single_turn(
        agent_response="Hello! How can I help?",
        user_message="Hi",
    )
    result.assert_contains("Hello")
```

### Multi-turn conversation

Test a back-and-forth exchange:

```python
@pytest.mark.asyncio
async def test_conversation():
    result = await QuickTest.multi_turn(
        conversation=[
            ("Hello", "Hi there!"),
            ("What can you do?", "I can answer questions."),
        ]
    )
    result.assert_contains("answer questions")
```

### Test with tool calls

Test the agent's decision to call a tool and the tool's result:

```python
@pytest.mark.asyncio
async def test_weather_tool():
    result = await QuickTest.with_tools(
        query="What is the weather in London?",
        response="It is 22°C in London.",
        tools=["get_weather"],
        tool_responses={"get_weather": "22°C"},
    )
    result.assert_tool_called("get_weather")
    result.assert_contains("22°C")
```

### Custom graph

Test with a custom graph you build:

```python
@pytest.mark.asyncio
async def test_custom_graph():
    from tenxgraph.qa.testing import TestAgent

    agent = TestAgent(responses=["Done"])
    result = await QuickTest.custom(
        agent=agent,
        user_message="Run the task",
    )
    result.assert_contains("Done")
    agent.assert_called_times(1)
```

## TestResult

Every `QuickTest` method returns a `TestResult`. All assertion methods return `self` for chaining:

```python
result = await QuickTest.single_turn(
    agent_response="The capital of France is Paris.",
    user_message="What is the capital of France?",
)

(
    result
    .assert_contains("Paris")
    .assert_not_contains("London")
    .assert_no_errors()
)
```

| Method | What it checks |
|---|---|
| `assert_contains(text)` | Final response contains `text` |
| `assert_not_contains(text)` | Final response does not contain `text` |
| `assert_equals(expected)` | Final response equals `expected` exactly |
| `assert_tool_called(name, **kwargs)` | Tool `name` was called; optionally with specific kwargs |
| `assert_tool_not_called(name)` | Tool `name` was not called |
| `assert_message_count(n)` | Total messages in the conversation equals `n` |
| `assert_no_errors()` | No error messages in the conversation |

Also available: `final_response`, `messages`, `tool_calls`, and `state` attributes for custom assertions.

## MockToolRegistry

Use `MockToolRegistry` to register mock tool implementations and track every call made to them. This gives you full control over tool behavior and call history.

### Register tools

```python
from tenxgraph.qa.testing import MockToolRegistry
from tenxgraph.core.graph import ToolNode

tools = MockToolRegistry()

tools.register("get_weather", lambda city: f"22°C in {city}")
tools.register("send_email", lambda to, body: "Sent")

tool_node = ToolNode(tools.get_tool_list())
```

### Inspect and assert tool calls

After running the graph, check which tools were called and with what arguments:

```python
# Boolean check
assert tools.was_called("get_weather")

# Call count
assert tools.call_count("send_email") == 1

# Full call history
calls = tools.get_calls("get_weather")
assert calls[0]["kwargs"]["city"] == "London"

# Last call only
last = tools.get_last_call("get_weather")

# Fluent assertions
tools.assert_called("get_weather")
tools.assert_called_with("get_weather", city="London")
tools.assert_call_count("send_email", 1)
```

### Async tools

Register async tool implementations:

```python
tools.register_async("search_web", async_search_func)
```

### Reset between tests

```python
# Clear call history, keep registered functions
tools.reset()

# Full reset: clear functions and history
tools.clear()
```

## MockMCPClient

`MockMCPClient` simulates an MCP client for tests without a real MCP server. It implements `list_tools()` and `call_tool(name, arguments)` and records every call.

### Register mock MCP tools

```python
from tenxgraph.qa.testing import MockMCPClient

mock_client = MockMCPClient()
mock_client.add_tool(
    name="search",
    description="Search the web",
    parameters={"query": {"type": "string"}},
    handler=lambda query: f"Results for: {query}",
)

# Inside an async test
result = await mock_client.call_tool("search", {"query": "climate change"})
```

Each key in `parameters` becomes a required property of the tool's input schema. Handlers may be sync or async. Calling an unknown tool raises `ValueError`.

### Assert MCP tool calls

After running the graph, check which MCP tools were called:

```python
# Check if called
mock_client.assert_called("search")

# Check call arguments
mock_client.assert_called_with("search", query="climate change")

# Get call history (each record is {"arguments": {...}})
calls = mock_client.get_calls("search")
last_call = mock_client.get_last_call("search")
assert mock_client.call_count("search") == 1
```

### Method chaining

`add_tool()` returns `self`, so you can chain registrations:

```python
mock_client\
    .add_tool("search", description="Search", parameters={"query": {"type": "string"}}, handler=...)\
    .add_tool("email", description="Send email", parameters={...}, handler=...)
```

### Reset between tests

```python
# Clear call history, keep tool registrations
mock_client.reset()

# Full reset: clear tools and history
mock_client.clear()
```

## InMemoryStore

`InMemoryStore` provides an in-memory implementation of the memory store for testing graphs that use memory retrieval (memory tools, long-term storage) without requiring Postgres or Qdrant.

### Basic setup

```python
from tenxgraph.qa.testing import InMemoryStore
from tenxgraph.core.graph import StateGraph

store = InMemoryStore()

graph = StateGraph()
compiled = graph.compile(store=store)
```

### Pre-configure search results

For testing retrieval-dependent behavior, pre-set the results your graph should find:

```python
from tenxgraph.storage.store.store_schema import MemorySearchResult

store = InMemoryStore()
store.set_search_results([
    MemorySearchResult(id="1", content="User mentioned budget of $5000", score=0.95),
    MemorySearchResult(id="2", content="Preferred timeline is Q4", score=0.88),
])

# When the graph calls store.asearch(...), it gets these results
```

### Store and retrieve manually

For more control, store and retrieve memories directly:

```python
from tenxgraph.storage.store.store_schema import MemoryType

config = {"user_id": "user123", "thread_id": "thread456"}

# Store a memory
mem_id = await store.astore(
    config=config,
    content="User prefers email over phone",
    memory_type=MemoryType.EPISODIC,
)

# Retrieve it
result = await store.aget(config, mem_id)
print(result.content)

# Search by text
results = await store.asearch(config, query="contact preferences")
```

### Clear between tests

```python
# Clear all memories and pre-configured results
store.clear()
```

## TestContext

`TestContext` provides a helper for setting up isolated test environments. It bundles a dependency container, in-memory store, and mock tools together so you can focus on your test logic.

### Context manager usage

```python
from tenxgraph.core.state import Message
from tenxgraph.qa.testing import TestContext
from tenxgraph.utils.constants import END

# Inside an async test
with TestContext() as ctx:
    # Create a graph with the test container
    graph = ctx.create_graph()
    
    # Create a test agent
    agent = ctx.create_test_agent(responses=["Hello!"])
    
    # Build the graph
    graph.add_node("MAIN", agent)
    graph.set_entry_point("MAIN")
    graph.add_edge("MAIN", END)
    
    # Compile and run
    compiled = graph.compile(store=ctx.get_store())
    result = await compiled.ainvoke({"messages": [Message.text_message("Hi")]})
    
    # Assertions work on agent and tools
    agent.assert_called()
```

### Use the bundled components

Access the context's store and mock tools:

```python
with TestContext() as ctx:
    # Get the in-memory store
    store = ctx.get_store()
    
    # Register mock tools
    ctx.register_mock_tool("get_weather", lambda city: f"Sunny in {city}")
    mock_tools = ctx.get_mock_tools()
    
    # After running...
    assert mock_tools.was_called("get_weather")
```

### Reset between tests

```python
ctx.reset()  # Clears store, tools, and all tracking
```

## Complete pytest example

Here is a full example that combines `TestAgent`, `MockToolRegistry`, and `TestContext`:

```python
# tests/unit/test_weather_agent.py
import pytest
from tenxgraph.qa.testing import MockToolRegistry, QuickTest, TestAgent, TestContext
from tenxgraph.core.graph import StateGraph, ToolNode
from tenxgraph.core.state import Message
from tenxgraph.utils.constants import END

@pytest.mark.asyncio
async def test_weather_query_routes_to_tool():
    """Test that a weather query triggers the tool."""
    tools = MockToolRegistry()
    # The simulated tool call passes {"query": "test query"}
    tools.register("get_weather", lambda query: "22°C")

    agent = TestAgent(
        responses=["The weather is 22°C."],
        tools=tools.get_tool_list(),
    )

    graph = StateGraph()
    graph.add_node("MAIN", agent)
    graph.add_node("TOOL", ToolNode(tools.get_tool_list()))
    graph.set_entry_point("MAIN")

    def route(state):
        last = state.context[-1] if state.context else None
        if last and getattr(last, "tools_calls", None):
            return "TOOL"
        return END

    graph.add_conditional_edges("MAIN", route, {"TOOL": "TOOL", END: END})
    graph.add_edge("TOOL", "MAIN")

    app = graph.compile()
    result = await app.ainvoke({"messages": [Message.text_message("Weather in London?")]})

    # Assert tool was called
    tools.assert_called("get_weather")

    # Assert agent was called twice (once for tool call, once for final response)
    agent.assert_called_times(2)

@pytest.mark.asyncio
async def test_quick_fact_lookup():
    """Test with QuickTest for minimal setup."""
    result = await QuickTest.single_turn(
        agent_response="Paris is the capital of France.",
        user_message="What is the capital of France?",
    )
    result.assert_contains("Paris").assert_not_contains("London")

@pytest.mark.asyncio
async def test_with_context_helper():
    """Test using TestContext for isolated setup."""
    with TestContext() as ctx:
        agent = ctx.create_test_agent(responses=["Task complete"])
        
        graph = ctx.create_graph()
        graph.add_node("MAIN", agent)
        graph.set_entry_point("MAIN")
        graph.add_edge("MAIN", END)
        
        compiled = graph.compile()
        result = await compiled.ainvoke({"messages": [Message.text_message("Go")]})
        
        agent.assert_called()
```

<a id="run-tests"></a>

## Run tests with 10xgraph test

The `10xgraph test` command runs your project's test suite and measures code coverage. It is a thin wrapper around pytest that reads your project configuration from `10xgraph.json` (found in the current directory or a parent), so you can set coverage thresholds and test paths once and enforce them in CI without duplicating settings.

### Prerequisites

Your environment needs pytest and, if you want coverage reports, pytest-cov. These are standard dependencies that belong in your project's `pyproject.toml` or `requirements.txt`:

```bash
pip install pytest pytest-cov
```

Pytest discovers tests automatically from your project root, looking for files named `test_*.py` or `*_test.py` and functions named `test_*`. You can customize discovery with a `pytest.ini` or `pyproject.toml` configuration file (see [pytest docs](https://docs.pytest.org/)); the `10xgraph test` command respects those settings.

### Run your tests

From the folder that contains `10xgraph.json`, run all tests:

```bash
10xgraph test
```

The command runs pytest from the project root using pytest's own discovery rules: it reads `testpaths` from `pytest.ini` or `pyproject.toml`, or falls back to scanning the current directory. This behavior matches running `pytest` directly.

`10xgraph test` exits with pytest's own exit code: 0 when the run succeeds, non-zero when tests fail or no tests are collected. If coverage is enabled, a `coverage_threshold` is set in `10xgraph.json`, and coverage falls below it, the run also fails even if all tests pass.

### Target a specific test path

Restrict the run to a directory or file by providing a path argument:

```bash
# Run all tests in a subdirectory
10xgraph test tests/unit

# Run a single test file
10xgraph test tests/unit/test_graph.py
```

When you provide a path, pytest only collects tests under that location. This is useful for running a fast subset of tests during local development before running the full suite in CI.

### Measure code coverage

Add `--coverage` (short form `-C`) to enable code coverage reporting:

```bash
10xgraph test --coverage
```

This adds the following flags to pytest:

```
--cov=. --cov-report=term-missing --cov-report=html:htmlcov
```

The command prints a coverage summary in the terminal and writes a detailed HTML report to `htmlcov/index.html`. The HTML report shows which lines are covered, which are missing, and why: you can click into each file to see untested branches. This helps you understand coverage gaps without reading raw data.

To open the report in your default browser automatically:

```bash
10xgraph test --coverage --html
```

After the test run completes, the browser opens to `htmlcov/index.html`.

### Filter tests by keyword expression

Run only tests matching a name pattern with the `-k` option:

```bash
10xgraph test -k "weather"
```

This forwards the expression directly to pytest. Only tests whose name or node ID matches the expression are collected and run. Expressions support `and`, `or`, and `not`: for example, `-k "weather and not slow"` runs tests with "weather" in the name, excluding those with "slow".

### Pass raw pytest arguments

Use `--` to separate `10xgraph test` options from raw pytest arguments that you want to pass through unchanged:

```bash
# Quiet output, short tracebacks
10xgraph test -- -q --tb=short

# Long tracebacks, no header
10xgraph test --coverage -- --tb=long --no-header

# Run only fast tests, skip slow and integration
10xgraph test -- -m "not slow and not integration"
```

Everything after `--` is appended to the end of the pytest command. This lets you use any pytest feature without writing custom CLI options in `10xgraph test` itself.

### Configure your testing defaults

Add a `test` section to `10xgraph.json` to set project-level defaults for path, coverage, and coverage threshold. CLI flags always take precedence over config values:

```json
{
  "agent": "graph.react:app",
  "test": {
    "path": "tests",
    "coverage": true,
    "coverage_threshold": 80
  }
}
```

| Field | Type | Description |
| --- | --- | --- |
| `path` | string | Default test directory or file when no `PATH` argument is given. If unset, pytest auto-discovers from the current directory. |
| `coverage` | boolean | If `true`, enable coverage reporting on every run without needing `--coverage`. Defaults to `false`. |
| `coverage_threshold` | integer | Minimum coverage percentage (0-100). Passed to pytest as `--cov-fail-under`, and only applied when coverage is enabled. Defaults to unset (no threshold). |

With the config above, a bare `10xgraph test` is equivalent to running:

```bash
10xgraph test tests --coverage -- --cov-fail-under=80
```

### Enforce coverage in CI

To fail the CI pipeline when code coverage drops below a target, set `coverage_threshold` in `10xgraph.json` and run `10xgraph test --coverage` in your CI workflow. The command exits with a non-zero code if coverage falls short, which stops the pipeline.

Here is a GitHub Actions example:

```yaml
name: Tests
on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v4
        with:
          python-version: "3.12"
      - run: pip install -e ".[dev]"
      - name: Run tests with coverage
        run: 10xgraph test --coverage
```

The `coverage_threshold` from `10xgraph.json` is enforced because `--coverage` is on, so you do not repeat it in the workflow. Other CI systems (GitLab CI, CircleCI, Jenkins, etc.) follow the same pattern: install dependencies, then run `10xgraph test --coverage`. The exit code works the same way everywhere.

### Control output verbosity

By default, `10xgraph test` passes `-v` to pytest, printing one line per test. Use `--quiet` (`-q`) to pass `-q` instead:

```bash
10xgraph test --quiet
```

`--verbose` (`-v`) keeps the default `-v` and also turns on verbose CLI logging. For full tracebacks, pass `--tb=long` after `--`.

### Common workflows

**Run a fast smoke test during development:**

```bash
10xgraph test tests/test_smoke.py -k "health"
```

This runs only tests in the smoke test file with "health" in the name. Useful for quick validation before committing.

**Full coverage check with a visual report:**

```bash
10xgraph test --coverage --html
```

This generates a detailed HTML coverage report and opens it in your browser. You can browse the report to find uncovered lines and decide which ones need tests.

**Strict CI gate with a high threshold:**

```json
{
  "agent": "graph.react:app",
  "test": {
    "coverage": true,
    "coverage_threshold": 85
  }
}
```

```bash
10xgraph test
```

In CI, this ensures both that tests pass and that coverage never drops below 85%.

**Run all except slow or integration tests locally:**

```bash
10xgraph test -- -m "not slow and not integration"
```

This is useful when you want fast feedback during development. Mark slow tests with `@pytest.mark.slow` and integration tests with `@pytest.mark.integration` in your test code.

### Troubleshoot common errors

**"No module named pytest"**

Pytest is not installed. Install it in your environment:

```bash
pip install pytest
```

If you use a virtual environment or uv, activate it first.

**"No module named pytest_cov"**

The pytest-cov plugin is not installed. Install it:

```bash
pip install pytest-cov
```

Coverage reporting requires this plugin. If you never use `--coverage`, you do not need it.

**Coverage is below threshold, tests fail**

The test command exits non-zero because coverage fell below `coverage_threshold` in `10xgraph.json`. Either increase your test coverage, or lower the threshold if the current target is unrealistic. Check the coverage report (`htmlcov/index.html` after running with `--coverage`) to see which lines are uncovered.

**Tests directory not found or no tests collected**

Pytest did not find any tests. Check the path:

```bash
# Explicit path
10xgraph test tests

# Or list what pytest finds
pytest --collect-only
```

If the path is correct, ensure your test files are named `test_*.py` or `*_test.py`, and test functions are named `test_*`. You can customize this in `pytest.ini` or `pyproject.toml`.

**Import errors in tests**

If your tests import your agent code, ensure the project is installed in editable mode:

```bash
pip install -e .
```

This makes your source code importable from tests.

### Next steps

Once your test suite is running, explore the unit testing tools [above](#testagent) to write tests more effectively. For evaluation (checking whether an agent answers questions correctly), see [evaluation](/docs/testing/evaluation) instead.

<a id="example"></a>

## Example: test agents without an LLM

Agent tests that call a real model are slow, cost money and give different answers each run. 10xGraph ships test doubles in `tenxgraph.qa.testing` so you can run the real graph (routing, state, tool nodes) while the model is scripted. This example needs no API key and no network.

### What you will build

A pytest suite for a 10xGraph agent that runs in about two seconds with no API key. The tests script the model's replies, fake the tools, and swap nodes in a production graph, then assert on the result.

Five files cover the five tools in `tenxgraph.qa.testing`. Each file is a normal pytest module you can copy into your own project.

### Key concepts

- `TestAgent`: a stand-in for `Agent` that returns canned `responses` in order and records every call (`call_count`, `get_last_messages()`).
- `QuickTest`: one-call helpers (`single_turn`, `multi_turn`, `with_tools`, `custom`) that build a graph, run it and return a `TestResult`.
- `TestResult`: chainable assertions such as `assert_contains`, `assert_tool_called` and `assert_message_count`.
- `MockToolRegistry`: registers fake tools by name and records their calls.
- `MockMCPClient`: a fake MCP server with `add_tool`, `list_tools` and `call_tool`.
- `override_node`: replaces a node in a `StateGraph` before compile, or in a `CompiledGraph` after.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph/agentflow
pip install "10xgraph" pytest pytest-asyncio
pip install "10xgraph[mcp]"   # only for test_mock_mcp.py, which builds a ToolNode with a client

pytest examples/testing -q -c examples/testing/pytest.ini
```

No API keys and no Docker. Nothing in this folder makes a network call.

`pytest.ini` turns on `asyncio_mode = auto` so `async def test_...` works without decorators, and it avoids the coverage options the library's own `pyproject.toml` adds. Copy it into your project if you use the same layout.

| File | Shows |
|---|---|
| `test_with_test_agent.py` | `TestAgent` responses, call history and assertions |
| `test_quick_test.py` | `QuickTest` single turn, multi turn, tools and chained assertions |
| `test_mock_tools.py` | `MockToolRegistry` call recording and `ToolNode` wiring |
| `test_mock_mcp.py` | `MockMCPClient` protocol methods and call assertions |
| `test_override_node.py` | `override_node` before and after compile |

### How the code works

#### test_with_test_agent.py

`TestAgent` plugs into a graph like the real agent. Only the `MAIN` node is replaced:

```python
def build_graph(agent: CannedAgent):
    graph = StateGraph()
    graph.add_node("MAIN", agent)
    graph.set_entry_point("MAIN")
    graph.add_edge("MAIN", END)
    return graph.compile()
```

The import alias matters. Pytest collects classes named `Test*`, so the file renames it:

```python
from tenxgraph.qa.testing import (
    TestAgent as CannedAgent,  # alias: pytest would try to collect "Test*"
)
```

The `responses` list cycles, so one agent can script a whole conversation:

```python
agent = CannedAgent(responses=["first", "second"])
```

`call_history` records exactly what would have been sent to the model, so you can check the system prompt and user text:

```python
sent = agent.get_last_messages()
assert sent[0]["role"] == "system"
assert sent[0]["content"] == "You are terse."
```

#### test_quick_test.py

`QuickTest` collapses graph setup, the run and the result into one call. Assertions return the result, so they chain:

```python
result = await QuickTest.with_tools(
    query="Weather in NYC?",
    response="It is sunny in NYC.",
    tools=["get_weather"],
    tool_responses={"get_weather": "sunny, 24C"},
)

result.assert_tool_called("get_weather").assert_contains("sunny")
result.assert_tool_not_called("send_email")
```

String tool names become mock tools that record calls and return the canned value. `multi_turn` takes a list of `(user, reply)` pairs, and `custom` takes your own `CannedAgent`.

#### test_mock_tools.py

`MockToolRegistry` records calls made through the functions it hands out:

```python
registry = MockToolRegistry()
registry.register(
    "get_weather",
    lambda city: f"Sunny in {city}",
    description="Get the weather for a city.",
)
```

```python
tools.assert_called_with("get_weather", city="Paris")
tools.assert_call_count("get_weather", 2)
```

`get_tool_list()` returns the tracked functions, ready to give to a real `ToolNode`. `reset()` clears recorded calls but keeps the tools, and `clear()` drops the tools too.

#### test_mock_mcp.py

`MockMCPClient` stands in for an MCP server. Handlers can be sync or async, and async ones are awaited:

```python
client.add_tool(
    name="search",
    description="Search the web",
    parameters={"query": {"type": "string"}},
    handler=lambda query: f"Results for: {query}",
)
```

The tests check `list_tools`, `call_tool`, the unknown-tool error and call assertions. `ToolNode` accepts the mock, but `ToolNode` drives a real fastmcp client, so use the mock to test the code around your MCP client, not `ToolNode`'s MCP execution.

#### test_override_node.py

`override_node` is the way to test a graph you do not want to rebuild. `create_graph()` plays the role of your production factory and returns the uncompiled graph. The test keeps its routing and tool node and replaces only the model call:

```python
graph = create_graph()
graph.override_node("MAIN", CannedAgent(responses=["stubbed answer"]))
app = graph.compile()
```

You can also override after compile with `app.override_node(...)`, and replace the tool node with a `ToolNode` built from a `MockToolRegistry` to assert the tool call reached it. An unknown node name raises `KeyError`.

> **Note:** **TestAgent tool calls use a fixed argument.** `TestAgent` returns tool calls with the fixed argument `{"query": "test query"}` on its first call when it has `tools`. A tool it triggers must accept a `query` parameter, or the tool node returns an error message instead of a result.

### Full code

#### pytest.ini

```ini
[pytest]
# Standalone config so these example tests run without the library's coverage addopts.
asyncio_mode = auto
python_files = test_*.py
filterwarnings =
    ignore::DeprecationWarning
```

#### test_with_test_agent.py

```python
"""TestAgent: a drop-in replacement for Agent that returns canned responses.

Shows how to run a real StateGraph with no LLM call, then assert on what the
agent returned and on what it was sent.
Run: pytest examples/testing/test_with_test_agent.py -q
"""

from tenxgraph.core.graph import StateGraph
from tenxgraph.core.state import Message
from tenxgraph.qa.testing import (
    TestAgent as CannedAgent,  # alias: pytest would try to collect "Test*"
)
from tenxgraph.utils.constants import END

def build_graph(agent: CannedAgent):
    graph = StateGraph()
    graph.add_node("MAIN", agent)
    graph.set_entry_point("MAIN")
    graph.add_edge("MAIN", END)
    return graph.compile()

def last_text(result: dict) -> str:
    # Message.text() joins the text blocks of a message.
    return result["messages"][-1].text()

async def test_returns_canned_response():
    agent = CannedAgent(responses=["Paris is the capital of France."])
    app = build_graph(agent)

    result = await app.ainvoke({"messages": [Message.text_message("Capital of France?")]})

    assert last_text(result) == "Paris is the capital of France."
    agent.assert_called_times(1)

async def test_responses_cycle_across_calls():
    # The list is reused in order, so one agent can script a whole conversation.
    agent = CannedAgent(responses=["first", "second"])
    app = build_graph(agent)

    first = await app.ainvoke({"messages": [Message.text_message("a")]})
    second = await app.ainvoke({"messages": [Message.text_message("b")]})

    assert last_text(first) == "first"
    assert last_text(second) == "second"
    assert agent.call_count == 2

async def test_agent_receives_system_prompt_and_user_message():
    agent = CannedAgent(
        system_prompt=[{"role": "system", "content": "You are terse."}],
        responses=["ok"],
    )
    app = build_graph(agent)

    await app.ainvoke({"messages": [Message.text_message("Hello there")]})

    # call_history records exactly what would have been sent to the model.
    sent = agent.get_last_messages()
    assert sent[0]["role"] == "system"
    assert sent[0]["content"] == "You are terse."
    assert any(m["role"] == "user" and "Hello there" in str(m["content"]) for m in sent)

async def test_reset_clears_history():
    agent = CannedAgent(responses=["ok"])
    agent.assert_not_called()

    await build_graph(agent).ainvoke({"messages": [Message.text_message("hi")]})
    agent.assert_called()

    agent.reset()
    agent.assert_not_called()
    assert agent.call_history == []

def test_assertion_helpers_fail_loudly():
    agent = CannedAgent()
    with pytest.raises(AssertionError):
        agent.assert_called()
```

#### test_quick_test.py

```python
"""QuickTest: one-call tests for common agent scenarios.

QuickTest builds the graph, runs it with a canned agent, and hands back a
TestResult with chainable assertions.
Run: pytest examples/testing/test_quick_test.py -q
"""

from tenxgraph.qa.testing import QuickTest
from tenxgraph.qa.testing import TestAgent as CannedAgent

async def test_single_turn():
    result = await QuickTest.single_turn(
        agent_response="Hello! How can I help?",
        user_message="Hi",
    )

    # Assertions return the result, so they chain.
    result.assert_contains("Hello").assert_not_contains("goodbye").assert_no_errors()
    assert result.final_response == "Hello! How can I help?"

async def test_multi_turn():
    result = await QuickTest.multi_turn(
        [
            ("Hello", "Hi! How can I help?"),
            ("What is 2 + 2?", "4"),
            ("Thanks", "You're welcome!"),
        ]
    )

    result.assert_contains("welcome")
    # 3 user messages + 3 assistant replies
    result.assert_message_count(6)

async def test_with_tools():
    # Strings become mock tools that record their calls and return a canned value.
    result = await QuickTest.with_tools(
        query="Weather in NYC?",
        response="It is sunny in NYC.",
        tools=["get_weather"],
        tool_responses={"get_weather": "sunny, 24C"},
    )

    result.assert_tool_called("get_weather").assert_contains("sunny")
    result.assert_tool_not_called("send_email")

async def test_custom_agent():
    agent = CannedAgent(responses=["custom reply"])
    result = await QuickTest.custom(agent=agent, user_message="anything")

    result.assert_equals("custom reply")
    agent.assert_called_times(1)

async def test_failed_assertion_message():
    result = await QuickTest.single_turn(agent_response="abc", user_message="x")
    with pytest.raises(AssertionError, match="Expected response to contain"):
        result.assert_contains("missing")
```

#### test_mock_tools.py

```python
"""MockToolRegistry: fake tools that record every call.

Register plain functions by name, hand them to a ToolNode, and assert on how
they were called afterwards. No network, no LLM.
Run: pytest examples/testing/test_mock_tools.py -q
"""

from tenxgraph.core.graph import ToolNode
from tenxgraph.qa.testing import MockToolRegistry

@pytest.fixture
def tools() -> MockToolRegistry:
    registry = MockToolRegistry()
    registry.register(
        "get_weather",
        lambda city: f"Sunny in {city}",
        description="Get the weather for a city.",
    )
    registry.register("send_email", lambda to, body: "sent")

    async def lookup(order_id: str) -> str:
        return f"order {order_id}: shipped"

    registry.register_async("lookup_order", lookup)
    return registry

def test_calls_are_recorded(tools: MockToolRegistry):
    fn = tools.functions["get_weather"]

    assert fn(city="NYC") == "Sunny in NYC"
    fn(city="Paris")

    assert tools.was_called("get_weather")
    assert not tools.was_called("send_email")
    assert tools.call_count("get_weather") == 2
    assert tools.get_last_call("get_weather")["kwargs"] == {"city": "Paris"}
    tools.assert_called("get_weather")
    tools.assert_called_with("get_weather", city="Paris")
    tools.assert_call_count("get_weather", 2)

async def test_async_tool(tools: MockToolRegistry):
    result = await tools.functions["lookup_order"](order_id="A1")

    assert result == "order A1: shipped"
    tools.assert_called_with("lookup_order", order_id="A1")

def test_reset_keeps_tools_but_clears_calls(tools: MockToolRegistry):
    tools.functions["send_email"](to="a@b.c", body="hi")
    tools.reset()

    assert tools.call_count("send_email") == 0
    assert "send_email" in tools.functions  # reset() keeps registrations

    tools.clear()
    assert tools.functions == {}  # clear() drops them too

def test_assertion_failures(tools: MockToolRegistry):
    with pytest.raises(AssertionError):
        tools.assert_called("send_email")

async def test_plugs_into_tool_node(tools: MockToolRegistry):
    # get_tool_list() returns the tracked functions, ready for ToolNode.
    node = ToolNode(tools.get_tool_list())

    schemas = await node.all_tools()
    names = {s["function"]["name"] for s in schemas}
    assert {"get_weather", "send_email", "lookup_order"} <= names
```

#### test_mock_mcp.py

```python
"""MockMCPClient: a stand-in for an MCP server.

Register tools with handlers, check the MCP protocol surface (list_tools and
call_tool), and assert on recorded calls. It also shows what ToolNode accepts.
Run: pytest examples/testing/test_mock_mcp.py -q
"""

from tenxgraph.core.graph import ToolNode
from tenxgraph.qa.testing import MockMCPClient

@pytest.fixture
def mcp() -> MockMCPClient:
    client = MockMCPClient()
    client.add_tool(
        name="search",
        description="Search the web",
        parameters={"query": {"type": "string"}},
        handler=lambda query: f"Results for: {query}",
    )

    async def add(a: int, b: int) -> int:
        return a + b

    client.add_tool(
        name="add",
        description="Add two numbers",
        parameters={"a": {"type": "integer"}, "b": {"type": "integer"}},
        handler=add,
    )
    return client

async def test_list_tools(mcp: MockMCPClient):
    tools = await mcp.list_tools()

    assert [t["name"] for t in tools] == ["search", "add"]
    assert tools[0]["inputSchema"]["properties"] == {"query": {"type": "string"}}

async def test_call_tool_sync_and_async_handlers(mcp: MockMCPClient):
    assert await mcp.call_tool("search", {"query": "10xGraph"}) == "Results for: 10xGraph"
    assert await mcp.call_tool("add", {"a": 2, "b": 3}) == 5  # async handlers are awaited

async def test_unknown_tool_raises(mcp: MockMCPClient):
    with pytest.raises(ValueError, match="Unknown MCP tool"):
        await mcp.call_tool("nope", {})

async def test_call_assertions(mcp: MockMCPClient):
    await mcp.call_tool("search", {"query": "a"})
    await mcp.call_tool("search", {"query": "b"})

    assert mcp.was_called("search")
    assert not mcp.was_called("add")
    assert mcp.call_count("search") == 2
    assert mcp.get_last_call("search") == {"arguments": {"query": "b"}}
    mcp.assert_called("search")
    mcp.assert_called_with("search", query="b")

    mcp.reset()
    assert mcp.call_count("search") == 0

def test_tool_node_accepts_the_mock(mcp: MockMCPClient):
    # ToolNode takes the mock wherever it takes an MCP client (needs the `mcp` extra).
    # Note: ToolNode talks to a real fastmcp client (async context manager,
    # tool objects with .name). MockMCPClient only mirrors list_tools/call_tool, so
    # use it to test your own code around the client, not ToolNode's MCP execution.
    node = ToolNode([], client=mcp)
    assert node._client is mcp
```

#### test_override_node.py

```python
"""override_node: swap a production node for a test double.

The graph factory below is the "production" code. In a test we override its
LLM node with a TestAgent, keeping the real tool node and routing.
Run: pytest examples/testing/test_override_node.py -q
"""

from tenxgraph.core.graph import StateGraph, ToolNode
from tenxgraph.core.state import AgentState, Message
from tenxgraph.qa.testing import MockToolRegistry
from tenxgraph.qa.testing import TestAgent as CannedAgent
from tenxgraph.utils.constants import END

async def production_llm(state: AgentState) -> list[Message]:
    # Stands in for a real Agent; calling it in a test would need network access.
    raise RuntimeError("tests must not reach the real model")

def get_weather(city: str) -> str:
    """Get the weather for a city."""
    return f"Sunny in {city}"

def route(state: AgentState) -> str:
    last = state.context[-1] if state.context else None
    if last and getattr(last, "tools_calls", None) and last.role == "assistant":
        return "TOOL"
    return END

def create_graph() -> StateGraph:
    """Production factory: returns the uncompiled graph so callers can override nodes."""
    graph = StateGraph()
    graph.add_node("MAIN", production_llm)
    graph.add_node("TOOL", ToolNode([get_weather]))
    graph.set_entry_point("MAIN")
    graph.add_conditional_edges("MAIN", route, {"TOOL": "TOOL", END: END})
    graph.add_edge("TOOL", "MAIN")
    return graph

async def test_override_before_compile():
    graph = create_graph()
    graph.override_node("MAIN", CannedAgent(responses=["stubbed answer"]))
    app = graph.compile()

    result = await app.ainvoke({"messages": [Message.text_message("hi")]})

    assert result["messages"][-1].text() == "stubbed answer"

async def test_override_after_compile():
    app = create_graph().compile()
    app.override_node("MAIN", CannedAgent(responses=["post-compile stub"]))

    result = await app.ainvoke({"messages": [Message.text_message("hi")]})

    assert result["messages"][-1].text() == "post-compile stub"

async def test_override_with_mock_tool_node():
    # Replace the tool node too, so we can assert the agent's tool call reached it.
    registry = MockToolRegistry().register("get_weather", lambda **kw: "mock sunny")
    graph = create_graph()
    graph.override_node(
        "MAIN",
        CannedAgent(responses=["It is sunny."], tools=["get_weather"]),
    )
    graph.override_node("TOOL", ToolNode(registry.get_tool_list()))
    app = graph.compile()

    result = await app.ainvoke(
        {"messages": [Message.text_message("Weather?")]},
        config={"recursion_limit": 10},
    )

    assert result["messages"][-1].text() == "It is sunny."
    registry.assert_called("get_weather")

def test_unknown_node_raises():
    with pytest.raises(KeyError):
        create_graph().override_node("MISSING", CannedAgent())
```

Source on GitHub: [examples/testing](https://github.com/10xGraph/10xGraph/tree/main/agentflow/examples/testing)

### Expected output

Illustrative:

```text
$ pytest examples/testing -q -c examples/testing/pytest.ini
........................                                                 [100%]
24 passed in 1.7s
```

> **Tip:** **Which model name to use.** These tests never call a model, so the model name does not matter. `TestAgent(model=...)` defaults to `"test-model"`. Your production `Agent` can use any provider (`gpt-5-mini`, `gemini-2.5-flash`, `claude-sonnet-5-5`) and the tests stay the same.

### Next steps

- [Evaluation](/docs/testing/evaluation-example) scores a real model with trajectory and LLM-judge criteria.
- [Serving](/docs/serve/run#example) exposes a graph over HTTP so you can test it end to end.

## Further reading

- [Run tests with 10xgraph test](#run-tests): executing tests and coverage configuration
- [Evaluation guide](/docs/testing/evaluation): scoring agent behavior with evals
