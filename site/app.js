// ConferenceHub, fase 1: læsbar side uden login.
// Data: data/editions.json og data/series.json (kopieres ind ved build).
"use strict";

const MONTHS = ["jan.", "feb.", "mar.", "apr.", "maj", "jun.", "jul.", "aug.", "sep.", "okt.", "nov.", "dec."];
const MONTHS_LONG = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"];
const SOON_DAYS = 42;          // frister inden for 6 uger fremhæves
const NEAR_MONTHS = 8;         // "Snarligt" = starter inden for 8 måneder
const PAST_DAYS = 270;         // "Overstået" viser de sidste ca. 9 måneder

const TOPICS = [
  { key: "all", label: "Alle" },
  { key: "plastik", label: "Plastikkirurgi" },
  { key: "bryst", label: "Bryst" },
  { key: "mikro", label: "Mikrokirurgi" },
  { key: "forbr", label: "Forbrænding" },
  { key: "lymf", label: "Lymfødem" },
  { key: "postbar", label: "Postbariatrisk" },
  { key: "syge", label: "Sygepleje" },
];
const TOPIC_MAP = {
  "Plastik": ["plastik"], "Bryst/Plastik": ["bryst", "plastik"], "Mamma": ["bryst"],
  "Mikrokir.": ["mikro"], "Forbrænding": ["forbr"], "Lymfødem": ["lymf"],
  "Overvægt": ["postbar"], "Sygepleje": ["syge"],
};
const DEADLINES = [
  ["abstract_deadline", "Abstractfrist", "Abstract"],
  ["early_bird_deadline", "Early bird", "Early bird"],
  ["registration_deadline", "Tilmeldingsfrist", "Tilmelding"],
];

