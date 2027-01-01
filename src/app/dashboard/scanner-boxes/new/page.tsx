import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { CreateBoxForm } from "@/components/dashboard/create-box-form";
import { getActiveOrg, getActiveOrgRole } from "@/lib/org";

export default async function NewScannerBoxPage() {
  const org = await getActiveOrg();
  if (!org) redirect("/dashboard");
  if ((await getActiveOrgRole()) !== "OWNER") redirect("/dashboard/scanner-boxes");

  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard/scanner-boxes" className="text-sm text-gray-500 hover:text-samma-navy">
          ← Scanner boxes
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">New scanner box</h1>
        <p className="mt-1 text-gray-500">
          Name it, get its key, and install it in a Kubernetes cluster inside the network you want to scan.
        </p>
      </div>
      <Card>
        <CardContent className="py-6">
          <CreateBoxForm />
        </CardContent>
      </Card>
    </div>
  );
}
