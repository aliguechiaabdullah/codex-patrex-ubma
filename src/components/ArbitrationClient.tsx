"use client";

import React, { useEffect, useState } from "react";
import { ArrowRightLeft, Ban, Scale } from "lucide-react";
import { useI18n } from "./I18nProvider";
import {
  Button,
  compactInputCls,
  EmptyState,
  LoadingSkeleton,
  PageHeader,
  SurfaceCard,
} from "./ui/Primitives";

interface ArbItem {
  id: string;
  referenceCode: string;
  purpose: string;
  usageType: string;
  arbitrationScope: string | null;
  startTime: string;
  endTime: string;
  room: { code: string; name: string; nameEn: string; nameAr: string };
  requester: { fullName: string; role: string };
  targetReservation: {
    id: string;
    referenceCode: string;
    purpose: string;
    usageType: string;
    requester: { fullName: string; role: string; unit?: { name: string } | null };
  } | null;
}

export function ArbitrationClient() {
  const { t, pickName, locale } = useI18n();
  const [items, setItems] = useState<ArbItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [reasons, setReasons] = useState<Record<string, string>>({});

  async function load() {
    setLoading(true);
    const res = await fetch("/api/reservations?scope=arbitration");
    const data = await res.json();
    setItems(data.reservations || []);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function resolve(id: string, decision: "DISPLACE" | "REJECT") {
    const res = await fetch(`/api/reservations/${id}/arbitration`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, reason: reasons[id] || "" }),
    });
    if (res.ok) load();
  }

  return (
    <div className="space-y-5">
      <PageHeader
        leading={
          <div className="w-10 h-10 rounded-lg bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <Scale className="w-5 h-5" />
          </div>
        }
        title={t("res.arbitrationTitle")}
      />

      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : items.length === 0 ? (
        <EmptyState message={t("res.arbitrationEmpty")} />
      ) : (
        <div className="space-y-4">
          {items.map((item) => (
            <SurfaceCard key={item.id} className="p-5 space-y-4 border-[#FECACA]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-[#111827]">
                  <span className="ltr-code text-[#B91C1C]">{item.room.code}</span> —{" "}
                  {pickName(item.room)} ·{" "}
                  <span className="ltr-code">
                    {new Date(item.startTime).toLocaleString(locale, {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}{" "}
                    → {new Date(item.endTime).toLocaleTimeString(locale, { timeStyle: "short" })}
                  </span>
                </div>
                <span className="px-2.5 py-0.5 rounded bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA] text-xs font-semibold">
                  {t("arbStatus.PENDING")}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200/90">
                  <div className="font-bold text-amber-900 mb-1">{t("res.challengingBooking")}</div>
                  <div className="font-semibold text-slate-900">
                    <span className="ltr-code">{item.referenceCode}</span> ·{" "}
                    {t(`usage.${item.usageType}`)}
                  </div>
                  <div className="text-slate-700 mt-0.5">{item.purpose}</div>
                  <div className="text-slate-500 mt-0.5">{item.requester.fullName}</div>
                </div>

                {item.targetReservation && (
                  <div className="p-3.5 rounded-xl surface-inset">
                    <div className="font-bold text-slate-800 mb-1">{t("res.existingBooking")}</div>
                    <div className="font-semibold text-slate-900">
                      <span className="ltr-code">{item.targetReservation.referenceCode}</span> ·{" "}
                      {t(`usage.${item.targetReservation.usageType}`)}
                    </div>
                    <div className="text-slate-700 mt-0.5">{item.targetReservation.purpose}</div>
                    <div className="text-slate-500 mt-0.5">
                      {item.targetReservation.requester.fullName}
                      {item.targetReservation.requester.unit?.name
                        ? ` (${item.targetReservation.requester.unit.name})`
                        : ""}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <input
                  type="text"
                  value={reasons[item.id] || ""}
                  onChange={(e) => setReasons({ ...reasons, [item.id]: e.target.value })}
                  placeholder={t("res.decisionReason")}
                  className={`${compactInputCls} flex-1 min-w-[200px]`}
                />
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => resolve(item.id, "DISPLACE")}
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>{t("res.approveDisplacement")}</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => resolve(item.id, "REJECT")}
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>{t("res.rejectArbitration")}</span>
                </Button>
              </div>
            </SurfaceCard>
          ))}
        </div>
      )}
    </div>
  );
}
