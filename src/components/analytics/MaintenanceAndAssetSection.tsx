"use client";

import React, { useState } from "react";
import { AlertTriangle, ShieldAlert, Wrench } from "lucide-react";
import { useI18n } from "../I18nProvider";
import { SurfaceCard } from "../ui/Primitives";
import type { CampusAnalyticsDashboard } from "@/lib/services/reports";

export function MaintenanceAndAssetSection({
  dashboard,
}: {
  dashboard: CampusAnalyticsDashboard;
}) {
  const { t, locale, pickName } = useI18n();
  const [maintTable, setMaintTable] = useState(false);
  const [costTable, setCostTable] = useState(false);

  const { maintenance, assetCondition, isAggregateOnly } = dashboard;
  const maxStatusTotal = Math.max(1, ...maintenance.byStatusAndType.map((s) => s.total));
  const maxCostDzd = Math.max(
    1,
    ...maintenance.monthlyFinalizedCosts.flatMap((m) => [m.correctiveDzd, m.preventiveDzd])
  );
  const maxCondCount = Math.max(1, ...assetCondition.conditionDistribution.map((c) => c.count));

  return (
    <div className="space-y-6">
      {/* MAINTENANCE SECTION (M4, M9) */}
      <SurfaceCard className="p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-bold text-base text-[#111827] flex items-center gap-2">
              <Wrench className="w-4 h-4 text-[#B91C1C]" />
              <span>{t("rep.maintSectionTitle")}</span>
            </h2>
            <p className="text-xs text-[#4B5563] mt-0.5">{maintenance.basisNote[locale]}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-md bg-[#F9FAFB] border border-[#E2E5EA] font-semibold text-[#111827] ltr-code">
              {t("rep.contractsSummary")}: {maintenance.preventiveContractsSummary.activeContractsCount}
            </span>
            {maintenance.preventiveContractsSummary.dueSoonCount > 0 && (
              <span className="px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 font-semibold text-amber-800 ltr-code">
                {t("cont.dueReminder")}: {maintenance.preventiveContractsSummary.dueSoonCount}
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Stacked bar chart: tickets by status × intervention type */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#111827]">{t("rep.maintStackedTitle")}</h3>
              <button
                type="button"
                onClick={() => setMaintTable((v) => !v)}
                className="px-2 py-1 rounded-md border border-[#CBD2DC] bg-white hover:bg-[#F9FAFB] text-[11px] font-semibold text-[#111827] cursor-pointer"
              >
                {maintTable ? t("rep.viewChart") : t("rep.viewTableFallback")}
              </button>
            </div>

            {!maintTable ? (
              <div className="space-y-2.5">
                {maintenance.byStatusAndType.map((row) => {
                  const totalW = (row.total / maxStatusTotal) * 100;
                  const corrShare = row.total > 0 ? (row.corrective / row.total) * 100 : 0;
                  const prevShare = row.total > 0 ? (row.preventive / row.total) * 100 : 0;
                  return (
                    <div key={row.status} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#374151]">
                          {t(`maintStatus.${row.status}`)}
                        </span>
                        <span className="ltr-code text-[#4B5563]">
                          {row.corrective} {t("maintType.CORRECTIVE")} · {row.preventive}{" "}
                          {t("maintType.PREVENTIVE")} ({row.total})
                        </span>
                      </div>
                      <div className="h-3.5 w-full rounded bg-[#F1F3F5] overflow-hidden flex">
                        <div style={{ width: `${totalW}%` }} className="h-full flex">
                          {row.corrective > 0 && (
                            <div
                              style={{ width: `${corrShare}%` }}
                              className="h-full bg-[#B91C1C]"
                              title={`${t("maintType.CORRECTIVE")}: ${row.corrective}`}
                            />
                          )}
                          {row.preventive > 0 && (
                            <div
                              style={{ width: `${prevShare}%` }}
                              className="h-full bg-[#047857]"
                              title={`${t("maintType.PREVENTIVE")}: ${row.preventive}`}
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div className="flex items-center gap-4 pt-1 text-[11px] text-[#4B5563]">
                  <span className="inline-flex items-center gap-1.5">
                    <i className="w-3 h-3 rounded-xs bg-[#B91C1C] inline-block" />
                    {t("maintType.CORRECTIVE")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <i className="w-3 h-3 rounded-xs bg-[#047857] inline-block" />
                    {t("maintType.PREVENTIVE")}
                  </span>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto border border-[#E2E5EA] rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-[#F9FAFB] border-b border-[#E2E5EA] text-[#4B5563]">
                    <tr>
                      <th className="px-3 py-2 text-start">{t("common.status")}</th>
                      <th className="px-3 py-2 text-end">{t("maintType.CORRECTIVE")}</th>
                      <th className="px-3 py-2 text-end">{t("maintType.PREVENTIVE")}</th>
                      <th className="px-3 py-2 text-end">{t("common.all")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E5EA]">
                    {maintenance.byStatusAndType.map((row) => (
                      <tr key={row.status}>
                        <td className="px-3 py-2 font-semibold">{t(`maintStatus.${row.status}`)}</td>
                        <td className="px-3 py-2 text-end ltr-code">{row.corrective}</td>
                        <td className="px-3 py-2 text-end ltr-code">{row.preventive}</td>
                        <td className="px-3 py-2 text-end font-bold ltr-code">{row.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {maintenance.byCategory.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {maintenance.byCategory.map((c) => (
                  <span
                    key={c.category}
                    className="px-2 py-0.5 rounded-md bg-[#F9FAFB] border border-[#E2E5EA] text-[11px] text-[#374151] font-medium"
                  >
                    {t(`maintCat.${c.category}`)}: <strong className="ltr-code">{c.count}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Grouped monthly bars: actual preventive vs. corrective costs (DZD) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#111827]">{t("rep.maintCostMonthlyTitle")}</h3>
              <button
                type="button"
                onClick={() => setCostTable((v) => !v)}
                className="px-2 py-1 rounded-md border border-[#CBD2DC] bg-white hover:bg-[#F9FAFB] text-[11px] font-semibold text-[#111827] cursor-pointer"
              >
                {costTable ? t("rep.viewChart") : t("rep.viewTableFallback")}
              </button>
            </div>
            <p className="text-[11px] text-[#4B5563]">{maintenance.costComparisonDisclaimer[locale]}</p>

            {!costTable ? (
              <div className="overflow-x-auto pb-1">
                <div className="flex items-end gap-4 min-w-[300px] h-40 pt-4 px-2 border-b border-[#E2E5EA]">
                  {maintenance.monthlyFinalizedCosts.map((m) => {
                    const corrH = Math.round((m.correctiveDzd / maxCostDzd) * 100);
                    const prevH = Math.round((m.preventiveDzd / maxCostDzd) * 100);
                    const missingAny = m.correctiveMissingCount + m.preventiveMissingCount;
                    return (
                      <div key={m.month} className="flex-1 flex flex-col items-center gap-1 min-w-[72px]">
                        <div className="flex items-end gap-2 h-24 w-full justify-center">
                          <div className="flex flex-col items-center justify-end gap-1 h-full">
                            <span className="text-[10px] font-semibold text-[#374151] ltr-code">
                              {m.correctiveDzd > 0 ? `${Math.round(m.correctiveDzd / 1000)}k` : "0"}
                            </span>
                            <div
                              className="w-6 rounded-t bg-[#B91C1C]"
                              style={{ height: `${m.correctiveDzd > 0 ? Math.max(12, corrH) : 4}%` }}
                              title={`${t("maintType.CORRECTIVE")}: ${m.correctiveDzd.toLocaleString()} DZD`}
                            />
                          </div>
                          <div className="flex flex-col items-center justify-end gap-1 h-full">
                            <span className="text-[10px] font-semibold text-[#374151] ltr-code">
                              {m.preventiveDzd > 0 ? `${Math.round(m.preventiveDzd / 1000)}k` : "0"}
                            </span>
                            <div
                              className="w-6 rounded-t bg-[#047857]"
                              style={{ height: `${m.preventiveDzd > 0 ? Math.max(12, prevH) : 4}%` }}
                              title={`${t("maintType.PREVENTIVE")}: ${m.preventiveDzd.toLocaleString()} DZD`}
                            />
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold text-[#4B5563] ltr-code">
                          {m.month}
                        </span>
                        {missingAny > 0 && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                            +{missingAny} {t("rep.missingCostLabel")}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto border border-[#E2E5EA] rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-[#F9FAFB] border-b border-[#E2E5EA] text-[#4B5563]">
                    <tr>
                      <th className="px-3 py-2 text-start">{t("rep.month")}</th>
                      <th className="px-3 py-2 text-end">{t("maintType.CORRECTIVE")} (DZD)</th>
                      <th className="px-3 py-2 text-end">{t("maintType.PREVENTIVE")} (DZD)</th>
                      <th className="px-3 py-2 text-end">{t("rep.missingCostCount")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E5EA]">
                    {maintenance.monthlyFinalizedCosts.map((m) => (
                      <tr key={m.month}>
                        <td className="px-3 py-2 font-semibold ltr-code">{m.month}</td>
                        <td className="px-3 py-2 text-end ltr-code">
                          {m.correctiveDzd.toLocaleString()} DZD
                        </td>
                        <td className="px-3 py-2 text-end ltr-code">
                          {m.preventiveDzd.toLocaleString()} DZD
                        </td>
                        <td className="px-3 py-2 text-end ltr-code">
                          {m.correctiveMissingCount + m.preventiveMissingCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Room-level cost history ONLY for authorized roles (ATS_STAFF) */}
            {maintenance.canViewRoomCostHistory && maintenance.roomCostHistory.length > 0 && (
              <div className="pt-2 space-y-2">
                <h4 className="text-xs font-bold text-[#111827]">{t("rep.maintRoomCostTitle")}</h4>
                <div className="overflow-x-auto border border-[#E2E5EA] rounded-xl">
                  <table className="w-full text-xs">
                    <thead className="bg-[#F9FAFB] border-b border-[#E2E5EA] text-[#4B5563]">
                      <tr>
                        <th className="px-3 py-2 text-start">{t("rooms.code")}</th>
                        <th className="px-3 py-2 text-end">{t("maintType.CORRECTIVE")}</th>
                        <th className="px-3 py-2 text-end">{t("maintType.PREVENTIVE")}</th>
                        <th className="px-3 py-2 text-end">{t("rep.missingCostLabel")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E5EA]">
                      {maintenance.roomCostHistory.map((rc) => (
                        <tr key={rc.roomId}>
                          <td className="px-3 py-2 font-bold ltr-code text-[#B91C1C]">
                            {rc.code} — <span className="font-normal text-[#111827]">{pickName(rc)}</span>
                          </td>
                          <td className="px-3 py-2 text-end ltr-code">
                            {rc.correctiveDzd.toLocaleString()} DZD
                          </td>
                          <td className="px-3 py-2 text-end ltr-code">
                            {rc.preventiveDzd.toLocaleString()} DZD
                          </td>
                          <td className="px-3 py-2 text-end ltr-code">
                            {rc.missingCostCount > 0 ? rc.missingCostCount : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </SurfaceCard>

      {/* ASSET CONDITION, VETUSTE & MAJOR FINDINGS (M8) */}
      <SurfaceCard className="p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-bold text-base text-[#111827] flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#B91C1C]" />
              <span>{t("rep.assetSectionTitle")}</span>
            </h2>
            <p className="text-xs text-[#4B5563] mt-0.5">{t("rep.budgetExposureNote")}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Condition distribution + building summary */}
          <div className="space-y-3">
            <div className="space-y-2">
              {assetCondition.conditionDistribution.map((c) => {
                const pct = Math.round((c.count / maxCondCount) * 100);
                const color =
                  c.condition === "CRITICAL" || c.condition === "POOR"
                    ? "bg-[#B91C1C]"
                    : c.condition === "FAIR"
                      ? "bg-[#D97706]"
                      : c.condition === "MISSING"
                        ? "bg-[#9CA3AF]"
                        : "bg-[#047857]";
                return (
                  <div
                    key={c.condition}
                    className="grid grid-cols-[130px_1fr_42px] gap-2 items-center text-xs"
                  >
                    <span className="font-semibold text-[#374151]">
                      {c.condition === "MISSING" ? t("rep.missingData") : c.condition}
                    </span>
                    <div className="h-3 rounded bg-[#F1F3F5] overflow-hidden">
                      <div className={`h-full rounded ${color}`} style={{ width: `${pct}%` }} />
                    </div>
                    <span className="text-end font-bold ltr-code">{c.count}</span>
                  </div>
                );
              })}
            </div>

            <div className="overflow-x-auto border border-[#E2E5EA] rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-[#F9FAFB] border-b border-[#E2E5EA] text-[#4B5563]">
                  <tr>
                    <th className="px-3 py-2 text-start">{t("common.building")}</th>
                    <th className="px-3 py-2 text-end">{t("rep.vetusteScore")}</th>
                    <th className="px-3 py-2 text-end">{t("rep.budgetExposure")}</th>
                    <th className="px-3 py-2 text-end">{t("rep.missingData")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E5EA]">
                  {assetCondition.byBuilding.map((b) => (
                    <tr key={b.buildingId}>
                      <td className="px-3 py-2 font-semibold">
                        <span className="ltr-code text-[#047857] me-1">{b.code}</span>
                        {pickName(b)}
                      </td>
                      <td className="px-3 py-2 text-end font-bold ltr-code">
                        {b.avgVetusteScore !== null ? `${b.avgVetusteScore}/100` : t("rep.missingData")}
                      </td>
                      <td className="px-3 py-2 text-end ltr-code">
                        {(b.totalBudgetExposureDzd / 1000000).toFixed(1)}M DZD
                        {b.missingBudgetCount > 0 ? ` (+${b.missingBudgetCount})` : ""}
                      </td>
                      <td className="px-3 py-2 text-end ltr-code">{b.missingDataCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Major safety & accessibility findings (always surfaced, never hidden behind score) */}
          <div className="space-y-4">
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-[#111827] flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-[#B91C1C]" />
                <span>{t("rep.majorFindingsTitle")}</span>
              </h3>
              {assetCondition.majorSafetyAccessibilityFindings.length === 0 ? (
                <p className="text-xs text-[#4B5563] py-3">{t("common.noResults")}</p>
              ) : (
                <ul className="space-y-2">
                  {assetCondition.majorSafetyAccessibilityFindings.map((f) => (
                    <li
                      key={f.id}
                      className="p-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2]/60 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[#111827]">{f.title}</span>
                        <span className="px-2 py-0.5 rounded bg-[#B91C1C] text-white text-[10px] font-bold">
                          {t(`findCat.${f.category}`)} · {t(`urgency.${f.priority}`)}
                        </span>
                      </div>
                      <p className="text-[#374151]">{f.description}</p>
                      <div className="flex items-center justify-between text-[11px] text-[#4B5563] ltr-code">
                        <span>
                          {f.buildingCode}
                          {f.roomCode ? ` / ${f.roomCode}` : ""}
                        </span>
                        <span>{f.estimatedBudget.toLocaleString()} DZD</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {!isAggregateOnly && assetCondition.workPriorityRooms.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-bold text-[#111827]">{t("rep.workPriorityTitle")}</h3>
                <div className="overflow-x-auto max-h-56 border border-[#E2E5EA] rounded-xl">
                  <table className="w-full text-xs">
                    <thead className="bg-[#F9FAFB] border-b border-[#E2E5EA] text-[#4B5563] sticky top-0">
                      <tr>
                        <th className="px-3 py-2 text-start">{t("rooms.code")}</th>
                        <th className="px-3 py-2 text-end">{t("rep.vetusteScore")}</th>
                        <th className="px-3 py-2 text-end">{t("rep.budgetExposure")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E5EA]">
                      {assetCondition.workPriorityRooms.map((rm) => (
                        <tr key={rm.roomId}>
                          <td className="px-3 py-2">
                            <span className="font-bold ltr-code text-[#B91C1C]">{rm.code}</span>{" "}
                            <span className="text-[#4B5563]">{pickName(rm)}</span>
                            {rm.missingAssetFields.length > 0 && (
                              <span className="ms-1.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px]">
                                {t("rep.missingData")}: {rm.missingAssetFields.join(", ")}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-end font-bold ltr-code">
                            {rm.vetusteScore !== null
                              ? `${rm.vetusteScore}/100 (${rm.ageScore}+${rm.conditionScore})`
                              : t("rep.missingData")}
                          </td>
                          <td className="px-3 py-2 text-end ltr-code">
                            {rm.estimatedValue !== null
                              ? `${(rm.estimatedValue / 1000000).toFixed(1)}M DZD`
                              : t("rep.missingData")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </SurfaceCard>
    </div>
  );
}
