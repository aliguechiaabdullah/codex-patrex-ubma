"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Camera, Plus, Wrench } from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";

interface TicketItem {
  id: string;
  ticketNumber: string;
  description: string;
  urgency: string;
  status: string;
  progressPercent: number;
  photoPath: string | null;
  quoteAmount: number | null;
  r7Decision: string | null;
  canManage: boolean;
  canViewCosts: boolean;
  createdAt: string;
  room: { id: string; code: string; name: string; nameEn: string; nameAr: string; building: { name: string } };
  reporter: { fullName: string };
  _count: { affectedReservations: number };
}

export function MaintenanceListClient() {
  const { t, pickName, locale } = useI18n();
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/maintenance")
      .then((r) => r.json())
      .then((d) => setTickets(d.tickets || []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Wrench className="w-6 h-6 text-orange-600" />
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t("maint.title")}</h1>
        </div>
        <Link
          href="/maintenance/report"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold"
        >
          <Plus className="w-4 h-4" />
          <span>{t("maint.reportTitle")}</span>
        </Link>
      </div>

      {loading ? (
        <div className="h-40 bg-white rounded-xl border animate-pulse" />
      ) : tickets.length === 0 ? (
        <div className="bg-white rounded-xl border p-10 text-center text-sm text-slate-500">
          {t("common.noResults")}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {tickets.map((tk) => (
            <Link
              key={tk.id}
              href={`/maintenance/${tk.id}`}
              className="bg-white rounded-xl border border-slate-200 p-4 hover:border-blue-300 transition-colors flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded ltr-code">
                    {tk.ticketNumber}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge kind="urgency" value={tk.urgency} />
                    <StatusBadge kind="maintenance" value={tk.status} />
                  </div>
                </div>
                <div className="text-sm font-semibold text-slate-900 line-clamp-2">
                  {tk.description}
                </div>
                <div className="text-xs text-slate-600">
                  <span className="ltr-code font-semibold">{tk.room.code}</span> — {pickName(tk.room)} ({tk.room.building.name})
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>{tk.reporter.fullName}</span>
                  <span>{new Date(tk.createdAt).toLocaleDateString(locale)}</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-blue-600 rounded-full"
                    style={{ width: `${tk.progressPercent}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>{t("maint.progress")}: {tk.progressPercent}%</span>
                  <div className="flex items-center gap-2">
                    {tk.photoPath && (
                      <span className="inline-flex items-center gap-1 text-slate-600">
                        <Camera className="w-3 h-3" /> Photo
                      </span>
                    )}
                    {tk._count.affectedReservations > 0 && (
                      <span className="inline-flex items-center gap-1 text-orange-700 font-medium">
                        <AlertTriangle className="w-3 h-3" /> {tk._count.affectedReservations}
                      </span>
                    )}
                    {tk.canViewCosts && tk.quoteAmount !== null && (
                      <span className="font-semibold text-slate-800 ltr-code">{tk.quoteAmount} DZD</span>
                    )}
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
