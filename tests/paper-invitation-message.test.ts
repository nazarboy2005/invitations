import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { LOCALES, addLanguage } from "../packages/contracts/src/index";
import { normalizeInvitation } from "../packages/contracts/src/capabilities";
import { completeInvitation } from "./fixtures/publication";
import { paperInvitationMessage } from "../apps/web/src/server/paper-invitation-message";
import {
  preparePaperInvitation,
  sendPaperInvitation,
} from "../apps/web/src/server/paper-invitation-notifications";

function card() {
  const invitation = normalizeInvitation({
    ...completeInvitation(),
    templateId: "sahar-ifori",
  });
  invitation.startsAt = "2026-08-17T18:00";
  const content = invitation.content["uz-Latn"];
  content.people = ["Bexruzjon", "Fayozaxon"];
  content.eventLabel = "Visol oqshomi";
  content.venueName = "Izumrud";
  content.address = "Address belongs only in the image";
  return invitation;
}

test("paper caption matches the requested Uzbek structure, bold and uppercase, without address", () => {
  const invitation = card();
  const before = JSON.stringify(invitation);
  assert.deepEqual(paperInvitationMessage(invitation), {
    parse_mode: "HTML",
    caption:
      "<b>Assalomu alaykum</b>!\n\n‼️Sizni aziz farzandlarimiz\n<b>BEXRUZJON</b> va <b>FAYOZAXON</b>larning nikoh to‘ylari munosabati bilan\n\n📆 <b>2026-yil 17-avgust</b> kuni\n\n⏱️ <b>18.00</b> da <b>“Visol oqshomi”</b>ga taklif etamiz.\n\n📌 <b>Manzil:</b> <b>IZUMRUD</b>",
  });
  assert.equal(JSON.stringify(invitation), before);
});

test("only a saved Yandex destination links the hall; no fabricated name/address search", () => {
  const invitation = card();
  assert.doesNotMatch(
    paperInvitationMessage(invitation).caption,
    /href=|Address belongs/,
  );
  invitation.venue = {
    latitude: 41.3,
    longitude: 69.2,
    mapUrl: "",
    placeUri: "ymapsbm1://org?oid=12345",
  };
  const caption = paperInvitationMessage(invitation).caption;
  assert.match(caption, /<a href="https:\/\/yandex.uz\/maps\/org\/12345\//);
  assert.match(caption, /<b>IZUMRUD<\/b><\/a>$/);
  assert.doesNotMatch(caption, /Address belongs|text=/);
  invitation.venue = {
    latitude: null,
    longitude: null,
    mapUrl: "https://yandex.ru/maps/org/12345/?a=1&b=2",
  };
  assert.match(paperInvitationMessage(invitation).caption, /a=1&amp;b=2/);
  invitation.venue.mapUrl = "https://evil.example/maps";
  assert.doesNotMatch(
    paperInvitationMessage(invitation).caption,
    /href=|evil.example/,
  );
});

test("all supported languages use authored names and non-wedding events get suitable wording", () => {
  for (const locale of LOCALES) {
    let invitation = card();
    if (locale !== "uz-Latn") invitation = addLanguage(invitation, locale);
    invitation.defaultLocale = locale;
    invitation.content[locale] = {
      ...invitation.content[locale],
      people: ["Locale <name>", "Name & two"],
      venueName: 'Hall "one"',
    };
    invitation.eventType = "birthday";
    const caption = paperInvitationMessage(invitation).caption;
    assert.match(caption, /<b>LOCALE &lt;NAME&gt;<\/b>/);
    assert.match(caption, /<b>HALL &quot;ONE&quot;<\/b>/);
    assert.doesNotMatch(
      caption,
      /aziz farzandlarimiz|никоҳ|nikoh|Address belongs/,
    );
    assert.match(caption, /18.00/);
  }
});

test("new paper designs omit hidden event labels, preserve venue links without adding QR", () => {
  for (const templateId of ["mayin-novda", "gulbarg"]) {
    const invitation = { ...card(), templateId };
    assert.doesNotMatch(
      paperInvitationMessage(invitation).caption,
      /Visol|QR|Address belongs/,
    );
    assert.match(paperInvitationMessage(invitation).caption, /<b>IZUMRUD<\/b>/);
  }
});

test("long Unicode fields remain valid HTML within Telegram's 1024-character caption limit", () => {
  for (const locale of LOCALES) {
    let invitation = card();
    if (locale !== "uz-Latn") invitation = addLanguage(invitation, locale);
    invitation.defaultLocale = locale;
    invitation.content[locale] = {
      ...invitation.content[locale],
      people: ["😀<&".repeat(66), "😀>&".repeat(66)],
      venueName: "😀<".repeat(100),
      eventLabel: "😀<&".repeat(66),
    };
    const caption = paperInvitationMessage(invitation).caption;
    const visible = caption
      .replace(/<[^>]*>/g, "")
      .replace(/&(?:amp|lt|gt|quot|#39);/g, "x");
    assert.ok(visible.length <= 1024, `${locale}: ${visible.length}`);
    assert.equal(
      (caption.match(/<b>/g) ?? []).length,
      (caption.match(/<\/b>/g) ?? []).length,
    );
  }
});

test("photo upload uses HTML and multipart bytes, remains forwardable, and handles delivery outcomes", async () => {
  const invitation = card();
  const bytes = await sharp({
    create: { width: 30, height: 42, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const message = await preparePaperInvitation({
    bytes,
    invitation,
    filename: "invitation.png",
    exportedAt: "2026-01-01T00:00:00Z",
  });
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (input, init) => {
      assert.match(String(input), /\/sendPhoto$/);
      const body = init?.body as FormData;
      assert.equal(body.get("chat_id"), "123");
      assert.equal(body.get("parse_mode"), "HTML");
      assert.equal(body.get("caption"), message.caption);
      assert.equal(body.has("protect_content"), false);
      const photo = body.get("photo") as Blob;
      assert.equal(photo.type, "image/jpeg");
      assert.equal(
        (await sharp(Buffer.from(await photo.arrayBuffer())).metadata()).format,
        "jpeg",
      );
      return Response.json({ ok: true, result: { message_id: 99 } });
    };
    assert.deepEqual(await sendPaperInvitation("123", message), {
      state: "sent",
    });
    globalThis.fetch = async () =>
      Response.json(
        { ok: false, error_code: 429, parameters: { retry_after: 7 } },
        { status: 429 },
      );
    assert.deepEqual(await sendPaperInvitation("123", message), {
      state: "retry",
      after: 7,
    });
    globalThis.fetch = async () =>
      Response.json({ ok: false, error_code: 403 }, { status: 403 });
    assert.deepEqual(await sendPaperInvitation("123", message), {
      state: "failed",
    });
    globalThis.fetch = async () => {
      throw new Error("connection lost");
    };
    assert.deepEqual(await sendPaperInvitation("123", message), {
      state: "uncertain",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
