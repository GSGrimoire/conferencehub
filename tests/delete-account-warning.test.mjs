// Regression check: account deletion must explicitly warn about the other tool,
// in both UI languages. This is a static text guard, not a substitute for a
// browser or Supabase integration test.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const auth = readFileSync(new URL("../site/auth.js", import.meta.url), "utf8");
const i18n = readFileSync(new URL("../site/i18n.js", import.meta.url), "utf8");
const privacy = readFileSync(new URL("../site/privatliv.html", import.meta.url), "utf8");

test("kontosletning advarer i bekræftelsesdialog om GS QR Bar (da+en)", () => {
  assert.match(auth, /if \(!confirm\(t\("me\.deleteConfirm"\)\)\) return;/);
  const da = i18n.split("\n").find((line) => line.includes('"me.deleteConfirm": "ADVARSEL: Slet din konto?'));
  assert.ok(da, "Dansk advarsel skal stå i i18n-teksterne");
  assert.match(da, /GS QR Bar/);
  assert.match(da, /mister du OGSÅ din adgang/);
  assert.match(da, /Vil du fortsætte\?/);
  const en = i18n.split("\n").find((line) => line.includes('"me.deleteConfirm": "WARNING: Delete your account?'));
  assert.ok(en, "English warning must be in the i18n strings");
  assert.match(en, /GS QR Bar/);
  assert.match(en, /you will ALSO lose your access/);
  assert.match(en, /Do you want to continue\?/);
});

test("kontosletning forklares ved knappen og på privatlivssiden", () => {
  assert.match(auth, /id="me-delete"/);
  assert.match(auth, /t\("me\.deleteWarn"\)/);
  assert.match(i18n, /<strong>Vigtigt:<\/strong> Hvis du også bruger GS QR Bar/);
  assert.match(i18n, /<strong>Important:<\/strong> If you also use GS QR Bar/);
  assert.match(privacy, /Vigtig advarsel om GS QR Bar/);
  assert.match(privacy, /QR-links, kampagner eller statistik/);
});
