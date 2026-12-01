import type { Locale } from "@taklifnoma/contracts";
import { isTemplateDocument } from "../../lib/public-asset";

const signatureText: Record<Locale, string> = {
  "uz-Latn": "Fotiha.uz bilan yaratildi",
  "uz-Cyrl": "Fotiha.uz билан яратилди",
  en: "Created with Fotiha.uz",
  ru: "Создано с Fotiha.uz",
};

function signatureLocale(value: unknown): Locale | undefined {
  if (typeof value !== "string") return undefined;
  const lang = value.toLowerCase();
  if (lang === "uz") return "uz-Latn";
  return Object.keys(signatureText).find(
    (key) => key.toLowerCase() === lang,
  ) as Locale | undefined;
}

// Published designs with a closing card/canvas need an explicit ending.
// Never depend solely on an optional content section.
const endings: Record<
  string,
  { selector: string; closest?: string; parents?: number }
> = {
  // Anchor to the canvas, independently of the footer text's entrance effect.
  "bulutlar-qasri": { selector: "footer", parents: 1 },
  "muhrli-maktub": { selector: "#env-foot-year", closest: "section" },
  osmon: { selector: "#os-foot-mono", closest: "section" },
  "tort-fasl": { selector: "#fs-particles-foot", closest: "section" },
  zaytun: { selector: ".section-closing" },
  islomiy: { selector: ".section-closing" },
  "baxmal-saroy": { selector: ".section-closing" },
  xatna: { selector: ".section-xatna-closing" },
};

function invitationEnding(doc: Document) {
  const templateId = new URL(doc.URL).pathname.match(
    /\/templates\/([^/]+)/,
  )?.[1];
  const ending = templateId ? endings[templateId] : undefined;
  if (ending) {
    const matches = doc.querySelectorAll<HTMLElement>(ending.selector);
    let anchor: HTMLElement | null = matches.item(matches.length - 1);
    if (ending.closest)
      anchor = anchor?.closest<HTMLElement>(ending.closest) ?? null;
    for (let i = 0; i < (ending.parents ?? 0); i++)
      anchor = anchor?.parentElement ?? null;
    return anchor ?? null;
  }
  const footers = doc.querySelectorAll<HTMLElement>(
    "footer,[data-section='footer'],.footer,.foot,.site-footer",
  );
  return footers.item(footers.length - 1);
}

