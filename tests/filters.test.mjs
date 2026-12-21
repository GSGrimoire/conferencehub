import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { areaOf, passes, currentPrice } = createRequire(import.meta.url)("../site/filter-logic.js");
import { readFileSync } from "node:fs";
const editions = JSON.parse(readFileSync(new URL("../data/editions.json", import.meta.url), "utf8"));

const euraps = { id: "euraps-2027", start: "2027-05-26", end: "2027-05-29",
  venue: "Porto Antico di Genova, Genova, Italien", early_bird_deadline: "2027-03-21",
  prices: { status: "published", tiers: [
    { kind: "regular", phase: "early", label: "Non Member", representative: true, amount: 925, currency: "EUR", deadline: "2027-03-21" },
    { kind: "regular", phase: "standard", label: "Non Member", amount: 1025, currency: "EUR", deadline: "2027-04-22" },
    { kind: "regular", phase: "late", label: "Non Member", amount: 1125, currency: "EUR", deadline: "2027-05-22" },
    { kind: "regular", phase: "on_site", label: "Non Member", amount: 1225, currency: "EUR", deadline: "2027-05-28" },
    { kind: "student", phase: "on_site", label: "Student", amount: 300, currency: "EUR", deadline: "2027-05-28" }] } };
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

test("område: kendte steder uden for den gamle liste, ordgrænser, rigtige data", () => {
  assert.equal(areaOf({ venue: "Zagreb, Kroatien" }), "europe");
  assert.equal(areaOf({ venue: "Tokyo, Japan" }), "outside-europe");
  assert.equal(areaOf({ venue: "Reykjavik" }), "nordics");
  assert.equal(areaOf({ venue: "Reykjavík, Island" }), "nordics");
  assert.equal(areaOf({ venue: "London, UK" }), "europe");
  assert.equal(areaOf({ venue: "Fukuoka" }), "unknown"); // "uk" inde i et ord tæller ikke
  assert.equal(areaOf({ venue: "Bukarest, Rumænien" }), "europe");
  assert.equal(areaOf({ venue: "Seoul, Sydkorea" }), "outside-europe");
  assert.equal(areaOf({ venue: "Sydney, Australien" }), "outside-europe");
  for (const e of editions.filter((x) => x.venue))
    assert.notEqual(areaOf(e), "unknown", `${e.id}: ${e.venue}`);
  assert.equal(passes(eba, { ...none, area: "unknown" }, ctx), true);
  assert.equal(passes(eba, { ...none, area: "europe" }, ctx), false);
});

test("prisfilter bruger aktuel fase og grænseværdier", () => {
  const afterEarly = { today: Date.UTC(2027, 2, 22) / 864e5, soonDays: 42 }; // 22. mar: standard 1025
  assert.equal(currentPrice(euraps, afterEarly.today).amount, 1025);
  assert.equal(passes(euraps, { ...none, maxPrice: 1000 }, afterEarly), false);
  assert.equal(passes(euraps, { ...none, maxPrice: 1500 }, afterEarly), true);
  assert.equal(passes(euraps, { ...none, maxPrice: 925 }, ctx), true); // præcis på grænsen
  const usd = structuredClone(euraps);
  usd.prices.tiers.forEach((t) => { t.currency = "USD"; });
  assert.equal(passes(usd, { ...none, maxPrice: 1500, includeUnknownPrice: false }, ctx), false);
  assert.equal(passes(usd, { ...none, maxPrice: 1500, includeUnknownPrice: true }, ctx), true);
});

test("frist snart: alle takstfrister, i dag og +42 inklusive, +43 ikke", () => {
  const at = (y, m, d) => ({ today: Date.UTC(y, m, d) / 864e5, soonDays: 42 });
  assert.equal(passes(euraps, { ...none, deadlineSoon: true }, at(2027, 2, 21)), true); // frist i dag
  assert.equal(passes(euraps, { ...none, deadlineSoon: true }, at(2027, 1, 7)), true); // 42 dage før 21. mar
  assert.equal(passes(euraps, { ...none, deadlineSoon: true }, at(2027, 1, 6)), false); // 43 dage før
  // Efter early-fristen skal standard-fristen (22. apr) stadig tælle:
  assert.equal(passes(euraps, { ...none, deadlineSoon: true }, at(2027, 3, 1)), true);
});

test("omvendt datoperiode matcher intet", () => {
  const long = { ...euraps, start: "2027-04-01", end: "2027-07-01" }; // spænder over begge
  assert.equal(passes(long, { ...none, from: "2027-06-01", to: "2027-05-01" }, ctx), false);
});

test("da/en strenge har samme nøgler, og ukendt-pris-checkboxen deaktiveres uden prisvalg", () => {
  const app = readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  const keys = (lang) => [...app.match(new RegExp(lang + ": \\{([\\s\\S]*?)\\n  \\}"))[1]
    .matchAll(/^\s{4}(\w+):/gm)].map((m) => m[1]).sort();
  assert.deepEqual(keys("en"), keys("da"));
  assert.match(app, /f-unknown-price.*disabled|disabled.*f-unknown-price/s);
  assert.match(app, /aria-label/);
  assert.match(app, /placeholder/);
});
