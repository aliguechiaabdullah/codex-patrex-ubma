"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Check, ShieldCheck, X } from "lucide-react";
import { useI18n } from "./I18nProvider";
import {
  AlertBanner,
  Button,
  compactInputCls,
  EmptyState,
  LoadingSkeleton,
  PageHeader,
  SurfaceCard,
} from "./ui/Primitives";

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
      <PageHeader
        leading={
          <div className="w-10 h-10 rounded-lg bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
        }
        title={t("res.approvalsTitle")}
      />

      {errorMsg && (
        <AlertBanner tone="error" role="alert">
          {errorMsg}
        </AlertBanner>
      )}

      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : items.length === 0 ? (
        <EmptyState message={t("res.approvalsEmpty")} />
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <SurfaceCard
              key={item.id}
              className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/reservations/${item.id}`}
                    className="text-xs font-bold text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] px-2 py-0.5 rounded ltr-code hover:underline"
                  >
                    {item.referenceCode}
                  </Link>
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-xs font-semibold">
                    {t(`usage.${item.usageType}`)}
                  </span>
                </div>
                <div className="font-bold text-slate-900">{item.purpose}</div>
                <div className="text-xs text-slate-600">
                  <span className="ltr-code font-semibold text-slate-800">{item.room.code}</span> (
                  {pickName(item.room)}) · {item.requester.fullName} (
                  {t(`role.${item.requester.role}`)}) ·{" "}
                  <span className="ltr-code">
                    {item.headcount}/{item.room.maxCapacity}
                  </span>{" "}
                  ·{" "}
                  <span className="ltr-code">
                    {new Date(item.startTime).toLocaleString(locale, {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}{" "}
                    → {new Date(item.endTime).toLocaleTimeString(locale, { timeStyle: "short" })}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={reasons[item.id] || ""}
                  onChange={(e) => setReasons({ ...reasons, [item.id]: e.target.value })}
                  placeholder={t("res.decisionReason")}
                  className={`${compactInputCls} w-full sm:w-48`}
                />
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => handleDecision(item.id, "CONFIRM")}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{t("res.confirmBooking")}</span>
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={() => handleDecision(item.id, "REFUSE")}
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{t("res.refuseBooking")}</span>
                </Button>
              </div>
            </SurfaceCard>
          ))}
        </div>
      )}
    </div>
  );
}
