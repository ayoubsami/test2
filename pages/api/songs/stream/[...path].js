import fs from 'fs';
import path from 'path';
import { getAuthUser } from '@/lib/auth';

export default async function handler(req, res) {
  const { path: filePathArray } = req.query;
  const relativePath = filePathArray.join('/');

  const user = getAuthUser(req);
  if (!user) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  const uploadsDir = path.join(process.cwd(), 'uploads');
  const fullPath = path.resolve(uploadsDir, relativePath);

  // Security check: ensure the resolved path stays inside the uploads directory
  if (!fullPath.startsWith(uploadsDir)) {
    return res.status(403).json({ message: 'Access denied' });
  }

  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ message: 'File not found' });
  }

  const ext = path.extname(fullPath);
  let contentType = 'application/octet-stream';

  if (ext === '.m3u8') {
    contentType = 'application/vnd.apple.mpegurl';
  } else if (ext === '.ts') {
    contentType = 'video/mp2t';
  } else if (ext === '.mp3') {
    contentType = 'audio/mpeg';
  }

  const stat = fs.statSync(fullPath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range && ext === '.mp3') {
    const parts = range.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    const chunksize = (end - start) + 1;
    const file = fs.createReadStream(fullPath, { start, end });
    const head = {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunksize,
      'Content-Type': contentType,
    };
    res.writeHead(206, head);
    file.pipe(res);
  } else {
    const head = {
      'Content-Length': fileSize,
      'Content-Type': contentType,
    };
    res.writeHead(200, head);
    fs.createReadStream(fullPath).pipe(res);
  }
}
