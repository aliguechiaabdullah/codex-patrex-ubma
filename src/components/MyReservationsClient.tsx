"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Plus, QrCode, Repeat } from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";
import {
  ButtonLink,
  EmptyState,
  LoadingSkeleton,
  PageHeader,
  SurfaceCard,
} from "./ui/Primitives";

interface ReservationRow {
  id: string;
  referenceCode: string;
  purpose: string;
  usageType: string;
  status: string;
  arbitrationRequired: boolean;
  arbitrationStatus: string;
  affectedByMaintenanceId: string | null;
  startTime: string;
  endTime: string;
  headcount: number;
  room: { id: string; code: string; name: string; nameEn: string; nameAr: string };
}

export function MyReservationsClient({ isStudent }: { isStudent: boolean }) {
  const { t, pickName, locale } = useI18n();
  const [rows, setRows] = useState<ReservationRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/reservations?scope=mine")
      .then((r) => r.json())
      .then((d) => setRows(d.reservations || []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("res.myTitle")}
        actions={
          <>
            {!isStudent && (
              <ButtonLink href="/reservations/recurrence" variant="secondary">
                <Repeat className="w-4 h-4 text-[#B91C1C]" />
                <span>{t("res.recurringLink")}</span>
              </ButtonLink>
            )}
            <ButtonLink href="/reservations/new" variant="primary">
              <Plus className="w-4 h-4" />
              <span>{t("dash.bookRoom")}</span>
            </ButtonLink>
          </>
        }
      />

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : rows.length === 0 ? (
        <EmptyState
          message={t("common.noResults")}
          action={
            <ButtonLink href="/reservations/new" variant="primary" size="sm">
              <Plus className="w-4 h-4" />
              <span>{t("dash.bookRoom")}</span>
            </ButtonLink>
          }
        />
      ) : (
        <>
          {/* Mobile stacked cards (<= 768px) */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {rows.map((r) => (
              <SurfaceCard key={r.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <Link
                    href={`/reservations/${r.id}`}
                    className="font-mono text-xs ltr-code font-bold text-[#991B1B] hover:underline"
                  >
                    {r.referenceCode}
                  </Link>
                  <StatusBadge kind="reservation" value={r.status} />
                </div>
                <div className="font-semibold text-sm text-slate-900">{r.purpose}</div>
                <div className="text-xs text-slate-600">
                  <span className="ltr-code font-semibold text-slate-800">{r.room.code}</span> —{" "}
                  {pickName(r.room)} · {t(`usage.${r.usageType}`)}
                </div>
                <div className="text-xs text-slate-500 ltr-code">
                  {new Date(r.startTime).toLocaleString(locale, {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}{" "}
                  → {new Date(r.endTime).toLocaleTimeString(locale, { timeStyle: "short" })}
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap gap-1">
                    {r.arbitrationRequired && r.arbitrationStatus !== "NONE" && (
                      <StatusBadge kind="arbitration" value={r.arbitrationStatus} />
                    )}
                    {r.affectedByMaintenanceId && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-orange-700 font-semibold">
                        <AlertTriangle className="w-3 h-3" />
                        <span>{t("res.affectedByMaintenance")}</span>
                      </span>
                    )}
                  </div>
                  <ButtonLink href={`/reservations/${r.id}`} variant="secondary" size="sm">
                    {r.status === "CONFIRMED" && <QrCode className="w-3.5 h-3.5 text-[#B91C1C]" />}
                    <span>{t("common.details")}</span>
                  </ButtonLink>
                </div>
              </SurfaceCard>
            ))}
          </div>

          {/* Desktop solid table */}
          <SurfaceCard className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm text-start">
              <thead className="bg-slate-50/90 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start font-semibold">Ref</th>
                  <th className="px-4 py-3 text-start font-semibold">{t("res.room")}</th>
                  <th className="px-4 py-3 text-start font-semibold">{t("res.purpose")}</th>
                  <th className="px-4 py-3 text-start font-semibold">{t("res.usageType")}</th>
                  <th className="px-4 py-3 text-start font-semibold">{t("common.date")}</th>
                  <th className="px-4 py-3 text-start font-semibold">{t("common.status")}</th>
                  <th className="px-4 py-3 text-end font-semibold">{t("common.actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/80 ui-transition">
                    <td className="px-4 py-3 font-mono text-xs ltr-code font-bold text-[#991B1B]">
                      <Link href={`/reservations/${r.id}`} className="hover:underline">
                        {r.referenceCode}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <span className="ltr-code font-semibold text-slate-900">{r.room.code}</span>{" "}
                      <span className="text-slate-500 text-xs">{pickName(r.room)}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{r.purpose}</div>
                      {r.affectedByMaintenanceId && (
                        <div className="inline-flex items-center gap-1 text-[11px] text-orange-700 font-semibold mt-0.5">
                          <AlertTriangle className="w-3 h-3" />
                          <span>{t("res.affectedByMaintenance")}</span>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{t(`usage.${r.usageType}`)}</td>
                    <td className="px-4 py-3 text-xs ltr-code whitespace-nowrap text-slate-700">
                      {new Date(r.startTime).toLocaleString(locale, {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}{" "}
                      → {new Date(r.endTime).toLocaleTimeString(locale, { timeStyle: "short" })}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <StatusBadge kind="reservation" value={r.status} />
                        {r.arbitrationRequired && r.arbitrationStatus !== "NONE" && (
                          <StatusBadge kind="arbitration" value={r.arbitrationStatus} />
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-end">
                      <ButtonLink href={`/reservations/${r.id}`} variant="secondary" size="sm">
                        {r.status === "CONFIRMED" && <QrCode className="w-3.5 h-3.5 text-[#B91C1C]" />}
                        <span>{t("common.details")}</span>
                      </ButtonLink>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SurfaceCard>
        </>
      )}
    </div>
  );
}
