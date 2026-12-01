"use client";

import { useEffect, useRef, useState } from "react";
import type { Locale } from "@taklifnoma/contracts";
import { installTurnstileFetch } from "@/lib/turnstile-client";

type PlaybackState = {
  source: string;
  started: boolean;
  blocked: boolean;
};

function absoluteUrl(value: string | null | undefined, base: string) {
  if (!value) return "";
  try {
    return new URL(value, base).href;
  } catch {
    return "";
  }
}

function audioUsesSource(audio: HTMLAudioElement, expectedSource: string) {
  const doc = audio.ownerDocument;
  const candidates = [
    audio.getAttribute("src"),
    ...Array.from(audio.querySelectorAll("source[src]"), (source) =>
      source.getAttribute("src"),
    ),
  ];
  return candidates.some(
    (candidate) => absoluteUrl(candidate, doc.baseURI) === expectedSource,
  );
}

function manageInvitationAudio(doc: Document, expectedSource: string) {
  const states = new WeakMap<HTMLAudioElement, PlaybackState>();
  const AudioElement = doc.defaultView?.HTMLAudioElement;
  const SourceElement = doc.defaultView?.HTMLSourceElement;
  const Element = doc.defaultView?.Element;
  const tryPlay = (audio: HTMLAudioElement, fromGesture = false) => {
    if (!audioUsesSource(audio, expectedSource)) return;
    audio.loop = true;
    const source = expectedSource;
    let state = states.get(audio);
    if (!state || state.source !== source) {
      state = { source, started: !audio.paused, blocked: false };
      states.set(audio, state);
    }
    if (state.started || (!fromGesture && state.blocked)) return;
    if (!audio.paused) {
      state.started = true;
      return;
    }
    try {
      const result = audio.play();
      state.blocked = false;
      void result.then(
        () => {
          state!.started = true;
          state!.blocked = false;
        },
        () => {
          state!.blocked = true;
        },
      );
    } catch {
      state.blocked = true;
    }
  };

  const scan = () => {
    for (const audio of doc.querySelectorAll("audio")) tryPlay(audio);
  };

  scan();
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === "attributes") {
        const target = mutation.target;
        const audio =
          AudioElement && target instanceof AudioElement
            ? target
            : SourceElement && target instanceof SourceElement
              ? target.closest("audio")
              : null;
        if (audio) tryPlay(audio);
      }
      if (mutation.type === "childList") {
        for (const node of mutation.addedNodes) {
          if (!Element || !(node instanceof Element)) continue;
          if (AudioElement && node instanceof AudioElement) tryPlay(node);
          for (const audio of node.querySelectorAll("audio")) tryPlay(audio);
          const parentAudio = node.closest("audio");
          if (parentAudio) tryPlay(parentAudio);
        }
      }
    }
  });
  observer.observe(doc.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["src"],
  });

  const retryBlocked = () => {
    for (const audio of doc.querySelectorAll("audio")) {
      if (states.get(audio)?.blocked) tryPlay(audio, true);
    }
  };
  // When a browser blocks audible autoplay, retry on the guest's first normal
  // interaction. Once playback succeeds, this path never restarts a paused track.
  doc.addEventListener("click", retryBlocked);

  const playing = (event: Event) => {
    const audio = event.target;
    if (
      !AudioElement ||
      !(audio instanceof AudioElement) ||
      !audioUsesSource(audio, expectedSource)
    )
      return;
    const state = states.get(audio);
    if (state) {
      state.started = true;
      state.blocked = false;
    }
  };
  doc.addEventListener("playing", playing, true);

  return () => {
    observer.disconnect();
    doc.removeEventListener("click", retryBlocked);
    doc.removeEventListener("playing", playing, true);
  };
}

function manageInvitationFrames(expectedSource: string) {
  const cleanups = new Map<HTMLIFrameElement, () => void>();
  const scan = () => {
    for (const frame of document.querySelectorAll("iframe")) {
      if (cleanups.has(frame)) continue;
      try {
        const doc = frame.contentDocument;
        if (doc?.documentElement) {
          cleanups.set(frame, manageInvitationAudio(doc, expectedSource));
        }
      } catch {
        // Invitation template frames are same-origin; ignore any unrelated frame.
      }
    }
  };
  scan();
  const observer = new MutationObserver(scan);
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
  });
  const onLoad = (event: Event) => {
    const frame = event.target;
    if (frame instanceof HTMLIFrameElement) {
      cleanups.get(frame)?.();
      cleanups.delete(frame);
      scan();
    }
  };
  document.addEventListener("load", onLoad, true);
  return () => {
    observer.disconnect();
    document.removeEventListener("load", onLoad, true);
    for (const cleanup of cleanups.values()) cleanup();
    cleanups.clear();
  };
}

