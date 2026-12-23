---
title: Dependency injection and extension points
seoTitle: "Dependency injection concepts (InjectQ)"
description: "How 10xGraph injects framework parameters and your own services into nodes and tools with InjectQ, and which base classes you subclass to extend it."
section: "Build"
group: "Extend"
order: 500
label: Dependency Injection
updated: "2026-12-23"
faq:
  - q: "Do I need to use dependency injection?"
    a: "No, but it beats passing everything through config. Use it when you want to inject stateful services like databases, clients, or loggers. For simple values, config works fine."
  - q: "Can I change the container after compile()?"
    a: "Bind everything before compile(): compile() checks every binding then. To run with other bindings, build the graph with its own container, StateGraph(container=InjectQ())."
  - q: "How do I give a tool access to a database client in 10xGraph?"
    a: "Bind the client in an InjectQ container, pass the container to StateGraph or ReactAgent with container=..., and declare the tool parameter as client: Client = Inject[Client]. The parameter is filled at call time and does not appear in the tool schema the model sees."
  - q: "Why call fresh() on an Inject default?"
    a: "An Inject[T] default caches the first object it resolves for the whole process. fresh() resolves it from the active container on each call, so a rebound service or a graph with its own container is picked up."
  - q: "How do I replace a service in tests?"
    a: "Build a container that binds a fake implementation, or replace a whole node with graph.override_node(\"MAIN\", fake_fn) before compile()."
  - q: "Which base classes go in compile() vs 10xgraph.json?"
    a: "Checkpointer, store and media_store go in compile(). Context manager, publisher and ID generator go in the StateGraph constructor. Auth (including its roles and `authorize` rules), thread_name_generator and cache_store are set in 10xgraph.json."
---

Dependency injection (DI) lets your graph nodes and tools declare what they need without importing framework internals. This page covers how injection works, a step-by-step how-to, a runnable example that swaps services for tests, and the base classes you subclass to replace storage, auth, LLM calls, IDs and events.

## On this page

