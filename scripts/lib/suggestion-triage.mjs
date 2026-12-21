// Offline hints only. Never fetch a submitted address or grant publishing rights.
const normalizeName = (s) => typeof s === 'string'
  ? s.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  : '';

function inspectUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\s\p{Cc}\p{Cf}\\]/u.test(value) || !/^https?:\/\//i.test(value)) return { flag: 'invalid_address' };
  const authority = value.match(/^https?:\/\/([^/?#]+)/i)?.[1];
  if (!authority) return { flag: 'invalid_address' };
  let url;
  try { url = new URL(value); } catch { return { flag: 'invalid_address' }; }
  if (url.username || url.password || authority.includes('@')) return { flag: 'credential_address' };
  if (url.protocol !== 'https:') return { flag: 'insecure_address' };
  if (url.port || !url.hostname.includes('.') || /^\[|^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)) return { flag: 'nonstandard_host' };
  if (url.hostname.split('.').some(part => part.startsWith('xn--'))) return { flag: 'internationalized_host' };
  url.hash = '';
  return { key: url.href, host: url.hostname };
}

export function triageSuggestion(suggestion, { series = [], editions = [] } = {}) {
  const item = suggestion && typeof suggestion === 'object' ? suggestion : {};
  const flags = new Set();
  const matchingSeries = new Set(), matchingEditions = new Set();
  const name = typeof item.name === 'string' && item.name.length <= 200 ? normalizeName(item.name) : '';
  if (item.name != null && (typeof item.name !== 'string' || item.name.length > 200)) flags.add('invalid_name');
  const address = item.url == null || item.url === '' ? {} : inspectUrl(item.url);
  if (address.flag) flags.add(address.flag);
  if (!name && !address.key) flags.add('missing_usable_name_or_address');
  if (item.type === 'organizer') flags.add('organizer_identity_required');
  else if (item.type != null && item.type !== 'clinician') flags.add('unknown_submission_type');
  const hosts = new Set();
  for (const s of series) {
    if (name && [s.name, s.short_name].some(n => normalizeName(n) === name)) matchingSeries.add(s.id);
  }
  for (const e of editions) {
    const matchesName = name && normalizeName(e.name) === name;
    let matchesUrl = false;
    for (const l of e.links || []) {
      const known = inspectUrl(l.url);
      if (known.host) hosts.add(known.host);
      if (address.key && known.key === address.key) matchesUrl = true;
    }
    if (matchesName || matchesUrl) {
      matchingEditions.add(e.id);
      matchingSeries.add(e.series);
    }
  }
  if (address.host && !hosts.has(address.host)) flags.add('unrecognized_host');
  if (matchingEditions.size || matchingSeries.size) flags.add('possible_duplicate');
  return {
    disposition: 'manual_review_required',
    flags: [...flags].sort(),
    matchingSeries: [...matchingSeries].sort(),
    matchingEditions: [...matchingEditions].sort(),
    requiredChecks: ['independent_organizer_source', ...(item.type === 'organizer' ? ['independent_contact_verification'] : []), 'event_and_registration_verification', 'field_evidence', 'curator_decision'],
  };
}
