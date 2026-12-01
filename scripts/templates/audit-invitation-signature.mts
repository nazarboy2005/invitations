import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import {
  TEMPLATES,
  publicTemplateId,
} from "../../packages/contracts/src/index.ts";

const webRequire = createRequire(
  new URL("../../apps/web/package.json", import.meta.url),
);
const rootRequire = createRequire(import.meta.url);
const { build } = createRequire(rootRequire.resolve("tsx/package.json"))(
  "esbuild",
);
const { chromium } = webRequire("playwright");
const bundle = await build({
  entryPoints: ["apps/web/src/modules/catalog/invitation-signature.ts"],
  bundle: true,
  write: false,
  format: "iife",
  globalName: "FotihaSignature",
  platform: "browser",
  define: { "process.env.NODE_ENV": '"production"' },
});
const origin = process.env.TEMPLATE_AUDIT_ORIGIN || "http://127.0.0.1:3001";
const output =
  process.env.TEMPLATE_AUDIT_OUTPUT ||
  "docs/qa/2026-12-01-invitation-signature";
// Published database catalog snapshot for this repair (2026-12-01).
const publishedIds = new Set([
  "anor",
  "asalari",
  "baxmal-saroy",
  "bogi-eram",
  "bulbul",
  "bulutlar-qasri",
  "doira",
  "ganch",
  "gulzor",
  "islomiy",
  "kozgu",
  "kuzgi-chinor",
  "marvarid",
  "muhr",
  "muhrli-maktub",
  "nahor",
  "oltin-kuz",
  "oltin-yol",
  "oq-qora-lavha",
  "oqqushlar",
  "orik-guli",
  "osmon",
  "palov",
  "saroy-atirguli",
  "shirin-bayram",
  "shisha-naqshi",
  "sunset",
  "tort-fasl",
  "xatna",
  "yangi-uy",
  "zaytun",
]);
const only = process.env.TEMPLATE_AUDIT_IDS?.split(",");
const normalMotion = process.env.TEMPLATE_AUDIT_MOTION === "normal";
const templates = TEMPLATES.filter(
  (t) =>
    t.format !== "image" &&
    publishedIds.has(t.id) &&
    (!only || only.includes(t.id)),
);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const results: object[] = [];
let cursor = 0;
try {
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      const context = await browser.newContext({
        viewport: {
          width: Number(process.env.TEMPLATE_AUDIT_WIDTH || 390),
          height: Number(process.env.TEMPLATE_AUDIT_HEIGHT || 844),
        },
        reducedMotion: normalMotion ? "no-preference" : "reduce",
      });
      // tsx preserves local function names when serializing evaluate callbacks.
      await context.addInitScript("window.__name = (fn) => fn;");
      const page = await context.newPage();
      const documentStatuses = new Map<string, number>();
      page.on("response", (response: any) => {
        if (response.request().resourceType() === "document")
          documentStatuses.set(response.url(), response.status());
      });
      while (cursor < templates.length) {
        const template = templates[cursor++];
        try {
          await page.goto(
            `${origin}/preview?template=${publicTemplateId(template.id)}&qaSilent=1${normalMotion ? "" : "&qaReducedMotion=1"}`,
            { waitUntil: "domcontentloaded", timeout: 90000 },
          );
          await page.waitForFunction(
            () =>
              Array.from(
                document.querySelectorAll<HTMLIFrameElement>("iframe"),
              ).some(
                (f) =>
                  f.contentDocument?.documentElement?.dataset
                    .fotihaInitialized === "true",
              ),
            undefined,
            { timeout: 30000 },
          );
          const frame = page
            .frames()
            .find((f: any) => f.url().includes("/templates/"));
          await page
            .locator('[class*="previewLoader"]')
            .waitFor({ state: "hidden", timeout: 15000 });
          if (
            !template.published &&
            (documentStatuses.get(frame.url()) ?? 200) === 404
          ) {
            results.push({
              id: template.id,
              skipped:
                "Existing source document is unavailable (HTTP 404); template is unpublished.",
            });
            continue;
          }
          await frame.evaluate(() => {
            document
              .querySelector<HTMLElement>(
                "[data-uchrashuv-open],#gate-knock,.splash-btn,#cover-start,#openInvite,#sk-open,#qg-open,#splash-open,#os-open,#oy-open,#mw-open,#fs-open,#mp-open,#tv-open,#open-invitation,#open-prompt,#open-btn,#openBtn,#openEnvelope,#introEnvelope,#si-opener,[data-open],[data-orchid-open],[data-gg-source-opening],[data-chorlove-open],[data-opening],.golden-cover,.medallion-button,[data-landing-screenshot-id='invite-envelope']",
              )
              ?.click();
          });
          if (template.id === "velvet") {
            const handle = await frame.locator(".slider-handle").boundingBox();
            const track = await frame
              .locator(".slider-container")
              .boundingBox();
            if (handle && track) {
              await page.mouse.move(
                handle.x + handle.width / 2,
                handle.y + handle.height / 2,
              );
              await page.mouse.down();
              await page.mouse.move(
                track.x + track.width - 2,
                handle.y + handle.height / 2,
                { steps: 12 },
              );
              await page.mouse.up();
              await frame
                .locator("#loading-screen")
                .waitFor({ state: "detached", timeout: 5000 });
            }
          }
          await frame.waitForTimeout(normalMotion ? 13000 : 1600);
          await page.addScriptTag({ content: bundle.outputFiles[0].text });
          await page.evaluate(() => {
            (window as any).signatureCleanup = (
              window as any
            ).FotihaSignature.manageInvitationSignatures(
              "/go/QA1234?sig=qa",
              "uz-Latn",
            );
          });
          await frame.evaluate(() =>
            document
              .querySelector("[data-fotiha-signature-anchor]")
              ?.scrollIntoView({ block: "end", behavior: "instant" }),
          );
          await frame.waitForTimeout(600);
          await page.evaluate(() => (window as any).signatureCleanup());
          const before = await frame.evaluate(() => ({
            scroll: document.scrollingElement?.scrollHeight,
            body: document.body.getBoundingClientRect().height,
          }));
          await page.evaluate(() => {
            (window as any).signatureCleanup = (
              window as any
            ).FotihaSignature.manageInvitationSignatures(
              "/go/QA1234?sig=qa",
              "uz-Latn",
            );
          });
          await frame.waitForTimeout(120);
          const result = await frame.evaluate(() => {
            const signature = document.querySelector<HTMLElement>(
              "[data-fotiha-brand-signature]",
            );
            const anchor = signature?.closest<HTMLElement>(
              "[data-fotiha-signature-anchor]",
            );
            const rect = signature?.getBoundingClientRect();
            const linkRect = signature
              ?.querySelector("a")
              ?.getBoundingClientRect();
            const ar = anchor?.getBoundingClientRect();
            const style = anchor ? getComputedStyle(anchor) : null;
            const describe = (e: Element | null | undefined) =>
              e
                ? e.tagName.toLowerCase() +
                  (e.id ? "#" + e.id : "") +
                  (e.getAttribute("class")
                    ? "." +
                      e
                        .getAttribute("class")!
                        .trim()
                        .split(/\s+/)
                        .slice(0, 3)
                        .join(".")
                    : "")
                : null;
            const blockers: string[] = [];
            for (let node = anchor; node; node = node.parentElement) {
              const s = getComputedStyle(node);
              if (
                s.display === "none" ||
                s.visibility === "hidden" ||
                Number(s.opacity) === 0
              )
                blockers.push(describe(node)!);
            }
            const overlap: string[] = [];
            if (linkRect && anchor) {
              const walker = document.createTreeWalker(
                anchor,
                NodeFilter.SHOW_TEXT,
              );
              while (walker.nextNode()) {
                const child = walker.currentNode;
                const parent = child.parentElement;
                if (
                  !child.textContent?.trim() ||
                  parent?.closest(
                    "[data-fotiha-brand-signature],script,style,svg",
                  ) ||
                  (parent && getComputedStyle(parent).visibility === "hidden")
                )
                  continue;
                // Great Vibes' monogram has descender bounds below its painted
                // glyphs. The opened Velvet capture verifies the visible gap.
                if (parent?.closest(".initials")) continue;
                const range = document.createRange();
                range.selectNodeContents(child);
                for (const r of range.getClientRects()) {
                  if (
                    r.width &&
                    r.height &&
                    r.left < linkRect.right &&
                    r.right > linkRect.left &&
                    r.top < linkRect.bottom &&
                    r.bottom > linkRect.top
                  )
                    overlap.push(describe(parent)!);
                }
              }
            }
            return {
              count: document.querySelectorAll("[data-fotiha-brand-signature]")
                .length,
              anchor: describe(anchor),
              anchorHeight: ar?.height,
              bottomGap: rect && ar ? ar.bottom - rect.bottom : null,
              bottomPadding: style?.paddingBottom,
              blockers,
              overlap,
              scroll: document.scrollingElement?.scrollHeight,
              body: document.body.getBoundingClientRect().height,
              label: signature?.textContent,
            };
          });
          results.push({ id: template.id, before, ...result });
          if (
            process.env.TEMPLATE_AUDIT_SCREENSHOTS === "1" &&
            result.count === 1 &&
            !result.blockers.length
          ) {
            await frame
              .locator("[data-fotiha-brand-signature]")
              .scrollIntoViewIfNeeded();
            await page
              .locator("iframe")
              .first()
              .screenshot({ path: `${output}/${template.id}.png` });
          }
        } catch (error) {
          results.push({ id: template.id, error: String(error).slice(0, 220) });
        }
        if (results.length % 10 === 0)
          console.log(`Checked ${results.length}/${templates.length}`);
      }
      await context.close();
    }),
  );
} finally {
  await browser.close();
}
await writeFile(
  `${output}/report.json`,
  JSON.stringify(results, null, 2) + "\n",
);
const issues = results.filter(
  (r: any) =>
    !r.skipped &&
    (r.error ||
      r.count !== 1 ||
      r.blockers.length ||
      r.overlap.length ||
      r.bottomGap < -1 ||
      r.scroll !== r.before.scroll ||
      Math.abs(r.body - r.before.body) > 1),
);
console.log(
  JSON.stringify(
    {
      checked: results.filter((r: any) => !r.skipped).length,
      skipped: results.filter((r: any) => r.skipped),
      issues: issues.map((r: any) => ({
        id: r.id,
        error: r.error,
        count: r.count,
        anchor: r.anchor,
        blockers: r.blockers,
        overlap: r.overlap,
        heightDelta: r.scroll - r.before?.scroll,
        bodyDelta: r.body - r.before?.body,
      })),
    },
    null,
    2,
  ),
);
process.exitCode = issues.length ? 1 : 0;
