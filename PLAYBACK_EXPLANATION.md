# SonicFlow: Song Playback, Indexing & Multi-Quality Architecture

This document provides an in-depth analysis of how **SonicFlow** implements modern, scalable, and adaptive audio streaming. Instead of serving heavy, raw audio files that cause high latency, excessive bandwidth consumption, and sluggish seeking, SonicFlow utilizes **HTTP Live Streaming (HLS)** with **multi-quality transcoding** powered by **FFmpeg**, database-driven status indexing, and client-side **HLS.js** integration.

---

## 1. Architectural System Overview

The streaming architecture operates in four distinct layers:
1. **Transcoding (FFmpeg)**: Slices uploaded audio files into tiny binary chunks and generates text-based index manifests (`.m3u8`) for multiple quality profiles.
2. **Persistence (Prisma & PostgreSQL)**: Tracks processing statuses (`PENDING` $\rightarrow$ `PROCESSING` $\rightarrow$ `READY`) and points to quality-specific manifest entry points.
3. **Dynamic Secure Streaming Endpoint (Next.js API)**: Resolves and serves index playbooks and binary segments securely, parsing requests via wildcard handlers and validating JWT tokens.
4. **Adaptive Playback UI (React & Hls.js)**: Orchestrates player bindings, handles MSE (Media Source Extensions) or native Safari streaming, and hot-swaps quality tracks gracefully.

```mermaid
sequenceDiagram
    autonumber
    actor User as Client Browser
    participant API as Stream API ([...path].js)
    participant FS as File System (/uploads)
    participant HlsJS as Hls.js Player
    participant Audio as HTML5 <audio> Element

    User->>HlsJS: Click Play / Select Quality (e.g., 128k)
    HlsJS->>API: Request playlist.m3u8 (/api/songs/stream/song-1/128k/playlist.m3u8)
    API->>FS: Verify JWT Cookie & read file index
    FS-->>API: Return text-based .m3u8 contents
    API-->>HlsJS: Respond with Content-Type: application/x-mpegURL
    Note over HlsJS, Audio: Player parses playlist and schedules segment downloads
    HlsJS->>API: Request segment0.ts (relative request based on manifest)
    API->>FS: Read binary MPEG-TS segment
    FS-->>API: Return raw segment data
    API-->>HlsJS: Respond with Content-Type: video/MP2T
    HlsJS->>Audio: Demuxes TS chunks & pipes AAC audio buffer
    Audio->>User: Play seamless audio stream
    Note over HlsJS, User: Repeat steps 7-10 for subsequent segments (segment1.ts, ...)
```

---

## 2. Track Indexing & Database Schema

