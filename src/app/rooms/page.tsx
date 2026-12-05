import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { RoomsNavigationClient } from "@/components/RoomsNavigationClient";
import { getRoomsDepartmentsHub } from "@/lib/services/rooms-navigation";

export default async function RoomsPage({
  searchParams,
}: {
  searchParams: Promise<{ semesterId?: string }>;
}) {
  const user = await requireAuthenticatedUser();
  const sp = await searchParams;

  if (user.role === "STUDENT") {
    return (
      <AuthenticatedPage user={user}>
        <RoomsNavigationClient user={user} initialStatus={200} />
      </AuthenticatedPage>
    );
  }

  const res = await getRoomsDepartmentsHub(user, sp.semesterId || undefined);

  return (
    <AuthenticatedPage user={user}>
      <RoomsNavigationClient
        user={user}
        initialData={res.data ?? null}
        initialStatus={res.status}
        initialError={res.message}
      />
    </AuthenticatedPage>
  );
}
