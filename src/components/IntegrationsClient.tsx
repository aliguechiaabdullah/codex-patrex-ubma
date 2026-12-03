"use client";

import React, { useEffect, useState } from "react";
import { Code2, ExternalLink, Play } from "lucide-react";
import { useI18n } from "./I18nProvider";

export function IntegrationsClient() {
  const { t } = useI18n();
  const [clients, setClients] = useState<Array<{ id: string; name: string; systemCode: string; keyPrefix: string; lastUsedAt: string | null }>>([]);
  const [demoKeys, setDemoKeys] = useState<{ R2: string; R6: string } | null>(null);

  const [selectedSystem, setSelectedSystem] = useState<"R2" | "R6">("R2");
  const [roomCode, setRoomCode] = useState("AMPHI-A");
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Code2 className="w-6 h-6 text-blue-600" />
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t("int.title")}</h1>
        </div>
        <a
          href="/api/v1/openapi.json"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold"
        >
          <span>{t("int.openApi")}</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {clients.map((c) => (
          <div key={c.id} className="bg-white rounded-xl border border-slate-200 p-4 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900">{c.name}</span>
              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-bold ltr-code">{c.systemCode}</span>
            </div>
            <div className="text-slate-500 ltr-code">Prefix: {c.keyPrefix}...</div>
            {demoKeys && (
              <div className="text-slate-700 ltr-code bg-slate-50 p-1.5 rounded border border-slate-100 mt-1">
                Dev Key: {c.systemCode === "R6" ? demoKeys.R6 : demoKeys.R2}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 text-sm">
        <h2 className="font-semibold text-slate-900">Live Local API Console (/api/v1)</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">System</label>
            <select
              value={selectedSystem}
              onChange={(e) => setSelectedSystem(e.target.value as "R2" | "R6")}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
            >
              <option value="R2">R2 — Timetable</option>
              <option value="R6">R6 — Scientific Events</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">{t("rooms.code")}</label>
            <input
              dir="ltr"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Idempotency-Key</label>
            <input
              dir="ltr"
              value={idempotencyKey}
              onChange={(e) => setIdempotencyKey(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">{t("common.date")}</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">{t("common.startTime")}</label>
            <input type="time" value={startHHMM} onChange={(e) => setStartHHMM(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">{t("common.endTime")}</label>
            <input type="time" value={endHHMM} onChange={(e) => setEndHHMM(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">{t("res.purpose")}</label>
            <input value={purpose} onChange={(e) => setPurpose(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300" />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={testAvailability}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 text-blue-600" />
            <span>{t("int.testAvailability")}</span>
          </button>
          <button
            type="button"
            onClick={testBooking}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{t("int.testBooking")}</span>
          </button>
        </div>

        {apiResponse && (
          <pre dir="ltr" className="p-4 rounded-lg bg-slate-900 text-emerald-300 text-xs overflow-x-auto max-h-80">
            {apiResponse}
          </pre>
        )}
      </div>
    </div>
  );
}
