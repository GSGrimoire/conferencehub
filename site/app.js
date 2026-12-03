// ConferenceHub, fase 1: læsbar side uden login.
// Data: data/editions.json og data/series.json (kopieres ind ved build).
"use strict";

// Tekster og datoformater kommer fra site/i18n.js (dansk/engelsk).
const I18N = window.CH_I18N;
const t = I18N.t;
const SOON_DAYS = 42;          // frister inden for 6 uger fremhæves
const NEAR_MONTHS = 8;         // "Snarligt" = starter inden for 8 måneder
const PAST_DAYS = 270;         // "Overstået" viser de sidste ca. 9 måneder

const TOPICS = ["all", "plastik", "bryst", "mikro", "forbr", "lymf", "postbar", "syge"];
const TOPIC_MAP = {
  "Plastik": ["plastik"], "Bryst/Plastik": ["bryst", "plastik"], "Mamma": ["bryst"],
  "Mikrokir.": ["mikro"], "Forbrænding": ["forbr"], "Lymfødem": ["lymf"],
  "Overvægt": ["postbar"], "Sygepleje": ["syge"],
};
// [felt, nøgle i i18n.js]: "dl.x" = lang etiket, "dl.x.short" = kort, "dl.x.word" = i sætning.
const DEADLINES = [
  ["abstract_deadline", "dl.abstract"],
  ["early_bird_deadline", "dl.early"],
  ["registration_deadline", "dl.reg"],
];

// ---------- datoer (heltal = dage siden 1970, ingen tidszonefejl) ----------
const dayOf = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const isoOf = (day) => new Date(day * 864e5).toISOString().slice(0, 10);
function todayDay() {
  const forced = new URLSearchParams(location.search).get("today"); // til test: ?today=2027-01-15
  if (forced && /^\d{4}-\d{2}-\d{2}$/.test(forced)) return dayOf(forced);
  const n = new Date();
  return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / 864e5;
}
const fmtDate = (iso, withYear) => I18N.fmtDate(iso, withYear);
const fmtRange = (a, b) => I18N.fmtRange(a, b);
const inDays = (n) => I18N.inDays(n);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- tilstand ----------
const state = { editions: [], series: {}, evidence: {}, topic: "all", q: "", today: todayDay() };
window.CH = { state, dayOf, fmtRange, esc };

function nextDeadline(e) {
  let best = null;
  for (const [field, key] of DEADLINES) {
    if (!e[field]) continue;
    const d = dayOf(e[field]) - state.today;
    if (d >= 0 && (!best || d < best.days)) best = { field, key, days: d, iso: e[field] };
  }
  return best;
}
function matches(e) {
  if (state.topic !== "all" && !(TOPIC_MAP[e.topic] || []).includes(state.topic)) return false;
  if (!state.q) return true;
  const s = state.series[e.series] || {};
  const hay = [e.name, e.venue, e.topic, s.name, s.short_name].join(" ").toLowerCase();
  return state.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

// ---------- tidslinje ----------
// Lærredet går fra det tidligste kendte møde (eller et kvartal før i dag) til et år frem,
// i faste pixel pr. dag. Rammen viser et udsnit; site/timeline.js lader brugeren trække i det.
const PX_PER_DAY = 2.6;
const LANE_REM = 2.3;
function stripRange() {
  const t = new Date(state.today * 864e5);
  let first = Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - 3, 1) / 864e5;
  let last = Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 13, 1) / 864e5;
  for (const e of state.editions) {
    first = Math.min(first, dayOf(e.start));
    last = Math.max(last, dayOf(e.end || e.start));
  }
  const f = new Date(first * 864e5), l = new Date(last * 864e5);
  const ws = Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), 1) / 864e5;
  const we = Date.UTC(l.getUTCFullYear(), l.getUTCMonth() + 1, 1) / 864e5;
  return { ws, we };
}
function renderStrip() {
  const el = document.getElementById("strip");
  const { ws, we } = stripRange();
  const x = (day) => Math.round((day - ws) * PX_PER_DAY);

  let months = "";
  for (let d = new Date(ws * 864e5); d.getTime() / 864e5 < we; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
    const start = d.getTime() / 864e5, m = d.getUTCMonth(), y = d.getUTCFullYear();
    const end = Date.UTC(y, m + 1, 1) / 864e5;
    const label = `${I18N.month(m)}${m === 0 || start === ws ? " " + y : ""}`;
    months += `<span class="${m === 0 ? "jan" : ""}${end <= state.today ? " gone" : ""}" style="left:${x(start)}px;width:${x(end) - x(start)}px">${label}</span>`;
  }

  const items = state.editions
    .filter((e) => matches(e) && dayOf(e.end || e.start) >= ws && dayOf(e.start) < we)
    .sort((a, b) => a.start.localeCompare(b.start));
  // Fordel flag på baner, så etiketterne ikke overlapper.
  const lanes = [];
  const bars = items.map((e) => {
    const s = state.series[e.series] || {};
    const label = s.short_name || e.name;
    const startDay = Math.max(dayOf(e.start), ws);
    const labelDays = (label.length * 7.4 + 22) / PX_PER_DAY;
    let lane = lanes.findIndex((end) => end < startDay);
    if (lane === -1) { lane = lanes.length; lanes.push(0); }
    lanes[lane] = startDay + labelDays;
    const done = dayOf(e.end || e.start) < state.today;
    return `<a class="bar${done ? " done" : ""}" href="#e-${esc(e.id)}" data-lane="${lane}" style="left:${x(startDay)}px;top:${lane * LANE_REM}rem"
      title="${esc(e.name)}, ${esc(fmtRange(e.start, e.end))}${done ? " " + esc(t("strip.held")) : ""}">${esc(label)}</a>`;
  }).join("");

  const height = Math.max(lanes.length, 1) * LANE_REM + 0.3;
  const todayX = x(state.today);
  el.style.width = `${x(we)}px`;
  el.dataset.today = String(todayX);
  el.innerHTML = `<div class="past-zone" style="width:${todayX}px" aria-hidden="true"></div>
    <div class="months">${months}</div>
    <div class="lanes" style="height:${height}rem">${bars}</div>
    <div class="today" style="left:${todayX}px" aria-hidden="true"><span>${esc(t("strip.today"))}</span></div>`;
}

