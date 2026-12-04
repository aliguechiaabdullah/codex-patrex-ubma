"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Calendar, Clock, Play, Settings, Webhook } from "lucide-react";
import { useI18n } from "./I18nProvider";
import {
  AlertBanner,
  Button,
  LoadingSkeleton,
  PageHeader,
  SurfaceCard,
  inputCls,
  labelCls,
  selectCls,
} from "./ui/Primitives";

interface SettingsData {
  priorityOrder: string[];
  examPriorityOrder: string[];
  openingHour: string;
  closingHour: string;
  closedDays: number[];
  enforceOpeningHours: boolean;
  minLeadHours: number;
  maxLeadDays: number;
  reminderHours: number;
  slaUrgentHours: number;
  slaImportantHours: number;
  slaNormalHours: number;
  underusedThresholdPercent: number;
  demoClockOffsetHours: number;
  webhookUrl: string | null;
}

interface AcademicEntry {
  id: string;
  code: string;
  title: string;
  type: string;
  startDate: string;
  endDate: string;
}

interface DerogationRow {
  id: string;
  date: string;
  reason: string;
  faculty: { code: string };
  grantedBy: { fullName: string };
}

const DAY_NAMES = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];

export function SettingsClient() {
  const { t } = useI18n();
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [canAdvanceClock, setCanAdvanceClock] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  // Academic calendar & N2 derogations
  const [entries, setEntries] = useState<AcademicEntry[]>([]);
  const [derogations, setDerogations] = useState<DerogationRow[]>([]);
  const [canGrantDerog, setCanGrantDerog] = useState(false);
  const [canManageCal, setCanManageCal] = useState(false);

  const [derogDate, setDerogDate] = useState("");
  const [derogReason, setDerogReason] = useState("");
  const [newCalCode, setNewCalCode] = useState("");
  const [newCalTitle, setNewCalTitle] = useState("");
  const [newCalType, setNewCalType] = useState("HOLIDAY");
  const [newCalStart, setNewCalStart] = useState("");
  const [newCalEnd, setNewCalEnd] = useState("");

  const loadAll = useCallback(async () => {
    const [setRes, calRes] = await Promise.all([
      fetch("/api/settings"),
      fetch("/api/calendar/academic"),
    ]);
    if (setRes.ok) {
      const sd = await setRes.json();
      setSettings(sd.settings);
      setCanEdit(Boolean(sd.canEdit));
      setCanAdvanceClock(Boolean(sd.canAdvanceClock));
    }
    if (calRes.ok) {
      const cd = await calRes.json();
      setEntries(cd.entries || []);
      setDerogations(cd.derogations || []);
      setCanGrantDerog(Boolean(cd.canGrantDerogation));
      setCanManageCal(Boolean(cd.canManageCalendar));
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function movePriority(field: "priorityOrder" | "examPriorityOrder", idx: number, dir: -1 | 1) {
    if (!settings || !canEdit) return;
    const arr = [...settings[field]];
    const target = idx + dir;
    if (target < 0 || target >= arr.length) return;
    [arr[idx], arr[target]] = [arr[target], arr[idx]];
    setSettings({ ...settings, [field]: arr });
  }

  function toggleClosedDay(d: number) {
    if (!settings || !canEdit) return;
    const exists = settings.closedDays.includes(d);
    setSettings({
      ...settings,
      closedDays: exists
        ? settings.closedDays.filter((x) => x !== d)
        : [...settings.closedDays, d].sort(),
    });
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!settings || !canEdit) return;
    setStatusMsg(null);
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    if (res.ok) {
      setStatusMsg({ tone: "success", text: t("common.success") });
    } else {
      const d = await res.json().catch(() => ({}));
      setStatusMsg({ tone: "error", text: d.error || "Update failed" });
    }
  }

  async function advanceClock(hours: number) {
    setStatusMsg(null);
    const res = await fetch("/api/admin/clock/advance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ addHours: hours }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      setStatusMsg({
        tone: "success",
        text: `Horloge démo (+${hours}h) : offset ${d.demoClockOffsetHours}h · ${d.remindersSent} relances H-48 · ${d.escalatedLevel1} Esc.1 · ${d.escalatedLevel2} Esc.2.`,
      });
      await loadAll();
    }
  }

  async function submitDerogation(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/calendar/academic", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "DEROGATION", date: derogDate, reason: derogReason }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      setStatusMsg({ tone: "success", text: "Dérogation N2 accordée et journalisée." });
      setDerogDate("");
      setDerogReason("");
      await loadAll();
    } else {
      setStatusMsg({ tone: "error", text: d.error || "Erreur dérogation" });
    }
  }

  async function submitCalendarEntry(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/calendar/academic", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "CALENDAR_ENTRY",
        code: newCalCode,
        title: newCalTitle,
        type: newCalType,
        startDate: newCalStart,
        endDate: newCalEnd,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      setStatusMsg({ tone: "success", text: "Événement calendrier universitaire ajouté." });
      setNewCalCode("");
      setNewCalTitle("");
      await loadAll();
    } else {
      setStatusMsg({ tone: "error", text: d.error || "Erreur calendrier" });
    }
  }

  if (!settings) return <LoadingSkeleton rows={4} />;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <PageHeader
        leading={<Settings className="w-6 h-6 text-[#B91C1C]" />}
        title={t("set.title")}
        subtitle="Gouvernance Rectorat N3 (horaires, délais 24h–90j, SLA, priorités, webhooks) & Calendrier universitaire / Dérogations N2."
      />

      {statusMsg && <AlertBanner tone={statusMsg.tone}>{statusMsg.text}</AlertBanner>}

      {canAdvanceClock && (
        <SurfaceCard className="p-4 flex flex-wrap items-center justify-between gap-3 bg-[#FFFBEB]/50 border-[#FDE68A]">
          <div className="text-sm">
            <div className="font-bold text-[#92400E] flex items-center gap-1.5">
              <Clock className="w-4 h-4" /> Horloge Démo & Jobs Planifiés (Décalage actuel :{" "}
              {settings.demoClockOffsetHours}h)
            </div>
            <div className="text-xs text-[#78350F]">
              Avance l&apos;horloge logique et exécute les relances H-{settings.reminderHours} et escalades SLA.
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="warning" onClick={() => advanceClock(25)}>
              +25h
            </Button>
            <Button size="sm" variant="warning" onClick={() => advanceClock(73)}>
              +73h
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                const res = await fetch("/api/admin/jobs/run", { method: "POST" });
                const d = await res.json();
                if (res.ok) {
                  setStatusMsg({
                    tone: "success",
                    text: `Jobs exécutés : ${d.remindersSent} H-48, ${d.escalatedLevel1} Esc.1, ${d.escalatedLevel2} Esc.2.`,
                  });
                }
              }}
            >
              <Play className="w-3.5 h-3.5" /> {t("jobs.runNow")}
            </Button>
          </div>
        </SurfaceCard>
      )}

      <SurfaceCard className="p-5 sm:p-6">
        <form onSubmit={saveSettings} className="space-y-6 text-sm">
          {!canEdit && (
            <AlertBanner tone="info">
              Seul le Rectorat (N3) modifie les règles globales. Lecture seule pour votre profil.
            </AlertBanner>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>Ouverture défaut (RG-05)</label>
              <input
                type="time"
                disabled={!canEdit}
                value={settings.openingHour}
                onChange={(e) => setSettings({ ...settings, openingHour: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Fermeture défaut (RG-05)</label>
              <input
                type="time"
                disabled={!canEdit}
                value={settings.closingHour}
                onChange={(e) => setSettings({ ...settings, closingHour: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Seuil sous-utilisation (%)</label>
              <input
                type="number"
                disabled={!canEdit}
                value={settings.underusedThresholdPercent}
                onChange={(e) =>
                  setSettings({ ...settings, underusedThresholdPercent: Number(e.target.value) })
                }
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className={labelCls}>Jours de fermeture hebdomadaire (0=Dim..6=Sam)</label>
            <div className="flex flex-wrap gap-2">
              {DAY_NAMES.map((name, idx) => {
                const closed = settings.closedDays.includes(idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => toggleClosedDay(idx)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                      closed
                        ? "bg-[#FEF2F2] border-[#B91C1C] text-[#991B1B]"
                        : "bg-white border-[#CBD2DC] text-[#374151]"
                    }`}
                  >
                    {name} ({closed ? "Fermé" : "Ouvert"})
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
            <div>
              <label className={labelCls}>Délai min (h)</label>
              <input
                type="number"
                disabled={!canEdit}
                value={settings.minLeadHours}
                onChange={(e) => setSettings({ ...settings, minLeadHours: Number(e.target.value) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Horizon max (j)</label>
              <input
                type="number"
                disabled={!canEdit}
                value={settings.maxLeadDays}
                onChange={(e) => setSettings({ ...settings, maxLeadDays: Number(e.target.value) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Relance (h)</label>
              <input
                type="number"
                disabled={!canEdit}
                value={settings.reminderHours}
                onChange={(e) => setSettings({ ...settings, reminderHours: Number(e.target.value) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>SLA Urgent (h)</label>
              <input
                type="number"
                disabled={!canEdit}
                value={settings.slaUrgentHours}
                onChange={(e) => setSettings({ ...settings, slaUrgentHours: Number(e.target.value) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>SLA Important (h)</label>
              <input
                type="number"
                disabled={!canEdit}
                value={settings.slaImportantHours}
                onChange={(e) =>
                  setSettings({ ...settings, slaImportantHours: Number(e.target.value) })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>SLA Normal (h)</label>
              <input
                type="number"
                disabled={!canEdit}
                value={settings.slaNormalHours}
                onChange={(e) => setSettings({ ...settings, slaNormalHours: Number(e.target.value) })}
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <h2 className="font-bold text-[#111827] mb-2">Priorité Hors-Examens (RG-08)</h2>
              <ol className="space-y-1.5">
                {settings.priorityOrder.map((u, idx) => (
                  <li key={u} className="flex items-center justify-between p-2.5 rounded-lg bg-[#F9FAFB] border border-[#E2E5EA]">
                    <span className="font-medium">
                      #{idx + 1} {t(`usage.${u}`)}
                    </span>
                    {canEdit && (
                      <div className="flex gap-1">
                        <button type="button" onClick={() => movePriority("priorityOrder", idx, -1)} className="p-1 hover:bg-white rounded">
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => movePriority("priorityOrder", idx, 1)} className="p-1 hover:bg-white rounded">
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </div>
            <div>
              <h2 className="font-bold text-[#111827] mb-2">Priorité Période d&apos;Examens (RG-08)</h2>
              <ol className="space-y-1.5">
                {settings.examPriorityOrder.map((u, idx) => (
                  <li key={u} className="flex items-center justify-between p-2.5 rounded-lg bg-[#FEF2F2]/40 border border-[#FECACA]">
                    <span className="font-medium">
                      #{idx + 1} {t(`usage.${u}`)}
                    </span>
                    {canEdit && (
                      <div className="flex gap-1">
                        <button type="button" onClick={() => movePriority("examPriorityOrder", idx, -1)} className="p-1 hover:bg-white rounded">
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => movePriority("examPriorityOrder", idx, 1)} className="p-1 hover:bg-white rounded">
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          </div>

          <div>
            <label className={labelCls}>
              <span className="inline-flex items-center gap-1.5">
                <Webhook className="w-3.5 h-3.5" /> URL Webhook Indisponibilité AP-04 (Provisoire)
              </span>
            </label>
            <input
              type="url"
              disabled={!canEdit}
              value={settings.webhookUrl ?? ""}
              onChange={(e) => setSettings({ ...settings, webhookUrl: e.target.value })}
              placeholder="https://r2-edt.univ-annaba.dz/webhooks/patrex"
              className={inputCls}
            />
          </div>

          {canEdit && (
            <div className="flex justify-end">
              <Button type="submit" variant="primary">
                {t("common.save")}
              </Button>
            </div>
          )}
        </form>
      </SurfaceCard>

      {/* Academic Calendar & N2 Derogations */}
      <SurfaceCard className="p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2">
          <Calendar className="w-5 h-5 text-[#B91C1C]" />
          <h2 className="text-base font-bold text-[#111827]">
            Calendrier Universitaire (Jours fériés, Examens, Ramadan) & Dérogations N2 (RG-04)
          </h2>
        </div>

        <div className="divide-y divide-[#E2E5EA] text-sm">
          {entries.map((ent) => (
            <div key={ent.id} className="py-2 flex flex-wrap justify-between gap-2">
              <div>
                <span className="font-bold ltr-code">{ent.code}</span> — {ent.title}
              </div>
              <div className="text-xs text-[#4B5563]">
                {ent.type} · {ent.startDate} → {ent.endDate}
              </div>
            </div>
          ))}
        </div>

        {canManageCal && (
          <form onSubmit={submitCalendarEntry} className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end pt-3 border-t border-[#E2E5EA]">
            <input required value={newCalCode} onChange={(e) => setNewCalCode(e.target.value)} placeholder="Code" className={inputCls} />
            <input required value={newCalTitle} onChange={(e) => setNewCalTitle(e.target.value)} placeholder="Intitulé" className={`${inputCls} sm:col-span-2`} />
            <select value={newCalType} onChange={(e) => setNewCalType(e.target.value)} className={selectCls}>
              <option value="HOLIDAY">HOLIDAY</option>
              <option value="VACATION">VACATION</option>
              <option value="EXAM_PERIOD">EXAM_PERIOD</option>
              <option value="RAMADAN">RAMADAN</option>
            </select>
            <input required type="date" value={newCalStart} onChange={(e) => setNewCalStart(e.target.value)} className={inputCls} />
            <div className="flex gap-2">
              <input required type="date" value={newCalEnd} onChange={(e) => setNewCalEnd(e.target.value)} className={inputCls} />
              <Button type="submit" size="sm" variant="secondary">
                +
              </Button>
            </div>
          </form>
        )}

        {canGrantDerog && (
          <form onSubmit={submitDerogation} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end pt-4 border-t border-[#E2E5EA]">
            <div>
              <label className={labelCls}>Date fériée / vacance (Dérogation N2)</label>
              <input required type="date" value={derogDate} onChange={(e) => setDerogDate(e.target.value)} className={inputCls} />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Motif officiel (RG-04 / RG-16)</label>
              <input required value={derogReason} onChange={(e) => setDerogReason(e.target.value)} placeholder="Soutenance exceptionnelle / Rattrapage" className={inputCls} />
            </div>
            <Button type="submit" variant="primary" size="sm">
              Accorder dérogation N2
            </Button>
          </form>
        )}

        {derogations.length > 0 && (
          <div className="pt-2 space-y-1 text-xs text-[#4B5563]">
            <div className="font-semibold text-[#111827]">Dérogations actives ({derogations.length}) :</div>
            {derogations.slice(0, 6).map((dg) => (
              <div key={dg.id}>
                • {dg.date} [{dg.faculty.code}] — {dg.reason} ({dg.grantedBy.fullName})
              </div>
            ))}
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
