"use client";

import React, { useEffect, useState } from "react";
import { Code2, ExternalLink, Play } from "lucide-react";
import { useI18n } from "./I18nProvider";
import { Button, compactInputCls, PageHeader, SurfaceCard } from "./ui/Primitives";

export function IntegrationsClient() {
  const { t } = useI18n();
  const [clients, setClients] = useState<
    Array<{
      id: string;
      name: string;
      systemCode: string;
      keyPrefix: string;
      lastUsedAt: string | null;
    }>
  >([]);
  const [demoKeys, setDemoKeys] = useState<{ R2: string; R6: string } | null>(null);

  const [selectedSystem, setSelectedSystem] = useState<"R2" | "R6">("R2");
  const [roomCode, setRoomCode] = useState("AMPHI-1");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [startHHMM, setStartHHMM] = useState("14:00");
  const [endHHMM, setEndHHMM] = useState("16:00");
  const [purpose, setPurpose] = useState("Conférence IA & Systèmes (R6)");
  const [idempotencyKey, setIdempotencyKey] = useState(() => `demo-${Date.now()}`);
  const [apiResponse, setApiResponse] = useState<string>("");

  useEffect(() => {
    fetch("/api/integrations/clients")
      .then((r) => r.json())
      .then((d) => {
        setClients(d.clients || []);
        setDemoKeys(d.demoKeys || null);
      });
  }, []);

  async function testAvailability() {
    const apiKey = demoKeys?.[selectedSystem] || "";
    const start = encodeURIComponent(`${date}T${startHHMM}:00+01:00`);
    const end = encodeURIComponent(`${date}T${endHHMM}:00+01:00`);
    const res = await fetch(
      `/api/v1/rooms/availability?roomCodes=${encodeURIComponent(roomCode)}&start=${start}&end=${end}`,
      { headers: { "X-API-Key": apiKey } }
    );
    const json = await res.json();
    setApiResponse(JSON.stringify({ status: res.status, body: json }, null, 2));
  }

  async function testBooking() {
    const apiKey = demoKeys?.[selectedSystem] || "";
    const res = await fetch("/api/v1/reservations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": apiKey,
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        roomCode,
        startTime: `${date}T${startHHMM}:00+01:00`,
        endTime: `${date}T${endHHMM}:00+01:00`,
        purpose,
        usageType: selectedSystem === "R6" ? "EVENT" : "REGULAR_CLASS",
        headcount: 40,
        requiredEquipment: ["projector"],
      }),
    });
    const json = await res.json();
    setApiResponse(JSON.stringify({ status: res.status, body: json }, null, 2));
  }

  return (
    <div className="space-y-6">
      <PageHeader
        leading={
          <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <Code2 className="w-5 h-5" />
          </div>
        }
        title={`${t("int.title")} (AP-01..AP-04 — Contrat Provisoire)`}
        subtitle="Avertissement : le fichier OpenAPI partagé officiel des organisateurs n'a pas été fourni ; ces routes v1 sont explicitement provisoires."
        actions={
          <a
            href="/api/v1/openapi.json"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold ui-transition"
          >
            <span>{t("int.openApi")}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {clients.map((c) => (
          <SurfaceCard key={c.id} className="p-4 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900">{c.name}</span>
              <span className="px-2 py-0.5 rounded-md bg-[#FEF2F2] text-[#991B1B] font-bold ltr-code">
                {c.systemCode}
              </span>
            </div>
            <div className="text-slate-500 ltr-code">Prefix: {c.keyPrefix}...</div>
            {demoKeys && (
              <div className="text-slate-700 ltr-code surface-inset p-2 rounded-lg mt-1">
                Dev Key: {c.systemCode === "R6" ? demoKeys.R6 : demoKeys.R2}
              </div>
            )}
          </SurfaceCard>
        ))}
      </div>

      <SurfaceCard className="p-5 sm:p-6 space-y-4 text-sm">
        <h2 className="font-bold text-slate-900">Live Local API Console (/api/v1)</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">System</label>
            <select
              value={selectedSystem}
              onChange={(e) => setSelectedSystem(e.target.value as "R2" | "R6")}
              className={compactInputCls}
            >
              <option value="R2">R2 — Timetable</option>
              <option value="R6">R6 — Scientific Events</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">{t("rooms.code")}</label>
            <input
              dir="ltr"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value)}
              className={compactInputCls}
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Idempotency-Key</label>
            <input
              dir="ltr"
              value={idempotencyKey}
              onChange={(e) => setIdempotencyKey(e.target.value)}
              className={compactInputCls}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">{t("common.date")}</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={compactInputCls}
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {t("common.startTime")}
            </label>
            <input
              type="time"
              value={startHHMM}
              onChange={(e) => setStartHHMM(e.target.value)}
              className={compactInputCls}
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {t("common.endTime")}
            </label>
            <input
              type="time"
              value={endHHMM}
              onChange={(e) => setEndHHMM(e.target.value)}
              className={compactInputCls}
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">{t("res.purpose")}</label>
            <input
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              className={compactInputCls}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Button type="button" variant="secondary" size="sm" onClick={testAvailability}>
            <Play className="w-3.5 h-3.5 text-[#B91C1C]" />
            <span>{t("int.testAvailability")}</span>
          </Button>
          <Button type="button" variant="primary" size="sm" onClick={testBooking}>
            <Play className="w-3.5 h-3.5" />
            <span>{t("int.testBooking")}</span>
          </Button>
        </div>

        {apiResponse && (
          <pre
            dir="ltr"
            className="p-4 rounded-xl bg-slate-900 text-emerald-300 text-xs overflow-x-auto max-h-80"
          >
            {apiResponse}
          </pre>
        )}
      </SurfaceCard>
    </div>
  );
}
