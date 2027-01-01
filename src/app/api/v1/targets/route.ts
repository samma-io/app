import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateApiToken, parseLimit } from "@/lib/api-auth";
import { registerTargetWithOperator, removeTargetFromOperator } from "@/lib/operator";
import { isLocalTarget } from "@/lib/network";
import { checkReachability } from "@/lib/reachability";
import { targetSelect } from "@/lib/api-targets";
import { CHALLENGE_LABEL, verificationValue, verifyDnsTarget } from "@/lib/ownership";
import { startExternalScans } from "@/lib/external-scans";
import { targetsCreated, withMetrics } from "@/lib/metrics/instrument";

async function resolveProfile(orgId: string, profileId: unknown) {
  if (profileId && typeof profileId === "string") {
    return prisma.profile.findFirst({
      where: { id: profileId, organisationId: orgId },
    });
  }
  return prisma.profile.findFirst({
    where: { organisationId: orgId, isDefault: true },
  });
}

/** What to publish to get an unverified target scanned. */
async function ownershipHint(organisationId: string, target: { value: string; type: "ip" | "dns" }) {
  if (target.type === "ip") return { approval: "An IP target is approved by Samma." };
  return {
    record: `${CHALLENGE_LABEL}.${target.value}`,
    type: "TXT",
    value: await verificationValue(organisationId),
  };
}

/**
 * GET /api/v1/targets?profileId=&q=&type=ip|dns&limit=&cursor=
 * Lists the organisation's targets, newest first. Cursor-paginated: pass the
 * returned nextCursor to get the next page.
 */
