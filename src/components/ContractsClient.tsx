"use client";

import React, { useEffect, useState } from "react";
import { BellRing, FileSpreadsheet, Plus } from "lucide-react";
import { useI18n } from "./I18nProvider";
import {
  AlertBanner,
  Button,
  LoadingSkeleton,
  PageHeader,
  SurfaceCard,
} from "./ui/Primitives";

interface ContractsResponse {
  contracts: Array<{
    id: string;
    contractCode: string;
    title: string;
    providerName: string;
    providerContact: string;
    frequency: string;
    annualCost: number;
    nextInspectionDate: string;
    isDueSoon: boolean;
    isOverdue: boolean;
    rooms: Array<{ room: { id: string; code: string; name: string } }>;
    inspections: Array<{
      id: string;
      inspectedAt: string;
      inspectorName: string;
      outcome: string;
      notes: string;
    }>;
  }>;
  costsByRoom: Array<{
    roomId: string;
    code: string;
    name: string;
    totalActualCost: number;
    totalQuotedCost: number;
    interventions: number;
  }>;
  canManage: boolean;
}

export function ContractsClient() {
  const { t, locale } = useI18n();
  const [data, setData] = useState<ContractsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [reminderNotice, setReminderNotice] = useState("");

  async function load() {
    setLoading(true);
    const res = await fetch("/api/contracts");
    if (res.ok) setData(await res.json());
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function triggerReminders() {
    const res = await fetch("/api/contracts/reminders", { method: "POST" });
    if (res.ok) {
      const json = await res.json();
      setReminderNotice(
        `${json.remindedCount} contract reminder(s) dispatched (${json.contracts.join(", ")})`
      );
      load();
    }
  }

  async function recordQuickInspection(contractId: string) {
    const nextDate = new Date(Date.now() + 90 * 86400000).toISOString();
    const res = await fetch(`/api/contracts/${contractId}/inspections`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        inspectorName: "Équipe Technique ATS",
        outcome: "PASS",
        notes: "Inspection périodique conforme",
        nextInspectionDate: nextDate,
      }),
    });
    if (res.ok) load();
  }

  if (loading || !data) return <LoadingSkeleton rows={3} />;

  return (
    <div className="space-y-6">
      <PageHeader
        leading={
          <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
        }
        title={t("cont.title")}
        actions={
          data.canManage ? (
            <Button type="button" variant="warning" onClick={triggerReminders}>
              <BellRing className="w-4 h-4" />
              <span>{t("cont.triggerReminders")}</span>
            </Button>
          ) : undefined
        }
      />

      {reminderNotice && <AlertBanner tone="success">{reminderNotice}</AlertBanner>}

      <div className="space-y-4">
        <h2 className="font-bold text-slate-900">{t("cont.contracts")}</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.contracts.map((c) => (
            <SurfaceCard key={c.id} className="p-4 sm:p-5 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="px-2 py-0.5 rounded-md bg-[#FEF2F2] text-[#991B1B] font-bold ltr-code">
                    {c.contractCode}
                  </span>
                  <h3 className="text-sm font-bold text-slate-900 mt-1.5">{c.title}</h3>
                  <div className="text-slate-600 mt-0.5">
                    {c.providerName} · {c.frequency}
                  </div>
                </div>
                {c.isDueSoon && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-amber-100 text-amber-950 font-semibold border border-amber-300">
                    {t("cont.dueReminder")}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {c.rooms.map((r) => (
                  <span
                    key={r.room.id}
                    className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold ltr-code"
                  >
                    {r.room.code}
                  </span>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2.5 border-t border-slate-100">
                <div>
                  <span className="text-slate-500">{t("cont.nextInspection")}: </span>
                  <span className="font-semibold text-slate-800 ltr-code">
                    {new Date(c.nextInspectionDate).toLocaleDateString(locale)}
                  </span>
                </div>
                <span className="font-bold text-slate-900 ltr-code">
                  {c.annualCost.toLocaleString()} DZD/an
                </span>
              </div>

              {data.canManage && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => recordQuickInspection(c.id)}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t("cont.recordInspection")}</span>
                </Button>
              )}
            </SurfaceCard>
          ))}
        </div>
      </div>

      <SurfaceCard className="overflow-x-auto">
        <div className="p-4 sm:p-5 border-b border-slate-200/80 font-bold text-slate-900 text-sm">
          {t("cont.cumulativeCosts")}
        </div>
        <table className="w-full text-xs">
          <thead className="bg-slate-50/90 border-b border-slate-200 text-slate-600">
            <tr>
              <th className="px-4 py-3 text-start">{t("rooms.code")}</th>
              <th className="px-4 py-3 text-start">{t("rooms.name")}</th>
              <th className="px-4 py-3 text-end">Interventions</th>
              <th className="px-4 py-3 text-end">Devis cumulés (DZD)</th>
              <th className="px-4 py-3 text-end">Coûts réels (DZD)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.costsByRoom.map((row) => (
              <tr key={row.roomId} className="hover:bg-slate-50/70">
                <td className="px-4 py-2.5 font-bold text-[#991B1B] ltr-code">{row.code}</td>
                <td className="px-4 py-2.5 font-medium text-slate-900">{row.name}</td>
                <td className="px-4 py-2.5 text-end ltr-code">{row.interventions}</td>
                <td className="px-4 py-2.5 text-end ltr-code">
                  {row.totalQuotedCost.toLocaleString()}
                </td>
                <td className="px-4 py-2.5 text-end font-bold ltr-code text-slate-900">
                  {row.totalActualCost.toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </SurfaceCard>
    </div>
  );
}
