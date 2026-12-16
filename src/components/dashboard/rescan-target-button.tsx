"use client";

import { useTransition } from "react";
import { RotateCw } from "lucide-react";
import { rescanTarget } from "@/app/dashboard/actions";

export function RescanTargetButton({ targetId, disabled }: { targetId: string; disabled: boolean }) {
  const [pending, start] = useTransition();
  return (
    <button
      title={disabled ? "Verify ownership first" : "Scan again"}
      disabled={disabled || pending}
      onClick={() => start(() => rescanTarget(targetId))}
      className="p-1 rounded text-gray-400 hover:text-green-600 hover:bg-green-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
    >
      <RotateCw className="h-4 w-4" />
    </button>
  );
}
