// The status a scanner box posts to /api/v1/scanner/status, and its validator.
// What is stored is built from known fields, nothing else the sender included.
// No imports, so client components and node --test can use it.

export const MAX_STATUS_BYTES = 16 * 1024;
const MAX_NETWORKS = 64;
const MAX_COMPONENTS = 16;

export interface BoxStatus {
  version: string;
  allowedNetworks: string[]; // CIDRs set on the box; samma.io cannot change them
  ai: { provider: string; model: string; ok: boolean; error: string | null };
  components: { name: string; ready: boolean }[];
}

export type ParsedStatus = { ok: true; status: BoxStatus } | { ok: false; error: string };

const VERSION_RE = /^[A-Za-z0-9._+-]{1,64}$/;
const NAME_RE = /^[a-z0-9]([a-z0-9.-]{0,61}[a-z0-9])?$/;
const CIDR_RE = /^[0-9a-fA-F.:]{2,45}\/\d{1,3}$/;
const MODEL_RE = /^[A-Za-z0-9._:/@-]{1,128}$/;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function parseBoxStatus(body: unknown): ParsedStatus {
  const bad = (error: string): ParsedStatus => ({ ok: false, error });
  if (!isObject(body)) return bad("not an object");
  const { version, allowedNetworks, ai, components } = body;
  if (typeof version !== "string" || !VERSION_RE.test(version)) return bad("version");
  if (
    !Array.isArray(allowedNetworks) ||
    allowedNetworks.length > MAX_NETWORKS ||
    !allowedNetworks.every((n) => typeof n === "string" && CIDR_RE.test(n))
  ) {
    return bad("allowedNetworks");
  }
  if (!isObject(ai) || typeof ai.provider !== "string" || !NAME_RE.test(ai.provider)) return bad("ai.provider");
  if (typeof ai.model !== "string" || !MODEL_RE.test(ai.model)) return bad("ai.model");
  if (typeof ai.ok !== "boolean") return bad("ai.ok");
  if (!Array.isArray(components) || components.length > MAX_COMPONENTS) return bad("components");
  const parsed: BoxStatus["components"] = [];
  for (const c of components) {
    if (!isObject(c) || typeof c.name !== "string" || !NAME_RE.test(c.name) || typeof c.ready !== "boolean") {
      return bad("components");
    }
    parsed.push({ name: c.name, ready: c.ready });
  }
  return {
    ok: true,
    status: {
      version,
      allowedNetworks: allowedNetworks as string[],
      ai: {
        provider: ai.provider,
        model: ai.model,
        ok: ai.ok,
        error: typeof ai.error === "string" ? ai.error.slice(0, 300) : null,
      },
      components: parsed,
    },
  };
}

/** The newest released box (chart samma-scanner-box). Change it with each box-vX.Y.Z release of highground. */
export const LATEST_BOX_VERSION = "0.1.0";

/** True when the box runs an older release than the newest one. */
export function updateAvailable(version: string | null, latest = LATEST_BOX_VERSION): boolean {
  const parse = (v: string) => (/^\d+\.\d+\.\d+$/.test(v) ? v.split(".").map(Number) : null);
  const have = version ? parse(version) : null;
  const want = parse(latest);
  if (!have || !want) return false;
  const i = want.findIndex((n, k) => n !== have[k]);
  return i !== -1 && want[i] > have[i];
}

export type BoxState = "waiting" | "running" | "attention" | "silent";

// A box reports every five minutes; two missed reports are not yet a problem.
const SILENT_MS = 16 * 60 * 1000;

export function boxState(box: { reportedAt: Date | null; report: unknown }, now = Date.now()): BoxState {
  if (!box.reportedAt) return "waiting";
  if (now - box.reportedAt.getTime() > SILENT_MS) return "silent";
  const parsed = parseBoxStatus(box.report);
  return parsed.ok && parsed.status.ai.ok && parsed.status.components.every((c) => c.ready) ? "running" : "attention";
}
