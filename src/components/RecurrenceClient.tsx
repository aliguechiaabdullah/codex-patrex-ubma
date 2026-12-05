"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Repeat } from "lucide-react";
import { useI18n } from "./I18nProvider";
import {
  AlertBanner,
  Button,
  compactInputCls,
  labelCls,
  PageHeader,
  selectCls,
  SurfaceCard,
} from "./ui/Primitives";
import {
  DEFAULT_TIMETABLE_SLOTS,
  formatDateDDMMYYYY,
  getBreakSlots,
  getTeachingSlots,
  type TimetableGridSlot,
} from "@/lib/timetable-slots";

interface Occurrence {
  date: string;
  startTime: string;
  endTime: string;
  compatible: boolean;
  conflictReason?: string;
}

export function RecurrenceClient() {
  const { t, pickName } = useI18n();
  const [rooms, setRooms] = useState<
    Array<{
      id: string;
      code: string;
      name: string;
      nameEn: string;
      nameAr: string;
      maxCapacity: number;
    }>
  >([]);
  const [roomId, setRoomId] = useState("");
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 28);
    return d.toISOString().slice(0, 10);
  });
  const [startTimeStr, setStartTimeStr] = useState("08:00");
  const [endTimeStr, setEndTimeStr] = useState("09:30");
  const [timetableSlots, setTimetableSlots] =
    useState<TimetableGridSlot[]>(DEFAULT_TIMETABLE_SLOTS);
  const [usageType, setUsageType] = useState("REGULAR_CLASS");
  const [purpose, setPurpose] = useState("Cours Hebdomadaire S1");
  const [headcount, setHeadcount] = useState(30);

  const [occurrences, setOccurrences] = useState<Occurrence[] | null>(null);
  const [result, setResult] = useState<{
    booked: Array<{ id: string; referenceCode: string; date: string; status: string }>;
    conflicts: Occurrence[];
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    fetch("/api/rooms?bookable=true")
      .then((r) => r.json())
      .then((d) => {
        const list = d.rooms || [];
        setRooms(list);
        if (list.length > 0) setRoomId(list[0].id);
      });
    fetch("/api/timetable-slots")
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.slots) && d.slots.length > 0) {
          setTimetableSlots(d.slots);
        }
      })
      .catch(() => {});
  }, []);

  async function preview() {
    setErrorMsg("");
    setResult(null);
    const res = await fetch("/api/reservations/recurrence/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomId, startDate, endDate, startTimeStr, endTimeStr, usageType }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || "Preview failed");
      return;
    }
    setOccurrences(data.occurrences || []);
  }

  async function confirmSeries() {
    setErrorMsg("");
    const res = await fetch("/api/reservations/recurrence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomId,
        startDate,
        endDate,
        startTimeStr,
        endTimeStr,
        usageType,
        purpose,
        headcount,
        requiredEquipment: [],
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.messageKey ? t(data.messageKey) : data.error);
      return;
    }
    setResult({ booked: data.booked || [], conflicts: data.conflicts || [] });
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <PageHeader
        leading={
          <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <Repeat className="w-5 h-5" />
          </div>
        }
        title={t("rec.title")}
      />

      {errorMsg && (
        <AlertBanner tone="error" role="alert">
          {errorMsg}
        </AlertBanner>
      )}

      <SurfaceCard className="p-5 sm:p-6 space-y-4 text-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>{t("res.room")}</label>
            <select
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              className={selectCls}
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} — {pickName(r)} ({r.maxCapacity} max)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>{t("res.usageType")}</label>
            <select
              value={usageType}
              onChange={(e) => setUsageType(e.target.value)}
              className={selectCls}
            >
              {["REGULAR_CLASS", "EXAM", "EVENT", "MEETING"].map((u) => (
                <option key={u} value={u}>
                  {t(`usage.${u}`)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className={labelCls}>{t("rec.startDate")}</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className={compactInputCls}
            />
          </div>
          <div>
            <label className={labelCls}>{t("rec.endDate")}</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className={compactInputCls}
            />
          </div>
          {usageType === "REGULAR_CLASS" ? (
            <div className="col-span-2">
              <label className={labelCls}>{t("cal.timeSlot")}</label>
              <select
                value={`${startTimeStr}-${endTimeStr}`}
                onChange={(e) => {
                  const [st, et] = e.target.value.split("-");
                  setStartTimeStr(st);
                  setEndTimeStr(et);
                }}
                className={selectCls}
              >
                {getTeachingSlots(timetableSlots).map((slot) => (
                  <option key={slot.id} value={`${slot.startTime}-${slot.endTime}`}>
                    {slot.startTime}–{slot.endTime} ({slot.code})
                  </option>
                ))}
                {getBreakSlots(timetableSlots).map((b) => (
                  <option key={b.id} value={`${b.startTime}-${b.endTime}`} disabled>
                    {b.startTime}–{b.endTime} ({t("alloc.breakBlocked")})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <>
              <div>
                <label className={labelCls}>{t("common.startTime")}</label>
                <input
                  type="time"
                  value={startTimeStr}
                  onChange={(e) => setStartTimeStr(e.target.value)}
                  className={compactInputCls}
                />
              </div>
              <div>
                <label className={labelCls}>{t("common.endTime")}</label>
                <input
                  type="time"
                  value={endTimeStr}
                  onChange={(e) => setEndTimeStr(e.target.value)}
                  className={compactInputCls}
                />
              </div>
            </>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className={labelCls}>{t("res.purpose")}</label>
            <input
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              className={compactInputCls}
            />
          </div>
          <div>
            <label className={labelCls}>{t("res.headcount")}</label>
            <input
              type="number"
              min={1}
              value={headcount}
              onChange={(e) => setHeadcount(Number(e.target.value))}
              className={compactInputCls}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5 pt-2 border-t border-slate-100">
          <Button type="button" variant="secondary" onClick={preview}>
            {t("rec.preview")}
          </Button>
          <Button type="button" variant="primary" onClick={confirmSeries}>
            {t("rec.confirmSeries")}
          </Button>
        </div>
      </SurfaceCard>

      {occurrences && !result && (
        <SurfaceCard className="p-5 space-y-2.5">
          <h2 className="text-sm font-bold text-slate-900">
            {t("rec.preview")} ({occurrences.length})
          </h2>
          <ul className="divide-y divide-slate-100 text-xs">
            {occurrences.map((o) => (
              <li key={o.date} className="py-2.5 flex items-center justify-between gap-2">
                <span className="ltr-code font-semibold text-slate-800">
                  {formatDateDDMMYYYY(o.date)} ({startTimeStr}–{endTimeStr})
                </span>
                {o.compatible ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" /> {t("rec.compatible")}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
                    <AlertTriangle className="w-3.5 h-3.5" /> {t("rec.conflict")} ({o.conflictReason})
                  </span>
                )}
              </li>
            ))}
          </ul>
        </SurfaceCard>
      )}

      {result && (
        <SurfaceCard className="p-5 space-y-4 border-emerald-200">
          <h2 className="text-sm font-bold text-slate-900">{t("rec.summary")}</h2>
          <div className="text-xs space-y-1.5">
            <div className="font-bold text-emerald-800">Booked ({result.booked.length}):</div>
            {result.booked.map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between py-1.5 border-b border-slate-100"
              >
                <Link
                  href={`/reservations/${b.id}`}
                  className="ltr-code text-[#991B1B] font-semibold hover:underline"
                >
                  {b.referenceCode} — {b.date}
                </Link>
                <span className="font-medium text-slate-700">{b.status}</span>
              </div>
            ))}
          </div>
          {result.conflicts.length > 0 && (
            <div className="text-xs space-y-1.5 pt-2">
              <div className="font-bold text-rose-800">
                Conflicts for staff resolution ({result.conflicts.length}):
              </div>
              {result.conflicts.map((c) => (
                <div
                  key={c.date}
                  className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900"
                >
                  <span className="ltr-code font-semibold">{c.date}</span> — {c.conflictReason}
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      )}
    </div>
  );
}
