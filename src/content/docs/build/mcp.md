---
title: Use MCP tools in agents
seoTitle: "MCP tools for Python AI agents"
description: "Connect 10xGraph agents to MCP servers with fastmcp.Client, mix MCP and local tools, pass auth, with runnable local, GitHub and Xquik examples."
section: "Build"
group: "Core"
order: 40
label: MCP tools
updated: "2026-12-23"
faq:
  - q: "Do MCP tools run in parallel like local tools?"
    a: "Yes. The LLM can request multiple MCP tools in one turn, and ToolNode executes them concurrently."
  - q: "How do I give a 10xGraph agent tools from an MCP server?"
    a: "Build a fastmcp Client from an mcpServers config and pass it as ReactAgent(client=...). The agent discovers the server's tools at run time, so you do not write tool functions."
  - q: "What happens to tool names when I connect more than one MCP server?"
    a: "fastmcp prefixes each tool with its server key, for example us_get_weather and eu_get_weather. A config with a single server keeps the original tool name."
  - q: "How do I authenticate to a remote MCP server?"
    a: "Add a headers entry to that server in the mcpServers config, such as an Authorization bearer token read from an environment variable."
  - q: "How does the MCP server know which user made the call?"
    a: "Set pass_user_info_to_mcp=True on ReactAgent or ToolNode. The ToolNode adds config[\"user\"], or a user_id dict when only user_id is set, as request metadata (`meta`) on each MCP tool call, not as a tool argument. The metadata is unsigned, so use it only for a trusted internal server. For a server that enforces per-user or per-tenant access, pass mcp_auth= with a short-lived signed token the server verifies."
  - q: "Where does the GitHub token go?"
    a: "In the headers of the server entry in the mcpServers config, as an Authorization bearer token read from GITHUB_TOKEN. It is never part of the prompt."
  - q: "Do I write the GitHub tools myself?"
    a: "No. ReactAgent(client=...) discovers the tools the GitHub MCP server exposes, such as list_commits, at run time."
  - q: "How does the example authenticate?"
    a: "It sends the XQUIK_API_KEY environment variable in the x-api-key header. Xquik also supports OAuth 2.1 for MCP clients that handle it."
  - q: "Can I use the tools in an agent?"
    a: "Yes. Pass the same client to ReactAgent(client=...), as agent.py does with claude-sonnet-5-5."
  - q: "How do I test an agent that uses MCP tools without running the MCP server?"
    a: "Pass a MockMCPClient from tenxgraph.qa.testing where you would pass the fastmcp Client. Pair it with TestAgent so the test makes no model call either."
---

