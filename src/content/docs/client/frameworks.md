---
title: "Next.js, React and CopilotKit"
seoTitle: "10xGraph with Next.js, React and CopilotKit"
description: "Call a 10xGraph agent from Next.js and React through a route handler proxy or Server Actions, or wire a CopilotKit chat UI to the AG-UI endpoint."
section: "Client"
group: "Frameworks"
order: 60
label: "Next.js and CopilotKit"
updated: "2026-12-23"
faq:
  - question: "Do I need to expose my 10xGraph bearer token in the browser?"
    answer: "No. Always proxy requests through a Next.js route handler or Server Action. The route handler runs on the server, where it can safely hold your token."
  - question: "Can I use React hooks from the SDK?"
    answer: "No. The SDK exports a typed client class, not hooks. Build your own streaming component using fetch and state management, as shown in this guide."
  - question: "Why should I use Node runtime instead of Edge runtime?"
    answer: "Long-lived HTTP connections for agent streams benefit from Node's socket handling. Edge runtime has strict timeout limits and may not support streaming in all configurations."
  - question: "Why CopilotKit instead of the TypeScript client?"
    answer: "CopilotKit is a complete chat UI and runtime. Use it if you want a hosted chat widget. The 10xGraph TypeScript client gives you more control over the UI and how to render the stream."
  - question: "Can I use CopilotKit without AG-UI?"
    answer: "CopilotKit speaks AG-UI natively. 10xGraph exposes the /v1/ag-ui endpoint via a server configuration key; there is no CopilotKit-specific code in 10xGraph."
---

This page shows how to call a 10xGraph server from Next.js without putting the server secret in the browser. The first part uses the TypeScript client with your own React components. The last part, [CopilotKit](#copilotkit), uses a ready-made chat UI over the AG-UI protocol instead.

## On this page

- [Architecture](#architecture) and [installation](#installation)
- [Route handler proxy with streaming](#route-handler-proxy-with-streaming) and a [React streaming component](#react-streaming-component)
- [Server Actions](#server-actions-non-streaming-alternative) for non-streaming calls
- [Authentication patterns](#authentication-patterns), [deployment and hosting](#deployment-and-hosting-considerations), [common issues](#common-issues-and-fixes)
- [CopilotKit](#copilotkit): route handler, chat page, frontend tools, approvals, shared state

## Architecture

In this setup, your browser never talks directly to the 10xGraph API. Instead, Next.js acts as a secure proxy: it validates the user, holds the API key, and streams responses back to the client.

## Installation

Install the 10xGraph TypeScript client.

```bash
npm install 10xgraph-client
```

The client needs Node 20 or newer.

## Route handler proxy with streaming

The recommended pattern for chat-like UIs is a Next.js route handler that streams responses. The route handler runs on the Node runtime, which maintains long-lived HTTP connections needed for agent streaming. It validates the user, safely holds the API key, and forwards requests to the 10xGraph API server.

### Build the route handler

Create a Next.js API route that accepts a message from the client, streams from the 10xGraph agent, and returns Server-Sent Events (SSE) back to the browser:

```ts title="app/api/agent/stream/route.ts"
import { NextRequest } from "next/server";
import { TenxGraphClient, Message } from "10xgraph-client";
import { auth } from "@/lib/auth";

// Use Node runtime for streaming support
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  // Validate the user
  const user = await auth();
  if (!user) return new Response("Unauthorized", { status: 401 });

  // Parse the client request
  // threadId is absent on the first message. Later messages send back the id
  // the server picked, which the browser read from the stream.
  const { text, threadId } = await req.json();

  // Create a client instance with your API key
  const client = new TenxGraphClient({
    baseUrl: process.env.TENXGRAPH_URL!,
    authToken: process.env.TENXGRAPH_API_TOKEN!,
  });

  // Stream from the graph
  const stream = client.stream(
    [Message.text_message(text)],
    {
      // Omit thread_id to start a new thread. Do not make one up: the server
      // refuses ids it did not create.
      config: threadId ? { thread_id: threadId } : undefined,
      // Cancels the upstream stream when the browser disconnects, if your Next.js
      // version aborts req.signal on disconnect. Check that it does.
      signal: req.signal,
    }
  );

  // Convert the client's stream to a ReadableStream and wrap as SSE
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of stream) {
          // SSE format: "data: " + JSON.stringify(chunk) + "\n\n"
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`)
          );
        }
        // Signal completion
        controller.enqueue(encoder.encode(`event: done\ndata: {}\n\n`));
      } catch (e) {
        // Emit error as an SSE event
        // Same shape as a stream chunk, so the browser hook handles it
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ event: "error", data: { reason: String(e) } })}\n\n`
          )
        );
      } finally {
        controller.close();
      }
    },
  });

  // Return streaming response with correct headers
  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "X-Accel-Buffering": "no", // Prevent proxy buffering
    },
  });
}
```

