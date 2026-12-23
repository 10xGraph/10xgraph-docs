---
title: Media, files and realtime audio
seoTitle: "Multimodal messages, media and realtime audio"
description: "Send images, audio, video and documents to 10xGraph agents with MediaRef, media stores and MultimodalConfig, and build realtime voice agents on Gemini Live."
section: "Build"
group: "Extend"
order: 510
label: Media and Files
updated: "2026-12-23"
faq:
  - q: "What's the difference between file_id, url, and data?"
    a: "url points to external media, or to a media store entry as graph://media/<key> (best for production); file_id is a provider-managed file ID from the OpenAI or Gemini file APIs; data embeds bytes inline as base64 (only for small payloads)."
  - q: "Do I need to upload files myself?"
    a: "No. For Python, you can inline data or use external URLs directly. For the API server, use /v1/files/upload; the server manages the store. For the TypeScript client, use uploadFile()."
  - q: "Which approach is best for my use case?"
    a: "Inline data (base64) for small, one-off payloads. External URLs if the media is already hosted. A media store reference for multi-step flows or production systems where durability matters."
  - q: 'Do I need a media store for production?'
    a: 'For single-server setups, LocalFileMediaStore works. For multi-worker or cloud deployments, use CloudMediaStore (S3/GCS) so all workers can access the same files.'
  - q: 'Can I send media over the REST API?'
    a: 'Yes. Upload via POST /v1/files/upload, get a file_id, and reference it in your message. That flow is separate from Python; see /docs/server/files-and-multimodal.'
  - q: "Which provider should I use for which media type?"
    a: "In these examples, gpt-5-mini handles images and PDFs, and gemini-2.5-flash handles audio and video as well as images. The converters send audio as inline base64 only, and video only reaches Gemini."
  - q: "Why does a video URL get refused?"
    a: "For Gemini the server downloads external URLs itself, under MediaFetchPolicy. The default policy allows images and PDFs only, so set allowed_content_types to include video types and, ideally, allowed_hosts."
  - q: "When should I use a media store?"
    a: "When you do not want large base64 payloads in messages and checkpoints. Store the bytes once, keep a graph://media/<key> reference in the message, and pass media_store to compile()."
  - q: "Which providers support realtime audio in 10xGraph?"
    a: "Only Gemini Live today. The realtime layer is provider-neutral so more can be added, but gemini is the only client implemented."
  - q: "What audio format does it use?"
    a: "Input is PCM16, mono, 16 kHz. Output is PCM16, mono, 24 kHz. Transcripts are saved as messages, and raw audio is never stored."
  - q: "Why does arealtime exist instead of using invoke?"
    a: "The provider owns the turn loop in a live session, so a realtime graph is driven by CompiledGraph.arealtime(input_queue, config) rather than the turn-based invoke and stream methods."
---

