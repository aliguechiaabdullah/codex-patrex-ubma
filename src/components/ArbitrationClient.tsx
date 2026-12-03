"use client";

import React, { useEffect, useState } from "react";
import { ArrowRightLeft, Ban, Scale } from "lucide-react";
import { useI18n } from "./I18nProvider";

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
      <div className="flex items-center gap-2">
        <Scale className="w-6 h-6 text-purple-700" />
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t("res.arbitrationTitle")}</h1>
      </div>

      {loading ? (
        <div className="h-40 bg-white rounded-xl border animate-pulse" />
      ) : items.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          {t("res.arbitrationEmpty")}
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((item) => (
            <div key={item.id} className="bg-white rounded-xl border border-purple-200 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-slate-900">
                  <span className="ltr-code text-blue-700">{item.room.code}</span> — {pickName(item.room)} ·{" "}
                  <span className="ltr-code">
                    {new Date(item.startTime).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })} →{" "}
                    {new Date(item.endTime).toLocaleTimeString(locale, { timeStyle: "short" })}
                  </span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-purple-50 text-purple-800 border border-purple-200 text-xs font-semibold">
                  Scope: {item.arbitrationScope || "FACULTY"}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                  <div className="font-bold text-amber-900 mb-1">{t("res.challengingBooking")}</div>
                  <div className="font-semibold text-slate-900">
                    <span className="ltr-code">{item.referenceCode}</span> · {t(`usage.${item.usageType}`)}
                  </div>
                  <div className="text-slate-700 mt-0.5">{item.purpose}</div>
                  <div className="text-slate-500 mt-0.5">{item.requester.fullName}</div>
                </div>

                {item.targetReservation && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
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
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs flex-1 min-w-[200px]"
                />
                <button
                  type="button"
                  onClick={() => resolve(item.id, "DISPLACE")}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>{t("res.approveDisplacement")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => resolve(item.id, "REJECT")}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>{t("res.rejectArbitration")}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
