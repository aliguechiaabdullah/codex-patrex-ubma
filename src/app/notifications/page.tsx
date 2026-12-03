import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { NotificationsClient } from "@/components/NotificationsClient";

export default async function NotificationsPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      <NotificationsClient />
    </AuthenticatedPage>
  );
}
