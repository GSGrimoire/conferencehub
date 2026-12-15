// Databasetest med rigtige samtidige forbindelser: to synkroniseringer af kataloget
// (sync_catalogue_snapshot) overlapper. Kører ikke med de almindelige tests, fordi den kræver
// en rigtig Postgres (embedded-postgres henter PostgreSQL 17):
//
//   npm i --prefix /tmp/pg embedded-postgres@17.12.0-beta.19 pg
//   EMBEDDED_PG=/tmp/pg/node_modules node tests/db/sync-concurrency.check.mjs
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
const dataDir = mkdtempSync(join(tmpdir(), "ch-sync-"));
const port = 16432 + Math.floor(Math.random() * 1000);
const pg = new EmbeddedPostgres({ databaseDir: dataDir, user: "postgres", password: "postgres", port, persistent: false, onLog: () => {} });
await pg.initialise();
await pg.start();

const connect = async (role) => {
  const c = new Client({ host: "localhost", port, user: "postgres", password: "postgres", database: "postgres" });
  c.on("error", () => {});
  await c.connect();
  if (role) await c.query(`set role ${role}`);
  return c;
};
const waitUntilBlocked = async (admin, pid) => {
  for (let i = 0; i < 200; i++) {
    const { rows } = await admin.query("select cardinality(pg_blocking_pids($1)) > 0 as blocked", [pid]);
    if (rows[0].blocked) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("forbindelsen blev aldrig blokeret");
};

let passed = 0;
const check = async (name, fn) => {
  try { await fn(); } catch (e) { console.log(`not ok - ${name}\n  ${e.message}`); throw e; }
  passed++; console.log(`ok - ${name}`);
};

const admin = await connect();
await admin.query(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
`);
for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  await admin.query(readFileSync(new URL(f, dir), "utf8"));
}

// Revision n: commit "n" * 40 with generation n (see the migration). quote defaults to the
// revision, so the same n always sends the same payload.
const sync = (client, n, start, { generation = n, quote = `Revision ${n}` } = {}) => client.query(
  "select public.sync_catalogue_snapshot($1::jsonb, $2::jsonb, $3::jsonb, $4::jsonb) as r", [
    JSON.stringify({ sha: String(n).repeat(40), generation }),
    JSON.stringify([{ id: "x", name: "X" }]),
    JSON.stringify([{ id: "x-2027", series_id: "x", name: "X 2027", start_date: start }]),
    JSON.stringify([{ edition_id: "x-2027", field: "start", value: start, source_url: "https://x.example.org/", quote, fetched_at: "2026-12-01" }]),
  ]).then((r) => r.rows[0].r);
const state = async () => {
  const { rows } = await admin.query(`select e.start_date::text start, v.value, v.quote, s.revision_sha
    from editions e cross join evidence v cross join catalogue_sync_state s where e.id = 'x-2027'`);
  return rows;
};

try {
  await check("en ældre kørsel, der venter på en nyere, overskriver intet", async () => {
    const newer = await connect("service_role"), older = await connect("service_role");
    await newer.query("begin");
    assert.equal(await sync(newer, 2, "2027-06-02"), "applied");
    const late = sync(older, 1, "2027-05-01");
    await waitUntilBlocked(admin, older.processID);
    // En læser ser hele det forrige (tomme) katalog, mens skrivningen er i gang.
    assert.deepEqual(await state(), []);
    await newer.query("commit");
    assert.equal(await late, "stale");
    assert.deepEqual(await state(), [{ start: "2027-06-02", value: "2027-06-02", quote: "Revision 2", revision_sha: "2".repeat(40) }]);
    await Promise.all([newer.end(), older.end()]);
  });

  await check("en nyere kørsel, der venter på en ældre, vinder bagefter", async () => {
    const older = await connect("service_role"), newer = await connect("service_role");
    await older.query("begin");
    // Revision 3 er nyere end den lagrede 2; revision 4 venter på den.
    assert.equal(await sync(older, 3, "2027-06-03"), "applied");
    const late = sync(newer, 4, "2027-06-04");
    await waitUntilBlocked(admin, newer.processID);
    assert.equal((await state())[0].quote, "Revision 2");
    await older.query("commit");
    assert.equal(await late, "applied");
    assert.deepEqual(await state(), [{ start: "2027-06-04", value: "2027-06-04", quote: "Revision 4", revision_sha: "4".repeat(40) }]);
    await Promise.all([newer.end(), older.end()]);
  });

  await check("en kørsel, der fejler, efterlader det sidste katalog", async () => {
    const writer = await connect("service_role");
    await assert.rejects(writer.query(
      "select public.sync_catalogue_snapshot($1::jsonb, $2::jsonb, $3::jsonb, $4::jsonb)", [
        JSON.stringify({ sha: "5".repeat(40), generation: 5 }),
        JSON.stringify([{ id: "x", name: "X" }]),
        JSON.stringify([{ id: "x-2027", series_id: "missing-series", name: "X 2027", start_date: "2027-06-05" }]),
        JSON.stringify([{ edition_id: "x-2027", field: "start", value: "2027-06-05", source_url: "https://x.example.org/", quote: "Revision 5", fetched_at: "2026-12-01" }]),
      ]), /foreign key/);
    assert.equal((await state())[0].quote, "Revision 4");
    await writer.end();
  });

  await check("samme kørsel to gange samtidig: den ventende svarer 'unchanged'", async () => {
    const first = await connect("service_role"), retry = await connect("service_role");
    await first.query("begin");
    assert.equal(await sync(first, 6, "2027-06-06"), "applied");
    const late = sync(retry, 6, "2027-06-06");
    await waitUntilBlocked(admin, retry.processID);
    await first.query("commit");
    assert.equal(await late, "unchanged");
    assert.deepEqual(await state(), [{ start: "2027-06-06", value: "2027-06-06", quote: "Revision 6", revision_sha: "6".repeat(40) }]);
    await Promise.all([first.end(), retry.end()]);
  });

  await check("samme kørsel, mens et første forsøg rulles tilbage: gentagelsen udgives", async () => {
    const first = await connect("service_role"), retry = await connect("service_role");
    await first.query("begin");
    assert.equal(await sync(first, 7, "2027-06-07"), "applied");
    const late = sync(retry, 7, "2027-06-07");
    await waitUntilBlocked(admin, retry.processID);
    await first.query("rollback");
    assert.equal(await late, "applied");
    assert.deepEqual(await state(), [{ start: "2027-06-07", value: "2027-06-07", quote: "Revision 7", revision_sha: "7".repeat(40) }]);
    await Promise.all([first.end(), retry.end()]);
  });

  await check("to forskellige commits med samme generation samtidig: den anden afvises", async () => {
    const one = await connect("service_role"), other = await connect("service_role");
    await one.query("begin");
    assert.equal(await sync(one, 8, "2027-06-08"), "applied");
    const late = sync(other, 9, "2027-06-09", { generation: 8 });
    await waitUntilBlocked(admin, other.processID);
    await one.query("commit");
    await assert.rejects(late, /conflicting_catalogue_revision/);
    assert.deepEqual(await state(), [{ start: "2027-06-08", value: "2027-06-08", quote: "Revision 8", revision_sha: "8".repeat(40) }]);
    await Promise.all([one.end(), other.end()]);
  });
} finally {
  await admin.end();
  await pg.stop();
  rmSync(dataDir, { recursive: true, force: true });
}

console.log(`\n${passed} samtidighedstests bestået`);
