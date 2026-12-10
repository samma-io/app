"use client";

import { useState, useTransition } from "react";
import { setSiemResponseMode } from "@/app/dashboard/actions";

type Mode = "ALERT_ONLY" | "ENFORCE";

const OPTIONS: Array<{ mode: Mode; label: string; text: string }> = [
  { mode: "ALERT_ONLY", label: "Alert only", text: "Community blocks raise an alert. Nothing is blocked." },
  { mode: "ENFORCE", label: "Enforce", text: "Community blocks are enforced at the edge of your SIEM." },
];

export function SiemResponsePolicy({ mode, canChange }: { mode: Mode; canChange: boolean }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const choose = (next: Mode) => {
    if (next === mode) return;
    startTransition(async () => {
      try {
        const res = await setSiemResponseMode(next);
        setError(res.error ?? null);
      } catch {
        setError("Could not change the policy. Please try again.");
      }
    });
  };

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {OPTIONS.map((o) => {
          const selected = o.mode === mode;
          return (
            <button
              key={o.mode}
              type="button"
              disabled={!canChange || isPending}
              aria-pressed={selected}
              onClick={() => choose(o.mode)}
              className={`rounded-lg border p-4 text-left text-sm transition-colors disabled:cursor-not-allowed ${
                selected ? "border-samma-navy bg-samma-lavender" : "border-gray-200 bg-white hover:border-gray-300 disabled:hover:border-gray-200"
              }`}
            >
              <span className="block font-medium text-gray-900">{o.label}</span>
              <span className="mt-1 block text-gray-600">{o.text}</span>
            </button>
          );
        })}
      </div>
      {!canChange && <p className="text-sm text-gray-500">Only an owner of the organisation can change this.</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
