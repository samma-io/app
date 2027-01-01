"use client";

import { AlertCircle } from "lucide-react";
import { CopyButton } from "@/components/dashboard/copy-button";
import { LATEST_BOX_VERSION } from "@/lib/box-report";

const NS = "samma-scanner-box";
const secret = (name: string, key: string) =>
  `kubectl -n ${NS} create secret generic ${name} --from-file=${key}=/dev/stdin`;

const INSTALL = `helm upgrade --install box oci://ghcr.io/samma-io/charts/samma-scanner-box \\
  --namespace ${NS} --version ${LATEST_BOX_VERSION} \\
  --set samma.existingSecret=samma-box-key \\
  --set ai.provider=anthropic --set ai.model=claude-sonnet-5-6 \\
  --set ai.existingSecret=samma-box-ai \\
  --set 'allowedNetworks={192.168.1.0/24}'`;

function Command({ text }: { text: string }) {
  return (
    <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2">
      <pre className="flex-1 overflow-x-auto font-mono text-xs text-gray-800">{text}</pre>
      <CopyButton value={text} />
    </div>
  );
}

/** A new or rotated box key, shown once, with what to do with it. */
export function BoxKeyReveal({ boxKey, rotated, onDone }: { boxKey: string; rotated?: boolean; onDone?: () => void }) {
  return (
    <div className="space-y-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <div className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <p className="font-medium text-amber-800">Copy this key now. It will not be shown again.</p>
      </div>
      <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2">
        <code className="flex-1 break-all font-mono text-xs text-gray-800">{boxKey}</code>
        <CopyButton value={boxKey} />
      </div>
      {rotated ? (
        <div>
          <p>
            Replace the key on the box. Run this, paste the key, then press Enter and Ctrl-D. The box uses it within a few
            minutes.
          </p>
          <Command text={`${secret("samma-box-key", "key")} \\\n  --dry-run=client -o yaml | kubectl apply -f -`} />
        </div>
      ) : (
        <ol className="list-decimal space-y-4 pl-5">
          <li>
            Create the namespace in a Kubernetes cluster inside the network you want to scan.
            <Command text={`kubectl create namespace ${NS}`} />
          </li>
          <li>
            Store the key above. Run this, paste the key, then press Enter and Ctrl-D.
            <Command text={secret("samma-box-key", "key")} />
          </li>
          <li>
            Store the API key of your own AI provider in the same way. It stays in your cluster; Samma never sees it.
            <Command text={secret("samma-box-ai", "api-key")} />
          </li>
          <li>
            Install the box. Set <code className="rounded bg-white px-1 text-xs">allowedNetworks</code> to the networks it may
            scan: samma.io cannot change that later. The provider can be anthropic, openai, gemini or ollama.
            <Command text={INSTALL} />
          </li>
        </ol>
      )}
      <p className="text-xs text-amber-800">
        Findings and the written report are sent to samma.io. Raw scanner output and the agents&apos; conversations stay on the
        box. Your AI provider sees the scan results the agents work with; use Ollama to keep those inside too.
      </p>
      {onDone && (
        <button onClick={onDone} className="font-medium text-samma-navy hover:underline">
          Done
        </button>
      )}
    </div>
  );
}
