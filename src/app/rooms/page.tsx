import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { RoomsDirectoryClient } from "@/components/RoomsDirectoryClient";

export default async function RoomsPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      <RoomsDirectoryClient user={user} />
    </AuthenticatedPage>
  );
}
