# HLS Adaptive Bitrate Streaming with Master Playlist

This document outlines the architectural changes, database updates, backend processing modifications, and frontend refactoring implemented to transition the SonicFlow music player to a professional, native HLS Adaptive Bitrate (ABR) streaming model.

---

## 1. New Streaming Flow Architecture

Previously, SonicFlow relied on the client manual-swapping quality by completely destroying the active `hls.js` instance, fetching a new single-quality playlist (`64k`, `128k`, or `320k`), and rebuilding the player. 

Under the new architecture, the frontend loads **only a single master playlist** (`master.m3u8`). `hls.js` handles both automatic network-adaptive quality switching and seamless manual overrides without interrupting the playback stream or discarding buffer segments.

```mermaid
sequenceDiagram
    autonumber
    actor User as Frontend Player
    participant API as Next.js Stream API
    participant Disk as Uploads Storage
    participant DB as PostgreSQL Database
    participant FF as FFmpeg Transcoder

    %% Processing Flow
    Note over Disk, FF: Song Processing Flow (Background)
    FF->>Disk: Transcode & Segment 64k, 128k, 320k streams
    FF->>Disk: Generate master.m3u8 referencing relative sub-playlists
    FF->>DB: Save masterPlaylistUrl: "/api/songs/stream/song-{id}/master.m3u8"
    FF->>DB: Update processingStatus: "READY"

    %% Streaming Flow
    Note over User, DB: HLS ABR Streaming Flow
    User->>DB: Request song metadata (including masterPlaylistUrl)
    DB-->>User: Returns song metadata
    User->>API: Fetch master.m3u8 (with Auth JWT Cookie)
    API->>API: Security check (verify path resides in uploads/)
    API->>Disk: Read master.m3u8
    Disk-->>API: Stream master.m3u8 contents
    API-->>User: Return master.m3u8 (application/vnd.apple.mpegurl)
    
    Note over User: Hls.js parses Master Playlist & populates hls.levels
    User->>API: Stream segments (hls.js selects level index automatically or manually)
```

---

## 2. Database & Prisma Schema Updates

To store the master playlist URL, a new optional field `masterPlaylistUrl` was added to the `Song` model in the Prisma schema.

### Prisma Schema Update ([schema.prisma](file:///home/sami/Documents/SonicFlow/prisma/schema.prisma))
```diff
 model Song {
   id               Int      @id @default(autoincrement())
   title            String
   filename         String
   filepath         String
   playlist64Url    String?
   playlist128Url   String?
   playlist320Url   String?
+  masterPlaylistUrl String?
   processingStatus String   @default("PENDING")
   uploadedBy       Int
   user             User     @relation(fields: [uploadedBy], references: [id])
   createdAt        DateTime @default(now())
 }
```

### Applied SQL Database Migration
We executed standard Prisma migrations to apply the column addition to the PostgreSQL database safely:
```bash
npx prisma migrate dev --name add_master_playlist_url
```
This created a new migration record under `prisma/migrations/20260517174652_add_master_playlist_url/migration.sql` containing:
```sql
ALTER TABLE "Song" ADD COLUMN "masterPlaylistUrl" TEXT;
```

---

## 3. Backend Changes & Master Playlist Generation

### Background HLS Processing ([lib/ffmpeg.js](file:///home/sami/Documents/SonicFlow/lib/ffmpeg.js))
After the transcoder finishes slicing the input file into `64k/`, `128k/`, and `320k/` chunks and creating the individual `playlist.m3u8` sub-playlists, the engine automatically creates a `master.m3u8` playlist at the root of the song's processed directory. 

Relative paths are used to target each stream directory. Proper `BANDWIDTH`, standard AAC `CODECS` (`mp4a.40.2`), and quality `NAME` attributes are specified inside `#EXT-X-STREAM-INF` for proper client-side identification.

#### Example Generated `master.m3u8`
For `song-8/`, the generated `master.m3u8` contents look like this:
```m3u8
#EXTM3U
#EXT-X-VERSION:3
#EXT-X-STREAM-INF:BANDWIDTH=64000,CODECS="mp4a.40.2",NAME="64k"
64k/playlist.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=128000,CODECS="mp4a.40.2",NAME="128k"
128k/playlist.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=320000,CODECS="mp4a.40.2",NAME="320k"
320k/playlist.m3u8
```

After generating the master playlist file on disk, we save the streaming path `/api/songs/stream/song-{id}/master.m3u8` in the `masterPlaylistUrl` database field when marking the song status as `READY`.

