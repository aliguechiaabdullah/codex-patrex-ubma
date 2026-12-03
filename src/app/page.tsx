import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { DashboardClient } from "@/components/DashboardClient";

export default async function HomePage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      <DashboardClient user={user} />
    </AuthenticatedPage>
  );
}