- [Two kinds of injection in 10xGraph](#two-kinds-of-injection-in-10xgraph)
- [Container lifecycle and scoping](#container-lifecycle-and-scoping)
- [Configuring the container for the API server](#configuring-the-container-for-the-api-server)
- [How to use dependency injection](#how-to)
- [Example: order lookup with swappable services](#example)
- [Extension points](#extension-points)
- [Related concepts](#related-concepts)

## Two kinds of injection in 10xGraph

10xGraph provides two mechanisms for dependency injection, both built on [`InjectQ`](https://github.com/Iamsdt/injectq):

### Automatic framework parameters

A few parameters are filled by name, with no registration. They represent the current execution context:

- `state`: The current `AgentState`: the full message history and custom fields. Nodes and tools.
- `config`: Thread configuration, `thread_id`, `user_id`, `run_id`, recursion limit. Nodes and tools.
- `tool_call_id` (tools only): The ID of the current tool call from the LLM.
- `emit` (tools only): A function to emit structured progress events during long-running tools.
- `credential` (tools only): The caller's `UserCredential`, or `None`.

Everything else, including `store`, `checkpointer`, `publisher`, `context_manager`, `task_manager` and `generated_id`, comes from the container through an `Inject[...]` default. A plain parameter with one of those names is hidden from the model but not filled, so the call fails at run time.

They need no registration:

```python
def my_tool(
    query: str,                    # from the LLM's tool call
    state: AgentState,             # filled by name, no setup needed
    config: dict,                  # filled by name, no setup needed
    tool_call_id: str,             # filled by name, no setup needed
) -> str:
    user_id = config.get("user_id")
    history_length = len(state.context)
    return f"Query: {query} (user: {user_id}, history: {history_length})"
```

The LLM only sees `query` in the tool schema. The other three are invisible.

### Custom service injection

For services (the store, the checkpointer, database clients, API clients, custom backends), you register them (the graph already binds its own) with the DI container and declare them with `Inject[Type]` defaults:

```python
from injectq import Inject, InjectQ

class DatabaseClient:
    def search(self, text: str) -> list: ...

# Register in the container
container = InjectQ.get_instance()
container.bind_instance(DatabaseClient, DatabaseClient())

# Inject into a tool
def search_products(
    query: str,
    db: DatabaseClient = Inject[DatabaseClient],
) -> str:
    db = fresh(db)  # from tenxgraph.utils.injection; resolves from the active container
    results = db.search(query)
    return f"Found {len(results)} products"
```

The framework resolves `Inject[DatabaseClient]` by looking up `DatabaseClient` in the container and passes the instance as `db`.

## Container lifecycle and scoping

The DI container can be global (shared across all graphs) or scoped to a single graph. This controls where services live:

**Global container** (default):
```python
container = InjectQ.get_instance()  # singleton
container.bind_instance(DatabaseClient, db)

graph = StateGraph()  # uses the global container
```

One graph per container: a second graph in the same process needs its own `InjectQ()`.

**Scoped container** (isolated per graph, useful for tests):
```python
# Each test gets a fresh container with test doubles
container = InjectQ()  # new isolated container
container.bind_instance(DatabaseClient, MockDatabaseClient())

graph = StateGraph(container=container)  # uses this container, not the global one
```

Passing `container=` to `StateGraph` activates the container and makes it the default for that graph's nodes and tools.

## Configuring the container for the API server

If you deploy your graph with the `10xgraph` CLI server, register your container in `10xgraph.json` so the server can pick it up automatically:

```json
{
  "agent": "myapp.graph:app",
  "injectq": "myapp.services:container"
}
```

The server imports `container` from the `myapp.services` module, which must be an `InjectQ` instance, and uses it as its container. Your graph module should build its `StateGraph` with the same container (`StateGraph(container=container)`) so nodes and tools resolve the same bindings. The server refuses to boot when the graph and `injectq` use different containers.

<a id="how-to"></a>
## How to use dependency injection

Bind a service in the InjectQ container and declare it as `param: Service = Inject[Service]` in a node or tool; the container fills it at call time.

### What a tool or node receives

A tool function receives only these parameters by name. They are hidden from the model's schema.

| Parameter | Type | What it is |
|---|---|---|
| `tool_call_id` | `str` | Unique ID of this tool call |
| `state` | `AgentState` | Current graph state |
| `config` | `dict` | Run config: `thread_id`, `user_id`, `run_id` and more |
| `emit` | `StreamEmitter` | Progress updates while streaming; `None` under `invoke()` |
| `credential` | `UserCredential \| None` | The caller's credential from the run; see [Call services as the user](/docs/serve/security/auth#call-services-as-the-user) |

A node function receives only `state` and `config` by name.

Everything else comes from the container: declare `param: Service = Inject[Service]`. A plain parameter named `store`, `checkpointer`, `publisher`, `generated_id`, `context_manager` or `task_manager` is hidden from the model but not filled, so the call fails at run time. Declare it with an `Inject[...]` default instead.

The graph binds these services, so you can request them by type:

| Type | Purpose |
|---|---|
| `BaseCheckpointer` | The checkpointer bound to the compiled graph |
| `BaseStore` | The long-term memory store, if configured |
| `BasePublisher` | The event publisher for the graph, if configured |
| `BaseContextManager` | The context manager, if configured |
| `BackgroundTaskManager` | Background task manager for long-running work |

After `compile()`, these bindings are also available:

| Binding | Type | Purpose |
|---|---|---|
| `CompiledGraph` | `CompiledGraph` | The compiled graph instance itself |
| `StateGraph` | `StateGraph` | The underlying StateGraph |
| `CallbackManager` | `CallbackManager` | Callback manager for lifecycle hooks |
| `BaseIDGenerator` | `BaseIDGenerator` | The ID generator |
| `BaseMediaStore` | `BaseMediaStore` | Media storage (if provided at compile time) |
| `get_node(name)` | factory | Returns the node by name from the graph |
| `get_entry_point_node()` | factory | Returns the entry-point node |
| `"generated_id"` / `"generated_id_type"` | factory / `str` | Keys for `Inject["generated_id"]`; core reads only `BaseIDGenerator` |

Add your own bindings before `compile()`.

### Step 1: Access the container and register a service

Every graph uses a global InjectQ singleton by default, unless you create and pass a custom container. To bind a service, get the container and call `bind_instance()`:

```python
from injectq import InjectQ

class DatabaseClient:
    """A simple database client."""
    def __init__(self, dsn: str):
        self.dsn = dsn

    def query(self, sql: str, *params) -> list:
        # In a real app, execute SQL here
        return []

# Register the client as a singleton
container = InjectQ.get_instance()
container.bind_instance(DatabaseClient, DatabaseClient("postgresql://localhost/mydb"))
```

You can also bind plain key-value pairs:

```python
container["api_key"] = "sk-1234..."
container["max_results"] = 10
```

Or register a factory function that is called on each injection:

```python
import uuid

container.bind_factory("request_id", lambda: str(uuid.uuid4()))
```

### Step 2: Inject into a node function

Node functions receive `state` and `config` automatically. Declare any additional services with `Inject[Type]` as the parameter default:

```python
from injectq import Inject
from tenxgraph.core.state import AgentState, Message

def query_database(
    state: AgentState,
    config: dict,
    db: DatabaseClient = Inject[DatabaseClient],
) -> Message:
    """Query a database and return results as a message."""
    results = db.query("SELECT * FROM users LIMIT 5")
    content = f"Found {len(results)} users."
    return Message.text_message(content, role="assistant")
```

### Step 3: Inject into a tool function

Tool functions work the same way. `tool_call_id`, `state`, `config` and `emit` are filled by name. Declare any service with an `Inject[Type]` default and resolve it with `fresh()`:

```python
from injectq import Inject
from tenxgraph.core.state import AgentState
from tenxgraph.utils.injection import fresh

def search_products(
    query: str,
    limit: int = 5,
    # --- filled by name ---
    tool_call_id: str = "",
    state: AgentState = None,
    config: dict = None,
    # --- filled from the container ---
    db: DatabaseClient = Inject[DatabaseClient],
) -> str:
    """Search for products in the database."""
    db = fresh(db)
    results = db.query("SELECT * FROM products WHERE name LIKE $1 LIMIT $2", f"%{query}%", limit)
    return str(results)
```

The LLM only sees `query` and `limit` in the tool schema. A tool that declares `db: DatabaseClient` with no `Inject` default is not filled and fails at call time.

### Step 4: Create and use a scoped container

For testing or when you need isolated bindings per graph, create a custom container and pass it to `StateGraph()`:

```python
from injectq import InjectQ
from tenxgraph.core.graph import StateGraph

# Create an isolated container for this graph
test_container = InjectQ()
test_container.bind_instance(
    DatabaseClient,
    DatabaseClient("postgresql://localhost/test_db")
)

# Pass the container to StateGraph
graph = StateGraph(container=test_container)
graph.add_node("query", query_database)
# ... rest of graph setup ...

app = graph.compile()
# This graph uses test_container, not the global singleton
```

This is especially useful in unit tests, where you want each test to have a fresh container with test doubles.

### Step 5: Refresh injected values on each call

An `Inject[Service]` default is a proxy created once, when the function is defined, and it caches the first object it resolves. If the container is rebound later, or a graph with its own container runs, the function keeps the old object. Use `fresh()` from `tenxgraph.utils.injection` to resolve from the active container on each call:

```python
from injectq import Inject
from tenxgraph.core.state import AgentState
from tenxgraph.storage.checkpointer import BaseCheckpointer
from tenxgraph.utils.injection import fresh

def my_node(
    state: AgentState,
    config: dict,
    checkpointer: BaseCheckpointer = Inject[BaseCheckpointer],
) -> list:
    # Without fresh(), this could be a checkpointer from an earlier graph
    checkpointer = fresh(checkpointer)
    return []
```

`fresh()` returns an explicitly passed argument unchanged. An unbound abstract service (a store, a publisher) resolves to `None`; an unbound concrete class is built by injectq.

### Step 6: Read values from the container inside a node

When you need runtime access to container values, use `InjectQ.get_instance().try_get()`:

```python
from injectq import InjectQ
from tenxgraph.core.state import AgentState

def my_node(
    state: AgentState,
    config: dict,
) -> list:
    """Access the container to read optional values."""
    container = InjectQ.get_instance()

    # Returns None if not bound
    api_key = container.try_get("api_key")

    # Returns the provided default if not bound
    max_results = container.try_get("max_results", 50)

    # Use the values here
    if api_key:
        # Call external API
        pass

    return []
```

This pattern is useful when a value is optional or you want to check its presence before using it.

### Complete example

This example needs a provider extra, for example `pip install "10xgraph[openai]"`, and `OPENAI_API_KEY` set. It builds a small graph with a database service, a tool that queries it, and a node that logs the request:

```python
from injectq import Inject, InjectQ
from tenxgraph.core import Agent, StateGraph, ToolNode
from tenxgraph.core.state import AgentState, Message
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.utils.constants import END

class UserRepository:
    """Simple user data store."""
    def get_user(self, user_id: str) -> dict:
        # Hardcoded for the example; would query a real database
        return {"id": user_id, "name": "Alice", "plan": "pro"}

# Bind the repository to the global container
container = InjectQ.get_instance()
container.bind_instance(UserRepository, UserRepository())

# Tool that uses the injected repository
def get_user_info(
    user_id: str,
    repo: UserRepository = Inject[UserRepository],
) -> str:
    """Get information about a user."""
    return str(repo.get_user(user_id))

# Node that also uses the injected repository
def log_request(
    state: AgentState,
    config: dict,
    repo: UserRepository = Inject[UserRepository],
) -> list:
    """Log the incoming request with user info."""
    user_id = config.get("user_id", "unknown")
    user = repo.get_user(user_id)
    print(f"Request from: {user['name']} ({user['plan']} plan)")
    return []

# Build the graph
tool_node = ToolNode([get_user_info])
agent = Agent(model="gpt-4o", tool_node=tool_node)

graph = StateGraph()
graph.add_node("log", log_request)
graph.add_node("MAIN", agent)
graph.add_node("TOOL", tool_node)

def should_use_tools(state: AgentState) -> str:
    last = state.context[-1] if state.context else None
    if last and last.role == "assistant" and getattr(last, "tools_calls", None):
        return "TOOL"
    return END

graph.add_edge("log", "MAIN")
graph.set_entry_point("log")
graph.add_conditional_edges("MAIN", should_use_tools, {"TOOL": "TOOL", END: END})
graph.add_edge("TOOL", "MAIN")

# Compile with a checkpointer
app = graph.compile(checkpointer=InMemoryCheckpointer())

# Run the graph
result = app.invoke(
    {"messages": [Message.text_message("Get info for user ID user-42")]},
    config={"thread_id": "di-demo", "user_id": "user-42"},
)

print(result["messages"][-1].text())
```

The `log` node prints:
```
Request from: Alice (pro plan)
```

### Common patterns and errors

**Bind before `compile()`.** `compile()` builds every resolver and fails at once on a binding it cannot resolve, so a broken binding shows up at startup instead of mid-run.

### Run it in production

Take `user_id`, tenant and role from the authenticated identity the server injects, not from request state or message text. Point `injectq` in `10xgraph.json` at your container; the server refuses to start when it differs from the graph's container. See [Configure the server](/docs/serve/run#configure) and the [Security model](/docs/serve/security#security-model).

### Next steps

- [Build a graph](/docs/build/graphs#build-a-graph) to see how DI fits into the full graph lifecycle.
- [Use the @tool decorator](/docs/build/tools) to add metadata alongside injection.
- [Dependency injection](/docs/build/dependency-injection)

<a id="example"></a>
## Example: order lookup with swappable services

Tools and nodes often need things the model should never see: a database client, settings, an HTTP session. You bind your services once, and functions receive them through `Inject[...]` defaults. This example builds an order-lookup agent on `gpt-5-mini` and then shows how to swap the services for tests.

### What you will build

A small order-lookup agent. An `OrderRepository` (a fake database) and a `Settings` object live in an InjectQ container. A tool reads them through `Inject[...]` defaults, and a hand-written node does the same. A second script swaps the repository for a test double and replaces the model node, without calling an LLM.

### Key concepts

- `InjectQ()` and `bind_instance(Type, obj)`: your own container and the services in it.
- `StateGraph(container=...)` and `ReactAgent(container=...)`: make the graph use that container.
- `Inject[T]`: a parameter default that is filled from the container. Inject parameters are not part of the tool schema.
- `fresh(value)` from `tenxgraph.utils.injection`: resolve an `Inject[...]` default from the active container on every call.
- `graph.override_node(name, fn)`: replace a node before `compile()`, for tests.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph/agentflow
pip install "10xgraph[openai]" python-dotenv
export OPENAI_API_KEY=...    # only for di.py

python examples/dependency_injection/di.py
python examples/dependency_injection/nodes.py
```

`nodes.py` needs no key.

### How the code works

#### di.py

`build_container` creates the container and registers the services:

```python
def build_container(repo: OrderRepository | None = None) -> InjectQ:
    container = InjectQ()
    container.bind_instance(Settings, Settings())
    container.bind_instance(OrderRepository, repo or OrderRepository())
    return container
```

The optional `repo` argument is the hook for tests: pass a fake and it is bound instead of the real one.

The tool declares what it needs as `Inject[...]` defaults. The model supplies only `customer`:

```python
def list_orders(
    customer: str,
    repo: OrderRepository = Inject[OrderRepository],
    settings: Settings = Inject[Settings],
) -> str:
    """List the recent orders of a customer."""
    repo, settings = fresh(repo), fresh(settings)
```

Parameters with an `Inject[...]` default are filled from the container and left out of the tool schema. `fresh()` resolves them from the active container on every call. Without it, the first resolution is cached for the whole process, which breaks rebinding in tests.

The agent receives the container, and the graph activates it when it is built:

```python
return ReactAgent(
    model="gpt-5-mini",
    system_prompt=[{"role": "system", "content": "Answer questions about customer orders."}],
    tools=[list_orders],
    container=container,  # the graph activates this container when it is built
)
```

#### nodes.py

Graph nodes take injected services too. `planner` is a scripted stand-in for the model, so no API key is needed:

```python
async def planner(
    state: AgentState,
    config: dict,
    settings: Settings = Inject[Settings],
) -> Message:
```

It asks for alice's orders first, then summarises the tool result using `settings.currency`. `build_graph` wires it like the ReAct loop, with `StateGraph(container=container)`, a `MAIN` node, a `TOOL` node holding `list_orders`, and a conditional edge.

`FakeRepository` is a test double with fixed data. The `main` function runs the same graph three ways:

```python
# Production wiring.
await run(build_container(), "real")

# Test wiring: bind a different implementation, or swap a whole node with override_node.
await run(build_container(repo=FakeRepository()), "fake-repo")

graph = build_graph(build_container())
stub = Message.text_message("stub", role="assistant")
graph.override_node("MAIN", lambda state, config: stub)
```

1. With the real `OrderRepository`.
2. With `build_container(repo=FakeRepository())`, which binds a test double. The tool code is unchanged.
3. With `graph.override_node("MAIN", ...)` replacing the model node by a stub, before `compile()`.

Each graph gets its own container, so the runs do not affect each other. That is also why `fresh()` is needed in functions that use `Inject` defaults.

#### Using a different model

`di.py` uses `gpt-5-mini`. Change the string to `gemini-2.5-flash` (`pip install "10xgraph[google-genai]"`) or `claude-sonnet-5-5` (`pip install "10xgraph[anthropic]"`) and set that key. The container code does not change.

### Full code

#### di.py

```python
"""Register your own services and receive them in tools and nodes with Inject[T].

A fake repository and a settings object go into an InjectQ container. The container is passed
to ReactAgent, and a tool receives the services as Inject[...] defaults.
Run: OPENAI_API_KEY=... python examples/dependency_injection/di.py
"""

import asyncio
from dataclasses import dataclass

from dotenv import load_dotenv
from injectq import Inject, InjectQ

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.utils.injection import fresh


load_dotenv()


@dataclass
class Settings:
    currency: str = "USD"
    max_results: int = 3


class OrderRepository:
    """Stand-in for a database client."""

    def __init__(self) -> None:
        self._orders = {"alice": [("A-100", 42.0), ("A-101", 17.5)], "bob": [("B-200", 99.0)]}

    def for_customer(self, customer: str) -> list[tuple[str, float]]:
        return self._orders.get(customer.lower(), [])


def build_container(repo: OrderRepository | None = None) -> InjectQ:
    container = InjectQ()
    container.bind_instance(Settings, Settings())
    container.bind_instance(OrderRepository, repo or OrderRepository())
    return container


# Parameters with an Inject[...] default are filled from the container and left out of the tool
# schema, so the model only sees `customer`. fresh() resolves them from the active container on
# every call; without it the first resolution is cached for the whole process, which breaks
# rebinding in tests.
def list_orders(
    customer: str,
    repo: OrderRepository = Inject[OrderRepository],
    settings: Settings = Inject[Settings],
) -> str:
    """List the recent orders of a customer."""
    repo, settings = fresh(repo), fresh(settings)
    orders = repo.for_customer(customer)[: settings.max_results]
    if not orders:
        return f"No orders for {customer}."
    return "; ".join(f"{oid}: {amount:.2f} {settings.currency}" for oid, amount in orders)


def build_agent(container: InjectQ) -> ReactAgent:
    return ReactAgent(
        model="gpt-5-mini",
        system_prompt=[{"role": "system", "content": "Answer questions about customer orders."}],
        tools=[list_orders],
        container=container,  # the graph activates this container when it is built
    )


async def main() -> None:
    app = build_agent(build_container()).compile()
    result = await app.ainvoke(
        {"messages": [Message.text_message("What did alice order?")]},
        config={"thread_id": "di-demo"},
    )
    print("assistant:", result["messages"][-1].text())
    await app.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```

#### nodes.py

```python
"""Inject services into a hand-written graph node and read them from the container.

Nodes take state and config plus any Inject[...] defaults. No LLM is called, so this file runs
without an API key.
Run: python examples/dependency_injection/nodes.py
"""

import asyncio

from di import OrderRepository, Settings, build_container, list_orders
from injectq import Inject, InjectQ

from tenxgraph.core.graph import StateGraph, ToolNode
from tenxgraph.core.state import AgentState, Message
from tenxgraph.core.state.message_block import TextBlock, ToolCallBlock
from tenxgraph.utils.constants import END
from tenxgraph.utils.injection import fresh


async def planner(
    state: AgentState,
    config: dict,
    settings: Settings = Inject[Settings],
) -> Message:
    """A scripted 'model': asks for alice's orders first, then summarises the tool result."""
    settings = fresh(settings)
    if state.context[-1].role == "tool":
        return Message(
            role="assistant",
            content=[TextBlock(text=f"Done. Amounts are in {settings.currency}.")],
        )
    return Message(
        role="assistant",
        content=[ToolCallBlock(id="call-1", name="list_orders", args={"customer": "alice"})],
        tools_calls=[
            {
                "id": "call-1",
                "type": "function",
                "function": {"name": "list_orders", "arguments": '{"customer": "alice"}'},
            }
        ],
    )


def route(state: AgentState) -> str:
    last = state.context[-1]
    return "TOOL" if last.role == "assistant" and last.tools_calls else END


def build_graph(container: InjectQ) -> StateGraph:
    graph = StateGraph(container=container)
    graph.add_node("MAIN", planner)
    graph.add_node("TOOL", ToolNode([list_orders]))
    graph.add_conditional_edges("MAIN", route, {"TOOL": "TOOL", END: END})
    graph.add_edge("TOOL", "MAIN")
    graph.set_entry_point("MAIN")
    return graph


class FakeRepository(OrderRepository):
    """Test double: fixed data instead of the real repository."""

    def __init__(self) -> None:
        self._orders = {"alice": [("TEST-1", 1.0)]}


async def run(container: InjectQ, label: str) -> None:
    app = build_graph(container).compile()
    result = await app.ainvoke(
        {"messages": [Message.text_message("What did alice order?")]},
        config={"thread_id": f"di-{label}"},
    )
    tool_message = next(m for m in result["messages"] if m.role == "tool")
    print(f"{label} tool result:", tool_message.text())
    print(f"{label} assistant:", result["messages"][-1].text())
    await app.aclose()


async def main() -> None:
    # Production wiring.
    await run(build_container(), "real")

    # Test wiring: bind a different implementation, or swap a whole node with override_node.
    await run(build_container(repo=FakeRepository()), "fake-repo")

    graph = build_graph(build_container())
    stub = Message.text_message("stub", role="assistant")
    graph.override_node("MAIN", lambda state, config: stub)
    app = graph.compile()
    result = await app.ainvoke(
        {"messages": [Message.text_message("hi")]}, config={"thread_id": "t"}
    )
    print("override_node assistant:", result["messages"][-1].text())
    await app.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```


Source on GitHub: [examples/dependency_injection](https://github.com/10xGraph/10xGraph/tree/main/agentflow/examples/dependency_injection)

### Expected output

Illustrative, from `nodes.py`:

```text
real tool result: A-100: 42.00 USD; A-101: 17.50 USD
real assistant: Done. Amounts are in USD.
fake-repo tool result: TEST-1: 1.00 USD
fake-repo assistant: Done. Amounts are in USD.
override_node assistant: stub
```

### Next steps

- [Testing](/docs/testing/unit-tests#example): test helpers that avoid live LLM calls.
- [Tools](/docs/build/tools#example): tool definitions.
- [MCP](/docs/build/mcp#example): tools that live in another process.

## Extension points

Storage, auth, LLM integration, IDs, events and evaluation are each defined by an abstract base class. Subclass one and pass the instance in; graph logic does not change.

### Extension points at a glance

```mermaid
flowchart TB
  subgraph "Storage"
    BCP[BaseCheckpointer]
    BS[BaseStore]
    BE[BaseEmbedding]
    BMS[BaseMediaStore]
  end
  subgraph "Agent & LLM"
    BA[BaseAgent]
    BC[BaseConverter]
    BCM[BaseContextManager]
    BID[BaseIDGenerator]
  end
  subgraph "API / Server"
    BAUTH[BaseAuth]
    BCS[BaseCacheStore]
    TNG[ThreadNameGenerator]
  end
  subgraph "Events & QA"
    BP[BasePublisher]
    BV[BaseValidator]
    BCR[BaseCriterion]
    BR[BaseReporter]
  end
  YOUR[Your Subclass] -->|extend any| BCP & BS & BE & BMS
  YOUR -->|extend any| BA & BC & BCM & BID
  YOUR -->|extend any| BAUTH & BCS & TNG
  YOUR -->|extend any| BP & BV & BCR & BR
```

| ABC | File | What you override |
|---|---|---|
| `BaseAgent` | `tenxgraph/core/graph/base_agent.py` | `execute()`, `_call_llm()` |
| `BaseContextManager` | `tenxgraph/core/state/base_context.py` | `trim_context()` (sync or async) |
| `BaseCheckpointer` | `tenxgraph/storage/checkpointer/base_checkpointer.py` | Async state, cache, message and thread methods, and `aping()` |
| `BaseStore` | `tenxgraph/storage/store/base_store.py` | `astore()`, `asearch()`, `aget()`, `aget_all()`, `aupdate()`, `adelete()`, `aforget_memory()`, `aping()` |
| `BaseEmbedding` | `tenxgraph/storage/store/embedding/base_embedding.py` | `aembed()`, `aembed_batch()`, `dimension` |
| `BaseMediaStore` | `tenxgraph/storage/media/storage/base.py` | `store()`, `retrieve()`, `delete()`, `exists()` |
| `BasePublisher` | `tenxgraph/runtime/publisher/base_publisher.py` | `publish(EventModel)`, `close()`, `sync_close()` |
| `BaseConverter` | `tenxgraph/runtime/adapters/llm/base_converter.py` | `convert_response()`, `convert_streaming_response()` |
| `BaseValidator` | `tenxgraph/utils/callbacks.py` | `async validate(messages)` |
| `BaseIDGenerator` | `tenxgraph/utils/id_generator.py` | `id_type`, `generate()` |
| `BaseAuth` | `tenxgraph_api/src/app/core/auth/base_auth.py` | `authenticate(request, response, credential)`, optional `authorize(identity, permission, resource=None)` |
| `BaseCacheStore` | `tenxgraph_api/src/app/core/cache_store/base.py` | `aping()`, `now()`, `acquire()`, `renew()`, `release()`, `get()`, `set()`, `delete()` |
| `ThreadNameGenerator` | `tenxgraph_api/src/app/utils/thread_name_generator.py` | `generate_name(messages)` |
| `BaseCriterion` | `tenxgraph/qa/evaluation/criteria/base.py` | `async evaluate(actual, expected)` |
| `BaseReporter` | `tenxgraph/qa/evaluation/reporters/base.py` | `generate(report, output_dir=None)` |

### Common extension pattern

1. Subclass the ABC and implement its abstract methods.
2. Pass the instance when building the graph (such as `graph.compile(checkpointer=...)` or `StateGraph(publisher=...)`) or set the path in `10xgraph.json` for server-layer ABCs. A checkpointer always goes to `compile()`: the server does not apply the checkpointer key in `10xgraph.json` yet.
3. The framework picks it up. Graph logic, routing, and API endpoints are unchanged.

### Storage extension points

The checkpointer, store and media store are passed to `compile()`; an embedding model is passed to the store.

#### BaseCheckpointer: conversational state

Extend `BaseCheckpointer` to keep thread state in another database. Every async method is abstract; the sync wrappers come from the base class. A full skeleton is in the [checkpointers reference](/docs/reference/python/checkpointers).

Reference: [BaseCheckpointer](/docs/reference/python/checkpointers) · Source: [base_checkpointer.py](https://github.com/10xGraph/10xGraph/blob/main/tenxgraph/storage/checkpointer/base_checkpointer.py)

#### BaseStore: long-term vector memory

Extend `BaseStore` to keep long-term memory in another vector database.

Reference: [BaseStore](/docs/reference/python/memory-stores) · Source: [base_store.py](https://github.com/10xGraph/10xGraph/blob/main/tenxgraph/storage/store/base_store.py)

```python
from tenxgraph.storage.store.base_store import BaseStore

class PineconeStore(BaseStore):
    async def astore(self, config, content, memory_type=..., category="general", metadata=None, **kwargs) -> str: ...
    async def asearch(self, config, query, memory_type=None, category=None, limit=10, **kwargs) -> list: ...
    async def aget(self, config, memory_id, **kwargs): ...
    async def aget_all(self, config, limit=100, **kwargs) -> list: ...
    async def aupdate(self, config, memory_id, content, metadata=None, **kwargs): ...
    async def adelete(self, config, memory_id, **kwargs): ...
    async def aforget_memory(self, config, **kwargs): ...
    async def aping(self) -> None: ...   # raise if the backend is unreachable; read-only and cheap

compiled = graph.compile(store=PineconeStore())
```

`aping` is abstract: a store that does not implement it raises `TypeError` when created. Return when the backend is reachable and raise otherwise; an in-process store just returns. `10xgraph-api` calls it for `/health/ready` and at startup.

#### BaseEmbedding: custom embedding model

Implement `aembed()`, `aembed_batch()` and the `dimension` property to use another embedding model. Example: [BaseEmbedding reference](/docs/reference/python/memory-stores#baseembedding).

#### BaseMediaStore: file storage backend

Extend `BaseMediaStore` to keep uploaded images, audio and documents in your own file storage.

```python
from tenxgraph.storage.media.storage.base import BaseMediaStore

class S3MediaStore(BaseMediaStore):
    async def store(self, data: bytes, mime_type: str, metadata: dict | None = None) -> str:
        """Store bytes and return an opaque storage key."""
        ...

    async def retrieve(self, storage_key: str) -> tuple[bytes, str]:
        """Return (bytes, mime_type)."""
        ...

    async def delete(self, storage_key: str) -> bool:
        """Delete by storage key. Return True if deleted."""
        ...

    async def exists(self, storage_key: str) -> bool: ...
```

### Agent and LLM extension

#### BaseAgent: bring your own LLM

`Agent` extends `BaseAgent`. Subclass it to call a provider that 10xGraph does not support.

```python
from tenxgraph.core.graph.base_agent import BaseAgent
from tenxgraph.core.state import AgentState, Message

class MyProviderAgent(BaseAgent):
    async def execute(self, state: AgentState, config: dict, *, request_blocks=None) -> Message:
        # Convert 10xGraph messages to your provider's format
        messages = [
            {"role": m.role, "content": m.text()}
            for m in state.context
            if m.role in ("user", "assistant")
        ]
        response = await my_client.chat(
            model="my-model",
            messages=messages,
        )
        return Message.text_message(response.text, role="assistant")

    async def _call_llm(self, messages, tools=None, **kwargs):
        # Also abstract: the low-level provider call
        ...
```

#### BaseConverter: LLM response normalization

`BaseConverter` maps a raw provider response into 10xGraph's `Message` format. You implement one when integrating a provider whose output shape needs normalizing into the framework's message format.

```python
from tenxgraph.core.state import Message
from tenxgraph.runtime.adapters.llm.base_converter import BaseConverter

class MyProviderConverter(BaseConverter):
    async def convert_response(self, response) -> Message:
        return Message.text_message(response["output"], role="assistant")

    async def convert_streaming_response(self, config, node_name, response, meta=None):
        # async generator yielding EventModel or Message
        async for chunk in response:
            text = chunk.get("delta", "")
            if text:
                yield Message.text_message(text, role="assistant")
```

#### BaseContextManager: custom context trimming

Implement one method, `trim_context`, as `async def` (recommended) or `def`, when the built-in trimming does not fit. See [Use a context manager](/docs/build/context#context-manager).

```python
from tenxgraph.core.state.base_context import BaseContextManager
from tenxgraph.core.state import AgentState

class PriorityContextManager(BaseContextManager):
    async def trim_context(self, state: AgentState) -> AgentState:
        # keep system message + last N turns + any pinned messages
        ...
        return state

graph = StateGraph(state=MyState(), context_manager=PriorityContextManager())
```

### ID generation

| Class | Output |
|---|---|
| `DefaultIDGenerator` | UUID v4 string (used when none is set) |
| `UUIDGenerator` | Deprecated alias of `DefaultIDGenerator`, removed in 2.0 |
| `BigIntIDGenerator` | Big integer |
| `IntIDGenerator` | Random integer that fits a signed 32-bit column |
| `TimestampIDGenerator` | Integer of microseconds since the Unix epoch |
| `HexIDGenerator` | Hex string |
| `ShortIDGenerator` | 8-character alphanumeric string |
| `AsyncIDGenerator` | Deprecated, removed in 2.0. Subclass `BaseIDGenerator` with an `async def generate()` instead |

Extend `BaseIDGenerator` (`id_type` and `generate()`) for your own format. See [Configure the ID generator](/docs/serve/deploy#id-generators).

```python
from tenxgraph.utils.id_generator import TimestampIDGenerator

graph = StateGraph(id_generator=TimestampIDGenerator())
compiled = graph.compile()
```

### API and server extension

Server-layer ABCs are set in `10xgraph.json`.

#### BaseAuth

Extend `BaseAuth` for authentication other than JWT. `authenticate(request, response, credential)` is `async`; return a dict with at least `user_id`, or raise to reject.

Reference: [BaseAuth](/docs/reference/api-cli/configuration#auth) · Source: [base_auth.py](https://github.com/10xGraph/10xgraph-api/blob/main/tenxgraph_api/src/app/core/auth/base_auth.py)

```python
from tenxgraph_api import BaseAuth

class ApiKeyAuth(BaseAuth):
    async def authenticate(self, request, response, credential) -> dict | None:
        key = request.headers.get("X-API-Key")
        return lookup_api_key(key)   # dict with user_id; raise an exception to reject
```

#### Custom authorization rules

Override `BaseAuth.authorize` when the built-in role-based permissions do not fit your model. It takes the `Identity`, a `resource:action` permission and an optional resource id, and it takes no request, so background jobs can call it too.

```python
from tenxgraph_api import BaseAuth

class PolicyAuth(BaseAuth):
    async def authenticate(self, request, response, credential) -> dict | None:
        ...  # verify the credential, return claims with user_id

    async def authorize(self, identity, permission, resource=None) -> bool:
        return await policy_engine.allowed(identity.user_id, permission, resource)
```

For simple role-to-permission mapping, you do not need a class. Add `roles` to the `auth` object. See [Authentication and authorization](/docs/serve/security/auth).

#### BaseCacheStore

The API keeps everything it shares between workers in one `BaseCacheStore`: the per-thread run lock, run and WebSocket caps, idempotency, token revocation and rate-limit counters. `RedisCacheStore` is used when `cache_store.type` is `redis` (Valkey, Dragonfly and KeyDB work through the URL); `InMemoryCacheStore` is the default for one process. You extend `BaseCacheStore` when the shared state has to live in something that does not speak the Redis protocol.

Reference: [BaseCacheStore](/docs/reference/api-cli/configuration#cache-store) · Source: [base.py](https://github.com/10xGraph/10xgraph-api/blob/main/tenxgraph_api/src/app/core/cache_store/base.py)

The contract is strict (atomic `acquire`, TTLs never dropped early, no eviction). The full rules, a skeleton and the contract test suite are on [Bring your own backend](/docs/serve/data/your-database).

#### ThreadNameGenerator

Extend `ThreadNameGenerator` for custom thread names; without one, the server makes adjective-noun names.

```python
from datetime import date

from tenxgraph_api import ThreadNameGenerator

class DatePrefixNameGenerator(ThreadNameGenerator):
    async def generate_name(self, messages: list[str]) -> str:
        return f"{date.today()}: {messages[0][:30]}"
```

Wire any of these in `10xgraph.json`. Auth (with its authorization rules), thread naming and the cache store each have a dedicated top-level key:

```json
{
  "auth": { "method": "custom", "path": "auth.my_auth:ApiKeyAuth" },
  "thread_name_generator": "services.naming:DatePrefixNameGenerator",
  "cache_store": { "type": "custom", "path": "services.cache:store" }
}
```

The string format for class references is `module.path:ClassName` (dot-separated module path, colon, then the class or instance name). `cache_store.path` accepts an instance or a zero-argument factory (a class or function) that returns one.

### Event stream extension

Extend `BasePublisher` to send events to your own endpoint. Multiple publishers can run together: pass a list to `StateGraph(publisher=[...])` or wrap them in `CompositePublisher`. A custom publisher is an event publisher (`kind = "events"`) by default. Set `kind = "observability"` for a custom tracing backend. See [Publishers, AI tracing and metrics](/docs/serve/observability/events#publishers-ai-tracing-and-metrics).

A full `WebhookPublisher` example is in the [publishers reference](/docs/reference/python/publishers).

Compose multiple publishers:

```python
from tenxgraph import StateGraph
from tenxgraph.runtime.publisher import CompositePublisher, ConsolePublisher

graph = StateGraph(
    publisher=CompositePublisher([ConsolePublisher(), WebhookPublisher("https://...")])
)
compiled = graph.compile()
```

### Validation and evaluation extension

#### BaseValidator: input screening

Extend `BaseValidator` to check input before it reaches the graph, and register it with `CallbackManager.register_input_validator`. Examples: [Security and validators](/docs/serve/security/protect-the-server).

#### BaseCriterion: custom evaluation criterion

Extend `BaseCriterion` (`async evaluate(actual, expected)`) to score runs your own way. Example: [Evaluation criteria](/docs/reference/python/evaluation#criteria).

#### BaseReporter: custom evaluation report

Extend `BaseReporter` to write evaluation reports in your own format or send them elsewhere.

```python
from tenxgraph.qa.evaluation.reporters.base import BaseReporter

class SlackReporter(BaseReporter):
    def generate(self, report, output_dir: str | None = None) -> str | None:
        summary = f"Pass rate: {report.summary.pass_rate:.2f}"
        post_to_slack("#evals", summary)  # your own helper
        return summary
```

### What's next

| Page | What it covers |
|---|---|
| [Callbacks and Command](/docs/build/routing-and-callbacks) | BaseValidator, CallbackManager, GraphLifecycleHook in practice |
| [Serving Agents](/docs/serve#how-serving-works) | BaseAuth, BasePublisher wired to a running server |
| [Long-term memory](/docs/build/memory) | BaseStore and BaseEmbedding in the memory layer |
| [Testing and evaluation](/docs/testing) | BaseCriterion, BaseReporter in the evaluation pipeline |

## Related concepts

- [Use dependency injection](#how-to): step-by-step registration, testing with isolated containers, full example.
- [Agents and tools](/docs/build/agents#agents-and-tools): DI works in both agent nodes and tool functions.
- [StateGraph and nodes](/docs/build/graphs): How to pass the container to the graph.
- [Building a graph](/docs/build/graphs#build-a-graph): Where DI fits into the full workflow.