Not every Next.js version aborts `req.signal` when the browser disconnects, so test yours. If it does not, the run keeps going on the server. Stop it yourself with `client.stopGraph(threadId)` when you know the user left (the `thread_id` is on every chunk).

The `thread_id` keeps conversation history on one thread. The first request leaves it out, and every chunk then carries the id the server picked, so the browser can send it back. Store the id next to your user record and check that it belongs to the signed-in user before you pass it on. The default `response_granularity` for `stream()` is `'low'`: `message` and `error` chunks plus pause updates. Pass `'full'` for every `updates` chunk.

## React streaming component

On the client, create a component that opens an SSE stream from your route handler, parses chunks, and displays them to the user. The component uses `fetch` and manual SSE parsing (the browser's `EventSource` API only issues GET requests and cannot send a request body).

### Hook for stream management

```tsx title="lib/useAgentStream.tsx"
"use client";

import { useState, useCallback, useRef } from "react";

// Mirrors the StreamChunk type from the SDK.
// When chunks cross the network as JSON, they are plain objects, not class instances.
type StreamChunk = {
  event: "message" | "updates" | "state" | "error";
  message?: {
    role: string;
    content: Array<Record<string, unknown>>;
  } | null;
  state?: Record<string, unknown> | null;
  data?: Record<string, unknown>;
  thread_id?: string;
  run_id?: string;
};

// Extract text from a chunk's message content blocks
const extractText = (chunk: StreamChunk): string => {
  if (!chunk.message?.content) return "";
  return (chunk.message.content as Array<{ type?: string; text?: string }>)
    .filter((block) => block.type === "text")
    .map((block) => block.text ?? "")
    .join("");
};

type UseAgentStreamReturn = {
  output: string;
  streaming: boolean;
  status: string;
  error: string | null;
  send: (text: string, signal?: AbortSignal) => Promise<void>;
  abort: () => void;
};

export function useAgentStream(): UseAgentStreamReturn {
  const [output, setOutput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reader, setReader] = useState<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  // The thread the server started on the first message
  const threadIdRef = useRef<string | undefined>(undefined);

  const abort = useCallback(() => {
    if (reader) {
      reader.cancel();
      setReader(null);
      setStreaming(false);
    }
  }, [reader]);

  const send = useCallback(
    async (text: string, signal?: AbortSignal) => {
      setOutput("");
      setStatus("");
      setError(null);
      setStreaming(true);

      try {
        // Call the route handler
        const response = await fetch("/api/agent/stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, threadId: threadIdRef.current }),
          signal,
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        if (!response.body) {
          throw new Error("No response body");
        }

        // Read the SSE stream
        const streamReader = response.body.getReader();
        setReader(streamReader);

        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { value, done } = await streamReader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });

          // SSE events are separated by "\n\n"
          const lines = buffer.split("\n\n");
          buffer = lines[lines.length - 1] ?? "";

          for (let i = 0; i < lines.length - 1; i++) {
            const line = lines[i];
            if (!line) continue;

            // Parse SSE event
            const dataMatch = line.match(/^data: (.*?)$/m);
            if (!dataMatch) continue;

            try {
              const chunk = JSON.parse(dataMatch[1]) as StreamChunk;
              if (chunk.thread_id) threadIdRef.current = chunk.thread_id;

              if (chunk.event === "message") {
                setOutput((prev) => prev + extractText(chunk));
              } else if (chunk.event === "updates") {
                // Lifecycle or pause update
                setStatus(String(chunk.data?.status ?? ""));
              } else if (chunk.event === "error") {
                throw new Error(String(chunk.data?.reason ?? "Agent error"));
              }
            } catch (e) {
              // JSON parse error or other issue
              if (e instanceof Error) {
                setError(e.message);
              }
            }
          }
        }
      } catch (e) {
        if (e instanceof Error && e.name !== "AbortError") {
          setError(e.message);
        }
      } finally {
        setReader(null);
        setStreaming(false);
      }
    },
    []
  );

  return { output, streaming, status, error, send, abort };
}
```

### Use the hook in a chat component

```tsx title="components/ChatBox.tsx"
"use client";

import { useRef } from "react";
import { useAgentStream } from "@/lib/useAgentStream";

export default function ChatBox() {
  const { output, streaming, status, error, send, abort } = useAgentStream();
  const abortControllerRef = useRef<AbortController | null>(null);

  const handleSend = async (message: string) => {
    abortControllerRef.current = new AbortController();
    await send(message, abortControllerRef.current.signal);
  };

  const handleAbort = () => {
    abortControllerRef.current?.abort();
    abort();
  };

  return (
    <div className="chat-container">
      <div className="chat-output">
        {output && <p>{output}</p>}
        {status && <small className="status">{status}</small>}
        {error && <small className="error">{error}</small>}
      </div>

      <div className="chat-input">
        <button
          onClick={() => handleSend("What is the weather in Tokyo?")}
          disabled={streaming}
        >
          Ask
        </button>
        {streaming && (
          <button onClick={handleAbort} className="abort-btn">
            Stop
          </button>
        )}
      </div>
    </div>
  );
}
```

The `abort` button lets the user cancel a long-running stream. The output updates in real time as chunks arrive.

## Server Actions (non-streaming alternative)

For simple request-response interactions without streaming, Next.js Server Actions are cleaner. Use this pattern when you do not need real-time output updates.

```tsx title="app/actions/agent.ts"
"use server";

import { TenxGraphClient, Message } from "10xgraph-client";
import { auth } from "@/lib/auth";

const client = new TenxGraphClient({
  baseUrl: process.env.TENXGRAPH_URL!,
  authToken: process.env.TENXGRAPH_API_TOKEN!,
});

// Pass threadId from the previous answer to continue a conversation.
// Leave it out to start a new thread.
export async function askAgent(
  text: string,
  threadId?: string
): Promise<{ text: string; threadId: string }> {
  const user = await auth();
  if (!user) throw new Error("Unauthorized");

  const result = await client.invoke(
    [Message.text_message(text)],
    { config: threadId ? { thread_id: threadId } : undefined }
  );

  // Extract the last message's text and the thread id the server used
  return {
    text: result.messages.at(-1)?.text() ?? "",
    threadId: result.thread_id,
  };
}
```

Invoke it from a client component:

```tsx title="components/SimpleChat.tsx"
"use client";

import { useState } from "react";
import { askAgent } from "@/app/actions/agent";

export default function SimpleChat() {
  const [response, setResponse] = useState("");
  const [loading, setLoading] = useState(false);

  const handleClick = async () => {
    setLoading(true);
    try {
      const answer = await askAgent("What is 2 + 2?");
      setResponse(answer.text);
    } catch (e) {
      setResponse(`Error: ${String(e)}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <button onClick={handleClick} disabled={loading}>
        {loading ? "Asking..." : "Ask"}
      </button>
      {response && <p>{response}</p>}
    </div>
  );
}
```

Server Actions run on the server and return data to the client. They do not support streaming, so responses arrive all at once.

## Authentication patterns

The route handler or Server Action validates the user and creates a scoped session. Two common patterns:

### Pass-through authentication

Validate the user in Next.js, then send a server-held bearer token to 10xGraph. Keep each conversation's thread id, which the server returns on the first call, in your own storage:

```tsx
const client = new TenxGraphClient({
  baseUrl: process.env.TENXGRAPH_URL!,
  authToken: process.env.TENXGRAPH_API_TOKEN!,
});

