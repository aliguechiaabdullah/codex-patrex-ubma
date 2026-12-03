"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  Repeat,
  SearchCheck,
} from "lucide-react";
import { useI18n } from "./I18nProvider";
import type { SessionUser } from "@/lib/permissions";

interface RoomOption {
  id: string;
  code: string;
  name: string;
  nameEn: string;
  nameAr: string;
  normalCapacity: number;
  maxCapacity: number;
  facilities: string[];
  freeUseEligible: boolean;
  status: string;
}

interface AlternativeSlot {
  kind: "OTHER_ROOM" | "OTHER_TIME";
  roomId: string;
  roomCode: string;
  roomName: string;
  roomNameEn: string;
  roomNameAr: string;
  buildingName: string;
  normalCapacity: number;
  maxCapacity: number;
  startTime: string;
  endTime: string;
}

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

export function NewReservationClient({ user }: { user: SessionUser }) {
  const router = useRouter();
  const sp = useSearchParams();
  const { t, pickName, locale } = useI18n();

  const [rooms, setRooms] = useState<RoomOption[]>([]);
  const [roomId, setRoomId] = useState(sp.get("roomId") || "");
  const [date, setDate] = useState(sp.get("date") || new Date().toISOString().slice(0, 10));
  const [startHHMM, setStartHHMM] = useState(sp.get("start") || "09:00");
  const [endHHMM, setEndHHMM] = useState(sp.get("end") || "11:00");
  const [usageType, setUsageType] = useState(
    user.role === "STUDENT" ? "FREE_USE" : "REGULAR_CLASS"
  );
  const [purpose, setPurpose] = useState("");
  const [headcount, setHeadcount] = useState(25);
  const [requiredEquipment, setRequiredEquipment] = useState<string[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [alternatives, setAlternatives] = useState<AlternativeSlot[]>([]);
  const [recheckStatus, setRecheckStatus] = useState<string>("");

  useEffect(() => {
    fetch("/api/rooms")
      .then((r) => r.json())
      .then((d) => {
        const list: RoomOption[] = d.rooms || [];
        const visible =
          user.role === "STUDENT" ? list.filter((r) => r.freeUseEligible) : list;
        setRooms(visible);
        if (!roomId && visible.length > 0) {
          setRoomId(visible[0].id);
        }
      });
  }, [user.role]);

  function toggleEq(eq: string) {
    setRequiredEquipment((prev) =>
      prev.includes(eq) ? prev.filter((x) => x !== eq) : [...prev, eq]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg("");
    setAlternatives([]);
    setRecheckStatus("");

    const startTime = `${date}T${startHHMM}:00+01:00`;
    const endTime = `${date}T${endHHMM}:00+01:00`;

    try {
      const res = await fetch("/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId,
          startTime,
          endTime,
          purpose,
          usageType,
          headcount,
          requiredEquipment,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        const translated = data.messageKey ? t(data.messageKey) : data.error;
        setErrorMsg(translated || "Error");
        if (Array.isArray(data.alternatives)) {
          setAlternatives(data.alternatives);
        }
        setSubmitting(false);
        return;
      }

      router.push(`/reservations/${data.reservation.id}`);
    } catch {
      setErrorMsg("Network error");
      setSubmitting(false);
    }
  }

  async function applyAndRecheckAlternative(alt: AlternativeSlot) {
    const startObj = new Date(alt.startTime);
    const endObj = new Date(alt.endTime);

    const fmtDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Algiers",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(startObj);
    const fmtTime = (d: Date) =>
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "Africa/Algiers",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(d);

    setRoomId(alt.roomId);
    setDate(fmtDate);
    setStartHHMM(fmtTime(startObj));
    setEndHHMM(fmtTime(endObj));
    setRecheckStatus("checking");

    const params = new URLSearchParams({
      startTime: alt.startTime,
      endTime: alt.endTime,
      availableOnly: "true",
    });
    const res = await fetch(`/api/rooms?${params.toString()}`);
    const data = await res.json();
    const stillFree = (data.rooms || []).some((r: RoomOption) => r.id === alt.roomId);
    setRecheckStatus(stillFree ? "available" : "busy");
    if (stillFree) {
      setErrorMsg("");
    }
  }

  const usageOptions =
    user.role === "STUDENT"
      ? ["FREE_USE"]
      : ["REGULAR_CLASS", "EXAM", "EVENT", "MEETING", "FREE_USE"];

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t("res.newTitle")}</h1>
          <p className="text-xs text-slate-500 mt-1">
            {user.role === "STUDENT" ? t("errors.studentFreeUseOnly") : ""}
          </p>
        </div>
        {user.role !== "STUDENT" && (
          <Link
            href="/reservations/recurrence"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800"
          >
            <Repeat className="w-4 h-4 text-blue-600" />
            <span>{t("res.recurringLink")}</span>
          </Link>
        )}
      </div>

      {errorMsg && (
        <div role="alert" data-testid="booking-error-alert" className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-3">
          <div className="flex items-start gap-2 text-sm font-semibold">
            <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600" />
            <span>{errorMsg}</span>
          </div>

          {alternatives.length > 0 && (
            <div className="bg-white rounded-lg border border-rose-200 p-3 space-y-2">
              <div className="text-xs font-bold text-slate-900">{t("res.conflictTitle")}</div>
              <div className="text-xs text-slate-600">{t("res.conflictSubtitle")}</div>
              <div className="space-y-2 pt-1">
                {alternatives.map((alt, idx) => {
                  const name = locale === "ar" ? alt.roomNameAr : locale === "en" ? alt.roomNameEn : alt.roomName;
                  return (
                    <div
                      key={`${alt.roomId}-${alt.startTime}-${idx}`}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50"
                    >
                      <div className="text-xs">
                        <div className="font-semibold text-slate-900">
                          <span className="ltr-code text-blue-700">{alt.roomCode}</span> — {name} ({alt.buildingName})
                        </div>
                        <div className="text-slate-600 mt-0.5">
                          {alt.kind === "OTHER_ROOM" ? t("res.alternativeSameTime") : t("res.alternativeSameRoom")} ·{" "}
                          <span className="ltr-code">
                            {new Date(alt.startTime).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })} →{" "}
                            {new Date(alt.endTime).toLocaleTimeString(locale, { timeStyle: "short" })}
                          </span>{" "}
                          · Cap: {alt.maxCapacity}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => applyAndRecheckAlternative(alt)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer shrink-0"
                      >
                        <SearchCheck className="w-3.5 h-3.5" />
                        <span>{t("res.selectAlternative")}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {recheckStatus === "available" && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{t("rooms.slotAvailable")} — {t("res.recheckSlot")} OK</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4 text-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t("res.room")}</label>
            <select
              required
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} — {pickName(r)} ({r.maxCapacity} max)
                </option>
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
              {usageOptions.map((u) => (
                <option key={u} value={u}>
                  {t(`usage.${u}`)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t("common.date")}</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t("common.startTime")}</label>
            <input
              type="time"
              required
              value={startHHMM}
              onChange={(e) => setStartHHMM(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t("common.endTime")}</label>
            <input
              type="time"
              required
              value={endHHMM}
              onChange={(e) => setEndHHMM(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">{t("res.purpose")}</label>
            <input
              type="text"
              required
              minLength={2}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="Cours / Examen / Réunion..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t("res.headcount")}</label>
            <input
              type="number"
              min={1}
              required
              value={headcount}
              onChange={(e) => setHeadcount(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg border border-slate-300"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-2">{t("res.requiredEquipment")}</label>
          <div className="flex flex-wrap gap-2">
            {FACILITIES_LIST.map((eq) => {
              const active = requiredEquipment.includes(eq);
              return (
                <button
                  key={eq}
                  type="button"
                  onClick={() => toggleEq(eq)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer ${
                    active
                      ? "bg-blue-600 text-white border-blue-600"
                      : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {t(`facility.${eq}`)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
          >
            <CalendarPlus className="w-4 h-4" />
            <span>{submitting ? t("common.loading") : t("res.submitBooking")}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
