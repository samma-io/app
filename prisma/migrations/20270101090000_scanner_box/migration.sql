-- A scanner box is a scanner key that only scans the targets assigned to it.
CREATE TYPE "ScannerKind" AS ENUM ('CLUSTER', 'BOX');

ALTER TABLE "ScannerKey" ADD COLUMN "kind" "ScannerKind" NOT NULL DEFAULT 'CLUSTER',
ADD COLUMN "version" TEXT,
ADD COLUMN "report" JSONB,
ADD COLUMN "reportedAt" TIMESTAMP(3);

-- A box always belongs to an organisation: a shared box must not exist.
ALTER TABLE "ScannerKey" ADD CONSTRAINT "ScannerKey_box_has_org" CHECK ("kind" <> 'BOX' OR "organisationId" IS NOT NULL);

ALTER TABLE "Target" ADD COLUMN "scannerBoxId" TEXT;
CREATE INDEX "Target_scannerBoxId_idx" ON "Target"("scannerBoxId");
ALTER TABLE "Target" ADD CONSTRAINT "Target_scannerBoxId_fkey" FOREIGN KEY ("scannerBoxId") REFERENCES "ScannerKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "ScanReport" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScanReport_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ScanReport_jobId_key" ON "ScanReport"("jobId");
CREATE INDEX "ScanReport_targetId_createdAt_idx" ON "ScanReport"("targetId", "createdAt");
ALTER TABLE "ScanReport" ADD CONSTRAINT "ScanReport_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ScanJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScanReport" ADD CONSTRAINT "ScanReport_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "Target"("id") ON DELETE CASCADE ON UPDATE CASCADE;
