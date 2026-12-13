import { Prisma, type SiemResponseMode } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { compileAllow, MAX_ALLOW_ENTRIES, parseAllowEntry } from "@/lib/siem-allow";
import { blocklistMinOrgs, hasActiveSubscription, INDICATOR_WINDOW_MS } from "@/lib/siem-exchange";

// Data layer of the SIEM response UI: the org's allow/exclude list, its
// response policy, the blocklist it receives and the indicator map. Every
// function takes the organisation id and scopes its query to it.

const LIST_LIMIT = 200;

// ─── Policy ──────────────────────────────────────────────────────────────────

/** No row means ALERT_ONLY: nothing is blocked until an owner turns enforcement on. */
export async function getResponseMode(organisationId: string): Promise<SiemResponseMode> {
  const row = await prisma.siemOrgPolicy.findUnique({ where: { organisationId }, select: { mode: true } });
  return row?.mode ?? "ALERT_ONLY";
}

export async function setResponseMode(organisationId: string, mode: SiemResponseMode): Promise<void> {
  await prisma.siemOrgPolicy.upsert({
    where: { organisationId },
    create: { organisationId, mode },
    update: { mode },
  });
}

// ─── Allow / exclude list ────────────────────────────────────────────────────

export function listAllow(organisationId: string) {
  return prisma.siemOrgAllow.findMany({
    where: { organisationId },
    orderBy: { createdAt: "desc" },
    take: MAX_ALLOW_ENTRIES,
    select: { id: true, value: true, reason: true, createdAt: true },
  });
}

export type AddAllowResult = { ok: true } | { ok: false; error: string };

/**
 * Add an entry for one org. Validates the value, enforces the per-org limit
 * and drops indicators this org already shared inside the new entry, so they
 * stop counting towards the community blocklist at once.
 */
