import { notFound } from "next/navigation";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ApproveTargetButton } from "@/components/dashboard/approve-target-button";
import { getActiveOrg, getActiveOrgRole } from "@/lib/org";
import { isPlatformOrg } from "@/lib/ownership";
import { prisma } from "@/lib/prisma";
import { needsOwnership } from "@/lib/scanner-boxes";
import { formatDate } from "@/lib/utils";

// IP targets of every organisation that wait for approval. Platform OWNERs
// only; anyone else gets a 404.
export default async function ApprovalsPage() {
  const org = await getActiveOrg();
  if (!org || !isPlatformOrg(org.id) || (await getActiveOrgRole()) !== "OWNER") notFound();

  const waiting = await prisma.target.findMany({
    where: {
      type: "ip",
      verifiedAt: null,
      OR: [{ scannerStatus: { not: "LOCAL" } }, { scannerBoxId: { not: null } }],
      profile: { organisation: { deletedAt: null } },
    },
    include: { profile: { select: { organisation: { select: { name: true } } } } },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  // A private address on a scanner box needs no approval.
  const targets = waiting.filter((t) => !t.scannerBoxId || needsOwnership(t));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">IP approvals</h1>
        <p className="text-gray-500 mt-1">Approve only addresses the organisation has shown it owns.</p>
      </div>
      <Card>
        <CardHeader>
          <h2 className="text-base font-semibold text-gray-900">Waiting</h2>
        </CardHeader>
        <CardContent className="p-0">
          {targets.length === 0 ? (
            <p className="px-6 py-10 text-center text-gray-400 text-sm">Nothing to approve.</p>
          ) : (
            <table className="w-full text-sm">
              <tbody className="divide-y divide-gray-50">
                {targets.map((t) => (
                  <tr key={t.id}>
                    <td className="px-6 py-3 font-mono text-gray-900">{t.value}</td>
                    <td className="px-6 py-3 text-gray-500">{t.profile.organisation.name}</td>
                    <td className="px-6 py-3 text-gray-400">{formatDate(t.createdAt.toISOString())}</td>
                    <td className="px-6 py-3 text-right">
                      <ApproveTargetButton targetId={t.id} />
                    </td>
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
