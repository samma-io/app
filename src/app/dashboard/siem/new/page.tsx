import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { CreateSiemForm } from "@/components/dashboard/create-siem-form";
import { getActiveOrg } from "@/lib/org";
import { ankraDeployMode, SIEM_PROVIDERS } from "@/lib/siem";

// The env switch is read per request, not at build time.
export const dynamic = "force-dynamic";

export default async function NewSiemPage() {
  const org = await getActiveOrg();
  if (!org) redirect("/dashboard");
  const ankraEnabled = ankraDeployMode() !== "off";

  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard/siem" className="text-sm text-gray-500 hover:text-samma-navy">
          ← SIEM
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">New SIEM</h1>
        {ankraEnabled ? (
          <p className="mt-1 text-gray-500">
            Deploy a SIEM with{" "}
            <a href="https://ankra.ai" target="_blank" rel="noreferrer" className="text-samma-navy hover:underline">
              Ankra
            </a>
            , or connect one you already run.
          </p>
        ) : (
          <p className="mt-1 text-gray-500">
            Connect a SIEM you already run. Deploying one with{" "}
            <a href="https://ankra.ai" target="_blank" rel="noreferrer" className="text-samma-navy hover:underline">
              Ankra
            </a>{" "}
            is coming soon.
          </p>
        )}
      </div>
      <Card>
        <CardContent className="py-6">
          <CreateSiemForm
            providers={SIEM_PROVIDERS.map((p) => ({ id: p.id, label: p.label, regions: p.regions }))}
            ankraEnabled={ankraEnabled}
          />
        </CardContent>
      </Card>
    </div>
  );
}
