import test from "node:test";
import assert from "node:assert/strict";
import { normalizeInvitation } from "../packages/contracts/src/capabilities";
import { hasExactVenueLocation } from "../packages/contracts/src/maps";
import { publicationIssues } from "../packages/contracts/src/publication";
import { issueTargetPath } from "../apps/web/src/modules/studio/issue-target";
import { completeInvitation } from "./fixtures/publication";

test("QR paper exports require an exact place rather than a venue/address search", () => {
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
    assert.ok(
      publicationIssues(invitation).some(
        (issue) => issue.path === "venue.mapUrl",
      ),
      templateId,
    );
    invitation.venue.mapUrl = "https://yandex.uz/maps/?text=Wedding+hall";
    assert.ok(
      publicationIssues(invitation).some(
        (issue) => issue.path === "venue.mapUrl",
      ),
    );
    invitation.venue = { latitude: 41.3, longitude: 69.2, mapUrl: "" };
    assert.ok(
      !publicationIssues(invitation).some((issue) =>
        issue.path.startsWith("venue"),
      ),
    );
    invitation.venue = {
      latitude: null,
      longitude: null,
      mapUrl: "https://yandex.uz/maps/org/12345/",
    };
    assert.ok(
      !publicationIssues(invitation).some((issue) =>
        issue.path.startsWith("venue"),
      ),
    );
  }
});

test("QR-free paper needs a name and either an address or a location, never both", () => {
  for (const templateId of ["mayin-novda", "gulbarg"]) {
    const invitation = normalizeInvitation({
      ...completeInvitation(),
      templateId,
    });
    assert.deepEqual(publicationIssues(invitation), []);
    invitation.content["uz-Latn"].address = "";
    const issues = publicationIssues(invitation);
    assert.equal(issues.length, 1);
    assert.match(issues[0].message, /to‘liq manzilni yozing yoki Yandex Maps/);
    invitation.venue = { latitude: 41.3, longitude: 69.2, mapUrl: "" };
    assert.deepEqual(publicationIssues(invitation), []);
    invitation.content["uz-Latn"].venueName = "";
    assert.ok(
      publicationIssues(invitation).some((issue) =>
        issue.path.endsWith(".venueName"),
      ),
    );
  }
});

test("exact map destinations reject text searches, browsing centers, unsafe URLs and invalid points", () => {
  for (const mapUrl of [
    "",
    "https://yandex.uz/maps/?text=hall",
    "https://yandex.uz/maps/?ll=69.2,41.3",
    "https://evil.example/maps/org/123/",
    "https://user:password@yandex.uz/maps/org/123/",
    "http://yandex.uz/maps/org/123/",
    "https://yandex.uz/maps/?pt=999,999",
    "https://yandex.uz/maps/?pt=,41.3",
  ])
    assert.equal(
      hasExactVenueLocation({ latitude: null, longitude: null, mapUrl }),
      false,
      mapUrl,
    );
  for (const mapUrl of [
    "https://yandex.ru/maps/org/123/",
    "https://yandex.uz/maps/?pt=69.2,41.3,pm2rdm",
    "https://yandex.uz/maps/?whatshere%5Bpoint%5D=69.2,41.3",
  ])
    assert.equal(
      hasExactVenueLocation({ latitude: null, longitude: null, mapUrl }),
      true,
      mapUrl,
    );
});

test("every validation path maps to the right field, first missing name and stable program row", () => {
  const invitation = completeInvitation();
  invitation.content["uz-Latn"].people = ["First name", ""];
  invitation.program = [
    { id: "first-row", time: "bad" },
    { id: "next-row", time: "18:00" },
  ];
  const expected: Record<string, string> = {
    "content.uz-Latn.people": "people.1",
    "content.uz-Latn.message": "message",
    "content.uz-Latn.eventLabel": "eventLabel",
    "content.uz-Latn.venueName": "venueName",
    "content.uz-Latn.address": "address",
    "content.ru.programTitles.next-row": "program.next-row.title",
    "program.0.time": "program.first-row.time",
    program: "program",
    startsAt: "startsAt",
    timezone: "timezone",
    templateId: "templateId",
    venue: "venue.mapUrl",
    "venue.mapUrl": "venue.mapUrl",
    gift: "gift.cardNumber",
    "gift.cardNumber": "gift.cardNumber",
    "contacts.phoneNumber": "contacts.phoneNumber",
    "contacts.telegramUsername": "contacts.telegramUsername",
    "rsvp.deadline": "rsvp.deadline",
    "gallery.0.url": "gallery.0.url",
    "templateData.wedivo-pulau-sehati.secondaryEvent.date":
      "secondaryEvent.date",
  };
  for (const [path, target] of Object.entries(expected))
    assert.equal(
      issueTargetPath({ path, message: "test", section: 0 }, invitation),
      target,
      path,
    );
  invitation.gift.cardNumber = "8600123456789012";
  assert.equal(
    issueTargetPath({ path: "gift", message: "test", section: 3 }, invitation),
    "gift.cardHolder",
  );
});
