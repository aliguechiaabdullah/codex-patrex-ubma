"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Accessibility,
  CalendarCheck,
  CalendarOff,
  CheckCircle2,
  Clock,
  FlaskConical,
  Lock,
  Monitor,
  Presentation,
  Projector,
  Snowflake,
  Users,
  Video,
  Volume2,
  Wifi,
  Wrench,
  XCircle,
} from "lucide-react";
import { useI18n } from "./I18nProvider";
import { AccessDeniedCard } from "./AccessDeniedCard";
import { RoomsBreadcrumbs, type BreadcrumbItem } from "./RoomsBreadcrumbs";
import {
  ButtonLink,
  compactInputCls,
  EmptyState,
  LoadingSkeleton,
  PageHeader,
  selectCls,
  SurfaceCard,
} from "./ui/Primitives";
import type {
  NavRoomCard,
  RoomNavAvailabilityStatus,
  SelectableSemester,
} from "@/lib/services/rooms-navigation";
import {
  DEFAULT_TIMETABLE_SLOTS,
  getTeachingSlots,
} from "@/lib/timetable-slots";

const ROOM_TYPES = [
  "AMPHITHEATER",
  "TD_TP",
  "TEACHING_LAB",
  "MEETING_ROOM",
  "VIDEOCONFERENCE",
  "SPORTS_SPACE",
];

function EquipmentIcon({ code, label }: { code: string; label: string }) {
  const iconCls = "w-3.5 h-3.5 shrink-0 text-[#4B5563]";
  let IconEl: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }> = Monitor;
  switch (code) {
    case "projector":
      IconEl = Projector;
      break;
    case "whiteboard":
      IconEl = Presentation;
      break;
    case "ac":
      IconEl = Snowflake;
      break;
    case "sound_system":
      IconEl = Volume2;
      break;
    case "videoconf":
      IconEl = Video;
      break;
    case "computers":
      IconEl = Monitor;
      break;
    case "lab_benches":
      IconEl = FlaskConical;
      break;
    case "wifi":
      IconEl = Wifi;
      break;
    default:
      IconEl = Monitor;
      break;
  }
  return (
    <span
      title={label}
      aria-label={label}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F9FAFB] border border-[#E2E5EA] text-[11px] font-medium text-[#374151]"
    >
      <IconEl className={iconCls} aria-hidden={true} />
      <span className="truncate max-w-[120px]">{label}</span>
    </span>
  );
}

function AvailabilityBadge({
  status,
  label,
}: {
  status: RoomNavAvailabilityStatus;
  label: string;
}) {
  switch (status) {
    case "AVAILABLE":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0] whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case "MAINTENANCE":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A] whitespace-nowrap">
          <Wrench className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case "HOLIDAY":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A] whitespace-nowrap">
          <CalendarOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case "CLOSED":
    case "OUTSIDE_DEPT_SLOT":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#F1F3F5] text-[#4B5563] border border-[#CBD2DC] whitespace-nowrap">
          <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case "BOOKED":
    case "INACTIVE":
    case "INVALID_TIME":
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA] whitespace-nowrap">
          <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
  }
}

export interface RoomsListInitialData {
  semesters?: SelectableSemester[];
  selectedSemester?: SelectableSemester | null;
  department?: {
    id: string;
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
    facultyId: string;
  };
  building?: {
    id: string;
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
  };
  buildings?: Array<{
    id: string;
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
  }>;
  filters: {
    buildingId?: string;
    date: string;
    startTime: string;
    endTime: string;
    type: string;
    availableOnly: boolean;
  };
  rooms: NavRoomCard[];
}

