"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { createScannerBox } from "@/app/dashboard/actions";
import { BoxKeyReveal } from "@/components/dashboard/box-key-reveal";

export function CreateBoxForm() {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; key: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const res = await createScannerBox(name);
        if ("error" in res) setError(res.error);
        else setCreated(res);
      } catch {
        setError("Could not create the scanner box. Please try again.");
      }
    });
  }

  if (created) {
    return (
      <div className="space-y-4">
        <BoxKeyReveal boxKey={created.key} />
        <Link
          href={`/dashboard/scanner-boxes/${created.id}`}
          className="inline-block text-sm font-medium text-samma-navy hover:underline"
        >
          Go to {name} and add targets →
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="max-w-xl space-y-4">
      <label className="block">
        <span className="text-sm font-medium text-gray-700">Name</span>
        <input
          className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-samma-navy"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Stockholm office"
          maxLength={64}
          required
          disabled={isPending}
        />
      </label>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={isPending || !name.trim()}>
          {isPending ? "Creating…" : "Create and get key"}
        </Button>
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </form>
  );
}
