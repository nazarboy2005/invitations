import type { SessionResponse } from "@taklifnoma/contracts";

const pending = new Map<string, Promise<SessionResponse>>();

/** Share only in-flight work; never cache roles or persist Telegram launch data. */
export function loadClientSession(initData = ""): Promise<SessionResponse> {
  const existing = pending.get(initData);
  if (existing) return existing;
  const request = resolveSession(initData).finally(() => {
    if (pending.get(initData) === request) pending.delete(initData);
  });
  pending.set(initData, request);
  return request;
}

/** A committed action must not reuse an account response started before it. */
export async function refreshClientSession(
  initData = "",
): Promise<SessionResponse> {
  const previous = pending.get(initData);
  if (previous) await previous.catch(() => {});
  return loadClientSession(initData);
}

async function readSession(): Promise<SessionResponse> {
  const response = await fetch("/api/auth/session", {
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new Error("Hisobingizni tekshirib bo‘lmadi. Qayta urinib ko‘ring.");
  const session: SessionResponse = await response.json();
  if (typeof window !== "undefined")
    window.dispatchEvent(
      new CustomEvent("session-changed", {
        detail: {
          userId: session.user?.id ?? null,
          hasUnseenCompletion: session.hasUnseenCompletion === true,
          hasPendingPayment: session.hasPendingPayment === true,
        },
      }),
    );
  return session;
}

async function resolveSession(initData: string): Promise<SessionResponse> {
  if (!initData) return readSession();
  // The server binds the signed launch to the session, including account switches.
  // Reusing an unrelated browser cookie here would select the wrong account.
  const exchange = await fetch("/api/auth/telegram/mini-app", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ initData }),
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (exchange.status === 403) return { user: null, configured: true };
  // Another tab may already have exchanged this launch. Trust only its resulting
  // server session, never launch metadata or an unverified identity in the browser.
  if (exchange.ok || exchange.status === 409) {
    const verified = await readSession();
    if (verified.user) return verified;
  }
  throw new Error(
    "Telegram hisobingizni tekshirib bo‘lmadi. Mini App’ni qayta oching.",
  );
}

/** Opaque signed data only. User/role claims are never decoded or trusted here. */
export function telegramLaunchData(
  sdkData: string | undefined,
  hash: string,
): string {
  if (sdkData) return sdkData;
  const value =
    new URLSearchParams(hash.replace(/^#/, "")).get("tgWebAppData") ?? "";
  return value.length <= 16384 ? value : "";
}

export function currentTelegramLaunchData(): string {
  try {
    if (window.sessionStorage.getItem("taklifnoma:manual-signout") === "1")
      return "";
  } catch {
    /* Telegram launch data can still be used when storage is unavailable. */
  }
  return telegramLaunchData(
    window.Telegram?.WebApp?.initData,
    window.location.hash,
  );
}
