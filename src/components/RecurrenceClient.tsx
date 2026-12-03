"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Repeat } from "lucide-react";
import { useI18n } from "./I18nProvider";

interface Occurrence {
  date: string;
  startTime: string;
  endTime: string;
  compatible: boolean;
  conflictReason?: string;
}

export function RecurrenceClient() {
  const { t, pickName } = useI18n();
  const [rooms, setRooms] = useState<Array<{ id: string; code: string; name: string; nameEn: string; nameAr: string; maxCapacity: number }>>([]);
  const [roomId, setRoomId] = useState("");
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 28);
    return d.toISOString().slice(0, 10);
  });
  const [startTimeStr, setStartTimeStr] = useState("09:00");
  const [endTimeStr, setEndTimeStr] = useState("11:00");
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
    fetch("/api/rooms")
      .then((r) => r.json())
      .then((d) => {
        const list = d.rooms || [];
        setRooms(list);
        if (list.length > 0) setRoomId(list[0].id);
      });
  }, []);

  async function preview() {
    setErrorMsg("");
    setResult(null);
    const res = await fetch("/api/reservations/recurrence/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomId, startDate, endDate, startTimeStr, endTimeStr }),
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
      <div className="flex items-center gap-2">
        <Repeat className="w-6 h-6 text-blue-600" />
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t("rec.title")}</h1>
      </div>

      {errorMsg && (
        <div role="alert" className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
          {errorMsg}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 text-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t("res.room")}</label>
            <select
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>{r.code} — {pickName(r)} ({r.maxCapacity} max)</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t("res.usageType")}</label>
            <select
              value={usageType}
              onChange={(e) => setUsageType(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
            >
              {["REGULAR_CLASS", "EXAM", "EVENT", "MEETING"].map((u) => (
                <option key={u} value={u}>{t(`usage.${u}`)}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t("rec.startDate")}</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t("rec.endDate")}</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t("common.startTime")}</label>
            <input type="time" value={startTimeStr} onChange={(e) => setStartTimeStr(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t("common.endTime")}</label>
            <input type="time" value={endTimeStr} onChange={(e) => setEndTimeStr(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">{t("res.purpose")}</label>
            <input value={purpose} onChange={(e) => setPurpose(e.target.value)} className="w-full px-3 py-1.5 rounded-lg border border-slate-300" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t("res.headcount")}</label>
            <input type="number" min={1} value={headcount} onChange={(e) => setHeadcount(Number(e.target.value))} className="w-full px-3 py-1.5 rounded-lg border border-slate-300" />
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-2">
          <button
            type="button"
            onClick={preview}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold cursor-pointer"
          >
            {t("rec.preview")}
          </button>
          <button
            type="button"
            onClick={confirmSeries}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            {t("rec.confirmSeries")}
          </button>
        </div>
      </div>

      {occurrences && !result && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
          <h2 className="text-sm font-bold text-slate-900">{t("rec.preview")} ({occurrences.length})</h2>
          <ul className="divide-y divide-slate-100 text-xs">
            {occurrences.map((o) => (
              <li key={o.date} className="py-2 flex items-center justify-between gap-2">
                <span className="ltr-code font-medium">{o.date} ({startTimeStr}–{endTimeStr})</span>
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
        </div>
      )}

      {result && (
        <div className="bg-white rounded-xl border border-emerald-200 p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900">{t("rec.summary")}</h2>
          <div className="text-xs space-y-1">
            <div className="font-semibold text-emerald-800">Booked ({result.booked.length}):</div>
            {result.booked.map((b) => (
              <div key={b.id} className="flex items-center justify-between py-1 border-b border-slate-100">
                <Link href={`/reservations/${b.id}`} className="ltr-code text-blue-700 font-semibold hover:underline">
                  {b.referenceCode} — {b.date}
                </Link>
                <span>{b.status}</span>
              </div>
            ))}
          </div>
          {result.conflicts.length > 0 && (
            <div className="text-xs space-y-1 pt-2">
              <div className="font-semibold text-rose-800">Conflicts for staff resolution ({result.conflicts.length}):</div>
              {result.conflicts.map((c) => (
                <div key={c.date} className="p-2 rounded bg-rose-50 border border-rose-200 text-rose-900">
                  <span className="ltr-code font-semibold">{c.date}</span> — {c.conflictReason}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