const result = await client.invoke(
  messages,
  { config: threadId ? { thread_id: threadId } : undefined }
);
```

With one server-held token, every user is the same identity to 10xGraph, so the server cannot keep users' threads apart. Your route must check that a `thread_id` belongs to the signed-in user before it forwards it. Prefer JWT forwarding when users must not see each other's threads.

### JWT forwarding

To let the server enforce ownership per user, mint a short-lived JWT per user in Next.js and send it to 10xGraph:

```tsx
// The 10xGraph JWT auth rejects tokens without a user_id claim
const token = jwt.sign({ user_id: user.id }, JWT_SECRET, {
  expiresIn: "5m",
});

const client = new TenxGraphClient({
  baseUrl: process.env.TENXGRAPH_URL!,
  authToken: token,
});
```

Configure 10xGraph to validate the JWT. See [Authentication and authorization](/docs/serve/security/auth).

## Deployment and hosting considerations

### Development

In development, ensure your `.env.local` file has:

```bash
TENXGRAPH_URL=http://localhost:8000
TENXGRAPH_API_TOKEN=your_api_key_here
```

Run the 10xGraph API server locally (`10xgraph dev --no-open`) and your Next.js dev server (`npm run dev`) in separate terminals.

### Streaming and function timeouts

Serverless platforms cap how long a function may run, which can cut a long agent stream. Raise the cap, for example with `maxDuration` on Vercel:

```tsx
export const maxDuration = 60; // 60 seconds
```

### CORS and proxy headers

With the proxy pattern the browser never calls 10xGraph, so CORS does not apply. Set `ORIGINS` on the 10xGraph server only if the browser calls it directly:

```bash
ORIGINS=https://my-next-app.vercel.app,http://localhost:3000
```

The proxy headers (like `X-Accel-Buffering: no`) tell proxies not to buffer the SSE stream. This is important in production reverse-proxy setups.

## Common issues and fixes

**Browser EventSource does not support custom headers.** If you need to add an Authorization header to SSE, do not use the browser's `EventSource`. Instead, use `fetch` and manual parsing as shown in the hook above. For complex auth, consider the `@microsoft/fetch-event-source` library.

**Edge runtime does not support long-lived streams.** Always set `runtime = "nodejs"` in your route handler. Edge runtime has strict timeout limits and may kill SSE connections.

**Message type confusion.** After an SSE chunk crosses the network, the `Message` class methods are not available on plain JSON objects. Extract fields directly, as shown in the `extractText` function.


## CopilotKit

[CopilotKit](https://docs.copilotkit.ai) is a hosted chat UI and runtime that connects to agent backends. [AG-UI](https://docs.ag-ui.com) is an open protocol between agent servers and chat frontends. 10xGraph's API server speaks both: enable the `/v1/ag-ui` endpoint and wire CopilotKit to it, and you have a production chat interface with streaming responses, tool calls, frontend tools that run in the browser, and real-time state updates.

This section builds a complete Next.js + CopilotKit frontend that calls your 10xGraph agent. For the server-side setup and production hardening, see [Serve your agent over AG-UI](/docs/serve/call-your-agent#ag-ui). For the full endpoint and event specification, see the [AG-UI endpoint reference](/docs/reference/rest-api/graph#ag-ui).

### System architecture

The three layers are:

- **Frontend:** CopilotKit React components (chat UI, tool handlers, interrupt listeners) in the browser.
- **Backend:** Next.js route handler (running on your server) that wraps CopilotKit's `HttpAgent` and proxies to 10xGraph, keeping your API token off the client.
- **Agent:** Your 10xGraph API server with the `/v1/ag-ui` endpoint enabled, serving your compiled graph.

Messages flow end to end: the user types in CopilotKit, the route handler forwards it to `/v1/ag-ui` as an AG-UI `RunAgentInput`, the graph responds with events (text, tool calls, state updates), CopilotKit renders them, and frontend tools are executed in the browser and sent back.

### Prerequisites

You need:

- A 10xGraph API server running with the `ag-ui` extra installed and `/v1/ag-ui` enabled in `10xgraph.json` (follow [Serve your agent over AG-UI](/docs/serve/call-your-agent#ag-ui) first).
- `"runs": {"thread_ids": "client"}` in `10xgraph.json`. CopilotKit makes its own thread ids, and the default `server` mode answers `404` for an id it never issued, so without this every chat fails.
- A Next.js project.
- Basic familiarity with React hooks and async code.

A minimal `10xgraph.json` for this guide:

```json
{
  "agent": "graph.main:app",
  "auth": "jwt",
  "runs": {"thread_ids": "client"},
  "ag_ui": {"enabled": true, "allow_client_tools": true}
}
```

### Set up the Next.js route handler

Install the required packages in your Next.js project:

```bash
npm install @copilotkit/react-core@1.88.0 @copilotkit/runtime@1.88.0 @ag-ui/client@1.0.2 zod
```

Install the `@ag-ui/client` version that CopilotKit pins (1.0.2 for CopilotKit 1.88.0). A newer `@ag-ui/client` (1.0.4, for example) installs a second copy, and `next build` fails with `Type 'HttpAgent' is not assignable to type 'AbstractAgent'` and a `_debug` private property error. Run `npm ls @ag-ui/client` and check that it shows a single version.

Create a route handler that bridges CopilotKit and your 10xGraph server. The handler keeps your API token on the server, never exposing it to the browser:

```ts
// app/api/copilotkit/[[...slug]]/route.ts
import { HttpAgent } from "@ag-ui/client";
import {
  CopilotRuntime,
  createCopilotRuntimeHandler,
  InMemoryAgentRunner,
} from "@copilotkit/runtime/v2";

