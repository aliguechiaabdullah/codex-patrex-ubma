import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { RoomsDirectoryClient } from "@/components/RoomsDirectoryClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function RoomsPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      {user.role === "RECTORATE" ? <AccessDeniedCard /> : <RoomsDirectoryClient user={user} />}
    </AuthenticatedPage>
  );
}
