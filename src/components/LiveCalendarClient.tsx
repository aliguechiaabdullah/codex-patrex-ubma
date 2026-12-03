"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Radio, Wrench, X } from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";

type ViewMode = "day" | "week" | "month";

interface CalendarReservation {
  id: string;
  referenceCode: string;
  purpose: string;
  usageType: string;
  status: string;
  startTime: string;
  endTime: string;
  headcount: number;
  room: { id: string; code: string; name: string; nameEn: string; nameAr: string };
  requester: { fullName: string; role: string };
}

interface CalendarMaintenance {
  id: string;
  ticketNumber: string;
  description: string;
  status: string;
  urgency: string;
  scheduledStart: string;
  scheduledEnd: string;
  room: { id: string; code: string; name: string; nameEn: string; nameAr: string };
}

const USAGE_COLORS: Record<string, string> = {
  REGULAR_CLASS: "bg-blue-50 border-blue-300 text-blue-900",
  EXAM: "bg-rose-50 border-rose-300 text-rose-900",
  EVENT: "bg-indigo-50 border-indigo-300 text-indigo-900",
  MEETING: "bg-emerald-50 border-emerald-300 text-emerald-900",
  FREE_USE: "bg-slate-100 border-slate-300 text-slate-800",
};

function startOfDayAlgiers(d: Date): Date {
  const iso = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
  return new Date(`${iso}T00:00:00+01:00`);
}

function addDays(d: Date, n: number): Date {
  const next = new Date(d);
  next.setUTCDate(next.getUTCDate() + n);
  return next;
}

