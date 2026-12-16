"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { approveIpTarget } from "@/app/dashboard/actions";

export function ApproveTargetButton({ targetId }: { targetId: string }) {
  const [pending, start] = useTransition();
  return (
    <Button size="sm" disabled={pending} onClick={() => start(() => approveIpTarget(targetId))}>
      Approve
    </Button>
  );
}
