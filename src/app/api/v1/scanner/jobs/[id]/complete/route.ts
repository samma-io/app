import { NextRequest, NextResponse } from "next/server";
import { authenticateScannerKey } from "@/lib/scanner-auth";
import { completeJob, heldJob } from "@/lib/scan-jobs";
import { withMetrics } from "@/lib/metrics/instrument";

/** POST {status: "done" | "failed", error?} */
async function handlePost(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticateScannerKey(req);
  if (!auth.ok) return auth.response;

  const job = await heldJob(auth.key, (await params).id);
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const body = (await req.json().catch(() => null)) as { status?: unknown; error?: unknown } | null;
  if (body?.status !== "done" && body?.status !== "failed") {
    return NextResponse.json({ error: "Field 'status' must be 'done' or 'failed'" }, { status: 400 });
  }
  await completeJob(auth.key, job, body.status === "done", typeof body.error === "string" ? body.error.slice(0, 300) : null);
  return NextResponse.json({ ok: true });
}

export const POST = withMetrics("/api/v1/scanner/jobs/[id]/complete", handlePost);