### Secure Stream Route ([pages/api/songs/stream/[...path].js](file:///home/sami/Documents/SonicFlow/pages/api/songs/stream/%5B...path%5D.js))
We secured the streaming route to serve the master playlist safely while preventing any directory traversal attacks out of the `uploads/` directory.

We implemented path resolution checks:
```javascript
  const uploadsDir = path.join(process.cwd(), 'uploads');
  const fullPath = path.resolve(uploadsDir, relativePath);

  // Security check: ensure the resolved path remains strictly inside the uploads directory
  if (!fullPath.startsWith(uploadsDir)) {
    return res.status(403).json({ message: 'Access denied' });
  }
```
This dynamically resolves double-dots (`..`) and checks that the absolute requested file path begins with the `uploads` directory. It correctly serves the `.m3u8` files with the Apple HTTP Live Streaming mime-type `application/vnd.apple.mpegurl`.

---

## 4. Frontend Hls.js Player Changes

We refactored `components/Player.js` to decouple player lifecycle instantiation from quality modifications. 

### Refactored Logic Highlights ([components/Player.js](file:///home/sami/Documents/SonicFlow/components/Player.js))

1. **One-Time Load:**
   The `useEffect` in charge of mounting the player now depends **exclusively** on the `song` object (meaning it only runs when the active track changes, NOT when the quality is changed):
   ```javascript
   useEffect(() => {
     if (audioRef.current && song && song.processingStatus === 'READY') {
       if (hlsRef.current) {
         hlsRef.current.destroy();
         hlsRef.current = null;
       }

       // Loads master.m3u8 with legacy fallback to playlist128Url
       const playlistUrl = song.masterPlaylistUrl || song.playlist128Url;

       if (Hls.isSupported()) {
         const hls = new Hls();
         hls.loadSource(playlistUrl);
         hls.attachMedia(audioRef.current);
         hlsRef.current = hls;

         hls.on(Hls.Events.MANIFEST_PARSED, () => {
           if (isPlaying) audioRef.current.play().catch(err => console.error(err));
           applyQuality(quality);
         });
       } else if (audioRef.current.canPlayType('application/vnd.apple.mpegurl')) {
         // Native HLS fallback (Safari/iOS)
         audioRef.current.src = playlistUrl;
         if (isPlaying) audioRef.current.play().catch(err => console.error(err));
       }
     }
     ...
   }, [song]);
   ```

2. **Adaptive Bitrate Behavior:**
   We introduced an `Auto (Adaptive)` option in the quality selection dropdown. When quality is set to `'auto'`, we tell Hls.js to leverage automatic adaptive bitrate selection:
   ```javascript
   hls.currentLevel = -1;
   ```
   Hls.js will monitor network latency and device processing capabilities and dynamically switch between quality tiers.

3. **Smooth Manual Quality Switching:**
   Instead of tearing down the stream, manual quality selection is implemented via a secondary hook reacting directly to the `quality` state:
   ```javascript
   const applyQuality = (q) => {
     if (!hlsRef.current) return;
     if (q === 'auto') {
       hlsRef.current.nextLevel = -1;
     } else {
       const targetBitrateMap = {
         '64k': 64000,
         '128k': 128000,
         '320k': 320000
       };
       const targetBitrate = targetBitrateMap[q];
       
       // Match target bitrate to actual levels populated by Hls.js
       const levelIndex = hlsRef.current.levels.findIndex(level => level.bitrate === targetBitrate);
       if (levelIndex !== -1) {
         hlsRef.current.nextLevel = levelIndex;
       }
     }
   };

   useEffect(() => {
     applyQuality(quality);
   }, [quality]);
   ```
   By assigning to `hls.nextLevel`, Hls.js schedules the quality switch to occur at the boundary of the **next loaded segment**. This ensures that the currently buffered audio plays without interruption, and the playback position is preserved with absolute continuity.

---

## 5. Verification Results

We verified our changes end-to-end:
1. **Next.js Production Build:** Completed successfully with 0 compilation or bundling issues.
2. **Ffmpeg Transcode Processing:** Successfully generated relative directories (`64k/`, `128k/`, `320k/`) and the central `master.m3u8` file.
3. **Database Integrations:** Database correctly saves `masterPlaylistUrl` referencing the `/api/songs/stream/song-{id}/master.m3u8` API stream path.
4. **Secure Dynamic Stream Routing:** The stream API serves the master playlist under the proper `application/vnd.apple.mpegurl` content type while successfully returning a `404` or blocking relative path traversal attacks outside the `uploads/` directory.
5. **Interactive Quality Selection:** The web player initiates streaming from `master.m3u8` and seamlessly switches between "Auto (Adaptive)", "64 kbps", "128 kbps", and "320 kbps" using non-destructive segment switching.
