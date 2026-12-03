"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Check, ExternalLink, QrCode, X } from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";

interface ReservationDetailData {
  reservation: {
    id: string;
    referenceCode: string;
    purpose: string;
    usageType: string;
    status: string;
    headcount: number;
    requiredEquipment: string[];
    startTime: string;
    endTime: string;
    arbitrationRequired: boolean;
    arbitrationStatus: string;
    arbitrationScope: string | null;
    decisionReason: string | null;
    sourceSystem: string;
    affectedByMaintenance: {
      id: string;
      ticketNumber: string;
      scheduledStart: string;
      scheduledEnd: string;
    } | null;
    room: { id: string; code: string; name: string; nameEn: string; nameAr: string; building: { name: string } };
    requester: { fullName: string; email: string; role: string };
    histories: Array<{
      id: string;
      action: string;
      fromStatus: string | null;
      toStatus: string | null;
      note: string | null;
      createdAt: string;
      actor: { fullName: string; role: string } | null;
    }>;
  };
  qrDataUrl: string | null;
  verifyUrl: string | null;
  alternatives: Array<{
    roomId: string;
    roomCode: string;
    roomName: string;
    startTime: string;
    endTime: string;
  }>;
  canApprove: boolean;
  canCancel: boolean;
}

export function ReservationDetailClient({ reservationId }: { reservationId: string }) {
  const { t, pickName, locale } = useI18n();
  const [data, setData] = useState<ReservationDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [reason, setReason] = useState("");
  const [actionError, setActionError] = useState("");

  async function load() {
    setLoading(true);
    const res = await fetch(`/api/reservations/${reservationId}`);
    if (res.ok) {
      setData(await res.json());
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, [reservationId]);

  async function runDecision(decision: "CONFIRM" | "REFUSE" | "CANCEL") {
    setActionError("");
    const res = await fetch(`/api/reservations/${reservationId}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, reason }),
    });
    const out = await res.json();
    if (!res.ok) {
      setActionError(out.messageKey ? t(out.messageKey) : out.error);
      return;
    }
    setReason("");
    load();
  }

  if (loading) return <div className="h-48 bg-white rounded-xl border animate-pulse" />;
  if (!data) return <div className="p-8 bg-white rounded-xl border text-center">{t("common.noResults")}</div>;

  const r = data.reservation;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/reservations" className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50">
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 text-xs font-bold ltr-code">
                {r.referenceCode}
              </span>
              <StatusBadge kind="reservation" value={r.status} />
              {r.arbitrationRequired && r.arbitrationStatus !== "NONE" && (
                <StatusBadge kind="arbitration" value={r.arbitrationStatus} />
              )}
              <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600 ltr-code">
                {r.sourceSystem}
              </span>
            </div>
            <h1 className="text-xl font-bold text-slate-900 mt-1">{r.purpose}</h1>
          </div>
        </div>
      </div>

      {r.affectedByMaintenance && (
        <div className="p-4 rounded-xl bg-orange-50 border border-orange-200 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-orange-900">
            <AlertTriangle className="w-4 h-4 text-orange-600" />
            <span>
              {t("res.affectedByMaintenance")} (<span className="ltr-code">{r.affectedByMaintenance.ticketNumber}</span>)
            </span>
          </div>
          <p className="text-xs text-orange-800">{t("res.affectedNotice")}</p>
          {data.alternatives.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {data.alternatives.map((alt, idx) => (
                <Link
                  key={idx}
                  href={`/reservations/new?roomId=${alt.roomId}&date=${alt.startTime.slice(0, 10)}`}
                  className="px-2.5 py-1 rounded bg-white border border-orange-300 text-xs font-semibold text-orange-900 hover:bg-orange-100"
                >
                  <span className="ltr-code">{alt.roomCode}</span> — {alt.roomName}
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {actionError && (
        <div role="alert" className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm">
          {actionError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-y-2.5 text-xs sm:text-sm">
              <span className="text-slate-500">{t("res.room")}</span>
              <Link href={`/rooms/${r.room.id}`} className="font-semibold text-blue-700 hover:underline">
                <span className="ltr-code">{r.room.code}</span> — {pickName(r.room)} ({r.room.building.name})
              </Link>
              <span className="text-slate-500">{t("res.usageType")}</span>
              <span className="font-medium">{t(`usage.${r.usageType}`)}</span>
              <span className="text-slate-500">{t("common.date")}</span>
              <span className="font-medium ltr-code">
                {new Date(r.startTime).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })} →{" "}
                {new Date(r.endTime).toLocaleTimeString(locale, { timeStyle: "short" })}
              </span>
              <span className="text-slate-500">{t("res.headcount")}</span>
              <span className="font-medium">{r.headcount}</span>
              <span className="text-slate-500">{t("common.staff")}</span>
              <span className="font-medium">{r.requester.fullName} ({t(`role.${r.requester.role}`)})</span>
              {r.decisionReason && (
                <>
                  <span className="text-slate-500">{t("res.decisionReason")}</span>
                  <span className="font-medium">{r.decisionReason}</span>
                </>
              )}
            </div>

            {(data.canApprove || data.canCancel) && r.status !== "CANCELLED" && r.status !== "REFUSED" && (
              <div className="pt-4 mt-2 border-t border-slate-100 space-y-3">
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={t("res.decisionReason")}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  {data.canApprove && r.status === "REQUESTED" && !r.arbitrationRequired && (
                    <>
                      <button
                        type="button"
                        onClick={() => runDecision("CONFIRM")}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        <span>{t("res.confirmBooking")}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => runDecision("REFUSE")}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                        <span>{t("res.refuseBooking")}</span>
                      </button>
                    </>
                  )}
                  {data.canCancel && (
                    <button
                      type="button"
                      onClick={() => runDecision("CANCEL")}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      <span>{t("res.cancelBooking")}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <h2 className="font-semibold text-slate-900 mb-3">{t("res.history")}</h2>
            <ol className="space-y-3 border-s-2 border-slate-200 ps-4">
              {r.histories.map((h) => (
                <li key={h.id} className="text-xs">
                  <div className="font-semibold text-slate-900">
                    {h.action} {h.toStatus ? `→ ${h.toStatus}` : ""}
                  </div>
                  <div className="text-slate-600">{h.note}</div>
                  <div className="text-slate-400 mt-0.5">
                    {h.actor?.fullName || "System"} ·{" "}
                    <span className="ltr-code">{new Date(h.createdAt).toLocaleString(locale)}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>

        {/* QR Pass Card (only when CONFIRMED) */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 h-fit">
          <h2 className="font-semibold text-slate-900 flex items-center gap-2 mb-3">
            <QrCode className="w-4 h-4 text-blue-600" />
            <span>{t("res.qrCode")}</span>
          </h2>
          {r.status === "CONFIRMED" && data.qrDataUrl ? (
            <div className="text-center space-y-3">
              <img
                src={data.qrDataUrl}
                alt={`QR ${r.referenceCode}`}
                className="mx-auto border border-slate-200 rounded-lg p-2 bg-white"
              />
              <div className="text-xs text-slate-600 ltr-code">{r.referenceCode}</div>
              {data.verifyUrl && (
                <Link
                  href={data.verifyUrl.replace(/^https?:\/\/[^/]+/, "")}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                >
                  <span>Scan / Verify Status</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              {t("resStatus." + r.status)} — QR code is only issued for confirmed reservations.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
