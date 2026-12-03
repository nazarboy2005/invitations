const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const dist = process.env.TAKLIFNOMA_BUILD_DIST_DIR || ".next";
for (const route of ["static-images/preview", "invitations/[id]/image"]) {
  const manifest = path.resolve(
    __dirname,
    "..",
    dist,
    "server/app/api",
    route,
    "route.js.nft.json",
  );
  const files = JSON.parse(fs.readFileSync(manifest, "utf8")).files;
  for (const suffix of [
    ...[
      "oq-atirgul",
      "zumrad-naqsh",
      "zarhal-oqshom-card",
      "sahar-ifori",
      "mayin-novda",
      "gulbarg",
    ].flatMap((id) => [
      `src/templates/${id}/assets/background.${["zarhal-oqshom-card", "zumrad-naqsh"].includes(id) ? "svg" : "png"}`,
      `src/templates/${id}/assets/regular.ttf`,
      `src/templates/${id}/assets/italic.ttf`,
    ]),
    ...["oq-atirgul", "sahar-ifori", "mayin-novda", "gulbarg"].flatMap((id) =>
      ["latin", "latin-ext", "cyrillic", "cyrillic-ext"].map(
        (subset) => `src/templates/${id}/assets/calligraphy-${subset}.woff2`,
      ),
    ),
    "src/templates/zarhal-oqshom-card/assets/display.ttf",
    "playwright-core/browsers.json",
    "@sparticuz/chromium/bin/chromium.br",
  ]) {
    const file = files.find((value) =>
      value.replaceAll("\\", "/").endsWith(suffix),
    );
    assert.ok(file, `${route}: missing traced ${suffix}`);
    assert.ok(
      fs.existsSync(path.resolve(path.dirname(manifest), file)),
      `${route}: missing runtime file ${suffix}`,
    );
  }
  assert.ok(
    !files.some((file) =>
      /(?:lola-maktubi|moviy-ravoq(?:-card)?)\//.test(
        file.replaceAll("\\", "/"),
      ),
    ),
    `${route}: removed paper templates must not be packaged`,
  );
}
console.log(
  "Static image packaging verified: private artwork, both fonts and browser runtime in both routes.",
);
