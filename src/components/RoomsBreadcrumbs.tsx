"use client";

import React from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export function RoomsBreadcrumbs({ items }: { items: BreadcrumbItem[] }) {
  return (
    <nav
      aria-label="Breadcrumb"
      className="surface-card rounded-xl px-3.5 py-2.5 border border-[#E2E5EA]"
      data-testid="rooms-breadcrumbs"
    >
      <ol className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <li key={`${item.label}-${idx}`} className="inline-flex items-center gap-1.5 min-w-0">
              {idx > 0 && (
                <ChevronRight
                  className="w-3.5 h-3.5 text-[#9CA3AF] shrink-0 rtl:rotate-180"
                  aria-hidden="true"
                />
              )}
              {item.href && !isLast ? (
                <Link
                  href={item.href}
                  className="font-medium text-[#4B5563] hover:text-[#B91C1C] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#047857] rounded px-1 py-0.5 truncate max-w-[200px] sm:max-w-[280px] ui-transition"
                >
                  {item.label}
                </Link>
              ) : (
                <span
                  aria-current={isLast ? "page" : undefined}
                  className={`px-1 py-0.5 truncate max-w-[220px] sm:max-w-[320px] ${
                    isLast ? "font-bold text-[#111827]" : "font-medium text-[#4B5563]"
                  }`}
                >
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
