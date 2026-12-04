"use client";

import React, { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Settings } from "lucide-react";
import { useI18n } from "./I18nProvider";
import {
  AlertBanner,
  Button,
  compactInputCls,
  LoadingSkeleton,
  PageHeader,
  SurfaceCard,
} from "./ui/Primitives";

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

  if (!settings) return <LoadingSkeleton rows={3} />;

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <PageHeader
        leading={
          <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <Settings className="w-5 h-5" />
          </div>
        }
        title={t("set.title")}
      />

      {saved && <AlertBanner tone="success">{t("common.save")} OK</AlertBanner>}

      <SurfaceCard className="p-5 sm:p-6">
        <form onSubmit={save} className="space-y-6 text-sm">
          <div>
            <h2 className="font-bold text-slate-900 mb-2.5">{t("set.priorityOrder")}</h2>
            <ol className="space-y-2">
              {settings.priorityOrder.map((u, idx) => (
                <li
                  key={u}
                  className="flex items-center justify-between p-3 rounded-xl surface-inset"
                >
                  <span className="font-semibold text-slate-800">
                    <span className="ltr-code text-[#991B1B] me-1.5">#{idx + 1}</span>
                    {t(`usage.${u}`)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => movePriority(idx, -1)}
                      aria-label="Move up"
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === settings.priorityOrder.length - 1}
                      onClick={() => movePriority(idx, 1)}
                      aria-label="Move down"
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div>
            <h2 className="font-bold text-slate-900 mb-2.5">{t("set.autoApprove")}</h2>
            <div className="flex flex-wrap gap-2">
              {["REGULAR_CLASS", "EXAM", "EVENT", "MEETING", "FREE_USE"].map((u) => {
                const checked = settings.autoApproveUsageTypes.includes(u);
                return (
                  <label
                    key={u}
                    className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs ui-transition cursor-pointer ${
                      checked
                        ? "bg-[#FEF2F2] border-[#B91C1C] text-[#7F1D1D] font-semibold"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleAutoApprove(u)}
                      className="rounded border-slate-300 text-[#B91C1C]"
                    />
                    <span>{t(`usage.${u}`)}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t("common.startTime")}
              </label>
              <input
                type="time"
                value={settings.openingHour}
                onChange={(e) => setSettings({ ...settings, openingHour: e.target.value })}
                className={compactInputCls}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t("common.endTime")}
              </label>
              <input
                type="time"
                value={settings.closingHour}
                onChange={(e) => setSettings({ ...settings, closingHour: e.target.value })}
                className={compactInputCls}
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.enforceOpeningHours}
              onChange={(e) =>
                setSettings({ ...settings, enforceOpeningHours: e.target.checked })
              }
              className="rounded border-slate-300 text-[#B91C1C]"
            />
            <span>{t("set.openingHours")}</span>
          </label>

          <div className="pt-3 border-t border-slate-100 flex justify-end">
            <Button type="submit" variant="primary">
              {t("common.save")}
            </Button>
          </div>
        </form>
      </SurfaceCard>
    </div>
  );
}
