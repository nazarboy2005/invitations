"use client";

import type { Locale } from "@taklifnoma/contracts";
import { BrandLoadingScreen } from "@/components/brand-loading-screen";

const loadingLabels: Record<Locale, string> = {
  "uz-Latn": "Taklifnoma ochilmoqda…",
  "uz-Cyrl": "Таклифнома очилмоқда…",
  en: "Opening the invitation…",
  ru: "Приглашение открывается…",
};

export function PreviewLoader({
  ready,
  onComplete,
  locale = "uz-Latn",
}: {
  ready: boolean;
  onComplete: () => void;
  locale?: Locale;
}) {
  return (
    <BrandLoadingScreen
      ready={ready}
      onComplete={onComplete}
      locale={locale}
      label={loadingLabels[locale]}
      data-preview-loader
    />
  );
}
