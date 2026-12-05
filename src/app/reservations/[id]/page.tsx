import { notFound } from "next/navigation";
import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { ReservationDetailClient } from "@/components/ReservationDetailClient";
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
          ownerScope: true,
          facultyId: true,
          responsibleUnitId: true,
          responsibleStaffId: true,
        },
      },
    },
  });

  if (!reservation || !canReadReservation(user, reservation)) {
    notFound();
  }

  return (
    <AuthenticatedPage user={user}>
      <ReservationDetailClient reservationId={id} />
    </AuthenticatedPage>
  );
}
