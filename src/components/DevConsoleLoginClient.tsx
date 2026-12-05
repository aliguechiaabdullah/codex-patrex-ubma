"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, ShieldAlert, ShieldCheck, Terminal } from "lucide-react";
import { useI18n } from "@/components/I18nProvider";
import type { Locale } from "@/lib/i18n/types";

const UI_COPY: Record<
  Locale,
  {
    badge: string;
    title: string;
    subtitle: string;
    email: string;
    password: string;
    totp: string;
    totpOptional: string;
    mfaActive: string;
    mfaGap: string;
    submit: string;
    loading: string;
    notice: string;
  }
> = {
  fr: {
    badge: "ACCÈS RESTREINT — DÉVELOPPEURS UNIQUEMENT",
    title: "Console Développeur PATREX",
    subtitle: "Authentification dédiée séparée des comptes universitaires. Toute tentative est journalisée.",
    email: "Email développeur",
    password: "Mot de passe",
    totp: "Code TOTP (6 chiffres)",
    totpOptional: "Optionnel si DEV_CONSOLE_TOTP_SECRET non défini",
    mfaActive: "MFA TOTP activé via DEV_CONSOLE_TOTP_SECRET.",
    mfaGap: "Écart MFA documenté : authentification par mot de passe seul tant que DEV_CONSOLE_TOTP_SECRET n'est pas configuré.",
    submit: "Ouvrir la session développeur",
    loading: "Vérification...",
    notice: "Aucun compte de démonstration ici. Créez le premier compte via : npm run dev:create-developer",
  },
  en: {
    badge: "RESTRICTED ACCESS — DEVELOPERS ONLY",
    title: "PATREX Developer Console",
    subtitle: "Dedicated authentication isolated from university accounts. All attempts are audited.",
    email: "Developer email",
    password: "Password",
    totp: "TOTP Code (6 digits)",
    totpOptional: "Optional when DEV_CONSOLE_TOTP_SECRET is unset",
    mfaActive: "TOTP MFA enforced via DEV_CONSOLE_TOTP_SECRET.",
    mfaGap: "Documented MFA gap: password-only sign-in when DEV_CONSOLE_TOTP_SECRET is unset.",
    submit: "Start developer session",
    loading: "Verifying...",
    notice: "No demo accounts exist here. Provision via CLI: npm run dev:create-developer",
  },
  ar: {
    badge: "دخول مقيد — للمطورين فقط",
    title: "وحدة تحكم المطورين PATREX",
    subtitle: "مصادقة مخصصة ومعزولة عن حسابات الجامعة. يتم تسجيل جميع المحاولات.",
    email: "البريد الإلكتروني للمطور",
    password: "كلمة المرور",
    totp: "رمز التحقق TOTP (6 أرقام)",
    totpOptional: "اختياري إذا لم يتم ضبط DEV_CONSOLE_TOTP_SECRET",
    mfaActive: "المصادقة الثنائية TOTP مفعلة.",
    mfaGap: "ثغرة MFA موثقة: دخول بكلمة المرور فقط عند عدم ضبط DEV_CONSOLE_TOTP_SECRET.",
    submit: "بدء جلسة المطور",
    loading: "جارٍ التحقق...",
    notice: "لا توجد حسابات تجريبية هنا. أنشئ الحساب عبر CLI: npm run dev:create-developer",
  },
};

export function DevConsoleLoginClient({
  mfaConfigured,
  nodeEnv,
}: {
  mfaConfigured: boolean;
  nodeEnv: string;
}) {
  const router = useRouter();
  const { locale, setLocale } = useI18n();
  const t = UI_COPY[locale];

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/dev-console/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, totpCode: totpCode || undefined }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Authentication rejected.");
        setSubmitting(false);
        return;
      }
      router.push("/dev-console");
      router.refresh();
    } catch {
      setError("Network error while contacting /api/dev-console/auth/login.");
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-[var(--ubma-canvas)]">
      <div className="w-full max-w-md surface-card rounded-xl border border-[var(--ubma-border-strong)] p-6 shadow-sm space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <img src="/brand/ubma-logo.png" alt="UBMA" className="h-9 w-9 object-contain" />
            <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-[11px] font-semibold text-red-800">
              <Terminal className="h-3.5 w-3.5" />
              {nodeEnv.toUpperCase()}
            </span>
          </div>
          <div className="flex items-center gap-1" role="group" aria-label="Language">
            {(["fr", "en", "ar"] as const).map((loc) => (
              <button
                key={loc}
                type="button"
                onClick={() => setLocale(loc)}
                className={`px-2 py-1 text-xs font-medium rounded border transition ${
                  locale === loc
                    ? "bg-[#047857] text-white border-[#047857]"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {loc.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <p className="text-[11px] font-bold tracking-wider uppercase text-red-700">{t.badge}</p>
          <h1 className="text-xl font-bold text-slate-900">{t.title}</h1>
          <p className="text-xs text-slate-600 leading-relaxed">{t.subtitle}</p>
        </div>

        <div
          className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
            mfaConfigured
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-amber-50 border-amber-200 text-amber-900"
          }`}
        >
          {mfaConfigured ? (
            <ShieldCheck className="h-4 w-4 mt-0.5 shrink-0" />
          ) : (
            <ShieldAlert className="h-4 w-4 mt-0.5 shrink-0" />
          )}
          <span>{mfaConfigured ? t.mfaActive : t.mfaGap}</span>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="dev-email" className="block text-xs font-medium text-slate-700 mb-1">
              {t.email}
            </label>
            <input
              id="dev-email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#047857]"
            />
          </div>

          <div>
            <label htmlFor="dev-password" className="block text-xs font-medium text-slate-700 mb-1">
              {t.password}
            </label>
            <input
              id="dev-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#047857]"
            />
          </div>

          <div>
            <label htmlFor="dev-totp" className="block text-xs font-medium text-slate-700 mb-1">
              {t.totp}
            </label>
            <input
              id="dev-totp"
              type="text"
              inputMode="numeric"
              pattern="\d{6}"
              placeholder={mfaConfigured ? "123456" : t.totpOptional}
              required={mfaConfigured}
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#047857]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#047857] hover:bg-[#065f46] text-white font-semibold py-2.5 px-4 text-sm transition disabled:opacity-60"
          >
            <Lock className="h-4 w-4" />
            {submitting ? t.loading : t.submit}
          </button>
        </form>

        <p className="text-[11px] text-slate-500 border-t border-slate-200 pt-3">{t.notice}</p>
      </div>
    </main>
  );
}
