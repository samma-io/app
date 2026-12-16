import { NextRequest, NextResponse } from "next/server";
import { authenticateScannerKey } from "@/lib/scanner-auth";
import { extendLease, heldJob } from "@/lib/scan-jobs";
import { insertRows, MAX_BODY_BYTES, MAX_MESSAGES, parseMessage, type ScanRow } from "@/lib/scan-ingest";
import { getScannerIngestDb } from "@/lib/scanner-db";
import { withMetrics } from "@/lib/metrics/instrument";

/** POST {messages: [...]} — scanner messages of a held job, into scan_results. */
async function handlePost(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticateScannerKey(req);
  if (!auth.ok) return auth.response;

  const job = await heldJob(auth.key, (await params).id);
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const tooLarge = NextResponse.json({ error: "Body too large" }, { status: 413 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return tooLarge;
  const raw = await req.text();
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) return tooLarge;

  let messages: unknown;
  try {
    messages = (JSON.parse(raw) as { messages?: unknown } | null)?.messages;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) {
    return NextResponse.json({ error: `'messages' must hold 1 to ${MAX_MESSAGES} items` }, { status: 400 });
  }

  const db = getScannerIngestDb();
  if (!db) return NextResponse.json({ error: "Result storage unavailable" }, { status: 503 });

  const rows: ScanRow[] = [];
  const rejected: { index: number; reason: string }[] = [];
  messages.forEach((m, index) => {
    const parsed = parseMessage(m, { targetId: job.target.id, target: job.target.value });
    if ("row" in parsed) rows.push(parsed.row);
    else rejected.push({ index, reason: parsed.reason });
  });

  try {
    await insertRows(db, rows);
  } catch (err) {
    console.error("[scanner] storing results failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Result storage unavailable" }, { status: 503 });
  }
  await extendLease(job.id);
  return NextResponse.json({ accepted: rows.length, rejected });
}

export const POST = withMetrics("/api/v1/scanner/jobs/[id]/results", handlePost);
