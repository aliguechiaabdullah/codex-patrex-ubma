"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck } from "lucide-react";
import { useI18n } from "./I18nProvider";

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
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bell className="w-6 h-6 text-blue-600" />
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t("nav.notifications")}</h1>
        </div>
        <button
          type="button"
          onClick={markAllRead}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold cursor-pointer"
        >
          <CheckCheck className="w-4 h-4" />
          <span>Mark all read</span>
        </button>
      </div>

      {loading ? (
        <div className="h-40 bg-white rounded-xl border animate-pulse" />
      ) : items.length === 0 ? (
        <div className="bg-white rounded-xl border p-10 text-center text-sm text-slate-500">
          {t("common.noResults")}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
          {items.map((n) => {
            const title = locale === "ar" ? n.titleAr : locale === "en" ? n.titleEn : n.titleFr;
            const body = locale === "ar" ? n.bodyAr : locale === "en" ? n.bodyEn : n.bodyFr;
            return (
              <div
                key={n.id}
                onClick={() => !n.isRead && markOneRead(n.id)}
                className={`p-4 flex items-start justify-between gap-3 ${n.isRead ? "bg-white" : "bg-blue-50/40"}`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    {!n.isRead && <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />}
                    <span className="text-sm font-semibold text-slate-900">{title}</span>
                    {n.emailSent && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] text-slate-600">
                        Email ✓
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600">{body}</p>
                  <div className="text-[11px] text-slate-400 ltr-code">
                    {new Date(n.createdAt).toLocaleString(locale)}
                  </div>
                </div>
                {n.linkUrl && (
                  <Link
                    href={n.linkUrl}
                    className="px-2.5 py-1 rounded border border-slate-200 text-xs font-medium hover:bg-slate-50 shrink-0"
                  >
                    {t("common.details")}
                  </Link>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
