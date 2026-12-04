"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { UbmaBrand } from "./UbmaBrand";
import { LanguageSwitcher } from "./AppShell";
import { useI18n } from "./I18nProvider";
import { SurfaceCard } from "./ui/Primitives";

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
    <div className="min-h-screen bg-[#F5F6F8] flex flex-col items-center justify-center p-4">
      <div className="max-w-md w-full space-y-4">
        <div className="surface-card rounded-xl px-4 py-3 flex items-center justify-between border-t-4 border-t-[#B91C1C]">
          <UbmaBrand size={32} compact />
          <LanguageSwitcher compact />
        </div>

        {loading || !data ? (
          <SurfaceCard className="p-8 text-center text-sm text-[#4B5563]">
            {t("common.loading")}
          </SurfaceCard>
        ) : (
          <SurfaceCard
            className={`p-6 sm:p-8 space-y-4 text-center border-2 ${
              data.valid
                ? "border-[#047857]"
                : data.state === "NOT_YET_ACTIVE"
                  ? "border-[#D97706]"
                  : "border-[#B91C1C]"
            }`}
          >
            {data.valid ? (
              <CheckCircle2 className="w-12 h-12 text-[#047857] mx-auto" />
            ) : data.state === "NOT_YET_ACTIVE" ? (
              <Clock className="w-12 h-12 text-[#D97706] mx-auto" />
            ) : (
              <XCircle className="w-12 h-12 text-[#B91C1C] mx-auto" />
            )}

            <h1 className="text-lg font-bold text-[#111827]">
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
              <div className="text-start surface-inset rounded-lg p-4 text-xs space-y-1.5">
                <div className="font-bold text-[#111827] ltr-code">
                  {data.reservation.referenceCode}
                </div>
                {data.reservation.purpose && (
                  <div className="font-semibold text-[#111827]">{data.reservation.purpose}</div>
                )}
                <div className="text-[#374151]">
                  <span className="ltr-code font-bold">{data.reservation.roomCode}</span> —{" "}
                  {data.reservation.roomName}
                </div>
                {data.reservation.requesterName && (
                  <div className="text-[#4B5563]">{data.reservation.requesterName}</div>
                )}
                <div className="ltr-code text-[#4B5563]">
                  {new Date(data.reservation.startTime).toLocaleString(locale, {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}{" "}
                  →{" "}
                  {new Date(data.reservation.endTime).toLocaleTimeString(locale, {
                    timeStyle: "short",
                  })}
                </div>
              </div>
            )}
          </SurfaceCard>
        )}
      </div>
    </div>
  );
}
