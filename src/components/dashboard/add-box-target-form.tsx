"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { addScannerBoxTarget } from "@/app/dashboard/actions";

const input =
  "mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-samma-navy";

export function AddBoxTargetForm({ boxId, profiles }: { boxId: string; profiles: { id: string; name: string }[] }) {
  const [value, setValue] = useState("");
  const [label, setLabel] = useState("");
  const [profileId, setProfileId] = useState(profiles[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const res = await addScannerBoxTarget(boxId, profileId, value, label);
        if ("error" in res) return setError(res.error);
        setValue("");
        setLabel("");
      } catch {
        setError("Could not add the target. Please try again.");
      }
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 md:grid-cols-4">
        <label className="block text-sm font-medium text-gray-700">
          IP address or host name
          <input
            className={`${input} font-mono`}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="192.168.1.4"
            maxLength={253}
            required
            disabled={isPending}
          />
        </label>
        <label className="block text-sm font-medium text-gray-700">
          Label (optional)
          <input
            className={input}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="File server"
            maxLength={100}
            disabled={isPending}
          />
        </label>
        <label className="block text-sm font-medium text-gray-700">
          Profile
          <select className={input} value={profileId} onChange={(e) => setProfileId(e.target.value)} disabled={isPending}>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-end">
          <Button type="submit" variant="primary" disabled={isPending || !value.trim()}>
            {isPending ? "Adding…" : "Add and scan"}
          </Button>
        </div>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </form>
  );
}
