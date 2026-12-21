import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const { searchPresenters, editionPresenterMatch, normalize } =
  createRequire(import.meta.url)("../site/presenter-logic.js");
import { validatePresenters, normalizeName } from "../scripts/lib/presenters.mjs";

const editions = JSON.parse(readFileSync(new URL("../data/editions.json", import.meta.url), "utf8"));
const data = JSON.parse(readFileSync(new URL("../data/presenters.json", import.meta.url), "utf8"));
const today = Date.UTC(2026, 11, 21) / 864e5;

const fixture = {
  schema_version: 1, checked_at: "2026-12-21",
  people: [
    { id: "john-paoli", display_name: "John Paoli", normalized_name: "john paoli",
      name_variants: [], identity_status: "probable", affiliation_text: "Gothenburg, Sweden" },
    { id: "jane-doe-a", display_name: "Jane Doe", normalized_name: "jane doe",
      name_variants: [], identity_status: "unresolved", affiliation_text: "Aarhus, Denmark" },
    { id: "jane-doe-b", display_name: "Jane Doe", normalized_name: "jane doe",
      name_variants: [], identity_status: "unresolved", affiliation_text: "Oslo, Norway" },
  ],
  presentations: [
    { id: "p1", person_id: "john-paoli", edition_id: "euraps-2027", role: "speaker",
      talk_title: "Mohs surgery update", session_title: null, affiliation_as_printed: "Gothenburg, Sweden",
      status: "listed", confidence: "high",
      source: { type: "official_programme", url: "https://example.org/programme", quote: "John Paoli — Mohs surgery update", checked_at: "2026-12-21" } },
    { id: "p2", person_id: "jane-doe-a", edition_id: "euraps-2027", role: "chair",
      talk_title: null, session_title: "Breast session", affiliation_as_printed: "Aarhus, Denmark",
      status: "listed", confidence: "medium",
      source: { type: "social", url: "https://example.org/post", quote: "Jane Doe chairs", checked_at: "2026-12-21", editor_approved: true } },
    { id: "p3", person_id: "jane-doe-b", edition_id: "wsrm-2027", role: "speaker",
      talk_title: "Flaps", session_title: null, affiliation_as_printed: "Oslo, Norway",
      status: "listed", confidence: "high",
      source: { type: "official_faculty", url: "https://example.org/faculty", quote: "Jane Doe, Oslo", checked_at: "2026-12-21" } },
    { id: "p4", person_id: "john-paoli", edition_id: "euraps-2026", role: "speaker",
      talk_title: "Past talk", session_title: null, affiliation_as_printed: "Gothenburg, Sweden",
      status: "listed", confidence: "high",
      source: { type: "official_programme", url: "https://example.org/old", quote: "John Paoli", checked_at: "2026-12-21" } },
  ],
  coverage: [
    { edition_id: "euraps-2027", status: "published", checked_at: "2026-12-21", checked_urls: ["https://example.org/programme"], note: null },
    { edition_id: "wsrm-2027", status: "faculty_only", checked_at: "2026-12-21", checked_urls: ["https://example.org/faculty"], note: null },
    { edition_id: "euraps-2026", status: "published", checked_at: "2026-12-21", checked_urls: ["https://example.org/old"], note: null },
    ...["icals-2027","barcelona-breast-meeting-2027","dusseldorf-breast-meeting-2027","ibsw-2027","icoplast-2027","eba-2027"]
      .map((edition_id) => ({ edition_id, status: "unknown", checked_at: "2026-12-21", checked_urls: ["https://example.org/"], note: null })),
  ],
};

test("rigtige data validerer, og dækning har nævner for kommende udgaver", () => {
  assert.deepEqual(validatePresenters(data, editions), []);
  const upcoming = editions.filter((e) => e.start >= "2026-12-21").map((e) => e.id).sort();
  assert.deepEqual(data.coverage.map((c) => c.edition_id).sort(), upcoming);
});

test("personsøgning: navn, foldning, kun kommende, ingen sammenlægning på navn alene", () => {
  assert.equal(normalize("Päoli Ærø"), "paoli aeroe");
  const paoli = searchPresenters(fixture, editions, "paoli", today);
  assert.equal(paoli.length, 1);
  assert.equal(paoli[0].talks.length, 1); // fortidig udgave udeladt
  assert.equal(paoli[0].talks[0].edition.id, "euraps-2027");
  assert.equal(searchPresenters(fixture, editions, "gothenburg mohs", today).length, 1);
  const janes = searchPresenters(fixture, editions, "jane doe", today);
  assert.equal(janes.length, 2); // to personer, ikke slået sammen
  assert.deepEqual(searchPresenters(fixture, editions, "", today), []);
  assert.deepEqual(searchPresenters(fixture, editions, "findesikke", today), []);
});

test("konferencesøgning rammer også via oplægsholder og oplægstitel", () => {
  assert.equal(editionPresenterMatch(fixture, "euraps-2027", "paoli"), true);
  assert.equal(editionPresenterMatch(fixture, "euraps-2027", "mohs"), true);
  assert.equal(editionPresenterMatch(fixture, "wsrm-2027", "paoli"), false);
});

test("validator afviser bio/private felter og uofficiel kilde uden godkendelse", () => {
  const bad = structuredClone(fixture);
  bad.people[0].bio = "Lang bio";
  bad.people[0].email = "x@example.org";
  delete bad.presentations[1].source.editor_approved;
  bad.presentations[1].confidence = "high";
  const errors = validatePresenters(bad, editions);
  assert.ok(errors.some((e) => e.includes("bio")), errors.join("; "));
  assert.ok(errors.some((e) => e.includes("email")), errors.join("; "));
  assert.ok(errors.some((e) => e.includes("editor_approved")), errors.join("; "));
  assert.ok(errors.some((e) => e.includes("confidence high")), errors.join("; "));
  assert.equal(normalizeName("Søren Åberg"), "soeren aaberg");
});

test("validator hardening: stuffing, past editions, coverage gaps", () => {
  const base = structuredClone(fixture);
  assert.ok(validatePresenters({ ...base, bio: "x" }, editions).length);
  const stuffed = structuredClone(fixture);
  stuffed.people[0].affiliation_text = "x".repeat(500);
  assert.ok(validatePresenters(stuffed, editions).length);
  const emailed = structuredClone(fixture);
  emailed.presentations[0].talk_title = "contact a@b.example";
  assert.ok(validatePresenters(emailed, editions).length);
  const past = structuredClone(fixture);
  past.presentations.push({ ...past.presentations[0], id: "p-past", edition_id: "euraps-2026" });
  assert.ok(validatePresenters(past, editions).some((e) => e.includes("fortid")));
  const gap = structuredClone(fixture);
  gap.coverage = gap.coverage.filter((c) => c.edition_id !== "euraps-2027");
  assert.ok(validatePresenters(gap, editions).some((e) => e.includes("coverage")));
  assert.equal(CHPresenters.textMatches("anything", "!!!"), false);
  assert.deepEqual(CHPresenters.searchPresenters(fixture, editions, "a", today), []);
  assert.equal(CHPresenters.normalize("Weiß Łódź"), "weiss lodz");
});
