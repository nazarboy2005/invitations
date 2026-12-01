# Published invitation branding verification

Scope: the 31 web templates currently published in the configured database.

- The shared public renderer adds a small localized Fotiha credit inside the closing design. It adds no app-shell strip or page height and scrolls with the invitation.
- All 31 published template layouts passed the mobile placement and unchanged-height checks in report.json. Bulutlar qasri's row comes from its final canvas-based check.
- Existing published Anor, Bog‘i Eram, Bulutlar qasri and Ganch invitation pages were opened locally: HTTP 200, exactly one credit inside each renderer, and none outside it. No invitation was resaved or republished; view-counter requests were intercepted.
- published-mobile/ contains the four principal mobile captures. published-desktop/ contains normal-motion captures for those designs plus Sunset.
- Browser regression tests cover development/production URLs, unchanged footer geometry, scrolling, optional contacts, frame/body replacement, cleanup, and selected-language changes. TypeScript checking passed.

Run the scoped audit with node --import tsx scripts/templates/audit-invitation-signature.mts against the local app on port 3001. Its published-catalog snapshot deliberately excludes hidden designs. TEMPLATE_AUDIT_IDS can narrow that scope further.

No database migration, external application deployment or live payment activation is part of this change. Existing links receive it when the updated app is deployed; saved invitation content needs no changes.
