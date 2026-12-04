import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { LiveCalendarClient } from "@/components/LiveCalendarClient";

export default async function CalendarPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      <LiveCalendarClient userId={user.id} userRole={user.role} />
    </AuthenticatedPage>
  );
}
