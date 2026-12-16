import { randomBytes } from "crypto";
import { promises as dns } from "dns";
import { isIP } from "net";
import { prisma } from "@/lib/prisma";

/**
 * Target ownership: a target is scanned only after its organisation has proven
 * that it controls it.
 *
 * - DNS targets: a TXT record `_samma-challenge.<host>` with the value
 *   `samma-verify=<organisation value>`. The record on a parent domain covers
 *   its subdomains.
 * - IP targets cannot publish a record: an OWNER of the platform organisation
 *   (SAMMA_PLATFORM_ORG_ID) approves them.
 */

export const CHALLENGE_LABEL = "_samma-challenge";
export const CHALLENGE_PREFIX = "samma-verify=";

/** The organisation's record value, made on first use. */
export async function verificationValue(organisationId: string): Promise<string> {
  // Conditional write: two first calls at once still end up with one value.
  await prisma.organisation.updateMany({
    where: { id: organisationId, verificationSecret: null },
    data: { verificationSecret: randomBytes(16).toString("hex") },
  });
  const org = await prisma.organisation.findUniqueOrThrow({
    where: { id: organisationId },
    select: { verificationSecret: true },
  });
  return `${CHALLENGE_PREFIX}${org.verificationSecret}`;
}

/**
 * The record names that prove ownership of a host: the host itself, then each
 * parent domain down to two labels. Empty for an IP or a single label.
 */
export function challengeNames(host: string): string[] {
  const name = host.trim().toLowerCase().replace(/\.$/, "");
  if (isIP(name)) return [];
  const labels = name.split(".");
  if (labels.length < 2 || labels.some((l) => !l)) return [];
  return labels.slice(0, -1).map((_, i) => `${CHALLENGE_LABEL}.${labels.slice(i).join(".")}`);
}

/**
 * Whether any of the host's record names publishes the expected value. Throws
 * when a lookup fails for another reason than "no such record", so a resolver
 * problem is never read as a removed record.
 */
export async function hasOwnershipRecord(host: string, expected: string): Promise<boolean> {
  for (const name of challengeNames(host)) {
    const records = await dns.resolveTxt(name).catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOTFOUND" || err.code === "ENODATA") return [] as string[][];
      throw err;
    });
    // A TXT record longer than 255 bytes arrives in chunks.
    if (records.some((chunks) => chunks.join("").trim() === expected)) return true;
  }
  return false;
}

/**
 * Looks the record up for a DNS target and marks it verified when it is there.
 * The caller must have checked that the target belongs to the organisation.
 */
export async function verifyDnsTarget(
  organisationId: string,
  target: { id: string; value: string; type: "ip" | "dns"; verifiedAt: Date | null }
): Promise<Date | null> {
  if (target.verifiedAt) return target.verifiedAt;
  if (target.type !== "dns") return null;
  const expected = await verificationValue(organisationId);
  if (!(await hasOwnershipRecord(target.value, expected).catch(() => false))) return null;
  const verifiedAt = new Date();
  await prisma.target.update({ where: { id: target.id }, data: { verifiedAt } });
  return verifiedAt;
}

/** Whether this organisation runs the platform (approves IP targets). */
export function isPlatformOrg(organisationId: string): boolean {
  const id = process.env.SAMMA_PLATFORM_ORG_ID;
  return !!id && id === organisationId;
}
