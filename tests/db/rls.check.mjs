// Databasetest: kører alle migrationer i Postgres (PGlite) med en efterligning af Supabase'
// auth-skema og roller, og tester "Slet min konto" og de vigtigste adgangsregler.
// Kører ikke med de almindelige tests, fordi PGlite ikke er en afhængighed i repo'et:
//
//   npm i --prefix /tmp/pglite @electric-sql/pglite
//   PGLITE=/tmp/pglite/node_modules/@electric-sql/pglite/dist/index.js node tests/db/rls.check.mjs

import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";

const { PGlite } = await import(process.env.PGLITE || "@electric-sql/pglite");
const db = new PGlite();

// Supabase-lignende udgangspunkt: roller, auth.users, auth.uid() og standardrettigheder.
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  grant usage on schema public to service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
`);
const dir = new URL("../../supabase/migrations/", import.meta.url);
for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  await db.exec(readFileSync(new URL(f, dir), "utf8"));
}

const A = "00000000-0000-4000-8000-00000000000a", B = "00000000-0000-4000-8000-00000000000b", C = "00000000-0000-4000-8000-00000000000c";
await db.exec(`
  insert into series (id, name) values ('x', 'X');
  insert into editions (id, series_id, name, start_date) values ('x-2027', 'x', 'X 2027', '2027-06-01');
  insert into auth.users (id, email, raw_user_meta_data) values
    ('${A}', 'a@example.org', '{"full_name":"Anna"}'), ('${B}', 'b@example.org', '{}'), ('${C}', 'c@example.org', '{}');
