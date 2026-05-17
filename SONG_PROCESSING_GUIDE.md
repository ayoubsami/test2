# SonicFlow: Audio Processing & HLS Playback Architecture

This guide explains how SonicFlow processes uploaded MP3 songs into HTTP Live Streaming (HLS) formats and streams them back to the client at multiple qualities (64kbps, 128kbps, and 320kbps).

---

## 1. High-Level Architecture Flowchart

Below is a sequence showing how a song starts as a raw user upload, undergoes background multi-bitrate HLS transcoding via FFmpeg, and is played back progressively inside the custom React audio player using `hls.js`.

```mermaid
graph TD
    User([User / Browser]) -->|1. Uploads MP3 & Title| UploadRoute["Upload API Endpoint (/api/songs/upload)"]
    UploadRoute -->|2. Stores original MP3| UploadsDir["/uploads/"]
    UploadRoute -->|3. Creates Song DB entry (PENDING)| DB[(PostgreSQL via Prisma)]
    UploadRoute -->|4. Triggers (asynchronous)| FFMpegWorker["HLS Processing Engine (lib/ffmpeg.js)"]
    
    FFMpegWorker -->|5. Updates Status to PROCESSING| DB
    FFMpegWorker -->|6. Reads original MP3| UploadsDir
    FFMpegWorker -->|7. Runs ffmpeg commands| FFmpegProc["FFmpeg Command Line Executable"]
    
    FFmpegProc -->|8. Generates HLS playlists & segments| HlsDir["/uploads/song-{id}/{64k, 128k, 320k}/"]
    
    FFMpegWorker -->|9. Updates Status to READY + saves HLS URLs| DB
    
    Dashboard["Dashboard (/dashboard)"] -->|10. Polls songs list (every 5s if processing)| ListRoute["List Songs API (/api/songs)"]
    ListRoute -->|11. Reads songs status| DB
    
    Dashboard -->|12. Instantiates Player with READY song| Player["Audio Player Component (Player.js)"]
    Player -->|13. Instantiates with selected quality URL| HlsJS["hls.js Library / Native Safari HLS"]
    HlsJS -->|14. Requests playlist.m3u8| StreamRoute["Stream API Endpoint (/api/songs/stream/[...path])"]
    StreamRoute -->|15. Reads file| HlsDir
    StreamRoute -->|16. Sends .m3u8 index| HlsJS
    HlsJS -->|17. Requests audio segments (segment0.ts, ...)| StreamRoute
    StreamRoute -->|18. Sends binary segment data| HlsJS
    HlsJS -->|19. Pipes decoded audio| HTMLAudio["HTML5 audio Element"]
    HTMLAudio -->|20. Audio Playback| User
```

---

## 2. End-to-End Walkthrough of the Mechanism