async function handleGet(req: NextRequest) {
  const auth = await authenticateApiToken(req);
  if (!auth.ok) return auth.response;

  const sp = req.nextUrl.searchParams;
  const type = sp.get("type");
  if (type && type !== "ip" && type !== "dns") {
    return NextResponse.json({ error: "Field 'type' must be 'ip' or 'dns'" }, { status: 400 });
  }
  const profileId = sp.get("profileId") || undefined;
  const q = sp.get("q")?.trim() || undefined;
  const cursor = sp.get("cursor") || undefined;
  const limit = parseLimit(sp.get("limit"), 50, 100);

  if (profileId) {
    const profile = await prisma.profile.findFirst({
      where: { id: profileId, organisationId: auth.organisationId },
      select: { id: true },
    });
    if (!profile) return NextResponse.json({ error: "Profile not found" }, { status: 404 });
  }

  const where = {
    profile: { organisationId: auth.organisationId },
    ...(profileId ? { profileId } : {}),
    ...(type ? { type: type as "ip" | "dns" } : {}),
    ...(q
      ? {
          OR: [
            { value: { contains: q, mode: "insensitive" as const } },
            { label: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  // A cursor from another org simply matches nothing in `where`.
  const cursorRow = cursor
    ? await prisma.target.findFirst({ where: { ...where, id: cursor }, select: { id: true } })
    : null;
  if (cursor && !cursorRow) {
    return NextResponse.json({ error: "Invalid cursor" }, { status: 400 });
  }

  const rows = await prisma.target.findMany({
    where,
    select: targetSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursorRow ? { cursor: { id: cursorRow.id }, skip: 1 } : {}),
  });

  const hasMore = rows.length > limit;
  const targets = hasMore ? rows.slice(0, limit) : rows;
  return NextResponse.json({
    targets,
    nextCursor: hasMore ? targets[targets.length - 1].id : undefined,
  });
}

async function handlePost(req: NextRequest) {
  // 1. Authenticate (read-only tokens are rejected for writes)
  const auth = await authenticateApiToken(req, { write: true });
  if (!auth.ok) return auth.response;
  const apiToken = auth.token;

  // 4. Parse and validate body
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { value, type, label, profileId } = body as Record<string, unknown>;

  if (!value || typeof value !== "string") {
    return NextResponse.json(
      { error: "Missing required field: value" },
      { status: 400 }
    );
  }
  if (!type || (type !== "ip" && type !== "dns")) {
    return NextResponse.json(
      { error: "Field 'type' must be 'ip' or 'dns'" },
      { status: 400 }
    );
  }

  // 5. Resolve profile — explicit id or fall back to org default
  const profile = await resolveProfile(apiToken.organisationId, profileId);

  if (!profile) {
    return NextResponse.json(
      {
        error: profileId
          ? "Profile not found"
          : "No default profile found. Please provide a profileId.",
      },
      { status: profileId ? 404 : 400 }
    );
  }

  // 6. Create the target
  const local = await isLocalTarget(value, type as "ip" | "dns");
  // Can samma.io reach it from outside? A LOCAL target cannot. 443/80 (src/lib/reachability.ts).
  const reachabilityStatus = local ? "DOWN" : await checkReachability(value, type as "ip" | "dns");

  const target = await prisma.target.create({
    data: {
      profileId: profile.id,
      value,
      type,
      label: label && typeof label === "string" ? label : null,
      scannerStatus: local ? "LOCAL" : "READY_TO_DEPLOY",
      reachabilityStatus,
      clusterId: await auth.clusterId,
    },
  });
  targetsCreated.inc({ source: "api" });

  if (local) {
    return NextResponse.json({ ...target, scannerStatus: "LOCAL" }, { status: 201 });
  }

  // Nothing is scanned before ownership is proven (src/lib/ownership.ts).
  const verifiedAt = await verifyDnsTarget(apiToken.organisationId, target);
  if (!verifiedAt) {
    return NextResponse.json(
      { ...target, ownership: await ownershipHint(apiToken.organisationId, target) },
      { status: 201 }
    );
  }

  const deployed = await registerTargetWithOperator(target.value, target.id, profile.type, profile.id)
    .catch((err) => { console.error("[operator] registration failed:", err); return false; });

  if (deployed) {
    await prisma.target.update({ where: { id: target.id }, data: { scannerStatus: "DEPLOYED" } });
  }

  await startExternalScans(target.id, "new-target")
    .catch((err) => console.error("[external-scans] start failed:", err instanceof Error ? err.message : err));

  return NextResponse.json(
    { ...target, verifiedAt, scannerStatus: deployed ? "DEPLOYED" : "READY_TO_DEPLOY" },
    { status: 201 }
  );
}

async function handlePut(req: NextRequest) {
  // 1. Authenticate (read-only tokens are rejected for writes)
  const auth = await authenticateApiToken(req, { write: true });
  if (!auth.ok) return auth.response;
  const apiToken = auth.token;

  // 4. Parse and validate body
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { value, type, label, profileId } = body as Record<string, unknown>;

  if (!value || typeof value !== "string") {
    return NextResponse.json(
      { error: "Missing required field: value" },
      { status: 400 }
    );
  }
  if (!type || (type !== "ip" && type !== "dns")) {
    return NextResponse.json(
      { error: "Field 'type' must be 'ip' or 'dns'" },
      { status: 400 }
    );
  }

  // 5. Resolve profile — explicit id or fall back to org default
  const profile = await resolveProfile(apiToken.organisationId, profileId);

  if (!profile) {
    return NextResponse.json(
      {
        error: profileId
          ? "Profile not found"
          : "No default profile found. Please provide a profileId.",
      },
      { status: profileId ? 404 : 400 }
    );
  }

  // 6. Check for existing target (upsert logic)
  const existing = await prisma.target.findFirst({
    where: { profileId: profile.id, value },
  });

  if (existing) {
    // A repeated PUT looks for the ownership record again.
    if (!existing.verifiedAt && existing.scannerStatus !== "LOCAL") {
      existing.verifiedAt = await verifyDnsTarget(apiToken.organisationId, existing);
      if (existing.verifiedAt) {
        const deployed = await registerTargetWithOperator(existing.value, existing.id, profile.type, profile.id)
          .catch((err) => { console.error("[operator] registration failed:", err); return false; });
        if (deployed) {
          await prisma.target.update({ where: { id: existing.id }, data: { scannerStatus: "DEPLOYED" } });
          existing.scannerStatus = "DEPLOYED";
        }
        await startExternalScans(existing.id, "new-target")
          .catch((err) => console.error("[external-scans] start failed:", err instanceof Error ? err.message : err));
      }
    }
    // The first cluster to add a target keeps it; an unlabelled one is claimed.
    const clusterId = await auth.clusterId;
    if (clusterId && !existing.clusterId) {
      const claimed = await prisma.target.update({ where: { id: existing.id }, data: { clusterId } });
      return NextResponse.json(claimed, { status: 202 });
    }
    return NextResponse.json(existing, { status: 202 });
  }

  // 7. Create new target
  const local = await isLocalTarget(value, type as "ip" | "dns");
  // Can samma.io reach it from outside? A LOCAL target cannot. 443/80 (src/lib/reachability.ts).
  const reachabilityStatus = local ? "DOWN" : await checkReachability(value, type as "ip" | "dns");

  const target = await prisma.target.create({
    data: {
      profileId: profile.id,
      value,
      type,
      label: label && typeof label === "string" ? label : null,
      scannerStatus: local ? "LOCAL" : "READY_TO_DEPLOY",
      reachabilityStatus,
      clusterId: await auth.clusterId,
    },
  });
  targetsCreated.inc({ source: "api" });

  if (local) {
    return NextResponse.json({ ...target, scannerStatus: "LOCAL" }, { status: 200 });
  }

  const verifiedAt = await verifyDnsTarget(apiToken.organisationId, target);
  if (!verifiedAt) {
    return NextResponse.json(
      { ...target, ownership: await ownershipHint(apiToken.organisationId, target) },
      { status: 200 }
    );
  }

  const deployed = await registerTargetWithOperator(target.value, target.id, profile.type, profile.id)
    .catch((err) => { console.error("[operator] registration failed:", err); return false; });

  if (deployed) {
    await prisma.target.update({ where: { id: target.id }, data: { scannerStatus: "DEPLOYED" } });
  }

  await startExternalScans(target.id, "new-target")
    .catch((err) => console.error("[external-scans] start failed:", err instanceof Error ? err.message : err));

  return NextResponse.json(
    { ...target, verifiedAt, scannerStatus: deployed ? "DEPLOYED" : "READY_TO_DEPLOY" },
    { status: 200 }
  );
}

async function handleDelete(req: NextRequest) {
  // 1. Authenticate (read-only tokens are rejected for writes)
  const auth = await authenticateApiToken(req, { write: true });
  if (!auth.ok) return auth.response;
  const apiToken = auth.token;

  // 4. Parse body
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { value, id } = body as Record<string, unknown>;

  if (value !== undefined && value !== null && typeof value !== "string") {
    return NextResponse.json(
      { error: "Field 'value' must be a string" },
      { status: 400 }
    );
  }
  if (id !== undefined && id !== null && typeof id !== "string") {
    return NextResponse.json(
      { error: "Field 'id' must be a string" },
      { status: 400 }
    );
  }

  if (!value && !id) {
    return NextResponse.json(
      { error: "Provide 'value' (target string) or 'id' (target ID)" },
      { status: 400 }
    );
  }

  // 5. Find target scoped to this org
  const target = await prisma.target.findFirst({
    where: {
      profile: { organisationId: apiToken.organisationId },
      ...(id && typeof id === "string" ? { id } : {}),
      ...(value && typeof value === "string" ? { value } : {}),
    },
  });

  if (!target) {
    return NextResponse.json({ error: "Target not found" }, { status: 404 });
  }

  // 6. Remove from operator (fire-and-forget)
  if (!target.scannerBoxId) {
    removeTargetFromOperator(target.value).catch(
      (err) => console.error("[operator] remove on API delete failed:", err)
    );
  }

  // 7. Delete from DB
  await prisma.target.delete({ where: { id: target.id } });

  return NextResponse.json({ deleted: target.id }, { status: 200 });
}

export const GET = withMetrics("/api/v1/targets", handleGet);
export const POST = withMetrics("/api/v1/targets", handlePost);
export const PUT = withMetrics("/api/v1/targets", handlePut);
export const DELETE = withMetrics("/api/v1/targets", handleDelete);
