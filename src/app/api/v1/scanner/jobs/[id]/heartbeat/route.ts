import { NextRequest, NextResponse } from "next/server";
import { authenticateScannerKey } from "@/lib/scanner-auth";
import { extendLease, heldJob } from "@/lib/scan-jobs";
import { withMetrics } from "@/lib/metrics/instrument";

/** POST — renew the lease. 404: stop scanning (removed, expired or not yours). */
async function handlePost(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticateScannerKey(req);
  if (!auth.ok) return auth.response;

  const job = await heldJob(auth.key, (await params).id);
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  await extendLease(job.id);
  return NextResponse.json({ ok: true });
}

export const POST = withMetrics("/api/v1/scanner/jobs/[id]/heartbeat", handlePost);
