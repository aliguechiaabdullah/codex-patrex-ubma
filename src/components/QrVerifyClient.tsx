"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { PatrexLogo } from "./PatrexLogo";
import { LanguageSwitcher } from "./AppShell";
import { useI18n } from "./I18nProvider";

interface VerifyResponse {
  valid: boolean;
  state: "VALID" | "INVALID" | "NOT_YET_ACTIVE" | "EXPIRED" | "CANCELLED";
  reservation?: {
    referenceCode: string;
    status: string;
    purpose?: string;
    usageType?: string;
    roomCode: string;
    roomName: string;
    buildingName?: string;
    requesterName?: string;
    startTime: string;
    endTime: string;
  };
}

export function QrVerifyClient({ token }: { token: string }) {
  const { t, locale } = useI18n();
  const [data, setData] = useState<VerifyResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/reservations/verify?token=${encodeURIComponent(token)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setData(d))
      .finally(() => setLoading(false));
  }, [token]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
      <div className="max-w-md w-full space-y-4">
        <div className="flex items-center justify-between">
          <PatrexLogo variant="lockup" size={28} />
          <LanguageSwitcher compact />
        </div>

        {loading || !data ? (
          <div className="bg-white rounded-xl border p-8 text-center text-sm">{t("common.loading")}</div>
        ) : (
          <div
            className={`bg-white rounded-xl border-2 p-6 space-y-4 text-center ${
              data.valid
                ? "border-emerald-500"
                : data.state === "NOT_YET_ACTIVE"
                  ? "border-amber-400"
                  : "border-rose-500"
            }`}
          >
            {data.valid ? (
              <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
            ) : data.state === "NOT_YET_ACTIVE" ? (
              <Clock className="w-12 h-12 text-amber-500 mx-auto" />
            ) : (
              <XCircle className="w-12 h-12 text-rose-600 mx-auto" />
            )}

            <h1 className="text-lg font-bold text-slate-900">
              {data.state === "VALID"
                ? t("qr.valid")
                : data.state === "NOT_YET_ACTIVE"
                  ? t("qr.notYetActive")
                  : data.state === "EXPIRED"
                    ? t("qr.expired")
                    : data.state === "CANCELLED"
                      ? t("qr.cancelled")
                      : t("qr.invalid")}
            </h1>

            {data.reservation && (
              <div className="text-start bg-slate-50 rounded-lg border border-slate-200 p-4 text-xs space-y-1.5">
                <div className="font-bold text-slate-900 ltr-code">{data.reservation.referenceCode}</div>
                {data.reservation.purpose && <div className="font-medium">{data.reservation.purpose}</div>}
                <div>
                  <span className="ltr-code font-semibold">{data.reservation.roomCode}</span> — {data.reservation.roomName}
                </div>
                {data.reservation.requesterName && <div>{data.reservation.requesterName}</div>}
                <div className="ltr-code text-slate-600">
                  {new Date(data.reservation.startTime).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })} →{" "}
                  {new Date(data.reservation.endTime).toLocaleTimeString(locale, { timeStyle: "short" })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
