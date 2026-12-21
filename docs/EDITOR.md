# Claude-redaktøren: ugentlig procedure

Redaktøren kører overvågningen, finder nye værdier med ordret citat og lader koden kontrollere dem. Selve kontrollen kan køres lokalt uden GitHub Actions.

Besluttet 16. nov. 2026: overvågningen kører ugentligt. Når der er flere end 160 kommende udgaver, deles de i hold, og hver kørsel tager ét hold (`ROTATE_ABOVE` i `scripts/watch.mjs`). Udgaver med frist eller start inden for 6 uger tjekkes altid.

## Hvornår

Den foreslåede køreplan er mandag og torsdag kl. 06 dansk tid. Aktivering afventer Gus' godkendelse i [redaktøropgaven](https://app.asana.com/1/1199525921817881/project/1220566207179174/task/1220566156943451). Sider hentes normalt igen efter syv dage. Den ekstra kørsel kan behandle godkendelser og kontrollere Supabase-forbindelsen.

## Trin

1. **Hent repo'et.** Brug en redaktørgren fra den aktuelle `test`-gren til dataforslag og godkendelser.
2. **Godkendelser.** Læs Asana-opgaven "[godkend] ConferenceHub-ændringer" (i "Til Gus" og i Gustav Day To Day). For hvert id, Gus har skrevet `ja` eller `nej` ud for: `node scripts/apply.mjs --approve id1,id2` og `--reject id3`. Skriv i opgaven, hvad der er gjort, og ret aldrig Gus' svar.
3. **Overvågning.** `node scripts/watch.mjs`. Ændringer og døde links lander i `queue/<dato>.json`.
4. **Find værdier.** For hver kommende udgave i køen eller med tomme felter: hent siderne i `links` og deres undersider på samme domæne ("Important dates", "Abstracts", "Registration"). Skriv forslag i `review/proposals.json`:
   ```json
   [{ "edition_id": "wsrm-2027", "field": "abstract_deadline", "value": "2026-12-01",
      "url": "https://www.wsrm2027.com/important-dates/", "quote": "1 December 2026 Abstract Submission Deadline" }]
   ```
   - Felter: `start`, `end`, `venue`, `abstract_deadline`, `early_bird_deadline`, `registration_deadline`.
   - Citatet kopieres ordret fra den hentede tekst, aldrig oversat eller omformuleret. Står etiket og dato på hver sin linje, sættes de sammen med ét mellemrum.
   - `venue` foreslås kun, når feltet er tomt, og skrives som på siden.
   - `registration_deadline` er sidste frist for tilmelding, ikke datoen for skift fra almindelig pris til pris på stedet.
   - Brugbare undersider tilføjes til `data/watch.json` (samme domæne, `mode: "html"`).
