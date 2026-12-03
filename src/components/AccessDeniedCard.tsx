"use client";

import React from "react";
import Link from "next/link";
import { ShieldOff } from "lucide-react";
import { useI18n } from "./I18nProvider";

export function AccessDeniedCard() {
  const { t } = useI18n();
  return (
    <div className="max-w-lg mx-auto bg-white rounded-xl border border-rose-200 p-8 text-center space-y-3 mt-8">
      <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
        <ShieldOff className="w-6 h-6" />
      </div>
      <h1 className="text-lg font-bold text-slate-900">{t("auth.accessDeniedTitle")}</h1>
      <p className="text-sm text-slate-600">{t("auth.accessDeniedBody")}</p>
      <Link
        href="/"
        className="inline-block mt-2 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"
      >
        {t("nav.dashboard")}
      </Link>
    </div>
  );
}
