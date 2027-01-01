import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBoxStatus } from "./box-report.ts";

const good = {
  version: "0.1.0",
  allowedNetworks: ["192.168.1.0/24", "fd00::/8"],
  ai: { provider: "anthropic", model: "claude-sonnet-5-5", ok: true },
  components: [{ name: "core", ready: true }],
};

test("unknown fields are dropped", () => {
  const r = parseBoxStatus({ ...good, secret: "x", ai: { ...good.ai, key: "x" } });
  assert.ok(r.ok);
  assert.ok(!JSON.stringify(r).includes('"x"'));
});

test("bad fields are named", () => {
  const error = (body: unknown) => {
    const r = parseBoxStatus(body);
    return r.ok ? null : r.error;
  };
  assert.equal(error(null), "not an object");
  assert.equal(error({ ...good, version: "<b>" }), "version");
  assert.equal(error({ ...good, allowedNetworks: ["everything"] }), "allowedNetworks");
  assert.equal(error({ ...good, ai: { ...good.ai, ok: "yes" } }), "ai.ok");
  assert.equal(error({ ...good, components: [{ name: "core" }] }), "components");
});
