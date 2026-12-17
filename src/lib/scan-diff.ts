// Comparing the facts of two basic-scanner runs. No imports, so it can be
// tested on its own (node --test).

export const SCANNER = "basic-scanner";
export const FACT_PREFIX = "SAMMA-BASIC-FACT-";

/** key -> sorted values. Empty: the thing is gone. Missing: the run could not tell. */
export type Facts = Record<string, string[]>;

export type Importance = "high" | "low";

export type KeyChange = { key: string; added: string[]; removed: string[] };

export function parseFacts(value: unknown): Facts {
  const out: Facts = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, list] of Object.entries(value)) {
    if (Array.isArray(list)) out[key] = list.filter((v): v is string => typeof v === "string");
  }
  return out;
}

/** Differences in the keys both sides know about. */
export function diffFacts(baseline: Facts, current: Facts): KeyChange[] {
  const changes: KeyChange[] = [];
  for (const key of Object.keys(current).sort()) {
    const before = baseline[key];
    if (!before) continue;
    const added = current[key].filter((v) => !before.includes(v));
    const removed = before.filter((v) => !current[key].includes(v));
    if (added.length || removed.length) changes.push({ key, added, removed });
  }
  return changes;
}

const SECURITY_HEADERS = [
  "strict-transport-security",
  "content-security-policy",
  "x-frame-options",
  "x-content-type-options",
  "referrer-policy",
  "permissions-policy",
];

export function importance(checkId: string, change: KeyChange): Importance {
  const area = checkId.slice(FACT_PREFIX.length).toLowerCase();
  const added = change.added.length > 0;
  switch (area) {
    case "ip":
    case "dns":
    case "redirects":
      return "high";
    case "ports":
      return added ? "high" : "low";
    case "ssh":
      return change.key === "host_keys" ? "high" : "low";
    case "tls":
      if (change.key === "cert_issuer" || change.key === "cert_names" || change.key === "cert_trust") return "high";
      // A protocol or cipher that appears widens what the server accepts.
      return (change.key === "protocols" || change.key === "ciphers") && added ? "high" : "low";
    case "headers":
      return SECURITY_HEADERS.includes(change.key) && !added ? "high" : "low";
    case "web":
      return change.key === "script_origins" && added ? "high" : "low";
    default:
      return "low";
  }
}
