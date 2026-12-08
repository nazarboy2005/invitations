# Published template Studio preview audit

Scope: the configured database catalog's 31 published **web templates**, tested
locally in Chrome. This audits the templates available for publication, not every
customer invitation URL. No customer invitations were created, edited or published.

## Fixes

- Start the renderer after Studio's opening loader and when the preview is first
  visible. Previously phone editing mounted source scripts under `display:none`,
  producing zero-size opening geometry, including Anor's fruit and instructions.
- Retain the document and nonzero layout behind the editing tab. Keep a hidden
  preview inert and outside the accessibility tree.
- Bound the iframe to its editor panel. Muhrli Maktub's `100svh` iframe minimum
  previously clipped the bottom on both phone and laptop; public CSS stays intact.
- Reuse the full preview's opening image/font readiness and image lookahead.
  Keep these subscriptions when the editor changes sections. Fix SVG data-URL
  parsing so Asalari's inline filter does not generate a spurious image request.
- Prepare each document once per editor target. A late `load` event cannot reset
  scrolling, and visitor interaction cancels the delayed target follow-up.

## Phone

All 31 templates passed at 390 × 844 with touch/mobile emulation and normal motion,
including initial frame geometry, panel bounds, repeated tab changes without
reloading, authored-name updates, rotation to 844 × 390, runtime errors and failed
template resources. Anor also passed 320/740/741/1024/1440 boundary checks, delayed
opening artwork, delayed offscreen artwork, independent scrolling and retained
image lookahead after changing sections.

## Laptop

All 31 templates passed at 1366 × 768 with normal motion using the same checks
except phone-only tab/rotation checks. Anor's full normal opening completed at
both laptop and phone sizes, including its centered instructions and fruit layout.

## Evidence and limits

- `tests/published-studio-previews.browser.mts` reads the configured publication
  state. Its creator APIs are mocked and drafts are local. `PREVIEW_TEMPLATES`
  selects focused reruns; `PREVIEW_OUTPUT` keeps their evidence separate.
- Local evidence: `outputs/published-studio-previews/verified-results.json`
  consolidates **62 passing final template/viewport cases** and retains the
  original findings and each rerun's provenance. The first matrix found Muhrli
  Maktub's clipped frame. Oq-qora Lavha and Xatna needed test corrections to tap
  their actual native buttons; Xatna's pulsing button needs pointer coordinates
  rather than Playwright's stationary-element wait. Both passed native interaction.
- `tests/studio-preview.browser.mts --loading-only` passed artwork gating,
  nonblocking distant media, late-load/scroll and editor-section lookahead checks.
  Normal opening and responsive boundary checks also passed separately.
- The existing branded Studio loader and standalone preview loading suites passed.
  TypeScript and 31 focused contract, Studio and opening-asset tests passed.
- Standalone/embedded comparisons use the same creator draft and match source
  package URLs, scripts, stylesheets and logical iframe dimensions; the optional
  `--compare-full` run uses reduced motion for deterministic comparison.
- Frame-time sampling still showed occasional long frames. These functional
  checks do not establish zero lag on every device or connection. Physical phones
  and Safari were not tested.

All changes remain local. No deployment was performed. Template source packages,
invitation adapters and public invitation rendering were left unchanged; the
shared opening helper is used by previews only.
