import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
function setup(today = "2026-12-03") {
  const nodes = new Map();
  const document = {
    addEventListener() {}, dispatchEvent() {},
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, { addEventListener() {}, style: {}, dataset: {}, innerHTML: "" });
      return nodes.get(id);
    },
  };
  const ctx = runInNewContext(source + "\n({ state, renderStrip, stripRange, dayOf, document })", {
    window: { addEventListener() {} }, location: { search: `?today=${today}`, hash: "" }, document,
    fetch: () => new Promise(() => {}), URL, URLSearchParams, CustomEvent: class {},
  });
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
  assert.match(html, /id="strip-now"[^>]*>Nu<\/button>/);
  assert.ok(html.indexOf('src="app.js"') < html.indexOf('src="timeline.js"'));
});
