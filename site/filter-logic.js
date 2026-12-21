// Ren filterlogik til konferencelisten (ingen DOM), så den kan testes med
// node --test. Bruges af site/app.js via window.CHFilters.
// Filtre: område/land (udledt af venue), datoperiode, maks. pris og
// "frist snart". Tekstsøgning og emnechips bor fortsat i app.js.
"use strict";
(function (root) {
  // Venue er fritekst, typisk med dansk landenavn til sidst, fx
  // "..., Barcelona, Spanien". Listen dækker Europa bredt plus de mest
  // almindelige ikke-europæiske konferencelande; et kendt sted må ikke
  // ende som "Sted ukendt", bare fordi landet manglede på listen.
  // Tyrkiet er bevidst "outside-europe" indtil videre (transkontinentalt;
  // ekstern reviewer/ejer kan flytte det, men det sker ikke i stilhed her).
  const COUNTRY_AREA = {
    "Danmark": "denmark",
    "Norge": "nordics", "Sverige": "nordics", "Finland": "nordics", "Island": "nordics",
    "Færøerne": "nordics", "Grønland": "nordics",
    "Spanien": "europe", "Italien": "europe", "Tyskland": "europe", "Grækenland": "europe",
    "Schweiz": "europe", "Østrig": "europe", "Tjekkiet": "europe", "Belgien": "europe",
    "UK": "europe", "Storbritannien": "europe", "England": "europe", "Skotland": "europe",
    "Wales": "europe", "Frankrig": "europe", "Holland": "europe", "Nederlandene": "europe",
    "Portugal": "europe", "Polen": "europe", "Irland": "europe", "Kroatien": "europe",
    "Slovenien": "europe", "Slovakiet": "europe", "Ungarn": "europe", "Rumænien": "europe",
    "Bulgarien": "europe", "Serbien": "europe", "Bosnien": "europe", "Montenegro": "europe",
    "Nordmakedonien": "europe", "Albanien": "europe", "Ukraine": "europe",
    "Hviderusland": "europe", "Moldova": "europe", "Litauen": "europe", "Letland": "europe",
    "Estland": "europe", "Cypern": "europe", "Malta": "europe", "Luxembourg": "europe",
    "Monaco": "europe", "Andorra": "europe", "Liechtenstein": "europe", "Rusland": "europe",
    "USA": "outside-europe", "Canada": "outside-europe", "Tyrkiet": "outside-europe",
    "Japan": "outside-europe", "Kina": "outside-europe", "Sydkorea": "outside-europe",
    "Korea": "outside-europe", "Taiwan": "outside-europe", "Hongkong": "outside-europe",
    "Hong Kong": "outside-europe", "Indien": "outside-europe", "Thailand": "outside-europe",
    "Singapore": "outside-europe", "Malaysia": "outside-europe", "Indonesien": "outside-europe",
    "Vietnam": "outside-europe", "Filippinerne": "outside-europe", "Australien": "outside-europe",
    "New Zealand": "outside-europe", "Brasilien": "outside-europe", "Argentina": "outside-europe",
    "Chile": "outside-europe", "Peru": "outside-europe", "Colombia": "outside-europe",
    "Mexico": "outside-europe", "Egypten": "outside-europe", "Sydafrika": "outside-europe",
    "Marokko": "outside-europe", "Tunesien": "outside-europe", "Israel": "outside-europe",
    "Forenede Arabiske Emirater": "outside-europe", "Qatar": "outside-europe",
    "Saudi-Arabien": "outside-europe", "Jordan": "outside-europe", "Libanon": "outside-europe",
    "Iran": "outside-europe", "Irak": "outside-europe", "Pakistan": "outside-europe",
    "Bangladesh": "outside-europe", "Sri Lanka": "outside-europe", "Nepal": "outside-europe",
  };
  // Kendte byer uden landenavn i venue.
  const CITY_AREA = {
    "København": "denmark", "Aarhus": "denmark", "Odense": "denmark", "Aalborg": "denmark",
    "Oslo": "nordics", "Stockholm": "nordics", "Helsinki": "nordics",
    "Reykjavik": "nordics", "Reykjavík": "nordics",
    "Antwerpen": "europe", "Antwerp": "europe", "Berlin": "europe", "Athen": "europe",
    "Zagreb": "europe", "London": "europe", "Paris": "europe", "Rom": "europe",
    "Madrid": "europe", "Barcelona": "europe", "Lissabon": "europe", "Amsterdam": "europe",
    "Bruxelles": "europe", "Wien": "europe", "Prag": "europe", "Warszawa": "europe",
    "Budapest": "europe", "Dublin": "europe", "Zürich": "europe", "Genève": "europe",
    "Milano": "europe", "Venedig": "europe", "Genova": "europe", "Düsseldorf": "europe",
    "München": "europe", "Hamborg": "europe", "Köln": "europe", "Frankfurt": "europe",
    "Istanbul": "outside-europe", "Tokyo": "outside-europe", "New York": "outside-europe",
    "Boston": "outside-europe", "Chicago": "outside-europe", "Houston": "outside-europe",
    "Toronto": "outside-europe", "Vancouver": "outside-europe", "Sydney": "outside-europe",
    "Melbourne": "outside-europe", "Dubai": "outside-europe",
  };

  // Ordgrænse-match (bogstaver på begge sider afvises), så fx "UK" ikke
  // rammer inde i et bynavn. Længste navn først, så "Sydkorea" vinder over
  // "Korea", og lande prøves før byer.
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const byLengthDesc = (a, b) => b[0].length - a[0].length;
  const matchers = [
    ...Object.entries(COUNTRY_AREA).sort(byLengthDesc),
    ...Object.entries(CITY_AREA).sort(byLengthDesc),
  ].map(([name, area]) => [new RegExp(`(?<![\\p{L}])${escRe(name)}(?![\\p{L}])`, "iu"), area]);

  function areaOf(edition) {
    const venue = edition.venue || "";
    if (!venue) return "unknown";
    for (const [re, area] of matchers) if (re.test(venue)) return area;
    return "unknown";
  }

  function representativePrice(edition) {
    if (!edition.prices || edition.prices.status !== "published") return null;
    return (edition.prices.tiers || []).find((t) => t.representative) || null;
  }

  const PHASES = ["early", "standard", "late", "on_site"];
  const dayOf = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d) / 864e5; };

  // Taksten i representative-kategorien, som gælder i dag (dagtal): tidligste
  // fase, hvis frist ikke er passeret (fristdagen inklusive; takst uden
  // frist gælder fortsat), ellers seneste fase. Spejler
  // currentRepresentativeTier i scripts/lib/prices.mjs.
  function currentPrice(edition, today) {
    const rep = representativePrice(edition);
    if (!rep) return null;
    const rank = (t) => (t.phase == null ? -1 : PHASES.indexOf(t.phase));
    const category = edition.prices.tiers.filter(
      (t) => t.kind === rep.kind && t.label === rep.label && t.currency === rep.currency);
    const laterPhaseExpired = (t) => category.some(
      (x) => rank(x) > rank(t) && x.deadline && dayOf(x.deadline) < today);
    const live = category.filter((t) =>
      t.deadline ? dayOf(t.deadline) >= today : !laterPhaseExpired(t));
    const pool = live.length ? live : category;
    return [...pool].sort((a, b) => live.length ? rank(a) - rank(b) : rank(b) - rank(a))[0];
  }

  // filters: { area, from, to, maxPrice, includeUnknownPrice, deadlineSoon }
  // ctx: { today (dagtal), soonDays, deadlineFields }
  function passes(edition, filters, ctx) {
    if (filters.area && filters.area !== "all" && areaOf(edition) !== filters.area) return false;
    if (filters.from && filters.to && dayOf(filters.from) > dayOf(filters.to)) return false;
    if (filters.from && dayOf(edition.end || edition.start) < dayOf(filters.from)) return false;
    if (filters.to && dayOf(edition.start) > dayOf(filters.to)) return false;
    if (filters.maxPrice != null) {
      const cur = currentPrice(edition, ctx.today);
      // Ingen omregning mellem valutaer: kun EUR sammenlignes; resten er "ukendt pris".
      if (!cur || cur.currency !== "EUR") { if (!filters.includeUnknownPrice) return false; }
      else if (cur.amount > filters.maxPrice) return false;
    }
    if (filters.deadlineSoon) {
      const fields = ctx.deadlineFields || ["abstract_deadline", "early_bird_deadline", "registration_deadline"];
      const dates = fields.map((f) => edition[f]).filter(Boolean);
      // Alle pristaksters frister, ikke kun representative: efter early
      // skal standard/late-fristen stadig kunne udløse "frist snart".
      if (edition.prices && edition.prices.status === "published")
        for (const t of edition.prices.tiers || []) if (t.deadline) dates.push(t.deadline);
      const soon = dates.some((iso) => { const d = dayOf(iso) - ctx.today; return d >= 0 && d <= ctx.soonDays; });
      if (!soon) return false;
    }
    return true;
  }

  const api = { areaOf, representativePrice, currentPrice, passes, COUNTRY_AREA };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CHFilters = api;
})(typeof window !== "undefined" ? window : globalThis);
