# Permanent removal of test invitations

Administrators use **Boshqaruv → Taklifnomalar → Butunlay o‘chirish**.
The dialog identifies the invitation and requires its complete UUID and a reason.
It states that associated payments affect revenue reports and that deletion does
not request a provider refund. The existing ordinary delete action keeps its
soft deletion behavior. Permanent deletion also works on already deleted rows.

The PATCH handler uses the existing current admin identity, seven-day admin
confirmation, same-origin and cross-site checks, account rate limit, strict input
schema, and private response headers. Creator endpoints do not expose purge.
An exact confirmation mismatch fails before the deletion transaction starts.

`purgeInvitation` locks the invitation and removes its payment webhook events,
online/manual orders, guest activity, invitation audit history and queued
notifications before deleting the invitation. Unreferenced uploads are revoked
and queued for the existing media cleanup worker; shared uploads are preserved.
Any failure rolls back all database changes. A minimal administrative deletion
audit and ID/owner deletion marker remain. The marker is excluded from invitation
lists and prevents stale browser recovery from saving that UUID again.

Apply migration `0245_permanent_invitation_deletion.sql` before releasing the new
application code. Old application versions cannot recreate marked IDs because of
the database trigger; the updated invitation-list API also tells browsers to
remove their local draft copies. The hosted admin button requires deployment of
the updated application. Deployment is separate from database cleanup.

## December 2026 cleanup

`scripts/cleanup-test-invitations-2026-12.mts` freezes a manifest of the 39 reviewed
pre-customer invitations. Its explicit `--apply` mode uses that manifest, checks
owner/creation snapshots, locks invitation writes, and preserves these IDs:

- Web: `c0eae96a-f91e-4faa-9f25-9e02f95af726`, slug `GQo39e`.
- Paper: `bd92ed35-4ded-4a34-b4bb-d193a02f22ef`, owner
  `0658941a-7d69-45a4-8ea4-3f8928331a07`.

The script compares both customers' invitation/dependency/user snapshots before
and after deletion and aborts on a difference. A private local recovery snapshot
and manifest live under ignored `.data/invitation-cleanup-2026-12/`; they must
never be committed. New invitations are not added to the frozen deletion set.
Provider records and previously downloaded files are outside the database purge.

## Verification

- `pnpm exec tsx --test tests/purge-invitation.test.ts tests/admin-security.test.ts tests/admin-management.test.ts`
- With localhost app and configured database:
  `node --env-file=apps/web/.env.local --import tsx --test tests/purge-invitation.integration.ts`
- `pnpm typecheck`

The deletion tests cover rollback, dependent online/manual payments and webhook
events, preserving another invitation, shared media, deletion markers, strict
input validation, real HTTP authorization and confirmation, creator draft
recovery, and the confirmation dialog at phone/desktop widths. HTTP fixtures use
temporary accounts and never contact Telegram or a payment provider.

Verified cleanup outcome: 39 test invitations, 22 online payment orders and their
dependent records were removed. Exactly the two protected invitations and two
successful payments remain (104,000 UZS total). Customer snapshots matched inside
the transaction, the public web page returned HTTP 200 with its customer names,
and one unused uploaded file was removed from storage. The protected paper
invitation remains an image draft with its successful purchase intact.

The targeted admin/payment/deletion regression run passed 32 tests. The separate
existing `tests/invitation.test.ts` suite has two failures in locale fallback and
receipt defaults; it imports the unchanged contract/UI helpers rather than the
deletion service. These were left outside this admin cleanup change.
