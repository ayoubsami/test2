import { exec } from 'child_process';
import path from 'path';
import fs from 'fs';
import prisma from './prisma';

export const processSongHLS = async (songId) => {
  const song = await prisma.song.findUnique({ where: { id: songId } });
  if (!song) return;

  await prisma.song.update({
    where: { id: songId },
    data: { processingStatus: 'PROCESSING' }
  });

  const uploadDir = path.join(process.cwd(), 'uploads');
  const songDir = path.join(uploadDir, `song-${songId}`);
  const inputPath = path.join(uploadDir, song.filepath);

  if (!fs.existsSync(songDir)) {
    fs.mkdirSync(songDir, { recursive: true });
  }

  const qualities = [
    { name: '64k', bitrate: '64k' },
    { name: '128k', bitrate: '128k' },
    { name: '320k', bitrate: '320k' }
  ];

  try {
    for (const q of qualities) {
      const qDir = path.join(songDir, q.name);
      if (!fs.existsSync(qDir)) fs.mkdirSync(qDir);

      const playlistPath = path.join(qDir, 'playlist.m3u8');

      const ffmpegCmd = `
      ffmpeg -y -i "${inputPath}" \
      -vn \
      -c:a aac \
      -b:a ${q.bitrate} \
      -f hls \
      -hls_time 10 \
      -hls_playlist_type vod \
      -hls_segment_type mpegts \
      -hls_segment_filename "${qDir}/segment%d.ts" \
      "${playlistPath}"
      `;

      await new Promise((resolve, reject) => {
        exec(ffmpegCmd, (error, stdout, stderr) => {
          console.log(stderr);

          if (error) {
            console.error(error);
            reject(error);
          } else {
            resolve();
          }
        });
      });
    }

    // Generate master.m3u8 playlist referencing all quality playlists
    const masterPlaylistContent = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-STREAM-INF:BANDWIDTH=64000,CODECS="mp4a.40.2",NAME="64k"
64k/playlist.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=128000,CODECS="mp4a.40.2",NAME="128k"
128k/playlist.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=320000,CODECS="mp4a.40.2",NAME="320k"
320k/playlist.m3u8
`;

    const masterPlaylistPath = path.join(songDir, 'master.m3u8');
    fs.writeFileSync(masterPlaylistPath, masterPlaylistContent);

    await prisma.song.update({
      where: { id: songId },
      data: {
        processingStatus: 'READY',
        masterPlaylistUrl: `/api/songs/stream/song-${songId}/master.m3u8`,
        playlist64Url: `/api/songs/stream/song-${songId}/64k/playlist.m3u8`,
        playlist128Url: `/api/songs/stream/song-${songId}/128k/playlist.m3u8`,
        playlist320Url: `/api/songs/stream/song-${songId}/320k/playlist.m3u8`
      }
    });

  } catch (error) {
    console.error('FFmpeg processing error:', error);
    await prisma.song.update({
      where: { id: songId },
      data: { processingStatus: 'FAILED' }
    });
  }
};
