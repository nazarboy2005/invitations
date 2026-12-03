import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { templateById } from "../packages/contracts/src/index";
import { STATIC_IMAGE_DESIGNS } from "../apps/web/src/templates/static-registry";

const ids = ["lola-maktubi", "moviy-ravoq", "moviy-ravoq-card"];
const migration = readFileSync(
  "packages/database/migrations/0248_remove_two_paper_invitations.sql",
  "utf8",
);

test("removed paper designs have no catalog, renderer or packaged assets; distinct designs survive", () => {
  for (const id of ids) {
    assert.equal(templateById(id), undefined);
    assert.equal(STATIC_IMAGE_DESIGNS[id], undefined);
    assert.equal(existsSync(`apps/web/src/templates/${id}`), false);
    assert.equal(existsSync(`apps/web/public/templates/${id}`), false);
  }
  for (const id of [
    "lola",
    "moviy-osmon",
    "sahar-ifori",
    "oq-atirgul",
    "mayin-novda",
    "gulbarg",
  ]) {
    assert.ok(templateById(id), `${id} must remain available`);
  }
});

test("removal cascades catalog associations but refuses to delete used templates", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE templates (id text PRIMARY KEY);
      CREATE TABLE invitations (template_id text REFERENCES templates(id));
      CREATE TABLE payment_orders (template_id text REFERENCES templates(id));
      CREATE TABLE template_category_assignments (template_id text REFERENCES templates(id) ON DELETE CASCADE);
      CREATE TABLE template_supported_event_types (template_id text REFERENCES templates(id) ON DELETE CASCADE);
      INSERT INTO templates VALUES ('lola-maktubi'), ('moviy-ravoq'), ('moviy-ravoq-card'), ('lola'), ('sahar-ifori');
      INSERT INTO template_category_assignments SELECT id FROM templates;
      INSERT INTO template_supported_event_types SELECT id FROM templates;
      INSERT INTO invitations VALUES ('lola-maktubi');
    `);
    await assert.rejects(db.exec(migration), /foreign key constraint/i);
    await db.exec(
      "DELETE FROM invitations; INSERT INTO payment_orders VALUES ('moviy-ravoq');",
    );
    await assert.rejects(db.exec(migration), /foreign key constraint/i);
    await db.exec("DELETE FROM payment_orders;");
    await db.exec(migration);
    await db.exec(migration); // Safe to replay when already absent.
    for (const table of [
      "templates",
      "template_category_assignments",
      "template_supported_event_types",
    ]) {
      assert.deepEqual(
        (
          await db.query(
            `SELECT ${table === "templates" ? "id" : "template_id"} AS id FROM ${table} ORDER BY 1`,
          )
        ).rows,
        [{ id: "lola" }, { id: "sahar-ifori" }],
      );
    }
  } finally {
    await db.close();
  }
});