function dateKey(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function LiveCalendarClient() {
  const { t, pickName, locale } = useI18n();
  const [view, setView] = useState<ViewMode>("week");
  const [anchorDate, setAnchorDate] = useState<Date>(() => startOfDayAlgiers(new Date()));

  const [buildingId, setBuildingId] = useState("");
  const [unitId, setUnitId] = useState("");
  const [roomId, setRoomId] = useState("");

  const [reservations, setReservations] = useState<CalendarReservation[]>([]);
  const [maintenances, setMaintenances] = useState<CalendarMaintenance[]>([]);
  const [buildings, setBuildings] = useState<Array<{ id: string; name: string; nameEn: string; nameAr: string }>>([]);
  const [units, setUnits] = useState<Array<{ id: string; name: string; nameEn: string; nameAr: string }>>([]);
  const [rooms, setRooms] = useState<Array<{ id: string; code: string; name: string; nameEn: string; nameAr: string }>>([]);

  const [sseConnected, setSseConnected] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<
    | { kind: "res"; item: CalendarReservation }
    | { kind: "maint"; item: CalendarMaintenance }
    | null
  >(null);

  const range = useMemo(() => {
    if (view === "day") {
      return { start: anchorDate, end: addDays(anchorDate, 1) };
    }
    if (view === "week") {
      const dow = anchorDate.getUTCDay();
      const start = addDays(anchorDate, -dow);
      return { start, end: addDays(start, 7) };
    }
    const iso = dateKey(anchorDate);
    const [y, m] = iso.split("-").map(Number);
    const firstOfMonth = new Date(`${y}-${String(m).padStart(2, "0")}-01T00:00:00+01:00`);
    const nextMonth =
      m === 12
        ? new Date(`${y + 1}-01-01T00:00:00+01:00`)
        : new Date(`${y}-${String(m + 1).padStart(2, "0")}-01T00:00:00+01:00`);
    return { start: firstOfMonth, end: nextMonth };
  }, [view, anchorDate]);

  const loadCalendar = useCallback(async () => {
    const params = new URLSearchParams({
      start: range.start.toISOString(),
      end: range.end.toISOString(),
    });
    if (buildingId) params.set("buildingId", buildingId);
    if (unitId) params.set("unitId", unitId);
    if (roomId) params.set("roomId", roomId);

    const res = await fetch(`/api/calendar?${params.toString()}`, { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setReservations(data.reservations || []);
      setMaintenances(data.maintenances || []);
      setBuildings(data.buildings || []);
      setUnits(data.units || []);
      setRooms(data.rooms || []);
    }
  }, [range, buildingId, unitId, roomId]);

  useEffect(() => {
    loadCalendar();
  }, [loadCalendar]);

  // Real-time SSE listener for cross-session updates without page refresh
  useEffect(() => {
    const es = new EventSource("/api/events");
    es.addEventListener("connected", () => setSseConnected(true));
    es.addEventListener("update", () => {
      loadCalendar();
    });
    es.onerror = () => {
      setSseConnected(false);
    };
    return () => {
      es.close();
    };
  }, [loadCalendar]);

  function stepPeriod(dir: -1 | 1) {
    if (view === "day") setAnchorDate((d) => addDays(d, dir));
    else if (view === "week") setAnchorDate((d) => addDays(d, dir * 7));
    else {
      const iso = dateKey(anchorDate);
      const [y, m] = iso.split("-").map(Number);
      const target = new Date(Date.UTC(y, m - 1 + dir, 1, 12, 0, 0));
      setAnchorDate(startOfDayAlgiers(target));
    }
  }

  const daysToRender = useMemo(() => {
    const list: Date[] = [];
    let cur = new Date(range.start);
    while (cur < range.end && list.length < 35) {
      list.push(new Date(cur));
      cur = addDays(cur, 1);
    }
    return list;
  }, [range]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t("cal.title")}</h1>
          <span
            data-testid="sse-status"
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
              sseConnected
                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                : "bg-amber-50 text-amber-800 border-amber-200"
            }`}
          >
            <Radio className="w-3 h-3" />
            <span>{sseConnected ? t("cal.liveConnected") : t("cal.liveReconnecting")}</span>
          </span>
        </div>

        {/* View switcher (no full reload) */}
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 self-start">
          {(["day", "week", "month"] as ViewMode[]).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                view === v ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {t(`cal.${v}`)}
            </button>
          ))}
        </div>
      </div>

      {/* Filters & Navigation */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => stepPeriod(-1)}
            aria-label={t("cal.prev")}
            className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
          </button>
          <button
            type="button"
            onClick={() => setAnchorDate(startOfDayAlgiers(new Date()))}
            className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
          >
            {t("cal.today")}
          </button>
          <button
            type="button"
            onClick={() => stepPeriod(1)}
            aria-label={t("cal.next")}
            className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4 rtl:rotate-180" />
          </button>
          <span className="ms-2 text-sm font-bold text-slate-900">
            {range.start.toLocaleDateString(locale, { month: "long", year: "numeric" })}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select
            value={buildingId}
            onChange={(e) => {
              setBuildingId(e.target.value);
              setRoomId("");
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
          >
            <option value="">{t("cal.allBuildings")}</option>
            {buildings.map((b) => (
              <option key={b.id} value={b.id}>{pickName(b)}</option>
            ))}
          </select>

          <select
            value={unitId}
            onChange={(e) => setUnitId(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
          >
            <option value="">{t("cal.allUnits")}</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>{pickName(u)}</option>
            ))}
          </select>

          <select
            value={roomId}
            onChange={(e) => setRoomId(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
          >
            <option value="">{t("cal.allRooms")}</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>{r.code} — {pickName(r)}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-2 text-xs bg-white px-4 py-2.5 rounded-xl border border-slate-200">
        <span className="font-semibold text-slate-700 me-1">{t("cal.legend")}:</span>
        {Object.keys(USAGE_COLORS).map((u) => (
          <span key={u} className={`px-2 py-0.5 rounded border font-medium ${USAGE_COLORS[u]}`}>
            {t(`usage.${u}`)}
          </span>
        ))}
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-orange-100 border-orange-400 text-orange-950 font-semibold">
          <Wrench className="w-3 h-3" />
          <span>{t("cal.maintenanceBlock")}</span>
        </span>
      </div>

      {/* Grid View */}
      <div
        className={`grid gap-3 ${
          view === "day"
            ? "grid-cols-1"
            : view === "week"
              ? "grid-cols-1 md:grid-cols-7"
              : "grid-cols-2 sm:grid-cols-4 lg:grid-cols-7"
        }`}
      >
        {daysToRender.map((day) => {
          const dk = dateKey(day);
          const dayStart = day.getTime();
          const dayEnd = addDays(day, 1).getTime();

          const dayRes = reservations.filter((r) => {
            const s = new Date(r.startTime).getTime();
            const e = new Date(r.endTime).getTime();
            return s < dayEnd && e > dayStart && r.status !== "CANCELLED" && r.status !== "REFUSED";
          });

          const dayMaint = maintenances.filter((m) => {
            const s = new Date(m.scheduledStart).getTime();
            const e = new Date(m.scheduledEnd).getTime();
            return s < dayEnd && e > dayStart;
          });

          return (
            <div
              key={dk}
              className="bg-white rounded-xl border border-slate-200 p-3 min-h-[140px] flex flex-col gap-2"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                <span className="text-xs font-bold text-slate-800">
                  {day.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" })}
                </span>
                <span className="text-[11px] text-slate-400">{dayRes.length + dayMaint.length}</span>
              </div>

              <div className="space-y-1.5 overflow-y-auto max-h-72">
                {dayMaint.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedEvent({ kind: "maint", item: m })}
                    className="w-full text-start p-2 rounded-lg border-2 border-dashed border-orange-400 bg-orange-50 hover:bg-orange-100 text-xs cursor-pointer"
                  >
                    <div className="flex items-center gap-1 font-bold text-orange-950">
                      <Wrench className="w-3 h-3 shrink-0" />
                      <span className="ltr-code">{m.room.code}</span>
                      <span className="ltr-code text-[10px]">({m.ticketNumber})</span>
                    </div>
                    <div className="text-[11px] text-orange-900 truncate">{m.description}</div>
                    <div className="text-[10px] text-orange-700 ltr-code">
                      {new Date(m.scheduledStart).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })} →{" "}
                      {new Date(m.scheduledEnd).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}
                    </div>
                  </button>
                ))}

                {dayRes.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedEvent({ kind: "res", item: r })}
                    className={`w-full text-start p-2 rounded-lg border text-xs cursor-pointer hover:opacity-90 ${
                      USAGE_COLORS[r.usageType] || USAGE_COLORS.FREE_USE
                    } ${r.status === "REQUESTED" ? "border-dashed opacity-85" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-1 font-bold">
                      <span className="ltr-code">{r.room.code}</span>
                      <span className="text-[10px] ltr-code">
                        {new Date(r.startTime).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                    <div className="font-medium truncate">{r.purpose}</div>
                    <div className="text-[10px] opacity-80 truncate">
                      {t(`resStatus.${r.status}`)} · {r.requester.fullName}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Event Detail Modal */}
      {selectedEvent && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold px-2 py-0.5 rounded bg-slate-100 ltr-code">
                {selectedEvent.kind === "res"
                  ? selectedEvent.item.referenceCode
                  : selectedEvent.item.ticketNumber}
              </span>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {selectedEvent.kind === "res" ? (
              <div className="space-y-2 text-sm">
                <h3 className="font-bold text-slate-900">{selectedEvent.item.purpose}</h3>
                <div className="flex items-center gap-2">
                  <StatusBadge kind="reservation" value={selectedEvent.item.status} />
                  <span className="text-xs text-slate-600">{t(`usage.${selectedEvent.item.usageType}`)}</span>
                </div>
                <div className="text-xs text-slate-600">
                  <span className="ltr-code font-semibold">{selectedEvent.item.room.code}</span> —{" "}
                  {pickName(selectedEvent.item.room)}
                </div>
                <div className="text-xs text-slate-600 ltr-code">
                  {new Date(selectedEvent.item.startTime).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })} →{" "}
                  {new Date(selectedEvent.item.endTime).toLocaleTimeString(locale, { timeStyle: "short" })}
                </div>
                <div className="pt-2">
                  <Link
                    href={`/reservations/${selectedEvent.item.id}`}
                    className="inline-block px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                  >
                    {t("common.details")}
                  </Link>
                </div>
              </div>
            ) : (
              <div className="space-y-2 text-sm">
                <h3 className="font-bold text-orange-950">{t("cal.maintenanceBlock")}</h3>
                <StatusBadge kind="maintenance" value={selectedEvent.item.status} />
                <p className="text-xs text-slate-700">{selectedEvent.item.description}</p>
                <div className="text-xs text-slate-600">
                  <span className="ltr-code font-semibold">{selectedEvent.item.room.code}</span>
                </div>
                <div className="pt-2">
                  <Link
                    href={`/maintenance/${selectedEvent.item.id}`}
                    className="inline-block px-4 py-2 rounded-lg bg-orange-600 text-white text-xs font-semibold"
                  >
                    {t("common.details")}
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
