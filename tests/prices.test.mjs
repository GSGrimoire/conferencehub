import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validatePrices, representativePrice, currentRepresentativeTier } from "../scripts/lib/prices.mjs";

const editions = JSON.parse(readFileSync(new URL("../data/editions.json", import.meta.url), "utf8"));

test("alle udgaver i data/editions.json overholder prisskemaet", () => {
  const errors = editions.flatMap(validatePrices);
  assert.deepEqual(errors, []);
});

test("kommende udgaver har en undersøgt prisstatus", () => {
  for (const e of editions.filter((x) => x.start >= "2026-12-21")) {
    assert.ok(e.prices && e.prices.status, `${e.id} mangler prices.status`);
    // Gyldig kalenderdato, ikke en fastlåst dato: næste dataopdatering må
    // ikke fejle testen, bare fordi checked_at flytter sig.
    assert.match(e.prices.checked_at, /^\d{4}-\d{2}-\d{2}$/);
    const [y, m, d] = e.prices.checked_at.split("-").map(Number);
    assert.equal(new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10), e.prices.checked_at);
  }
});

test("published kræver takster med citat og præcis én representative", () => {
  const base = { id: "x-2027", start: "2027-05-01" };
  const tier = { kind: "regular", phase: "early", label: "Physician", amount: 875, currency: "EUR",
    deadline: "2027-03-15", includes: null, source_url: "https://example.org/fees",
    quote: "Physician Early bird €875", last_verified: "2026-12-21" };
  const ok = { ...base, prices: { status: "published", checked_at: "2026-12-21",
    source_url: "https://example.org/fees", note: null, tiers: [{ ...tier, representative: true }] } };
  assert.deepEqual(validatePrices(ok), []);
  assert.equal(representativePrice(ok).amount, 875);
  const noRep = structuredClone(ok); delete noRep.prices.tiers[0].representative;
  assert.ok(validatePrices(noRep).some((m) => m.includes("representative")));
  const noQuote = structuredClone(ok); noQuote.prices.tiers[0].quote = "";
  assert.ok(validatePrices(noQuote).some((m) => m.includes("quote")));
  const lateDeadline = structuredClone(ok); lateDeadline.prices.tiers[0].deadline = "2027-06-01";
  assert.ok(validatePrices(lateDeadline).some((m) => m.includes("efter konferencens slutdato")));
});

test("unknown/not_published må ikke bære tal", () => {
  const e = { id: "y-2027", start: "2027-05-01", prices: { status: "unknown", checked_at: "2026-12-21",
    source_url: "https://example.org/", note: "ingen beløb", tiers: [{ kind: "regular", phase: null,
    label: "Physician", amount: 100, currency: "EUR", deadline: null, includes: null,
    source_url: "https://example.org/", quote: "Physician €100", last_verified: "2026-12-21" }] } };
  assert.ok(validatePrices(e).length > 0);
  e.prices.tiers[0].representative = true; // selv markeret må den ikke slippe ud
  assert.equal(representativePrice(e), null);
  assert.equal(currentRepresentativeTier(e, "2027-01-01"), null);
});

test("validator afviser ugyldige datoer, uendelige beløb, manglende prices og kind=early", () => {
  const tier = { kind: "regular", phase: "early", label: "Physician", amount: 875, currency: "EUR",
    deadline: "2027-03-15", includes: null, source_url: "https://example.org/fees",
    quote: "Physician Early bird €875", last_verified: "2026-12-21", representative: true };
  const mk = (patch) => ({ id: "x-2027", start: "2027-05-01", end: "2027-05-03",
    prices: { status: "published", checked_at: "2026-12-21", source_url: "https://example.org/fees",
      note: null, tiers: [{ ...tier, ...patch }] } });
  assert.deepEqual(validatePrices(mk({})), []);
  for (const bad of [{ deadline: "2027-02-30" }, { deadline: "2027-99-99" },
      { last_verified: "2026-13-01" }, { amount: Infinity }, { amount: NaN },
      { kind: "early" }]) // kind er kategori; fasen bæres af phase
    assert.ok(validatePrices(mk(bad)).length > 0, JSON.stringify(bad));
  const badChecked = mk({}); badChecked.prices.checked_at = "2026-02-30";
  assert.ok(validatePrices(badChecked).length > 0);
  assert.ok(validatePrices({ id: "x-2027", start: "2027-05-01" }).length > 0, "manglende prices-felt");
  assert.deepEqual(validatePrices({ id: "x-2026", start: "2026-05-01", prices: null }), []);
});

test("aktuel fase vælges ud fra representative-kategorien, ikke billigste takst", () => {
  const euraps = editions.find((e) => e.id === "euraps-2027");
  assert.equal(currentRepresentativeTier(euraps, "2027-03-21").amount, 925); // fristdagen inklusive
  assert.equal(currentRepresentativeTier(euraps, "2027-03-22").amount, 1025);
  assert.equal(currentRepresentativeTier(euraps, "2027-04-23").amount, 1125);
  assert.equal(currentRepresentativeTier(euraps, "2027-05-29").amount, 1225); // efter sidste frist: on site
  const wsrm = editions.find((e) => e.id === "wsrm-2027");
  assert.equal(currentRepresentativeTier(wsrm, "2027-03-15").amount, 875);
  assert.equal(currentRepresentativeTier(wsrm, "2027-03-16").amount, 975); // regular uden frist, ikke on-site
  assert.equal(currentRepresentativeTier(wsrm, "2027-05-29").amount, 1075);
});

test("EURAPS flade takster påstår ingen fase eller frist uden evidens", () => {
  const euraps = editions.find((e) => e.id === "euraps-2027");
  const flat = euraps.prices.tiers.filter((t) => !/\((Early|Standard|Late|On Site) /.test(t.quote));
  assert.equal(flat.length, 3);
  for (const t of flat) { assert.equal(t.phase, null, t.label); assert.equal(t.deadline, null, t.label); }
  const excluded = flat.find((t) => t.label.includes("social events excluded"));
  assert.match(excluded.includes, /scientific sessions/);
});

test("prislinjen i app.js bruger aktuel representative-takst, aldrig Math.min på tværs", () => {
  const app = readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  assert.ok(!app.includes("Math.min(...e.prices.tiers"), "Math.min på tværs af kategorier/valutaer");
  assert.match(app, /currentPriceTier\(e\)/);
});
