import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { MaintenanceListClient } from "@/components/MaintenanceListClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function MaintenancePage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      {user.role === "RECTORATE" ? <AccessDeniedCard /> : <MaintenanceListClient userRole={user.role} />}
    </AuthenticatedPage>
  );
}
