// Server-safe: a 16 x 16 grid of IPv4 /8 blocks (first octet 0-255), shaded by
// alert count. Only counts are drawn; no address is shown.

import type { MapCell } from "@/lib/siem-response";

export function SiemIndicatorMap({ cells, label, showOrgs = false }: { cells: MapCell[]; label: string; showOrgs?: boolean }) {
  const byOctet = new Map(cells.map((c) => [c.octet, c]));
  const max = Math.max(1, ...cells.map((c) => c.alerts));
  return (
    <div role="img" aria-label={label} className="grid w-full max-w-md grid-cols-16 gap-px rounded border border-gray-200 bg-gray-200">
      {Array.from({ length: 256 }, (_, n) => {
        const c = byOctet.get(n);
        const tip = c
          ? `${n}.0.0.0/8: ${c.alerts} alerts, ${c.addresses} addresses${showOrgs && c.orgs ? `, ${c.orgs} organisations` : ""}`
          : `${n}.0.0.0/8: none`;
        return (
          <div key={n} title={tip} className="relative aspect-square bg-white">
            {c && (
              <div
                className="absolute inset-0 bg-samma-navy"
                style={{ opacity: 0.2 + 0.8 * (Math.log1p(c.alerts) / Math.log1p(max)) }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