// ---------- datoer (heltal = dage siden 1970, ingen tidszonefejl) ----------
const dayOf = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const isoOf = (day) => new Date(day * 864e5).toISOString().slice(0, 10);
const parts = (iso) => iso.split("-").map(Number);
function todayDay() {
  const forced = new URLSearchParams(location.search).get("today"); // til test: ?today=2027-01-15
  if (forced && /^\d{4}-\d{2}-\d{2}$/.test(forced)) return dayOf(forced);
  const n = new Date();
  return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / 864e5;
}
function fmtDate(iso, withYear = true) {
  const [y, m, d] = parts(iso);
  return `${d}. ${MONTHS[m - 1]}${withYear ? " " + y : ""}`;
}
function fmtRange(a, b) {
  if (!b || a === b) return fmtDate(a);
  const [ya, ma, da] = parts(a), [yb, mb, db] = parts(b);
  if (ya === yb && ma === mb) return `${da}.–${db}. ${MONTHS[ma - 1]} ${ya}`;
  if (ya === yb) return `${da}. ${MONTHS[ma - 1]}–${db}. ${MONTHS[mb - 1]} ${ya}`;
  return `${fmtDate(a)}–${fmtDate(b)}`;
}
function inDays(n) {
  if (n === 0) return "i dag";
  if (n === 1) return "i morgen";
  return `om ${n} dage`;
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- tilstand ----------
// Nye filteretiketter på da+en. Resten af siden er endnu kun dansk på test;
// sprog vælges med ?lang=en eller sidens lang-attribut, standard dansk.
const STRINGS = {
  da: {
    search: "Søg",
    searchPlaceholder: "Fx DSPR, Barcelona, mikrokirurgi eller en oplægsholder",
    filtersAria: "Flere filtre",
    area: "Område",
    from: "Fra",
    to: "Til",
    price: "Maks. pris",
    unknownPrice: "Vis også uden kendt pris",
    soon: "Frist inden for 6 uger",
    rangeInvalid: "Fra-datoen er efter til-datoen, så ingen konferencer vises. Ret perioden.",
    priceLabel: "Pris",
    priceSource: "kilde",
    priceDeadline: "frist",
    priceTiers: "takster",
    priceNotPublished: "Endnu ikke offentliggjort",
    priceNotConfirmed: "Ikke bekræftet på arrangørens side",
    areas: ["Alle områder", "Danmark", "Norden (uden DK)", "Europa (uden Norden)", "Uden for Europa", "Sted ukendt"],
    prices: ["Alle priser", "Op til 500 EUR", "Op til 750 EUR", "Op til 1.000 EUR", "Op til 1.500 EUR"],
    presenters: "Oplægsholdere", coverage: "Dækning", coverageStatus: { published: "program/faculty offentliggjort", faculty_only: "kun delvist offentliggjort", not_published: "ikke offentliggjort endnu", unknown: "ukendt" }, listed: "opførte",
    presentersNote: "Oplægsholdere fra offentlige kilder (program/faculty/arrangør). Opført er ikke det samme som afholdt; tjek kilden. Dækning pr. konference vises nederst.",
    source: "kilde",
    unofficialSource: "uofficiel kilde",
    confidence: { high: "officiel kilde", medium: "middel sikkerhed", low: "lav sikkerhed" },
    roles: { speaker: "Oplæg", chair: "Chair", organiser: "Arrangør", panellist: "Panel", faculty: "Faculty" }
  },
  en: {
    search: "Search",
    searchPlaceholder: "E.g. DSPR, Barcelona, microsurgery or a presenter",
    filtersAria: "More filters",
    area: "Area",
    from: "From",
    to: "To",
    price: "Max. price",
    unknownPrice: "Also show without a known price",
    soon: "Deadline within 6 weeks",
    rangeInvalid: "The from date is after the to date, so no conferences are shown. Fix the range.",
    priceLabel: "Price",
    priceSource: "source",
    priceDeadline: "deadline",
    priceTiers: "rates",
    priceNotPublished: "Not yet published",
    priceNotConfirmed: "Not confirmed on the organiser's page",
    areas: ["All areas", "Denmark", "Nordics (excl. DK)", "Europe (excl. Nordics)", "Outside Europe", "Venue unknown"],
    prices: ["All prices", "Up to EUR 500", "Up to EUR 750", "Up to EUR 1,000", "Up to EUR 1,500"],
    presenters: "Presenters", coverage: "Coverage", coverageStatus: { published: "programme/faculty published", faculty_only: "only partly published", not_published: "not published yet", unknown: "unknown" }, listed: "listed",
    presentersNote: "Presenters from public sources (programme/faculty/organiser). Listed is not the same as delivered; check the source. Coverage per conference below.",
    source: "source",
    unofficialSource: "unofficial source",
    confidence: { high: "official source", medium: "medium confidence", low: "low confidence" },
    roles: { speaker: "Talk", chair: "Chair", organiser: "Organiser", panellist: "Panel", faculty: "Faculty" }
  },
};
// ?lang=da/en vinder altid; ellers sidens lang-attribut, standard dansk.
const LANG_PARAM = new URLSearchParams(location.search).get("lang");
const LANG = LANG_PARAM === "en" || LANG_PARAM === "da" ? LANG_PARAM
  : document.documentElement.lang === "en" ? "en" : "da";
const state = { editions: [], series: {}, evidence: {}, presenters: null, topic: "all", q: "", today: todayDay(),
  filters: { area: "all", from: null, to: null, maxPrice: null, includeUnknownPrice: true, deadlineSoon: false } };
window.CH = { state, dayOf, fmtRange, esc };

function nextDeadline(e) {
  let best = null;
  for (const [field, , short] of DEADLINES) {
    if (!e[field]) continue;
    const d = dayOf(e[field]) - state.today;
    if (d >= 0 && (!best || d < best.days)) best = { field, short, days: d, iso: e[field] };
  }
  return best;
}
function matches(e) {
  if (state.topic !== "all" && !(TOPIC_MAP[e.topic] || []).includes(state.topic)) return false;
  const f = state.filters;
  const filtersActive = f.area !== "all" || f.from || f.to || f.maxPrice != null || f.deadlineSoon;
  // Fejl lukket, ikke åbent: er filterlogikken ikke indlæst, må et aktivt
  // filter ikke ignoreres i stilhed.
  if (filtersActive && !window.CHFilters) return false;
  if (window.CHFilters && !CHFilters.passes(e, state.filters,
    { today: state.today, soonDays: SOON_DAYS, deadlineFields: DEADLINES.map(([f]) => f) })) return false;
  if (!state.q) return true;
  const s = state.series[e.series] || {};
  const hay = [e.name, e.venue, e.topic, s.name, s.short_name].join(" ");
  if (window.CHPresenters) {
    // Samlet søgning: konferencer findes også via oplægsholder/oplægstitel,
    // med samme diakritik-foldning som personsøgningen.
    return CHPresenters.textMatches(hay, state.q) ||
      CHPresenters.editionPresenterMatch(state.presenters, e.id, state.q);
  }
  return state.q.toLowerCase().split(/\s+/).every((w) => hay.toLowerCase().includes(w));
}

// ---------- tidslinje ----------
function renderStrip() {
  const el = document.getElementById("strip");
  const t = new Date(state.today * 864e5);
  const y0 = t.getUTCFullYear(), m0 = t.getUTCMonth();
  const ws = Date.UTC(y0, m0, 1) / 864e5, we = Date.UTC(y0, m0 + 12, 1) / 864e5;
  const pct = (day) => ((day - ws) / (we - ws)) * 100;

  let months = "";
  for (let i = 0; i < 12; i++) {
    const m = (m0 + i) % 12, y = y0 + Math.floor((m0 + i) / 12);
    months += `<span class="${m === 0 ? "jan" : ""}">${MONTHS[m]}${m === 0 || i === 0 ? " " + y : ""}</span>`;
  }

  const items = state.editions
    .filter((e) => matches(e) && dayOf(e.end || e.start) >= ws && dayOf(e.start) < we)
    .sort((a, b) => a.start.localeCompare(b.start));
  // Fordel flag på baner, så etiketterne ikke overlapper (ca. 2,45 px pr. dag ved min. bredde).
  const lanes = [];
  const bars = items.map((e) => {
    const s = state.series[e.series] || {};
    const label = s.short_name || e.name;
    const startDay = Math.max(dayOf(e.start), ws);
    const labelDays = (label.length * 7.4 + 22) / 2.45;
    let lane = lanes.findIndex((end) => end < startDay);
    if (lane === -1) { lane = lanes.length; lanes.push(0); }
    lanes[lane] = startDay + labelDays;
    const done = dayOf(e.end || e.start) < state.today;
    return `<a class="bar${done ? " done" : ""}" href="#e-${esc(e.id)}" style="left:${pct(startDay).toFixed(2)}%;top:${lane * 2.3}rem"
      title="${esc(e.name)}, ${esc(fmtRange(e.start, e.end))}${done ? " (afholdt)" : ""}">${esc(label)}</a>`;
  }).join("");

  const height = Math.max(lanes.length, 1) * 2.3 + 0.3;
  el.innerHTML = `<div class="months">${months}</div>
    <div class="lanes" style="height:${height}rem">${bars}</div>
    <div class="today" style="left:${pct(state.today).toFixed(2)}%" aria-hidden="true"><span>I dag</span></div>`;
}


// Aktuel takst i representative-kategorien (kind+label+valuta): tidligste
// fase, hvis frist ikke er passeret; ellers seneste fase. Spejler
// currentRepresentativeTier i scripts/lib/prices.mjs og currentPrice i
// site/filter-logic.js. Viser aldrig billigste takst på tværs af kategorier
// eller valutaer, så særpriser ikke skævvrider sammenligningen.
const PRICE_PHASES = ["early", "standard", "late", "on_site"];
function currentPriceTier(e) {
  if (!e.prices || e.prices.status !== "published") return null;
  const rep = (e.prices.tiers || []).find((t) => t.representative);
  if (!rep) return null;
  const today = isoOf(state.today);
  const rank = (t) => (t.phase == null ? -1 : PRICE_PHASES.indexOf(t.phase));
  const category = e.prices.tiers.filter(
    (t) => t.kind === rep.kind && t.label === rep.label && t.currency === rep.currency);
  const laterPhaseExpired = (t) => category.some(
    (x) => rank(x) > rank(t) && x.deadline && x.deadline < today);
  const live = category.filter((t) =>
    t.deadline ? t.deadline >= today : !laterPhaseExpired(t));
  const pool = live.length ? live : category;
  return [...pool].sort((a, b) => live.length ? rank(a) - rank(b) : rank(b) - rank(a))[0];
}

// ---------- rækker ----------
function row(e) {
  const s = state.series[e.series] || {};
  const nd = nextDeadline(e);
  const isPast = dayOf(e.end || e.start) < state.today;
  let next;
  if (isPast) next = `<span class="none">Afholdt</span>`;
  else if (nd) next = `<span class="${nd.days <= SOON_DAYS ? "soon" : ""}">${nd.short} ${nd.days <= SOON_DAYS ? inDays(nd.days) : fmtDate(nd.iso)}</span>`;
  else next = `<span class="none">Ingen kendt frist</span>`;

  // Kilde pr. felt: ordret citat fra konferencens egen side (data/evidence.json).
  const src = (field) => {
    const ev = state.evidence[`${e.id}|${field}`];
    return ev ? ` <a class="src" href="${esc(ev.source_url)}" rel="noopener" title="&#8220;${esc(ev.quote)}&#8221;">kilde</a>` : "";
  };
  const dl = [["Dato", esc(fmtRange(e.start, e.end)) + src("start")], ["Sted", esc(e.venue || "Ikke offentliggjort") + src("venue")]];
  for (const [field, label] of DEADLINES) {
    const note = (e.deadline_notes || {})[field.replace("_deadline", "")];
    if (e[field]) {
      const passed = dayOf(e[field]) < state.today;
      dl.push([label, `<span class="${passed ? "expired" : ""}">${fmtDate(e[field])}</span>${passed ? " (udløbet)" : ""}${src(field)}`]);
    } else if (note) dl.push([label, esc(note)]);
  }
  if (e.prices) {
    const t = STRINGS[LANG];
    const cur = currentPriceTier(e);
    const srcLink = ` <a class="src" href="${esc(e.prices.source_url)}" rel="noopener">${t.priceSource}</a>`;
    if (e.prices.status === "published" && cur) {
      dl.push([t.priceLabel, `${cur.amount} ${esc(cur.currency)} (${esc(cur.label)}${cur.deadline ? ", " + t.priceDeadline + " " + fmtDate(cur.deadline) : ""}; ${e.prices.tiers.length} ${t.priceTiers})${srcLink}`]);
    } else if (e.prices.status === "not_published") dl.push([t.priceLabel, `${t.priceNotPublished}${srcLink}`]);
    else dl.push([t.priceLabel, `${t.priceNotConfirmed}${srcLink}`]);
  }
  if (e.note) dl.push(["Note", esc(e.note)]);
  const links = (e.links || []).map((l) => `<a href="${esc(l.url)}" rel="noopener">${esc(l.label)}</a>`).join("");

  return `<li class="row" id="e-${esc(e.id)}"><details>
    <summary>
      <div class="when">${esc(fmtRange(e.start, e.end))}</div>
      <div class="what"><h3>${esc(e.name)}<span class="chev" aria-hidden="true">›</span></h3><p>${esc(e.venue || "Sted ikke offentliggjort")}</p></div>
      <div class="next">${next}<span class="crowd" data-ed="${esc(e.id)}"></span></div>
    </summary>
    <div class="detail">
      <dl>${dl.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>
      <div class="mine" data-ed="${esc(e.id)}" data-past="${isPast ? 1 : 0}"></div>
      <div class="actions">
        ${isPast ? "" : `<button class="btn" type="button" data-ics="${esc(e.id)}">Føj til kalender</button>`}
        ${links}
      </div>
      <p class="source">Serie: ${esc(s.name || e.series)}. ${e.last_verified_at ? `Sidst bekræftet på konferencens egen side ${fmtDate(e.last_verified_at)}.` : `Kilde: ${esc(e.source || "ukendt")}.`}</p>
    </div>
  </details></li>`;
}

// Personresultater over konferencelisten ved søgning: kommende oplæg med
// kilde pr. række, ingen bio. Uofficielle kilder markeres synligt.
function renderPresenters() {
  const el = document.getElementById("presenters");
  if (!el) return;
  const t = STRINGS[LANG];
  const results = window.CHPresenters
    ? CHPresenters.searchPresenters(state.presenters, state.editions, state.q, state.today) : [];
  el.hidden = !results.length;
  if (!results.length) { el.innerHTML = ""; return; }
  const talk = ({ edition, ...pr }) => {
    const unofficial = ["social", "other_unofficial"].includes(pr.source.type);
    const title = pr.talk_title || pr.session_title;
    return `<li>${esc(fmtRange(edition.start, edition.end))} · <a href="#e-${esc(edition.id)}">${esc(edition.name)}</a>` +
      ` — ${esc(t.roles[pr.role] || pr.role)}${title ? `: ${esc(title)}` : ""}` +
      (pr.affiliation_as_printed ? ` <span class="affiliation">(${esc(pr.affiliation_as_printed)})</span>` : "") +
      ` <a class="src" href="${esc(pr.source.url)}" rel="noopener" title="&#8220;${esc(pr.source.quote)}&#8221;">${unofficial ? t.unofficialSource : t.source}</a>` +
      ` <span class="confidence">(${esc(t.confidence[pr.confidence] || pr.confidence)})</span></li>`;
  };
  el.innerHTML = `<h2>${t.presenters} <span class="count">(${results.length})</span></h2>` +
    `<p class="section-note">${t.presentersNote}</p>` +
    results.map(({ person, talks }) =>
      `<div class="person"><h3>${esc(person.display_name)}</h3>` +
      "" +
      `<ul>${talks.map(talk).join("")}</ul></div>`).join("") +
    coverageHtml(t);
}

function coverageHtml(t) {
  const cov = state.presenters && state.presenters.coverage;
  if (!cov) return "";
  const counts = {};
  for (const pr of state.presenters.presentations || []) counts[pr.edition_id] = (counts[pr.edition_id] || 0) + 1;
  const nameOf = (id) => (state.editions.find((e) => e.id === id) || {}).name || id;
  return `<p class="section-note">${t.coverage}: ` + cov.map((c) =>
    `${esc(nameOf(c.edition_id))}: ${counts[c.edition_id] || 0} ${t.listed} (${esc(t.coverageStatus[c.status] || c.status)})`
  ).join(" · ") + `</p>`;
}

function render() {
  const nearEnd = (() => { const t = new Date(state.today * 864e5); return Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + NEAR_MONTHS, t.getUTCDate()) / 864e5; })();
  const list = state.editions.filter(matches);
  const soon = [], far = [], past = [];
  for (const e of list) {
    const end = dayOf(e.end || e.start), start = dayOf(e.start);
    if (end < state.today) { if (state.today - end <= PAST_DAYS) past.push(e); }
    else if (start <= nearEnd) soon.push(e);
    else far.push(e);
  }
  soon.sort((a, b) => a.start.localeCompare(b.start));
  far.sort((a, b) => a.start.localeCompare(b.start));
  past.sort((a, b) => b.start.localeCompare(a.start));
  for (const [id, arr] of [["soon", soon], ["far", far], ["past", past]]) {
    document.getElementById(id).innerHTML = arr.map(row).join("");
    document.getElementById("c-" + id).textContent = `(${arr.length})`;
  }
  document.getElementById("empty").hidden = soon.length + far.length + past.length > 0;
  renderPresenters();
  renderStrip();
  renderLede();
  document.dispatchEvent(new CustomEvent("ch:rendered"));
}

