"use client";

import React from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  FolderMinus,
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
  kind:
    | "reservation"
    | "room"
    | "maintenance"
    | "urgency"
    | "arbitration"
    | "r7"
    | "allocation"
    | "usage"
    | "semesterAlloc";
  value: string;
}) {
  const { t } = useI18n();

  if (kind === "usage") {
    const map: Record<string, { cls: string; Icon: typeof CheckCircle2; labelKey: string }> = {
      USED: { cls: "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]", Icon: CheckCircle2, labelKey: "usageDecl.USED" },
      NOT_USED: { cls: "bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]", Icon: XCircle, labelKey: "usageDecl.NOT_USED" },
      UNKNOWN: { cls: "bg-[#F1F3F5] text-[#4B5563] border-[#CBD2DC]", Icon: Clock, labelKey: "usageDecl.UNKNOWN" },
    };
    const cfg = map[value] || map.UNKNOWN;
    return (
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold border whitespace-nowrap ${cfg.cls}`}>
        <cfg.Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{t(cfg.labelKey)}</span>
      </span>
    );
  }

  if (kind === "semesterAlloc") {
    const pub = value === "PUBLISHED";
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold border whitespace-nowrap ${
          pub
            ? "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]"
            : "bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]"
        }`}
      >
        <span>{t(`semStatus.${value}`)}</span>
      </span>
    );
  }

  if (kind === "allocation") {
    const allocated = value === "ALLOCATED";
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold border whitespace-nowrap ${
          allocated
            ? "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]"
            : "bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]"
        }`}
      >
        {allocated ? (
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <FolderMinus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>{allocated ? t("alloc.allocated") : t("alloc.unallocated")}</span>
      </span>
    );
  }

  if (kind === "reservation") {
    const map: Record<string, { cls: string; Icon: typeof CheckCircle2; labelKey: string }> = {
      CONFIRMED: {
        cls: "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]",
        Icon: CheckCircle2,
        labelKey: "resStatus.CONFIRMED",
      },
      REQUESTED: {
        cls: "bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]",
        Icon: Clock,
        labelKey: "resStatus.REQUESTED",
      },
      REFUSED: {
        cls: "bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]",
        Icon: XCircle,
        labelKey: "resStatus.REFUSED",
      },
      CANCELLED: {
        cls: "bg-[#F1F3F5] text-[#374151] border-[#CBD2DC]",
        Icon: Ban,
        labelKey: "resStatus.CANCELLED",
      },
      DISPLACED: {
        cls: "bg-[#FFF7ED] text-[#9A3412] border-[#FED7AA]",
        Icon: AlertTriangle,
        labelKey: "resStatus.DISPLACED",
      },
    };
    const cfg = map[value] || map.REQUESTED;
    return (
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold border whitespace-nowrap ${cfg.cls}`}>
        <cfg.Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{t(cfg.labelKey)}</span>
      </span>
    );
  }

  if (kind === "room") {
    const map: Record<string, { cls: string; Icon: typeof CheckCircle2; labelKey: string }> = {
      AVAILABLE: {
        cls: "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]",
        Icon: CheckCircle2,
        labelKey: "roomStatus.AVAILABLE",
      },
      MAINTENANCE: {
        cls: "bg-[#FFF7ED] text-[#9A3412] border-[#FED7AA]",
        Icon: Wrench,
        labelKey: "roomStatus.MAINTENANCE",
      },
      INACTIVE: {
        cls: "bg-[#F1F3F5] text-[#4B5563] border-[#CBD2DC]",
        Icon: Ban,
        labelKey: "roomStatus.INACTIVE",
      },
    };
    const cfg = map[value] || map.AVAILABLE;
    return (
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold border whitespace-nowrap ${cfg.cls}`}>
        <cfg.Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{t(cfg.labelKey)}</span>
      </span>
    );
  }

  if (kind === "maintenance") {
    const map: Record<string, { cls: string; Icon: typeof Wrench; labelKey: string }> = {
      REPORTED: {
        cls: "bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]",
        Icon: AlertTriangle,
        labelKey: "maintStatus.REPORTED",
      },
      SCHEDULED: {
        cls: "bg-[#F8FAFC] text-[#1E293B] border-[#CBD5E1]",
        Icon: Clock,
        labelKey: "maintStatus.SCHEDULED",
      },
      IN_PROGRESS: {
        cls: "bg-[#FFF7ED] text-[#9A3412] border-[#FED7AA]",
        Icon: Hammer,
        labelKey: "maintStatus.IN_PROGRESS",
      },
      ACCEPTED: {
        cls: "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]",
        Icon: CheckCircle2,
        labelKey: "maintStatus.ACCEPTED",
      },
      CLOSED: {
        cls: "bg-[#F1F3F5] text-[#374151] border-[#CBD2DC]",
        Icon: CheckCircle2,
        labelKey: "maintStatus.CLOSED",
      },
    };
    const cfg = map[value] || map.REPORTED;
    return (
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold border whitespace-nowrap ${cfg.cls}`}>
        <cfg.Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{t(cfg.labelKey)}</span>
      </span>
    );
  }

  if (kind === "urgency") {
    const map: Record<string, { cls: string; Icon: typeof AlertTriangle; labelKey: string }> = {
      LOW: { cls: "bg-[#F1F3F5] text-[#374151] border-[#CBD2DC]", Icon: Clock, labelKey: "urgency.LOW" },
      MEDIUM: { cls: "bg-[#F8FAFC] text-[#1E293B] border-[#CBD5E1]", Icon: AlertTriangle, labelKey: "urgency.MEDIUM" },
      HIGH: { cls: "bg-[#FFF7ED] text-[#9A3412] border-[#FED7AA]", Icon: AlertTriangle, labelKey: "urgency.HIGH" },
      CRITICAL: { cls: "bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]", Icon: ShieldAlert, labelKey: "urgency.CRITICAL" },
    };
    const cfg = map[value] || map.MEDIUM;
    return (
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold border whitespace-nowrap ${cfg.cls}`}>
        <cfg.Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{t(cfg.labelKey)}</span>
      </span>
    );
  }

  if (kind === "arbitration") {
    const map: Record<string, { cls: string; labelKey: string }> = {
      PENDING: { cls: "bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]", labelKey: "arbStatus.PENDING" },
      RESOLVED_DISPLACED: { cls: "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]", labelKey: "arbStatus.RESOLVED_DISPLACED" },
      RESOLVED_REJECTED: { cls: "bg-[#F1F3F5] text-[#374151] border-[#CBD2DC]", labelKey: "arbStatus.RESOLVED_REJECTED" },
      NONE: { cls: "bg-[#F8FAFC] text-[#4B5563] border-[#E2E5EA]", labelKey: "arbStatus.NONE" },
    };
    const cfg = map[value] || map.NONE;
    return (
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold border whitespace-nowrap ${cfg.cls}`}>
        <span>{t(cfg.labelKey)}</span>
      </span>
    );
  }

  const r7Map: Record<string, string> = {
    PENDING: "bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]",
    APPROVED: "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]",
    REJECTED: "bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]",
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold border whitespace-nowrap ${r7Map[value] || r7Map.PENDING}`}>
      {t(`r7.${value}`)}
    </span>
  );
}
