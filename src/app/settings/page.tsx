import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { SettingsClient } from "@/components/SettingsClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function SettingsPage() {
  const user = await requireAuthenticatedUser();
  const allowed =
    user.role === "RECTORATE" ||
    user.role === "FACULTY" ||
    user.role === "MAINTENANCE_MANAGER";
  return (
    <AuthenticatedPage user={user}>
      {allowed ? <SettingsClient /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
