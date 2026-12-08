"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  LoaderCircle,
  X,
} from "lucide-react";
import { formatPrice, getContent, templateById } from "@taklifnoma/contracts";
import type { PaymentCompletion } from "@taklifnoma/contracts/payment";
import { display, sans } from "@/app/platform-fonts";
import { formatDate } from "@/templates/date-format";
import { InvitationThumbnail } from "@/modules/dashboard/invitation-thumbnail";
import { downloadInvitationImage } from "@/modules/static-images/download";
import styles from "@/modules/dashboard/dashboard.module.css";

export function PaymentCompletionDialog({
  completion,
  onShown,
  onClose,
}: {
  completion: PaymentCompletion;
  onShown: (completion: PaymentCompletion) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const { invitation, order } = completion;
  const content = getContent(invitation);
  const template = templateById(invitation.templateId);
  const image = template?.format === "image";
  const url =
    order?.url ??
    (invitation.status === "published" && invitation.slug
      ? `/i/${invitation.slug}`
      : null);

  useEffect(() => {
    const element = dialog.current;
    const show = () => {
      if (!element || document.hidden || element.open) return;
      element.showModal();
      onShown(completion);
    };
    show();
    document.addEventListener("visibilitychange", show);
    return () => {
      document.removeEventListener("visibilitychange", show);
      element?.close();
    };
  }, [completion, onShown]);

  async function copyLink() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(
        new URL(url, window.location.origin).href,
      );
      setCopied(true);
      setError("");
    } catch {
      setError("Havolani quyidagi maydondan tanlab nusxalang.");
    }
  }

  async function download() {
    if (downloading) return;
    setDownloading(true);
    setError("");
    try {
      await downloadInvitationImage(invitation, invitation.defaultLocale);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Rasm yuklab olinmadi. Qayta urinib ko‘ring.",
      );
    } finally {
      setDownloading(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className={`${styles.paymentReturnDialog} ${display.variable} ${sans.variable}`}
      aria-labelledby="payment-return-title"
      aria-describedby="payment-return-description"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <button
        type="button"
        className={styles.paymentReturnClose}
        aria-label="Yopish"
        onClick={onClose}
      >
        <X size={18} />
      </button>
      <div className={styles.paymentReturnLayout}>
        {template && (
          <div
            className={styles.paymentReturnArt}
            data-format={template.format}
          >
            <InvitationThumbnail template={template} />
            {(image || url) && (
              <span className={styles.paymentArtBadge}>
                <CheckCircle2 size={14} />{" "}
                {image ? "Taklifnoma tayyor" : "Nashr qilindi"}
              </span>
            )}
          </div>
        )}
        <div className={styles.paymentReturnContent}>
          <div className={styles.paymentReturnSeal} data-success="true">
            <CheckCircle2 size={26} />
          </div>
          <span className={styles.paymentReturnEyebrow}>Taklifnomangiz</span>
          <h2 id="payment-return-title">
            {image || url ? "Taklifnomangiz tayyor!" : "To‘lov qabul qilindi"}
          </h2>
          <p
            id="payment-return-description"
            className={styles.paymentReturnDescription}
          >
            {image
              ? "Taklifnomangiz saqlandi. PNG rasmni yuklab olib, yaqinlaringizga yuboring."
              : url
                ? "Taklifnomangiz nashr qilindi va mehmonlarga yuborishga tayyor."
                : "To‘lov tasdiqlandi. Nashrni yakunlash uchun studioda davom eting; qayta to‘lash shart emas."}
          </p>
          <div className={styles.paymentReturnNames}>
            {content.people.filter(Boolean).join(" & ") || "Taklifnomangiz"}
          </div>
          <dl className={styles.paymentReturnDetails}>
            <div>
              <dt>Sana</dt>
              <dd>
                {formatDate(
                  invitation.startsAt,
                  "uz-Latn",
                  invitation.timezone,
                  { day: "numeric", month: "long", year: "numeric" },
                ) || "Kiritilmagan"}
              </dd>
            </div>
            <div>
              <dt>Dizayn</dt>
              <dd>{order?.templateName ?? template?.name}</dd>
            </div>
            {order && (
              <div>
                <dt>Narx</dt>
                <dd>{formatPrice(order.amountMinor)}</dd>
              </div>
            )}
          </dl>
          {url && (
            <label className={styles.paymentReturnUrl}>
              Taklifnoma havolasi
              <input
                readOnly
                value={url}
                onFocus={(event) => event.currentTarget.select()}
                aria-label="Taklifnoma havolasi"
              />
            </label>
          )}
          {(error || order?.publicationError) && (
            <p className={styles.paymentReturnError} role="alert">
              {error || order?.publicationError}
            </p>
          )}
          <div className={styles.paymentReturnActions}>
            {image ? (
              <button
                type="button"
                className={styles.paymentCopyButton}
                disabled={downloading}
                onClick={() => void download()}
              >
                {downloading ? (
                  <LoaderCircle
                    size={16}
                    className={styles.paymentReturnSpinner}
                  />
                ) : (
                  <Download size={16} />
                )}{" "}
                {downloading ? "Yuklanmoqda…" : "PNG rasmni yuklab olish"}
              </button>
            ) : url ? (
              <>
                <button
                  type="button"
                  className={styles.paymentCopyButton}
                  onClick={() => void copyLink()}
                >
                  <Copy size={16} />{" "}
                  {copied ? "Havola nusxalandi" : "Havolani nusxalash"}
                </button>
                <a
                  className={styles.paymentOpenButton}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Taklifnomani ko‘rish <ExternalLink size={15} />
                </a>
              </>
            ) : (
              <Link
                className={styles.paymentCopyButton}
                href={`/studio/${invitation.id}`}
                onClick={onClose}
              >
                Studioda davom etish <ArrowRight size={16} />
              </Link>
            )}
            <button
              type="button"
              className={styles.paymentLaterButton}
              onClick={onClose}
            >
              Yopish
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
