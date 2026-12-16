-- CreateEnum
CREATE TYPE "ScanJobStatus" AS ENUM ('QUEUED', 'CLAIMED', 'DONE', 'FAILED');

-- CreateTable
CREATE TABLE "ScannerKey" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT,
    "name" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "keyLast4" TEXT NOT NULL,
    "clusterName" TEXT,
    "lastSeenAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScannerKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScanJob" (
    "id" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "status" "ScanJobStatus" NOT NULL DEFAULT 'QUEUED',
    "trigger" TEXT NOT NULL,
    "scannerKeyId" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),
    "claimedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScanJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ScannerKey_keyHash_key" ON "ScannerKey"("keyHash");
CREATE INDEX "ScannerKey_organisationId_idx" ON "ScannerKey"("organisationId");
CREATE INDEX "ScanJob_targetId_createdAt_idx" ON "ScanJob"("targetId", "createdAt");
CREATE INDEX "ScanJob_status_createdAt_idx" ON "ScanJob"("status", "createdAt");
-- At most one open job per target.
CREATE UNIQUE INDEX "ScanJob_targetId_open_key" ON "ScanJob"("targetId") WHERE "status" IN ('QUEUED', 'CLAIMED');

-- AddForeignKey
ALTER TABLE "ScannerKey" ADD CONSTRAINT "ScannerKey_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScanJob" ADD CONSTRAINT "ScanJob_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "Target"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScanJob" ADD CONSTRAINT "ScanJob_scannerKeyId_fkey" FOREIGN KEY ("scannerKeyId") REFERENCES "ScannerKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;
