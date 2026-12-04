"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Radio, Wrench, XCircle } from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";
import {
  Button,
  ButtonLink,
  GlassModal,
  PageHeader,
  SegmentedControl,
  SurfaceCard,
  selectCls,
} from "./ui/Primitives";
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
}

const USAGE_COLORS: Record<string, string> = {
  REGULAR_CLASS: "bg-[#F8FAFC] border-[#CBD5E1] text-[#111827]",
  EXAM: "bg-[#FEF2F2] border-[#FECACA] text-[#7F1D1D]",
  DEFENSE: "bg-[#EEF2FF] border-[#C7D2FE] text-[#3730A3]",
  EVENT: "bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]",
  MEETING: "bg-[#FFFBEB] border-[#FDE68A] text-[#78350F]",
  FREE_USE: "bg-[#F1F3F5] border-[#CBD2DC] text-[#374151]",
  EXTERNAL_RENTAL: "bg-[#F3E8FF] border-[#D8B4FE] text-[#6B21A8]",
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
    const start =
      view === "day"
        ? anchorDate
        : view === "week"
          ? addDays(anchorDate, -anchorDate.getUTCDay())
          : new Date(`${dateKeyAlgiers(anchorDate).slice(0, 7)}-01T00:00:00+01:00`);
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

    const endpoint = publicAnonymous ? "/api/calendar/public" : "/api/calendar";
    const res = await fetch(`${endpoint}?${qs.toString()}`);
    if (!res.ok) return;
    const data = await res.json();
    setRooms(data.rooms || []);
    setEvents(data.events || []);
    setMaintenances(data.maintenance || data.maintenanceBlocks || []);
    setHolidays(data.academicCalendar || []);
    if (data.campusNow) setCampusNowIso(data.campusNow);
  }, [windowRange.start, windowRange.end, roomId, publicAnonymous]);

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
  const visibleEvents = useMemo(
    () => (usageFilter ? events.filter((e) => e.usageStatus === usageFilter) : events),
    [events, usageFilter]
  );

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

  return (
    <div className="space-y-5">
      <PageHeader
        title={publicAnonymous ? t("cal.publicMode") : t("nav.calendar")}
        subtitle={
          publicAnonymous
            ? "M4 — Occupation anonyme en temps réel (zéro donnée personnelle)."
            : "Calendrier live (SSE) avec distinction réservé vs utilisation réelle (RG-11)."
        }
        leading={<CalendarDays className="w-6 h-6 text-[#B91C1C]" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                sseConnected
                  ? "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]"
                  : "bg-[#F1F3F5] text-[#4B5563] border-[#CBD2DC]"
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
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

      <SurfaceCard className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              setAnchorDate(addDays(anchorDate, view === "day" ? -1 : view === "week" ? -7 : -30))
            }
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setAnchorDate(startOfDayAlgiers(new Date(campusNowIso)))}
          >
            Aujourd&apos;hui
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              setAnchorDate(addDays(anchorDate, view === "day" ? 1 : view === "week" ? 7 : 30))
            }
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
          <SegmentedControl
            value={view}
            onChange={setView}
            options={[
              { value: "day", label: "Jour" },
              { value: "week", label: "Semaine" },
              { value: "month", label: "Mois" },
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={roomId}
            onChange={(e) => setRoomId(e.target.value)}
            className={`${selectCls} w-52`}
          >
            <option value="">Toutes les salles ({rooms.length})</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.code} — {pickName(r)}
              </option>
            ))}
          </select>

          <select
            value={usageFilter}
            onChange={(e) => setUsageFilter(e.target.value)}
            className={`${selectCls} w-44`}
          >
            <option value="">Tout usage réel</option>
            <option value="USED">{t("usageDecl.USED")}</option>
            <option value="NOT_USED">{t("usageDecl.NOT_USED")}</option>
            <option value="UNKNOWN">{t("usageDecl.UNKNOWN")}</option>
          </select>
        </div>
      </SurfaceCard>

      {holidays.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {holidays.map((h) => (
            <span
              key={h.id}
              className="px-3 py-1 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-xs font-semibold text-[#92400E]"
            >
              {h.type}: {h.title} ({h.startDate} → {h.endDate})
            </span>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-7 gap-3">
        {windowRange.days.map((day) => {
          const dk = dateKeyAlgiers(day);
          const dayEvents = visibleEvents.filter((ev) => dateKeyAlgiers(new Date(ev.startTime)) === dk);
          const dayMaint = maintenances.filter(
            (m) => m.scheduledStart && dateKeyAlgiers(new Date(m.scheduledStart)) === dk
          );

          return (
            <SurfaceCard key={dk} className="p-3 space-y-2 min-h-[180px]">
              <div className="pb-1.5 border-b border-[#E2E5EA] flex items-center justify-between text-xs font-bold text-[#111827]">
                <span className="ltr-code">{dk}</span>
                <span className="text-[#6B7280]">{dayEvents.length + dayMaint.length}</span>
              </div>

              {dayMaint.map((m) => {
                const rm = roomMap.get(m.roomId);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelected({ kind: "maint", item: m })}
                    className="w-full text-start p-2 rounded-lg bg-[#FFF7ED] border border-[#FED7AA] text-xs cursor-pointer hover:opacity-90"
                  >
                    <div className="font-bold text-[#9A3412] flex items-center gap-1">
                      <Wrench className="w-3 h-3" /> {rm?.code ?? m.roomId}
                    </div>
                    <div className="text-[11px] text-[#7C2D12] ltr-code">
                      {timeHHMMAlgiers(m.scheduledStart)}–{timeHHMMAlgiers(m.scheduledEnd)}
                    </div>
                  </button>
                );
              })}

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
                    <div className="flex items-center justify-between gap-1 font-bold">
                      <span className="ltr-code">{rm?.code ?? ev.roomId}</span>
                      <span className="text-[10px]">
                        {ev.usageStatus === "USED"
                          ? "✓"
                          : ev.usageStatus === "NOT_USED"
                            ? "✗"
                            : "?"}
                      </span>
                    </div>
                    <div className="text-[11px] ltr-code">
                      {timeHHMMAlgiers(ev.startTime)}–{timeHHMMAlgiers(ev.endTime)}
                    </div>
                    <div className="text-[11px] truncate">
                      {ev.anonymized ? t(`usage.${ev.usageType}`) : ev.purpose || t(`usage.${ev.usageType}`)}
                    </div>
                  </button>
                );
              })}
            </SurfaceCard>
          );
        })}
      </div>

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
              {selected.item.status && <StatusBadge kind="reservation" value={selected.item.status} />}
              <StatusBadge kind="usage" value={selected.item.usageStatus} />
            </div>
            <div className="text-xs text-[#4B5563] ltr-code">
              {new Date(selected.item.startTime).toLocaleString()} →{" "}
              {new Date(selected.item.endTime).toLocaleTimeString()}
            </div>
            {!selected.item.anonymized && selected.item.purpose && (
              <p className="text-sm text-[#111827]">{selected.item.purpose}</p>
            )}
            {selected.item.requesterName && (
              <div className="text-xs text-[#4B5563]">Demandeur : {selected.item.requesterName}</div>
            )}
            {selected.item.isOwn &&
              selected.item.status === "CONFIRMED" &&
              selected.item.usageStatus === "UNKNOWN" &&
              new Date(selected.item.endTime) <= new Date(campusNowIso) && (
                <div className="pt-3 border-t border-[#E2E5EA] space-y-2">
                  <div className="text-xs font-bold text-[#92400E]">{t("cal.declareUsage")} :</div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="success"
                      onClick={() => submitSelfDeclaration(selected.item.id, "USED")}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Utilisée
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => submitSelfDeclaration(selected.item.id, "NOT_USED")}
                    >
                      <XCircle className="w-3.5 h-3.5" /> Non utilisée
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
              {new Date(selected.item.scheduledStart).toLocaleString()} →{" "}
              {new Date(selected.item.scheduledEnd).toLocaleTimeString()}
            </div>
            {selected.item.description && <p>{selected.item.description}</p>}
          </div>
        )}
      </GlassModal>
    </div>
  );
}
