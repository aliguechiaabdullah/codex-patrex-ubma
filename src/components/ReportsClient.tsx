"use client";

import React, { useCallback, useEffect, useState } from "react";
import { BarChart3, Download, Eye } from "lucide-react";
import { useI18n } from "./I18nProvider";
import {
  AlertBanner,
  compactInputCls,
  LoadingSkeleton,
  PageHeader,
  SurfaceCard,
} from "./ui/Primitives";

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
  underusedRooms: Array<{
    roomId: string;
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
    occupancyRate: number;
  }>;
  peakHours: Array<{ hour: string; bookedRoomHours: number }>;
}

interface RectorateAnalytics {
  month: string;
  totalRooms: number;
  allocatedRooms: number;
  unallocatedRooms: number;
  averageOccupancyRate: number;
  byFaculty: Array<{
    facultyId: string;
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
    totalRooms: number;
    allocatedRooms: number;
    bookedHours: number;
    occupancyRate: number;
  }>;
  byBuilding: Array<{
    buildingId: string;
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
    totalRooms: number;
    bookedHours: number;
    occupancyRate: number;
  }>;
  maintenanceCounts: {
    total: number;
    REPORTED: number;
    SCHEDULED: number;
    IN_PROGRESS: number;
    ACCEPTED: number;
    CLOSED: number;
  };
}

