"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Check, X } from "lucide-react";
import { useI18n } from "./I18nProvider";

interface ApprovalItem {
  id: string;
  referenceCode: string;
  purpose: string;
  usageType: string;
  headcount: number;
  startTime: string;
  endTime: string;
  room: { code: string; name: string; nameEn: string; nameAr: string; maxCapacity: number };
  requester: { fullName: string; role: string };
}

export function ApprovalsClient() {
  const { t, pickName, locale } = useI18n();
  const [items, setItems] = useState<ApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState("");

  async function load() {
    setLoading(true);
    const res = await fetch("/api/reservations?scope=approvals");
    const data = await res.json();
    setItems(data.reservations || []);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleDecision(id: string, decision: "CONFIRM" | "REFUSE") {
    setErrorMsg("");
    const res = await fetch(`/api/reservations/${id}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, reason: reasons[id] || "" }),
    });
    const out = await res.json();
    if (!res.ok) {
      setErrorMsg(out.messageKey ? t(out.messageKey) : out.error);
      return;
    }
    load();
  }

  return (
    <div className="space-y-5">
      <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t("res.approvalsTitle")}</h1>

      {errorMsg && (
        <div role="alert" className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="h-40 bg-white rounded-xl border animate-pulse" />
      ) : items.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          {t("res.approvalsEmpty")}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.id} className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/reservations/${item.id}`} className="text-xs font-bold text-blue-700 ltr-code hover:underline">
                    {item.referenceCode}
                  </Link>
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-xs font-medium">{t(`usage.${item.usageType}`)}</span>
                </div>
                <div className="font-semibold text-slate-900">{item.purpose}</div>
                <div className="text-xs text-slate-600">
                  <span className="ltr-code font-semibold">{item.room.code}</span> ({pickName(item.room)}) ·{" "}
                  {item.requester.fullName} ({t(`role.${item.requester.role}`)}) · {item.headcount}/{item.room.maxCapacity} ·{" "}
                  <span className="ltr-code">
                    {new Date(item.startTime).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })} →{" "}
                    {new Date(item.endTime).toLocaleTimeString(locale, { timeStyle: "short" })}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={reasons[item.id] || ""}
                  onChange={(e) => setReasons({ ...reasons, [item.id]: e.target.value })}
                  placeholder={t("res.decisionReason")}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs w-44"
                />
                <button
                  type="button"
                  onClick={() => handleDecision(item.id, "CONFIRM")}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{t("res.confirmBooking")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDecision(item.id, "REFUSE")}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{t("res.refuseBooking")}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
