import { NextRequest, NextResponse } from "next/server";
import { authenticateScannerKey } from "@/lib/scanner-auth";
import { claimJobs, MAX_CAPACITY } from "@/lib/scan-jobs";
import { withMetrics } from "@/lib/metrics/instrument";

export const dynamic = "force-dynamic";

/** POST /api/v1/scanner/jobs/claim {capacity} — lease up to `capacity` due scans. */
async function handlePost(req: NextRequest) {
  const auth = await authenticateScannerKey(req);
  if (!auth.ok) return auth.response;

  const body = (await req.json().catch(() => null)) as { capacity?: unknown } | null;
  const asked = typeof body?.capacity === "number" ? Math.floor(body.capacity) : 1;
  const capacity = Math.min(Math.max(asked, 0), MAX_CAPACITY);
  return NextResponse.json({ jobs: capacity ? await claimJobs(auth.key, capacity) : [] });
}

export const POST = withMetrics("/api/v1/scanner/jobs/claim", handlePost);
