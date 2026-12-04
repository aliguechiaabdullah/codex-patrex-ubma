import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { ArbitrationClient } from "@/components/ArbitrationClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function ArbitrationPage() {
  const user = await requireAuthenticatedUser();
  const allowed =
    user.role === "DEPT_HEAD" ||
    user.role === "FACULTY" ||
    user.role === "FACULTY_ROOM_MANAGER" ||
    user.role === "RECTORATE";
  return (
    <AuthenticatedPage user={user}>
      {allowed ? <ArbitrationClient /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
