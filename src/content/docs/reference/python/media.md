---
title: "Media and realtime audio"
seoTitle: "Media and realtime API reference (Python)"
description: "Handle images, audio, video and documents in messages with media offload, and run live audio sessions with AudioAgent, arealtime() and RealtimeConfig."
section: "Reference"
group: "Python library"
order: 230
label: Media
updated: "2026-12-23"
faq:
  - q: "When should I offload media to a store?"
    a: "Use MediaOffloadPolicy.THRESHOLD (the default of ensure_media_offloaded) when messages may contain base64 blobs larger than 50,000 bytes. It replaces them with small references so messages and checkpoints stay lean."
  - q: "Does the framework validate MIME types?"
    a: "MediaProcessor.validate_image checks an image against the allowed MIME types and size limit in MultimodalConfig. It trusts the declared type, so use validate_magic_bytes to check that file content matches the claimed type."
  - q: "How do I avoid re-uploading the same image to Google?"
    a: "Pass a ProviderMediaCache to upload_to_google_file_api. The cache keys references by the SHA-256 hash of the file bytes, so identical content is uploaded once."
---

The `tenxgraph.storage.media` module handles images, audio, video, and documents in messages. It offloads large base64 blobs to a media store as `graph://media/{key}` references, validates and processes images with Pillow, caches provider file uploads, and checks uploads for safety. See [Send media to a model](/docs/build/media#send-media) for a walkthrough.

The [realtime audio](#realtime) section covers live audio-to-audio sessions with `AudioAgent` and `arealtime()`.

## On this page

- [Import paths](#import-paths)
- [`MediaOffloadPolicy`](#mediaoffloadpolicy)
- [`ensure_media_offloaded`](#ensure_media_offloaded)
- [`BaseMediaStore`](#basemediastore)
- [`MediaProcessor`](#mediaprocessor)
- [`ProviderMediaCache`](#providermediacache)
- [`upload_to_google_file_api`](#upload_to_google_file_api)
- [`should_use_google_file_api`](#should_use_google_file_api)
- [OpenAI file helpers](#openai-file-helpers)
- [`MultimodalConfig`](#multimodalconfig)
- [`MediaRefResolver`](#mediarefresolver)
- [Security helpers](#security-helpers)
- [Common patterns](#common-patterns)
- [Realtime audio sessions](#realtime)
- [Common errors](#common-errors)

## Import paths

Almost everything is exported from `tenxgraph.storage.media`. `upload_to_google_file_api` is not re-exported there and is imported from `tenxgraph.storage.media.provider_media`.

```python
from tenxgraph.storage.media import (
    # Offloading and storage
    MediaOffloadPolicy, ensure_media_offloaded, BaseMediaStore,
    InMemoryMediaStore, LocalFileMediaStore, CloudMediaStore,
    # Image processing (requires Pillow)
    MediaProcessor,
    # Provider helpers
    ProviderMediaCache, should_use_google_file_api, GOOGLE_INLINE_THRESHOLD,
    create_openai_file_attachment, create_openai_file_search_tool,
    # Resolving references
    MediaRefResolver,
    # Configuration
    MultimodalConfig, ImageHandling, DocumentHandling,
    # Security
    validate_magic_bytes, sanitize_filename, enforce_file_size,
)
from tenxgraph.storage.media.provider_media import upload_to_google_file_api
```

---

## `MediaOffloadPolicy`

A string enum that controls when inline base64 data is offloaded to a `BaseMediaStore`.

```python
from tenxgraph.storage.media import MediaOffloadPolicy

policy = MediaOffloadPolicy.THRESHOLD  # Default
```

| Value | Description |
|---|---|
| `NEVER` | Never offload. All `data_base64` content stays inline. Use for unit tests. |
| `THRESHOLD` | Offload only when decoded blob exceeds `max_inline_bytes`. Default and recommended for production. |
| `ALWAYS` | Always offload every inline `data_base64` blob, regardless of size. |

---

## `ensure_media_offloaded`

```python
async def ensure_media_offloaded(message, store, policy=MediaOffloadPolicy.THRESHOLD, max_inline_bytes=50_000) -> Message
```

```python
message = await ensure_media_offloaded(
    message=my_message,
    store=media_store,
    policy=MediaOffloadPolicy.THRESHOLD,
    max_inline_bytes=50_000,
)
```

Inspects `ImageBlock`, `AudioBlock`, `VideoBlock`, and `DocumentBlock` entries in a message. For any block with `media.kind == "data"` and `media.data_base64`, this function decodes the base64, uploads it to the store, and replaces the block's media with a `graph://media/{key}` reference that keeps `filename`, `width`, `height`, `duration_ms` and sets `size_bytes`. The decoded size is estimated from the base64 length. The message is mutated in place and also returned. With `NEVER` it returns immediately.

**Parameters:**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `message` | `Message` | required | Message to inspect and modify. |
| `store` | `BaseMediaStore` | required | Store to upload offloaded blobs. |
| `policy` | `MediaOffloadPolicy` | `THRESHOLD` | When to offload. |
| `max_inline_bytes` | `int` | `50_000` | Decoded size threshold for `THRESHOLD` policy. |

**Returns:** The (possibly mutated) `Message`.

**Example:**

```python title="offload_example.py"
import asyncio
import base64

from tenxgraph.core.state import ImageBlock, MediaRef, Message, TextBlock
from tenxgraph.storage.media import LocalFileMediaStore, MediaOffloadPolicy, ensure_media_offloaded

store = LocalFileMediaStore(base_dir="./media")

# Create a message with inline image data
with open("photo.jpg", "rb") as f:
    b64_data = base64.b64encode(f.read()).decode()

msg = Message(
    role="user",
    content=[
        TextBlock(text="Describe this image"),
        ImageBlock(media=MediaRef(kind="data", data_base64=b64_data, mime_type="image/jpeg")),
    ],
)

# Offload the image if it is large
async def main() -> None:
    offloaded = await ensure_media_offloaded(msg, store, policy=MediaOffloadPolicy.THRESHOLD)
    # For a large image, offloaded.content[1].media is now a graph://media/{key} reference
    print(offloaded.content[1].media.kind, offloaded.content[1].media.url)


asyncio.run(main())
```

---

## `BaseMediaStore`

Abstract interface for media storage backends. Subclasses must implement four async methods. `get_metadata`, `get_direct_url` and `to_media_ref` have default implementations.

| Method | Abstract | Description |
|---|---|---|
| `store(data, mime_type, metadata=None) -> str` | yes | Store bytes and return an opaque storage key. |
| `retrieve(storage_key) -> tuple[bytes, str]` | yes | Return bytes and MIME type. Raises `KeyError` if missing. |
| `delete(storage_key) -> bool` | yes | Returns `True` if deleted. |
| `exists(storage_key) -> bool` | yes | Whether the key exists. |
| `get_metadata(storage_key) -> dict \| None` | no | Returns `mime_type` and `size_bytes`; the default reads the blob. |
| `get_direct_url(storage_key, mime_type=None, expiration=3600) -> str \| None` | no | Signed URL if the store supports it; default returns `None`. `CloudMediaStore` takes the file extension from the stored metadata and ignores the caller's `mime_type`. Its signed-URL downloads use a 10 s connect and 60 s idle timeout. |
| `modify_metadata(storage_key, fn) -> bool` | no | Reads the metadata, applies `fn` (a plain function that returns the `update_metadata` updates, or `None`) and writes the result as one step. Use it when the new value depends on the old one, such as appending a thread link. Atomic on the local and in-memory stores (the local store also holds a `flock` on `{base_dir}/.meta.lock`, POSIX only). The cloud store re-reads right before the upload and retries up to 5 times, which leaves a small window. The default is `get_metadata` plus `update_metadata` and is not atomic. Returns `False` when the key does not exist. |
| `list_keys_for_owner(owner_id) -> list[str]` | no | Keys whose metadata records `owner_id` as owner. The default filters `list_keys`. `CloudMediaStore` overrides it with a per-owner index object, so it works on S3 and GCS; files stored before 1.0 or with no owner are not in the index. |
| `to_media_ref(storage_key, mime_type, **kwargs) -> MediaRef` | no | Builds a `MediaRef` with a `graph://media/{key}` URL. |

```python
from tenxgraph.storage.media import BaseMediaStore, LocalFileMediaStore, InMemoryMediaStore, CloudMediaStore
```

### Implementations

| Class | Backend | Use case |
|---|---|---|
| `InMemoryMediaStore` | Process memory | Development and tests; data lost on restart. |
| `LocalFileMediaStore` | Local filesystem | Single-server setups. `LocalFileMediaStore(base_dir="./agentflow_media")` is the default directory. |
| `CloudMediaStore` | Cloud object storage via `cloud-storage-manager` | Production. `CloudMediaStore(storage, prefix="10xgraph-media")` takes a `BaseCloudStorage` instance; requires the `cloud-storage` extra. |

All three are re-exported from `tenxgraph.storage.media`.

### Wiring into a graph

```python
from tenxgraph.storage.media import LocalFileMediaStore

media_store = LocalFileMediaStore(base_dir="./media_uploads")

app = graph.compile(
    checkpointer=my_checkpointer,
    media_store=media_store,
)
```

`compile(media_store=...)` registers the store in the graph's dependency container as `BaseMediaStore`, so nodes and the API server can retrieve it. Offloading itself is done by calling `ensure_media_offloaded()` (shown above) on the messages you want to slim down. Once a message holds a `graph://media/{key}` reference, the checkpointer stores that small reference instead of the binary blob.

---

## `MediaProcessor`

Validates and optionally resizes images before they enter the pipeline. Requires Pillow (`pip install "10xgraph[images]"`) for resizing, orientation, thumbnails and format conversion; validation works without it.

```python
from tenxgraph.storage.media import MediaProcessor, MultimodalConfig
from tenxgraph.core.state import ImageBlock

config = MultimodalConfig(
    max_image_size_mb=10.0,
    max_image_dimension=2048,
    supported_image_types={"image/jpeg", "image/png", "image/webp", "image/gif"},
)
processor = MediaProcessor(config=config)
```

**Constructor:**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `config` | `MultimodalConfig \| None` | `None` | Configuration for size, dimension, and type limits. Defaults to `MultimodalConfig()`. |

**Methods:**

### `validate_image(block: ImageBlock) -> None`

Validate an `ImageBlock` against the allowed MIME types (a missing MIME type is treated as `image/png`) and the size limit, using `size_bytes` when set and the approximate decoded size for inline data. Raises `ValueError` if validation fails.

```python
try:
    processor.validate_image(block)
except ValueError as e:
    print(f"Invalid image: {e}")
```

### `resize_image(block: ImageBlock) -> ImageBlock`

Resize an inline base64 image if either dimension exceeds `max_image_dimension`. Returns the original block unchanged if Pillow is unavailable, the image is a URL/file_id reference, or dimensions are within limits. Requires Pillow.

```python
resized_block = processor.resize_image(block)
```

### `process(block: ImageBlock) -> ImageBlock`

Validate and resize in one call. Convenience method equivalent to `validate_image()` then `resize_image()`.

```python
block = processor.process(block)
```

### `fix_orientation(block: ImageBlock) -> ImageBlock`

Apply EXIF orientation to an inline image (common with phone camera uploads). Reads the EXIF Orientation tag and transposes the pixel data, then strips the tag. Only JPEG and TIFF images are checked. Returns the original block if Pillow is unavailable, the image is not inline, or there is no EXIF rotation. Requires Pillow.

```python
block = processor.fix_orientation(block)
```

### `full_process(block: ImageBlock) -> ImageBlock`

Full pipeline: validate, fix EXIF orientation, then resize. Use this when incoming images may have rotation metadata.

```python
block = processor.full_process(block)
```

### `generate_thumbnail(block: ImageBlock, max_dim: int = 256) -> ImageBlock`

Create a JPEG thumbnail (quality 80) of an inline image. Returns the original block if Pillow is unavailable, the image is a URL/file_id reference, or both sides are already within `max_dim`.

```python
thumb = processor.generate_thumbnail(block, max_dim=128)
```

### `optimize_image(block: ImageBlock, target_format: str = "JPEG", quality: int = 85) -> ImageBlock`

Convert and compress an inline image to a target format. Useful for normalising uploads to a single format. `target_format` is a Pillow format name such as `"JPEG"`, `"PNG"` or `"WEBP"`; `quality` (1-100) affects lossy formats. Returns the original block if Pillow is unavailable.

```python
optimized = processor.optimize_image(block, target_format="WEBP", quality=80)
```

---

## `ProviderMediaCache`

Content-addressed cache mapping file hashes to provider file references. Prevents re-uploading identical binary content to Google, OpenAI, or other providers. Reads are safe from multiple threads; writes use a plain in-memory dict and are not synchronized.

```python
from tenxgraph.storage.media import ProviderMediaCache

cache = ProviderMediaCache(max_entries=1000)
key = ProviderMediaCache.content_key(b"example bytes")
cache.put("google", key, "files/abc123")  # any reference object
print(cache.get("google", key))  # files/abc123
```

**Constructor:**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `max_entries` | `int` | `1000` | Maximum entries per provider before simple eviction. |

**Methods:**

### `content_key(data: bytes) -> str` (static)

Compute a content-addressed key using SHA-256 hex digest.

```python
key = ProviderMediaCache.content_key(file_bytes)
```

### `get(provider: str, key: str) -> Any | None`

Look up a cached provider file reference. Returns `None` if not found.

```python
ref = cache.get("google", key)
```

### `put(provider: str, key: str, reference: Any) -> None`

Store a provider file reference. If the provider bucket holds `max_entries`, the oldest entry is evicted first.

```python
cache.put("google", key, upload_result)
```

### `clear(provider: str | None = None) -> None`

Clear cached references for a specific provider (or all if `provider=None`).

```python
cache.clear("google")  # Clear Google cache
cache.clear()  # Clear all
```

---

## `upload_to_google_file_api`

Upload a file to Google's File API and return a `types.Part` reference built from the uploaded file URI. If `cache` already holds the content, returns the cached reference without uploading. Requires the `google-genai` extra. All arguments after `mime_type` are keyword-only.

```python title="google_upload.py"
import asyncio

from tenxgraph.storage.media import ProviderMediaCache
from tenxgraph.storage.media.provider_media import upload_to_google_file_api

cache = ProviderMediaCache()


async def main() -> None:
    with open("photo.jpg", "rb") as f:
        file_bytes = f.read()
    # Requires Google credentials in the environment for google.genai.Client()
    part = await upload_to_google_file_api(
        file_bytes,
        "image/jpeg",
        display_name="photo.jpg",
        cache=cache,
    )
    # part is a google.genai.types.Part referencing the uploaded file
    print(part)


asyncio.run(main())
```

**Parameters:**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `data` | `bytes` | required | Raw file bytes. |
| `mime_type` | `str` | required | MIME type of the file. |
| `display_name` | `str \| None` | `None` | Display name for the upload. `"upload"` is used when omitted. |
| `cache` | `ProviderMediaCache \| None` | `None` | Optional cache to avoid re-uploading the same content. |
| `client` | `Any \| None` | `None` | Optional `google.genai.Client` instance; a default is created if omitted. |

**Returns:** A `google.genai.types.Part` referencing the uploaded file.

---

## `should_use_google_file_api`

Check whether a file size exceeds `GOOGLE_INLINE_THRESHOLD` (20 MB, exported from the same module). Returns `True` if the file should be uploaded via the File API instead of sent inline.

```python
from tenxgraph.storage.media import should_use_google_file_api

print(should_use_google_file_api(25 * 1024 * 1024))  # True
print(should_use_google_file_api(1024))  # False
```

**Parameters:**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `data_size` | `int` | required | File size in bytes. |

**Returns:** `True` if size is greater than 20 MB (20 * 1024 * 1024 bytes), `False` otherwise.

---

## OpenAI file helpers

Build request fragments for OpenAI's Files API and file_search tool.

### `create_openai_file_search_tool`

**Deprecated.** This helper does not work and is removed in 2.0. It ignores `file_ids`, always returns an empty `vector_store_ids` list, and emits a `DeprecationWarning`. Build the `file_search` tool dict yourself with your own vector store ids.

```python
from tenxgraph.storage.media import create_openai_file_search_tool

tool = create_openai_file_search_tool(["file-abc123", "file-xyz789"])
print(tool)
# {"type": "file_search", "file_search": {"vector_store_ids": []}}
```

**Parameters:**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `file_ids` | `list[str]` | required | OpenAI file IDs (from `client.files.create()`). |

**Returns:** A tool dict for OpenAI's `tools` parameter. The current implementation does not use `file_ids`: it always returns an empty `vector_store_ids` list.

### `create_openai_file_attachment`

Create a message attachment referencing an uploaded OpenAI file.

```python
from tenxgraph.storage.media import create_openai_file_attachment

attachment = create_openai_file_attachment("file-abc123", tools=["file_search"])
print(attachment)
# {"file_id": "file-abc123", "tools": [{"type": "file_search"}]}
```

**Parameters:**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `file_id` | `str` | required | The OpenAI file ID. |
| `tools` | `list[str] \| None` | `["file_search"]` | Tools to associate with this file. |

**Returns:** An attachment dict for OpenAI's `attachments` parameter.

---

## `MultimodalConfig`

Per-agent configuration for how media is validated and delivered to the provider.

```python
from tenxgraph.core.graph import Agent
from tenxgraph.storage.media import MultimodalConfig

config = MultimodalConfig(
    max_image_dimension=2048,
    max_image_size_mb=10.0,
)
agent = Agent(model="gpt-4o", multimodal_config=config)
```

| Field | Type | Default | Description |
|---|---|---|---|
| `image_handling` | `ImageHandling` | `BASE64` | Deprecated, no effect, removed in 2.0. Setting a non-default value emits a `DeprecationWarning`. |
| `document_handling` | `DocumentHandling` | `EXTRACT_TEXT` | Deprecated, no effect, removed in 2.0. Setting a non-default value emits a `DeprecationWarning`. |
| `max_image_size_mb` | `float` | `10.0` | Maximum accepted image size in megabytes. |
| `max_image_dimension` | `int` | `2048` | Images are resized when either dimension exceeds this. |
| `supported_image_types` | `set[str]` | `{"image/jpeg", "image/png", "image/webp", "image/gif"}` | Allowed image MIME types. |
| `supported_doc_types` | `set[str]` | `{"application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}` | Deprecated, no effect, removed in 2.0. Setting a non-default value emits a `DeprecationWarning`. |

Offload behavior is not configured here. It is driven by `MediaOffloadPolicy` and the `media_store` passed to `graph.compile()`.

---

## `MediaRefResolver`

Resolves `MediaRef` objects into concrete content parts that providers expect. Fetches `graph://media/{key}` references from the media store and can generate signed direct URLs instead of re-uploading bytes on every turn.

```python
from tenxgraph.storage.media import MediaRefResolver

resolver = MediaRefResolver(media_store=media_store)

# Optional: cache signed URLs in a shared backend (any cache object you provide)
resolver = resolver.with_cache(
    cache_backend=my_cache,
    expiration_seconds=3600,
    refresh_buffer_seconds=60,
)

part = await resolver.resolve_for_openai(media_ref, model="gpt-4o")
```

**Constructor:**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `media_store` | `BaseMediaStore \| None` | `None` | Store to resolve `graph://media/{key}` references. Required for internal references. |
| `cache_backend` | `Any \| None` | `None` | Optional cache (e.g., Redis) for generated signed URLs. |
| `direct_url_expiration_seconds` | `int` | `3600` | Lifetime of a generated signed URL in seconds. |
| `direct_url_refresh_buffer_seconds` | `int` | `60` | Regenerate a cached URL this many seconds before it expires. |

**Methods:**

### `with_cache(cache_backend: Any, expiration_seconds: int = 3600, refresh_buffer_seconds: int = 60) -> MediaRefResolver`

Attach or update a shared cache backend for signed URLs. Mutates the resolver and returns `self` for chaining.

```python
resolver = resolver.with_cache(my_cache, expiration_seconds=7200)
```

### `resolve_for_openai(ref: MediaRef, model: str | None = None) -> dict[str, Any]`

Convert a `MediaRef` to an OpenAI-style content part. If `model` is provided, checks the capability matrix and raises `UnsupportedMediaInputError` for text-only models.

**Returns:** A dict like `{"type": "image_url", "image_url": {"url": "..."}}`

### `resolve_for_google(ref: MediaRef, model: str | None = None) -> Any`

Convert a `MediaRef` to a `google.genai.types.Part`. Same capability check as `resolve_for_openai` when `model` is given. Requires the `google-genai` extra.

---

## Security helpers

Validate file content, sanitize filenames, and enforce size limits.

### `validate_magic_bytes`

Check that raw file bytes match the claimed MIME type using magic bytes (file signatures). The MIME type is lowercased and its parameters are dropped, so `IMAGE/PNG; x=1` is checked as `image/png`. These types are checked:

- Images: `image/png`, `image/jpeg` and `image/jpg`, `image/gif`, `image/webp`, `image/bmp`, `image/tiff`, `image/x-icon` and `image/vnd.microsoft.icon`.
- `application/pdf`: the `%PDF-` header may sit anywhere in the first 1 KiB.
- ZIP and Office Open XML (`application/zip`, and the `.docx`, `.xlsx` and `.pptx` types): a ZIP signature.
- Old Office (`application/msword`, `application/vnd.ms-excel`, `application/vnd.ms-powerpoint`): an OLE signature.
- Audio: `audio/mpeg` and `audio/mp3` (an ID3 tag or an MPEG frame sync), `audio/wav`, `audio/x-wav` and `audio/wave` (RIFF WAVE), `audio/ogg`, `video/ogg` and `application/ogg` (OggS), `audio/flac` and `audio/x-flac`.
- MP4 and M4A (`video/mp4`, `audio/mp4`, `audio/x-m4a`): an `ftyp` box.
- WebM (`video/webm`, `audio/webm`): an EBML header.

```python
from tenxgraph.storage.media import validate_magic_bytes

with open("photo.jpg", "rb") as f:
    data = f.read()

if not validate_magic_bytes(data, "image/jpeg"):
    raise ValueError("File is not actually a JPEG")
```

**Parameters:**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `data` | `bytes` | required | Raw file bytes (the first KiB is enough). |
| `claimed_mime` | `str` | required | The MIME type the uploader claims. |

**Returns:** `True` if magic bytes match or the MIME type has no known signature (plain text, CSV, JSON and other types pass); `False` if data is empty or bytes contradict the claim.

### `sanitize_filename`

Sanitize a user-provided filename for safe filesystem storage. The rules:

- Normalizes Unicode (NFC).
- Keeps only the base name, the part after the last `/` or `\`. A Windows path works on Linux too.
- Removes `..`.
- Removes control characters (C0 and C1), the zero-width characters U+200B to U+200F, the line and paragraph separators and bidi controls U+2028 to U+202E, U+2060, U+2066 to U+2069, U+FEFF, and the characters `<>:"/\|?*`.
- Strips leading and trailing spaces and dots.
- Returns `"unnamed"` if nothing is left.
- Truncates to 255 characters, keeping the extension.

```python
from tenxgraph.storage.media import sanitize_filename

print(sanitize_filename("../../etc/passwd"))  # passwd
print(sanitize_filename("photo (1).jpg"))  # photo (1).jpg
print(sanitize_filename(""))  # unnamed
```

**Parameters:**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `filename` | `str` | required | Raw filename from user upload. |

**Returns:** A safe filename string.

### `enforce_file_size`

Raise `ValueError` if data exceeds the size limit.

```python
from tenxgraph.storage.media import enforce_file_size

with open("large_file.zip", "rb") as f:
    data = f.read()

try:
    enforce_file_size(data, max_mb=100.0)
except ValueError as e:
    print(f"File too large: {e}")
```

**Parameters:**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `data` | `bytes` | required | Raw file bytes. |
| `max_mb` | `float` | required | Maximum allowed size in megabytes. |

**Raises:** `ValueError` if data size exceeds the limit.

---

## Common patterns

### Validate and offload an image message

Validate each image block, then offload large blobs to a store so the message stays small.

```python title="validate_and_offload.py"
from tenxgraph.core.state import ImageBlock, Message
from tenxgraph.storage.media import (
    LocalFileMediaStore,
    MediaOffloadPolicy,
    MediaProcessor,
    MultimodalConfig,
    ensure_media_offloaded,
)

processor = MediaProcessor(config=MultimodalConfig())
store = LocalFileMediaStore(base_dir="./media")


async def prepare(msg: Message) -> Message:
    # Raises ValueError for unsupported types or oversized images
    for block in msg.content:
        if isinstance(block, ImageBlock):
            processor.validate_image(block)
    return await ensure_media_offloaded(msg, store, policy=MediaOffloadPolicy.THRESHOLD)
```

### Cache Google uploads

`upload_to_google_file_api` checks the cache itself, so passing `cache=` is enough.

```python title="cached_google_upload.py"
from tenxgraph.storage.media import ProviderMediaCache, should_use_google_file_api
from tenxgraph.storage.media.provider_media import upload_to_google_file_api

cache = ProviderMediaCache()


async def google_part(file_bytes: bytes, mime_type: str):
    if should_use_google_file_api(len(file_bytes)):
        # Large file: upload once, reuse the reference for identical bytes
        return await upload_to_google_file_api(file_bytes, mime_type, cache=cache)
    return None  # small file: send inline instead
```

### Validate and sanitize uploads

Check content type, size and filename before storing an upload.

```python title="safe_upload.py"
from tenxgraph.storage.media import (
    BaseMediaStore,
    enforce_file_size,
    sanitize_filename,
    validate_magic_bytes,
)


async def safe_upload(store: BaseMediaStore, filename: str, data: bytes, claimed_mime: str) -> str:
    if not validate_magic_bytes(data, claimed_mime):
        raise ValueError(f"Magic bytes do not match {claimed_mime}")
    enforce_file_size(data, max_mb=50.0)
    safe_name = sanitize_filename(filename)
    # Returns the storage key; keep the sanitized name in metadata
    return await store.store(data, claimed_mime, metadata={"filename": safe_name})
```

---

<a id="realtime"></a>

## Realtime audio sessions

This section is the Python API reference for live audio-to-audio sessions backed by Gemini Live: `AudioAgent`, `arealtime()`, `LiveInputQueue`, the config objects, and the `RealtimeEvent` types. Realtime is a separate runtime from `invoke` and `stream`, where the provider drives each turn. Install it with `pip install "10xgraph[realtime]"`. The matching server WebSocket route is covered in [Live WebSocket](/docs/reference/rest-api/graph#live-websocket).

The provider owns the turn loop. 10xGraph adds input queueing, tool dispatch, transcript persistence, and automatic reconnection around it. The provider SDK is imported lazily, so importing `tenxgraph.core.realtime` does not require the extra.

### Import paths

Everything except `AudioAgent` and the sample-rate constants is exported from `tenxgraph.core.realtime`.

```python
from tenxgraph.core.realtime import (
    # Input queue
    LiveInputQueue, LiveInput, LiveInputKind,
    # Config types
    RealtimeConfig, VADConfig, ReconnectConfig,
    # Event union and all event classes
    RealtimeEvent,
    AudioDeltaEvent, InputTranscriptEvent, OutputTranscriptEvent,
    ToolCallEvent, ToolResultEvent, TurnCompleteEvent, InterruptedEvent,
    SessionUpdateEvent, GoAwayEvent, AgentChangedEvent, ErrorEvent,
    # Provider client (Gemini)
    RealtimeClient, GeminiLiveClient, normalize_message,
)

from tenxgraph.prebuilt.agent import AudioAgent
from tenxgraph.core.realtime.base import INPUT_SAMPLE_RATE, OUTPUT_SAMPLE_RATE
```

Audio formats: `INPUT_SAMPLE_RATE = 16000` Hz (PCM16), `OUTPUT_SAMPLE_RATE = 24000` Hz (PCM16).

### AudioAgent

`AudioAgent` is the prebuilt builder for realtime audio-to-audio sessions. It mirrors `ReactAgent`, but wraps a `LiveAgent` as the graph root and is driven by `CompiledGraph.arealtime()` instead of `invoke` or `stream`. Only Gemini Live is supported. For a walkthrough, see [Use realtime audio](/docs/build/media#realtime-audio).

```python title="audio_session.py"
import asyncio

from tenxgraph.core.realtime import LiveInputQueue
from tenxgraph.prebuilt.agent import AudioAgent


def get_time() -> str:
    """Return the current time as a string."""
    from datetime import datetime

    return datetime.now().isoformat(timespec="seconds")


agent = AudioAgent(
    model="gemini-2.5-flash",  # use the Gemini Live model your account has access to
    system_prompt=[{"role": "system", "content": "You are a helpful assistant."}],
    tools=[get_time],
)
app = agent.compile()


async def main() -> None:
    queue = LiveInputQueue()
    queue.send_text("What time is it?")
    queue.close()  # closing the queue ends the session once the provider goes idle

    async for event in app.arealtime(queue, config={"thread_id": "demo"}):
        if event.type == "output_transcript" and event.finished:
            print("Model:", event.text)
        elif event.type == "error":
            print("Error:", event.message)


asyncio.run(main())
```

Set `GEMINI_API_KEY` or `GOOGLE_API_KEY` before running.

#### Constructor

```python
AudioAgent(
    model: str,
    state: StateT | None = None,
    context_manager: BaseContextManager | None = None,
    publisher: BasePublisher | list[BasePublisher] | None = None,
    id_generator: BaseIDGenerator = DefaultIDGenerator(),
    container: Any | None = None,
    *,
    realtime_config: RealtimeConfig | None = None,
    system_prompt: list[dict[str, Any]] | None = None,
    tools: Iterable[Callable] | None = None,
    client: Any = None,
    pass_user_info_to_mcp: bool = False,
    mcp_auth: Any = None,
    skills: SkillConfig | None = None,
    memory: MemoryConfig | None = None,
    realtime_client_factory: Callable[[], RealtimeClient] | None = None,
    live_node_name: str = "LIVE",
    **agent_kwargs: Any,
)
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `model` | str | Required | Gemini Live model name. The provider is detected from the name (an optional `gemini/` prefix works); any provider other than Google raises `ValueError`. |
| `state` | `StateT \| None` | None | Initial `AgentState` subclass instance. |
| `context_manager` | `BaseContextManager \| None` | None | Context trimming or summarization manager. |
| `publisher` | `BasePublisher \| list[BasePublisher] \| None` | None | One publisher or a list of them. |
| `id_generator` | `BaseIDGenerator` | `DefaultIDGenerator()` | ID generator for thread, run, and message IDs. |
| `container` | `Any \| None` | None | InjectQ container for dependency injection isolation. |
| `realtime_config` | `RealtimeConfig \| None` | None | Per-session config overrides; defaults to `RealtimeConfig(model=model)`. |
| `system_prompt` | `list[dict[str, Any]] \| None` | None | System prompt dicts with `role` and `content` keys. |
| `tools` | `Iterable[Callable] \| None` | None | Callable tools advertised to the provider. |
| `client` | `Any \| None` | None | MCP client (fastmcp or mcp module). |
| `pass_user_info_to_mcp` | bool | False | Send the run's user as unsigned MCP request metadata. The server cannot verify it; use it only for a trusted internal server. |
| `mcp_auth` | `Callable[[MCPAuthContext], Awaitable[dict[str, str]]] \| None` | None | Async function returning HTTP headers for each MCP call, such as a short-lived signed token the server verifies. Use it for per-user or per-tenant access control. Needs fastmcp 4.1.7 or later and an HTTP transport. |
| `skills` | `SkillConfig \| None` | None | Dynamic skill injection config. |
| `memory` | `MemoryConfig \| None` | None | Long-term memory config. |
| `realtime_client_factory` | `Callable[[], RealtimeClient] \| None` | None | Custom provider client factory (for testing or pre-auth). |
| `live_node_name` | str | "LIVE" | Name of the internal `LiveAgent` node. |
| `**agent_kwargs` | Any | none | Forwarded to the underlying `LiveAgent`. `api_key`, `use_vertex_ai`, `project` and `location` configure the Gemini client; the rest go to the base agent. |

Returns: an `AudioAgent` instance.

A `ToolNode` is created only if `tools` or `client` is provided. The graph has a single node (named by `live_node_name`) that owns the whole session loop.

For Vertex AI, pass `use_vertex_ai=True` and set `GOOGLE_CLOUD_PROJECT` (or pass `project=`); `GOOGLE_CLOUD_LOCATION` defaults to `us-central1`.

#### compile()

```python
def compile(
    self,
    checkpointer: BaseCheckpointer | None = None,
    store: BaseStore | None = None,
    callback_manager: CallbackManager | None = None,
    shutdown_timeout: float = 30.0,
) -> CompiledGraph
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `checkpointer` | `BaseCheckpointer \| None` | None | Persistence layer for thread state and resumption. |
| `store` | `BaseStore \| None` | None | Long-term memory store. |
| `callback_manager` | `CallbackManager \| None` | None | Lifecycle hooks (on_graph_start, on_turn_end, etc.). |
| `shutdown_timeout` | float | 30.0 | Seconds to wait for graceful shutdown. |

Returns: a `CompiledGraph` ready to drive with `arealtime()` or `realtime()`. Unlike `ReactAgent.compile()`, it does not accept `media_store`, `interrupt_before` or `interrupt_after`. Images and video go frame by frame through `LiveInputQueue.send_image`.


### CompiledGraph.arealtime() / realtime()

`arealtime()` runs a realtime session and yields normalized events. `realtime()` is a synchronous wrapper for code with no running event loop. The session ends when the input queue is closed and the provider goes idle, or on a fatal error. Every `arealtime()` connection runs on its own copy of the `LiveAgent` (made with `LiveAgent.new_session()`), so concurrent sessions on one compiled graph do not share a client, resume handle or transcript buffers.

```python
async def arealtime(
    input_queue: LiveInputQueue,
    config: dict[str, Any] | None = None,
    state: AgentState | None = None,
) -> AsyncIterator[RealtimeEvent]

def realtime(
    input_queue: LiveInputQueue,
    config: dict[str, Any] | None = None,
    state: AgentState | None = None,
) -> Generator[RealtimeEvent]
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `input_queue` | `LiveInputQueue` | Required | Input queue fed by audio/text/control frames. |
| `config` | `dict[str, Any] \| None` | None | Runtime config: `thread_id`, `user_id`, and `realtime`, a dict of `RealtimeConfig` field overrides for this session (unknown keys and `None` values are ignored; the merged result is re-validated). |
| `state` | `AgentState \| None` | None | Initial state. Falls back to the state given to `AudioAgent`, then an empty `AgentState`. |

**Yields:** `RealtimeEvent` objects (audio chunks, transcripts, tool calls, errors).

**Raises:**

- `RuntimeError` if the graph contains no `LiveAgent`, or more than one.
- `RuntimeError` if `realtime()` is called from a running event loop (use `arealtime()` instead).

Calling `invoke` or `stream` on a graph that contains a `LiveAgent` also raises `RuntimeError`.


### LiveInputQueue

Non-blocking input queue for audio, text, and control frames. Synchronous `send_*` methods allow producers to feed frames from any thread without blocking (e.g., audio capture callbacks).

```python title="input_queue.py"
from tenxgraph.core.realtime import LiveInputQueue

queue = LiveInputQueue(maxsize=100)
queue.send_audio(b"\x00\x00" * 1600, sample_rate=16000)  # 100 ms of PCM16 silence
queue.send_text("Hello")
queue.send_activity_end()  # Manual VAD only: mark end of user turn
queue.close()


async def drain() -> None:
    async for frame in queue:  # yields LiveInput frames until the close sentinel
        print(frame.kind, frame.sample_rate)
```

#### Constructor

```python
LiveInputQueue(maxsize: int = 0)
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `maxsize` | int | 0 | Queue size. `0` means unbounded. A full queue drops new frames and logs a warning. |

The read-only property `closed: bool` is `True` once `close()` has been called.

#### Methods

| Method | Signature | Description |
|---|---|---|
| `send_audio` | `(data: bytes, sample_rate: int = 16000) -> None` | Enqueue PCM16 audio chunk. |
| `send_text` | `(text: str) -> None` | Inject text turn. |
| `send_image` | `(data: bytes, mime_type: str = "image/jpeg") -> None` | Send image or video frame. |
| `send_activity_start` | `() -> None` | Manual VAD: mark start of user speech. Use when `vad.enabled=False`. |
| `send_activity_end` | `() -> None` | Manual VAD: mark end of user speech. Pairs with `send_activity_start`. |
| `close` | `() -> None` | Signal end of input. Idempotent; enqueues a `close` sentinel. Later sends are dropped silently. |


### LiveInput

`LiveInput` is the dataclass for a single frame enqueued by the `send_*` methods. You normally do not construct it directly.

```python
@dataclass(slots=True)
class LiveInput:
    kind: LiveInputKind  # "audio" | "text" | "image" | "activity_start" | "activity_end" | "close"
    data: bytes | None = None
    text: str | None = None
    sample_rate: int = 16000  # INPUT_SAMPLE_RATE
    mime_type: str | None = None
```

| Field | Type | Default | Notes |
|---|---|---|---|
| `kind` | `LiveInputKind` | Required | Frame type discriminator. |
| `data` | `bytes \| None` | None | Audio or image bytes (only set for `"audio"`, `"image"`). |
| `text` | `str \| None` | None | Text content (only set for `"text"`). |
| `sample_rate` | int | 16000 | Sample rate for audio frames. |
| `mime_type` | `str \| None` | None | MIME type for image frames. |


### RealtimeConfig

`RealtimeConfig` is the per-session configuration passed to the provider client at connect time. It is a Pydantic model; pass it to `AudioAgent(realtime_config=...)`.

```python title="realtime_config.py"
from tenxgraph.core.realtime import RealtimeConfig, VADConfig

config = RealtimeConfig(
    model="gemini-2.5-flash",
    response_modalities=["AUDIO"],
    voice="Puck",
    vad=VADConfig(enabled=True),
)
```

#### Constructor

```python
RealtimeConfig(
    model: str,
    response_modalities: list[Literal["AUDIO", "TEXT"]] = ["AUDIO"],
    voice: str | None = None,
    system_instruction: str | None = None,
    input_audio_transcription: bool = True,
    output_audio_transcription: bool = True,
    vad: VADConfig = VADConfig(),
    reconnect: ReconnectConfig = ReconnectConfig(),
    context_window_compression: bool = False,
    session_resumption: bool = True,
    tools: list[Any] | None = None,
    tools_tags: list[str] | None = None,
)
```

| Field | Type | Default | Description |
|---|---|---|---|
| `model` | str | Required | Gemini Live model string. |
| `response_modalities` | `list[Literal["AUDIO", "TEXT"]]` | `["AUDIO"]` | Exactly one modality per session (validated). Use `["TEXT"]` for text-only. |
| `voice` | `str \| None` | None | Provider voice name (e.g. `"Puck"`, `"Breeze"`). Provider default when None. |
| `system_instruction` | `str \| None` | None | System instruction fixed at connect time. Used only when `AudioAgent.system_prompt` is empty. |
| `input_audio_transcription` | bool | True | Enable provider-side transcription of user speech. |
| `output_audio_transcription` | bool | True | Enable provider-side transcription of model speech. |
| `vad` | `VADConfig` | `VADConfig()` | Voice-activity detection settings. |
| `reconnect` | `ReconnectConfig` | `ReconnectConfig()` | Reconnect/backoff policy for drops. |
| `context_window_compression` | bool | False | Enable provider-side context compression. |
| `session_resumption` | bool | True | Use provider resumption handles. Loading and saving a handle across sessions requires a checkpointer and `thread_id`. |
| `tools` | `list[Any] \| None` | None | Override auto-derived tool schemas. |
| `tools_tags` | `list[str] \| None` | None | Filter tools by tag. |

**Validation:** `response_modalities` must contain exactly one entry; `["AUDIO", "TEXT"]` raises `ValueError`.


### VADConfig

`VADConfig` holds voice-activity detection settings. Disable it for push-to-talk workflows and drive turns with `send_activity_start` and `send_activity_end`. Only `enabled` is used. `start_sensitivity`, `end_sensitivity`, `prefix_padding_ms` and `silence_duration_ms` are deprecated and removed in 2.0: no provider reads them, and setting one to a non-default value emits a `DeprecationWarning`.

```python title="vad_config.py"
from tenxgraph.core.realtime import VADConfig

vad = VADConfig(
    enabled=False,  # Manual VAD
)
```

#### Constructor

```python
VADConfig(
    enabled: bool = True,
    start_sensitivity: str | None = None,
    end_sensitivity: str | None = None,
    prefix_padding_ms: int | None = None,
    silence_duration_ms: int | None = None,
)
```

| Field | Type | Default | Description |
|---|---|---|---|
| `enabled` | bool | True | Automatic VAD. Set False for manual push-to-talk via `send_activity_start`/`end`. |
| `start_sensitivity` | `str \| None` | None | Deprecated, no effect, removed in 2.0. |
| `end_sensitivity` | `str \| None` | None | Deprecated, no effect, removed in 2.0. |
| `prefix_padding_ms` | `int \| None` | None | Deprecated, no effect, removed in 2.0. |
| `silence_duration_ms` | `int \| None` | None | Deprecated, no effect, removed in 2.0. |


### ReconnectConfig

`ReconnectConfig` sets the reconnect and exponential backoff policy for dropped sessions. All three fields must be zero or greater.

```python title="reconnect_config.py"
from tenxgraph.core.realtime import ReconnectConfig

reconnect = ReconnectConfig(
    base_delay=1.0,
    max_delay=30.0,
    max_attempts=10,
)
```

#### Constructor

```python
ReconnectConfig(
    base_delay: float = 0.5,
    max_delay: float = 10.0,
    max_attempts: int = 5,
)
```

| Field | Type | Default | Description |
|---|---|---|---|
| `base_delay` | float | 0.5 | Base delay in seconds for exponential backoff. |
| `max_delay` | float | 10.0 | Maximum delay cap in seconds. |
| `max_attempts` | int | 5 | Maximum error-driven reconnect attempts. Set 0 to disable. |

**Reconnect rules:**

- `go_away` (provider-initiated rotation): reconnect immediately, attempts counter not incremented.
- Transient drop / receive error: attempt `n` waits `min(base_delay * 2^(n-1), max_delay)` seconds, up to `max_attempts`. After cap, fatal `ErrorEvent(code="reconnect_failed")` is emitted.
- Any successful receive resets attempts counter to 0.


### RealtimeEvent

`RealtimeEvent` is a discriminated union of event types keyed on the `type` field. Every event is a Pydantic model, and `arealtime()` yields them in provider order.

```python title="handle_events.py"
from tenxgraph.core.realtime import RealtimeEvent

async for event in app.arealtime(queue):
    if event.type == "audio_delta":
        speaker.write(event.data)
    elif event.type == "input_transcript":
        print(f"User: {event.text}" if event.finished else f"User (partial): {event.text}")
    elif event.type == "error":
        if event.fatal:
            break
```

#### AudioDeltaEvent

```python
type: Literal["audio_delta"]
data: bytes        # PCM16 chunk
sample_rate: int   # 24000
```

Model audio output (PCM16). Write it to a speaker or file.

#### InputTranscriptEvent

```python
type: Literal["input_transcript"]
text: str
finished: bool     # True on final chunk
```

The user's speech transcript. Chunks arrive with `finished=False`, then the finished marker. The runtime turns the accumulated transcript into a message on the finished marker.

#### OutputTranscriptEvent

```python
type: Literal["output_transcript"]
text: str
finished: bool
```

Model's speech transcript. Same streaming/finished semantics as `InputTranscriptEvent`.

#### ToolCallEvent

```python
type: Literal["tool_call"]
id: str
name: str
args: dict[str, Any]
```

Provider requests tool invocation. 10xGraph dispatches automatically via `ToolNode`.

#### ToolResultEvent

```python
type: Literal["tool_result"]
id: str
result: Any
```

Tool execution finished. Result already sent to model.

#### TurnCompleteEvent

```python
type: Literal["turn_complete"]
```

Model finished generating a turn (audio and transcription complete).

#### InterruptedEvent

```python
type: Literal["interrupted"]
```

Barge-in: the user spoke while the model was talking. Flush any queued playback.

#### SessionUpdateEvent

```python
type: Literal["session_update"]
resumption_handle: str | None
```

Provider issued a session-resumption handle. Stored in checkpointer thread metadata automatically.

#### GoAwayEvent

```python
type: Literal["go_away"]
time_left: str | None    # Provider duration string, e.g. "5s"
```

Provider will close socket soon (planned rotation). Runtime reconnects automatically with cached resumption handle.

#### AgentChangedEvent

```python
type: Literal["agent_changed"]
author: str
```

Deprecated. The server never emits this event, and constructing it from Python emits a `DeprecationWarning`. Removed in 2.0. It stays in the wire union because the TypeScript client still reads `agent_changed`.

#### ErrorEvent

```python
type: Literal["error"]
code: str | None
message: str
fatal: bool
```

Normalized provider error. Non-fatal errors are transient (session continues). Fatal errors (`fatal=True`) end session. `code="reconnect_failed"` means reconnect attempts exhausted.


### RealtimeClient (Protocol)

`RealtimeClient` is the provider-neutral, runtime-checkable protocol that every realtime provider client implements. Application code rarely uses it directly; use `AudioAgent` instead, and implement this protocol only to supply a custom or fake client.

```python
from tenxgraph.core.realtime import RealtimeClient
```

| Method | Signature | Description |
|---|---|---|
| `connect` | `async (config: RealtimeConfig, resume_handle: str \| None = None) -> None` | Open provider socket. |
| `send_audio` | `async (pcm: bytes, sample_rate: int) -> None` | Send PCM16 audio input. |
| `send_text` | `async (text: str) -> None` | Send text turn. |
| `send_image` | `async (data: bytes, mime_type: str) -> None` | Send image frame. |
| `send_activity_start` | `async () -> None` | Manual VAD: start marker. |
| `send_activity_end` | `async () -> None` | Manual VAD: end marker. |
| `send_tool_response` | `async (call_id: str, name: str, result: Any) -> None` | Return tool result to model. |
| `reseed_history` | `async (messages: list[Any]) -> None` | Seed conversation history into fresh session. |
| `receive` | `() -> AsyncIterator[RealtimeEvent]` | Yield normalized events from provider. |
| `close` | `async () -> None` | Close socket. Safe to call multiple times. |

#### GeminiLiveClient

`GeminiLiveClient` implements `RealtimeClient` for Gemini Live. `LiveAgent` creates one per connection by default, so you only need it to customize how the client is built.

```python
from tenxgraph.core.realtime import GeminiLiveClient, normalize_message

from tenxgraph.prebuilt.agent import AudioAgent


# Inject a custom client per connection (for tests or pre-built credentials).
def client_factory() -> GeminiLiveClient:
    return GeminiLiveClient(api_key="YOUR_API_KEY")  # placeholder, load from your secret store


app = AudioAgent("gemini-2.5-flash", realtime_client_factory=client_factory).compile()
```

The constructor is `GeminiLiveClient(client=None, *, connector=None, api_key=None, use_vertex_ai=False, project=None, location=None, connect_timeout=30.0)`. `connect_timeout` is the number of seconds to wait for the live connection to open; pass `None` to wait without a limit. Only the connect is bounded, never the session. A timeout raises `TimeoutError("Gemini Live connect timed out after ...s")`. This applies to the first connect and to each reconnect. Without `api_key`, it reads `GEMINI_API_KEY` or `GOOGLE_API_KEY`.

`normalize_message(message)` maps a Google `LiveServerMessage` (the SDK object, not a dict) to a `list[RealtimeEvent]` in wire order.


#### Tool call deduplication

A realtime tool call runs at most once per thread. Before running a tool, `LiveAgent` looks up the call in the same tool ledger the text path uses, in the run's checkpointer. The key is made of the thread id (the session id when there is no thread id), a hash of the tool name and arguments, and the provider's call id. If the key already has a recorded result, the tool does not run again and the recorded result is sent back to the model.

This covers a call that the provider re-sends after a reconnect, and a call that a new session on the same thread repeats. Pairing the call id with the call's content means a provider that reuses an id for a different call in a later session does not skip the new call. The dedupe needs a checkpointer on the session; without one, or when the provider sends no call id, every call runs. See [Replay-safe tools](/docs/build/replay-safe-tools).

### Lifecycle hooks

Realtime sessions fire `GraphLifecycleHook` methods: the session acts as the graph run, and each model turn fires turn hooks. Register a hook with `CallbackManager.register_lifecycle_hook()` and pass the manager to `compile()`.

```python title="lifecycle_hooks.py"
from tenxgraph.utils.callbacks import CallbackManager, GraphLifecycleHook

class MyHook(GraphLifecycleHook):
    async def on_graph_start(self, context, state):
        print("Session started")
        return None  # None keeps the current state

    async def on_turn_end(self, context, state, turn_index):
        print(f"Turn {turn_index} complete")
        return None

cb = CallbackManager()
cb.register_lifecycle_hook(MyHook())
app = AudioAgent("gemini-2.5-flash").compile(callback_manager=cb)
```

| Hook | When | Notes |
|---|---|---|
| `on_graph_start` | Once, before first turn | Session opened. |
| `on_graph_end` | Once, when the session ends | Signature `(context, final_state, messages, total_steps)`; `total_steps` is the number of turns. |
| `on_turn_start` | On the first content event of a turn | `turn_index` is 1-based. |
| `on_turn_end` | After `turn_complete` or `interrupted` | Same `turn_index` as the matching start. |

`on_turn_start` and `on_turn_end` fire only in realtime sessions, never for `invoke` or `stream`. See [Lifecycle callbacks](/docs/reference/python/callbacks#lifecycle-callbacks) for the full hook list.


### API server integration

The API server exposes the WebSocket route `/v1/graph/live` for graphs that contain a `LiveAgent`. The frame protocol, auth and close codes are documented in [Live WebSocket](/docs/reference/rest-api/graph#live-websocket), and the connection settings in [WebSockets](/docs/serve/call-your-agent#websockets).


### Common errors

| Error | Cause | Fix |
|---|---|---|
| `ImportError: google-genai SDK is required for Gemini realtime` | Extra not installed. | `pip install "10xgraph[realtime]"`. |
| `ValueError: Gemini realtime requires credentials` | No API key found. | Set `GEMINI_API_KEY` or `GOOGLE_API_KEY`, pass `api_key=`, or use `use_vertex_ai=True` with `GOOGLE_CLOUD_PROJECT`. |
| `ValueError: LiveAgent v1 supports only Gemini Live (google provider)` | Model resolved to a non-Google provider. | Use a Gemini model name, optionally prefixed with `"gemini/"`. |
| `RuntimeError: This graph contains a LiveAgent; use .arealtime() / .realtime()...` | Called `invoke`/`stream` on realtime graph. | Switch to `arealtime()` or `realtime()`. |
| `RuntimeError: arealtime() requires a graph rooted at a LiveAgent` | No `LiveAgent` in the graph. | Build the graph with `AudioAgent`. |
| `RuntimeError: This LiveAgent already runs a session` | You called `LiveAgent.arun()` a second time on one instance while its first session was still running. | Use `LiveAgent.new_session()` to get a fresh copy for each concurrent session. `arealtime()` does this for you. |
| `RuntimeError: realtime() (sync) cannot be called from a running event loop` | Called `realtime()` in async context. | Use `await arealtime()` instead. |
| `ValueError: response_modalities must contain exactly one modality` | Passed two modalities. | Pass `["AUDIO"]` or `["TEXT"]`, not both. |
| `ErrorEvent(code="reconnect_failed", fatal=True)` | Reconnect attempts exhausted. | Check network; increase `max_attempts` or `max_delay`. |

## Common errors

| Error | Cause | Fix |
|---|---|---|
| `graph://media/...` reference not resolved | A client or provider received the internal URI. | Resolve it with `MediaRefResolver(media_store=...)`, or serve it through an API server configured with a media store. |
| `validate_image` raises `ValueError` | Image MIME type or size is outside `MultimodalConfig` limits. | Adjust `supported_image_types` or `max_image_size_mb`, or reject the upload. |
| `validate_magic_bytes` returns `False` | File content does not match the claimed MIME type, or the data is empty. | Check the upload and the MIME type the client declared. |
| Resize, thumbnail or conversion does nothing | Pillow is not installed, or the image is a URL or file_id reference. These methods return the original block. | Install with `pip install "10xgraph[images]"` and use inline `data` images. |
| Messages are still large | `ensure_media_offloaded` was not called, or the policy is `NEVER`, or the blob is below `max_inline_bytes` under `THRESHOLD`. | Call it on the message, and use `ALWAYS` or a lower `max_inline_bytes`. |
| `ImportError` for `upload_to_google_file_api` | It is not exported from `tenxgraph.storage.media`. | Import it from `tenxgraph.storage.media.provider_media`. |
