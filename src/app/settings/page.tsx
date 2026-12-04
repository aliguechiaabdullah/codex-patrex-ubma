import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function SettingsPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      <AccessDeniedCard />
    </AuthenticatedPage>
  );
}
