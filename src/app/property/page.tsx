import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { PropertyClient } from "@/components/PropertyClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";
import { canViewProperty } from "@/lib/permissions";

export default async function PropertyPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      {canViewProperty(user) ? <PropertyClient /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