const GRAPH_URL = process.env.NEXT_PUBLIC_GRAPH_API_URL || "http://localhost:8000";

const runtime = new CopilotRuntime({
  agents: {
    graph: new HttpAgent({
      url: `${GRAPH_URL}/v1/ag-ui`,
      // If your 10xGraph server requires authentication, pass the token here.
      // It never reaches the browser because the route handler runs on your server.
      headers: process.env.GRAPH_API_TOKEN
        ? { authorization: `Bearer ${process.env.GRAPH_API_TOKEN}` }
        : {},
    }),
  },
  runner: new InMemoryAgentRunner(),
});

const handler = createCopilotRuntimeHandler({
  runtime,
  basePath: "/api/copilotkit",
});

export const GET = handler;
export const POST = handler;
export const PATCH = handler;
export const DELETE = handler;
```

The `HttpAgent` points at the `/v1/ag-ui` endpoint of your 10xGraph server. If your server is behind an API gateway or uses JWT, set the token in `headers`; the route handler is on your own server, so credentials are safe.

### Build the chat page

The chat page wraps CopilotKit's provider and chat component:

```tsx
// app/page.tsx
"use client";

import { CopilotChat, CopilotKitProvider } from "@copilotkit/react-core/v2";
import "@copilotkit/react-core/v2/styles.css";

