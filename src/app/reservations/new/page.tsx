import { Suspense } from "react";
import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { NewReservationClient } from "@/components/NewReservationClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";

export default async function NewReservationPage() {
  const user = await requireAuthenticatedUser();
  const canBook = [
    "TEACHER",
    "DEPT_HEAD",
    "LAB_DIRECTOR",
    "FACULTY_ROOM_MANAGER",
    "FACULTY",
    "RECTORATE",
  ].includes(user.role);
  return (
    <AuthenticatedPage user={user}>
      {canBook ? (
        <Suspense fallback={<div className="h-48 bg-white rounded-xl animate-pulse" />}>
          <NewReservationClient user={user} />
        </Suspense>
      ) : (
        <AccessDeniedCard />
      )}
    </AuthenticatedPage>
  );
}
