import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { ReservationDetailClient } from "@/components/ReservationDetailClient";

export default async function ReservationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuthenticatedUser();
  const { id } = await params;
  return (
    <AuthenticatedPage user={user}>
      <ReservationDetailClient reservationId={id} />
    </AuthenticatedPage>
  );
}
