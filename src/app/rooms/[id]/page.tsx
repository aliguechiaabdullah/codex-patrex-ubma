import { notFound } from "next/navigation";
import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { RoomDetailClient } from "@/components/RoomDetailClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";
import { prisma } from "@/lib/prisma";
import { canAccessOrBookRoom, logSecurityAudit, resolveUserScope } from "@/lib/policy";

export default async function RoomDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuthenticatedUser();
  const { id } = await params;

  if (user.role === "STUDENT") {
    return (
      <AuthenticatedPage user={user}>
        <AccessDeniedCard />
      </AuthenticatedPage>
    );
  }

  const [room, scope] = await Promise.all([
    prisma.room.findUnique({
      where: { id },
      select: { id: true, ownerScope: true, facultyId: true, responsibleUnitId: true, type: true, status: true },
    }),
    resolveUserScope(user),
  ]);

  if (!room || room.status === "INACTIVE") {
    notFound();
  }

  const access = await canAccessOrBookRoom(scope, room);
  if (!access.allowed) {
    await logSecurityAudit({
      actorId: user.id,
      action: "ACCESS_DENIED",
      entityType: "RoomPage",
      entityId: room.id,
      scopeSummary: `${user.role}:${scope.facultyId ?? "none"}`,
      reason: access.reason,
    });
    notFound();
  }

  return (
    <AuthenticatedPage user={user}>
      <RoomDetailClient roomId={id} user={user} />
    </AuthenticatedPage>
  );
}
