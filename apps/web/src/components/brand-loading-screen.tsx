"use client";

import {
  useEffect,
  useState,
  type CSSProperties,
  type HTMLAttributes,
} from "react";
import type { Locale } from "@taklifnoma/contracts";
import { display, sans } from "@/app/platform-fonts";
import {
  BRAND_LOADING_CYCLE_MS,
  BrandLoadingMark,
  HEART_ASSET,
} from "@/components/brand-loading-mark";
import styles from "./brand-loading-screen.module.css";

/** Reveal ready content only after the current branded animation cycle finishes. */
export function BrandLoadingScreen({
  ready,
  onComplete,
  locale = "uz-Latn",
  label,
  fullscreen = false,
  className,
  ...attributes
}: {
  ready: boolean;
  onComplete: () => void;
  locale?: Locale;
  label: string;
  fullscreen?: boolean;
} & Omit<HTMLAttributes<HTMLDivElement>, "children" | "onAnimationEnd">) {
  const [prepared, setPrepared] = useState(false);
  const [cycle, setCycle] = useState(1);

  useEffect(() => {
    let active = true;
    const finish = () => {
      if (active) setPrepared(true);
    };
    // A missing brand asset must never prevent an otherwise ready screen.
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
      {...attributes}
      className={[styles.overlay, className].filter(Boolean).join(" ")}
      data-fullscreen={fullscreen}
      role="status"
      aria-label={label}
      data-brand-loader
      data-ready={ready}
      data-cycle={cycle}
      style={
        { "--cycle-duration": `${BRAND_LOADING_CYCLE_MS}ms` } as CSSProperties
      }
    >
      <span className={styles.srOnly} lang={locale}>
        {label}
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
