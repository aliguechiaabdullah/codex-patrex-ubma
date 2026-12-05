"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  CalendarOff,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Lock,
  Radio,
  Sparkles,
  Wrench,
  XCircle,
} from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";
import {
  AlertBanner,
  Button,
  ButtonLink,
  GlassModal,
  PageHeader,
  SegmentedControl,
  SurfaceCard,
  selectCls,
} from "./ui/Primitives";
import {
  DEFAULT_TIMETABLE_SLOTS,
  formatDateDDMMYYYY,
  getWeekdayIndexAlgiers,
  type TimetableGridSlot,
} from "@/lib/timetable-slots";
import type { UserRole } from "@prisma/client";

type ViewMode = "day" | "week" | "month";

interface CalendarRoom {
  id: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  ownerScope: string;
  facultyId: string | null;
  buildingId?: string;
  normalCapacity: number;
  examCapacity: number;
}

interface CalendarEvent {
  id: string;
  kind: "RESERVATION" | "OCCUPIED_SLOT";
  referenceCode?: string;
  roomId: string;
  startTime: string;
  endTime: string;
  purpose?: string | null;
  usageType: string;
  isEmd?: boolean;
  status?: string;
  usageStatus: "USED" | "NOT_USED" | "UNKNOWN";
  sourceSystem?: string;
  requesterName?: string | null;
  isOwn?: boolean;
  anonymized?: boolean;
}

interface CalendarMaintenance {
  id: string;
  ticketNumber?: string;
  roomId: string;
  description?: string;
  status: string;
  urgency?: string;
  isBlocking?: boolean;
  scheduledStart: string;
  scheduledEnd: string;
}

interface AcademicEntry {
  id: string;
  title: string;
  titleEn: string;
  titleAr: string;
  type: string;
  startDate: string;
  endDate: string;
  facultyId?: string | null;
}

interface CalendarSemester {
  id: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  startDate: string;
  endDate: string;
  status: string;
}

interface BuildingSchedRow {
  buildingId: string;
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
  isClosed: boolean;
}

interface ScheduleExceptionRow {
  roomId: string | null;
  buildingId: string | null;
  facultyId: string | null;
  date: string;
  isClosed: boolean;
  reason?: string | null;
}

interface DerogationRow {
  facultyId: string;
  buildingId: string | null;
  roomId: string | null;
  date: string;
}

const USAGE_COLORS: Record<string, string> = {
  REGULAR_CLASS: "bg-[#F8FAFC] border-[#CBD5E1] text-[#111827]",
  EXAM: "bg-[#FEF2F2] border-[#FECACA] text-[#7F1D1D]",
  DEFENSE: "bg-[#F0F9FF] border-[#BAE6FD] text-[#075985]",
  EVENT: "bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]",
  MEETING: "bg-[#FFFBEB] border-[#FDE68A] text-[#78350F]",
  FREE_USE: "bg-[#F1F3F5] border-[#CBD2DC] text-[#374151]",
  EXTERNAL_RENTAL: "bg-[#F0FDFA] border-[#99F6E4] text-[#115E59]",
};

