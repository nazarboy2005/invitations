export type TelegramDelivery =
  | { state: "sent" }
  | { state: "retry"; after: number }
  | { state: "failed" }
  | { state: "uncertain" };

export const escapeTelegramHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

/** A timeout can follow acceptance. Only explicit Telegram rejections may retry. */
export async function sendTelegramRequest(
  method: "sendMessage" | "sendPhoto",
  body: BodyInit,
  headers?: HeadersInit,
): Promise<TelegramDelivery> {
  try {
    const response = await fetch(
      `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`,
      { method: "POST", headers, body, signal: AbortSignal.timeout(15000) },
    );
    const result = (await response.json()) as {
      ok?: boolean;
      result?: { message_id?: number };
      error_code?: number;
      parameters?: { retry_after?: number };
    };
    if (
      response.ok &&
      result.ok &&
      Number.isSafeInteger(result.result?.message_id)
    )
      return { state: "sent" };
    if (
      result.ok === false &&
      (result.error_code === 429 || response.status === 429)
    )
      return {
        state: "retry",
        after: Math.min(
          86400,
          Math.max(1, Number(result.parameters?.retry_after) || 60),
        ),
      };
    if (result.ok === false && (result.error_code ?? response.status) >= 500)
      return { state: "retry", after: 60 };
    if (result.ok === false) return { state: "failed" };
  } catch {
    /* Acceptance is unknown; never blindly repeat a send. */
  }
  return { state: "uncertain" };
}
