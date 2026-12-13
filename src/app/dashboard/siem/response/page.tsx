import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { SiemAllowList } from "@/components/dashboard/siem-allow-list";
import { SiemResponsePolicy } from "@/components/dashboard/siem-response-policy";
import { SiemIndicatorMap } from "@/components/dashboard/siem-indicator-map";
import { getActiveOrg, getActiveOrgRole } from "@/lib/org";
import { getBlocklistView, getIndicatorMap, getResponseMode, listAllow } from "@/lib/siem-response";
import { MAX_ALLOW_ENTRIES } from "@/lib/siem-allow";
import { formatDate } from "@/lib/utils";

// Snapshots, expiry and counts depend on the time of the request.
export const dynamic = "force-dynamic";

const th = "px-6 py-3 text-left font-medium text-gray-500";
const td = "px-6 py-3";

/** "in 3h 20m" / "expired" for a TTL. */
function ttl(until: Date): string {
  const ms = until.getTime() - Date.now();
  if (ms <= 0) return "expired";
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  return hours < 48 ? `${hours}h ${mins % 60}m` : `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

export default async function SiemResponsePage() {
  const org = await getActiveOrg();
  if (!org) redirect("/dashboard");

  const [role, mode, allow, view, map] = await Promise.all([
    getActiveOrgRole(),
    getResponseMode(org.id),
    listAllow(org.id),
    getBlocklistView(org.id),
    getIndicatorMap(org.id),
  ]);
  const canChange = role === "OWNER";
  const ownAlerts = map.own.reduce((n, c) => n + c.alerts, 0);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard/siem" className="text-sm text-gray-500 hover:text-samma-navy">
          ← SIEM
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">Active response</h1>
        <p className="mt-1 text-gray-500">
          What your SIEMs do with the community blocklist, the addresses you never share, and where attacks come from.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <h2 className="text-base font-semibold text-gray-900">Response policy</h2>
            <p className="mt-1 text-sm text-gray-500">
              Read by your SIEMs from <span className="font-mono">/api/v1/siem/policy</span>. Alert only until you
              turn enforcement on.
            </p>
          </CardHeader>
          <CardContent>
            <SiemResponsePolicy mode={mode} canChange={canChange} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="text-base font-semibold text-gray-900">Allow / exclude list</h2>
            <p className="mt-1 text-sm text-gray-500">
              Addresses and ranges your SIEMs never block and never share with Samma, so they cannot reach the
              community blocklist. Public addresses only; ranges no wider than /16 (IPv4) or /48 (IPv6);
              at most {MAX_ALLOW_ENTRIES} entries.
            </p>
          </CardHeader>
          <CardContent>
            <SiemAllowList
              canChange={canChange}
              rows={allow.map((a) => ({ id: a.id, value: a.value, reason: a.reason, createdAt: formatDate(a.createdAt.toISOString()) }))}
            />
          </CardContent>
        </Card>
      </div>

      {/* Blocklist */}
      <Card>
        <CardHeader>
          <h2 className="text-base font-semibold text-gray-900">Community blocklist</h2>
          <p className="mt-1 text-sm text-gray-500">
            Addresses reported by at least {view.minOrgs} different organisations in the last 7 days.
            {view.version !== null && view.generatedAt && view.expiresAt && (
              <>
                {" "}
                Version {view.version}, generated {formatDate(view.generatedAt.toISOString())}; entries expire in{" "}
                {ttl(view.expiresAt)} unless a newer version replaces them.
              </>
            )}
          </p>
        </CardHeader>
        <CardContent className="p-0">
          {!view.subscribed ? (
            <div className="px-6 py-10 text-center text-sm text-gray-400">
              The community blocklist is part of the rules subscription. See{" "}
              <Link href="/dashboard/siem" className="text-samma-navy hover:underline">
                SIEM
              </Link>
              .
            </div>
          ) : view.version === null ? (
            <div className="px-6 py-10 text-center text-sm text-gray-400">No blocklist has been published yet.</div>
          ) : view.blocks.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-gray-400">
              Nothing meets the threshold of {view.minOrgs} organisations yet.
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-gray-100 bg-gray-50">
                <tr>
                  <th className={th}>Address</th>
                  <th className={th}>Category</th>
                  <th className={th}>Source</th>
                  <th className={th}>TTL</th>
                  <th className={th}>For you</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {view.blocks.map((b) => (
                  <tr key={b.ip}>
                    <td className={`${td} font-mono text-gray-900`}>{b.ip}</td>
                    <td className={`${td} text-gray-700`}>{b.category}</td>
                    <td className={`${td} text-gray-500`}>
                      Community · {b.orgs} organisations · {b.ruleIds.length} {b.ruleIds.length === 1 ? "rule" : "rules"}
                    </td>
                    <td className={`${td} text-gray-500`}>{view.expiresAt ? ttl(view.expiresAt) : "—"}</td>
                    <td className={td}>
                      {b.allowedByOrg ? (
                        <span className="text-green-700">On your allow list</span>
                      ) : mode === "ENFORCE" ? (
                        <span className="text-gray-900">Enforced</span>
                      ) : (
                        <span className="text-gray-500">Alert only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {view.truncated && <p className="border-t border-gray-100 px-6 py-3 text-xs text-gray-400">Showing the first 200 entries.</p>}
          {view.sammaAllow.length > 0 && (
            <div className="border-t border-gray-100 px-6 py-3 text-sm text-gray-500">
              Lifted by Samma ({view.sammaAllow.length}):{" "}
              <span className="font-mono">{view.sammaAllow.map((a) => a.ip).join(", ")}</span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Own indicators */}
      <Card>
        <CardHeader>
          <h2 className="text-base font-semibold text-gray-900">Shared by your SIEMs</h2>
          <p className="mt-1 text-sm text-gray-500">
            Attacker addresses your SIEMs reported with sharing turned on. Each is kept 7 days after it was last seen.
          </p>
        </CardHeader>
        <CardContent className="p-0">
          {view.ownIndicators.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-gray-400">
              Nothing shared. Turn on <span className="font-medium">Share attackers with Samma</span> on a SIEM&apos;s page.
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-gray-100 bg-gray-50">
                <tr>
                  <th className={th}>Address</th>
                  <th className={th}>Rule</th>
                  <th className={th}>Alerts</th>
                  <th className={th}>Source</th>
                  <th className={th}>TTL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {view.ownIndicators.map((i) => (
                  <tr key={`${i.siemName}|${i.ip}|${i.ruleId}`}>
                    <td className={`${td} font-mono text-gray-900`}>{i.ip}</td>
                    <td className={`${td} text-gray-700`}>
                      {i.category}
                      <span className="block font-mono text-xs text-gray-400">{i.ruleId}</span>
                    </td>
                    <td className={`${td} text-gray-900`}>{i.count}</td>
                    <td className={`${td} text-gray-500`}>{i.siemName}</td>
                    <td className={`${td} text-gray-500`}>{ttl(i.expiresAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {/* Map */}
      <Card>
        <CardHeader>
          <h2 className="text-base font-semibold text-gray-900">Indicator map</h2>
          <p className="mt-1 text-sm text-gray-500">
            Attacker indicators of the last 7 days by IPv4 /8 block (each square is the first number of the address,
            0 to 255). Samma stores no location for an address, so this is a map of address space, not of countries.
            Counts only: no address is shown.
          </p>
        </CardHeader>
        <CardContent>
          {map.own.length === 0 && map.community.length === 0 && map.ownIpv6 === 0 ? (
            <p className="py-6 text-center text-sm text-gray-400">
              No indicators yet. They appear once a SIEM that shares attackers reports one.
            </p>
          ) : (
            <div className="grid gap-8 lg:grid-cols-2">
              <div className="space-y-2">
                <h3 className="text-sm font-medium text-gray-900">
                  Your SIEMs <span className="font-normal text-gray-500">· {ownAlerts} alerts</span>
                </h3>
                <SiemIndicatorMap cells={map.own} label="Your indicators by IPv4 /8" />
                {map.ownIpv6 > 0 && (
                  <p className="text-xs text-gray-500">
                    {map.ownIpv6} IPv6 {map.ownIpv6 === 1 ? "address" : "addresses"} not shown on the grid.
                  </p>
                )}
                {map.categories.length > 0 && (
                  <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
                    {map.categories.map((c) => (
                      <li key={c.category}>
                        {c.category} <span className="text-gray-400">{c.alerts}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-medium text-gray-900">
                  Community <span className="font-normal text-gray-500">· blocks reported by {map.minOrgs}+ organisations</span>
                </h3>
                <SiemIndicatorMap cells={map.community} label="Community indicators by IPv4 /8" showOrgs />
                {map.community.length === 0 && (
                  <p className="text-xs text-gray-500">
                    No /8 block has been reported by {map.minOrgs} organisations yet, so none is shown.
                  </p>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
