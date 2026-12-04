import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { AllocationsClient } from "@/components/AllocationsClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function AllocationsPage() {
  const user = await requireAuthenticatedUser();
  const allowed =
    user.role === "FACULTY" ||
    user.role === "FACULTY_ROOM_MANAGER" ||
    user.role === "DEPT_HEAD" ||
    user.role === "RECTORATE";

  return (
    <AuthenticatedPage user={user}>
      {allowed ? <AllocationsClient userRole={user.role} userFacultyId={user.facultyId} /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
