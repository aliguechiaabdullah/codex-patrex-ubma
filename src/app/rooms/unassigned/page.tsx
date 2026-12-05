import { RoomType } from "@prisma/client";
import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { RoomsListViewClient } from "@/components/RoomsListViewClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";
import { getUnassignedFacultyRooms } from "@/lib/services/rooms-navigation";

export default async function UnassignedRoomsPage({
  searchParams,
}: {
  searchParams: Promise<{
    semesterId?: string;
    buildingId?: string;
    date?: string;
    startTime?: string;
    endTime?: string;
    type?: string;
    availableOnly?: string;
  }>;
}) {
  const user = await requireAuthenticatedUser();
  const sp = await searchParams;
  const validType =
    sp.type && Object.values(RoomType).includes(sp.type as RoomType)
      ? (sp.type as RoomType)
      : "";

  const res = await getUnassignedFacultyRooms({
    user,
    semesterId: sp.semesterId || undefined,
    buildingId: sp.buildingId || undefined,
    date: sp.date || undefined,
    startTime: sp.startTime || undefined,
    endTime: sp.endTime || undefined,
    type: validType,
    availableOnly: sp.availableOnly === "true",
  });

  return (
    <AuthenticatedPage user={user}>
      {res.status === 403 ? (
        <AccessDeniedCard />
      ) : (
        <RoomsListViewClient
          mode="unassigned"
          initialData={res.data ?? null}
          initialStatus={res.status}
          initialError={res.message}
        />
      )}
    </AuthenticatedPage>
  );
}
