// Prisskema for data/editions.json (feltet "prices" pr. udgave).
// Design: priser er en liste af takster (tiers), fordi arrangører offentliggør
// en tabel (kategori x fase), ikke ét tal. Hver takst bærer sit eget kildelink
// og ordret citat, ligesom data/evidence.json gør pr. felt; evidence.json har
// kun én række pr. (udgave, felt) og kan derfor ikke rumme en pristabel.
//   prices: null                      -> ikke undersøgt endnu (ældre udgaver)
//   prices: { status, checked_at, source_url, note, tiers: [...] }
//   status: "published"     -> tiers er udfyldt fra arrangørens egen side
//           "not_published" -> arrangøren har endnu ikke offentliggjort priser
//           "unknown"       -> tjekket, men beløb kunne ikke bekræftes på
//                              arrangørens egen side (fx kun i booking-widget
//                              eller på sociale medier); ingen tal gættes
//   tier: { kind, phase, label, amount, currency, deadline, includes,
//           representative?, source_url, quote, last_verified }
//   kind:  regular | member | student | other  (deltagerkategori; "other"
//          dækker fx resident/fellow, ledsager og landesærpriser)
//   phase: early | standard | late | on_site | null    (hvornår den gælder;
//          null når arrangøren ikke knytter taksten til en fase)
//   kind og phase er to akser: en early-bird-takst for almindelige deltagere
//   er kind "regular" med phase "early", aldrig kind "early".
//   label: arrangørens egen kategoritekst, ordret.
//   amount: tal i hele valutaenheder som offentliggjort (moms som angivet i
//           includes/note; der omregnes ikke mellem valutaer).
//   representative: præcis én takst pr. published udgave, den billigste
//           almindeligt tilgængelige deltagertakst; dens kategori (kind+label)
//           bruges til prisfilter og prisvisning, så særpriser (land,
//           ledsager, studerende) ikke skævvrider sammenligningen.
export const PRICE_KINDS = ["regular", "member", "student", "other"];
export const PRICE_PHASES = ["early", "standard", "late", "on_site"];
export const PRICE_STATUSES = ["published", "not_published", "unknown"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY = /^[A-Z]{3}$/;

// Format alene er ikke nok: 2027-02-30 og 2027-99-99 skal afvises.
export function isValidIsoDate(s) {
  if (!ISO_DATE.test(s || "")) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function validatePrices(edition) {
  const errors = [];
  const p = edition.prices;
  const at = (m) => errors.push(`${edition.id}: ${m}`);
  if (p === undefined) { at("prices-feltet mangler (brug null, hvis ikke undersøgt)"); return errors; }
  if (p === null) return errors; // ikke undersøgt endnu
  if (typeof p !== "object" || Array.isArray(p)) { at("prices skal være et objekt eller null"); return errors; }
  if (!PRICE_STATUSES.includes(p.status)) at(`ukendt prices.status "${p.status}"`);
  if (!isValidIsoDate(p.checked_at)) at("prices.checked_at skal være en gyldig ISO-dato");
  if (!/^https:\/\//.test(p.source_url || "")) at("prices.source_url skal være en https-URL");
  if (!Array.isArray(p.tiers)) { at("prices.tiers skal være en liste"); return errors; }
  if (p.status === "published" && p.tiers.length === 0) at("published kræver mindst én takst");
  if (p.status !== "published" && p.tiers.length > 0) at(`${p.status} må ikke have takster (brug published)`);
  let representatives = 0;
  p.tiers.forEach((t, i) => {
    const tat = (m) => at(`tiers[${i}]: ${m}`);
    if (!PRICE_KINDS.includes(t.kind)) tat(`ukendt kind "${t.kind}" (kind er kategori, fasen bæres af phase)`);
    if (t.phase !== null && t.phase !== undefined && !PRICE_PHASES.includes(t.phase)) tat(`ukendt phase "${t.phase}"`);
    if (!t.label || typeof t.label !== "string") tat("label mangler");
    if (typeof t.amount !== "number" || !Number.isFinite(t.amount) || t.amount < 0) tat("amount skal være et endeligt tal >= 0");
    if (!CURRENCY.test(t.currency || "")) tat("currency skal være en ISO-kode, fx EUR");
    if (t.deadline !== null && t.deadline !== undefined && !isValidIsoDate(t.deadline)) tat("deadline skal være en gyldig ISO-dato eller null");
    if (t.deadline && isValidIsoDate(t.deadline) && (edition.end || edition.start) && t.deadline > (edition.end || edition.start)) tat("deadline er efter konferencens slutdato");
    if (!/^https:\/\//.test(t.source_url || "")) tat("source_url skal være en https-URL");
    if (!t.quote || typeof t.quote !== "string" || t.quote.length < 8) tat("quote (ordret kildetekst) mangler");
    if (!isValidIsoDate(t.last_verified)) tat("last_verified skal være en gyldig ISO-dato");
    if (t.representative) representatives++;
  });
  if (p.status === "published" && representatives !== 1) at(`published kræver præcis én representative takst (fandt ${representatives})`);
  return errors;
}

export function representativePrice(edition) {
  if (edition?.prices?.status !== "published") return null;
  return (edition.prices.tiers || []).find((t) => t.representative) || null;
}

// Taksten i representative-kategorien, som gælder på todayIso: den tidligste
// fase, hvis frist ikke er passeret (fristdagen inklusive; en takst uden
// frist gælder fortsat). Er alle frister passeret, gælder den seneste fase
// (on site). Samme logik spejles i site/app.js og site/filter-logic.js, som
// ikke kan importere denne modulfil.
export function currentRepresentativeTier(edition, todayIso) {
  const rep = representativePrice(edition);
  if (!rep) return null;
  const phaseRank = (t) => (t.phase == null ? -1 : PRICE_PHASES.indexOf(t.phase));
  const category = edition.prices.tiers.filter(
    (t) => t.kind === rep.kind && t.label === rep.label && t.currency === rep.currency);
  const laterPhaseExpired = (t) => category.some(
    (x) => phaseRank(x) > phaseRank(t) && x.deadline && x.deadline < todayIso);
  const live = category.filter((t) =>
    t.deadline ? t.deadline >= todayIso : !laterPhaseExpired(t));
  const pool = live.length ? live : category;
  return [...pool].sort((a, b) => live.length
    ? phaseRank(a) - phaseRank(b)
    : phaseRank(b) - phaseRank(a))[0];
}
