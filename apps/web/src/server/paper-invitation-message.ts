import {
  defaultEventLabel,
  type Invitation,
  type Locale,
} from "@taklifnoma/contracts";
import { templateCapabilities } from "@taklifnoma/contracts/capabilities";
import { yandexMapUrl } from "@taklifnoma/contracts/maps";
import { formatDate } from "../templates/date-format";
import { escapeTelegramHtml as escape } from "./telegram-delivery";

const clean = (value: string, limit: number) =>
  Array.from(
    value
      .replace(/[\p{Cc}\p{Cf}]/gu, " ")
      .replace(/\s+/g, " ")
      .trim(),
  )
    .slice(0, limit)
    .join("");
const bold = (value: string) => `<b>${escape(value)}</b>`;

/** Guest-facing caption only: no address, receipt, account controls or sample data. */
export function paperInvitationMessage(
  invitation: Invitation,
  locale: Locale = invitation.defaultLocale,
) {
  const content = invitation.content[locale];
  const caps = templateCapabilities(invitation.templateId);
  const conjunction = {
    "uz-Latn": " va ",
    "uz-Cyrl": " ва ",
    en: " and ",
    ru: " и ",
  }[locale];
  const names = content.people
    .slice(0, Math.min(2, caps.people))
    .map((name) =>
      bold(
        clean(name, 100).toLocaleUpperCase(
          locale === "uz-Cyrl" ? "uz" : locale,
        ),
      ),
    )
    .join(conjunction);
  const venue = clean(content.venueName, 120).toLocaleUpperCase(
    locale === "uz-Cyrl" ? "uz" : locale,
  );
  // No query fallback: a typed hall name alone is not a confirmed map destination.
  const destination = yandexMapUrl(invitation.venue);
  const venueText = destination
    ? `<a href="${escape(destination)}">${bold(venue)}</a>`
    : bold(venue);
  const time = bold(invitation.startsAt.slice(11, 16).replace(":", "."));
  const date = formatDate(invitation.startsAt, locale, invitation.timezone, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const year = invitation.startsAt.slice(0, 4);
  const dayMonth = formatDate(
    invitation.startsAt,
    locale,
    invitation.timezone,
    { day: "numeric", month: "long" },
  );
  // Some paper designs deliberately have no event-label input. Hidden recovered
  // content must not unexpectedly appear in a forwarded caption.
  const event = clean(caps.inputs.eventLabel ? content.eventLabel : "", 70);
  const wedding = invitation.eventType === "wedding";
  const eventName = defaultEventLabel(invitation.eventType, locale);
  const label = event ? bold(`“${event}”`) : "";
  const captions: Record<Locale, () => string> = {
    "uz-Latn": () =>
      `<b>Assalomu alaykum</b>!\n\n${wedding ? `‼️Sizni aziz farzandlarimiz\n${names}larning nikoh to‘ylari munosabati bilan` : `‼️Sizni ${names} — ${bold(eventName)} munosabati bilan`}\n\n📆 ${bold(`${year}-yil ${dayMonth.replace(" ", "-")}`)} kuni\n\n⏱️ ${time} da${label ? ` ${label}ga` : ""} taklif etamiz.\n\n📌 ${bold("Manzil:")} ${venueText}`,
    "uz-Cyrl": () =>
      `<b>Ассалому алайкум</b>!\n\n${wedding ? `‼️Сизни азиз фарзандларимиз\n${names}ларнинг никоҳ тўйлари муносабати билан` : `‼️Сизни ${names} — ${bold(eventName)} муносабати билан`}\n\n📆 ${bold(`${year}-йил ${dayMonth.replace(" ", "-")}`)} куни\n\n⏱️ ${time} да${label ? ` ${label}га` : ""} таклиф этамиз.\n\n📌 ${bold("Манзил:")} ${venueText}`,
    en: () =>
      `<b>Hello</b>!\n\n‼️You are invited to ${names} — ${bold(eventName)}.\n\n📆 ${bold(date)}\n\n⏱️ ${time}${label ? ` · ${label}` : ""}\n\n📌 ${bold("Venue:")} ${venueText}`,
    ru: () =>
      `<b>Здравствуйте</b>!\n\n‼️Приглашаем вас на ${bold(eventName)} — ${names}.\n\n📆 ${bold(date)}\n\n⏱️ ${time}${label ? ` · ${label}` : ""}\n\n📌 ${bold("Место:")} ${venueText}`,
  };
  return { caption: captions[locale](), parse_mode: "HTML" as const };
}
