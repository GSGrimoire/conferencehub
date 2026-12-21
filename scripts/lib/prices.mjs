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
//   kind:  early | regular | member | student | other  (takstens klasse)
//   phase: early | standard | late | on_site | null    (hvornår den gælder)
//   label: arrangørens egen kategoritekst, ordret.
//   amount: tal i hele valutaenheder som offentliggjort (moms som angivet i
//           includes/note; der omregnes ikke mellem valutaer).
//   representative: præcis én takst pr. published udgave, den billigste
//           almindeligt tilgængelige deltagertakst; bruges til prisfilter og
//           "fra"-visning, så særpriser (land, ledsager, studerende) ikke
//           skævvrider sammenligningen.
export const PRICE_KINDS = ["early", "regular", "member", "student", "other"];
export const PRICE_PHASES = ["early", "standard", "late", "on_site"];
export const PRICE_STATUSES = ["published", "not_published", "unknown"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY = /^[A-Z]{3}$/;

export function validatePrices(edition) {
  const errors = [];
  const p = edition.prices;
  if (p === undefined || p === null) return errors; // ikke undersøgt endnu
  const at = (m) => errors.push(`${edition.id}: ${m}`);
  if (typeof p !== "object" || Array.isArray(p)) { at("prices skal være et objekt eller null"); return errors; }
  if (!PRICE_STATUSES.includes(p.status)) at(`ukendt prices.status "${p.status}"`);
  if (!ISO_DATE.test(p.checked_at || "")) at("prices.checked_at skal være en ISO-dato");
  if (!/^https:\/\//.test(p.source_url || "")) at("prices.source_url skal være en https-URL");
  if (!Array.isArray(p.tiers)) { at("prices.tiers skal være en liste"); return errors; }
  if (p.status === "published" && p.tiers.length === 0) at("published kræver mindst én takst");
  if (p.status !== "published" && p.tiers.length > 0) at(`${p.status} må ikke have takster (brug published)`);
  let representatives = 0;
  p.tiers.forEach((t, i) => {
    const tat = (m) => at(`tiers[${i}]: ${m}`);
    if (!PRICE_KINDS.includes(t.kind)) tat(`ukendt kind "${t.kind}"`);
    if (t.phase !== null && t.phase !== undefined && !PRICE_PHASES.includes(t.phase)) tat(`ukendt phase "${t.phase}"`);
    if (!t.label || typeof t.label !== "string") tat("label mangler");
    if (typeof t.amount !== "number" || !(t.amount >= 0)) tat("amount skal være et tal >= 0");
    if (!CURRENCY.test(t.currency || "")) tat("currency skal være en ISO-kode, fx EUR");
    if (t.deadline !== null && t.deadline !== undefined && !ISO_DATE.test(t.deadline)) tat("deadline skal være ISO-dato eller null");
    if (t.deadline && (edition.end || edition.start) && t.deadline > (edition.end || edition.start)) tat("deadline er efter konferencens slutdato");
    if (!/^https:\/\//.test(t.source_url || "")) tat("source_url skal være en https-URL");
    if (!t.quote || typeof t.quote !== "string" || t.quote.length < 8) tat("quote (ordret kildetekst) mangler");
    if (!ISO_DATE.test(t.last_verified || "")) tat("last_verified skal være en ISO-dato");
    if (t.representative) representatives++;
  });
  if (p.status === "published" && representatives !== 1) at(`published kræver præcis én representative takst (fandt ${representatives})`);
  return errors;
}

export function representativePrice(edition) {
  const tiers = edition?.prices?.tiers || [];
  return tiers.find((t) => t.representative) || null;
}
