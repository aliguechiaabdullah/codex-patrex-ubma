import { notFound } from "next/navigation";
import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { MaintenanceDetailClient } from "@/components/MaintenanceDetailClient";
import { prisma } from "@/lib/prisma";
import { canReadMaintenanceTicket } from "@/lib/permissions";

export default async function MaintenanceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuthenticatedUser();
  const { id } = await params;

  const ticket = await prisma.maintenanceTicket.findUnique({
    where: { id },
    select: {
      reporterId: true,
      assignedAgentId: true,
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

  if (!ticket || !canReadMaintenanceTicket(user, ticket)) {
    notFound();
  }

  return (
    <AuthenticatedPage user={user}>
      <MaintenanceDetailClient ticketId={id} />
    </AuthenticatedPage>
  );
}
