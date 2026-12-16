import { Prisma } from "@prisma/client";

/**
 * Scan messages posted by a scanner cluster, checked and turned into
 * scan_results rows. The rules follow the bridge
 * (samma-io/operator bridge/code/samma_bridge/messages.py) and the columns
 * match its legacy_row(), so the dashboard reads both the same way.
 *
 * The tenant id (samma-io.id) and the target come from the job: a message that
 * names another one is refused.
 */

export const MAX_MESSAGES = 200;
export const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_MESSAGE_BYTES = 256 * 1024;
const SCHEMA_V2 = "samma.io/scan/v2";
const SCANNER_RE = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/;
const SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"];
const OUTCOMES = ["succeeded", "failed", "timed_out"];
const CAPS: Record<string, number> = { title: 200, evidence: 1024, remediation: 1024, message: 512 };

export type ScanRow = {
  host: string;
  port: string;
  status: string | null;
  type: string | null;
  scanner: string;
  sammaId: string;
  tags: string;
  raw: string;
};

export type Parsed = { row: ScanRow } | { reason: string };

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): string | null =>
  v === undefined || v === null ? null : typeof v === "string" ? v : JSON.stringify(v);
const sameHost = (a: unknown, b: string) =>
  typeof a === "string" && a.toLowerCase().replace(/\.$/, "") === b.toLowerCase().replace(/\.$/, "");

export function parseMessage(message: unknown, job: { targetId: string; target: string }): Parsed {
  if (!isObject(message)) return { reason: "not an object" };
  // Postgres refuses NUL characters in text and jsonb.
  const data = JSON.parse(
    JSON.stringify(message, (_, v) => (typeof v === "string" ? v.replaceAll("\u0000", "") : v))
  ) as Record<string, unknown>;

  const samma = isObject(data["samma-io"]) ? data["samma-io"] : {};
  if (samma.id !== undefined && samma.id !== job.targetId) return { reason: "another target id" };
  const named = data.target ?? data.host;
  if (!sameHost(named, job.target)) return { reason: "another target" };
  if (data.target !== undefined && !sameHost(data.target, job.target)) return { reason: "another target" };

  const scanner = samma.scanner ?? data.scanner;
  if (typeof scanner !== "string" || !SCANNER_RE.test(scanner)) return { reason: "scanner" };

  if (data.schema !== undefined) {
    if (data.schema !== SCHEMA_V2) return { reason: "schema" };
    if (data.scanner !== undefined && data.scanner !== scanner) return { reason: "scanner" };
    if (typeof data.runId !== "string" || !data.runId || data.runId.length > 253) return { reason: "runId" };
    if (data.kind === "finding") {
      if (!SEVERITIES.includes(String(data.severity).toUpperCase())) return { reason: "severity" };
    } else if (data.kind === "run") {
      if (!OUTCOMES.includes(String(data.outcome))) return { reason: "outcome" };
      if (!Number.isInteger(data.findingCount) || (data.findingCount as number) < 0) return { reason: "findingCount" };
    } else {
      return { reason: "kind" };
    }
  }

  for (const [field, max] of Object.entries(CAPS)) {
    const v = data[field];
    if (typeof v === "string" && v.length > max) data[field] = `${v.slice(0, max - 3)}...`;
  }
  // References become links in the dashboard: web addresses only.
  if (data.references !== undefined) {
    data.references = Array.isArray(data.references)
      ? data.references.filter((r) => typeof r === "string" && /^https?:\/\//i.test(r)).slice(0, 10)
      : [];
  }
  const tags = Array.isArray(samma.tags) ? samma.tags : [];
  data["samma-io"] = { ...samma, id: job.targetId, scanner, tags };

  const raw = JSON.stringify(data);
  if (Buffer.byteLength(raw) > MAX_MESSAGE_BYTES) return { reason: "too large" };
  return {
    row: {
      host: job.target,
      port: data.port === undefined || data.port === null ? "" : String(data.port).slice(0, 16),
      status: text(data.status),
      type: text(data.type),
      scanner,
      sammaId: job.targetId,
      tags: JSON.stringify(tags),
      raw,
    },
  };
}

export async function insertRows(db: { $executeRaw: (q: Prisma.Sql) => Promise<number> }, rows: ScanRow[]) {
  if (rows.length === 0) return;
  const values = rows.map(
    (r) =>
      Prisma.sql`(${r.host}, ${r.port}, ${r.status}, ${r.type}, ${r.scanner}, ${r.sammaId}, ${r.tags}, ${r.raw}::jsonb)`
  );
  await db.$executeRaw(
    Prisma.sql`INSERT INTO scan_results (host, port, status, type, scanner, samma_id, tags, raw) VALUES ${Prisma.join(values)}`
  );
}
