---
title: Tools
seoTitle: "ToolNode API reference (Python)"
description: "Register Python functions and MCP tools with ToolNode, build schemas from type hints, use ToolResult and @tool, and the prebuilt fetch, file and search tools."
section: "Reference"
group: "Python library"
order: 40
label: Tools
updated: "2026-12-23"
---

ToolNode is a unified registry and executor for Python functions and MCP tools. It automatically generates JSON schemas from type annotations, executes tool calls in parallel, handles errors, and publishes events. Pair it with `Agent` to give LLMs access to callable tools, or use the utilities and decorators to define, inspect, and manage tool metadata.

The [prebuilt tools](#prebuilt-tools) section lists the ready-made tool functions shipped with 10xGraph.

## On this page

- [Import paths](#import-paths)
- [ToolNode](#toolnode)
- [ToolResult](#toolresult)
- [tool decorator](#tool-decorator)
- [get_tool_metadata](#get_tool_metadata)
- [has_tool_decorator](#has_tool_decorator)
- [UnsupportedToolParameterError](#unsupportedtoolparametererror)
- [HAS_MCP and HAS_FASTMCP](#has_mcp-and-has_fastmcp)
- [Per-tool access control](#per-tool-access-control)
- [Ready-made tool functions](#prebuilt-tools)
- [Related guides](#related-guides)

## Import paths

```python
from tenxgraph.core.graph import ToolNode
from tenxgraph.core.state import ToolResult
from tenxgraph.core.graph.tool_node import UnsupportedToolParameterError, HAS_MCP, HAS_FASTMCP
from tenxgraph.core.graph.tool_node import MCPAuthContext, forward_credential
from tenxgraph.utils import tool, get_tool_metadata, has_tool_decorator
```

---

## ToolNode

A unified registry and executor for callable tools from multiple sources (local functions, MCP servers).

### Constructor

```python
ToolNode(
    tools,
    client=None,
    pass_user_info_to_mcp=False,
    max_result_chars=None,
    mcp_include=None,
    mcp_exclude=None,
    mcp_prefix=None,
    mcp_max_result_chars=None,
    mcp_max_description_chars=None,
    mcp_cache_tools=True,
    mcp_connect_timeout=30.0,
    mcp_auth=None,
    fence_results=True,
)
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `tools` | `Iterable[Callable]` | **required** | Local Python functions to register. Each is registered under its `__name__`. Pass an empty list when only serving MCP tools. |
| `client` | `fastmcp.Client \| None` | `None` | MCP client for remote tool access. Requires `pip install "10xgraph[mcp]"`. |
| `pass_user_info_to_mcp` | `bool` | `False` | Send the caller to MCP tool calls as request metadata (`meta["user"]`), readable on the server as `ctx.request_context.meta`. It is unsigned: the server cannot verify it, so anything that can reach the MCP endpoint can claim any user. Use it only for a trusted internal server or where the identity is informational; for per-user or per-tenant access control use `mcp_auth`. It is not sent as a tool argument. It logs a warning if the client's `call_tool` has no `meta` parameter. |
| `max_result_chars` | `int \| None` | `None` | Cap on the text a local tool returns. Longer text is cut and a marker is appended, so one huge result is not saved to state and re-sent to the model every turn. `None` means no cap. |
| `mcp_include` | `Iterable[str] \| None` | `None` | Allow-list of MCP tool names. Only these are shown to the model and callable. `None` means every tool the server lists. |
| `mcp_exclude` | `Iterable[str] \| None` | `None` | MCP tool names to hide and refuse, applied after `mcp_include`. |
| `mcp_prefix` | `str \| None` | `None` | String put in front of every MCP tool name the model sees (for example `"github_"`), so two `ToolNode`s can expose servers that share a tool name. It is removed again before the server call. `mcp_include` and `mcp_exclude` match the server's own names, without the prefix. |
| `mcp_max_result_chars` | `int \| None` | `None` | Cap on the text of one MCP tool result. Longer output is cut and a marker is appended. `None` means no cap. |
| `mcp_max_description_chars` | `int \| None` | `None` | Cap on an MCP tool description, which is sent to the model on every call. A longer description is cut and ends in `...`. `None` means no cap. |
| `mcp_cache_tools` | `bool` | `True` | List the server's tools once per `ToolNode` and reuse the list, which saves a connect and list round trip per model call. Set `False` to list the server every time. See [MCP tool list caching](#mcp-tool-list-caching). |
| `mcp_connect_timeout` | `float \| None` | `30.0` | Seconds to wait for the MCP connection to open. Only the connect is bounded, never a tool call. If the connect times out, the tool call fails like any other tool error (the model sees a generic failure and the log says `MCP connect timed out after ...s`), and a tool listing that times out returns no MCP tools and is not cached. `None` waits without a limit. |
| `mcp_auth` | `Callable[[MCPAuthContext], Awaitable[dict[str, str]]] \| None` | `None` | Async function that returns HTTP headers for one MCP request, so each call carries its own credentials (for example a short-lived JWT naming the user and the agent as actor, which the server verifies). It runs before every tool listing and tool call, and its headers win over the transport's `auth=` on the same name. Needs a client (`ValueError` otherwise), fastmcp 4.1.7 or later (`ImportError` otherwise) and an HTTP transport, streamable HTTP or SSE (`ValueError` for stdio or in-memory). The tool list is cached per node and shared by all users, so it must not differ per user. See [MCPAuthContext](#mcpauthcontext). |
| `fence_results` | `bool` | `True` | Wrap the text of every tool result (local, MCP and client tools) in a `<tool_output_xxxxxxxx>` fence before the model sees it, with one system prompt line saying the content is data. Saved messages, API responses, events and traces keep the plain output. `False` restores the 1.0 behavior. See [Zero-trust agents](/docs/serve/security/zero-trust-agents). |

`tools` may also be a generator. If a different callable is registered under the name of an existing tool, `ToolNode` logs a warning and the new one replaces the old.

**Argument coercion.** Arguments the model sends are coerced against the tool's type hints in lax mode. A value that converts cleanly is converted: `"5"` for an `int` becomes `5`, and a number for a `str` becomes a string. Unknown extra keys are ignored. A value that cannot convert (`"abc"` for an `int`) is not run: the model gets a failed tool result and the tool does not execute.

**Raises:** `TypeError` when an item in `tools` is not callable; `ImportError` when a `client` is given but the MCP packages are not installed.

### Methods

| Method | Signature | Returns | Description |
|---|---|---|---|
| `invoke` | `await invoke(name: str, args: dict, tool_call_id: str, config: dict, state: AgentState)` | `Message` | Execute a single tool call by name. Returns a `Message` with the result or error information (the signature also allows a dict). |
| `all_tools` | `await all_tools(tags: set[str] \| None = None, config: dict \| None = None)` | `list[dict]` | Async method returning JSON schemas for all registered tools, optionally filtered by tags. |
| `all_tools_sync` | `all_tools_sync(tags: set[str] \| None = None, config: dict \| None = None)` | `list[dict]` | Synchronous version of `all_tools`. |
| `add_tool` | `add_tool(tool: Callable)` | `None` | Register one more function after construction. Raises `TypeError` if it is not callable. |
| `refresh_mcp_tools` | `await refresh_mcp_tools()` | `list[dict]` | Drop the cached MCP tool list, fetch it from the server again and return the JSON schemas. Returns `[]` when there is no MCP client. |

### MCP tool list caching

By default a `ToolNode` fetches the MCP server's tool list once and reuses it for the life of the node. Tools that you add to the server later do not appear, and removed tools stay listed, until you refresh. A failed listing is never cached, so a server that was down at the first call is listed again on the next one.

```python
tool_node = ToolNode([], client=client)

# After you deploy new tools to the MCP server:
schemas = await tool_node.refresh_mcp_tools()
```

If your server changes its tools while the process runs and you want every model call to see the change, construct the node with `mcp_cache_tools=False`. That costs a connect and list round trip per model call.

### MCPAuthContext

`mcp_auth` is an async callable `(MCPAuthContext) -> dict[str, str]`. It must return a dict of header names to string values, or the call fails with `TypeError`. `MCPAuthContext` is a frozen pydantic model (keyword arguments only):

| Field | Type | Meaning |
|---|---|---|
| `identity` | `Identity \| None` | The caller from `config["user"]`. |
| `credential` | `UserCredential \| None` | The caller's credential from `config["credential"]`. Its repr is redacted. |
| `tool_name` | `str \| None` | The server's tool name, or `None` while the tool list is fetched. |
| `server` | `str \| None` | The server URL of the client's transport, when known. |
| `thread_id` | `str \| None` | The run's thread id. |
| `run_id` | `str \| None` | The run id. |

`forward_credential` is a ready-made `mcp_auth` that sends the caller's own token as `Authorization`. Use it only for a server that accepts that same token. For a server that enforces per-user or per-tenant access, sign a short-lived token yourself, or exchange the user's token, and return it from your own function. See [Use MCP tools](/docs/build/mcp#authenticate-each-call-with-mcp_auth) and [Calling services as the user](/docs/serve/security/auth#call-services-as-the-user).

### Example

```python title="tool_node_example.py"
from tenxgraph.core.graph import Agent, ToolNode


def lookup_order(order_id: str) -> dict:
    """Look up an order by ID."""
    return {"order_id": order_id, "status": "shipped"}


def refund_order(order_id: str, amount: float) -> dict:
    """Refund an order."""
    return {"refund_id": "R-1", "amount": amount}


# Register local functions; each is exposed under its __name__
tool_node = ToolNode([lookup_order, refund_order])

# Inspect the JSON schemas the model will see
schemas = tool_node.all_tools_sync()
print(len(schemas))  # 2

# Add another tool after construction
def cancel_order(order_id: str) -> dict:
    """Cancel an order."""
    return {"order_id": order_id, "status": "cancelled"}

tool_node.add_tool(cancel_order)

# Give the tools to an agent; also add tool_node to your StateGraph as a node
agent = Agent(model="gpt-4o", provider="openai", tool_node=tool_node)
```

To wire the agent, the tool node and the routing edges into a graph, see [Define custom tools with @tool](/docs/build/tools).

---

## ToolResult

Return type for tool functions that need to update graph state and return a message to the AI.

### Constructor

```python
ToolResult(message=None, state=None, is_error=False, *, content=None)
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `message` | `Any` | `None` | The text response to return to the AI. `content` is accepted as an alias. |
| `state` | `dict[str, Any] \| None` | `None` | Dict mapping state field names to new values. Only fields present are updated. |
| `is_error` | `bool` | `False` | If True, marks the result as a failed tool call (status="failed"). |
| `content` | `Any` | `None` | Alias for `message`; ignored if `message` is provided. |

### Example

```python
from tenxgraph.core.state import ToolResult, AgentState

class MyState(AgentState):
    jd_name: str = ""

def update_context(state: MyState, jd_name: str) -> ToolResult:
    return ToolResult(
        message=f"JD name updated to '{jd_name}'",
        state={"jd_name": jd_name},
    )
```

---

## tool decorator

Mark a function as a tool with metadata for schema generation and filtering.

### Signature

```python
@tool(
    _func=None,
    *,
    description: str | None = None,
    tags: list[str] | set[str] | None = None,
    provider: str | None = None,
    capabilities: list[str] | None = None,
    metadata: dict[str, Any] | None = None,
    parameters: dict[str, Any] | None = None,
    record_tool_result: bool = True,
)
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `description` | `str \| None` | `None` | Tool description. If None, uses the function's docstring, or "No description provided." when there is none. |
| `tags` | `list[str] \| set[str] \| None` | `None` | Tags for categorizing and filtering tools. Examples: `["search", "web"]`. |
| `provider` | `str \| None` | `None` | Provider or source of the tool (e.g., "local", "mcp", "composio"). |
| `capabilities` | `list[str] \| None` | `None` | Capabilities or permissions required by the tool. Examples: `["read_files", "network_access"]`. |
| `metadata` | `dict[str, Any] \| None` | `None` | Additional arbitrary metadata for the tool. |
| `parameters` | `dict[str, Any] \| None` | `None` | Explicit JSON Schema dict for parameters. Bypasses automatic schema generation. |
| `record_tool_result` | `bool` | `True` | Record this tool's results in the checkpointer's tool execution ledger so a replay or resume does not run it again. Set `False` for read-only tools (search, weather, lookups); they may then run twice after a crash or on resume. `record_tool_result=False` on the checkpointer turns recording off for every tool and wins over this flag. See [Replay-safe tools](/docs/build/replay-safe-tools). |

**Returns:** The decorated function with metadata attached as private attributes (`_py_tool_*`). The function behaves identically to the original.

**Tool name.** The function name is the tool name the model sees. There is no `name` argument: `@tool(name=...)` raises a `TypeError`. To change the name, rename the function. `@tool` works on bound methods too.

**Raises:** `ValueError` if the decorated object is not callable or if `parameters` is provided but not a dict.

### Example

```python
from tenxgraph.core.graph import ToolNode
from tenxgraph.utils import tool

@tool(tags=["search", "orders"])
def lookup_order(order_id: str) -> dict:
    """Look up an order by ID."""
    return {"order_id": order_id, "status": "shipped"}

@tool(tags=["write", "payments"])
async def refund_order(order_id: str, amount: float) -> dict:
    """Refund an order."""
    return {"refund_id": "R-1", "amount": amount}

tool_node = ToolNode([lookup_order, refund_order])
```

---

## get_tool_metadata

Extract all tool metadata from a decorated function.

### Signature

```python
get_tool_metadata(func: Callable) -> dict[str, Any]
```

| Parameter | Type | Description |
|---|---|---|
| `func` | `Callable` | A function that may have been decorated with `@tool`. |

**Returns:** Dict with keys: `description`, `tags` (set), `provider`, `capabilities`, `metadata`, `parameters`. Unset values are `None`; `tags` is an empty set when unset.

### Example

```python
from tenxgraph.utils import tool, get_tool_metadata

@tool(tags=["test"])
def example():
    """Example function."""
    pass

metadata = get_tool_metadata(example)
print(metadata["tags"])  # {"test"}
```

---

## has_tool_decorator

Check if a function has been decorated with `@tool`.

### Signature

```python
has_tool_decorator(func: Callable) -> bool
```

| Parameter | Type | Description |
|---|---|---|
| `func` | `Callable` | The function to check. |

**Returns:** True if the function has been decorated with `@tool`, False otherwise.

### Example

```python
from tenxgraph.utils import tool, has_tool_decorator

@tool
def decorated():
    pass

def not_decorated():
    pass

print(has_tool_decorator(decorated))      # True
print(has_tool_decorator(not_decorated))  # False
```

---

## UnsupportedToolParameterError

Raised when a tool parameter annotation cannot be expressed as a portable JSON Schema.

Supported annotations are `str`, `int`, `float`, `bool`, common stdlib scalars (`datetime`, `date`, `time`, `UUID`, `Path`, `Decimal`, `bytes`), `Optional`, `list`, `dict`, `Literal`, `Enum` subclasses, pydantic models and dataclasses, and nestings of those. Anything else, including `TypedDict`, raises this error when schemas are built. Pass `@tool(parameters=...)` to supply a hand-written schema instead.

Subclasses `TypeError` so existing `except TypeError` handlers around tool registration continue to work.

### Example

```python
from tenxgraph.core.graph.tool_node import UnsupportedToolParameterError

from typing import TypedDict

from tenxgraph.core.graph import ToolNode


class Options(TypedDict):
    verbose: bool


def bad_tool(options: Options) -> str:
    """A tool whose parameter (a TypedDict) is not supported."""
    return "ok"


try:
    # Schemas are built from annotations; unsupported ones raise this error
    schemas = ToolNode([bad_tool]).all_tools_sync()
except UnsupportedToolParameterError as e:
    print(f"Cannot register tool: {e}")
```

---

## HAS_MCP and HAS_FASTMCP

Boolean flags indicating whether the Model Context Protocol and FastMCP packages are installed.

Use these to conditionally enable MCP features without importing optional dependencies:

```python
from tenxgraph.core.graph import ToolNode
from tenxgraph.core.graph.tool_node import HAS_MCP, HAS_FASTMCP


def my_function(text: str) -> str:
    """Echo text."""
    return text


if HAS_FASTMCP and HAS_MCP:
    from fastmcp import Client

    client = Client("http://localhost:8000/mcp")  # replace with your MCP server
    tools = ToolNode([my_function], client=client)
else:
    print('MCP support requires: pip install "10xgraph[mcp]"')
    tools = ToolNode([my_function])
```

---

## Per-tool access control

Permissions guard API routes. Inside a tool you have the run config, the authenticated identity and the authorization helpers, so you decide what each tool may do. A tool receives `tool_call_id`, `state`, `config`, `emit` and `credential` by naming the parameter, and they are not shown to the model. Services such as the store come from `Inject[...]` defaults; a plain parameter named like a service is hidden but not filled. See [Use dependency injection](/docs/build/dependency-injection#how-to).

```python
from tenxgraph.core.authz import can, get_identity
from tenxgraph.core.state import ToolResult
from tenxgraph.utils import tool


@tool
def delete_record(record_id: str, config: dict) -> ToolResult | str:
    """Delete a record."""
    if not can(config, "store:delete"):
        return ToolResult(message="You do not have permission to delete records.", is_error=True)
    identity = get_identity(config)
    user_id = identity.user_id if identity else "anonymous"
    return f"Record {record_id} deleted by {user_id}."
```

Return a `ToolResult` with `is_error=True` to refuse in words the model can relay. A raised exception reaches the model only as a generic failure with a reference. See [Control access inside a tool](/docs/serve/security/auth#scopes) for the full guide, including the no-auth case.

---

<a id="prebuilt-tools"></a>

## Ready-made tool functions

<aside class="callout callout-warning" role="note"><p class="callout-title">Deprecated in 1.1.0, removed in 2.0</p>

`safe_calculator`, `fetch_url`, `google_web_search`, `vertex_ai_search`, `file_read`, `file_write`, `file_search` and their `create_*` factories are deprecated in 10xGraph 1.1.0 and will be removed in 2.0. `create_handoff_tool`, `is_handoff_tool`, `make_agent_memory_tool` and `make_user_memory_tool` stay. They keep working and emit a `DeprecationWarning` when they run. These are generic tools that you should own: your own `@tool` gives you the validation, auth and limits your app needs, and an MCP server can provide the same capability. Write your own with [Use the tool decorator](/docs/build/tools), or connect an MCP server with [Use MCP](/docs/build/mcp).

</aside>

10xGraph ships nine ready-made tools in `tenxgraph.prebuilt.tools`: URL fetching, workspace file read, write and search, Google web and Vertex AI search, a safe calculator, and two long-term memory tool factories. Each is a plain function you pass to a `ToolNode`, and each returns a JSON string.

All tools return JSON strings. Failures are returned as `{"error": "..."}` instead of raised, so the model can read the message and retry. For task-oriented walkthroughs, see [Prebuilt tools](/docs/build/tools#prebuilt-tools).

### Import

```python
from tenxgraph.prebuilt.tools import (
    fetch_url,
    file_read, file_write, file_search,
    google_web_search, vertex_ai_search,
    safe_calculator,
    make_user_memory_tool, make_agent_memory_tool,
)
```

### Use the tools in a ToolNode

Pass any prebuilt tool to a `ToolNode`, then give that node to an `Agent`. This example wires the calculator and file tools into an agent.

```python title="agent_with_tools.py"
from tenxgraph.core.graph import Agent, StateGraph, ToolNode
from tenxgraph.prebuilt.tools import file_read, safe_calculator

# Tools are ordinary functions; ToolNode builds the schemas from them.
tool_node = ToolNode([safe_calculator, file_read])

graph = StateGraph()
graph.add_node("MAIN", Agent(model="gpt-4o", tool_node="TOOL"))
graph.add_node("TOOL", tool_node)
```

See [Tools](/docs/reference/python/tools) for `ToolNode` and the `@tool` decorator, and [Agent](/docs/reference/python/agent) for the full constructor. Each prebuilt tool carries `tags` and `capabilities` metadata (for example `web`, `file`, `math`, `memory`) that you can use with `tools_tags` to filter which tools an agent sees.

### fetch_url

Fetch a public HTTP or HTTPS URL and return its text content. Blocks hosts that resolve to private, loopback, link-local, multicast, reserved or unspecified addresses, applies a timeout, and truncates long responses. HTML is converted to plain text (script, style and noscript content is dropped). The HTTP request runs in a worker thread.

```python
async def fetch_url(
    url: str,
    timeout: float = 10.0,
    max_chars: int = 20000,
) -> str:
    """Fetch a public URL and return normalized text content."""
```

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `url` | `str` | Required | URL to fetch. Must use http or https scheme. Private/local hosts are blocked. |
| `timeout` | `float` | `10.0` | Request timeout in seconds. Clamped to [1.0, 30.0]. |
| `max_chars` | `int` | `20000` | Maximum response characters. Clamped to [1, 20000]. |

**Returns:** JSON string with `url` (the final URL after redirects), `status_code`, `content_type`, `content` (text), and `truncated` boolean. Errors: `{"error": "message"}`, plus `status_code` for HTTP errors. Non-http(s) schemes, non-public or unresolvable hosts and URL errors all return an error.

**Example:**

```python
from tenxgraph.prebuilt.tools import fetch_url

import asyncio

result = asyncio.run(fetch_url("https://example.com"))
# Example result: {"url": "...", "status_code": 200, "content_type": "text/html", "content": "...", "truncated": false}
```

### file_read

Read a UTF-8 text file from the configured workspace root. Returns a slice of the file (by line number) and truncates long output.

All three file tools resolve paths under one root: the `file_tool_root` key of the injected `config` dict, then `workspace_root`, then the current directory. A path that resolves outside the root returns an error. Secret files (`.env`, `.env.*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*key*.json`, `service_account*.json`, `id_rsa*`, `id_ed25519*`, `.netrc`, `.npmrc`, `.pypirc`, and anything under `.ssh`, `.aws`, `.gnupg` or `.git`) are hidden and return `path is not allowed`.

Reading the root from the run config is deprecated and will be removed in 0.11. `create_file_tools(root, *, read=True, write=True, search=True, deny=(), use_default_deny=True)` returns the same three tools locked to a root set in code. `deny` adds glob patterns to hide, and `use_default_deny=False` drops the default list.

```python
def file_read(
    path: str,
    start_line: int = 1,
    end_line: int = 0,
    max_chars: int = 20000,
    config: dict[str, Any] | None = None,
) -> str:
    """Read a workspace-scoped text file."""
```

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `path` | `str` | Required | Relative or absolute path. Resolved under the workspace root. |
| `start_line` | `int` | `1` | First line to read (1-indexed). |
| `end_line` | `int` | `0` | Last line to read (1-indexed, inclusive). 0 means end of file. |
| `max_chars` | `int` | `20000` | Maximum characters to return. Clamped to [1, 20000]. |
| `config` | `dict` | `None` | Runtime config (hidden from the model) holding `file_tool_root` or `workspace_root`. |

**Returns:** JSON string with `path`, `start_line`, `end_line`, `content`, and `truncated` boolean. Errors: file missing, path not a file, binary file (a NUL byte in the first 2048 bytes), or `end_line` below `start_line`.

**Example:**

```python
from tenxgraph.prebuilt.tools import file_read

result = file_read("src/main.py", start_line=1, end_line=50)
# Example result: {"path": "src/main.py", "start_line": 1, "end_line": 50, "content": "...", "truncated": false}
```

### file_write

Write UTF-8 text to a file under the configured workspace root. Supports create, overwrite, and append modes. Parent directories can be created if they don't exist.

```python
def file_write(
    path: str,
    content: str,
    mode: Literal["create", "overwrite", "append"] = "create",
    create_dirs: bool = False,
    config: dict[str, Any] | None = None,
) -> str:
    """Write UTF-8 text to a workspace-scoped file."""
```

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `path` | `str` | Required | Relative or absolute path under workspace root. |
| `content` | `str` | Required | UTF-8 text to write. Capped at 200,000 characters. |
| `mode` | `Literal` | `"create"` | `"create"` (fail if exists), `"overwrite"` (replace), or `"append"` (add to end). |
| `create_dirs` | `bool` | `False` | If True, create parent directories if they don't exist. |
| `config` | `dict` | `None` | Runtime config with the workspace root. |

**Returns:** JSON string with `status` (`"written"`), `path`, `bytes` (UTF-8 byte count), and `mode`. Errors: content over 200,000 characters, file exists in `create` mode, target is not a file, or parent directory missing while `create_dirs` is false.

**Example:**

```python
from tenxgraph.prebuilt.tools import file_write

result = file_write("output.txt", "Hello, world!", mode="create")
# Returns: {"status": "written", "path": "output.txt", "bytes": 13, "mode": "create"}
```

### file_search

Search text files in the workspace by filename and content. Returns matching file paths, line numbers, and text previews. Skips directories such as `.git`, `.venv`, `__pycache__`, `node_modules`, `build` and `dist`, binary files, and files over 1,000,000 bytes. Previews are trimmed to 240 characters.

```python
def file_search(
    query: str,
    path: str = "",
    glob: str = "**/*",
    max_results: int = 20,
    config: dict[str, Any] | None = None,
) -> str:
    """Search workspace-scoped text files by filename and content."""
```

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `query` | `str` | Required | Search term (case-insensitive). |
| `path` | `str` | `""` | Relative path to start search from. Empty string means workspace root. |
| `glob` | `str` | `"**/*"` | Glob pattern. Only the final filename part is matched against file names (for example `"*.py"` or `"**/*_test.py"` match by `*.py` and `*_test.py`). |
| `max_results` | `int` | `20` | Maximum results. Clamped to [1, 100]. |
| `config` | `dict` | `None` | Runtime config with the workspace root. |

**Returns:** JSON string with `query`, `root`, and `results` array. Each result has `path`, `match_type` (`"filename"` or `"content"`), `line` (null for filename matches), and `preview`. Errors: empty `query` or a search path that does not exist.

**Example:**

```python
from tenxgraph.prebuilt.tools import file_search

result = file_search("def main", glob="**/*.py", max_results=10)
# Example result: {"query": "def main", "root": ".", "results": [
#   {"path": "src/main.py", "match_type": "content", "line": 42, "preview": "def main():"},
#   ...
# ]}
```

### google_web_search

Search the public web with Gemini Google Search grounding. Returns the LLM-grounded answer plus grounding metadata (citations, sources).

```python
async def google_web_search(
    query: str,
    model: str = "gemini-2.5-flash",
    max_chars: int = 20000,
) -> str:
    """Search the public web with Gemini Google Search grounding."""
```

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `query` | `str` | Required | Web search query. |
| `model` | `str` | `"gemini-2.5-flash"` | Gemini model to use for grounding. |
| `max_chars` | `int` | `20000` | Maximum response characters. Clamped to [1, 20000]. |

**Returns:** JSON string with `content` (grounded answer), `grounding_metadata` (citations and sources), and `truncated` boolean. On error: `{"error": "message"}`.

**Requires:** `pip install "10xgraph[google-genai]"` and Google GenAI credentials in the environment, because the tool creates a default `genai.Client()`. Without the extra, the tool returns an error with the install command. An empty `query` also returns an error.

**Example:**

```python
from tenxgraph.prebuilt.tools import google_web_search

import asyncio

result = asyncio.run(google_web_search("latest Python releases"))
# Example result: {"content": "...", "grounding_metadata": {...}, "truncated": false}
```

### vertex_ai_search

Search a Vertex AI Search datastore with Gemini grounding. Requires a configured datastore and Google Cloud credentials. The client uses API version `v1`.

```python
async def vertex_ai_search(
    query: str,
    datastore: str,
    model: str = "gemini-2.5-flash",
    max_chars: int = 20000,
) -> str:
    """Search a Vertex AI Search datastore with Gemini grounding."""
```

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `query` | `str` | Required | Search query. |
| `datastore` | `str` | Required | Full Vertex AI Search datastore resource path (e.g. `projects/PROJECT_ID/locations/global/collections/default_collection/dataStores/DATASTORE_ID`). |
| `model` | `str` | `"gemini-2.5-flash"` | Gemini model for grounding. |
| `max_chars` | `int` | `20000` | Maximum response characters. Clamped to [1, 20000]. |

**Returns:** JSON string with `content`, `grounding_metadata`, and `truncated`. On error: `{"error": "message"}`.

**Requires:** `pip install "10xgraph[google-genai]"`, Vertex AI Search datastore, and Google Cloud credentials.

**Example:**

```python
from tenxgraph.prebuilt.tools import vertex_ai_search

import asyncio

result = asyncio.run(
    vertex_ai_search(
        "internal documentation",
        "projects/my-project/locations/global/collections/default_collection/dataStores/my-datastore",
    )
)
# Example result: {"content": "...", "grounding_metadata": {...}, "truncated": false}
```

### safe_calculator

Safely evaluate a basic arithmetic expression. Supports numbers, parentheses, and the operators `+`, `-`, `*`, `/`, `//`, `%`, and `**`. Enforces conservative size limits to prevent abuse.

```python
def safe_calculator(
    expression: str,
    precision: int | None = None,
) -> str:
    """Evaluate a basic arithmetic expression safely."""
```

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `expression` | `str` | Required | Arithmetic expression. Max 500 characters. Numbers and results are capped at an absolute value of 10^12, and `**` exponents at 12. |
| `precision` | `int` | `None` | Decimal places for float results. Clamped to [0, 12]. |

**Returns:** JSON string with `result` (int or float). Errors: empty or too long expression, unsupported syntax (names, calls, comparisons), values out of range, or division by zero. A unary `+` or `-` is allowed. `precision` only rounds float results.

**Example:**

```python
from tenxgraph.prebuilt.tools import safe_calculator

result = safe_calculator("(10 + 5) * 2")
# Returns: {"result": 30}

result = safe_calculator("3.14159 * 2", precision=2)
# Returns: {"result": 6.28}
```

### make_user_memory_tool

Factory function that creates a user-scoped memory tool for an Agent. Returns a callable named `user_memory_tool` that agents can invoke to search and remember user facts. The tool is added when `MemoryConfig.user_memory` is enabled (it is by default) and retrieval mode is the default post-load mode.

```python
def make_user_memory_tool(memory_config: Any) -> Callable:
    """Create the user-scoped model-facing memory tool for an Agent."""
```

| Parameter | Type | Description |
|-----------|------|-------------|
| `memory_config` | `Any` | MemoryConfig instance with user_memory scope settings. |

**Returns:** Callable that accepts:

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `action` | `Literal` | `"search"` | `"search"` (retrieve user facts) or `"remember"` (save facts). |
| `text` | `str` | `""` | Search query or fact to remember. Empty text returns an error. |
| `memory_type` | `str` | `None` | Falls back to the scope config (`"episodic"` by default). |
| `category` | `str` | `None` | Falls back to the scope config (`"general"` by default). |
| `limit` | `int` | `None` | Maximum results. Falls back to the scope limit, then `MemoryConfig.limit` (5). |
| `config` | `dict` | `None` | Runtime config, merged over the memory config. |
| `store` | `BaseStore` | Injected | Fallback store when none is set in the memory config. |
| `task_manager` | `BackgroundTaskManager` | Injected | Task manager. |

Returns JSON search results, or `{"status": "scheduled", "action": "remember"}` for saves. Returns an error if user memory is disabled or no store is available.

**Example:**

```python title="user_memory_agent.py"
from tenxgraph.core.graph import Agent
from tenxgraph.storage.store import MemoryConfig, OpenAIEmbedding, create_local_qdrant_store

# Local Qdrant store. Install: pip install "10xgraph[openai,qdrant]" and set OPENAI_API_KEY.
store = create_local_qdrant_store(
    path="./qdrant_data",
    embedding=OpenAIEmbedding(),
    collection="user_memory",
)

# user_memory is enabled by default, so user_memory_tool is added to the agent.
agent = Agent(model="gpt-4o", memory=MemoryConfig(store=store))
```

### make_agent_memory_tool

Factory function that creates a read-only, agent/app-scoped memory tool for an Agent. Returns a callable named `agent_memory_tool` that agents can query but not modify. The tool is added only when `MemoryConfig.agent_memory` is enabled, which is off by default.

```python
def make_agent_memory_tool(memory_config: Any) -> Callable:
    """Create the read-only agent-scoped model-facing memory tool for an Agent."""
```

| Parameter | Type | Description |
|-----------|------|-------------|
| `memory_config` | `Any` | MemoryConfig instance with agent_memory scope settings. |

**Returns:** Callable that accepts:

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `query` | `str` | Required | Search query. |
| `memory_type` | `str` | `None` | Falls back to the scope config (`"episodic"` by default). |
| `category` | `str` | `None` | Falls back to the scope config (`"general"` by default). |
| `limit` | `int` | `None` | Maximum results. Falls back to the scope limit, then `MemoryConfig.limit` (5). |
| `config` | `dict` | `None` | Runtime config, merged over the memory config. |
| `store` | `BaseStore` | Injected | Fallback store when none is set in the memory config. |
| `task_manager` | `BackgroundTaskManager` | Injected | Task manager. |

Returns JSON search results only; the tool cannot write, update or delete. Returns an error if agent memory is disabled, no store is available or `query` is empty.

**Example:**

```python title="agent_memory_agent.py"
from tenxgraph.core.graph import Agent
from tenxgraph.storage.store import (
    AgentMemoryConfig,
    MemoryConfig,
    OpenAIEmbedding,
    create_local_qdrant_store,
)

store = create_local_qdrant_store(
    path="./qdrant_data",
    embedding=OpenAIEmbedding(),
    collection="agent_memory",
)

# Agent memory is off by default; enable it to add agent_memory_tool.
memory = MemoryConfig(
    agent_memory=AgentMemoryConfig(enabled=True, store=store, agent_id="support-bot"),
)
agent = Agent(model="gpt-4o", memory=memory)
```

For retrieval modes, scoping and when to prefer memory tools over preloading, see [Long-term memory](/docs/build/memory) and [Memory tools](/docs/build/memory#memory-tools).

## Related guides

For task-focused guidance on using tools, see:
- [Define custom tools with @tool](/docs/build/tools)
- [Use MCP servers](/docs/build/mcp)
- [Emit tool progress updates](/docs/build/tools#tool-progress)
- [Prebuilt tools](/docs/build/tools#prebuilt-tools)
