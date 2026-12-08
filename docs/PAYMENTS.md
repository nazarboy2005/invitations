# Invitation payments through Nodze

The customer selects a design, edits, authenticates with Telegram, saves, and
presses **To‘lash va nashr qilish**. The backend reads the database price,
reserves one invitation/event, persists an immutable order/request, and calls
Nodze. The customer follows the returned Click checkout URL. Verified success
automatically publishes and exposes the existing six-character invitation link.
For image invitations, verified success instead grants clean PNG downloads for
the purchased event; it does not publish a website.
No card information enters this application. Guest to‘yona remains separate.

## Deployment configuration

Apply `pnpm db:migrate` against the intended database. Migrations 0160/0161 add
online orders/webhook deduplication. Migrations 0231/0232 set launch prices:
39,000/49,000/99,000 UZS for websites and 5,000 UZS for image invitations.
Fallback catalog prices match. Existing orders keep their price.

Set these server environment variables privately in Vercel (and locally when
using a publicly reachable HTTPS development deployment):

```dotenv
APP_URL=https://invitations-wk6h.vercel.app
NODZE_API_BASE_URL=https://payments.nodze.org/api/v1
NODZE_API_KEY=<project key>
NODZE_WEBHOOK_SECRET=<registered endpoint secret>
CRON_SECRET=<random secret of at least 32 characters>
```

Payment is mandatory; there is no publishing-mode setting or free-price bypass.
Missing provider configuration blocks checkout rather than allowing free access.
Image previews are watermarked; clean PNG downloads require a verified purchase
even if the card was previously exported during free testing. Purchased events
keep repeat downloads and the approved practical editing rules.

Keep the existing authentication/database/media configuration. There are no
`NEXT_PUBLIC_` payment secrets. Missing credentials deny checkout and preserve
the draft. Existing free publications keep their URLs. Local setup retains its
existing localhost `APP_URL`; real Nodze requires registered public HTTPS URLs.
Do not replace the local auth origin with the production origin just to test.

In the Nodze project register:

| Setting | Exact value for the current Vercel hostname |
| --- | --- |
| Return URL, used for both successUrl and cancelUrl | `https://invitations-wk6h.vercel.app/payment/return` |
| Backend webhook | `https://invitations-wk6h.vercel.app/api/webhooks/nodze` |
| Frontend origin, if requested | `https://invitations-wk6h.vercel.app` |

Enable the project and Click, ensure the launch prices are within its amount limits, and
deploy this application before customer testing. The webhook must be reachable
without deployment-protection/login redirects. Click's own callbacks remain on
Nodze, not this app. No real checkout is needed to deploy the code.

