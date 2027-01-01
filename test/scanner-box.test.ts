// Scanner boxes against a real database: who sees which target, and what a box
// may post. Needs an empty Postgres with the migrations applied:
//   DATABASE_URL=… SCANNER_INGEST_DATABASE_URL=… node --import ./test/alias.mjs --test test/scanner-box.test.ts
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateToken, hashToken } from "@/lib/token";
import { addBoxTarget, boxTargetValue, createBox, needsOwnership, removeBox, rotateBoxKey } from "@/lib/scanner-boxes";
import { queueRescan } from "@/lib/scan-jobs";
import { POST as claimRoute } from "@/app/api/v1/scanner/jobs/claim/route";
import { POST as resultsRoute } from "@/app/api/v1/scanner/jobs/[id]/results/route";
import { POST as reportRoute } from "@/app/api/v1/scanner/jobs/[id]/report/route";
import { POST as completeRoute } from "@/app/api/v1/scanner/jobs/[id]/complete/route";
import { POST as statusRoute } from "@/app/api/v1/scanner/status/route";
import { startExternalScans } from "@/lib/external-scans";

type Handler = (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;

const call = async (handler: unknown, key: string, body: unknown, id = "") => {
  const req = new NextRequest("http://test/", {
    method: "POST",
    headers: { authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });
  const res = await (handler as Handler)(req, { params: Promise.resolve({ id }) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const claim = async (key: string) => (await call(claimRoute, key, { capacity: 5 })).body.jobs;

async function org(name: string) {
  const o = await prisma.organisation.create({ data: { name } });
  const p = await prisma.profile.create({ data: { name: "p", organisationId: o.id } });
  return { id: o.id, profile: p.id };
}
async function clusterKey(organisationId: string | null) {
  const raw = `samma_scan_${generateToken().raw}`;
  await prisma.scannerKey.create({
    data: { organisationId, name: "c", keyHash: hashToken(raw), keyLast4: raw.slice(-4) },
  });
  return raw;
}

let a: Awaited<ReturnType<typeof org>>;
let b: typeof a;
let boxA: { id: string; key: string };
let boxA2: typeof boxA;
let boxB: typeof boxA;
let shared: string;

before(async () => {
  await prisma.$executeRawUnsafe(
    "CREATE TABLE IF NOT EXISTS scan_results (time timestamptz DEFAULT now(), host text, port text, status text, type text, scanner text, samma_id text, tags text, raw jsonb)"
  );
  a = await org("A");
  b = await org("B");
  boxA = await createBox(a.id, "a1");
  boxA2 = await createBox(a.id, "a2");
  boxB = await createBox(b.id, "b1");
  shared = await clusterKey(null);
});
after(() => prisma.$disconnect());

test("only its own box gets a target, whatever the operator setting", async () => {
  const t = await addBoxTarget(a.id, boxA.id, a.profile, "192.168.1.4");
  assert.equal(t.scannerStatus, "LOCAL");
  const clusterA = await clusterKey(a.id);
  // Even when proven and not LOCAL, a box target stays with its box.
  await prisma.target.update({ where: { id: t.id }, data: { verifiedAt: new Date(), scannerStatus: "READY_TO_DEPLOY" } });
  for (const key of [shared, clusterA, boxA2.key, boxB.key]) assert.deepEqual(await claim(key), []);
  await prisma.target.update({ where: { id: t.id }, data: { verifiedAt: null, scannerStatus: "LOCAL" } });
  for (const key of [shared, clusterA, boxA2.key, boxB.key]) assert.deepEqual(await claim(key), []);

  process.env.OPERATOR_API_URL = "http://operator";
  const jobs = await claim(boxA.key);
  delete process.env.OPERATOR_API_URL;
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].target, "192.168.1.4");
  assert.equal(jobs[0].verified, false);

  const job = jobs[0].id;
  const finding = (over = {}) => ({
    schema: "samma.io/scan/v2", kind: "finding", scanner: "port-scanner", runId: "r1",
    severity: "HIGH", title: "open", target: "192.168.1.4", ...over,
  });
  // Nobody else can post to it; the box itself cannot name another target.
  for (const key of [shared, clusterA, boxA2.key, boxB.key]) {
    for (const [route, body] of [
      [resultsRoute, { messages: [finding()] }],
      [reportRoute, { report: "x" }],
      [completeRoute, { status: "done" }],
    ] as const) {
      assert.equal((await call(route, key, body, job)).status, 404);
    }
  }
  const res = await call(resultsRoute, boxA.key, { messages: [finding(), finding({ target: "192.168.1.5" })] }, job);
  assert.equal(res.body.accepted, 1);
  assert.deepEqual(res.body.rejected, [{ index: 1, reason: "another target" }]);

  assert.equal((await call(reportRoute, boxA.key, { report: " " }, job)).status, 400);
  assert.equal((await call(reportRoute, boxA.key, { report: "x".repeat(200_001) }, job)).status, 413);
  assert.equal((await call(reportRoute, boxA.key, { report: "first" }, job)).status, 200);
  assert.equal((await call(reportRoute, boxA.key, { report: "# Re\u0000port" }, job)).status, 200);
  assert.equal((await prisma.scanReport.findUnique({ where: { jobId: job } }))?.body, "# Report");

  // A failed box scan is not repeated by itself; asking again does.
  await call(completeRoute, boxA.key, { status: "failed", error: "AI key rejected" }, job);
  assert.equal((await prisma.scanJob.findUnique({ where: { id: job } }))?.status, "FAILED");
  assert.deepEqual(await claim(boxA.key), []);
  await queueRescan(t.id);
  assert.equal((await claim(boxA.key)).length, 1);
});

test("external vendors never get a box target", async () => {
  const t = await addBoxTarget(a.id, boxA2.id, a.profile, "10.0.0.5");
  await prisma.target.update({ where: { id: t.id }, data: { verifiedAt: new Date() } });
  assert.equal(await startExternalScans(t.id, "new-target"), 0);
});

test("a public address needs proof, a name is handed out as unproven", async () => {
  const ip = await addBoxTarget(b.id, boxB.id, b.profile, "8.8.8.8");
  const name = await addBoxTarget(b.id, boxB.id, b.profile, "nas.office.invalid");
  assert.ok(needsOwnership(ip) && !needsOwnership(name));
  const jobs = await claim(boxB.key);
  assert.deepEqual(jobs.map((j: { target: string; verified: boolean }) => [j.target, j.verified]), [["nas.office.invalid", false]]);
  assert.equal((await prisma.scanJob.findFirst({ where: { targetId: ip.id } }))?.status, "FAILED");
  await prisma.target.update({ where: { id: ip.id }, data: { verifiedAt: new Date() } });
  await queueRescan(ip.id);
  const next = await claim(boxB.key);
  assert.deepEqual(next.map((j: { target: string; verified: boolean }) => [j.target, j.verified]), [["8.8.8.8", true]]);
});

test("another organisation cannot use or manage a box", async () => {
  await assert.rejects(addBoxTarget(b.id, boxA.id, b.profile, "10.0.0.1"), /not found/);
  await assert.rejects(addBoxTarget(a.id, boxA.id, b.profile, "10.0.0.1"), /Profile not found/);
  await assert.rejects(rotateBoxKey(b.id, boxA.id), /not found/);
  await assert.rejects(removeBox(b.id, boxA.id), /not found/);
  await assert.rejects(addBoxTarget(a.id, boxA.id, a.profile, "192.168.1.4"), /already/);
  await assert.rejects(prisma.scannerKey.create({ data: { name: "x", kind: "BOX", keyHash: "h", keyLast4: "h" } }));
});

test("status: box keys only, validated, rate limited", async () => {
  const status = {
    version: "0.1.0",
    allowedNetworks: ["192.168.1.0/24"],
    ai: { provider: "anthropic", model: "claude-sonnet-5-5", ok: true },
    components: [],
  };
  assert.equal((await call(statusRoute, shared, status)).status, 403);
  assert.equal((await call(statusRoute, boxA.key, { ...status, version: "<script>" })).status, 400);
  assert.equal((await call(statusRoute, boxA.key, status)).status, 204);
  assert.equal((await call(statusRoute, boxA.key, status)).status, 429);
});

test("rotating and removing a box", async () => {
  const key = await rotateBoxKey(a.id, boxA.id);
  assert.equal((await call(claimRoute, boxA.key, {})).status, 401);
  assert.equal((await call(claimRoute, key, {})).status, 200);
  await removeBox(a.id, boxA.id);
  assert.equal((await call(claimRoute, key, {})).status, 401);
  const left = await prisma.target.findFirstOrThrow({ where: { value: "192.168.1.4" } });
  assert.equal(left.scannerBoxId, null);
  // No longer a box target, and still not scannable from outside.
  await prisma.target.update({ where: { id: left.id }, data: { verifiedAt: new Date() } });
  assert.deepEqual(await claim(shared), []);
});

test("values a box never scans", () => {
  for (const v of ["127.0.0.1", "169.254.169.254", "0.0.0.0", "224.0.0.1", "::1", "fe80::1", "localhost", "1.2.3", "a b", "http://x", "-x", "10.0.0.0/24", "::ffff:127.0.0.1", ""]) {
    assert.equal(boxTargetValue(v), null, v);
  }
  assert.deepEqual(boxTargetValue(" NAS.Local. "), { value: "nas.local", type: "dns" });
  assert.deepEqual(boxTargetValue("10.1.2.3"), { value: "10.1.2.3", type: "ip" });
});
