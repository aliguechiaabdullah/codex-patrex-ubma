import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { RoomDetailClient } from "@/components/RoomDetailClient";

export default async function RoomDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuthenticatedUser();
  const { id } = await params;
  return (
    <AuthenticatedPage user={user}>
      <RoomDetailClient roomId={id} />
    </AuthenticatedPage>
  );
}