export async function addAllow(organisationId: string, value: unknown, reason: unknown): Promise<AddAllowResult> {
  const parsed = parseAllowEntry(value, reason);
  if (!parsed.ok) return parsed;

  const count = await prisma.siemOrgAllow.count({ where: { organisationId } });
  if (count >= MAX_ALLOW_ENTRIES) return { ok: false, error: `An organisation can have at most ${MAX_ALLOW_ENTRIES} entries.` };

  try {
    await prisma.siemOrgAllow.create({ data: { organisationId, value: parsed.value, reason: parsed.reason } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { ok: false, error: "That entry is already on the list." };
    }
    throw err;
  }

  const matches = compileAllow([parsed.value]);
  const seen = await prisma.siemIndicator.findMany({ where: { organisationId }, distinct: ["ip"], select: { ip: true } });
  const hit = seen.map((s) => s.ip).filter(matches);
  if (hit.length > 0) await prisma.siemIndicator.deleteMany({ where: { organisationId, ip: { in: hit } } });
  return { ok: true };
}

/** False when the entry does not exist in this org (the caller answers 404). */
export async function removeAllow(organisationId: string, id: string): Promise<boolean> {
  const res = await prisma.siemOrgAllow.deleteMany({ where: { id, organisationId } });
  return res.count > 0;
}

/** The org's list as a matcher, used by the indicator ingest. */
export async function orgAllowMatcher(organisationId: string): Promise<(ip: string) => boolean> {
  const rows = await prisma.siemOrgAllow.findMany({ where: { organisationId }, select: { value: true } });
  return compileAllow(rows.map((r) => r.value));
}

// ─── Blocklist and indicators the org can see ────────────────────────────────

export interface CommunityBlock {
  ip: string;
  category: string;
  ruleIds: string[];
  orgs: number;
  allowedByOrg: boolean;
}

export interface BlocklistView {
  subscribed: boolean;
  version: number | null;
  generatedAt: Date | null;
  expiresAt: Date | null;
  minOrgs: number;
  blocks: CommunityBlock[];
  truncated: boolean;
  sammaAllow: Array<{ ip: string; reason: string }>;
  ownIndicators: Array<{
    ip: string;
    ruleId: string;
    category: string;
    count: number;
    lastSeen: Date;
    expiresAt: Date;
    siemName: string;
  }>;
}

/**
 * The latest community blocklist snapshot, as the org's SIEMs receive it
 * (needs an active rules subscription, like the feed), and the indicators the
 * org's own SIEMs have shared. Both expire: the snapshot after its
 * `expires_at`, an indicator 7 days after it was last seen.
 */
export async function getBlocklistView(organisationId: string): Promise<BlocklistView> {
  const [subscribed, allow, own] = await Promise.all([
    hasActiveSubscription(organisationId),
    orgAllowMatcher(organisationId),
    prisma.siemIndicator.findMany({
      where: { organisationId, lastSeen: { gt: new Date(Date.now() - INDICATOR_WINDOW_MS) } },
      orderBy: [{ lastSeen: "desc" }],
      take: LIST_LIMIT,
      select: { ip: true, ruleId: true, category: true, count: true, lastSeen: true, siemInstance: { select: { name: true } } },
    }),
  ]);

  const view: BlocklistView = {
    subscribed,
    version: null,
    generatedAt: null,
    expiresAt: null,
    minOrgs: blocklistMinOrgs(),
    blocks: [],
    truncated: false,
    sammaAllow: [],
    ownIndicators: own.map((o) => ({
      ip: o.ip,
      ruleId: o.ruleId,
      category: o.category,
      count: o.count,
      lastSeen: o.lastSeen,
      expiresAt: new Date(o.lastSeen.getTime() + INDICATOR_WINDOW_MS),
      siemName: o.siemInstance.name,
    })),
  };
  if (!subscribed) return view;

  const snap = await prisma.siemBlocklistSnapshot.findFirst({ orderBy: { version: "desc" }, select: { version: true, body: true } });
  if (!snap) return view;
  try {
    const body = JSON.parse(snap.body) as {
      generated_at: string;
      expires_at: string;
      min_orgs: number;
      block: Array<{ ip: string; category: string; rule_ids: string[]; orgs: number }>;
      allow: Array<{ ip: string; reason: string }>;
    };
    view.version = snap.version;
    view.generatedAt = new Date(body.generated_at);
    view.expiresAt = new Date(body.expires_at);
    view.minOrgs = body.min_orgs;
    view.truncated = body.block.length > LIST_LIMIT;
    view.blocks = body.block.slice(0, LIST_LIMIT).map((b) => ({
      ip: b.ip,
      category: b.category,
      ruleIds: b.rule_ids,
      orgs: b.orgs,
      allowedByOrg: allow(b.ip),
    }));
    view.sammaAllow = body.allow;
  } catch {
    // A snapshot we cannot read is shown as absent rather than half-rendered.
  }
  return view;
}

// ─── Indicator map ───────────────────────────────────────────────────────────

export interface MapCell {
  /** First octet of the IPv4 address: the cell's position on the 16 x 16 grid. */
  octet: number;
  alerts: number;
  addresses: number;
  /** Community layer only: how many organisations reported into this /8. */
  orgs?: number;
}

export interface IndicatorMap {
  own: MapCell[];
  community: MapCell[];
  ownIpv6: number;
  categories: Array<{ category: string; alerts: number }>;
  minOrgs: number;
}

/**
 * Indicator counts by IPv4 /8 (the first octet). There is no geolocation in
 * the stored data and none is added: the only things known about an attacker
 * are its address, rule and category. "own" is this org's indicators from the
 * last 7 days. "community" is every org's, aggregated, and a /8 is shown only
 * when at least the blocklist minimum of organisations reported into it, so
 * one org's traffic cannot be read from it. No address leaves this function.
 */
export async function getIndicatorMap(organisationId: string): Promise<IndicatorMap> {
  const since = new Date(Date.now() - INDICATOR_WINDOW_MS);
  const minOrgs = blocklistMinOrgs();
  type Row = { octet: number; alerts: bigint; addresses: bigint; orgs: bigint };
  const [own, community, ipv6, categories] = await Promise.all([
    prisma.$queryRaw<Row[]>`
      SELECT split_part("ip", '.', 1)::int AS octet, sum("count") AS alerts,
             count(DISTINCT "ip") AS addresses, 1::bigint AS orgs
      FROM "SiemIndicator"
      WHERE "organisationId" = ${organisationId} AND "lastSeen" > ${since} AND "ip" NOT LIKE '%:%'
      GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<Row[]>`
      SELECT split_part("ip", '.', 1)::int AS octet, sum("count") AS alerts,
             count(DISTINCT "ip") AS addresses, count(DISTINCT "organisationId") AS orgs
      FROM "SiemIndicator"
      WHERE "lastSeen" > ${since} AND "ip" NOT LIKE '%:%'
      GROUP BY 1
      HAVING count(DISTINCT "organisationId") >= ${minOrgs}
      ORDER BY 1`,
    prisma.siemIndicator.findMany({
      where: { organisationId, lastSeen: { gt: since }, ip: { contains: ":" } },
      distinct: ["ip"],
      select: { ip: true },
    }),
    prisma.siemIndicator.groupBy({
      by: ["category"],
      where: { organisationId, lastSeen: { gt: since } },
      _sum: { count: true },
      orderBy: { _sum: { count: "desc" } },
      take: 10,
    }),
  ]);
  const cell = (r: Row, withOrgs: boolean): MapCell => ({
    octet: r.octet,
    alerts: Number(r.alerts),
    addresses: Number(r.addresses),
    ...(withOrgs ? { orgs: Number(r.orgs) } : {}),
  });
  return {
    own: own.map((r) => cell(r, false)),
    community: community.map((r) => cell(r, true)),
    ownIpv6: ipv6.length,
    categories: categories.map((c) => ({ category: c.category, alerts: c._sum.count ?? 0 })),
    minOrgs,
  };
}