export default function ChatPage() {
  return (
    <CopilotKitProvider
      runtimeUrl="/api/copilotkit"
      agentId="graph"
    >
      <div style={{ height: "100vh" }}>
        <CopilotChat
          agentId="graph"
          labels={{
            title: "10xGraph Chat",
            initial: "Hi, I'm here to help. What can I do?",
          }}
        />
      </div>
    </CopilotKitProvider>
  );
}
```

The `runtimeUrl` points to the route handler you created (CopilotKit calls `/api/copilotkit`). The `agentId="graph"` matches the agent name in your `HttpAgent` configuration.

### Frontend tools: run code in the browser

A frontend tool is a JavaScript function that runs on the client, not on the server. Register it with `useFrontendTool`, and CopilotKit will make it available to the graph alongside server-side tools:

```tsx
// app/page.tsx or a separate hook file
import { useFrontendTool } from "@copilotkit/react-core/v2";
import { z } from "zod";

useFrontendTool({
  name: "set_background_color",
  description: "Change the page background color.",
  parameters: z.object({
    color: z.string().describe("A CSS color value like #FF5733 or red"),
  }),
  handler: async ({ color }) => {
    document.body.style.backgroundColor = color;
    return `Background changed to ${color}`;
  },
});

useFrontendTool({
  name: "get_current_time",
  description: "Get the current time on the client.",
  parameters: z.object({}),
  handler: async () => {
    return new Date().toISOString();
  },
});
```

When the model calls a frontend tool, the run ends with the tool call unanswered, CopilotKit executes the handler in the browser, and starts a new run on the same thread with the result. The graph continues after the tool node. Server tools in that node still run normally. Frontend tools never override server tools; if a tool with the same name exists on the server, the server version is used.

### Human-in-the-loop: approvals with interrupt()

Call [`interrupt()`](/docs/build/human-approval#add-approval) in a node or tool to pause the graph and ask the user for approval or input:

```python
# graph.py
from tenxgraph.utils import interrupt, tool

