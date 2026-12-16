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

  /* Headset: a numbered part lights up in the list and on the picture together. */
  function initParts() {
    const box = $(".headset");
    if (!box) return;
    const items = $$("[data-part]", box);
    const show = (n) => items.forEach((el) => el.classList.toggle("is-on", el.dataset.part === n));
    items.forEach((el) => {
      el.addEventListener("pointerenter", () => show(el.dataset.part));
      el.addEventListener("pointerleave", () => show(null));
    });
  }

  initSignals();
  initViews();
  initLightbox();
  initProcess();
  initParts();
})();
