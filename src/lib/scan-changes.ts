import { Prisma, type PrismaClient } from "@prisma/client";
import { diffFacts, importance, parseFacts, FACT_PREFIX, SCANNER, type Facts, type Importance, type KeyChange } from "./scan-diff";

/**
 * What changed on a target since its accepted baseline. basic-scanner sends one
 * fact finding per area and endpoint; the newest one is compared with the
 * ScanBaseline row, and the first one seen becomes that row. Computed when a
 * page asks, so there is no job to run.
 *
 * Callers must pass target ids of the active organisation only.
 */

const LOOKBACK = Prisma.sql`now() - interval '90 days'`;

export type ScanChange = KeyChange & {
  targetId: string;
  checkId: string;
  endpoint: string;
  runId: string;
  seenAt: string;
  importance: Importance;
};

type FactRow = { targetId: string; checkId: string; endpoint: string; runId: string; seenAt: Date; facts: Facts };

const rowKey = (r: { targetId: string; checkId: string; endpoint: string }) =>
  `${r.targetId}\u0000${r.checkId}\u0000${r.endpoint}`;

/** The newest (or oldest) fact finding per target, check and endpoint. */
async function factRows(db: PrismaClient, ids: string[], pick: "newest" | "oldest"): Promise<FactRow[]> {
  const order = pick === "newest" ? Prisma.sql`DESC` : Prisma.sql`ASC`;
  const rows = await db.$queryRaw<
    Array<{ samma_id: string; check_id: string; endpoint: string; run_id: string | null; time: Date; facts: unknown }>
  >`
    SELECT DISTINCT ON (samma_id, check_id, endpoint) samma_id, check_id, endpoint, run_id, time, facts
    FROM (
      SELECT samma_id, time, raw->>'checkId' AS check_id, coalesce(raw->'endpoint'->>'port', '') AS endpoint,
             raw->>'runId' AS run_id, raw->'raw'->'facts' AS facts
      FROM scan_results
      WHERE samma_id = ANY(${ids}::text[]) AND time > ${LOOKBACK}
        AND raw->>'kind' = 'finding' AND raw->>'checkId' LIKE ${FACT_PREFIX + "%"}
    ) f
    ORDER BY samma_id, check_id, endpoint, time ${order}`;
  return rows.map((r) => ({
    targetId: r.samma_id,
    checkId: r.check_id,
    endpoint: r.endpoint,
    runId: r.run_id ?? "",
    seenAt: r.time,
    facts: parseFacts(r.facts),
  }));
}

function baselines(db: PrismaClient, ids: string[]) {
  return db.scanBaseline.findMany({ where: { targetId: { in: ids }, scanner: SCANNER } });
}

export async function scanChanges(
  db: PrismaClient,
  scannerDb: PrismaClient,
  ids: string[]
): Promise<{ changes: ScanChange[]; compared: number }> {
  if (ids.length === 0) return { changes: [], compared: 0 };
  const current = await factRows(scannerDb, ids, "newest");
  if (current.length === 0) return { changes: [], compared: 0 };

  let stored = await baselines(db, ids);
  const known = new Set(stored.map(rowKey));
  if (current.some((r) => !known.has(rowKey(r)))) {
    const first = await factRows(scannerDb, ids, "oldest");
    await db.scanBaseline.createMany({
      data: first
        .filter((r) => !known.has(rowKey(r)))
        .map((r) => ({
          targetId: r.targetId,
          scanner: SCANNER,
          checkId: r.checkId,
          endpoint: r.endpoint,
          facts: r.facts,
          runId: r.runId,
        })),
      skipDuplicates: true,
    });
    stored = await baselines(db, ids);
  }

  const byKey = new Map(stored.map((b) => [rowKey(b), b]));
  const changes: ScanChange[] = [];
  for (const row of current) {
    const baseline = byKey.get(rowKey(row));
    if (!baseline) continue;
    const facts = parseFacts(baseline.facts);
    // A key the baseline run could not read gets its first value now.
    const unseen = Object.keys(row.facts).filter((k) => !(k in facts));
    if (unseen.length) {
      for (const k of unseen) facts[k] = row.facts[k];
      await db.scanBaseline.update({ where: { id: baseline.id }, data: { facts } });
    }
    for (const change of diffFacts(facts, row.facts)) {
      changes.push({
        ...change,
        targetId: row.targetId,
        checkId: row.checkId,
        endpoint: row.endpoint,
        runId: row.runId,
        seenAt: row.seenAt.toISOString(),
        importance: importance(row.checkId, change),
      });
    }
  }
  changes.sort((a, b) => Number(a.importance === "low") - Number(b.importance === "low"));
  return { changes, compared: current.length };
}

/**
 * Makes the current value of one key the baseline. Does nothing when a newer
 * run has arrived than the one the user was looking at (runId), so that a
 * change nobody has seen is never accepted.
 */
export async function acceptChange(
  db: PrismaClient,
  scannerDb: PrismaClient,
  change: { targetId: string; checkId: string; endpoint: string; key: string; runId: string },
  userId: string
): Promise<boolean> {
  const current = (await factRows(scannerDb, [change.targetId], "newest")).find((r) => rowKey(r) === rowKey(change));
  if (!current || current.runId !== change.runId || !(change.key in current.facts)) return false;
  const where = {
    targetId_scanner_checkId_endpoint: {
      targetId: change.targetId,
      scanner: SCANNER,
      checkId: change.checkId,
      endpoint: change.endpoint,
    },
  };
  const baseline = await db.scanBaseline.findUnique({ where });
  if (!baseline) return false;
  await db.scanBaseline.update({
    where,
    data: {
      facts: { ...parseFacts(baseline.facts), [change.key]: current.facts[change.key] },
      runId: current.runId,
      acceptedById: userId,
      acceptedAt: new Date(),
    },
  });
  return true;
}
