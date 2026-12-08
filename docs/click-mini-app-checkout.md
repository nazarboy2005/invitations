# Click checkout handoff (2026-10-28)

> Historical handoff investigation. The current flow is documented in
> [PAYMENTS.md](PAYMENTS.md): Studio opens the existing checkout externally;
> all return links and site-wide completion recovery now use Taklifnomalarim
> with a server-acknowledged popup. The separate status page and browser-storage
> recovery described below have been replaced.

## Code finding and fix

The studio previously called `window.location.assign(order.checkoutUrl)` after
asynchronous save/publish/checkout requests. The payment return page's
“Click orqali davom etish” was an ordinary same-tab anchor. Both keep the Click
page in the Mini App document's browsing context. There was no payment iframe or
router handoff to an external browser. These paths are consistent with the
reported Android `ERR_UNKNOWN_URL_SCHEME` when Click subsequently opens its app;
the native failure itself was not reproduced in this session.

The studio now opens `/payment/return?order=<original-order-id>` after preparing
the payment. The backend already persists the Nodze payment ID, checkout URL and
order association. The page reads only that owned order and its invitation.
It has no account-wide order selector. An inaccessible order fails without
substituting another invitation; an older valid attempt resolves the current
attempt for the same invitation. The selected ID persists in the URL and
account-scoped local storage.

An explicit fresh tap calls `Telegram.WebApp.openLink(checkoutUrl)` synchronously
inside Telegram. The SDK's mere presence outside Telegram is insufficient to
select this path; launch data or a known SDK platform identifies the Mini App.
Missing/unsupported/throwing SDKs show recovery instructions. Outside Telegram,
the button opens a normal new browser tab. A new tab or successful SDK call does
not prove an external browser or Click app opened.

HTTPS validation preserves the provider URL's exact original string; no Click
scheme, intent URL or additional checkout parameters are constructed. Opening,
copying and retrying the launch make no create-payment request. The existing
backend status verification, idempotency and signed webhook fulfillment remain
authoritative. Focus/visibility return and the manual refresh action retrieve
the same order's backend status.

Recovery instructions are available under “Click ochilmayaptimi?”: use the Telegram browser menu's
external-browser action where available, or copy this same checkout URL into
Chrome. Clipboard denial reveals a selectable read-only URL. If Click is absent,
install it and reopen the same URL, or use an available alternative on Click's
page. Return to Taklifnoma and refresh status without creating another payment.
The frontend cannot detect or promise native app-launch success.

