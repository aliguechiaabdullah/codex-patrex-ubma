import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { MaintenanceDetailClient } from "@/components/MaintenanceDetailClient";

export default async function MaintenanceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuthenticatedUser();
  const { id } = await params;
  return (
    <AuthenticatedPage user={user}>
      <MaintenanceDetailClient ticketId={id} />
    </AuthenticatedPage>
  );
}