export function RoomsListViewClient({
  mode,
  deptId,
  buildingId,
  initialData,
  initialStatus,
  initialError,
}: {
  mode: "building" | "unassigned" | "central";
  deptId?: string;
  buildingId?: string;
  initialData?: RoomsListInitialData | null;
  initialStatus: number;
  initialError?: string;
}) {
  const { t, pickName } = useI18n();

  const [data, setData] = useState<RoomsListInitialData | null>(initialData ?? null);
  const [status, setStatus] = useState<number>(initialStatus);
  const [errorMsg, setErrorMsg] = useState<string>(initialError || "");
  const [loading, setLoading] = useState(false);

  const [semId, setSemId] = useState(initialData?.selectedSemester?.id || "");
  const [filterBuildingId, setFilterBuildingId] = useState(
    initialData?.filters.buildingId || ""
  );
  const [date, setDate] = useState(initialData?.filters.date || "");
  const [startTime, setStartTime] = useState(initialData?.filters.startTime || "08:00");
  const [endTime, setEndTime] = useState(initialData?.filters.endTime || "09:30");
  const [type, setType] = useState(initialData?.filters.type || "");
  const [availableOnly, setAvailableOnly] = useState(
    initialData?.filters.availableOnly || false
  );

  async function refreshFromServer(overrides?: {
    semesterId?: string;
    buildingId?: string;
    date?: string;
    startTime?: string;
    endTime?: string;
    type?: string;
    availableOnly?: boolean;
  }) {
    const nextSem = overrides?.semesterId ?? semId;
    const nextBld = overrides?.buildingId ?? filterBuildingId;
    const nextDate = overrides?.date ?? date;
    const nextStart = overrides?.startTime ?? startTime;
    const nextEnd = overrides?.endTime ?? endTime;
    const nextType = overrides?.type ?? type;
    const nextAvailOnly = overrides?.availableOnly ?? availableOnly;

    const qs = new URLSearchParams();
    if (nextSem && mode !== "central") qs.set("semesterId", nextSem);
    if (nextBld && mode !== "building") qs.set("buildingId", nextBld);
    if (nextDate) qs.set("date", nextDate);
    if (nextStart) qs.set("startTime", nextStart);
    if (nextEnd) qs.set("endTime", nextEnd);
    if (nextType) qs.set("type", nextType);
    if (nextAvailOnly) qs.set("availableOnly", "true");

    const apiPath =
      mode === "building"
        ? `/api/rooms/navigation/departments/${encodeURIComponent(deptId!)}/buildings/${encodeURIComponent(buildingId!)}`
        : mode === "unassigned"
          ? "/api/rooms/navigation/unassigned"
          : "/api/rooms/navigation/central";

    setLoading(true);
    setErrorMsg("");
    try {
      const res = await fetch(`${apiPath}?${qs.toString()}`);
      setStatus(res.status);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setErrorMsg(body.error || t("errors.forbidden"));
        return;
      }
      const next: RoomsListInitialData = await res.json();
      setData(next);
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

  const hubHref = semId ? `/rooms?semesterId=${encodeURIComponent(semId)}` : "/rooms";
  const breadcrumbs: BreadcrumbItem[] = (() => {
    if (mode === "building" && data.department && data.building) {
      const deptHref = semId
        ? `/rooms/departments/${data.department.id}?semesterId=${encodeURIComponent(semId)}`
        : `/rooms/departments/${data.department.id}`;
      const bldHref = semId
        ? `/rooms/departments/${data.department.id}/buildings/${data.building.id}?semesterId=${encodeURIComponent(semId)}`
        : `/rooms/departments/${data.department.id}/buildings/${data.building.id}`;
      return [
        { label: t("roomsNav.breadcrumbRooms"), href: hubHref },
        { label: t("roomsNav.departmentsBreadcrumb"), href: hubHref },
        { label: pickName(data.department), href: deptHref },
        { label: pickName(data.building), href: bldHref },
        { label: t("roomsNav.breadcrumbRooms") },
      ];
    }
    if (mode === "unassigned") {
      return [
        { label: t("roomsNav.breadcrumbRooms"), href: hubHref },
        { label: t("roomsNav.departmentsBreadcrumb"), href: hubHref },
        { label: t("roomsNav.unassignedTitle") },
      ];
    }
    return [
      { label: t("roomsNav.breadcrumbRooms"), href: "/rooms" },
      { label: t("roomsNav.departmentsBreadcrumb"), href: "/rooms" },
      { label: t("roomsNav.centralTitle") },
    ];
  })();

  const headerTitle =
    mode === "building" && data.building ? (
      <span className="flex flex-wrap items-center gap-2.5">
        <span className="inline-block text-xs font-bold text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] px-2 py-0.5 rounded ltr-code">
          {data.building.code}
        </span>
        <span>{pickName(data.building)}</span>
      </span>
    ) : mode === "unassigned" ? (
      t("roomsNav.unassignedTitle")
    ) : (
      t("roomsNav.centralTitle")
    );

  const headerSubtitle =
    mode === "building" && data.department
      ? `${pickName(data.department)} — ${t("roomsNav.buildingRoomsSubtitle")}`
      : mode === "unassigned"
        ? t("roomsNav.unassignedDesc")
        : t("roomsNav.centralDesc");

  return (
    <div className="space-y-6">
      <RoomsBreadcrumbs items={breadcrumbs} />

      <PageHeader
        title={headerTitle}
        subtitle={headerSubtitle}
        actions={
          data.semesters &&
          data.semesters.length > 0 && (
            <div className="flex items-center gap-2">
              <label
                htmlFor="rooms-list-semester"
                className="text-xs font-semibold text-[#4B5563] whitespace-nowrap"
              >
                {t("roomsNav.semesterLabel")}
              </label>
              <select
                id="rooms-list-semester"
                value={semId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSemId(val);
                  refreshFromServer({ semesterId: val });
                }}
                className={`${selectCls} min-w-[200px]`}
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

      {/* Server-evaluated date/time & room-type filter bar */}
      <SurfaceCard className="p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <div>
            <label
              htmlFor="filter-date"
              className="block text-[11px] font-semibold text-[#4B5563] mb-1"
            >
              {t("common.date")}
            </label>
            <input
              id="filter-date"
              type="date"
              value={date}
              onChange={(e) => {
                const val = e.target.value;
                setDate(val);
                refreshFromServer({ date: val });
              }}
              className={compactInputCls}
            />
          </div>

          <div>
            <label
              htmlFor="filter-start"
              className="block text-[11px] font-semibold text-[#4B5563] mb-1"
            >
              {t("common.startTime")}
            </label>
            <input
              id="filter-start"
              type="time"
              value={startTime}
              onChange={(e) => {
                const val = e.target.value;
                setStartTime(val);
                refreshFromServer({ startTime: val });
              }}
              className={compactInputCls}
            />
          </div>

          <div>
            <label
              htmlFor="filter-end"
              className="block text-[11px] font-semibold text-[#4B5563] mb-1"
            >
              {t("common.endTime")}
            </label>
            <input
              id="filter-end"
              type="time"
              value={endTime}
              onChange={(e) => {
                const val = e.target.value;
                setEndTime(val);
                refreshFromServer({ endTime: val });
              }}
              className={compactInputCls}
            />
          </div>

          <div>
            <label
              htmlFor="filter-room-type"
              className="block text-[11px] font-semibold text-[#4B5563] mb-1"
            >
              {t("rooms.type")}
            </label>
            <select
              id="filter-room-type"
              value={type}
              onChange={(e) => {
                const val = e.target.value;
                setType(val);
                refreshFromServer({ type: val });
              }}
              className={compactInputCls}
            >
              <option value="">{t("roomsNav.allTypes")}</option>
              {ROOM_TYPES.map((rt) => (
                <option key={rt} value={rt}>
                  {t(`roomType.${rt}`)}
                </option>
              ))}
            </select>
          </div>

          {mode !== "building" && data.buildings && (
            <div>
              <label
                htmlFor="filter-building"
                className="block text-[11px] font-semibold text-[#4B5563] mb-1"
              >
                {t("common.building")}
              </label>
              <select
                id="filter-building"
                value={filterBuildingId}
                onChange={(e) => {
                  const val = e.target.value;
                  setFilterBuildingId(val);
                  refreshFromServer({ buildingId: val });
                }}
                className={compactInputCls}
              >
                <option value="">{t("roomsNav.allBuildings")}</option>
                {data.buildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {pickName(b)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#374151] cursor-pointer">
              <input
                type="checkbox"
                checked={availableOnly}
                onChange={(e) => {
                  const val = e.target.checked;
                  setAvailableOnly(val);
                  refreshFromServer({ availableOnly: val });
                }}
                className="rounded border-[#CBD2DC] accent-[#047857]"
              />
              <span>{t("rooms.availableOnly")}</span>
            </label>
          </div>
        </div>

        {/* Fixed timetable slot presets */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#E2E5EA]">
          <span className="text-[11px] font-semibold text-[#4B5563]">
            {t("cal.slotsSelectedPeriod")}:
          </span>
          {getTeachingSlots(DEFAULT_TIMETABLE_SLOTS).map((slot) => {
            const active = startTime === slot.startTime && endTime === slot.endTime;
            return (
              <button
                key={slot.id}
                type="button"
                onClick={() => {
                  setStartTime(slot.startTime);
                  setEndTime(slot.endTime);
                  refreshFromServer({ startTime: slot.startTime, endTime: slot.endTime });
                }}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold border ui-transition cursor-pointer ltr-code ${
                  active
                    ? "bg-[var(--ubma-button)] text-white border-[var(--ubma-button-hover)]"
                    : "bg-[#F9FAFB] text-[#374151] border-[#E2E5EA] hover:bg-[#F1F3F5]"
                }`}
              >
                {slot.startTime}–{slot.endTime}
              </button>
            );
          })}
        </div>
      </SurfaceCard>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : data.rooms.length === 0 ? (
        <EmptyState message={t("roomsNav.emptyRooms")} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.rooms.map((room) => {
            const availLabel = t(`roomsNav.avail.${room.availability.status}`);
            const reasonText = room.availability.code
              ? `${t(`roomsNav.reason.${room.availability.code}`)}${
                  room.availability.detail ? ` (${room.availability.detail})` : ""
                }`
              : room.availability.reason || "";

            return (
              <SurfaceCard
                key={room.id}
                data-testid={`room-card-${room.code}`}
                className="p-4 sm:p-5 flex flex-col justify-between gap-4 border border-[#E2E5EA] hover:border-[#B91C1C]/40 ui-transition"
              >
                <div className="space-y-3">
                  {/* Top row: Code + Availability */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="inline-block text-xs font-bold text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] px-2 py-0.5 rounded ltr-code">
                        {room.code}
                      </span>
                      <span className="inline-block text-[11px] font-semibold text-[#374151] bg-[#F1F3F5] border border-[#E2E5EA] px-2 py-0.5 rounded">
                        {t(`roomType.${room.type}`)}
                      </span>
                    </div>
                    <AvailabilityBadge
                      status={room.availability.status}
                      label={availLabel}
                    />
                  </div>

                  {/* Room Title + Location */}
                  <div>
                    <h2 className="text-base font-bold text-[#111827] truncate">
                      <Link
                        href={`/rooms/${room.id}`}
                        className="hover:text-[#B91C1C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#047857] rounded"
                      >
                        {pickName(room)}
                      </Link>
                    </h2>
                    <p className="text-xs text-[#6B7280] mt-0.5 truncate">
                      {pickName(room.building)} · {room.block.name} · {room.floor.label}
                    </p>
                  </div>

                  {/* Nominal + Exam Capacity */}
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F9FAFB] border border-[#E2E5EA] font-semibold text-[#111827]">
                      <Users className="w-3.5 h-3.5 text-[#6B7280]" aria-hidden="true" />
                      <span>
                        {t("roomsNav.nominalCapacity")}:{" "}
                        <span className="ltr-code">{room.normalCapacity}</span>
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F9FAFB] border border-[#E2E5EA] font-semibold text-[#374151]">
                      <span>
                        {t("roomsNav.examCapacity")}:{" "}
                        <span className="ltr-code">{room.examCapacity}</span>
                      </span>
                    </span>
                    {room.wheelchairAccess && (
                      <span
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0] font-semibold"
                        title={t("common.wheelchairAccess")}
                      >
                        <Accessibility className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>PMR</span>
                      </span>
                    )}
                  </div>

                  {/* Equipment Icons */}
                  {room.facilities.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {room.facilities.map((eq) => (
                        <EquipmentIcon key={eq} code={eq} label={t(`facility.${eq}`)} />
                      ))}
                    </div>
                  )}

                  {/* Shared room: strictly show ONLY this department's weekly slots */}
                  {room.isSharedForDept && room.deptSharedSlots.length > 0 && (
                    <div
                      className="p-2.5 rounded-lg bg-[#ECFDF5]/60 border border-[#A7F3D0] space-y-1.5"
                      data-testid={`shared-slots-${room.code}`}
                    >
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#065F46]">
                        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{t("roomsNav.sharedDeptSlotsLabel")}</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {room.deptSharedSlots.map((slot) => (
                          <span
                            key={slot.id}
                            className="inline-block px-2 py-0.5 rounded bg-white border border-[#A7F3D0] text-[11px] font-semibold text-[#065F46] ltr-code"
                          >
                            {t(`weekday.short.${slot.dayOfWeek}`)} {slot.startTime}–
                            {slot.endTime}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Explicit Server Rule Reason if Unavailable */}
                  {!room.availability.available && reasonText && (
                    <p className="text-[11px] font-medium text-[#4B5563] bg-[#F9FAFB] border border-[#E2E5EA] rounded-lg px-2.5 py-1.5">
                      {reasonText}
                    </p>
                  )}
                </div>

                {/* Footer Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E2E5EA]">
                  <Link
                    href={`/rooms/${room.id}`}
                    className="flex-1 min-w-[110px] min-h-[38px] inline-flex items-center justify-center px-3 py-1.5 rounded-lg border border-[#CBD2DC] bg-white hover:bg-[#F9FAFB] text-xs font-semibold text-[#111827] ui-transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#047857]"
                  >
                    {t("roomsNav.viewSheet")}
                  </Link>
                  {room.canBookThisRoom && (
                    <ButtonLink
                      href={`/reservations/new?roomId=${encodeURIComponent(room.id)}&date=${encodeURIComponent(date)}&start=${encodeURIComponent(startTime)}&end=${encodeURIComponent(endTime)}`}
                      variant="primary"
                      size="sm"
                    >
                      <CalendarCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{t("roomsNav.quickReserve")}</span>
                    </ButtonLink>
                  )}
                </div>
              </SurfaceCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
