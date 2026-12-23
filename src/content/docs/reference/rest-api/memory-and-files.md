---
title: "Memory store and file endpoints"
description: "Reference for the /v1/store memory endpoints and the /v1/files upload endpoints: request fields, responses, permissions and errors on the 10xGraph API server."
section: "Reference"
group: "REST API"
order: 350
label: Memory store
updated: "2026-12-23"
---

The `/v1/store` endpoints let you store, search, list, read, update, delete and bulk-forget long-term memories through the 10xGraph API server. They work only when a `store` is configured in `10xgraph.json`; without one, every endpoint returns `503` with "Store is not configured".

Base path: `/v1/store`

The [file endpoints](#files) under `/v1/files` are covered after the memory endpoints.

## On this page

- [Request fields shared by every endpoint](#request-fields-shared-by-every-endpoint)
- [POST /v1/store/memories](#post-v1storememories)
- [POST /v1/store/search](#post-v1storesearch)
- [POST /v1/store/memories/list](#post-v1storememorieslist)
- [POST /v1/store/memories/{memory_id}](#post-v1storememoriesmemory_id)
- [PUT /v1/store/memories/{memory_id}](#put-v1storememoriesmemory_id)
- [DELETE /v1/store/memories/{memory_id}](#delete-v1storememoriesmemory_id)
- [POST /v1/store/memories/forget](#post-v1storememoriesforget)
- [Memory object fields](#memory-object-fields)
- [Permissions](#permissions)
- [File upload endpoints](#files)
- [Related pages](#related-pages)

## Request fields shared by every endpoint

The `memory_id` path parameter must match `^[A-Za-z0-9._:@-]{1,128}$` (letters, digits and `. _ : @ -`). Any other value gets `422` with code `VALIDATION_ERROR`.

Every request body accepts two optional fields besides the endpoint-specific ones, and the server decides whose memories a request touches from the authenticated user, not from the body.

| Field | Type | Description |
| --- | --- | --- |
| `config` | object | Values forwarded to the store backend. Defaults to `{}`. Server-owned keys are dropped (see [Conventions](/docs/reference/rest-api/overview)). |
| `options` | object | Keyword arguments forwarded to the store backend. Only `infer` and `replace_metadata` are accepted; every other key is dropped, including `memory_id`. |

The server sets `user_id` from the authenticated user (or `anonymous` when auth is off). Sending `user_id` in `config` has no effect. The same goes for `collection`: a client cannot choose the collection, and the routes always use the collection default of the store (a name, or a function the developer set, called with the authenticated `user`). See [Collections](/docs/build/memory#collections-keeping-data-apart). An authenticated `user_id` starting with `__system__` is refused (`401`).

---

## POST /v1/store/memories

Store a memory record. Requires `store:write` permission.

**Request body:**

```json
{
  "content": "User prefers concise responses.",
  "memory_type": "episodic",
  "category": "preference",
  "metadata": {"source": "chat"},
  "config": {}
}
```

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `content` | string or `Message` | yes | | Memory text (at most 100,000 characters), or a structured `Message` object |
| `memory_type` | string | no | `episodic` | One of `episodic`, `semantic`, `procedural`, `entity`, `relationship`, `custom`, `declarative` |
| `category` | string | no | `general` | Category label for organizing memories |
| `metadata` | object | no | `null` | Arbitrary metadata stored alongside the memory |
| `expires_at` | string | no | `null` | Expiry as an ISO 8601 timestamp with a time zone. Omit for no expiry. |

**Response (200 OK):**

```json
{
  "data": {
    "memory_id": "mem_abc123"
  },
  "metadata": {
    "request_id": "req_xyz",
    "timestamp": "2026-10-08T10:30:00Z",
    "message": "Memory stored successfully"
  }
}
```

**Example:**

```bash
curl -X POST http://localhost:8000/v1/store/memories \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "content": "User prefers concise responses.",
    "memory_type": "episodic",
    "category": "preference"
  }'
```

---

## POST /v1/store/search

Search memories by semantic similarity. Requires `store:read` permission.

**Request body:**

```json
{
  "query": "How does this user like to receive information?",
  "category": "preference",
  "limit": 5,
  "config": {}
}
```

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `query` | string | yes | | Search query for semantic similarity; empty or whitespace-only returns `422`; longer than 8,000 characters returns `422` |
| `memory_type` | string | no | `null` | Filter results by memory type (same values as when storing) |
| `category` | string | no | `null` | Filter results by category |
| `limit` | integer | no | `10` | Maximum results to return; must be between 1 and 100 |
| `score_threshold` | float | no | `null` | Minimum similarity score for a result to be included |
| `origins` | array | no | `null` | Only memories written by these origins: `user`, `agent`, `tool`, `system`. `null` inside the array also matches memories of unknown origin |
| `filters` | object | no | `null` | Additional store-specific filters. With `PgVectorStore`, column conditions as in [Filters](/docs/serve/security/tenancy#tenant-data); a bad filter answers 422 |
| `retrieval_strategy` | string | no | `null` (the store's own setting) | One of `similarity`, `temporal`, `relevance`, `hybrid`, `text`, `graph_traversal`; support depends on the backend |
| `distance_metric` | string | no | `null` (the store's own setting) | One of `cosine`, `euclidean`, `dot_product`, `manhattan` |
| `max_tokens` | integer | no | `4000` | Token budget for truncation during search; at most 16000 |

**Response (200 OK):**

```json
{
  "data": {
    "results": [
      {
        "id": "mem_abc123",
        "content": "User prefers concise responses.",
        "score": 0.91,
        "memory_type": "episodic",
        "metadata": {"source": "chat", "category": "preference"},
        "user_id": "user-123",
        "thread_id": null,
        "timestamp": "2026-10-08T10:30:00Z",
        "origin": "user",
        "expires_at": null
      }
    ]
  },
  "metadata": {
    "request_id": "req_xyz",
    "timestamp": "2026-10-08T10:30:00Z",
    "message": "OK"
  }
}
```

**Error codes:**

- `422` Unprocessable Entity: query is empty or whitespace-only, or limit outside valid range

**Example:**

```bash
curl -X POST http://localhost:8000/v1/store/search \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "query": "user preferences",
    "limit": 5,
    "config": {}
  }'
```

---

## POST /v1/store/memories/list

List stored memories (subject to backend limits). Requires `store:read` permission.

The body is optional.

**Request body (optional):**

```json
{
  "limit": 50,
  "offset": 0,
  "config": {}
}
```

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `limit` | integer | no | `100` | Maximum memories to return; must be between 1 and 1000 |
| `offset` | integer | no | `0` | Memories to skip, for paging. Send `next_offset` from the previous response. |
| `origins` | array | no | `null` | Only memories written by these origins: `user`, `agent`, `tool`, `system`. `null` inside the array also matches memories of unknown origin |
| `filters` | object | no | `null` | Narrows the list. With `PgVectorStore`, column conditions as in [Filters](/docs/serve/security/tenancy#tenant-data); a bad filter answers 422. The list stays scoped to the caller, so filters can only reduce it |

**Response (200 OK):**

```json
{
  "data": {
    "memories": [
      {
        "id": "mem_abc123",
        "content": "User prefers concise responses.",
        "score": 0.0,
        "memory_type": "episodic",
        "metadata": {"category": "preference"},
        "user_id": "user-123",
        "thread_id": null,
        "timestamp": "2026-10-08T10:30:00Z",
        "origin": "user",
        "expires_at": null
      }
    ],
    "has_more": false,
    "next_offset": null
  },
  "metadata": {
    "request_id": "req_xyz",
    "timestamp": "2026-10-08T10:30:00Z",
    "message": "OK"
  }
}
```

`has_more` is `true` when more memories follow this page. Then `next_offset` holds the `offset` to send next; on the last page it is `null`.

**Error codes:**

- `422` Unprocessable Entity: `limit` is outside the 1 to 1000 range, or `offset` is negative or above 100000, or a filter is not allowed

**Example:**

```bash
curl -X POST http://localhost:8000/v1/store/memories/list \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "limit": 50,
    "config": {}
  }'
```

---

## POST /v1/store/memories/{memory_id}

Retrieve a single memory by ID. Requires `store:read` permission.

The request body is optional and carries only `config` and `options`. A `memory_id` that is empty or whitespace-only returns `422`.

**Request body (optional):**

```json
{
  "config": {}
}
```

**Response (200 OK):**

```json
{
  "data": {
    "memory": {
      "id": "mem_abc123",
      "content": "User prefers concise responses.",
      "score": 0.0,
      "memory_type": "episodic",
      "metadata": {"category": "preference"},
      "user_id": "user-123",
      "thread_id": null,
      "timestamp": "2026-10-08T10:30:00Z",
      "origin": "user",
      "expires_at": null
    }
  },
  "metadata": {
    "request_id": "req_xyz",
    "timestamp": "2026-10-08T10:30:00Z",
    "message": "OK"
  }
}
```

**Error codes:**

- `404` Memory not found, or outside the caller's reach
- `422` Unprocessable Entity: `memory_id` is empty or whitespace-only

**Example:**

```bash
curl -X POST http://localhost:8000/v1/store/memories/mem_abc123 \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "config": {}
  }'
```

---

## PUT /v1/store/memories/{memory_id}

Update the content or metadata of a stored memory. Requires `store:write` permission.

**Request body:**

```json
{
  "content": "Updated memory content.",
  "metadata": {"updated": true},
  "config": {}
}
```

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `content` | string or `Message` | yes | Replacement memory content (string at most 100,000 characters) or structured message |
| `metadata` | object | no | Replacement metadata (merged or replaced per backend) |
| `expires_at` | string | no | New expiry, ISO 8601 with a time zone. Omit to leave it unchanged |

**Response (200 OK):**

```json
{
  "data": {
    "success": true,
    "data": null
  },
  "metadata": {
    "request_id": "req_xyz",
    "timestamp": "2026-10-08T10:30:00Z",
    "message": "Memory updated successfully"
  }
}
```

**Error codes:**

- `404` Memory not found, or outside the caller's reach
- `422` Unprocessable Entity: `memory_id` is empty or whitespace-only

**Example:**

```bash
curl -X PUT http://localhost:8000/v1/store/memories/mem_abc123 \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "content": "Updated memory content.",
    "metadata": {"updated_at": "2026-10-08"}
  }'
```

---

## DELETE /v1/store/memories/{memory_id}

Delete a single memory record by ID. Requires `store:delete` permission.

The request body is optional and carries only `config` and `options`. A `memory_id` that is empty or whitespace-only returns `422`.

**Response (200 OK):**

```json
{
  "data": {
    "success": true,
    "data": null
  },
  "metadata": {
    "request_id": "req_xyz",
    "timestamp": "2026-10-08T10:30:00Z",
    "message": "Memory deleted successfully"
  }
}
```

**Error codes:**

- `404` Memory not found, or outside the caller's reach
- `422` Unprocessable Entity: `memory_id` is empty or whitespace-only

**Example:**

```bash
curl -X DELETE http://localhost:8000/v1/store/memories/mem_abc123 \
  -H "Authorization: Bearer <token>"
```

---

## POST /v1/store/memories/forget

Delete the caller's memories matching all the given filters; with none, every memory of the caller. Requires `store:delete` permission.

**Request body:**

```json
{
  "memory_type": "episodic",
  "category": "preference",
  "filters": {"source": "chat"},
  "config": {}
}
```

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `memory_type` | string | no | Restrict deletion to this memory type (same values as when storing) |
| `category` | string | no | Restrict deletion to this category |
| `filters` | object | no | Additional filters. With `PgVectorStore`, keys `user_id` and tenant columns are refused (422). See [Filters](/docs/serve/security/tenancy#tenant-data) |

**Response (200 OK):**

```json
{
  "data": {
    "success": true,
    "data": null
  },
  "metadata": {
    "request_id": "req_xyz",
    "timestamp": "2026-10-08T10:30:00Z",
    "message": "Memories removed successfully"
  }
}
```

**Example:**

```bash
curl -X POST http://localhost:8000/v1/store/memories/forget \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "category": "old_session",
    "config": {}
  }'
```

---

## Memory object fields

Search, list and get return memory objects with these fields. `score` is a relevance score for search and `0.0` for list and get.

| Field | Type | Description |
| --- | --- | --- |
| `id` | string | Memory identifier, used as `memory_id` in the other endpoints |
| `content` | string | Memory text |
| `score` | float | Similarity or relevance score |
| `memory_type` | string | Memory classification |
| `metadata` | object | Client metadata plus backend fields such as `category` |
| `user_id` | string or null | Owning user |
| `thread_id` | string or null | Thread the memory came from, if any |
| `timestamp` | string or null | Creation time |
| `origin` | string or null | Who wrote it: `user`, `agent`, `tool` or `system`. `null` is unknown. Memories written through this API are always `user` |
| `expires_at` | string or null | Expiry time, or `null` when the memory never expires |

Client `metadata` keys the store owns (such as `user_id`, `memory_id`, `origin`, `expires_at`) are dropped on store and update.

Expired memories are hidden from search, list and get. See [Memory origin and expiry](/docs/build/memory#memory-origin-and-expiry).

## Permissions

| Operation | Required permission |
| --- | --- |
| Store, update | `store:write` |
| Search, get, list | `store:read` |
| Delete, forget | `store:delete` |

Any endpoint answers `503` when no store is configured. See [Authentication and authorization](/docs/serve/security/auth).

<a id="files"></a>

## File upload endpoints

The file endpoints upload images, audio and documents to the 10xGraph server and return a `file_id` you reference from graph messages. Each file belongs to its uploader; reads check the caller's reach.

Base path: `/v1/files`. Every route needs authentication when `auth` is configured (see [Authentication](/docs/serve/security/auth)), and JSON responses use the standard envelope described in [REST API conventions](/docs/reference/rest-api/overview). For task-oriented guidance see [Files and multimodal on the server](/docs/serve/call-your-agent#files) and [Files and multimodal in the client](/docs/client/media).

| Method and path | Permission | Purpose |
| --- | --- | --- |
| `POST /v1/files/upload` | `files:upload` | Upload a file, receive a `file_id`. |
| `GET /v1/files` | `files:read` | List your files, newest first. |
| `GET /v1/files/{file_id}` | `files:read` | Download the raw bytes. |
| `GET /v1/files/{file_id}/info` | `files:read` | Read metadata only. |
| `GET /v1/files/{file_id}/url` | `files:read` | Get a direct access URL. |
| `DELETE /v1/files/{file_id}` | `files:delete` | Delete a file. |
| `GET /v1/config/multimodal` | `config:read` | Read the server's media settings; see [Config](/docs/reference/rest-api/overview#configuration-endpoints). |

### POST /v1/files/upload

Uploads one file as `multipart/form-data` and returns its `file_id`, size and type.

**Request:** `Content-Type: multipart/form-data`

| Field | Type | Description |
| --- | --- | --- |
| `file` | binary | The file to upload (required, must have a filename) |

**Accepted types:** types are restricted by `MEDIA_ALLOWED_CONTENT_TYPES` (empty allows all; a rejected type is `415`). The first bytes are checked against the declared type for common image, audio, video, PDF and Office formats (`415` `file content does not match <type>`).

**Size limit:** `MEDIA_MAX_SIZE_MB` (environment variable, default `25.0` MB). Exceeding it returns `413`.

**Example:**

```bash
curl -X POST http://127.0.0.1:8000/v1/files/upload \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@photo.jpg"
```

**Response:**

```json
{
  "data": {
    "file_id": "f_abc123",
    "mime_type": "image/jpeg",
    "size_bytes": 24576,
    "filename": "photo.jpg",
    "extracted_text": null,
    "url": "/v1/files/f_abc123",
    "direct_url": null,
    "direct_url_expires_at": null
  },
  "metadata": {"request_id": "...", "timestamp": "...", "message": "OK"}
}
```

| Field | Description |
| --- | --- |
| `file_id` | Opaque storage key. Reference this from message content blocks. |
| `mime_type` | The content type the server recorded. |
| `size_bytes` | Stored size in bytes. |
| `filename` | The uploaded filename, cleaned to a safe base name (at most 255 characters, `unnamed` if nothing is left). |
| `extracted_text` | Extracted document text, when `DOCUMENT_HANDLING=extract_text` and the type is extractable. `null` otherwise. |
| `url` | API-relative retrieval path. |
| `direct_url` | Signed direct URL, when the storage backend can produce one. |
| `direct_url_expires_at` | Expiry of the signed URL as a Unix timestamp. |

The uploader is recorded as the file's owner. A file outside the caller's reach returns `404`.

---

### GET /v1/files

Lists the files the caller uploaded, newest first. Files with no recorded owner are not listed. With auth off there is no user, so every file is listed.

| Query parameter | Default | Description |
| --- | --- | --- |
| `limit` | `50` | Page size, 1 to 200. |
| `offset` | `0` | Files to skip. |

The response `data` has `files` (each with `file_id`, `filename`, `mime_type`, `size_bytes`, `url`, `created_at`), `has_more`, `offset` and `limit`.

Answers `501` when the media store cannot enumerate its files. Files with no recorded owner are not listed.

---

### GET /v1/files/{file_id}

Returns the raw bytes of a stored file with its recorded `Content-Type`. Types that could run script in a browser (HTML, XML, SVG, JavaScript) are served as `application/octet-stream` downloads with `Content-Disposition: attachment`.

**Inline types** (served with `Content-Disposition: inline`): `image/png`, `image/jpeg`, `image/gif`, `image/webp`, `image/avif`, `image/bmp`, `application/pdf`, `text/plain`, and any `audio/*` or `video/*` type. Other types are sent as attachments.

**Example:**

```bash
curl http://127.0.0.1:8000/v1/files/f_abc123 --output photo.jpg
```

**Errors:** `404` if the file does not exist or is outside the caller's reach.

---

### GET /v1/files/{file_id}/info

Returns the metadata of a file without downloading its bytes.

**Response:**

```json
{
  "data": {
    "file_id": "f_abc123",
    "mime_type": "image/jpeg",
    "size_bytes": 24576,
    "filename": "photo.jpg",
    "extracted_text": null,
    "direct_url": null,
    "direct_url_expires_at": null
  },
  "metadata": {"request_id": "...", "timestamp": "...", "message": "OK"}
}
```

| Field | Description |
| --- | --- |
| `file_id` | The requested file ID. |
| `mime_type` | The content type the server recorded. |
| `size_bytes` | Stored size in bytes. |
| `filename` | Original filename. |
| `extracted_text` | Extracted document text if enabled, otherwise `null`. |
| `direct_url` | Signed direct URL for the storage backend, if available. |
| `direct_url_expires_at` | Expiry of the signed URL as a Unix timestamp. |

**Errors:** `404` if the file does not exist or is outside the caller's reach.

---

### GET /v1/files/{file_id}/url

Returns a URL for fetching the file. With a cloud storage backend this is a signed URL that bypasses the API server; otherwise it is the API-relative path `/v1/files/{file_id}`. Use it when a consumer needs a URL instead of a `file_id`.

**Response:**

```json
{
  "data": {
    "file_id": "f_abc123",
    "url": "https://storage.example.com/10xgraph-media/f_abc123?...",
    "expires_at": 1728427200,
    "mime_type": "image/jpeg"
  },
  "metadata": {"request_id": "...", "timestamp": "...", "message": "OK"}
}
```

| Field | Description |
| --- | --- |
| `file_id` | The requested file ID. |
| `url` | Direct URL to the file (signed if cloud storage, API-relative if local). |
| `expires_at` | Expiry of the signed URL as a Unix timestamp in seconds. `null` when no signed URL exists. Signed URLs live `MEDIA_SIGNED_URL_TTL_SECONDS` (default 3600). |
| `mime_type` | The content type of the file. |

**Errors:** `404` if the file does not exist or is outside the caller's reach.

---

### Using a file_id in a message

Reference an uploaded file in a message with `{"type": "image", "media": {"kind": "file_id", "file_id": "...", "mime_type": "..."}}`; see [Files and multimodal](/docs/serve/call-your-agent#files).

---

### Error responses

Uploads fail with `400`, `403`, `413`, `415` or `422`; reads fail with `404`. A missing permission returns the standard authorization error (see [Authentication](/docs/serve/security/auth)).

| Status | Description |
| --- | --- |
| `400` | Missing filename or empty file. |
| `403` | The authenticated user has no tenant value for files (checkpointer declares tenant columns). |
| `422` | The multipart body has no `file` part, or more than one. Auth is checked before the body is parsed, so an unauthenticated request never gets this far. |
| `422` | With `DOCUMENT_HANDLING=extract_text` (the default), the server lacks the `media` extra. The message names it (`pip install "10xgraph-api[media]"`) and says to set `DOCUMENT_HANDLING` to `pass_raw` or `skip` instead. |
| `413` | File exceeds `MEDIA_MAX_SIZE_MB` (or the media service rejects its size). The same status answers an image over `MEDIA_MAX_IMAGE_PIXELS`, a PDF over `MEDIA_MAX_PDF_MB` or `MEDIA_MAX_PDF_PAGES`, and an upload past the per-user quota (`MEDIA_MAX_FILES_PER_USER`, `MEDIA_MAX_USER_STORAGE_MB`). |
| `415` | Content type not allowed by `MEDIA_ALLOWED_CONTENT_TYPES`. |
| `404` | `file_id` not found or outside the caller's reach. |
| `501` | `GET /v1/files` on a media store that cannot list its files. |

---

### DELETE /v1/files/{file_id}

Deletes a stored file and its metadata. The uploader, or a caller whose reach (`tenant` or `all`) covers the file, can delete it.

**Example:**

```bash
curl -X DELETE http://127.0.0.1:8000/v1/files/f_abc123 \
  -H "Authorization: Bearer $TOKEN"
```

**Response:**

```json
{
  "data": {"file_id": "f_abc123", "deleted": true},
  "metadata": {"request_id": "...", "timestamp": "...", "message": "OK"}
}
```

**Errors:** `404` if the file does not exist or is outside the caller's reach.

---

### Permissions

`MEDIA_REQUIRE_OWNER=true` (default on in production) also denies files that have no recorded owner. See [Environment variables](/docs/reference/api-cli/configuration#environment-variables).

## Related pages

- [Use the memory store](/docs/build/memory#set-up-a-store) for a task walkthrough.
- [Memory stores (Python)](/docs/reference/python/memory-stores) for the `BaseStore` API behind these routes.
- [Memory API (client)](/docs/reference/client/data#memory) for the TypeScript wrappers.