@tool
async def transfer_funds(amount: float, recipient: str) -> str:
    """Transfer money to a recipient, after the user approves."""
    decision = interrupt(
        value={"amount": amount, "recipient": recipient},
        message=f"Transfer ${amount} to {recipient}?",
        reason="transfer_approval",
        response_schema={
            "type": "object",
            "properties": {
                "approved": {"type": "boolean"},
                "comment": {"type": "string"},
            },
            "required": ["approved"],
        },
    )
    if not decision or not decision.get("approved"):
        comment = (decision or {}).get("comment", "")
        return f"Transfer declined. Comment: {comment}"
    return f"Transferred ${amount} to {recipient}"
```

On the frontend, render the interrupt with `useInterrupt`:

```tsx
import { useInterrupt } from "@copilotkit/react-core/v2";

useInterrupt({
  render: ({ interrupt, resolve, cancel }) => {
    if (!interrupt) return null;
    // The payload given to interrupt() is in metadata.value. message is optional.
    const value = (interrupt.metadata as { value?: unknown } | undefined)?.value;
    return (
      <div style={{
        position: "fixed",
        bottom: 20,
        right: 20,
        background: "white",
        border: "1px solid #ccc",
        borderRadius: 8,
        padding: 16,
        boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
        maxWidth: 300,
      }}>
        {interrupt.message && <strong>{interrupt.message}</strong>}
        <pre>{JSON.stringify(value, null, 2)}</pre>
        <input
          type="text"
          placeholder="Optional comment"
          id="approve-comment"
          style={{ width: "100%", marginBottom: 8 }}
        />
        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={() => {
              const comment = (document.getElementById("approve-comment") as HTMLInputElement)?.value;
              resolve({ approved: true, comment });
            }}
            style={{ flex: 1, background: "#4CAF50", color: "white", border: "none", padding: 8, borderRadius: 4 }}
          >
            Approve
          </button>
          <button
            onClick={() => resolve({ approved: false, comment: "" })}
            style={{ flex: 1, background: "#f44336", color: "white", border: "none", padding: 8, borderRadius: 4 }}
          >
            Reject
          </button>
        </div>
      </div>
    );
  },
});
```

When the user clicks Approve, `interrupt()` returns the object `{ approved: true, comment }` and the graph continues. If they click Reject, `interrupt()` returns `{ approved: false, comment: "" }`. If they call `cancel()`, it returns `None`.

### Shared state and real-time updates

Fields in your graph's state class are sent to the frontend whenever they change. Add custom fields to your `AgentState`:

```python
# graph.py
from tenxgraph import AgentState

class AppState(AgentState):
    """Graph state with custom fields."""
    current_task: str = "Idle"
    progress: float = 0.0
    selected_file: str = ""
```

Read these fields on the frontend with the `useAgent` hook:

```tsx
import { useAgent } from "@copilotkit/react-core/v2";

