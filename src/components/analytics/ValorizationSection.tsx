"use client";

import React, { useState } from "react";
import { Coins } from "lucide-react";
import { useI18n } from "../I18nProvider";
import { AlertBanner, SurfaceCard } from "../ui/Primitives";
import type { CampusAnalyticsDashboard } from "@/lib/services/reports";

export function ValorizationSection({ dashboard }: { dashboard: CampusAnalyticsDashboard }) {
  const { t, locale, pickName } = useI18n();
  const [groupBy, setGroupBy] = useState<"building" | "roomType">("building");
  const { valorization } = dashboard;

  const maxBldDzd = Math.max(
    1,
    ...valorization.byBuilding.map((b) => b.estimatedRevenueDzd ?? 0)
  );
  const maxTypeDzd = Math.max(
    1,
    ...valorization.byRoomType.map((rt) => rt.estimatedRevenueDzd ?? 0)
  );

  return (
    <SurfaceCard className="p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-bold text-base text-[#111827] flex items-center gap-2">
            <Coins className="w-4 h-4 text-[#047857]" />
            <span>{t("rep.valSectionTitle")}</span>
          </h2>
          <p className="text-xs font-semibold text-[#047857] mt-0.5">
            {valorization.label[locale]}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {valorization.projectionLabel && (
            <span className="px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
              {valorization.projectionLabel[locale]}
            </span>
          )}
          <div className="inline-flex items-center rounded-lg border border-[#CBD2DC] bg-[#F9FAFB] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setGroupBy("building")}
              className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                groupBy === "building" ? "bg-[#111827] text-white" : "text-[#4B5563]"
              }`}
            >
              {t("common.building")}
            </button>
            <button
              type="button"
              onClick={() => setGroupBy("roomType")}
              className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                groupBy === "roomType" ? "bg-[#111827] text-white" : "text-[#4B5563]"
              }`}
            >
              {t("rooms.type")}
            </button>
          </div>
        </div>
      </div>

      {valorization.hasMissingTariff && (
        <AlertBanner tone="warning">
          {t("rep.rateMissing")}: {valorization.hoursWithMissingTariff}h (
          {t("rep.valEligibleHours")})
        </AlertBanner>
      )}

      <div className="space-y-6">
        {/* Horizontal bars: eligible hours & estimated DZD */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline gap-4 pb-2 border-b border-[#E2E5EA]">
            <div>
              <div className="text-[11px] font-semibold text-[#4B5563]">
                {valorization.label[locale]}
              </div>
              <div className="text-2xl font-bold text-[#047857] ltr-code">
                {valorization.estimatedRevenueDzd !== null
                  ? `${valorization.estimatedRevenueDzd.toLocaleString()} DZD`
                  : t("rep.rateMissing")}
              </div>
            </div>
            <div className="text-xs text-[#4B5563] ltr-code">
              {valorization.totalEligibleHours}h ({valorization.totalEligibleRooms}{" "}
              {t("nav.rooms").toLowerCase()})
            </div>
          </div>

          {groupBy === "building" ? (
            <div className="space-y-2.5">
              {valorization.byBuilding.map((b) => {
                const w =
                  b.estimatedRevenueDzd !== null
                    ? Math.round((b.estimatedRevenueDzd / maxBldDzd) * 100)
                    : 0;
                return (
                  <div key={b.buildingId} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#111827]">
                        <span className="ltr-code text-[#047857] me-1">{b.code}</span>
                        {pickName(b)}
                      </span>
                      <span className="ltr-code font-bold text-[#111827]">
                        {b.eligibleHours}h ·{" "}
                        {b.estimatedRevenueDzd !== null
                          ? `${b.estimatedRevenueDzd.toLocaleString()} DZD`
                          : b.missingTariffHours > 0
                            ? t("rep.rateMissing")
                            : "0 DZD"}
                      </span>
                    </div>
                    <div className="h-3 rounded bg-[#ECFDF5] overflow-hidden">
                      <div className="h-full rounded bg-[#047857]" style={{ width: `${w}%` }} />
                    </div>
                    {b.missingTariffHours > 0 && (
                      <div className="text-[11px] text-amber-700 font-semibold ltr-code">
                        +{b.missingTariffHours}h ({t("rep.rateMissing")})
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2.5">
              {valorization.byRoomType.map((rt) => {
                const w =
                  rt.estimatedRevenueDzd !== null
                    ? Math.round((rt.estimatedRevenueDzd / maxTypeDzd) * 100)
                    : 0;
                return (
                  <div key={rt.roomType} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#111827]">
                        {t(`roomType.${rt.roomType}`)}
                      </span>
                      <span className="ltr-code font-bold text-[#111827]">
                        {rt.eligibleHours}h ·{" "}
                        {rt.rateMissing && rt.estimatedRevenueDzd === null
                          ? t("rep.rateMissing")
                          : `${(rt.estimatedRevenueDzd ?? 0).toLocaleString()} DZD`}
                      </span>
                    </div>
                    <div className="h-3 rounded bg-[#ECFDF5] overflow-hidden">
                      <div
                        className={`h-full rounded ${rt.rateMissing ? "bg-amber-500" : "bg-[#047857]"}`}
                        style={{ width: `${w}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Assumptions & exclusions table */}
        <div className="space-y-2">
          <h3 className="text-sm font-bold text-[#111827]">{t("rep.valAssumptionsTitle")}</h3>
          <div className="overflow-x-auto border border-[#E2E5EA] rounded-xl">
            <table className="w-full text-xs">
              <thead className="bg-[#F9FAFB] border-b border-[#E2E5EA] text-[#4B5563]">
                <tr>
                  <th className="px-3 py-2 text-start">{t("rooms.type")}</th>
                  <th className="px-3 py-2 text-end">{t("rep.valRateDzd")}</th>
                  <th className="px-3 py-2 text-end">{t("rep.valEligibleHours")}</th>
                  <th className="px-3 py-2 text-end">{t("rep.valExclMaint")}</th>
                  <th className="px-3 py-2 text-end">{t("rep.valExclBooked")}</th>
                  <th className="px-3 py-2 text-end">{t("rep.valRevenueLabel")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E5EA]">
                {valorization.byRoomType.map((rt) => (
                  <tr key={rt.roomType}>
                    <td className="px-3 py-2 font-semibold whitespace-nowrap">{t(`roomType.${rt.roomType}`)}</td>
                    <td className="px-3 py-2 text-end ltr-code whitespace-nowrap">
                      {rt.hourlyRateDzd !== null ? (
                        `${rt.hourlyRateDzd.toLocaleString()} DZD`
                      ) : (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                          {t("rep.rateMissing")}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-end ltr-code whitespace-nowrap">{rt.eligibleHours}h</td>
                    <td className="px-3 py-2 text-end ltr-code whitespace-nowrap">{rt.excludedMaintenanceHours}h</td>
                    <td className="px-3 py-2 text-end ltr-code whitespace-nowrap">{rt.excludedBookedHours}h</td>
                    <td className="px-3 py-2 text-end font-bold ltr-code whitespace-nowrap">
                      {rt.estimatedRevenueDzd !== null
                        ? `${rt.estimatedRevenueDzd.toLocaleString()} DZD`
                        : t("rep.rateMissing")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </SurfaceCard>
  );
}
