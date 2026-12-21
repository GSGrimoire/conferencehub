# Offline suggestion triage

Status: candidate, 28 November 2026. Part of the existing [admin approval queue task](https://app.asana.com/0/0/1220566206830987). Full review required before integrating with any live submission/publication path.

`triageSuggestion(suggestion, { series, editions })` is a pure function with no network, disk, database or publishing access. Supply a trusted catalogue snapshot matching the existing data JSON shapes and one private suggestion in memory. Existing clinician suggestions may omit type; the future organizer workflow must explicitly assign its own type from trusted application context. The function never makes an authorization decision from that type.

Output is fixed review status, sorted reason codes and possible public catalogue IDs only. It ignores note, user ID, status and unrelated fields; no submitted name, URL, query token or personal details are returned. Every result requires independent organizer source, verification of the event and registration destination, evidence for fields and a curator decision. Organizer claims additionally require independent contact verification.

Exact normalized name/short-name and edition name matches, or exact canonical address matches (ignoring fragments but preserving query/path), are duplicate hints, not rejections. Unknown host is a hint only; a known host does not prove that a specific page or registration destination is legitimate. Syntactic flags include insecure scheme, credential address, malformed address, internationalized or nonstandard host, missing usable name/address and invalid name. Internationalized domains may be legitimate. This is not fraud detection, URL sanitization for a browser, network egress validation, DNS validation or a safe-fetch allowlist. Do not click or fetch user-submitted links automatically, even when flags are empty. No source is verified by this helper. No matching result authorizes editing a listing or changing a registration link.

## Next integration gates

- Existing pending suggestions stay private. No private submissions or reports in this public repository, public static assets, Asana or Drive. Use synthetic fixtures here.
- Implement role-checked private queue and separate organizer claims; verification must use independently obtained official institutional sources/contact. Add immutable decision history, field evidence, reports and takedowns. Preserve the reviewed catalogue publication path; never pass untrusted suggestions directly to scripts/apply.mjs.
- Before a live queue, complete security gates #3, #4 and #8 plus independent Full review and synthetic multi-user authorization tests. No new access or database grants in this change.
- Duplicate detection is limited to exact normalized strings/addresses against the provided catalogue; no fuzzy matching, pending-to-pending deduplication, source verification or malicious-domain detection. No user interface or database integration yet.

## Validation

`node --test tests/suggestion-triage.test.mjs`: 20/20 synthetic tests passed in Node 22. Includes one self-correction for malformed empty authority and explicit organizer contact check. Local source and test blob IDs verified against GitHub before branch creation. Full repository regression suite, build, browser and independent review not executed in this environment. review skipped. Keep draft unmerged.
