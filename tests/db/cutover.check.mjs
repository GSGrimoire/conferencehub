// Databasetest med rigtige samtidige forbindelser: skiftet fra den gamle create_group til
// gruppekvoten i *_bound_group_and_suggestion_writes.sql. Kører ikke med de almindelige
// tests, fordi den kræver en rigtig Postgres (embedded-postgres henter PostgreSQL 17):
//
//   npm i --prefix /tmp/pg embedded-postgres@17.12.0-beta.19 pg
//   EMBEDDED_PG=/tmp/pg/node_modules node tests/db/cutover.check.mjs
//
// initdb kører ikke som root; kør som en almindelig bruger.

import { readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const require = createRequire(join(process.env.EMBEDDED_PG || join(process.cwd(), "node_modules"), "x.js"));
const EmbeddedPostgres = (await import(require.resolve("embedded-postgres"))).default;
const { Client } = require("pg");

const dir = new URL("../../supabase/migrations/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const quotaFile = files.find((f) => f.endsWith("_bound_group_and_suggestion_writes.sql"));
const before = files.slice(0, files.indexOf(quotaFile));
const quotaSql = readFileSync(new URL(quotaFile, dir), "utf8");
const quotaBody = quotaSql.replace(/^\s*begin;/, "").replace(/commit;\s*$/, "");
assert.notEqual(quotaBody, quotaSql, "migrationen skal starte med begin; og slutte med commit;");

const U1 = "00000000-0000-4000-8000-0000000000a1", U2 = "00000000-0000-4000-8000-0000000000a2";
const dataDir = mkdtempSync(join(tmpdir(), "ch-cutover-"));
const port = 15432 + Math.floor(Math.random() * 1000);
const pg = new EmbeddedPostgres({ databaseDir: dataDir, user: "postgres", password: "postgres", port, persistent: false, onLog: () => {} });
await pg.initialise();
await pg.start();

const connect = async (database) => {
  const c = new Client({ host: "localhost", port, user: "postgres", password: "postgres", database });
  c.on("error", () => {}); // forbindelser, der stadig er åbne, når serveren stoppes
  await c.connect();
  return c;
};
// En forbindelse, der opfører sig som PostgREST for en indlogget bruger.
const asUser = async (database, user) => {
  const c = await connect(database);
  await c.query("set role authenticated");
  await c.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
  return c;
};
const waitUntilBlocked = async (admin, pids) => {
  for (let i = 0; i < 200; i++) {
    const { rows } = await admin.query("select count(*)::int n from unnest($1::int[]) p where cardinality(pg_blocking_pids(p)) > 0", [pids]);
    if (rows[0].n === pids.length) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("forbindelserne blev aldrig blokeret");
};
const settle = (p) => p.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e }));

let passed = 0;
const check = async (name, fn) => {
  try { await fn(); } catch (e) { console.log(`not ok - ${name}\n  ${e.message}`); throw e; }
  passed++; console.log(`ok - ${name}`);
};

