# Paper design removal — 2026-12-04

The user requested complete removal of Lola maktubi (`lola-maktubi`) and Moviy
ravoq (`moviy-ravoq`, formerly `moviy-ravoq-card`). Their private source/layouts,
backgrounds, fonts, prompts, public posters, optimized artwork, QA image copies,
catalog definitions, renderer registrations and compatibility aliases are removed.
Historical migrations and dated QA inventory reports remain history only.
The separate website designs Lola and Moviy osmon are unaffected.

Migration `0248_remove_two_paper_invitations.sql` was applied individually with
`scripts/templates/remove-two-paper-invitations.mts --apply`, using the standard
advisory lock and ledger. No saved invitations, hidden template data, payments,
admin grants, favorites or replacement references used these designs. The
migration deletes their catalog rows and cascaded category/event associations;
foreign keys refuse removal if authored or financial records begin using them.
The application script also asserts that all other template rows and every
printed location-short-link mapping remain unchanged.

Verification passed:

- 32 focused tests, including removal/FK safeguards, paper interactions, catalog
  covers, Studio capabilities, identity aliases and optimized media integrity.
- `pnpm typecheck` and isolated production build `.next-paper-removal`.
- Both static API deployment manifests include all surviving private artwork,
  fonts and browser dependencies, with no removed template packages.
- Local configured catalog contains exactly Gulbarg, Mayin novda, Oq atirgul
  and Sahar ifori as published paper designs. All three removed IDs are absent;
  their artwork URLs return 404 and old preview links redirect to the catalog.
- Every remaining published paper renderer produces a 1500×2100 PNG.

No external application deployment was performed.
