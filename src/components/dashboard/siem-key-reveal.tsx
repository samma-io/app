"use client";

import { AlertCircle } from "lucide-react";
import { CopyButton } from "@/components/dashboard/copy-button";

/** A freshly created or rotated SIEM key, shown once, with where it goes. */
export function SiemKeyReveal({ siemKey, onDone }: { siemKey: string; onDone?: () => void }) {
  // The key goes into a Kubernetes Secret, never into a values file: under GitOps a
  // values file is committed, and a committed key is a plaintext credential in Git.
  // Names match the samma-siem chart: dashboard.existingSecret and dashboard.secretKey.
  const secretCommand = `kubectl -n <namespace> create secret generic siem-dashboard-key \\\n  --from-literal=key=${siemKey}`;
  const values = `dashboard:\n  enabled: true\n  existingSecret: siem-dashboard-key\n  secretKey: key`;
  return (
    <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4">
      <div className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <p className="text-sm font-medium text-amber-800">
          Copy this SIEM key now. It will not be shown again.
        </p>
      </div>
      <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2">
        <code className="flex-1 break-all font-mono text-xs text-gray-800">{siemKey}</code>
        <CopyButton value={siemKey} />
      </div>
      <div>
        <p className="text-sm text-amber-900">
          Store it as a Kubernetes Secret in the namespace of your{" "}
          <code className="rounded bg-white px-1 text-xs">samma-siem</code> release:
        </p>
        <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2">
          <pre className="flex-1 overflow-x-auto font-mono text-xs text-gray-800">{secretCommand}</pre>
          <CopyButton value={secretCommand} />
        </div>
        <p className="mt-3 text-sm text-amber-900">
          Then point the Helm values at that Secret. The key stays out of your values file and out of Git:
        </p>
        <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2">
          <pre className="flex-1 overflow-x-auto font-mono text-xs text-gray-800">{values}</pre>
          <CopyButton value={values} />
        </div>
        <p className="mt-2 text-xs text-amber-800">
          If you keep Secrets in Git, encrypt this one (for example with SOPS) before you commit it. The
          SIEM&apos;s reporter then sends its detection lanes, their versions, component health and
          alert counts here every five minutes. No alert content leaves your cluster. Until the first
          report arrives, the SIEM shows no numbers.
        </p>
      </div>
      {onDone && (
        <button onClick={onDone} className="text-sm font-medium text-samma-navy hover:underline">
          Done
        </button>
      )}
    </div>
  );
}