// ---------- rækker ----------
function row(e) {
  const s = state.series[e.series] || {};
  const nd = nextDeadline(e);
  const isPast = dayOf(e.end || e.start) < state.today;
  let next;
  if (isPast) next = `<span class="none">${t("row.held")}</span>`;
  else if (nd) next = `<span class="${nd.days <= SOON_DAYS ? "soon" : ""}">${t(nd.key + ".short")} ${nd.days <= SOON_DAYS ? inDays(nd.days) : fmtDate(nd.iso)}</span>`;
  else next = `<span class="none">${t("row.noDeadline")}</span>`;

  // Kilde pr. felt: ordret citat fra konferencens egen side (data/evidence.json).
  const src = (field) => {
    const ev = state.evidence[`${e.id}|${field}`];
    return ev ? ` <a class="src" href="${esc(ev.source_url)}" rel="noopener" title="&#8220;${esc(ev.quote)}&#8221;">${t("row.source")}</a>` : "";
  };
  const dl = [[t("row.date"), esc(fmtRange(e.start, e.end)) + src("start")], [t("row.venue"), esc(e.venue || t("row.venueUnknown")) + src("venue")]];
  for (const [field, key] of DEADLINES) {
    const label = t(key);
    const note = (e.deadline_notes || {})[field.replace("_deadline", "")];
    if (e[field]) {
      const passed = dayOf(e[field]) < state.today;
      dl.push([label, `<span class="${passed ? "expired" : ""}">${fmtDate(e[field])}</span>${passed ? " " + t("row.expired") : ""}${src(field)}`]);
    } else if (note) dl.push([label, esc(note)]);
  }
  if (e.note) dl.push([t("row.note"), esc(e.note)]);
  const links = (e.links || []).map((l) => `<a href="${esc(l.url)}" rel="noopener">${esc(l.label)}</a>`).join("");

  return `<li class="row" id="e-${esc(e.id)}"><details>
    <summary>
      <div class="when">${esc(fmtRange(e.start, e.end))}</div>
      <div class="what"><h3>${esc(e.name)}<span class="chev" aria-hidden="true">›</span></h3><p>${esc(e.venue || t("row.noVenue"))}</p></div>
      <div class="next">${next}<span class="crowd" data-ed="${esc(e.id)}"></span></div>
    </summary>
    <div class="detail">
      <dl>${dl.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>
      <div class="mine" data-ed="${esc(e.id)}" data-past="${isPast ? 1 : 0}"></div>
      <div class="actions">
        ${isPast ? "" : `<button class="btn" type="button" data-ics="${esc(e.id)}">${t("row.ics")}</button>`}
        ${links}
      </div>
      <p class="source">${esc(t("row.series", { name: s.name || e.series }))} ${e.last_verified_at ? esc(t("row.verified", { date: fmtDate(e.last_verified_at) })) : esc(t("row.sourceText", { name: e.source || t("row.unknown") }))}</p>
    </div>
  </details></li>`;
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
  if (!best) { el.textContent = t("lede.none"); return; }
  const when = `${fmtDate(best.nd.iso)} (${inDays(best.nd.days)})`;
  el.innerHTML = `${esc(t("lede.next", { word: t(best.nd.key + ".word") }))} <a href="#e-${esc(best.e.id)}">${esc(best.e.name)}</a>, ` +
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
  for (const [field, key] of DEADLINES) {
    if (e[field] && dayOf(e[field]) >= state.today)
      lines.push(...ev(`${e.id}-${field}`, `${t(key)}: ${e.name}`, e[field], isoOf(dayOf(e[field]) + 1)));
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
  el.innerHTML = TOPICS.map((k) => `<button type="button" data-topic="${k}" aria-pressed="${k === state.topic}">${esc(t("topic." + k))}</button>`).join("");
  el.onclick = (ev) => {
    const b = ev.target.closest("button[data-topic]");
    if (!b) return;
    state.topic = b.dataset.topic;
    el.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    render();
  };
}
document.getElementById("q").addEventListener("input", (ev) => { state.q = ev.target.value.trim(); render(); });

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
])
  .then(([editions, series, evidence]) => {
    state.editions = editions;
    state.evidence = Object.fromEntries(evidence.map((x) => [`${x.edition_id}|${x.field}`, x]));
    state.series = Object.fromEntries(series.map((s) => [s.id, s]));
    renderChips();
    render();
    openFromHash();
  })
  .catch(() => {
    state.failed = true;
    document.getElementById("next-deadline").textContent = t("lede.failed");
  });

// Sprogskift: tegn alt det dynamiske igen i det nye sprog.
document.addEventListener("ch:lang", () => {
  if (state.failed) { document.getElementById("next-deadline").textContent = t("lede.failed"); return; }
  if (!state.editions.length) return; // data er ikke hentet endnu; første render bruger det nye sprog
  // Åbne rækker forbliver åbne efter skiftet.
  const open = [...document.querySelectorAll(".row details[open]")].map((d) => d.closest(".row").id);
  renderChips();
  render();
  for (const id of open) { const d = document.getElementById(id)?.querySelector("details"); if (d) d.open = true; }
});
