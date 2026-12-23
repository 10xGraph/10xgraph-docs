---
title: "Agent RBAC and permissions reference"
seoTitle: "AI agent RBAC: roles, permissions and reach"
description: "Look up 10xGraph role-based access for AI agents: the auth object, every permission and the routes it guards, reach own, tenant and all, and 403 or 404 answers."
section: "Reference"
group: "CLI and configuration"
order: 425
label: RBAC and permissions
updated: "2026-12-23"
faq:
  - q: "How do I add role-based access control to an AI agent API?"
    a: "Set \"auth\" in 10xgraph.json to an object with method jwt (or custom), a roles table and a default_role. Each role lists permissions such as graph:invoke and one reach: own, tenant or all. The server checks the permission on every route and filters storage by the reach."
  - q: "When does 10xGraph answer 403 and when 404?"
    a: "403 means the caller's role lacks the route's permission. 404 means the permission is held but the thread, message, memory, file or task is outside the caller's reach. A foreign id and an unknown id answer the same 404."
  - q: "Can a role with reach all run inside another user's thread?"
    a: "No. Reach widens reads, lists, deletes and stop. Runs and writes to thread state or messages always stay on the caller's own threads, admins included."
  - q: "What permissions does a user get when I set no roles?"
    a: "Every permission except admin:*, with reach own. The default set holds no tool permissions, so a tool behind a ToolGuard rule is denied until a role or token claim grants tools:<name> or tools:*."
  - q: "How do I replace the built-in checks with my own rules?"
    a: "Set method custom and point auth.path at a BaseAuth subclass. Override authorize(identity, permission, resource) to return a bool. If you also set auth.roles, the roles apply only when your override calls super().authorize."
---

10xGraph protects an AI agent API with role-based access control (RBAC) in one `auth` object. A role holds `resource:action` permissions and one reach. The permission decides whether a route may run (403). The reach decides whose threads, memories, files and tasks the caller can see (404). This page is the lookup. For setup steps see [Authentication, roles and permissions](/docs/serve/security/auth) and [Tenancy and access](/docs/serve/security/tenancy).

## The auth object

Set `auth` in `10xgraph.json`. `"jwt"` is a shortcut for `{"method": "jwt"}`, and `null` means auth off. Unknown keys refuse to boot.

| Key | Type | Meaning |
|---|---|---|
| `method` | `none`, `jwt` or `custom` | Who verifies the credential. Default `none`. |
| `path` | string | Only for `custom`: a `BaseAuth` subclass as `module:Class` or `dir/file.py:Class`. |
| `roles` | object | Role name to `{permissions, inherits, reach}`. `reach` is required and has no default. |
| `roles_claim` | string | Token claim that lists the caller's roles. Defaults to `roles` when `roles` is set. |
| `permissions_claim` | string | Token claim that lists permissions directly. Cannot be combined with `roles` or `roles_claim`. |
| `default_role` | string | Role for a token with no roles claim. Must be a key of `roles`. |
| `tenant_claims` | list of strings | Token claims that identify the tenant, such as `org_id`. A token missing one answers 401. |
| `system_identities` | object | Non-user callers such as scheduled jobs: name to `{roles, tenant}`. Roles must exist in `roles`. |

```json title="10xgraph.json"
{
  "auth": {
    "method": "jwt",
    "tenant_claims": ["org_id"],
    "roles": {
      "member": {"permissions": ["graph:*", "threads:*", "store:*", "files:*"], "reach": "own"},
      "org_admin": {"inherits": ["member"], "permissions": ["admin:read"], "reach": "tenant"}
    },
    "default_role": "member"
  }
}
```

The server refuses to boot when:

- RBAC keys are set with `method` `none`.
- `path` is set for a method other than `custom`, or missing for `custom`.
- A role names an unknown permission, inherits a missing role or forms an inheritance cycle.
- A role has reach `tenant` and `tenant_claims` is empty.
- `default_role` is not in `roles`.
- `tenant_claims` and the tenant columns on the checkpointer and store differ (an error in production, a warning otherwise).

A role with reach `all` logs a warning. `10xgraph audit` runs the same rules and exits 1 on an error.

### Where permissions come from

Pick one source.

| Source | Config | Result |
|---|---|---|
| Default | no RBAC keys | Every permission except `admin:*`, reach `own`. |
| Roles | `roles` | Union of the caller's roles (inheritance included). Widest reach among them. Unknown role names in the token are ignored. |
| Permissions | `permissions_claim` | The token lists the permissions. Unknown names are ignored. Reach is `own`. |

A claim may be a list of strings or one space-separated string. Token `scope` and `scopes` only narrow the result: the granted set is intersected with the entries that contain `:` or equal `*`. Plain OAuth scopes such as `openid` are ignored.

