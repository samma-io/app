import { NextRequest, NextResponse } from "next/server";
import { authenticateSiemKey } from "@/lib/siem-auth";
import { getResponseMode, listAllow } from "@/lib/siem-response";
import { siemExchange, withMetrics } from "@/lib/metrics/instrument";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/siem/policy — the response policy of the SIEM's own
 * organisation, set by an owner in the dashboard:
 *   {"mode": "alert_only" | "enforce", "allow": [{"value": "<ip or cidr>", "reason": "…"}]}
 * `allow` is the org's allow/exclude list: the SIEM never blocks these
 * locally, and the app drops them from what the org shares. Needs only the
 * SIEM key (it is the org's own configuration, not part of the rules product).
 */
async function handleGet(req: NextRequest) {
  const auth = await authenticateSiemKey(req);
  if (!auth.ok) {
    siemExchange.inc({ endpoint: "policy", result: "unauthorized" });
    return auth.response;
  }
  const [mode, allow] = await Promise.all([getResponseMode(auth.organisationId), listAllow(auth.organisationId)]);
  siemExchange.inc({ endpoint: "policy", result: "ok" });
  return NextResponse.json(
    {
      mode: mode === "ENFORCE" ? "enforce" : "alert_only",
      allow: allow.map((a) => ({ value: a.value, reason: a.reason })),
    },
    { headers: { "Cache-Control": "private, no-cache" } },
  );
}

export const GET = withMetrics("/api/v1/siem/policy", handleGet);
