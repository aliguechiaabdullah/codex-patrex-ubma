import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { MaintenanceDetailClient } from "@/components/MaintenanceDetailClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";
import { prisma } from "@/lib/prisma";
import { canReadMaintenanceTicket } from "@/lib/permissions";

export default async function MaintenanceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuthenticatedUser();
  const { id } = await params;

  const ticket = await prisma.maintenanceTicket.findUnique({
    where: { id },
    select: {
      reporterId: true,
      room: {
        select: {
          facultyId: true,
          responsibleUnitId: true,
          responsibleStaffId: true,
        },
      },
    },
  });

  const allowed = ticket ? canReadMaintenanceTicket(user, ticket) : user.role !== "RECTORATE";

  return (
    <AuthenticatedPage user={user}>
      {allowed ? <MaintenanceDetailClient ticketId={id} /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
