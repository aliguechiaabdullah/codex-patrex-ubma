import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { ReservationDetailClient } from "@/components/ReservationDetailClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";
import { prisma } from "@/lib/prisma";
import { canReadReservation } from "@/lib/permissions";

export default async function ReservationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuthenticatedUser();
  const { id } = await params;

  const reservation = await prisma.reservation.findUnique({
    where: { id },
    select: {
      requesterId: true,
      status: true,
      room: {
        select: {
          facultyId: true,
          responsibleUnitId: true,
          responsibleStaffId: true,
        },
      },
    },
  });

  const allowed = reservation ? canReadReservation(user, reservation) : user.role !== "RECTORATE";

  return (
    <AuthenticatedPage user={user}>
      {allowed ? <ReservationDetailClient reservationId={id} /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
