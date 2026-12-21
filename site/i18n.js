// ConferenceHub: sprog (dansk/engelsk) og sprogvælgeren i hjørnet.
// Valget gemmes i browseren (ch_lang). ?lang=en eller ?lang=da i adressen vinder.
// Tekster i index.html har data-i18n (tekst), data-i18n-html (egen, betroet HTML)
// eller data-i18n-attr="attribut:nøgle;attribut:nøgle".
// Konferencedata (noter, steder) står fortsat på dansk; kun sidens egne tekster oversættes.
"use strict";
(() => {
  const FLAGS = {
    da: '<svg viewBox="0 0 37 28" aria-hidden="true" focusable="false"><rect width="37" height="28" fill="#C8102E"/><path d="M14 0V28M0 14H37" stroke="#fff" stroke-width="4"/></svg>',
    en: '<svg viewBox="0 0 60 30" aria-hidden="true" focusable="false"><rect width="60" height="30" fill="#012169"/><path d="M0 0L60 30M60 0L0 30" stroke="#fff" stroke-width="6"/><path d="M0 0L60 30M60 0L0 30" stroke="#C8102E" stroke-width="2"/><path d="M30 0V30M0 15H60" stroke="#fff" stroke-width="10"/><path d="M30 0V30M0 15H60" stroke="#C8102E" stroke-width="6"/></svg>',
  };
  const LANGS = { da: "Dansk", en: "English" };

  const MONTHS = {
    da: ["jan.", "feb.", "mar.", "apr.", "maj", "jun.", "jul.", "aug.", "sep.", "okt.", "nov.", "dec."],
    en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  };

  const STR = {
    da: {
      "doc.title": "ConferenceHub – plastik- og rekonstruktiv kirurgi",
      "doc.description": "Konferencer i plastik- og rekonstruktiv kirurgi med datoer, abstract- og tilmeldingsfrister og direkte links.",
      "lang.label": "Sprog: {name}. Vælg sprog",
      "skip": "Gå til konferencelisten",
      "scope": "Plastik- og rekonstruktiv kirurgi",
      "board.title": "Alle konferencer",
      "lede.loading": "Indlæser frister…",
      "lede.none": "Ingen kommende frister i det valgte filter.",
      "lede.next": "Næste {word}:",
      "lede.failed": "Konferencedata kunne ikke hentes. Genindlæs siden; virker det stadig ikke, så kontakt den ansvarlige for siden.",
      "strip.hint": "Træk i tidslinjen for at se tidligere og senere konferencer.",
      "strip.now": "Nu",
      "strip.nowLabel": "Nu, tilbage til i dag",
      "strip.label": "Tidslinje over konferencer. Træk, eller brug piletasterne, for at se tidligere og senere konferencer.",
      "strip.today": "I dag",
      "strip.held": "(afholdt)",
      "list.label": "Konferencer",
      "chips.label": "Filtrér efter emne",
      "search": "Søg",
      "search.placeholder": "Fx DSPR, Barcelona, mikrokirurgi",
      "h.soon": "Snarligt",
      "soon.note": "Starter inden for de næste otte måneder.",
      "h.far": "Senere",
      "h.past": "Overstået",
      "empty": "Ingen konferencer passer på filteret. Vælg \"Alle\" eller ret søgningen.",
      "foot.source": "Datoer og frister er hentet fra konferencernes egne sider. Tjek altid kilden, før du indsender eller booker.",
      "foot.suggest": "Mangler der en konference? Log ind og foreslå den under <a href=\"#mig\">Min side</a>.",
      "foot.privacy": "Privatliv",
      "topic.all": "Alle", "topic.plastik": "Plastikkirurgi", "topic.bryst": "Bryst", "topic.mikro": "Mikrokirurgi",
      "topic.forbr": "Forbrænding", "topic.lymf": "Lymfødem", "topic.postbar": "Postbariatrisk", "topic.syge": "Sygepleje",
      "dl.abstract": "Abstractfrist", "dl.abstract.short": "Abstract", "dl.abstract.word": "abstractfrist",
      "dl.early": "Early bird", "dl.early.short": "Early bird", "dl.early.word": "early bird-frist",
      "dl.reg": "Tilmeldingsfrist", "dl.reg.short": "Tilmelding", "dl.reg.word": "tilmeldingsfrist",
      "days.today": "i dag", "days.tomorrow": "i morgen", "days.in": "om {n} dage",
      "row.held": "Afholdt", "row.noDeadline": "Ingen kendt frist", "row.source": "kilde",
      "row.date": "Dato", "row.venue": "Sted", "row.venueUnknown": "Ikke offentliggjort", "row.noVenue": "Sted ikke offentliggjort",
      "row.expired": "(udløbet)", "row.note": "Note", "row.ics": "Føj til kalender",
      "row.series": "Serie: {name}.", "row.verified": "Sidst bekræftet på konferencens egen side {date}.",
      "row.sourceText": "Kilde: {name}.", "row.unknown": "ukendt",
      // konto og login
      "login": "Log ind", "logout": "Log ud", "me": "Min side", "close": "Luk",
      "login.intro": "Log ind for at melde din deltagelse og se, hvem fra dine grupper der skal afsted.",
      "login.privacy": "Sådan behandler ConferenceHub dine oplysninger",
      "login.google": "Fortsæt med Google",
      "login.googleOff": "Google-login er endnu ikke slået til. Du kan se konferencer og frister uden at logge ind.",
      "login.googleFail": "Kunne ikke starte Google-login. Prøv igen om lidt.",
      "email.label": "Eller log ind med din e-mail (fx navn@regionh.dk)",
      "email.placeholder": "navn@regionh.dk",
      "email.send": "Send engangskode",
      "email.sentTo": "Kode sendt til",
      "email.findCode": "Find koden i din mail, og skriv den her.",
      "email.codeLabel": "Engangskode fra mailen",
      "email.confirm": "Log ind",
      "email.reset": "Brug en anden e-mailadresse",
      // deltagelse
      "status.going": "Deltager", "status.considering": "Overvejer", "status.abstract_submitted": "Abstract indsendt",
      "att.count": "{n} med", "att.colleague": "En kollega", "att.yours": "Din deltagelse", "att.remove": "Fjern",
      "att.loginRest": "for at melde din deltagelse og se, hvem fra din gruppe der skal med.",
      "att.hidden": "Din aktivitet er skjult for andre. Du kan ændre det under <a href=\"#mig\">Min side</a>.",
      "toast.saveFail": "Kunne ikke gemme: {msg}", "toast.saved": "Gemt: {status}.", "toast.removed": "Din deltagelse er fjernet.",
      "toast.loggedOut": "Du er logget ud.", "toast.joined": "Du er nu medlem af gruppen.", "toast.joinFail": "Kunne ikke melde dig ind: {msg}",
      // Min side
      "vis.group": "Min gruppe", "vis.group.help": "Kun medlemmer af dine grupper kan se, hvad du deltager i.",
      "vis.all": "Alle", "vis.all.help": "Alle, der er logget ind på ConferenceHub, kan se det.",
      "vis.none": "Ingen", "vis.none.help": "Kun du selv kan se det. Du vises heller ikke på gruppens liste.",
      "role.choose": "Vælg", "role.doctor": "Læge", "role.nurse": "Sygeplejerske", "role.other": "Andet",
      "me.loggedOut": "Log ind for at se dine konferencer og grupper.",
      "me.profile": "Profil", "me.name": "Navn, som kolleger ser det", "me.role": "Rolle", "me.saveProfile": "Gem profil",
      "me.vis": "Vis aktivitet", "me.visHelp": "Hvem kan se, hvilke konferencer du deltager i?",
      "me.groups": "Mine grupper", "me.invite": "Invitationslink:", "me.copy": "Kopiér", "me.leave": "Forlad",
      "me.noGroups": "Du er ikke med i nogen gruppe endnu. Brug et invitationslink fra en kollega, eller opret gruppen for din afdeling.",
      "me.code": "Invitationskode", "me.join": "Bliv medlem", "me.newGroup": "Opret ny gruppe", "me.groupPlaceholder": "Fx Herlev Plastik",
      "me.create": "Opret", "me.confs": "Mine konferencer",
      "me.noConfs": "Du har ikke meldt dig til noget endnu. Åbn en konference i listen og vælg Deltager eller Overvejer.",
      "me.suggest": "Foreslå en konference", "me.suggestHelp": "Udfyld navn, link eller begge dele. Forslaget tjekkes, før det kommer på listen.",
      "me.sgName": "Navn", "me.sgUrl": "Link", "me.sgNote": "Note (valgfri)", "me.sgSend": "Send forslag",
      "me.sgMissing": "Skriv et navn eller indsæt et link.",
      "me.account": "Din konto",
      "me.accountPrivacy": "Se, hvad siden gemmer om dig, under <a href=\"privatliv.html\">Privatliv</a>.",
      "me.delete": "Slet min konto",
      "me.deleteWarn": "<strong>Vigtigt:</strong> Hvis du også bruger GS QR Bar med samme Supabase-login, vil du miste din adgang til GS QR Bar, når du sletter kontoen her. Kontosletning kan ikke fortrydes.",
      "me.deleteConfirm": "ADVARSEL: Slet din konto?\n\nDette sletter dit fælles Supabase-login. Hvis du bruger samme login til GS QR Bar, mister du OGSÅ din adgang til GS QR Bar.\n\nDin profil, dine gruppemedlemskaber og din deltagelse i ConferenceHub slettes. Forslag beholdes uden kontotilknytning. GS QR Bars links og statistik slettes ikke nødvendigvis.\n\nDet kan ikke fortrydes. Vil du fortsætte?",
      "me.deleteNetwork": "Netværksfejl",
      "toast.deleteFail": "Kunne ikke slette kontoen: {msg}",
      "toast.deleted": "Kontoen er slettet. Hvis du fortsat vises som logget ind, skal du logge ud eller genindlæse siden.",
      "toast.profileSaved": "Profilen er gemt.", "toast.vis": "Vis aktivitet: {name}.",
      "toast.createFail": "Kunne ikke oprette gruppen: {msg}", "toast.created": "Gruppen er oprettet. Del invitationslinket med dine kolleger.",
      "toast.suggestFail": "Kunne ikke sende forslaget: {msg}", "toast.suggested": "Tak. Forslaget er sendt.",
      "toast.copied": "Invitationslinket er kopieret.", "toast.copyFail": "Kopiér linket manuelt.",
      "toast.leaveFail": "Kunne ikke forlade gruppen: {msg}", "toast.left": "Du har forladt gruppen.",
    },
    en: {
      "doc.title": "ConferenceHub – plastic and reconstructive surgery",
      "doc.description": "Conferences in plastic and reconstructive surgery with dates, abstract and registration deadlines, and direct links.",
      "lang.label": "Language: {name}. Choose language",
      "skip": "Skip to the conference list",
      "scope": "Plastic and reconstructive surgery",
      "board.title": "All conferences",
      "lede.loading": "Loading deadlines…",
      "lede.none": "No upcoming deadlines in the selected filter.",
      "lede.next": "Next {word}:",
      "lede.failed": "The conference data could not be loaded. Reload the page; if it still fails, contact whoever runs the site.",
      "strip.hint": "Drag the timeline to see earlier and later conferences.",
      "strip.now": "Now",
      "strip.nowLabel": "Now, back to today",
      "strip.label": "Conference timeline. Drag, or use the arrow keys, to see earlier and later conferences.",
      "strip.today": "Today",
      "strip.held": "(held)",
      "list.label": "Conferences",
      "chips.label": "Filter by topic",
      "search": "Search",
      "search.placeholder": "E.g. DSPR, Barcelona, microsurgery",
      "h.soon": "Coming up",
      "soon.note": "Starts within the next eight months.",
      "h.far": "Later",
      "h.past": "Past",
      "empty": "No conferences match the filter. Choose \"All\" or change the search.",
      "foot.source": "Dates and deadlines come from the conferences' own websites. Always check the source before you submit or book.",
      "foot.suggest": "Missing a conference? Sign in and suggest it under <a href=\"#mig\">My page</a>.",
      "foot.privacy": "Privacy (in Danish)",
      "topic.all": "All", "topic.plastik": "Plastic surgery", "topic.bryst": "Breast", "topic.mikro": "Microsurgery",
      "topic.forbr": "Burns", "topic.lymf": "Lymphoedema", "topic.postbar": "Post-bariatric", "topic.syge": "Nursing",
      "dl.abstract": "Abstract deadline", "dl.abstract.short": "Abstract", "dl.abstract.word": "abstract deadline",
      "dl.early": "Early bird", "dl.early.short": "Early bird", "dl.early.word": "early-bird deadline",
      "dl.reg": "Registration deadline", "dl.reg.short": "Registration", "dl.reg.word": "registration deadline",
      "days.today": "today", "days.tomorrow": "tomorrow", "days.in": "in {n} days",
      "row.held": "Held", "row.noDeadline": "No known deadline", "row.source": "source",
      "row.date": "Date", "row.venue": "Venue", "row.venueUnknown": "Not announced", "row.noVenue": "Venue not announced",
      "row.expired": "(passed)", "row.note": "Note", "row.ics": "Add to calendar",
      "row.series": "Series: {name}.", "row.verified": "Last confirmed on the conference's own website {date}.",
      "row.sourceText": "Source: {name}.", "row.unknown": "unknown",
      "login": "Sign in", "logout": "Sign out", "me": "My page", "close": "Close",
      "login.intro": "Sign in to register your attendance and see who from your groups is going.",
      "login.privacy": "How ConferenceHub handles your information (in Danish)",
      "login.google": "Continue with Google",
      "login.googleOff": "Google sign-in is not switched on yet. You can see conferences and deadlines without signing in.",
      "login.googleFail": "Could not start Google sign-in. Try again in a moment.",
      "email.label": "Or sign in with your email (e.g. name@regionh.dk)",
      "email.placeholder": "name@regionh.dk",
      "email.send": "Send sign-in code",
      "email.sentTo": "Code sent to",
      "email.findCode": "Find the code in your email and enter it here.",
      "email.codeLabel": "Code from the email",
      "email.confirm": "Sign in",
      "email.reset": "Use a different email address",
      "status.going": "Going", "status.considering": "Considering", "status.abstract_submitted": "Abstract submitted",
      "att.count": "{n} going", "att.colleague": "A colleague", "att.yours": "Your attendance", "att.remove": "Remove",
      "att.loginRest": "to register your attendance and see who from your group is going.",
      "att.hidden": "Your activity is hidden from others. You can change this under <a href=\"#mig\">My page</a>.",
      "toast.saveFail": "Could not save: {msg}", "toast.saved": "Saved: {status}.", "toast.removed": "Your attendance has been removed.",
      "toast.loggedOut": "You are signed out.", "toast.joined": "You are now a member of the group.", "toast.joinFail": "Could not join: {msg}",
      "vis.group": "My group", "vis.group.help": "Only members of your groups can see what you attend.",
      "vis.all": "Everyone", "vis.all.help": "Everyone signed in to ConferenceHub can see it.",
      "vis.none": "No one", "vis.none.help": "Only you can see it. You are not shown on the group's list either.",
      "role.choose": "Choose", "role.doctor": "Doctor", "role.nurse": "Nurse", "role.other": "Other",
      "me.loggedOut": "Sign in to see your conferences and groups.",
      "me.profile": "Profile", "me.name": "Name as colleagues see it", "me.role": "Role", "me.saveProfile": "Save profile",
      "me.vis": "Show activity", "me.visHelp": "Who can see which conferences you attend?",
      "me.groups": "My groups", "me.invite": "Invite link:", "me.copy": "Copy", "me.leave": "Leave",
      "me.noGroups": "You are not in any group yet. Use an invite link from a colleague, or create the group for your department.",
      "me.code": "Invite code", "me.join": "Join", "me.newGroup": "Create a new group", "me.groupPlaceholder": "E.g. Herlev Plastic Surgery",
      "me.create": "Create", "me.confs": "My conferences",
      "me.noConfs": "You have not signed up for anything yet. Open a conference in the list and choose Going or Considering.",
      "me.suggest": "Suggest a conference", "me.suggestHelp": "Fill in a name, a link or both. The suggestion is checked before it goes on the list.",
      "me.sgName": "Name", "me.sgUrl": "Link", "me.sgNote": "Note (optional)", "me.sgSend": "Send suggestion",
      "me.sgMissing": "Enter a name or paste a link.",
      "me.account": "Your account",
      "me.accountPrivacy": "See what the site stores about you under <a href=\"privatliv.html\">Privacy (in Danish)</a>.",
      "me.delete": "Delete my account",
      "me.deleteWarn": "<strong>Important:</strong> If you also use GS QR Bar with the same Supabase sign-in, you will lose your access to GS QR Bar when you delete your account here. Account deletion cannot be undone.",
      "me.deleteConfirm": "WARNING: Delete your account?\n\nThis deletes your shared Supabase sign-in. If you use the same sign-in for GS QR Bar, you will ALSO lose your access to GS QR Bar.\n\nYour profile, group memberships and attendance in ConferenceHub are deleted. Suggestions are kept without a link to your account. GS QR Bar links and statistics are not necessarily deleted.\n\nThis cannot be undone. Do you want to continue?",
      "me.deleteNetwork": "Network error",
      "toast.deleteFail": "Could not delete the account: {msg}",
      "toast.deleted": "Your account is deleted. If you still appear to be signed in, sign out or reload the page.",
      "toast.profileSaved": "Your profile is saved.", "toast.vis": "Show activity: {name}.",
      "toast.createFail": "Could not create the group: {msg}", "toast.created": "The group is created. Share the invite link with your colleagues.",
      "toast.suggestFail": "Could not send the suggestion: {msg}", "toast.suggested": "Thank you. Your suggestion has been sent.",
      "toast.copied": "The invite link is copied.", "toast.copyFail": "Copy the link by hand.",
      "toast.leaveFail": "Could not leave the group: {msg}", "toast.left": "You have left the group.",
    },
  };

  // Kun egne sprog, aldrig fx "constructor" fra en adresse eller browserlageret.
  const known = (l) => typeof l === "string" && Object.hasOwn(STR, l);

  function store(key, value) {
    try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value); } catch { /* privat vindue */ }
    return null;
  }
  function pick() {
    const asked = new URLSearchParams(location.search).get("lang");
    if (known(asked)) return asked;
    const saved = store("ch_lang");
    if (known(saved)) return saved;
    const wanted = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || "da"]);
    for (const l of wanted) {
      const base = String(l).toLowerCase().slice(0, 2);
      if (known(base)) return base;
    }
    return "da";
  }

  let lang = pick();

  function t(key, vars) {
    const s = STR[lang][key] ?? STR.da[key] ?? key;
    return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
  }

  // ---------- datoer ----------
  const parts = (iso) => iso.split("-").map(Number);
  const month = (i) => MONTHS[lang][i];
  function fmtDate(iso, withYear = true) {
    const [y, m, d] = parts(iso);
    const dd = lang === "da" ? `${d}.` : `${d}`;
    return `${dd} ${month(m - 1)}${withYear ? " " + y : ""}`;
  }
  function fmtRange(a, b) {
    if (!b || a === b) return fmtDate(a);
    const [ya, ma, da] = parts(a), [yb, mb, db] = parts(b);
    const dot = lang === "da" ? "." : "";
    if (ya === yb && ma === mb) return `${da}${dot}–${db}${dot} ${month(ma - 1)} ${ya}`;
    if (ya === yb) return `${da}${dot} ${month(ma - 1)}–${db}${dot} ${month(mb - 1)} ${ya}`;
    return `${fmtDate(a)}–${fmtDate(b)}`;
  }
  function inDays(n) {
    if (n === 0) return t("days.today");
    if (n === 1) return t("days.tomorrow");
    return t("days.in", { n });
  }

  // ---------- statiske tekster ----------
  function apply(root = document) {
    document.documentElement.lang = lang;
    document.title = t("doc.title");
    document.querySelector('meta[name="description"]')?.setAttribute("content", t("doc.description"));
    root.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
    root.querySelectorAll("[data-i18n-html]").forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
    root.querySelectorAll("[data-i18n-attr]").forEach((el) => {
      for (const pair of el.dataset.i18nAttr.split(";")) {
        const [attr, key] = pair.split(":").map((x) => x.trim());
        if (attr && key) el.setAttribute(attr, t(key));
      }
    });
  }

  // ---------- sprogvælgeren ----------
  // Viser det valgte flag. Ved hover (mus) eller klik/tryk/Enter folder de andre flag sig ud.
  function renderSwitch() {
    const host = document.getElementById("lang");
    if (!host) return;
    const others = Object.keys(LANGS).filter((l) => l !== lang);
    host.innerHTML = `<button type="button" class="lang-current" aria-haspopup="true" aria-expanded="false"
        aria-controls="lang-menu" aria-label="${t("lang.label", { name: LANGS[lang] })}" title="${LANGS[lang]}">${FLAGS[lang]}</button>
      <ul class="lang-menu" id="lang-menu">${others.map((l) => `<li><button type="button" data-lang="${l}" lang="${l}">
        ${FLAGS[l]}<span>${LANGS[l]}</span></button></li>`).join("")}</ul>`;
  }
  function setOpen(open) {
    const host = document.getElementById("lang");
    if (!host) return;
    host.classList.toggle("open", open);
    host.querySelector(".lang-current")?.setAttribute("aria-expanded", String(open));
  }
  document.addEventListener("click", (ev) => {
    const host = document.getElementById("lang");
    if (!host) return;
    const choice = ev.target.closest("[data-lang]");
    if (choice && host.contains(choice)) { set(choice.dataset.lang); host.querySelector(".lang-current")?.focus(); return; }
    if (ev.target.closest(".lang-current")) { setOpen(!host.classList.contains("open")); return; }
    if (!host.contains(ev.target)) setOpen(false);
  });
  // Lukkes, når tastaturfokus forlader vælgeren.
  document.addEventListener("focusout", (ev) => {
    const host = document.getElementById("lang");
    if (host?.contains(ev.target) && !host.contains(ev.relatedTarget)) setOpen(false);
  });
  document.addEventListener("keydown", (ev) => {
    const host = document.getElementById("lang");
    if (ev.key === "Escape" && host?.classList.contains("open")) { setOpen(false); host.querySelector(".lang-current")?.focus(); }
  });

  function set(next) {
    if (!known(next) || next === lang) { setOpen(false); return; }
    lang = next;
    store("ch_lang", next);
    apply();
    renderSwitch();
    setOpen(false);
    document.dispatchEvent(new CustomEvent("ch:lang", { detail: { lang } }));
  }

  window.CH_I18N = {
    get lang() { return lang; },
    languages: Object.keys(LANGS),
    t, set, apply, fmtDate, fmtRange, inDays, month,
  };

  apply();
  renderSwitch();
  // Med mus: menuen lukker, når musen forlader vælgeren (også hvis den blev åbnet med klik).
  document.getElementById("lang")?.addEventListener("mouseleave", () => setOpen(false));
})();
