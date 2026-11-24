/* Neuro-VISTA site interactions.
   Everything here is progressive: without JavaScript every step, view and
   figure is still on the page, stacked in order. */
(() => {
  "use strict";

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /* Hero: the EEG and microwave traces are "recorded" once, when scrolled into view. */
  function initSignals() {
    const el = $(".signals");
    if (!el || !("IntersectionObserver" in window) || reduceMotion) return;
    el.classList.add("is-waiting");
    // Observe the unclipped parent: the clipped element itself reports 0% visible.
    const io = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting) return;
      el.classList.remove("is-waiting");
      el.classList.add("is-recording");
      io.disconnect();
    }, { threshold: 0.5 });
    io.observe(el.parentElement);
  }

  /* Process: one step at a time, as an accessible tab set with previous/next. */
  function initProcess() {
    const root = $("[data-process]");
    if (!root) return;
    const rail = $("[data-rail]", root);
    const tabs = $$("[data-step-tab]", root);
    const panels = $$("[data-step-panel]", root);
    const prev = $("[data-step-prev]", root);
    const next = $("[data-step-next]", root);
    const status = $("[data-step-status]", root);
    const railwrap = $("[data-railwrap]", root);
    const chapters = $$(".process__chapters span", root);
    const n = panels.length;
    let current = 0;
    root.style.setProperty("--steps", n);

    rail.setAttribute("role", "tablist");
    rail.setAttribute("aria-label", "Steps of the process");
    Array.from(rail.children).forEach((li) => li.setAttribute("role", "presentation"));

    tabs.forEach((tab, i) => {
      const panel = panels[i];
      tab.setAttribute("role", "tab");
      tab.id = "tab-" + panel.id;
      tab.setAttribute("aria-controls", panel.id);
      panel.setAttribute("role", "tabpanel");
      tab.addEventListener("click", (e) => {
        e.preventDefault();
        select(i);
      });
      tab.addEventListener("keydown", (e) => {
        const keys = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: n - 1 };
        if (!(e.key in keys)) return;
        e.preventDefault();
        select((keys[e.key] + n) % n, { focusTab: true });
      });
    });

    function select(i, { focusTab = false, scroll = false, updateHash = true } = {}) {
      current = Math.max(0, Math.min(n - 1, i));
      tabs.forEach((tab, k) => {
        const on = k === current;
        tab.setAttribute("aria-selected", on ? "true" : "false");
        tab.tabIndex = on ? 0 : -1;
        tab.classList.toggle("is-done", k < current);
      });
      panels.forEach((panel, k) => {
        panel.hidden = k !== current;
      });
      root.style.setProperty("--progress", n > 1 ? current / (n - 1) : 0);
      prev.disabled = current === 0;
      next.disabled = current === n - 1;
      const chapter = panels[current].dataset.chapter || "";
      status.textContent = `${chapter ? chapter + ", step" : "Step"} ${current + 1} of ${n}: ${$(".step__title", panels[current]).textContent}`;
      chapters.forEach((c) => c.classList.toggle("is-current", c.textContent === chapter));
      if (railwrap && railwrap.scrollWidth > railwrap.clientWidth) {
        const tab = tabs[current];
        railwrap.scrollTo({ left: tab.offsetLeft - railwrap.clientWidth / 2 + tab.offsetWidth / 2, behavior: reduceMotion ? "auto" : "smooth" });
      }
      if (scroll) root.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      if (focusTab) tabs[current].focus({ preventScroll: scroll });
      if (updateHash && window.history.replaceState) {
        window.history.replaceState(null, "", "#" + panels[current].id);
      }
    }

    prev.addEventListener("click", () => select(current - 1));
    next.addEventListener("click", () => select(current + 1));

    // A "Next" button at the end of each step, for readers at the bottom of a long step.
    panels.forEach((panel, i) => {
      if (i === n - 1) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "step__continue";
      btn.textContent = "Next: " + $(".step__title", panels[i + 1]).textContent;
      btn.addEventListener("click", () => select(i + 1, { scroll: true, focusTab: true }));
      $(".step__text", panel).appendChild(btn);
    });

    const fromHash = () => panels.findIndex((p) => "#" + p.id === window.location.hash);
    const start = fromHash();
    select(start >= 0 ? start : 0, { updateHash: false });
    if (start >= 0) root.scrollIntoView({ block: "start" });
    window.addEventListener("hashchange", () => {
      const i = fromHash();
      if (i >= 0) select(i, { scroll: true, updateHash: false });
    });
  }

  /* Views: a row of buttons that switches the figure shown inside a step. */
  function initViews() {
    $$("[data-views]").forEach((box) => {
      const buttons = $$("[data-view-btn]", box);
      const views = $$("[data-view]", box);
      const show = (i) => {
        buttons.forEach((b, k) => b.setAttribute("aria-pressed", String(k === i)));
        views.forEach((v, k) => {
          v.hidden = k !== i;
        });
      };
      buttons.forEach((b, i) => b.addEventListener("click", () => show(i)));
      show(0);
    });
  }

  /* Step 1: which brain regions are affected at each stage. */
  function initStages() {
    const box = $("[data-stages]");
    if (!box) return;
    const rows = $$("[data-from]", box);
    const summary = $("[data-stage-summary]", box);
    const SUMMARY = [
      "Normal: no region is affected yet.",
      "Mild: hippocampus, temporal and parietal lobes.",
      "Moderate: frontal lobe too.",
      "Severe: occipital lobe too.",
    ];
    const LABEL = { none: "Not yet affected", now: "First affected at this stage", earlier: "Affected earlier" };
    const render = (stage) => {
      rows.forEach((row) => {
        const from = Number(row.dataset.from);
        const state = stage < from ? "none" : stage === from ? "now" : "earlier";
        row.dataset.state = state;
        $("[data-state-text]", row).textContent = LABEL[state];
      });
      summary.textContent = SUMMARY[stage];
    };
    box.addEventListener("change", (e) => {
      if (e.target.name === "stage") render(Number(e.target.value));
    });
    const checked = $("input[name=stage]:checked", box);
    render(checked ? Number(checked.value) : 1);
  }

  /* Step 6: the 8 × 8 S-parameter grid. Rows receive, columns send. */
  function initSMatrix() {
    const box = $("[data-smatrix]");
    if (!box) return;
    const grid = $("[data-smatrix-grid]", box);
    const out = $("[data-smatrix-readout]", box);
    const N = 8;
    const s = (a, b) => `S<sub>${a}${b}</sub>`;
    const describe = (i, j) => {
      if (i === j) return `${s(i, i)}: the reflection at antenna ${i}, the part of its own wave that comes back to it.`;
      if (i < j) return `${s(i, j)}: sent by antenna ${j}, received by antenna ${i}. It equals ${s(j, i)}, so the pair is counted once.`;
      return `${s(i, j)}: sent by antenna ${j}, received by antenna ${i}. Same value as ${s(j, i)}, so it adds nothing new.`;
    };
    const plain = (html) => html.replace(/<\/?sub>/g, "");

    const add = (tag, cls, html) => {
      const el = document.createElement(tag);
      el.className = cls;
      el.innerHTML = html;
      grid.appendChild(el);
      return el;
    };
    const rowHeads = [];
    const colHeads = [];
    const cells = [];
    add("span", "smatrix__corner", "");
    for (let j = 1; j <= N; j++) colHeads[j] = add("span", "smatrix__head", String(j));
    for (let i = 1; i <= N; i++) {
      rowHeads[i] = add("span", "smatrix__head", String(i));
      for (let j = 1; j <= N; j++) {
        const kind = i === j ? "self" : i < j ? "pair" : "mirror";
        const cell = add("button", `smatrix__cell smatrix__cell--${kind}`, `<span>${s(i, j)}</span>`);
        cell.type = "button";
        cell.tabIndex = i === 1 && j === 1 ? 0 : -1;
        cell.dataset.i = i;
        cell.dataset.j = j;
        cell.setAttribute("aria-label", plain(describe(i, j)));
        cells.push(cell);
      }
    }
    const at = (i, j) => cells[(i - 1) * N + (j - 1)];
    const highlight = (i, j, move) => {
      cells.forEach((c) => c.classList.remove("is-hot", "is-twin"));
      rowHeads.concat(colHeads).forEach((h) => h && h.classList.remove("is-hot"));
      const cell = at(i, j);
      cell.classList.add("is-hot");
      if (i !== j) at(j, i).classList.add("is-twin");
      rowHeads[i].classList.add("is-hot");
      colHeads[j].classList.add("is-hot");
      out.innerHTML = describe(i, j);
      if (move) {
        cells.forEach((c) => {
          c.tabIndex = -1;
        });
        cell.tabIndex = 0;
        cell.focus();
      }
    };
    const fromEvent = (e) => e.target.closest(".smatrix__cell");
    grid.addEventListener("mouseover", (e) => {
      const c = fromEvent(e);
      if (c) highlight(+c.dataset.i, +c.dataset.j, false);
    });
    grid.addEventListener("focusin", (e) => {
      const c = fromEvent(e);
      if (c) highlight(+c.dataset.i, +c.dataset.j, false);
    });
    grid.addEventListener("keydown", (e) => {
      const c = fromEvent(e);
      if (!c) return;
      let i = +c.dataset.i;
      let j = +c.dataset.j;
      const step = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key];
      if (e.key === "Home") j = 1;
      else if (e.key === "End") j = N;
      else if (step) {
        i = Math.min(N, Math.max(1, i + step[0]));
        j = Math.min(N, Math.max(1, j + step[1]));
      } else return;
      e.preventDefault();
      highlight(i, j, true);
    });
  }

  /* Step 7: walk through the four steps of the DBIM loop. */
  function initDbim() {
    const box = $("[data-dbim]");
    if (!box) return;
    const steps = $$("[data-dbim-step]", box);
    const btn = $("[data-dbim-next]", box);
    const names = steps.map((st) => $(".dbim__name", st).textContent);
    let k = 0;
    const show = (i) => {
      k = i;
      steps.forEach((st, n) => {
        st.classList.toggle("is-active", n === k);
        if (n === k) st.setAttribute("aria-current", "step");
        else st.removeAttribute("aria-current");
      });
      const nextIndex = (k + 1) % steps.length;
      btn.textContent = nextIndex === 0 ? `Repeat the loop: back to ${names[0]}` : `Next in the loop: ${names[nextIndex]}`;
    };
    btn.addEventListener("click", () => show((k + 1) % steps.length));
    show(0);
  }

  /* Step 8: loss by tissue layer, with the dB value turned into a share of amplitude. */
  function initLayers() {
    const box = $("[data-layers]");
    if (!box) return;
    const rows = $$("[data-readout]", box);
    const out = $("[data-layers-readout]", box);
    rows.forEach((row) => {
      const show = () => {
        rows.forEach((r) => r.classList.toggle("is-active", r === row));
        out.textContent = row.dataset.readout;
      };
      row.addEventListener("mouseenter", show);
      row.addEventListener("focus", show);
      row.addEventListener("click", show);
    });
  }

  /* Figures open full size in a dialog; without script the link opens the image. */
  function initLightbox() {
    const dialog = $("[data-lightbox]");
    if (!dialog || typeof dialog.showModal !== "function") return;
    const img = $("img", dialog);
    const caption = $("[data-lightbox-caption]", dialog);
    document.addEventListener("click", (e) => {
      const link = e.target.closest("[data-zoom]");
      if (!link) return;
      e.preventDefault();
      const thumb = $("img", link);
      const figcaption = link.closest("figure") && $("figcaption", link.closest("figure"));
      img.src = link.getAttribute("href");
      img.alt = thumb ? thumb.alt : "";
      caption.textContent = figcaption ? figcaption.textContent.trim() : "";
      dialog.showModal();
    });
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", () => img.removeAttribute("src"));
  }

  /* Step 11: |S11| of one sensor, healthy against the chosen stage (schematic shape, not measured values). */
  function initSweep() {
    const box = $("[data-sweep]");
    if (!box) return;
    const svg = $("[data-sweep-svg]", box);
    const out = $("[data-sweep-readout]", box);
    const NS = "http://www.w3.org/2000/svg";
    const STAGES = {
      healthy: { name: "Healthy", f0: 3.5, depth: 24, bw: 0.09 },
      mild: { name: "Mild", f0: 3.506, depth: 21.5, bw: 0.097 },
      moderate: { name: "Moderate", f0: 3.518, depth: 18.5, bw: 0.106 },
      severe: { name: "Severe", f0: 3.53, depth: 15.5, bw: 0.118 },
    };
    const fMin = 3.3, fMax = 3.7, dbMin = -30;
    const W = 640, H = 300, L = 60, R = 14, T = 14, B = 44;
    const x = (f) => L + ((f - fMin) / (fMax - fMin)) * (W - L - R);
    const y = (db) => T + (db / dbMin) * (H - T - B);
    const s11 = (p, f) => 10 * Math.log10(1 - (1 - Math.pow(10, -p.depth / 10)) / (1 + Math.pow((f - p.f0) / (p.bw / 2), 2)));
    const path = (p) => {
      let d = "";
      for (let i = 0; i <= 240; i++) {
        const f = fMin + ((fMax - fMin) * i) / 240;
        d += `${i ? "L" : "M"}${x(f).toFixed(1)} ${y(s11(p, f)).toFixed(1)}`;
      }
      return d;
    };
    const el = (tag, attrs, parent = svg) => {
      const e = document.createElementNS(NS, tag);
      for (const k in attrs) e.setAttribute(k, attrs[k]);
      parent.appendChild(e);
      return e;
    };
    const grid = el("g", { class: "sweep__grid" });
    const axis = el("g", { class: "sweep__axis" });
    for (const db of [0, -10, -20, -30]) {
      el("line", { x1: L, x2: W - R, y1: y(db), y2: y(db) }, grid);
      if (db > -30) el("text", { x: L - 8, y: y(db) + 4, "text-anchor": "end" }, axis).textContent = db === 0 ? "0 dB" : `−${-db}`;
    }
    for (const f of [3.3, 3.4, 3.5, 3.6, 3.7]) {
      el("text", { x: x(f), y: H - B + 18, "text-anchor": "middle" }, axis).textContent = f.toFixed(1);
    }
    el("text", { class: "sweep__title", x: (L + W - R) / 2, y: H - 6, "text-anchor": "middle" }).textContent = "Frequency, GHz";
    const ref = el("path", { class: "sweep__ref", d: path(STAGES.healthy) });
    const cur = el("path", { class: "sweep__cur" });
    const refMark = el("circle", { class: "sweep__mark sweep__mark--ref", r: 4.5, cx: x(3.5), cy: y(-24) });
    const curMark = el("circle", { class: "sweep__mark sweep__mark--cur", r: 5 });
    const refLabel = el("text", { class: "sweep__label", "text-anchor": "end" });
    const curLabel = el("text", { class: "sweep__label" });
    refLabel.textContent = "Healthy";
    const cursor = el("line", { class: "sweep__cursor", y1: T, y2: H - B });
    const dot = el("circle", { class: "sweep__dot", r: 3.5 });
    ref.setAttribute("d", path(STAGES.healthy));
    refLabel.setAttribute("x", x(3.5) - 10);
    refLabel.setAttribute("y", y(-24) + 4);

    let shown = { ...STAGES.moderate };
    let target = STAGES.moderate;
    let from = shown;
    let tweenStart = 0;
    function draw(p, stageName) {
      cur.setAttribute("d", path(p));
      curMark.setAttribute("cx", x(p.f0));
      curMark.setAttribute("cy", y(-p.depth));
      curLabel.setAttribute("x", x(p.f0) + 10);
      curLabel.setAttribute("y", y(-p.depth) + 4);
      curLabel.textContent = stageName;
      const same = stageName === "Healthy";
      cur.style.display = curMark.style.display = curLabel.style.display = same ? "none" : "";
    }
    function readout(p) {
      out.textContent = p.name === "Healthy"
        ? "Healthy: the reference curve. Pick a stage to see which way the dip moves."
        : `${p.name}: the dip moves up in frequency because the tissue’s permittivity falls, and it gets shallower and wider because the tissue conducts more. Schematic: the real shift depends on the sensor and the head.`;
    }
    draw(shown, target.name);
    readout(target);
    box.addEventListener("change", (e) => {
      if (e.target.name !== "sweep-stage") return;
      from = { ...shown };
      target = STAGES[e.target.value];
      tweenStart = performance.now();
      readout(target);
      if (reduceMotion) { shown = { ...target }; draw(shown, target.name); }
    });
    // the sweep cursor runs across the band, like the VNA does
    let visible = false;
    new IntersectionObserver((entries) => { visible = entries[0].isIntersecting; }).observe(svg);
    function tick(t) {
      requestAnimationFrame(tick);
      if (!visible) return;
      if (tweenStart) {
        const k = Math.min(1, (t - tweenStart) / 450);
        const e = 1 - Math.pow(1 - k, 3);
        shown = { f0: from.f0 + (target.f0 - from.f0) * e, depth: from.depth + (target.depth - from.depth) * e, bw: from.bw + (target.bw - from.bw) * e };
        draw(shown, target.name);
        if (k === 1) tweenStart = 0;
      }
      const f = fMin + (((t / 2600) % 1) * (fMax - fMin));
      cursor.setAttribute("x1", x(f));
      cursor.setAttribute("x2", x(f));
      const p = target.name === "Healthy" ? STAGES.healthy : shown;
      dot.setAttribute("cx", x(f));
      dot.setAttribute("cy", y(s11(p, f)));
    }
    if (reduceMotion) {
      cursor.style.display = "none";
      dot.style.display = "none";
    } else {
      requestAnimationFrame(tick);
    }
  }

  initSignals();
  initViews();
  initSweep();
  initStages();
  initSMatrix();
  initDbim();
  initLayers();
  initLightbox();
  initProcess();
})();
