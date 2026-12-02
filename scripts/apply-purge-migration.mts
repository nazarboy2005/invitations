import { readFile } from "node:fs/promises";
import { getDb, closeDb } from "../packages/database/src/index";
const name = "0245_permanent_invitation_deletion.sql",
  db = getDb();
try {
  await db.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(74920318)`;
    if (
      (await tx`SELECT name FROM schema_migrations WHERE name=${name}`).length
    )
      return;
    await tx.unsafe(
      await readFile(
        new URL("../packages/database/migrations/" + name, import.meta.url),
        "utf8",
      ),
    );
    await tx`INSERT INTO schema_migrations(name) VALUES(${name})`;
    console.log("Applied " + name);
  });
} finally {
  await closeDb();
}