function installInvitationSignature(doc: Document, href: string, label: string) {
  if (!doc.body || !doc.head) return () => {};
  const existing = doc.querySelector<HTMLElement>("[data-fotiha-brand-signature]");
  if (existing) return () => {};
  const style = doc.createElement("style");
  style.dataset.fotihaBrandSignatureStyle = "";
  style.textContent = `
    [data-fotiha-brand-signature] {
      display:flex; align-items:center; justify-content:center;
      box-sizing:border-box; padding:0 12px;
      position:static !important; inset:auto !important;
      background:transparent; pointer-events:none;
    }
    [data-fotiha-brand-signature][hidden] { display:none !important; }
    [data-fotiha-brand-signature] a {
      display:inline-flex; min-height:24px; align-items:center; justify-content:center;
      gap:5px; box-sizing:border-box; padding:3px 8px; border:1px solid rgba(255,255,255,.24);
      border-radius:999px; color:#fff; background:rgba(22,19,21,.28);
      box-shadow:0 1px 7px rgba(0,0,0,.12); backdrop-filter:blur(6px);
      -webkit-backdrop-filter:blur(6px); font:500 11px/1.2 Arial,"Segoe UI",sans-serif;
      letter-spacing:.01em; text-shadow:0 1px 3px rgba(0,0,0,.4); text-decoration:none;
      pointer-events:auto;
    }
    [data-fotiha-brand-signature] a:focus-visible { outline:2px solid #fff; outline-offset:3px; }
    [data-fotiha-brand-signature] svg { flex:none; }
  `;
  doc.head.append(style);
  const host = doc.createElement("div");
  host.dataset.fotihaBrandSignature = "";
  const link = doc.createElement("a");
  link.href = href;
  link.target = "_top";
  link.referrerPolicy = "same-origin";
  const icon = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [attribute, value] of Object.entries({ width: "12", height: "12", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) icon.setAttribute(attribute, value);
  const heart = doc.createElementNS("http://www.w3.org/2000/svg", "path");
  heart.setAttribute("d", "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z");
  icon.append(heart);
  const text = doc.createElement("span");
  text.textContent = label;
  link.append(icon, text);
  host.append(link);

  const waitingForOpen = () => {
    if (doc.documentElement.classList.contains("is-locked") || doc.body.classList.contains("is-locked"))
      return true;
    const width = doc.defaultView?.innerWidth ?? 0;
    const height = doc.defaultView?.innerHeight ?? 0;
    const selector = '[class*="intro"],[class*="splash"],[class*="gate"],[class*="envelope"],[data-landing-screenshot-id],[data-invitation-gate],[data-open-invitation]';
    for (const overlay of doc.querySelectorAll<HTMLElement>(selector)) {
      const view = doc.defaultView;
      if (!view) continue;
      const style = view.getComputedStyle(overlay);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) < 0.05)
        continue;
      if (style.position !== "fixed" && style.position !== "absolute") continue;
      const rect = overlay.getBoundingClientRect();
      if (rect.width < width * 0.9 || rect.height < height * 0.8 || rect.top > 4 || rect.left > 4)
        continue;
      if (overlay.matches("button,[role='button'],[onclick]") || overlay.querySelector("button,[role='button'],[onclick]"))
        return true;
    }
    return false;
  };

  const findRoot = () => {
    const main = doc.querySelector<HTMLElement>("main");
    const sections = main?.querySelectorAll<HTMLElement>("section");
    return (sections?.item(sections.length - 1) as HTMLElement | null) ?? main ?? doc.body;
  };
  const place = () => {
    if (!doc.body) return;
    const root = findRoot();
    if (host.parentElement !== root || root.lastElementChild !== host) root.append(host);
    host.hidden = waitingForOpen();
  };
  place();
  const observer = new MutationObserver(place);
  observer.observe(doc.body, { childList: true, subtree: true });
  const gateTimer = doc.defaultView?.setInterval(() => {
    host.hidden = waitingForOpen();
    if (!host.hidden) doc.defaultView?.clearInterval(gateTimer);
  }, 150);
  return () => {
    observer.disconnect();
    if (gateTimer !== undefined) doc.defaultView?.clearInterval(gateTimer);
    host.remove();
    style.remove();
  };
}

