# Revised paper content arrangement

The user liked both artworks and requested simpler typesetting after comparing
the original pasted references. The background PNGs and fonts are unchanged.

- **Mayin novda:** names lead, with an ampersand between them; weekday and time
  flank the day/month/year. Centered venue/address finish the page. No family
  signature, heading, paragraph, greeting, QR or filler footer.
- **Gulbarg:** short invitation copy above the names; month/day/year followed by
  time; venue/address together; optional centered family signature beneath them.
  No separate event heading, greeting, QR or filler footer.

These choices follow the supplied references' content hierarchy without changing
the original artwork into copies. The shared fixture supplies catalog text;
authored content replaces it in Studio and export. Both posters were regenerated
from the real renderer. `collection.webp` shows their revised catalog appearance.

The durable user requirement is recorded under “Template catalog and switching”
in `IMPLEMENTATION_DECISIONS.md` and in the template developer README: paper
designs choose the fields that suit their composition. Family names and QR codes
are not mandatory. QR instructions, where used, sit above/below the code with
venue details nearby. Avoid unnecessary footer filler.

Capability declarations now expose only the fields each card renders. Studio
hides the omitted inputs, save validation rejects newly authored hidden text,
and publication/download readiness no longer requires wording on a card that
does not render it. Saved hidden data survives a switch unchanged, so it can
return on another design. Existing web wording requirements remain intact.
No catalog/database migration, pricing change or application deployment is needed.

## Verification

- Typecheck passed.
- Production build and deployment manifest checks passed with isolated output
  `.next-two-paper-layout`.
- 29 focused paper composition, capability, Studio input and edit-policy checks
  passed, including omitted wording readiness, forged hidden-field rejection and
  preservation/recovery of authored content after switching.
- Both renderers passed all four locales, long Latin/Cyrillic names, empty
  optional Fotiha content, timezone/year rollover, no-QR output, protected
  previews, clean 1500×2100 PNGs and explicit overflow rejection.
- Browser checks passed at 1440×1000 and 390×844 for catalog, preview and authored
  Studio rendering. Save/reopen, switching, incompatible event rejection, unpaid
  and private-download gates, administrator-owned clean PNGs, identity locks,
  location corrections and repeat exports passed for both cards. No page or
  asset failures; disposable records cleaned up. Screenshots are in `browser/`.

## Reproduce

```powershell
node --import tsx --test tests/paper-composition.test.ts tests/studio-capabilities.test.ts tests/studio-input-support.test.ts tests/edit-policy.test.ts
node --import tsx scripts/verify-static-collection.mts --ids=mayin-novda,gulbarg --out=docs/templates/two-paper-invitations-verification/rearranged
node --env-file=apps/web/.env.local --import tsx scripts/verify-two-paper-invitations.mts --release --out=docs/templates/two-paper-invitations-verification/rearranged/browser
```
