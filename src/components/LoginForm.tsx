"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, KeyRound, Lock, Mail } from "lucide-react";
import { PatrexLogo } from "./PatrexLogo";
import { LanguageSwitcher } from "./AppShell";
import { useI18n } from "./I18nProvider";

const DEMO_ACCOUNTS = [
  { role: "TEACHER", email: "teacher@patrex.local", label: "Enseignant / Teacher" },
  { role: "STUDENT", email: "student@patrex.local", label: "Étudiant / Student" },
  { role: "ATS_STAFF", email: "ats@patrex.local", label: "ATS Staff" },
  { role: "DEPT_HEAD", email: "dept.info@patrex.local", label: "Chef Dép. Info" },
  { role: "FACULTY", email: "faculty@patrex.local", label: "Faculté / Faculty" },
  { role: "RECTORATE", email: "rectorate@patrex.local", label: "Rectorat / Rectorate" },
  { role: "LAB_DIRECTOR", email: "lab.dir@patrex.local", label: "Lab Director" },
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
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-8 px-4 sm:px-6">
      <div className="max-w-md w-full mx-auto">
        <div className="flex items-center justify-between mb-6">
          <PatrexLogo variant="lockup" size={32} />
          <LanguageSwitcher />
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 sm:p-8">
          <h1 className="text-xl font-bold text-slate-900">{t("auth.title")}</h1>
          <p className="text-sm text-slate-600 mt-1">{t("auth.subtitle")}</p>

          {error && (
            <div
              role="alert"
              className="mt-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={submitLogin} className="mt-6 space-y-4">
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-slate-700 mb-1">
                {t("auth.email")}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute start-3 top-3" aria-hidden="true" />
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@patrex.local"
                  className="w-full ps-9 pe-3 py-2 rounded-lg border border-slate-300 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-slate-700 mb-1">
                {t("auth.password")}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute start-3 top-3" aria-hidden="true" />
                <input
                  id="password"
                  name="password"
                  type="password"
                  required
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full ps-9 pe-3 py-2 rounded-lg border border-slate-300 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold text-sm transition-colors cursor-pointer"
            >
              {loading ? t("auth.signingIn") : t("auth.signIn")}
            </button>
          </form>

          {demoEnabled && (
            <div className="mt-6 pt-5 border-t border-slate-200">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1">
                <KeyRound className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                <span>{t("auth.demoAccounts")}</span>
              </div>
              <p className="text-xs text-slate-500 mb-3">{t("auth.demoHint")}</p>
              <div className="grid grid-cols-2 gap-2">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    onClick={() => fillDemo(acc.email)}
                    className="text-start px-2.5 py-2 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/50 transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-slate-900">
                      {t(`role.${acc.role}`)}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate ltr-code">
                      {acc.email}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
