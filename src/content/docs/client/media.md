---
title: "Files, multimodal messages and realtime audio"
description: "Upload files with uploadFile() in the TypeScript client, reference them by file_id in messages, and stream live PCM16 audio with client.realtime()."
section: "Client"
group: "Features"
order: 50
label: "Files and media"
updated: "2026-12-23"
---

Upload a file once, then reference it by `file_id` in as many messages as you need. The server checks access on every use and resolves the file when it calls the model.

This page covers file uploads and multimodal messages first, then [realtime audio](#realtime-audio) for voice conversations with a live agent over a WebSocket.

## On this page

- [Prerequisites](#prerequisites)
- Files, steps 1 to 8: [check the configuration](#step-1-check-the-servers-configuration-first), [upload](#step-2-upload-a-file), [build a message](#step-3-build-a-message-with-media), [send it](#step-4-send-the-message), [reuse files](#step-5-reuse-files-across-turns), [metadata and URLs](#step-6-fetch-file-metadata-and-refresh-urls), [download](#step-7-download-a-file), [delete](#step-8-delete-a-file)
- [Supported file types](#supported-file-types) and [common errors](#common-errors)
- [Realtime audio](#realtime-audio): PCM16 player, microphone capture, session, push-to-talk, transcripts, interruption

## Prerequisites

- A configured `TenxGraphClient`. See [create-client](/docs/client#create-the-client).
- The API server running with media storage configured. You can check with `getMultimodalConfig()` before uploading.
- A model that supports the media type you send.

## Step 1: Check the server's configuration first

Before uploading, read the server's limits and media handling mode:

```ts
const config = await client.getMultimodalConfig();

const {
  media_storage_type,   // 'memory' | 'local' | 'cloud'
  media_max_size_mb,    // server default is 25
  document_handling,    // 'extract_text' | 'pass_raw' | 'skip'
} = config.data;
```

What each `document_handling` value does is in [Document handling modes](/docs/serve/call-your-agent#files).

Use these settings to validate user input and show appropriate UI:

```ts
const acceptsDocuments = config.data.document_handling !== 'skip';
const maxBytes = config.data.media_max_size_mb * 1024 * 1024;

if (!acceptsDocuments && file.type.startsWith('application/')) {
  // Show "images only" message to the user
}

if (file.size > maxBytes) {
  // Show "file too large" message
}
```

## Step 2: Upload a file

`uploadFile()` accepts a `File`, a `Blob`, or `{ data: Blob; filename: string }`. There are no options, no purpose parameter, no MIME type override. The server infers the type from the upload.

### From a browser file input

```ts
const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
const file = input.files![0];

const upload = await client.uploadFile(file);
console.log('File ID:', upload.data.file_id);
```

### From a Blob (Node.js or programmatic)

```ts
import { readFileSync } from 'fs';

const buffer = readFileSync('./diagram.png');
const blob = new Blob([buffer], { type: 'image/png' });

const upload = await client.uploadFile({ data: blob, filename: 'diagram.png' });
```

The response nests everything under `data`:

```ts
upload.data.file_id;         // the id you put in messages (string)
upload.data.mime_type;       // e.g. 'image/png'
upload.data.size_bytes;      // (number)
upload.data.filename;        // (string)
upload.data.extracted_text;  // string for docs under extract_text, otherwise null
upload.data.url;             // access URL for rendering a preview in your own UI
```

## Step 3: Build a message with media

Use the `file_id` from the upload in a media block. There are several ways to do this.

### The simplest: one image or document with `Message.withFile()`

```ts
import { Message } from '10xgraph-client';

const msg = Message.withFile(
  'What is shown in this image?',
  upload.data.file_id,
  upload.data.mime_type,   // 'image/png' → ImageBlock, 'application/pdf' → DocumentBlock
);
```

`Message.withFile()` picks the block type from the MIME type: `image/*` becomes an `ImageBlock`, `audio/*` an `AudioBlock`, `video/*` a `VideoBlock`, and anything else a `DocumentBlock`. **Always pass `upload.data.mime_type`** so the helper creates the right block. Omitting it produces a `DocumentBlock`, which may confuse vision models expecting an image.

### A public URL with `Message.withImage()`

If the image is already on a URL the server can fetch, skip the upload:

```ts
const msg = Message.withImage('Describe this', 'https://example.com/photo.jpg');
```

`Message.withImage()` also accepts `data:` URIs. Prefer `uploadFile()` plus `withFile()` for anything user-supplied: it keeps the request small and gives the server a stable file_id to enforce access control against.

### Multiple files or custom block order with `Message.multimodal()`

For fine-grained control over the blocks and their order:

```ts
import { Message, TextBlock, ImageBlock, MediaRef } from '10xgraph-client';

const imageRef = (fileId: string, mime: string) => {
  const media = new MediaRef('file_id');
  media.file_id = fileId;
  media.mime_type = mime;
  return new ImageBlock(media);
};

const msg = Message.multimodal([
  new TextBlock('Which of these floor plans has more storage?'),
  imageRef(first.data.file_id, first.data.mime_type),
  imageRef(second.data.file_id, second.data.mime_type),
  new TextBlock('Answer with A or B.'),
]);
```

The `MediaRef` constructor is positional, `(kind, url, file_id, data_base64, mime_type, ...)`, so building it by field name is far less error-prone than positional arguments.

### Adding media to an existing message with `attach_media()`

```ts
const msg = Message.text_message('Compare these screenshots');

for (const up of uploads) {
  const media = new MediaRef('file_id');
  media.file_id = up.data.file_id;
  media.mime_type = up.data.mime_type;
  msg.attach_media(media, 'image');   // 'image' | 'audio' | 'video' | 'document'
}
```

## Step 4: Send the message

The message works unchanged across all three call methods:

### With `invoke()`

```ts
// No thread_id: the server starts a thread. Keep result.thread_id to continue it.
const result = await client.invoke([msg]);
const threadId = result.thread_id;

console.log(result.messages.at(-1)?.text() ?? '');
```

`stream()` and `wsStream()` take the same message; see [Stream responses](/docs/client/invoke-and-stream#stream).

## Step 5: Reuse files across turns

A `file_id` stays valid for as long as the server keeps the stored file, so a follow-up question about the same image does not need a re-upload:

```ts
const followUp = Message.withFile(
  'Now read the numbers along the bottom axis.',
  upload.data.file_id,
  upload.data.mime_type,
);

await client.invoke([followUp], { config: { thread_id: threadId } });
```

Because the thread is checkpointed, the earlier turn is already in context. Re-attaching the file ensures the model can look at the pixels again rather than relying on its own earlier description.

## Step 6: Fetch file metadata and refresh URLs

### Get file info

```ts
const info = await client.getFileInfo(upload.data.file_id);

console.log(info.data.mime_type);
console.log(info.data.size_bytes);
console.log(info.data.extracted_text);  // Non-null for documents with text extraction
```

### Refresh the access URL

With cloud storage, the direct URL is signed and expires (`expires_at` is set). With local storage, `url` is a server path such as `/v1/files/{file_id}` and `expires_at` is empty. Before rendering files long after upload, fetch a fresh URL:

```ts
const { data } = await client.getFileAccessUrl(upload.data.file_id);
renderImage(data.url); // expires_at: UNIX seconds for a signed URL, else null
```

### List your files

```ts
const { data } = await client.listFiles({ limit: 50, offset: 0 });
for (const f of data.files) console.log(f.file_id, f.filename, f.size_bytes);
// data.has_more is true when another page follows
```

A media store that cannot list its files (for example cloud storage) answers 501.

## Step 7: Download a file

Retrieve the raw file bytes as a `Blob`:

```ts
const blob = await client.getFile(upload.data.file_id);

// Create a download link in the browser
const objUrl = URL.createObjectURL(blob);
const link = document.createElement('a');
link.href = objUrl;
link.download = 'downloaded-file';
link.click();
URL.revokeObjectURL(objUrl);
```

## Step 8: Delete a file

Remove a file you uploaded with `deleteFile()`:

```ts
await client.deleteFile(upload.data.file_id);
```

It needs the `files:delete` permission. The uploader can delete a file, and so can a caller whose reach (`tenant` or `all`) covers it; any other file answers `404`. You usually do not need this, because the server deletes uploaded files when the last message or thread that references them is deleted.

## Supported file types

The server accepts any MIME type unless `MEDIA_ALLOWED_CONTENT_TYPES` restricts it (exact types or wildcards such as `image/*`). Configuration: [Content-type restrictions](/docs/serve/call-your-agent#files). Which types a model reads depends on the provider.

## Common errors

| Symptom | Cause | Fix |
|---|---|---|
| `file_id` is `undefined` | Reading `upload.file_id` instead of `upload.data.file_id`. | The upload response nests everything under `data`. |
| The model answers as if there were no image | `Message.withFile()` was called without `mimeType`, so the image became a `DocumentBlock`. | Pass `upload.data.mime_type`. |
| The document's content never reaches the model | `document_handling` is `skip` on the server. | Change the server setting, or send the text yourself in a `TextBlock`. |
| `extracted_text` is `null` on a PDF | `document_handling` is `pass_raw` or `skip`, or the PDF is scanned images with no text layer. | Use `extract_text` with a text-bearing PDF, or run OCR before uploading. |
| A rendered preview 403s after a while | The signed URL expired. | Fetch a fresh one with `getFileAccessUrl(file_id)`. |
| `TenxGraphError` with `statusCode` 413 | The file is larger than `media_max_size_mb`. | Compress it, or raise the limit on the server. |
| `TenxGraphError` with `statusCode` 415 | MIME type not allowed by the server's `MEDIA_ALLOWED_CONTENT_TYPES`, or the file's first bytes do not match the type you declared (for example a text file labelled `image/png`). | Use a type the server allows (see [content-type restrictions](/docs/serve/call-your-agent#files)). |
| `NotFoundError` (404) on download | `file_id` not found, or outside the caller's reach. | Re-upload the file. |


## Realtime audio

`client.realtime()` opens a WebSocket connection that carries bidirectional PCM16 audio frames and JSON control events between your browser and a live agent. The API is transport only: it handles the audio bytes and event delivery, but leaves microphone capture and speaker playback to you. This section covers both sides: building a mic capturer to send PCM16 at 16 kHz, a PCM16 player to receive audio at 24 kHz, managing the session lifecycle, and handling interrupts.

For the complete `RealtimeSession` API (every event type, reconnect behavior, init parameters) see [`reference/client/realtime`](/docs/reference/client/calls#realtime).

### Prerequisites

- A graph rooted at a `LiveAgent`. A turn-based graph rejects the connection: the server sends a fatal `error` event with `code: 'not_live'` and closes the socket with code `1008`. Check `info.is_realtime` from `client.graph()` before rendering an audio UI.
- A configured `TenxGraphClient` instance. On Node 20, pass `webSocketImpl` (the `ws` package); see [Create the client](/docs/client#create-the-client).
- A secure context. `getUserMedia` requires HTTPS or `localhost`. On `http://`, `getUserMedia` rejects immediately.

### The audio contract

| Direction | Format |
|---|---|
| Up, via `sendAudio()` | PCM16, mono, **16 kHz** |
| Down, on the `'audio'` channel | PCM16, mono, **24 kHz** |

The two rates differ, and getting them backwards produces audio that plays at the wrong speed rather than an error. The package exports `REALTIME_INPUT_SAMPLE_RATE` (16000) and `REALTIME_OUTPUT_SAMPLE_RATE` (24000), use them rather than literals.

### Step 1: Build a PCM16 player

The agent sends audio as a stream of PCM16 frames (typically 50-200ms each). If you play each frame independently starting at the current time, you get silence between them. Instead, schedule each frame to start exactly when the previous one ends. This keeps playback continuous and eliminates the stuttering that makes the agent's voice sound broken.

```js
export const createPcmPlayer = (defaultSampleRate = 24000) => {
  let context = null;
  let nextTime = 0;

  const ensureContext = () => {
    if (!context) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      context = new Ctor();
    }
    if (context.state === 'suspended') context.resume();
    return context;
  };

  return {
    play: (pcmBytes, sampleRate = defaultSampleRate) => {
      if (!pcmBytes || pcmBytes.byteLength < 2) return;
      const c = ensureContext();
      const frames = Math.floor(pcmBytes.byteLength / 2);
      const view = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength);

      const buffer = c.createBuffer(1, frames, sampleRate);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < frames; i++) {
        channel[i] = view.getInt16(i * 2, true) / 32768;   // little-endian
      }

      const source = c.createBufferSource();
      source.buffer = buffer;
      source.connect(c.destination);

      const startAt = Math.max(c.currentTime, nextTime);
      source.start(startAt);
      nextTime = startAt + buffer.duration;
    },

    close: () => {
      if (context) {
        try { context.close(); } catch { /* already closed */ }
        context = null;
        nextTime = 0;
      }
    },
  };
};
```

Two details are critical. First, `getInt16(offset, true)` reads little-endian because that is what the server sends. Second, `nextTime` tracks the end of the previous frame so you know where to start the next one. Without it, each frame starts at `currentTime`, which may be before the previous frame finishes, causing overlap or gaps.

Always construct the player inside a user gesture (click or tap). Browsers start an `AudioContext` in a suspended state until user interaction, so building it outside the event handler results in silence. The `resume()` call wakes a suspended context on demand.

### Step 2: Capture the microphone as PCM16 at 16 kHz

Request a 16 kHz `AudioContext` and the browser automatically resamples the microphone input to that rate. This saves you from writing a resampler. The server expects 16 kHz input (`REALTIME_INPUT_SAMPLE_RATE`). The code also turns on echo cancellation and noise suppression.

```js
export const createMicCapture = async (onFrame, sampleRate = 16000) => {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });

  const Ctor = window.AudioContext || window.webkitAudioContext;
  const context = new Ctor({ sampleRate });
  if (context.state === 'suspended') await context.resume();

  const source = context.createMediaStreamSource(stream);
  const processor = context.createScriptProcessor(4096, 1, 1);

  // Route through a muted gain node so onaudioprocess keeps firing without
  // echoing the microphone back out of the speakers.
  const sink = context.createGain();
  sink.gain.value = 0;

  processor.onaudioprocess = (event) => {
    const input = event.inputBuffer.getChannelData(0);   // Float32, -1..1
    const pcm = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      pcm[i] = s < 0 ? s * 32768 : s * 32767;
    }
    onFrame(new Uint8Array(pcm.buffer));
  };

  source.connect(processor);
  processor.connect(sink);
  sink.connect(context.destination);

  return {
    stop: () => {
      try {
        processor.disconnect();
        source.disconnect();
        sink.disconnect();
      } catch { /* already torn down */ }
      stream.getTracks().forEach((t) => t.stop());
      try { context.close(); } catch { /* already closed */ }
    },
  };
};
```

Echo cancellation is not optional. Without it, the agent hears its voice playing from your speakers through the microphone, interprets it as new user input, and interrupts itself in an endless loop. If a user turns off echo cancellation or is using a speaker without proper shielding, recommend headphones.

`createScriptProcessor` is deprecated but universally supported. For production apps with high-traffic requirements, use `AudioWorklet` instead (it runs in a separate thread and reduces main-thread blocking). The frame-to-PCM conversion code is identical.

Always keep the returned handle and call `stop()` when the session ends. Forgetting to call `stop()` leaves the microphone indicator on in the browser, confusing users and potentially creating a privacy issue.

### Step 3: Open the realtime session

Call `client.realtime()` with the model you want and audio modality. The method returns a `RealtimeSession` object immediately and begins connecting in the background.

```ts
import { TenxGraphClient } from '10xgraph-client';

const client = new TenxGraphClient({
  baseUrl: 'http://localhost:8000',
  authToken: token,
});

let player = createPcmPlayer();              // built inside the click handler

const session = client.realtime(
  { model: 'gemini-3.8-live', modalities: 'AUDIO' },
  { reconnect: { enabled: false } },
);

session.on('open', () => setStatus('live'));
session.on('audio', (pcm, rate) => player.play(pcm, rate));
session.on('error', (e) => setError(e.message));
session.on('close', () => {
  player.close();
  setStatus('ended');
});

await session.ready;
```

Wait for `session.ready` to resolve before proceeding, which confirms the WebSocket is open and the init frame has been sent. `reconnect: { enabled: false }` makes a close permanent, suitable for a "Start / End" button UI. For long-lived assistants that should survive network hiccups, leave reconnect enabled (the default) so the session reopens with the same `thread_id` and resume from the checkpoint.

The init `model` parameter is a per-session override, honoured only when the model is listed in the server's `websocket.realtime_models` setting. Any other value is ignored and the agent's own model is used. Live model availability varies by API key and region, so omit `model` unless you need to pick from that list.

`voice`, `modalities` and `vad` in the init frame apply because the server's default `websocket.realtime_client_overrides` allows them. `system_prompt` applies only when the operator adds it there.

### Step 4: Implement push-to-talk (manual turn-taking)

In push-to-talk mode, the user holds down a button to speak and releases to stop. Call `activityStart()` before opening the mic and `activityEnd()` when closing it. The server uses these signals to detect turn boundaries: it stops listening and responds.

```ts
let mic = null;

const toggleMic = async () => {
  if (status !== 'live') return;

  if (mic) {
    mic.stop();
    mic = null;
    session.activityEnd();      // ends the turn; the agent now responds
    return;
  }

  try {
    session.activityStart();
    mic = await createMicCapture((frame) => session.sendAudio(frame));
  } catch (e) {
    // getUserMedia rejects when the user denies the permission prompt,
    // or when the page is not on HTTPS/localhost.
    setError(e?.message || 'Microphone unavailable');
    session.activityEnd();      // do not leave the turn hanging open
  }
};
```

For hands-free (continuous) operation, leave voice activation detection (VAD) enabled on the server (the default) and omit `activityStart` / `activityEnd`. Stream mic frames continuously and let the server detect silence and turn boundaries automatically. Only set `vad: { enabled: false }` in the init frame if you want manual turn control as shown above.

### Step 5: Display live transcripts

As the user speaks and the agent responds, both sides stream in as text deltas (small chunks). Each delta event includes a `finished` flag that signals the end of a sentence or turn. Buffer consecutive deltas from the same speaker into a single message bubble to avoid a cluttered UI.

```ts
const open = { user: null, agent: null };   // id of the in-progress bubble per role

const append = (role, text, finished) => {
  setMessages((previous) => {
    const openId = open[role];
    if (openId == null) {
      const id = nextId();
      open[role] = finished ? null : id;
      return [...previous, { id, role, text }];
    }
    const next = previous.map((m) => (m.id === openId ? { ...m, text: m.text + text } : m));
    if (finished) open[role] = null;
    return next;
  });
};

session.on('input_transcript', (e) => append('user', e.text || '', e.finished));
session.on('output_transcript', (e) => append('agent', e.text || '', e.finished));
```

### Step 6: Handle interruption and cleanup

When a user starts talking while the agent is still speaking, the server detects this and sends an `interrupted` event. If you don't clear the audio queue, the agent's previous response will keep playing while the new one starts, creating a chaotic overlap. Always discard queued playback and create a fresh player on interrupt.

```ts
session.on('interrupted', () => {
  player.close();            // discard everything queued
  player = createPcmPlayer(); // fresh player for the next reply
});
```

Always clean up when the session ends or the component unmounts. If a user navigates away without calling `stop()` on the mic and `close()` on the session, the browser shows a microphone indicator, the socket stays open, and resources leak.

```ts
useEffect(() => () => {
  mic?.stop();
  session?.close();
  player?.close();
}, []);
```

`session.close()` sends a `close` control frame to the server, closes the WebSocket, and prevents automatic reconnection.

### Step 7: Check if the agent supports realtime audio

Not all agents are configured for realtime conversations. Before rendering an audio UI, fetch the graph info once at startup and check the `is_realtime` flag. If it is false, show a notice and use the standard chat interface instead.

```ts
const { info } = (await client.graph()).data;
const liveCapable = info.realtime_options != null; // null when the graph is not a live agent

if (!liveCapable) {
  showNotice('This agent is not a realtime agent. Use the chat interface instead.');
}
```

If you skip this check and try to open a realtime session against a turn-based agent, the server sends a fatal `not_live` error event and closes the connection.

### Reference implementation

The 10xGraph playground (`agentflow-playground/`) includes a working implementation of realtime audio:

| File | Contains |
|---|---|
| `src/lib/realtime-audio.js` | `createPcmPlayer(24000)` and `createMicCapture(onFrame, 16000)` (the code from Steps 1 and 2). |
| `src/pages/live/components/live-session.jsx` | Session lifecycle, push-to-talk button handler, transcript coalescing, interruption handling, and cleanup. |
| `src/pages/live/live-page.jsx` | The live-capable UI gate (Step 7), based on the `is_realtime` flag. |

To run it: `10xgraph dev` (starts the API server and opens the hosted playground), then open the **Live** page to test the realtime audio session.

### Troubleshooting common issues

| Symptom | Cause | Fix |
|---|---|---|
| Playback is too fast or too slow. | Playing output frames intended for 24 kHz at 16 kHz playback rate, or vice versa. The audio itself is correct; only the playback speed is wrong. | Pass the `sampleRate` argument of the `'audio'` listener to the player, as in Step 3. |
| No audio at all, no errors in the console. | The `AudioContext` was created before the first user interaction and is in suspended state. Browsers enforce this for security and battery reasons. | Create the `AudioContext` and player inside the click handler, and call `resume()` on a suspended context. |
| Choppy playback with audible gaps between frames. | Each frame starts at the current time instead of when the previous frame ends. With typical frame durations of 50-200ms, this creates noticeable silence. | Schedule frames using `max(currentTime, nextTime)` and update `nextTime` by the buffer duration. See Step 1. |
| The agent constantly interrupts itself mid-sentence. | Echo cancellation is disabled. The agent hears its own voice playing from the speaker, mistakes it for new user input, and stops to respond. | Enable `echoCancellation: true` in the `getUserMedia` call (Step 2). If echo is still a problem, recommend headphones. |
| `getUserMedia` rejects immediately with a permission error. | The user denied the permission prompt, or the page is not on HTTPS or localhost. | Handle the rejection in a catch block, show the user a clear error message, and call `activityEnd()` to clean up the pending turn. |
| Socket closes immediately after opening, error code `not_live`. | The graph is turn-based, not a live agent. | Check `info.is_realtime` before offering the audio UI. |
| Live session fails even though the graph is a `LiveAgent`. | The live model is not available for your API key, region, or quota. | Omit the `model` field so the agent's own model is used, or pick one listed in `websocket.realtime_models`. |
| `No WebSocket implementation available` error in Node.js. | Node 20 has no global `WebSocket`. | `import WebSocket from 'ws'` and pass `{ webSocketImpl: WebSocket }` in the client config. |
| Microphone indicator remains on after ending the session. | The `mic.stop()` method was not called or an exception prevented it from running. | Always call `stop()` in the "End" button handler and in a React `useEffect` cleanup. Wrap calls in try/catch or use optional chaining (`mic?.stop()`). |

### Next steps

- See the [reference](/docs/reference/client/calls#realtime) for the complete `RealtimeSession` API: every event type, reconnect configuration, and resumption behavior.
- Explore the playground's [Live page implementation](https://github.com/10xHub/agentflow-playground/tree/main/src/pages/live) for a production example.
- For Python server-side realtime audio, see [use-realtime-audio](/docs/build/media#realtime-audio) (the guide for building a `LiveAgent`).

## Next steps

See [`reference/client/message`](/docs/reference/client/message) for every block type and factory signature, or [`reference/client/files`](/docs/reference/client/data#files) for the full files API. For sending media from Python, see [`guides/send-media`](/docs/build/media#send-media).
