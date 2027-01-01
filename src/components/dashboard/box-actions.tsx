"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, Trash2 } from "lucide-react";
import { removeScannerBox, rotateScannerBoxKey } from "@/app/dashboard/actions";
import { BoxKeyReveal } from "@/components/dashboard/box-key-reveal";

/** Rotate key and Remove, each confirmed first. For owners. */
export function BoxActions({ boxId, boxName }: { boxId: string; boxName: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState<"rotate" | "remove" | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function run() {
    setError(null);
    startTransition(async () => {
      try {
        if (confirming === "rotate") {
          const res = await rotateScannerBoxKey(boxId);
          if ("error" in res) return setError(res.error);
          setKey(res.key);
          setConfirming(null);
        } else {
          const res = await removeScannerBox(boxId);
          if ("error" in res) return setError(res.error);
          router.push("/dashboard/scanner-boxes");
        }
      } catch {
        setError("That did not work. Please try again.");
      }
    });
  }

  if (key) return <BoxKeyReveal boxKey={key} rotated onDone={() => setKey(null)} />;

  if (confirming) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-gray-600">
          {confirming === "rotate"
            ? "The current key stops working at once. Rotate?"
            : `Remove “${boxName}”? Its targets are no longer scanned. Findings stay.`}
        </span>
        <button disabled={isPending} onClick={run} className="font-medium text-red-600 hover:text-red-800 disabled:opacity-50">
          {isPending ? "Working…" : confirming === "rotate" ? "Yes, rotate" : "Yes, remove"}
        </button>
        <button
          disabled={isPending}
          onClick={() => setConfirming(null)}
          className="text-gray-500 hover:text-gray-700 disabled:opacity-50"
        >
          Cancel
        </button>
        {error && <span className="text-red-600">{error}</span>}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-4 text-sm text-gray-500">
      <button onClick={() => setConfirming("rotate")} className="inline-flex items-center gap-1 hover:text-samma-navy">
        <RefreshCw className="h-4 w-4" />
        Rotate key
      </button>
      <button onClick={() => setConfirming("remove")} className="inline-flex items-center gap-1 hover:text-red-600">
        <Trash2 className="h-4 w-4" />
        Remove
      </button>
    </div>
  );
}
