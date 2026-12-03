import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeInvitation,
  templateCapabilities,
} from "../packages/contracts/src/capabilities";
import { publicationIssues } from "../packages/contracts/src/publication";
import {
  studioSavePayload,
  unsupportedInvitationInputs,
} from "../packages/contracts/src/studio-inputs";
import { completeInvitation } from "./fixtures/publication";

test("minimal paper downloads need only the fields the composition renders", () => {
  const invitation = normalizeInvitation({
    ...completeInvitation(),
    templateId: "mayin-novda",
  });
  assert.equal(invitation.content["uz-Latn"].message, "");
  assert.equal(invitation.content["uz-Latn"].eventLabel, "");
  assert.deepEqual(publicationIssues(invitation), []);
  assert.equal(templateCapabilities(invitation.templateId).locationQr, false);

  const rose = normalizeInvitation({
    ...completeInvitation(),
    templateId: "gulbarg",
  });
  assert.equal(templateCapabilities(rose.templateId).locationQr, false);
  rose.content["uz-Latn"].message = "";
  assert.ok(
    publicationIssues(rose).some((issue) => issue.path.endsWith(".message")),
  );

  const web = completeInvitation();
  web.content["uz-Latn"].message = "";
  assert.ok(
    publicationIssues(web).some((issue) => issue.path.endsWith(".message")),
  );
});

test("omitted paper copy is hidden, rejects new edits and survives a switch unchanged", () => {
  const previous = completeInvitation();
  previous.templateId = "gulbarg";
  previous.content["uz-Latn"].hosts = "Authored family signature";
  const switched = { ...previous, templateId: "mayin-novda" };
  const payload = studioSavePayload(switched, previous);
  assert.deepEqual(unsupportedInvitationInputs(payload, previous), []);
  assert.equal(
    payload.content["uz-Latn"].hosts,
    previous.content["uz-Latn"].hosts,
  );
  assert.equal(
    payload.content["uz-Latn"].message,
    previous.content["uz-Latn"].message,
  );
  const projected = normalizeInvitation(payload);
  assert.equal(projected.content["uz-Latn"].hosts, "");
  assert.equal(projected.content["uz-Latn"].message, "");
  assert.deepEqual(
    normalizeInvitation({ ...payload, templateId: "gulbarg" }).content[
      "uz-Latn"
    ].hosts,
    previous.content["uz-Latn"].hosts,
  );

  const forged = structuredClone(payload);
  forged.content["uz-Latn"].message = "New invisible text";
  forged.content["uz-Latn"].hosts = "New invisible signature";
  assert.deepEqual(
    unsupportedInvitationInputs(forged, previous)
      .map((issue) => issue.path)
      .sort(),
    ["content.uz-Latn.hosts", "content.uz-Latn.message"],
  );
  const newPayload = studioSavePayload(switched);
  assert.equal(newPayload.content["uz-Latn"].message, "");
  assert.equal(newPayload.content["uz-Latn"].hosts, "");
});
