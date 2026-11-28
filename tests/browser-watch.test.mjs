import { test } from "node:test";
import assert from "node:assert/strict";
import { browserEnabled, fetchBrowser } from "../scripts/browser-fetch.mjs";

const url = "https://conference.example/";
const env = { CH_BROWSER: "1", PATH: "/bin", HOME: "/tmp", SECRET: "must-not-pass" };

test("browser opt-in only, never GitHub Actions", async () => {
  assert.equal(browserEnabled({}), false);
  assert.equal(browserEnabled(env), true);
  assert.equal(browserEnabled({ ...env, GITHUB_ACTIONS: "true" }), false);
  await assert.rejects(fetchBrowser(url, { env: {}, execute: () => assert.fail("launched") }));
});

test("browser subprocess is bounded and receives no inherited secret", async () => {
  const result = await fetchBrowser(url, { env, execute: async (cmd, args, options) => {
    assert.equal(cmd, "python3");
    assert.equal(args[1], url);
    assert.equal(options.timeout, 35000);
    assert.equal(options.env.SECRET, undefined);
    return { stdout: JSON.stringify({ url, html: "<p>Rendered</p>" }) };
  } });
  assert.equal(result.html, "<p>Rendered</p>");
});

test("browser failure, malformed output or redirected URL rejects", async () => {
  for (const stdout of ["invalid", JSON.stringify({ url: "https://other.example/", html: "text" }), JSON.stringify({ url, html: "" })]) {
    await assert.rejects(fetchBrowser(url, { env, execute: async () => ({ stdout }) }));
  }
  await assert.rejects(fetchBrowser(url, { env, execute: async () => { throw new Error("timeout"); } }), /timeout/);
});
