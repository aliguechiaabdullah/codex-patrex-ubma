import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { ApprovalsClient } from "@/components/ApprovalsClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function ApprovalsPage() {
  const user = await requireAuthenticatedUser();
  const allowed =
    user.role === "DEPT_HEAD" ||
    user.role === "FACULTY_ROOM_MANAGER" ||
    user.role === "RECTORATE";
  return (
    <AuthenticatedPage user={user}>
      {allowed ? <ApprovalsClient /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
