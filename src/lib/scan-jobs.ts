import type { ScannerStatus, Prisma, ScannerKey } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isLocalTarget, isPrivateIp, lookupHost } from "@/lib/network";
import { JOB_ERRORS, scannerLabel } from "@/lib/target-labels";
import { hasOwnershipRecord, verificationValue } from "@/lib/ownership";
import { needsOwnership } from "@/lib/scanner-boxes";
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
/** A name that could not be looked up is tried again this many times, */
export const MAX_DEFERRALS = 12;
/** waiting 5 minutes longer each time, at most an hour (about 5.5 hours in all). */
const RETRY_STEP_MS = 5 * 60 * 1000;
const MAX_RETRY_MS = 60 * 60 * 1000;

/**
 * Pull and push never both scan: with an operator configured, scanner clusters
 * get no jobs. Scanner boxes always do: the operator never has their targets.
 */
export function pullEnabled(): boolean {
  return !process.env.OPERATOR_API_URL;
}

export type ClaimedJob = {
  id: string;
  targetId: string;
  target: string;
  profile: "all" | "detect";
  /** For a box: ownership of a public address is proven. Without it the box scans private addresses only. */
  verified: boolean;
  leaseSeconds: number;
};

/** The targets a key may see: a box its own, every other key only those of no box. */
function visibleTargets(key: ScannerKey): Prisma.TargetWhereInput {
  if (key.kind === "BOX") {
    // Without its organisation a box sees nothing ("" matches no id).
    return {
      scannerBoxId: key.id,
      profile: { organisationId: key.organisationId ?? "", organisation: { deletedAt: null } },
    };
  }
  return {
    scannerBoxId: null,
    profile: {
      organisation: { deletedAt: null },
      ...(key.organisationId ? { organisationId: key.organisationId } : {}),
    },
  };
}

