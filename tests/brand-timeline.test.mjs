// Faneikon på begge sider + tidslinje-overskrift, der lover alle konferencer.
// Kør: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const page = (name) => readFileSync(new URL(`../site/${name}`, import.meta.url), "utf8");

test("begge sider bruger Twin Orbs-faneikonet, ikke et tomt ikon", () => {
  for (const name of ["index.html", "privatliv.html"]) {
    const html = page(name);
    assert.ok(!html.includes('href="data:,"'), `${name} har stadig tomt faneikon`);
    for (const asset of ["brand/favicon.ico", "brand/favicon-32.png", "brand/favicon-16.png", "brand/apple-touch-icon.png", "brand/logo-96.png"]) {
      assert.ok(html.includes(asset), `${name} mangler ${asset}`);
      assert.ok(existsSync(new URL(`../site/${asset}`, import.meta.url)), `${asset} findes ikke i site/`);
    }
  }
});

test("tidslinjens overskrift siger alle konferencer, ikke tolv måneder", () => {
  const html = page("index.html");
  assert.ok(html.includes('<h1 id="board-title">Alle konferencer</h1>'));
  assert.ok(!html.includes("De næste tolv måneder"));
  assert.ok(html.includes("Tidslinje over alle konferencer, tidligere og kommende"));
});

test("tidslinje og Overstået-liste udelukker ingen udgaver med dato", () => {
  const app = readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  assert.ok(!app.includes("PAST_DAYS"), "Overstået er stadig tidsbegrænset");
  assert.ok(!app.includes("m0 + 12"), "tidslinjen har stadig et fast 12-måneders vindue");
  assert.ok(app.includes("monthCount"), "tidslinjens vindue følger ikke data");
});
