"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Bell,
  CalendarDays,
  CheckCircle2,
  DoorOpen,
  Plus,
  Scale,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { useI18n } from "./I18nProvider";
import { StatusBadge } from "./StatusBadge";
import type { SessionUser } from "@/lib/permissions";

interface DashboardData {
  kpis: {
    totalActiveRooms: number;
    confirmedToday: number;
    pendingApprovals: number;
    openTickets: number;
    openArbitrations: number;
    dueContractCount: number;
  };
  notifications: Array<{
    id: string;
    titleFr: string;
    titleEn: string;
    titleAr: string;
    bodyFr: string;
    bodyEn: string;
    bodyAr: string;
    linkUrl: string | null;
    isRead: boolean;
    createdAt: string;
  }>;
  upcomingBookings: Array<{
    id: string;
    referenceCode: string;
    purpose: string;
    usageType: string;
    status: string;
    startTime: string;
    endTime: string;
    room: { id: string; code: string; name: string; nameEn: string; nameAr: string };
  }>;
}

export function DashboardClient({ user }: { user: SessionUser }) {
  const { t, locale, pickName } = useI18n();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/dashboard")
      .then((r) => r.json())
      .then((d) => setData(d))
      .finally(() => setLoading(false));
  }, []);

  const displayName = locale === "ar" && user.fullNameAr ? user.fullNameAr : user.fullName;

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <div className="h-20 bg-white rounded-xl border border-slate-200 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white rounded-xl border border-slate-200 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const isStaff = ["ATS_STAFF", "DEPT_HEAD", "FACULTY", "RECTORATE", "LAB_DIRECTOR"].includes(
    user.role
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-5 rounded-xl border border-slate-200">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            {t("dash.welcome")}, {displayName}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">{t("dash.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/reservations/new"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{t("dash.bookRoom")}</span>
          </Link>
          <Link
            href="/calendar"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium transition-colors"
          >
            <CalendarDays className="w-4 h-4" />
            <span>{t("dash.viewCalendar")}</span>
          </Link>
          <Link
            href="/maintenance/report"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-sm font-medium transition-colors"
          >
            <Wrench className="w-4 h-4" />
            <span>{t("dash.reportFault")}</span>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          icon={DoorOpen}
          label={t("dash.kpi.totalRooms")}
          value={data.kpis.totalActiveRooms}
          tone="blue"
          href="/rooms"
        />
        <KpiCard
          icon={CheckCircle2}
          label={t("dash.kpi.confirmedToday")}
          value={data.kpis.confirmedToday}
          tone="emerald"
          href="/calendar"
        />
        {isStaff ? (
          <KpiCard
            icon={ShieldCheck}
            label={t("dash.kpi.pendingApprovals")}
            value={data.kpis.pendingApprovals}
            tone="amber"
            href="/approvals"
          />
        ) : (
          <KpiCard
            icon={CalendarDays}
            label={t("nav.myReservations")}
            value={data.upcomingBookings.length}
            tone="amber"
            href="/reservations"
          />
        )}
        <KpiCard
          icon={Wrench}
          label={t("dash.kpi.openTickets")}
          value={data.kpis.openTickets}
          tone="orange"
          href="/maintenance"
        />
      </div>

      {isStaff && (data.kpis.openArbitrations > 0 || data.kpis.dueContractCount > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {data.kpis.openArbitrations > 0 && (
            <Link
              href="/arbitration"
              className="flex items-center justify-between p-4 rounded-xl bg-purple-50 border border-purple-200 hover:bg-purple-100/70 transition-colors"
            >
              <div className="flex items-center gap-3">
                <Scale className="w-5 h-5 text-purple-700" />
                <div>
                  <div className="text-sm font-semibold text-purple-900">
                    {t("dash.kpi.arbitrations")}
                  </div>
                  <div className="text-xs text-purple-700">{t("nav.arbitration")}</div>
                </div>
              </div>
              <span className="text-2xl font-bold text-purple-900">
                {data.kpis.openArbitrations}
              </span>
            </Link>
          )}
          {data.kpis.dueContractCount > 0 && (
            <Link
              href="/contracts"
              className="flex items-center justify-between p-4 rounded-xl bg-amber-50 border border-amber-200 hover:bg-amber-100/70 transition-colors"
            >
              <div className="flex items-center gap-3">
                <Wrench className="w-5 h-5 text-amber-700" />
                <div>
                  <div className="text-sm font-semibold text-amber-900">
                    {t("dash.kpi.dueContracts")}
                  </div>
                  <div className="text-xs text-amber-700">{t("nav.contracts")}</div>
                </div>
              </div>
              <span className="text-2xl font-bold text-amber-900">
                {data.kpis.dueContractCount}
              </span>
            </Link>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900">{t("dash.upcomingBookings")}</h2>
            <Link href="/reservations" className="text-xs font-semibold text-blue-600 hover:underline">
              {t("nav.myReservations")}
            </Link>
          </div>
          {data.upcomingBookings.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">{t("common.noResults")}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.upcomingBookings.map((b) => (
                <li key={b.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      href={`/reservations/${b.id}`}
                      className="text-sm font-semibold text-slate-900 hover:text-blue-600 truncate block"
                    >
                      {b.purpose}
                    </Link>
                    <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                      <span className="ltr-code font-medium text-slate-700">{b.room.code}</span>
                      <span>·</span>
                      <span>{pickName(b.room)}</span>
                      <span>·</span>
                      <span className="ltr-code">
                        {new Date(b.startTime).toLocaleString(locale, {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                  </div>
                  <StatusBadge kind="reservation" value={b.status} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-blue-600" />
              <span>{t("dash.recentNotifications")}</span>
            </h2>
            <Link href="/notifications" className="text-xs font-semibold text-blue-600 hover:underline">
              {t("nav.notifications")}
            </Link>
          </div>
          {data.notifications.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">{t("common.noResults")}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.notifications.map((n) => {
                const title = locale === "ar" ? n.titleAr : locale === "en" ? n.titleEn : n.titleFr;
                const body = locale === "ar" ? n.bodyAr : locale === "en" ? n.bodyEn : n.bodyFr;
                return (
                  <li key={n.id} className="py-3">
                    <Link href={n.linkUrl || "/notifications"} className="block group">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-sm font-semibold ${n.isRead ? "text-slate-700" : "text-slate-900"} group-hover:text-blue-600`}>
                          {title}
                        </span>
                        {!n.isRead && <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />}
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">{body}</p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  tone,
  href,
}: {
  icon: typeof DoorOpen;
  label: string;
  value: number;
  tone: "blue" | "emerald" | "amber" | "orange";
  href: string;
}) {
  const toneCls = {
    blue: "bg-blue-50 text-blue-700",
    emerald: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    orange: "bg-orange-50 text-orange-700",
  }[tone];

  return (
    <Link
      href={href}
      className="bg-white rounded-xl border border-slate-200 p-4 hover:border-blue-300 transition-colors flex items-center justify-between"
    >
      <div>
        <div className="text-xs font-medium text-slate-500">{label}</div>
        <div className="text-2xl font-bold text-slate-900 mt-1">{value}</div>
      </div>
      <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${toneCls}`}>
        <Icon className="w-5 h-5" aria-hidden="true" />
      </div>
    </Link>
  );
}
