import { useEffect, useState, type RefObject } from "react";

/** Reveal after React commits the destination step/language and any disclosure. */
export function useIssueReveal(root: RefObject<HTMLElement | null>) {
  const [request, setRequest] = useState<{
    path: string;
    message: string;
  } | null>(null);
  useEffect(() => {
    if (!request) return;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
    let target: HTMLElement | undefined;
    let pulsed = false;
    const container = root.current;
    const startingFocus = document.activeElement;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const pulse = () => {
      if (pulsed || !target?.isConnected) return;
      pulsed = true;
      clearTimeout(timer);
      // Focus a wrapper for keyboard/screen-reader continuity, never an input:
      // this neither opens a mobile keyboard nor adds the input's focus ring.
      if (
        document.activeElement === startingFocus ||
        document.activeElement === document.body
      )
        target.focus({ preventScroll: true });
      target.dataset.issueReveal = reduced ? "still" : "pulse";
      cleanupTimer = setTimeout(
        () => target?.removeAttribute("data-issue-reveal"),
        1400,
      );
    };
    frame = requestAnimationFrame(() => {
      target = Array.from(
        container?.querySelectorAll<HTMLElement>("[data-issue-path]") ?? [],
      ).find((element) => element.dataset.issuePath === request.path);
      if (!target) return;
      const disclosure = target
        .closest("section[data-preview-target]")
        ?.querySelector<HTMLButtonElement>("button[aria-controls]");
      if (disclosure?.getAttribute("aria-expanded") === "false")
        disclosure.click();
      frame = requestAnimationFrame(() => {
        if (!target?.isConnected) return;
        container?.addEventListener("scrollend", pulse, { once: true });
        target.scrollIntoView({
          block: "center",
          inline: "nearest",
          behavior: reduced ? "instant" : "smooth",
        });
        // Also handles already-visible fields, which produce no scrollend event.
        timer = setTimeout(pulse, reduced ? 0 : 650);
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      clearTimeout(cleanupTimer);
      container?.removeEventListener("scrollend", pulse);
      target?.removeAttribute("data-issue-reveal");
    };
  }, [request, root]);
  return {
    revealIssue: (path: string, message: string) =>
      setRequest({ path, message }),
    clearIssueReveal: () => setRequest(null),
    issueAnnouncement: request?.message ?? "",
  };
}
