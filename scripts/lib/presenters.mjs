// Validering af data/presenters.json (hvem præsenterer hvor).
// Kun offentlige, professionelle fakta om kommende udgaver: navn som trykt,
// tilknytning som trykt, rolle, oplægs-/sessions titel og kilde pr. række.
// Ingen bio, e-mail, telefon, foto eller andre private oplysninger —
// validatoren afviser felter uden for allowlisten, så de ikke kan snige sig
// ind ved en senere ekstraktion. Uofficielle kilder (fx sociale medier) må
// kun udgives med redaktørgodkendelse og synlig kilde/sikkerhedsmarkering.
export const PRESENTER_ROLES = ["speaker", "chair", "organiser", "panellist", "faculty"];
export const SOURCE_TYPES = ["official_programme", "official_faculty", "official_other", "social", "other_unofficial"];
export const COVERAGE_STATUSES = ["published", "faculty_only", "not_published", "unknown"];
export const CONFIDENCES = ["high", "medium", "low"];

const PERSON_FIELDS = new Set(["id", "display_name", "normalized_name", "name_variants", "identity_status", "affiliation_text"]);
const PRESENTATION_FIELDS = new Set(["id", "person_id", "edition_id", "role", "talk_title", "session_title",
  "affiliation_as_printed", "status", "confidence", "source"]);
const SOURCE_FIELDS = new Set(["type", "url", "quote", "checked_at", "editor_approved"]);
const COVERAGE_FIELDS = new Set(["edition_id", "status", "checked_at", "checked_urls", "note"]);
const FORBIDDEN = ["bio", "biography", "email", "phone", "photo", "image", "address", "orcid", "social_handle"];