/** Those of them it may be given a job for. Box targets are checked in boxAllowed(). */
function scannableTargets(key: ScannerKey): Prisma.TargetWhereInput {
  return key.kind === "BOX"
    ? visibleTargets(key)
    : { ...visibleTargets(key), verifiedAt: { not: null }, scannerStatus: { not: "LOCAL" } };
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
      ...scannableTargets(key),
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
 * scan. A retry reason means nothing could be decided yet: the name did not
 * resolve (which can be a cached answer) or a lookup failed.
 */
async function stillAllowed(target: {
  value: string;
  type: "ip" | "dns";
  profile: { organisationId: string };
}): Promise<"yes" | "local" | "unverified" | { retry: string }> {
  if (target.type === "ip") return (await isLocalTarget(target.value, "ip")) ? "local" : "yes";
  const { ips, failed } = await lookupHost(target.value);
  if (ips.length === 0) return { retry: failed ? JOB_ERRORS.lookupFailed : JOB_ERRORS.unresolved };
  if (ips.some(isPrivateIp)) return "local";
  try {
    const expected = await verificationValue(target.profile.organisationId);
    return (await hasOwnershipRecord(target.value, expected)) ? "yes" : "unverified";
  } catch {
    return { retry: JOB_ERRORS.lookupFailed };
  }
}

/**
 * The same check for a box target. samma.io cannot look up a client's internal
 * names, so a name is always handed out with the answer to "is ownership
 * proven"; the box refuses a name that leads to a public address without it.
 */
async function boxAllowed(target: {
  value: string;
  type: "ip" | "dns";
  verifiedAt: Date | null;
  profile: { organisationId: string };
}): Promise<{ verified: boolean } | "unverified" | { retry: string }> {
  if (target.type === "ip") {
    if (needsOwnership(target)) return "unverified";
    return { verified: !!target.verifiedAt };
  }
  try {
    const expected = await verificationValue(target.profile.organisationId);
    return { verified: await hasOwnershipRecord(target.value, expected) };
  } catch {
    // Only a name that was proven before depends on the answer.
    return target.verifiedAt ? { retry: JOB_ERRORS.lookupFailed } : { verified: false };
  }
}

/** Puts a queued job aside for a while, or fails it after too many tries. */
async function defer(job: { id: string; deferrals: number }, error: string, now: Date) {
  const deferrals = job.deferrals + 1;
  await prisma.scanJob.updateMany({
    where: { id: job.id, status: "QUEUED", deferrals: job.deferrals },
    data:
      deferrals >= MAX_DEFERRALS
        ? { status: "FAILED", finishedAt: now, retryAt: null, deferrals, error }
        : { retryAt: new Date(now.getTime() + Math.min(deferrals * RETRY_STEP_MS, MAX_RETRY_MS)), deferrals, error },
  });
}

export async function claimJobs(key: ScannerKey, capacity: number): Promise<ClaimedJob[]> {
  const isBox = key.kind === "BOX";
  if (!isBox && !pullEnabled()) return [];
  const now = new Date();
  await releaseExpired(now);
  await queueDue(key, now);

  const queued = await prisma.scanJob.findMany({
    where: {
      status: "QUEUED",
      // Deferred jobs stay out of the way of the others until their time.
      OR: [{ retryAt: null }, { retryAt: { lte: now } }],
      target: scannableTargets(key),
    },
    include: { target: { include: { profile: { select: { organisationId: true, type: true } } } } },
    orderBy: { createdAt: "asc" },
    take: capacity * 4,
  });

  const claimed: ClaimedJob[] = [];
  for (const job of queued) {
    if (claimed.length >= capacity) break;
    const allowed = isBox ? await boxAllowed(job.target) : await stillAllowed(job.target);
    if (typeof allowed === "object" && "retry" in allowed) {
      await defer(job, allowed.retry, now);
      continue;
    }
    if (typeof allowed === "string" && allowed !== "yes") {
      await prisma.scanJob.updateMany({
        where: { id: job.id, status: "QUEUED" },
        data: {
          status: "FAILED",
          finishedAt: now,
          error:
            allowed === "local"
              ? JOB_ERRORS.privateAddress
              : isBox
                ? JOB_ERRORS.notApproved
                : JOB_ERRORS.noRecord,
        },
      });
      if (allowed === "unverified" && !isBox) {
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
        retryAt: null,
        deferrals: 0,
        error: null,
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
      verified: typeof allowed === "object" ? allowed.verified : true,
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
      target: { ...visibleTargets(key), ...(key.kind === "BOX" ? {} : { verifiedAt: { not: null } }) },
    },
    include: { target: { select: { id: true, value: true } } },
  });
}

export async function extendLease(jobId: string) {
  await prisma.scanJob.update({ where: { id: jobId }, data: { leaseExpiresAt: new Date(Date.now() + LEASE_MS) } });
}

export async function completeJob(
  key: ScannerKey,
  job: { id: string; attempts: number },
  ok: boolean,
  error: string | null
) {
  // A box scan costs its owner AI usage: one that ran and failed is not repeated by itself.
  const retry = !ok && key.kind !== "BOX" && job.attempts < MAX_ATTEMPTS;
  await prisma.scanJob.update({
    where: { id: job.id },
    data: retry
      ? { status: "QUEUED", scannerKeyId: null, leaseExpiresAt: null, claimedAt: null, error }
      : { status: ok ? "DONE" : "FAILED", finishedAt: new Date(), leaseExpiresAt: null, error },
  });
}

/** Queue a scan now. The caller has checked that the target is the org's and verified. */
export async function queueRescan(targetId: string) {
  // A deferred job is already queued: asking again tries it at once.
  await prisma.scanJob.updateMany({
    where: { targetId, status: "QUEUED" },
    data: { trigger: "rescan", retryAt: null, deferrals: 0, error: null },
  });
  await prisma.scanJob.createMany({ data: [{ targetId, trigger: "rescan" }], skipDuplicates: true });
}

/** Dashboard wording for a target that scanner clusters scan. */
export function pullStatusLabel(latest: { status: string } | undefined): string {
  if (!latest || latest.status === "QUEUED") return "Queued";
  if (latest.status === "CLAIMED") return "Scanning";
  return latest.status === "DONE" ? "Scanned" : "Failed";
}

/** How a target is scanned: what the dashboard calls its state, and whether Rescan works. */
export function targetScan(target: {
  type: "ip" | "dns";
  value: string;
  scannerStatus: ScannerStatus;
  scannerBoxId: string | null;
  verifiedAt: Date | null;
  scanJobs: { status: string }[];
}): { label: string; canRescan: boolean } {
  if (target.scannerBoxId) {
    return needsOwnership(target)
      ? { label: "Unverified", canRescan: false }
      : { label: pullStatusLabel(target.scanJobs[0]), canRescan: true };
  }
  if (target.scannerStatus === "LOCAL") return { label: scannerLabel("LOCAL"), canRescan: false };
  if (!target.verifiedAt) return { label: "Unverified", canRescan: false };
  return pullEnabled()
    ? { label: pullStatusLabel(target.scanJobs[0]), canRescan: true }
    : { label: scannerLabel(target.scannerStatus), canRescan: false };
}
