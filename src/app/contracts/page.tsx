import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { ContractsClient } from "@/components/ContractsClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";
import { canViewMaintenanceCosts } from "@/lib/permissions";

export default async function ContractsPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      {canViewMaintenanceCosts(user) ? <ContractsClient /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
