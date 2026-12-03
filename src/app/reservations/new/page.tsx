import { Suspense } from "react";
import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { NewReservationClient } from "@/components/NewReservationClient";

export default async function NewReservationPage() {
  const user = await requireAuthenticatedUser();
  return (
    <AuthenticatedPage user={user}>
      <Suspense fallback={<div className="h-48 bg-white rounded-xl animate-pulse" />}>
        <NewReservationClient user={user} />
      </Suspense>
    </AuthenticatedPage>
  );
}
