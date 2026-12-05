"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  CalendarDays,
  DoorOpen,
  FolderOpen,
  Landmark,
  Layers,
  Plus,
  Share2,
} from "lucide-react";
import { useI18n } from "./I18nProvider";
import { AccessDeniedCard } from "./AccessDeniedCard";
import { LiveCalendarClient } from "./LiveCalendarClient";
import { RoomsBreadcrumbs } from "./RoomsBreadcrumbs";
import {
  AlertBanner,
  Button,
  EmptyState,
  GlassModal,
  inputCls,
  labelCls,
  LoadingSkeleton,
  PageHeader,
  selectCls,
} from "./ui/Primitives";
import type { SessionUser } from "@/lib/permissions";
import type {
  DepartmentNavCard,
  SelectableSemester,
} from "@/lib/services/rooms-navigation";

export interface RoomsHubInitialData {
  semesters: SelectableSemester[];
  selectedSemester: SelectableSemester | null;
  departments: DepartmentNavCard[];
  unassignedCount: number | null;
  centralCount: number | null;
  canCreateRoom: boolean;
}

const ROOM_TYPES = [
  "AMPHITHEATER",
  "TD_TP",
  "TEACHING_LAB",
  "MEETING_ROOM",
  "VIDEOCONFERENCE",
  "SPORTS_SPACE",
];

const FACILITIES_LIST = [
  "projector",
  "whiteboard",
  "ac",
  "sound_system",
  "videoconf",
  "computers",
  "lab_benches",
  "wifi",
];

