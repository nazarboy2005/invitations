import { useEffect, useRef, type RefObject } from "react";
import { isTemplateDocument } from "../../lib/public-asset";
import { TEMPLATE_READY_EVENT } from "../../templates/observe-template-documents";
import { prepareTemplateOpening } from "../../templates/prepare-template-opening";

export type PreviewTarget =
  "names" | "location" | "gallery" | "music" | "rsvp" | "gift" | "contacts";
const targets: Record<PreviewTarget, string> = {
  names: "#fs-hero-n1, #env-name1, #mp-hero-a, #tv-hero-a, #hero, #home, #invitation, .hero, [data-cloud-castle-hero]",
  location:
    '#fs-venue-name, #env-venue-name, #mp-venue-name, #tv-venue-name, #location, #venue, #map, #address, #event, .location-section, .venue-section, [data-landing-screenshot-id="invite-map"]',
  gallery:
    "#gallery, #photos, #memories, .gallery-section, [data-chorlove-story]",
  music: "#music, #gallery, #hero",
  rsvp: "#env-rsvp-block, #mp-info-rsvp, #tv-info-rsvp, #rsvp, #attendance, #confirmation, .rsvp-section",
  gift: "#gift, #gifts, #wedding-gift, .gift-section, [data-chorlove-gift]",
  contacts: "#contact, #contacts, footer, [data-chorlove-contacts]",
};
const openerSelector =
  "[data-uchrashuv-open], #openInvite, #sk-open, #qg-open, #splash-open, #os-open, #oy-open, #mw-open, #splash.splash[onclick], #fs-open, #env-stage, #mp-open, #tv-open, #open-invitation, #open-prompt, #open-btn, #openBtn, #openEnvelope, #si-opener, [data-gg-source-opening], [data-landing-screenshot-id='invite-envelope']";

