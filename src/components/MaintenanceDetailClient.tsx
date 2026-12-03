"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, CheckCircle2, Lock, Wrench } from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";

interface TicketDetailResponse {
  ticket: {
    id: string;
    ticketNumber: string;
    description: string;
    urgency: string;
    photoPath: string | null;
    status: string;
    progressPercent: number;
    scheduledStart: string | null;
    scheduledEnd: string | null;
    providerType: string | null;
    providerName: string | null;
    quoteAmount: number | null;
    quoteCurrency: string;
    r7Decision: string | null;
    r7DecisionNote: string | null;
    actualCost: number | null;
    room: { id: string; code: string; name: string; nameEn: string; nameAr: string; building: { name: string } };
    reporter: { fullName: string; email: string };
    timelines: Array<{
      id: string;
      status: string;
      progressPercent: number;
      note: string;
      createdAt: string;
      actor: { fullName: string } | null;
    }>;
    affectedReservations: Array<{
      id: string;
      referenceCode: string;
      purpose: string;
      startTime: string;
      endTime: string;
      requester: { fullName: string };
      alternatives: Array<{
        roomId: string;
        roomCode: string;
        roomName: string;
        startTime: string;
        endTime: string;
      }>;
    }>;
  };
  permissions: {
    canManage: boolean;
    canViewCosts: boolean;
    canDecideR7: boolean;
  };
}