function renderLede() {
  let best = null;
  for (const e of state.editions.filter(matches)) {
    const nd = nextDeadline(e);
    if (nd && (!best || nd.days < best.nd.days)) best = { e, nd };
  }
  const el = document.getElementById("next-deadline");
  if (!best) { el.textContent = "Ingen kommende frister i det valgte filter."; return; }
  const words = { Abstract: "abstractfrist", "Early bird": "early bird-frist", Tilmelding: "tilmeldingsfrist" };
  const when = `${fmtDate(best.nd.iso)} (${inDays(best.nd.days)})`;
  el.innerHTML = `Næste ${words[best.nd.short]}: <a href="#e-${esc(best.e.id)}">${esc(best.e.name)}</a>, ` +
    (best.nd.days <= SOON_DAYS ? `<strong>${esc(when)}</strong>.` : `${esc(when)}.`);
}

// ---------- kalenderfil (.ics) ----------
function icsText(e) {
  const fold = (s) => s.replace(/\\/g, "\\\\").replace(/[,;]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
  const d = (iso) => iso.replace(/-/g, "");
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const url = (e.links && e.links[0] && e.links[0].url) || "";
  const ev = (uid, summary, start, endExcl) => [
    "BEGIN:VEVENT", `UID:${uid}@conferencehub`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${d(start)}`, `DTEND;VALUE=DATE:${d(endExcl)}`,
    `SUMMARY:${fold(summary)}`, e.venue ? `LOCATION:${fold(e.venue)}` : null, url ? `URL:${url}` : null,
    "END:VEVENT"].filter(Boolean);
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ConferenceHub//DA", "CALSCALE:GREGORIAN"];
  lines.push(...ev(e.id, e.name, e.start, isoOf(dayOf(e.end || e.start) + 1)));
  for (const [field, label] of DEADLINES) {
    if (e[field] && dayOf(e[field]) >= state.today)
      lines.push(...ev(`${e.id}-${field}`, `${label}: ${e.name}`, e[field], isoOf(dayOf(e[field]) + 1)));
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-ics]");
  if (!b) return;
  const e = state.editions.find((x) => x.id === b.dataset.ics);
  const blob = new Blob([icsText(e)], { type: "text/calendar;charset=utf-8" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `${e.id}.ics` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// ---------- filtre ----------
function renderChips() {
  const el = document.getElementById("chips");
  el.innerHTML = TOPICS.map((t) => `<button type="button" data-topic="${t.key}" aria-pressed="${t.key === state.topic}">${t.label}</button>`).join("");
  el.onclick = (ev) => {
    const b = ev.target.closest("button[data-topic]");
    if (!b) return;
    state.topic = b.dataset.topic;
    el.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    render();
  };
}
document.getElementById("q").addEventListener("input", (ev) => { state.q = ev.target.value.trim(); render(); });

// ---------- ekstra filtre (område, periode, pris, frist snart) ----------
function initFilters() {
  const t = STRINGS[LANG];
  const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  set("lbl-search", t.search); set("lbl-area", t.area); set("lbl-from", t.from); set("lbl-to", t.to);
  set("lbl-price", t.price); set("lbl-unknown-price", t.unknownPrice); set("lbl-soon", t.soon);
  const filtersEl = document.getElementById("filters");
  if (filtersEl) filtersEl.setAttribute("aria-label", t.filtersAria);
  const q = document.getElementById("q");
  if (q) q.setAttribute("placeholder", t.searchPlaceholder);
  document.querySelectorAll("#f-area option").forEach((o, i) => { o.textContent = t.areas[i]; });
  document.querySelectorAll("#f-price option").forEach((o, i) => { o.textContent = t.prices[i]; });
  // "Vis også uden kendt pris" giver kun mening med en valgt maks. pris;
  // uden prisvalg er den deaktiveret i stedet for en stille no-op.
  const syncUnknownPrice = () => {
    const el = document.getElementById("f-unknown-price");
    if (el) el.disabled = state.filters.maxPrice == null;
  };
  const syncRangeNote = () => {
    const el = document.getElementById("f-range-note");
    if (!el) return;
    const { from, to } = state.filters;
    const invalid = Boolean(from && to && from > to);
    el.hidden = !invalid;
    el.textContent = invalid ? t.rangeInvalid : "";
  };
  const on = (id, fn) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("change", (ev) => { fn(ev.target); render(); });
  };
  on("f-area", (el) => { state.filters.area = el.value; });
  on("f-from", (el) => { state.filters.from = el.value || null; syncRangeNote(); });
  on("f-to", (el) => { state.filters.to = el.value || null; syncRangeNote(); });
  on("f-price", (el) => { state.filters.maxPrice = el.value ? Number(el.value) : null; syncUnknownPrice(); });
  on("f-unknown-price", (el) => { state.filters.includeUnknownPrice = el.checked; });
  on("f-soon", (el) => { state.filters.deadlineSoon = el.checked; });
  syncUnknownPrice();
  syncRangeNote();
}
initFilters();

// Et link til en konference (#e-id) åbner rækken.
function openFromHash() {
  const id = decodeURIComponent(location.hash.slice(1));
  const li = id && document.getElementById(id);
  if (!li) return;
  const past = li.closest(".past"); if (past) past.open = true;
  const det = li.querySelector("details"); if (det) det.open = true;
  li.scrollIntoView({ block: "start" });
}
window.addEventListener("hashchange", openFromHash);

// ---------- start ----------
Promise.all([
  fetch("data/editions.json").then((r) => r.json()),
  fetch("data/series.json").then((r) => r.json()),
  fetch("data/evidence.json").then((r) => (r.ok ? r.json() : [])).catch(() => []),
  fetch("data/presenters.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
])
  .then(([editions, series, evidence, presenters]) => {
    state.presenters = presenters;
    state.editions = editions;
    state.evidence = Object.fromEntries(evidence.map((x) => [`${x.edition_id}|${x.field}`, x]));
    state.series = Object.fromEntries(series.map((s) => [s.id, s]));
    renderChips();
    render();
    openFromHash();
  })
  .catch(() => {
    document.getElementById("next-deadline").textContent = "Konferencedata kunne ikke hentes. Genindlæs siden; virker det stadig ikke, så kontakt den ansvarlige for siden.";
  });
