"use client";

import React, { useState } from "react";
import { BarChart3, CheckCircle2, Clock, Table as TableIcon } from "lucide-react";

export interface ChartDatum {
  key: string;
  label: string;
  value: number | null;
  secondaryValue?: number | null;
  color?: string;
  unit?: string;
  badge?: string;
  suppressed?: boolean;
}

export function Sparkline({
  values,
  color = "#047857",
  height = 28,
}: {
  values: number[];
  color?: string;
  height?: number;
}) {
  if (values.length < 2) {
    return <div className="h-7 w-20 rounded bg-slate-100" aria-hidden="true" />;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const width = 96;
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * (width - 4) + 2;
      const y = height - 4 - ((v - min) / span) * (height - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className="shrink-0">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}

export function RadialProgress({
  percent,
  label,
  sublabel,
  color = "#047857",
  size = 84,
}: {
  percent: number | null;
  label: string;
  sublabel?: string;
  color?: string;
  size?: number;
}) {
  const safe = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const r = (size - 10) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (safe / 100) * c;

  return (
    <div className="inline-flex items-center gap-3">
      <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#E5E7EB" strokeWidth="8" />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="8"
            strokeDasharray={c}
            strokeDashoffset={offset}
            strokeLinecap="round"
            style={{ transition: "stroke-dashoffset 450ms ease" }}
          />
        </svg>
        <span className="absolute text-sm font-bold text-slate-900 ltr-code">
          {percent === null ? "N/A" : `${Math.round(safe)}%`}
        </span>
      </div>
      <div className="min-w-0">
        <p className="text-xs font-semibold text-slate-800">{label}</p>
        {sublabel && <p className="text-[11px] text-slate-500">{sublabel}</p>}
      </div>
    </div>
  );
}

function ChartCardShell({
  title,
  subtitle,
  tableLabel = "Tableau",
  chartLabel = "Graphique",
  showTable,
  onToggle,
  children,
}: {
  title: string;
  subtitle?: string;
  tableLabel?: string;
  chartLabel?: string;
  showTable: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="surface-card rounded-2xl p-4 sm:p-5 space-y-3 ui-enter">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-900">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={showTable}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 ui-transition"
        >
          {showTable ? <BarChart3 className="w-3.5 h-3.5" /> : <TableIcon className="w-3.5 h-3.5" />}
          <span>{showTable ? chartLabel : tableLabel}</span>
        </button>
      </div>
      {children}
    </div>
  );
}

export function BarComparisonChart({
  title,
  subtitle,
  data,
  unit = "",
  secondaryLabel,
  tableLabel,
  chartLabel,
  emptyLabel = "Aucune donnée disponible.",
}: {
  title: string;
  subtitle?: string;
  data: ChartDatum[];
  unit?: string;
  secondaryLabel?: string;
  tableLabel?: string;
  chartLabel?: string;
  emptyLabel?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  const maxVal = Math.max(
    1,
    ...data.flatMap((d) => [d.value ?? 0, d.secondaryValue ?? 0])
  );

  return (
    <ChartCardShell
      title={title}
      subtitle={subtitle}
      tableLabel={tableLabel}
      chartLabel={chartLabel}
      showTable={asTable}
      onToggle={() => setAsTable((x) => !x)}
    >
      {data.length === 0 ? (
        <p className="text-xs text-slate-500 py-6 text-center">{emptyLabel}</p>
      ) : asTable ? (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-start">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
                <th className="py-1.5 px-2 font-semibold text-start">{title}</th>
                <th className="py-1.5 px-2 font-semibold text-start">Valeur</th>
                {secondaryLabel && <th className="py-1.5 px-2 font-semibold text-start">{secondaryLabel}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((d) => (
                <tr key={d.key}>
                  <td className="py-1.5 px-2 font-medium text-slate-800">{d.label}</td>
                  <td className="py-1.5 px-2 ltr-code">
                    {d.suppressed ? "Privé (< seuil)" : d.value === null ? "N/A" : `${d.value}${unit}`}
                  </td>
                  {secondaryLabel && (
                    <td className="py-1.5 px-2 ltr-code">
                      {d.secondaryValue == null ? "—" : `${d.secondaryValue}${unit}`}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-2.5">
          {data.map((d) => {
            const pct = d.value === null ? 0 : Math.min(100, (d.value / maxVal) * 100);
            const pct2 = d.secondaryValue == null ? null : Math.min(100, (d.secondaryValue / maxVal) * 100);
            return (
              <div key={d.key} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-800 truncate">{d.label}</span>
                  <span className="font-bold text-slate-900 shrink-0 ltr-code">
                    {d.suppressed
                      ? "—"
                      : d.value === null
                        ? "N/A"
                        : `${d.value}${unit}${d.secondaryValue != null ? ` / ${d.secondaryValue}${unit}` : ""}`}
                    {d.badge ? ` · ${d.badge}` : ""}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden relative">
                  {!d.suppressed && (
                    <div
                      className="h-full rounded-full ui-transition"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: d.color || "#047857",
                      }}
                    />
                  )}
                  {pct2 !== null && !d.suppressed && (
                    <div
                      className="h-1 rounded-full bg-red-600/80 absolute bottom-0 start-0"
                      style={{ width: `${pct2}%` }}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </ChartCardShell>
  );
}

export function DonutChart({
  title,
  subtitle,
  segments,
  tableLabel,
  chartLabel,
}: {
  title: string;
  subtitle?: string;
  segments: Array<{ key: string; label: string; value: number; color: string }>;
  tableLabel?: string;
  chartLabel?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  const total = segments.reduce((s, x) => s + x.value, 0);
  const radius = 38;
  const circ = 2 * Math.PI * radius;
  let accum = 0;

  return (
    <ChartCardShell
      title={title}
      subtitle={subtitle}
      tableLabel={tableLabel}
      chartLabel={chartLabel}
      showTable={asTable}
      onToggle={() => setAsTable((x) => !x)}
    >
      {asTable ? (
        <table className="w-full text-xs text-start">
          <tbody className="divide-y divide-slate-100">
            {segments.map((seg) => (
              <tr key={seg.key}>
                <td className="py-1.5 font-medium text-slate-800">{seg.label}</td>
                <td className="py-1.5 ltr-code font-semibold">{seg.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="flex flex-wrap items-center gap-5">
          <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
            <svg width="112" height="112" viewBox="0 0 112 112" className="-rotate-90" aria-hidden="true">
              <circle cx="56" cy="56" r={radius} fill="none" stroke="#F1F5F9" strokeWidth="14" />
              {total > 0 &&
                segments.map((seg) => {
                  const len = (seg.value / total) * circ;
                  const dashOffset = -accum;
                  accum += len;
                  return (
                    <circle
                      key={seg.key}
                      cx="56"
                      cy="56"
                      r={radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="14"
                      strokeDasharray={`${len} ${circ - len}`}
                      strokeDashoffset={dashOffset}
                    />
                  );
                })}
            </svg>
            <div className="absolute text-center">
              <span className="text-base font-bold text-slate-900 ltr-code">{total}</span>
            </div>
          </div>
          <ul className="space-y-1.5 text-xs flex-1 min-w-[140px]">
            {segments.map((seg) => (
              <li key={seg.key} className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: seg.color }} />
                  {seg.label}
                </span>
                <span className="font-bold text-slate-900 ltr-code">{seg.value}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </ChartCardShell>
  );
}

export function TrendLineChart({
  title,
  subtitle,
  points,
  unit = "",
  color = "#047857",
  tableLabel,
  chartLabel,
  emptyLabel = "Aucune tendance enregistrée.",
}: {
  title: string;
  subtitle?: string;
  points: Array<{ label: string; value: number }>;
  unit?: string;
  color?: string;
  tableLabel?: string;
  chartLabel?: string;
  emptyLabel?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  const w = 340;
  const h = 110;
  const min = points.length ? Math.min(0, ...points.map((p) => p.value)) : 0;
  const max = points.length ? Math.max(1, ...points.map((p) => p.value)) : 1;
  const span = max - min || 1;

  const poly = points
    .map((p, idx) => {
      const x = points.length === 1 ? w / 2 : 16 + (idx / (points.length - 1)) * (w - 32);
      const y = h - 18 - ((p.value - min) / span) * (h - 32);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <ChartCardShell
      title={title}
      subtitle={subtitle}
      tableLabel={tableLabel}
      chartLabel={chartLabel}
      showTable={asTable}
      onToggle={() => setAsTable((x) => !x)}
    >
      {points.length === 0 ? (
        <p className="text-xs text-slate-500 py-6 text-center">{emptyLabel}</p>
      ) : asTable ? (
        <table className="w-full text-xs text-start">
          <tbody className="divide-y divide-slate-100">
            {points.map((p) => (
              <tr key={p.label}>
                <td className="py-1.5 font-medium text-slate-800 ltr-code">{p.label}</td>
                <td className="py-1.5 font-bold ltr-code">
                  {p.value.toLocaleString()} {unit}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="space-y-2">
          <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-28" role="img" aria-label={title}>
            <line x1="12" y1={h - 18} x2={w - 12} y2={h - 18} stroke="#E2E8F0" strokeWidth="1" />
            <polyline fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" points={poly} />
            {points.map((p, idx) => {
              const x = points.length === 1 ? w / 2 : 16 + (idx / (points.length - 1)) * (w - 32);
              const y = h - 18 - ((p.value - min) / span) * (h - 32);
              return (
                <g key={p.label}>
                  <circle cx={x} cy={y} r="4" fill={color} />
                  <title>{`${p.label}: ${p.value} ${unit}`}</title>
                </g>
              );
            })}
          </svg>
          <div className="flex justify-between text-[10px] text-slate-500 ltr-code">
            <span>{points[0]?.label}</span>
            <span>{points[points.length - 1]?.label}</span>
          </div>
        </div>
      )}
    </ChartCardShell>
  );
}

export function TimelineTrack({
  items,
}: {
  items: Array<{
    id: string;
    title: string;
    meta: string;
    status: string;
    done?: boolean;
    urgent?: boolean;
    href?: string;
  }>;
}) {
  return (
    <ol className="space-y-2.5">
      {items.map((item) => (
        <li
          key={item.id}
          className={`flex items-start gap-3 rounded-xl border p-3 ui-transition card-lift ${
            item.urgent ? "border-red-200 bg-red-50/40" : "border-slate-200 bg-white"
          }`}
        >
          <span
            className={`mt-0.5 w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
              item.done
                ? "bg-emerald-100 text-emerald-800"
                : item.urgent
                  ? "bg-red-100 text-red-700"
                  : "bg-slate-100 text-slate-600"
            }`}
          >
            {item.done ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-900 truncate">{item.title}</p>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                {item.status}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">{item.meta}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
