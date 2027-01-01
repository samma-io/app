import { isIP } from "net";
import type { ScannerKey, Target } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isPrivateIp, publicIp } from "@/lib/network";
import { SCANNER_KEY_PREFIX } from "@/lib/scanner-auth";
import { verifyDnsTarget } from "@/lib/ownership";
import { generateToken, hashToken } from "@/lib/token";

/**
 * Scanner boxes: Highground installed in a client's own network. A box is a
 * ScannerKey of kind BOX. It claims jobs like a scanner cluster does, but only
 * for the targets assigned to it, and no other key ever sees those.
 *
 * Box targets are stored with scannerStatus LOCAL, so every path that scans
 * from outside (operator, shared clusters, external vendors) refuses them.
 *
 * A private address needs no ownership proof: the box runs inside that network
 * and only scans the networks set on it at install. A public address needs the
 * same proof as any other target.
 *
 * Callers check the user and the OWNER role; every function here is scoped to
 * the organisation it is given.
 */

const HOST_RE = /^(?=.{1,253}$)[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;

function newKey() {
  const raw = `${SCANNER_KEY_PREFIX}${generateToken().raw}`;
  return { raw, data: { keyHash: hashToken(raw), keyLast4: raw.slice(-4) } };
}

export async function createBox(organisationId: string, name: string): Promise<{ id: string; key: string }> {
  const label = name.trim().slice(0, 64);
  if (!label) throw new BoxError("Name is required");
  const { raw, data } = newKey();
  const box = await prisma.scannerKey.create({ data: { organisationId, name: label, kind: "BOX", ...data } });
  return { id: box.id, key: raw };
}

/** An error whose message may be shown to the user. */
export class BoxError extends Error {}

export async function findBox(organisationId: string, boxId: string): Promise<ScannerKey> {
  const box = await prisma.scannerKey.findFirst({
    where: { id: boxId, organisationId, kind: "BOX", revokedAt: null },
  });
  if (!box) throw new BoxError("Scanner box not found");
  return box;
}

/** A new key; the old one stops working at once. */
export async function rotateBoxKey(organisationId: string, boxId: string): Promise<string> {
  const box = await findBox(organisationId, boxId);
  const { raw, data } = newKey();
  await prisma.scannerKey.update({ where: { id: box.id }, data });
  return raw;
}

/** Removes the box. Its targets and findings stay, but nothing scans them any more. */
export async function removeBox(organisationId: string, boxId: string): Promise<void> {
  const box = await findBox(organisationId, boxId);
  await prisma.$transaction([
    prisma.scanJob.updateMany({
      where: { target: { scannerBoxId: box.id }, status: { in: ["QUEUED", "CLAIMED"] } },
      data: { status: "FAILED", finishedAt: new Date(), leaseExpiresAt: null, error: "The scanner box was removed" },
    }),
    prisma.scannerKey.delete({ where: { id: box.id } }),
  ]);
}

/** The value as it is stored, or null when a box may not scan it. */
export function boxTargetValue(value: string): { value: string; type: "ip" | "dns" } | null {
  const v = value.trim().toLowerCase().replace(/\.$/, "");
  if (isIP(v)) {
    // The box itself, its host and cloud metadata services are never targets.
    if (/^(0\.|127\.|169\.254\.)/.test(v) || v === "::" || v === "::1" || v.startsWith("::ffff:")) return null;
    if (/^fe[89ab]/.test(v)) return null;
    return isPrivateIp(v) || publicIp(v) ? { value: v, type: "ip" } : null;
  }
  // All-numeric labels are a mistyped address, not a name.
  if (!HOST_RE.test(v) || /^[\d.]+$/.test(v) || v === "localhost" || v.endsWith(".localhost")) return null;
  return { value: v, type: "dns" };
}

export async function addBoxTarget(
  organisationId: string,
  boxId: string,
  profileId: string,
  value: string,
  label?: string
): Promise<Target> {
  const box = await findBox(organisationId, boxId);
  const profile = await prisma.profile.findFirst({ where: { id: profileId, organisationId }, select: { id: true } });
  if (!profile) throw new BoxError("Profile not found");
  const parsed = boxTargetValue(value);
  if (!parsed) throw new BoxError("Enter an IP address or a host name that the box can scan");
  const exists = await prisma.target.findFirst({
    where: { scannerBoxId: box.id, value: parsed.value },
    select: { id: true },
  });
  if (exists) throw new BoxError("The box already has this target");

  const target = await prisma.target.create({
    data: {
      ...parsed,
      profileId: profile.id,
      label: label?.trim() || null,
      scannerBoxId: box.id,
      scannerStatus: "LOCAL",
      reachabilityStatus: "UNKNOWN",
    },
  });
  // Only matters for a public name; an internal one has no record and needs none.
  target.verifiedAt = await verifyDnsTarget(organisationId, target);
  return target;
}

/** A box target that still needs proof of ownership: a public address without it. */
export function needsOwnership(target: { type: "ip" | "dns"; value: string; verifiedAt: Date | null }): boolean {
  return target.type === "ip" && !target.verifiedAt && !isPrivateIp(target.value);
}
