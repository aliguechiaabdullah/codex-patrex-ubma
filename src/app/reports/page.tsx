import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { ReportsClient } from "@/components/ReportsClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";
import { canViewReports } from "@/lib/permissions";

export default async function ReportsPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      {canViewReports(user) ? <ReportsClient /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
