"use client";

import { useState, useTransition } from "react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { checkTargetOwnership } from "@/app/dashboard/actions";

/** The parent domain to suggest for the record, unless it is a public suffix such as co.uk. */
function parentDomain(host: string): string | null {
  const labels = host.replace(/\.$/, "").split(".");
  if (labels.length < 3) return null;
  const parent = labels.slice(1);
  if (parent.length === 2 && parent[1].length === 2 && /^(co|com|org|net|ac|gov|edu)$/.test(parent[0])) return null;
  return parent.join(".");
}

interface Props {
  targetId: string;
  host: string;
  type: "ip" | "dns";
  value: string | null; // the TXT record value, for DNS targets
}

export function OwnershipCard({ targetId, host, type, value }: Props) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const parent = parentDomain(host);

  return (
    <Card>
      <CardHeader>
        <h2 className="text-base font-semibold text-gray-900">Verify ownership</h2>
      </CardHeader>
      <CardContent className="space-y-3 text-sm text-gray-600">
        {type === "ip" ? (
          <p>This target is not scanned yet. An IP address cannot be verified with DNS, so Samma approves it.</p>
        ) : (
          <>
            <p>
              This target is not scanned until you show that you control it. Add this DNS record, then check.
              The same record on a parent domain also covers its subdomains.
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 font-mono text-gray-900">
              <dt className="text-gray-400">Name</dt>
              <dd className="break-all">_samma-challenge.{host}</dd>
              <dt className="text-gray-400">Type</dt>
              <dd>TXT</dd>
              <dt className="text-gray-400">Value</dt>
              <dd className="break-all">{value}</dd>
            </dl>
            {parent && (
              <p className="rounded-md bg-amber-50 p-3 text-amber-900">
                Does <span className="font-mono">{host}</span> resolve only through a wildcard record (
                <span className="font-mono">*.{parent}</span>)? Then a record under it stops the wildcard from
                covering it. Use the name <span className="break-all font-mono">_samma-challenge.{parent}</span>{" "}
                instead, or give <span className="font-mono">{host}</span> its own A or AAAA record.
              </p>
            )}
            <Button
              disabled={pending}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const res = await checkTargetOwnership(targetId);
                  setError(res.error ?? null);
                })
              }
            >
              {pending ? "Checking…" : "Check now"}
            </Button>
            {error && <p className="text-red-600">{error}</p>}
          </>
        )}
      </CardContent>
    </Card>
  );
}
