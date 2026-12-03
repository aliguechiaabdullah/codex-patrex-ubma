"use client";

import React from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Hammer,
  ShieldAlert,
  Wrench,
  XCircle,
} from "lucide-react";
import { useI18n } from "./I18nProvider";

export function StatusBadge({
  kind,
  value,
}: {
  kind: "reservation" | "room" | "maintenance" | "urgency" | "arbitration" | "r7";
  value: string;
}) {
  const { t } = useI18n();

  if (kind === "reservation") {
    const map: Record<string, { cls: string; Icon: typeof CheckCircle2; labelKey: string }> = {
      CONFIRMED: {
        cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
        Icon: CheckCircle2,
        labelKey: "resStatus.CONFIRMED",
      },
      REQUESTED: {
        cls: "bg-amber-50 text-amber-800 border-amber-200",
        Icon: Clock,
        labelKey: "resStatus.REQUESTED",
      },
      REFUSED: {
        cls: "bg-rose-50 text-rose-800 border-rose-200",
        Icon: XCircle,
        labelKey: "resStatus.REFUSED",
      },
      CANCELLED: {
        cls: "bg-slate-100 text-slate-700 border-slate-200",
        Icon: Ban,
        labelKey: "resStatus.CANCELLED",
      },
    };
    const cfg = map[value] || map.REQUESTED;
    return (
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${cfg.cls}`}>
        <cfg.Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{t(cfg.labelKey)}</span>
      </span>
    );
  }

  if (kind === "room") {
    const map: Record<string, { cls: string; Icon: typeof CheckCircle2; labelKey: string }> = {
      AVAILABLE: {
        cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
        Icon: CheckCircle2,
        labelKey: "roomStatus.AVAILABLE",
      },
      MAINTENANCE: {
        cls: "bg-orange-50 text-orange-800 border-orange-200",
        Icon: Wrench,
        labelKey: "roomStatus.MAINTENANCE",
      },
      INACTIVE: {
        cls: "bg-slate-100 text-slate-600 border-slate-200",
        Icon: Ban,
        labelKey: "roomStatus.INACTIVE",
      },
    };
    const cfg = map[value] || map.AVAILABLE;
    return (
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${cfg.cls}`}>
        <cfg.Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{t(cfg.labelKey)}</span>
      </span>
    );
  }

  if (kind === "maintenance") {
    const map: Record<string, { cls: string; Icon: typeof Wrench; labelKey: string }> = {
      REPORTED: {
        cls: "bg-amber-50 text-amber-800 border-amber-200",
        Icon: AlertTriangle,
        labelKey: "maintStatus.REPORTED",
      },
      SCHEDULED: {
        cls: "bg-blue-50 text-blue-800 border-blue-200",
        Icon: Clock,
        labelKey: "maintStatus.SCHEDULED",
      },
      IN_PROGRESS: {
        cls: "bg-orange-50 text-orange-800 border-orange-200",
        Icon: Hammer,
        labelKey: "maintStatus.IN_PROGRESS",
      },
      ACCEPTED: {
        cls: "bg-teal-50 text-teal-800 border-teal-200",
        Icon: CheckCircle2,
        labelKey: "maintStatus.ACCEPTED",
      },
      CLOSED: {
        cls: "bg-slate-100 text-slate-700 border-slate-300",
        Icon: CheckCircle2,
        labelKey: "maintStatus.CLOSED",
      },
    };
    const cfg = map[value] || map.REPORTED;
    return (
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${cfg.cls}`}>
        <cfg.Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{t(cfg.labelKey)}</span>
      </span>
    );
  }

  if (kind === "urgency") {
    const map: Record<string, { cls: string; Icon: typeof AlertTriangle; labelKey: string }> = {
      LOW: { cls: "bg-slate-100 text-slate-700 border-slate-200", Icon: Clock, labelKey: "urgency.LOW" },
      MEDIUM: { cls: "bg-blue-50 text-blue-800 border-blue-200", Icon: AlertTriangle, labelKey: "urgency.MEDIUM" },
      HIGH: { cls: "bg-orange-50 text-orange-800 border-orange-200", Icon: AlertTriangle, labelKey: "urgency.HIGH" },
      CRITICAL: { cls: "bg-rose-50 text-rose-800 border-rose-200", Icon: ShieldAlert, labelKey: "urgency.CRITICAL" },
    };
    const cfg = map[value] || map.MEDIUM;
    return (
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${cfg.cls}`}>
        <cfg.Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{t(cfg.labelKey)}</span>
      </span>
    );
  }

  if (kind === "arbitration") {
    const map: Record<string, { cls: string; Icon: typeof ShieldAlert; labelKey: string }> = {
      PENDING: { cls: "bg-purple-50 text-purple-800 border-purple-200", Icon: ShieldAlert, labelKey: "arbStatus.PENDING" },
      RESOLVED_DISPLACED: { cls: "bg-emerald-50 text-emerald-800 border-emerald-200", Icon: CheckCircle2, labelKey: "arbStatus.RESOLVED_DISPLACED" },
      RESOLVED_REJECTED: { cls: "bg-rose-50 text-rose-800 border-rose-200", Icon: XCircle, labelKey: "arbStatus.RESOLVED_REJECTED" },
    };
    const cfg = map[value];
    if (!cfg) return null;
    return (
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${cfg.cls}`}>
        <cfg.Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{t(cfg.labelKey)}</span>
      </span>
    );
  }

  // r7
  const r7Map: Record<string, { cls: string; Icon: typeof CheckCircle2; labelKey: string }> = {
    PENDING: { cls: "bg-amber-50 text-amber-800 border-amber-200", Icon: Clock, labelKey: "r7.PENDING" },
    APPROVED: { cls: "bg-emerald-50 text-emerald-800 border-emerald-200", Icon: CheckCircle2, labelKey: "r7.APPROVED" },
    REJECTED: { cls: "bg-rose-50 text-rose-800 border-rose-200", Icon: XCircle, labelKey: "r7.REJECTED" },
  };
  const cfg = r7Map[value] || r7Map.PENDING;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${cfg.cls}`}>
      <cfg.Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{t(cfg.labelKey)}</span>
    </span>
  );
}
