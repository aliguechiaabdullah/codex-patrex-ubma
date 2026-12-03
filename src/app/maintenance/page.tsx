import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { MaintenanceListClient } from "@/components/MaintenanceListClient";

export default async function MaintenancePage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      <MaintenanceListClient />
    </AuthenticatedPage>
  );
}
