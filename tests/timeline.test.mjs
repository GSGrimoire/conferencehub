import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
const i18n = readFileSync(new URL("../site/i18n.js", import.meta.url), "utf8");
function setup(today = "2026-12-03", lang = "da") {
  const nodes = new Map();
  const document = {
    addEventListener() {}, dispatchEvent() {}, querySelectorAll: () => [], querySelector: () => null,
    documentElement: {}, title: "",
    getElementById(id) {
      if (id === "lang") return null;
      if (!nodes.has(id)) nodes.set(id, { addEventListener() {}, style: {}, dataset: {}, innerHTML: "" });
      return nodes.get(id);
    },
  };
  const window = { addEventListener() {} };
  const globals = {
    window, location: { search: `?today=${today}&lang=${lang}`, hash: "" }, document,
    navigator: { languages: ["da"] }, localStorage: { getItem: () => null, setItem() {} },
    fetch: () => new Promise(() => {}), URL, URLSearchParams, CustomEvent: class {},
  };
  runInNewContext(i18n, globals);
  const ctx = runInNewContext(source + "\n({ state, renderStrip, stripRange, dayOf, document, row })", globals);
  return ctx;
}
const past = { id: "old-2026", series: "old", name: "Old Meeting 2026", topic: "Plastik", start: "2026-04-10", end: "2026-04-12" };
const next = { id: "new-2027", series: "new", name: "New Meeting 2027", topic: "Plastik", start: "2027-05-03" };

test("the timeline canvas reaches back to the earliest conference and a year ahead", () => {
  const { state, stripRange, dayOf } = setup();
  state.editions = [past, next];
  const { ws, we } = stripRange();
  assert.ok(ws <= dayOf("2026-04-01"));
  assert.ok(we >= dayOf("2027-12-01"));
});

test("past conferences are greyed, the past is shaded, and today is marked", () => {
  const { state, renderStrip, document } = setup();
  state.editions = [past, next];
  renderStrip();
  const strip = document.getElementById("strip");
  assert.match(strip.innerHTML, /class="bar done"[^>]*href="#e-old-2026"/);
  assert.match(strip.innerHTML, /class="bar"[^>]*href="#e-new-2027"/);
  assert.match(strip.innerHTML, /class="past-zone" style="width:(\d+)px"/);
  const todayX = Number(strip.dataset.today);
  assert.ok(todayX > 0);
  assert.match(strip.innerHTML, new RegExp(`class="today" style="left:${todayX}px"`));
  assert.match(strip.innerHTML, /<span>I dag<\/span>/);
  assert.ok(parseInt(strip.style.width, 10) > todayX);
});

test("a conference in progress today is not greyed out", () => {
  const { state, renderStrip, document } = setup("2027-05-03");
  state.editions = [past, next];
  renderStrip();
  assert.match(document.getElementById("strip").innerHTML, /class="bar"[^>]*href="#e-new-2027"/);
});

test("the page has a Now button and loads the timeline script after app.js", () => {
  const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  assert.match(html, /id="strip-now"[^>]*data-i18n="strip.now"[^>]*>Nu<\/button>/);
  assert.ok(html.indexOf('src="i18n.js"') < html.indexOf('src="app.js"'));
  assert.ok(html.indexOf('src="app.js"') < html.indexOf('src="timeline.js"'));
});

test("in English the timeline says Today and uses English month names", () => {
  const { state, renderStrip, document } = setup("2026-12-03", "en");
  state.editions = [past, next];
  renderStrip();
  const html = document.getElementById("strip").innerHTML;
  assert.match(html, /<span>Today<\/span>/);
  assert.match(html, />Dec</);
  assert.match(html, /\(held\)/);
});

test("a row in English shows English labels and dates", () => {
  const { row } = setup("2026-12-03", "en");
  const html = row({ ...next, end: "2027-05-05", registration_deadline: "2027-03-01" });
  assert.match(html, /3–5 May 2027/);
  assert.match(html, /Registration 1 Mar 2027/);
  assert.match(html, /Add to calendar/);
  assert.match(html, /Venue not announced/);
});
