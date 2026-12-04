# Admin paper delivery security review

Reviewed the event-bound admin payment exemption, paper Telegram delivery,
administrative authorization, and browser-visible data on 2026-12-04.

## Result

No exploitable admin-access regression or credential disclosure was found in the
reviewed paths. The admin paper-delivery fix uses a persisted grant scoped to the
invitation, owner, template, and event identity. It neither assigns administrator
roles nor fabricates provider payments. Paid invitations still wait for their
payment confirmation before photo delivery; admin grants send only the photo.

The server checks live account/session state. Administrative APIs require an
actual server role and fresh administrative authentication. Client flags, custom
headers, invitation IDs, and grant IDs do not substitute for those checks.
Previously issued event access can survive role removal without granting admin
API access or access to a different event.

## Verification

- 69 regression tests passed for admin policy/allowlists/auditing, Telegram
  signatures, session handling, payment validation, file-upload approval, and
  paper delivery. These include forged roles, cross-owner grants, disabled
  accounts, retries, refunds, event changes, and duplicate prevention.
- The production build, TypeScript check, and deployment asset checks passed.
- The isolated production HTTP/browser suite passed 1,331 assertions, including
  93 shipped JavaScript/source-map assets scanned for configured secret values.
  The assertion total includes the per-secret/per-asset comparisons.
- Anonymous/ordinary/stale/disabled/revoked/expired sessions were rejected as
  appropriate. Cross-origin admin mutations and forged admin headers were
  rejected. A fresh admin session succeeded as a positive control.
- Ordinary users could not read another owner's invitation/export or admin
  grant. An unpaid image still returned PAYMENT_REQUIRED. Supplying admin fields
  or an existing admin grant ID did not grant payment access.
- Anonymous browser requests received no private account/card data; anonymous
  admin navigation returned 404. Public invitation HTML/RSC output excluded
  creator account IDs, Telegram account IDs, auth/session tokens, internal
  identity snapshots, and the private template-data sentinel.
- Session responses expose only the authenticated user's explicit user view;
  production cookies use HttpOnly, Secure, SameSite=Lax, and Path=/.
- Final paper artifacts remain encrypted and owner-authorized; renderers escape
  invitation text and block outbound browser requests. Telegram credentials and
  internal job/grant snapshots stay on the server.

## Reproduce

From the repository root in PowerShell:

```powershell
pnpm exec tsx --test tests/auth.test.ts tests/admin-security.test.ts tests/admin-allowlist.test.ts tests/admin-audit.test.ts tests/admin-management.test.ts tests/mini-app-admin-entry.test.ts tests/admin-invitation-access.test.ts tests/paper-invitation-delivery.test.ts tests/paper-invitation-message.test.ts tests/payment-notifications.test.ts tests/payments.test.ts tests/r2-upload-security.test.ts
pnpm typecheck
$env:TAKLIFNOMA_BUILD_DIST_DIR='.next-admin-paper-delivery-check'
pnpm build
pnpm exec tsx tests/admin-access-security.http.mts
```

The HTTP suite starts a loopback production server on port 3047 with isolated
in-memory PGlite, disposable identities, and blocked outbound fetch. Its preload
exists only under tests and is never imported by application code. PGlite does
not implement advisory locks, so the fixture substitutes the lock acquisition
result; production authorization/ownership SQL executes unchanged. Browser
execution defaults to installed Windows Chrome; override
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH when needed.

This is a scoped local application review, not a full penetration test or a
verification of live hosting, database permissions, third-party accounts, or
every dependency. No deployment, live account mutation, or Telegram send was
performed.
