"use client";

import { useState, useTransition } from "react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { createScannerKey, revokeScannerKey } from "@/app/dashboard/actions";

export type ScannerKeyRow = {
  id: string;
  name: string;
  last4: string;
  shared: boolean;
  cluster: string | null;
  lastSeen: string | null;
};

interface Props {
  keys: ScannerKeyRow[];
  canManage: boolean;
  canShare: boolean;
}

export function ScannerClusters({ keys, canManage, canShare }: Props) {
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <Card>
      <CardHeader>
        <h2 className="text-base font-semibold text-gray-900">Scanner clusters</h2>
        <p className="text-sm text-gray-500">
          A scanner cluster fetches due targets from samma.io with its own key and sends the results back.
        </p>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {keys.length > 0 && (
          <table className="w-full">
            <thead className="text-left text-gray-500">
              <tr>
                <th className="py-2 font-medium">Name</th>
                <th className="py-2 font-medium">Key</th>
                <th className="py-2 font-medium">Cluster</th>
                <th className="py-2 font-medium">Last seen</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {keys.map((k) => (
                <tr key={k.id}>
                  <td className="py-2 text-gray-900">
                    {k.name}
                    {k.shared && <span className="ml-2 text-gray-400">shared</span>}
                  </td>
                  <td className="py-2 font-mono text-gray-400">…{k.last4}</td>
                  <td className="py-2 font-mono text-gray-500">{k.cluster ?? "—"}</td>
                  <td className="py-2 text-gray-500">{k.lastSeen ?? "Never"}</td>
                  <td className="py-2 text-right">
                    {canManage && (
                      <button
                        disabled={pending}
                        onClick={() => start(() => revokeScannerKey(k.id))}
                        className="text-red-600 hover:underline disabled:opacity-40"
                      >
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {canManage && (
          <form
            className="flex flex-wrap items-center gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const res = await createScannerKey(name, shared);
                setError(res.error ?? null);
                setCreated(res.key ?? null);
                if (res.key) setName("");
              });
            }}
          >
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Name, e.g. scanner-fsn1"
              maxLength={64}
              className="rounded-md border border-gray-200 px-3 py-1.5"
            />
            {canShare && (
              <label className="flex items-center gap-1 text-gray-600">
                <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
                Shared: scans all organisations
              </label>
            )}
            <Button size="sm" type="submit" disabled={pending || !name.trim()}>
              Create key
            </Button>
          </form>
        )}

        {error && <p className="text-red-600">{error}</p>}
        {created && (
          <div className="rounded-md bg-gray-50 p-3">
            <p className="text-gray-600">Copy the key now. It is not shown again.</p>
            <code className="break-all text-gray-900">{created}</code>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
