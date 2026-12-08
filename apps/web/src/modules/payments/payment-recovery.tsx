"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { SessionResponse } from "@taklifnoma/contracts";
import {
  currentTelegramLaunchData,
  loadClientSession,
  refreshClientSession,
} from "@/modules/session/client-session";
import type {
  PaymentCompletion,
  PaymentCompletionClaim,
  PaymentRecoveryRequest,
} from "@taklifnoma/contracts/payment";

// Ordinary browsing does not download the dialog's account UI and image helpers.
const CompletionDialog = dynamic(() =>
  import("./payment-completion-dialog").then(
    (module) => module.PaymentCompletionDialog,
  ),
);

type AccountNotice = {
  userId: string | null;
  hasUnseenCompletion: boolean;
  hasPendingPayment?: boolean;
};
type RecoveryResult = { accountId: string; hasUnseenCompletion: boolean };
class RecoveryError extends Error {
  constructor(readonly status: number) {
    super("Completion unavailable");
  }
}
async function recoveryRequest<T>(
  body: PaymentRecoveryRequest,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch("/api/payments/recovery", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal,
    keepalive: !signal,
  });
  if (!response.ok) throw new RecoveryError(response.status);
  return response.json();
}

/** Account hints trigger at most one targeted recovery per identity/document. */
export function PaymentRecovery() {
  const pathname = usePathname();
  const router = useRouter();
  const path = useRef(pathname);
  path.current = pathname;
  const [notice, setNotice] = useState<AccountNotice>({
    userId: null,
    hasUnseenCompletion: false,
  });
  const account = useRef<string | null>(null);
  const [completion, setCompletion] = useState<PaymentCompletion | null>(null);
  const [shown, setShown] = useState<PaymentCompletion[]>([]);
  const generation = useRef(0);
  const bootstrapped = useRef(false);
  const verifiedLaunch = useRef("");
  const recoveries = useRef(new Map<string, Promise<RecoveryResult>>());
  const appliedRecoveries = useRef(new Set<string>());

  useEffect(() => {
    if (window.top !== window.self) return;
    let stopped = false;
    const launchData = () =>
      path.current.startsWith("/admin") ? "" : currentTelegramLaunchData();
    function accept(value: AccountNotice) {
      if (account.current !== value.userId) {
        setCompletion(null);
        setShown([]);
      }
      account.current = value.userId;
      setNotice((current) =>
        current.userId === value.userId &&
        current.hasUnseenCompletion === value.hasUnseenCompletion &&
        current.hasPendingPayment === value.hasPendingPayment
          ? current
          : value,
      );
    }
    async function bootstrap(fresh = false) {
      const version = ++generation.current;
      const initData = launchData();
      // A changed signed launch must verify before any old browser account is used.
      if (!bootstrapped.current || verifiedLaunch.current !== initData) {
        bootstrapped.current = false;
        accept({ userId: null, hasUnseenCompletion: false });
      }
      try {
        const session: SessionResponse = await (fresh
          ? refreshClientSession(initData)
          : loadClientSession(initData));
        if (
          stopped ||
          version !== generation.current ||
          initData !== launchData()
        )
          return;
        verifiedLaunch.current = initData;
        bootstrapped.current = !initData || !!session.user;
        accept({
          userId: session.user?.id ?? null,
          hasUnseenCompletion: session.hasUnseenCompletion === true,
          hasPendingPayment: session.hasPendingPayment === true,
        });
      } catch {
        if (!stopped && version === generation.current) {
          bootstrapped.current = false;
          accept({ userId: null, hasUnseenCompletion: false });
        }
      }
    }
    const sessionChanged = (event: Event) => {
      const detail = (event as CustomEvent<Partial<AccountNotice>>).detail;
      if (!detail || !("userId" in detail)) return;
      if (!detail.userId) {
        if (bootstrapped.current) ++generation.current;
        accept({ userId: null, hasUnseenCompletion: false });
        return;
      }
      if (!bootstrapped.current || verifiedLaunch.current !== launchData())
        return;
      if (
        detail.userId === account.current &&
        typeof detail.hasUnseenCompletion !== "boolean" &&
        typeof detail.hasPendingPayment !== "boolean"
      )
        return;
      accept({
        userId: detail.userId,
        hasUnseenCompletion: detail.hasUnseenCompletion === true,
        hasPendingPayment: detail.hasPendingPayment === true,
      });
    };
    const launchChanged = () => {
      if (verifiedLaunch.current !== launchData()) void bootstrap();
    };
    // Explicit local completion already has a server outcome. Refresh its account hint once.
    const completed = () => void bootstrap(true);
    window.addEventListener("session-changed", sessionChanged);
    window.addEventListener("taklifnoma:telegram-ready", launchChanged);
    window.addEventListener("hashchange", launchChanged);
    window.addEventListener("fotiha:completion-ready", completed);
    void bootstrap();
    return () => {
      stopped = true;
      ++generation.current;
      window.removeEventListener("session-changed", sessionChanged);
      window.removeEventListener("taklifnoma:telegram-ready", launchChanged);
      window.removeEventListener("hashchange", launchChanged);
      window.removeEventListener("fotiha:completion-ready", completed);
    };
  }, []);

  useEffect(() => {
    if (pathname !== "/dashboard") return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("payment_return")) return;
    url.searchParams.delete("payment_return");
    url.searchParams.delete("order");
    window.history.replaceState(
      window.history.state,
      "",
      url.pathname + url.search + url.hash,
    );
  }, [pathname]);

  useEffect(() => {
    const ownerId = notice.userId;
    if (
      window.top !== window.self ||
      !ownerId ||
      !notice.hasPendingPayment ||
      completion ||
      shown.length ||
      appliedRecoveries.current.has(ownerId)
    )
      return;
    let stopped = false;
    let busy = false;
    async function recover() {
      if (stopped || busy || document.hidden) return;
      busy = true;
      const version = generation.current;
      try {
        // Share one request across effect remounts, session hints and soft navigation.
        let request = recoveries.current.get(ownerId!);
        if (!request) {
          request = recoveryRequest<RecoveryResult>({ action: "recover" });
          recoveries.current.set(ownerId!, request);
        }
        const result = await request;
        if (
          generation.current !== version ||
          account.current !== ownerId ||
          result.accountId !== ownerId
        )
          return;
        if (appliedRecoveries.current.has(ownerId!)) return;
        appliedRecoveries.current.add(ownerId!);
        setNotice((current) => ({
          userId: ownerId,
          hasUnseenCompletion:
            current.hasUnseenCompletion || result.hasUnseenCompletion === true,
        }));
      } catch {
        // No retry timer. The original order remains recoverable on a later visit.
      }
    }
    void recover();
    document.addEventListener("visibilitychange", recover);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", recover);
    };
  }, [notice.userId, notice.hasPendingPayment, completion, shown.length]);

  useEffect(() => {
    if (
      window.top !== window.self ||
      !notice.userId ||
      !notice.hasUnseenCompletion ||
      completion ||
      shown.length
    )
      return;
    const controller = new AbortController();
    const ownerId = notice.userId;
    let busy = false;
    const claim = async () => {
      if (document.hidden || controller.signal.aborted || busy) return;
      busy = true;
      try {
        const result = await recoveryRequest<PaymentCompletionClaim>(
          { action: "claim" },
          controller.signal,
        );
        if (
          controller.signal.aborted ||
          account.current !== ownerId ||
          result.accountId !== ownerId
        )
          return;
        if (!result.completion) {
          // Another tab may hold the claim. Retry only on a later account response/visit.
          setNotice({ userId: ownerId, hasUnseenCompletion: false });
          return;
        }
        setCompletion(result.completion);
        if (path.current !== "/dashboard")
          router.replace("/dashboard" + window.location.hash);
        else window.dispatchEvent(new Event("taklifnoma:session-changed"));
      } catch {
        // No discovery retry loop: a later visit or explicit completion can try again.
        if (!controller.signal.aborted && account.current === ownerId)
          setNotice({ userId: ownerId, hasUnseenCompletion: false });
      }
    };
    void claim();
    document.addEventListener("visibilitychange", claim);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", claim);
    };
    // Keep a claim alive through client navigation in this persistent root.
  }, [notice, completion, router, shown.length]);

  // Leaving a displayed dialog must not reopen it on client-side back navigation.
  const previousPath = useRef(pathname);
  useEffect(() => {
    if (previousPath.current === "/dashboard" && pathname !== "/dashboard")
      setCompletion(null);
    previousPath.current = pathname;
  }, [pathname]);

  // Acknowledgement delivery retries are bounded and never query payment status.
  useEffect(() => {
    if (!shown.length) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const ownerId = account.current;
    async function acknowledge() {
      if (stopped || account.current !== ownerId) return;
      const done: string[] = [];
      for (const value of shown) {
        try {
          const result = await recoveryRequest<{
            hasUnseenCompletion: boolean;
          }>({ action: "shown", id: value.order.id, token: value.claimToken });
          if (stopped || account.current !== ownerId) return;
          done.push(value.claimToken);
          setNotice({
            userId: ownerId,
            hasUnseenCompletion: result.hasUnseenCompletion === true,
          });
        } catch (error) {
          if (
            error instanceof RecoveryError &&
            [401, 403, 409].includes(error.status)
          )
            done.push(value.claimToken);
        }
      }
      if (stopped || account.current !== ownerId) return;
      if (done.length)
        setShown((queue) =>
          queue.filter((value) => !done.includes(value.claimToken)),
        );
      else if (++attempts < 4)
        timer = setTimeout(
          () => void acknowledge(),
          [1000, 3000, 10000][attempts - 1],
        );
    }
    const online = () => {
      attempts = 0;
      clearTimeout(timer);
      void acknowledge();
    };
    void acknowledge();
    window.addEventListener("online", online);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("online", online);
    };
  }, [shown]);

  const onShown = useCallback(
    (value: PaymentCompletion) =>
      setShown((queue) =>
        queue.some((item) => item.claimToken === value.claimToken)
          ? queue
          : [...queue, value],
      ),
    [],
  );
  return pathname === "/dashboard" && completion ? (
    <CompletionDialog
      completion={completion}
      onShown={onShown}
      onClose={() => setCompletion(null)}
    />
  ) : null;
}
