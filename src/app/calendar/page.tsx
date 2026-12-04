import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { LiveCalendarClient } from "@/components/LiveCalendarClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function CalendarPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      {user.role === "RECTORATE" ? <AccessDeniedCard /> : <LiveCalendarClient />}
    </AuthenticatedPage>
  );
}