/** Operates only on our same-origin preview; never touches the public renderer. */
export function useStudioPreview(
  host: RefObject<HTMLDivElement | null>,
  templateId: string | undefined,
  target: PreviewTarget,
) {
  const openingReady = useRef(new WeakSet<Document>());
  const currentTarget = useRef(target);
  currentTarget.current = target;
  const synchronize = useRef<(() => void) | null>(null);
  useEffect(() => {
    const root = host.current;
    if (!root || !templateId) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const cleanups: Array<() => void> = [];
    const subscribed = new WeakSet<HTMLIFrameElement>();
    const prepared = new WeakMap<Document, PreviewTarget>();
    const updates = new Set<() => void>();
    const preparing = new WeakSet<Document>();
    const visible = () => !!root.clientWidth && !!root.clientHeight &&
      !root.closest('[inert]') && getComputedStyle(root).visibility !== "hidden";
    function decorate(doc: Document) {
      // Source templates own their scroll surfaces inside same-origin frames.
      // Apply editor chrome here so public/catalog renderers keep their styling.
      if (!doc.getElementById("studio-preview-scrollbar")) {
        const style = doc.createElement("style");
        style.id = "studio-preview-scrollbar";
        style.textContent = `
          * { scrollbar-width: thin !important; scrollbar-color: #9b8879 #e9e1d6 !important; }
          @supports selector(::-webkit-scrollbar) {
            * { scrollbar-width: auto !important; scrollbar-color: auto !important; }
            *::-webkit-scrollbar { width: 4px !important; height: 4px !important; }
            *::-webkit-scrollbar-track, *::-webkit-scrollbar-corner { background: #e9e1d6 !important; }
            *::-webkit-scrollbar-thumb { background: #9b8879 !important; border-radius: 999px !important; }
            *::-webkit-scrollbar-thumb:hover { background: #7d6a5c !important; }
          }
        `;
        doc.head.appendChild(style);
        // Keep this frame-owned style across step effects. Removing it during
        // cleanup exposes the native scrollbar until the next scene is ready.
      }
    }
    function prepare(doc: Document) {
      if (!visible()) return;
      decorate(doc);
      if (doc.documentElement.hasAttribute("data-awaiting-data")) return;
      if (doc.documentElement.dataset.studioOpened !== "true") {
        const opener = doc.querySelector<HTMLElement>(openerSelector);
        if (opener) {
          doc.documentElement.dataset.studioOpened = "true";
          opener.click();
          if (templateId === "doira") {
            timers.push(
              setTimeout(() => opener.click(), 450),
              setTimeout(() => opener.click(), 900),
            );
          }
        }
      }
      const scene = doc.querySelector<HTMLElement>(targets[currentTarget.current]);
      if (scene && doc !== document) {
        // scrollIntoView can also move the outer editor page across iframe boundaries.
        // Move only the invitation's own scrolling surface.
        let container = scene.parentElement;
        while (container && container !== doc.documentElement) {
          const overflow =
            doc.defaultView?.getComputedStyle(container).overflowY;
          if (
            (overflow === "auto" || overflow === "scroll") &&
            container.scrollHeight > container.clientHeight
          )
            break;
          container = container.parentElement;
        }
        if (container && container !== doc.documentElement) {
          container.scrollTo({
            top:
              container.scrollTop +
              scene.getBoundingClientRect().top -
              container.getBoundingClientRect().top,
            behavior: "instant",
          });
        } else
          doc.defaultView?.scrollTo({
            top:
              (doc.defaultView?.scrollY ?? 0) +
              scene.getBoundingClientRect().top,
            behavior: "instant",
          });
      } else if (scene && root?.contains(scene))
        root.scrollTop = Math.max(0, scene.offsetTop - root.offsetTop);
    }
    function attach() {
      root?.querySelectorAll<HTMLIFrameElement>("iframe").forEach((frame) => {
        if (subscribed.has(frame)) return;
        subscribed.add(frame);
        const update = () => {
          try {
            const doc = frame.contentDocument;
            if (doc && prepared.get(doc) === currentTarget.current) return;
            if (doc?.head && (isTemplateDocument(doc.URL, location.origin) || frame.hasAttribute("srcdoc")))
              decorate(doc);
          } catch {
            /* Cross-origin frames cannot receive editor styling. */
          }
          timers.push(
            setTimeout(() => {
              try {
                const doc = frame.contentDocument;
                if (
                  !doc ||
                  !visible() ||
                  prepared.get(doc) === currentTarget.current ||
                  (doc.readyState !== "complete" &&
                    doc.documentElement.dataset.fotihaInitialized !== "true") ||
                  !(
                    isTemplateDocument(doc.URL, location.origin) ||
                    frame.hasAttribute("srcdoc")
                  )
                )
                  return;
                if (doc.documentElement.hasAttribute("data-awaiting-data")) return;
                if (!openingReady.current.has(doc)) {
                  if (preparing.has(doc)) return;
                  preparing.add(doc);
                  root.dataset.previewReady = "false";
                  // Use the same opening artwork/font gate as the standalone
                  // preview. Distant media never blocks the invitation opening.
                  cleanups.push(prepareTemplateOpening(doc, () => {
                    openingReady.current.add(doc);
                    if (frame.contentDocument !== doc) return;
                    root.dataset.previewReady = "true";
                    update();
                  }));
                  return;
                }
                root.dataset.previewReady = "true";
                // Ready and load can arrive far apart when distant media is slow.
                // Prepare once so a late load never resets the visitor's scroll.
                prepared.set(doc, currentTarget.current);
                prepare(doc);
                const followUp = setTimeout(() => prepare(doc), 1400);
                timers.push(followUp);
                // Allow source opening transitions to settle, but stop following
                // the editor target as soon as the visitor takes control.
                const stopFollowing = () => clearTimeout(followUp);
                const interactions = [
                  "wheel", "touchstart", "pointerdown", "keydown",
                ];
                interactions.forEach((type) =>
                  doc.addEventListener(type, stopFollowing, {
                    passive: true, capture: true,
                  }),
                );
                cleanups.push(() => {
                  interactions.forEach((type) =>
                    doc.removeEventListener(type, stopFollowing, true),
                  );
                });
              } catch {
                /* Unsupported preview frames remain fully interactive. */
              }
            }, 350),
          );
        };
        frame.addEventListener("load", update);
        frame.addEventListener(TEMPLATE_READY_EVENT, update);
        updates.add(update);
        update();
        cleanups.push(() => {
          frame.removeEventListener("load", update);
          frame.removeEventListener(TEMPLATE_READY_EVENT, update);
        });
      });
    }
    attach();
    synchronize.current = () => updates.forEach((update) => update());
    // Source initialization and opening both need the invitation's own viewport.
    const resizeObserver = new ResizeObserver(() => {
      if (visible()) updates.forEach((update) => update());
    });
    resizeObserver.observe(root);
    // Native renderers use the same explicit invitation-opening controls.
    const nativeOpener = root.querySelector<HTMLElement>(openerSelector);
    if (nativeOpener && !root.querySelector("iframe")) nativeOpener.click();
    const observer = new MutationObserver(attach);
    observer.observe(root, { childList: true, subtree: true });
    const visibilityObserver = new MutationObserver(() => {
      if (visible()) updates.forEach((update) => update());
    });
    if (root.parentElement) visibilityObserver.observe(root.parentElement, {
      attributes: true, attributeFilter: ["class", "inert", "aria-hidden"],
    });
    return () => {
      synchronize.current = null;
      visibilityObserver.disconnect();
      resizeObserver.disconnect();
      observer.disconnect();
      timers.forEach(clearTimeout);
      cleanups.forEach((cleanup) => cleanup());
    };
  }, [host, templateId]);
  // Section changes only move the existing preview. Keep its image lookahead
  // and opening readiness subscriptions alive for the document's lifetime.
  useEffect(() => { synchronize.current?.(); }, [target]);
}
