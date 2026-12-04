"use client";

import React, { useEffect, useState } from "react";
import { Bell, CheckCheck } from "lucide-react";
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

  return (
    <div className="max-w-3xl mx-auto space-y-5">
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
        <SurfaceCard className="divide-y divide-slate-100 overflow-hidden">
          {items.map((n) => {
            const title = locale === "ar" ? n.titleAr : locale === "en" ? n.titleEn : n.titleFr;
            const body = locale === "ar" ? n.bodyAr : locale === "en" ? n.bodyEn : n.bodyFr;
            return (
              <div
                key={n.id}
                onClick={() => !n.isRead && markOneRead(n.id)}
                className={`p-4 sm:p-5 flex items-start justify-between gap-3 ui-transition ${
                  n.isRead ? "bg-white" : "bg-[#FEF2F2]/60"
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {!n.isRead && <span className="w-2 h-2 rounded-full bg-[#B91C1C] shrink-0" />}
                    <span className="text-sm font-semibold text-slate-900">{title}</span>
                    {n.emailSent && (
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[10px] font-semibold text-slate-600">
                        Email ✓
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{body}</p>
                  <div className="text-[11px] text-slate-400 ltr-code">
                    {new Date(n.createdAt).toLocaleString(locale)}
                  </div>
                </div>
                {n.linkUrl && (
                  <ButtonLink href={n.linkUrl} variant="secondary" size="sm" className="shrink-0">
                    {t("common.details")}
                  </ButtonLink>
                )}
              </div>
            );
          })}
        </SurfaceCard>
      )}
    </div>
  );
}
