// Ren filterlogik til konferencelisten (ingen DOM), så den kan testes med
// node --test. Bruges af site/app.js via window.CHFilters.
// Filtre: område/land (udledt af venue), datoperiode, maks. pris og
// "frist snart". Tekstsøgning og emnechips bor fortsat i app.js.
"use strict";
(function (root) {
  // Venue er fritekst med dansk landenavn til sidst, fx "..., Barcelona, Spanien".
  const COUNTRY_AREA = {
    "Danmark": "denmark", "Norge": "nordics", "Sverige": "nordics", "Finland": "nordics", "Island": "nordics",
    "Spanien": "europe", "Italien": "europe", "Tyskland": "europe", "Grækenland": "europe",
    "Schweiz": "europe", "Østrig": "europe", "Tjekkiet": "europe", "Belgien": "europe",
    "UK": "europe", "Storbritannien": "europe", "Frankrig": "europe", "Holland": "europe",
    "Portugal": "europe", "Polen": "europe", "Irland": "europe",
    "USA": "outside-europe", "Canada": "outside-europe", "Tyrkiet": "outside-europe",
  };
  // Kendte byer uden landenavn i venue.
  const CITY_AREA = { "Antwerpen": "europe", "Antwerp": "europe", "Berlin": "europe", "Athen": "europe", "Istanbul": "outside-europe" };

  function areaOf(edition) {
    const venue = edition.venue || "";
    for (const [name, area] of Object.entries(COUNTRY_AREA)) if (venue.includes(name)) return area;
    for (const [name, area] of Object.entries(CITY_AREA)) if (venue.includes(name)) return area;
    return "unknown";
  }

  function representativePrice(edition) {
    const tiers = (edition.prices && edition.prices.tiers) || [];
    return tiers.find((t) => t.representative) || null;
  }

  const dayOf = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d) / 864e5; };

  // filters: { area, from, to, maxPrice, includeUnknownPrice, deadlineSoon }
  // ctx: { today (dagtal), soonDays, deadlineFields }
  function passes(edition, filters, ctx) {
    if (filters.area && filters.area !== "all" && areaOf(edition) !== filters.area) return false;
    if (filters.from && dayOf(edition.end || edition.start) < dayOf(filters.from)) return false;
    if (filters.to && dayOf(edition.start) > dayOf(filters.to)) return false;
    if (filters.maxPrice != null) {
      const rep = representativePrice(edition);
      // Ingen omregning mellem valutaer: kun EUR sammenlignes; resten er "ukendt pris".
      if (!rep || rep.currency !== "EUR") { if (!filters.includeUnknownPrice) return false; }
      else if (rep.amount > filters.maxPrice) return false;
    }
    if (filters.deadlineSoon) {
      const fields = ctx.deadlineFields || ["abstract_deadline", "early_bird_deadline", "registration_deadline"];
      const dates = fields.map((f) => edition[f]).filter(Boolean);
      const rep = representativePrice(edition);
      if (rep && rep.deadline) dates.push(rep.deadline);
      const soon = dates.some((iso) => { const d = dayOf(iso) - ctx.today; return d >= 0 && d <= ctx.soonDays; });
      if (!soon) return false;
    }
    return true;
  }

  const api = { areaOf, representativePrice, passes, COUNTRY_AREA };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CHFilters = api;
})(typeof window !== "undefined" ? window : globalThis);
