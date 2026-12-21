import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
function setup() {
  const nodes = new Map();
  const document = {
    addEventListener() {},
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, { addEventListener() {} });
      return nodes.get(id);
    },
  };
  return runInNewContext(source + "\n({ state, matches, row, nextDeadline, renderLede, openFromHash, document, location })", {
    window: { addEventListener() {} },
    location: { search: "?today=2026-11-23", hash: "" },
    document,
    fetch: () => new Promise(() => {}),
    URL,
    URLSearchParams,
  });
}

const event = {
  id: "meeting",
  name: "Düsseldorf Meeting",
  topic: "Mikrokir.",
  status: "confirmed",
  start: "2026-12-10",
  abstract_deadline: "2026-11-23",
};

test("catalogue search accepts accents and the displayed topic names", () => {
  const { state, matches } = setup();
  state.q = "Dusseldorf mikrokirurgi";
  assert.equal(matches(event), true);
  state.topic = "bryst";
  assert.equal(matches(event), false);
});

test("a cancelled conference keeps its listing but suppresses the deadline and calendar action", () => {
  const { state, row, nextDeadline, renderLede, document } = setup();
  const cancelled = { ...event, status: "cancelled" };
  state.editions = [cancelled];
  assert.equal(nextDeadline(cancelled), null);
  assert.match(row(cancelled), /Aflyst/);
  assert.doesNotMatch(row(cancelled), /data-ics=/);
  renderLede();
  assert.match(document.getElementById("next-deadline").textContent, /Ingen kommende frister/);
});

test("source quotations are available in the listing with proper text escaping", () => {
  const { state, row } = setup();
  state.evidence["meeting|abstract_deadline"] = {
    quote: "Apply <before> 23 Nov",
    source_url: "https://example.org/dates",
  };
  const rendered = row(event);
  assert.match(rendered, /<summary>Se kilde<\/summary>/);
  assert.match(rendered, /Apply &lt;before&gt; 23 Nov/);
  assert.match(rendered, /https:\/\/example.org\/dates/);
});

test("malformed conference links leave the catalogue usable", () => {
  const { openFromHash, location } = setup();
  location.hash = "#e-%E0%A4%A";
  assert.doesNotThrow(openFromHash);
});

test("Danish spellings without special letters find the conference", () => {
  const { state, matches } = setup();
  const danish = { ...event, name: "Nordisk møde", venue: "København og Århus" };
  for (const q of ["Koebenhavn", "Kobenhavn", "København", "Aarhus", "Arhus", "Århus", "moede", "mode"]) {
    state.q = q;
    assert.equal(matches(danish), true, q);
  }
  state.q = "Odense";
  assert.equal(matches(danish), false);
});

test("the date line shows start and end sources, and one quote only once", () => {
  const { state, row } = setup();
  const withEnd = { ...event, end: "2026-12-12" };
  state.evidence["meeting|start"] = { quote: "Opens 10 December", source_url: "https://example.org/a" };
  state.evidence["meeting|end"] = { quote: "Closes 12 December", source_url: "https://example.org/b" };
  const both = row(withEnd);
  assert.match(both, /Opens 10 December/);
  assert.match(both, /Closes 12 December/);
  state.evidence["meeting|end"] = { quote: "Opens 10 December", source_url: "https://example.org/a" };
  assert.equal(row(withEnd).match(/Opens 10 December/g).length, 1);
});
