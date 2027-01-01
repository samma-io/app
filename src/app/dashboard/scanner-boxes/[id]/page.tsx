import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AddBoxTargetForm } from "@/components/dashboard/add-box-target-form";
import { BoxActions } from "@/components/dashboard/box-actions";
import { BoxStateBadge, BoxVersion } from "@/components/dashboard/box-ui";
import { RescanTargetButton } from "@/components/dashboard/rescan-target-button";
import { boxState, parseBoxStatus } from "@/lib/box-report";
import { getActiveOrg, getActiveOrgRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { targetScan } from "@/lib/scan-jobs";
import { scanJobNote } from "@/lib/target-labels";
import { formatDate } from "@/lib/utils";

// The status depends on the time of the request.
export const dynamic = "force-dynamic";

const th = "px-6 py-3 text-left font-medium text-gray-500";
const td = "px-6 py-3 align-top";

export default async function ScannerBoxPage({ params }: { params: Promise<{ id: string }> }) {
  const org = await getActiveOrg();
  if (!org) redirect("/dashboard");
  const { id } = await params;
  const box = await prisma.scannerKey.findFirst({
    where: { id, organisationId: org.id, kind: "BOX", revokedAt: null },
  });
  if (!box) notFound();

  const [targets, profiles, role] = await Promise.all([
    prisma.target.findMany({
      where: { scannerBoxId: box.id, profile: { organisationId: org.id } },
      include: {
        profile: { select: { id: true, name: true } },
        scanJobs: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, error: true, finishedAt: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.profile.findMany({
      where: { organisationId: org.id },
      select: { id: true, name: true },
      orderBy: { createdAt: "asc" },
    }),
    getActiveOrgRole(),
  ]);
  const owner = role === "OWNER";
  const parsed = parseBoxStatus(box.report);
  const status = parsed.ok ? parsed.status : null;
  const down = status?.components.filter((c) => !c.ready).map((c) => c.name) ?? [];

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link href="/dashboard/scanner-boxes" className="text-sm text-gray-500 hover:text-samma-navy">
          ← Scanner boxes
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-gray-900">{box.name}</h1>
          <BoxStateBadge state={boxState(box)} />
        </div>
        {owner && <BoxActions boxId={box.id} boxName={box.name} />}
      </div>

      <Card>
        <CardHeader>
          <h2 className="text-base font-semibold text-gray-900">Status</h2>
        </CardHeader>
        <CardContent>
          {!status ? (
            <p className="text-sm text-gray-500">
              The box has not reported yet. It does so within a few minutes after the install. If you lost the key,
              rotate it to get a new one.
            </p>
          ) : (
            <dl className="grid gap-x-8 gap-y-4 text-sm md:grid-cols-2">
              <div>
                <dt className="mb-0.5 text-gray-500">May scan</dt>
                <dd className="font-mono text-gray-900">{status.allowedNetworks.join(", ") || "Nothing"}</dd>
                <dd className="mt-1 text-xs text-gray-500">Set on the box. It can only be changed there.</dd>
              </div>
              <div>
                <dt className="mb-0.5 text-gray-500">AI</dt>
                <dd className="text-gray-900">
                  {status.ai.provider} · <span className="font-mono">{status.ai.model}</span>
                </dd>
                {!status.ai.ok && <dd className="mt-1 text-red-700">{status.ai.error ?? "The last scan failed on the AI provider."}</dd>}
              </div>
              <div>
                <dt className="mb-0.5 text-gray-500">Version</dt>
                <dd>
                  <BoxVersion version={box.version} />
                </dd>
              </div>
              <div>
                <dt className="mb-0.5 text-gray-500">Last report</dt>
                <dd className="text-gray-900">{box.reportedAt ? formatDate(box.reportedAt.toISOString()) : "—"}</dd>
              </div>
              {down.length > 0 && (
                <div className="md:col-span-2">
                  <dt className="mb-0.5 text-gray-500">Not running</dt>
                  <dd className="text-red-700">{down.join(", ")}</dd>
                </div>
              )}
            </dl>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <h2 className="text-base font-semibold text-gray-900">Targets</h2>
          <p className="mt-1 text-sm text-gray-500">
            Only this box scans them, once a week and when you ask for it. A public address also needs its ownership
            confirmed.
          </p>
        </CardHeader>
        {owner && (
          <CardContent>
            {profiles.length === 0 ? (
              <p className="text-sm text-gray-500">
                Targets belong to a profile.{" "}
                <Link href="/dashboard/profiles" className="text-samma-navy hover:underline">
                  Create one first
                </Link>
                .
              </p>
            ) : (
              <AddBoxTargetForm boxId={box.id} profiles={profiles} />
            )}
          </CardContent>
        )}
        <CardContent className="overflow-x-auto p-0">
          {targets.length === 0 ? (
            <p className="px-6 py-8 text-center text-sm text-gray-500">No targets yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-y border-gray-100 bg-gray-50">
                <tr>
                  <th className={th}>Target</th>
                  <th className={th}>Label</th>
                  <th className={th}>Profile</th>
                  <th className={th}>Latest scan</th>
                  <th className="px-6 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {targets.map((t) => {
                  const job = t.scanJobs[0];
                  const scan = targetScan(t);
                  const note = scanJobNote(job);
                  return (
                    <tr key={t.id} className="hover:bg-gray-50">
                      <td className={td}>
                        <Link
                          href={`/dashboard/profiles/${t.profile.id}/targets/${t.id}`}
                          className="font-mono text-gray-900 hover:text-samma-navy hover:underline"
                        >
                          {t.value}
                        </Link>
                      </td>
                      <td className={`${td} text-gray-500`}>{t.label ?? "—"}</td>
                      <td className={`${td} text-gray-500`}>{t.profile.name}</td>
                      <td className={td}>
                        <Badge className={scan.label === "Failed" ? "bg-red-100 text-red-800" : "bg-gray-100 text-gray-700"}>
                          {scan.label}
                        </Badge>
                        {job?.finishedAt && (
                          <span className="ml-2 text-gray-500">{formatDate(job.finishedAt.toISOString())}</span>
                        )}
                        {note && <p className="mt-1 max-w-md text-xs text-gray-600">{note}</p>}
                      </td>
                      <td className={`${td} text-right`}>
                        <RescanTargetButton targetId={t.id} disabled={!scan.canRescan} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
