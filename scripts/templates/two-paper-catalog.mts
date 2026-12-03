// Scoped catalog release: never applies unrelated pending migrations.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { getDb, closeDb } from "../../packages/database/src/index";

const ids = ["mayin-novda", "gulbarg"];
const sql = getDb();
try {
  const apply = process.argv
    .find((arg) => arg.startsWith("--apply="))
    ?.slice(8);
  const allowed = [
    "0246_register_two_paper_invitations.sql",
    "0247_publish_two_paper_invitations.sql",
  ];
  if (apply) {
    assert.ok(
      allowed.includes(apply),
      "Only these two additive migrations are allowed",
    );
    const source = await readFile(
      new URL(`../../packages/database/migrations/${apply}`, import.meta.url),
      "utf8",
    );
    await sql.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(74920318)`;
      const before =
        await tx`SELECT id,published,price_minor FROM templates WHERE id NOT IN ${tx(ids)} ORDER BY id`;
      const applied =
        await tx`SELECT name FROM schema_migrations WHERE name=${apply}`;
      if (!applied.length) {
        if (apply === allowed[1])
          assert.equal(
            (
              await tx`SELECT name FROM schema_migrations WHERE name=${allowed[0]}`
            ).length,
            1,
          );
        await tx.unsafe(source);
        await tx`INSERT INTO schema_migrations(name) VALUES(${apply})`;
      }
      const after =
        await tx`SELECT id,published,price_minor FROM templates WHERE id NOT IN ${tx(ids)} ORDER BY id`;
      assert.deepEqual(
        [...after],
        [...before],
        "Existing catalog rows must remain unchanged",
      );
    });
    console.log(
      `Applied or already present: ${apply}; existing catalog preserved`,
    );
  }
  console.log(
    JSON.stringify(
      {
        migrations:
          await sql`SELECT name FROM schema_migrations ORDER BY name DESC LIMIT 5`,
        templates:
          await sql`SELECT t.id,t.name,t.published,t.format,t.price_minor,t.currency,t.visitor_features,
      ARRAY(SELECT event_type FROM template_supported_event_types WHERE template_id=t.id ORDER BY event_type) AS events,
      ARRAY(SELECT category_id FROM template_category_assignments WHERE template_id=t.id ORDER BY category_id) AS categories
      FROM templates t WHERE t.id IN ${sql(ids)} ORDER BY t.id`,
      },
      null,
      2,
    ),
  );
} finally {
  await closeDb();
}