function manageInvitationSignatures(href: string, label: string) {
  if (!href.startsWith("/")) return () => {};
  const cleanups = new Map<HTMLIFrameElement, { doc: Document; cleanup: () => void }>();
  let directCleanup: (() => void) | undefined;
  const scan = () => {
    let hasTemplateFrame = false;
    for (const frame of document.querySelectorAll("iframe")) {
      try {
        const doc = frame.contentDocument;
        const documentUrl = doc?.URL && doc.URL !== "about:blank" ? doc.URL : frame.src;
        const url = new URL(documentUrl, location.href);
        if (url.origin !== location.origin || !url.pathname.startsWith("/templates/")) continue;
        hasTemplateFrame = true;
        if (!doc?.body) continue;
        const current = cleanups.get(frame);
        if (current?.doc === doc && doc.querySelector("[data-fotiha-brand-signature]"))
          continue;
        current?.cleanup();
        cleanups.set(frame, {
          doc,
          cleanup: installInvitationSignature(doc, href, label),
        });
      } catch { /* Ignore non-template or cross-origin frames. */ }
    }
    if (hasTemplateFrame) {
      directCleanup?.();
      directCleanup = undefined;
    } else if (!directCleanup) {
      directCleanup = installInvitationSignature(document, href, label);
    }
  };
  scan();
  const observer = new MutationObserver(scan);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  // Some captured template runtimes replace their document body after opening
  // the invitation. The parent cannot observe mutations inside a replaced body.
  const timer = window.setInterval(scan, 750);
  const onLoad = (event: Event) => {
    const frame = event.target;
    if (!(frame instanceof HTMLIFrameElement)) return;
    cleanups.get(frame)?.cleanup();
    cleanups.delete(frame);
    scan();
  };
  document.addEventListener("load", onLoad, true);
  return () => {
    observer.disconnect();
    window.clearInterval(timer);
    document.removeEventListener("load", onLoad, true);
    directCleanup?.();
    for (const item of cleanups.values()) item.cleanup();
    cleanups.clear();
  };
}

export function InvitationMusicAutoplay({ musicUrl }: { musicUrl?: string }) {
  useEffect(() => {
    if (!musicUrl) return;
    const source = absoluteUrl(musicUrl, window.location.href);
    const cleanupPage = manageInvitationAudio(document, source);
    const cleanupFrames = manageInvitationFrames(source);
    return () => {
      cleanupPage();
      cleanupFrames();
    };
  }, [musicUrl]);

  return null;
}

export function InvitationViewTracker({
  invitationId,
  brandHref,
  locale,
  musicUrl,
}: {
  invitationId: string;
  brandHref: string;
  locale: Locale;
  musicUrl?: string;
}) {
  const sent = useRef(false);
  const [framesReady, setFramesReady] = useState(false);

  useEffect(() => setFramesReady(true), []);

  useEffect(() => installTurnstileFetch(window, window.location.href), []);

  useEffect(() => {
    const visitorState: {
      invitationId: string;
      guestToken: string;
      state?: unknown;
    } = {
      invitationId,
      guestToken: new URLSearchParams(window.location.search).get("g") ?? "",
    };
    (window as Window & { __fotihaVisitorState?: typeof visitorState }).__fotihaVisitorState = visitorState;
    const stateUrl = `/api/public/invitations/${encodeURIComponent(invitationId)}/visitor-state${visitorState.guestToken ? `?guestToken=${encodeURIComponent(visitorState.guestToken)}` : ""}`;
    void fetch(stateUrl, { credentials: "same-origin", cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((state) => { if (state) visitorState.state = state; })
      .catch(() => {});
    if (sent.current) return;
    sent.current = true;
    void fetch(
      `/api/public/invitations/${encodeURIComponent(invitationId)}/view`,
      {
        method: "POST",
        cache: "no-store",
        keepalive: true,
      },
    ).catch(() => {
      // A view metric must never interfere with opening the invitation.
    });
  }, [invitationId]);

  useEffect(() => {
    if (!framesReady) return;
    const cleanup = manageInvitationSignatures(brandHref, signatureText[locale]);
    return cleanup;
  }, [brandHref, framesReady, locale]);

  return (
    <>
      <InvitationMusicAutoplay musicUrl={musicUrl} />
    </>
  );
}

const signatureText: Record<Locale, string> = {
  "uz-Latn": "Fotiha.uz bilan yaratildi",
  "uz-Cyrl": "Fotiha.uz билан яратилди",
  en: "Created with Fotiha.uz",
  ru: "Создано с Fotiha.uz",
};
