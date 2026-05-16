-- AlterTable
ALTER TABLE "Song" ADD COLUMN     "playlist128Url" TEXT,
ADD COLUMN     "playlist320Url" TEXT,
ADD COLUMN     "playlist64Url" TEXT,
ADD COLUMN     "processingStatus" TEXT NOT NULL DEFAULT 'PENDING';