export function MaintenanceDetailClient({ ticketId }: { ticketId: string }) {
  const { t, pickName, locale } = useI18n();
  const [data, setData] = useState<TicketDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  // Schedule form state
  const [schedDate, setSchedDate] = useState(new Date().toISOString().slice(0, 10));
  const [schedStart, setSchedStart] = useState("10:00");
  const [schedEnd, setSchedEnd] = useState("13:00");
  const [providerType, setProviderType] = useState<"INTERNAL" | "EXTERNAL">("EXTERNAL");
  const [providerName, setProviderName] = useState("ClimTech Algérie");
  const [quoteAmount, setQuoteAmount] = useState("25000");

  async function load() {
    setLoading(true);
    const res = await fetch(`/api/maintenance/${ticketId}`);
    if (res.ok) {
      const json: TicketDetailResponse = await res.json();
      setData(json);
      if (json.ticket.providerName) setProviderName(json.ticket.providerName);
      if (json.ticket.quoteAmount !== null) setQuoteAmount(String(json.ticket.quoteAmount));
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, [ticketId]);

  async function handleSchedule(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    const res = await fetch(`/api/maintenance/${ticketId}/schedule`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scheduledStart: `${schedDate}T${schedStart}:00+01:00`,
        scheduledEnd: `${schedDate}T${schedEnd}:00+01:00`,
        providerType,
        providerName,
        quoteAmount: quoteAmount ? Number(quoteAmount) : null,
      }),
    });
    const out = await res.json();
    if (!res.ok) {
      setErrorMsg(out.messageKey ? t(out.messageKey) : out.error);
      return;
    }
    load();
  }

  async function handleTransition(status: "IN_PROGRESS" | "ACCEPTED" | "CLOSED", progressPercent: number) {
    setErrorMsg("");
    const res = await fetch(`/api/maintenance/${ticketId}/transition`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status,
        progressPercent,
        actualCost: status === "ACCEPTED" && quoteAmount ? Number(quoteAmount) : undefined,
      }),
    });
    const out = await res.json();
    if (!res.ok) {
      setErrorMsg(out.messageKey ? t(out.messageKey) : out.error);
      return;
    }
    load();
  }

  async function handleR7(decision: "APPROVED" | "REJECTED") {
    setErrorMsg("");
    const res = await fetch("/api/r7/quote-decision", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticketId, decision }),
    });
    if (res.ok) load();
  }

  if (loading) return <div className="h-48 bg-white rounded-xl border animate-pulse" />;
  if (!data) return <div className="p-8 bg-white rounded-xl border text-center">{t("common.noResults")}</div>;

  const tk = data.ticket;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/maintenance" className="p-2 rounded-lg border border-slate-200 bg-white">
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 text-xs font-bold ltr-code">
                {tk.ticketNumber}
              </span>
              <StatusBadge kind="urgency" value={tk.urgency} />
              <StatusBadge kind="maintenance" value={tk.status} />
            </div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 mt-1">{tk.description}</h1>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-y-2 text-xs sm:text-sm">
              <span className="text-slate-500">{t("res.room")}</span>
              <Link href={`/rooms/${tk.room.id}`} className="font-semibold text-blue-700 hover:underline">
                <span className="ltr-code">{tk.room.code}</span> — {pickName(tk.room)}
              </Link>
              <span className="text-slate-500">{t("maint.progress")}</span>
              <span className="font-semibold">{tk.progressPercent}%</span>
              {tk.scheduledStart && tk.scheduledEnd && (
                <>
                  <span className="text-slate-500">{t("maint.scheduleWindow")}</span>
                  <span className="ltr-code font-medium">
                    {new Date(tk.scheduledStart).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })} →{" "}
                    {new Date(tk.scheduledEnd).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })}
                  </span>
                </>
              )}
              {tk.providerName && (
                <>
                  <span className="text-slate-500">{t("maint.providerName")}</span>
                  <span className="font-medium">
                    {tk.providerName} ({tk.providerType ? t(`provider.${tk.providerType}`) : ""})
                  </span>
                </>
              )}
            </div>

            {tk.photoPath && (
              <div>
                <div className="text-xs font-medium text-slate-500 mb-1.5">{t("maint.photo")}</div>
                <img
                  src={`/api/files/${tk.photoPath}`}
                  alt={tk.ticketNumber}
                  className="rounded-lg max-h-64 border border-slate-200 object-cover"
                />
              </div>
            )}

            {!data.permissions.canViewCosts && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
                <Lock className="w-4 h-4 text-slate-400" />
                <span>{t("maint.costsHidden")}</span>
              </div>
            )}
          </div>

          {/* Affected reservations */}
          {tk.affectedReservations.length > 0 && (
            <div className="bg-orange-50 rounded-xl border border-orange-200 p-5 space-y-3">
              <div className="flex items-center gap-2 font-bold text-orange-950 text-sm">
                <AlertTriangle className="w-4 h-4 text-orange-600" />
                <span>{t("maint.affectedBookings")} ({tk.affectedReservations.length})</span>
              </div>
              <div className="space-y-3">
                {tk.affectedReservations.map((ar) => (
                  <div key={ar.id} className="bg-white rounded-lg border border-orange-200 p-3 text-xs space-y-1.5">
                    <div className="font-semibold text-slate-900">
                      <Link href={`/reservations/${ar.id}`} className="ltr-code text-blue-700 hover:underline">
                        {ar.referenceCode}
                      </Link>{" "}
                      — {ar.purpose} ({ar.requester.fullName})
                    </div>
                    <div className="text-slate-500 ltr-code">
                      {new Date(ar.startTime).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })} →{" "}
                      {new Date(ar.endTime).toLocaleTimeString(locale, { timeStyle: "short" })}
                    </div>
                    {ar.alternatives.length > 0 && (
                      <div className="pt-1">
                        <span className="font-medium text-slate-700">{t("maint.suggestedAlternatives")}: </span>
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          {ar.alternatives.map((alt, i) => (
                            <span key={i} className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-900 ltr-code">
                              {alt.roomCode} ({new Date(alt.startTime).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })})
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Timeline */}
          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <h2 className="font-semibold text-slate-900 mb-3">{t("maint.timeline")}</h2>
            <ol className="space-y-3 border-s-2 border-slate-200 ps-4">
              {tk.timelines.map((tl) => (
                <li key={tl.id} className="text-xs">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <StatusBadge kind="maintenance" value={tl.status} />
                    <span>{tl.progressPercent}%</span>
                  </div>
                  <div className="text-slate-700 mt-1">{tl.note}</div>
                  <div className="text-slate-400 mt-0.5">
                    {tl.actor?.fullName || "System"} ·{" "}
                    <span className="ltr-code">{new Date(tl.createdAt).toLocaleString(locale)}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>

        {/* Right column: ATS Operations & Local R7 Mock */}
        <div className="space-y-6">
          {data.permissions.canManage && tk.status !== "CLOSED" && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
              <h2 className="font-semibold text-slate-900 flex items-center gap-2 text-sm">
                <Wrench className="w-4 h-4 text-blue-600" />
                <span>{t("maint.scheduleWindow")}</span>
              </h2>
              <form onSubmit={handleSchedule} className="space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">{t("common.date")}</label>
                  <input
                    type="date"
                    required
                    value={schedDate}
                    onChange={(e) => setSchedDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">{t("common.startTime")}</label>
                    <input
                      type="time"
                      required
                      value={schedStart}
                      onChange={(e) => setSchedStart(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">{t("common.endTime")}</label>
                    <input
                      type="time"
                      required
                      value={schedEnd}
                      onChange={(e) => setSchedEnd(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">{t("maint.providerType")}</label>
                  <select
                    value={providerType}
                    onChange={(e) => setProviderType(e.target.value as "INTERNAL" | "EXTERNAL")}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="INTERNAL">{t("provider.INTERNAL")}</option>
                    <option value="EXTERNAL">{t("provider.EXTERNAL")}</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">{t("maint.providerName")}</label>
                  <input
                    type="text"
                    required
                    value={providerName}
                    onChange={(e) => setProviderName(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">{t("maint.quoteAmount")}</label>
                  <input
                    type="number"
                    min={0}
                    value={quoteAmount}
                    onChange={(e) => setQuoteAmount(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer"
                >
                  {t("maint.scheduleWindow")}
                </button>
              </form>

              <div className="pt-3 border-t border-slate-100 space-y-2">
                {tk.status !== "IN_PROGRESS" && tk.status !== "ACCEPTED" && (
                  <button
                    type="button"
                    onClick={() => handleTransition("IN_PROGRESS", 60)}
                    className="w-full py-2 rounded-lg border border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-900 text-xs font-semibold cursor-pointer"
                  >
                    {t("maintStatus.IN_PROGRESS")} (60%)
                  </button>
                )}
                {tk.status !== "ACCEPTED" && (
                  <button
                    type="button"
                    onClick={() => handleTransition("ACCEPTED", 100)}
                    className="w-full py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer flex items-center justify-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{t("maint.acceptWork")}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleTransition("CLOSED", 100)}
                  className="w-full py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  {t("maint.closeTicket")}
                </button>
              </div>
            </div>
          )}

          {data.permissions.canViewCosts && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3 text-xs">
              <div className="font-bold text-slate-900">{t("maint.r7Panel")}</div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">{t("maint.quoteAmount")}:</span>
                <span className="font-bold ltr-code">{tk.quoteAmount ?? 0} {tk.quoteCurrency}</span>
              </div>
              {tk.r7Decision && <StatusBadge kind="r7" value={tk.r7Decision} />}
              {data.permissions.canDecideR7 && (
                <div className="grid grid-cols-2 gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => handleR7("APPROVED")}
                    className="py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                  >
                    {t("maint.r7Approve")}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleR7("REJECTED")}
                    className="py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer"
                  >
                    {t("maint.r7Reject")}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
