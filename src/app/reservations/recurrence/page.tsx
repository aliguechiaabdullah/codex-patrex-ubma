import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { RecurrenceClient } from "@/components/RecurrenceClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function RecurrencePage() {
  const user = await requireAuthenticatedUser();
  const allowed = [
    "TEACHER",
    "DEPT_HEAD",
    "LAB_DIRECTOR",
    "FACULTY_ROOM_MANAGER",
    "FACULTY",
    "RECTORATE",
  ].includes(user.role);
  return (
    <AuthenticatedPage user={user}>
      {allowed ? <RecurrenceClient /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