const root = await connect("postgres");
await root.query(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
`);

// Én database pr. scenarie, migreret frem til lige før gruppekvoten. U1 har allerede 10 grupper.
async function database(name) {
  await root.query(`create database ${name}`);
  const db = await connect(name);
  await db.query(`
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on sequences to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
  `);
  for (const f of before) await db.query(readFileSync(new URL(f, dir), "utf8"));
  await db.query(`insert into auth.users (id, email) values ('${U1}', 'u1@example.org'), ('${U2}', 'u2@example.org')`);
  const u1 = await asUser(name, U1);
  for (let i = 0; i < 10; i++) await u1.query("select create_group($1)", [`Gammel ${i + 1}`]);
  await u1.end();
  return db;
}
const creatorOf = async (db, groupName) =>
  (await db.query(`select c.user_id from public.groups g
    left join conferencehub_private.group_creators c on c.group_id = g.id where g.name = $1`, [groupName])).rows.map((r) => r.user_id);

try {
  await check("gammelt kald, der er i gang, når migrationen starter, får en opretter", async () => {
    const db = await database("cutover_running");
    const x = await asUser("cutover_running", U2);
    await x.query("begin");
    await x.query("select create_group('I gang')");
    const migration = await connect("cutover_running");
    const migrating = settle(migration.query(quotaSql));
    await waitUntilBlocked(db, [migration.processID]);
    await x.query("commit");
    const result = await migrating;
    assert.ok(result.ok, result.e?.message);
    assert.deepEqual(await creatorOf(db, "I gang"), [U2]);
    assert.equal((await db.query("select count(*)::int n from conferencehub_private.group_creators where user_id = $1", [U1])).rows[0].n, 10);
    await Promise.all([x.end(), migration.end(), db.end()]);
  });

  await check("gamle kald, der venter på migrationens lås, tæller med og overholder kvoten", async () => {
    const db = await database("cutover_waiting");
    const migration = await connect("cutover_waiting");
    await migration.query("begin");
    await migration.query(quotaBody);
    const under = await asUser("cutover_waiting", U2);
    const over = await asUser("cutover_waiting", U1);
    const underCall = settle(under.query("select create_group('Venter under grænsen') as id"));
    const overCall = settle(over.query("select create_group('Venter over grænsen') as id"));
    await waitUntilBlocked(db, [under.processID, over.processID]);
    await migration.query("commit");
    const [u, o] = await Promise.all([underCall, overCall]);
    assert.ok(u.ok, u.e?.message);
    assert.deepEqual(await creatorOf(db, "Venter under grænsen"), [U2]);
    assert.ok(!o.ok, "U1 havde allerede 10 grupper");
    assert.match(o.e.message, /10 aktive grupper/);
    assert.equal((await db.query("select count(*)::int n from public.groups where name = 'Venter over grænsen'")).rows[0].n, 0);
    assert.equal((await db.query(`select count(*)::int n from public.groups g
      where not exists (select 1 from conferencehub_private.group_creators c where c.group_id = g.id)`)).rows[0].n, 0);
    await Promise.all([under.end(), over.end(), migration.end(), db.end()]);
  });

  await check("efter migrationen: to samtidige kald om den sidste plads giver én gruppe", async () => {
    const db = await database("after_cutover");
    await db.query(quotaSql);
    const u2 = await asUser("after_cutover", U2);
    for (let i = 0; i < 9; i++) await u2.query("select create_group($1)", [`Ny ${i + 1}`]);
    const holder = await asUser("after_cutover", U2);
    const racer = await asUser("after_cutover", U2);
    await holder.query("begin");
    await holder.query("select create_group('Sidste A')");
    const raced = settle(racer.query("select create_group('Sidste B')"));
    await waitUntilBlocked(db, [racer.processID]);
    await holder.query("commit");
    const r = await raced;
    assert.ok(!r.ok);
    assert.match(r.e.message, /10 aktive grupper/);
    assert.equal((await db.query("select count(*)::int n from conferencehub_private.group_creators where user_id = $1", [U2])).rows[0].n, 10);
    await Promise.all([u2.end(), holder.end(), racer.end(), db.end()]);
  });

  await check("en afbrudt migration ruller helt tilbage", async () => {
    const db = await database("rolled_back");
    await db.query("insert into public.suggestions (user_id, name) values ($1, '')", [U2]);
    await db.query("begin");
    await db.query(quotaBody);
    await db.query("rollback");
    assert.equal((await db.query("select to_regclass('conferencehub_private.group_creators') as t")).rows[0].t, null);
    assert.equal((await db.query("select count(*)::int n from pg_trigger where tgrelid = 'public.suggestions'::regclass and not tgisinternal")).rows[0].n, 0);
    const u2 = await asUser("rolled_back", U2);
    await u2.query("select create_group('Efter tilbagerulning')");
    await u2.query("select public.delete_my_account()");
    assert.deepEqual((await db.query("select user_id, name from public.suggestions")).rows, [{ user_id: null, name: "" }]);
    await Promise.all([u2.end(), db.end()]);
  });

  await check("gammelt ugyldigt forslag: kontosletning efter migrationen anonymiserer det", async () => {
    const db = await database("legacy_suggestion");
    await db.query("insert into public.suggestions (user_id, name) values ($1, ''), ($2, '   ')", [U1, U2]);
    await db.query(quotaSql);
    const u1 = await asUser("legacy_suggestion", U1);
    await u1.query("select public.delete_my_account()");
    assert.deepEqual((await db.query("select user_id, name from public.suggestions order by id")).rows,
      [{ user_id: null, name: "" }, { user_id: U2, name: "   " }]);
    const u2 = await asUser("legacy_suggestion", U2);
    await assert.rejects(u2.query("insert into public.suggestions (user_id, name) values ($1, '')", [U2]), /suggestions_input_limits/);
    await Promise.all([u1.end(), u2.end(), db.end()]);
  });
} finally {
  await root.end();
  await pg.stop();
  rmSync(dataDir, { recursive: true, force: true });
}

console.log(`\n${passed} samtidighedstests bestået (PostgreSQL ${pg.opts?.version ?? "17"})`);