function dateKeyAlgiers(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function startOfDayAlgiers(d: Date): Date {
  return new Date(`${dateKeyAlgiers(d)}T00:00:00+01:00`);
}

function addDays(d: Date, n: number): Date {
  const next = new Date(d);
  next.setUTCDate(next.getUTCDate() + n);
  return next;
}

function timeHHMMAlgiers(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Algiers",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export function LiveCalendarClient({
  publicAnonymous = false,
  userRole,
}: {
  publicAnonymous?: boolean;
  userId?: string;
  userRole?: UserRole;
}) {
  const { t, pickName } = useI18n();
  const [view, setView] = useState<ViewMode>("week");
  const [anchorDate, setAnchorDate] = useState<Date>(() => startOfDayAlgiers(new Date()));
  const [roomId, setRoomId] = useState("");
  const [usageFilter, setUsageFilter] = useState("");
  const [semesterId, setSemesterId] = useState("");

  const [timetableSlots, setTimetableSlots] =
    useState<TimetableGridSlot[]>(DEFAULT_TIMETABLE_SLOTS);
  const [semesters, setSemesters] = useState<CalendarSemester[]>([]);
  const [activeSemester, setActiveSemester] = useState<CalendarSemester | null>(null);
  const [openingDefaults, setOpeningDefaults] = useState<{
    openingHour: string;
    closingHour: string;
    closedDays: number[];
  }>({ openingHour: "07:30", closingHour: "18:30", closedDays: [5, 6] });
  const [buildingSchedules, setBuildingSchedules] = useState<BuildingSchedRow[]>([]);
  const [scheduleExceptions, setScheduleExceptions] = useState<ScheduleExceptionRow[]>([]);
  const [derogations, setDerogations] = useState<DerogationRow[]>([]);

  const [rooms, setRooms] = useState<CalendarRoom[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [maintenances, setMaintenances] = useState<CalendarMaintenance[]>([]);
  const [holidays, setHolidays] = useState<AcademicEntry[]>([]);
  const [campusNowIso, setCampusNowIso] = useState<string>(new Date().toISOString());

  const [sseConnected, setSseConnected] = useState(false);
  const [selected, setSelected] = useState<
    | { kind: "res"; item: CalendarEvent }
    | { kind: "maint"; item: CalendarMaintenance }
    | null
  >(null);

  const windowRange = useMemo(() => {
    const anchorKey = dateKeyAlgiers(anchorDate);
    const anchorDow = getWeekdayIndexAlgiers(anchorKey);
    const start =
      view === "day"
        ? anchorDate
        : view === "week"
          ? addDays(anchorDate, -anchorDow)
          : new Date(`${anchorKey.slice(0, 7)}-01T00:00:00+01:00`);
    const daysCount = view === "day" ? 1 : view === "week" ? 7 : 30;
    const end = addDays(start, daysCount);
    const days: Date[] = [];
    for (let i = 0; i < daysCount; i++) days.push(addDays(start, i));
    return { start, end, days };
  }, [anchorDate, view]);

  const loadCalendar = useCallback(async () => {
    const qs = new URLSearchParams({
      from: windowRange.start.toISOString(),
      to: windowRange.end.toISOString(),
    });
    if (roomId) qs.set("roomId", roomId);
    if (semesterId) qs.set("semesterId", semesterId);

    const endpoint = publicAnonymous ? "/api/calendar/public" : "/api/calendar";
    const res = await fetch(`${endpoint}?${qs.toString()}`);
    if (!res.ok) return;
    const data = await res.json();
    if (Array.isArray(data.timetableSlots) && data.timetableSlots.length > 0) {
      setTimetableSlots(data.timetableSlots);
    }
    if (Array.isArray(data.semesters)) setSemesters(data.semesters);
    setActiveSemester(data.activeSemester ?? null);
    if (data.openingDefaults) setOpeningDefaults(data.openingDefaults);
    setBuildingSchedules(data.buildingSchedules || []);
    setScheduleExceptions(data.scheduleExceptions || []);
    setDerogations(data.derogations || []);
    setRooms(data.rooms || []);
    setEvents(data.events || []);
    setMaintenances(data.maintenance || data.maintenanceBlocks || []);
    setHolidays(data.academicCalendar || []);
    if (data.campusNow) setCampusNowIso(data.campusNow);
  }, [windowRange.start, windowRange.end, roomId, semesterId, publicAnonymous]);

  useEffect(() => {
    void loadCalendar();
  }, [loadCalendar]);

  useEffect(() => {
    if (publicAnonymous) return;
    const es = new EventSource("/api/events");
    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);
    es.onmessage = () => {
      void loadCalendar();
    };
    return () => es.close();
  }, [loadCalendar, publicAnonymous]);

  const roomMap = useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);
  const selectedRoom = roomId ? roomMap.get(roomId) ?? null : null;

  const visibleEvents = useMemo(() => {
    return events.filter((e) => {
      if (usageFilter && e.usageStatus !== usageFilter) return false;
      if (e.usageType === "REGULAR_CLASS" && activeSemester) {
        const dk = dateKeyAlgiers(new Date(e.startTime));
        if (dk < activeSemester.startDate || dk > activeSemester.endDate) return false;
      }
      return true;
    });
  }, [events, usageFilter, activeSemester]);

  const orderedGridRows = useMemo(
    () => [...timetableSlots].filter((s) => s.isActive).sort((a, b) => a.slotOrder - b.slotOrder),
    [timetableSlots]
  );

  function evaluateDayRule(dk: string) {
    const dow = getWeekdayIndexAlgiers(dk);
    const inSemester = activeSemester
      ? dk >= activeSemester.startDate && dk <= activeSemester.endDate
      : true;

    const matchedExceptions = scheduleExceptions.filter((e) => {
      if (e.date !== dk) return false;
      if (!selectedRoom) return true;
      return (
        e.roomId === selectedRoom.id ||
        e.buildingId === selectedRoom.buildingId ||
        (selectedRoom.facultyId && e.facultyId === selectedRoom.facultyId)
      );
    });
    const openOverride = matchedExceptions.find((e) => e.isClosed === false);
    const closeOverride = matchedExceptions.find((e) => e.isClosed === true);

    const holiday = holidays.find(
      (h) =>
        (h.type === "HOLIDAY" || h.type === "VACATION") &&
        h.startDate <= dk &&
        h.endDate >= dk &&
        (!selectedRoom || !h.facultyId || h.facultyId === selectedRoom.facultyId)
    );
    const hasDerogation = derogations.some(
      (d) =>
        d.date === dk &&
        (!selectedRoom || !selectedRoom.facultyId || d.facultyId === selectedRoom.facultyId)
    );

    const bSched = selectedRoom?.buildingId
      ? buildingSchedules.find(
          (b) => b.buildingId === selectedRoom.buildingId && b.dayOfWeek === dow
        )
      : undefined;
    const isBuildingClosed = bSched
      ? bSched.isClosed
      : openingDefaults.closedDays.includes(dow);

    const isHolidayBlocked = Boolean(holiday && !hasDerogation && !openOverride);
    const isClosedDay =
      Boolean(closeOverride) ||
      isHolidayBlocked ||
      (isBuildingClosed && !openOverride);

    return {
      dk,
      dow,
      inSemester,
      isClosedDay,
      isHolidayBlocked,
      hasOverride: Boolean(openOverride || hasDerogation),
      holidayTitle: holiday
        ? pickName({ name: holiday.title, nameEn: holiday.titleEn, nameAr: holiday.titleAr })
        : null,
      openTime: bSched?.openTime ?? openingDefaults.openingHour,
      closeTime: bSched?.closeTime ?? openingDefaults.closingHour,
    };
  }

  const windowFullyOutOfSemester = useMemo(() => {
    if (!activeSemester) return false;
    return windowRange.days.every((d) => {
      const dk = dateKeyAlgiers(d);
      return dk < activeSemester.startDate || dk > activeSemester.endDate;
    });
  }, [windowRange.days, activeSemester]);

  function getEventsForDayAndSlot(dk: string, slot: TimetableGridSlot, rowIndex: number) {
    const slotEvents = visibleEvents.filter((ev) => {
      if (dateKeyAlgiers(new Date(ev.startTime)) !== dk) return false;
      const st = timeHHMMAlgiers(ev.startTime);
      const et = timeHHMMAlgiers(ev.endTime);
      // Exact slot match or first teaching slot overlapping event
      if (st === slot.startTime && et === slot.endTime) return true;
      if (st >= slot.startTime && st < slot.endTime) return true;
      // If event started before earliest teaching slot, render once in row 0
      if (rowIndex === 0 && st < slot.startTime && et > slot.startTime) return true;
      return false;
    });

    const slotMaint = maintenances.filter((m) => {
      if (!m.scheduledStart || dateKeyAlgiers(new Date(m.scheduledStart)) !== dk) return false;
      const st = timeHHMMAlgiers(m.scheduledStart);
      const et = timeHHMMAlgiers(m.scheduledEnd);
      return st < slot.endTime && et > slot.startTime;
    });

    return { slotEvents, slotMaint };
  }

  function getOffGridLegacyEvents(dk: string) {
    // Also surface any class whose startTime >= timetable end boundary (>= 17:30) or legacy unhandled window cleanly
    const lastEnd =
      orderedGridRows[orderedGridRows.length - 1]?.endTime ?? "17:30";
    return visibleEvents.filter((ev) => {
      if (dateKeyAlgiers(new Date(ev.startTime)) !== dk) return false;
      const st = timeHHMMAlgiers(ev.startTime);
      return st >= lastEnd;
    });
  }

  async function submitSelfDeclaration(resId: string, usageStatus: "USED" | "NOT_USED") {
    const r = await fetch(`/api/reservations/${resId}/usage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usageStatus }),
    });
    if (r.ok) {
      setSelected(null);
      await loadCalendar();
    }
  }

  const canBook =
    !publicAnonymous &&
    userRole &&
    !["STUDENT", "MAINTENANCE_MANAGER", "MAINTENANCE_AGENT", "ATS_STAFF"].includes(userRole);

  const displayDays =
    view === "month"
      ? windowRange.days
      : windowRange.days.map((d) => evaluateDayRule(dateKeyAlgiers(d)));

  return (
    <div className="space-y-5">
      <PageHeader
        title={publicAnonymous ? t("cal.publicMode") : t("nav.calendar")}
        subtitle={t("cal.gridEndsAt")}
        leading={<CalendarDays className="w-6 h-6 text-[#B91C1C]" aria-hidden="true" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                sseConnected
                  ? "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]"
                  : "bg-[#F1F3F5] text-[#4B5563] border-[#CBD2DC]"
              }`}
            >
              <Radio className="w-3.5 h-3.5" aria-hidden="true" />
              {sseConnected ? "Live SSE" : "Sync"}
            </span>
            {canBook && (
              <ButtonLink href="/reservations/new" variant="primary" size="sm">
                {t("dash.bookRoom")}
              </ButtonLink>
            )}
          </div>
        }
      />

      {/* Toolbar: navigation, semester filter, room filter, usage filter */}
      <SurfaceCard className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            aria-label={t("common.back")}
            onClick={() =>
              setAnchorDate(addDays(anchorDate, view === "day" ? -1 : view === "week" ? -7 : -30))
            }
          >
            <ChevronLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setAnchorDate(startOfDayAlgiers(new Date(campusNowIso)))}
          >
            {t("cal.today")}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            aria-label={t("common.details")}
            onClick={() =>
              setAnchorDate(addDays(anchorDate, view === "day" ? 1 : view === "week" ? 7 : 30))
            }
          >
            <ChevronRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
          </Button>
          <SegmentedControl
            value={view}
            onChange={setView}
            options={[
              { value: "day", label: t("cal.dayView") },
              { value: "week", label: t("cal.weekView") },
              { value: "month", label: t("cal.monthView") },
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {semesters.length > 0 && (
            <select
              aria-label={t("roomsNav.semesterLabel")}
              value={semesterId || activeSemester?.id || ""}
              onChange={(e) => setSemesterId(e.target.value)}
              className={`${selectCls} w-full sm:w-52`}
            >
              {semesters.map((s) => (
                <option key={s.id} value={s.id}>
                  {pickName(s)} ({formatDateDDMMYYYY(s.startDate)} → {formatDateDDMMYYYY(s.endDate)})
                </option>
              ))}
            </select>
          )}

          <select
            aria-label={t("cal.allRooms")}
            value={roomId}
            onChange={(e) => setRoomId(e.target.value)}
            className={`${selectCls} w-full sm:w-48`}
          >
            <option value="">
              {t("cal.allRooms")} ({rooms.length})
            </option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.code} — {pickName(r)}
              </option>
            ))}
          </select>

          <select
            aria-label={t("cal.allUsage")}
            value={usageFilter}
            onChange={(e) => setUsageFilter(e.target.value)}
            className={`${selectCls} w-full sm:w-40`}
          >
            <option value="">{t("cal.allUsage")}</option>
            <option value="USED">{t("usageDecl.USED")}</option>
            <option value="NOT_USED">{t("usageDecl.NOT_USED")}</option>
            <option value="UNKNOWN">{t("usageDecl.UNKNOWN")}</option>
          </select>
        </div>
      </SurfaceCard>

      {/* Academic holidays strip */}
      {holidays.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {holidays.map((h) => (
            <span
              key={h.id}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-xs font-semibold text-[#92400E]"
            >
              <CalendarOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {h.type}: {pickName({ name: h.title, nameEn: h.titleEn, nameAr: h.titleAr })} (
                {formatDateDDMMYYYY(h.startDate)} → {formatDateDDMMYYYY(h.endDate)})
              </span>
            </span>
          ))}
        </div>
      )}

      {/* Out-of-semester explicit banner */}
      {activeSemester && windowFullyOutOfSemester && (
        <AlertBanner tone="info" testId="out-of-semester-banner">
          <div className="font-bold text-sm">{t("cal.outOfSemesterTitle")}</div>
          <p className="text-xs mt-1">
            {t("cal.outOfSemesterBody")
              .replace("{start}", formatDateDDMMYYYY(activeSemester.startDate))
              .replace("{end}", formatDateDDMMYYYY(activeSemester.endDate))}
          </p>
        </AlertBanner>
      )}

      {/* WEEK & DAY TIMETABLE VIEWS: Fixed 6 slots + non-selectable Break row */}
      {view !== "month" ? (
        <>
          {/* Desktop Matrix (>= md) */}
          <SurfaceCard className="hidden md:block overflow-x-auto border border-[#E2E5EA]">
            <table
              className="w-full border-collapse text-xs"
              data-testid="timetable-grid-table"
            >
              <thead>
                <tr className="bg-[#F9FAFB] border-b border-[#E2E5EA]">
                  <th className="py-3 px-3 text-start font-bold text-[#374151] w-32 border-e border-[#E2E5EA]">
                    {t("cal.timeSlot")}
                  </th>
                  {(displayDays as ReturnType<typeof evaluateDayRule>[]).map((dayInfo) => (
                    <th
                      key={dayInfo.dk}
                      data-testid={`day-header-${dayInfo.dk}`}
                      className={`py-2.5 px-2.5 text-start align-top border-e last:border-e-0 border-[#E2E5EA] ${
                        !dayInfo.inSemester
                          ? "bg-[#F3F4F6] text-[#6B7280]"
                          : dayInfo.isClosedDay
                            ? "bg-[#F1F3F5] text-[#4B5563]"
                            : "text-[#111827]"
                      }`}
                    >
                      <div className="font-bold text-xs">
                        {t(`weekday.long.${dayInfo.dow}`)}
                      </div>
                      <div className="text-[11px] font-medium text-[#4B5563] ltr-code">
                        {formatDateDDMMYYYY(dayInfo.dk)}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {!dayInfo.inSemester && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#E5E7EB] text-[#374151] text-[10px] font-semibold whitespace-nowrap">
                            {t("cal.outOfSemesterDay")}
                          </span>
                        )}
                        {dayInfo.isHolidayBlocked && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] text-[10px] font-semibold whitespace-nowrap">
                            <CalendarOff className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>{t("cal.holidayDay")}</span>
                          </span>
                        )}
                        {!dayInfo.isHolidayBlocked && dayInfo.isClosedDay && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#E5E7EB] text-[#374151] text-[10px] font-semibold whitespace-nowrap">
                            <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>{t("cal.closedDay")}</span>
                          </span>
                        )}
                        {dayInfo.hasOverride && !dayInfo.isClosedDay && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#ECFDF5] text-[#065F46] text-[10px] font-semibold whitespace-nowrap">
                            <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>{t("cal.overrideOpen")}</span>
                          </span>
                        )}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody className="divide-y divide-[#E2E5EA]">
                {orderedGridRows.map((slot, rowIdx) => {
                  if (slot.isBreak) {
                    return (
                      <tr
                        key={slot.id}
                        aria-disabled="true"
                        data-testid="timetable-break-row"
                        className="bg-[#FFFBEB] text-[#92400E] select-none"
                      >
                        <td className="py-2.5 px-3 font-bold ltr-code border-e border-[#FDE68A] whitespace-nowrap">
                          {slot.startTime}–{slot.endTime}
                        </td>
                        <td
                          colSpan={(displayDays as ReturnType<typeof evaluateDayRule>[]).length}
                          className="py-2.5 px-3 text-center font-semibold"
                        >
                          <span className="inline-flex items-center justify-center gap-2">
                            <Coffee className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>
                              {slot.startTime}–{slot.endTime} · {t("cal.breakLabel")}
                            </span>
                          </span>
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr key={slot.id} data-testid={`timetable-slot-row-${slot.code}`}>
                      <td className="py-3 px-3 align-top font-bold text-[#111827] bg-[#F9FAFB] border-e border-[#E2E5EA] whitespace-nowrap ltr-code">
                        <div>
                          {slot.startTime}–{slot.endTime}
                        </div>
                        <div className="text-[10px] font-semibold text-[#6B7280]">{slot.code}</div>
                      </td>

                      {(displayDays as ReturnType<typeof evaluateDayRule>[]).map((dayInfo) => {
                        const { slotEvents, slotMaint } = getEventsForDayAndSlot(
                          dayInfo.dk,
                          slot,
                          rowIdx
                        );
                        const cellBg = !dayInfo.inSemester
                          ? "bg-[#F9FAFB]"
                          : dayInfo.isClosedDay
                            ? "bg-[#F3F4F6]/80"
                            : "bg-white";

                        return (
                          <td
                            key={`${dayInfo.dk}-${slot.code}`}
                            className={`p-2 align-top border-e last:border-e-0 border-[#E2E5EA] min-w-[135px] space-y-1.5 ${cellBg}`}
                          >
                            {slotMaint.map((m) => {
                              const rm = roomMap.get(m.roomId);
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => setSelected({ kind: "maint", item: m })}
                                  title={`${rm?.code ?? m.roomId} · ${m.description || "Maintenance"}`}
                                  className="w-full text-start p-2 rounded-lg bg-[#FFF7ED] border border-[#FED7AA] text-xs cursor-pointer hover:opacity-90 space-y-0.5"
                                >
                                  <div className="font-bold text-[#9A3412] flex flex-wrap items-center gap-1">
                                    <Wrench className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    <span className="ltr-code">{rm?.code ?? m.roomId}</span>
                                  </div>
                                  <div className="text-[11px] text-[#7C2D12] ltr-code">
                                    {timeHHMMAlgiers(m.scheduledStart)}–
                                    {timeHHMMAlgiers(m.scheduledEnd)}
                                  </div>
                                </button>
                              );
                            })}

                            {slotEvents.map((ev) => {
                              const rm = roomMap.get(ev.roomId);
                              const cls = USAGE_COLORS[ev.usageType] || USAGE_COLORS.REGULAR_CLASS;
                              const evStart = timeHHMMAlgiers(ev.startTime);
                              const evEnd = timeHHMMAlgiers(ev.endTime);
                              const matchesExactSlot =
                                evStart === slot.startTime && evEnd === slot.endTime;
                              const labelTitle = ev.anonymized
                                ? t(`usage.${ev.usageType}`)
                                : ev.purpose || t(`usage.${ev.usageType}`);

                              return (
                                <button
                                  key={ev.id}
                                  type="button"
                                  onClick={() => setSelected({ kind: "res", item: ev })}
                                  title={`${rm?.code ?? ev.roomId} · ${evStart}–${evEnd} · ${labelTitle}${ev.requesterName ? ` · ${ev.requesterName}` : ""}`}
                                  className={`w-full text-start p-2 rounded-lg border text-xs cursor-pointer hover:shadow-xs space-y-1 ${cls}`}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-1 font-bold">
                                    <span className="ltr-code">{rm?.code ?? ev.roomId}</span>
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-white/80 border border-current/15 text-[10px] leading-none whitespace-nowrap">
                                      {ev.usageStatus === "USED"
                                        ? "✓"
                                        : ev.usageStatus === "NOT_USED"
                                          ? "✗"
                                          : "?"}
                                    </span>
                                  </div>
                                  <div className="text-[11px] font-medium break-words leading-snug">
                                    {labelTitle}
                                  </div>
                                  {ev.requesterName && !ev.anonymized && (
                                    <div className="text-[10px] text-[#4B5563] break-words">
                                      {ev.requesterName}
                                    </div>
                                  )}
                                  {!matchesExactSlot && (
                                    <div className="text-[10px] font-semibold text-[#92400E] ltr-code">
                                      {evStart}–{evEnd} · {t("cal.legacyOffGrid")}
                                    </div>
                                  )}
                                </button>
                              );
                            })}

                            {slotEvents.length === 0 && slotMaint.length === 0 && (
                              <div className="text-[10px] text-[#9CA3AF] select-none py-1">
                                {dayInfo.isClosedDay
                                  ? t("cal.closedDay")
                                  : !dayInfo.inSemester
                                    ? t("cal.outOfSemesterDay")
                                    : ""}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </SurfaceCard>

          {/* Mobile Responsive Stacked Cards (< md, 360px friendly) */}
          <div className="md:hidden space-y-4" data-testid="timetable-mobile-cards">
            {(displayDays as ReturnType<typeof evaluateDayRule>[]).map((dayInfo) => {
              const offGridLater = getOffGridLegacyEvents(dayInfo.dk);
              return (
                <SurfaceCard key={dayInfo.dk} className="p-3.5 space-y-3 border border-[#E2E5EA]">
                  <div className="pb-2 border-b border-[#E2E5EA] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-sm text-[#111827]">
                        {t(`weekday.long.${dayInfo.dow}`)}
                      </span>{" "}
                      <span className="text-xs font-medium text-[#4B5563] ltr-code">
                        {formatDateDDMMYYYY(dayInfo.dk)}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {!dayInfo.inSemester && (
                        <span className="px-2 py-0.5 rounded bg-[#E5E7EB] text-[#374151] text-[10px] font-semibold">
                          {t("cal.outOfSemesterDay")}
                        </span>
                      )}
                      {dayInfo.isClosedDay && (
                        <span className="px-2 py-0.5 rounded bg-[#F1F3F5] border border-[#CBD2DC] text-[#374151] text-[10px] font-semibold">
                          {dayInfo.isHolidayBlocked ? t("cal.holidayDay") : t("cal.closedDay")}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2">
                    {orderedGridRows.map((slot, rowIdx) => {
                      if (slot.isBreak) {
                        return (
                          <div
                            key={slot.id}
                            aria-disabled="true"
                            className="p-2 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-xs font-semibold text-[#92400E] flex items-center justify-between gap-2 select-none"
                          >
                            <span className="ltr-code whitespace-nowrap shrink-0">
                              {slot.startTime}–{slot.endTime}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Coffee className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>{t("cal.breakLabel")}</span>
                            </span>
                          </div>
                        );
                      }

                      const { slotEvents, slotMaint } = getEventsForDayAndSlot(
                        dayInfo.dk,
                        slot,
                        rowIdx
                      );
                      if (slotEvents.length === 0 && slotMaint.length === 0) {
                        return (
                          <div
                            key={slot.id}
                            className="px-2.5 py-1.5 rounded-lg bg-[#F9FAFB] border border-[#E2E5EA] flex items-center justify-between text-[11px] text-[#6B7280]"
                          >
                            <span className="font-semibold ltr-code">
                              {slot.startTime}–{slot.endTime}
                            </span>
                            <span>
                              {dayInfo.isClosedDay
                                ? t("cal.closedDay")
                                : !dayInfo.inSemester
                                  ? t("cal.outOfSemesterDay")
                                  : t("cal.emptySlot")}
                            </span>
                          </div>
                        );
                      }

                      return (
                        <div key={slot.id} className="space-y-1.5">
                          <div className="text-[11px] font-bold text-[#4B5563] ltr-code">
                            {slot.startTime}–{slot.endTime}
                          </div>
                          {slotMaint.map((m) => {
                            const rm = roomMap.get(m.roomId);
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => setSelected({ kind: "maint", item: m })}
                                className="w-full text-start p-2.5 rounded-lg bg-[#FFF7ED] border border-[#FED7AA] text-xs space-y-0.5"
                              >
                                <div className="font-bold text-[#9A3412] flex items-center gap-1">
                                  <Wrench className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  <span className="ltr-code">{rm?.code ?? m.roomId}</span>
                                </div>
                              </button>
                            );
                          })}
                          {slotEvents.map((ev) => {
                            const rm = roomMap.get(ev.roomId);
                            const cls = USAGE_COLORS[ev.usageType] || USAGE_COLORS.REGULAR_CLASS;
                            const labelTitle = ev.anonymized
                              ? t(`usage.${ev.usageType}`)
                              : ev.purpose || t(`usage.${ev.usageType}`);
                            return (
                              <button
                                key={ev.id}
                                type="button"
                                onClick={() => setSelected({ kind: "res", item: ev })}
                                className={`w-full text-start p-2.5 rounded-lg border text-xs space-y-1 ${cls}`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-1 font-bold">
                                  <span className="ltr-code">{rm?.code ?? ev.roomId}</span>
                                  <span>
                                    {ev.usageStatus === "USED"
                                      ? "✓"
                                      : ev.usageStatus === "NOT_USED"
                                        ? "✗"
                                        : "?"}
                                  </span>
                                </div>
                                <div className="text-[11px] break-words">{labelTitle}</div>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}

                    {offGridLater.length > 0 && (
                      <div className="text-[11px] text-[#92400E] pt-1">
                        {t("cal.legacyOffGrid")}: {offGridLater.length}
                      </div>
                    )}
                  </div>
                </SurfaceCard>
              );
            })}
          </div>
        </>
      ) : (
        /* MONTH VIEW */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3">
          {windowRange.days.map((day) => {
            const dk = dateKeyAlgiers(day);
            const dayInfo = evaluateDayRule(dk);
            const dayEvents = visibleEvents.filter(
              (ev) => dateKeyAlgiers(new Date(ev.startTime)) === dk
            );
            const dayMaint = maintenances.filter(
              (m) => m.scheduledStart && dateKeyAlgiers(new Date(m.scheduledStart)) === dk
            );

            return (
              <SurfaceCard
                key={dk}
                className={`p-3 space-y-2 min-h-[140px] ${
                  dayInfo.isClosedDay ? "bg-[#F3F4F6]" : ""
                }`}
              >
                <div className="pb-1.5 border-b border-[#E2E5EA] flex items-center justify-between gap-1 text-xs font-bold text-[#111827]">
                  <div>
                    <span>{t(`weekday.short.${dayInfo.dow}`)} </span>
                    <span className="ltr-code">{formatDateDDMMYYYY(dk)}</span>
                  </div>
                  <span className="text-[#6B7280] ltr-code">
                    {dayEvents.length + dayMaint.length}
                  </span>
                </div>

                {!dayInfo.inSemester && (
                  <div className="text-[11px] text-[#6B7280]">{t("cal.outOfSemesterDay")}</div>
                )}

                {dayInfo.isClosedDay && dayEvents.length === 0 && dayMaint.length === 0 && (
                  <div className="text-[11px] font-medium text-[#4B5563]">
                    {dayInfo.isHolidayBlocked ? t("cal.holidayDay") : t("cal.closedDay")}
                  </div>
                )}

                {dayEvents.map((ev) => {
                  const rm = roomMap.get(ev.roomId);
                  const cls = USAGE_COLORS[ev.usageType] || USAGE_COLORS.REGULAR_CLASS;
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => setSelected({ kind: "res", item: ev })}
                      className={`w-full text-start p-2 rounded-lg border text-xs cursor-pointer hover:shadow-xs ${cls}`}
                    >
                      <div className="font-bold ltr-code">{rm?.code ?? ev.roomId}</div>
                      <div className="text-[11px] ltr-code">
                        {timeHHMMAlgiers(ev.startTime)}–{timeHHMMAlgiers(ev.endTime)}
                      </div>
                      <div className="text-[11px] break-words">
                        {ev.anonymized
                          ? t(`usage.${ev.usageType}`)
                          : ev.purpose || t(`usage.${ev.usageType}`)}
                      </div>
                    </button>
                  );
                })}
              </SurfaceCard>
            );
          })}
        </div>
      )}

      <GlassModal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={
          selected?.kind === "res"
            ? `${roomMap.get(selected.item.roomId)?.code ?? ""} — ${t(`usage.${selected.item.usageType}`)}`
            : selected?.kind === "maint"
              ? `Maintenance — ${roomMap.get(selected.item.roomId)?.code ?? ""}`
              : ""
        }
      >
        {selected?.kind === "res" && (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap gap-2">
              {selected.item.status && (
                <StatusBadge kind="reservation" value={selected.item.status} />
              )}
              <StatusBadge kind="usage" value={selected.item.usageStatus} />
            </div>
            <div className="text-xs text-[#4B5563] ltr-code">
              {formatDateDDMMYYYY(selected.item.startTime)} ·{" "}
              {timeHHMMAlgiers(selected.item.startTime)} →{" "}
              {timeHHMMAlgiers(selected.item.endTime)} (Africa/Algiers)
            </div>
            {!selected.item.anonymized && selected.item.purpose && (
              <p className="text-sm text-[#111827]">{selected.item.purpose}</p>
            )}
            {selected.item.requesterName && (
              <div className="text-xs text-[#4B5563]">
                {selected.item.requesterName}
              </div>
            )}
            {selected.item.isOwn &&
              selected.item.status === "CONFIRMED" &&
              selected.item.usageStatus === "UNKNOWN" &&
              new Date(selected.item.endTime) <= new Date(campusNowIso) && (
                <div className="pt-3 border-t border-[#E2E5EA] space-y-2">
                  <div className="text-xs font-bold text-[#92400E]">
                    {t("cal.declareUsage")} :
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="success"
                      onClick={() => submitSelfDeclaration(selected.item.id, "USED")}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />{" "}
                      {t("usageDecl.USED")}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => submitSelfDeclaration(selected.item.id, "NOT_USED")}
                    >
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />{" "}
                      {t("usageDecl.NOT_USED")}
                    </Button>
                  </div>
                </div>
              )}
          </div>
        )}
        {selected?.kind === "maint" && (
          <div className="space-y-2 text-sm">
            <StatusBadge kind="maintenance" value={selected.item.status} />
            <div className="text-xs text-[#4B5563] ltr-code">
              {formatDateDDMMYYYY(selected.item.scheduledStart)} ·{" "}
              {timeHHMMAlgiers(selected.item.scheduledStart)} →{" "}
              {timeHHMMAlgiers(selected.item.scheduledEnd)} (Africa/Algiers)
            </div>
            {selected.item.description && <p>{selected.item.description}</p>}
          </div>
        )}
      </GlassModal>
    </div>
  );
}