export function RoomsNavigationClient({
  user,
  initialData,
  initialStatus,
  initialError,
}: {
  user: SessionUser;
  initialData?: RoomsHubInitialData | null;
  initialStatus: number;
  initialError?: string;
}) {
  const { t, pickName } = useI18n();
  const router = useRouter();

  const [data, setData] = useState<RoomsHubInitialData | null>(initialData ?? null);
  const [status, setStatus] = useState<number>(initialStatus);
  const [errorMsg, setErrorMsg] = useState<string>(initialError || "");
  const [loading, setLoading] = useState(false);

  // Room creation modal (authorized register managers only)
  const [showCreate, setShowCreate] = useState(false);
  const [createError, setCreateError] = useState("");
  const [hierarchyBuildings, setHierarchyBuildings] = useState<
    Array<{
      id: string;
      code: string;
      name: string;
      blocks: Array<{ id: string; name: string; floors: Array<{ id: string; label: string }> }>;
    }>
  >([]);
  const [unitsForCreate, setUnitsForCreate] = useState<
    Array<{ id: string; code: string; name: string; nameEn: string; nameAr: string }>
  >([]);
  const [form, setForm] = useState({
    code: "",
    name: "",
    type: "TD_TP",
    buildingId: "",
    blockId: "",
    floorId: "",
    normalCapacity: 30,
    maxCapacity: 36,
    responsibleUnitId: "",
    facilities: ["projector", "whiteboard", "wifi"],
    wheelchairAccess: true,
    freeUseEligible: false,
  });

  if (user.role === "STUDENT") {
    return (
      <div className="space-y-5">
        <AlertBanner tone="info">
          <div className="font-bold text-sm">{t("roomsNav.studentBannerTitle")}</div>
          <p className="text-xs mt-1">{t("roomsNav.studentBannerBody")}</p>
        </AlertBanner>
        <LiveCalendarClient publicAnonymous userRole={user.role} />
      </div>
    );
  }

  async function handleSemesterChange(semesterId: string) {
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await fetch(
        `/api/rooms/navigation?semesterId=${encodeURIComponent(semesterId)}`
      );
      setStatus(res.status);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setErrorMsg(body.error || t("errors.forbidden"));
        return;
      }
      const next: RoomsHubInitialData = await res.json();
      setData(next);
      router.replace(`/rooms?semesterId=${encodeURIComponent(semesterId)}`);
    } finally {
      setLoading(false);
    }
  }

  async function openCreateModal() {
    setCreateError("");
    const [bRes, rRes] = await Promise.all([
      fetch("/api/buildings"),
      fetch("/api/rooms"),
    ]);
    if (bRes.ok) {
      const bd = await bRes.json();
      const bList = bd.buildings || [];
      setHierarchyBuildings(bList);
      if (bList.length > 0) {
        const firstB = bList[0];
        const firstBlk = firstB.blocks?.[0];
        const firstFlr = firstBlk?.floors?.[0];
        setForm((prev) => ({
          ...prev,
          buildingId: firstB.id,
          blockId: firstBlk?.id || "",
          floorId: firstFlr?.id || "",
        }));
      }
    }
    if (rRes.ok) {
      const rd = await rRes.json();
      setUnitsForCreate(rd.units || []);
    }
    setShowCreate(true);
  }

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    setCreateError("");
    const res = await fetch("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        responsibleUnitId: form.responsibleUnitId || null,
      }),
    });
    const out = await res.json();
    if (!res.ok) {
      setCreateError(out.error || "Erreur");
      return;
    }
    setShowCreate(false);
    if (data?.selectedSemester) {
      await handleSemesterChange(data.selectedSemester.id);
    } else {
      router.refresh();
    }
  }

  if (status === 403) {
    return <AccessDeniedCard />;
  }

  const selectedSemId = data?.selectedSemester?.id || "";
  const selectedBuilding = hierarchyBuildings.find((b) => b.id === form.buildingId);
  const selectedBlock = selectedBuilding?.blocks.find((bk) => bk.id === form.blockId);

  return (
    <div className="space-y-6">
      <RoomsBreadcrumbs
        items={[
          { label: t("roomsNav.breadcrumbRooms"), href: "/rooms" },
          { label: t("roomsNav.departmentsBreadcrumb") },
        ]}
      />

      <PageHeader
        title={t("roomsNav.departmentsTitle")}
        subtitle={t("roomsNav.departmentsSubtitle")}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {data && data.semesters.length > 0 && (
              <div className="flex items-center gap-2">
                <label
                  htmlFor="rooms-semester-select"
                  className="text-xs font-semibold text-[#4B5563] whitespace-nowrap"
                >
                  {t("roomsNav.semesterLabel")}
                </label>
                <select
                  id="rooms-semester-select"
                  value={selectedSemId}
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
            )}
            {data?.canCreateRoom && (
              <Button
                type="button"
                variant="primary"
                onClick={openCreateModal}
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t("rooms.newRoom")}</span>
              </Button>
            )}
          </div>
        }
      />

      <div className="flex items-center gap-2 text-xs text-[#4B5563] bg-[#F9FAFB] border border-[#E2E5EA] rounded-xl px-3.5 py-2.5">
        <CalendarDays className="w-4 h-4 text-[#047857] shrink-0" aria-hidden="true" />
        <span>{t("roomsNav.publishedOnlyHint")}</span>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : !data ? (
        <EmptyState message={errorMsg || t("common.noResults")} />
      ) : (
        <>
          {/* Department Cards Section */}
          {data.departments.length > 0 ? (
            <section aria-label={t("roomsNav.departmentsBreadcrumb")} className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold uppercase tracking-wider text-[#4B5563] flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#B91C1C]" aria-hidden="true" />
                  <span>{t("roomsNav.departmentsBreadcrumb")}</span>
                </h2>
                <span className="text-xs font-semibold text-[#6B7280] ltr-code">
                  {data.departments.length}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {data.departments.map((dept) => {
                  const href = selectedSemId
                    ? `/rooms/departments/${dept.id}?semesterId=${encodeURIComponent(selectedSemId)}`
                    : `/rooms/departments/${dept.id}`;

                  return (
                    <Link
                      key={dept.id}
                      href={href}
                      data-testid={`dept-card-${dept.code}`}
                      className="group surface-card rounded-xl p-4 sm:p-5 border border-[#E2E5EA] hover:border-[#B91C1C]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#047857] ui-transition flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-block text-xs font-bold text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] px-2 py-0.5 rounded ltr-code">
                            {dept.code}
                          </span>
                          <span className="text-[11px] font-medium text-[#6B7280] truncate">
                            {pickName(dept.faculty)}
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-[#111827] group-hover:text-[#B91C1C] ui-transition">
                          {pickName(dept)}
                        </h3>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E2E5EA] text-xs font-semibold">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]">
                          <DoorOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            {t("roomsNav.assignedRoomsCount").replace("{n}", String(dept.roomCount))}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F9FAFB] text-[#374151] border border-[#E2E5EA]">
                          <Building2 className="w-3.5 h-3.5 shrink-0 text-[#6B7280]" aria-hidden="true" />
                          <span>
                            {t("roomsNav.assignedBuildingsCount").replace(
                              "{n}",
                              String(dept.buildingCount)
                            )}
                          </span>
                        </span>
                        {dept.sharedRoomCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]">
                            <Share2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>
                              {t("roomsNav.sharedCount").replace(
                                "{n}",
                                String(dept.sharedRoomCount)
                              )}
                            </span>
                          </span>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          ) : (
            data.centralCount === null && <EmptyState message={t("roomsNav.emptyDepartments")} />
          )}

          {/* Other Rooms (Unassigned faculty rooms + Central rectorate rooms) */}
          {(data.unassignedCount !== null || data.centralCount !== null) && (
            <section aria-label={t("roomsNav.otherRoomsTitle")} className="space-y-3 pt-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#4B5563]">
                {t("roomsNav.otherRoomsTitle")}
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {data.unassignedCount !== null && (
                  <Link
                    href={
                      selectedSemId
                        ? `/rooms/unassigned?semesterId=${encodeURIComponent(selectedSemId)}`
                        : "/rooms/unassigned"
                    }
                    data-testid="other-rooms-unassigned"
                    className="group surface-card rounded-xl p-5 border border-[#E2E5EA] hover:border-[#047857] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#047857] ui-transition flex items-start justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="inline-flex items-center gap-2 text-sm font-bold text-[#111827] group-hover:text-[#047857] ui-transition">
                        <FolderOpen className="w-4 h-4 text-[#D97706] shrink-0" aria-hidden="true" />
                        <span>{t("roomsNav.unassignedTitle")}</span>
                      </div>
                      <p className="text-xs text-[#4B5563] leading-relaxed">
                        {t("roomsNav.unassignedDesc")}
                      </p>
                    </div>
                    <span className="shrink-0 px-3 py-1.5 rounded-lg bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A] text-xs font-bold whitespace-nowrap">
                      {t("roomsNav.assignedRoomsCount").replace("{n}", String(data.unassignedCount))}
                    </span>
                  </Link>
                )}

                {data.centralCount !== null && (
                  <Link
                    href="/rooms/central"
                    data-testid="other-rooms-central"
                    className="group surface-card rounded-xl p-5 border border-[#E2E5EA] hover:border-[#B91C1C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#047857] ui-transition flex items-start justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="inline-flex items-center gap-2 text-sm font-bold text-[#111827] group-hover:text-[#B91C1C] ui-transition">
                        <Landmark className="w-4 h-4 text-[#B91C1C] shrink-0" aria-hidden="true" />
                        <span>{t("roomsNav.centralTitle")}</span>
                      </div>
                      <p className="text-xs text-[#4B5563] leading-relaxed">
                        {t("roomsNav.centralDesc")}
                      </p>
                    </div>
                    <span className="shrink-0 px-3 py-1.5 rounded-lg bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA] text-xs font-bold whitespace-nowrap">
                      {t("roomsNav.assignedRoomsCount").replace("{n}", String(data.centralCount))}
                    </span>
                  </Link>
                )}
              </div>
            </section>
          )}
        </>
      )}

      {showCreate && (
        <GlassModal open={showCreate} onClose={() => setShowCreate(false)} title={t("rooms.newRoom")}>
          <form onSubmit={handleCreateRoom} className="space-y-4">
            {createError && <AlertBanner tone="error">{createError}</AlertBanner>}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>{t("rooms.code")}</label>
                <input
                  required
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  placeholder="INFO-TD-11"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>{t("rooms.type")}</label>
                <select
                  value={form.type}
                  onChange={(e) => setForm({ ...form, type: e.target.value })}
                  className={selectCls}
                >
                  {ROOM_TYPES.map((rt) => (
                    <option key={rt} value={rt}>
                      {t(`roomType.${rt}`)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className={labelCls}>{t("rooms.name")}</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Salle TD Informatique 11"
                className={inputCls}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>{t("common.building")}</label>
                <select
                  required
                  value={form.buildingId}
                  onChange={(e) => {
                    const b = hierarchyBuildings.find((x) => x.id === e.target.value);
                    const bk = b?.blocks[0];
                    const fl = bk?.floors[0];
                    setForm({
                      ...form,
                      buildingId: e.target.value,
                      blockId: bk?.id || "",
                      floorId: fl?.id || "",
                    });
                  }}
                  className={selectCls}
                >
                  {hierarchyBuildings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>{t("common.block")}</label>
                <select
                  required
                  value={form.blockId}
                  onChange={(e) => {
                    const bk = selectedBuilding?.blocks.find((x) => x.id === e.target.value);
                    setForm({
                      ...form,
                      blockId: e.target.value,
                      floorId: bk?.floors[0]?.id || "",
                    });
                  }}
                  className={selectCls}
                >
                  {selectedBuilding?.blocks.map((bk) => (
                    <option key={bk.id} value={bk.id}>
                      {bk.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>{t("common.floor")}</label>
                <select
                  required
                  value={form.floorId}
                  onChange={(e) => setForm({ ...form, floorId: e.target.value })}
                  className={selectCls}
                >
                  {selectedBlock?.floors.map((fl) => (
                    <option key={fl.id} value={fl.id}>
                      {fl.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>{t("common.normalCapacity")}</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={form.normalCapacity}
                  onChange={(e) => setForm({ ...form, normalCapacity: Number(e.target.value) })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>{t("common.maxCapacity")}</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={form.maxCapacity}
                  onChange={(e) => setForm({ ...form, maxCapacity: Number(e.target.value) })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>{t("common.unit")}</label>
                <select
                  value={form.responsibleUnitId}
                  onChange={(e) => setForm({ ...form, responsibleUnitId: e.target.value })}
                  className={selectCls}
                >
                  <option value="">{t("alloc.unallocated")}</option>
                  {unitsForCreate.map((u) => (
                    <option key={u.id} value={u.id}>
                      {pickName(u)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {FACILITIES_LIST.map((eq) => {
                const checked = form.facilities.includes(eq);
                return (
                  <label
                    key={eq}
                    className="inline-flex items-center gap-1.5 text-xs bg-[#F9FAFB] border border-[#E2E5EA] px-2.5 py-1 rounded-md cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setForm((prev) => ({
                          ...prev,
                          facilities: e.target.checked
                            ? [...prev.facilities, eq]
                            : prev.facilities.filter((x) => x !== eq),
                        }));
                      }}
                    />
                    <span>{t(`facility.${eq}`)}</span>
                  </label>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E5EA]">
              <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" variant="primary">
                {t("common.create")}
              </Button>
            </div>
          </form>
        </GlassModal>
      )}
    </div>
  );
}
