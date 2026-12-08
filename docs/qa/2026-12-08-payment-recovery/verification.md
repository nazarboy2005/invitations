# Payment completion recovery

## Final behavior

- Webhooks are primary. A due owner-specific session hint permits one targeted
  recovery on entry; no repeating polling runs on focus or navigation. The daily
  Hobby cron provides a bounded safety net without external scheduling.
- Migration 0251 creates durable completion notices on verified payment and
  eligible admin publication/export transitions, in the source transaction.
  Atomic account-count deltas preserve concurrent completions and acknowledgements.
- Account bootstrap supplies a recorded-completion hint and an indexed due-order
  hint. Without either, the browser sends no payment request. For success it claims an owned
  recorded notice before redirecting to Taklifnomalarim and displaying the dialog.
- Acknowledgement follows actual display, with bounded delivery retries. Later
  Click returns do not replay acknowledged notices. Claims expire after abandonment.
- Both automatic payment pollers (global recovery and Studio) are removed.
  A user-requested status refresh remains available. Explicit local completion
  obtains a fresh account response after any older in-flight account request.
- Admin-owned event grants remain separate from provider payments and revenue;
  admin editing authority never waives payment for another creator.
- Maintenance has an atomic expiring worker lease, heartbeat, fair due-order
  batching and a shared 60-second provider cooldown. Verified money awaiting publication
  retries fulfillment without another provider lookup.

## Verification before the Hobby revision

- Recovery/identity tests: 19 passed, including stale in-flight session responses,
  claim concurrency/expiry, owner isolation, forged roles/tokens, disabled accounts,
  atomic account hints, refund/deletion withdrawal, worker lease/backoff, and
  publication repair without another charge/provider lookup.
- Final browser suite: 15 passed. Includes an hour of simulated pending browsing,
  repeated empty refreshes/navigation with no payment requests, later-visit
  recovery, immediate local completion, stale claimed hints without redirection,
  acknowledgement retry, callback replay, Telegram launch/account changes,
  embedded frames, and desktop/mobile/image dialog controls.
- Real PostgreSQL payment integration: 12 passed. Includes simultaneous
  completion/acknowledgement and concurrent admin publications; all provider
  requests intercepted, with disposable test rows cleaned up.
- Real local HTTP integration: verified webhook/checkout test passed; final
  targeted mobile admin test passed for web publication and clean PNG export,
  without checkout, provider charges, or revenue. Cross-owner/forged requests,
  role revocation, and revoked sessions denied. Earlier runs exposed the
  claim-before-display/navigation timing issue; final regression covers it.
- Related payment/notification/admin/paper suite: 37 passed. Paper delivery was
  rerun with migration 0251: 11 passed, including background admin final export
  creating the completion hint without browser discovery.
- Production HTTP/browser security suite: 1,357 assertions passed with isolated
  PostgreSQL and no external services, including account hints and secret-only
  maintenance access.
- Production build/type checking and deployment asset verification passed.
- Standalone `payments-worker.mts --once` passed with isolated PostgreSQL and
  external requests forbidden; its working directory matches the web renderer.
- Migration 0251 applied to the configured database. Account counter audit:
  zero mismatches after integration tests. This run's disposable accounts removed;
  two unrelated empty November fixtures were left untouched.

## Hobby recovery revision (2026-12-08)

The minute cron below was superseded after Vercel rejected it on Hobby. The
current configuration is once daily at 00:00 UTC, with webhooks primary and one
targeted owner-entry recovery for a due pending-payment session hint. Migration
0252 adds an owner/due partial index; session lookup is indexed and read-only,
not a provider check. Recovery prioritizes the recent checkout and checks at most
one order. Provider checks share an atomic 60-second cooldown across tabs,
refreshes, manual status checks and the daily worker. There is no browser timer.
The daily worker still handles older due orders in a bounded batch.

Missed webhooks with no authenticated visit wait for the daily safety net. During
cooldown a later refresh/manual status check may be needed. These are intentional
tradeoffs of the approved Hobby-only architecture, not immediate background
reconciliation guarantees. Account hints never grant ownership or admin authority.

### Verification of the Hobby revision

- Production build, TypeScript and deployment asset verification passed.
- Related payment, notification, session and admin suite: 45 passed, including
  the daily-cron configuration regression, missed webhook recovery, provider
  outage/retry, unchanged order identity, cooldown, owner isolation, deleted and
  disabled accounts, and admin-owned grants without provider/revenue records.
- Final browser suite: 20 passed, including in-flight sign-out/Telegram launch
  changes, soft navigation and a concurrent cooldown hint, no repeating polling,
  no recovery requests on cooldown refreshes, popup acknowledgement/callback
  replay, and admin image/download presentation.
- Real PostgreSQL targeted integration: passed. Four concurrent recovery callers
  made exactly one mocked provider request; competing popup claims produced one
  winner, acknowledgement prevented replay, and no second order was created.
  All external requests were intercepted and disposable rows cleaned up.
- Production HTTP/browser security suite: 1,381 assertions passed; 92 browser
  assets scanned. Added recovery-action checks for unauthenticated, disabled,
  revoked and expired sessions, cross-origin requests, forged roles/owners,
  unpaid creators, private caching, and missing pending hints. No external
  services were used.
- Migration 0252 was the sole pending migration and was applied to the configured
  database. It adds only the partial owner/due-order index.
- Final code review and whitespace check passed. No external deployment or live
  payment activation was performed.

## Activation boundary

No application deployment or live payment was performed. The Hobby-compatible daily
schedule is defined in `apps/web/vercel.json` and requires `CRON_SECRET`.
Production activation must include confirming an advancing `payment_worker_state`
heartbeat. Local configuration alone does not verify a live scheduler.

Normal acknowledgement prevents repeats across tabs/devices. A browser crash or
network loss between actual display and persisted acknowledgement cannot provide
an absolute exactly-once display guarantee; abandoned claims remain recoverable.

Screenshots: `outputs/payment-recovery/popup-desktop.png`, `popup-mobile.png`,
and `popup-paper.png` (actual rendered UI with isolated fixture data).
