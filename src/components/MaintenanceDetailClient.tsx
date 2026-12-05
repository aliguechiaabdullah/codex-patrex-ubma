"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarClock, CheckCircle2, Clock, Lock, ShieldAlert, Wrench } from "lucide-react";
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

interface TicketDetailResponse {
  ticket: {
    id: string;
    ticketNumber: string;
    description: string;
    urgency: string;
    photoPath: string | null;
    status: string;
    progressPercent: number;
    isBlocking: boolean;
    slaHours: number;
    dueAt: string | null;
    escalationLevel: number;
    isRecurrentAlert: boolean;
    scheduledStart: string | null;
    scheduledEnd: string | null;
    providerType: string | null;
    providerName: string | null;
    assignedAgent: { id: string; fullName: string } | null;
    inventoryItem: { id: string; inventoryCode: string; description: string } | null;
    quoteAmount: number | null;
    quoteCurrency: string;
    r7Decision: string | null;
    r7DecisionNote: string | null;
    actualCost: number | null;
    room: {
      id: string;
      code: string;
      name: string;
      nameEn: string;
      nameAr: string;
      building: { name: string };
    };
    reporter: { fullName: string; email?: string | null };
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
  availableAgents?: Array<{ id: string; fullName: string }>;
  permissions: {
    canManage: boolean;
    canSchedule?: boolean;
    canExecute?: boolean;
    canViewCosts: boolean;
    canDecideR7: boolean;
  };
}

export function MaintenanceDetailClient({ ticketId }: { ticketId: string }) {
  const { t, pickName, locale } = useI18n();
  const [data, setData] = useState<TicketDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  const [schedDate, setSchedDate] = useState(new Date().toISOString().slice(0, 10));
  const [schedStart, setSchedStart] = useState("10:00");
  const [schedEnd, setSchedEnd] = useState("13:00");
  const [providerType, setProviderType] = useState<"INTERNAL" | "EXTERNAL">("EXTERNAL");
  const [providerName, setProviderName] = useState("ClimTech Algérie");
  const [isBlocking, setIsBlocking] = useState(true);
  const [assignedAgentId, setAssignedAgentId] = useState("");
  const [quoteAmount, setQuoteAmount] = useState("25000");

  async function load() {
    setLoading(true);
    const res = await fetch(`/api/maintenance/${ticketId}`);
    if (res.ok) {
      const json: TicketDetailResponse = await res.json();
      setData(json);
      if (json.ticket.providerName) setProviderName(json.ticket.providerName);
      if (json.ticket.quoteAmount != null) setQuoteAmount(String(json.ticket.quoteAmount));
      setIsBlocking(json.ticket.isBlocking);
      setAssignedAgentId(json.ticket.assignedAgent?.id ?? "");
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
        isBlocking,
        assignedAgentId: assignedAgentId || null,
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

  async function handleTransition(
    status: "IN_PROGRESS" | "ACCEPTED" | "CLOSED",
    progressPercent: number
  ) {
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

  if (loading) return <LoadingSkeleton rows={3} />;
  if (!data) return <EmptyState message={t("common.noResults")} />;

  const tk = data.ticket;
  const stageOrder = ["REPORTED", "SCHEDULED", "IN_PROGRESS", "ACCEPTED", "CLOSED"] as const;
  const activeStageIndex = Math.max(0, stageOrder.indexOf(tk.status as (typeof stageOrder)[number]));

  return (
    <div className="space-y-6">
      <PageHeader
        leading={
          <Link
            href="/maintenance"
            className="p-2.5 rounded-xl bg-white border border-slate-200/90 hover:bg-slate-50 text-slate-700 ui-transition"
            aria-label={t("common.back")}
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          </Link>
        }
        title={tk.description}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2 mt-1">
            <span className="px-2 py-0.5 rounded-md bg-[#FEF2F2] text-[#991B1B] text-xs font-bold ltr-code">
              {tk.ticketNumber}
            </span>
            <StatusBadge kind="urgency" value={tk.urgency} />
            <StatusBadge kind="maintenance" value={tk.status} />
            <span className="px-2 py-0.5 rounded bg-[#F1F3F5] text-xs font-semibold text-[#374151]">
              {tk.isBlocking ? t("maint.blocking") : t("maint.nonBlocking")}
            </span>
            {tk.isRecurrentAlert && (
              <span className="px-2 py-0.5 rounded bg-[#FFF7ED] text-[#9A3412] text-xs font-bold">
                {t("maint.recurrent")}
              </span>
            )}
            {tk.dueAt && (
              <span className="px-2 py-0.5 rounded bg-[#F8FAFC] border border-[#E2E5EA] text-xs ltr-code inline-flex items-center gap-1">
                <Clock className="w-3 h-3 text-[#6B7280]" />
                SLA {tk.slaHours}h · Éch: {new Date(tk.dueAt).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })}
                {tk.escalationLevel > 0 ? ` (Esc.${tk.escalationLevel})` : ""}
              </span>
            )}
          </span>
        }
      />

      {errorMsg && (
        <AlertBanner tone="error" role="alert">
          {errorMsg}
        </AlertBanner>
      )}

      {/* Horizontal SLA & Execution Stage Stepper */}
      <SurfaceCard className="p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-bold text-[#111827] flex items-center gap-2">
            <span>Progression technique & SLA</span>
            {tk.escalationLevel > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-50 text-red-800 border border-red-200 font-bold">
                <ShieldAlert className="w-3 h-3" /> Escalade N{tk.escalationLevel}
              </span>
            )}
          </div>
          <span className="font-extrabold text-[#047857] ltr-code">{tk.progressPercent}%</span>
        </div>
        <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
          <div
            className="h-full rounded-full bg-[#047857] ui-transition"
            style={{ width: `${Math.min(100, Math.max(0, tk.progressPercent))}%` }}
          />
        </div>
        <ol className="grid grid-cols-5 gap-2 pt-1 text-[11px]">
          {stageOrder.map((st, idx) => {
            const done = idx <= activeStageIndex;
            const current = idx === activeStageIndex;
            return (
              <li
                key={st}
                className={`rounded-lg px-2 py-1.5 text-center font-semibold border ${
                  current
                    ? "bg-[#047857] text-white border-[#047857]"
                    : done
                      ? "bg-emerald-50 text-emerald-900 border-emerald-200"
                      : "bg-slate-50 text-slate-500 border-slate-200"
                }`}
              >
                {t(`maintStatus.${st}`)}
              </li>
            );
          })}
        </ol>
        {tk.scheduledStart && tk.scheduledEnd && (
          <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
            <span className="inline-flex items-center gap-1.5 font-bold">
              <CalendarClock className="w-4 h-4 text-amber-700" />
              {tk.isBlocking ? "Fenêtre bloquante active sur la salle" : "Intervention planifiée"}
            </span>
            <span className="ltr-code font-semibold">
              {new Date(tk.scheduledStart).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}
              {" → "}
              {new Date(tk.scheduledEnd).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}
            </span>
          </div>
        )}
      </SurfaceCard>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <SurfaceCard className="p-5 sm:p-6 space-y-4 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-2.5 gap-x-4 text-xs sm:text-sm">
              <span className="text-slate-500">{t("res.room")}</span>
              <Link
                href={`/rooms/${tk.room.id}`}
                className="font-semibold text-[#991B1B] hover:underline"
              >
                <span className="ltr-code">{tk.room.code}</span> — {pickName(tk.room)}
              </Link>
              <span className="text-slate-500">{t("maint.progress")}</span>
              <span className="font-bold text-slate-900 ltr-code">{tk.progressPercent}%</span>
              {tk.scheduledStart && tk.scheduledEnd && (
                <>
                  <span className="text-slate-500">{t("maint.scheduleWindow")}</span>
                  <span className="ltr-code font-semibold text-slate-900">
                    {new Date(tk.scheduledStart).toLocaleString(locale, {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}{" "}
                    →{" "}
                    {new Date(tk.scheduledEnd).toLocaleString(locale, {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </span>
                </>
              )}
              {tk.providerName && (
                <>
                  <span className="text-slate-500">{t("maint.providerName")}</span>
                  <span className="font-semibold text-slate-900">
                    {tk.providerName} (
                    {tk.providerType ? t(`provider.${tk.providerType}`) : ""})
                  </span>
                </>
              )}
            </div>

            {tk.photoPath && (
              <div>
                <div className="text-xs font-semibold text-slate-500 mb-2">{t("maint.photo")}</div>
                <img
                  src={`/api/files/${tk.photoPath}`}
                  alt={tk.ticketNumber}
                  className="rounded-xl max-h-64 border border-slate-200 object-cover"
                />
              </div>
            )}

            {!data.permissions.canViewCosts && (
              <div className="surface-inset rounded-xl p-3.5 text-xs text-slate-600 flex items-center gap-2">
                <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                <span>{t("maint.costsHidden")}</span>
              </div>
            )}
          </SurfaceCard>

          {(tk.affectedReservations ?? []).length > 0 && (
            <AlertBanner
              tone="warning"
              title={`${t("maint.affectedBookings")} (${(tk.affectedReservations ?? []).length})`}
            >
              <div className="space-y-3 pt-1">
                {(tk.affectedReservations ?? []).map((ar) => (
                  <div
                    key={ar.id}
                    className="bg-white rounded-xl border border-amber-200 p-3 text-xs space-y-1.5"
                  >
                    <div className="font-semibold text-slate-900">
                      <Link
                        href={`/reservations/${ar.id}`}
                        className="ltr-code text-[#991B1B] hover:underline"
                      >
                        {ar.referenceCode}
                      </Link>{" "}
                      — {ar.purpose} ({ar.requester?.fullName || "—"})
                    </div>
                    <div className="text-slate-500 ltr-code">
                      {new Date(ar.startTime).toLocaleString(locale, {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}{" "}
                      → {new Date(ar.endTime).toLocaleTimeString(locale, { timeStyle: "short" })}
                    </div>
                    {(ar.alternatives ?? []).length > 0 && (
                      <div className="pt-1">
                        <span className="font-semibold text-slate-700">
                          {t("maint.suggestedAlternatives")}:{" "}
                        </span>
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          {(ar.alternatives ?? []).map((alt, i) => (
                            <span
                              key={i}
                              className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900 ltr-code font-medium"
                            >
                              {alt.roomCode} (
                              {new Date(alt.startTime).toLocaleTimeString(locale, {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                              )
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </AlertBanner>
          )}

          <SurfaceCard className="p-5 sm:p-6">
            <h2 className="font-bold text-slate-900 mb-4">{t("maint.timeline")}</h2>
            <ol className="space-y-3.5 border-s-2 border-slate-200 ps-4">
              {(tk.timelines ?? []).map((tl) => (
                <li key={tl.id} className="text-xs">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <StatusBadge kind="maintenance" value={tl.status} />
                    <span className="ltr-code">{tl.progressPercent}%</span>
                  </div>
                  <div className="text-slate-700 mt-1">{tl.note}</div>
                  <div className="text-slate-400 mt-0.5">
                    {tl.actor?.fullName || "System"} ·{" "}
                    <span className="ltr-code">
                      {new Date(tl.createdAt).toLocaleString(locale)}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          </SurfaceCard>
        </div>

        {/* ATS Operations & Local R7 Mock */}
        <div className="space-y-6">
          {data.permissions.canManage && tk.status !== "CLOSED" && (
            <SurfaceCard className="p-5 space-y-4">
              <h2 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <Wrench className="w-4 h-4 text-[#B91C1C]" />
                <span>{t("maint.scheduleWindow")}</span>
              </h2>
              <form onSubmit={handleSchedule} className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {t("common.date")}
                  </label>
                  <input
                    type="date"
                    required
                    value={schedDate}
                    onChange={(e) => setSchedDate(e.target.value)}
                    className={compactInputCls}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {t("common.startTime")}
                    </label>
                    <input
                      type="time"
                      required
                      value={schedStart}
                      onChange={(e) => setSchedStart(e.target.value)}
                      className={compactInputCls}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {t("common.endTime")}
                    </label>
                    <input
                      type="time"
                      required
                      value={schedEnd}
                      onChange={(e) => setSchedEnd(e.target.value)}
                      className={compactInputCls}
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {t("maint.providerType")}
                  </label>
                  <select
                    value={providerType}
                    onChange={(e) => setProviderType(e.target.value as "INTERNAL" | "EXTERNAL")}
                    className={compactInputCls}
                  >
                    <option value="INTERNAL">{t("provider.INTERNAL")}</option>
                    <option value="EXTERNAL">{t("provider.EXTERNAL")}</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {t("maint.providerName")}
                  </label>
                  <input
                    type="text"
                    required
                    value={providerName}
                    onChange={(e) => setProviderName(e.target.value)}
                    className={compactInputCls}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Agent de maintenance assigné
                  </label>
                  <select
                    value={assignedAgentId}
                    onChange={(e) => setAssignedAgentId(e.target.value)}
                    className={compactInputCls}
                  >
                    <option value="">Non assigné</option>
                    {(data.availableAgents || []).map((ag) => (
                      <option key={ag.id} value={ag.id}>
                        {ag.fullName}
                      </option>
                    ))}
                  </select>
                </div>
                <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isBlocking}
                    onChange={(e) => setIsBlocking(e.target.checked)}
                  />
                  Intervention bloquante (alerte réservations R13 & webhook AP-04)
                </label>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {t("maint.quoteAmount")}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={quoteAmount}
                    onChange={(e) => setQuoteAmount(e.target.value)}
                    className={compactInputCls}
                  />
                </div>
                <Button type="submit" variant="primary" size="sm" className="w-full">
                  {t("maint.scheduleWindow")}
                </Button>
              </form>

              <div className="pt-3 border-t border-slate-100 space-y-2">
                {tk.status !== "IN_PROGRESS" && tk.status !== "ACCEPTED" && (
                  <Button
                    type="button"
                    variant="warning"
                    size="sm"
                    onClick={() => handleTransition("IN_PROGRESS", 60)}
                    className="w-full"
                  >
                    {t("maintStatus.IN_PROGRESS")} (60%)
                  </Button>
                )}
                {tk.status !== "ACCEPTED" && (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => handleTransition("ACCEPTED", 100)}
                    className="w-full"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{t("maint.acceptWork")}</span>
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => handleTransition("CLOSED", 100)}
                  className="w-full"
                >
                  {t("maint.closeTicket")}
                </Button>
              </div>
            </SurfaceCard>
          )}

          {!data.permissions.canManage && data.permissions.canExecute && tk.status !== "CLOSED" && (
            <SurfaceCard className="p-5 space-y-3">
              <h2 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <Wrench className="w-4 h-4 text-[#047857]" />
                <span>Exécution intervention (Agent)</span>
              </h2>
              <div className="space-y-2">
                {tk.status !== "IN_PROGRESS" && tk.status !== "ACCEPTED" && (
                  <Button
                    type="button"
                    variant="warning"
                    size="sm"
                    onClick={() => handleTransition("IN_PROGRESS", 60)}
                    className="w-full"
                  >
                    {t("maintStatus.IN_PROGRESS")} (60%)
                  </Button>
                )}
                {tk.status !== "ACCEPTED" && (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => handleTransition("ACCEPTED", 100)}
                    className="w-full"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{t("maint.acceptWork")}</span>
                  </Button>
                )}
              </div>
            </SurfaceCard>
          )}

          {data.permissions.canViewCosts && (
            <SurfaceCard className="p-5 space-y-3 text-xs">
              <div className="font-bold text-slate-900">{t("maint.r7Panel")}</div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">{t("maint.quoteAmount")}:</span>
                <span className="font-bold text-slate-900 ltr-code">
                  {tk.quoteAmount ?? 0} {tk.quoteCurrency}
                </span>
              </div>
              {tk.r7Decision && <StatusBadge kind="r7" value={tk.r7Decision} />}
              {data.permissions.canDecideR7 && (
                <div className="grid grid-cols-2 gap-2 pt-2">
                  <Button type="button" variant="primary" size="sm" onClick={() => handleR7("APPROVED")}>
                    {t("maint.r7Approve")}
                  </Button>
                  <Button type="button" variant="danger" size="sm" onClick={() => handleR7("REJECTED")}>
                    {t("maint.r7Reject")}
                  </Button>
                </div>
              )}
            </SurfaceCard>
          )}
        </div>
      </div>
    </div>
  );
}
