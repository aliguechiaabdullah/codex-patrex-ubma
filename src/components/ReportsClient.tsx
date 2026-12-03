"use client";

import React, { useCallback, useEffect, useState } from "react";
import { BarChart3, Download, Info } from "lucide-react";
import { useI18n } from "./I18nProvider";

interface ReportData {
  month: string;
  operationalDays: number;
  dailyOperationalHours: number;
  formulaNote: Record<"fr" | "en" | "ar", string>;
  totalRooms: number;
  averageOccupancyRate: number;
  rooms: Array<{
    roomId: string;
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
    buildingName: string;
    type: string;
    bookedHours: number;
    maintenanceHours: number;
    availableHours: number;
    occupancyRate: number;
  }>;
  underusedRooms: Array<{ roomId: string; code: string; name: string; nameEn: string; nameAr: string; occupancyRate: number }>;
  peakHours: Array<{ hour: string; bookedRoomHours: number }>;
}

export function ReportsClient() {
  const { t, locale, pickName } = useI18n();
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [buildingId, setBuildingId] = useState("");
  const [buildings, setBuildings] = useState<Array<{ id: string; name: string; nameEn: string; nameAr: string }>>([]);
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ month, locale });
    if (buildingId) params.set("buildingId", buildingId);
    const res = await fetch(`/api/reports/occupancy?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      setReport(data.report);
      setBuildings(data.buildings || []);
    }
    setLoading(false);
  }, [month, buildingId, locale]);

  useEffect(() => {
    load();
  }, [load]);

  const exportUrl = (format: "csv" | "pdf") => {
    const params = new URLSearchParams({ month, format, locale });
    if (buildingId) params.set("buildingId", buildingId);
    return `/api/reports/occupancy?${params.toString()}`;
  };

  const maxPeak = Math.max(1, ...(report?.peakHours.map((p) => p.bookedRoomHours) || [1]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-6 h-6 text-blue-600" />
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t("rep.title")}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={exportUrl("csv")}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold"
          >
            <Download className="w-4 h-4" />
            <span>{t("rep.exportCsv")}</span>
          </a>
          <a
            href={exportUrl("pdf")}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
          >
            <Download className="w-4 h-4" />
            <span>{t("rep.exportPdf")}</span>
          </a>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-end gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{t("rep.month")}</label>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{t("common.building")}</label>
          <select
            value={buildingId}
            onChange={(e) => setBuildingId(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="">{t("cal.allBuildings")}</option>
            {buildings.map((b) => (
              <option key={b.id} value={b.id}>{pickName(b)}</option>
            ))}
          </select>
        </div>
      </div>

      {loading || !report ? (
        <div className="h-48 bg-white rounded-xl border animate-pulse" />
      ) : (
        <>
          <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-950 flex items-start gap-2">
            <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">{t("rep.formulaTitle")}</div>
              <div className="mt-0.5">{report.formulaNote[locale]}</div>
            </div>
          </div>

          {/* Peak Hours Chart */}
          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <h2 className="font-semibold text-slate-900 mb-4">{t("rep.peakHours")}</h2>
            <div className="grid grid-cols-7 sm:grid-cols-14 gap-2 items-end h-36">
              {report.peakHours.map((p) => (
                <div key={p.hour} className="flex flex-col items-center gap-1 h-full justify-end">
                  <span className="text-[10px] text-slate-500">{p.bookedRoomHours}</span>
                  <div
                    className="w-full bg-blue-600 rounded-t"
                    style={{ height: `${Math.max(4, Math.round((p.bookedRoomHours / maxPeak) * 90))}%` }}
                  />
                  <span className="text-[10px] text-slate-600 ltr-code">{p.hour.slice(0, 2)}h</span>
                </div>
              ))}
            </div>
          </div>

          {/* Underused rooms */}
          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <h2 className="font-semibold text-slate-900 mb-3">
              {t("rep.underusedRooms")} ({report.underusedRooms.length})
            </h2>
            <div className="flex flex-wrap gap-2">
              {report.underusedRooms.slice(0, 20).map((u) => (
                <span key={u.roomId} className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  <span className="ltr-code font-bold">{u.code}</span> ({u.occupancyRate}%)
                </span>
              ))}
            </div>
          </div>

          {/* Room Table */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start">{t("rooms.code")}</th>
                  <th className="px-4 py-3 text-start">{t("rooms.name")}</th>
                  <th className="px-4 py-3 text-start">{t("common.building")}</th>
                  <th className="px-4 py-3 text-end">{t("rep.bookedHours")}</th>
                  <th className="px-4 py-3 text-end">{t("rep.availableHours")}</th>
                  <th className="px-4 py-3 text-end">{t("rep.rate")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {report.rooms.map((r) => (
                  <tr key={r.roomId}>
                    <td className="px-4 py-2.5 font-bold ltr-code text-blue-700">{r.code}</td>
                    <td className="px-4 py-2.5">{pickName(r)}</td>
                    <td className="px-4 py-2.5 text-slate-600">{r.buildingName}</td>
                    <td className="px-4 py-2.5 text-end ltr-code">{r.bookedHours}h</td>
                    <td className="px-4 py-2.5 text-end ltr-code">{r.availableHours}h</td>
                    <td className="px-4 py-2.5 text-end font-bold ltr-code">{r.occupancyRate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
