# Gulbarg

Original paper invitation inspired by the user's blush rose screenshot. A rose
crown, flowing ivory side folds and small bottom-center sprig surround a blush
panel; the composition deliberately changes the reference's corner arrangement.
The user requested inspiration rather than an exact source integration. Built-in
image generation created the untouched `assets/background.png`; the exact prompt
is in `generation-prompt.md`. No external template runtime or service is used.

`layout.ts` owns the typography, date band, QR composition and every text position.
It maps the shared contract's two localized people, event label, greeting,
message, event date/time/timezone, venue, address/landmark and family hosts. The
shared renderer generates the Yandex location QR locally. Local Great Vibes
subsets cover Latin/Cyrillic names; EB Garamond renders other copy. Supports all
four approved locales and wedding/fotiha. No forms, galleries, music or motion.
Empty optional text remains empty; long text fits within readable bounds or
returns the shared overflow error.

Protected 750×1050 Studio preview, public canonical sample poster and clean
1500×2100 PNG export use the identical render definition. The source artwork and
fonts remain private. Existing paid entitlement (5,000 UZS), ownership, identity
locks, location corrections and immutable QR links apply. Migrations 0246/0247
register/publish the additions and preserve existing designs. Verification is
in `docs/templates/two-paper-invitations-verification/README.md`.
