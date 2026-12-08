import assert from "node:assert/strict";
import { test } from "node:test";
import { templateBackgroundUrls } from "../apps/web/src/templates/prepare-template-opening";

test("opening asset discovery reads layered CSS backgrounds", () => {
  assert.deepEqual(
    templateBackgroundUrls(
      "linear-gradient(#fff,#000), url(\"/art/fruit.webp\"), url('/art/paper (2).webp'), url(/art/cloud.webp)",
    ),
    ["/art/fruit.webp", "/art/paper (2).webp", "/art/cloud.webp"],
  );
});

test("inline SVG filter references never become network image requests", () => {
  assert.deepEqual(
    templateBackgroundUrls(
      "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg'><rect filter='url(%23n)'/></svg>\"), url(\"/art/bee.webp\")",
    ),
    ["/art/bee.webp"],
  );
  assert.deepEqual(
    templateBackgroundUrls("url(#noise), url(%23noise), none"),
    [],
  );
});
