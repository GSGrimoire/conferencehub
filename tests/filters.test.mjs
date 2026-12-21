import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { areaOf, passes } = createRequire(import.meta.url)("../site/filter-logic.js");

const euraps = { id: "euraps-2027", start: "2027-05-26", end: "2027-05-29",
  venue: "Porto Antico di Genova, Genova, Italien", early_bird_deadline: "2027-03-21",
  prices: { status: "published", tiers: [{ representative: true, amount: 925, currency: "EUR", deadline: "2027-03-21" }] } };
const eba = { id: "eba-2027", start: "2027-09-15", end: "2027-09-18", venue: null,
  prices: { status: "not_published", tiers: [] } };
const ctx = { today: Date.UTC(2026, 11, 21) / 864e5, soonDays: 42 };
const none = { area: "all", from: null, to: null, maxPrice: null, includeUnknownPrice: true, deadlineSoon: false };

test("område udledes af venue, ukendt når venue mangler", () => {
  assert.equal(areaOf(euraps), "europe");
  assert.equal(areaOf({ venue: "Odense, Danmark" }), "denmark");
  assert.equal(areaOf({ venue: "Houston, TX, USA" }), "outside-europe");
  assert.equal(areaOf(eba), "unknown");
});

test("datoperiode bruger overlap, ikke kun start", () => {
  assert.equal(passes(euraps, { ...none, from: "2027-05-28", to: "2027-06-01" }, ctx), true);
  assert.equal(passes(euraps, { ...none, to: "2027-05-01" }, ctx), false);
  assert.equal(passes(euraps, { ...none, from: "2027-06-01" }, ctx), false);
});

test("prisfilter: representative pris, ukendt pris styres af flag", () => {
  assert.equal(passes(euraps, { ...none, maxPrice: 1000 }, ctx), true);
  assert.equal(passes(euraps, { ...none, maxPrice: 500 }, ctx), false);
  assert.equal(passes(eba, { ...none, maxPrice: 500, includeUnknownPrice: true }, ctx), true);
  assert.equal(passes(eba, { ...none, maxPrice: 500, includeUnknownPrice: false }, ctx), false);
});

test("frist snart: inden for vinduet, også pristakstens frist", () => {
  const march = { today: Date.UTC(2027, 1, 20) / 864e5, soonDays: 42 };
  assert.equal(passes(euraps, { ...none, deadlineSoon: true }, march), true);
  assert.equal(passes(euraps, { ...none, deadlineSoon: true }, ctx), false);
  assert.equal(passes(eba, { ...none, deadlineSoon: true }, march), false);
});
