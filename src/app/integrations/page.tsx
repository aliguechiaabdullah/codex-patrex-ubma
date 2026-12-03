import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { IntegrationsClient } from "@/components/IntegrationsClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";
import { canAccessIntegrations } from "@/lib/permissions";

export default async function IntegrationsPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      {canAccessIntegrations(user) ? <IntegrationsClient /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