export function normalizeName(name) {
  return String(name || "")
    .replace(/æ/gi, "ae").replace(/ø/gi, "oe").replace(/å/gi, "aa")
    .replace(/ß/g, "ss").replace(/ł/gi, "l").replace(/đ/gi, "d").replace(/œ/gi, "oe")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function checkFields(obj, allowed, where, errors) {
  for (const key of Object.keys(obj || {})) {
    if (FORBIDDEN.includes(key)) errors.push(`${where}: forbudt felt "${key}" (ingen bio/private oplysninger)`);
    else if (!allowed.has(key)) errors.push(`${where}: ukendt felt "${key}"`);
  }
}
const isUrl = (s) => typeof s === "string" && !/[\s"'<>]/.test(s) &&
  (() => { try { return new URL(s).protocol === "https:"; } catch { return false; } })();
const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;
function checkText(errors, label, v, max) {
  if (v == null) return;
  if (typeof v !== "string") { errors.push(`${label}: skal være tekst`); return; }
  if (v.length > max) errors.push(`${label}: længere end ${max} tegn (bio-stuffing?)`);
  if (EMAIL.test(v)) errors.push(`${label}: indeholder en e-mailadresse`);
}

export function validatePresenters(data, editions = []) {
  const errors = [];
  if (!data || typeof data !== "object" || Array.isArray(data)) return ["presenters: ikke et objekt"];
  for (const k of Object.keys(data))
    if (!["schema_version", "checked_at", "people", "presentations", "coverage"].includes(k))
      errors.push(`presenters: felt ikke tilladt: ${k}`);
  if (!isDate(data.checked_at)) errors.push("presenters.checked_at skal være YYYY-MM-DD");
  for (const k of ["people", "presentations", "coverage"])
    if (!Array.isArray(data[k])) errors.push(`presenters.${k} skal være en liste`);
  if (errors.length) return errors;
  const people = data.people, presentations = data.presentations, coverage = data.coverage;
  const editionIds = new Set(editions.map((e) => e.id));
  const personIds = new Set();
  for (const p of people) {
    const where = `person ${p.id || "?"}`;
    checkFields(p, PERSON_FIELDS, where, errors);
    if (!p.id || personIds.has(p.id)) errors.push(`${where}: manglende eller duplikeret id`);
    personIds.add(p.id);
    if (!p.display_name) errors.push(`${where}: display_name mangler`);
    if (p.normalized_name !== normalizeName(p.display_name))
      errors.push(`${where}: normalized_name passer ikke til display_name`);
    checkText(errors, `${where} affiliation_text`, p.affiliation_text, 200);
    if (!Array.isArray(p.name_variants) || p.name_variants.some((v) => typeof v !== "string" || v.length > 100))
      errors.push(`${where}: name_variants skal være korte tekster`);
    if (!["unresolved", "probable", "confirmed"].includes(p.identity_status))
      errors.push(`${where}: identity_status skal være unresolved/probable/confirmed`);
  }
  const seen = new Set();
  const tuples = new Set();
  for (const pr of presentations) {
    const where = `presentation ${pr.id || "?"}`;
    checkFields(pr, PRESENTATION_FIELDS, where, errors);
    if (!pr.id || seen.has(pr.id)) errors.push(`${where}: manglende eller duplikeret id`);
    seen.add(pr.id);
    if (!personIds.has(pr.person_id)) errors.push(`${where}: ukendt person_id ${pr.person_id}`);
    if (editionIds.size && !editionIds.has(pr.edition_id)) errors.push(`${where}: ukendt edition_id ${pr.edition_id}`);
    const ed = editions.find((e) => e.id === pr.edition_id);
    if (ed && isDate(data.checked_at) && (ed.end || ed.start) < data.checked_at)
      errors.push(`${where}: edition ${pr.edition_id} er fortid ved checked_at (kun kommende konferencer)`);
    checkText(errors, `${where} talk_title`, pr.talk_title, 300);
    checkText(errors, `${where} session_title`, pr.session_title, 300);
    checkText(errors, `${where} affiliation_as_printed`, pr.affiliation_as_printed, 200);
    const tuple = [pr.person_id, pr.edition_id, pr.role, pr.talk_title || ""].join("|");
    if (tuples.has(tuple)) errors.push(`${where}: duplikeret række`);
    tuples.add(tuple);
    if (!PRESENTER_ROLES.includes(pr.role)) errors.push(`${where}: ugyldig rolle ${pr.role}`);
    if (pr.status !== "listed") errors.push(`${where}: status skal være "listed" (program ≠ deltagelse)`);
    if (!CONFIDENCES.includes(pr.confidence)) errors.push(`${where}: ugyldig confidence`);
    const src = pr.source || {};
    checkFields(src, SOURCE_FIELDS, `${where} source`, errors);
    if (!SOURCE_TYPES.includes(src.type)) errors.push(`${where}: ugyldig source.type`);
    if (!isUrl(src.url)) errors.push(`${where}: source.url mangler eller er ugyldig`);
    if (!src.quote || String(src.quote).length < 3) errors.push(`${where}: source.quote (evidens) mangler`);
    if (String(src.quote || "").length > 300) errors.push(`${where}: source.quote for lang (maks. 300 tegn, kun evidens)`);
    if (!isDate(src.checked_at)) errors.push(`${where}: source.checked_at skal være YYYY-MM-DD`);
    // Uofficielle kilder: kun med redaktørgodkendelse og ikke som høj sikkerhed.
    if (["social", "other_unofficial"].includes(src.type)) {
      if (src.editor_approved !== true) errors.push(`${where}: uofficiel kilde kræver editor_approved`);
      if (pr.confidence === "high") errors.push(`${where}: uofficiel kilde kan ikke have confidence high`);
    }
  }
  const covered = new Set();
  for (const c of coverage) {
    const where = `coverage ${c.edition_id || "?"}`;
    checkFields(c, COVERAGE_FIELDS, where, errors);
    if (editionIds.size && !editionIds.has(c.edition_id)) errors.push(`${where}: ukendt edition_id`);
    if (covered.has(c.edition_id)) errors.push(`${where}: duplikeret coverage`);
    covered.add(c.edition_id);
    if (!COVERAGE_STATUSES.includes(c.status)) errors.push(`${where}: ugyldig status`);
    if (!isDate(c.checked_at)) errors.push(`${where}: checked_at skal være YYYY-MM-DD`);
    if (!Array.isArray(c.checked_urls) || !c.checked_urls.length || !c.checked_urls.every(isUrl))
      errors.push(`${where}: checked_urls skal være en ikke-tom liste af URL'er`);
    const n = presentations.filter((pr) => pr.edition_id === c.edition_id).length;
    if (c.status === "not_published" && n > 0)
      errors.push(`${where}: status not_published men ${n} præsentationer findes`);
  }
  // Hver udgave med præsentationer skal have en coverage-række, så
  // dækningsgraden kan angives ærligt med nævner.
  for (const pr of presentations)
    if (!covered.has(pr.edition_id)) errors.push(`presentation ${pr.id}: edition ${pr.edition_id} mangler coverage-række`);
  for (const c of coverage) {
    checkText(errors, `coverage ${c.edition_id} note`, c.note, 600);
    const n = presentations.filter((pr) => pr.edition_id === c.edition_id).length;
    if (c.status === "published" && n === 0)
      errors.push(`coverage ${c.edition_id}: published men 0 rækker`);
  }
  if (isDate(data.checked_at))
    for (const e of editions)
      if (e.start >= data.checked_at && !covered.has(e.id))
        errors.push(`coverage: manglende række for kommende edition ${e.id}`);
  return errors;
}
