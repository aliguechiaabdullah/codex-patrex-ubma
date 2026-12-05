import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { MyReservationsClient } from "@/components/MyReservationsClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function ReservationsPage() {
  const user = await requireAuthenticatedUser();
  const canHaveMyBookings = ["TEACHER", "DEPT_HEAD", "LAB_DIRECTOR"].includes(user.role);
  return (
    <AuthenticatedPage user={user}>
      {canHaveMyBookings ? (
        <MyReservationsClient isStudent={false} />
      ) : (
        <AccessDeniedCard />
      )}
    </AuthenticatedPage>
  );
}
