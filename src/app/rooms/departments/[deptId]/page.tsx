import { AuthenticatedPage, requireAuthenticatedUser } from "@/components/AuthenticatedPage";
import { DepartmentBuildingsClient } from "@/components/DepartmentBuildingsClient";
import { AccessDeniedCard } from "@/components/AccessDeniedCard";
import { getDepartmentBuildings } from "@/lib/services/rooms-navigation";

export default async function DepartmentBuildingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ deptId: string }>;
  searchParams: Promise<{ semesterId?: string }>;
}) {
  const user = await requireAuthenticatedUser();
  const { deptId } = await params;
  const sp = await searchParams;

  const res = await getDepartmentBuildings(user, deptId, sp.semesterId || undefined);

  return (
    <AuthenticatedPage user={user}>
      {res.status === 403 ? (
        <AccessDeniedCard />
      ) : (
        <DepartmentBuildingsClient
          deptId={deptId}
          initialData={res.data ?? null}
          initialStatus={res.status}
          initialError={res.message}
        />
      )}
    </AuthenticatedPage>
  );
}
