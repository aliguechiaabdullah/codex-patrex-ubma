"use client";

import React from "react";
import { ShieldOff } from "lucide-react";
import { useI18n } from "./I18nProvider";
import { ButtonLink, SurfaceCard } from "./ui/Primitives";

export function AccessDeniedCard() {
  const { t } = useI18n();
  return (
    <SurfaceCard className="max-w-lg mx-auto border-rose-200 p-8 text-center space-y-3 mt-8">
      <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
        <ShieldOff className="w-6 h-6" />
      </div>
      <h1 className="text-lg font-bold text-slate-900">{t("auth.accessDeniedTitle")}</h1>
      <p className="text-sm text-slate-600">{t("auth.accessDeniedBody")}</p>
      <div className="pt-2">
        <ButtonLink href="/" variant="primary" size="sm">
          {t("nav.dashboard")}
        </ButtonLink>
      </div>
    </SurfaceCard>
  );
}
