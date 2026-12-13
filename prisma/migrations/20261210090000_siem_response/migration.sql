-- Additive: two new tables and one enum in the app's own PostgreSQL.

-- CreateEnum
CREATE TYPE "SiemResponseMode" AS ENUM ('ALERT_ONLY', 'ENFORCE');

-- CreateTable
CREATE TABLE "SiemOrgAllow" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiemOrgAllow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiemOrgPolicy" (
    "organisationId" TEXT NOT NULL,
    "mode" "SiemResponseMode" NOT NULL DEFAULT 'ALERT_ONLY',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiemOrgPolicy_pkey" PRIMARY KEY ("organisationId")
);

-- CreateIndex
CREATE INDEX "SiemOrgAllow_organisationId_idx" ON "SiemOrgAllow"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "SiemOrgAllow_organisationId_value_key" ON "SiemOrgAllow"("organisationId", "value");

-- AddForeignKey
ALTER TABLE "SiemOrgAllow" ADD CONSTRAINT "SiemOrgAllow_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiemOrgPolicy" ADD CONSTRAINT "SiemOrgPolicy_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
