"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, DoorOpen, Share2 } from "lucide-react";
import { useI18n } from "./I18nProvider";
import { AccessDeniedCard } from "./AccessDeniedCard";
import { RoomsBreadcrumbs } from "./RoomsBreadcrumbs";
import {
  EmptyState,
  LoadingSkeleton,
  PageHeader,
  selectCls,
} from "./ui/Primitives";
import type { BuildingNavCard, SelectableSemester } from "@/lib/services/rooms-navigation";

export interface DepartmentBuildingsInitialData {
  semesters: SelectableSemester[];
  selectedSemester: SelectableSemester | null;
  department: {
    id: string;
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
    facultyId: string;
    faculty: {
      id: string;
      code: string;
      name: string;
      nameEn: string;
      nameAr: string;
    };
  };
  buildings: BuildingNavCard[];
}

export function DepartmentBuildingsClient({
  deptId,
  initialData,
  initialStatus,
  initialError,
}: {
  deptId: string;
  initialData?: DepartmentBuildingsInitialData | null;
  initialStatus: number;
  initialError?: string;
}) {
  const { t, pickName } = useI18n();
  const router = useRouter();

  const [data, setData] = useState<DepartmentBuildingsInitialData | null>(initialData ?? null);
  const [status, setStatus] = useState<number>(initialStatus);
  const [errorMsg, setErrorMsg] = useState<string>(initialError || "");
  const [loading, setLoading] = useState(false);

  async function handleSemesterChange(semesterId: string) {
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await fetch(
        `/api/rooms/navigation/departments/${encodeURIComponent(deptId)}?semesterId=${encodeURIComponent(semesterId)}`
      );
      setStatus(res.status);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setErrorMsg(body.error || t("errors.forbidden"));
        return;
      }
      const next: DepartmentBuildingsInitialData = await res.json();
      setData(next);
      router.replace(
        `/rooms/departments/${encodeURIComponent(deptId)}?semesterId=${encodeURIComponent(semesterId)}`
      );
    } finally {
      setLoading(false);
    }
  }

  if (status === 403) {
    return <AccessDeniedCard />;
  }

  if (!data) {
    return <EmptyState message={errorMsg || t("common.noResults")} />;
  }

  const semId = data.selectedSemester?.id || "";
  const deptHref = semId
    ? `/rooms/departments/${data.department.id}?semesterId=${encodeURIComponent(semId)}`
    : `/rooms/departments/${data.department.id}`;
  const hubHref = semId ? `/rooms?semesterId=${encodeURIComponent(semId)}` : "/rooms";

  return (
    <div className="space-y-6">
      <RoomsBreadcrumbs
        items={[
          { label: t("roomsNav.breadcrumbRooms"), href: hubHref },
          { label: t("roomsNav.departmentsBreadcrumb"), href: hubHref },
          { label: pickName(data.department), href: deptHref },
          { label: t("roomsNav.buildingsBreadcrumb") },
        ]}
      />

      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            <span className="inline-block text-xs font-bold text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] px-2 py-0.5 rounded ltr-code">
              {data.department.code}
            </span>
            <span>{pickName(data.department)}</span>
          </span>
        }
        subtitle={`${pickName(data.department.faculty)} — ${t("roomsNav.deptBuildingsSubtitle")}`}
        actions={
          data.semesters.length > 0 && (
            <div className="flex items-center gap-2">
              <label
                htmlFor="dept-semester-select"
                className="text-xs font-semibold text-[#4B5563] whitespace-nowrap"
              >
                {t("roomsNav.semesterLabel")}
              </label>
              <select
                id="dept-semester-select"
                value={semId}
                onChange={(e) => handleSemesterChange(e.target.value)}
                className={`${selectCls} min-w-[210px]`}
              >
                {data.semesters.map((s) => (
                  <option key={s.id} value={s.id}>
                    {pickName(s)}
                  </option>
                ))}
              </select>
            </div>
          )
        }
      />

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : data.buildings.length === 0 ? (
        <EmptyState message={t("roomsNav.emptyBuildings")} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.buildings.map((bld) => {
            const href = semId
              ? `/rooms/departments/${data.department.id}/buildings/${bld.id}?semesterId=${encodeURIComponent(semId)}`
              : `/rooms/departments/${data.department.id}/buildings/${bld.id}`;

            return (
              <Link
                key={bld.id}
                href={href}
                data-testid={`building-card-${bld.code}`}
                className="group surface-card rounded-xl p-4 sm:p-5 border border-[#E2E5EA] hover:border-[#B91C1C]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#047857] ui-transition flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-block text-xs font-bold text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] px-2 py-0.5 rounded ltr-code">
                      {bld.code}
                    </span>
                    <Building2
                      className="w-4 h-4 text-[#6B7280] group-hover:text-[#B91C1C] shrink-0 ui-transition"
                      aria-hidden="true"
                    />
                  </div>
                  <h2 className="text-base font-bold text-[#111827] group-hover:text-[#B91C1C] ui-transition">
                    {pickName(bld)}
                  </h2>
                  {bld.faculty && (
                    <p className="text-xs text-[#6B7280] truncate">{pickName(bld.faculty)}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E2E5EA] text-xs font-semibold">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]">
                    <DoorOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {t("roomsNav.assignedRoomsCount").replace("{n}", String(bld.roomCount))}
                    </span>
                  </span>
                  {bld.sharedRoomCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]">
                      <Share2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>
                        {t("roomsNav.sharedCount").replace("{n}", String(bld.sharedRoomCount))}
                      </span>
                    </span>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
