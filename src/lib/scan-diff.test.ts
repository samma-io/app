import { test } from "node:test";
import assert from "node:assert/strict";
import { diffFacts, importance, parseFacts, FACT_PREFIX } from "./scan-diff.ts";

test("a missing key is unknown, an empty list is gone", () => {
  const base = { open: ["00022", "00443"], server: ["nginx"] };
  assert.deepEqual(diffFacts(base, {}), []);
  assert.deepEqual(diffFacts(base, { open: [] }), [{ key: "open", added: [], removed: ["00022", "00443"] }]);
});

test("new keys and unchanged values are not changes", () => {
  assert.deepEqual(diffFacts({ a: ["1"] }, { a: ["1"], b: ["2"] }), []);
});

test("importance", () => {
  const change = (key: string, added: string[], removed: string[]) => ({ key, added, removed });
  assert.equal(importance(FACT_PREFIX + "PORTS", change("open", ["03306"], [])), "high");
  assert.equal(importance(FACT_PREFIX + "PORTS", change("open", [], ["03306"])), "low");
  assert.equal(importance(FACT_PREFIX + "TLS", change("cert_sha256", ["b"], ["a"])), "low");
  assert.equal(importance(FACT_PREFIX + "HEADERS", change("strict-transport-security", [], ["max-age=1"])), "high");
  assert.equal(importance(FACT_PREFIX + "WEB", change("script_origins", ["https://x.test"], [])), "high");
});

test("parseFacts keeps only string lists", () => {
  assert.deepEqual(parseFacts({ a: ["x", 1], b: "y" }), { a: ["x"] });
  assert.deepEqual(parseFacts(null), {});
});
