// Apply only the requested removal, under the standard migration lock.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { getDb, closeDb } from "../../packages/database/src/index";

const ids = ["lola-maktubi", "moviy-ravoq", "moviy-ravoq-card"];
const migration = "0248_remove_two_paper_invitations.sql";
const sql = getDb();
try {
  if (process.argv.includes("--apply")) {
    const source = await readFile(
      new URL(
        `../../packages/database/migrations/${migration}`,
        import.meta.url,
      ),
      "utf8",
    );
    await sql.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(74920318)`;
      // Serialize catalog mutations; foreign keys protect concurrent creator use.
      await tx`LOCK TABLE templates IN SHARE ROW EXCLUSIVE MODE`;
      for (const table of [
        "invitations",
        "payment_orders",
        "platform_payments",
        "admin_invitation_grants",
      ]) {
        const [usage] = await tx.unsafe(
          `SELECT count(*)::int AS count FROM ${table} WHERE template_id = ANY($1::text[])`,
          [ids],
        );
        assert.equal(
          usage.count,
          0,
          `${table}: removal must not delete or move existing records`,
        );
      }
      const [draftUsage] = await tx`
        SELECT count(*)::int AS count FROM invitations
        WHERE data::text LIKE '%lola-maktubi%' OR data::text LIKE '%moviy-ravoq%'
      `;
      assert.equal(
        draftUsage.count,
        0,
        "Resolve saved hidden template data before removal",
      );
      const before =
        await tx`SELECT * FROM templates WHERE id NOT IN ${tx(ids)} ORDER BY id`;
      const linksBefore =
        await tx`SELECT * FROM static_location_short_links ORDER BY code`;
      const applied =
        await tx`SELECT name FROM schema_migrations WHERE name=${migration}`;
      if (!applied.length) {
        await tx.unsafe(source);
        await tx`INSERT INTO schema_migrations(name) VALUES(${migration})`;
      }
      assert.equal(
        (await tx`SELECT id FROM templates WHERE id IN ${tx(ids)}`).length,
        0,
      );
      assert.deepEqual(
        [
          ...(await tx`SELECT * FROM templates WHERE id NOT IN ${tx(ids)} ORDER BY id`),
        ],
        [...before],
      );
      assert.deepEqual(
        [
          ...(await tx`SELECT * FROM static_location_short_links ORDER BY code`),
        ],
        [...linksBefore],
      );
    });
    console.log(
      "Applied requested removal; other templates and printed QR redirects preserved.",
    );
  }
  console.log(
    JSON.stringify({
      removedRows: await sql`SELECT id FROM templates WHERE id IN ${sql(ids)}`,
      remainingAssignments:
        await sql`SELECT template_id FROM template_category_assignments WHERE template_id IN ${sql(ids)}`,
      remainingEventSupport:
        await sql`SELECT template_id FROM template_supported_event_types WHERE template_id IN ${sql(ids)}`,
      migration:
        await sql`SELECT name FROM schema_migrations WHERE name=${migration}`,
    }),
  );
} finally {
  await closeDb();
}
