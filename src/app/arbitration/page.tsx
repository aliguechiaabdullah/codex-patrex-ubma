import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { ArbitrationClient } from "@/components/ArbitrationClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function ArbitrationPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      {user.role === "DEPT_HEAD" ? <ArbitrationClient /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
