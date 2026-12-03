import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { ArbitrationClient } from "@/components/ArbitrationClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function ArbitrationPage() {
  const user = await requireAuthenticatedUser();
  const allowed = ["DEPT_HEAD", "FACULTY", "RECTORATE"].includes(user.role);
  return (
    <AuthenticatedPage user={user}>
      {allowed ? <ArbitrationClient /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
