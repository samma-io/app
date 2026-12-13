"use client";

import { useRef, useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addSiemAllow, removeSiemAllow } from "@/app/dashboard/actions";

export interface AllowRow {
  id: string;
  value: string;
  reason: string;
  createdAt: string;
}

const input = "rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:border-samma-navy focus:outline-none focus:ring-1 focus:ring-samma-navy";

export function SiemAllowList({ rows, canChange }: { rows: AllowRow[]; canChange: boolean }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const valueRef = useRef<HTMLInputElement>(null);
  const reasonRef = useRef<HTMLInputElement>(null);

  function add(e: React.FormEvent) {
    e.preventDefault();
    const value = valueRef.current?.value.trim() ?? "";
    if (!value) return;
    setError(null);
    startTransition(async () => {
      try {
        const res = await addSiemAllow(value, reasonRef.current?.value ?? "");
        if (res.error) {
          setError(res.error);
          return;
        }
        if (valueRef.current) valueRef.current.value = "";
        if (reasonRef.current) reasonRef.current.value = "";
      } catch {
        setError("Could not add the entry. Please try again.");
      }
    });
  }

  function remove(id: string) {
    setError(null);
    startTransition(async () => {
      try {
        const res = await removeSiemAllow(id);
        if (res.error) setError(res.error);
      } catch {
        setError("Could not remove the entry. Please try again.");
      }
    });
  }

  return (
    <div className="space-y-4">
      {canChange ? (
        <form onSubmit={add} className="flex flex-wrap items-end gap-3">
          <label className="text-sm text-gray-600">
            <span className="mb-1 block">IP address or CIDR range</span>
            <input ref={valueRef} className={`${input} w-56 font-mono`} placeholder="203.0.113.0/24" maxLength={50} required />
          </label>
          <label className="min-w-48 flex-1 text-sm text-gray-600">
            <span className="mb-1 block">Reason (optional)</span>
            <input ref={reasonRef} className={`${input} w-full`} placeholder="Office, monitoring service" maxLength={200} />
          </label>
          <Button type="submit" size="sm" disabled={isPending}>
            {isPending ? "Saving…" : "Add"}
          </Button>
        </form>
      ) : (
        <p className="text-sm text-gray-500">Only an owner of the organisation can change the list.</p>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}

      {rows.length === 0 ? (
        <p className="py-4 text-center text-sm text-gray-400">No entries.</p>
      ) : (
        <ul className="divide-y divide-gray-50 rounded-lg border border-gray-100">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
              <div className="min-w-0">
                <span className="font-mono text-gray-900">{r.value}</span>
                {r.reason && <span className="ml-3 text-gray-500">{r.reason}</span>}
                <span className="ml-3 text-xs text-gray-400">{r.createdAt}</span>
              </div>
              {canChange && (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => remove(r.id)}
                  aria-label={`Remove ${r.value}`}
                  className="text-gray-400 hover:text-red-600 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