## Permissions and the routes they guard

A permission is `resource:action`. `resource:*` grants every action of a resource and `*` grants everything.

| Permission | Routes |
|---|---|
| `graph:invoke` | `POST /v1/graph/invoke` |
| `graph:stream` | `POST /v1/graph/stream`, `/v1/graph/ws`, `/v1/graph/live`, `POST /v1/ag-ui` |
| `graph:read` | `GET /v1/graph`, `/v1/graph/tools`, `/v1/graph:StateSchema`, `/v1/observability/{thread_id}` |
| `graph:stop` | `POST /v1/graph/stop` |
| `graph:fix` | `POST /v1/graph/fix` |
| `threads:read` | Thread list and detail, state, message list and detail |
| `threads:write` | State and message updates |
| `threads:delete` | Thread, state and message deletes |
| `store:read` | Memory search, list and get |
| `store:write` | Memory create and update |
| `store:delete` | Memory delete and forget |
| `files:read` | File list, download, info and url |
| `files:upload` | `POST /v1/files/upload` |
| `files:delete` | `DELETE /v1/files/{file_id}` |
| `config:read` | `GET /v1/config/multimodal` |
| `tasks:trigger` | `POST /v1/tasks/{name}`, `PATCH /v1/tasks/{schedule_id}` |
| `tasks:read` | `GET /v1/tasks/{id}` |
| `tasks:cancel` | `POST /v1/tasks/{id}/cancel` |
| `admin:read`, `admin:write` | In the registry and left out of the default set. No built-in route requires them. |
| `tools:<name>` or `tools:*` | No route. Checked by `ToolGuard` before a tool runs. The default set holds none. |

`GET /v1/me` needs authentication only. Each WebSocket run frame is checked for `graph:stream` against its own thread id.

## What reach means per resource

Reach is set per role and never defaults wider. The caller's reach is the widest one among their roles.

| Reach | Rows matched |
|---|---|
| `own` | This `user_id`, within the caller's tenant values |
| `tenant` | Any user with the same values for every tenant column. Needs `tenant_claims` and tenant columns on the checkpointer |
| `all` | No filter |

| Resource | What reach widens | What stays on the caller |
|---|---|---|
| Threads and messages | Reads, lists, deletes and stop | Runs, and writes to state or messages |
| Memories (`store`) | Reads and searches | Writes and forget name the caller as owner |
| Files | Download, info, url and delete | Uploads belong to the uploader |
| Tasks and schedules | `GET` and cancel | Starting a task and `PATCH` of a schedule |

On a checkpointer with no tenant columns (in-memory, SQLite), a read, list or delete by a caller with reach `tenant` fails. It never falls back to `own`.

## What a denial looks like

| Situation | Answer |
|---|---|
| No credential, bad or revoked token, missing tenant claim, malformed roles claim | 401 (a WebSocket closes with 1008) |
| Valid caller, route permission missing | 403 `Missing required permission: <resource>:<action>` |
| Permission held, row outside reach or id unknown | 404, identical for both cases, so ids cannot be probed |
| `authorize` raises `HTTPException` | That exception passes through unchanged |
| Auth off | No identity, no checks, no owners |

With the audit log on, each allow and deny is recorded as an `access` event. See [Audit log](/docs/serve/security/audit-log).

## Override `BaseAuth.authorize`

The default `authorize(identity, permission, resource)` returns `identity.can(permission)`. Override it for rules the role table cannot express, such as a database lookup or an external policy engine. It receives the verified `Identity` and the thread or task id the route names, and returns a bool.

```python
from tenxgraph_api.src.app.core.auth.base_auth import BaseAuth


class MyAuth(BaseAuth):
    async def authenticate(self, request, response, credential):
        return {"user_id": "u-42", "roles": ["member"]}

    async def authorize(self, identity, permission, resource=None):
        if permission == "graph:invoke" and resource == "locked-thread":
            return False
        return await super().authorize(identity, permission, resource)
```

`authenticate` must return claims that include `user_id`. If your class overrides `authorize` and `auth.roles` is set, boot warns that the roles apply only when the override calls `super().authorize`. More recipes are in [Authentication, roles and permissions](/docs/serve/security/auth#recipes-for-a-custom-authorize).

## See also

- [Authentication, roles and permissions](/docs/serve/security/auth): JWT quick start, custom auth, token revocation.
- [Tenancy and access](/docs/serve/security/tenancy): tenant columns and storage filtering.
- [Zero-trust agents](/docs/serve/security/zero-trust-agents): `ToolGuard` and per-tool permissions.
- [Configuration reference](/docs/reference/api-cli/configuration#auth): every `10xgraph.json` key.
