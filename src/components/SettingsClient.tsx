"use client";

import React, { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, CheckCircle2, Settings } from "lucide-react";
import { useI18n } from "./I18nProvider";

interface SettingsData {
  priorityOrder: string[];
  autoApproveUsageTypes: string[];
  openingHour: string;
  closingHour: string;
  enforceOpeningHours: boolean;
}

export function SettingsClient() {
  const { t } = useI18n();
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => r.json())
      .then((d) => setSettings(d.settings));
  }, []);

  function movePriority(index: number, dir: -1 | 1) {
    if (!settings) return;
    const next = [...settings.priorityOrder];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setSettings({ ...settings, priorityOrder: next });
    setSaved(false);
  }

  function toggleAutoApprove(usage: string) {
    if (!settings) return;
    const exists = settings.autoApproveUsageTypes.includes(usage);
    setSettings({
      ...settings,
      autoApproveUsageTypes: exists
        ? settings.autoApproveUsageTypes.filter((u) => u !== usage)
        : [...settings.autoApproveUsageTypes, usage],
    });
    setSaved(false);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!settings) return;
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    if (res.ok) setSaved(true);
  }

  if (!settings) return <div className="h-48 bg-white rounded-xl border animate-pulse" />;

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center gap-2">
        <Settings className="w-6 h-6 text-blue-600" />
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t("set.title")}</h1>
      </div>

      {saved && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{t("common.save")} OK</span>
        </div>
      )}

      <form onSubmit={save} className="bg-white rounded-xl border border-slate-200 p-5 space-y-6 text-sm">
        <div>
          <h2 className="font-semibold text-slate-900 mb-2">{t("set.priorityOrder")}</h2>
          <ol className="space-y-2">
            {settings.priorityOrder.map((u, idx) => (
              <li
                key={u}
                className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 bg-slate-50"
              >
                <span className="font-medium">
                  #{idx + 1} · {t(`usage.${u}`)}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => movePriority(idx, -1)}
                    className="p-1 rounded border bg-white disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === settings.priorityOrder.length - 1}
                    onClick={() => movePriority(idx, 1)}
                    className="p-1 rounded border bg-white disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div>
          <h2 className="font-semibold text-slate-900 mb-2">{t("set.autoApprove")}</h2>
          <div className="flex flex-wrap gap-2">
            {["REGULAR_CLASS", "EXAM", "EVENT", "MEETING", "FREE_USE"].map((u) => {
              const checked = settings.autoApproveUsageTypes.includes(u);
              return (
                <label
                  key={u}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${
                    checked ? "bg-blue-50 border-blue-300 text-blue-900 font-semibold" : "bg-white border-slate-200"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleAutoApprove(u)}
                  />
                  <span>{t(`usage.${u}`)}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t("common.startTime")}</label>
            <input
              type="time"
              value={settings.openingHour}
              onChange={(e) => setSettings({ ...settings, openingHour: e.target.value })}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t("common.endTime")}</label>
            <input
              type="time"
              value={settings.closingHour}
              onChange={(e) => setSettings({ ...settings, closingHour: e.target.value })}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
            />
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={settings.enforceOpeningHours}
            onChange={(e) => setSettings({ ...settings, enforceOpeningHours: e.target.checked })}
          />
          <span>{t("set.openingHours")}</span>
        </label>

        <div className="pt-3 border-t border-slate-100 flex justify-end">
          <button
            type="submit"
            className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm cursor-pointer"
          >
            {t("common.save")}
          </button>
        </div>
      </form>
    </div>
  );
}
