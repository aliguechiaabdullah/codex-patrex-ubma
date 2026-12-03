import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { ApprovalsClient } from "@/components/ApprovalsClient";
import { isStaffRole } from "@/lib/permissions";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function ApprovalsPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      {isStaffRole(user.role) ? <ApprovalsClient /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
