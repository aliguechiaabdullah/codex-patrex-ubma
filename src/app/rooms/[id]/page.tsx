import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { RoomDetailClient } from "@/components/RoomDetailClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function RoomDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuthenticatedUser();
  const { id } = await params;
  return (
    <AuthenticatedPage user={user}>
      {user.role === "RECTORATE" ? <AccessDeniedCard /> : <RoomDetailClient roomId={id} user={user} />}
    </AuthenticatedPage>
  );
}
