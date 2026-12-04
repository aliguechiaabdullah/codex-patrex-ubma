"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  CalendarPlus,
  CheckSquare,
  Code2,
  DoorOpen,
  FileSpreadsheet,
  Globe,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Scale,
  Settings,
  ShieldCheck,
  Wrench,
  X,
} from "lucide-react";
import { UbmaBrand } from "./UbmaBrand";
import { useI18n } from "./I18nProvider";
import type { SessionUser } from "@/lib/permissions";
import type { Locale } from "@/lib/i18n/types";

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { locale, setLocale, t } = useI18n();
  const locales: Locale[] = ["fr", "en", "ar"];

  return (
    <div
      className="inline-flex items-center rounded-lg bg-[#F1F3F5] border border-[#E2E5EA] p-0.5 text-xs font-semibold"
      role="group"
      aria-label={t("lang.label")}
    >
      {!compact && <Globe className="w-3.5 h-3.5 text-[#4B5563] ms-2 me-1 shrink-0" aria-hidden="true" />}
      {locales.map((loc) => {
        const active = locale === loc;
        return (
          <button
            key={loc}
            type="button"
            onClick={() => setLocale(loc)}
            data-testid={`lang-btn-${loc}`}
            aria-pressed={active}
            className={`px-2.5 py-1.5 rounded-md ui-transition cursor-pointer ${
              active
                ? "bg-white text-[#111827] border border-[#E2E5EA] shadow-xs"
                : "text-[#4B5563] hover:text-[#111827]"
            }`}
          >
            {loc.toUpperCase()}
          </button>
        );
      })}
    </div>
  );
}