10xGraph has built-in multimodal support for messages containing text, images, audio, video, and documents. The design separates message structure from data location through **MediaRef**, allowing the same message to reference media from URLs, inline base64, or a media store without changing the block types. This page covers the architecture, how to send media from Python, a runnable multimodal example, and live audio-to-audio agents on Gemini Live. For the REST API and the TypeScript client, see [Files and multimodal on the server](/docs/serve/call-your-agent#files) and [client files](/docs/client/media).

## On this page

- [Why separate location from structure](#why-separate-location-from-structure)
- [Content block types](#content-block-types)
- [MediaRef, how to reference media](#mediaref-how-to-reference-media)
- [MediaStore, persistent storage backends](#mediastore-persistent-storage-backends)
- [MultimodalConfig, opting an agent into media](#multimodalconfig-opting-an-agent-into-media)
- [Provider capability matrix and fallback](#provider-capability-matrix-and-fallback)
- [Send media from Python](#send-media), including [which URLs the server downloads](#control-which-urls-the-server-downloads)
- [Example: multimodal input](#example)
- [Realtime audio with Gemini Live](#realtime-audio)
- [Example: realtime voice agent](#realtime-audio-example)
- [Related pages](#related-pages)

## Why separate location from structure

Messages in 10xGraph are lightweight: a message does not hold binary data directly. Instead, blocks (ImageBlock, AudioBlock, DocumentBlock) reference media via `MediaRef`, which specifies where the bytes actually live. Messages stay small, and the same message shape works from Python, the REST API and the TypeScript client.

## Content block types

All block types live in `tenxgraph.core.state`. Multimodal blocks (Image, Audio, Video, Document, Data) all carry a `MediaRef` that points to the actual media.

| Class | Role |
|---|---|
| `TextBlock` | Plain text content |
| `ImageBlock` | Images referenced by MediaRef (PNG, JPEG, WebP, GIF) |
| `AudioBlock` | Audio referenced by MediaRef (WAV, MP3, OGG) |
| `VideoBlock` | Video referenced by MediaRef (MP4, WebM) |
| `DocumentBlock` | Documents referenced by MediaRef, with optional extracted text (PDFs, Word, plain text) |
| `DataBlock` | Any binary blob with a MIME type |

Other block types are listed in [State and messages](/docs/build/graphs#state-and-messages).

## MediaRef, how to reference media

`MediaRef` tells a block where to fetch the binary data. It has three `kind` values, each with different trade-offs:

```python
from tenxgraph.core.state import MediaRef

# 1. URL: external hosted media, or a media store entry as graph://media/{key}
MediaRef(kind="url", url="https://example.com/photo.png", mime_type="image/png")

# 2. Inline base64: bytes embedded in the message (small payloads only)
MediaRef(kind="data", data_base64="iVBORw0KGg...", mime_type="image/png")

# 3. Provider file ID: a file already uploaded through the OpenAI or Gemini file APIs
MediaRef(kind="file_id", file_id="file-abc123", mime_type="image/png")
```

Besides `kind`, `url`, `file_id`, `data_base64` and `mime_type`, a `MediaRef` carries optional `size_bytes`, `sha256`, `filename`, `width`, `height`, `duration_ms` and `page`.

### When to use each kind

**kind="url"** with an `https` URL is best when media is already hosted (CDN, public web link, or a signed URL from cloud storage). No upload step is needed. Depending on the provider, either the provider or your server fetches it (see [which URLs the server downloads](#control-which-urls-the-server-downloads)).

**kind="url"** with a `graph://media/{key}` URL is production best practice: upload once to a `MediaStore`, reference forever. `media_store.to_media_ref(key, mime_type)` builds this reference. The file lives in a backend store (in-memory for tests, local filesystem or cloud storage for real systems), and the graph resolves it at call time when the store is passed to `compile(media_store=...)`. Ideal for multi-step flows or when the same document is analyzed by multiple agents.

**kind="data"** is simplest for small files (icons, small images, short audio clips) but the bytes go over the wire with every message. Avoid for large media or when the same file is sent multiple times.

**kind="file_id"** holds a provider-managed file ID, for example one returned by the OpenAI or Gemini file APIs.

## MediaStore, persistent storage backends

A `MediaStore` holds media bytes outside the message system. Each backend implements `BaseMediaStore` (`store`, `retrieve`, `delete`, `exists`, `get_metadata`, `update_metadata`).

`update_metadata` shallow-merges `updates` into the stored metadata (a value of `None` removes the key) and returns `False` when the object does not exist. The three built-in stores implement it. A custom store that does not override it raises `NotImplementedError`, and the API server then does not track which threads use a file.

### Available implementations

| Class | Location | Best for |
|---|---|---|
| `InMemoryMediaStore` | `tenxgraph.storage.media` | Tests, development, single-process |
| `LocalFileMediaStore` | `tenxgraph.storage.media` | Development, single-server deployments |
| `CloudMediaStore` | `tenxgraph.storage.media` | Production with S3 / GCS |

**LocalFileMediaStore** shards files on disk under a base directory. Each file is stored as `{base_dir}/{key[:2]}/{key[2:4]}/{key}{ext}` with a `.meta.json` sidecar. The default `base_dir` is `./agentflow_media`. Suitable for single-server deployments or development environments with persistent storage.

On POSIX systems, `LocalFileMediaStore` creates its directories with mode `0o700` and its data and sidecar files with `0o600`. The sidecar holds the owner id and the original filename. Existing files keep their mode, and a stricter process umask wins. Other OS users or services that read these files, such as a web server serving uploads, lose access.

**CloudMediaStore** offloads to S3 or GCS via the cloud-storage-manager SDK. Requires the `cloud-storage` extra (`pip install "10xgraph[cloud-storage]"`). Generates signed URLs so providers can fetch media directly without re-downloading to your server.

## MultimodalConfig, opting an agent into media

An `Agent` only keeps media blocks (images, audio, video, documents) in its prompt when it has a `multimodal_config`. An agent without one strips them before calling the model, so a text-only agent downstream of a multimodal one never sees them.

```python
from tenxgraph.core.graph import Agent
from tenxgraph.storage.media import MultimodalConfig

agent = Agent(
    model="gemini-2.5-flash",
    provider="google",
    multimodal_config=MultimodalConfig(),
)
```

`MultimodalConfig` is a Pydantic model with these fields and defaults: `max_image_size_mb` (10.0), `max_image_dimension` (2048), `max_image_pixels` (50,000,000) and `supported_image_types` (JPEG, PNG, WebP, GIF). `image_handling`, `document_handling` and `supported_doc_types` are deprecated: nothing reads them, setting one to a non-default value emits a `DeprecationWarning`, and they are removed in 2.0. In the core agent path, the presence of the config is what enables media; transport is chosen by the capability matrix below.

## Provider capability matrix and fallback

10xGraph maintains an internal capability matrix (`tenxgraph.storage.media.capabilities`) that maps each provider and model to what it supports. When your agent sends media, the system tries transports from a per-model list (the order varies by model). The possible modes are:

1. **remote_url**: Send a public or signed HTTPS URL directly.
2. **provider_file**: Use the provider's native file upload API (e.g., Google Files API, OpenAI file search).
3. **inline_bytes**: Embed as base64 data URI.
4. **unsupported**: The provider does not support this media type.

The capability matrix lists a transport order per provider, model and media type, and the resolver tries each in turn, moving to the next when one fails.

<a id="send-media"></a>
## Send media from Python

Send images, audio, video and documents to a model as typed content blocks next to text. Each media block holds a `MediaRef` that says where the bytes are: an external URL, inline base64, or a reference into a media store.

### Content blocks and MediaRef

Any message is a list of **content blocks**. 10xGraph provides typed blocks for each medium:

```python
from tenxgraph.core.state import (
    TextBlock,
    ImageBlock,
    AudioBlock,
    VideoBlock,
    DocumentBlock,
    DataBlock,
    Message,
    MediaRef,
)
```

Each block except `TextBlock` holds a `MediaRef` that tells 10xGraph where the bytes are. `MediaRef` has three `kind` values:

| Kind | Use case |
|---|---|
| `url` | External URL, or `graph://media/{key}` from a media store (use `media_store.to_media_ref(key, mime_type)` to build it) |
| `data` | Inline base64 (`data_base64`) for small payloads only |
| `file_id` | A provider-managed file ID, for example one returned by the OpenAI or Gemini file APIs |

An `Agent` only keeps media blocks when you pass it a `multimodal_config`. Without one, image, audio, video and document blocks are stripped before the model call. The examples below all pass `MultimodalConfig()`.

Install the provider extra for the model you use, for example `pip install "10xgraph[google-genai]"` for Gemini or `pip install "10xgraph[openai]"` for OpenAI.

### Example 1: Image from a public URL

Send an image directly from the web:

```python
from tenxgraph.core.graph import Agent, StateGraph
from tenxgraph.core.state import Message, TextBlock, ImageBlock, MediaRef
from tenxgraph.storage.media import MultimodalConfig
from tenxgraph.utils import END

agent = Agent(
    model="gemini-2.5-flash",
    provider="google",
    multimodal_config=MultimodalConfig(),
)

graph = StateGraph()
graph.add_node("MAIN", agent)
graph.set_entry_point("MAIN")
graph.add_edge("MAIN", END)
app = graph.compile()

messages = [
    Message(
        role="user",
        content=[
            TextBlock(text="What is in this image?"),
            ImageBlock(
                media=MediaRef(
                    kind="url",
                    url="https://example.com/photo.png",
                    mime_type="image/png",
                )
            ),
        ],
    )
]

result = app.invoke({"messages": messages})
print(result["messages"][-1].text())
```

This is the simplest approach: you give the model a URL and 10xGraph resolves it for the provider. `Agent` is a graph node, so run it through a compiled graph (`app`), which later examples reuse.

### Control which URLs the server downloads

A `kind="url"` block is untrusted input when it comes from a client. What happens to it depends on the provider path:

- **OpenAI and Anthropic** fetch the URL themselves. Your server only passes it on, and the policy below does not apply.
- **Google GenAI**, the Google File API and the inline-bytes transport make your server download the URL first. These downloads go through a `MediaFetchPolicy`.

`MediaFetchPolicy` is a frozen pydantic model in `tenxgraph.storage.media`. The defaults are safe, so you only set the fields you want to change:

| Field | Default | Meaning |
|---|---|---|
| `enabled` | `True` | `False` means the server never downloads an external URL. URLs a provider fetches itself are not affected. |
| `allowed_schemes` | `("https", "http")` | A subset of these two. No other scheme can be allowed. |
| `allowed_hosts` | `()` | Empty allows any public host. Entries are exact names or `"*.example.com"` (subdomains only). |
| `allow_private_for_allowed_hosts` | `False` | On-prem opt-in: hosts listed in `allowed_hosts` may resolve to private addresses. |
| `allowed_content_types` | `("image/*", "application/pdf")` | Response `Content-Type` values accepted. `"image/*"` style wildcards work. |
| `max_bytes` | 20 MiB | Largest download. |
| `timeout` | `10.0` | Seconds for the whole download, redirects included. |
| `allowed_gcs_buckets` | `()` | `gs://` buckets a client may reference. Empty rejects every `gs://` URL. |

These rules always apply and cannot be turned off:

- Only `http` and `https` are downloaded.
- Cloud metadata addresses are never reached, even with the private-host opt-in.
- A host name must resolve to public addresses, and the connection goes to the address that was checked.
- Every redirect is checked again, and at most 5 are followed.
- The size cap and the timeout always apply.

Pass the policy to `compile()`. The prebuilt agents take the same argument on their own `compile()`:

```python
from tenxgraph.storage.media import MediaFetchPolicy

policy = MediaFetchPolicy(
    allowed_hosts=("cdn.example.com", "*.example.org"),
    allowed_content_types=("image/*", "application/pdf", "audio/*"),
    max_bytes=10 * 1024 * 1024,
    timeout=5.0,
    allowed_gcs_buckets=("my-uploads",),
)
app = graph.compile(media_policy=policy)

app.media_policy.check_url("https://cdn.example.com/a.png")  # no network; raises MediaURLError if refused
```

`check_url` needs no network, so it is cheap to call on input. The API server calls it on every client media URL before the run (see [Files and multimodal on the server](/docs/serve/call-your-agent#files)). Host names are resolved, and their addresses checked, only at download time.

A URL the policy refuses, or that fails to download, becomes a `[Failed to load image]` or `[Failed to load media]` text part in the prompt. The warning in the log shows the URL without its query string.

The default content types cover images and PDFs only, so audio and video links on Google graphs are not downloaded until you add those types.

#### `gs://` URLs

On Vertex AI, a `gs://` URL is read with the server's own credentials, not the client's. A client could point it at any bucket the server can read. For that reason the API rejects a client `gs://` URL unless its bucket is in `allowed_gcs_buckets`. The converters pass `gs://` through unchanged, and your own code may still use any `gs://` URL, because `check_url` is the only place the list is enforced.

### Example 2: Inline base64 for small media

Embed bytes directly in the message for small payloads:

```python
import base64
from tenxgraph.core.state import Message, TextBlock, ImageBlock, MediaRef

# Read a local image
with open("photo.jpg", "rb") as f:
    image_bytes = f.read()

b64 = base64.b64encode(image_bytes).decode()

messages = [
    Message(
        role="user",
        content=[
            TextBlock(text="Describe this photo in one sentence."),
            ImageBlock(
                media=MediaRef(
                    kind="data",
                    data_base64=b64,
                    mime_type="image/jpeg",
                )
            ),
        ],
    )
]

result = app.invoke({"messages": messages})
```

This works well for development and testing. For production or repeated references, use a media store instead.

### Example 3: Media store for reusable references

Store media once, reference it many times:

```python
import asyncio
from tenxgraph.core.state import Message, TextBlock, ImageBlock, MediaRef
from tenxgraph.storage.media import InMemoryMediaStore

media_store = InMemoryMediaStore()

# Bind the store to the graph so graph://media/ references can be resolved
app = graph.compile(media_store=media_store)

# Upload and get a storage key
async def setup():
    with open("chart.png", "rb") as f:
        key = await media_store.store(data=f.read(), mime_type="image/png")
    return key

key = asyncio.run(setup())

# Reference by key in a message (builds a graph://media/{key} URL)
messages = [
    Message(
        role="user",
        content=[
            TextBlock(text="Analyze this chart and extract the numbers."),
            ImageBlock(media=media_store.to_media_ref(key, "image/png")),
        ],
    )
]

result = app.invoke({"messages": messages})
```

The store returns an opaque key that any later message can reference without uploading the file again.

### Audio and documents

Audio blocks work the same way as images:

```python
import base64
from tenxgraph.core.state import AudioBlock

with open("clip.wav", "rb") as f:
    audio_bytes = f.read()

messages = [
    Message(
        role="user",
        content=[
            TextBlock(text="Transcribe this audio."),
            AudioBlock(
                media=MediaRef(
                    kind="data",
                    data_base64=base64.b64encode(audio_bytes).decode(),
                    mime_type="audio/wav",
                ),
                sample_rate=16000,
                channels=1,
            ),
        ],
    )
]
```

Document blocks can include both extracted text and the raw file. Most models take text, so provide the text when you have it:

```python
from tenxgraph.core.state import DocumentBlock

messages = [
    Message(
        role="user",
        content=[
            TextBlock(text="Summarize this contract."),
            DocumentBlock(
                text="Optional: pre-extracted text if you have it already.",
                media=MediaRef(
                    kind="url",
                    url="https://example.com/contract.pdf",
                    mime_type="application/pdf",
                ),
            ),
        ],
    )
]
```

### Configure media with MultimodalConfig

Pass `MultimodalConfig` to `Agent` to enable media for that agent. Agents without it strip media blocks, which keeps text-only agents in a multi-agent graph from receiving images added by an earlier agent.

```python
from tenxgraph.core.graph import Agent
from tenxgraph.storage.media import MultimodalConfig

agent = Agent(
    model="gpt-4o",
    provider="openai",
    multimodal_config=MultimodalConfig(
        max_image_size_mb=10.0,
        max_image_dimension=2048,
        supported_image_types={"image/jpeg", "image/png", "image/webp"},
    ),
)
```

Fields and defaults are in [MultimodalConfig](#multimodalconfig-opting-an-agent-into-media).

The size, dimension and type limits are enforced by `MediaProcessor` (`tenxgraph.storage.media`), which you call yourself to validate or resize images before sending. The `Agent` does not apply them automatically. Document text extraction is not part of the core library; it lives in the API server, so pass pre-extracted text in `DocumentBlock(text=...)` when you need it.

### Media store backends

Use `InMemoryMediaStore` in tests, `LocalFileMediaStore(base_dir="./media")` on one server, and `CloudMediaStore` when several workers must read the same files. See [MediaStore](#mediastore-persistent-storage-backends). `CloudMediaStore` needs the `cloud-storage` extra:

```bash
pip install "10xgraph[cloud-storage]"
```

```python
from cloud_storage_manager import CloudStorageFactory, StorageProvider, StorageConfig, AwsConfig
from tenxgraph.storage.media import CloudMediaStore

config = StorageConfig(
    aws=AwsConfig(bucket_name="my-bucket", access_key_id="...", secret_access_key="...")
)
storage = CloudStorageFactory.get_storage(StorageProvider.AWS, config)
store = CloudMediaStore(storage, prefix="10xgraph-media")
```

All stores expose the same async interface: `store()`, `retrieve()`, `delete()`, `exists()`, and `get_metadata()`, plus `to_media_ref()` to build a message reference.

### Pitfalls

**Provide MIME types.** Always include `mime_type` in `MediaRef`. The provider needs it to interpret the bytes correctly.

**Size limits are configurable.** When running behind the API server, check `MEDIA_MAX_SIZE_MB` and `MEDIA_ALLOWED_CONTENT_TYPES` environment variables. For Python graphs, `MultimodalConfig.max_image_size_mb` is enforced only when you use `MediaProcessor`.

### Run it in production

The server accepts uploads through its file API and hands your graph references. Choose the storage backend, size limits and signed URL settings there, not in the graph. See [Files and multimodal](/docs/serve/call-your-agent#files) and the [Security model](/docs/serve/security#security-model).

### Related pages

- [Concepts: State and messages](/docs/build/graphs#state-and-messages): Content block details and message structure.
- [Server: Files and multimodal](/docs/serve/call-your-agent#files): File upload via the REST API and media configuration.
- [Reference: Media](/docs/reference/python/media): Full API for media stores and configuration classes.

<a id="example"></a>
## Example: multimodal input

Agents often need to look at a picture, read a PDF or listen to a recording. In 10xGraph a message holds a list of content blocks, and media blocks point at a `MediaRef` that says where the bytes live. This example sends images and a PDF to OpenAI `gpt-5-mini`, and audio, video and stored images to Google `gemini-2.5-flash`.

### What you will build

Three small scripts that send media to an agent. Each uses message content blocks (`ImageBlock`, `DocumentBlock`, `AudioBlock`, `VideoBlock`) that point at a `MediaRef`. A `MediaRef` can be an external URL, inline base64, or a reference into a media store.

The samples are generated in `sample_media.py` (a small PNG and a one second WAV tone), so the scripts need no asset files.

### Key concepts

- `MediaRef(kind="url" | "data" | "file_id")`: where the bytes live.
- `ImageBlock`, `DocumentBlock`, `AudioBlock`, `VideoBlock`: content blocks inside a `Message`, next to `TextBlock`.
- `MultimodalConfig`: per-agent limits such as `max_image_size_mb` and `max_image_dimension`.
- `InMemoryMediaStore` and `LocalFileMediaStore`: store bytes and return a key. Reference it as `graph://media/<key>`.
- `compile(media_store=..., media_policy=...)`: wires the store in, and sets which external URLs the server may download.
- `MediaFetchPolicy`: allowed hosts, content types, size cap and timeout for downloads.

### Which provider takes which media

| Media | gpt-5-mini (OpenAI) | gemini-2.5-flash (Google) |
|---|---|---|
| Image by URL | Yes, OpenAI fetches it | Yes, the server downloads it under `MediaFetchPolicy` |
| Image by base64 | Yes | Yes |
| PDF by URL | Yes, with `api_style="responses"` | Yes, downloaded under the policy |
| Audio | Not covered here | Yes, inline base64 |
| Video | No | Yes, inline base64, or URL under a policy that allows video |
| Media-store reference (`graph://media/...`) | Not supported for `gpt-5-mini` (see below) | Yes |

> **Warning:** Known limits in the current library. The capability table behind media-store resolution has no entry for `gpt-5-mini`, so a `graph://media/...` reference sent to it raises `UnsupportedMediaInputError`. Use URL or base64 with OpenAI, and the media store with Gemini. Audio references into a media store are not resolved either, so send audio as base64.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph/agentflow
pip install "10xgraph[openai,google-genai]"
export OPENAI_API_KEY=...    # image_and_document.py
export GEMINI_API_KEY=...    # audio_and_video.py, media_store.py

python examples/multimodal/image_and_document.py
python examples/multimodal/audio_and_video.py                 # generated tone
python examples/multimodal/audio_and_video.py talk.wav clip.mp4
python examples/multimodal/media_store.py
```

### How the code works

#### sample_media.py

This file builds media in memory so nothing needs downloading. `make_png` writes a gradient PNG by hand (signature, `IHDR`, `IDAT`, `IEND` chunks), `make_wav` writes a mono 16-bit sine tone with the `wave` module, and `b64` base64-encodes bytes for a `MediaRef`.

```python
def b64(data: bytes) -> str:
    return base64.b64encode(data).decode()
```

#### image_and_document.py

`MultimodalConfig` applies to images before they reach the provider:

```python
multimodal = MultimodalConfig(
    max_image_size_mb=5,
    max_image_dimension=1024,
)
```

It caps size and resizes large images. Oversized input is handled here instead of failing at the provider.

Chat Completions has no PDF input, so the document agent switches to the Responses API:

```python
document_agent = ReactAgent(
    model="gpt-5-mini",
    api_style="responses",
    system_prompt=[{"role": "system", "content": "Summarise documents in three bullet points."}],
)
```

An image by URL and an image by base64 differ only in the `MediaRef`:

```python
ref = MediaRef(kind="url", url=IMAGE_URL, mime_type="image/png")
```

```python
ref = MediaRef(kind="data", data_base64=b64(make_png()), mime_type="image/png")
```

A PDF is the same pattern with a `DocumentBlock`:

```python
ref = MediaRef(kind="url", url=PDF_URL, mime_type="application/pdf")
return Message(
    role="user", content=[TextBlock(text="Summarise this paper."), DocumentBlock(media=ref)]
)
```

OpenAI fetches URLs itself, so the server downloads nothing in this script.

#### audio_and_video.py

Gemini does not fetch URLs here. The server downloads them first, and `MediaFetchPolicy` says what is allowed:

```python
policy = MediaFetchPolicy(
    allowed_hosts=("storage.googleapis.com",),
    allowed_content_types=("video/*",),
    max_bytes=50 * 1024 * 1024,
    timeout=30.0,
)
```

The default policy only allows images and PDFs, so a hosted video is refused unless you widen it. Local files go in as inline base64, which is fine for short clips:

```python
ref = MediaRef(kind="data", data_base64=b64(data), mime_type=mime)
return Message(
    role="user", content=[TextBlock(text="Transcribe this audio."), AudioBlock(media=ref)]
)
```

The policy is passed at compile time with `agent.compile(media_policy=policy)`.

#### media_store.py

Base64 in every message bloats state and checkpoints. A media store keeps the bytes once and messages carry a short reference:

```python
key = await media_store.store(data=make_png(), mime_type="image/png")
ref = MediaRef(kind="url", url=f"{MEDIA_SCHEME}{key}", mime_type="image/png")
```

The reference is turned back into bytes at call time because the store is wired in at compile:

```python
app = agent.compile(
    checkpointer=InMemoryCheckpointer(),
    media_store=media_store,
    # Governs external URLs only. Store references never go through it.
    media_policy=MediaFetchPolicy(allowed_hosts=("upload.wikimedia.org",)),
)
```

The script runs the same message against `InMemoryMediaStore` (lost on exit, good for tests) and `LocalFileMediaStore` (files in a directory you choose).

### Full code

#### Full code: sample_media.py

```python
"""Tiny generated media so the examples run without any asset files."""

import base64
import io
import math
import struct
import wave
import zlib

def make_png(size: int = 64) -> bytes:
    """A size x size PNG with a red-to-blue gradient."""
    rows = b""
    for y in range(size):
        rows += b"\x00" + b"".join(
            bytes((255 - x * 255 // size, y * 255 // size // 4, x * 255 // size))
            for x in range(size)
        )

    def chunk(kind: bytes, data: bytes) -> bytes:
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    header = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(rows))
        + chunk(b"IEND", b"")
    )

def make_wav(seconds: float = 1.0, freq: float = 440.0, rate: int = 16000) -> bytes:
    """A mono 16-bit sine tone."""
    frames = b"".join(
        struct.pack("<h", int(12000 * math.sin(2 * math.pi * freq * i / rate)))
        for i in range(int(seconds * rate))
    )
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes(frames)
    return buf.getvalue()

def b64(data: bytes) -> str:
    return base64.b64encode(data).decode()
```

#### Full code: image_and_document.py

```python
"""Image and document input to OpenAI gpt-5-mini.

Shows the same image sent as an external URL and as inline base64, then a PDF sent by
URL. OpenAI fetches URLs itself, so the server downloads nothing. PDFs need the Responses
API, which is why the second agent sets api_style="responses".

Run:  python examples/multimodal/image_and_document.py
"""

import asyncio

from dotenv import load_dotenv
from sample_media import b64, make_png

from tenxgraph.core.state import DocumentBlock, ImageBlock, MediaRef, Message, TextBlock
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.media import MultimodalConfig

load_dotenv()

IMAGE_URL = (
    "https://upload.wikimedia.org/wikipedia/commons/4/47/PNG_transparency_demonstration_1.png"
)
PDF_URL = "https://arxiv.org/pdf/1706.03762"

# Applies to images before they reach the provider: size cap, resize, accepted types.
multimodal = MultimodalConfig(
    max_image_size_mb=5,
    max_image_dimension=1024,
)

vision_agent = ReactAgent(
    model="gpt-5-mini",
    system_prompt=[{"role": "system", "content": "Describe what you see in two sentences."}],
    multimodal_config=multimodal,
)

# Chat Completions has no PDF input. The Responses API takes a PDF as input_file.
document_agent = ReactAgent(
    model="gpt-5-mini",
    api_style="responses",
    system_prompt=[{"role": "system", "content": "Summarise documents in three bullet points."}],
)

def image_by_url() -> Message:
    ref = MediaRef(kind="url", url=IMAGE_URL, mime_type="image/png")
    return Message(
        role="user", content=[TextBlock(text="What is in this image?"), ImageBlock(media=ref)]
    )

def image_by_base64() -> Message:
    ref = MediaRef(kind="data", data_base64=b64(make_png()), mime_type="image/png")
    return Message(
        role="user", content=[TextBlock(text="Which colours do you see?"), ImageBlock(media=ref)]
    )

def document_by_url() -> Message:
    ref = MediaRef(kind="url", url=PDF_URL, mime_type="application/pdf")
    return Message(
        role="user", content=[TextBlock(text="Summarise this paper."), DocumentBlock(media=ref)]
    )

async def run(label: str, agent: ReactAgent, message: Message) -> None:
    app = agent.compile()
    result = await app.ainvoke({"messages": [message]}, {"thread_id": label})
    print(f"[{label}] {result['messages'][-1].text()}\n")
    await app.aclose()

async def main() -> None:
    await run("image-url", vision_agent, image_by_url())
    await run("image-base64", vision_agent, image_by_base64())
    await run("pdf-url", document_agent, document_by_url())

if __name__ == "__main__":
    asyncio.run(main())
```

#### Full code: audio_and_video.py

```python
"""Audio and video input to Gemini gemini-2.5-flash.

Audio goes in as inline base64 (a generated tone, or your own WAV/MP3). Video is read from
a local file you pass. Gemini does not fetch URLs itself here: the server downloads them
first, so a hosted video needs a MediaFetchPolicy that allows video types.

Run:  python examples/multimodal/audio_and_video.py [speech.wav] [clip.mp4]
"""

import asyncio
import sys
from pathlib import Path

from dotenv import load_dotenv
from sample_media import b64, make_wav

from tenxgraph.core.state import AudioBlock, MediaRef, Message, TextBlock, VideoBlock
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.media import MediaFetchPolicy

load_dotenv()

agent = ReactAgent(
    model="gemini-2.5-flash",
    system_prompt=[{"role": "system", "content": "Transcribe audio and describe video concisely."}],
)

# The default policy only allows images and PDFs. Be explicit about what the server may
# download, and from where.
policy = MediaFetchPolicy(
    allowed_hosts=("storage.googleapis.com",),
    allowed_content_types=("video/*",),
    max_bytes=50 * 1024 * 1024,
    timeout=30.0,
)

def audio_message(path: str | None) -> Message:
    data = Path(path).read_bytes() if path else make_wav()
    mime = "audio/mp3" if path and path.endswith(".mp3") else "audio/wav"
    ref = MediaRef(kind="data", data_base64=b64(data), mime_type=mime)
    return Message(
        role="user", content=[TextBlock(text="Transcribe this audio."), AudioBlock(media=ref)]
    )

def video_message(path: str) -> Message:
    # Inline base64 is fine for short clips. For a hosted file use
    # MediaRef(kind="url", url="https://storage.googleapis.com/...") and the policy above.
    ref = MediaRef(kind="data", data_base64=b64(Path(path).read_bytes()), mime_type="video/mp4")
    return Message(
        role="user", content=[TextBlock(text="Describe this video."), VideoBlock(media=ref)]
    )

async def main() -> None:
    audio_path = sys.argv[1] if len(sys.argv) > 1 else None
    video_path = sys.argv[2] if len(sys.argv) > 2 else None

    messages = {"audio": audio_message(audio_path)}
    if video_path:
        messages["video"] = video_message(video_path)
    else:
        print("No video path given, skipping the video example.\n")

    app = agent.compile(media_policy=policy)
    for label, message in messages.items():
        result = await app.ainvoke({"messages": [message]}, {"thread_id": label})
        print(f"[{label}] {result['messages'][-1].text()}\n")
    await app.aclose()

if __name__ == "__main__":
    asyncio.run(main())
```

#### Full code: media_store.py

```python
"""Reference media by key with a media store (Gemini gemini-2.5-flash).

Upload bytes once, keep only a small `graph://media/<key>` reference in messages and
checkpoints, and let the library turn it back into bytes at call time. Swap
InMemoryMediaStore for LocalFileMediaStore to keep files on disk between runs.

Run:  python examples/multimodal/media_store.py
"""

import asyncio
import tempfile

from dotenv import load_dotenv
from sample_media import make_png

from tenxgraph.core.state import ImageBlock, MediaRef, Message, TextBlock
from tenxgraph.prebuilt.agent import ReactAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer
from tenxgraph.storage.media import (
    InMemoryMediaStore,
    LocalFileMediaStore,
    MediaFetchPolicy,
    MultimodalConfig,
)
from tenxgraph.utils.media_scheme import MEDIA_SCHEME

load_dotenv()

agent = ReactAgent(
    model="gemini-2.5-flash",
    system_prompt=[{"role": "system", "content": "Describe images briefly."}],
    multimodal_config=MultimodalConfig(max_image_size_mb=5),
)

async def main() -> None:
    # In-memory: lost on exit, good for tests. Local files: a directory you control.
    stores = {
        "memory": InMemoryMediaStore(),
        "local": LocalFileMediaStore(base_dir=tempfile.mkdtemp(prefix="10xgraph-media-")),
    }

    for name, media_store in stores.items():
        # store() returns the key. The reference below is what lives in message state.
        key = await media_store.store(data=make_png(), mime_type="image/png")
        ref = MediaRef(kind="url", url=f"{MEDIA_SCHEME}{key}", mime_type="image/png")
        message = Message(
            role="user", content=[TextBlock(text="What is in this picture?"), ImageBlock(media=ref)]
        )

        app = agent.compile(
            checkpointer=InMemoryCheckpointer(),
            media_store=media_store,
            # Governs external URLs only. Store references never go through it.
            media_policy=MediaFetchPolicy(allowed_hosts=("upload.wikimedia.org",)),
        )
        result = await app.ainvoke({"messages": [message]}, {"thread_id": f"store-{name}"})
        print(f"[{name}] {result['messages'][-1].text()}\n")
        await app.aclose()

if __name__ == "__main__":
    asyncio.run(main())
```

Source on GitHub: [examples/multimodal](https://github.com/10xGraph/10xGraph/tree/main/agentflow/examples/multimodal)

### Expected output

Illustrative output.

```text
[image-url] A transparent PNG test image: a figure on a checkerboard background.
[image-base64] A smooth gradient from red on the left to blue on the right.
[audio] A steady tone with no speech.
[memory] A gradient that shifts from red to blue.
```

> **Tip:** Using a different model. Change the model string and install the matching extra, for example `"claude-sonnet-5-5"` with `anthropic` for image and PDF input. Check what the new provider accepts before sending audio or video.

### Next steps

- [Realtime audio](#realtime-audio-example)
- [RAG](/docs/build/prebuilt/rag-agent#example)
- [Quickstart: prebuilt ReAct agent](/docs/get-started/first-agent#example)

<a id="realtime-audio"></a>
## Realtime audio with Gemini Live

This section builds a live audio-to-audio agent with `AudioAgent` and Gemini Live. A realtime graph does not run through `invoke` or `stream`: the provider owns the turn loop and 10xGraph wraps it.

### Install

```bash
pip install "10xgraph[realtime]"
```

The `realtime` extra pulls in `google-genai`. Provider SDK imports are lazy: importing `tenxgraph.core.realtime` never loads the SDK unless you open a session.

Set your credentials:

```bash
export GEMINI_API_KEY=your-api-key

```

`GOOGLE_API_KEY` also works. The model is the string you pass to `AudioAgent` and `RealtimeConfig`; the examples use `gemini-3.8-live`. Google renames Live models often, so check which one your key can use.

For Vertex AI, pass `use_vertex_ai=True` to `AudioAgent(...)` and set `GOOGLE_CLOUD_PROJECT` (and optionally `GOOGLE_CLOUD_LOCATION`, default `us-central1`). Credentials come from Application Default Credentials. The `GOOGLE_GENAI_USE_VERTEXAI` variable is not used for realtime sessions.

### Audio format

| Direction | Format |
|---|---|
| Input (you -> model) | PCM16, mono, 16 kHz |
| Output (model -> you) | PCM16, mono, 24 kHz |

Raw audio is never stored. Finished transcripts are persisted as `Message` objects with `metadata={"modality": "audio"}`.

### Quick start: WAV file in, WAV file out

```python
import asyncio
import wave

from tenxgraph.core.realtime.base import OUTPUT_SAMPLE_RATE, RealtimeConfig
from tenxgraph.core.realtime.queue import LiveInputQueue
from tenxgraph.prebuilt.agent import AudioAgent

MODEL = "gemini-3.8-live"

# 1. Compile the agent once.
app = AudioAgent(
    MODEL,
    realtime_config=RealtimeConfig(
        model=MODEL,
        voice="Puck",
        system_instruction="You are a concise voice assistant.",
    ),
).compile()

async def main():
    # 2. Open a WAV file for output (24 kHz, mono, PCM16).
    out = wave.open("out.wav", "wb")
    out.setnchannels(1)
    out.setsampwidth(2)
    out.setframerate(OUTPUT_SAMPLE_RATE)

    # 3. Create the input queue and load your audio.
    with wave.open("input.wav", "rb") as wf:
        sample_rate = wf.getframerate()
        pcm = wf.readframes(wf.getnframes())

    queue = LiveInputQueue()

    # 4. Stream input audio in ~100 ms chunks.
    chunk = (sample_rate // 10) * 2  # 100 ms at 2 bytes/sample
    for offset in range(0, len(pcm), chunk):
        queue.send_audio(pcm[offset : offset + chunk], sample_rate=sample_rate)
        await asyncio.sleep(0.0)  # yield so the pump can flush to the socket

    # 5. Iterate events until the session ends.
    try:
        async for event in app.arealtime(queue, {"thread_id": "demo"}):
            if event.type == "audio_delta":
                out.writeframes(event.data)
            elif event.type == "input_transcript" and event.finished:
                print(f"you:   {event.text}")
            elif event.type == "output_transcript" and event.finished:
                print(f"agent: {event.text}")
            elif event.type == "turn_complete":
                queue.close()  # end after the first model turn
    finally:
        out.close()
        await app.aclose()

asyncio.run(main())
```

`input.wav` must be mono 16-bit PCM at 16 kHz. The example in `examples/realtime_audio/audio_agent_file.py` is the reference for this pattern.

### Building an AudioAgent

`AudioAgent` is a React-style builder that wraps a `LiveAgent` as the graph root. It mirrors `ReactAgent`'s construction surface.

```python
from tenxgraph.core.realtime.base import RealtimeConfig, VADConfig
from tenxgraph.prebuilt.agent import AudioAgent

def get_weather(location: str) -> str:
    """Get the current weather for a city."""
    return f"It is 22 degrees and sunny in {location}."

app = AudioAgent(
    "gemini-3.8-live",
    realtime_config=RealtimeConfig(
        model="gemini-3.8-live",
        voice="Puck",
        system_instruction="You are a helpful voice assistant. Keep answers brief.",
        input_audio_transcription=True,
        output_audio_transcription=True,
    ),
    tools=[get_weather],
).compile()
```

#### compile() parameters

`compile()` takes the same arguments as the other prebuilt agents, such as `checkpointer`, `store`, `callback_manager` and `shutdown_timeout`. A `media_store` raises `ValueError`: images and video go frame by frame through `LiveInputQueue.send_image()` and are never stored.

### Driving a session with arealtime

```python
queue = LiveInputQueue()

async for event in app.arealtime(
    queue,
    config={"thread_id": "my-thread"},
    state=None,       # optional AgentState; use to pre-seed custom state fields
):
    match event.type:
        case "audio_delta":
            # PCM16 chunk at 24 kHz; write to speaker or file
            speaker.write(event.data)
        case "input_transcript":
            if event.finished:
                print(f"you: {event.text}")
        case "output_transcript":
            if event.finished:
                print(f"agent: {event.text}")
        case "tool_call":
            print(f"calling {event.name}({event.args})")
        case "turn_complete":
            ...   # model finished speaking; re-enable mic if in echo-safe mode
        case "interrupted":
            ...   # barge-in; flush audio playback buffer
        case "error":
            print(f"error ({event.code}): {event.message}")
            if event.fatal:
                break

queue.close()  # signal end of input
await app.aclose()
```

`arealtime` is an async generator. It yields `RealtimeEvent` objects (see the [reference](/docs/reference/python/media#realtime) for the full event union).

`realtime(queue, config, state)` is the synchronous equivalent: it drives a private event loop. Do not call it from inside an async context or a running event loop.

### LiveInputQueue

`LiveInputQueue` decouples audio capture from the network pump. All `send_*` methods are synchronous and non-blocking (`put_nowait`), so they are safe to call from audio callbacks on any thread.

```python
from tenxgraph.core.realtime.queue import LiveInputQueue

queue = LiveInputQueue()

# Audio input (PCM16, default 16 kHz)
queue.send_audio(pcm16_bytes)
queue.send_audio(pcm16_bytes, sample_rate=16000)

# Text input (injected as a user turn)
queue.send_text("What is the weather in Tokyo?")

# Image input (still image or video frame)
with open("frame.jpg", "rb") as f:
    queue.send_image(f.read())                    # default mime_type="image/jpeg"
    queue.send_image(f.read(), mime_type="image/jpeg")

# Manual VAD / push-to-talk (only when vad.enabled=False)
queue.send_activity_start()
queue.send_activity_end()

# End the session
queue.close()
```

Once closed, further sends are dropped silently. Image frames are not persisted to history; on reconnect only text transcripts are reseeded.

### Tools

Tools are advertised to the model at connect time through the same `ToolNode` mechanism as `ReactAgent`. The model calls them during a turn; 10xGraph dispatches the call and returns the result before the model continues speaking.

```python
from tenxgraph.utils import tool

@tool
def lookup_order(order_id: str) -> str:
    """Look up a customer order by ID."""
    return f"Order {order_id} ships tomorrow."

app = AudioAgent(
    "gemini-3.8-live",
    realtime_config=RealtimeConfig(model="gemini-3.8-live"),
    tools=[lookup_order],
).compile()
```

Tool events appear in the stream as `ToolCallEvent` (before execution) and `ToolResultEvent` (after). Handoff to other agents is not wired into realtime sessions.

**A tool call runs once per thread.** If the provider re-sends a call after a reconnect, or a new session on the same thread repeats it, 10xGraph returns the recorded result instead of running the tool again. The key is the thread id, a hash of the tool name and arguments, and the provider's call id, and it needs a checkpointer on the session. This matters for tools with side effects such as payments or emails. See [Tool call deduplication](/docs/reference/python/media#realtime).

### System prompt, skills, and memory

`system_prompt`, `skills`, and `memory` work the same as `ReactAgent`. They are flattened into Gemini Live's single `system_instruction` string at connect time. `{field}` placeholders in the prompt are interpolated from state at connect time.

```python
AudioAgent(
    MODEL,
    realtime_config=RealtimeConfig(model=MODEL),
    system_prompt=[
        {"role": "system", "content": "You are a helpful assistant for {user_name}."}
    ],
    skills=skill_config,
    memory=memory_config,
)
```

`system_instruction` is fixed for the session (Gemini Live does not allow mid-session instruction updates). State-dependent content is a connect-time snapshot. For mid-session dynamic behavior, use `activate_skill` or memory tools.

### Image and video input

Send still images or video frames directly through the queue. Gemini Live accepts individual frames; send video as a stream of frames (~1 fps is the model's effective ceiling).

```python
import time

import cv2  # pip install opencv-python

cap = cv2.VideoCapture(0)  # laptop camera
while cap.isOpened():
    ret, frame = cap.read()
    if not ret:
        break
    _, jpeg = cv2.imencode(".jpg", frame)
    queue.send_image(jpeg.tobytes())
    time.sleep(1.0)  # ~1 fps
```

### Checkpointing and cross-session resume

Pass a checkpointer to `compile()` to persist transcripts and resumption handles across connections.

```python
import os

from tenxgraph.storage.checkpointer import InMemoryCheckpointer, PgCheckpointer

# Development
app = AudioAgent(MODEL, ...).compile(
    checkpointer=InMemoryCheckpointer()
)

# Production (needs the pg_checkpoint extra; Postgres plus Redis)
app = AudioAgent(MODEL, ...).compile(
    checkpointer=PgCheckpointer(
        postgres_dsn=os.environ["DATABASE_URL"],
        redis_url=os.environ["REDIS_URL"],
    )
)
```

Within a session, the runtime automatically reconnects on transient drops and uses the Gemini session resumption handle (stored in the checkpointer thread metadata) to restore provider-side context. When no handle is available, persisted transcripts are reseeded into the fresh session.

To resume across separate `arealtime` calls (different processes or restarts), the same `thread_id` and a persistent checkpointer are all that is required.

### Reconnection behavior

Reconnection is automatic and transparent. Two cases:

| Trigger | Behavior |
|---|---|
| `go_away` (planned provider rotation) | Reconnect immediately, no backoff. |
| Transient drop / receive error | Exponential backoff: `min(base * 2^(n-1), max_delay)`, up to `max_attempts`. After that, fatal `ErrorEvent(code="reconnect_failed")` ends the session. |

Configure via `RealtimeConfig.reconnect`:

```python
from tenxgraph.core.realtime.base import RealtimeConfig, ReconnectConfig

config = RealtimeConfig(
    model=MODEL,
    reconnect=ReconnectConfig(
        base_delay=0.5,    # seconds
        max_delay=10.0,    # seconds
        max_attempts=5,    # set 0 to disable error-driven reconnect
    ),
)
```

### API server WebSocket bridge

When the configured graph is rooted at a `LiveAgent` (i.e. built with `AudioAgent`), `10xgraph dev` automatically exposes a WebSocket endpoint at `/v1/graph/live`.

#### Setup

`10xgraph.json`:

```json
{
  "agent": "graph:app",
  "env": ".env"
}
```

```python
# graph.py
import os
from tenxgraph.core.realtime.base import RealtimeConfig
from tenxgraph.prebuilt.agent import AudioAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer

MODEL = os.getenv("GEMINI_LIVE_MODEL", "gemini-3.8-live")
checkpointer = InMemoryCheckpointer()
app = AudioAgent(
    MODEL,
    realtime_config=RealtimeConfig(model=MODEL, voice="Puck"),
).compile(checkpointer=checkpointer)
```

```bash
export GEMINI_API_KEY=...
10xgraph dev --no-open
# WebSocket available at ws://localhost:8000/v1/graph/live
```

The init frame, the binary and JSON frames in each direction and the server limits on `model` and `tools_tags` are in [WebSockets: realtime audio](/docs/serve/call-your-agent#websockets). Image and video input is SDK-only: the bridge does not forward image frames.

### Live microphone example

The `examples/realtime_audio/audio_agent_mic.py` example shows full-duplex microphone input with speaker output and barge-in. Run it with:

```bash
pip install sounddevice
export GEMINI_API_KEY=...
python examples/realtime_audio/audio_agent_mic.py
# say: "What's the weather in Tokyo?"   (Ctrl+C to stop)
```

### Forcing rules

- A graph containing a `LiveAgent` must use `arealtime()` or `realtime()`. Calling `invoke`, `ainvoke`, `stream`, or `astream` raises `RuntimeError`.
- `arealtime()` requires a graph rooted at exactly one `LiveAgent`. Passing an ordinary graph raises. Passing a graph with more than one `LiveAgent` raises.
- `realtime()` (sync) raises if called from inside a running event loop. Use `arealtime()` from async contexts.

### Run it in production

Realtime audio runs over a long-lived connection, so authenticate the socket and apply the WebSocket limits from `10xgraph.json`. See [WebSockets](/docs/serve/call-your-agent#websockets), [Server auth](/docs/serve/security/auth) and [Rate limiting](/docs/serve/security/protect-the-server#rate-limiting).

<a id="realtime-audio-example"></a>
## Example: realtime voice agent

A realtime agent hears audio and answers with audio while the conversation is still going, instead of waiting for a full request and reply. This example builds a voice assistant on Google Gemini Live with the prebuilt `AudioAgent`. It can call a tool by voice, and it runs three ways: from a WAV file, from your microphone, or over a WebSocket on the 10xGraph API server.

### What you will build

A voice assistant that listens and talks back in real time, and calls a `get_weather` tool when asked about the weather. There are three ways to run it: a headless WAV file in and out, a live microphone with speaker playback, and over a WebSocket through the 10xGraph API server.

Realtime currently supports Gemini Live only, so these examples have no model choice to make.

### Key concepts

- `AudioAgent`: the prebuilt realtime agent. Tools passed to it are advertised to the model.
- `RealtimeConfig`: model, voice, system instruction, transcription and VAD settings.
- `LiveInputQueue`: non-blocking queue you push PCM16 audio into with `send_audio`.
- `CompiledGraph.arealtime(queue, config)`: async iterator of events (`audio_delta`, `input_transcript`, `output_transcript`, `tool_call`, `turn_complete`, `interrupted`, `error`).
- `/v1/graph/live`: the WebSocket endpoint the API server exposes for the same agent.

### Run it

```bash
git clone https://github.com/10xGraph/10xGraph.git
cd 10xGraph/agentflow
pip install "10xgraph[realtime]"          # pulls in google-genai
pip install sounddevice                   # microphone example only
pip install 10xgraph-api                  # API server example only
export GEMINI_API_KEY=...

# 1. Headless: 16 kHz mono PCM16 WAV in, out.wav out
python examples/realtime_audio/audio_agent_file.py path/to/input.wav

# 2. Microphone and speakers
python examples/realtime_audio/audio_agent_mic.py

# 3. API server WebSocket
cd examples/realtime_audio && 10xgraph dev --no-open
```

To use Vertex AI instead, set `GOOGLE_GENAI_USE_VERTEXAI=true` (the microphone script reads it and passes `use_vertex_ai=True` to `AudioAgent`; the library itself does not read this variable). The model string is `gemini-3.8-live`, the name used in the library's tests. Google changes Live model names often, so check the Live API docs for what your key can use and edit `MODEL` in the file.

### How the code works

#### audio_agent_file.py

This is the simplest way to check your setup. No microphone or speaker is needed.

The agent is built from a `RealtimeConfig` and one tool:

```python
config = RealtimeConfig(
    model=MODEL,
    voice="Puck",
    system_instruction="You are a concise voice assistant. Answer in one or two sentences.",
)
return AudioAgent(MODEL, realtime_config=config, tools=[get_weather]).compile()
```

Audio goes in through a `LiveInputQueue`. The feeder sends the file in 100 ms chunks, the size a live microphone would produce:

```python
chunk = (sample_rate // 10) * 2  # 100 ms * 2 bytes/sample
for offset in range(0, len(pcm), chunk):
    queue.send_audio(pcm[offset : offset + chunk], sample_rate=sample_rate)
    await asyncio.sleep(0.0)  # yield so the pump task can flush to the socket
```

The `sleep(0.0)` hands control back to the event loop so the audio is flushed to the socket while the file is still being read. Events come out of `arealtime`:

```python
async for event in app.arealtime(queue, {"thread_id": "audio-file-demo"}):
    if event.type == "audio_delta":
        out.writeframes(event.data)
    elif event.type == "input_transcript" and event.finished:
        print(f"you:   {event.text}")
    elif event.type == "output_transcript" and event.finished:
        print(f"agent: {event.text}")
    elif event.type == "tool_call":
        print(f"[tool] {event.name}({event.args})")
    elif event.type == "turn_complete":
        queue.close()  # one turn for this demo: end the session
```

The model's audio (24 kHz) is written to `out.wav`. Automatic voice activity detection finds the end of your speech, so the script never has to signal it. It closes the queue after the first `turn_complete`, which ends the session.

#### audio_agent_mic.py

This adds a microphone and speakers. The main problem is echo: without echo cancellation, the speaker output leaks into the mic and the model hears itself. The script mutes the mic while the agent talks.

```python
def on_mic(indata, _frames, _time, _status) -> None:
    # PortAudio calls this on its own thread; marshal onto the event loop so the
    # asyncio-backed queue is touched only from the loop thread.
    if agent_speaking["on"] and not FULL_DUPLEX:
        return  # muted while the agent talks (echo guard)
    loop.call_soon_threadsafe(queue.send_audio, bytes(indata))
```

The audio callback runs on a PortAudio thread, so it uses `call_soon_threadsafe` to touch the queue from the event loop thread only. The event loop sets the gate and releases it after a short tail so the speaker can drain:

```python
if event.type == "audio_delta":
    agent_speaking["on"] = True  # mute the mic for the duration of the reply
    speaker.write(event.data)  # play the model's voice
elif event.type == "turn_complete":
    # Reopen the mic after the speaker has drained the buffered tail.
    loop.call_later(MUTE_TAIL_SEC, unmute)
```

With headphones, set `MIC_FULL_DUPLEX=1` to allow barge-in. Then an `interrupted` event flushes the audio already queued for playback:

```python
elif event.type == "interrupted":
    # Barge-in (full-duplex only): discard audio already queued for playback.
    speaker.stop()
    speaker.start()
    agent_speaking["on"] = False
```

The `get_weather` tool here uses a small canned table so different cities give different answers. Replace its body with a real API call and nothing else changes.

#### graph.py and 10xgraph.json

For the server, the agent is compiled at module level and exposed as `app`:

```python
checkpointer = InMemoryCheckpointer()

app = AudioAgent(
    MODEL,
    realtime_config=RealtimeConfig(
        model=MODEL,
        voice="Puck",
        system_instruction="You are a concise, friendly voice assistant.",
    ),
    tools=[get_weather],
).compile(checkpointer=checkpointer)
```

`10xgraph.json` tells the server where to find it:

```json
{
  "agent": "graph:app",
  "env": ".env"
}
```

The server then offers a WebSocket at `/v1/graph/live`:

- First frame: a JSON control frame such as `{"model": "...", "thread_id": "abc", "voice": "Puck"}`. Fields present override the build-time config for that session.
- Upstream: a binary frame is PCM16 input audio. A JSON frame is `{"type": "text" | "activity_start" | "activity_end" | "close", ...}`.
- Downstream: a binary frame is PCM16 model audio. A JSON text frame is any other event.

### Full code

#### Full code: audio_agent_file.py

```python
"""Realtime audio-to-audio from a WAV file, using AudioAgent + Gemini Live.

No microphone or speaker required. This streams a 16 kHz mono PCM16 WAV into the live
session, writes the model's 24 kHz audio reply to ``out.wav``, and prints the input and
output transcripts plus any tool calls. It is the headless counterpart to
``audio_agent_mic.py`` and is the easiest way to sanity-check your setup.

Setup:  pip install "10xgraph[realtime]" and set GEMINI_API_KEY
Run:    python examples/realtime_audio/audio_agent_file.py path/to/input.wav

``input.wav`` must be mono, 16-bit PCM, 16 kHz (the format Gemini Live expects for input).
"""

import asyncio
import os
import sys
import wave

from dotenv import load_dotenv

from tenxgraph.core.realtime.base import OUTPUT_SAMPLE_RATE, RealtimeConfig
from tenxgraph.core.realtime.queue import LiveInputQueue
from tenxgraph.prebuilt.agent import AudioAgent

load_dotenv()

# Gemini Live is the only realtime provider today. Check Google's Live API docs for the
# model names available to your key.
MODEL = "gemini-3.8-live"

def get_weather(location: str) -> str:
    """Return the current weather for a city. Called by the model during the conversation."""
    return f"It is 22 degrees Celsius and sunny in {location}."

def build_app():
    """Compile a single realtime audio agent with one tool and a voice."""
    config = RealtimeConfig(
        model=MODEL,
        voice="Puck",
        system_instruction="You are a concise voice assistant. Answer in one or two sentences.",
    )
    return AudioAgent(MODEL, realtime_config=config, tools=[get_weather]).compile()

def read_pcm16(path: str) -> tuple[int, bytes]:
    """Read a mono PCM16 WAV file, returning (sample_rate, raw_pcm_bytes)."""
    with wave.open(path, "rb") as wf:
        if wf.getsampwidth() != 2 or wf.getnchannels() != 1:
            raise ValueError("input must be mono, 16-bit PCM (sampwidth=2, channels=1)")
        return wf.getframerate(), wf.readframes(wf.getnframes())

async def feed_audio(queue: LiveInputQueue, pcm: bytes, sample_rate: int) -> None:
    """Stream the file into the session in ~100 ms chunks (the audio hot path)."""
    chunk = (sample_rate // 10) * 2  # 100 ms * 2 bytes/sample
    for offset in range(0, len(pcm), chunk):
        queue.send_audio(pcm[offset : offset + chunk], sample_rate=sample_rate)
        await asyncio.sleep(0.0)  # yield so the pump task can flush to the socket
    # Automatic VAD detects end-of-speech; we leave the queue open to receive the reply
    # and close it from the main loop once the model finishes its turn.

async def main() -> None:
    in_path = sys.argv[1] if len(sys.argv) > 1 else "input.wav"
    if not os.path.exists(in_path):
        sys.exit(f"Provide a 16 kHz mono PCM16 WAV path. Not found: {in_path}")

    sample_rate, pcm = read_pcm16(in_path)
    app = build_app()
    queue = LiveInputQueue()

    out = wave.open("out.wav", "wb")
    out.setnchannels(1)
    out.setsampwidth(2)
    out.setframerate(OUTPUT_SAMPLE_RATE)

    feeder = asyncio.create_task(feed_audio(queue, pcm, sample_rate))
    try:
        async for event in app.arealtime(queue, {"thread_id": "audio-file-demo"}):
            if event.type == "audio_delta":
                out.writeframes(event.data)
            elif event.type == "input_transcript" and event.finished:
                print(f"you:   {event.text}")
            elif event.type == "output_transcript" and event.finished:
                print(f"agent: {event.text}")
            elif event.type == "tool_call":
                print(f"[tool] {event.name}({event.args})")
            elif event.type == "turn_complete":
                queue.close()  # one turn for this demo: end the session
    finally:
        feeder.cancel()
        out.close()
        await app.aclose()

    print("Wrote model audio reply to out.wav")

if __name__ == "__main__":
    asyncio.run(main())
```

#### Full code: audio_agent_mic.py

```python
"""Live voice weather assistant -- AudioAgent + Gemini Live, React-style tool calling.

Talk to it through your microphone and it talks back in real time. Ask "what's the
weather in Tokyo?" and the model calls the ``get_weather`` tool, then speaks the answer
it gets back -- the realtime analog of a ReactAgent's reason -> tool -> respond loop.

Features
    - Voice playback: the model's reply is played out loud on your speakers.
    - Tool calling: ``get_weather`` is advertised to the model and invoked on demand.
    - Echo-safe by default: the mic is muted while the agent is speaking, so it doesn't
      hear (and reply to) its own voice through your speakers.

Echo / feedback
    Without echo cancellation, your speaker audio leaks into the mic and the model
    transcribes its own replies as your input. This demo avoids that by muting the mic
    while the agent talks (half-duplex). Use headphones and set MIC_FULL_DUPLEX=1 for
    true full duplex with barge-in (speak over the agent to interrupt it).

Setup:  pip install "10xgraph[realtime]" sounddevice, and set GEMINI_API_KEY
        (or the Vertex AI environment variables, see README)
Run:    python examples/realtime_audio/audio_agent_mic.py
        then say e.g. "What's the weather in Paris?" and press Ctrl+C to stop.
"""

import asyncio
import contextlib
import os
import sys

from dotenv import load_dotenv

from tenxgraph.core.realtime.base import INPUT_SAMPLE_RATE, OUTPUT_SAMPLE_RATE, RealtimeConfig
from tenxgraph.core.realtime.queue import LiveInputQueue
from tenxgraph.prebuilt.agent import AudioAgent

load_dotenv()

# Use Vertex AI (service account / ADC) when GOOGLE_GENAI_USE_VERTEXAI is set; otherwise
# use a Gemini API key. Live model names can differ between the two, so check Google's
# Live API docs for what your project can use.
USE_VERTEX = os.getenv("GOOGLE_GENAI_USE_VERTEXAI", "").strip().lower() in ("1", "true", "yes")
MODEL = "gemini-3.8-live"
MIC_BLOCK = INPUT_SAMPLE_RATE // 10  # 100 ms frames
# Full duplex (no mic muting) -- only sensible with headphones, enables barge-in.
FULL_DUPLEX = os.getenv("MIC_FULL_DUPLEX", "").strip().lower() in ("1", "true", "yes")
# How long to keep the mic muted after the agent's turn ends, to let the speaker drain.
MUTE_TAIL_SEC = 0.4

# A tiny canned forecast table so different cities give different answers. Swap the body
# for a real HTTP call to a weather API and nothing else here changes.
_FORECASTS = {
    "tokyo": "18 degrees Celsius, light rain",
    "paris": "24 degrees Celsius and sunny",
    "london": "15 degrees Celsius, overcast",
    "new york": "21 degrees Celsius, partly cloudy",
    "san francisco": "17 degrees Celsius, foggy",
}

def get_weather(location: str) -> str:
    """Get the current weather for a city. Call this whenever the user asks about weather.

    Args:
        location: The city name, e.g. "Tokyo" or "Paris".
    """
    forecast = _FORECASTS.get(location.strip().lower(), "22 degrees Celsius and clear")
    print(f"  [tool] get_weather(location={location!r}) -> {forecast}")
    return f"The weather in {location} is {forecast}."

def build_app():
    config = RealtimeConfig(
        model=MODEL,
        voice="Puck",
        system_instruction=(
            "You are a friendly, concise voice assistant. When the user asks about the "
            "weather, always call the get_weather tool and answer using its result. "
            "Keep replies to one or two sentences."
        ),
    )
    return AudioAgent(
        MODEL, realtime_config=config, tools=[get_weather], use_vertex_ai=USE_VERTEX
    ).compile()

async def main() -> None:
    try:
        import sounddevice as sd
    except ImportError:
        sys.exit("This example needs sounddevice:  pip install sounddevice")

    app = build_app()
    queue = LiveInputQueue()
    loop = asyncio.get_running_loop()

    # Mic gate: while the agent is speaking we drop mic frames so its own voice (played on
    # the speaker and picked up by the mic) is never sent back as user input. Disabled in
    # full-duplex mode (headphones), where barge-in is wanted instead.
    agent_speaking = {"on": False}

    def on_mic(indata, _frames, _time, _status) -> None:
        # PortAudio calls this on its own thread; marshal onto the event loop so the
        # asyncio-backed queue is touched only from the loop thread.
        if agent_speaking["on"] and not FULL_DUPLEX:
            return  # muted while the agent talks (echo guard)
        loop.call_soon_threadsafe(queue.send_audio, bytes(indata))

    def unmute() -> None:
        agent_speaking["on"] = False

    speaker = sd.RawOutputStream(samplerate=OUTPUT_SAMPLE_RATE, channels=1, dtype="int16")
    mic = sd.RawInputStream(
        samplerate=INPUT_SAMPLE_RATE,
        channels=1,
        dtype="int16",
        blocksize=MIC_BLOCK,
        callback=on_mic,
    )
    speaker.start()
    mic.start()
    mode = "full-duplex (barge-in)" if FULL_DUPLEX else "echo-safe (mic muted while agent talks)"
    print(f"Listening [{mode}]. Try: 'What's the weather in Tokyo?'   (Ctrl+C to stop)")

    try:
        async for event in app.arealtime(queue, {"thread_id": "audio-mic-demo"}):
            if event.type == "audio_delta":
                agent_speaking["on"] = True  # mute the mic for the duration of the reply
                speaker.write(event.data)  # play the model's voice
            elif event.type == "turn_complete":
                # Reopen the mic after the speaker has drained the buffered tail.
                loop.call_later(MUTE_TAIL_SEC, unmute)
            elif event.type == "interrupted":
                # Barge-in (full-duplex only): discard audio already queued for playback.
                speaker.stop()
                speaker.start()
                agent_speaking["on"] = False
            elif event.type == "input_transcript" and event.finished:
                print(f"you:   {event.text}")
            elif event.type == "output_transcript" and event.finished:
                print(f"agent: {event.text}")
            elif event.type == "tool_call":
                print(f"  [tool-call requested] {event.name}({event.args})")
            elif event.type == "error":
                print(f"  [error] {event.message}")
    except (KeyboardInterrupt, asyncio.CancelledError):
        print("\nStopping...")
    finally:
        queue.close()
        mic.stop()
        mic.close()
        speaker.stop()
        speaker.close()
        await app.aclose()

if __name__ == "__main__":
    with contextlib.suppress(KeyboardInterrupt):
        asyncio.run(main())
```

#### Full code: graph.py

```python
"""Realtime AudioAgent exposed through the 10xGraph API server.

`10xgraph.json` points the server at `app` below. The server then offers a WebSocket at
/v1/graph/live that bridges client audio to this agent: binary PCM16 frames upstream,
model audio back as binary frames, transcripts and tool calls as JSON.

Run:  cd examples/realtime_audio && 10xgraph dev --no-open
"""

from dotenv import load_dotenv

from tenxgraph.core.realtime.base import RealtimeConfig
from tenxgraph.prebuilt.agent import AudioAgent
from tenxgraph.storage.checkpointer import InMemoryCheckpointer

load_dotenv()

# Gemini Live is the only realtime provider today. Model names change often, so check
# Google's Live API docs for what your key can use.
MODEL = "gemini-3.8-live"

def get_weather(location: str) -> str:
    """Return the current weather for a city. Called by the model during the conversation."""
    return f"It is 22 degrees Celsius and sunny in {location}."

checkpointer = InMemoryCheckpointer()

app = AudioAgent(
    MODEL,
    realtime_config=RealtimeConfig(
        model=MODEL,
        voice="Puck",
        system_instruction="You are a concise, friendly voice assistant.",
    ),
    tools=[get_weather],
).compile(checkpointer=checkpointer)
```

#### Full code: 10xgraph.json

```json
{
  "agent": "graph:app",
  "env": ".env"
}
```

Source on GitHub: [examples/realtime_audio](https://github.com/10xGraph/10xGraph/tree/main/agentflow/examples/realtime_audio)

### Expected output

Illustrative output from the microphone script.

```text
Listening [echo-safe (mic muted while agent talks)]. Try: 'What's the weather in Tokyo?'
  [tool-call requested] get_weather({'location': 'Tokyo'})
  [tool] get_weather(location='Tokyo') -> 18 degrees Celsius, light rain
you:   What's the weather in Tokyo?
agent: It's 18 degrees and raining lightly in Tokyo.
```

> **Note:** Using a different model. Edit `MODEL` and the `model` in `RealtimeConfig` to another Gemini Live model name. Other providers are not available for realtime yet. For a turn-based voice flow with another provider, transcribe, run a `ReactAgent`, and synthesise speech separately.

### Next steps

- [Multimodal input](#example)
- [Streaming](/docs/build/streaming#example)
- [Quickstart: prebuilt ReAct agent](/docs/get-started/first-agent#example)

## Related pages

- [REST API files endpoint](/docs/serve/call-your-agent#files): how the API server manages file upload and media serving.
- [TypeScript client files](/docs/client/media): using the client SDK for multimodal requests.
- [State and messages](/docs/build/graphs#state-and-messages): the full message structure and block types.
