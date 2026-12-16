// ConferenceHub: tidslinjen kan trækkes frem og tilbage i tiden.
// - Mus: træk i lærredet (med lidt efterløb). Touch og pegeplade: almindelig vandret rulning.
// - Første gang brugeren tager fat, folder rammen sig ud til hele skærmbredden.
// - "Nu" kører tilbage til i dag og folder rammen sammen igen.
// - Peger musen på en konference, bliver dens etiket større, og naboerne viger til siden.
"use strict";

(() => {
  const scroller = document.getElementById("strip-scroll");
  const strip = document.getElementById("strip");
  const board = scroller?.closest(".board");
  const nowButton = document.getElementById("strip-now");
  if (!scroller || !strip || !board || !nowButton) return;

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
  const LEAD = 0.12;              // så meget af fortiden ses til venstre for "i dag"
  const PX_PER_DAY = 2.6;         // samme skala som renderStrip i app.js
  let viewDay = null;             // dagen ved venstre kant; bevares, når listen filtreres
  let programmatic = 0;           // rulninger vi selv sætter i gang, tæller ikke som engagement
  let expanded = 0;               // pixels rammen er foldet ud til venstre
  let drag = null, glide = 0;

  const todayX = () => Number(strip.dataset.today || 0);
  const homeLeft = () => Math.max(0, todayX() - scroller.clientWidth * LEAD);
  function setScroll(left, smooth = false) {
    programmatic++;
    scroller.scrollTo({ left, behavior: smooth && !reduce.matches ? "smooth" : "auto" });
    // "smooth" afslutter med flere scroll-hændelser; giv dem tid, før brugeren igen tæller.
    setTimeout(() => { programmatic = Math.max(0, programmatic - 1); }, smooth && !reduce.matches ? 700 : 50);
  }
  function syncNow() {
    const away = Math.abs(scroller.scrollLeft - homeLeft()) > 24;
    nowButton.classList.toggle("away", away || board.classList.contains("engaged"));
  }

  // ---------- udfold til hele bredden ----------
  function expand() {
    if (board.classList.contains("engaged")) return;
    const r = scroller.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const left = Math.max(0, Math.round(r.left)), right = Math.max(0, Math.round(vw - r.right));
    if (left + right < 8) { board.classList.add("engaged"); syncNow(); return; }
    // Lærredet bliver liggende, hvor det er: rammens kanter flytter sig, indholdet gør ikke.
    const keep = scroller.scrollLeft;
    expanded = left;
    board.classList.add("engaged");
    scroller.style.marginLeft = `${-left}px`;
    scroller.style.marginRight = `${-right}px`;
    scroller.style.setProperty("--open-l", `${left}px`);
    scroller.style.setProperty("--open-r", `${right}px`);
    setScroll(keep + left);
    if (!reduce.matches) {
      scroller.classList.remove("opening");
      void scroller.offsetWidth;   // genstart animationen
      scroller.classList.add("opening");
    }
    syncNow();
  }
  function collapse() {
    cancelAnimationFrame(glide);
    if (!board.classList.contains("engaged")) return;
    const keep = scroller.scrollLeft - expanded;
    board.classList.remove("engaged");
    scroller.classList.remove("opening");
    scroller.style.marginLeft = scroller.style.marginRight = "";
    expanded = 0;
    setScroll(Math.max(0, keep));
  }
  window.addEventListener("resize", () => {
    if (!board.classList.contains("engaged")) return;
    collapse();
    expand();
  });

  // ---------- "Nu" ----------
  nowButton.addEventListener("click", () => {
    collapse();
    viewDay = null;
    setScroll(homeLeft(), true);
    nowButton.classList.remove("away");
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && board.classList.contains("engaged") && !document.querySelector("dialog[open]")) collapse();
  });
  document.addEventListener("pointerdown", (ev) => {
    if (board.classList.contains("engaged") && !board.contains(ev.target)) collapse();
  });

  // ---------- engagement og position ----------
  scroller.addEventListener("scroll", () => {
    if (!programmatic) expand();
    viewDay = (scroller.scrollLeft - expanded) / PX_PER_DAY;
    syncNow();
  }, { passive: true });

  // Efter hver gengivelse (filter, søgning): hold samme udsnit, eller start ved i dag.
  let first = true;
  document.addEventListener("ch:rendered", () => {
    if (first || viewDay === null) setScroll(homeLeft() + (board.classList.contains("engaged") ? expanded : 0));
    else setScroll(viewDay * PX_PER_DAY + expanded);
    first = false;
    resetDock();
    syncNow();
  });

  // ---------- træk med musen ----------
  scroller.addEventListener("pointerdown", (ev) => {
    cancelAnimationFrame(glide);
    if (ev.pointerType !== "mouse" || ev.button !== 0) return;
    drag = { x: ev.clientX, left: scroller.scrollLeft, moved: false, id: ev.pointerId, t: performance.now(), v: 0 };
  });
  scroller.addEventListener("pointermove", (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const dx = ev.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 5) return;
    if (!drag.moved) {
      drag.moved = true;
      scroller.setPointerCapture(ev.pointerId);
      scroller.classList.add("dragging");
      resetDock();
      expand();
      drag.left = scroller.scrollLeft;
      drag.x = ev.clientX;
      return;
    }
    const now = performance.now();
    const target = drag.left - dx;
    drag.v = (target - scroller.scrollLeft) / Math.max(1, now - drag.t);   // px pr. ms, i rulleretningen
    drag.t = now;
    programmatic++;
    scroller.scrollLeft = target;
    programmatic--;
  });
  function endDrag(ev) {
    if (!drag || ev.pointerId !== drag.id) return;
    const { moved, v } = drag;
    drag = null;
    scroller.classList.remove("dragging");
    if (!moved) return;
    // En trukket bevægelse må ikke samtidig åbne konferencen under musen.
    scroller.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); }, { capture: true, once: true });
    if (reduce.matches || Math.abs(v) < 0.2) return;
    let speed = v * 16, last = performance.now();
    const step = (t) => {
      const dt = Math.min(32, t - last); last = t;
      speed *= Math.pow(0.92, dt / 16);
      if (Math.abs(speed) < 0.5) return;
      scroller.scrollLeft += speed * (dt / 16);
      glide = requestAnimationFrame(step);
    };
    glide = requestAnimationFrame(step);
  }
  scroller.addEventListener("pointerup", endDrag);
  scroller.addEventListener("pointercancel", endDrag);

  // ---------- etiketterne viger ----------
  // Geometrien læses fra offset-værdier (uden transform), så flyttede etiketter ikke rykker
  // ved det, musen peger på.
  let dockFrame = 0, pointer = null, docked = false;
  function resetDock() {
    if (!docked) return;
    docked = false;
    for (const bar of strip.querySelectorAll(".bar")) { bar.style.transform = ""; bar.classList.remove("lift"); }
  }
  function applyDock() {
    dockFrame = 0;
    const lanes = strip.querySelector(".lanes");
    if (!pointer || !lanes || drag?.moved) return resetDock();
    const box = lanes.getBoundingClientRect();
    const px = pointer.x - box.left, py = pointer.y - box.top;
    const bars = [...lanes.querySelectorAll(".bar")];
    const hovered = bars.find((b) => px >= b.offsetLeft && px <= b.offsetLeft + b.offsetWidth &&
      py >= b.offsetTop && py <= b.offsetTop + b.offsetHeight);
    if (!hovered) return resetDock();
    docked = true;
    const grow = 0.16;
    const extra = hovered.offsetWidth * grow;
    const hx = hovered.offsetLeft, hy = hovered.offsetTop + hovered.offsetHeight / 2;
    for (const bar of bars) {
      if (bar === hovered) {
        bar.style.transform = `scale(${1 + grow})`;
        bar.classList.add("lift");
        continue;
      }
      bar.classList.remove("lift");
      const cx = bar.offsetLeft + bar.offsetWidth / 2, cy = bar.offsetTop + bar.offsetHeight / 2;
      const dx = cx - (hx + hovered.offsetWidth / 2), dy = cy - hy;
      const dist = Math.hypot(dx, dy * 2.2);
      const force = 22 * Math.exp(-dist / 110);
      const sameLane = bar.dataset.lane === hovered.dataset.lane;
      let tx = Math.sign(dx) * force + (sameLane && dx > 0 ? extra : 0);
      let ty = Math.sign(dy) * force * 0.35;
      if (Math.abs(tx) < 0.5 && Math.abs(ty) < 0.5) { bar.style.transform = ""; continue; }
      bar.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px)`;
    }
  }
  strip.addEventListener("pointermove", (ev) => {
    if (ev.pointerType !== "mouse" || !finePointer.matches || reduce.matches) return;
    pointer = { x: ev.clientX, y: ev.clientY };
    if (!dockFrame) dockFrame = requestAnimationFrame(applyDock);
  });
  strip.addEventListener("pointerleave", () => { pointer = null; resetDock(); });
})();
