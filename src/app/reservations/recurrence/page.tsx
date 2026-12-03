import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { RecurrenceClient } from "@/components/RecurrenceClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function RecurrencePage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      {user.role === "STUDENT" ? <AccessDeniedCard /> : <RecurrenceClient />}
    </AuthenticatedPage>
  );
}
