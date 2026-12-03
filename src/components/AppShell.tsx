"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  CheckSquare,
  Code2,
  DoorOpen,
  FileSpreadsheet,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  Scale,
  Settings,
  ShieldCheck,
  Wrench,
  X,
} from "lucide-react";
import { PatrexLogo } from "./PatrexLogo";
import { useI18n } from "./I18nProvider";
import type { SessionUser } from "@/lib/permissions";
import type { Locale } from "@/lib/i18n/types";

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { locale, setLocale, t } = useI18n();
  const locales: Locale[] = ["fr", "en", "ar"];

  return (
    <div
      className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-medium"
      role="group"
      aria-label={t("lang.label")}
    >
      {!compact && <Globe className="w-3.5 h-3.5 text-slate-500 ms-1.5 me-1 shrink-0" aria-hidden="true" />}
      {locales.map((loc) => (
        <button
          key={loc}
          type="button"
          onClick={() => setLocale(loc)}
          data-testid={`lang-btn-${loc}`}
          className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
            locale === loc
              ? "bg-slate-900 text-white"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
          }`}
        >
          {loc.toUpperCase()}
        </button>
      ))}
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

  const mainNav = [
    { href: "/", label: t("nav.dashboard"), icon: LayoutDashboard },
    { href: "/rooms", label: t("nav.rooms"), icon: DoorOpen },
    { href: "/reservations", label: t("nav.myReservations"), icon: CheckSquare },
    { href: "/calendar", label: t("nav.calendar"), icon: CalendarDays },
    { href: "/maintenance", label: t("nav.maintenance"), icon: Wrench },
    {
      href: "/notifications",
      label: t("nav.notifications"),
      icon: Bell,
      badge: unreadNotifications > 0 ? unreadNotifications : undefined,
    },
  ];

  const isStaff = ["ATS_STAFF", "DEPT_HEAD", "FACULTY", "RECTORATE", "LAB_DIRECTOR"].includes(
    user.role
  );
  const canApprove = isStaff;
  const canArbitrate = ["DEPT_HEAD", "FACULTY", "RECTORATE"].includes(user.role);
  const canReports = isStaff;
  const canProperty = isStaff;
  const canContracts = ["ATS_STAFF", "FACULTY", "RECTORATE", "LAB_DIRECTOR"].includes(user.role);
  const canIntegrations = ["ATS_STAFF", "DEPT_HEAD", "FACULTY", "RECTORATE"].includes(user.role);
  const canSettings = user.role === "RECTORATE";

  const adminNav = [
    ...(canApprove ? [{ href: "/approvals", label: t("nav.approvals"), icon: ShieldCheck }] : []),
    ...(canArbitrate ? [{ href: "/arbitration", label: t("nav.arbitration"), icon: Scale }] : []),
    ...(canReports ? [{ href: "/reports", label: t("nav.reports"), icon: BarChart3 }] : []),
    ...(canProperty ? [{ href: "/property", label: t("nav.property"), icon: Building2 }] : []),
    ...(canContracts ? [{ href: "/contracts", label: t("nav.contracts"), icon: FileSpreadsheet }] : []),
    ...(canIntegrations ? [{ href: "/integrations", label: t("nav.integrations"), icon: Code2 }] : []),
    ...(canSettings ? [{ href: "/settings", label: t("nav.settings"), icon: Settings }] : []),
  ];

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const displayUserName = locale === "ar" && user.fullNameAr ? user.fullNameAr : user.fullName;

  const sidebarContent = (
    <div className="flex flex-col h-full bg-slate-900 text-slate-100 w-64">
      <div className="flex items-center justify-between h-16 px-5 border-b border-slate-800">
        <Link href="/" className="flex items-center gap-2 focus-visible:outline-white">
          <PatrexLogo variant="mono-light" size={26} />
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800"
          aria-label={t("common.close")}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="Main navigation">
        <div>
          <p className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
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
                    className={`flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                      active
                        ? "bg-blue-600 text-white"
                        : "text-slate-300 hover:bg-slate-800 hover:text-white"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <item.icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge ? (
                      <span className="px-1.5 py-0.5 text-[11px] font-semibold rounded-full bg-rose-500 text-white">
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
            <p className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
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
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                        active
                          ? "bg-blue-600 text-white"
                          : "text-slate-300 hover:bg-slate-800 hover:text-white"
                      }`}
                    >
                      <item.icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </nav>

      <div className="p-3 border-t border-slate-800">
        <div className="px-3 py-2 rounded-lg bg-slate-800/70 mb-2">
          <div className="text-sm font-semibold text-white truncate">{displayUserName}</div>
          <div className="text-xs text-blue-300 font-medium">{t(`role.${user.role}`)}</div>
          {user.unitCode && (
            <div className="text-[11px] text-slate-400 ltr-code mt-0.5">{user.unitCode}</div>
          )}
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4 shrink-0 rtl:rotate-180" aria-hidden="true" />
          <span>{t("nav.logout")}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block shrink-0 border-e border-slate-200">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 flex">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
              aria-label="Menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="lg:hidden">
              <PatrexLogo variant="lockup" size={24} />
            </div>
            <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-600 ltr-code">
              {t("app.moduleRef")}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/maintenance/report"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-colors"
            >
              <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t("nav.quickReport")}</span>
            </Link>

            <LanguageSwitcher compact />

            <Link
              href="/notifications"
              className="relative p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
              aria-label={t("nav.notifications")}
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-1 -end-1 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadNotifications > 9 ? "9+" : unreadNotifications}
                </span>
              )}
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
