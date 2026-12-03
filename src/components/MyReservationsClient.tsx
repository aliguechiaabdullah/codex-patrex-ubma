"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Plus, QrCode, Repeat } from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";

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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t("res.myTitle")}</h1>
        <div className="flex items-center gap-2">
          {!isStudent && (
            <Link
              href="/reservations/recurrence"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800"
            >
              <Repeat className="w-4 h-4 text-blue-600" />
              <span>{t("res.recurringLink")}</span>
            </Link>
          )}
          <Link
            href="/reservations/new"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
          >
            <Plus className="w-4 h-4" />
            <span>{t("dash.bookRoom")}</span>
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="h-48 bg-white rounded-xl border border-slate-200 animate-pulse" />
      ) : rows.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          {t("common.noResults")}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-start">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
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
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono text-xs ltr-code font-semibold text-blue-700">
                    <Link href={`/reservations/${r.id}`} className="hover:underline">
                      {r.referenceCode}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <span className="ltr-code font-semibold">{r.room.code}</span>{" "}
                    <span className="text-slate-500 text-xs">{pickName(r.room)}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{r.purpose}</div>
                    {r.affectedByMaintenanceId && (
                      <div className="inline-flex items-center gap-1 text-[11px] text-orange-700 font-medium mt-0.5">
                        <AlertTriangle className="w-3 h-3" />
                        <span>{t("res.affectedByMaintenance")}</span>
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs">{t(`usage.${r.usageType}`)}</td>
                  <td className="px-4 py-3 text-xs ltr-code whitespace-nowrap">
                    {new Date(r.startTime).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })} →{" "}
                    {new Date(r.endTime).toLocaleTimeString(locale, { timeStyle: "short" })}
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
                    <Link
                      href={`/reservations/${r.id}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 text-xs font-medium hover:bg-slate-100"
                    >
                      {r.status === "CONFIRMED" && <QrCode className="w-3.5 h-3.5 text-blue-600" />}
                      <span>{t("common.details")}</span>
                    </Link>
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
