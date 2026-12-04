"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Camera, Plus, Wrench } from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";
import {
  ButtonLink,
  EmptyState,
  LoadingSkeleton,
  PageHeader,
} from "./ui/Primitives";

interface TicketItem {
  id: string;
  ticketNumber: string;
  description: string;
  interventionType?: string;
  category?: string;
  urgency: string;
  status: string;
  progressPercent: number;
  photoPath: string | null;
  quoteAmount: number | null;
  r7Decision: string | null;
  canManage: boolean;
  canViewCosts: boolean;
  createdAt: string;
  room: {
    id: string;
    code: string;
    name: string;
    nameEn: string;
    nameAr: string;
    building: { name: string };
  };
  reporter: { fullName: string };
  _count: { affectedReservations: number };
}

export function MaintenanceListClient({ userRole }: { userRole?: string }) {
  void userRole;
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
      <PageHeader
        leading={
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
            <Wrench className="w-5 h-5" />
          </div>
        }
        title={t("maint.title")}
        actions={
          <ButtonLink href="/maintenance/report" variant="primary">
            <Plus className="w-4 h-4" />
            <span>{t("maint.reportTitle")}</span>
          </ButtonLink>
        }
      />

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : tickets.length === 0 ? (
        <EmptyState
          message={t("common.noResults")}
          action={
            <ButtonLink href="/maintenance/report" variant="primary" size="sm">
              <Plus className="w-4 h-4" />
              <span>{t("maint.reportTitle")}</span>
            </ButtonLink>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {tickets.map((tk) => (
            <Link
              key={tk.id}
              href={`/maintenance/${tk.id}`}
              className="surface-card rounded-2xl p-4 sm:p-5 hover:border-[#B91C1C]/60 ui-transition flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA]/70 px-2 py-0.5 rounded-md ltr-code">
                    {tk.ticketNumber}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {tk.interventionType && (
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold">
                        {t(`maintType.${tk.interventionType}`)}
                      </span>
                    )}
                    {tk.category && tk.category !== "OTHER" && (
                      <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 text-[11px] font-semibold">
                        {t(`maintCat.${tk.category}`)}
                      </span>
                    )}
                    <StatusBadge kind="urgency" value={tk.urgency} />
                    <StatusBadge kind="maintenance" value={tk.status} />
                  </div>
                </div>
                <div className="text-sm font-bold text-slate-900 line-clamp-2">
                  {tk.description}
                </div>
                <div className="text-xs text-slate-600">
                  <span className="ltr-code font-semibold text-slate-800">{tk.room.code}</span> —{" "}
                  {pickName(tk.room)} ({tk.room.building.name})
                </div>
              </div>

              <div className="space-y-2 pt-2.5 border-t border-slate-100">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>{tk.reporter.fullName}</span>
                  <span className="ltr-code">{new Date(tk.createdAt).toLocaleDateString(locale)}</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-[#B91C1C] rounded-full ui-transition"
                    style={{ width: `${tk.progressPercent}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {t("maint.progress")}:{" "}
                    <strong className="text-slate-700 ltr-code">{tk.progressPercent}%</strong>
                  </span>
                  <div className="flex items-center gap-2.5">
                    {tk.photoPath && (
                      <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                        <Camera className="w-3 h-3" /> Photo
                      </span>
                    )}
                    {tk._count.affectedReservations > 0 && (
                      <span className="inline-flex items-center gap-1 text-orange-700 font-semibold">
                        <AlertTriangle className="w-3 h-3" /> {tk._count.affectedReservations}
                      </span>
                    )}
                    {tk.canViewCosts && tk.quoteAmount !== null && (
                      <span className="font-bold text-slate-900 ltr-code">
                        {tk.quoteAmount.toLocaleString()} DZD
                      </span>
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
