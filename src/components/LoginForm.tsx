"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Lock, Mail } from "lucide-react";
import { UbmaBrand } from "./UbmaBrand";
import { LanguageSwitcher } from "./AppShell";
import { useI18n } from "./I18nProvider";
import { AlertBanner, Button, inputCls, labelCls } from "./ui/Primitives";

const DEMO_ACCOUNTS = [
  { role: "FACULTY", sub: "FAC-SI (A)", email: "faculty@patrex.local" },
  { role: "FACULTY", sub: "FAC-SCI (B)", email: "faculty.b@patrex.local" },
  { role: "DEPT_HEAD", sub: "DEPT-INFO", email: "dept.info@patrex.local" },
  { role: "DEPT_HEAD", sub: "DEPT-MECA", email: "dept.meca@patrex.local" },
  { role: "DEPT_HEAD", sub: "DEPT-MATH", email: "dept.math@patrex.local" },
  { role: "TEACHER", sub: "DEPT-INFO", email: "teacher@patrex.local" },
  { role: "TEACHER", sub: "DEPT-MECA", email: "teacher.meca@patrex.local" },
  { role: "STUDENT", sub: "FREE USE", email: "student@patrex.local" },
  { role: "ATS_STAFF", sub: "FAC-SI (A)", email: "ats@patrex.local" },
  { role: "RECTORATE", sub: "ANALYTICS", email: "rectorate@patrex.local" },
];

export function LoginForm({ demoEnabled }: { demoEnabled: boolean }) {
  const router = useRouter();
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submitLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        setError(t("auth.invalidCredentials"));
        setLoading(false);
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError(t("auth.invalidCredentials"));
      setLoading(false);
    }
  }

  function fillDemo(demoEmail: string) {
    setEmail(demoEmail);
    setPassword("Patrex2026!");
    setError("");
  }

  return (
    <div className="min-h-screen bg-[#F5F6F8] flex flex-col justify-center py-8 px-4 sm:px-6">
      <div className="max-w-lg w-full mx-auto space-y-4">
        {/* Institutional Header Bar */}
        <div className="surface-card rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-t-4 border-t-[#B91C1C]">
          <UbmaBrand size={36} />
          <LanguageSwitcher compact />
        </div>

        {/* Sign-in Card */}
        <div className="surface-card rounded-xl p-6 sm:p-8">
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#111827]">
              {t("auth.title")}
            </h1>
            <p className="text-sm text-[#4B5563]">{t("auth.subtitle")}</p>
          </div>

          {error && (
            <div className="mt-4">
              <AlertBanner tone="error" role="alert">
                {error}
              </AlertBanner>
            </div>
          )}

          <form onSubmit={submitLogin} className="mt-6 space-y-4">
            <div>
              <label htmlFor="email" className={labelCls}>
                {t("auth.email")}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#6B7280] absolute start-3.5 top-3.5" aria-hidden="true" />
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@patrex.local"
                  className={`${inputCls} ps-10`}
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className={labelCls}>
                {t("auth.password")}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#6B7280] absolute start-3.5 top-3.5" aria-hidden="true" />
                <input
                  id="password"
                  name="password"
                  type="password"
                  required
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className={`${inputCls} ps-10`}
                />
              </div>
            </div>

            <Button type="submit" variant="primary" size="lg" disabled={loading} className="w-full">
              {loading ? t("auth.signingIn") : t("auth.signIn")}
            </Button>
          </form>

          {demoEnabled && (
            <div className="mt-6 pt-5 border-t border-[#E2E5EA]">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111827] mb-1">
                <KeyRound className="w-3.5 h-3.5 text-[#B91C1C]" aria-hidden="true" />
                <span>{t("auth.demoAccounts")}</span>
              </div>
              <p className="text-xs text-[#4B5563] mb-3">{t("auth.demoHint")}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {DEMO_ACCOUNTS.map((acc) => {
                  const selected = email === acc.email;
                  return (
                    <button
                      key={acc.email}
                      type="button"
                      onClick={() => fillDemo(acc.email)}
                      className={`text-start px-3 py-2 rounded-lg border ui-transition cursor-pointer ${
                        selected
                          ? "bg-[#FEF2F2] border-[#B91C1C] ring-2 ring-[#B91C1C]/15"
                          : "bg-[#F9FAFB] border-[#E2E5EA] hover:border-[#B91C1C]/50 hover:bg-[#FEF2F2]/40"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#111827]">
                          {t(`role.${acc.role}`)}
                        </span>
                        <span className="text-[10px] font-bold text-[#4B5563] ltr-code">
                          {acc.sub}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#4B5563] truncate ltr-code mt-0.5">
                        {acc.email}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