export function ReportsClient() {
  const { t, locale, pickName } = useI18n();
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [buildingId, setBuildingId] = useState("");
  const [buildings, setBuildings] = useState<
    Array<{ id: string; name: string; nameEn: string; nameAr: string }>
  >([]);
  const [report, setReport] = useState<ReportData | null>(null);
  const [rectorateAnalytics, setRectorateAnalytics] = useState<RectorateAnalytics | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ month, locale });
    if (buildingId) params.set("buildingId", buildingId);
    const res = await fetch(`/api/reports/occupancy?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      if (data.role === "RECTORATE" && data.analytics) {
        setRectorateAnalytics(data.analytics);
        setReport(null);
      } else {
        setReport(data.report || null);
        setBuildings(data.buildings || []);
        setRectorateAnalytics(null);
      }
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
      <PageHeader
        leading={
          <div className="w-10 h-10 rounded-lg bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
        }
        title={t("rep.title")}
        actions={
          rectorateAnalytics ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F1F3F5] border border-[#CBD2DC] text-xs font-semibold text-[#374151]">
              <Eye className="w-3.5 h-3.5 text-[#4B5563]" />
              <span>{t("dash.readonlyBadge")}</span>
            </span>
          ) : (
            <>
              <a
                href={exportUrl("csv")}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#CBD2DC] bg-white hover:bg-[#F9FAFB] text-[#111827] text-xs font-semibold ui-transition"
              >
                <Download className="w-4 h-4" />
                <span>{t("rep.exportCsv")}</span>
              </a>
              <a
                href={exportUrl("pdf")}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold ui-transition"
              >
                <Download className="w-4 h-4" />
                <span>{t("rep.exportPdf")}</span>
              </a>
            </>
          )
        }
      />

      <SurfaceCard className="p-4 flex flex-wrap items-end gap-4">
        <div>
          <label className="block text-[11px] font-semibold text-[#4B5563] mb-1">
            {t("rep.month")}
          </label>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className={compactInputCls}
          />
        </div>
        {!rectorateAnalytics && (
          <div>
            <label className="block text-[11px] font-semibold text-[#4B5563] mb-1">
              {t("common.building")}
            </label>
            <select
              value={buildingId}
              onChange={(e) => setBuildingId(e.target.value)}
              className={compactInputCls}
            >
              <option value="">{t("cal.allBuildings")}</option>
              {buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {pickName(b)}
                </option>
              ))}
            </select>
          </div>
        )}
      </SurfaceCard>

      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : rectorateAnalytics ? (
        <div className="space-y-6">
          <SurfaceCard className="overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-[#E2E5EA] font-bold text-sm text-[#111827]">
              {t("dash.byFaculty")}
            </div>
            <table className="w-full text-sm">
              <thead className="bg-[#F9FAFB] border-b border-[#E2E5EA] text-xs text-[#4B5563]">
                <tr>
                  <th className="px-4 py-3 text-start">{t("rooms.code")}</th>
                  <th className="px-4 py-3 text-start">{t("rooms.name")}</th>
                  <th className="px-4 py-3 text-end">{t("rep.totalRooms")}</th>
                  <th className="px-4 py-3 text-end">{t("alloc.allocated")}</th>
                  <th className="px-4 py-3 text-end">{t("rep.bookedHours")}</th>
                  <th className="px-4 py-3 text-end">{t("rep.rate")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E5EA] text-xs">
                {rectorateAnalytics.byFaculty.map((f) => (
                  <tr key={f.facultyId} className="hover:bg-[#F9FAFB]">
                    <td className="px-4 py-2.5 font-bold ltr-code text-[#B91C1C]">{f.code}</td>
                    <td className="px-4 py-2.5 font-medium text-[#111827]">{pickName(f)}</td>
                    <td className="px-4 py-2.5 text-end ltr-code">{f.totalRooms}</td>
                    <td className="px-4 py-2.5 text-end ltr-code">{f.allocatedRooms}</td>
                    <td className="px-4 py-2.5 text-end ltr-code">{f.bookedHours}h</td>
                    <td className="px-4 py-2.5 text-end font-bold ltr-code text-[#111827]">
                      {f.occupancyRate}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SurfaceCard>

          <SurfaceCard className="overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-[#E2E5EA] font-bold text-sm text-[#111827]">
              {t("dash.byBuilding")}
            </div>
            <table className="w-full text-sm">
              <thead className="bg-[#F9FAFB] border-b border-[#E2E5EA] text-xs text-[#4B5563]">
                <tr>
                  <th className="px-4 py-3 text-start">{t("rooms.code")}</th>
                  <th className="px-4 py-3 text-start">{t("common.building")}</th>
                  <th className="px-4 py-3 text-end">{t("rep.totalRooms")}</th>
                  <th className="px-4 py-3 text-end">{t("rep.bookedHours")}</th>
                  <th className="px-4 py-3 text-end">{t("rep.rate")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E5EA] text-xs">
                {rectorateAnalytics.byBuilding.map((b) => (
                  <tr key={b.buildingId} className="hover:bg-[#F9FAFB]">
                    <td className="px-4 py-2.5 font-bold ltr-code text-[#047857]">{b.code}</td>
                    <td className="px-4 py-2.5 font-medium text-[#111827]">{pickName(b)}</td>
                    <td className="px-4 py-2.5 text-end ltr-code">{b.totalRooms}</td>
                    <td className="px-4 py-2.5 text-end ltr-code">{b.bookedHours}h</td>
                    <td className="px-4 py-2.5 text-end font-bold ltr-code text-[#111827]">
                      {b.occupancyRate}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SurfaceCard>
        </div>
      ) : report ? (
        <>
          <AlertBanner tone="info" title={t("rep.formulaTitle")}>
            {report.formulaNote[locale]}
          </AlertBanner>

          <SurfaceCard className="p-5">
            <h2 className="font-bold text-[#111827] mb-4">{t("rep.peakHours")}</h2>
            <div className="grid grid-cols-7 sm:grid-cols-14 gap-2 items-end h-36">
              {report.peakHours.map((p) => (
                <div key={p.hour} className="flex flex-col items-center gap-1 h-full justify-end">
                  <span className="text-[10px] font-semibold text-[#4B5563] ltr-code">
                    {p.bookedRoomHours}
                  </span>
                  <div
                    className="w-full bg-[#B91C1C] rounded-t ui-transition"
                    style={{
                      height: `${Math.max(4, Math.round((p.bookedRoomHours / maxPeak) * 90))}%`,
                    }}
                  />
                  <span className="text-[10px] text-[#4B5563] ltr-code">{p.hour.slice(0, 2)}h</span>
                </div>
              ))}
            </div>
          </SurfaceCard>

          <SurfaceCard className="p-5">
            <h2 className="font-bold text-[#111827] mb-3">
              {t("rep.underusedRooms")} ({report.underusedRooms.length})
            </h2>
            <div className="flex flex-wrap gap-2">
              {report.underusedRooms.slice(0, 20).map((u) => (
                <span
                  key={u.roomId}
                  className="px-2.5 py-1 rounded-md bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#78350F] font-medium"
                >
                  <span className="ltr-code font-bold">{u.code}</span> ({u.occupancyRate}%)
                </span>
              ))}
            </div>
          </SurfaceCard>

          <SurfaceCard className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F9FAFB] border-b border-[#E2E5EA] text-xs text-[#4B5563]">
                <tr>
                  <th className="px-4 py-3 text-start">{t("rooms.code")}</th>
                  <th className="px-4 py-3 text-start">{t("rooms.name")}</th>
                  <th className="px-4 py-3 text-start">{t("common.building")}</th>
                  <th className="px-4 py-3 text-end">{t("rep.bookedHours")}</th>
                  <th className="px-4 py-3 text-end">{t("rep.availableHours")}</th>
                  <th className="px-4 py-3 text-end">{t("rep.rate")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E5EA] text-xs">
                {report.rooms.map((r) => (
                  <tr key={r.roomId} className="hover:bg-[#F9FAFB]">
                    <td className="px-4 py-2.5 font-bold ltr-code text-[#B91C1C]">{r.code}</td>
                    <td className="px-4 py-2.5 font-medium text-[#111827]">{pickName(r)}</td>
                    <td className="px-4 py-2.5 text-[#4B5563]">{r.buildingName}</td>
                    <td className="px-4 py-2.5 text-end ltr-code">{r.bookedHours}h</td>
                    <td className="px-4 py-2.5 text-end ltr-code">{r.availableHours}h</td>
                    <td className="px-4 py-2.5 text-end font-bold ltr-code text-[#111827]">
                      {r.occupancyRate}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SurfaceCard>
        </>
      ) : null}
    </div>
  );
}