export function AppShell({
  user,
  unreadNotifications = 0,
  children,
}: {
  user: SessionUser;
  unreadNotifications?: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { t, locale } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isRectorate = user.role === "RECTORATE";
  const isFaculty = user.role === "FACULTY";
  const isRoomManager = user.role === "FACULTY_ROOM_MANAGER";
  const isMaintManager = user.role === "MAINTENANCE_MANAGER";
  const isMaintAgent = user.role === "MAINTENANCE_AGENT" || user.role === "ATS_STAFF";
  const isDeptHead = user.role === "DEPT_HEAD";
  const isLabDirector = user.role === "LAB_DIRECTOR";
  const isStudent = user.role === "STUDENT";
  const canBook =
    !isStudent && !isMaintManager && !isMaintAgent;
  const canReportFault = true;

  const mainNav = [
    { href: "/", label: t("nav.dashboard"), icon: LayoutDashboard },
    { href: "/rooms", label: t("nav.rooms"), icon: DoorOpen },
    ...(canBook ? [{ href: "/reservations", label: t("nav.myReservations"), icon: CheckSquare }] : []),
    { href: "/calendar", label: t("nav.calendar"), icon: CalendarDays },
    { href: "/maintenance", label: t("nav.maintenance"), icon: Wrench },
    {
      href: "/notifications",
      label: t("nav.notifications"),
      icon: Bell,
      badge: unreadNotifications > 0 ? unreadNotifications : undefined,
    },
  ];

  const adminNav = [
    ...(isDeptHead || isRoomManager || isRectorate
      ? [{ href: "/approvals", label: t("nav.approvals"), icon: ShieldCheck }]
      : []),
    ...(isDeptHead || isFaculty || isRoomManager || isRectorate
      ? [{ href: "/arbitration", label: t("nav.arbitration"), icon: Scale }]
      : []),
    ...(isFaculty || isRoomManager || isDeptHead || isRectorate
      ? [{ href: "/allocations", label: t("nav.allocations"), icon: Layers }]
      : []),
    ...(isFaculty || isRoomManager || isMaintManager || isRectorate
      ? [{ href: "/inventory", label: t("nav.inventory"), icon: Package }]
      : []),
    ...(isRectorate || isFaculty || isRoomManager || isDeptHead || isMaintManager
      ? [{ href: "/reports", label: t("nav.reports"), icon: BarChart3 }]
      : []),
    ...(isRectorate || isFaculty || isRoomManager || isMaintManager
      ? [{ href: "/property", label: t("nav.property"), icon: Building2 }]
      : []),
    ...(isMaintManager || isLabDirector
      ? [{ href: "/contracts", label: t("nav.contracts"), icon: FileSpreadsheet }]
      : []),
    ...(isRectorate || isFaculty || isRoomManager || isDeptHead
      ? [{ href: "/integrations", label: t("nav.integrations"), icon: Code2 }]
      : []),
    ...(isRectorate || isFaculty || isMaintManager
      ? [{ href: "/settings", label: t("nav.settings"), icon: Settings }]
      : []),
  ];

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const displayUserName = locale === "ar" && user.fullNameAr ? user.fullNameAr : user.fullName;

  const sidebarContent = (
    <div className="flex flex-col h-full ubma-nav-rail w-[264px] text-[#111827]">
      <div className="flex items-center justify-between py-3.5 px-4 border-b border-[#E2E5EA]">
        <Link href="/" className="flex items-center rounded-lg min-w-0">
          <UbmaBrand size={32} />
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-2 rounded-lg text-[#4B5563] hover:text-[#111827] hover:bg-[#F1F3F5] ui-transition cursor-pointer"
          aria-label={t("common.close")}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {canBook && (
        <div className="px-3 pt-4 pb-1">
          <Link
            href="/reservations/new"
            onClick={() => setMobileOpen(false)}
            className="w-full min-h-[42px] flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-[var(--ubma-button)] hover:bg-[var(--ubma-button-hover)] text-white text-sm font-semibold border border-[var(--ubma-button-hover)] ui-transition"
          >
            <CalendarPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t("dash.bookRoom")}</span>
          </Link>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-5" aria-label="Main navigation">
        <div>
          <p className="px-3 mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
            {t("nav.section.main")}
          </p>
          <ul className="space-y-1">
            {mainNav.map((item) => {
              const active =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center justify-between px-3 py-2.5 rounded-lg text-[13.5px] font-medium ui-transition ${
                      active
                        ? "bg-[#FEF2F2] text-[#991B1B] font-semibold border-s-2 border-[#B91C1C]"
                        : "text-[#374151] hover:bg-[#F1F3F5] hover:text-[#111827]"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <item.icon
                        className={`w-4 h-4 shrink-0 ${active ? "text-[#B91C1C]" : "text-[#6B7280]"}`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {"badge" in item && item.badge ? (
                      <span className="px-1.5 py-0.5 text-[11px] font-bold rounded-full bg-[#B91C1C] text-white leading-none">
                        {item.badge}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>

        {adminNav.length > 0 && (
          <div>
            <p className="px-3 mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
              {t("nav.section.operations")}
            </p>
            <ul className="space-y-1">
              {adminNav.map((item) => {
                const active = pathname.startsWith(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13.5px] font-medium ui-transition ${
                        active
                          ? "bg-[#FEF2F2] text-[#991B1B] font-semibold border-s-2 border-[#B91C1C]"
                          : "text-[#374151] hover:bg-[#F1F3F5] hover:text-[#111827]"
                      }`}
                    >
                      <item.icon
                        className={`w-4 h-4 shrink-0 ${active ? "text-[#B91C1C]" : "text-[#6B7280]"}`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </nav>

      <div className="p-3 border-t border-[#E2E5EA] space-y-2">
        <div className="px-3 py-2.5 rounded-lg bg-[#F5F6F8] border border-[#E2E5EA]">
          <div className="text-sm font-semibold text-[#111827] truncate">{displayUserName}</div>
          <div className="flex items-center justify-between gap-2 mt-1">
            <span className="text-xs font-semibold text-[#B91C1C]">{t(`role.${user.role}`)}</span>
            {(user.unitCode || user.facultyCode) && (
              <span className="text-[11px] text-[#4B5563] ltr-code">
                {user.unitCode || user.facultyCode}
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full min-h-[38px] flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-[#4B5563] hover:bg-[#F1F3F5] hover:text-[#111827] ui-transition cursor-pointer"
        >
          <LogOut className="w-4 h-4 shrink-0 rtl:rotate-180" aria-hidden="true" />
          <span>{t("nav.logout")}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex text-[#111827] bg-[#F5F6F8]">
      <aside className="hidden lg:block shrink-0 sticky top-0 h-screen z-20">{sidebarContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#111827]/40"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 flex h-full">{sidebarContent}</div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 ubma-topbar">
          <div className="max-w-7xl mx-auto h-14 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="lg:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-[#F5F6F8] border border-[#E2E5EA] text-[#111827] hover:bg-[#E5E7EB] ui-transition cursor-pointer"
                aria-label="Menu"
              >
                <Menu className="w-4 h-4" />
              </button>
              <Link href="/" className="lg:hidden min-w-0">
                <UbmaBrand size={26} compact showSubtitle={false} />
              </Link>
              <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-[#F1F3F5] text-[#374151] border border-[#E2E5EA]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#047857]" aria-hidden="true" />
                <span>{t("app.tagline")}</span>
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {canReportFault && (
                <Link
                  href="/maintenance/report"
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#FFFBEB] text-[#78350F] border border-[#FDE68A] hover:bg-[#FEF3C7] ui-transition"
                >
                  <Wrench className="w-3.5 h-3.5 text-[#D97706]" aria-hidden="true" />
                  <span>{t("nav.quickReport")}</span>
                </Link>
              )}

              <LanguageSwitcher compact />

              {!isRectorate && (
                <Link
                  href="/notifications"
                  className="relative min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg bg-[#F5F6F8] border border-[#E2E5EA] text-[#374151] hover:bg-[#E5E7EB] ui-transition"
                  aria-label={t("nav.notifications")}
                >
                  <Bell className="w-4 h-4" />
                  {unreadNotifications > 0 && (
                    <span className="absolute -top-1 -end-1 min-w-4 h-4 px-1 rounded-full bg-[#B91C1C] text-white text-[10px] font-bold flex items-center justify-center">
                      {unreadNotifications > 9 ? "9+" : unreadNotifications}
                    </span>
                  )}
                </Link>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 px-3 sm:px-6 py-5 sm:py-6 max-w-7xl w-full mx-auto min-w-0">
          {children}
        </main>
      </div>
    </div>
  );
}
