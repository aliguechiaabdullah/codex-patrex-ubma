"use client";

import React, { useState } from "react";
import { useI18n } from "../I18nProvider";
import type { HeatmapCell, OccupancyTrendPoint } from "@/lib/services/reports";

export function OccupancyTrendChart({
  points,
  granularity,
  onGranularityChange,
}: {
  points: OccupancyTrendPoint[];
  granularity: "day" | "week";
  onGranularityChange: (g: "day" | "week") => void;
}) {
  const { t } = useI18n();
  const [viewMode, setViewMode] = useState<"chart" | "table">("chart");
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const width = Math.max(520, points.length * 32);
  const height = 210;
  const padL = 42;
  const padR = 16;
  const padT = 16;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const getX = (idx: number) =>
    points.length <= 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW;
  const getY = (pct: number) => padT + plotH - (Math.min(100, Math.max(0, pct)) / 100) * plotH;

  // Build SVG path segments for reserved (green solid) and actual used (crimson dashed)
  const pathSegments: string[] = [];
  let currentPath = "";
  const actualSegments: string[] = [];
  let currentActual = "";
  points.forEach((pt, idx) => {
    if (pt.occupancyRate === null) {
      if (currentPath) {
        pathSegments.push(currentPath);
        currentPath = "";
      }
    } else {
      const x = getX(idx).toFixed(1);
      const y = getY(pt.occupancyRate).toFixed(1);
      currentPath += currentPath ? ` L ${x} ${y}` : `M ${x} ${y}`;
    }

    if (pt.actualOccupancyRate === null) {
      if (currentActual) {
        actualSegments.push(currentActual);
        currentActual = "";
      }
    } else {
      const x = getX(idx).toFixed(1);
      const y = getY(pt.actualOccupancyRate).toFixed(1);
      currentActual += currentActual ? ` L ${x} ${y}` : `M ${x} ${y}`;
    }
  });
  if (currentPath) pathSegments.push(currentPath);
  if (currentActual) actualSegments.push(currentActual);

  const activePoint = activeIdx !== null ? points[activeIdx] : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center rounded-lg border border-[#CBD2DC] bg-[#F9FAFB] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => onGranularityChange("day")}
            className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ui-transition ${
              granularity === "day" ? "bg-[#111827] text-white" : "text-[#4B5563] hover:text-[#111827]"
            }`}
          >
            {t("rep.trendDay")}
          </button>
          <button
            type="button"
            onClick={() => onGranularityChange("week")}
            className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ui-transition ${
              granularity === "week" ? "bg-[#111827] text-white" : "text-[#4B5563] hover:text-[#111827]"
            }`}
          >
            {t("rep.trendWeek")}
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <div className="min-h-6 text-[#374151] ltr-code" aria-live="polite">
            {activePoint ? (
              <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#F1F3F5] border border-[#E2E5EA] font-semibold">
                <span>{activePoint.fromDate}</span>
                <span className="text-[#047857]">
                  {activePoint.occupancyRate === null ? "N/A" : `${activePoint.occupancyRate}%`}
                </span>
                <span className="text-[#6B7280]">
                  ({activePoint.bookedHours}h / {activePoint.openingHours}h)
                </span>
              </span>
            ) : (
              <span className="text-[#6B7280]">{t("rep.reservedNote")}</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setViewMode((m) => (m === "chart" ? "table" : "chart"))}
            className="px-2.5 py-1 rounded-lg border border-[#CBD2DC] bg-white hover:bg-[#F9FAFB] text-xs font-semibold text-[#111827] cursor-pointer"
          >
            {viewMode === "chart" ? t("rep.viewTableFallback") : t("rep.viewChart")}
          </button>
        </div>
      </div>

      {points.length === 0 ? (
        <div className="py-10 text-center text-sm text-[#4B5563]">{t("common.noResults")}</div>
      ) : viewMode === "chart" ? (
        <div className="overflow-x-auto pb-1">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto min-w-[520px] select-none"
            role="img"
            aria-label={t("rep.trendTitle")}
          >
            {[0, 25, 50, 75, 100].map((tick) => {
              const y = getY(tick);
              return (
                <g key={tick}>
                  <line
                    x1={padL}
                    x2={width - padR}
                    y1={y}
                    y2={y}
                    stroke="#E2E5EA"
                    strokeDasharray={tick === 0 ? undefined : "3 3"}
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="10"
                    fill="#4B5563"
                    fontFamily="ui-monospace, monospace"
                  >
                    {tick}%
                  </text>
                </g>
              );
            })}

            {pathSegments.map((d, i) => (
              <path
                key={i}
                d={d}
                fill="none"
                stroke="#047857"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
            {actualSegments.map((d, i) => (
              <path
                key={`act-${i}`}
                d={d}
                fill="none"
                stroke="#B91C1C"
                strokeWidth="2"
                strokeDasharray="5 4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}

            {points.map((pt, idx) => {
              const x = getX(idx);
              const showLabel =
                points.length <= 12 || idx % Math.ceil(points.length / 10) === 0 || idx === points.length - 1;
              return (
                <g key={pt.key}>
                  {showLabel && (
                    <text
                      x={x}
                      y={height - 10}
                      textAnchor="middle"
                      fontSize="10"
                      fill="#4B5563"
                      fontFamily="ui-monospace, monospace"
                    >
                      {pt.label}
                    </text>
                  )}
                  {pt.occupancyRate !== null ? (
                    <circle
                      cx={x}
                      cy={getY(pt.occupancyRate)}
                      r={activeIdx === idx ? 5.5 : 3.8}
                      fill={activeIdx === idx ? "#B91C1C" : "#047857"}
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                      tabIndex={0}
                      role="button"
                      aria-label={`${pt.fromDate}: ${pt.occupancyRate}% (${pt.bookedHours}h / ${pt.openingHours}h)`}
                      className="cursor-pointer outline-none"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onFocus={() => setActiveIdx(idx)}
                      onMouseLeave={() => setActiveIdx(null)}
                    />
                  ) : (
                    <rect
                      x={x - 3}
                      y={getY(0) - 6}
                      width={6}
                      height={6}
                      rx={1}
                      fill="#D1D5DB"
                      tabIndex={0}
                      aria-label={`${pt.fromDate}: N/A (${t("rep.heatmapClosed")})`}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onFocus={() => setActiveIdx(idx)}
                    />
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      ) : (
        <div className="overflow-x-auto max-h-64 border border-[#E2E5EA] rounded-xl">
          <table className="w-full text-xs">
            <thead className="bg-[#F9FAFB] border-b border-[#E2E5EA] text-[#4B5563] sticky top-0">
              <tr>
                <th className="px-3 py-2 text-start">{t("common.date")}</th>
                <th className="px-3 py-2 text-end">{t("rep.bookedHours")}</th>
                <th className="px-3 py-2 text-end">{t("rep.openingHours")}</th>
                <th className="px-3 py-2 text-end">{t("rep.maintenanceDowntime")}</th>
                <th className="px-3 py-2 text-end">{t("rep.rate")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E5EA]">
              {points.map((pt) => (
                <tr key={pt.key}>
                  <td className="px-3 py-2 font-semibold ltr-code">
                    {pt.fromDate === pt.toDate ? pt.fromDate : `${pt.fromDate} → ${pt.toDate}`}
                  </td>
                  <td className="px-3 py-2 text-end ltr-code">{pt.bookedHours}h</td>
                  <td className="px-3 py-2 text-end ltr-code">{pt.openingHours}h</td>
                  <td className="px-3 py-2 text-end ltr-code">{pt.maintenanceHours}h</td>
                  <td className="px-3 py-2 text-end font-bold ltr-code">
                    {pt.occupancyRate === null ? "N/A" : `${pt.occupancyRate}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function HourlyHeatmapGrid({
  days,
  hours,
  cells,
  busiestSlots,
}: {
  days: number[];
  hours: number[];
  cells: HeatmapCell[];
  busiestSlots: HeatmapCell[];
}) {
  const { t } = useI18n();
  const [selectedCell, setSelectedCell] = useState<HeatmapCell | null>(null);
  const [showTable, setShowTable] = useState(false);

  const cellMap = new Map(cells.map((c) => [`${c.dayOfWeek}:${c.hour}`, c]));

  function cellStyle(c: HeatmapCell): { bg: string; text: string; border: string } {
    if (c.isClosed) {
      return {
        bg: "repeating-linear-gradient(135deg, #F3F4F6, #F3F4F6 4px, #E5E7EB 4px, #E5E7EB 8px)",
        text: "text-[#6B7280]",
        border: "border-[#D1D5DB]",
      };
    }
    const rate = c.occupancyRate ?? 0;
    if (rate === 0) {
      return { bg: "#FFFFFF", text: "text-[#6B7280]", border: "border-[#CBD2DC]" };
    }
    if (rate < 25) {
      return { bg: "#ECFDF5", text: "text-[#065F46]", border: "border-[#A7F3D0]" };
    }
    if (rate < 50) {
      return { bg: "#A7F3D0", text: "text-[#064E3B]", border: "border-[#6EE7B7]" };
    }
    if (rate < 75) {
      return { bg: "#10B981", text: "text-white", border: "border-[#059669]" };
    }
    return { bg: "#065F46", text: "text-white", border: "border-[#064E3B]" };
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="min-h-6 text-[#374151]" aria-live="polite">
          {selectedCell ? (
            <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#F1F3F5] border border-[#E2E5EA] font-semibold ltr-code">
              <span>
                {t(`rep.daysShort.${selectedCell.dayOfWeek}`)} {String(selectedCell.hour).padStart(2, "0")}h
              </span>
              <span>
                {selectedCell.isClosed
                  ? t("rep.heatmapClosed")
                  : `${selectedCell.occupancyRate ?? 0}% (${selectedCell.bookedMinutes} / ${selectedCell.openMinutes} min)`}
              </span>
            </span>
          ) : (
            <span className="text-[#4B5563]">{t("rep.heatmapHint")}</span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setShowTable((s) => !s)}
          className="px-2.5 py-1 rounded-lg border border-[#CBD2DC] bg-white hover:bg-[#F9FAFB] text-xs font-semibold text-[#111827] cursor-pointer"
        >
          {showTable ? t("rep.viewChart") : t("rep.viewTableFallback")}
        </button>
      </div>

      {!showTable ? (
        <div className="overflow-x-auto pb-1">
          <div
            role="table"
            aria-label={t("rep.heatmapTitle")}
            className="grid gap-1 min-w-[660px]"
            style={{ gridTemplateColumns: `72px repeat(${hours.length}, minmax(48px, 1fr))` }}
          >
            <div />
            {hours.map((h) => (
              <div
                key={h}
                className="text-center text-[11px] font-semibold text-[#4B5563] py-1 ltr-code"
              >
                {String(h).padStart(2, "0")}h
              </div>
            ))}

            {days.map((d) => (
              <React.Fragment key={d}>
                <div className="flex items-center text-xs font-semibold text-[#374151] pe-2">
                  {t(`rep.daysShort.${d}`)}
                </div>
                {hours.map((h) => {
                  const cell = cellMap.get(`${d}:${h}`) || {
                    dayOfWeek: d,
                    hour: h,
                    bookedMinutes: 0,
                    openMinutes: 0,
                    isClosed: true,
                    occupancyRate: null,
                  };
                  const st = cellStyle(cell);
                  const label = cell.isClosed
                    ? "—"
                    : `${Math.round(cell.occupancyRate ?? 0)}%`;
                  return (
                    <button
                      key={`${d}:${h}`}
                      type="button"
                      onMouseEnter={() => setSelectedCell(cell)}
                      onFocus={() => setSelectedCell(cell)}
                      onClick={() => setSelectedCell(cell)}
                      aria-label={`${t(`rep.daysShort.${d}`)} ${h}h: ${
                        cell.isClosed ? t("rep.heatmapClosed") : `${cell.occupancyRate}%`
                      }`}
                      style={{ background: st.bg }}
                      className={`h-9 rounded-md border text-[11px] font-bold flex items-center justify-center ltr-code focus-visible:outline-2 focus-visible:outline-[#B91C1C] cursor-pointer ${st.border} ${st.text}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </React.Fragment>
            ))}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto max-h-64 border border-[#E2E5EA] rounded-xl">
          <table className="w-full text-xs">
            <thead className="bg-[#F9FAFB] border-b border-[#E2E5EA] text-[#4B5563]">
              <tr>
                <th className="px-3 py-2 text-start">{t("common.date")}</th>
                {hours.map((h) => (
                  <th key={h} className="px-2 py-2 text-end ltr-code">
                    {String(h).padStart(2, "0")}h
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E5EA]">
              {days.map((d) => (
                <tr key={d}>
                  <td className="px-3 py-2 font-semibold">{t(`rep.daysShort.${d}`)}</td>
                  {hours.map((h) => {
                    const c = cellMap.get(`${d}:${h}`);
                    return (
                      <td key={h} className="px-2 py-2 text-end ltr-code">
                        {!c || c.isClosed ? t("rep.heatmapClosed") : `${c.occupancyRate}%`}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#4B5563]">
          <span className="inline-flex items-center gap-1.5">
            <i
              className="w-4 h-3 rounded-xs border border-[#D1D5DB] inline-block"
              style={{
                background:
                  "repeating-linear-gradient(135deg, #F3F4F6, #F3F4F6 3px, #E5E7EB 3px, #E5E7EB 6px)",
              }}
            />
            {t("rep.heatmapClosed")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="w-4 h-3 rounded-xs border border-[#CBD2DC] bg-white inline-block" />
            {t("rep.heatmapZero")}
          </span>
          <span className="inline-flex items-center gap-1">
            <span>{t("rep.heatmapLow")}</span>
            <i className="w-4 h-3 rounded-xs bg-[#ECFDF5] border border-[#A7F3D0] inline-block" />
            <i className="w-4 h-3 rounded-xs bg-[#A7F3D0] inline-block" />
            <i className="w-4 h-3 rounded-xs bg-[#10B981] inline-block" />
            <i className="w-4 h-3 rounded-xs bg-[#065F46] inline-block" />
            <span>{t("rep.heatmapHigh")}</span>
          </span>
        </div>

        {busiestSlots.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-semibold text-[#374151]">{t("rep.busiestSlots")}:</span>
            {busiestSlots.slice(0, 4).map((slot) => (
              <span
                key={`${slot.dayOfWeek}:${slot.hour}`}
                className="px-2 py-0.5 rounded-md bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] font-semibold ltr-code"
              >
                {t(`rep.daysShort.${slot.dayOfWeek}`)} {String(slot.hour).padStart(2, "0")}h ·{" "}
                {slot.occupancyRate}%
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
