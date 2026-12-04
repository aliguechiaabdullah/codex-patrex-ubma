import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { ApprovalsClient } from "@/components/ApprovalsClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function ApprovalsPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      {user.role === "DEPT_HEAD" ? <ApprovalsClient /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
