import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { SettingsClient } from "@/components/SettingsClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";
import { canEditPrioritySettings } from "@/lib/permissions";

export default async function SettingsPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      {canEditPrioritySettings(user) ? <SettingsClient /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
