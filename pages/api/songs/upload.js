import formidable from 'formidable';
import fs from 'fs';
import path from 'path';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import { processSongHLS } from '@/lib/ffmpeg';

export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  const user = getAuthUser(req);
  if (!user) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  const uploadDir = path.join(process.cwd(), 'uploads');
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir);
  }

  const form = formidable({
    uploadDir,
    keepExtensions: true,
    maxFileSize: 50 * 1024 * 1024, // 50MB
  });

  form.parse(req, async (err, fields, files) => {
    if (err) {
      console.error(err);
      return res.status(500).json({ message: 'Error uploading file' });
    }

    const file = Array.isArray(files.song) ? files.song[0] : files.song;
    const title = Array.isArray(fields.title) ? fields.title[0] : fields.title;

    if (!file || !title) {
      return res.status(400).json({ message: 'File and title are required' });
    }

    try {
      const song = await prisma.song.create({
        data: {
          title,
          filename: file.originalFilename,
          filepath: file.newFilename,
          uploadedBy: user.id,
        },
      });

      // Trigger HLS processing in background
      processSongHLS(song.id);

      return res.status(201).json({ message: 'Song uploaded and processing started', song });
    } catch (dbErr) {
      console.error(dbErr);
      return res.status(500).json({ message: 'Database error' });
    }
  });
}
