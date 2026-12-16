import type { Prisma, ScannerKey } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isLocalTarget } from "@/lib/network";
import { hasOwnershipRecord, verificationValue } from "@/lib/ownership";
import { scansStarted } from "@/lib/metrics/instrument";

/**
 * Scans for scanner clusters that fetch their work (samma.io cannot reach
 * them). A target is due when it is verified and has never been scanned, was
 * last scanned a week ago, or a rescan was asked for. A cluster claims jobs
 * with a lease that it renews with heartbeats; an expired lease puts the job
 * back.
 */

export const LEASE_MS = 15 * 60 * 1000;
export const MAX_JOB_MS = 6 * 60 * 60 * 1000;
export const SCAN_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_ATTEMPTS = 3;
export const MAX_CAPACITY = 5;
const DUE_BATCH = 200;

/** Pull and push never both scan: with an operator configured, there are no jobs. */
export function pullEnabled(): boolean {
  return !process.env.OPERATOR_API_URL;
}

export type ClaimedJob = {
  id: string;
  targetId: string;
  target: string;
  profile: "all" | "detect";
  leaseSeconds: number;
};

/** The targets a key may see. */
function visibleTargets(key: ScannerKey): Prisma.TargetWhereInput {
  return {
    profile: {
      organisation: { deletedAt: null },
      ...(key.organisationId ? { organisationId: key.organisationId } : {}),
    },
  };
}

async function releaseExpired(now: Date) {
  const expired = { status: "CLAIMED" as const, leaseExpiresAt: { lt: now } };
  await prisma.scanJob.updateMany({
    where: { ...expired, attempts: { gte: MAX_ATTEMPTS } },
    data: { status: "FAILED", finishedAt: now, error: "The scanner stopped reporting" },
  });
  await prisma.scanJob.updateMany({
    where: expired,
    data: { status: "QUEUED", scannerKeyId: null, leaseExpiresAt: null, claimedAt: null },
  });
}

async function queueDue(key: ScannerKey, now: Date) {
  const due = await prisma.target.findMany({
    where: {
      ...visibleTargets(key),
      verifiedAt: { not: null },
      scannerStatus: { not: "LOCAL" },
      scanJobs: {
        none: {
          OR: [
            { status: { in: ["QUEUED", "CLAIMED"] } },
            { finishedAt: { gt: new Date(now.getTime() - SCAN_INTERVAL_MS) } },
          ],
        },
      },
    },
    select: { id: true, _count: { select: { scanJobs: true } } },
    take: DUE_BATCH,
  });
  if (due.length === 0) return;
  // skipDuplicates: another claim may have queued the same target just now.
  await prisma.scanJob.createMany({
    data: due.map((t) => ({ targetId: t.id, trigger: t._count.scanJobs ? "weekly" : "new" })),
    skipDuplicates: true,
  });
}

/**
 * Ownership and the public-address rule are checked again when a job is handed
 * out: a removed record or a name that now points inside a network stops the
 * scan. "later" leaves the job queued (the lookup itself failed).
 */
async function stillAllowed(target: {
  value: string;
  type: "ip" | "dns";
  profile: { organisationId: string };
}): Promise<"yes" | "later" | "local" | "unverified"> {
  if (await isLocalTarget(target.value, target.type)) return "local";
  if (target.type === "ip") return "yes";
  try {
    const expected = await verificationValue(target.profile.organisationId);
    return (await hasOwnershipRecord(target.value, expected)) ? "yes" : "unverified";
  } catch {
    return "later";
  }
}

export async function claimJobs(key: ScannerKey, capacity: number): Promise<ClaimedJob[]> {
  if (!pullEnabled()) return [];
  const now = new Date();
  await releaseExpired(now);
  await queueDue(key, now);

  const queued = await prisma.scanJob.findMany({
    where: { status: "QUEUED", target: { ...visibleTargets(key), verifiedAt: { not: null }, scannerStatus: { not: "LOCAL" } } },
    include: { target: { include: { profile: { select: { organisationId: true, type: true } } } } },
    orderBy: { createdAt: "asc" },
    take: capacity * 4,
  });

  const claimed: ClaimedJob[] = [];
  for (const job of queued) {
    if (claimed.length >= capacity) break;
    const allowed = await stillAllowed(job.target);
    if (allowed === "later") continue;
    if (allowed !== "yes") {
      await prisma.scanJob.updateMany({
        where: { id: job.id, status: "QUEUED" },
        data: {
          status: "FAILED",
          finishedAt: now,
          error: allowed === "local" ? "Resolves to a private address" : "Ownership record not found",
        },
      });
      if (allowed === "unverified") {
        await prisma.target.update({ where: { id: job.targetId }, data: { verifiedAt: null } });
      }
      continue;
    }
    // Conditional on QUEUED: of two claimers only one updates the row.
    const won = await prisma.scanJob.updateMany({
      where: { id: job.id, status: "QUEUED" },
      data: {
        status: "CLAIMED",
        scannerKeyId: key.id,
        claimedAt: now,
        leaseExpiresAt: new Date(now.getTime() + LEASE_MS),
        attempts: { increment: 1 },
      },
    });
    if (won.count !== 1) continue;
    scansStarted.inc({ kind: "internal", trigger: job.trigger === "rescan" ? "rescan" : "new-target" });
    claimed.push({
      id: job.id,
      targetId: job.targetId,
      target: job.target.value,
      profile: job.target.profile.type === "FULL" ? "all" : "detect",
      leaseSeconds: LEASE_MS / 1000,
    });
  }
  return claimed;
}

/** A job this key holds right now, or null. */
export async function heldJob(key: ScannerKey, jobId: string) {
  const now = new Date();
  return prisma.scanJob.findFirst({
    where: {
      id: jobId,
      scannerKeyId: key.id,
      status: "CLAIMED",
      leaseExpiresAt: { gt: now },
      claimedAt: { gt: new Date(now.getTime() - MAX_JOB_MS) },
      target: { ...visibleTargets(key), verifiedAt: { not: null } },
    },
    include: { target: { select: { id: true, value: true } } },
  });
}

export async function extendLease(jobId: string) {
  await prisma.scanJob.update({ where: { id: jobId }, data: { leaseExpiresAt: new Date(Date.now() + LEASE_MS) } });
}

export async function completeJob(job: { id: string; attempts: number }, ok: boolean, error: string | null) {
  const retry = !ok && job.attempts < MAX_ATTEMPTS;
  await prisma.scanJob.update({
    where: { id: job.id },
    data: retry
      ? { status: "QUEUED", scannerKeyId: null, leaseExpiresAt: null, claimedAt: null, error }
      : { status: ok ? "DONE" : "FAILED", finishedAt: new Date(), leaseExpiresAt: null, error },
  });
}

/** Queue a scan now. The caller has checked that the target is the org's and verified. */
export async function queueRescan(targetId: string) {
  await prisma.scanJob.createMany({ data: [{ targetId, trigger: "rescan" }], skipDuplicates: true });
}

/** Dashboard wording for a target that scanner clusters scan. */
export function pullStatusLabel(latest: { status: string } | undefined): string {
  if (!latest || latest.status === "QUEUED") return "Queued";
  if (latest.status === "CLAIMED") return "Scanning";
  return latest.status === "DONE" ? "Scanned" : "Failed";
}