SDK reference: [Telegram WebApp.openLink](https://core.telegram.org/bots/webapps#initializing-mini-apps)
requires a user interaction. Browser choice remains subject to the Telegram
client/version and user settings.

## Verification actually performed

- Five new focused checkout tests: synchronous exact-URL SDK dispatch; launch
  fragment/platform detection; missing/old/throwing SDK recovery without internal
  navigation; ordinary-browser fallback; rejection of custom schemes/HTTP/credentials.
- Existing payment unit/database integration suite: 15/15 pass, with mocked
  provider requests and disposable database fixtures. Covers duplicate checkout,
  lost responses/idempotency, signed/deduplicated success, stale/mismatched events,
  status reconciliation, correction after publication failure, explicit retry
  after cancellation and unchanged URL validation.
- Existing local HTTP lifecycle integration: 1/1 pass against a loopback Nodze
  stub; return parameters cannot forge success, verified webhook publishes once.
- New desktop headless Chrome browser QA: 1/1 pass, covering three modes
  (mocked Telegram bridge, unavailable bridge, ordinary browser). At 390×844,
  checks no automatic launch, active user gesture, exact URL dispatch, throwing
  bridge recovery, clipboard-denied manual copy, original order selection after
  reload with storage unavailable, manual status refresh, no checkout creation,
  no page errors or horizontal overflow. All payment responses and native
  dispatches are mocked; this is not an Android emulator or physical device test.
- Web TypeScript check and scoped diff whitespace checks pass.

Run the browser check with `node --import tsx --test tests/payment-checkout.browser.mjs`.
Install/provide Playwright and Chrome; `PLAYWRIGHT_MODULE_PATH` can point to an
existing Playwright package. It starts an isolated local Next server on port
3103, disables database/provider credentials, intercepts payment APIs, blocks
external requests and restores Next-generated project files afterward.

No real Nodze/Click payment was created. No external deployment was performed.

## Android checks still required

No Android device connection or Android control tool was available in this
session. None of these device checks has been performed by the agent:

1. With an existing test order, record its order/payment IDs. Open the exact same
   checkout URL via the new Mini App button and directly in Android Chrome.
   Record device, Android/Telegram/Chrome/Click versions and Telegram browser settings.
2. With Click installed, tap “Открыть в приложении” in both paths and verify
   the intended app opens. Test Telegram's embedded-browser setting as well.
3. Test with Click unavailable or app launch blocked. Verify the external-browser
   instructions and copy/manual-copy recovery, and reopen the same URL without
   producing another order/payment ID. Menu labels vary by client language/version.
4. Return to the still-open Mini App; verify the original order is selected after
   focus/reload and “Holatni tekshirish” works. Opening/returning alone must leave
   it pending. A deliberate, separately authorized test payment must confirm only
   after verified backend status, preserving the same order/payment association.

The user's earlier manual observation that the Nodze test page opens Click
successfully is context supplied by the user, not a device test performed here.

## Returning from Click without another browser login

The user subsequently confirmed the opening fix works in their manual use and
reported that Click's Continue opens a browser without the Mini App session.
Keep Nodze's **successUrl and cancelUrl unchanged**, both exactly
`https://<APP_URL-host>/payment/return`. Do not substitute a `t.me` URL or add
per-order query strings to the registered provider return URL.

The public return page now offers **Telegram’da davom etish**. A read-only
Telegram `getMe` check found `has_main_web_app=false` for the configured bot
at the time of that check. The active bot is now
[`Fotiha_Taklifnoma_bot`](https://t.me/Fotiha_Taklifnoma_bot); see
[bot setup](telegram-bot-setup.md). The default link opens the configured bot
without sending another `/start` command.
The verified-payment confirmation and real invitation link arrive automatically
in that chat. Legacy `payment_return` commands remain supported and now display
the actual owned order's result using the same formatted message. They do not
fabricate success or silently fall back from an explicit unknown order.
The message's management button opens the real Mini App. No new phone sharing
or interactive login confirmation is needed for an existing eligible account;
the fresh signed launch is verified by the existing server authentication
endpoint first. Suspended accounts, invalid launches and accounts without
completed phone onboarding still fail the existing checks. Ordinary browser
sign-in remains available as a fallback.

The Mini App reads private payment data only after verified session resolution.
It restores the account's last selected order from an account-scoped local-storage
ID, provided it matches an owned backend record. Without a hint, the return page
directs the creator to “Taklifnomalarim” to choose an invitation. It never loads
an arbitrary recent order or offers an order selector. The neutral external return
cannot identify a specific transaction by itself when no remembered context survives.
IDs are navigation hints, never login
credentials or payment confirmation. No session cookies or signed Telegram
launch data are passed through Click or placed in return links.

The payment page identifies the invitation by actual names, date, design and
server-provided price. Unpaid invitations offer “To‘lov qilish”; pending ones
resume the existing Click URL. Paid drafts show “To‘langan” and a direct
“Nashrni yakunlash” editor action without payment/status controls. Published
invitations show open/copy actions. Dashboard cards receive a latest-payment
summary for each invitation, including those outside the old 20-order history
limit; browser-only edits return to the editor before checkout.

Invitation-scoped UI verification: 15 payment/navigation/handoff unit checks,
10 disposable-database payment checks, the loopback-provider HTTP lifecycle,
and mocked Chrome browser QA pass. Browser coverage includes 1440px, 390px and
320px widths; unpaid checkout creation, pending resume, paid correction,
publication sharing, failed/refunded states, invalid links, no-context returns,
per-invitation dashboard actions, storage denial and authenticated Telegram
return. Screenshots were reviewed for desktop and phone layouts. No real charge
or application deployment was performed.

Optional one-tap Main Mini App setup:

1. In BotFather, select this bot and configure/enable its **Main Mini App** with
   the canonical HTTPS `APP_URL` (currently the approved live site is
   `https://fotiha.uz`). This differs from its existing menu button.
2. Set server configuration `TELEGRAM_MAIN_MINI_APP_ENABLED=true` and redeploy
   the new code. The return action then uses `?startapp=payment_return`.
3. Verify on Android that the link opens the configured Mini App and reaches
   payment status. Keep the flag false until the Main Mini App is enabled.

Direct launch destinations are restricted to payment status, optionally an order
UUID. They are handled after verified authentication and before the default
admin redirect. The launch destination is consumed only on document entry so
later home/dashboard navigation does not bounce back into payment status.
Neither mode changes Nodze or Click configuration or creates another payment.

Follow-up checks: focused navigation/auth/checkout tests (16/16), the mocked
desktop Chrome return flow, and the disposable bot-entry integration cover the
new behavior. The browser check includes an anonymous external return, fresh
Telegram identity verification before private data, persistent owned-order
selection, explicit admin payment routing, leaving the payment page, and
rejecting invalid launch data despite a previously authenticated browser account.
All Telegram messages in integration tests are stubbed. Physical Android/Click
return behavior and BotFather Main Mini App configuration remain unverified;
no external deployment or real payment was performed.

## Automatic formatted payment confirmations

Verified success queues a `payment-confirmation` job in the same transaction as
payment/publication changes. The existing `jobs` table is reused; no migration
is required. A published invitation receives a concise HTML confirmation with
actual host names, template, exact order amount, visible/clickable public URL,
an invitation button and a Mini App management button. Dynamic text is escaped;
no sample names, session data or guest tokens appear in it.

If payment is verified but publication needs correction, the first message
acknowledges receipt and tells the owner to finish publication without paying
again. Successful correction queues the invitation link. If correction finishes
before delivery, the ready message replaces the obsolete incomplete message.
Pending, failed and unverified payments never get success messages or public URLs.

Webhook, checkout, status refresh and publication routes dispatch only their
own order/invitation jobs using Next's post-response `after` hook, after commit.
Duplicate webhooks do not enqueue another receipt. Concurrent workers use job
row claims; delivery failure cannot roll back a payment or publication. The
existing cron-secret-protected `/api/internal/payments` endpoint recovers queued
jobs as part of reconciliation; keep its scheduled caller configured for retries.
Known rate-limit rejections retry with the supplied delay. Ambiguous network or
crashed sends remain `uncertain` and are not automatically duplicated. Blocked,
disconnected or suspended recipients are skipped/failed as appropriate.
An owner can still explicitly request status through a legacy return command.

Verification uses mocked Telegram/provider requests and disposable database
fixtures: formatted success and escaped data; no false pending success; paid
publication correction and subsequent link; duplicate verification/concurrent
delivery; explicit unknown orders; retry, ambiguous/crashed delivery and suspended
recipients. No actual Telegram message or real provider payment was sent by the
agent. Live Android message display, link handling and production delivery still
need a post-deployment check.