export function StatusBar() {
  const { agent } = useAgent({ agentId: "graph" });
  const state = agent.state as {
    current_task?: string;
    progress?: number;
    selected_file?: string;
  };

  return (
    <div style={{ padding: 16, background: "#f5f5f5" }}>
      <p>Task: {state.current_task || "-"}</p>
      <p>Progress: {Math.round((state.progress ?? 0) * 100)}%</p>
      <p>File: {state.selected_file || "-"}</p>
    </div>
  );
}
```

The state updates in real-time as the graph runs. Set initial state from the frontend by passing it in `RunAgentInput.state`; it becomes the run's starting state. The `context`, `context_summary` and `execution_meta` keys are ignored.

### Frontend context and configuration

The server does not pass `RunAgentInput.context`, `tools` or `forwardedProps` to your nodes: a node cannot read them from `config`. The client's `tools` become per-run client tools when `ag_ui.allow_client_tools` is on (see [Client tools](/docs/reference/rest-api/graph#ag-ui)).

To give a node data from the frontend, put it in the conversation (a user message) or in `RunAgentInput.state`, which becomes the run's starting state. The server never trusts client data for anything that decides access: identity comes from the verified token.

### Limitations and known behavior

- **Threads and message history.** The 10xGraph API stores the full conversation in the checkpointer (Postgres, SQLite, or in-memory). CopilotKit sends the entire conversation on every run, but only new messages are passed to the graph; the checkpoint is the source of truth. If you reload the browser, the client loses its local message list unless you persist it (CopilotKit has a storage adapter for this). Use a durable checkpointer (Postgres + Redis) if threads must survive server restarts.

- **No `MESSAGES_SNAPSHOT`.** The `/v1/ag-ui` endpoint does not send the full message history back in a snapshot event. Reload a thread in the browser and it starts empty unless your client stores messages locally.

- **Message filtering.** Messages the client marks as coming from the system, developer, or assistant are ignored on resume; the graph treats the checkpoint as the record of what was said and done.

- **Browser vs. server tools.** The graph needs a `ToolNode` (passed to your `Agent` node as `tool_node`). Browser tools from `RunAgentInput.tools` are added to the tool list for that run only and do not persist. A browser tool never replaces a server tool; if a tool with that name exists on the server, the server tool is used. Client tools are limited to 64 per run, names of 1 to 64 letters, digits, `_` or `-`, and set `"ag_ui": {"allow_client_tools": false}` in `10xgraph.json` to refuse them (only `remote_tools` are then offered).

### What maps to what

| 10xGraph | AG-UI |
| --- | --- |
| Run start / end | `RUN_STARTED` / `RUN_FINISHED` |
| Node start / end | `STEP_STARTED` / `STEP_FINISHED` (node name) |
| Assistant text (streamed deltas or a whole message) | `TEXT_MESSAGE_START` / `CONTENT` / `END` |
| Reasoning blocks | `REASONING_START` ... `REASONING_END` |
| Tool calls from the model | `TOOL_CALL_START` / `ARGS` / `END` |
| Server tool results | `TOOL_CALL_RESULT` |
| A failed tool | `TOOL_CALL_RESULT` with the error, and the run continues |
| A browser tool call | `TOOL_CALL_*`, then `RUN_FINISHED` with the call unanswered |
| `interrupt()` | `RUN_FINISHED` with `outcome: {type: "interrupt", interrupts: [...]}` |
| Application state fields | `STATE_SNAPSHOT` (only fields you add to `AgentState`, not messages) |
| Graph error | `RUN_ERROR` |

### Interrupt mapping

How `interrupt()` maps to the AG-UI `Interrupt`:

| 10xGraph `interrupt()` | AG-UI `Interrupt` |
| --- | --- |
| generated id | `id` (echoed back as `resume[].interruptId`) |
| `reason` | `reason` |
| `message` | `message` |
| `response_schema` | `responseSchema` |
| tool call it ran in | `toolCallId` |
| `value` and node name | `metadata.value`, `metadata.node` |

`resolve(payload)` resumes the graph and `interrupt()` returns `payload`; `cancel()` resumes it
with `None`. While a thread is paused, a run that does not answer the interrupt (for example a
new chat message) reports the same interrupt again without running the graph. A `resume` for a
different interrupt id ends the run with `RUN_ERROR`.

## Related pages

- [TypeScript client reference](/docs/reference/client/client)
- [Stream event types](/docs/reference/client/calls#stream)
- [Create and authenticate a client](/docs/client#create-the-client)
- [Streaming responses in Python](/docs/build/streaming#stream-a-graph)
- [Server authentication](/docs/serve/security/auth)
- [Production deployment](/docs/serve/deploy#docker-and-kubernetes)
