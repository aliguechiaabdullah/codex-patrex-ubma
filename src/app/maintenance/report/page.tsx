import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { ReportFaultClient } from "@/components/ReportFaultClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";
import { canReportFault } from "@/lib/permissions";

export default async function ReportFaultPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      {canReportFault(user) ? <ReportFaultClient /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
