"use client";

import { useTransition } from "react";
import { acceptScanChange } from "@/app/dashboard/actions";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { ScanChange } from "@/lib/scan-changes";
import { FACT_PREFIX } from "@/lib/scan-diff";
import { formatDate } from "@/lib/utils";

const AREAS: Record<string, string> = {
  DNS: "DNS",
  IP: "Network address",
  PORTS: "Open ports",
  SSH: "SSH",
  TLS: "TLS",
  REDIRECTS: "Redirects",
  HEADERS: "HTTP headers",
  COOKIES: "Cookies",
  WEB: "Page resources",
};

function AcceptButton({ change }: { change: ScanChange }) {
  const [pending, start] = useTransition();
  const { targetId, checkId, endpoint, key, runId } = change;
  return (
    <button
      disabled={pending}
      onClick={() => start(() => acceptScanChange({ targetId, checkId, endpoint, key, runId }))}
      className="rounded border border-gray-200 px-3 py-1 text-sm text-gray-600 hover:border-green-600 hover:text-green-700 disabled:opacity-30"
    >
      Accept
    </button>
  );
}

export function ScanChangesCard({ changes }: { changes: ScanChange[] }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-gray-900">Changes</h2>
          <span className="text-sm text-gray-400">compared with the accepted baseline</span>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {changes.length === 0 ? (
          <p className="px-6 py-4 text-sm text-gray-500">No changes since the baseline.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {changes.map((c) => (
              <li key={`${c.checkId}:${c.endpoint}:${c.key}`} className="flex items-start gap-4 px-6 py-4 text-sm">
                <Badge className={c.importance === "high" ? "bg-red-100 text-red-800" : "bg-gray-100 text-gray-600"}>
                  {c.importance === "high" ? "High" : "Low"}
                </Badge>
                <div className="min-w-0 flex-1">
                  <div className="text-gray-900">
                    {AREAS[c.checkId.slice(FACT_PREFIX.length)] ?? c.checkId}
                    <span className="text-gray-400"> · {c.key}{c.endpoint && ` · port ${c.endpoint}`}</span>
                  </div>
                  {c.removed.map((v) => (
                    <div key={`-${v}`} className="break-all font-mono text-red-700">− {v}</div>
                  ))}
                  {c.added.map((v) => (
                    <div key={`+${v}`} className="break-all font-mono text-green-700">+ {v}</div>
                  ))}
                  <div className="text-xs text-gray-400">Seen {formatDate(c.seenAt)}</div>
                </div>
                <AcceptButton change={c} />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