function installInvitationSignature(
  doc: Document,
  href: string,
  locale: Locale,
) {
  const view = doc.defaultView;
  if (!view) return { cleanup() {}, setLocale(_locale: Locale) {} };
  const style = doc.createElement("style");
  style.dataset.fotihaBrandSignatureStyle = "";
  style.textContent = `
    [data-fotiha-signature-anchor="relative"] { position:relative !important; }
    [data-fotiha-brand-signature] {
      position:absolute !important; inset:auto 0 max(8px, env(safe-area-inset-bottom, 0px)) !important;
      display:flex; align-items:center; justify-content:center;
      box-sizing:border-box; width:100%; height:18px; margin:0; padding:0 12px;
      z-index:2; background:none; pointer-events:none;
    }
    [data-fotiha-brand-signature] a {
      all:unset; display:inline-flex; align-items:center; justify-content:center; gap:4px;
      box-sizing:border-box; max-width:100%; cursor:pointer; pointer-events:auto;
      font:400 11px/18px Arial,"Segoe UI",sans-serif; letter-spacing:normal;
      text-align:center; white-space:nowrap; opacity:.65;
    }
    [data-fotiha-brand-signature] a:hover { opacity:.9; }
    [data-fotiha-brand-signature] a:focus-visible { opacity:1; outline:1px solid currentColor; outline-offset:3px; }
  `;
  const host = doc.createElement("span");
  host.dataset.fotihaBrandSignature = "";
  const link = doc.createElement("a");
  link.href = href;
  link.target = "_top";
  link.referrerPolicy = "same-origin";
  const heart = doc.createElement("span");
  heart.textContent = "♡";
  heart.setAttribute("aria-hidden", "true");
  const label = doc.createElement("span");
  link.append(heart, label);
  host.append(link);

  let anchor: HTMLElement | null = null;
  let frame = 0;
  let currentLocale = locale;
  let observedLang = doc.documentElement.lang;
  const releaseAnchor = () => {
    anchor?.removeAttribute("data-fotiha-signature-anchor");
    anchor = null;
  };
  const place = () => {
    frame = 0;
    if (!doc.head || !doc.body) return;
    if (!style.isConnected) doc.head.append(style);
    const next = invitationEnding(doc);
    if (next !== anchor) {
      releaseAnchor();
      anchor = next;
      if (anchor) {
        anchor.dataset.fotihaSignatureAnchor =
          view.getComputedStyle(anchor).position === "static"
            ? "relative"
            : "positioned";
      }
    }
    if (!anchor) {
      host.remove();
      return;
    }
    if (!anchor.contains(host)) {
      // Footer styles often use :first-child/:last-child for their original
      // artwork and date. Keep those elements in place even though our credit
      // is out of flow, otherwise adding it can change the invitation's height.
      const last = anchor.lastElementChild as HTMLElement | null;
      if (anchor.children.length > 1) anchor.insertBefore(host, last);
      else if (
        last?.matches("p,small,span") &&
        view.getComputedStyle(last).position === "static"
      )
        last.append(host);
      else anchor.append(host);
    }

    // Use the closing design's own ink, including templates that put their
    // palette on text children rather than on the footer itself.
    const texts = Array.from(
      anchor.querySelectorAll<HTMLElement>("p,small,[data-field],[data-slot]"),
    );
    const ink =
      texts
        .reverse()
        .find(
          (el) =>
            !host.contains(el) &&
            el.textContent?.trim() &&
            !el.closest("[hidden]"),
        ) ?? anchor;
    link.style.color = view.getComputedStyle(ink).color;
    // The public route knows the selected locale. Some source documents retain
    // a stale initial lang attribute, so only follow subsequent lang changes.
    if (doc.documentElement.lang !== observedLang) {
      observedLang = doc.documentElement.lang;
      currentLocale = signatureLocale(observedLang) ?? currentLocale;
    }
    const text = signatureText[currentLocale];
    if (label.textContent !== text) label.textContent = text;
  };
  const schedule = () => {
    if (!frame) frame = view.requestAnimationFrame(place);
  };
  place();
  // Observe the document, not its initial body: several captured runtimes
  // replace the body/closing markup after opening or switching language.
  const observer = new view.MutationObserver(schedule);
  observer.observe(doc.documentElement, { childList: true, subtree: true });
  const languageObserver = new view.MutationObserver(schedule);
  languageObserver.observe(doc.documentElement, {
    attributes: true,
    attributeFilter: ["lang"],
  });
  return {
    setLocale(next: Locale) {
      currentLocale = next;
      schedule();
    },
    cleanup() {
      observer.disconnect();
      languageObserver.disconnect();
      view.cancelAnimationFrame(frame);
      host.remove();
      style.remove();
      releaseAnchor();
    },
  };
}

/** Public invitation renderers are isolated frames; never brand the app shell. */
export function manageInvitationSignatures(href: string, locale: Locale) {
  if (!href.startsWith("/") || href.startsWith("//")) return () => {};
  const cleanups = new Map<
    HTMLIFrameElement,
    { doc: Document } & ReturnType<typeof installInvitationSignature>
  >();
  const scan = () => {
    for (const [frame, item] of cleanups) {
      if (!frame.isConnected || frame.contentDocument !== item.doc) {
        item.cleanup();
        cleanups.delete(frame);
      }
    }
    for (const frame of document.querySelectorAll("iframe")) {
      try {
        const doc = frame.contentDocument;
        if (
          !doc?.body ||
          !isTemplateDocument(doc.URL, location.origin) ||
          cleanups.has(frame)
        )
          continue;
        cleanups.set(frame, {
          doc,
          ...installInvitationSignature(doc, href, locale),
        });
      } catch {
        /* Ignore unrelated/cross-origin frames. */
      }
    }
  };
  scan();
  const observer = new MutationObserver(scan);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  document.addEventListener("load", scan, true);
  const onLanguage = (event: MessageEvent) => {
    if (
      event.origin !== location.origin ||
      typeof event.data?.type !== "string" ||
      !event.data.type.endsWith(":language")
    )
      return;
    const next = signatureLocale(event.data.locale);
    if (!next) return;
    for (const [frame, item] of cleanups) {
      if (event.source === frame.contentWindow) item.setLocale(next);
    }
  };
  window.addEventListener("message", onLanguage);
  return () => {
    observer.disconnect();
    document.removeEventListener("load", scan, true);
    window.removeEventListener("message", onLanguage);
    for (const item of cleanups.values()) item.cleanup();
    cleanups.clear();
  };
}
