"use client";

import React, { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  Repeat,
  SearchCheck,
} from "lucide-react";
import { useI18n } from "./I18nProvider";
import {
  AlertBanner,
  Button,
  ButtonLink,
  inputCls,
  labelCls,
  PageHeader,
  selectCls,
  SurfaceCard,
} from "./ui/Primitives";
import {
  DEFAULT_TIMETABLE_SLOTS,
  getBreakSlots,
  getTeachingSlots,
  type TimetableGridSlot,
} from "@/lib/timetable-slots";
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
  const [timetableSlots, setTimetableSlots] =
    useState<TimetableGridSlot[]>(DEFAULT_TIMETABLE_SLOTS);
  const [roomId, setRoomId] = useState(sp.get("roomId") || "");
  const [date, setDate] = useState(
    sp.get("date") || new Date(Date.now() + 48 * 3600 * 1000).toISOString().slice(0, 10)
  );
  const [startHHMM, setStartHHMM] = useState(sp.get("start") || "08:00");
  const [endHHMM, setEndHHMM] = useState(sp.get("end") || "09:30");
  const [usageType, setUsageType] = useState("REGULAR_CLASS");
  const [isEmd, setIsEmd] = useState(false);
  const [wheelchairAccessRequired, setWheelchairAccessRequired] = useState(false);
  const [purpose, setPurpose] = useState("");
  const [headcount, setHeadcount] = useState(25);
  const [requiredEquipment, setRequiredEquipment] = useState<string[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [alternatives, setAlternatives] = useState<AlternativeSlot[]>([]);
  const [recheckStatus, setRecheckStatus] = useState<string>("");

  useEffect(() => {
    fetch("/api/rooms?bookable=true")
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
    fetch("/api/timetable-slots")
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.slots) && d.slots.length > 0) {
          setTimetableSlots(d.slots);
        }
      })
      .catch(() => {});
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
          isEmd: isEmd || usageType === "EXAM",
          headcount,
          requiredEquipment,
          wheelchairAccessRequired,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        const translated = data.messageKey ? t(data.messageKey) : data.error;
        const prefix = data.ruleId ? `[${data.ruleId}] ` : "";
        setErrorMsg(`${prefix}${translated || data.error || "Error"}`);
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

  const usageOptions = [
    "REGULAR_CLASS",
    "EXAM",
    "DEFENSE",
    "EVENT",
    "MEETING",
    "FREE_USE",
    "EXTERNAL_RENTAL",
  ];

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <PageHeader
        title={t("res.newTitle")}
        subtitle={user.role === "STUDENT" ? t("errors.studentFreeUseOnly") : undefined}
        actions={
          user.role !== "STUDENT" ? (
            <ButtonLink href="/reservations/recurrence" variant="secondary" size="sm">
              <Repeat className="w-4 h-4 text-[#B91C1C]" />
              <span>{t("res.recurringLink")}</span>
            </ButtonLink>
          ) : undefined
        }
      />

      {errorMsg && (
        <div
          role="alert"
          data-testid="booking-error-alert"
          className="p-4 sm:p-5 rounded-2xl bg-rose-50/95 border border-rose-200 text-rose-950 space-y-3"
        >
          <div className="flex items-start gap-2.5 text-sm font-semibold">
            <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600 mt-0.5" />
            <span>{errorMsg}</span>
          </div>

          {alternatives.length > 0 && (
            <div className="bg-white rounded-xl border border-rose-200/80 p-3.5 space-y-2.5">
              <div>
                <div className="text-xs font-bold text-slate-900">{t("res.conflictTitle")}</div>
                <div className="text-xs text-slate-600">{t("res.conflictSubtitle")}</div>
              </div>
              <div className="space-y-2">
                {alternatives.map((alt, idx) => {
                  const name =
                    locale === "ar"
                      ? alt.roomNameAr
                      : locale === "en"
                        ? alt.roomNameEn
                        : alt.roomName;
                  return (
                    <div
                      key={`${alt.roomId}-${alt.startTime}-${idx}`}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70"
                    >
                      <div className="text-xs">
                        <div className="font-semibold text-slate-900">
                          <span className="ltr-code text-[#991B1B]">{alt.roomCode}</span> — {name} (
                          {alt.buildingName})
                        </div>
                        <div className="text-slate-600 mt-0.5">
                          {alt.kind === "OTHER_ROOM"
                            ? t("res.alternativeSameTime")
                            : t("res.alternativeSameRoom")}{" "}
                          ·{" "}
                          <span className="ltr-code">
                            {new Date(alt.startTime).toLocaleString(locale, {
                              dateStyle: "short",
                              timeStyle: "short",
                            })}{" "}
                            →{" "}
                            {new Date(alt.endTime).toLocaleTimeString(locale, {
                              timeStyle: "short",
                            })}
                          </span>{" "}
                          · Cap: {alt.maxCapacity}
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        onClick={() => applyAndRecheckAlternative(alt)}
                        className="shrink-0"
                      >
                        <SearchCheck className="w-3.5 h-3.5" />
                        <span>{t("res.selectAlternative")}</span>
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {recheckStatus === "available" && (
        <AlertBanner tone="success">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {t("rooms.slotAvailable")} — {t("res.recheckSlot")} OK
          </span>
        </AlertBanner>
      )}

      <SurfaceCard className="p-5 sm:p-7">
        <form onSubmit={handleSubmit} className="space-y-5 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>{t("res.room")}</label>
              <select
                required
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
                {usageOptions.map((u) => (
                  <option key={u} value={u}>
                    {t(`usage.${u}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-6 text-xs text-[#374151]">
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={isEmd || usageType === "EXAM"}
                disabled={usageType === "EXAM"}
                onChange={(e) => setIsEmd(e.target.checked)}
              />
              Session Examen / EMD (RG-07 — vérifie la capacité d&apos;examen 50%)
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={wheelchairAccessRequired}
                onChange={(e) => setWheelchairAccessRequired(e.target.checked)}
              />
              Accès PMR / Fauteuil requis (RG-06)
            </label>
          </div>

          {/* Official timetable fixed slots selector (always shown; mandatory for REGULAR_CLASS) */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={labelCls}>{t("cal.slotsSelectedPeriod")}</span>
              {usageType === "REGULAR_CLASS" && (
                <span className="text-[11px] text-[#4B5563]">{t("cal.selectSlotHint")}</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {getTeachingSlots(timetableSlots).map((slot) => {
                const selectedSlot = startHHMM === slot.startTime && endHHMM === slot.endTime;
                return (
                  <button
                    key={slot.id}
                    type="button"
                    onClick={() => {
                      setStartHHMM(slot.startTime);
                      setEndHHMM(slot.endTime);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border ui-transition cursor-pointer ltr-code ${
                      selectedSlot
                        ? "bg-[var(--ubma-button)] text-white border-[var(--ubma-button-hover)]"
                        : "bg-white text-[#374151] border-[#CBD2DC] hover:bg-[#F9FAFB]"
                    }`}
                  >
                    {slot.startTime}–{slot.endTime}
                  </button>
                );
              })}
              {getBreakSlots(timetableSlots).map((brk) => (
                <span
                  key={brk.id}
                  aria-disabled="true"
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] select-none ltr-code"
                >
                  {brk.startTime}–{brk.endTime} · {t("alloc.breakBlocked")}
                </span>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>{t("common.date")}</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>{t("common.startTime")}</label>
              <input
                type="time"
                required
                disabled={usageType === "REGULAR_CLASS"}
                value={startHHMM}
                onChange={(e) => setStartHHMM(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>{t("common.endTime")}</label>
              <input
                type="time"
                required
                disabled={usageType === "REGULAR_CLASS"}
                value={endHHMM}
                onChange={(e) => setEndHHMM(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className={labelCls}>{t("res.purpose")}</label>
              <input
                type="text"
                required
                minLength={2}
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="Cours / Examen / Réunion..."
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>{t("res.headcount")}</label>
              <input
                type="number"
                min={1}
                required
                value={headcount}
                onChange={(e) => setHeadcount(Number(e.target.value))}
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <span className={labelCls}>{t("res.requiredEquipment")}</span>
            <div className="flex flex-wrap gap-2">
              {FACILITIES_LIST.map((eq) => {
                const active = requiredEquipment.includes(eq);
                return (
                  <button
                    key={eq}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleEq(eq)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border ui-transition cursor-pointer ${
                      active
                        ? "bg-[var(--ubma-button)] text-white border-[var(--ubma-button-hover)] shadow-xs"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {t(`facility.${eq}`)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex justify-end">
            <Button type="submit" variant="primary" size="lg" disabled={submitting}>
              <CalendarPlus className="w-4 h-4" />
              <span>{submitting ? t("common.loading") : t("res.submitBooking")}</span>
            </Button>
          </div>
        </form>
      </SurfaceCard>
    </div>
  );
}