10xGraph agents can call MCP tools from [Model Context Protocol (MCP)](https://modelcontextprotocol.io) servers alongside local Python functions. This page shows how to create an MCP client, wire it into a `ToolNode` or `ReactAgent`, identify and authenticate the caller, and test without a server. It ends with three runnable examples: local and remote servers, GitHub's MCP server, and Xquik's MCP server.

## Prerequisites

Install the MCP extra to add fastmcp and mcp libraries:

```bash
pip install "10xgraph[mcp,openai]"
```

The samples use `gpt-4o` and need `OPENAI_API_KEY`.

## Step 1: Create an MCP client

The `fastmcp.Client` class connects to MCP servers and fetches their available tools. It supports three transport modes: a config dict (for multiple servers or HTTP), a local subprocess (stdio), or a remote URL. Choose the one that matches your server.

### Using a config dict for multiple servers or HTTP

If your MCP server is accessed over HTTP or you need to configure multiple servers at once, use a dict with the server config:

```python
from fastmcp import Client

config = {
    "mcpServers": {
        "github": {
            "url": "https://api.githubcopilot.com/mcp/",
            "headers": {"Authorization": "Bearer YOUR_GITHUB_TOKEN"},
            "transport": "streamable-http",
        },
        "filesystem": {
            "command": "python",
            "args": ["mcp_filesystem_server.py"],
        },
    }
}

client = Client(config)
```

### Using a stdio subprocess server

To run an MCP server as a subprocess on your machine, pass the path of the server script and fastmcp starts it over stdio:

```python
from fastmcp import Client

# Starts the server and communicates over stdio
client = Client("my_mcp_server.py")
```

### Using a remote HTTP server

For an MCP server listening on HTTP, pass the URL directly:

```python
from fastmcp import Client

client = Client("https://my-mcp-server.example.com/mcp")
```

## Step 2: Wire the MCP client into ToolNode

Create a `ToolNode` and pass the MCP client. The `ToolNode` lists the server's tools on the first model call and caches the list (see [Tune how a ToolNode uses an MCP server](#tune-how-a-toolnode-uses-an-mcp-server)). If the server cannot be reached, it offers no MCP tools for that call and lists again on the next one.

```python
from tenxgraph.core.graph import ToolNode

tool_node = ToolNode(
    tools=[],       # no local tools, or add them here
    client=client,
)
```

## Step 3: Build and wire the graph

The graph structure is identical to one using local tools. Create an `Agent` that uses the `ToolNode`, add it to the graph alongside a routing function, and compile:

```python
from tenxgraph.core.graph import StateGraph, Agent, ToolNode
from tenxgraph.core.state import AgentState, Message
from tenxgraph.utils import END

tool_node = ToolNode(tools=[], client=client)

agent = Agent(
    model="gpt-4o",
    system_prompt=[{"role": "system", "content": "You are a helpful assistant."}],
    tool_node=tool_node,
)

def should_use_tools(state: AgentState) -> str:
    """Route to tools if the agent requested them."""
    last = state.context[-1] if state.context else None
    if last and last.role == "assistant" and getattr(last, "tools_calls", None):
        return "tools"
    return END

graph = StateGraph()
graph.add_node("agent", agent)
graph.add_node("tools", tool_node)
graph.add_conditional_edges("agent", should_use_tools, {"tools": "tools", END: END})
graph.add_edge("tools", "agent")
graph.set_entry_point("agent")

app = graph.compile()
```

## Step 4: Invoke the agent

Call the compiled graph with a message. The agent will see the MCP tools available and call them when appropriate:

```python
result = app.invoke(
    {"messages": [Message.text_message("List the latest commits in owner/repo-name.")]},
    config={"thread_id": "mcp-demo-1"},
)
print(result["messages"][-1].text())
```

Verify that the agent used the MCP tools by checking the message history for `ToolCallBlock` and `ToolResultBlock` entries.

## Mixing local and remote tools

You can register both local Python functions and MCP tools in the same `ToolNode`. The runtime automatically routes each tool call to the correct backend (local or remote):

```python
# Local functions
def multiply(a: float, b: float) -> float:
    """Multiply two numbers."""
    return a * b


def my_custom_tool(query: str) -> str:
    return f"Custom result: {query}"

# Both local and MCP tools available
tool_node = ToolNode(
    tools=[multiply, my_custom_tool],
    client=client,
)
```

When the model calls a tool, `ToolNode` runs it on the MCP server if the server listed that name, otherwise it runs the local function. An MCP tool with the same name as a local or remote tool raises `ValueError`; rename one or set `mcp_prefix`.

## Tell the MCP server who is calling

Many MCP servers need to know who is calling them (for access control, logging, or per-user state). There are two ways, and they differ in what the server can trust:

| | `pass_user_info_to_mcp=True` | `mcp_auth=` |
|---|---|---|
| What is sent | The caller as unsigned request metadata (`meta["user"]`) | HTTP headers from your function, such as a short-lived signed token |
| Can the server verify it | No | Yes, if the token is signed and the server checks it |
| Use it for | A trusted internal server inside a network boundary you control, or identity that is informational only | A server that enforces per-user or per-tenant access |

In both cases, never add `user`, `user_id`, `org_id` or tenant arguments to MCP tools: arguments are chosen by the model and can be forged.

## Send user context as metadata

Set `pass_user_info_to_mcp=True` on `ToolNode` to send the caller in `config["user"]` to the MCP server. It is sent as request metadata (`meta`) on the MCP call, not as a tool argument, and the server reads it from `ctx.request_context.meta`. Behind the 10xGraph API, `config["user"]` is the verified `Identity`, and the server receives its JSON form: `user_id`, `kind`, `tenant` (for example `{"org_id": "acme"}`), `roles`, `permissions`, `reach` and the token `claims`. A dict you pass yourself is sent as is. If `config` has no `user` but has a `user_id`, the server receives `{"user_id": ...}` instead. If the client's `call_tool` has no `meta` parameter, a warning is logged and the user info is not sent.

```python
tool_node = ToolNode(
    tools=[],
    client=client,
    pass_user_info_to_mcp=True,
)
```

The MCP server reads it from the request metadata, not from a tool argument. Declare a `ctx: Context` parameter on the server tool. FastMCP injects it and it is not part of the schema the model sees. The user dict is under the key `user` in `ctx.request_context.meta`. On fastmcp 4.x `meta` is a dict; on 3.x it is a model, so dump it first:

```python
# Code on the MCP server (fastmcp)
from fastmcp import Context, FastMCP

mcp = FastMCP("secure")

@mcp.tool()
def secure_action(query: str, ctx: Context) -> str:
    meta = ctx.request_context.meta
    if meta is not None and not isinstance(meta, dict):
        meta = meta.model_dump()  # fastmcp 3.x
    user = (meta or {}).get("user") or {}
    if "admin" not in user.get("roles", []):
        raise PermissionError(f"User {user.get('user_id')} does not have permission")
    return f"Action completed by {user.get('user_id')}"
```

Pass the user dict in the invoke config. When requests go through the 10xGraph API server with authentication, the server sets `config["user"]` for you. When you call the graph directly, pass it yourself:

```python
result = app.invoke(
    {"messages": [Message.text_message("Do something.")]},
    config={
        "thread_id": "mcp-auth-1",
        "user": {"user_id": "user-123", "roles": ["admin"]},
    },
)
```

## Authenticate each call with `mcp_auth`

`mcp_auth` is an async function that receives an `MCPAuthContext` (`identity`, `credential`, `tool_name`, `server`, `thread_id`, `run_id`) and returns the HTTP headers for that one MCP request. It runs before every tool listing and tool call. For the tool list, `tool_name` is `None` and `identity` is whichever run asked first, or `None` when nothing supplied a user (for example `refresh_mcp_tools()` called on its own). The list is shared by all users, so for a listing without a user return a token for the agent alone, one the server lets list tools but not call them. It needs fastmcp 4.1.7 or later and an HTTP transport (streamable HTTP or SSE). This example signs a 60 second token that names the user and the agent as the actor; the server checks the signature, `aud` and `exp`, and takes the user from the token:

```python
import os
import time

import jwt  # pip install pyjwt[crypto]

from tenxgraph.core.graph.tool_node import MCPAuthContext

async def mcp_auth(ctx: MCPAuthContext) -> dict[str, str]:
    now = int(time.time())
    claims = {"iss": "support-agent", "aud": "my-mcp-server", "iat": now, "exp": now + 60}
    if ctx.identity is not None:
        # A tool call on behalf of the signed-in user.
        claims |= {
            "sub": ctx.identity.user_id,
            "org_id": (ctx.identity.tenant or {}).get("org_id"),
            "act": {"sub": "support-agent"},
        }
    else:
        # Fetching the tool list: the agent alone, which may list tools but not call them.
        claims |= {"sub": "support-agent", "roles": ["service"]}
    token = jwt.encode(claims, os.environ["MCP_SIGNING_KEY"], algorithm="HS256")
    return {"Authorization": f"Bearer {token}"}

tool_node = ToolNode(tools=[], client=client, mcp_auth=mcp_auth)
```

`ReactAgent`, `PlanActReflectAgent`, `StructuredOutputAgent` and `AudioAgent` take `mcp_auth=` too. The tool list is cached per node and shared by all users, so the server must not return a different tool list per user. Token exchange, `forward_credential` and a longer `RS256` example are in [Calling services as the user](/docs/serve/security/auth#call-services-as-the-user).

## Tune how a `ToolNode` uses an MCP server

These `ToolNode` options bound what an MCP server can put in front of the model. All are optional.

```python
tool_node = ToolNode(
    tools=[],
    client=client,
    mcp_prefix="github_",             # the model sees github_create_issue, the server gets create_issue
    mcp_max_result_chars=20_000,      # cut one tool result at 20,000 characters
    mcp_max_description_chars=500,    # cut each tool description at 500 characters
    mcp_cache_tools=True,             # default: list the server's tools once
    mcp_connect_timeout=30.0,         # default: seconds to wait for the connection to open
)
```

- **Prefix.** `mcp_prefix` lets two `ToolNode`s expose servers that have a tool with the same name. `mcp_include` and `mcp_exclude` still use the server's own names.
- **Size caps.** A result over `mcp_max_result_chars` is cut and a marker with the number of dropped characters is appended. A description over `mcp_max_description_chars` is cut and ends in `...`. Descriptions go to the model on every call, so a long one costs tokens each turn. Neither cap has a default.
- **Tool list caching.** The tool list is fetched once per `ToolNode` and reused. Tools you add to the server later are not seen until you call `await tool_node.refresh_mcp_tools()`, or you build the node with `mcp_cache_tools=False` to list the server on every model call. A listing that fails is not cached.
- **Connect timeout.** `mcp_connect_timeout` bounds only the connect, never a tool call. Set `None` to wait without a limit.

To check what an MCP tool returns before the model reads it, register an `after_invoke` callback for `InvocationType.MCP`. See [Validate tool, MCP and RAG output](/docs/serve/security/protect-the-server#prompt-injection). The `END` event of a tool call, which publishers and the run trace see, carries the value `after_invoke` returned, not the raw MCP result.

## Filtering MCP tools by tag

MCP servers can tag their tools with metadata. If the server supports it, you can filter which tools are offered to the Agent using `tools_tags` on the `Agent`. MCP tools are matched against the server's fastmcp tags:

```python
agent = Agent(
    model="gpt-4o",
    tool_node=tool_node,
    tools_tags={"read"},   # only expose tools tagged "read"
)
```

The Agent will only see MCP tools that share at least one of the specified tags. Local tools registered with `@tool(tags=[...])` are filtered the same way; untagged local tools are always offered.

## Testing MCP tools without a server

Pass a `MockMCPClient` from `tenxgraph.qa.testing` where you would pass the `fastmcp.Client`:

```python
from tenxgraph.qa.testing import MockMCPClient

mock_client = MockMCPClient()
mock_client.add_tool(
    name="search",
    description="Search for information",
    parameters={"query": {"type": "string"}},
    handler=lambda query: f"Results for: {query}",
)
tool_node = ToolNode(tools=[], client=mock_client)

# build and run the graph as in Step 3, then:
mock_client.assert_called("search")
```

Pair it with `TestAgent` so the test makes no model call. The call-tracking methods are in [MockMCPClient](/docs/testing/unit-tests#mockmcpclient).

## Using ReactAgent with MCP

`ReactAgent` is a prebuilt agent that includes tool calling built-in. Pass the MCP client directly:

```python
from tenxgraph.prebuilt.agent import ReactAgent

agent = ReactAgent(
    model="gpt-4o",
    tools=[],
    client=client,
    pass_user_info_to_mcp=True,  # trusted internal server; use mcp_auth=... for per-user access control
)
app = agent.compile()
```

<a id="example"></a>

## Example: local and remote MCP servers

MCP (Model Context Protocol) servers expose tools over a network, so an agent can use them without you writing Python tool functions. This example runs a small FastMCP weather server on your machine and points a 10xGraph `ReactAgent` at two copies of it. The agent uses Google `gemini-2.5-flash`. Two more pages cover hosted servers that need a token: [GitHub MCP](#github-mcp-server) and [Xquik MCP](#xquik-mcp-server).

### What you will build

A ReactAgent whose tools come from MCP servers instead of Python functions. `local/` runs a FastMCP weather server and shows an agent that uses two of them at once. The GitHub and Xquik examples connect to hosted servers that need a token.

All of them share one pattern: describe the servers in an `mcpServers` dict, wrap it in a fastmcp `Client`, and pass the client to `ReactAgent`.

### Key concepts

- `fastmcp.Client(config)`: the MCP client. The config lists servers by name with `url`, `transport` and optional `headers`.
- `ReactAgent(client=...)`: builds a `ToolNode` around the client and wires the model and tool loop.
- `ToolNode.all_tools()`: lists the tool schemas the client discovered.
- `pass_user_info_to_mcp`: forwards the caller identity to the server as unsigned request metadata (`meta`). The server cannot verify it, so it suits a trusted internal server such as this local demo.
- `mcp_auth`: an async function that returns per-call headers, such as a short-lived signed token, for a server that enforces per-user or per-tenant access. See [Use MCP tools](/docs/build/mcp#authenticate-each-call-with-mcp_auth).
- Tool name prefixes: with several servers, each tool is named `<server>_<tool>`.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph/agentflow
pip install "10xgraph[mcp,google-genai]" python-dotenv
export GEMINI_API_KEY=...
```

Start the weather server in one terminal, then the check script in another:

```bash
python examples/mcp/local/server.py
python examples/mcp/local/raw_client.py   # check the server, no LLM
```

For the two-server agent:

```bash
python examples/mcp/local/server.py --name us --port 8000
python examples/mcp/local/server.py --name eu --port 8001
python examples/mcp/local/agent.py
```

### How the code works

#### `local/server.py`

The server builds a FastMCP instance and registers tools with a decorator.

```python
    @mcp.tool(
        description="Get the current weather for a location",
        tags={"weather", "information"},
    )
    def get_weather(location: str, ctx: Context) -> dict:
        # ToolNode sends the caller as request metadata under the key "user".
        meta = ctx.request_context.meta
        user = (meta.model_extra or {}).get("user") if meta else None
        print(f"[{name}] weather for {location}, caller: {user}")
        return {"location": location, "temperature": "22C", "description": f"Sunny ({name})"}
```

The `ctx: Context` parameter is injected by FastMCP and is not part of the schema the model sees. With `pass_user_info_to_mcp=True`, the `ToolNode` sends the user dict as request metadata (`meta`) under the key `user`. The tool reads it from `ctx.request_context.meta`, an object that keeps extra fields in `model_extra`. The model never sees or sets it. The metadata is unsigned, which is fine for this local demo; a server that enforces per-user access should verify a token from `mcp_auth` instead.

```python
    build_server(args.name).run(transport="streamable-http", host="127.0.0.1", port=args.port)
```

`--name` and `--port` let you start several copies. Each one has its own port, which the agent needs.

#### `local/raw_client.py`

This script talks to the server with no LLM. Run it first when a server misbehaves.

```python
    async with Client(config) as client:
        for tool in await client.list_tools():
            tags = (tool.meta or {}).get("_fastmcp", {}).get("tags", [])
            print(f"tool: {tool.name} tags={tags}")
            print("  schema:", tool.inputSchema)

        result = await client.call_tool("get_weather", {"location": "New York"})
        print("data:", result.data)
```

`list_tools()` shows what the model would see. `call_tool()` runs one tool directly. The config also carries an example `Authorization` header, which remote servers usually want.

#### `local/agent.py`

The agent config lists two servers under different keys and URLs.

```python
mcp_config = {
    "mcpServers": {
        "us": {"url": "http://127.0.0.1:8000/mcp", "transport": "streamable-http"},
        "eu": {"url": "http://127.0.0.1:8001/mcp", "transport": "streamable-http"},
    }
}
```

With more than one server, fastmcp prefixes every tool with its key. The model sees `us_get_weather` and `eu_get_weather`. Each server needs its own URL, or you only duplicate tools.

```python
agent = ReactAgent(
    model="gemini-2.5-flash",
    system_prompt=[
        {"role": "system", "content": "Answer weather questions with the available tools."}
    ],
    client=Client(mcp_config),
    # Sends config["user"] (or {"user_id": ...}) with every MCP call as unsigned request metadata (meta["user"]).
    # Fine for this local server; use mcp_auth=... when the server enforces per-user access.
    pass_user_info_to_mcp=True,
)
```

`client=Client(mcp_config)` replaces the `tools=[...]` list. `ReactAgent` wraps the client in a `ToolNode` and discovers the tools when it first runs.

```python
    result = await app.ainvoke(
        {"messages": [Message.text_message("Compare the weather in New York and Berlin.")]},
        config={"thread_id": "mcp-local", "user_id": "alice", "recursion_limit": 10},
    )
```

The `user_id` in the run config is what reaches the server in the request metadata (`meta["user"]`). `recursion_limit` caps the tool loop at 10 steps.

#### Remote servers with authentication

For a hosted server, put the credential in `headers`. The [GitHub](#github-mcp-server) and [Xquik](#xquik-mcp-server) pages show two real cases.

### Full code

#### local/server.py

```python
"""A small FastMCP weather server over streamable HTTP.

Run it in its own terminal first:
    python examples/mcp/local/server.py                      # port 8000
    python examples/mcp/local/server.py --port 8001 --name eu  # a second server
"""

import argparse

from fastmcp import Context, FastMCP


def build_server(name: str) -> FastMCP:
    mcp = FastMCP(f"{name} weather server")

    # With pass_user_info_to_mcp=True (see agent.py) the ToolNode sends the caller as request
    # metadata. A `Context` parameter is injected by FastMCP and never shows in the tool
    # schema the LLM sees, so the model cannot invent or change the caller.
    @mcp.tool(
        description="Get the current weather for a location",
        tags={"weather", "information"},
    )
    def get_weather(location: str, ctx: Context) -> dict:
        # ToolNode sends the caller as request metadata under the key "user".
        meta = ctx.request_context.meta
        user = (meta.model_extra or {}).get("user") if meta else None
        print(f"[{name}] weather for {location}, caller: {user}")
        return {"location": location, "temperature": "22C", "description": f"Sunny ({name})"}

    @mcp.tool(description="Get a 3-day forecast for a location")
    def get_forecast(location: str) -> list[dict]:
        return [{"day": d, "temperature": f"{20 + d}C", "description": "Clear"} for d in range(3)]

    return mcp


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--name", default="us")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    build_server(args.name).run(transport="streamable-http", host="127.0.0.1", port=args.port)
```

#### local/raw_client.py

```python
"""Talk to an MCP server directly: list its tools and call one, with no LLM involved.

Useful to check a server before giving it to an agent.
Start `python examples/mcp/local/server.py` first, then run this file.
"""

import asyncio

from dotenv import load_dotenv
from fastmcp import Client


load_dotenv()

config = {
    "mcpServers": {
        "weather": {
            "url": "http://127.0.0.1:8000/mcp",
            "transport": "streamable-http",
            # Remote servers usually want a header like this one.
            "headers": {"Authorization": "Bearer TEST_WEATHER_API_KEY"},
        },
    },
}


async def main() -> None:
    async with Client(config) as client:
        for tool in await client.list_tools():
            tags = (tool.meta or {}).get("_fastmcp", {}).get("tags", [])
            print(f"tool: {tool.name} tags={tags}")
            print("  schema:", tool.inputSchema)

        result = await client.call_tool("get_weather", {"location": "New York"})
        print("data:", result.data)


if __name__ == "__main__":
    asyncio.run(main())
```

#### local/agent.py

```python
"""A ReactAgent that uses tools from two local MCP servers.

Start two servers first (separate terminals):
    python examples/mcp/local/server.py --name us --port 8000
    python examples/mcp/local/server.py --name eu --port 8001
Then: GEMINI_API_KEY=... python examples/mcp/local/agent.py
"""

import asyncio

from dotenv import load_dotenv
from fastmcp import Client

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent


load_dotenv()

# Each server needs its own URL. With more than one server, fastmcp prefixes every tool
# with the server key, so the agent sees `us_get_weather` and `eu_get_weather`
# (a single-server config keeps the plain name).
mcp_config = {
    "mcpServers": {
        "us": {"url": "http://127.0.0.1:8000/mcp", "transport": "streamable-http"},
        "eu": {"url": "http://127.0.0.1:8001/mcp", "transport": "streamable-http"},
    }
}

agent = ReactAgent(
    model="gemini-2.5-flash",
    system_prompt=[
        {"role": "system", "content": "Answer weather questions with the available tools."}
    ],
    client=Client(mcp_config),
    # Sends config["user"] (or {"user_id": ...}) with every MCP call as unsigned request metadata (meta["user"]).
    # Fine for this local server; use mcp_auth=... when the server enforces per-user access.
    pass_user_info_to_mcp=True,
)


async def main() -> None:
    app = agent.compile()
    result = await app.ainvoke(
        {"messages": [Message.text_message("Compare the weather in New York and Berlin.")]},
        config={"thread_id": "mcp-local", "user_id": "alice", "recursion_limit": 10},
    )
    print("assistant:", result["messages"][-1].text())
    await app.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```


Source on GitHub: [examples/mcp](https://github.com/10xGraph/10xGraph/tree/main/agentflow/examples/mcp)

### Expected output

Illustrative, from `agent.py`:

```text
[us] weather for New York, caller: {'user_id': 'alice'}
[eu] weather for Berlin, caller: {'user_id': 'alice'}
assistant: New York is 22C and sunny. Berlin is 22C and sunny.
```

### Using a different model

The model is a string in the code. Change `gemini-2.5-flash` to `gpt-5-mini` (`pip install "10xgraph[mcp,openai]"`) or `claude-sonnet-5-5` (`pip install "10xgraph[mcp,anthropic]"`) and set the matching API key. The MCP setup does not change.

### Next steps

- [GitHub MCP](#github-mcp-server): a hosted server with a bearer token.
- [Xquik MCP](#xquik-mcp-server): a hosted server with an API key header.
- [Tools](/docs/build/tools#example) for tools written as Python functions.
- [Providers](/docs/build/models#example) for the model options.
- [Dependency injection](/docs/build/dependency-injection#example) for passing your own services to tools.

<a id="github-mcp-server"></a>

## Example: GitHub remote server

GitHub hosts an MCP server, so an agent can read repositories without custom API code. These two community-contributed scripts point a 10xGraph `ReactAgent` at that server and ask it questions about a repository. The agent uses OpenAI `gpt-5-mini`. For the basics of MCP clients, see the [MCP overview](#example).

### What you will build

Two small scripts that point a ReactAgent at GitHub's hosted MCP server. `git_mcp.py` asks for the commits of a repository and `mcp_file_download.py` reads its `README.md`.

### Key concepts

- `fastmcp.Client` with a remote `streamable-http` server and an `Authorization` header.
- `ReactAgent(client=...)` to expose the server's tools to the model.
- `InMemoryCheckpointer` to keep the thread state between steps.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph/agentflow
pip install "10xgraph[mcp,openai]" python-dotenv
export OPENAI_API_KEY=...
export GITHUB_TOKEN=...   # a personal access token
python examples/mcp/github/git_mcp.py
python examples/mcp/github/mcp_file_download.py
```

### How the code works

#### `git_mcp.py`

```python
mcp_config = {
    "mcpServers": {
        "github": {
            "url": "https://api.githubcopilot.com/mcp/",
            "headers": {"Authorization": f"Bearer {os.environ['GITHUB_TOKEN']}"},
            "transport": "streamable-http",
        },
    }
}
```

The token goes in an `Authorization` header, so it never appears in the prompt or the message history.

```python
agent = ReactAgent(
    model="gpt-5-mini",
    system_prompt=[
        {
            "role": "system",
            "content": "You are a helpful assistant. Use the GitHub tools to answer questions.",
        }
    ],
    client=Client(mcp_config),  # tools are discovered from the server at run time
    trim_context=True,
)
```

No tool is written by hand. `trim_context=True` keeps long tool results, like a full commit list, from filling the context window.

```python
    app = agent.compile(checkpointer=InMemoryCheckpointer())
    question = (
        "Call the list_commits tool for the repo 'portfolio' owned by 'suchith83' "
        "and give me all commits in that repo."
    )
    result = await app.ainvoke(
        {"messages": [Message.text_message(question)]},
        config={"thread_id": "github-commits", "recursion_limit": 10},
    )
    for message in result["messages"]:
        print(f"[{message.role}]", message.text()[:500])
```

The model decides to call `list_commits`, `ReactAgent` runs it through the MCP client, and the loop ends when the model answers in text. The script prints every message, cut to 500 characters, so you can see the tool result.

#### `mcp_file_download.py`

It builds the same agent. Only the question and thread id change.

```python
    question = "Get the README.md file from the repo 'portfolio' owned by 'suchith83'."
    result = await app.ainvoke(
        {"messages": [Message.text_message(question)]},
        config={"thread_id": "github-readme", "recursion_limit": 10},
    )
    print("assistant:", result["messages"][-1].text())
```

The agent picks the right GitHub tool on its own. It prints only the final answer.

### Full code

#### git_mcp.py

```python
"""List commits from a GitHub repository through GitHub's remote MCP server.

A ReactAgent gets its tools from the MCP server, so no tool is written by hand.
Contributed example, modernised to use ReactAgent(client=...).

Run: GITHUB_TOKEN=... OPENAI_API_KEY=... python examples/mcp/github/git_mcp.py
"""

import asyncio
import os

from dotenv import load_dotenv
from fastmcp import Client

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer


load_dotenv()

# GitHub hosts an MCP server over streamable HTTP. The token goes in an
# Authorization header, so it never appears in the prompt.
mcp_config = {
    "mcpServers": {
        "github": {
            "url": "https://api.githubcopilot.com/mcp/",
            "headers": {"Authorization": f"Bearer {os.environ['GITHUB_TOKEN']}"},
            "transport": "streamable-http",
        },
    }
}

agent = ReactAgent(
    model="gpt-5-mini",
    system_prompt=[
        {
            "role": "system",
            "content": "You are a helpful assistant. Use the GitHub tools to answer questions.",
        }
    ],
    client=Client(mcp_config),  # tools are discovered from the server at run time
    trim_context=True,
)


async def main() -> None:
    app = agent.compile(checkpointer=InMemoryCheckpointer())
    question = (
        "Call the list_commits tool for the repo 'portfolio' owned by 'suchith83' "
        "and give me all commits in that repo."
    )
    result = await app.ainvoke(
        {"messages": [Message.text_message(question)]},
        config={"thread_id": "github-commits", "recursion_limit": 10},
    )
    for message in result["messages"]:
        print(f"[{message.role}]", message.text()[:500])
    await app.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```

#### mcp_file_download.py

```python
"""Fetch a file (a repository README) through GitHub's remote MCP server.

Same setup as git_mcp.py with a different question: the agent picks the right
MCP tool on its own.

Run: GITHUB_TOKEN=... OPENAI_API_KEY=... python examples/mcp/github/mcp_file_download.py
"""

import asyncio
import os

from dotenv import load_dotenv
from fastmcp import Client

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer


load_dotenv()

mcp_config = {
    "mcpServers": {
        "github": {
            "url": "https://api.githubcopilot.com/mcp/",
            "headers": {"Authorization": f"Bearer {os.environ['GITHUB_TOKEN']}"},
            "transport": "streamable-http",
        },
    }
}

agent = ReactAgent(
    model="gpt-5-mini",
    system_prompt=[
        {
            "role": "system",
            "content": "You are a helpful assistant. Use the GitHub tools to answer questions.",
        }
    ],
    client=Client(mcp_config),
    trim_context=True,
)


async def main() -> None:
    app = agent.compile(checkpointer=InMemoryCheckpointer())
    question = "Get the README.md file from the repo 'portfolio' owned by 'suchith83'."
    result = await app.ainvoke(
        {"messages": [Message.text_message(question)]},
        config={"thread_id": "github-readme", "recursion_limit": 10},
    )
    print("assistant:", result["messages"][-1].text())
    await app.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```


Source on GitHub: [examples/mcp/github](https://github.com/10xGraph/10xGraph/tree/main/agentflow/examples/mcp/github)

### Expected output

Illustrative:

```text
[user] Call the list_commits tool for the repo 'portfolio' ...
[assistant]
[tool] [{"sha": "3f2a...", "commit": {"message": "Add contact form"}}, ...]
[assistant] The repo has 12 commits. The latest is "Add contact form".
```

### Using a different model

Change `gpt-5-mini` to `gemini-2.5-flash` (`pip install "10xgraph[mcp,google-genai]"`) or `claude-sonnet-5-5` (`pip install "10xgraph[mcp,anthropic]"`) and set that provider's key.

### Next steps

- [MCP overview](#example)
- [Xquik MCP](#xquik-mcp-server) for an API key header instead of a bearer token.
- [Providers](/docs/build/models#example) for other models.

<a id="xquik-mcp-server"></a>

## Example: Xquik remote server

This example connects 10xGraph's `ToolNode` to the remote Xquik MCP server and loads its tool schemas without changing any framework defaults. A second script gives the same tools to a `ReactAgent` running on Anthropic `claude-sonnet-5-5`. See the [MCP overview](#example) for the general pattern.

### What you will build

`client.py` builds a client for the Xquik server, wraps it in a `ToolNode`, and prints the tool names. `agent.py` reuses that client and asks an agent which Xquik tools it can use.

### Key concepts

- `fastmcp.Client` with a `streamable-http` server and an `x-api-key` header.
- `ToolNode([], client=...)`: a tool node with no local functions, only the remote tools.
- `ToolNode.all_tools()`: returns the discovered tool schemas.
- `ReactAgent(client=...)`: the same client used by an agent.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph/agentflow
pip install "10xgraph[mcp]"
export XQUIK_API_KEY="your-api-key"
python examples/mcp/xquik/client.py
```

For the agent, install `10xgraph[mcp,anthropic]`, set `ANTHROPIC_API_KEY`, and run:

```bash
python examples/mcp/xquik/agent.py
```

See the [Xquik MCP overview](https://docs.xquik.com/mcp/overview) for authentication, tool behavior, and safety requirements. This API-key example sends the `x-api-key` header. Xquik also supports OAuth 2.1 for compatible MCP clients.

> **Note:** **Third-party service.** Xquik is an independent third-party service. Not affiliated with X Corp. "Twitter" and "X" are trademarks of X Corp.

### How the code works

#### `client.py`

```python
def require_api_key() -> str:
    """Read the Xquik API key without embedding it in source."""
    api_key = os.getenv("XQUIK_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("Set XQUIK_API_KEY before running this example")
    return api_key
```

The key comes from the environment and the script fails early with a clear message if it is missing.

```python
def build_client(api_key: str) -> Client:
    """Build a Streamable HTTP client for the remote Xquik MCP server."""
    return Client(
        {
            "mcpServers": {
                "xquik": {
                    "url": MCP_URL,
                    "transport": "streamable-http",
                    "headers": {"x-api-key": api_key},
                }
            }
        }
    )
```

Same `mcpServers` shape as the other examples. The only difference from GitHub is the header name.

```python
    tool_node = ToolNode([], client=build_client(require_api_key()))
    tools = await tool_node.all_tools()
    names = sorted(tool["function"]["name"] for tool in tools)
    print(f"Available Xquik tools: {', '.join(names)}")
```

An empty list means no local tools. `all_tools()` asks the server for its tools and returns them in function-call format, so the names live under `["function"]["name"]`. You could pass this `tool_node` to a graph as the tool node.

#### `agent.py`

```python
from client import build_client, require_api_key
```

It reuses the helpers from `client.py`, which is why the script is run from the repo root with its folder importable.

```python
    agent = ReactAgent(
        model="claude-sonnet-5-5",
        system_prompt=[{"role": "system", "content": "Use the Xquik tools to answer."}],
        client=build_client(require_api_key()),
    )
    app = agent.compile()
    result = await app.ainvoke(
        {"messages": [Message.text_message("Which Xquik tools are available to you?")]},
        config={"thread_id": "xquik-demo", "recursion_limit": 10},
    )
    print("assistant:", result["messages"][-1].text())
    await app.aclose()
```

`client=` replaces `tools=`. `compile()` with no arguments uses the default in-memory checkpointer. `aclose()` releases the graph when done.

### Full code

#### client.py

```python
"""Discover Xquik tools through the 10xGraph MCP adapter.

Run: XQUIK_API_KEY=... python examples/mcp/xquik/client.py
"""

import asyncio
import os

from fastmcp import Client

from tenxgraph.core.graph import ToolNode


MCP_URL = "https://xquik.com/mcp"


def require_api_key() -> str:
    """Read the Xquik API key without embedding it in source."""
    api_key = os.getenv("XQUIK_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("Set XQUIK_API_KEY before running this example")
    return api_key


def build_client(api_key: str) -> Client:
    """Build a Streamable HTTP client for the remote Xquik MCP server."""
    return Client(
        {
            "mcpServers": {
                "xquik": {
                    "url": MCP_URL,
                    "transport": "streamable-http",
                    "headers": {"x-api-key": api_key},
                }
            }
        }
    )


async def main() -> None:
    """Load the remote tool schemas through 10xGraph."""
    tool_node = ToolNode([], client=build_client(require_api_key()))
    tools = await tool_node.all_tools()
    names = sorted(tool["function"]["name"] for tool in tools)
    print(f"Available Xquik tools: {', '.join(names)}")


if __name__ == "__main__":
    asyncio.run(main())
```

#### agent.py

```python
"""Give a ReactAgent the Xquik MCP tools.

Reuses build_client() from client.py. Run from the repo root:
XQUIK_API_KEY=... ANTHROPIC_API_KEY=... python examples/mcp/xquik/agent.py
"""

import asyncio

from client import build_client, require_api_key
from dotenv import load_dotenv

from tenxgraph.core.state import Message
from tenxgraph.prebuilt.agent import ReactAgent


load_dotenv()


async def main() -> None:
    agent = ReactAgent(
        model="claude-sonnet-5-5",
        system_prompt=[{"role": "system", "content": "Use the Xquik tools to answer."}],
        client=build_client(require_api_key()),
    )
    app = agent.compile()
    result = await app.ainvoke(
        {"messages": [Message.text_message("Which Xquik tools are available to you?")]},
        config={"thread_id": "xquik-demo", "recursion_limit": 10},
    )
    print("assistant:", result["messages"][-1].text())
    await app.aclose()


if __name__ == "__main__":
    asyncio.run(main())
```


Source on GitHub: [examples/mcp/xquik](https://github.com/10xGraph/10xGraph/tree/main/agentflow/examples/mcp/xquik)

### Next steps

- [MCP overview](#example)
- [GitHub MCP](#github-mcp-server) for a bearer token example.
- [Tools](/docs/build/tools#example) for local Python tools.

## Run it in production

MCP servers run with whatever access you give them, and a tool name that clashes with another tool raises `ValueError` at setup. Pin and review the servers your graph connects to before exposing the agent. See the [Security model](/docs/serve/security#security-model) and [What 10xGraph does not protect](/docs/serve/security#security-model).

## Next steps

- [Build a graph](/docs/build/graphs#build-a-graph) for complete graph construction and routing.
- [Configure Agent](/docs/build/agents) for all Agent options that work alongside MCP.
- [Use the tool decorator](/docs/build/tools) to write custom local tools.
- [Test and evaluate](/docs/testing/unit-tests) to integrate MCP tests into your test suite.
