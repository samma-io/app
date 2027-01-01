import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { authenticateScannerKey } from "@/lib/scanner-auth";
import { MAX_STATUS_BYTES, parseBoxStatus } from "@/lib/box-report";
import { withMetrics } from "@/lib/metrics/instrument";

// A box posts every few minutes; anything faster is a misconfiguration.
const MIN_INTERVAL_MS = 20 * 1000;

/** POST — a scanner box reports its version, health and allowed networks. The key selects the box. */
async function handlePost(req: NextRequest) {
  const auth = await authenticateScannerKey(req);
  if (!auth.ok) return auth.response;
  const { key } = auth;
  if (key.kind !== "BOX") return NextResponse.json({ error: "Not a scanner box key" }, { status: 403 });

  if (key.reportedAt && Date.now() - key.reportedAt.getTime() < MIN_INTERVAL_MS) {
    return NextResponse.json({ error: "Reporting too often" }, { status: 429, headers: { "Retry-After": "20" } });
  }

  const tooLarge = NextResponse.json({ error: "Status too large" }, { status: 413 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_STATUS_BYTES) return tooLarge;
  const raw = await req.text();
  if (Buffer.byteLength(raw) > MAX_STATUS_BYTES) return tooLarge;

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = parseBoxStatus(json);
  if (!parsed.ok) return NextResponse.json({ error: `Invalid status: ${parsed.error}` }, { status: 400 });

  await prisma.scannerKey.update({
    where: { id: key.id },
    data: {
      version: parsed.status.version,
      report: parsed.status as unknown as Prisma.InputJsonValue,
      reportedAt: new Date(),
    },
  });
  return new NextResponse(null, { status: 204 });
}

export const POST = withMetrics("/api/v1/scanner/status", handlePost);
