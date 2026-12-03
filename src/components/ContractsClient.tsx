"use client";

import React, { useEffect, useState } from "react";
import { BellRing, CheckCircle2, FileSpreadsheet, Plus } from "lucide-react";
import { useI18n } from "./I18nProvider";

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
      setReminderNotice(`${json.remindedCount} contract reminder(s) dispatched (${json.contracts.join(", ")})`);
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

  if (loading || !data) return <div className="h-48 bg-white rounded-xl border animate-pulse" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="w-6 h-6 text-blue-600" />
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t("cont.title")}</h1>
        </div>
        {data.canManage && (
          <button
            type="button"
            onClick={triggerReminders}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
          >
            <BellRing className="w-4 h-4" />
            <span>{t("cont.triggerReminders")}</span>
          </button>
        )}
      </div>

      {reminderNotice && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{reminderNotice}</span>
        </div>
      )}

      <div className="space-y-4">
        <h2 className="font-semibold text-slate-900">{t("cont.contracts")}</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.contracts.map((c) => (
            <div key={c.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-bold ltr-code">{c.contractCode}</span>
                  <h3 className="text-sm font-bold text-slate-900 mt-1">{c.title}</h3>
                  <div className="text-slate-600">{c.providerName} · {c.frequency}</div>
                </div>
                {c.isDueSoon && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-semibold border border-amber-300">
                    {t("cont.dueReminder")}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-1">
                {c.rooms.map((r) => (
                  <span key={r.room.id} className="px-1.5 py-0.5 rounded bg-slate-100 ltr-code">{r.room.code}</span>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                <div>
                  <span className="text-slate-500">{t("cont.nextInspection")}: </span>
                  <span className="font-semibold ltr-code">{new Date(c.nextInspectionDate).toLocaleDateString(locale)}</span>
                </div>
                <span className="font-bold text-slate-900 ltr-code">{c.annualCost.toLocaleString()} DZD/an</span>
              </div>

              {data.canManage && (
                <button
                  type="button"
                  onClick={() => recordQuickInspection(c.id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-slate-300 hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t("cont.recordInspection")}</span>
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <div className="p-4 border-b border-slate-200 font-semibold text-slate-900 text-sm">
          {t("cont.cumulativeCosts")}
        </div>
        <table className="w-full text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
            <tr>
              <th className="px-4 py-2.5 text-start">{t("rooms.code")}</th>
              <th className="px-4 py-2.5 text-start">{t("rooms.name")}</th>
              <th className="px-4 py-2.5 text-end">Interventions</th>
              <th className="px-4 py-2.5 text-end">Devis cumulés (DZD)</th>
              <th className="px-4 py-2.5 text-end">Coûts réels (DZD)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.costsByRoom.map((row) => (
              <tr key={row.roomId}>
                <td className="px-4 py-2.5 font-bold text-blue-700 ltr-code">{row.code}</td>
                <td className="px-4 py-2.5">{row.name}</td>
                <td className="px-4 py-2.5 text-end ltr-code">{row.interventions}</td>
                <td className="px-4 py-2.5 text-end ltr-code">{row.totalQuotedCost.toLocaleString()}</td>
                <td className="px-4 py-2.5 text-end font-bold ltr-code">{row.totalActualCost.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
