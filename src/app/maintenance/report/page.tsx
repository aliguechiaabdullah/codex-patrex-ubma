import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { ReportFaultClient } from "@/components/ReportFaultClient";

export default async function ReportFaultPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      <ReportFaultClient />
    </AuthenticatedPage>
  );
}
