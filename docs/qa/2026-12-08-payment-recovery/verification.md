# Payment completion recovery

## Final behavior

- Webhooks and scheduled maintenance own payment reconciliation. Page visits,
  refreshes, focus, and navigation never start payment/provider reconciliation.
- Migration 0251 creates durable completion notices on verified payment and
  eligible admin publication/export transitions, in the source transaction.
  Atomic account-count deltas preserve concurrent completions and acknowledgements.
- The existing account query supplies a boolean notification hint. Without it,
  the browser sends no completion request. With it, the browser claims an owned
  recorded notice before redirecting to Taklifnomalarim and displaying the dialog.
- Acknowledgement follows actual display, with bounded delivery retries. Later
  Click returns do not replay acknowledged notices. Claims expire after abandonment.
- Both automatic payment pollers (global recovery and Studio) are removed.
  A user-requested status refresh remains available. Explicit local completion
  obtains a fresh account response after any older in-flight account request.
- Admin-owned event grants remain separate from provider payments and revenue;
  admin editing authority never waives payment for another creator.
- Maintenance has an atomic expiring worker lease, heartbeat, fair due-order
  batching and exponential retry backoff. Verified money awaiting publication
  retries fulfillment without another provider lookup.

## Verification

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

## Activation boundary

No application deployment or live payment was performed. The minute-level Vercel
schedule is defined in `apps/web/vercel.json` and requires a suitable hosting
plan plus `CRON_SECRET`. A supervised `pnpm payments:worker` is an alternative.
Production activation must include confirming an advancing `payment_worker_state`
heartbeat. Local configuration alone does not verify a live scheduler.

Normal acknowledgement prevents repeats across tabs/devices. A browser crash or
network loss between actual display and persisted acknowledgement cannot provide
an absolute exactly-once display guarantee; abandoned claims remain recoverable.

Screenshots: `outputs/payment-recovery/popup-desktop.png`, `popup-mobile.png`,
and `popup-paper.png` (actual rendered UI with isolated fixture data).