The `apps/web/vercel.json` schedule invokes authenticated GET `/api/internal/payments`
once daily at 00:00 UTC (05:00 Tashkent, within Vercel's execution hour). Set `CRON_SECRET` (at least 32 characters);
Vercel sends it as `Authorization: Bearer <CRON_SECRET>`. Minute-level Vercel cron
requires Pro/Enterprise ([Vercel limits](https://vercel.com/docs/cron-jobs/usage-and-pricing)).
The configured daily schedule fits Hobby. No external scheduler is required.
Webhooks handle immediate success; targeted owner-entry recovery covers missed callbacks.
The optional `pnpm payments:worker` remains available for a supervised host but
is not required for this Hobby deployment. Configuration in Git does not prove a production
scheduler is active: deployment and heartbeat verification are required.

The worker reconciles up to ten due unresolved orders, oldest due first. Each
attempt has an atomic provider claim and a 60-second cooldown shared by entry recovery,
manual refresh and the worker; provider 429 responses also wait at least a minute. Ambiguous orders retain the
original idempotency key and remain recoverable. Verified payments with a
publication problem retry fulfillment without querying the provider again.
A five-minute database lease prevents overlapping worker runs. Monitor
`payment_worker_state`: `last_finished_at` should advance, `failed` should be
investigated, and a missing/stale heartbeat must alert operations. A crashed run's
lease expires so a later run can recover. A daily run is a bounded safety net, not
a guarantee of prompt unattended recovery for every pending order. Telegram/photo delivery remains handled
by the existing durable jobs. Never run a real-provider worker as a test.

Published invitation URLs are `APP_URL/i/<six case-sensitive Base62 characters>`.
Webhooks are the primary confirmation path. Entry recovery verifies at most one
due order for the authenticated owner; focus and soft navigation never poll.
Migration 0251 records completion notices atomically on verified
payment/admin publication/final image-export transitions and maintains an account
`unseen_completion_count` with atomic deltas. A one-time backfill covers older
completions. Refunds/deletion withdraw notices without fabricating a display
acknowledgement. The existing session query returns only a boolean
`hasUnseenCompletion` hint from the same user row. Session bootstrap also returns
`hasPendingPayment` using a small owner-scoped indexed EXISTS query (migration
0252). It checks only due, unresolved orders on nondeleted invitations; anonymous
visitors skip the query. It reveals no payment details and contacts no provider.
Pages without an existing session request share one minimal account bootstrap.

Only a true authenticated hint attempts to claim the next recorded completion.
The owner redirects to `/dashboard` only after that claim succeeds; an already
claimed/acknowledged notice never interrupts another page. A pending hint triggers
one POST `action: recover` per account/document entry, selecting only the most
recent owned due order so an older abandoned checkout cannot hide the recent
purchase. The daily worker selects oldest due orders instead. Atomic provider
cooldowns prevent repeated refreshes/tabs from causing
extra provider calls; cooldown orders do not produce a pending hint. An in-flight
recovery is shared across React effect remounts and soft navigation, and its result
cannot change another account's UI. Background delivery is scoped to that order.
With neither hint, there is no recovery request at all.
No browser payment polling runs, including in Studio. Webhooks and the daily worker
can run after all browser windows close. If a webhook is missed, discovery waits
for a due authenticated entry or the daily safety net. A visit within the cooldown
may require a later refresh/manual status check once due. Success arriving after account
bootstrap can wait for the next visit/refresh; explicit local publication/export
and a user-requested status refresh update the account hint once. The provider's
`/payment/return` always redirects to the dashboard; parameters never confirm a
payment. Telegram payment launches navigate directly to the same dashboard.

The dashboard displays the actual owned completion with copy/open controls for
websites or a download action for paper invitations. Admin-owned publication and
final image export use existing event-bound grants, without creating payment or
revenue records. No client role or administrator editing context grants access.
An account-owned database notice has a short display claim and is acknowledged
after the dialog opens, preventing duplicate tabs and later callback replays.
Unshown abandoned claims expire. Migrations 0249–0251 also leave pre-existing
completions eligible until an actual display acknowledgement is recorded.
Embedded invitation frames do not run account recovery.

Focused checks: `node --import tsx --test tests/payment-recovery.test.ts` and
`node --import tsx --test tests/payment-recovery.browser.mjs`. Browser QA writes
desktop/mobile/paper popup screenshots under `outputs/payment-recovery/`.

## Invariants

- Integers/BigInt and preserved JSON amount source text avoid float computation.
  100,000 minor units becomes JSON number `1000.00` soums.
- Owners cannot supply an authoritative amount. Their displayed expected price
  is compared with the database, and a mismatch stops checkout.
- Retry the original persisted request/key after ambiguity. No automatic new
  payment, automatic expiry or provider refund is performed.
- Pending/processing/rejected/successful orders bind template, event, names,
  date/timezone and enabled languages. Practical content edits remain allowed.
- Raw-body HMAC, timestamp window, event/header ID, exact amount/currency/payment
  identity and transactional unique event handling precede fulfillment.
- Cancellation/rejection events consult authenticated current state. Rejection
  can later succeed; out-of-order responses cannot downgrade success.
- Success persists even when publication validation fails. Correct details and
  retry publication without charging again. An archive does not trigger refund.
- Online payment records appear read-only in admin alongside the manual register.
  Manual changes cannot grant paid entitlement. Payment history blocks deletion.
- Project traffic is locally capped at 100/minute, below Nodze's 120/minute limit;
  per-order lookup cooldown starts at 30 seconds and backs off to one hour.
  Nodze 429 responses wait at least 60 seconds.

## Verification without real payments

```powershell
pnpm test:payments
pnpm test:payments:http
pnpm typecheck
pnpm build
```

The first command uses disposable PostgreSQL fixtures with every network call
intercepted. The HTTP suite starts a separate Next server on loopback port 3102
and a loopback Nodze stub, with isolated mock credentials/build output. It tests
actual auth/origin guards, checkout, signed webhook/redelivery, return-page
forgery resistance, publication, public rendering and stable links. Both suites
remove their fixture data and never contact real Nodze, Click or Telegram APIs.

The existing fresh-database replay suite currently fails earlier, at migration
0141, because the repository history lacks Orchid Amplop's required registration
and category/event rows. This predates the payment migrations; the configured
database already has that catalog state. Reconstructing missing historical
template migrations is separate from payment verification.
