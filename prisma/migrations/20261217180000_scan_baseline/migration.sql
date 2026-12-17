-- CreateTable
CREATE TABLE "ScanBaseline" (
    "id" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "scanner" TEXT NOT NULL,
    "checkId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "facts" JSONB NOT NULL,
    "runId" TEXT,
    "acceptedById" TEXT,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScanBaseline_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ScanBaseline_targetId_scanner_checkId_endpoint_key" ON "ScanBaseline"("targetId", "scanner", "checkId", "endpoint");

-- AddForeignKey
ALTER TABLE "ScanBaseline" ADD CONSTRAINT "ScanBaseline_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "Target"("id") ON DELETE CASCADE ON UPDATE CASCADE;