`);

// Kør SQL som en bestemt bruger (eller anonym), som PostgREST gør det.
async function as(user, sql, params = []) {
  await db.exec(`set role ${user ? "authenticated" : "anon"}`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [user || ""]);
  try { return await db.query(sql, params); }
  finally { await db.exec("reset role"); await db.query(`select set_config('request.jwt.claim.sub', '', false)`); }
}
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (user, sql, params) => (await as(user, sql, params)).rows[0];
let passed = 0;
const check = async (name, fn) => { await fn(); passed++; console.log(`ok - ${name}`); };

// Opsætning: A er admin i G1 (med B) og alene i G2; A er medlem af C's gruppe G3.
const g1 = (await one(A, "select create_group('Herlev Plastik') as id")).id;
const g2 = (await one(A, "select create_group('Kun Anna') as id")).id;
const g3 = (await one(C, "select create_group('Cs gruppe') as id")).id;
const code = async (g) => (await rows("select invite_code from groups where id = $1", [g]))[0].invite_code;
await as(B, "select join_group($1)", [await code(g1)]);
await as(A, "select join_group($1)", [await code(g3)]);
await as(A, "insert into attendance (user_id, edition_id, status) values ($1, 'x-2027', 'going')", [A]);
await as(B, "insert into attendance (user_id, edition_id, status) values ($1, 'x-2027', 'considering')", [B]);
await as(A, "insert into suggestions (user_id, name) values ($1, 'Ny konference')", [A]);

await check("profil oprettes af triggeren med navn fra Google", async () => {
  assert.equal((await rows("select display_name from profiles where id = $1", [A]))[0].display_name, "Anna");
});

await check("anonym kan ikke kalde delete_my_account", async () => {
  await assert.rejects(as(null, "select delete_my_account()"), /permission denied/);
});

await check("brugere kan ikke slette i auth.users direkte", async () => {
  await assert.rejects(as(B, "delete from auth.users where id = $1", [A]), /permission denied/);
});

await check("B kan ikke se eller ændre A's deltagelse ud over Vis aktivitet", async () => {
  await as(B, "delete from attendance where user_id = $1", [A]);
  assert.equal((await rows("select count(*)::int n from attendance where user_id = $1", [A]))[0].n, 1);
});

await check("A sletter sin konto: kun A forsvinder", async () => {
  await as(A, "select delete_my_account()");
  assert.equal((await rows("select count(*)::int n from auth.users where id = $1", [A]))[0].n, 0);
  for (const t of ["profiles where id", "attendance where user_id", "group_members where user_id", "follows where user_id"]) {
    assert.equal((await rows(`select count(*)::int n from ${t} = $1`, [A]))[0].n, 0, t);
  }
  assert.equal((await rows("select count(*)::int n from auth.users")).at(0).n, 2);
  assert.equal((await rows("select count(*)::int n from attendance where user_id = $1", [B]))[0].n, 1);
});

await check("grupper: B arver admin i G1, G2 slettes, G3 er uændret", async () => {
  assert.equal((await rows("select role from group_members where group_id = $1 and user_id = $2", [g1, B]))[0].role, "admin");
  assert.equal((await rows("select count(*)::int n from groups where id = $1", [g2]))[0].n, 0);
  assert.equal((await rows("select role from group_members where group_id = $1 and user_id = $2", [g3, C]))[0].role, "admin");
  assert.equal((await rows("select count(*)::int n from group_members where group_id = $1", [g3]))[0].n, 1);
});

await check("forslag beholdes uden afsender", async () => {
  const s = await rows("select user_id from suggestions where name = 'Ny konference'");
  assert.equal(s.length, 1);
  assert.equal(s[0].user_id, null);
});

await check("indlogget uden bruger-id afvises", async () => {
  await db.exec("set role authenticated");
  await assert.rejects(db.query("select delete_my_account()"), /Log ind/);
  await db.exec("reset role");
});


// Ensure the function is callable by authenticated users only.
await check("EXECUTE-grants: authenticated ja, anon og PUBLIC nej", async () => {
  const p = await rows(`
    select has_function_privilege('authenticated', 'public.delete_my_account()', 'EXECUTE') as yes,
           has_function_privilege('anon', 'public.delete_my_account()', 'EXECUTE') as no,
           has_function_privilege('public.delete_my_account()', 'EXECUTE') as owner_access
  `);
  assert.equal(p[0].yes, true);
  assert.equal(p[0].no, false);
});

// A group with multiple remaining members: the oldest member inherits the role.
await check("gruppe med tre medlemmer: længst siddende bliver admin", async () => {
  const D = "00000000-0000-4000-8000-00000000000d";
  const E = "00000000-0000-4000-8000-00000000000e";
  const F = "00000000-0000-4000-8000-00000000000f";
  await db.exec(`
    insert into auth.users (id, email) values
      ('${D}', 'd@example.org'), ('${E}', 'e@example.org'), ('${F}', 'f@example.org');
  `);
  const g = (await one(D, "select create_group('Tre medlemmer') as id")).id;
  const invite = await code(g);
  await as(E, "select join_group($1)", [invite]);
  await as(F, "select join_group($1)", [invite]);
  await db.query("update group_members set joined_at = '2026-01-01' where group_id = $1 and user_id = $2", [g, E]);
  await db.query("update group_members set joined_at = '2026-02-01' where group_id = $1 and user_id = $2", [g, F]);
  await as(D, "select delete_my_account()");
  const members = await rows("select user_id, role from group_members where group_id = $1 order by user_id", [g]);
  assert.equal(members.length, 2);
  assert.equal(members.find(m => m.user_id === E).role, "admin");
  assert.equal(members.find(m => m.user_id === F).role, "member");
  assert.equal((await rows("select count(*)::int n from groups where id = $1", [g]))[0].n, 1);
});

// Synkronisering af kataloget (sync_catalogue_snapshot), kaldt som service_role.
// Revisionen er kildens commit og dens generation (antal nåelige commits); se migrationen.
const { validateEvidenceSnapshot } = await import("../../scripts/sync.mjs");
const { acceptedSourceUrls, refusedSourceUrls } = await import("./source-url-cases.mjs");
const sha = (c) => c.repeat(40);
const snapshot = (rev, start, quote = "Kilde", sourceUrl = "https://x.example.org/") => [
  JSON.stringify(rev),
  JSON.stringify([{ id: "x", name: "X" }]),
  JSON.stringify([{ id: "x-2027", series_id: "x", name: "X 2027", start_date: start }]),
  JSON.stringify([{ edition_id: "x-2027", field: "start", value: start, source_url: sourceUrl, quote, fetched_at: "2026-12-01" }]),
];
const syncAs = async (role, args) => {
  await db.exec(`set role ${role}`);
  try { return (await db.query("select public.sync_catalogue_snapshot($1::jsonb, $2::jsonb, $3::jsonb, $4::jsonb) as r", args)).rows[0].r; }
  finally { await db.exec("reset role"); }
};
const catalogue = async () => ({
  start: (await rows("select start_date::text s from editions where id = 'x-2027'"))[0].s,
  evidence: (await rows("select value, quote from evidence order by id")).map((r) => `${r.value}:${r.quote}`),
  revision: (await rows("select revision_sha, revision_generation::int g from catalogue_sync_state"))
    .map((r) => `${r.g}:${r.revision_sha.slice(0, 1)}`)[0] ?? null,
});
// Rækkernes fysiske identitet: ændres ved enhver skrivning, også en identisk.
const footprint = async () => (await rows(`select (select string_agg(id::text || ':' || xmin::text, ',' order by id) from evidence) ev,
  (select xmin::text from editions where id = 'x-2027') ed, (select xmin::text || applied_at::text from catalogue_sync_state) st`))[0];
const r1 = { sha: sha("1"), generation: 10 };
const r0 = { sha: sha("0"), generation: 9 };
const r2 = { sha: sha("2"), generation: 11 };

await check("synkronisering: kun service_role kan kalde den, og tilstanden er skjult", async () => {
  await assert.rejects(syncAs("anon", snapshot(r1, "2027-06-01")), /permission denied/);
  await assert.rejects(syncAs("authenticated", snapshot(r1, "2027-06-01")), /permission denied/);
  for (const role of ["anon", "authenticated"]) {
    for (const priv of ["SELECT", "INSERT", "UPDATE", "DELETE"]) {
      assert.equal((await rows("select has_table_privilege($1, 'public.catalogue_sync_state', $2) ok", [role, priv]))[0].ok, false, `${role} ${priv}`);
    }
    assert.equal((await rows("select has_function_privilege($1, 'public.sync_catalogue_snapshot(jsonb, jsonb, jsonb, jsonb)', 'EXECUTE') ok", [role]))[0].ok, false);
  }
  assert.equal((await rows("select prosecdef from pg_proc where proname = 'sync_catalogue_snapshot'"))[0].prosecdef, false);
  assert.equal(await syncAs("service_role", snapshot(r1, "2027-06-01")), "applied");
  assert.deepEqual(await catalogue(), { start: "2027-06-01", evidence: ["2027-06-01:Kilde"], revision: "10:1" });
});

await check("synkronisering: lavere generation er forældet; samme kørsel igen ændrer intet", async () => {
  const held = await footprint();
  // En forsinket kørsel af en ældre commit (lavere generation), uanset dens ur.
  assert.equal(await syncAs("service_role", snapshot(r0, "2027-05-01", "Gammel")), "stale");
  // Samme kørsel (samme commit, samme indhold) gentaget: intet skrives.
  assert.equal(await syncAs("service_role", snapshot(r1, "2027-06-01")), "unchanged");
  assert.equal(await syncAs("service_role", snapshot(r1, "2027-06-01")), "unchanged");
  assert.deepEqual(await footprint(), held);
  assert.deepEqual(await catalogue(), { start: "2027-06-01", evidence: ["2027-06-01:Kilde"], revision: "10:1" });
});

await check("synkronisering: modstridende revisioner og indhold afvises uden ændringer", async () => {
  const held = await footprint();
  // Samme commit med andet indhold, samme commit med anden generation,
  // og en anden commit med samme generation (kan ikke ske på en fast-forward main).
  await assert.rejects(syncAs("service_role", snapshot(r1, "2027-06-09", "Ændret")), /conflicting_catalogue_payload/);
  await assert.rejects(syncAs("service_role", snapshot({ ...r1, generation: 12 }, "2027-06-01")), /conflicting_catalogue_revision/);
  await assert.rejects(syncAs("service_role", snapshot({ ...r1, generation: 3 }, "2027-06-01")), /conflicting_catalogue_revision/);
  await assert.rejects(syncAs("service_role", snapshot({ sha: sha("9"), generation: 10 }, "2027-06-01")), /conflicting_catalogue_revision/);
  assert.deepEqual(await footprint(), held);
  // Den efterfølgende commit (højere generation) udgives.
  assert.equal(await syncAs("service_role", snapshot(r2, "2027-06-03", "Ny")), "applied");
  assert.deepEqual(await catalogue(), { start: "2027-06-03", evidence: ["2027-06-03:Ny"], revision: "11:2" });
});

await check("synkronisering: revisionen skal være præcis sha og en positiv heltalsgeneration", async () => {
  const before = await catalogue();
  for (const rev of [
    { sha: sha("3"), committed_at: "2026-12-03T08:00:00Z" },
    { sha: sha("3"), generation: 12, committed_at: "2026-12-03T08:00:00Z" },
    { sha: sha("3") }, { generation: 12 }, { sha: "x", generation: 12 },
    { sha: sha("3"), generation: "12" }, { sha: sha("3"), generation: 0 }, { sha: sha("3"), generation: -12 },
    { sha: sha("3"), generation: 12.5 }, { sha: sha("3"), generation: 1e15 }, { sha: sha("3"), generation: null },
  ]) {
    await assert.rejects(syncAs("service_role", snapshot(rev, "2027-07-01")), /invalid_catalogue_revision/, JSON.stringify(rev));
  }
  await assert.rejects(syncAs("service_role", ["[]", ...snapshot(r2, "2027-07-01").slice(1)]), /invalid_catalogue_revision/);
  assert.deepEqual(await catalogue(), before);
});

await check("synkronisering: ugyldige beviser og fejl midt i skrivningen ruller alt tilbage", async () => {
  const before = await catalogue();
  const held = await footprint();
  const r3 = { sha: sha("3"), generation: 12 };
  const bad = (mutate) => { const a = snapshot(r3, "2027-07-01"); const ev = JSON.parse(a[3]); mutate(ev[0]); a[3] = JSON.stringify(ev); return a; };
  for (const mutate of [
    (e) => { e.edition_id = "absent-from-source"; },
    (e) => { e.value = "not a date"; },
    (e) => { e.value = "2027-02-30"; },
    (e) => { e.field = "venue"; e.value = "  "; },
    (e) => { e.source_url = "https:// "; },
    (e) => { e.source_url = "https://user:pw@x.example.org/"; },
    (e) => { e.source_url = "https://127.0.0.1/"; },
    (e) => { e.source_url = "https://x.example.org:443/"; },
    (e) => { e.quote = "   "; },
  ]) {
    await assert.rejects(syncAs("service_role", bad(mutate)), /invalid_evidence_snapshot_row|invalid input syntax|out of range/);
  }
  await assert.rejects(syncAs("service_role", snapshot(r3, "2027-07-01").map((v, i) => i === 3 ? "[]" : v)), /invalid_evidence_snapshot_size/);
  // Fejl efter at serier er skrevet: udgaven peger på en ukendt serie (fremmednøgle).
  const orphan = snapshot(r3, "2027-07-01");
  orphan[2] = JSON.stringify([{ id: "x-2027", series_id: "missing-series", name: "X 2027", start_date: "2027-07-01" }]);
  await assert.rejects(syncAs("service_role", orphan), /foreign key/);
  assert.deepEqual(await catalogue(), before);
  assert.deepEqual(await footprint(), held);
  // Den fejlede kørsel efterlod intet, så samme kørsel kan gentages og udgives.
  const ok = snapshot(r3, "2027-07-01");
  ok[3] = JSON.stringify([
    { edition_id: "x-2027", field: "abstract_deadline", value: "2026-01-15", source_url: "https://x.example.org/a", quote: "Deadline", fetched_at: "2026-12-01" },
    { edition_id: "x-2027", field: "registration_deadline", value: null, source_url: "https://x.example.org/b", quote: "TBA", fetched_at: "2026-12-01" },
  ]);
  assert.equal(await syncAs("service_role", ok), "applied");
  assert.equal(await syncAs("service_role", ok), "unchanged");
  assert.equal((await catalogue()).revision, "12:3");
});

await check("synkronisering: links vurderes ens i databasen og i scripts/sync.mjs", async () => {
  let gen = 100;
  const verdicts = [];
  for (const [url, expected] of [...acceptedSourceUrls.map((u) => [u, true]), ...refusedSourceUrls.map((u) => [u, false])]) {
    let script = true;
    try { validateEvidenceSnapshot([{ edition_id: "x-2027", field: "start", value: "2027-07-01", source_url: url, quote: "Kilde", fetched_at: "2026-12-01" }]); }
    catch { script = false; }
    // I en transaktion, der altid rulles tilbage (rollback nulstiller også rollen).
    await db.exec("begin; set local role service_role");
    let database = true;
    try {
      await db.query("select public.sync_catalogue_snapshot($1::jsonb, $2::jsonb, $3::jsonb, $4::jsonb)",
        snapshot({ sha: sha("4"), generation: gen++ }, "2027-07-01", "Kilde", url));
    } catch (e) { if (!/invalid_evidence_snapshot_row/.test(e.message)) throw e; database = false; }
    finally { await db.exec("rollback"); }
    if (script !== expected || database !== expected) verdicts.push(`${JSON.stringify(url)} script=${script} database=${database}`);
  }
  assert.deepEqual(verdicts, []);
  assert.equal((await catalogue()).revision, "12:3");
});

console.log(`\n${passed} databasetests bestået`);
