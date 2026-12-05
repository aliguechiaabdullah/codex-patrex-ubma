"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Bell, CalendarCheck2, CheckCheck, ShieldAlert, Wrench } from "lucide-react";
import { useI18n } from "./I18nProvider";
import {
  Button,
  ButtonLink,
  EmptyState,
  LoadingSkeleton,
  PageHeader,
  SurfaceCard,
} from "./ui/Primitives";

interface NotifItem {
  id: string;
  type: string;
  titleFr: string;
  titleEn: string;
  titleAr: string;
  bodyFr: string;
  bodyEn: string;
  bodyAr: string;
  linkUrl: string | null;
  isRead: boolean;
  emailSent: boolean;
  createdAt: string;
}

function getNotifStyle(type: string) {
  if (type.includes("ESCALATION") || type.includes("RECURRENT") || type.includes("REJECTED")) {
    return {
      icon: AlertTriangle,
      badge: "Urgent",
      badgeClass: "bg-red-50 text-red-800 border-red-200",
    };
  }
  if (type.includes("ARBITRATION") || type.includes("CHALLENGED") || type.includes("REMINDER")) {
    return {
      icon: ShieldAlert,
      badge: "Action requise",
      badgeClass: "bg-amber-50 text-amber-900 border-amber-200",
    };
  }
  if (type.includes("MAINTENANCE")) {
    return {
      icon: Wrench,
      badge: "Maintenance",
      badgeClass: "bg-sky-50 text-sky-900 border-sky-200",
    };
  }
  return {
    icon: CalendarCheck2,
    badge: "Réservation",
    badgeClass: "bg-emerald-50 text-emerald-900 border-emerald-200",
  };
}

export function NotificationsClient() {
  const { t, locale } = useI18n();
  const [items, setItems] = useState<NotifItem[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    const res = await fetch("/api/notifications");
    if (res.ok) {
      const data = await res.json();
      setItems(data.notifications || []);
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function markAllRead() {
    await fetch("/api/notifications/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    load();
  }

  async function markOneRead(id: string) {
    await fetch("/api/notifications/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    setItems((prev) => prev.map((x) => (x.id === id ? { ...x, isRead: true } : x)));
  }

  const unreadItems = useMemo(() => items.filter((n) => !n.isRead), [items]);
  const readItems = useMemo(() => items.filter((n) => n.isRead), [items]);

  const renderGroup = (title: string, group: NotifItem[]) => {
    if (group.length === 0) return null;
    return (
      <div className="space-y-2.5">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 px-1">
          {title} ({group.length})
        </h2>
        <div className="space-y-2">
          {group.map((n) => {
            const titleTxt = locale === "ar" ? n.titleAr : locale === "en" ? n.titleEn : n.titleFr;
            const bodyTxt = locale === "ar" ? n.bodyAr : locale === "en" ? n.bodyEn : n.bodyFr;
            const style = getNotifStyle(n.type);
            const Icon = style.icon;
            return (
              <SurfaceCard
                key={n.id}
                className={`p-4 flex items-start justify-between gap-3 card-lift ${
                  n.isRead ? "bg-white" : "border-red-200 bg-red-50/35"
                }`}
              >
                <button
                  type="button"
                  onClick={() => !n.isRead && markOneRead(n.id)}
                  className="flex items-start gap-3 text-start flex-1 min-w-0"
                >
                  <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4 text-[#B91C1C]" />
                  </div>
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {!n.isRead && <span className="w-2 h-2 rounded-full bg-[#B91C1C] shrink-0" />}
                      <span className="text-sm font-bold text-slate-900">{titleTxt}</span>
                      <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${style.badgeClass}`}>
                        {style.badge}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{bodyTxt}</p>
                    <p className="text-[11px] text-slate-400 ltr-code">
                      {new Date(n.createdAt).toLocaleString()}
                    </p>
                  </div>
                </button>
                {n.linkUrl && (
                  <ButtonLink href={n.linkUrl} variant="secondary" size="sm" className="shrink-0">
                    {t("common.view")}
                  </ButtonLink>
                )}
              </SurfaceCard>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5 ui-enter">
      <PageHeader
        leading={
          <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5" />
          </div>
        }
        title={t("nav.notifications")}
        actions={
          <Button type="button" variant="secondary" size="sm" onClick={markAllRead}>
            <CheckCheck className="w-4 h-4" />
            <span>Mark all read</span>
          </Button>
        }
      />

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : items.length === 0 ? (
        <EmptyState message={t("common.noResults")} />
      ) : (
        <div className="space-y-6">
          {renderGroup("Non lues", unreadItems)}
          {renderGroup("Historique", readItems)}
        </div>
      )}
    </div>
  );
}
