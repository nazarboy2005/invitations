import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import jsQR from "jsqr";
import { normalizeInvitation } from "../packages/contracts/src/capabilities";
import { renderStaticImage } from "../apps/web/src/server/static-image-renderer";
import { STATIC_IMAGE_DESIGNS } from "../apps/web/src/templates/static-registry";
import { completeInvitation } from "./fixtures/publication";

test("paper previews have no QR until an exact destination exists, including stale supplied URLs", async () => {
  const cwd = process.cwd();
  process.chdir(fileURLToPath(new URL("../apps/web/", import.meta.url)));
  const destination = "https://fotiha.uz/QA12abcd";
  const out = new URL("../outputs/studio-issue-guidance/", import.meta.url);
  await mkdir(out, { recursive: true });
  try {
    for (const templateId of [
      "oq-atirgul",
      "zumrad-naqsh",
      "sahar-ifori",
      "zarhal-oqshom-card",
    ]) {
      const invitation = normalizeInvitation({
        ...completeInvitation(),
        templateId,
      });
      const qr = STATIC_IMAGE_DESIGNS[templateId].qr;
      async function decode(png: Buffer) {
        const { data, info } = await sharp(png)
          .extract({ left: qr.x, top: qr.y, width: qr.size, height: qr.size })
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data;
      }
      const unselected = await renderStaticImage(
        invitation,
        "uz-Latn",
        false,
        destination,
      );
      assert.equal(await decode(unselected), undefined, templateId);
      invitation.venue = { latitude: 41.3, longitude: 69.2, mapUrl: "" };
      const selected = await renderStaticImage(
        invitation,
        "uz-Latn",
        false,
        destination,
      );
      assert.equal(await decode(selected), destination, templateId);
      await writeFile(
        new URL(`${templateId}-without-location.png`, out),
        unselected,
      );
      await writeFile(
        new URL(`${templateId}-with-location.png`, out),
        selected,
      );
    }
  } finally {
    process.chdir(cwd);
  }
});
