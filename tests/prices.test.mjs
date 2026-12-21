import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validatePrices, representativePrice } from "../scripts/lib/prices.mjs";

const editions = JSON.parse(readFileSync(new URL("../data/editions.json", import.meta.url), "utf8"));

test("alle udgaver i data/editions.json overholder prisskemaet", () => {
  const errors = editions.flatMap(validatePrices);
  assert.deepEqual(errors, []);
});

test("kommende udgaver har en undersøgt prisstatus", () => {
  for (const e of editions.filter((x) => x.start >= "2026-12-21")) {
    assert.ok(e.prices && e.prices.status, `${e.id} mangler prices.status`);
    assert.equal(e.prices.checked_at, "2026-12-21");
  }
});

test("published kræver takster med citat og præcis én representative", () => {
  const base = { id: "x-2027", start: "2027-05-01" };
  const tier = { kind: "early", phase: "early", label: "Physician", amount: 875, currency: "EUR",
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
    source_url: "https://example.org/", note: "ingen beløb", tiers: [{ kind: "early", phase: null,
    label: "Physician", amount: 100, currency: "EUR", deadline: null, includes: null,
    source_url: "https://example.org/", quote: "Physician €100", last_verified: "2026-12-21" }] } };
  assert.ok(validatePrices(e).length > 0);
  assert.equal(representativePrice(e), null);
});
