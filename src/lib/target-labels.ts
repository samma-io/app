import type { ReachabilityStatus, ScannerStatus } from "@prisma/client";

/** Dashboard wording for a target's scanner status. */
export function scannerLabel(status: ScannerStatus): string {
  if (status === "DEPLOYED") return "Deployed";
  if (status === "LOCAL") return "Not scanned";
  return "Ready to deploy";
}

/** Dashboard wording for a target's reachability from samma.io. */
export function reachabilityLabel(status: ReachabilityStatus): string {
  if (status === "UP") return "Reachable";
  if (status === "DOWN") return "Unreachable";
  return "Unknown";
}

/** Why a target was not scanned, in words the dashboard may show. */
export const JOB_ERRORS = {
  privateAddress: "Resolves to a private address",
  unresolved: "The name does not resolve",
  lookupFailed: "The DNS lookup failed",
  noRecord: "Ownership record not found",
  notApproved: "This public address is not approved yet",
  // Sent by a scanner box (highground: netpolicy.py, box_results.py, connector.py).
  // Change both together: a text that is not listed here is not shown.
  boxOutside: "The address is outside the networks allowed on the box",
  boxUnproven: "The name or address is public and its ownership is not proven",
  boxUnresolved: "The box cannot resolve the name",
  boxAiKey: "The AI provider rejected the key of the box",
  boxAiLimit: "The AI provider refused the request: a limit or the credit is used up",
  boxScanFailed: "The scan failed on the box",
  boxTimedOut: "The scan did not finish in time",
} as const;

/**
 * What to tell the user about the latest scan job, or null. Only our own
 * reasons are shown: a scanner's error text stays internal.
 */
export function scanJobNote(job: { status: string; error: string | null } | undefined): string | null {
  if (!job?.error || (job.status !== "QUEUED" && job.status !== "FAILED")) return null;
  if (!(Object.values(JOB_ERRORS) as string[]).includes(job.error)) return null;
  const next = job.status === "QUEUED" ? "It will be tried again automatically." : "Use Rescan to try again.";
  const hint =
    job.error === JOB_ERRORS.unresolved
      ? " If you added a _samma-challenge record under this name, a wildcard DNS record may no longer cover it: give the name its own A or AAAA record."
      : "";
  return `${job.error}. ${next}${hint}`;
}

/** Why a LOCAL target is neither reachable nor scanned. */
export const LOCAL_TARGET_HINT =
  "Resolves to a private address or does not resolve publicly: samma.io cannot reach it from the internet, so no scanners run.";
