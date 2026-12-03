import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const src = readFileSync(new URL("../site/i18n.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
const auth = readFileSync(new URL("../site/auth.js", import.meta.url), "utf8");

function load({ search = "", saved = null, languages = ["da-DK"] } = {}) {
  const store = new Map(saved ? [["ch_lang", saved]] : []);
  const events = [];
  const document = {
    documentElement: {}, title: "",
    querySelectorAll: () => [], querySelector: () => null, getElementById: () => null,
    addEventListener() {}, dispatchEvent: (e) => events.push(e),
  };
  const window = {};
  runInNewContext(src, {
    window, document, location: { search }, navigator: { languages },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    URLSearchParams, CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
  });
  return { I: window.CH_I18N, document, store, events };
}

test("Danish is the default for Danish browsers; English for others", () => {
  assert.equal(load().I.lang, "da");
  assert.equal(load({ languages: ["en-GB"] }).I.lang, "en");
  assert.equal(load({ languages: ["sv-SE"] }).I.lang, "da");
});

test("?lang wins over the saved choice, which wins over the browser", () => {
  assert.equal(load({ saved: "en" }).I.lang, "en");
  assert.equal(load({ saved: "en", search: "?lang=da" }).I.lang, "da");
  assert.equal(load({ search: "?lang=xx", languages: ["en"] }).I.lang, "en");
});

test("switching language is remembered, sets <html lang> and tells the page", () => {
  const { I, document, store, events } = load();
  I.set("en");
  assert.equal(I.lang, "en");
  assert.equal(store.get("ch_lang"), "en");
  assert.equal(document.documentElement.lang, "en");
  assert.equal(events.at(-1).type, "ch:lang");
  assert.equal(I.t("login"), "Sign in");
});

test("dates follow the language", () => {
  const { I } = load();
  assert.equal(I.fmtRange("2027-05-03", "2027-05-05"), "3.–5. maj 2027");
  assert.equal(I.inDays(3), "om 3 dage");
  I.set("en");
  assert.equal(I.fmtRange("2027-05-03", "2027-05-05"), "3–5 May 2027");
  assert.equal(I.fmtRange("2027-04-30", "2027-05-02"), "30 Apr–2 May 2027");
  assert.equal(I.inDays(3), "in 3 days");
});

test("every key used by the page exists in both Danish and English", () => {
  const { I } = load();
  const used = new Set();
  for (const m of html.matchAll(/data-i18n(?:-html)?="([^"]+)"/g)) used.add(m[1]);
  for (const m of html.matchAll(/data-i18n-attr="([^"]+)"/g)) for (const pair of m[1].split(";")) used.add(pair.split(":")[1]);
  for (const m of (app + auth).matchAll(/\bt\("([a-z][\w.]*\w)"/g)) used.add(m[1]); // "topic." + k osv. lægges til nedenfor
  for (const k of ["all", "plastik", "bryst", "mikro", "forbr", "lymf", "postbar", "syge"]) used.add("topic." + k);
  for (const k of ["abstract", "early", "reg"]) for (const s of ["", ".short", ".word"]) used.add(`dl.${k}${s}`);
  for (const k of ["going", "considering", "abstract_submitted"]) used.add("status." + k);
  for (const k of ["group", "all", "none"]) { used.add("vis." + k); used.add(`vis.${k}.help`); }
  for (const k of ["choose", "doctor", "nurse", "other"]) used.add("role." + k);
  for (const lang of ["da", "en"]) {
    I.set(lang);
    for (const key of used) assert.notEqual(I.t(key), key, `${key} is missing in ${lang}`);
  }
  I.set("da");
  const da = [...used].map((k) => I.t(k));
  I.set("en");
  const same = [...used].filter((k, i) => I.t(k) === da[i] && !/^(dl\.early|dl\.abstract\.short|row\.note|me\.sgUrl)/.test(k));
  assert.deepEqual(same, [], "these keys have no English text yet");
});

test("odd ?lang or saved values (e.g. constructor) fall back to a real language", () => {
  assert.equal(load({ search: "?lang=constructor" }).I.lang, "da");
  assert.equal(load({ saved: "__proto__", languages: ["en"] }).I.lang, "en");
  const { I } = load();
  I.set("toString");
  assert.equal(I.lang, "da");
  assert.equal(I.fmtDate("2027-05-03"), "3. maj 2027");
});
