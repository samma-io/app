import { NextRequest, NextResponse } from "next/server";
import type { ScannerKey } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/token";
import { clusterClaim } from "@/lib/clusters";

export const SCANNER_KEY_PREFIX = "samma_scan_";

export type ScannerAuth = { ok: true; key: ScannerKey } | { ok: false; response: NextResponse };

function unauthorized(): ScannerAuth {
  return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
}

/**
 * Authenticate a scanner cluster by its `Authorization: Bearer samma_scan_…`
 * key. A scanner key is only accepted by /api/v1/scanner/*; it is not an
 * ApiToken.
 */
export async function authenticateScannerKey(req: NextRequest): Promise<ScannerAuth> {
  const header = req.headers.get("authorization") ?? "";
  const raw = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!raw.startsWith(SCANNER_KEY_PREFIX)) return unauthorized();

  // Indexed lookup on the SHA-256 hash; raw keys are never stored.
  const found = await prisma.scannerKey.findUnique({
    where: { keyHash: hashToken(raw) },
    include: { organisation: { select: { deletedAt: true } } },
  });
  if (!found || found.revokedAt || found.organisation?.deletedAt) return unauthorized();

  const { organisation, ...key } = found;
  void organisation;
  const cluster = clusterClaim(req);
  prisma.scannerKey
    .update({ where: { id: key.id }, data: { lastSeenAt: new Date(), ...(cluster ? { clusterName: cluster.name } : {}) } })
    .catch(() => {});

  return { ok: true, key };
}