### Phase A: Song Upload & Storage
1. **Frontend Request**: The user submits the song title and an `.mp3` audio file through the [Upload Form](file:///home/sami/Documents/SonicFlow/app/upload/page.js). The form data is sent as a `multipart/form-data` POST request to `/api/songs/upload`.
2. **File Processing**: The [Upload API Route](file:///home/sami/Documents/SonicFlow/pages/api/songs/upload.js) disables standard Next.js body parsing to let `formidable` parse the incoming multipart stream directly. The uploaded file is temporarily stored in `/uploads/` under a randomized filename.
3. **Database Insertion**: A new `Song` entry is initialized via Prisma Client in the PostgreSQL database with `processingStatus: "PENDING"`.
4. **Background Hand-Off**: The API endpoint invokes `processSongHLS(song.id)` asynchronously **without `await`ing it**. This allows the API to immediately return a successful `201 Created` response back to the client while the server does the heavy lifting in the background.

---

### Phase B: Asynchronous HLS Multi-Quality Transcoding
The core processing takes place in the [FFmpeg Transcoding Library](file:///home/sami/Documents/SonicFlow/lib/ffmpeg.js):
1. **Status Update**: The processing engine immediately transitions the database record's `processingStatus` to `PROCESSING`.
2. **Directory Initialization**: Under the `uploads/` directory, a unique directory `/uploads/song-{songId}/` is created. Inside this directory, three folders are generated representing different audio quality levels:
   - `64k` (Mobile-optimized / Low Bandwidth)
   - `128k` (Standard / Medium Bandwidth)
   - `320k` (High Fidelity / High Bandwidth)
3. **FFmpeg Transcoding Execution**: For each quality tier, a command-line `ffmpeg` process is spawned via Node's `child_process.exec`:
   ```bash
   ffmpeg -i "uploads/{inputPath}" -b:a {64k|128k|320k} -hls_time 10 -hls_playlist_type vod -hls_segment_filename "uploads/song-{id}/{quality}/segment%d.ts" "uploads/song-{id}/{quality}/playlist.m3u8"
   ```
   *Explanation of FFmpeg flags:*
   - `-i "uploads/{inputPath}"`: Input raw audio path.
   - `-b:a {bitrate}`: Targets audio bitrate (64k, 128k, or 320k).
   - `-hls_time 10`: Breaks the audio track into progressive 10-second segments (`.ts` files).
   - `-hls_playlist_type vod`: Designates Video-on-Demand behavior (static playlists).
   - `-hls_segment_filename ...`: Saves sequential segments as `segment0.ts`, `segment1.ts`, etc.
   - The trailing argument specifies where to output the primary playlist file `playlist.m3u8`.
4. **Success State**: Once all three qualities are generated, the engine updates the DB:
   - Sets `processingStatus` to `READY`.
   - Records the relative playback stream routes (`playlist64Url`, `playlist128Url`, `playlist320Url`).
5. **Failure State**: If any `ffmpeg` command errors out, the catch block updates `processingStatus` to `FAILED`.

---

### Phase C: HLS Dynamic Streaming Endpoint
The [Dynamic HLS Streaming API Route](file:///home/sami/Documents/SonicFlow/pages/api/songs/stream/[...path].js) handles request resolution:
1. **Wildcard Routing**: Next.js Pages Router parses the path segments using a wildcard `[...path].js` (e.g., `/api/songs/stream/song-1/64k/playlist.m3u8` yields `filePathArray = ['song-1', '64k', 'playlist.m3u8']`).
2. **Authorization Enforcement**: Before reading any files, the handler validates the user's JSON Web Token (JWT) sent via cookies (`getAuthUser`). If unauthorized, it terminates with `401 Unauthorized`.
3. **Content-Type Routing & Streaming**: The absolute file path is resolved within `/uploads`. Depending on the extension, the appropriate headers are set:
   - `.m3u8` files are served with `Content-Type: application/x-mpegURL`.
   - `.ts` files (binary transport streams) are served with `Content-Type: video/MP2T`.
   - Standard `.mp3` files (if direct fallback playback is requested) are served with `Content-Type: audio/mpeg` and support standard HTTP Range headers (`206 Partial Content`) to facilitate rapid seeking.
4. **Relative Segment Resolution**: When `hls.js` reads `playlist.m3u8`, the index references segments relatively (e.g., `segment0.ts`). The browser resolves this relative to the current playlist URI, prompting a fetch back to `/api/songs/stream/song-{id}/{quality}/segment0.ts`, which is handled securely by the same route.

---

### Phase D: Client-Side Playback & Quality Control
The [Player Component](file:///home/sami/Documents/SonicFlow/components/Player.js) coordinates playback:
1. **Polling**: The [Dashboard Page](file:///home/sami/Documents/SonicFlow/app/dashboard/page.js) polls `/api/songs` every 5 seconds if it detects any songs in `PENDING` or `PROCESSING` state. This dynamically updates the library until the status transitions to `READY`.
2. **HLS.js Instantiation**: When a `READY` song is selected:
   - A `useEffect` hook triggers on changes to either the `song` or the chosen `quality` state.
   - It destroys any previous HLS context to avoid resource leaks.
   - If the browser supports MediaSource Extensions (MSE) (most desktop/Android browsers), an `Hls` object is instantiated via `hls.js`.
   - The HLS stream is loaded (`hls.loadSource(playlistUrl)`) and bound to the HTML5 `<audio>` ref (`hls.attachMedia(audioRef.current)`).
3. **Safari Native HLS Support**: For browsers that do not support MSE but support HLS natively (like Safari on macOS and iOS), the audio tag's `src` attribute is assigned the `.m3u8` URL directly:
   `audioRef.current.src = playlistUrl`.
4. **Dynamic Bitrate Control**: A quality selector dropdown allows users to manually swap quality tiers (`64kbps`, `128kbps`, `320kbps`). Selecting an option changes the component state `quality`, triggering the `useEffect` hook to gracefully reconstruct the player context and swap playlist streams, preserving play states.

---

## 3. Index of Responsible Files

Here is the index of files responsible for the processing and playing of songs within the SonicFlow workspace:

| File Name & Link | Directory Path | Category | Core Responsibility |
| :--- | :--- | :--- | :--- |
| [schema.prisma](file:///home/sami/Documents/SonicFlow/prisma/schema.prisma) | `prisma/` | **Database Schema** | Defines the `Song` database model containing the processing status (`PENDING`, `PROCESSING`, `READY`, `FAILED`) and URLs for the HLS playlists (`playlist64Url`, `playlist128Url`, `playlist320Url`). |
| [ffmpeg.js](file:///home/sami/Documents/SonicFlow/lib/ffmpeg.js) | `lib/` | **Transcoding Worker** | Contains the core background worker task `processSongHLS`. It creates individual quality folders under `uploads/` and spawns `ffmpeg` processes to slice files into `.ts` streams and create `.m3u8` play indices. |
| [upload.js](file:///home/sami/Documents/SonicFlow/pages/api/songs/upload.js) | `pages/api/songs/` | **Upload Handler (API)** | Accepts `multipart/form-data` uploads, moves the incoming file into `uploads/`, creates the Prisma DB entry, and hands off the transcoding work asynchronously to `processSongHLS`. |
| [[...path].js](file:///home/sami/Documents/SonicFlow/pages/api/songs/stream/[...path].js) | `pages/api/songs/stream/` | **Streaming Handler (API)** | Wildcard routing route that validates authorization cookies, dynamically maps requests to `/uploads`, handles correct HLS mime-type headers, and streams playlist and chunk binary data. |
| [index.js](file:///home/sami/Documents/SonicFlow/pages/api/songs/index.js) | `pages/api/songs/` | **Songs Retrieval (API)** | Fetches all songs created by the authenticated user from the database. |
| [Player.js](file:///home/sami/Documents/SonicFlow/components/Player.js) | `components/` | **Client Player (UI)** | Renders the audio controls and initiates HLS playback. Incorporates the `hls.js` wrapper, handles quality switches, and fallback for iOS/Safari native streaming. |
| [page.js (Dashboard)](file:///home/sami/Documents/SonicFlow/app/dashboard/page.js) | `app/dashboard/` | **Main Dashboard (UI)** | Lists the user's songs, implements status-based visual cues, conducts 5-second polling for processing songs, and feeds the currently selected song into the `Player` component. |
| [page.js (Upload Page)](file:///home/sami/Documents/SonicFlow/app/upload/page.js) | `app/upload/` | **Upload Form (UI)** | Form allowing the user to select an MP3 file, input a title, and execute a `fetch` upload post request to `/api/songs/upload`. |
| [auth.js](file:///home/sami/Documents/SonicFlow/lib/auth.js) | `lib/` | **Authentication Lib** | Provides JWT cookie verification (`getAuthUser`) to secure upload and HLS file streaming endpoints. |
