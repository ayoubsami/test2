import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  const user = getAuthUser(req);
  if (!user) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  try {
    const songs = await prisma.song.findMany({
      where: { uploadedBy: user.id },
      orderBy: { createdAt: 'desc' },
    });

    return res.status(200).json(songs);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Database error' });
  }
}
