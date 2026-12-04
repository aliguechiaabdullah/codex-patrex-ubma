"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Check, ExternalLink, QrCode, X } from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";
import {
  AlertBanner,
  Button,
  compactInputCls,
  EmptyState,
  LoadingSkeleton,
  PageHeader,
  SurfaceCard,
} from "./ui/Primitives";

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
    room: {
      id: string;
      code: string;
      name: string;
      nameEn: string;
      nameAr: string;
      building: { name: string };
    };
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

  if (loading) return <LoadingSkeleton rows={3} />;
  if (!data) return <EmptyState message={t("common.noResults")} />;

  const r = data.reservation;

  return (
    <div className="space-y-6">
      <PageHeader
        leading={
          <Link
            href="/reservations"
            className="p-2.5 rounded-xl bg-white border border-slate-200/90 hover:bg-slate-50 text-slate-700 ui-transition"
            aria-label={t("common.back")}
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          </Link>
        }
        title={r.purpose}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2 mt-1">
            <span className="px-2 py-0.5 rounded bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA] text-xs font-bold ltr-code">
              {r.referenceCode}
            </span>
            <StatusBadge kind="reservation" value={r.status} />
            {r.arbitrationRequired && r.arbitrationStatus !== "NONE" && (
              <StatusBadge kind="arbitration" value={r.arbitrationStatus} />
            )}
            <span className="text-xs px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-semibold ltr-code">
              {r.sourceSystem}
            </span>
          </span>
        }
      />

      {r.affectedByMaintenance && (
        <AlertBanner
          tone="warning"
          title={`${t("res.affectedByMaintenance")} (${r.affectedByMaintenance.ticketNumber})`}
        >
          <p>{t("res.affectedNotice")}</p>
          {data.alternatives.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-2">
              {data.alternatives.map((alt, idx) => (
                <Link
                  key={idx}
                  href={`/reservations/new?roomId=${alt.roomId}&date=${alt.startTime.slice(0, 10)}`}
                  className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-xs font-semibold text-amber-950 hover:bg-amber-100 ui-transition"
                >
                  <span className="ltr-code">{alt.roomCode}</span> — {alt.roomName}
                </Link>
              ))}
            </div>
          )}
        </AlertBanner>
      )}

      {actionError && (
        <AlertBanner tone="error" role="alert">
          {actionError}
        </AlertBanner>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <SurfaceCard className="p-5 sm:p-6 space-y-4 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-4 text-xs sm:text-sm">
              <span className="text-slate-500">{t("res.room")}</span>
              <Link
                href={`/rooms/${r.room.id}`}
                className="font-semibold text-[#B91C1C] hover:underline"
              >
                <span className="ltr-code">{r.room.code}</span> — {pickName(r.room)} (
                {r.room.building.name})
              </Link>
              <span className="text-slate-500">{t("res.usageType")}</span>
              <span className="font-semibold text-slate-900">{t(`usage.${r.usageType}`)}</span>
              <span className="text-slate-500">{t("common.date")}</span>
              <span className="font-semibold text-slate-900 ltr-code">
                {new Date(r.startTime).toLocaleString(locale, {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}{" "}
                → {new Date(r.endTime).toLocaleTimeString(locale, { timeStyle: "short" })}
              </span>
              <span className="text-slate-500">{t("res.headcount")}</span>
              <span className="font-semibold text-slate-900 ltr-code">{r.headcount}</span>
              <span className="text-slate-500">{t("common.staff")}</span>
              <span className="font-semibold text-slate-900">
                {r.requester.fullName} ({t(`role.${r.requester.role}`)})
              </span>
              {r.decisionReason && (
                <>
                  <span className="text-slate-500">{t("res.decisionReason")}</span>
                  <span className="font-semibold text-slate-900">{r.decisionReason}</span>
                </>
              )}
            </div>

            {(data.canApprove || data.canCancel) &&
              r.status !== "CANCELLED" &&
              r.status !== "REFUSED" && (
                <div className="pt-4 mt-2 border-t border-slate-100 space-y-3">
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder={t("res.decisionReason")}
                    className={compactInputCls}
                  />
                  <div className="flex flex-wrap gap-2">
                    {data.canApprove && r.status === "REQUESTED" && !r.arbitrationRequired && (
                      <>
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          onClick={() => runDecision("CONFIRM")}
                        >
                          <Check className="w-4 h-4" />
                          <span>{t("res.confirmBooking")}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          onClick={() => runDecision("REFUSE")}
                        >
                          <X className="w-4 h-4" />
                          <span>{t("res.refuseBooking")}</span>
                        </Button>
                      </>
                    )}
                    {data.canCancel && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => runDecision("CANCEL")}
                      >
                        <span>{t("res.cancelBooking")}</span>
                      </Button>
                    )}
                  </div>
                </div>
              )}
          </SurfaceCard>

          <SurfaceCard className="p-5 sm:p-6">
            <h2 className="font-bold text-slate-900 mb-4">{t("res.history")}</h2>
            <ol className="space-y-3.5 border-s-2 border-slate-200 ps-4">
              {r.histories.map((h) => (
                <li key={h.id} className="text-xs">
                  <div className="font-semibold text-slate-900">
                    {h.action} {h.toStatus ? `→ ${h.toStatus}` : ""}
                  </div>
                  <div className="text-slate-600 mt-0.5">{h.note}</div>
                  <div className="text-slate-400 mt-0.5">
                    {h.actor?.fullName || "System"} ·{" "}
                    <span className="ltr-code">
                      {new Date(h.createdAt).toLocaleString(locale)}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          </SurfaceCard>
        </div>

        {/* QR Access Pass Card */}
        <SurfaceCard className="p-5 sm:p-6 h-fit">
          <h2 className="font-bold text-slate-900 flex items-center gap-2 mb-3">
            <QrCode className="w-4 h-4 text-[#B91C1C]" />
            <span>{t("res.qrCode")}</span>
          </h2>
          {r.status === "CONFIRMED" && data.qrDataUrl ? (
            <div className="text-center space-y-3">
              <div className="inline-block p-3 rounded-2xl bg-white border border-slate-200 shadow-xs">
                <img src={data.qrDataUrl} alt={`QR ${r.referenceCode}`} className="mx-auto" />
              </div>
              <div className="text-xs font-semibold text-slate-700 ltr-code block">
                {r.referenceCode}
              </div>
              {data.verifyUrl && (
                <div>
                  <Link
                    href={data.verifyUrl.replace(/^https?:\/\/[^/]+/, "")}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B91C1C] hover:text-[#991B1B] hover:underline"
                  >
                    <span>Scan / Verify Status</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <div className="surface-inset rounded-xl p-4 text-xs text-slate-600 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <span>
                {t("resStatus." + r.status)} — QR code is only issued for confirmed reservations.
              </span>
            </div>
          )}
        </SurfaceCard>
      </div>
    </div>
  );
}
