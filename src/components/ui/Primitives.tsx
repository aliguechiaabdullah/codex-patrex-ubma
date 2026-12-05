"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Inbox, X } from "lucide-react";

export const inputCls =
  "w-full min-h-[42px] px-3.5 py-2 rounded-lg border border-[#CBD2DC] bg-white text-[#111827] text-sm placeholder:text-[#6B7280] ui-transition hover:border-[#9CA3AF] focus:border-[#B91C1C] focus:ring-2 focus:ring-[#B91C1C]/15 focus:outline-none disabled:bg-[#F1F3F5] disabled:text-[#6B7280] disabled:cursor-not-allowed";

export const compactInputCls =
  "w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-[#CBD2DC] bg-white text-[#111827] text-xs sm:text-sm placeholder:text-[#6B7280] ui-transition hover:border-[#9CA3AF] focus:border-[#B91C1C] focus:ring-2 focus:ring-[#B91C1C]/15 focus:outline-none disabled:bg-[#F1F3F5] disabled:text-[#6B7280]";

export const selectCls =
  "w-full min-h-[42px] px-3 py-2 rounded-lg border border-[#CBD2DC] bg-white text-[#111827] text-sm ui-transition hover:border-[#9CA3AF] focus:border-[#B91C1C] focus:ring-2 focus:ring-[#B91C1C]/15 focus:outline-none disabled:bg-[#F1F3F5] disabled:text-[#6B7280]";

export const labelCls = "block text-xs font-semibold text-[#374151] mb-1.5";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "warning" | "success";

const BTN_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--ubma-button)] text-white border border-[var(--ubma-button-hover)] hover:bg-[var(--ubma-button-hover)] active:bg-[var(--ubma-button-active)]",
  success:
    "bg-[#047857] text-white border border-[#065F46] hover:bg-[#065F46] active:bg-[#064E3B]",
  secondary:
    "bg-white text-[#111827] border border-[#CBD2DC] hover:bg-[#F9FAFB] hover:border-[#9CA3AF]",
  ghost:
    "bg-transparent text-[#374151] border border-transparent hover:bg-[#111827]/[0.05]",
  danger:
    "bg-[#991B1B] text-white border border-[#7F1D1D] hover:bg-[#7F1D1D]",
  warning:
    "bg-[#FFFBEB] text-[#78350F] border border-[#FCD34D] hover:bg-[#FEF3C7]",
};

export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
}) {
  const sizeCls =
    size === "sm"
      ? "min-h-[36px] px-3 py-1.5 text-xs rounded-lg gap-1.5"
      : size === "lg"
        ? "min-h-[46px] px-5 py-2.5 text-sm rounded-lg gap-2"
        : "min-h-[40px] px-4 py-2 text-sm rounded-lg gap-2";

  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center font-semibold ui-transition cursor-pointer disabled:opacity-50 disabled:pointer-events-none ${sizeCls} ${BTN_VARIANTS[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

export function ButtonLink({
  href,
  variant = "secondary",
  size = "md",
  className = "",
  children,
}: {
  href: string;
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
  className?: string;
  children: React.ReactNode;
}) {
  const sizeCls =
    size === "sm"
      ? "min-h-[36px] px-3 py-1.5 text-xs rounded-lg gap-1.5"
      : size === "lg"
        ? "min-h-[46px] px-5 py-2.5 text-sm rounded-lg gap-2"
        : "min-h-[40px] px-4 py-2 text-sm rounded-lg gap-2";

  return (
    <Link
      href={href}
      className={`inline-flex items-center justify-center font-semibold ui-transition ${sizeCls} ${BTN_VARIANTS[variant]} ${className}`}
    >
      {children}
    </Link>
  );
}

export function SurfaceCard({
  className = "",
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`surface-card rounded-xl ${className}`} {...props}>
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  leading,
  actions,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  leading?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4 pb-2 border-b border-[#E2E5EA]">
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        {leading}
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#111827] break-words">
            {title}
          </h1>
          {subtitle ? <p className="text-sm text-[#4B5563] mt-0.5">{subtitle}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div> : null}
    </div>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = "",
}: {
  options: Array<{ value: T; label: string; testId?: string }>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`inline-flex items-center rounded-lg bg-[#F1F3F5] border border-[#E2E5EA] p-0.5 gap-0.5 ${className}`}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            data-testid={opt.testId}
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold ui-transition cursor-pointer ${
              active
                ? "bg-white text-[#111827] shadow-xs border border-[#E2E5EA]"
                : "text-[#4B5563] hover:text-[#111827]"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function AlertBanner({
  tone = "info",
  title,
  children,
  testId,
  role = "status",
}: {
  tone?: "error" | "warning" | "success" | "info";
  title?: string;
  children: React.ReactNode;
  testId?: string;
  role?: "alert" | "status";
}) {
  const styles = {
    error: {
      wrap: "bg-[#FEF2F2] border-[#FECACA] text-[#7F1D1D]",
      Icon: AlertCircle,
      iconCls: "text-[#B91C1C]",
    },
    warning: {
      wrap: "bg-[#FFFBEB] border-[#FDE68A] text-[#78350F]",
      Icon: AlertTriangle,
      iconCls: "text-[#D97706]",
    },
    success: {
      wrap: "bg-[#ECFDF5] border-[#A7F3D0] text-[#064E3B]",
      Icon: CheckCircle2,
      iconCls: "text-[#047857]",
    },
    info: {
      wrap: "bg-[#F8FAFC] border-[#CBD5E1] text-[#1E293B]",
      Icon: Info,
      iconCls: "text-[#475569]",
    },
  }[tone];

  return (
    <div
      role={role}
      data-testid={testId}
      className={`rounded-xl border p-4 text-sm flex items-start gap-3 ${styles.wrap}`}
    >
      <styles.Icon className={`w-5 h-5 shrink-0 mt-0.5 ${styles.iconCls}`} aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        {title ? <div className="font-semibold">{title}</div> : null}
        <div className="text-xs sm:text-sm leading-relaxed">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  message,
  action,
}: {
  message: string;
  action?: React.ReactNode;
}) {
  return (
    <SurfaceCard className="p-10 text-center flex flex-col items-center justify-center gap-3">
      <div className="w-11 h-11 rounded-xl bg-[#F1F3F5] text-[#6B7280] flex items-center justify-center">
        <Inbox className="w-5 h-5" aria-hidden="true" />
      </div>
      <p className="text-sm font-medium text-[#4B5563]">{message}</p>
      {action}
    </SurfaceCard>
  );
}

export function LoadingSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-24 rounded-xl bg-white border border-[#E2E5EA] animate-pulse"
        />
      ))}
    </div>
  );
}

export function GlassModal({
  open,
  onClose,
  title,
  closeLabel = "Close",
  maxWidth = "max-w-lg",
  badge,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  closeLabel?: string;
  maxWidth?: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#111827]/40 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className={`ubma-modal rounded-xl ${maxWidth} w-full max-h-[90vh] overflow-y-auto p-6`}>
        <div className="flex items-start justify-between gap-3 mb-4 pb-3 border-b border-[#E2E5EA]">
          <div className="space-y-1 min-w-0">
            {badge}
            {title && <h2 className="text-lg font-bold text-[#111827]">{title}</h2>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="p-2 rounded-lg text-[#4B5563] hover:text-[#111827] hover:bg-[#111827]/[0.05] ui-transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