SonicFlow keeps track of audio files and their ready states using the `Song` table defined in [schema.prisma](file:///home/sami/Documents/SonicFlow/prisma/schema.prisma).

### Database Model Definition
```prisma
model Song {
  id               Int      @id @default(autoincrement())
  title            String
  filename         String
  filepath         String
  playlist64Url    String?
  playlist128Url   String?
  playlist320Url   String?
  processingStatus String   @default("PENDING")
  uploadedBy       Int
  user             User     @relation(fields: [uploadedBy], references: [id])
  createdAt        DateTime @default(now())
}
```

### The Indexing Lifecycle
When an `.mp3` file is uploaded via [upload.js](file:///home/sami/Documents/SonicFlow/pages/api/songs/upload.js), its metadata is logged into the database with a default state:

```
[ PENDING ] ──(FFmpeg Starts)──> [ PROCESSING ] ──(Success)──> [ READY ] (Links Generated)
                                           └──(Error)───> [ FAILED ]
```

- **`PENDING`**: The file has been accepted, saved to `/uploads/`, and registered in the database, but is not yet available for streaming.
- **`PROCESSING`**: The background transcoder has locked the record and is executing FFmpeg commands.
- **`READY`**: The file has been converted into separate folders for each quality tier (`64k`, `128k`, `320k`). The database is updated with relative playback endpoints:
  - `playlist64Url`: `/api/songs/stream/song-{id}/64k/playlist.m3u8`
  - `playlist128Url`: `/api/songs/stream/song-{id}/128k/playlist.m3u8`
  - `playlist320Url`: `/api/songs/stream/song-{id}/320k/playlist.m3u8`
- **`FAILED`**: An issue occurred during transcoding (e.g. corrupt uploaded file, FFmpeg exception).

---

## 3. Background Multi-Bitrate HLS Transcoding

The transcoding engine resides in [ffmpeg.js](file:///home/sami/Documents/SonicFlow/lib/ffmpeg.js). When triggered asynchronously (without blocking the API response), it creates three separate quality targets:

1. **`64k` (Low/Mobile)**: Compressed profile optimized for low bandwidth or metered data connections.
2. **`128k` (Standard)**: Medium quality balancing sound fidelity and internet speeds.
3. **`320k` (High-Fidelity)**: High-resolution profile for pristine audio listening experiences.

### FFmpeg Command Breakdown
For each quality tier, FFmpeg compiles a structured output using the following command structure:

```bash
ffmpeg -y -i "uploads/{inputFile}" \
  -vn \
  -c:a aac \
  -b:a {64k|128k|320k} \
  -f hls \
  -hls_time 10 \
  -hls_playlist_type vod \
  -hls_segment_type mpegts \
  -hls_segment_filename "uploads/song-{id}/{quality}/segment%d.ts" \
  "uploads/song-{id}/{quality}/playlist.m3u8"
```

#### Explanation of FFmpeg Flags:
- **`-y`**: Automatically overwrites target files if they already exist.
- **`-i "..."`**: Identifies the input source file (the original uploaded raw MP3).
- **`-vn`**: Disables video stream processing (audio only), ensuring speed and smaller chunk sizes.
- **`-c:a aac`**: Encodes the audio track using the **AAC** (Advanced Audio Coding) codec, which is highly compatible with the HLS container standard.
- **`-b:a`**: Overrides the target audio bitrate according to the quality loop (`64k`, `128k`, `320k`).
- **`-f hls`**: Explicitly instructs FFmpeg to output in the HTTP Live Streaming format.
- **`-hls_time 10`**: Splits the audio stream into progressive **10-second** intervals.
- **`-hls_playlist_type vod`**: Marks the playlist as "Video-on-Demand" (VOD). Unlike live streaming, this indicates the file size and duration are static, writing an `#EXT-X-ENDLIST` tag at the end of the file so players know when the track completes.
- **`-hls_segment_type mpegts`**: Outputs the individual audio slices in MPEG-TS (.ts) container files.
- **`-hls_segment_filename`**: Dictates the storage location and incremental naming format for audio slices (e.g., `segment0.ts`, `segment1.ts`, `segment2.ts`).
- **`"uploads/song-{id}/{quality}/playlist.m3u8"`**: The final argument specifies where the plain-text `.m3u8` index file should be generated.

---

## 4. The Anatomy of the Index File (`playlist.m3u8`)

To understand why "indexing" is the heart of HLS playback, let's look at the actual text contents of a generated `playlist.m3u8` file for a typical 30-second song:

```ini
#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:10
#EXT-X-MEDIA-SEQUENCE:0
#EXT-X-PLAYLIST-TYPE:VOD
#EXTINF:10.000000,
segment0.ts
#EXTINF:10.000000,
segment1.ts
#EXTINF:10.000000,
segment2.ts
#EXT-X-ENDLIST
```

### Critical Metadata Decoded:
- **`#EXTM3U`**: Declares that this is an Extended M3U playlist file.
- **`#EXT-X-VERSION:3`**: States the compatibility version of the HLS protocol used.
- **`#EXT-X-TARGETDURATION:10`**: Specifies that the maximum duration of any media segment inside this index file is 10 seconds.
- **`#EXT-X-MEDIA-SEQUENCE:0`**: Represents the sequence number of the first segment listed in the playlist.
- **`#EXT-X-PLAYLIST-TYPE:VOD`**: Informs the media player that this playlist is a static file that will not change.
- **`#EXTINF:10.000000,`**: Declares the exact duration (10.0 seconds) of the immediate next audio segment.
- **`segment0.ts`**: The path to the physical audio chunk. This file contains the encoded binary audio frames.
- **`#EXT-X-ENDLIST`**: Formally closes the playlist, indicating that no more segments exist.

> [!NOTE]
> The index file acts as a map for the browser. Instead of downloading a full 20MB audio file to listen to a 3-minute song, the browser reads this tiny index file (under 1KB) first. It can calculate the total duration, display seek timelines, and know exactly which 10-second segments it needs to fetch to keep playback smooth without buffer stuttering.

---

## 5. The Dynamic Streaming Endpoint & Wildcard Routing

SonicFlow's security and routing core resides in [[...path].js](file:///home/sami/Documents/SonicFlow/pages/api/songs/stream/[...path].js).

### Wildcard Segment Capture
Next.js Pages Router parses folder nesting into a dynamic array using `[...path].js`:
```js
const { path: filePathArray } = req.query;
const relativePath = filePathArray.join('/');
```
For example, if a client player requests:
`/api/songs/stream/song-12/128k/playlist.m3u8`
The router decomposes the path into an array:
`['song-12', '128k', 'playlist.m3u8']`
Which joins back into:
`song-12/128k/playlist.m3u8`

### Security Validation
Before serving the request, the handler verifies the user's JSON Web Token (JWT) sent via HTTP-only cookies:
```js
const user = getAuthUser(req);
if (!user) {
  return res.status(401).json({ message: 'Unauthorized' });
}
```
> [!IMPORTANT]
> This authentication layer is critical. Raw audio segments are not exposed publicly in `/public`. Instead, they reside in `/uploads` and can *only* be streamed if the user has a valid authorization cookie, ensuring full digital rights protection.

### Mime-Type Header Routing
To prevent web players from rejecting the streams, the API assigns correct HTTP headers depending on file suffixes:
- **`.m3u8`** $\rightarrow$ `Content-Type: application/x-mpegURL`
- **`.ts`** $\rightarrow$ `Content-Type: video/MP2T`
- **`.mp3`** $\rightarrow$ `Content-Type: audio/mpeg` (supports Range headers with `206 Partial Content` status for standard direct playback seeks).

### Relative Asset Resolution
When the client-side HLS engine parses the `#EXTINF` entries inside `playlist.m3u8`, it looks at:
```ini
segment0.ts
```
Because this entry has no absolute URL prefix, the browser resolves the file relative to the original index URL:
`http://localhost:3000/api/songs/stream/song-12/128k/playlist.m3u8`
$\rightarrow$ `http://localhost:3000/api/songs/stream/song-12/128k/segment0.ts`

This triggers another secure request to the same [[...path].js](file:///home/sami/Documents/SonicFlow/pages/api/songs/stream/[...path].js) route, which maps it to `/uploads/song-12/128k/segment0.ts` and streams the binary content directly!

---

## 6. Client-Side Playback & Dynamic Quality Selection

The player UI located at [Player.js](file:///home/sami/Documents/SonicFlow/components/Player.js) is responsible for playing and managing quality transitions.

### Playback Initialization & Framework Adaptability
Browsers consume HLS in two ways:
1. **Media Source Extensions (MSE)**: Standard desktop browsers (Chrome, Firefox, Edge) and Android browsers lack native HLS decoding capability. SonicFlow instantiates **Hls.js** to fetch the playlists, demux the MPEG-TS segments in JavaScript, and pipe raw AAC audio buffers into the standard HTML5 `<audio>` element using MSE.
2. **Native iOS & Safari Streams**: Apple macOS/iOS Safari has built-in HLS capability. For these browsers, the player assigns the `.m3u8` stream URL directly to the `<audio>` source attribute.

```js
useEffect(() => {
  if (audioRef.current && song && song.processingStatus === 'READY') {
    // 1. Teardown any existing HLS engine instances to prevent memory leaks
    if (hlsRef.current) {
      hlsRef.current.destroy();
    }

    const playlistUrl = getPlaylistUrl(song, quality);

    // 2. Playback via MediaSource Extensions (Chrome, Firefox, Android)
    if (Hls.isSupported()) {
      const hls = new Hls();
      hls.loadSource(playlistUrl);
      hls.attachMedia(audioRef.current);
      hlsRef.current = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (isPlaying) audioRef.current.play();
      });
    // 3. Playback via Native Safari / Apple HLS Engine
    } else if (audioRef.current.canPlayType('application/vnd.apple.mpegurl')) {
      audioRef.current.src = playlistUrl;
      if (isPlaying) audioRef.current.play();
    }
  }
}, [song, quality]);
```

---

## 7. How Choosing Qualities Works Under the Hood

When a user selects a different bitrate from the player's dropdown control:

```jsx
<select value={quality} onChange={(e) => setQuality(e.target.value)}>
  <option value="64k">64 kbps</option>
  <option value="128k">128 kbps</option>
  <option value="320k">320 kbps</option>
</select>
```

1. **State Update**: Changing the selected value triggers `setQuality(newValue)`, changing the React `quality` state.
2. **Effect Trigger**: The dependency array of the `useEffect` hooks includes `quality`:
   ```js
   }, [song, quality]);
   ```
   A change in the quality state immediately executes the clean-up and setup process again.
3. **Leaked Resource Clean-Up**: The existing HLS instance is destroyed using `hlsRef.current.destroy()`. This stops active binary chunk streams and removes event hooks, preventing overlapping network threads.
4. **URL Selection**: `getPlaylistUrl` picks the new database-indexed URL matching the selected quality:
   - `64k` $\rightarrow$ `song.playlist64Url`
   - `128k` $\rightarrow$ `song.playlist128Url`
   - `320k` $\rightarrow$ `song.playlist320Url`
5. **Seamless Re-binding**: Hls.js loads the new `.m3u8` manifest file, attaches to the `<audio>` reference, and starts downloading segments from the new quality folder.
6. **Timeline Continuity**: Because the HTML5 `<audio>` element keeps its internal `currentTime` state unless explicitly reset, the new stream picks up at the exact same second the user was listening to! The segment mapping matches perfectly because FFmpeg transcoded all qualities with identical `-hls_time 10` timelines.

This results in a clean, stutter-free quality transition that preserves the listener's position.

---

## 8. Summary Checklist of Streaming Files

For a quick reference of which files govern this architecture:

- **Database Model**: [schema.prisma](file:///home/sami/Documents/SonicFlow/prisma/schema.prisma) (`Song` schema holds stream urls & processing state).
- **Audio Processor**: [ffmpeg.js](file:///home/sami/Documents/SonicFlow/lib/ffmpeg.js) (Spawns background FFmpeg jobs to slice audio and generate `.m3u8` maps).
- **Asynchronous Initiator**: [upload.js](file:///home/sami/Documents/SonicFlow/pages/api/songs/upload.js) (Receives uploads, calls the processor asynchronously, and returns a fast response).
- **Secure File Provider**: [[...path].js](file:///home/sami/Documents/SonicFlow/pages/api/songs/stream/[...path].js) (Validates user JWT, maps requests to folder chunks, and supplies proper HLS content headers).
- **User Playback Controller**: [Player.js](file:///home/sami/Documents/SonicFlow/components/Player.js) (Drives Hls.js binding, cleanup, and state-preserving quality switching).
