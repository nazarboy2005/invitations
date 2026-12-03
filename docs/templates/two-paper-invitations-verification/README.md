# Two original paper invitations

The user requested two additional designs inspired by the attached images,
explicitly differing from them and from repeated diagonal corner decorations.
Existing designs are retained for the user to compare before requesting removal.

| Design | Composition | Isolated package |
| --- | --- | --- |
| Mayin novda | Sage botanical engraving spanning the top, airy ivory paper, centered calligraphy and compact weekday/day/time band | `apps/web/src/templates/mayin-novda` |
| Gulbarg | Watercolor rose crown, sculptural ivory side folds, blush panel, bottom-center sprig | `apps/web/src/templates/gulbarg` |

These are original compositions, not reference-source integrations. Built-in
image generation produced both untouched backgrounds; each package stores its
exact prompt in `generation-prompt.md`. The supplied screenshots were treated as
visual references only and were not modified. There is no provider branding,
reference-site runtime or external asset/font/API dependency in either design.

## Shared data and delivery

Both layouts map localized `people[0..1]`, `startsAt`/`timezone`, `venueName`,
`address` and `landmark`. Gulbarg also maps `message` above the names and an optional
centered `hosts` signature beneath the venue. Neither design uses a QR, greeting,
event heading or filler footer. Mayin novda omits paragraph and signature fields.
The capability registry, Studio and save/export validation follow these choices;
previously authored hidden data survives switching. The revised composition and
verification evidence are in `rearranged/README.md`; initial screenshots below
record the original implementation before the user's layout correction.
Calligraphy supports Latin and Cyrillic through local font subsets. Empty fields
stay empty; bounded typesetting rejects excessive text rather than clipping it.

Only `preview-sample.json` supplies ephemeral catalog content. Actual authored
data replaces it in Studio/save/download. The same typed definition renders the
750×1050 watermarked preview, canonical flattened 5:7 catalog poster and clean
1500×2100 PNG. Private artwork and fonts are included in both production route
traces. The public catalog contains only flattened sample posters.

Registration `0246_register_two_paper_invitations.sql` adds hidden image rows,
wedding category, independently declared wedding/fotiha event support, no
visitor forms, and the approved 5,000 UZS price (500000 minor units). After
preflight, `0247_publish_two_paper_invitations.sql` publishes only these two
validated rows. Both migrations were applied with the existing advisory lock and
ledger. Before/after comparisons confirmed all existing catalog publication and
pricing stayed unchanged. Typed fallback and configured catalog agree.
No external application deployment or live payment activation was performed.

## Verification

- `pnpm typecheck` and final `pnpm --filter @taklifnoma/web exec tsc --noEmit`: pass.
- Production `pnpm build` with isolated `.next-two-paper`: pass, including existing
  deployment manifest check. Both actual route traces additionally verified every
  new private background/font file.
- Existing capability/edit-policy/filename suites: 21/21 pass. The broader
  invitation suite has two existing failures (locale fallback and default music
  expectation). Both reproduce against a pristine HEAD snapshot without these
  additions; no unrelated behavior was changed.
- Renderer verification: all four locales, long Latin/Cyrillic names, empty
  Fotiha optionals, timezone/year rollover, 1500×2100 PNG, watermarked preview,
  decodable QR for short and written-address destinations, and explicit overflow
  rejection pass for both designs.
- Pre-publication browser QA: 1440×1000 and 390×844 full preview and authored
  Studio previews pass without horizontal overflow, page errors or asset errors.
  Root screenshots record preflight; `release/` records the published catalog,
  detail dialogs, mobile/desktop previews and Fotiha creator selection.
- Post-publication HTTP/browser lifecycle: save/reopen, switching both ways with
  authored content preserved, incompatible birthday rejection, anonymous and
  other-owner download rejection, ordinary unpaid download rejection, real
  administrator-owned clean PNG downloads, identity locks, selected/manual venue
  corrections and repeat exports pass for both designs. No browser/asset errors.
  All disposable verification records were removed.

## Reproduce

```powershell
node --import tsx scripts/verify-static-collection.mts --ids=mayin-novda,gulbarg --out=docs/templates/two-paper-invitations-verification
node --env-file=apps/web/.env.local --import tsx scripts/verify-two-paper-invitations.mts
node --env-file=apps/web/.env.local --import tsx scripts/verify-two-paper-invitations.mts --release
node --env-file=apps/web/.env.local --import tsx scripts/templates/two-paper-catalog.mts
```

The HTTP QA script only permits localhost and uses disposable authored records.
It cleans up its accounts, sessions, invitations, grants and invitation audits.
It makes no payment-provider requests or Telegram sends.

`collection.webp` presents the exact two catalog artworks side by side. The
individual catalog images and stress renderings are in this folder. Template
package READMEs describe the field mapping and generation prompt locations.
