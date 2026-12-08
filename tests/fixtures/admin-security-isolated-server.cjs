// Test-only preload for the production Next server. No configured database,
// payment provider, Telegram account or external network is used.
if (
  process.env.ADMIN_SECURITY_LOCAL_FIXTURE !== "1" ||
  process.env.APP_URL !== "https://admin-security.invalid" ||
  process.env.DATABASE_URL !== "postgres://isolated-admin-security"
)
  throw new Error("Admin security fixture requires its isolated configuration");

const { PGlite } = require("@electric-sql/pglite");
const { readFileSync } = require("node:fs");
const { createHash } = require("node:crypto");
const seed = JSON.parse(readFileSync(process.env.ADMIN_SECURITY_SEED, "utf8"));
const db = new PGlite();
const ready = (async () => {
  for (const migration of seed.migrations)
    await db.exec(readFileSync(migration, "utf8"));
  await db.exec(
    "ALTER TABLE templates ADD COLUMN pinned_order bigint; ALTER TABLE templates ADD COLUMN visitor_features jsonb NOT NULL DEFAULT '{}'; ALTER TABLE templates ADD COLUMN format text NOT NULL DEFAULT 'web';",
  );
  await db.query(
    "INSERT INTO templates(id,name,price_minor,published) VALUES('mayin-novda','Mayin novda',500000,true),('anor','Anor',4900000,true)",
  );
  await db.query(
    "INSERT INTO template_supported_event_types(template_id,event_type) VALUES('mayin-novda','wedding'),('anor','wedding')",
  );
  for (const account of seed.accounts) {
    await db.query(
      "INSERT INTO users(id,telegram_user_id,display_name,is_admin,disabled_at) VALUES($1,$2,$3,$4,$5)",
      [
        account.id,
        account.telegramId,
        account.name,
        account.admin,
        account.disabled ? new Date().toISOString() : null,
      ],
    );
    await db.query(
      "INSERT INTO sessions(user_id,token_hash,created_at,expires_at,absolute_expires_at,revoked_at) VALUES($1,$2,now()-$3::interval,now()+$4::interval,now()+interval '90 days',$5)",
      [
        account.id,
        createHash("sha256").update(account.token).digest("hex"),
        account.age || "0 days",
        account.expiry || "1 hour",
        account.revoked ? new Date().toISOString() : null,
      ],
    );
  }
  for (const card of seed.invitations)
    await db.query(
      "INSERT INTO invitations(id,owner_id,template_id,status,slug,data) VALUES($1,$2,$3,$4,$5,$6)",
      [
        card.data.id,
        card.ownerId,
        card.data.templateId,
        card.data.status,
        card.slug || null,
        JSON.stringify(card.data),
      ],
    );
})();

function tag(client, wait = Promise.resolve()) {
  let counter = 0;
  const sql = (parts, ...values) => {
    const fragment = { parts, values };
    let execution;
    return {
      fragment,
      then(resolve, reject) {
        execution ??= (async () => {
          await wait;
          const bindings = [];
          function compile({ parts, values }) {
            return parts
              .map((part, i) => {
                if (i >= values.length) return part;
                const value = values[i];
                if (value?.fragment) return part + compile(value.fragment);
                bindings.push(value);
                return part + `$${bindings.length}`;
              })
              .join("");
          }
          const query = compile(fragment);
          // PGlite is single-process; PostgreSQL advisory locking has no engine
          // implementation here. All actual access/ownership SQL still runs.
          if (/SELECT pg_try_advisory_xact_lock/.test(query))
            return [{ acquired: true }];
          return (await client.query(query, bindings)).rows;
        })();
        return execution.then(resolve, reject);
      },
    };
  };
  sql.json = JSON.stringify;
  sql.array = (value) => value;
  sql.begin = async (fn) => {
    await wait;
    return client.transaction((tx) => fn(tag(tx)));
  };
  sql.savepoint = async (fn) => {
    const name = `fixture_${++counter}`;
    await client.query(`SAVEPOINT ${name}`);
    try {
      const value = await fn(sql);
      await client.query(`RELEASE SAVEPOINT ${name}`);
      return value;
    } catch (error) {
      await client.query(`ROLLBACK TO SAVEPOINT ${name}`);
      throw error;
    }
  };
  sql.end = () => db.close();
  return sql;
}
globalThis.fotihaDatabase = tag(db, ready);
globalThis.fetch = async () => {
  throw new Error(
    "External requests forbidden by isolated admin security fixture",
  );
};
