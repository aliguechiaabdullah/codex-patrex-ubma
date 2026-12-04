import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { InventoryClient } from "@/components/InventoryClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function InventoryPage() {
  const user = await requireAuthenticatedUser();
  const allowed =
    user.role === "RECTORATE" ||
    user.role === "FACULTY" ||
    user.role === "FACULTY_ROOM_MANAGER" ||
    user.role === "MAINTENANCE_MANAGER";

  return (
    <AuthenticatedPage user={user}>
      {allowed ? <InventoryClient /> : <AccessDeniedCard />}
    </AuthenticatedPage>
  );
}
