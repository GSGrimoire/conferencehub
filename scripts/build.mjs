// Bygger den statiske side til dist/: validerer presenter-data, kopierer site/ og data/.
// Cloudflare Pages: build-kommando "node scripts/build.mjs", output-mappe "dist".
import { cpSync, rmSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { validatePresenters } from "./lib/presenters.mjs";
if (existsSync("data/presenters.json")) {
  const presenters = JSON.parse(readFileSync("data/presenters.json", "utf8"));
  const editionsRaw = JSON.parse(readFileSync("data/editions.json", "utf8"));
  const editions = Array.isArray(editionsRaw) ? editionsRaw : editionsRaw.editions;
  const errors = validatePresenters(presenters, editions);
  if (errors.length) {
    console.error("presenters.json validation failed:\n" + errors.join("\n"));
    process.exit(1);
  }
}
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });
cpSync("site", "dist", { recursive: true });
cpSync("data", "dist/data", { recursive: true });
console.log("Bygget til dist/");
