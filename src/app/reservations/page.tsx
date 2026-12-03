import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { MyReservationsClient } from "@/components/MyReservationsClient";

export default async function ReservationsPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      <MyReservationsClient isStudent={user.role === "STUDENT"} />
    </AuthenticatedPage>
  );
}
