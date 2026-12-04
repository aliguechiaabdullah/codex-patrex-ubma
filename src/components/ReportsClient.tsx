"use client";

import React, { useCallback, useEffect, useState } from "react";
import { BarChart3, Download, Eye, Users } from "lucide-react";
import { useI18n } from "./I18nProvider";
import {
  AlertBanner,
  compactInputCls,
  EmptyState,
  LoadingSkeleton,
  PageHeader,
  SurfaceCard,
} from "./ui/Primitives";
import { HourlyHeatmapGrid, OccupancyTrendChart } from "./analytics/AnalyticsCharts";
import { MaintenanceAndAssetSection } from "./analytics/MaintenanceAndAssetSection";
import { ValorizationSection } from "./analytics/ValorizationSection";
import type { CampusAnalyticsDashboard } from "@/lib/services/reports";

export function ReportsClient() {
  const { t, locale, pickName } = useI18n();

  const [preset, setPreset] = useState<"week" | "month" | "custom">("month");
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [fromDate, setFromDate] = useState(() => {
    const now = new Date();
    now.setDate(now.getDate() - now.getDay());
    return now.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => {
    const now = new Date();
    now.setDate(now.getDate() - now.getDay() + 6);
    return now.toISOString().slice(0, 10);
  });
  const [facultyId, setFacultyId] = useState("");
  const [buildingId, setBuildingId] = useState("");
  const [roomType, setRoomType] = useState("");
  const [granularity, setGranularity] = useState<"day" | "week">("day");

  const [dashboard, setDashboard] = useState<CampusAnalyticsDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [rankingTable, setRankingTable] = useState(false);
  const [capFitTable, setCapFitTable] = useState(false);

  const buildQueryParams = useCallback(
    (extra?: Record<string, string>) => {
      const params = new URLSearchParams({
        preset,
        locale,
        granularity,
      });
      if (preset === "month") params.set("month", month);
      if (preset === "custom" || preset === "week") {
        params.set("from", fromDate);
        if (preset === "custom") params.set("to", toDate);
      }
      if (facultyId) params.set("facultyId", facultyId);
      if (buildingId) params.set("buildingId", buildingId);
      if (roomType) params.set("roomType", roomType);
      if (extra) {
        for (const [k, v] of Object.entries(extra)) params.set(k, v);
      }
      return params;
    },
    [preset, month, fromDate, toDate, facultyId, buildingId, roomType, granularity, locale]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const params = buildQueryParams();
      const res = await fetch(`/api/reports/occupancy?${params.toString()}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setErrorMsg(err.error || t("errors.forbidden"));
        setDashboard(null);
      } else {
        const data = await res.json();
        setDashboard(data.dashboard || null);
      }
    } catch {
      setErrorMsg("Network error");
      setDashboard(null);
    } finally {
      setLoading(false);
    }
  }, [buildQueryParams, t]);

  useEffect(() => {
    load();
  }, [load]);

  const exportUrl = (format: "csv" | "pdf") =>
    `/api/reports/occupancy?${buildQueryParams({ format }).toString()}`;

  const availableBuildings = (dashboard?.filters.availableBuildings || []).filter(
    (b) => !facultyId || b.facultyId === facultyId
  );

  return (
    <div className="space-y-6">
      <PageHeader
        leading={
          <div className="w-10 h-10 rounded-lg bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
        }
        title={t("rep.title")}
        subtitle={
          dashboard
            ? `${dashboard.range.fromDate} → ${dashboard.range.toDate} · ${t("rep.reservedNote")}`
            : t("rep.reservedNote")
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {dashboard?.isAggregateOnly && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F1F3F5] border border-[#CBD2DC] text-xs font-semibold text-[#374151]">
                <Eye className="w-3.5 h-3.5 text-[#4B5563]" />
                <span>{t("dash.readonlyBadge")}</span>
              </span>
            )}
            <a
              href={exportUrl("csv")}
              download
              data-testid="export-csv-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#CBD2DC] bg-white hover:bg-[#F9FAFB] text-[#111827] text-xs font-semibold ui-transition"
            >
              <Download className="w-4 h-4" />
              <span>{t("rep.exportCsv")}</span>
            </a>
            <a
              href={exportUrl("pdf")}
              download
              data-testid="export-pdf-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--ubma-button)] hover:bg-[var(--ubma-button-hover)] text-white text-xs font-semibold ui-transition"
            >
              <Download className="w-4 h-4" />
              <span>{t("rep.exportPdf")}</span>
            </a>
          </div>
        }
      />

      {/* Shared Filter Bar (applies to every KPI, chart, table, and export) */}
      <SurfaceCard className="p-4 flex flex-wrap items-end gap-3.5">
        <div>
          <label className="block text-[11px] font-semibold text-[#4B5563] mb-1">
            {t("common.date")}
          </label>
          <div className="inline-flex rounded-lg border border-[#CBD2DC] bg-[#F9FAFB] p-0.5 text-xs">
            {(["week", "month", "custom"] as const).map((p) => (
              <button
                key={p}
                type="button"
                data-testid={`preset-${p}`}
                onClick={() => setPreset(p)}
                className={`px-2.5 py-1.5 rounded-md font-semibold cursor-pointer ui-transition ${
                  preset === p ? "bg-[#111827] text-white" : "text-[#4B5563] hover:text-[#111827]"
                }`}
              >
                {p === "week"
                  ? t("rep.presetWeek")
                  : p === "month"
                    ? t("rep.presetMonth")
                    : t("rep.presetCustom")}
              </button>
            ))}
          </div>
        </div>

        {preset === "month" && (
          <div>
            <label htmlFor="filter-month" className="block text-[11px] font-semibold text-[#4B5563] mb-1">
              {t("rep.month")}
            </label>
            <input
              id="filter-month"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className={compactInputCls}
            />
          </div>
        )}

        {(preset === "week" || preset === "custom") && (
          <div>
            <label htmlFor="filter-from" className="block text-[11px] font-semibold text-[#4B5563] mb-1">
              {t("rep.from")}
            </label>
            <input
              id="filter-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className={compactInputCls}
            />
          </div>
        )}

        {preset === "custom" && (
          <div>
            <label htmlFor="filter-to" className="block text-[11px] font-semibold text-[#4B5563] mb-1">
              {t("rep.to")}
            </label>
            <input
              id="filter-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className={compactInputCls}
            />
          </div>
        )}

        {(dashboard?.filters.availableFaculties.length ?? 0) > 1 && (
          <div>
            <label htmlFor="filter-faculty" className="block text-[11px] font-semibold text-[#4B5563] mb-1">
              {t("rep.faculty")}
            </label>
            <select
              id="filter-faculty"
              value={facultyId}
              onChange={(e) => {
                setFacultyId(e.target.value);
                setBuildingId("");
              }}
              className={compactInputCls}
            >
              <option value="">{t("rep.allFaculties")}</option>
              {dashboard?.filters.availableFaculties.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.code} — {pickName(f)}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label htmlFor="filter-building" className="block text-[11px] font-semibold text-[#4B5563] mb-1">
            {t("common.building")}
          </label>
          <select
            id="filter-building"
            data-testid="filter-building"
            value={buildingId}
            onChange={(e) => setBuildingId(e.target.value)}
            className={compactInputCls}
          >
            <option value="">{t("cal.allBuildings")}</option>
            {availableBuildings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} — {pickName(b)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="filter-roomtype" className="block text-[11px] font-semibold text-[#4B5563] mb-1">
            {t("rooms.type")}
          </label>
          <select
            id="filter-roomtype"
            data-testid="filter-roomtype"
            value={roomType}
            onChange={(e) => setRoomType(e.target.value)}
            className={compactInputCls}
          >
            <option value="">{t("rep.allRoomTypes")}</option>
            {(dashboard?.filters.roomTypes || [
              "AMPHITHEATER",
              "TD_TP",
              "TEACHING_LAB",
              "MEETING_ROOM",
              "VIDEOCONFERENCE",
              "SPORTS_SPACE",
            ]).map((rt) => (
              <option key={rt} value={rt}>
                {t(`roomType.${rt}`)}
              </option>
            ))}
          </select>
        </div>
      </SurfaceCard>

      {errorMsg && <AlertBanner tone="error">{errorMsg}</AlertBanner>}

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : !dashboard ? (
        <EmptyState message={t("common.noResults")} />
      ) : (
        <div className="space-y-6">
          {/* Compact 5-Card KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
            <SurfaceCard className="p-4">
              <div className="text-[11px] font-semibold text-[#4B5563]">
                {t("rep.reservedOccupancyLabel")} / Réel (RG-11)
              </div>
              <div className="block text-2xl font-bold text-[#047857] mt-1 ltr-code" data-testid="kpi-occupancy">
                {dashboard.kpis.occupancyRate === null ? "N/A" : `${dashboard.kpis.occupancyRate}%`}
                <span className="text-sm font-semibold text-[#B91C1C] ms-1.5">
                  / {dashboard.kpis.actualOccupancyRate === null ? "N/A" : `${dashboard.kpis.actualOccupancyRate}%`}
                </span>
              </div>
              <div className="text-[11px] text-[#4B5563] mt-1 ltr-code">
                Rés: {dashboard.kpis.totalBookedHours}h · Réel: {dashboard.kpis.totalUsedHours}h / {dashboard.kpis.totalOpeningHours}h
              </div>
            </SurfaceCard>

            <SurfaceCard className="p-4">
              <div className="text-[11px] font-semibold text-[#4B5563]">
                {t("rep.underusedRooms")}
              </div>
              <div
                className={`block text-2xl font-bold mt-1 ltr-code ${
                  dashboard.kpis.underusedRoomsCount > 0 ? "text-[#D97706]" : "text-[#111827]"
                }`}
                data-testid="kpi-underused"
              >
                {dashboard.kpis.underusedRoomsCount}
              </div>
              <div className="text-[11px] text-[#4B5563] mt-1 ltr-code">
                {t("rep.underusedThreshold")}: &lt; {dashboard.underusedThresholdPercent}%
              </div>
            </SurfaceCard>

            <SurfaceCard className="p-4">
              <div className="text-[11px] font-semibold text-[#4B5563]">
                {t("rep.kpi.openTickets")}
              </div>
              <div
                className={`block text-2xl font-bold mt-1 ltr-code ${
                  dashboard.kpis.openMaintenanceTicketsNow > 0 ? "text-[#B91C1C]" : "text-[#111827]"
                }`}
                data-testid="kpi-open-tickets"
              >
                {dashboard.kpis.openMaintenanceTicketsNow}
              </div>
              <div className="text-[11px] text-[#4B5563] mt-1">{t("maintStatus.IN_PROGRESS")} / {t("maintStatus.REPORTED")}</div>
            </SurfaceCard>

            <SurfaceCard className="p-4">
              <div className="text-[11px] font-semibold text-[#4B5563]">
                {t("rep.kpi.maintToday")}
              </div>
              <div className="block text-2xl font-bold text-[#111827] mt-1 ltr-code" data-testid="kpi-maint-today">
                {dashboard.kpis.roomsInMaintenanceToday}
              </div>
              <div className="text-[11px] text-[#4B5563] mt-1">
                {t("cal.today")} · {dashboard.kpis.totalMaintenanceDowntimeHours}h
              </div>
            </SurfaceCard>

            <SurfaceCard className="p-4">
              <div className="text-[11px] font-semibold text-[#4B5563]">
                {t("rep.kpi.estimatedRevenue")}
              </div>
              <div className="block text-xl font-bold text-[#047857] mt-1 ltr-code" data-testid="kpi-valorization">
                {dashboard.kpis.estimatedValorizationDzd === null
                  ? t("rep.rateMissing")
                  : `${dashboard.kpis.estimatedValorizationDzd.toLocaleString()} DZD`}
              </div>
              <div className="text-[11px] font-semibold text-[#047857] mt-1">
                {t("rep.kpi.estimatedBadge")}
              </div>
            </SurfaceCard>
          </div>

          {/* Main Chart: Occupancy Trend Line Chart */}
          <SurfaceCard className="p-5 sm:p-6 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-bold text-base text-[#111827]">{t("rep.trendTitle")}</h2>
                <p className="text-xs text-[#4B5563] mt-0.5">{dashboard.formulaNote[locale]}</p>
              </div>
            </div>
            <OccupancyTrendChart
              points={dashboard.trend}
              granularity={dashboard.trendGranularity}
              onGranularityChange={setGranularity}
            />
          </SurfaceCard>

          {/* Full-Width Weekday x Hour Heatmap */}
          <SurfaceCard className="p-5 sm:p-6 space-y-3">
            <h2 className="font-bold text-base text-[#111827]">{t("rep.heatmapTitle")}</h2>
            <HourlyHeatmapGrid
              days={dashboard.heatmap.days}
              hours={dashboard.heatmap.hours}
              cells={dashboard.heatmap.cells}
              busiestSlots={dashboard.heatmap.busiestSlots}
            />
          </SurfaceCard>

          {/* Paired Section: Room / Building Occupancy Ranking + Capacity Fit */}
          <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_1fr] gap-6">
            {/* Left: Room Ranking Bars (or Aggregate Building Bars for Rectorate) */}
            <SurfaceCard className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-bold text-base text-[#111827]">
                    {dashboard.isAggregateOnly
                      ? t("dash.byBuilding")
                      : t("rep.occupancyByRoom")}
                  </h2>
                  <p className="text-xs text-[#4B5563] mt-0.5">
                    {t("rep.underusedThreshold")}: &lt; {dashboard.underusedThresholdPercent}%
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRankingTable((v) => !v)}
                  className="px-2.5 py-1 rounded-lg border border-[#CBD2DC] bg-white hover:bg-[#F9FAFB] text-xs font-semibold text-[#111827] cursor-pointer"
                >
                  {rankingTable ? t("rep.viewChart") : t("rep.viewTableFallback")}
                </button>
              </div>

              {dashboard.isAggregateOnly ? (
                <div className="space-y-4">
                  <div className="space-y-2.5">
                    {dashboard.byBuilding.map((b) => (
                      <div key={b.buildingId} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#111827]">
                            <span className="ltr-code text-[#047857] me-1">{b.code}</span>
                            {pickName(b)} ({b.totalRooms})
                          </span>
                          <span className="font-bold ltr-code">
                            {b.occupancyRate === null ? "N/A" : `${b.occupancyRate}%`} · {b.bookedHours}h/
                            {b.availableHours}h
                          </span>
                        </div>
                        <div className="h-3.5 rounded bg-[#ECFDF5] overflow-hidden">
                          <div
                            className={`h-full rounded ${
                              b.occupancyRate !== null && b.occupancyRate < dashboard.underusedThresholdPercent
                                ? "bg-[#D97706]"
                                : "bg-[#047857]"
                            }`}
                            style={{ width: `${b.occupancyRate ?? 0}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="pt-3 border-t border-[#E2E5EA] flex flex-wrap gap-2 text-xs">
                    {dashboard.occupancyDistribution.map((d) => (
                      <span
                        key={d.bucket}
                        className="px-2.5 py-1 rounded-md bg-[#F9FAFB] border border-[#E2E5EA] font-semibold ltr-code"
                      >
                        {d.bucket}: {d.count}
                      </span>
                    ))}
                  </div>
                </div>
              ) : !rankingTable ? (
                <div className="space-y-2 max-h-96 overflow-y-auto pe-1">
                  {[...dashboard.rooms]
                    .sort((a, b) => (b.occupancyRate ?? -1) - (a.occupancyRate ?? -1))
                    .map((r) => (
                      <div
                        key={r.roomId}
                        className="grid grid-cols-[112px_1fr_54px] gap-2.5 items-center text-xs"
                      >
                        <span className="font-semibold truncate ltr-code text-[#111827]" title={pickName(r)}>
                          {r.code}
                        </span>
                        <div className="h-4 rounded bg-[#ECFDF5] overflow-hidden">
                          {r.occupancyRate === null ? (
                            <div className="h-full w-full bg-[#E5E7EB]" title="N/A" />
                          ) : (
                            <div
                              className={`h-full rounded ${
                                r.isUnderused ? "bg-[#D97706]" : "bg-[#047857]"
                              }`}
                              style={{ width: `${r.occupancyRate}%` }}
                              title={`${r.bookedHours}h / ${r.openingHours}h (${r.occupancyRate}%)`}
                            />
                          )}
                        </div>
                        <span
                          className={`text-end font-bold ltr-code ${
                            r.isUnderused ? "text-[#B45309]" : "text-[#111827]"
                          }`}
                        >
                          {r.occupancyRate === null ? "N/A" : `${r.occupancyRate}%`}
                        </span>
                      </div>
                    ))}
                </div>
              ) : (
                <div className="overflow-x-auto max-h-96 border border-[#E2E5EA] rounded-xl">
                  <table className="w-full text-xs">
                    <thead className="bg-[#F9FAFB] border-b border-[#E2E5EA] text-[#4B5563] sticky top-0">
                      <tr>
                        <th className="px-3 py-2 text-start">{t("rooms.code")}</th>
                        <th className="px-3 py-2 text-end">{t("rep.bookedHours")}</th>
                        <th className="px-3 py-2 text-end">{t("rep.openingHours")}</th>
                        <th className="px-3 py-2 text-end">{t("rep.maintenanceDowntime")}</th>
                        <th className="px-3 py-2 text-end">{t("rep.rate")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E5EA]">
                      {dashboard.rooms.map((r) => (
                        <tr key={r.roomId} className={r.isUnderused ? "bg-amber-50/50" : undefined}>
                          <td className="px-3 py-2 font-bold ltr-code text-[#B91C1C]">
                            {r.code} <span className="font-normal text-[#111827]">· {pickName(r)}</span>
                          </td>
                          <td className="px-3 py-2 text-end ltr-code">{r.bookedHours}h</td>
                          <td className="px-3 py-2 text-end ltr-code">{r.openingHours}h</td>
                          <td className="px-3 py-2 text-end ltr-code">{r.maintenanceHours}h</td>
                          <td className="px-3 py-2 text-end font-bold ltr-code">
                            {r.occupancyRate === null ? "N/A" : `${r.occupancyRate}%`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SurfaceCard>

            {/* Right: Capacity-Fit Chart (declared headcount vs normal capacity) */}
            <SurfaceCard className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-bold text-base text-[#111827] flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-[#B91C1C]" />
                    <span>{t("rep.capacityFitTitle")}</span>
                  </h2>
                  <p className="text-xs text-[#4B5563] mt-0.5">{t("rep.capacityFitNote")}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setCapFitTable((v) => !v)}
                  className="px-2.5 py-1 rounded-lg border border-[#CBD2DC] bg-white hover:bg-[#F9FAFB] text-xs font-semibold text-[#111827] cursor-pointer"
                >
                  {capFitTable ? t("rep.viewChart") : t("rep.viewTableFallback")}
                </button>
              </div>

              {dashboard.capacityFitByRoomType.length === 0 ? (
                <p className="text-xs text-[#4B5563] py-6 text-center">{t("common.noResults")}</p>
              ) : !capFitTable ? (
                <div className="space-y-3">
                  {dashboard.capacityFitByRoomType.map((cf) => {
                    const pct = Math.min(100, cf.plannedSeatUsePercent ?? 0);
                    return (
                      <div key={cf.roomType} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#111827]">
                            {t(`roomType.${cf.roomType}`)} ({cf.confirmedBookingsCount})
                          </span>
                          <span className="ltr-code font-bold text-[#111827]">
                            {cf.plannedSeatUsePercent ?? 0}% · {cf.avgSpareSeats ?? 0}{" "}
                            {t("rep.avgSpareSeats")}
                          </span>
                        </div>
                        <div className="h-3.5 rounded bg-[#F1F3F5] overflow-hidden">
                          <div
                            className={`h-full rounded ${
                              (cf.plannedSeatUsePercent ?? 0) > 100
                                ? "bg-[#B91C1C]"
                                : (cf.plannedSeatUsePercent ?? 0) < 40
                                  ? "bg-[#D97706]"
                                  : "bg-[#047857]"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        {cf.overflowBookingsCount > 0 && (
                          <div className="text-[11px] text-[#B91C1C] font-semibold ltr-code">
                            {t("rep.overflowCount")}: {cf.overflowBookingsCount}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="overflow-x-auto border border-[#E2E5EA] rounded-xl">
                  <table className="w-full text-xs">
                    <thead className="bg-[#F9FAFB] border-b border-[#E2E5EA] text-[#4B5563]">
                      <tr>
                        <th className="px-3 py-2 text-start">
                          {dashboard.isAggregateOnly ? t("rooms.type") : t("rooms.code")}
                        </th>
                        <th className="px-3 py-2 text-end">{t("rep.plannedSeatUse")}</th>
                        <th className="px-3 py-2 text-end">{t("rep.avgSpareSeats")}</th>
                        <th className="px-3 py-2 text-end">{t("rep.overflowCount")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E5EA]">
                      {(dashboard.isAggregateOnly
                        ? dashboard.capacityFitByRoomType.map((cf) => ({
                            key: cf.roomType,
                            label: t(`roomType.${cf.roomType}`),
                            pct: cf.plannedSeatUsePercent,
                            spare: cf.avgSpareSeats,
                            over: cf.overflowBookingsCount,
                          }))
                        : dashboard.capacityFitRooms.slice(0, 12).map((rm) => ({
                            key: rm.roomId,
                            label: `${rm.code} (${rm.normalCapacity})`,
                            pct: rm.plannedSeatUsePercent,
                            spare: rm.avgSpareSeats,
                            over: rm.overflowBookingsCount,
                          }))
                      ).map((row) => (
                        <tr key={row.key}>
                          <td className="px-3 py-2 font-semibold">{row.label}</td>
                          <td className="px-3 py-2 text-end font-bold ltr-code">
                            {row.pct === null ? "N/A" : `${row.pct}%`}
                          </td>
                          <td className="px-3 py-2 text-end ltr-code">{row.spare ?? "N/A"}</td>
                          <td className="px-3 py-2 text-end ltr-code">{row.over}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SurfaceCard>
          </div>

          {/* Maintenance & Asset Condition (M4, M8, M9) */}
          <MaintenanceAndAssetSection dashboard={dashboard} />

          {/* Valorization (Explicit Extra) */}
          <ValorizationSection dashboard={dashboard} />
        </div>
      )}
    </div>
  );
}
