import { RoomType } from "@prisma/client";
import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { RoomsListViewClient } from "@/components/RoomsListViewClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";
import { getDepartmentBuildingRooms } from "@/lib/services/rooms-navigation";

export default async function BuildingRoomsPage({
  params,
  searchParams,
}: {
  params: Promise<{ deptId: string; buildingId: string }>;
  searchParams: Promise<{
    semesterId?: string;
    date?: string;
    startTime?: string;
    endTime?: string;
    type?: string;
    availableOnly?: string;
  }>;
}) {
  const user = await requireAuthenticatedUser();
  const { deptId, buildingId } = await params;
  const sp = await searchParams;
  const validType =
    sp.type && Object.values(RoomType).includes(sp.type as RoomType)
      ? (sp.type as RoomType)
      : "";

  const res = await getDepartmentBuildingRooms({
    user,
    deptId,
    buildingId,
    semesterId: sp.semesterId || undefined,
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
          mode="building"
          deptId={deptId}
          buildingId={buildingId}
          initialData={res.data ?? null}
          initialStatus={res.status}
          initialError={res.message}
        />
      )}
    </AuthenticatedPage>
  );
}
