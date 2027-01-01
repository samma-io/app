// Presentational pieces shared by the scanner box pages (server-safe: no hooks).

import { Badge } from "@/components/ui/badge";
import { LATEST_BOX_VERSION, updateAvailable, type BoxState } from "@/lib/box-report";

const STATE: Record<BoxState, { label: string; className: string }> = {
  waiting: { label: "Waiting for first report", className: "bg-gray-100 text-gray-700" },
  running: { label: "Running", className: "bg-green-100 text-green-800" },
  attention: { label: "Needs attention", className: "bg-amber-100 text-amber-800" },
  silent: { label: "Not reporting", className: "bg-red-100 text-red-800" },
};

export function BoxStateBadge({ state }: { state: BoxState }) {
  return <Badge className={STATE[state].className}>{STATE[state].label}</Badge>;
}

export function BoxVersion({ version }: { version: string | null }) {
  if (!version) return <span className="text-gray-400">—</span>;
  return (
    <span className="font-mono text-gray-900">
      {version}
      {updateAvailable(version) && (
        <span className="ml-2 font-sans text-xs text-amber-700">{LATEST_BOX_VERSION} is available</span>
      )}
    </span>
  );
}
