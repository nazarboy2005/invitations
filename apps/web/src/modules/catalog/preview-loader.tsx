"use client";

import { useEffect, useState, type CSSProperties } from "react";
import type { Locale } from "@taklifnoma/contracts";
import { display, sans } from "@/app/platform-fonts";
import {
  BRAND_LOADING_CYCLE_MS,
  BrandLoadingMark,
  HEART_ASSET,
} from "@/components/brand-loading-mark";
import styles from "./preview-loader.module.css";

const loadingLabels: Record<Locale, string> = {
  "uz-Latn": "Taklifnoma ochilmoqda…",
  "uz-Cyrl": "Таклифнома очилмоқда…",
  en: "Opening the invitation…",
  ru: "Приглашение открывается…",
};

/** Full previews only. Ready content is revealed at a complete cycle boundary. */
export function PreviewLoader({
  ready,
  onComplete,
  locale = "uz-Latn",
}: {
  ready: boolean;
  onComplete: () => void;
  locale?: Locale;
}) {
  const [prepared, setPrepared] = useState(false);
  const [cycle, setCycle] = useState(1);

  useEffect(() => {
    let active = true;
    const finish = () => {
      if (active) setPrepared(true);
    };
    // A missing brand asset must never prevent an otherwise ready preview.
    const fallback = setTimeout(finish, 2000);
    const image = new Image();
    image.fetchPriority = "high";
    image.src = HEART_ASSET;
    void Promise.allSettled([
      image.decode(),
      document.fonts.load(`500 38px ${display.style.fontFamily}`, "Fotiha.uz"),
      document.fonts.load(
        `400 11px ${sans.style.fontFamily}`,
        "Yaxshi kunlarda birga",
      ),
    ]).then(() => {
      clearTimeout(fallback);
      finish();
    });
    return () => {
      active = false;
      clearTimeout(fallback);
    };
  }, []);

  return (
    <div
      className={styles.overlay}
      role="status"
      aria-label={loadingLabels[locale]}
      data-preview-loader
      data-ready={ready}
      data-cycle={cycle}
      style={
        { "--cycle-duration": `${BRAND_LOADING_CYCLE_MS}ms` } as CSSProperties
      }
    >
      <span className={styles.srOnly} lang={locale}>
        {loadingLabels[locale]}
      </span>
      <div
        key={cycle}
        className={styles.cycle}
        data-running={prepared}
        aria-hidden="true"
        onAnimationEnd={(event) => {
          // Stroke, text and fade events bubble before the cycle itself ends.
          if (event.target !== event.currentTarget) return;
          if (ready) onComplete();
          else setCycle((value) => value + 1);
        }}
      >
        <BrandLoadingMark />
      </div>
    </div>
  );
}