5. **Nye udgaver (første kørsel i måneden og ved ændrede seriesider).** For serier uden en kommende udgave: se efter næste udgave på seriens eller selskabets egen side og foreslå den som `{ "type": "new_edition", "url": ..., "quote": <citat med startdatoen>, "edition": {...} }`. Nye udgaver venter altid på godkendelse.
   - Overvågningslisten indeholder også `kind: "series"` med `series_id` og uden `edition_id`. Disse sider fortsætter efter sidste udgave; gennemgå dem, når køen viser ændringer, og manuelt ved første kørsel (første hentning danner kun en basislinje). DSPR's nationale mødekalender og nyheder kan indeholde både forårs- og efterårsmødet; gennemgå begge serier ved en ændring på en af siderne. SCAPLAS og London Breast Meeting bruger deres officielle kongressider; kontrollér selskabets mødeoversigt, hvis et gammelt domæne ikke længere opdateres. ESPRAS' mødekalender er også en sekundær opdagelseskilde for SCAPLAS, ikke i sig selv godkendelse af en dato. Ved robots-blokering eller hentefejl bruges manuel kontrol; omgå ikke robots.txt.
   - Første gennemgang 28. nov. 2026 fandt allerede mulige nye udgaver: ASPS 2027 (https://www.plasticsurgery.org/for-medical-professionals/education/events/symposia-calendar), IFSO 2027 (https://ifso2027.org/) og WSLS 2027 (https://microsurgery.es/). Redaktøren skal kontrollere de officielle sider og oprette forslag efter den normale godkendelsesprocedure; ingen datoer er ændret i denne opgave.
6. **Kontrol.** `node scripts/apply.mjs review/proposals.json`. Scriptet udgiver tomme felter med gyldigt citat, lægger ændringer og sider, der ikke må hentes automatisk, i `review/pending.json` og afviser resten. Afviste forslag rettes ikke ved at gætte; de nævnes i rapporten.
7. **Test og byg.** `node --test tests/*.test.mjs && node scripts/build.mjs`. Fejler noget, stoppes der, og intet flettes til `main`.
8. **Integrér data og kontrollér udgivelsen.** Læg de kontrollerede dataændringer i en pull request til `test`. Før produktion gennemgås den samlede forskel fra `main`, så ventende login- eller databaseændringer bliver på deres godkendte trin. Se [udgivelsesstatus](PLAN.md#udgivelsesstatus) for Cloudflare og Supabase.
9. **Godkendelser til Gus.** Er der punkter i `review/pending.json`, opdateres én Asana-opgave "[godkend] ConferenceHub-ændringer" (tildelt Gus). Den skal ligge både i ConferenceHub → "Til Gus" og i Gustav Day To Day → "Vigtigste opgave, 25 min", fordi Gus kun ser Day To Day (se AGENTS.md). Hvert punkt får id, udgave, felt, gammel og ny værdi, citat og link, og en linje "Svar (skriv ja eller nej ud for hvert id):".
10. **Supabase (kun læsning).** Kør `node scripts/check-supabase.mjs`. Scriptet læser højst én offentlig `editions`-række via Supabases database-API med den offentlige publishable key fra `site/config.js`; det ændrer ingen data eller brugerrettigheder. Kræver netværksadgang til projektet. Hvis kontrollen fejler, rapportér fejlen; notér ikke aktivitet som bekræftet. En vellykket læsning er ikke en garanti imod Supabases pause ved lav aktivitet.
11. **Besked.** Skriv kun til Gus, når der venter godkendelser, eller noget er gået i stykker. Ellers ingen besked.

## Regler

- Opfind aldrig værdier. Kan en værdi ikke findes på konferencens egen side, forbliver feltet tomt.
- Deltagelse, grupper og brugere røres aldrig af redaktøren.
- Ingen hemmelige nøgler i repo'et, i Asana eller i beskeder.
- Sider, der forbyder robotter (fx bbm.cat), tjekkes i hånden og ender i godkendelseslisten.

## Priser (data/editions.json, feltet `prices`)

Hver kommende udgave har `prices: { status, checked_at, source_url, note, tiers }`
(skema og validering: `scripts/lib/prices.mjs`, test: `tests/prices.test.mjs`).
`status` er `published` (takster fra arrangørens egen side), `not_published`
(arrangøren har endnu ikke offentliggjort priser) eller `unknown` (tjekket, men
beløb kunne ikke bekræftes på arrangørens egen side, fx kun i en booking-widget
eller på sociale medier). Gæt aldrig et tal, og før aldrig forrige udgaves priser
videre. Hver takst har `kind` (deltagerkategori: regular/member/student/other;
aldrig "early" — fasen bæres af `phase`), `phase`
(early/standard/late/on_site, eller null når arrangøren ikke knytter taksten
til en fase; så er `deadline` også null, og tvetydigheden noteres i `note`),
arrangørens egen `label`, `amount`, `currency`, `deadline`, `includes`,
`source_url`, ordret `quote` og `last_verified`. Præcis én takst pr. published
udgave markeres `representative` (billigste almindeligt tilgængelige
deltagertakst); dens kategori bruges til prisfilter, prisvisning og
sammenligning, altid med den fase, der gælder i dag, så en udløbet
early-bird-pris ikke vises eller filtreres på, som om den stadig gjaldt.

## Oplægsholdere (data/presenters.json)

Hvem præsenterer hvor på kommende udgaver (skema og validering:
`scripts/lib/presenters.mjs`, test: `tests/presenters.test.mjs`; søgning:
`site/presenter-logic.js`). Kun offentlige, professionelle fakta fra
programmet: navn som trykt, tilknytning som trykt (institution/by/land),
rolle (speaker/chair/organiser/panellist/faculty), oplægs-/sessions titel
og kilde med ordret evidenscitat pr. række. **Ingen bio**, e-mail, telefon,
foto eller andre private oplysninger — validatoren afviser dem.
`status` er altid `listed`: opført i programmet er ikke det samme som
afholdt. Samme navn slås aldrig sammen alene; usikre identiteter forbliver
adskilte personer med `identity_status: unresolved`, indtil en redaktør
bekræfter dem ud fra tilknytning/speciale.

Hver kommende udgave har en `coverage`-række (`published`, `faculty_only`,
`not_published` eller `unknown`, med tjekkede URL'er og dato), så
dækningsgraden altid kan angives med nævner. Er programmet ikke
offentliggjort, er antallet 0 — forrige udgaves faculty føres aldrig videre.
Officielt program foretrækkes altid. Uofficielle kilder (fx sociale medier)
må kun bruges, når der ikke findes en officiel, og kun med
`editor_approved: true`, confidence højst `medium` og synlig kilde- og
sikkerhedsmarkering på siden. Rettelse/indvending fra en oplægsholder
respekteres og må ikke genopstå ved næste ekstraktion.
