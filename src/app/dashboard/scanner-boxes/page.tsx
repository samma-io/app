import Link from "next/link";
import { redirect } from "next/navigation";
import { PlusCircle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { BoxStateBadge, BoxVersion } from "@/components/dashboard/box-ui";
import { boxState } from "@/lib/box-report";
import { getActiveOrg, getActiveOrgRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { formatDate } from "@/lib/utils";

// The status depends on the time of the request.
export const dynamic = "force-dynamic";

const th = "px-6 py-3 text-left font-medium text-gray-500";
const td = "px-6 py-3";

export default async function ScannerBoxesPage() {
  const org = await getActiveOrg();
  if (!org) redirect("/dashboard");
  const [boxes, role] = await Promise.all([
    prisma.scannerKey.findMany({
      where: { organisationId: org.id, kind: "BOX", revokedAt: null },
      include: { _count: { select: { targets: true } } },
      orderBy: { createdAt: "asc" },
    }),
    getActiveOrgRole(),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Scanner boxes</h1>
          <p className="mt-1 text-gray-500">
            Scanners in your own network. They reach internal targets and report the findings here.
          </p>
        </div>
        {role === "OWNER" && (
          <Link href="/dashboard/scanner-boxes/new" className={buttonVariants({ variant: "primary", size: "sm" })}>
            <PlusCircle className="mr-2 h-4 w-4" />
            New scanner box
          </Link>
        )}
      </div>

      <Card>
        <CardContent className="overflow-x-auto p-0">
          {boxes.length === 0 ? (
            <p className="px-6 py-10 text-center text-sm text-gray-500">
              No scanner boxes yet. {role === "OWNER" ? "Create one to scan targets inside your network." : "An owner can create one."}
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-gray-100 bg-gray-50">
                <tr>
                  <th className={th}>Name</th>
                  <th className={th}>Status</th>
                  <th className={th}>Version</th>
                  <th className={th}>Targets</th>
                  <th className={th}>Last report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {boxes.map((b) => (
                  <tr key={b.id} className="hover:bg-gray-50">
                    <td className={td}>
                      <Link
                        href={`/dashboard/scanner-boxes/${b.id}`}
                        className="font-medium text-gray-900 hover:text-samma-navy hover:underline"
                      >
                        {b.name}
                      </Link>
                    </td>
                    <td className={td}>
                      <BoxStateBadge state={boxState(b)} />
                    </td>
                    <td className={td}>
                      <BoxVersion version={b.version} />
                    </td>
                    <td className={`${td} text-gray-500`}>{b._count.targets}</td>
                    <td className={`${td} text-gray-500`}>{b.reportedAt ? formatDate(b.reportedAt.toISOString()) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
