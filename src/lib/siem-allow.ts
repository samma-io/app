import { isIP } from "net";
import { publicIp } from "./network";

// The org's allow/exclude list for the SIEM response: addresses and ranges the
// org never contributes as attackers. Pure validation and matching, no I/O.

/** Entries one organisation may keep. */
export const MAX_ALLOW_ENTRIES = 200;
export const MAX_REASON_LENGTH = 200;
/** Widest range accepted: a /16 of IPv4 (65 536 addresses), a /48 of IPv6. */
export const MIN_V4_PREFIX = 16;
export const MIN_V6_PREFIX = 48;

export type AllowParse = { ok: true; value: string; reason: string } | { ok: false; error: string };

function v4ToBig(ip: string): bigint {
  return ip.split(".").reduce((a, o) => (a << BigInt(8)) | BigInt(Number(o)), BigInt(0));
}

function v6ToBig(ip: string): bigint | null {
  const addr = ip.toLowerCase();
  if (addr.includes("%")) return null;
  // Embedded IPv4 tail (::ffff:1.2.3.4) is not an accepted list entry.
  if (addr.includes(".")) return null;
  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  if (groups.length !== 8) return null;
  let out = BigInt(0);
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    out = (out << BigInt(16)) | BigInt(parseInt(g, 16));
  }
  return out;
}

function bigToV6(n: bigint): string {
  const groups: string[] = [];
  for (let i = 7; i >= 0; i--) groups.push(((n >> BigInt(i * 16)) & BigInt(0xffff)).toString(16));
  return groups.join(":").replace(/(^|:)0(:0)+(:|$)/, "::").replace(/:{3,}/, "::");
}

function bigToV4(n: bigint): string {
  return [BigInt(24), BigInt(16), BigInt(8), BigInt(0)].map((s) => Number((n >> s) & BigInt(0xff))).join(".");
}

/**
 * Validate one entry: a public IPv4/IPv6 address or a CIDR range. Private,
 * loopback, link-local, CGNAT, multicast and reserved addresses are rejected
 * (they are never reported as attackers, so listing them means nothing), as
 * are ranges wider than /16 (IPv4) or /48 (IPv6). The value is normalised: a
 * CIDR is stored as its network address.
 */
export function parseAllowEntry(rawValue: unknown, rawReason: unknown = ""): AllowParse {
  if (typeof rawValue !== "string") return { ok: false, error: "Enter an IP address or a CIDR range." };
  const input = rawValue.trim();
  if (!input || input.length > 50) return { ok: false, error: "Enter an IP address or a CIDR range." };
  const reason = typeof rawReason === "string" ? rawReason.trim() : "";
  if (reason.length > MAX_REASON_LENGTH) return { ok: false, error: `The reason can be at most ${MAX_REASON_LENGTH} characters.` };
  if (/[\u0000-\u001f\u007f]/.test(reason)) return { ok: false, error: "The reason contains invalid characters." };

  const [addr, bits, extra] = input.split("/");
  if (extra !== undefined) return { ok: false, error: "That is not a valid IP address or CIDR range." };
  const family = isIP(addr);
  if (!family) return { ok: false, error: "That is not a valid IP address or CIDR range." };
  const pub = publicIp(addr);
  if (!pub) return { ok: false, error: "Private, reserved and multicast addresses cannot be listed." };

  if (bits === undefined) {
    // One canonical spelling per IPv6 address, so duplicates are caught.
    const n = family === 6 ? v6ToBig(pub) : null;
    return { ok: true, value: n === null ? pub : bigToV6(n), reason };
  }

  if (!/^\d{1,3}$/.test(bits)) return { ok: false, error: "That is not a valid CIDR prefix." };
  const prefix = Number(bits);
  const total = family === 4 ? 32 : 128;
  if (prefix > total) return { ok: false, error: "That is not a valid CIDR prefix." };
  const min = family === 4 ? MIN_V4_PREFIX : MIN_V6_PREFIX;
  if (prefix < min) return { ok: false, error: `Ranges wider than /${min} are not accepted.` };

  const num = family === 4 ? v4ToBig(addr) : v6ToBig(pub);
  if (num === null) return { ok: false, error: "That is not a valid IP address or CIDR range." };
  const hostBits = BigInt(total - prefix);
  const network = (num >> hostBits) << hostBits;
  const broadcast = network | ((BigInt(1) << hostBits) - BigInt(1));
  const first = family === 4 ? bigToV4(network) : bigToV6(network);
  const last = family === 4 ? bigToV4(broadcast) : bigToV6(broadcast);
  // The whole range must be public, not only the address that was typed.
  if (!publicIp(first) || !publicIp(last)) return { ok: false, error: "The range overlaps private or reserved addresses." };
  return { ok: true, value: `${first}/${prefix}`, reason };
}

interface Range {
  family: 4 | 6;
  net: bigint;
  hostBits: bigint;
}

function toRange(value: string): Range | null {
  const [addr, bits] = value.split("/");
  const family = isIP(addr);
  if (family !== 4 && family !== 6) return null;
  const num = family === 4 ? v4ToBig(addr) : v6ToBig(addr);
  if (num === null) return null;
  const total = family === 4 ? 32 : 128;
  const prefix = bits === undefined ? total : Number(bits);
  return { family, net: num, hostBits: BigInt(total - prefix) };
}

/** Compile stored entries once, then test many addresses. */
export function compileAllow(values: string[]): (ip: string) => boolean {
  const ranges = values.flatMap((v) => {
    const r = toRange(v);
    return r ? [r] : [];
  });
  return (ip: string) => {
    const family = isIP(ip);
    if (family !== 4 && family !== 6) return false;
    const num = family === 4 ? v4ToBig(ip) : v6ToBig(ip.toLowerCase());
    if (num === null) return false;
    return ranges.some((r) => r.family === family && num >> r.hostBits === r.net >> r.hostBits);
  };
}
