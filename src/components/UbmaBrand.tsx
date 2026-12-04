import React from "react";

/**
 * Official Université Badji Mokhtar – Annaba (UBMA) brand lockup.
 * Source: public/brand/ubma-logo.png (official emblem of UBMA, Annaba).
 * Kept strictly LTR so logo proportions and circular lettering are never mirrored in RTL.
 */
export function UbmaBrand({
  size = 34,
  compact = false,
  showSubtitle = true,
  className = "",
}: {
  size?: number;
  compact?: boolean;
  showSubtitle?: boolean;
  className?: string;
}) {
  return (
    <div
      dir="ltr"
      style={{ direction: "ltr" }}
      className={`inline-flex items-center gap-2.5 select-none shrink-0 ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/ubma-logo.png"
        alt="UBMA — Université Badji Mokhtar Annaba"
        width={size}
        height={size}
        className="object-contain shrink-0"
        style={{ width: size, height: size }}
      />
      <div className="min-w-0 leading-tight">
        <div
          className={`font-bold tracking-tight text-[#111827] ${
            compact ? "text-xs sm:text-sm" : "text-sm sm:text-[15px]"
          }`}
        >
          UBMA <span className="font-medium text-[#6B7280]">·</span> Patrex
        </div>
        {showSubtitle && !compact && (
          <div className="text-[11px] font-medium text-[#4B5563] truncate">
            Université Badji Mokhtar – Annaba
          </div>
        )}
      </div>
    </div>
  );
}
