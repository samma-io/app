import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateScannerKey } from "@/lib/scanner-auth";
import { heldJob } from "@/lib/scan-jobs";
import { withMetrics } from "@/lib/metrics/instrument";

const MAX_REPORT_CHARS = 200_000;
const MAX_BODY_BYTES = 1024 * 1024;

/** POST {report} — the written report of a held job. A second post replaces the first. */
async function handlePost(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticateScannerKey(req);
  if (!auth.ok) return auth.response;

  const job = auth.key.kind === "BOX" ? await heldJob(auth.key, (await params).id) : null;
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const tooLarge = NextResponse.json({ error: "Report too large" }, { status: 413 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return tooLarge;
  const raw = await req.text();
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) return tooLarge;

  let report: unknown;
  try {
    report = (JSON.parse(raw) as { report?: unknown } | null)?.report;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (typeof report !== "string" || !report.trim()) {
    return NextResponse.json({ error: "Field 'report' must be a text" }, { status: 400 });
  }
  if (report.length > MAX_REPORT_CHARS) return tooLarge;

  // Postgres refuses NUL characters in text.
  const body = report.replaceAll("\u0000", "");
  await prisma.scanReport.upsert({
    where: { jobId: job.id },
    create: { jobId: job.id, targetId: job.target.id, body },
    update: { body },
  });
  return NextResponse.json({ ok: true });
}

export const POST = withMetrics("/api/v1/scanner/jobs/[id]/report", handlePost);
