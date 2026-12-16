-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "verificationSecret" TEXT;

-- AlterTable
ALTER TABLE "Target" ADD COLUMN     "verifiedAt" TIMESTAMP(3);
