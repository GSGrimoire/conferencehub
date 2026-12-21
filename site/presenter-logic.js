// Ren søgelogik til "hvem præsenterer hvor" (ingen DOM), så den kan testes
// med node --test. Bruges af site/app.js via window.CHPresenters.
// Kun kommende udgaver, ingen bio: navn, tilknytning som trykt, rolle,
// oplæg/session og kilde pr. række. Samme navn slås aldrig sammen alene —
// personer er adskilte rækker i data, indtil en redaktør har bekræftet dem.
"use strict";
(function (root) {
  function normalize(s) {
    return String(s || "")
      .replace(/æ/gi, "ae").replace(/ø/gi, "oe").replace(/å/gi, "aa")
      .replace(/ß/g, "ss").replace(/ł/gi, "l").replace(/đ/gi, "d").replace(/œ/gi, "oe")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }
  const words = (q) => normalize(q).split(/\s+/).filter(Boolean);
  const dayOf = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d) / 864e5; };

  // Alle søgeord skal ramme (AND), diakritik-foldet begge veje, så
  // "paoli", "Päoli" og "gothenburg" finder samme person.
  function textMatches(haystack, q) {
    const hay = normalize(haystack);
    const ws = words(q);
    return ws.length > 0 && ws.every((w) => hay.includes(w));
  }

  function personHaystack(person, talks) {
    return [person.display_name, ...(person.name_variants || []), person.affiliation_text,
      ...talks.flatMap((t) => [t.talk_title, t.session_title, t.affiliation_as_printed, t.role])]
      .filter(Boolean).join(" ");
  }

  // Returnerer [{ person, talks: [{...presentation, edition}] }] for
  // kommende udgaver (end >= today), sorteret efter nærmeste oplæg.
  // Tom søgning giver ingen personresultater (listen er konferencevisning).
  function searchPresenters(data, editions, q, today) {
    if (!data || normalize(q).length < 2) return [];
    const byId = new Map((editions || []).map((e) => [e.id, e]));
    const talksByPerson = new Map();
    for (const pr of data.presentations || []) {
      const edition = byId.get(pr.edition_id);
      if (!edition || dayOf(edition.end || edition.start) < today) continue;
      if (!talksByPerson.has(pr.person_id)) talksByPerson.set(pr.person_id, []);
      talksByPerson.get(pr.person_id).push({ ...pr, edition });
    }
    const out = [];
    for (const person of data.people || []) {
      const talks = (talksByPerson.get(person.id) || [])
        .sort((a, b) => a.edition.start.localeCompare(b.edition.start));
      if (!talks.length) continue;
      if (textMatches(personHaystack(person, talks), q)) out.push({ person, talks });
    }
    return out.sort((a, b) =>
      a.talks[0].edition.start.localeCompare(b.talks[0].edition.start) ||
      a.person.display_name.localeCompare(b.person.display_name));
  }

  // Rammer søgningen en præsentation på denne udgave? Bruges til at lade
  // konferencesøgningen også finde konferencer via oplægsholder/oplæg.
  function editionPresenterMatch(data, editionId, q) {
    if (!data || !words(q).length) return false;
    const people = new Map((data.people || []).map((p) => [p.id, p]));
    return (data.presentations || []).some((pr) => {
      if (pr.edition_id !== editionId) return false;
      const p = people.get(pr.person_id) || {};
      return textMatches([p.display_name, ...(p.name_variants || []), p.affiliation_text,
        pr.role, pr.talk_title, pr.session_title, pr.affiliation_as_printed].filter(Boolean).join(" "), q);
    });
  }

  const api = { normalize, textMatches, searchPresenters, editionPresenterMatch };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CHPresenters = api;
})(typeof window !== "undefined" ? window : globalThis);
