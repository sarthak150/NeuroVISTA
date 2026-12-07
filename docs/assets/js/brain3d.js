/* Neuro-VISTA brain atlas workspace.
   WebGL 2 or WebGL 1, no libraries and no network requests: the geometry comes
   from brain-atlas-geometry.js and the data from neuro-vista-data.js, so the
   page also works when opened straight from disk.

   The workspace has three tabs, Anatomy, EEG analysis and RF analysis, each with
   a searchable list and a detail view. The stage can be cut by a sagittal,
   coronal or axial plane; the cut faces are capped with the tissue inside
   (stencil capping), coloured by region, by the EEG map or by a tissue property
   at 3.5 GHz. Orientation letters, a view gizmo, a scale bar and a readout under
   the pointer sit on the stage, and every view can be written into the address. */
(function () {
  "use strict";

  const root = document.querySelector("[data-atlas]");
  if (!root) return;
  const GEO = window.NV_ATLAS_GEOMETRY;
  const DATA = window.NV_DATA;

  const $ = (sel) => root.querySelector(sel);
  const $$ = (sel) => Array.from(root.querySelectorAll(sel));
  const canvas = $("[data-canvas]");
  const viewer = $("[data-viewer]");
  const markersEl = $("[data-markers]");
  const labelsEl = $("[data-labels]");
  const statusEl = $("[data-status]");
  const countEl = $("[data-count]");
  const chip = $("[data-chip]");
  const captionEl = $("[data-caption]");
  const gizmoEl = $("[data-gizmo]");
  const scaleBar = $("[data-scale-bar]");
  const scaleLabel = $("[data-scale-label]");
  const orientEls = {};
  $$("[data-o]").forEach((el) => { orientEls[el.dataset.o] = el; });
  const legend = {
    title: $("[data-legend-title]"), bar: $("[data-legend-bar]"), min: $("[data-legend-min]"),
    max: $("[data-legend-max]"), key: $("[data-legend-key]"), ticks: $("[data-legend-ticks]"),
  };
  const flat = $("[data-flat]");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const say = (msg) => { if (statusEl) statusEl.textContent = msg; };

  if (!DATA) {
    say("The data file did not load, so only the picture is shown.");
    return;
  }

  /* ------------------------------------------------------------- constants */
  const MODES = { atlas: "Anatomy", eeg: "EEG analysis", em: "RF analysis", live: "Live test" };
  const BANDS = {
    delta: { name: "Delta", hz: "1–4 Hz", min: 0.1, max: 0.35 },
    theta: { name: "Theta", hz: "4–8 Hz", min: 0.1, max: 0.3 },
    alpha: { name: "Alpha", hz: "8–13 Hz", min: 0.2, max: 0.6 },
    beta: { name: "Beta", hz: "13–30 Hz", min: 0.1, max: 0.3 },
  };
  // one range per property, wide enough for every tissue at every stage
  const PROPS = {
    eps_r: { name: "Relative permittivity εr", short: "εr", html: "ε<sub>r</sub>", min: 10, max: 65, digits: 1, unit: "" },
    sigma: { name: "Conductivity σ", short: "σ", html: "σ", min: 0, max: 7, digits: 2, unit: " S/m" },
    tan_delta: { name: "Loss tangent tan δ", short: "tan δ", html: "tan&nbsp;δ", min: 0.2, max: 1.1, digits: 3, unit: "" },
  };
  const STAGES = ["normal", "mild", "moderate", "severe"];
  const STAGE_NAMES = { normal: "Normal", mild: "Mild", moderate: "Moderate", severe: "Severe" };
  const GROUPS = { healthy: "Healthy controls", ad: "Alzheimer’s disease", custom: "Your recording" };
  const RAMPS = {
    eeg: ["#6a2b60", "#913f7c", "#b6599a", "#dd8dc2", "#f7d3ea"],
    em: ["#434e1c", "#64722a", "#8a9a38", "#b9c862", "#eef3bf"],
    div: ["#2f6b8f", "#8fb5cc", "#e4e1e6", "#e6a978", "#b4572a"],
  };
  // what the live test can paint on the brain
  const LIVE_MAPS = {
    delta: { name: "Delta", long: "EEG delta, 1–4 Hz", eeg: "delta" },
    theta: { name: "Theta", long: "EEG theta, 4–8 Hz", eeg: "theta" },
    alpha: { name: "Alpha", long: "EEG alpha, 8–13 Hz", eeg: "alpha" },
    beta: { name: "Beta", long: "EEG beta, 13–30 Hz", eeg: "beta" },
    tar: { name: "Theta/alpha", long: "EEG theta/alpha ratio", eeg: "tar", min: 0.1, max: 1.5 },
    rf_r: { name: "Resonance shift", long: "RF resonance shift at each antenna", rf: "r", min: -10, max: 10, unit: "MHz" },
    rf_t: { name: "Transmission change", long: "RF transmission change along each path", rf: "t", min: -2, max: 2, unit: "dB" },
    rf_m: { name: "RF model", long: "RF model output", model: true },
  };
  const NONE_RGB = [0.30, 0.29, 0.32];
  const VIEWS = {
    left: { yaw: -Math.PI / 2, pitch: 0.12, from: "the left" },
    right: { yaw: Math.PI / 2, pitch: 0.12, from: "the right" },
    anterior: { yaw: 0, pitch: 0.12, from: "the front" },
    posterior: { yaw: Math.PI, pitch: 0.12, from: "the back" },
    superior: { yaw: Math.PI, pitch: Math.PI / 2 - 0.001, from: "above" },
    inferior: { yaw: 0, pitch: -(Math.PI / 2 - 0.001), from: "below" },
    oblique: { yaw: -1.08, pitch: 0.3, from: "the front left" },
  };
  const HOME_DIST = 4.4;
  const PLANES = {
    sagittal: { name: "Sagittal", axis: "x", label: "x", min: -75, max: 75, def: -25, view: "right", rview: "left", sides: ["left", "right"] },
    coronal: { name: "Coronal", axis: "y", label: "y", min: -110, max: 80, def: -22, view: "anterior", rview: "posterior", sides: ["back", "front"] },
    axial: { name: "Axial", axis: "z", label: "z", min: -50, max: 85, def: 22, view: "superior", rview: "inferior", sides: ["bottom", "top"] },
  };
  const EEG_AREAS = [
    ["Frontal", ["Fp1", "Fpz", "Fp2", "F7", "F3", "Fz", "F4", "F8"]],
    ["Central", ["FCz", "C3", "Cz", "C4"]],
    ["Temporal", ["T7", "T8"]],
    ["Parietal", ["CPz", "P7", "P3", "Pz", "P4", "P8"]],
    ["Occipital", ["POz", "O1", "Oz", "O2"]],
  ];
  const LOBES4 = ["frontal", "parietal", "temporal", "occipital"];
  const TISSUES = {
    skin: { name: "Skin", long: "Skin", kind: "head" },
    skull: { name: "Skull", long: "Skull", kind: "head" },
    csf: { name: "CSF", long: "Cerebrospinal fluid (CSF)", kind: "whole" },
    gm_frontal: { name: "Frontal lobe", long: "Grey matter, frontal lobe", kind: "lobe", lobe: "frontal" },
    gm_parietal: { name: "Parietal lobe", long: "Grey matter, parietal lobe", kind: "lobe", lobe: "parietal" },
    gm_temporal: { name: "Temporal lobe", long: "Grey matter, temporal lobe", kind: "lobe", lobe: "temporal" },
    gm_occipital: { name: "Occipital lobe", long: "Grey matter, occipital lobe", kind: "lobe", lobe: "occipital" },
    hippocampus: { name: "Hippocampus", long: "Hippocampus", kind: "lobe", lobe: "hippocampus" },
    white_matter: { name: "White matter", long: "White matter", kind: "whole" },
  };
  const RF_GROUPS = [
    ["Head layers", ["skin", "skull", "csf"]],
    ["Grey matter", ["gm_frontal", "gm_parietal", "gm_temporal", "gm_occipital", "hippocampus"]],
    ["White matter", ["white_matter"]],
  ];
  const TISSUE_CUTS = {
    skin: ["coronal", -22], skull: ["coronal", -22], csf: ["coronal", -22],
    gm_frontal: ["coronal", 30], gm_parietal: ["coronal", -55], gm_temporal: ["coronal", -22],
    gm_occipital: ["coronal", -85], hippocampus: ["coronal", -24], white_matter: ["axial", 22],
  };
  // shell offsets outside the brain, in mm (the EEG sensors sit 14 mm out)
  const HEAD_MM = { skin: 14, skull: 8.5, csf: 3 };
  const RIBBON_MM = 2.5;
  const EYE_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><g class="eye-on"><path d="M1 8s2.6-5 7-5 7 5 7 5-2.6 5-7 5-7-5-7-5z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8" r="2.1" fill="currentColor"/></g><g class="eye-off"><path d="M1 8s2.6-5 7-5 7 5 7 5-2.6 5-7 5-7-5-7-5z" fill="none" stroke="currentColor" stroke-width="1.3" opacity=".45"/><path d="M2.5 13.5l11-11" stroke="currentColor" stroke-width="1.5"/></g></svg>';

  /* ----------------------------------------------------------------- state */
  const state = {
    mode: "atlas", group: "ad", band: "alpha", stage: "moderate", prop: "sigma", liveMap: "theta", patient: "",
    plane: "off", pos: { sagittal: PLANES.sagittal.def, coronal: PLANES.coronal.def, axial: PLANES.axial.def }, rev: false,
    hemi: "both", opacity: 1, names: true, electrodes: true, antennas: true, head: true, turn: !reduceMotion,
    yaw: VIEWS.oblique.yaw, pitch: VIEWS.oblique.pitch, dist: HOME_DIST, tYaw: null, tPitch: null, tDist: null,
    fold: reduceMotion ? 1 : 0, foldStart: null,
    selected: null, hidden: new Set(), custom: null, sort: "area",
    search: { atlas: "", eeg: "", em: "" }, collapsed: new Set(),
    lastInteract: 0, hovering: false, touched: false, rfOpened: false,
  };

  const regionKeys = DATA.atlas.keys;
  const regionIndex = Object.fromEntries(regionKeys.map((k, i) => [k, i]));
  const electrodes = DATA.atlas.electrodes;
  const antennas = DATA.atlas.antennas;
  const montage = DATA.eeg.montage24;
  const eegChannels = DATA.eeg.channels;
  const fmt = (v, d) => (v === null || v === undefined || Number.isNaN(v) ? "–" : Number(v).toFixed(d));
  const minus = (s) => String(s).replace(/^-/, "−");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  /* -------------------------------------------------------------- helpers */
  function b64(str, Type) {
    const bin = atob(str);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Type(bytes.buffer);
  }
  function hexRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rampRgb(stops, t) {
    const rgb = stops.map(hexRgb);
    const x = Math.max(0, Math.min(1, t)) * (rgb.length - 1);
    const k = Math.min(rgb.length - 2, Math.floor(x)), f = x - k;
    return [0, 1, 2].map((j) => Math.round(rgb[k][j] * (1 - f) + rgb[k + 1][j] * f));
  }
  const css = (rgb) => `rgb(${rgb.join(",")})`;
  // MNI millimetres (x right, y front, z up) to scene units (x to the viewer's
  // right when facing the subject, y up, z towards the viewer at yaw 0)
  const toScene = (x, y, z) => [-x / 100, z / 100, y / 100];
  const toMNI = (p) => [-p[0] * 100, p[2] * 100, p[1] * 100];
  const TARGET = toScene(0, -17, 14);
  const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  function icosphere(level) {
    const t = (1 + Math.sqrt(5)) / 2;
    const nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
    const verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
      [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(nrm);
    let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let l = 0; l < level; l++) {
      const cache = new Map();
      const next = [];
      const mid = (a, b) => {
        const key = a < b ? a * 65536 + b : b * 65536 + a;
        let m = cache.get(key);
        if (m === undefined) {
          const va = verts[a], vb = verts[b];
          m = verts.length;
          verts.push(nrm([va[0] + vb[0], va[1] + vb[1], va[2] + vb[2]]));
          cache.set(key, m);
        }
        return m;
      };
      for (const [a, b, c] of faces) {
        const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
        next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
      }
      faces = next;
    }
    const dirs = new Float32Array(verts.length * 3);
    verts.forEach((v, i) => dirs.set(v, i * 3));
    const idx = new Uint16Array(faces.length * 3);
    faces.forEach((f, i) => idx.set(f, i * 3));
    return { count: verts.length, dirs, idx };
  }

  function normals(pos, idx) {
    const n = new Float32Array(pos.length);
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const k of [a, b, c]) { n[k] += nx; n[k + 1] += ny; n[k + 2] += nz; }
    }
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
    }
    return n;
  }

  /* ------------------------------------------------------------------ data */
  function channelValue(ch, group, band) {
    if (group === "custom") {
      const c = state.custom && state.custom[ch];
      return c && typeof c[band] === "number" ? c[band] : null;
    }
    const c = eegChannels[ch];
    if (!c || band === "beta") return null;
    return c[group][band];
  }
  const bandT = (v, band) => (v === null ? null : (v - BANDS[band].min) / (BANDS[band].max - BANDS[band].min));
  function eegColor(v) {
    const t = bandT(v, state.band);
    return t === null ? null : rampRgb(RAMPS.eeg, t);
  }
  function pctChange(a, b) {
    if (a === null || b === null || !b) return null;
    return ((a - b) / b) * 100;
  }
  const pctText = (p) => (p === null ? "" : `${p >= 0 ? "+" : "−"}${Math.abs(p).toFixed(0)}%`);

  function stageLobeOf(key, y) {
    if (key === "cingulate") return y > -10 ? "frontal" : "parietal";
    const reg = DATA.atlas.regions[key];
    if (!reg) return null;
    return LOBES4.includes(reg.lobe) ? reg.lobe : null;
  }
  function affectedFrom(lobe) {
    const s = STAGES.find((st) => (DATA.em.affected_regions[st] || []).includes(lobe));
    return s || null;
  }
  function tissueAt(lobe, stage) {
    // grey matter of a lobe takes the stage values only once the lobe is affected
    const affected = DATA.em.affected_regions[stage] || [];
    const on = affected.includes(lobe);
    const tissue = lobe === "hippocampus" ? "hippocampus" : "grey_matter";
    return { on, values: DATA.em.stages[tissue][on ? stage : "normal"] };
  }
  function tissueValues(key, stage) {
    const t = TISSUES[key];
    if (t.kind === "head") return { on: null, values: DATA.em.healthy_3p5ghz[key], normal: DATA.em.healthy_3p5ghz[key] };
    if (t.kind === "whole") {
      const v = DATA.em.stages[key][stage];
      return { on: stage !== "normal", values: v, normal: DATA.em.stages[key].normal };
    }
    const r = tissueAt(t.lobe, stage);
    return { on: r.on, values: r.values, normal: DATA.em.stages[t.lobe === "hippocampus" ? "hippocampus" : "grey_matter"].normal };
  }
  const propT = (v, prop) => (v - PROPS[prop].min) / (PROPS[prop].max - PROPS[prop].min);
  const tissueRgb = (key) => rampRgb(RAMPS.em, propT(tissueValues(key, state.stage).values[state.prop], state.prop));
  const propText = (v, prop) => `${fmt(v, PROPS[prop].digits)}${PROPS[prop].unit}`;
  function regionName(key) { const r = DATA.atlas.regions[key]; return r ? r.name : key; }
  function lobeName(key) {
    const r = DATA.atlas.regions[key];
    return r ? DATA.atlas.lobes[r.lobe].name : "";
  }
  function regionTissue(key, y) {
    if (key === "hippocampus") return "hippocampus";
    const lobe = stageLobeOf(key, y);
    return lobe ? "gm_" + lobe : null;
  }
  function electrodesOver(key, side) {
    return montage.filter((n) => electrodes[n].region === key && (!side || side === "mid" || /z$/.test(n) || electrodes[n].side === (side === "right" ? "R" : "L")));
  }
  function antennasOver(key) {
    return Object.keys(antennas).filter((k) => antennas[k].region === key);
  }
  function eegAt(mni, group, band) {
    // the same blend the map uses: Gaussian weights from every electrode with a value
    let s = 0, ws = 0, dmin = Infinity;
    montage.forEach((n) => {
      const p = electrodes[n].cortex;
      const d = Math.hypot(mni[0] - p[0], mni[1] - p[1], mni[2] - p[2]);
      dmin = Math.min(dmin, d);
      const v = channelValue(n, group, band);
      if (v === null) return;
      const w = Math.exp(-(d * d) / 576);
      s += w * v; ws += w;
    });
    if (ws < 1e-9 || dmin > 48) return null;
    return s / ws;
  }
  function nearestElectrodes(mni, k) {
    return montage.map((n) => {
      const p = electrodes[n].cortex;
      return { n, d: Math.hypot(mni[0] - p[0], mni[1] - p[1], mni[2] - p[2]) };
    }).sort((a, b) => a.d - b.d).slice(0, k);
  }

  /* --------------------------------------------------------------- meshes */
  // Each mesh keeps MNI positions (for data weights) and scene positions.
  function radialMesh(sphere, part, center, foldMM, regionsArr, fixedRegion) {
    const n = sphere.count;
    const r0 = b64(part.r0, Uint16Array);
    const dep = b64(part.depth, Uint8Array);
    const mni0 = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = r0[i] / 400;
      mni0[i * 3] = center[0] + sphere.dirs[i * 3] * r;
      mni0[i * 3 + 1] = center[1] + sphere.dirs[i * 3 + 1] * r;
      mni0[i * 3 + 2] = center[2] + sphere.dirs[i * 3 + 2] * r;
    }
    const nm0 = normals(mni0, sphere.idx);
    const mni1 = new Float32Array(n * 3);
    const depth = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const d = dep[i] / 255;
      depth[i] = d;
      for (let k = 0; k < 3; k++) mni1[i * 3 + k] = mni0[i * 3 + k] - nm0[i * 3 + k] * d * foldMM;
    }
    return finish(mni0, mni1, sphere.idx, depth, regionsArr || new Uint8Array(n).fill(fixedRegion));
  }
  function tubeMesh(part, region) {
    const mni = new Float32Array(part.pos);
    const idx = new Uint16Array(part.idx);
    const n = mni.length / 3;
    return finish(mni, mni, idx, new Float32Array(n).fill(0.1), new Uint8Array(n).fill(region));
  }
  function finish(mni0, mni1, idx, depth, regions) {
    const n = mni0.length / 3;
    const p0 = new Float32Array(n * 3), p1 = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      p0.set(toScene(mni0[i * 3], mni0[i * 3 + 1], mni0[i * 3 + 2]), i * 3);
      p1.set(toScene(mni1[i * 3], mni1[i * 3 + 1], mni1[i * 3 + 2]), i * 3);
    }
    const color = new Float32Array(n * 3);
    const cache = {};
    for (let i = 0; i < n; i++) {
      const r = regions[i];
      if (!cache[r]) {
        const reg = DATA.atlas.regions[regionKeys[r]];
        cache[r] = hexRgb(reg ? reg.color : "#777777").map((c) => c / 255);
      }
      color.set(cache[r], i * 3);
    }
    const meta = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { meta[i * 3] = depth[i]; meta[i * 3 + 1] = regions[i]; meta[i * 3 + 2] = 1; }
    return {
      n, idx, mni: mni1, p0, p1, n0: normals(p0, idx), n1: normals(p1, idx), meta, color,
      region: Float32Array.from(regions), data: new Float32Array(n * 2), from: null, to: null,
    };
  }

  let meshes = null, M = {};
  function buildMeshes() {
    const meta = GEO.meta;
    const s6 = icosphere(meta.level);
    const s5 = icosphere(meta.cbLevel);
    const L = radialMesh(s6, GEO.left, meta.left.center, meta.foldMM, b64(GEO.left.label, Uint8Array));
    const R = radialMesh(s6, GEO.right, meta.right.center, meta.foldMM, b64(GEO.right.label, Uint8Array));
    const CB = radialMesh(s5, GEO.cerebellum, meta.cerebellum.center, 4.0, null, regionIndex.cerebellum);
    const BS = tubeMesh(GEO.brainstem, regionIndex.brainstem);
    const HL = tubeMesh(GEO.hippocampusL, regionIndex.hippocampus);
    const HR = tubeMesh(GEO.hippocampusR, regionIndex.hippocampus);
    L.side = "left"; R.side = "right"; CB.side = "mid"; BS.side = "mid"; HL.side = "left"; HR.side = "right";
    L.id = 1; R.id = 2; CB.id = 3; BS.id = 4; HL.id = 5; HR.id = 6;
    L.cortex = R.cortex = true; HL.inside = HR.inside = true;
    meshes = [HL, HR, L, R, CB, BS];
    M = { L, R, CB, BS, HL, HR };
  }
  // the white-matter boundary: the cortex moved inward along its normals
  function innerSurface(mesh, mm) {
    const r = mm / 100;
    const p0 = new Float32Array(mesh.p0.length), p1 = new Float32Array(mesh.p1.length);
    for (let i = 0; i < p0.length; i++) {
      p0[i] = mesh.p0[i] - mesh.n0[i] * r;
      p1[i] = mesh.p1[i] - mesh.n1[i] * r;
    }
    return p0.length ? { p0, p1 } : null;
  }

  // Skin, skull and CSF as smooth shells around the brain, built once on demand.
  let head = null;
  function buildHead() {
    const sph = icosphere(4);
    const n = sph.count;
    const C = [0, -18, 0];
    // neighbours on the sphere
    const nb = Array.from({ length: n }, () => new Set());
    for (let i = 0; i < sph.idx.length; i += 3) {
      const a = sph.idx[i], b = sph.idx[i + 1], c = sph.idx[i + 2];
      nb[a].add(b); nb[a].add(c); nb[b].add(a); nb[b].add(c); nb[c].add(a); nb[c].add(b);
    }
    const nbs = nb.map((s) => Array.from(s));
    // bucket the sphere's directions so each brain vertex finds its nearest one
    const G = 12, cell = (v) => Math.min(G - 1, Math.floor((v + 1) / 2 * G));
    const buckets = new Map();
    for (let i = 0; i < n; i++) {
      const key = (cell(sph.dirs[i * 3]) * G + cell(sph.dirs[i * 3 + 1])) * G + cell(sph.dirs[i * 3 + 2]);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(i);
    }
    const nearestDir = (u) => {
      const cx = cell(u[0]), cy = cell(u[1]), cz = cell(u[2]);
      let best = -2, bi = 0;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const X = cx + dx, Y = cy + dy, Z = cz + dz;
        if (X < 0 || Y < 0 || Z < 0 || X >= G || Y >= G || Z >= G) continue;
        const list = buckets.get((X * G + Y) * G + Z);
        if (!list) continue;
        for (const i of list) {
          const d = u[0] * sph.dirs[i * 3] + u[1] * sph.dirs[i * 3 + 1] + u[2] * sph.dirs[i * 3 + 2];
          if (d > best) { best = d; bi = i; }
        }
      }
      return bi;
    };
    const raw = new Float32Array(n);
    [M.L, M.R, M.CB, M.BS].forEach((m) => {
      for (let i = 0; i < m.n; i++) {
        const v = [m.mni[i * 3] - C[0], m.mni[i * 3 + 1] - C[1], m.mni[i * 3 + 2] - C[2]];
        const r = Math.hypot(v[0], v[1], v[2]);
        const k = nearestDir([v[0] / r, v[1] / r, v[2] / r]);
        if (r > raw[k]) raw[k] = r;
      }
    });
    let r = Float32Array.from(raw);
    // fill directions no vertex reached, then dilate and smooth
    for (let pass = 0; pass < 40; pass++) {
      let empty = 0;
      const next = Float32Array.from(r);
      for (let i = 0; i < n; i++) {
        if (r[i] > 0) continue;
        let s = 0, c = 0;
        nbs[i].forEach((j) => { if (r[j] > 0) { s += r[j]; c++; } });
        if (c) next[i] = s / c; else empty++;
      }
      r = next;
      if (!empty) break;
    }
    for (let pass = 0; pass < 2; pass++) {
      const next = Float32Array.from(r);
      for (let i = 0; i < n; i++) nbs[i].forEach((j) => { if (r[j] > next[i]) next[i] = r[j]; });
      r = next;
    }
    for (let pass = 0; pass < 10; pass++) {
      const next = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let s = 0;
        nbs[i].forEach((j) => { s += r[j]; });
        next[i] = 0.5 * r[i] + 0.5 * (s / nbs[i].length);
      }
      r = next;
    }
    for (let i = 0; i < n; i++) r[i] = Math.max(r[i], raw[i] + 1);
    const shell = (mm, region) => {
      const mni = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const rr = r[i] + mm;
        for (let k = 0; k < 3; k++) mni[i * 3 + k] = C[k] + sph.dirs[i * 3 + k] * rr;
      }
      const m = finish(mni, mni, sph.idx, new Float32Array(n), new Uint8Array(n).fill(region));
      return m;
    };
    const skin = shell(HEAD_MM.skin, regionIndex.brainstem);
    skin.tissue = "skin"; skin.id = 7; skin.side = "mid"; skin.shell = true;
    const skull = shell(HEAD_MM.skull, regionIndex.brainstem);
    const csf = shell(HEAD_MM.csf, regionIndex.brainstem);
    head = { skin, skull, csf, C, r, sph };
    if (gl) {
      upload(skin);
      head.skullMesh = { buf: Object.assign({}, skin.buf, positionBuffers(skull)), ibo: skin.ibo, count: skin.count };
      head.csfMesh = { buf: Object.assign({}, skin.buf, positionBuffers(csf)), ibo: skin.ibo, count: skin.count };
      refreshData(false);
    }
  }
  // a point on the skin shell in the direction of an MNI point
  function skinPoint(mni) {
    if (!head) return null;
    const v = sub3(mni, head.C);
    const u = norm3(v);
    let best = -2, bi = 0;
    for (let i = 0; i < head.sph.count; i++) {
      const d = u[0] * head.sph.dirs[i * 3] + u[1] * head.sph.dirs[i * 3 + 1] + u[2] * head.sph.dirs[i * 3 + 2];
      if (d > best) { best = d; bi = i; }
    }
    const rr = head.r[bi] + HEAD_MM.skin;
    return [head.C[0] + u[0] * rr, head.C[1] + u[1] * rr, head.C[2] + u[2] * rr];
  }

  // A grid of region labels around the cortex, so a cut face can be coloured by
  // the region of the nearest cortex: 2 mm voxels, labels within 4 mm.
  let vox = null;
  function buildVoxels() {
    const size = 2, rad = 4;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    [M.L, M.R].forEach((m) => {
      for (let i = 0; i < m.n; i++) for (let k = 0; k < 3; k++) {
        const v = m.mni[i * 3 + k];
        if (v < lo[k]) lo[k] = v;
        if (v > hi[k]) hi[k] = v;
      }
    });
    const min = lo.map((v) => Math.floor(v - 6));
    const dim = hi.map((v, k) => Math.ceil((v + 6 - min[k]) / size));
    const total = dim[0] * dim[1] * dim[2];
    const lab = new Uint8Array(total);
    const best = new Float32Array(total).fill(rad * rad + 0.01);
    const rr = Math.ceil(rad / size);
    [M.L, M.R].forEach((m) => {
      for (let i = 0; i < m.n; i++) {
        const x = m.mni[i * 3], y = m.mni[i * 3 + 1], z = m.mni[i * 3 + 2];
        const gx = Math.floor((x - min[0]) / size), gy = Math.floor((y - min[1]) / size), gz = Math.floor((z - min[2]) / size);
        const label = m.region[i] + 1;
        for (let dz = -rr; dz <= rr; dz++) {
          const Z = gz + dz;
          if (Z < 0 || Z >= dim[2]) continue;
          const cz = min[2] + (Z + 0.5) * size - z;
          for (let dy = -rr; dy <= rr; dy++) {
            const Y = gy + dy;
            if (Y < 0 || Y >= dim[1]) continue;
            const cy = min[1] + (Y + 0.5) * size - y;
            for (let dx = -rr; dx <= rr; dx++) {
              const X = gx + dx;
              if (X < 0 || X >= dim[0]) continue;
              const cx = min[0] + (X + 0.5) * size - x;
              const d2 = cx * cx + cy * cy + cz * cz;
              const at = (Z * dim[1] + Y) * dim[0] + X;
              if (d2 < best[at]) { best[at] = d2; lab[at] = label; }
            }
          }
        }
      }
    });
    const cols = Math.ceil(Math.sqrt(dim[2]));
    const rows = Math.ceil(dim[2] / cols);
    const W = cols * dim[0], H = rows * dim[1];
    const px = new Uint8Array(W * H);
    for (let z = 0; z < dim[2]; z++) {
      const row = Math.floor(z / cols), col = z % cols;
      for (let y = 0; y < dim[1]; y++) {
        const src = (z * dim[1] + y) * dim[0];
        px.set(lab.subarray(src, src + dim[0]), (row * dim[1] + y) * W + col * dim[0]);
      }
    }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, W, H, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, px);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    texParams();
    vox = { min, dim, size, cols, W, H, tex };
  }

  /* -------------------------------------------------------------- WebGL */
  let gl = null, hasStencil = false;
  try {
    const opts = { antialias: true, alpha: false, stencil: true };
    gl = canvas.getContext("webgl2", opts);
    if (!gl) gl = canvas.getContext("webgl", opts) || canvas.getContext("experimental-webgl", opts);
  } catch (e) { gl = null; }
  if (gl) hasStencil = !!(gl.getContextAttributes() || {}).stencil;

  const ATTRS = ["aP0", "aP1", "aN0", "aN1", "aMeta", "aData", "aColor"];
  const VS = `
    attribute vec3 aP0; attribute vec3 aP1; attribute vec3 aN0; attribute vec3 aN1;
    attribute vec3 aMeta; attribute vec2 aData; attribute vec3 aColor;
    uniform mat4 uProj; uniform mat4 uView; uniform float uFold;
    varying vec3 vN; varying vec3 vW; varying float vDepth; varying float vRegion; varying vec2 vData; varying vec3 vColor; varying float vVis;
    void main() {
      vec3 p = mix(aP0, aP1, uFold);
      vN = normalize(mix(aN0, aN1, uFold));
      vW = p; vDepth = aMeta.x * uFold; vRegion = aMeta.y; vVis = aMeta.z; vData = aData; vColor = aColor;
      gl_Position = uProj * uView * vec4(p, 1.0);
    }`;
  const FS = `
    precision mediump float;
    uniform sampler2D uRamp;
    uniform float uMode; uniform float uHighlight; uniform float uAlpha; uniform vec3 uEye; uniform vec3 uRim; uniform vec4 uClip;
    uniform sampler2D uLut;
    varying vec3 vN; varying vec3 vW; varying float vDepth; varying float vRegion; varying vec2 vData; varying vec3 vColor; varying float vVis;
    void main() {
      if (dot(vW, uClip.xyz) > uClip.w || vVis < 0.5) discard;
      vec3 n = normalize(vN);
      if (!gl_FrontFacing) n = -n;
      vec3 v = normalize(uEye - vW);
      vec3 ramp = texture2D(uRamp, vec2(clamp(vData.x, 0.0, 1.0), 0.5)).rgb;
      vec3 dataCol = mix(vec3(0.30, 0.29, 0.32), ramp, clamp(vData.y, 0.0, 1.0));
      vec3 base = mix(vColor, dataCol, uMode);
      vec3 L1 = normalize(vec3(0.45, 0.75, 0.55));
      vec3 L2 = normalize(vec3(-0.6, 0.15, -0.35));
      float diff = max(dot(n, L1), 0.0);
      float fill = max(dot(n, L2), 0.0);
      float hemi = 0.5 + 0.5 * n.y;
      float ao = 1.0 - 0.62 * smoothstep(0.05, 0.95, vDepth);
      float lit = mix(0.24 + 0.22 * hemi + 0.62 * diff + 0.16 * fill, 0.46 + 0.16 * hemi + 0.46 * diff + 0.1 * fill, uMode);
      vec3 col = base * lit * mix(ao, 0.45 + 0.55 * ao, uMode);
      if (!gl_FrontFacing) col *= 0.55;
      vec3 h = normalize(L1 + v);
      col += vec3(0.10) * pow(max(dot(n, h), 0.0), 36.0) * ao;
      float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
      col += uRim * rim * 0.28;
      float la = texture2D(uLut, vec2((floor(vRegion + 0.5) + 0.5) / 32.0, 0.5)).a;
      float sel = max(1.0 - step(0.5, abs(vRegion - uHighlight)), step(0.5, la) * (1.0 - step(0.9, la)));
      col = mix(col, col * 1.25 + vec3(0.10, 0.10, 0.08), sel * 0.75);
      gl_FragColor = vec4(col, uAlpha);
    }`;
  const HIGHP = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif`;
  // picking: region + 1, part id, and the distance from the eye in two bytes
  const PICK_FS = `${HIGHP}
    uniform float uMesh; uniform vec4 uClip; uniform vec3 uEye; uniform vec2 uRange;
    varying vec3 vW; varying float vRegion; varying float vVis;
    void main() {
      if (dot(vW, uClip.xyz) > uClip.w || vVis < 0.5) discard;
      float t = clamp((length(vW - uEye) - uRange.x) / uRange.y, 0.0, 0.99998);
      gl_FragColor = vec4((floor(vRegion + 0.5) + 1.0) / 255.0, uMesh / 255.0, floor(t * 255.0) / 255.0, fract(t * 255.0));
    }`;
  const STENCIL_FS = `
    precision mediump float;
    uniform vec4 uClip; varying vec3 vW;
    void main() { if (dot(vW, uClip.xyz) > uClip.w) discard; gl_FragColor = vec4(0.0); }`;
  const CAP_VS = `
    attribute vec3 aP0; uniform mat4 uProj; uniform mat4 uView; varying vec3 vW;
    void main() { vW = aP0; gl_Position = uProj * uView * vec4(aP0, 1.0); }`;
  const CAP_FS = `${HIGHP}
    uniform sampler2D uVox; uniform vec3 uVoxMin; uniform vec3 uVoxDim; uniform float uVoxSize; uniform float uVoxCols; uniform vec2 uVoxTex;
    uniform sampler2D uLut; uniform sampler2D uRamp;
    uniform float uKind; uniform vec3 uColor; uniform float uEeg; uniform float uRf;
    uniform vec4 uElec[24];
    uniform float uCing; uniform vec3 uCingFront; uniform vec3 uCingBack; uniform float uMedial;
    uniform float uHighlight; uniform float uSelected;
    uniform float uPick; uniform float uLayer; uniform vec3 uEye; uniform vec2 uRange;
    varying vec3 vW;
    float regionAt(vec3 m) {
      vec3 g = floor((m - uVoxMin) / uVoxSize);
      if (g.x < 0.0 || g.y < 0.0 || g.z < 0.0 || g.x >= uVoxDim.x || g.y >= uVoxDim.y || g.z >= uVoxDim.z) return -1.0;
      float row = floor(g.z / uVoxCols);
      float col = g.z - row * uVoxCols;
      vec2 px = vec2(col * uVoxDim.x + g.x + 0.5, row * uVoxDim.y + g.y + 0.5);
      return floor(texture2D(uVox, px / uVoxTex).r * 255.0 + 0.5) - 1.0;
    }
    void main() {
      vec3 m = vec3(-vW.x, vW.z, vW.y) * 100.0;
      vec3 col = uColor;
      float reg = -1.0;
      float lh = 0.0;
      if (uKind < 0.5) {
        reg = regionAt(m);
        if (reg >= 0.0) {
          vec4 lut = texture2D(uLut, vec2((reg + 0.5) / 32.0, 0.5));
          if (lut.a < 0.5) discard;
          lh = lut.a < 0.9 ? 1.0 : 0.0;
          col = lut.rgb;
          if (uRf > 0.5 && abs(reg - uCing) < 0.5) col = m.y > -10.0 ? uCingFront : uCingBack;
          if (uEeg > 0.5) {
            float s = 0.0; float ws = 0.0; float dmin = 1000.0;
            for (int i = 0; i < 24; i++) {
              float d = distance(m, uElec[i].xyz);
              dmin = min(dmin, d);
              if (uElec[i].w >= 0.0) { float w = exp(-(d * d) / 576.0); s += w * uElec[i].w; ws += w; }
            }
            float a = ws > 1e-6 ? 1.0 - clamp((dmin - 30.0) / 18.0, 0.0, 1.0) : 0.0;
            if (abs(reg - uMedial) < 0.5) a = 0.0;
            vec3 ramp = texture2D(uRamp, vec2(clamp(ws > 1e-6 ? s / ws : 0.0, 0.0, 1.0), 0.5)).rgb;
            col = mix(vec3(0.30, 0.29, 0.32), ramp, a);
          }
        }
      }
      if (uPick > 0.5) {
        float t = clamp((length(vW - uEye) - uRange.x) / uRange.y, 0.0, 0.99998);
        gl_FragColor = vec4((reg + 1.0) / 255.0, uLayer / 255.0, floor(t * 255.0) / 255.0, fract(t * 255.0));
        return;
      }
      float on = max(max(uSelected, lh), 1.0 - step(0.5, abs(reg - uHighlight)));
      col = mix(col * 0.93, col * 1.2 + vec3(0.09, 0.09, 0.07), on * 0.7);
      gl_FragColor = vec4(col, 1.0);
    }`;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(vs, fs, uniforms) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    ATTRS.forEach((nm, i) => gl.bindAttribLocation(p, i, nm));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    uniforms.forEach((k) => { u[k] = gl.getUniformLocation(p, k); });
    return { p, u };
  }
  const BASE_U = ["uProj", "uView", "uFold", "uClip", "uEye"];

  let prog, pickProg, stencilProg, capProg, rampTex, lutTex, quadBuf, pickFbo = null, pickSize = [0, 0];
  function texParams() {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  const mkBuf = (arr, usage) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, arr, usage || gl.STATIC_DRAW); return b; };
  function positionBuffers(m) { return { p0: mkBuf(m.p0), p1: mkBuf(m.p1) }; }
  function upload(mesh) {
    mesh.buf = {
      p0: mkBuf(mesh.p0), p1: mkBuf(mesh.p1), n0: mkBuf(mesh.n0), n1: mkBuf(mesh.n1),
      meta: mkBuf(mesh.meta, gl.DYNAMIC_DRAW), data: mkBuf(mesh.data, gl.DYNAMIC_DRAW), color: mkBuf(mesh.color),
    };
    mesh.ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, gl.STATIC_DRAW);
    mesh.count = mesh.idx.length;
  }
  function bindMesh(mesh) {
    const b = mesh.buf;
    const list = [[b.p0, 3], [b.p1, 3], [b.n0, 3], [b.n1, 3], [b.meta, 3], [b.data, 2], [b.color, 3]];
    list.forEach(([buf, size], i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, 0, 0);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
  }
  function texture(pixels, width) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    texParams();
    return t;
  }
  function rampPixels(stops) {
    const px = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) {
      px.set(rampRgb(stops, i / 255), i * 4);
      px[i * 4 + 3] = 255;
    }
    return px;
  }

  /* -------------------------------------------------------------- matrices */
  function perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  }
  function mul(a, b) {
    const o = new Float32Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
      o[i * 4 + j] = s;
    }
    return o;
  }
  function invert(m) {
    const a = m, o = new Float32Array(16);
    const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4];
    const b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6];
    const b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12];
    const b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return null;
    det = 1 / det;
    o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * det;
    o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * det;
    o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * det;
    o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * det;
    o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * det;
    o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * det;
    o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * det;
    o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * det;
    o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * det;
    o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * det;
    o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * det;
    o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * det;
    o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * det;
    o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * det;
    o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * det;
    o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * det;
    return o;
  }
  function viewMatrix() {
    const cy = Math.cos(state.yaw), sy = Math.sin(state.yaw), cp = Math.cos(state.pitch), sp = Math.sin(state.pitch);
    const ry = new Float32Array([cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1]);
    const rx = new Float32Array([1, 0, 0, 0, 0, cp, sp, 0, 0, -sp, cp, 0, 0, 0, 0, 1]);
    const t0 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -TARGET[0], -TARGET[1], -TARGET[2], 1]);
    const t1 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -state.dist, 1]);
    return mul(t1, mul(rx, mul(ry, t0)));
  }
  function eyePosition(view) {
    const r = [view[0], view[1], view[2], view[4], view[5], view[6], view[8], view[9], view[10]];
    const t = [view[12], view[13], view[14]];
    return [-(r[0] * t[0] + r[1] * t[1] + r[2] * t[2]), -(r[3] * t[0] + r[4] * t[1] + r[5] * t[2]), -(r[6] * t[0] + r[7] * t[1] + r[8] * t[2])];
  }
  function project(m, p) {
    const x = p[0], y = p[1], z = p[2];
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [cx / cw, cy / cw, cw];
  }
  // a direction in the scene as the camera sees it: x right, y up, z towards the viewer
  const viewDir = (v, d) => [v[0] * d[0] + v[4] * d[1] + v[8] * d[2], v[1] * d[0] + v[5] * d[1] + v[9] * d[2], v[2] * d[0] + v[6] * d[1] + v[10] * d[2]];

  /* ------------------------------------------------------------- the cut */
  const AXES = { x: [-1, 0, 0], y: [0, 0, 1], z: [0, 1, 0] };
  function clipVec() {
    if (state.plane === "off") return [0, 0, 0, 1];
    const a = AXES[PLANES[state.plane].axis];
    const s = state.rev ? -1 : 1;
    return [a[0] * s, a[1] * s, a[2] * s, (s * state.pos[state.plane]) / 100];
  }
  const isCut = () => state.plane !== "off";
  // true for a point (scene units) that the cut removes, with a little slack
  function cutAway(p, slackMM) {
    if (!isCut()) return false;
    const c = clipVec();
    return p[0] * c[0] + p[1] * c[1] + p[2] * c[2] > c[3] + (slackMM || 0) / 100;
  }
  let quadKey = "";
  function updateQuad() {
    const c = clipVec();
    const key = c.join(",");
    if (key === quadKey) return;
    quadKey = key;
    const n = [c[0], c[1], c[2]];
    const off = dot3(TARGET, n) - c[3];
    const ctr = [TARGET[0] - off * n[0], TARGET[1] - off * n[1], TARGET[2] - off * n[2]];
    const helper = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = norm3([n[1] * helper[2] - n[2] * helper[1], n[2] * helper[0] - n[0] * helper[2], n[0] * helper[1] - n[1] * helper[0]]);
    const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const S = 2.6;
    const q = new Float32Array(12);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b], i) => {
      for (let k = 0; k < 3; k++) q[i * 3 + k] = ctr[k] + (u[k] * a + v[k] * b) * S;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, q, gl.DYNAMIC_DRAW);
  }

  // The layers capped on a cut face, drawn in order: each later one covers the
  // earlier ones where both contain the plane.
  const CAP_IDS = { skin: 21, skull: 22, csf: 23, cerebellum: 24, brainstem: 25, greyL: 26, greyR: 27, whiteL: 28, whiteR: 29, hippoL: 30, hippoR: 31 };
  let capLayers = [];
  function buildCapLayers() {
    const inL = innerSurface(M.L, RIBBON_MM), inR = innerSurface(M.R, RIBBON_MM);
    const whiteL = { buf: Object.assign({}, M.L.buf, { p0: mkBuf(inL.p0), p1: mkBuf(inL.p1) }), ibo: M.L.ibo, count: M.L.count };
    const whiteR = { buf: Object.assign({}, M.R.buf, { p0: mkBuf(inR.p0), p1: mkBuf(inR.p1) }), ibo: M.R.ibo, count: M.R.count };
    capLayers = [
      { id: CAP_IDS.skin, tissue: "skin", head: true },
      { id: CAP_IDS.skull, tissue: "skull", head: true },
      { id: CAP_IDS.csf, tissue: "csf", head: true },
      { id: CAP_IDS.cerebellum, tissue: "cerebellum", mesh: M.CB, region: regionIndex.cerebellum, side: "mid" },
      { id: CAP_IDS.brainstem, tissue: "brainstem", mesh: M.BS, region: regionIndex.brainstem, side: "mid" },
      { id: CAP_IDS.greyL, tissue: "grey", mesh: M.L, side: "left", ribbon: true },
      { id: CAP_IDS.greyR, tissue: "grey", mesh: M.R, side: "right", ribbon: true },
      { id: CAP_IDS.whiteL, tissue: "white_matter", mesh: whiteL, side: "left", cortex: true },
      { id: CAP_IDS.whiteR, tissue: "white_matter", mesh: whiteR, side: "right", cortex: true },
      { id: CAP_IDS.hippoL, tissue: "hippocampus", mesh: M.HL, region: regionIndex.hippocampus, side: "left" },
      { id: CAP_IDS.hippoR, tissue: "hippocampus", mesh: M.HR, region: regionIndex.hippocampus, side: "right" },
    ];
  }
  const capById = (id) => capLayers.find((l) => l.id === id);
  const headOn = () => state.mode === "em" && state.head && isCut();
  function activeCaps() {
    const ghost = state.opacity < 0.999;
    return capLayers.filter((L) => {
      if (L.head) return headOn() && head;
      if (state.hemi !== "both" && L.side !== "mid" && L.side !== state.hemi) return false;
      if (ghost && (L.ribbon || L.cortex)) return false;
      if (L.region !== undefined && state.hidden.has(regionKeys[L.region])) return false;
      return true;
    }).map((L) => (L.head ? Object.assign({}, L, { mesh: L.tissue === "skin" ? head.skin : L.tissue === "skull" ? head.skullMesh : head.csfMesh }) : L));
  }
  function capColor(L) {
    const rgb = (a) => a.map((c) => c / 255);
    if (state.mode === "em") {
      if (["skin", "skull", "csf", "white_matter", "hippocampus"].includes(L.tissue)) return rgb(tissueRgb(L.tissue));
      if (L.tissue === "grey") return NONE_RGB;
      return NONE_RGB;
    }
    if (state.mode === "eeg" || state.mode === "live") return NONE_RGB;
    if (L.tissue === "white_matter") return [0.93, 0.91, 0.87];
    if (L.tissue === "grey") return [0.62, 0.6, 0.64];
    const reg = DATA.atlas.regions[regionKeys[L.region]];
    return rgb(hexRgb(reg ? reg.color : "#777777"));
  }
  // the regions lit by a selected tissue: a lobe's grey matter, or the hippocampus
  function lutLit(key) {
    const sel = state.selected;
    if (!sel || sel.kind !== "tissue" || !TISSUES[sel.key] || TISSUES[sel.key].kind !== "lobe") return false;
    const lobe = TISSUES[sel.key].lobe;
    if (lobe === "hippocampus") return key === "hippocampus";
    return DATA.atlas.regions[key] && DATA.atlas.regions[key].lobe === lobe;
  }
  // region colours, visibility and highlight for the cortex and the ribbon on a cut face
  function updateLut() {
    if (!gl || !lutTex) return;
    const px = new Uint8Array(32 * 4);
    regionKeys.forEach((key, i) => {
      let rgb;
      const reg = DATA.atlas.regions[key];
      if (state.mode === "em") {
        const lobe = stageLobeOf(key, 0);
        rgb = lobe ? tissueRgb("gm_" + lobe) : NONE_RGB.map((c) => c * 255);
      } else if (state.mode === "live" && LIVE_MAPS[state.liveMap].model) {
        const v = liveModel && liveModel.regions ? liveModel.regions[key] : undefined;
        rgb = typeof v === "number" ? rampRgb(RAMPS.em, (v - liveModel.min) / ((liveModel.max - liveModel.min) || 1)) : NONE_RGB.map((c) => c * 255);
      } else if (state.mode === "live") {
        const Mp = LIVE_MAPS[state.liveMap];
        const avg = Mp.rf && liveRegionAvg ? liveRegionAvg[key] : undefined;
        if (avg === undefined) rgb = NONE_RGB.map((c) => c * 255);
        else { const R = rfRange(Mp); rgb = rampRgb(RAMPS.div, (avg - R.min) / (R.max - R.min)); }
      } else {
        rgb = hexRgb(reg ? reg.color : "#777777");
      }
      px.set(rgb.map(Math.round), i * 4);
      px[i * 4 + 3] = state.hidden.has(key) ? 0 : lutLit(key) ? 160 : 255;
    });
    gl.bindTexture(gl.TEXTURE_2D, lutTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 32, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
  }

  /* -------------------------------------------------------- data on mesh */
  function eegWeights(mesh) {
    if (mesh.eegW) return mesh.eegW;
    const pts = montage.map((n) => electrodes[n].cortex);
    const k = 6;
    const W = new Float32Array(mesh.n * k), I = new Int16Array(mesh.n * k), near = new Float32Array(mesh.n);
    const d = new Float32Array(pts.length);
    const order = Array.from(d.keys());
    for (let i = 0; i < mesh.n; i++) {
      const x = mesh.mni[i * 3], y = mesh.mni[i * 3 + 1], z = mesh.mni[i * 3 + 2];
      for (let e = 0; e < pts.length; e++) d[e] = Math.hypot(x - pts[e][0], y - pts[e][1], z - pts[e][2]);
      order.sort((a, b) => d[a] - d[b]);
      near[i] = d[order[0]];
      for (let q = 0; q < k; q++) { const e = order[q]; W[i * k + q] = Math.exp(-(d[e] * d[e]) / 576) + 1e-12; I[i * k + q] = e; }
    }
    mesh.eegW = { W, I, near, k };
    return mesh.eegW;
  }
  function blendEEG(mesh, vals, min, max, out) {
    const W = eegWeights(mesh);
    const medial = regionIndex.medial_wall;
    for (let i = 0; i < mesh.n; i++) {
      let s = 0, ws = 0;
      for (let q = 0; q < W.k; q++) {
        const v = vals[W.I[i * W.k + q]];
        if (v === null) continue;
        const w = W.W[i * W.k + q];
        s += w * v; ws += w;
      }
      if (ws > 1e-9 && mesh.region[i] !== medial) {
        out[i * 2] = (s / ws - min) / (max - min);
        out[i * 2 + 1] = 1 - Math.min(1, Math.max(0, (W.near[i] - 30) / 18));
      }
    }
    return out;
  }
  function targetData(mesh) {
    const out = new Float32Array(mesh.n * 2);
    if (state.mode === "eeg") {
      if (!mesh.cortex) return out;
      const B = BANDS[state.band];
      return blendEEG(mesh, montage.map((n) => channelValue(n, state.group, state.band)), B.min, B.max, out);
    } else if (state.mode === "live") {
      if (!mesh.cortex) return out;
      const Mp = LIVE_MAPS[state.liveMap];
      if (Mp.eeg) {
        const R = liveRange(state.liveMap);
        return blendEEG(mesh, montage.map((n) => liveValue(n, Mp.eeg)), R.min, R.max, out);
      }
      if (Mp.model) {
        const res = liveModel;
        if (!res || !res.regions) return out;
        for (let i = 0; i < mesh.n; i++) {
          const v = res.regions[regionKeys[mesh.region[i]]];
          if (typeof v !== "number") continue;
          out[i * 2] = (v - res.min) / ((res.max - res.min) || 1);
          out[i * 2 + 1] = 1;
        }
        return out;
      }
      const v = rfVertexValues(mesh, Mp.rf);
      const R = rfRange(Mp);
      for (let i = 0; i < mesh.n; i++) {
        if (Number.isNaN(v[i])) continue;
        out[i * 2] = (v[i] - R.min) / (R.max - R.min);
        out[i * 2 + 1] = 1;
      }
      return out;
    } else if (state.mode === "em") {
      if (mesh.shell) {
        const t = propT(tissueValues("skin", state.stage).values[state.prop], state.prop);
        for (let i = 0; i < mesh.n; i++) { out[i * 2] = t; out[i * 2 + 1] = 1; }
        return out;
      }
      const cache = {};
      for (let i = 0; i < mesh.n; i++) {
        const key = regionKeys[mesh.region[i]];
        const tissue = mesh.inside ? "hippocampus" : (mesh.cortex ? regionTissue(key, mesh.mni[i * 3 + 1]) : null);
        if (!tissue) continue;
        if (cache[tissue] === undefined) cache[tissue] = propT(tissueValues(tissue, state.stage).values[state.prop], state.prop);
        out[i * 2] = cache[tissue];
        out[i * 2 + 1] = 1;
      }
    }
    return out;
  }
  let dataAnim = null;
  const allMeshes = () => (head ? meshes.concat([head.skin]) : meshes);
  function refreshData(animate) {
    if (!meshes || !gl) return;
    const liveRf = state.mode === "live" && LIVE_MAPS[state.liveMap].rf;
    liveRegionAcc = liveRf ? {} : null;
    allMeshes().forEach((m) => {
      if (!m.buf) return;
      m.from = m.data.slice();
      m.to = targetData(m);
    });
    if (liveRegionAcc) {
      liveRegionAvg = {};
      Object.entries(liveRegionAcc).forEach(([k, a]) => { liveRegionAvg[k] = a[0] / a[1]; });
      liveRegionAcc = null;
    }
    dataAnim = { start: performance.now(), dur: animate && !reduceMotion ? 520 : 0 };
    stepData(performance.now());
  }
  function stepData(now) {
    if (!dataAnim) return;
    const t = dataAnim.dur ? Math.min(1, (now - dataAnim.start) / dataAnim.dur) : 1;
    const e = t * t * (3 - 2 * t);
    allMeshes().forEach((m) => {
      if (!m.buf || !m.to) return;
      for (let i = 0; i < m.data.length; i++) m.data[i] = m.from[i] + (m.to[i] - m.from[i]) * e;
      gl.bindBuffer(gl.ARRAY_BUFFER, m.buf.data);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.data);
    });
    if (t >= 1) dataAnim = null;
  }
  function refreshVisibility() {
    if (!meshes || !gl) return;
    meshes.forEach((m) => {
      for (let i = 0; i < m.n; i++) m.meta[i * 3 + 2] = state.hidden.has(regionKeys[m.region[i]]) ? 0 : 1;
      gl.bindBuffer(gl.ARRAY_BUFFER, m.buf.meta);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.meta);
    });
    updateLut();
  }
  // per-region centre of each hemisphere, for turning towards a region
  let centroids = null;
  function regionCentroid(key, side) {
    if (!meshes) return null;
    if (!centroids) {
      centroids = {};
      meshes.forEach((m) => {
        const acc = {};
        for (let i = 0; i < m.n; i++) {
          const r = regionKeys[m.region[i]];
          const a = acc[r] || (acc[r] = [0, 0, 0, 0]);
          a[0] += m.p1[i * 3]; a[1] += m.p1[i * 3 + 1]; a[2] += m.p1[i * 3 + 2]; a[3]++;
        }
        Object.entries(acc).forEach(([r, a]) => { centroids[r + ":" + m.side] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; });
      });
    }
    return centroids[key + ":" + side] || centroids[key + ":mid"] || centroids[key + ":left"] || null;
  }

  /* --------------------------------------------------------------- legend */
  function setLegend() {
    root.dataset.mode = state.mode;
    const ramp = legend.bar.parentElement;
    if (state.mode === "atlas") {
      legend.title.textContent = "Lobes and regions";
      legend.key.hidden = false;
      ramp.hidden = true;
      return;
    }
    legend.key.hidden = true;
    ramp.hidden = false;
    let stops, lo, hi, title, ticks = [];
    if (state.mode === "eeg") {
      const b = BANDS[state.band];
      stops = RAMPS.eeg; lo = b.min.toFixed(2); hi = b.max.toFixed(2);
      title = `${b.name} (${b.hz}), relative power`;
      const avg = DATA.eeg.average_19ch;
      ticks = [["Healthy mean", avg.healthy[state.band][0]], ["AD mean", avg.ad[state.band][0]]].map(([l, v]) => [l, bandT(v, state.band)]);
    } else if (state.mode === "live") {
      const Mp = LIVE_MAPS[state.liveMap];
      const avg = DATA.eeg.average_19ch;
      if (Mp.eeg) {
        const R = liveRange(state.liveMap);
        stops = RAMPS.eeg; lo = R.min.toFixed(2); hi = R.max.toFixed(2);
        title = Mp.eeg === "tar" ? "Theta/alpha ratio, this patient" : `${BANDS[Mp.eeg].name} (${BANDS[Mp.eeg].hz}), this patient`;
        const ref = (g) => (Mp.eeg === "tar" ? avg[g].theta[0] / avg[g].alpha[0] : avg[g][Mp.eeg][0]);
        const mine = liveMean(Mp.eeg);
        ticks = [["Healthy mean", ref("healthy")], ["AD mean", ref("ad")]].concat(mine === null ? [] : [["Patient", mine]])
          .map(([l, v]) => [l, (v - R.min) / (R.max - R.min)]);
      } else if (Mp.model) {
        const res = liveModel || {};
        stops = RAMPS.em; lo = `${res.min !== undefined ? res.min : ""} ${res.unit || ""}`; hi = `${res.max !== undefined ? res.max : ""} ${res.unit || ""}`;
        title = res.label || "RF model output";
      } else {
        const R = rfRange(Mp);
        stops = RAMPS.div; lo = `${R.min} ${R.unit}`; hi = `+${R.max} ${R.unit}`;
        title = Mp.rf === "r" ? (R.unit === "MHz" ? "Resonance shift since the baseline" : "Reflection change since the baseline") : "Transmission change since the baseline";
        title += ", uncalibrated";
        ticks = [["0", 0.5]];
      }
    } else {
      const p = PROPS[state.prop];
      stops = RAMPS.em; lo = p.min + p.unit; hi = p.max + p.unit;
      title = `${p.name} at 3.5 GHz, ${STAGE_NAMES[state.stage].toLowerCase()} stage`;
      ticks = [["Skull", "skull"], ["Skin", "skin"], ["WM", "white_matter"], ["CSF", "csf"]]
        .map(([l, k]) => [l, propT(tissueValues(k, state.stage).values[state.prop], state.prop)]);
      const gm = DATA.em.stages.grey_matter;
      ticks.push([state.stage === "normal" ? "GM" : "GM, healthy", propT(gm.normal[state.prop], state.prop)]);
      if (state.stage !== "normal") ticks.push(["GM, AD", propT(gm[state.stage][state.prop], state.prop)]);
    }
    legend.title.textContent = title;
    legend.bar.style.background = `linear-gradient(90deg, ${stops.join(", ")})`;
    legend.min.textContent = minus(lo);
    legend.max.textContent = hi;
    // tick labels in two rows where they would collide
    ticks.sort((a, b) => a[1] - b[1]);
    let lastA = -1, lastB = -1;
    legend.ticks.innerHTML = ticks.map(([l, t]) => {
      const x = Math.max(0, Math.min(1, t));
      let row = 0;
      if (x - lastA < 0.16) { row = 1; if (x - lastB < 0.16) row = 2; }
      if (row === 0) lastA = x; else if (row === 1) lastB = x;
      return row === 2 ? "" : `<li style="--x:${(x * 100).toFixed(1)}%"><span style="${row ? "bottom:calc(100% + 0.8rem)" : ""}">${esc(l)}</span></li>`;
    }).join("");
    if (gl && rampTex) {
      gl.bindTexture(gl.TEXTURE_2D, rampTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rampPixels(stops));
    }
  }

  /* -------------------------------------------------------------- markers */
  const markerEls = new Map();
  function buildMarkers() {
    markersEl.textContent = "";
    markerEls.clear();
    montage.forEach((name) => {
      const e = electrodes[name];
      const b = document.createElement("button");
      b.type = "button";
      b.className = "atlas__marker atlas__marker--eeg";
      b.dataset.kind = "electrode";
      b.dataset.key = name;
      b.innerHTML = `<span class="atlas__dot"></span><span class="atlas__tag">${name}</span>`;
      b.addEventListener("click", () => { touch(); select({ kind: "electrode", key: name }); });
      markersEl.appendChild(b);
      markerEls.set("e:" + name, markerGeom(b, e.surface, "electrode", name));
    });
    Object.entries(antennas).forEach(([num, a]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "atlas__marker atlas__marker--em";
      b.dataset.kind = "antenna";
      b.dataset.key = num;
      b.innerHTML = `<span class="atlas__square">${num}</span><span class="atlas__tag">${a.name.split(",")[0]}</span>`;
      b.addEventListener("click", () => { touch(); select({ kind: "antenna", key: num }); });
      markersEl.appendChild(b);
      markerEls.set("a:" + num, markerGeom(b, a.surface, "antenna", num));
    });
    paintMarkers();
  }
  const HEAD_C = toScene(0, -18, -34);
  function markerGeom(el, mni, kind, key) {
    const pos = toScene(...mni);
    const v = sub3(pos, HEAD_C);
    return { el, pos, n: norm3(v), kind, key, mni };
  }
  function markerPos(m) {
    if (m.kind === "antenna" && headOn() && head) {
      if (!m.skin) m.skin = toScene(...skinPoint(antennas[m.key].scalp));
      return m.skin;
    }
    return m.pos;
  }
  function paintMarkers() {
    markerEls.forEach((m) => {
      const s = state.selected;
      const isSel = s && s.kind === m.kind && s.key === m.key;
      m.el.classList.toggle("is-selected", !!isSel);
      if (m.kind === "electrode" && state.mode === "live") {
        const Mp = LIVE_MAPS[state.liveMap];
        const v = Mp.eeg ? liveValue(m.key, Mp.eeg) : null;
        const R = Mp.eeg ? liveRange(state.liveMap) : null;
        const q = live && live.eeg && live.eeg.per[m.key] ? live.eeg.per[m.key].quality.level : null;
        m.el.classList.toggle("is-empty", !!Mp.eeg && v === null);
        m.el.style.setProperty("--c", v === null ? "transparent" : css(rampRgb(RAMPS.eeg, (v - R.min) / (R.max - R.min))));
        m.el.setAttribute("aria-label", `${m.key}${v === null ? "" : `, ${Mp.name.toLowerCase()} ${v.toFixed(3)}`}${q ? `, signal ${q}` : ""}`);
      } else if (m.kind === "antenna" && state.mode === "live") {
        const d = antennaChange(Number(m.key) - 1);
        const Mp = LIVE_MAPS[state.liveMap];
        const R = rfRange(LIVE_MAPS.rf_r);
        m.el.style.setProperty("--c", d && Mp.rf ? css(rampRgb(RAMPS.div, (d.value - R.min) / (R.max - R.min))) : "");
        m.el.setAttribute("aria-label", `Antenna ${m.key}, ${antennas[m.key].name}${d ? `, ${d.text}` : ""}`);
      } else if (m.kind === "electrode") {
        const v = channelValue(m.key, state.group, state.band);
        m.el.classList.toggle("is-empty", v === null && state.mode === "eeg");
        const c = state.mode === "eeg" ? eegColor(v) : null;
        m.el.style.setProperty("--c", c ? css(c) : "transparent");
        const region = regionName(electrodes[m.key].region);
        m.el.setAttribute("aria-label", v === null
          ? `${m.key}, over the ${region}. ${state.mode === "eeg" ? "No published value for this channel." : ""}`
          : `${m.key}, over the ${region}. ${state.mode === "eeg" ? `${BANDS[state.band].name} ${v.toFixed(3)} in ${GROUPS[state.group].toLowerCase()}.` : ""}`);
      } else {
        m.el.setAttribute("aria-label", `Antenna ${m.key}, ${antennas[m.key].name}`);
      }
    });
  }

  const LOBE_LABELS = [
    ["Frontal lobe", [-42, 38, 36]], ["Parietal lobe", [-38, -58, 56]], ["Temporal lobe", [-64, -24, -16]], ["Occipital lobe", [-30, -96, 8]],
    ["Frontal lobe", [42, 38, 36]], ["Parietal lobe", [38, -58, 56]], ["Temporal lobe", [64, -24, -16]], ["Occipital lobe", [30, -96, 8]],
    ["Cerebellum", [0, -78, -48]], ["Central sulcus", [-44, -19, 52]], ["Central sulcus", [44, -19, 52]], ["Lateral fissure", [-58, -18, 8]], ["Lateral fissure", [58, -18, 8]],
  ];
  const labelEls = [];
  function buildLabels() {
    labelsEl.textContent = "";
    LOBE_LABELS.forEach(([text, mni]) => {
      const s = document.createElement("span");
      s.className = "atlas__label" + (/sulcus|fissure/.test(text) ? " atlas__label--sulcus" : "");
      s.textContent = text;
      s.setAttribute("aria-hidden", "true");
      labelsEl.appendChild(s);
      const p = toScene(...mni);
      const c = mni[1] < -70 && mni[2] < -30 ? toScene(0, -60, -40) : toScene(mni[0] < 0 ? -30 : 30, -18, 14);
      labelEls.push({ el: s, p, n: norm3(sub3(p, c)), x: mni[0] });
    });
  }

  function sideHidden(xMM) {
    return (state.hemi === "left" && xMM > 4) || (state.hemi === "right" && xMM < -4);
  }
  function placeOverlays(view, proj, w, h) {
    const vp = mul(proj, view);
    const eye = eyePosition(view);
    const facing = (p, nrm) => {
      const v = sub3(eye, p);
      const l = Math.hypot(v[0], v[1], v[2]);
      return (nrm[0] * v[0] + nrm[1] * v[1] + nrm[2] * v[2]) / l;
    };
    const facingCut = isCut() && cutAway(eye, 0);
    const showE = (state.mode === "eeg" || state.mode === "atlas" || state.mode === "live") && state.electrodes;
    const showA = (state.mode === "em" || state.mode === "live") && state.antennas;
    markerEls.forEach((m) => {
      const visibleKind = m.kind === "electrode" ? showE : showA;
      const pos = markerPos(m);
      const f = facing(pos, m.n);
      const s = project(vp, pos);
      const on = visibleKind && f > 0.12 && s[2] > 0 && !cutAway(pos, 6) && !sideHidden(m.mni[0]);
      m.el.hidden = !on;
      if (on) {
        m.el.style.transform = `translate(${((s[0] + 1) / 2) * w}px, ${((1 - s[1]) / 2) * h}px)`;
        m.el.style.opacity = String(Math.min(1, (f - 0.12) * 5));
      }
    });
    labelEls.forEach((lb) => {
      const f = facing(lb.p, lb.n);
      const s = project(vp, lb.p);
      const isSulcus = lb.el.classList.contains("atlas__label--sulcus");
      const on = state.names && !facingCut && f > (isSulcus ? 0.5 : 0.2) && s[2] > 0 && state.fold > 0.85 && !cutAway(lb.p, 0) && !sideHidden(lb.x)
        && (state.mode === "atlas" || !isSulcus);
      lb.el.hidden = !on;
      if (on) {
        lb.el.style.transform = `translate(${((s[0] + 1) / 2) * w}px, ${((1 - s[1]) / 2) * h}px) translate(-50%, -50%)`;
        lb.el.style.opacity = String(Math.min(1, (f - (isSulcus ? 0.5 : 0.2)) * 4) * (state.mode === "atlas" ? 1 : 0.85));
      }
    });
  }

  /* ---------------------------------------- orientation, gizmo and scale */
  const ANAT = [
    { l: "R", d: toScene(100, 0, 0), view: "right", c: "#f08a7e" }, { l: "L", d: toScene(-100, 0, 0), view: "left", c: "#f08a7e" },
    { l: "A", d: toScene(0, 100, 0), view: "anterior", c: "#9fd17e" }, { l: "P", d: toScene(0, -100, 0), view: "posterior", c: "#9fd17e" },
    { l: "S", d: toScene(0, 0, 100), view: "superior", c: "#86aef0" }, { l: "I", d: toScene(0, 0, -100), view: "inferior", c: "#86aef0" },
  ];
  const VIEW_NAMES = { right: "Right", left: "Left", anterior: "Anterior", posterior: "Posterior", superior: "Superior", inferior: "Inferior" };
  let gizmoBtns = null, gizmoSvg = null;
  function buildGizmo() {
    if (!gizmoEl) return;
    gizmoEl.innerHTML = `<svg viewBox="-44 -44 88 88" aria-hidden="true"><circle class="gizmo__ring" r="31"/>${ANAT.filter((a, i) => i % 2 === 0).map((a) => `<line class="gizmo__axis" x1="0" y1="0" x2="0" y2="0" stroke="${a.c}" data-axis="${a.l}"/>`).join("")}</svg>`;
    gizmoSvg = gizmoEl.querySelector("svg");
    gizmoBtns = ANAT.map((a) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "gizmo__btn";
      b.textContent = a.l;
      b.style.setProperty("--c", a.c);
      b.setAttribute("aria-label", `${VIEW_NAMES[a.view]} view`);
      b.title = `${VIEW_NAMES[a.view]} view`;
      b.addEventListener("click", () => { touch(); goView(a.view); });
      gizmoEl.appendChild(b);
      return { a, b };
    });
    const home = document.createElement("button");
    home.type = "button";
    home.className = "gizmo__home";
    home.setAttribute("aria-label", "Oblique view (start)");
    home.title = "Oblique view";
    home.addEventListener("click", () => { touch(); goView("oblique", HOME_DIST); });
    gizmoEl.appendChild(home);
  }
  function placeGizmo(view) {
    if (!gizmoBtns) return;
    const size = gizmoEl.clientWidth || 88;
    const R = size * 0.36, c = size / 2;
    const pts = gizmoBtns.map(({ a, b }) => {
      const v = viewDir(view, a.d);
      return { a, b, x: c + v[0] * R, y: c - v[1] * R, z: v[2] };
    });
    pts.sort((p, q) => p.z - q.z).forEach((p, i) => {
      p.b.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      p.b.style.zIndex = String(i + 1);
      p.b.classList.toggle("is-back", p.z < -0.02);
    });
    pts.forEach((p) => {
      const line = gizmoSvg.querySelector(`[data-axis="${p.a.l}"]`);
      if (line) { line.setAttribute("x2", ((p.x - c) * 88 / size).toFixed(1)); line.setAttribute("y2", ((p.y - c) * 88 / size).toFixed(1)); }
    });
  }
  function placeOrientation(view) {
    const scored = ANAT.map((a) => ({ a, v: viewDir(view, a.d) }));
    const best = (f) => scored.reduce((p, q) => (f(q.v) > f(p.v) ? q : p));
    const r = best((v) => v[0]), t = best((v) => v[1]);
    const opp = (a) => ANAT.find((x) => x.view === { right: "left", left: "right", anterior: "posterior", posterior: "anterior", superior: "inferior", inferior: "superior" }[a.view]);
    const set = (k, item, strength) => { if (orientEls[k]) orientEls[k].textContent = strength > 0.45 ? item.l : ""; };
    set("right", r.a, r.v[0]); set("left", opp(r.a), r.v[0]);
    set("top", t.a, t.v[1]); set("bottom", opp(t.a), t.v[1]);
  }
  function placeScale(proj, h) {
    if (!scaleBar) return;
    const ppm = ((h / 2) * proj[5]) / (state.dist * 100);
    const len = [5, 10, 20, 50, 100].find((L) => L * ppm >= 48) || 100;
    scaleBar.style.setProperty("--w", (len * ppm).toFixed(1) + "px");
    scaleLabel.textContent = `${len} mm`;
  }

  /* ---------------------------------------------------------------- panes */
  const panes = {};
  $$("[data-pane]").forEach((p) => { panes[p.dataset.pane] = p; });

  function itemSelected(kind, key) {
    const s = state.selected;
    return !!s && s.kind === kind && s.key === key;
  }
  function eyeButton(label, shown, attrs) {
    return `<button type="button" class="tree__eye" data-shown="${shown}" aria-label="${shown ? "Hide" : "Show"} ${esc(label)}" title="${shown ? "Hide" : "Show"}" ${attrs}>${EYE_SVG}</button>`;
  }
  function foldButton(id, label, q) {
    const open = !state.collapsed.has(id) || !!q;
    return `<button type="button" class="tree__fold" data-fold="${id}" aria-expanded="${open}" aria-label="${open ? "Collapse" : "Expand"} ${esc(label)}"></button>`;
  }
  const match = (q, ...texts) => !q || texts.some((t) => t && t.toLowerCase().includes(q));

  function buildPanes() {
    // Anatomy
    panes.atlas.innerHTML = `<div class="pane__list" data-list>
      <div class="pane__head">
        <input type="search" class="pane__search" data-search placeholder="Find a region" aria-label="Find a region" autocomplete="off">
        <div class="pane__tools"><span data-list-note></span><span><button type="button" class="pane__link" data-show-all>Show all</button></span></div>
      </div>
      <ul class="tree" data-tree></ul>
      <p class="pane__empty" data-empty hidden></p>
      <div class="pane__foot"><p>The lobes, gyri and main sulci follow standard anatomy, but this surface was built for the site; it is not a scan of a real brain. Hide regions with the eye, or select one to read about it.</p></div>
    </div><div class="pane__detail" data-detail hidden></div>`;
    // EEG analysis
    panes.eeg.innerHTML = `<div class="pane__list" data-list>
      <div class="pane__head">
        <input type="search" class="pane__search" data-search placeholder="Find a channel or region" aria-label="Find a channel or region" autocomplete="off">
        <div class="pane__tools"><span data-list-note></span><span class="pane__sort" role="group" aria-label="Order the channels"><button type="button" data-sort="area" aria-pressed="true">By area</button><button type="button" data-sort="value" aria-pressed="false">By value</button></span></div>
      </div>
      <div class="pane__summary" data-summary></div>
      <p class="tree__cols" aria-hidden="true"><span>Channel</span><span class="c-v" data-col-v>Value</span><span class="c-d">AD vs HC</span></p>
      <ul class="tree" data-tree></ul>
      <p class="pane__empty" data-empty hidden></p>
      <div class="pane__foot">
        <h3>Your recording</h3>
        <p>Load a JSON file of relative band power per channel (an “eeg” object, one entry per 10–20 channel). It stays in this browser.</p>
        <div class="atlas__file">
          <label class="button button--small atlas__load">Load a recording<input type="file" accept=".json,application/json" class="visually-hidden" data-load-file></label>
          <button type="button" class="button button--small atlas__clear" data-clear-file>Back to the published data</button>
          <a class="atlas__sample" href="assets/data/sample-session.json" download>Example file</a>
        </div>
      </div>
    </div><div class="pane__detail" data-detail hidden></div>`;
    // RF analysis
    panes.em.innerHTML = `<div class="pane__list" data-list>
      <div class="pane__head">
        <input type="search" class="pane__search" data-search placeholder="Find a tissue or antenna" aria-label="Find a tissue or antenna" autocomplete="off">
        <div class="pane__tools"><span data-list-note></span></div>
      </div>
      <div class="pane__summary" data-summary></div>
      <p class="tree__cols" aria-hidden="true"><span>Tissue</span><span class="c-v" data-col-v>σ</span><span class="c-d">vs normal</span></p>
      <ul class="tree" data-tree></ul>
      <p class="pane__empty" data-empty hidden></p>
      <div class="pane__foot" data-sim></div>
    </div><div class="pane__detail" data-detail hidden></div>`;

    // Live test
    panes.live.innerHTML = `<div class="pane__list" data-list>
      <div class="live__session">
        <p class="live__warn"><strong>Research use only.</strong> The results are not a diagnosis. Signals and results stay in this browser; nothing is uploaded.</p>
        <label class="live__field"><span>Patient</span><input type="text" data-live-patient placeholder="ID or initials (optional)" autocomplete="off" spellcheck="false" maxlength="40"></label>
        <div class="live__sources" role="group" aria-label="Where the signals come from">
          <button type="button" class="live__src" data-live-src="serial">NV 01 over USB</button>
          <button type="button" class="live__src" data-live-src="socket">Local app</button>
          <label class="live__src">Open files<input type="file" multiple class="visually-hidden" data-live-files accept=".edf,.csv,.txt,.tsv,.json,.s1p,.s2p,.s3p,.s4p,.s5p,.s6p,.s7p,.s8p"></label>
          <button type="button" class="live__src" data-live-src="demo">Demo signals</button>
          <select class="live__demo" data-live-demo aria-label="What the demo signals show" hidden></select>
        </div>
        <div class="live__socket" data-live-socket hidden>
          <label><span>App address</span><input type="text" data-live-url value="ws://localhost:8765" spellcheck="false"></label>
          <button type="button" class="live__btn live__btn--go" data-live-connect>Connect</button>
        </div>
        <p class="live__status" role="status"><span class="live__dot" aria-hidden="true"></span><span data-live-state>No signals yet. Connect the headset, open recorded files or try the demo.</span></p>
        <div class="live__controls">
          <button type="button" class="live__btn" data-live-baseline disabled>Set RF baseline</button>
          <button type="button" class="live__btn" data-live-report disabled>Save results</button>
          <button type="button" class="live__btn" data-live-stop disabled>Stop and clear</button>
        </div>
      </div>
      <div class="live__signals" data-live-signals hidden>
        <canvas class="live__scope" data-live-scope aria-label="The last five seconds of six EEG channels"></canvas>
        <ul class="live__quality" data-live-quality aria-label="Signal quality per channel"></ul>
      </div>
      <section class="ai" data-ai aria-label="AI analysis" hidden></section>
      <div class="pane__head">
        <input type="search" class="pane__search" data-search placeholder="Find a channel or antenna" aria-label="Find a channel or antenna" autocomplete="off">
        <div class="pane__tools"><span data-list-note></span></div>
      </div>
      <div class="pane__summary" data-summary hidden></div>
      <p class="tree__cols" aria-hidden="true" data-live-cols hidden><span>Channel</span><span class="c-v" data-col-v>Theta</span><span class="c-d" title="0 at the healthy mean, 1 at the Alzheimer’s mean">HC→AD</span></p>
      <ul class="tree" data-tree></ul>
      <p class="pane__empty" data-empty hidden></p>
      <div class="pane__foot">
        <h3>Show on the brain</h3>
        <div class="live__lobes" data-live-lobes></div>
        <p>Choose what to paint with “Map” in the bar above. Cut, turn, pick a hemisphere or isolate regions with the tools on the 3D view.</p>
        <details class="live__help"><summary>Formats and the headset link</summary>
          <p><b>Files.</b> EEG as EDF/EDF+, CSV (one column per 10–20 channel, plus a time column or a line “# fs=256”) or JSON (fs, channels, data). S-parameters as Touchstone (.s8p and so on) or JSON (f_ghz, mag_db). Open two S-parameter files to compare them: the first is the baseline.</p>
          <p><b>Live.</b> The NV 01 (over USB) or a local app (WebSocket) sends one JSON message per line: <code>{"type":"meta","fs":256,"channels":["Fp1",…],"ports":8,"f0_ghz":3.5}</code>, then <code>{"type":"eeg","data":[[µV per channel], …]}</code> and <code>{"type":"sparams","f_ghz":[…],"mag_db":[[S11 …],[S12 …], …]}</code>.</p>
          <p><b>Spectra.</b> If the board does the FFT, send <code>{"type":"eeg_fft","f_hz":[…],"channels":[…],"psd":[[µV²/Hz …], …]}</code> (or <code>"mag"</code> for amplitude); a JSON file with the same fields opens too.</p>
          <p><b>AI.</b> The AI engine compares each sweep with the baseline: a lobe-by-lobe CSF scan, a scan for blood-like, clot-territory and oedema-like changes, a physics check and the EEG. Set the baseline on the reference state (a healthy phantom or the first visit). Its report is in Reports and in “Save results”.</p>
          <p><b>The analysis.</b> EEG: relative band power per channel over the last 8 s (Welch, 2 s Hann segments, half overlap), as a share of 1–45 Hz power, compared with the published group means. RF: |Sij| at the operating frequency and each antenna’s resonance, compared with the baseline; the map spreads those changes along the antenna paths and is not calibrated to tissue properties.</p>
        </details>
      </div>
    </div><div class="pane__detail" data-detail hidden></div>`;
    const lp = panes.live;
    const demoSel = lp.querySelector("[data-live-demo]");
    if (window.NV_AI && window.NV_AI.DEMOS && !window.NV_AI.modelError()) {
      demoSel.innerHTML = Object.entries(window.NV_AI.DEMOS).map(([k, v]) => `<option value="${k}">Demo: ${v}</option>`).join("");
      demoSel.hidden = false;
    }
    lp.querySelectorAll("[data-live-src]").forEach((b) => b.addEventListener("click", () => connectLive(b.dataset.liveSrc)));
    lp.querySelector("[data-live-connect]").addEventListener("click", connectSocket);
    lp.querySelector("[data-live-url]").addEventListener("keydown", (e) => { if (e.key === "Enter") connectSocket(); });
    const lf = lp.querySelector("[data-live-files]");
    lf.addEventListener("change", () => { if (lf.files && lf.files.length) openLiveFiles(lf.files).then(() => { lf.value = ""; }); });
    lp.querySelector("[data-live-baseline]").addEventListener("click", () => {
      if (!live) return;
      live.setBaseline();
      say("Baseline set to the latest sweep and EEG: the AI now compares new data with it.");
      afterLive();
    });
    lp.querySelector("[data-live-report]").addEventListener("click", saveLiveReport);
    lp.querySelector("[data-live-stop]").addEventListener("click", () => { touch(); endSession(true); say("Session stopped and cleared."); });
    lp.querySelector("[data-live-patient]").addEventListener("input", (e) => {
      state.patient = e.target.value.trim();
      syncLiveControls();
      renderCaption();
    });
    lp.addEventListener("change", (e) => {
      const lobe = e.target.dataset && e.target.dataset.liveLobe;
      if (!lobe) return;
      regionKeys.filter((k) => DATA.atlas.regions[k].lobe === lobe).forEach((k) => (e.target.checked ? state.hidden.delete(k) : state.hidden.add(k)));
      touch();
      afterVisibility();
    });

    Object.entries(panes).forEach(([mode, pane]) => {
      const search = pane.querySelector("[data-search]");
      search.addEventListener("input", () => { state.search[mode] = search.value.trim().toLowerCase(); renderList(mode); });
      search.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          const first = pane.querySelector(".tree__row .tree__name");
          if (first) first.click();
        } else if (e.key === "Escape") { search.value = ""; state.search[mode] = ""; renderList(mode); }
      });
      pane.addEventListener("click", (e) => onPaneClick(mode, e));
    });
    const allBtn = panes.atlas.querySelector("[data-show-all]");
    allBtn.addEventListener("click", () => { state.hidden.clear(); afterVisibility(); say("All regions shown."); });
    panes.eeg.querySelectorAll("[data-sort]").forEach((b) => b.addEventListener("click", () => {
      state.sort = b.dataset.sort;
      panes.eeg.querySelectorAll("[data-sort]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      renderList("eeg");
    }));
    const fileInput = panes.eeg.querySelector("[data-load-file]");
    fileInput.addEventListener("change", () => loadFile(fileInput));
    panes.eeg.querySelector("[data-clear-file]").addEventListener("click", clearFile);
  }

  function onPaneClick(mode, e) {
    const t = e.target.closest("button");
    if (!t || !panes[mode].contains(t)) return;
    if (t.dataset.fold) {
      const id = t.dataset.fold;
      if (state.collapsed.has(id)) state.collapsed.delete(id); else state.collapsed.add(id);
      renderList(mode);
      const again = panes[mode].querySelector(`[data-fold="${id}"]`);
      if (again) again.focus();
      return;
    }
    if (t.classList.contains("tree__eye")) {
      const keys = t.dataset.keys.split(",");
      const shown = t.dataset.shown === "true";
      keys.forEach((k) => (shown ? state.hidden.add(k) : state.hidden.delete(k)));
      afterVisibility();
      const again = panes[mode].querySelector(`.tree__eye[data-keys="${t.dataset.keys}"]`);
      if (again) again.focus();
      say(`${shown ? "Hidden" : "Shown"}: ${t.dataset.label}.`);
      return;
    }
    if (t.dataset.pickKind) {
      touch();
      select({ kind: t.dataset.pickKind, key: t.dataset.pickKey, side: t.dataset.pickSide || null }, { turn: true, focusDetail: true });
      return;
    }
    if (t.dataset.back !== undefined) {
      const sel = state.selected;
      select(null);
      const pane = panes[mode];
      const row = sel && pane.querySelector(`[data-pick-kind="${sel.kind}"][data-pick-key="${sel.key}"]`);
      (row || pane.querySelector("[data-search]")).focus();
      return;
    }
    if (t.dataset.action) runAction(t.dataset.action, t.dataset.arg);
  }

  function renderList(mode) {
    const pane = panes[mode];
    if (!pane) return;
    const q = state.search[mode];
    const tree = pane.querySelector("[data-tree]");
    let html = "", shownRows = 0;
    if (mode === "live") {
      const rowsLive = renderLiveList(pane, tree, q);
      const emptyLive = pane.querySelector("[data-empty]");
      emptyLive.hidden = rowsLive > 0 || !live;
      if (!rowsLive && live) emptyLive.textContent = q ? `Nothing matches “${q}”.` : "Waiting for the first results…";
      return;
    }
    if (mode === "atlas") {
      const groups = [["frontal", "Frontal lobe"], ["parietal", "Parietal lobe"], ["temporal", "Temporal lobe"], ["occipital", "Occipital lobe"],
        ["limbic", "Limbic (cingulate)"], ["cerebellum", "Cerebellum"], ["brainstem", "Brainstem"]];
      groups.forEach(([lobe, label]) => {
        const keys = regionKeys.filter((k) => DATA.atlas.regions[k].lobe === lobe && k !== "medial_wall");
        const rows = keys.filter((k) => match(q, regionName(k), label));
        if (!rows.length) return;
        shownRows += rows.length;
        const color = DATA.atlas.lobes[lobe] ? DATA.atlas.lobes[lobe].color : DATA.atlas.regions[keys[0]].color;
        const allShown = keys.every((k) => !state.hidden.has(k));
        const single = keys.length === 1;
        const open = !state.collapsed.has(lobe) || !!q;
        if (single) {
          const k = keys[0];
          html += `<li class="tree__group"><div class="tree__head${state.hidden.has(k) ? " is-hidden" : ""}${itemSelected("region", k) ? " is-selected" : ""}"><span class="tree__fold" aria-hidden="true" style="visibility:hidden"></span><span class="tree__swatch" style="--c:${DATA.atlas.regions[k].color}"></span><button type="button" class="tree__name" data-pick-kind="region" data-pick-key="${k}">${esc(regionName(k))}</button>${eyeButton(regionName(k), !state.hidden.has(k), `data-keys="${k}" data-label="${esc(regionName(k))}"`)}</div></li>`;
          return;
        }
        html += `<li class="tree__group"><div class="tree__head${allShown ? "" : " is-hidden"}">${foldButton(lobe, label, q)}<span class="tree__swatch" style="--c:${color}"></span><span class="tree__name" style="cursor:default">${esc(label)} <small>${keys.length}</small></span>${eyeButton(label, allShown, `data-keys="${keys.join(",")}" data-label="${esc(label)}"`)}</div>`;
        if (open) {
          html += `<ul>${rows.map((k) => `<li class="tree__row${state.hidden.has(k) ? " is-hidden" : ""}${itemSelected("region", k) ? " is-selected" : ""}"><span class="tree__swatch" style="--c:${DATA.atlas.regions[k].color}"></span><button type="button" class="tree__name" data-pick-kind="region" data-pick-key="${k}">${esc(regionName(k))}</button>${eyeButton(regionName(k), !state.hidden.has(k), `data-keys="${k}" data-label="${esc(regionName(k))}"`)}</li>`).join("")}</ul>`;
        }
        html += `</li>`;
      });
      const total = regionKeys.filter((k) => k !== "medial_wall").length;
      const shown = regionKeys.filter((k) => k !== "medial_wall" && !state.hidden.has(k)).length;
      pane.querySelector("[data-list-note]").textContent = shown === total ? `${total} regions` : `${shown} of ${total} regions shown`;
      pane.querySelector("[data-show-all]").hidden = shown === total;
    } else if (mode === "eeg") {
      const band = state.band;
      const row = (ch) => {
        const v = channelValue(ch, state.group, band);
        const h = channelValue(ch, "healthy", band);
        const a = channelValue(ch, "ad", band);
        const ref = state.group === "custom" ? pctChange(v, h) : pctChange(a, h);
        const c = eegColor(v);
        const region = regionName(electrodes[ch].region);
        return `<li class="tree__row${itemSelected("electrode", ch) ? " is-selected" : ""}"><span class="tree__swatch tree__swatch--dot${c ? "" : " tree__swatch--empty"}" style="${c ? `--c:${css(c)}` : ""}"></span><button type="button" class="tree__name" data-pick-kind="electrode" data-pick-key="${ch}">${ch} <small>${esc(region.replace(/ (gyrus|lobule|cortex)$/i, ""))}</small></button><span class="tree__value">${v === null ? "–" : v.toFixed(3)}</span><span class="tree__delta${ref === null ? "" : ref >= 0 ? " is-up" : " is-down"}">${ref === null ? "" : pctText(ref)}</span></li>`;
      };
      const inQ = (ch) => match(q, ch, regionName(electrodes[ch].region));
      if (state.sort === "value") {
        const list = montage.filter(inQ).sort((x, y) => {
          const vx = channelValue(x, state.group, band), vy = channelValue(y, state.group, band);
          if (vx === null) return vy === null ? 0 : 1;
          if (vy === null) return -1;
          return vy - vx;
        });
        shownRows = list.length;
        html = list.map(row).join("");
        tree.classList.add("tree--flat");
      } else {
        tree.classList.remove("tree--flat");
        EEG_AREAS.forEach(([area, chans]) => {
          const rows = chans.filter((ch) => inQ(ch) || match(q, area));
          if (!rows.length) return;
          shownRows += rows.length;
          const open = !state.collapsed.has("eeg-" + area) || !!q;
          html += `<li class="tree__group"><div class="tree__head">${foldButton("eeg-" + area, area, q)}<span class="tree__name" style="cursor:default">${area} <small>${chans.length}</small></span></div>${open ? `<ul>${rows.map(row).join("")}</ul>` : ""}</li>`;
        });
      }
      const withData = montage.filter((ch) => channelValue(ch, state.group, band) !== null).length;
      pane.querySelector("[data-list-note]").textContent = `${withData} of 24 channels have values`;
      pane.querySelector("[data-col-v]").textContent = BANDS[band].name;
      pane.querySelector(".tree__cols .c-d").textContent = state.group === "custom" ? "You vs HC" : "AD vs HC";
      renderEegSummary();
    } else {
      RF_GROUPS.forEach(([label, keys]) => {
        const rows = keys.filter((k) => match(q, TISSUES[k].name, TISSUES[k].long, label));
        if (!rows.length) return;
        shownRows += rows.length;
        const open = !state.collapsed.has("rf-" + label) || !!q;
        html += `<li class="tree__group"><div class="tree__head">${foldButton("rf-" + label, label, q)}<span class="tree__name" style="cursor:default">${label} <small>${keys.length}</small></span></div>`;
        if (open) {
          html += `<ul>${rows.map((k) => {
            const tv = tissueValues(k, state.stage);
            const v = tv.values[state.prop], n0 = tv.normal[state.prop];
            const p = pctChange(v, n0);
            const tag = TISSUES[k].kind === "lobe" && tv.on ? `<span class="tree__tag">AD</span>` : "";
            return `<li class="tree__row${itemSelected("tissue", k) ? " is-selected" : ""}"><span class="tree__swatch" style="--c:${css(tissueRgb(k))}"></span><button type="button" class="tree__name" data-pick-kind="tissue" data-pick-key="${k}">${esc(TISSUES[k].name)}</button>${tag}<span class="tree__value">${fmt(v, PROPS[state.prop].digits)}</span><span class="tree__delta${p && Math.abs(p) >= 0.5 ? (p > 0 ? " is-up" : " is-down") : ""}">${p !== null && Math.abs(p) >= 0.5 ? pctText(p) : "–"}</span></li>`;
          }).join("")}</ul>`;
        }
        html += `</li>`;
      });
      const ant = Object.keys(antennas).filter((k) => match(q, antennas[k].name, "antenna " + k, regionName(antennas[k].region), "antennas"));
      if (ant.length) {
        shownRows += ant.length;
        const open = !state.collapsed.has("rf-ant") || !!q;
        html += `<li class="tree__group"><div class="tree__head">${foldButton("rf-ant", "Antennas", q)}<span class="tree__name" style="cursor:default">Antennas <small>8</small></span></div>${open ? `<ul>${ant.map((k) => `<li class="tree__row${itemSelected("antenna", k) ? " is-selected" : ""}"><span class="tree__swatch" style="--c:#1e1c20"></span><button type="button" class="tree__name" data-pick-kind="antenna" data-pick-key="${k}">${k} · ${esc(cap1(antennas[k].name))} <small>${esc(regionName(antennas[k].region).replace(/ (gyrus|lobule|cortex)$/i, ""))}</small></button></li>`).join("")}</ul>` : ""}</li>`;
      }
      pane.querySelector("[data-list-note]").textContent = `${STAGE_NAMES[state.stage]} stage, 3.5 GHz`;
      pane.querySelector("[data-col-v]").textContent = PROPS[state.prop].short + (PROPS[state.prop].unit ? ` (${PROPS[state.prop].unit.trim()})` : "");
      renderRfSummary();
    }
    tree.innerHTML = html;
    const empty = pane.querySelector("[data-empty]");
    empty.hidden = shownRows > 0;
    if (!shownRows) empty.textContent = `Nothing matches “${q}”. Try another spelling or a shorter word.`;
  }

  function renderEegSummary() {
    const el = panes.eeg.querySelector("[data-summary]");
    const b = state.band, B = BANDS[b];
    const avg = DATA.eeg.average_19ch;
    if (state.group === "custom") {
      const vals = montage.map((n) => channelValue(n, "custom", b)).filter((v) => v !== null);
      const mean = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
      el.innerHTML = `<h3>Your recording · ${B.name}, ${B.hz}</h3><p>Mean over ${vals.length} channels: ${fmt(mean, 3)}, against ${avg.healthy[b][0].toFixed(3)} in healthy controls and ${avg.ad[b][0].toFixed(3)} in Alzheimer’s disease.</p><p class="meta">Values from the file you loaded; they stay in this browser.</p>`;
      return;
    }
    const h = avg.healthy[b][0], a = avg.ad[b][0];
    const stat = DATA.eeg.stats_ad_vs_healthy[b].replace(/'/g, "’");
    el.innerHTML = b === "beta"
      ? `<h3>${GROUPS[state.group]} · Beta, 13–30 Hz</h3><p>Per-channel beta values were not published, so the map is grey. The 19-channel mean is ${h.toFixed(3)} in healthy controls and ${a.toFixed(3)} in Alzheimer’s disease, with ${stat}.</p>`
      : `<h3>${GROUPS[state.group]} · ${B.name}, ${B.hz}</h3><p>19-channel mean: ${a.toFixed(3)} in Alzheimer’s disease against ${h.toFixed(3)} in healthy controls (${pctText(pctChange(a, h))}). ${B.name} is ${stat}.</p><p class="meta">Group means from ${DATA.eeg.groups.healthy.n} healthy older adults and ${DATA.eeg.groups.ad.n} people with Alzheimer’s disease, resting with eyes closed (OpenNeuro ds004504).</p>`;
  }
  function renderRfSummary() {
    const el = panes.em.querySelector("[data-summary]");
    const s = state.stage;
    const aff = (DATA.em.affected_regions[s] || []).filter((x) => LOBES4.includes(x));
    const gm = DATA.em.stages.grey_matter[s];
    const list = aff.length > 1 ? aff.slice(0, -1).join(", ") + " and " + aff[aff.length - 1] : aff.join("");
    el.innerHTML = `<h3>${STAGE_NAMES[s]} stage · 3.5 GHz</h3><p>${s === "normal"
      ? "No tissue is affected yet: every value is the healthy IT’IS value."
      : `The hippocampus and the grey matter of the ${list} lobes are affected: grey matter has ε<sub>r</sub> ${fmt(gm.eps_r, 1)} and σ ${fmt(gm.sigma, 2)}&nbsp;S/m, against 47.3 and 2.64&nbsp;S/m when healthy. White matter and CSF change across the whole head.`}</p>
      <p><button type="button" class="pane__link" data-action="section" data-arg="coronal:-24">Section through the hippocampi</button> · <button type="button" class="pane__link" data-action="section" data-arg="axial:22">Section at the antenna ring</button></p>`;
    const sim = panes.em.querySelector("[data-sim]");
    if (sim && !sim.dataset.done) {
      const r = DATA.em.results_moderate;
      const rows = [["Skin and skull", r.field_change_antenna_F_dB.skin_and_skull], ["CSF", r.field_change_antenna_F_dB.csf], ["Grey matter", r.field_change_antenna_F_dB.grey_matter], ["White matter", r.field_change_antenna_F_dB.white_matter], ["Deep grey matter", r.field_change_antenna_F_dB.deep_grey_matter]];
      const num = (s2) => { const m = String(s2).match(/-?\d+(\.\d+)?/); return m ? Math.abs(parseFloat(m[0])) : 0; };
      sim.innerHTML = `<h3>Simulation, moderate stage</h3><p>How much the field from antenna F changed in each tissue of the team’s CST head, against a healthy head.</p>
        <div class="atlas__chart" role="img" aria-label="${rows.map(([l, v]) => `${l}: ${v} dB`).join("; ")}">${rows.map(([l, v]) => `<div class="atlas__chart-row"><span class="atlas__chart-label">${l}</span><span class="atlas__chart-bars"><span class="atlas__bar atlas__bar--db" style="--w:${(num(v) / 22) * 66}%"><b>${minus(String(v).replace("about ", "≈ ").replace("under ", "&lt; "))} dB</b></span></span></div>`).join("")}</div>
        <p>${cap1(r.solver_vs_cst_healthy)} between the team’s solver and CST. From the S-parameters alone, the inversion estimated the ${r.inversion_estimate.replace(/^CSF level/, "CSF level at")}; the combined field map had a ${r.composite_map_error}.</p>`;
      sim.dataset.done = "1";
    }
  }

  /* -------------------------------------------------------------- details */
  function bars(rows, max, key) {
    return `<div class="atlas__chart" role="img" aria-label="${esc(rows.map((r) => `${r.label}: ${r.parts.map((p) => `${p.name} ${fmt(p.v, 3)}`).join(", ")}`).join("; "))}">
      ${rows.map((r) => `<div class="atlas__chart-row"><span class="atlas__chart-label">${r.label}</span><span class="atlas__chart-bars">${r.parts.map((p) => `<span class="atlas__bar atlas__bar--${p.cls}${p.current ? " is-current" : ""}" style="--w:${p.v === null ? 0 : Math.min(74, (p.v / max) * 74)}%"><b>${p.text || fmt(p.v, 3)}</b></span>`).join("")}</span></div>`).join("")}
      ${key ? `<p class="atlas__chart-key">${key.map(([cls, l]) => `<span><i class="atlas__swatch atlas__bar--${cls}"></i>${l}</span>`).join("")}</p>` : ""}
    </div>`;
  }
  const back = (label) => `<button type="button" class="detail__back" data-back>${label}</button>`;
  const action = (label, act, arg, pressed) => `<button type="button" class="detail__action" data-action="${act}"${arg !== undefined ? ` data-arg="${arg}"` : ""}${pressed !== undefined ? ` aria-pressed="${pressed}"` : ""}>${label}</button>`;
  const facts = (rows) => `<dl class="detail__facts">${rows.filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;

  function regionDetail(sel) {
    const key = sel.key;
    const reg = DATA.atlas.regions[key];
    const side = sel.side && sel.side !== "mid" ? sel.side : null;
    const over = electrodesOver(key, side);
    const ants = antennasOver(key);
    const isolated = state.hidden.size > 0 && regionKeys.every((k) => k === key || k === "medial_wall" || state.hidden.has(k)) && !state.hidden.has(key);
    let html = back(state.mode === "atlas" ? "All regions" : state.mode === "em" ? "All tissues" : "All channels");
    html += `<h3 class="detail__title" tabindex="-1">${esc(reg.name)}</h3><p class="detail__sub">${side ? cap1(side) + " hemisphere · " : ""}${esc(lobeName(key))}${sel.cut ? " · on the cut face" : ""}</p>`;
    if (state.mode === "atlas") {
      html += `<div class="detail__actions">${isolated ? action("Show all regions", "show-all") : action("Isolate", "isolate", key)}${action(state.hidden.has(key) ? "Show" : "Hide", "toggle-hide", key)}${key === "hippocampus" ? action("Section through it", "section", "coronal:-24") : ""}</div>`;
    }
    html += `<p class="detail__p">${esc(reg.note)}</p>`;
    html += facts([
      ["Lobe", esc(lobeName(key))],
      over.length ? [`Electrode${over.length > 1 ? "s" : ""} above`, over.map((n) => `<button type="button" class="pane__link" data-action="open-electrode" data-arg="${n}">${n}</button>`).join(", ")] : null,
      ants.length ? [`Antenna${ants.length > 1 ? "s" : ""} above`, ants.map((k) => `${k} (${esc(antennas[k].name)})`).join(", ")] : null,
    ]);
    if (state.mode === "live" && sel.point && LIVE_MAPS[state.liveMap].eeg) {
      const lb = LIVE_MAPS[state.liveMap].eeg;
      const v = liveEegAt(sel.point, lb);
      html += `<h4 class="detail__h">This patient’s map at this point</h4><p class="detail__p">${LIVE_MAPS[state.liveMap].long}: ${v === null ? "no value here" : v.toFixed(3)}.</p>`;
    }
    if (state.mode === "eeg") {
      if (sel.point) {
        const v = eegAt(sel.point, state.group, state.band);
        const near = nearestElectrodes(sel.point, 2);
        html += `<h4 class="detail__h">The map at this point</h4><p class="detail__p">${BANDS[state.band].name}: ${v === null ? "no value (too far from an electrode with data)" : v.toFixed(3)}. Nearest electrodes: ${near.map((e) => `<button type="button" class="pane__link" data-action="open-electrode" data-arg="${e.n}">${e.n}</button> (${e.d.toFixed(0)} mm)`).join(", ")}.</p>`;
      }
    }
    const tissue = regionTissue(key, 0);
    if (tissue) {
      const tv = tissueValues(tissue, state.stage);
      const from = affectedFrom(TISSUES[tissue].lobe);
      html += `<h4 class="detail__h">At 3.5 GHz</h4><p class="detail__p">${state.mode === "em" ? `${STAGE_NAMES[state.stage]} stage: ${tv.on ? "affected" : "not yet affected"}. ` : ""}${key === "hippocampus" ? "Hippocampus" : "Its grey matter"} is affected from the ${from ? from : "–"} stage. ${state.mode === "em" ? `Now ε<sub>r</sub> ${fmt(tv.values.eps_r, 1)}, σ ${fmt(tv.values.sigma, 2)}&nbsp;S/m, tan&nbsp;δ ${fmt(tv.values.tan_delta, 3)}.` : ""}</p>`;
      if (state.mode !== "em") html += `<p class="detail__p"><button type="button" class="pane__link" data-action="open-tissue" data-arg="${tissue}">Open in RF analysis</button></p>`;
    } else if (state.mode === "em") {
      html += `<p class="detail__meta">Not part of the tissue groups in the microwave model.</p>`;
    }
    return html;
  }

  function electrodeDetail(sel) {
    const ch = sel.key;
    const e = electrodes[ch];
    const c = eegChannels[ch];
    let html = back(state.mode === "eeg" ? "All channels" : "All regions");
    html += `<h3 class="detail__title" tabindex="-1">${ch}</h3><p class="detail__sub">EEG electrode over the ${esc(regionName(e.region).toLowerCase())}</p>`;
    if (c) {
      const rows = ["delta", "theta", "alpha"].map((b) => ({
        label: BANDS[b].name,
        parts: [{ name: "healthy", v: c.healthy[b], cls: "healthy", current: b === state.band && state.group === "healthy" },
          { name: "Alzheimer’s", v: c.ad[b], cls: "ad", current: b === state.band && state.group === "ad" }]
          .concat(state.custom && state.custom[ch] && typeof state.custom[ch][b] === "number" ? [{ name: "yours", v: state.custom[ch][b], cls: "you", current: b === state.band && state.group === "custom" }] : []),
      }));
      html += `<h4 class="detail__h">Relative band power</h4>` + bars(rows, 0.6, [["healthy", "Healthy controls"], ["ad", "Alzheimer’s disease"]].concat(state.custom && state.custom[ch] ? [["you", "Your file"]] : []));
      const b = state.band === "beta" ? "alpha" : state.band;
      html += `<p class="detail__p">${BANDS[b].name} at ${ch}: ${fmt(c.ad[b], 3)} in Alzheimer’s disease against ${fmt(c.healthy[b], 3)} in healthy controls (${pctText(pctChange(c.ad[b], c.healthy[b]))}).</p>
        <p class="detail__meta">Over all 19 channels, ${BANDS[b].name.toLowerCase()} is ${DATA.eeg.stats_ad_vs_healthy[b].replace(/'/g, "’")}.${state.band === "beta" ? " Per-channel beta values were not published." : ""}</p>`;
    } else {
      html += `<p class="detail__p">${ch} is one of the five Neuro-VISTA channels that the published 19-channel recordings do not include, so the map has no value here.</p>`;
      if (state.custom && state.custom[ch]) {
        const u = state.custom[ch];
        html += `<p class="detail__p">Your file: ${["delta", "theta", "alpha", "beta"].map((k) => `${BANDS[k].name.toLowerCase()} ${fmt(u[k], 3)}`).join(", ")}.</p>`;
      }
    }
    html += facts([["Cortex under it", `<button type="button" class="pane__link" data-action="open-region" data-arg="${e.region}">${esc(regionName(e.region))}</button>`], ["Lobe", esc(lobeName(e.region))]]);
    html += `<p class="detail__meta">${esc(regionName(e.region))}: ${esc(DATA.atlas.regions[e.region].note)}</p>`;
    return html;
  }

  function tissueDetail(sel) {
    const k = sel.key;
    const T = TISSUES[k];
    const tv = tissueValues(k, state.stage);
    const from = T.kind === "lobe" ? affectedFrom(T.lobe) : null;
    let html = back("All tissues");
    html += `<h3 class="detail__title" tabindex="-1">${esc(T.long)}</h3><p class="detail__sub">${T.kind === "head" ? "Does not change with the disease in the model" : T.kind === "whole" ? "Changes across the whole head from the mild stage" : `Affected from the ${from} stage${tv.on ? " · affected now" : ""}`}</p>`;
    const [plane, pos] = TISSUE_CUTS[k];
    html += `<div class="detail__actions">${action("Section through it", "section", `${plane}:${pos}`)}</div>`;
    html += facts([
      ["Permittivity ε<sub>r</sub>", `${fmt(tv.values.eps_r, 1)}${pctBadge(tv.values.eps_r, tv.normal.eps_r)}`],
      ["Conductivity σ", `${fmt(tv.values.sigma, 2)} S/m${pctBadge(tv.values.sigma, tv.normal.sigma)}`],
      ["Loss tangent tan δ", `${fmt(tv.values.tan_delta, 3)}${pctBadge(tv.values.tan_delta, tv.normal.tan_delta)}`],
    ]);
    if (T.kind !== "head") {
      const P = PROPS[state.prop];
      const rows = STAGES.map((s) => {
        const v = tissueValues(k, s).values[state.prop];
        return { label: STAGE_NAMES[s], parts: [{ name: s, v, cls: "rf", current: s === state.stage, text: propText(v, state.prop) }] };
      });
      html += `<h4 class="detail__h">${P.name} by stage</h4>` + bars(rows, P.max);
    }
    html += `<p class="detail__meta">${T.kind === "head" ? esc(DATA.em.healthy_source) : esc(DATA.em.stage_source)}</p>`;
    return html;
  }
  function pctBadge(v, n0) {
    const p = pctChange(v, n0);
    return p === null || Math.abs(p) < 0.5 ? "" : ` <small style="color:var(--muted);font-weight:600">(${pctText(p)})</small>`;
  }

  function antennaDetail(sel) {
    const a = antennas[sel.key];
    const res = DATA.em.results_moderate;
    let html = back("All tissues");
    html += `<h3 class="detail__title" tabindex="-1">Antenna ${sel.key}</h3><p class="detail__sub">${esc(cap1(a.name))} · on the scalp over the ${esc(regionName(a.region).toLowerCase())}</p>`;
    html += `<p class="detail__p">Each of the eight antennas transmits in turn at 3.5&nbsp;GHz and all eight record, giving 36 independent S-parameters.</p>`;
    if (a.name === "F") {
      html += `<p class="detail__p">In the team’s CST model of a moderate-stage head, antenna F’s field changed by ${minus(res.field_change_antenna_F_dB.grey_matter)} dB in grey matter, ${minus(res.field_change_antenna_F_dB.white_matter)} dB in white matter and ${minus(res.field_change_antenna_F_dB.deep_grey_matter)} dB in deep grey matter; skin and skull stayed near 0 dB.</p>`;
    }
    html += `<p class="detail__meta">All eight antennas together: the inversion from S-parameters estimated the CSF level at 2.4 on a 0–3 scale for a head built at 2 (moderate), and the field map matched CST with a median error under 2&nbsp;dB in every tissue layer.</p>`;
    return html;
  }

  function renderDetail(keepScroll) {
    Object.entries(panes).forEach(([mode, pane]) => {
      const list = pane.querySelector("[data-list]");
      const det = pane.querySelector("[data-detail]");
      if (!list || !det) return;
      const sel = mode === state.mode ? state.selected : null;
      if (!sel) { det.hidden = true; det.innerHTML = ""; list.hidden = false; return; }
      let html = "";
      if (mode === "live" && sel.kind === "electrode") html = liveChannelDetail(sel);
      else if (mode === "live" && sel.kind === "antenna") html = liveAntennaDetail(sel);
      else if (sel.kind === "region") html = regionDetail(sel);
      else if (sel.kind === "electrode") html = electrodeDetail(sel);
      else if (sel.kind === "tissue") html = tissueDetail(sel);
      else if (sel.kind === "antenna") html = antennaDetail(sel);
      det.innerHTML = html;
      det.hidden = false;
      list.hidden = true;
      if (!keepScroll) pane.scrollTop = 0;
    });
  }

  function runAction(act, arg) {
    touch();
    if (act === "isolate") {
      state.hidden = new Set(regionKeys.filter((k) => k !== arg));
      afterVisibility();
      say(`${regionName(arg)} isolated. “Show all regions” brings the rest back.`);
    } else if (act === "show-all") {
      state.hidden.clear();
      afterVisibility();
      say("All regions shown.");
    } else if (act === "toggle-hide") {
      if (state.hidden.has(arg)) state.hidden.delete(arg); else state.hidden.add(arg);
      afterVisibility();
    } else if (act === "section") {
      const [plane, pos] = arg.split(":");
      sectionThrough(plane, Number(pos));
    } else if (act === "open-electrode") {
      setMode("eeg");
      select({ kind: "electrode", key: arg }, { turn: true, focusDetail: true });
    } else if (act === "open-region") {
      const from = state.selected && state.selected.kind === "electrode" ? electrodes[state.selected.key] : null;
      select({ kind: "region", key: arg, side: from && !/z$/.test(state.selected.key) ? (from.side === "R" ? "right" : "left") : null }, { turn: true, focusDetail: true });
    } else if (act === "open-tissue") {
      setMode("em");
      select({ kind: "tissue", key: arg }, { focusDetail: true });
    }
  }


  /* ------------------------------------------------------------ live test */
  // A patient's own signals: EEG and S-parameters from the NV 01 (USB), a local
  // app (WebSocket), recorded files or the demo, analysed in this browser.
  const LV = window.NV_LIVE || null;
  let live = null, liveLink = null, liveTick = 0, liveScopeTimer = 0, liveSource = null, liveRegionAvg = null, liveRegionAcc = null;
  let liveModel = null, liveModelFrame = -1;
  // a team's own inversion, if the page defines one: it receives the latest
  // S-parameters and the baseline, and returns a value per atlas region
  function runModel() {
    const fn = window.NV_LIVE_RF_MODEL;
    const sel = $('[data-pick="liveMap"]');
    if (typeof fn === "function" && sel && !sel.querySelector('option[value="rf_m"]')) {
      const o = document.createElement("option");
      o.value = "rf_m";
      o.textContent = (fn.label || "Your RF model") + " (RF)";
      const grp = sel.querySelector('optgroup[label="RF"]') || sel;
      grp.appendChild(o);
    }
    if (typeof fn !== "function" || !live || !live.rf || live.sFrames === liveModelFrame) return;
    liveModelFrame = live.sFrames;
    try {
      const out = fn({ f_ghz: Array.from(live.rf.f), ports: live.rf.n, mag_db: live.rf.mag.map((m) => Array.from(m)), baseline_db: live.baseline.mag.map((m) => Array.from(m)), regions: regionKeys.slice() });
      if (out && out.regions && typeof out.min === "number" && typeof out.max === "number") liveModel = out;
    } catch (err) {
      setLiveState("warn", `The RF model failed: ${err.message || err}`);
    }
  }
  const LIVE_SOURCES = { serial: "NV 01 over USB", socket: "local app", files: "recorded files", demo: "demo signals" };
  const antennaKeys = Object.keys(antennas);
  const SCOPE = ["Fp1", "Fz", "Cz", "Pz", "O1", "O2"];
  const LOBE_FILTER = [["frontal", "Frontal"], ["parietal", "Parietal"], ["temporal", "Temporal"], ["occipital", "Occipital"], ["limbic", "Cingulate"], ["cerebellum", "Cerebellum"], ["brainstem", "Brainstem"]];

  function liveValue(ch, band) {
    const p = live && live.eeg && live.eeg.per[ch];
    if (!p || typeof p.alpha !== "number" || p.quality.level === "flat") return null;
    if (band === "tar") return p.alpha > 1e-6 ? p.theta / p.alpha : null;
    return typeof p[band] === "number" ? p[band] : null;
  }
  function liveRange(map) {
    const Mp = LIVE_MAPS[map];
    return Mp.eeg === "tar" ? { min: Mp.min, max: Mp.max } : BANDS[Mp.eeg];
  }
  function liveMean(band) {
    const vals = montage.filter((n) => eegChannels[n]).map((n) => liveValue(n, band)).filter((v) => v !== null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  }
  function refMean(group, band) {
    const avg = DATA.eeg.average_19ch[group];
    return band === "tar" ? avg.theta[0] / avg.alpha[0] : avg[band][0];
  }
  function refChannel(ch, group, band) {
    const c = eegChannels[ch];
    if (!c) return null;
    if (band === "tar") return c[group].alpha ? c[group].theta / c[group].alpha : null;
    return band === "beta" ? null : c[group][band];
  }
  // 0 at the healthy group mean, 1 at the Alzheimer's group mean
  function between(v, h, a) {
    if (v === null || h === null || a === null || h === a) return null;
    return (v - h) / (a - h);
  }
  function rfRange(Mp) {
    if (Mp.model) return { min: liveModel ? liveModel.min : 0, max: liveModel ? liveModel.max : 1, unit: liveModel && liveModel.unit ? liveModel.unit : "" };
    if (Mp.rf === "r" && live && live.rf && !live.rf.sweep) return { min: -3, max: 3, unit: "dB" };
    return { min: Mp.min, max: Mp.max, unit: Mp.unit };
  }
  // change at one antenna since the baseline: resonance shift with a sweep, |Sii| at f0 without one
  function antennaChange(i) {
    const rf = live && live.rf, base = live && live.baseline;
    if (!rf || !base || i >= rf.n) return null;
    if (rf.sweep && rf.res[i] !== null && base.res[i] !== null) {
      const v = (rf.res[i] - base.res[i]) * 1000;
      return { value: v, text: `resonance ${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)} MHz` };
    }
    const v = rf.at[i * rf.n + i] - base.at[i * rf.n + i];
    return { value: v, text: `|S${i + 1}${i + 1}| ${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(2)} dB` };
  }
  function pathChange(i, j) {
    const rf = live && live.rf, base = live && live.baseline;
    if (!rf || !base || i >= rf.n || j >= rf.n) return null;
    return ((rf.at[i * rf.n + j] - base.at[i * rf.n + j]) + (rf.at[j * rf.n + i] - base.at[j * rf.n + i])) / 2;
  }
  function rfTerms(kind) {
    const rf = live && live.rf;
    if (!rf || !live.baseline) return [];
    const n = Math.min(rf.n, antennaKeys.length);
    const pos = antennaKeys.slice(0, n).map((k) => antennas[k].scalp);
    const terms = [];
    if (kind === "r") {
      for (let i = 0; i < n; i++) { const d = antennaChange(i); if (d) terms.push({ a: pos[i], v: d.value, s: 30 }); }
    } else {
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const ab = sub3(pos[j], pos[i]);
        terms.push({ a: pos[i], ab, ab2: dot3(ab, ab), v: pathChange(i, j), s: 20 });
      }
    }
    return terms;
  }
  // Each change is spread over the cortex near its antenna (reflection) or near
  // the straight path between two antennas (transmission), with Gaussian
  // weights. It shows where the signals changed, not tissue properties.
  function rfAt(x, y, z, terms) {
    let s = 0, ws = 0;
    for (let k = 0; k < terms.length; k++) {
      const t = terms[k];
      let dx = x - t.a[0], dy = y - t.a[1], dz = z - t.a[2];
      if (t.ab) {
        let u = (dx * t.ab[0] + dy * t.ab[1] + dz * t.ab[2]) / t.ab2;
        u = u < 0 ? 0 : u > 1 ? 1 : u;
        dx -= u * t.ab[0]; dy -= u * t.ab[1]; dz -= u * t.ab[2];
      }
      const w = Math.exp(-(dx * dx + dy * dy + dz * dz) / (2 * t.s * t.s));
      s += w * t.v; ws += w;
    }
    return ws > 0.02 ? s / ws : NaN;
  }
  function rfVertexValues(mesh, kind) {
    const out = new Float32Array(mesh.n).fill(NaN);
    const terms = rfTerms(kind);
    if (!terms.length) return out;
    const m = mesh.mni;
    for (let i = 0; i < mesh.n; i++) {
      const v = rfAt(m[i * 3], m[i * 3 + 1], m[i * 3 + 2], terms);
      out[i] = v;
      if (liveRegionAcc && !Number.isNaN(v)) {
        const key = regionKeys[mesh.region[i]];
        const a = liveRegionAcc[key] || (liveRegionAcc[key] = [0, 0]);
        a[0] += v; a[1]++;
      }
    }
    return out;
  }
  function liveEegAt(mni, band) {
    let s = 0, ws = 0, dmin = Infinity;
    montage.forEach((n) => {
      const p = electrodes[n].cortex;
      const d = Math.hypot(mni[0] - p[0], mni[1] - p[1], mni[2] - p[2]);
      dmin = Math.min(dmin, d);
      const v = liveValue(n, band);
      if (v === null) return;
      const w = Math.exp(-(d * d) / 576);
      s += w * v; ws += w;
    });
    return ws < 1e-9 || dmin > 48 ? null : s / ws;
  }

  const fmtDur = (sec) => (sec >= 90 ? `${Math.round(sec / 60)} min` : `${Math.round(sec)} s`);
  function setLiveState(kind, text) {
    const st = panes.live && panes.live.querySelector("[data-live-state]");
    if (st) st.textContent = text;
    root.dataset.live = kind;
  }
  function syncLiveControls() {
    if (!panes.live) return;
    const has = !!(live && (live.eeg || live.rf || live.fs));
    const q = (sel) => panes.live.querySelector(sel);
    q("[data-live-stop]").disabled = !live;
    q("[data-live-report]").disabled = !has;
    q("[data-live-baseline]").disabled = !(live && live.rf);
    const who = $("[data-live-who]");
    if (who) who.textContent = state.patient ? state.patient : live ? (liveSource === "demo" ? "Demo signals" : "Not named") : "No signals yet";
    const tab = $('[data-tab="live"]');
    if (tab) tab.classList.toggle("is-on", !!liveLink);
  }
  function beginSession(source) {
    endSession(false);
    live = LV ? new LV.Session() : null;
    liveSource = source;
    liveRegionAvg = null;
    if (state.mode !== "live") setMode("live");
    clearInterval(liveTick);
    clearInterval(liveScopeTimer);
    if (source !== "files") {
      liveTick = setInterval(liveStep, 1000);
      liveScopeTimer = setInterval(drawScope, 100);
    }
    syncLiveControls();
  }
  function endSession(clear) {
    if (liveLink) {
      const link = liveLink;
      liveLink = null;
      Promise.resolve().then(() => link.stop()).catch(() => {});
    }
    clearInterval(liveTick);
    clearInterval(liveScopeTimer);
    if (clear) {
      live = null;
      liveSource = null;
      liveRegionAvg = null;
      state.patient = "";
      const input = panes.live && panes.live.querySelector("[data-live-patient]");
      if (input) input.value = "";
      setLiveState("idle", "Cleared: nothing from the session is kept.");
      if (state.mode === "live" && state.selected) state.selected = null;
      afterLive();
    }
    syncLiveControls();
  }
  function onLiveMessage(msg) {
    if (live) live.handle(msg);
  }
  function onLiveState(kind, text) {
    setLiveState(kind, text);
    if (kind === "error" || kind === "closed") { liveLink = null; syncLiveControls(); }
  }
  function liveStep() {
    if (!live) return;
    if (live.dirty) live.computeEEG();
    afterLive();
  }
  function aiContext(force) {
    return { panel: panes.live ? panes.live.querySelector("[data-ai]") : null, patient: state.patient || null,
             source: LIVE_SOURCES[liveSource] || null, linked: !!liveLink, force: !!force };
  }
  function aiUpdate(force) {
    const AI = window.NV_AI;
    if (!AI || !panes.live) return;
    AI._session = () => live;
    AI._ctx = () => aiContext(false);
    try { AI.update(live, aiContext(force)); } catch (err) { /* the engine restarts itself */ }
  }
  function afterLive() {
    aiUpdate(false);
    runModel();
    renderList("live");
    syncControls();
    if (state.mode === "live") {
      setLegend();
      paintMarkers();
      renderCaption();
      updateCount();
      if (gl && meshes) { refreshData(false); updateLut(); requestDraw(); }
      if (state.selected) renderDetail(true);
    }
    syncLiveControls();
    drawScope();
  }
  async function connectLive(kind) {
    touch();
    if (!LV) { setLiveState("error", "The live-test script did not load."); return; }
    if (kind === "socket") {
      const box = panes.live.querySelector("[data-live-socket]");
      box.hidden = false;
      box.querySelector("input").focus();
      return;
    }
    if (kind === "serial" && !LV.canSerial) {
      setLiveState("error", "This browser cannot open USB serial devices. Use Chrome or Edge on a computer, or connect through the local app.");
      return;
    }
    beginSession(kind);
    try {
      if (kind === "serial") {
        setLiveState("idle", "Choose the NV 01 in the browser’s list of devices…");
        liveLink = await LV.openSerial(onLiveMessage, onLiveState, 115200);
      } else if (kind === "demo") {
        const AI = window.NV_AI, sel = panes.live.querySelector("[data-live-demo]");
        const scenario = sel && !sel.hidden ? sel.value : null;
        const rfSource = AI && scenario && !AI.modelError() ? (t) => AI.demoSweep(scenario, t) : null;
        liveLink = LV.openDemo(onLiveMessage, onLiveState, antennaKeys.map((k) => antennas[k].scalp), rfSource);
      }
    } catch (err) {
      setLiveState("error", err && err.name === "NotFoundError" ? "No device was chosen." : (err && err.message) || "The connection failed.");
      clearInterval(liveTick);
      clearInterval(liveScopeTimer);
    }
    syncLiveControls();
  }
  function connectSocket() {
    const url = panes.live.querySelector("[data-live-url]").value.trim();
    if (!/^wss?:\/\/\S+$/i.test(url)) { setLiveState("error", "The address must start with ws:// or wss://, for example ws://localhost:8765."); return; }
    beginSession("socket");
    setLiveState("idle", `Connecting to ${url}…`);
    liveLink = LV.openSocket(url, onLiveMessage, onLiveState);
    syncLiveControls();
  }
  function bandpowerResults(obj) {
    const per = {};
    let big = false;
    Object.entries(obj).forEach(([ch, v]) => {
      const name = LV.channelName(ch);
      if (!name || !v || typeof v !== "object") return;
      per[name] = { quality: { level: "good", text: "Given in the file" }, rms: null };
      ["delta", "theta", "alpha", "beta"].forEach((b) => { if (typeof v[b] === "number") { per[name][b] = v[b]; if (v[b] > 1) big = true; } });
    });
    if (big) Object.values(per).forEach((v) => ["delta", "theta", "alpha", "beta"].forEach((b) => { if (typeof v[b] === "number") v[b] /= 100; }));
    return { per, fs: null, seconds: 0, live: false, format: "band powers" };
  }
  async function openLiveFiles(files) {
    touch();
    if (!LV) return;
    beginSession("files");
    setLiveState("idle", "Reading the files…");
    const notes = [];
    for (const f of Array.from(files)) {
      try {
        const r = await LV.readFile(f);
        if (r.kind === "eeg") {
          live.analyseRecording(r);
          notes.push(`${f.name}: ${r.channels.length} EEG channels at ${Math.round(r.channels[0].fs)} Hz, ${fmtDur(r.seconds)}`);
        } else if (r.kind === "sparams") {
          live.pushS(r);
          notes.push(`${f.name}: ${r.n}-port S-parameters, ${r.f.length} frequenc${r.f.length === 1 ? "y" : "ies"}${live.sFrames === 1 ? " (baseline)" : ""}`);
        } else if (r.kind === "eegfft") {
          live.pushFFT(r.msg);
          notes.push(`${f.name}: EEG spectra for ${live.eeg ? Object.keys(live.eeg.per).length : 0} channels`);
        } else if (r.kind === "bandpower") {
          live.eeg = bandpowerResults(r.eeg);
          notes.push(`${f.name}: band powers for ${Object.keys(live.eeg.per).length} channels`);
        }
      } catch (err) {
        notes.push(`${f.name}: ${err.message || "could not be read"}`);
      }
    }
    setLiveState("files", notes.join(" · ") || "No file was read.");
    afterLive();
  }
  function saveLiveReport() {
    if (!live) return;
    const per = {};
    if (live.eeg) Object.entries(live.eeg.per).forEach(([k, v]) => {
      per[k] = { delta: v.delta, theta: v.theta, alpha: v.alpha, beta: v.beta, quality: v.quality.level, rms_uV: v.rms === null ? null : +v.rms.toFixed(2) };
    });
    const means = {};
    ["delta", "theta", "alpha", "beta"].forEach((b) => { means[b] = liveMean(b); });
    const rf = live.rf ? {
      f0_ghz: +live.rf.f0.toFixed(4), ports: live.rf.n, sweeps: live.sFrames,
      reflection_db: Array.from({ length: live.rf.n }, (_, i) => +live.rf.at[i * live.rf.n + i].toFixed(2)),
      resonance_ghz: live.rf.res.map((v) => (v === null ? null : +v.toFixed(4))),
      change_since_baseline: Array.from({ length: live.rf.n }, (_, i) => { const d = antennaChange(i); return d ? d.text : null; }),
    } : null;
    const report = {
      generated: new Date().toISOString(),
      patient: state.patient || null,
      source: LIVE_SOURCES[liveSource] || null,
      note: "Neuro-VISTA live test, research use only. These results are not a diagnosis.",
      eeg: live.eeg ? {
        sampling_hz: live.eeg.fs, analysed_s: +(live.eeg.seconds || 0).toFixed(1),
        measure: "relative band power: share of 1–45 Hz power (Welch, 2 s Hann segments, half overlap)",
        channels: per, mean_19ch: means,
        reference_group_means: { healthy: DATA.eeg.average_19ch.healthy, alzheimers: DATA.eeg.average_19ch.ad, source: DATA.eeg.source },
      } : null,
      rf,
      ai: window.NV_AI && window.NV_AI.reportJSON ? window.NV_AI.reportJSON() : null,
    };
    const blob = new Blob([JSON.stringify(report, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    const tag = (state.patient || "session").replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 30);
    a.download = `neuro-vista-live-${tag}-${new Date().toISOString().slice(0, 10)}.json`;
    a.href = URL.createObjectURL(blob);
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    say(`Results saved as ${a.download}.`);
  }

  function drawScope() {
    const pane = panes.live;
    if (!pane || pane.hidden) return;
    const box = pane.querySelector("[data-live-signals]");
    const cv = pane.querySelector("[data-live-scope]");
    const ok = !!(live && live.fs && Object.keys(live.buffers).length);
    box.hidden = !ok;
    if (!ok) return;
    let names = SCOPE.filter((n) => live.buffers[n]);
    if (!names.length) names = Object.keys(live.buffers).slice(0, 6);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = cv.clientWidth || 300, h = cv.clientHeight || 140;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const lane = h / names.length, left = 34;
    g.font = '600 10px "DM Sans", Arial, sans-serif';
    g.textBaseline = "middle";
    names.forEach((name, k) => {
      const mid = lane * (k + 0.5);
      g.fillStyle = "#5f5862";
      g.fillText(name, 2, mid);
      const x = live.latest(name, 5);
      if (!x || x.length < 2) return;
      let mean = 0;
      for (let i = 0; i < x.length; i++) mean += x[i];
      mean /= x.length;
      const scale = (lane * 0.42) / 60;
      const step = Math.max(1, Math.floor(x.length / ((w - left) * 2)));
      g.strokeStyle = "#8a3b76";
      g.lineWidth = 1;
      g.beginPath();
      for (let i = 0; i < x.length; i += step) {
        const px = left + ((w - left) * i) / (x.length - 1);
        const py = mid - Math.max(-lane / 2, Math.min(lane / 2, (x[i] - mean) * scale));
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.stroke();
    });
    const q = pane.querySelector("[data-live-quality]");
    if (q && live.eeg) {
      q.innerHTML = montage.map((n) => {
        const p = live.eeg.per[n];
        const lvl = p ? p.quality.level : "none";
        return `<li class="q q--${lvl}" title="${n}: ${p ? esc(p.quality.text) + (p.rms !== null ? `, ${p.rms.toFixed(1)} µV` : "") : "not in the recording"}">${n}</li>`;
      }).join("");
    }
  }
  function renderLiveSummary() {
    const el = panes.live.querySelector("[data-summary]");
    if (!live || (!live.eeg && !live.rf)) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    let html = "";
    if (live.eeg) {
      const rows = ["delta", "theta", "alpha", "beta"].map((b) => ({
        label: BANDS[b].name,
        parts: [{ name: "patient", v: liveMean(b), cls: "you" }, { name: "healthy", v: refMean("healthy", b), cls: "healthy" }, { name: "Alzheimer’s", v: refMean("ad", b), cls: "ad" }],
      }));
      const per = Object.values(live.eeg.per);
      const good = per.filter((p) => p.quality.level === "good").length;
      const bad = montage.filter((n) => live.eeg.per[n] && live.eeg.per[n].quality.level !== "good");
      const theta = between(liveMean("theta"), refMean("healthy", "theta"), refMean("ad", "theta"));
      const alpha = between(liveMean("alpha"), refMean("healthy", "alpha"), refMean("ad", "alpha"));
      const where = (t) => (t === null ? "–" : t < 0.25 ? "near the healthy mean" : t > 0.75 ? "near the Alzheimer’s mean" : "between the two means");
      html += `<h3>EEG · ${live.eeg.live ? `last ${Math.round(live.eeg.seconds)} s` : live.eeg.seconds ? `whole recording, ${fmtDur(live.eeg.seconds)}` : "band powers from the file"}</h3>
        <p>Mean over the 19 channels of the published data, against the group means.</p>
        ${bars(rows, 0.6, [["you", "This patient"], ["healthy", "Healthy mean"], ["ad", "Alzheimer’s mean"]])}
        <p>Theta is ${where(theta)}; alpha is ${where(alpha)}.${per.length ? ` ${good} of ${per.length} channels have a good signal${bad.length ? ` (check ${bad.slice(0, 4).join(", ")}${bad.length > 4 ? "…" : ""})` : ""}.` : ""}</p>`;
    }
    if (live.rf) {
      const n = live.rf.n;
      let top = null;
      for (let i = 0; i < Math.min(n, 8); i++) { const d = antennaChange(i); if (d && (!top || Math.abs(d.value) > Math.abs(top.d.value))) top = { i, d }; }
      html += `<h3>S-parameters</h3><p>${live.sFrames} sweep${live.sFrames === 1 ? "" : "s"} from ${n} ports, read at ${live.rf.f0.toFixed(3)} GHz${live.sFrames > 1 && top ? `. Largest change since the baseline: antenna ${top.i + 1}, ${top.d.text}` : ". The first sweep is the baseline; changes appear from the next one"}.</p>`;
    }
    html += `<p class="meta">Group means from 29 healthy older adults and 36 people with Alzheimer’s disease (resting, eyes closed). One person’s values can fall anywhere in either group’s range, so these comparisons are not a diagnosis.</p>`;
    el.innerHTML = html;
  }
  function renderLiveList(pane, tree, q) {
    const Mp = LIVE_MAPS[state.liveMap];
    const band = Mp.eeg || "theta";
    let html = "", rows = 0;
    pane.querySelector("[data-live-cols]").hidden = !(live && live.eeg);
    pane.querySelector("[data-col-v]").textContent = LIVE_MAPS[band] ? LIVE_MAPS[band].name : BANDS[band].name;
    if (live && live.eeg) {
      EEG_AREAS.forEach(([area, chans]) => {
        const list = chans.filter((ch) => match(q, ch, regionName(electrodes[ch].region), area));
        if (!list.length) return;
        rows += list.length;
        const open = !state.collapsed.has("live-" + area) || !!q;
        html += `<li class="tree__group"><div class="tree__head">${foldButton("live-" + area, area, q)}<span class="tree__name" style="cursor:default">${area} <small>${chans.length}</small></span></div>${open ? `<ul>${list.map((ch) => {
          const p = live.eeg.per[ch];
          const v = liveValue(ch, band);
          const t = between(v, refChannel(ch, "healthy", band), refChannel(ch, "ad", band));
          return `<li class="tree__row${itemSelected("electrode", ch) ? " is-selected" : ""}"><span class="q-dot q--${p ? p.quality.level : "none"}" title="${p ? esc(p.quality.text) : "Not in the recording"}"></span><button type="button" class="tree__name" data-pick-kind="electrode" data-pick-key="${ch}">${ch} <small>${esc(regionName(electrodes[ch].region).replace(/ (gyrus|lobule|cortex)$/i, ""))}</small></button><span class="tree__value">${v === null ? "–" : v.toFixed(3)}</span><span class="tree__delta">${t === null ? "–" : minus(t.toFixed(1))}</span></li>`;
        }).join("")}</ul>` : ""}</li>`;
      });
    }
    if (live && live.rf) {
      const n = Math.min(live.rf.n, 8);
      const list = antennaKeys.slice(0, n).filter((k) => match(q, antennas[k].name, "antenna " + k, "antennas"));
      if (list.length) {
        rows += list.length;
        const open = !state.collapsed.has("live-ant") || !!q;
        html += `<li class="tree__group"><div class="tree__head">${foldButton("live-ant", "Antennas", q)}<span class="tree__name" style="cursor:default">Antennas <small>${n}</small></span></div>${open ? `<ul>${list.map((k) => {
          const d = antennaChange(Number(k) - 1);
          const R = rfRange(LIVE_MAPS.rf_r);
          return `<li class="tree__row${itemSelected("antenna", k) ? " is-selected" : ""}"><span class="tree__swatch" style="--c:${d ? css(rampRgb(RAMPS.div, (d.value - R.min) / (R.max - R.min))) : "#1e1c20"}"></span><button type="button" class="tree__name" data-pick-kind="antenna" data-pick-key="${k}">${k} · ${esc(cap1(antennas[k].name))}</button><span class="tree__delta tree__delta--wide">${d && live.sFrames > 1 ? esc(d.text) : "baseline"}</span></li>`;
        }).join("")}</ul>` : ""}</li>`;
      }
    }
    tree.innerHTML = html;
    pane.querySelector("[data-list-note]").textContent = live ? `${LIVE_SOURCES[liveSource] || "Session"}${live.eeg && live.eeg.live ? " · updates every second" : ""}` : "No signals yet";
    renderLiveSummary();
    const lobes = pane.querySelector("[data-live-lobes]");
    if (lobes) {
      lobes.innerHTML = LOBE_FILTER.map(([lobe, label]) => {
        const keys = regionKeys.filter((k) => DATA.atlas.regions[k].lobe === lobe);
        const on = keys.some((k) => !state.hidden.has(k));
        return `<label class="pop__check"><input type="checkbox" data-live-lobe="${lobe}"${on ? " checked" : ""}> ${label}</label>`;
      }).join("");
    }
    return rows;
  }

  function liveChannelDetail(sel) {
    const ch = sel.key;
    const p = live && live.eeg && live.eeg.per[ch];
    let html = back("All channels");
    html += `<h3 class="detail__title" tabindex="-1">${ch}</h3><p class="detail__sub">This patient · over the ${esc(regionName(electrodes[ch].region).toLowerCase())}</p>`;
    if (!p) return html + `<p class="detail__p">${ch} is not in the recording.</p>`;
    html += facts([["Signal", `${esc(p.quality.text)}${p.rms !== null ? ` · ${p.rms.toFixed(1)} µV RMS` : ""}`], ["Mains noise", typeof p.mains === "number" ? `${(p.mains * 100).toFixed(0)}% of 1–45 Hz power` : "–"]]);
    const inData = !!eegChannels[ch];
    const rows = ["delta", "theta", "alpha", "beta"].map((b) => ({
      label: BANDS[b].name,
      parts: [{ name: "patient", v: typeof p[b] === "number" ? p[b] : null, cls: "you", current: LIVE_MAPS[state.liveMap].eeg === b }]
        .concat(inData && b !== "beta" ? [{ name: "healthy", v: eegChannels[ch].healthy[b], cls: "healthy" }, { name: "Alzheimer’s", v: eegChannels[ch].ad[b], cls: "ad" }] : []),
    }));
    html += `<h4 class="detail__h">Relative band power</h4>` + bars(rows, 0.6, [["you", "This patient"]].concat(inData ? [["healthy", "Healthy mean"], ["ad", "Alzheimer’s mean"]] : []));
    if (!inData) html += `<p class="detail__meta">${ch} is not one of the 19 channels of the published data, so there are no group means to compare with.</p>`;
    else {
      const t = between(liveValue(ch, "theta"), eegChannels[ch].healthy.theta, eegChannels[ch].ad.theta);
      html += `<p class="detail__p">Theta at ${ch} sits at ${t === null ? "–" : minus(t.toFixed(2))} on a scale from the healthy mean (0) to the Alzheimer’s mean (1) at this channel.</p>`;
    }
    html += `<h4 class="detail__h">The last 4 seconds</h4>${traceSvg(ch)}`;
    return html;
  }
  function traceSvg(ch) {
    const x = live && live.latest ? live.latest(ch, 4) : null;
    if (!x || x.length < 8) return `<p class="detail__meta">No samples to show.</p>`;
    let mean = 0;
    for (let i = 0; i < x.length; i++) mean += x[i];
    mean /= x.length;
    const step = Math.max(1, Math.floor(x.length / 400));
    let d = "";
    for (let i = 0; i < x.length; i += step) d += `${i ? "L" : "M"}${((i / (x.length - 1)) * 400).toFixed(1)} ${(40 - Math.max(-38, Math.min(38, (x[i] - mean) * 0.4))).toFixed(1)}`;
    return `<svg class="live__trace" viewBox="0 0 400 80" role="img" aria-label="The last four seconds of ${ch}, scale ±95 µV"><path d="${d}"/></svg><p class="detail__meta">Scale ±95 µV.</p>`;
  }
  function liveAntennaDetail(sel) {
    const i = Number(sel.key) - 1;
    const a = antennas[sel.key];
    let html = back("All channels");
    html += `<h3 class="detail__title" tabindex="-1">Antenna ${sel.key}</h3><p class="detail__sub">${esc(cap1(a.name))} · this patient</p>`;
    if (!live || !live.rf || i >= live.rf.n) return html + `<p class="detail__p">No S-parameters for this antenna yet.</p>`;
    const rf = live.rf, base = live.baseline, n = rf.n;
    const d = antennaChange(i);
    html += facts([
      [`|S${i + 1}${i + 1}| at ${rf.f0.toFixed(2)} GHz`, `${minus(rf.at[i * n + i].toFixed(2))} dB`],
      rf.sweep && rf.res[i] !== null ? ["Resonance", `${rf.res[i].toFixed(4)} GHz`] : null,
      ["Since the baseline", d && live.sFrames > 1 ? esc(d.text) : "this is the baseline"],
    ]);
    if (rf.sweep) {
      const F = rf.f, now = rf.mag[i * n + i], was = base.mag[i * n + i];
      const lo = Math.min(...now, ...was), hi = Math.max(...now, ...was);
      const path = (m) => Array.from(m).map((v, k) => `${k ? "L" : "M"}${((k / (F.length - 1)) * 400).toFixed(1)} ${(6 + ((hi - v) / ((hi - lo) || 1)) * 108).toFixed(1)}`).join("");
      html += `<h4 class="detail__h">Reflection |S${i + 1}${i + 1}| from ${F[0].toFixed(2)} to ${F[F.length - 1].toFixed(2)} GHz</h4>
        <svg class="live__sweep" viewBox="0 0 400 120" role="img" aria-label="Reflection over frequency, baseline and now"><path class="was" d="${path(was)}"/><path class="now" d="${path(now)}"/></svg>
        <p class="atlas__chart-key"><span><i class="atlas__swatch" style="--bar:#b9b2bb"></i>Baseline</span><span><i class="atlas__swatch" style="--bar:#b4572a"></i>Now</span><span>${minus(hi.toFixed(1))} to ${minus(lo.toFixed(1))} dB</span></p>`;
    }
    const others = antennaKeys.slice(0, Math.min(n, 8)).map((k, j) => (j === i ? null : { k, v: pathChange(i, j) })).filter(Boolean);
    html += `<h4 class="detail__h">Transmission to the other antennas, change since the baseline</h4><ul class="live__paths">${others.map((o) => `<li><span>${o.k} · ${esc(cap1(antennas[o.k].name))}</span><b>${o.v === null ? "–" : `${o.v >= 0 ? "+" : "−"}${Math.abs(o.v).toFixed(2)} dB`}</b></li>`).join("")}</ul>`;
    html += `<p class="detail__meta">These are the measured changes. Turning them into permittivity and conductivity needs the team’s calibrated inversion; the map shows only where the signals changed.</p>`;
    return html;
  }

  /* ------------------------------------------------------------ selection */
  function select(sel, opts) {
    opts = opts || {};
    state.selected = sel;
    paintMarkers();
    renderDetail();
    updateLut();
    if (!sel) renderList(state.mode);
    if (opts.focusDetail && sel) {
      const title = panes[state.mode].querySelector(".detail__title");
      if (title) title.focus({ preventScroll: true });
    }
    if (opts.turn && sel) turnToSelection(sel);
    if (sel) say(`Selected: ${selectionName(sel)}.`);
    writeHashSoon();
    requestDraw();
  }
  function selectionName(sel) {
    if (sel.kind === "region") return regionName(sel.key);
    if (sel.kind === "electrode") return `electrode ${sel.key}`;
    if (sel.kind === "antenna") return `antenna ${sel.key}`;
    if (sel.kind === "tissue") return TISSUES[sel.key].long.toLowerCase();
    return "";
  }
  function turnToSelection(sel) {
    if (!meshes) return;
    let p = null;
    if (sel.kind === "electrode") p = toScene(...electrodes[sel.key].surface);
    else if (sel.kind === "antenna") p = toScene(...antennas[sel.key].surface);
    else if (sel.kind === "region") {
      const eye = eyePosition(viewMatrix());
      const a = regionCentroid(sel.key, sel.side || "left"), b = regionCentroid(sel.key, "right");
      p = sel.side ? a : (b && a && Math.hypot(...sub3(b, eye)) < Math.hypot(...sub3(a, eye)) ? b : a);
    }
    if (!p || isCut()) return;
    const d = norm3(sub3(p, TARGET));
    turnTo(d);
  }
  function turnTo(d) {
    const pitch = Math.asin(Math.max(-1, Math.min(1, d[1])));
    const yaw = Math.atan2(-d[0], d[2]);
    state.tYaw = nearestAngle(state.yaw, yaw);
    state.tPitch = Math.max(-1.2, Math.min(1.3, pitch));
    requestDraw();
  }
  function goView(name, dist) {
    const v = VIEWS[name];
    state.tYaw = nearestAngle(state.yaw, v.yaw);
    state.tPitch = v.pitch;
    if (dist) state.tDist = dist;
    writeHashSoon();
    requestDraw();
  }
  function nearestAngle(from, to) {
    let d = (to - from) % (2 * Math.PI);
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    return from + d;
  }

  /* ------------------------------------------------------- cut controls */
  const sectionBar = $("[data-section-bar]");
  const cutRange = $("[data-cut-range]");
  const cutMM = $("[data-cut-mm]");
  const cutName = $("[data-cut-name]");
  const cutRev = $("[data-cut-reverse]");
  function setPlane(plane, opts) {
    opts = opts || {};
    state.plane = plane;
    if (plane !== "off") {
      if (gl && meshes && !vox) buildVoxels();
      if (gl && meshes && state.mode === "em" && state.head && !head) buildHead();
      if (opts.face !== false) goView(state.rev ? PLANES[plane].rview : PLANES[plane].view);
    }
    syncCut();
    renderCaption();
    refreshMarkersForHead();
    writeHashSoon();
    requestDraw();
  }
  function sectionThrough(plane, pos) {
    state.pos[plane] = Math.max(PLANES[plane].min, Math.min(PLANES[plane].max, pos));
    state.rev = false;
    setPlane(plane);
    say(`${PLANES[plane].name} section at ${PLANES[plane].label} = ${minus(state.pos[plane])} mm.`);
  }
  function syncCut() {
    const on = isCut();
    root.classList.toggle("has-cut", on);
    $$('input[name="atlas-cut"]').forEach((r) => { r.checked = r.value === state.plane; });
    const toolBtn = $('[data-tool="section"]');
    if (toolBtn) toolBtn.classList.toggle("is-on", on);
    if (!sectionBar) return;
    sectionBar.hidden = !on;
    if (!on) return;
    const P = PLANES[state.plane];
    cutName.textContent = P.name;
    [cutRange, cutMM].forEach((el) => { el.min = P.min; el.max = P.max; el.value = state.pos[state.plane]; });
    const sides = state.rev ? [P.sides[1], P.sides[0]] : P.sides;
    cutRange.setAttribute("aria-label", `${P.name} cut position, ${P.label} in millimetres`);
    cutRange.setAttribute("aria-valuetext", `${P.label} = ${state.pos[state.plane]} mm, keeping the ${sides[0]} part`);
    cutRev.setAttribute("aria-pressed", String(state.rev));
    cutRev.title = `Keep the ${sides[1]} part instead`;
  }
  function wireCut() {
    $$('input[name="atlas-cut"]').forEach((r) => r.addEventListener("change", () => {
      if (!r.checked) return;
      touch();
      state.cutTouched = true;
      setPlane(r.value);
      closePops();
      if (r.value !== "off") cutRange.focus();
    }));
    const onPos = (v) => {
      if (!isCut()) return;
      const P = PLANES[state.plane];
      state.pos[state.plane] = Math.max(P.min, Math.min(P.max, Math.round(Number(v) || 0)));
      touch();
      syncCut();
      renderCaption();
      writeHashSoon();
      requestDraw();
    };
    cutRange.addEventListener("input", () => onPos(cutRange.value));
    cutMM.addEventListener("change", () => onPos(cutMM.value));
    cutRev.addEventListener("click", () => {
      touch();
      state.rev = !state.rev;
      goView(state.rev ? PLANES[state.plane].rview : PLANES[state.plane].view);
      syncCut();
      writeHashSoon();
      requestDraw();
    });
    $("[data-cut-close]").addEventListener("click", () => { touch(); state.cutTouched = true; setPlane("off", { face: false }); say("Whole brain shown."); });
  }
  function refreshMarkersForHead() {
    markerEls.forEach((m) => { if (m.kind === "antenna" && !m.skin && headOn() && head) m.skin = toScene(...skinPoint(antennas[m.key].scalp)); });
  }

  /* ------------------------------------------------- popovers and display */
  function closePops(except) {
    $$("[data-pop]").forEach((p) => {
      if (p === except) return;
      p.hidden = true;
      const btn = $(`[aria-controls="${p.id}"]`);
      if (btn) btn.setAttribute("aria-expanded", "false");
    });
  }
  function wireDock() {
    $$("[data-tool]").forEach((btn) => {
      const pop = document.getElementById(btn.getAttribute("aria-controls"));
      btn.addEventListener("click", () => {
        const open = pop.hidden;
        closePops(pop);
        pop.hidden = !open;
        btn.setAttribute("aria-expanded", String(open));
        if (open) {
          const first = pop.querySelector("input:checked, input, button");
          if (first) first.focus();
        }
      });
    });
    root.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const open = $$("[data-pop]").find((p) => !p.hidden);
      if (open) {
        closePops();
        const btn = $(`[aria-controls="${open.id}"]`);
        if (btn) btn.focus();
        e.stopPropagation();
      }
    });
    document.addEventListener("pointerdown", (e) => {
      if (!e.target.closest || e.target.closest("[data-pop]") || e.target.closest("[data-tool]")) return;
      closePops();
    });
    const zoom = (f) => { touch(); state.tDist = null; state.dist = Math.min(7, Math.max(2.2, state.dist * f)); writeHashSoon(); requestDraw(); };
    $("[data-zoom-in]").addEventListener("click", () => zoom(0.86));
    $("[data-zoom-out]").addEventListener("click", () => zoom(1.16));
    $$('input[name="atlas-hemi"]').forEach((r) => r.addEventListener("change", () => {
      if (!r.checked) return;
      state.hemi = r.value;
      touch();
      renderCaption(); updateCount(); writeHashSoon(); requestDraw();
    }));
    const op = $("[data-opacity]"), opOut = $("[data-opacity-out]");
    op.addEventListener("input", () => {
      state.opacity = Number(op.value) / 100;
      opOut.textContent = `${op.value}%`;
      touch(); writeHashSoon(); requestDraw();
    });
    const bindCheck = (sel, key, after) => {
      const el = $(sel);
      if (!el) return;
      el.checked = !!state[key];
      el.addEventListener("change", () => { state[key] = el.checked; touch(); if (after) after(); writeHashSoon(); requestDraw(); });
    };
    bindCheck("[data-names]", "names");
    bindCheck("[data-show-electrodes]", "electrodes");
    bindCheck("[data-show-antennas]", "antennas");
    bindCheck("[data-head]", "head", () => { if (state.head && isCut() && gl && meshes && !head) buildHead(); refreshMarkersForHead(); renderCaption(); });
    bindCheck("[data-turn]", "turn", () => { state.lastInteract = 0; });
    $("[data-refold]").addEventListener("click", () => { state.fold = 0; state.foldStart = performance.now(); requestDraw(); });
    $("[data-reset]").addEventListener("click", () => {
      state.hemi = "both"; state.opacity = 1; state.hidden.clear();
      $$('input[name="atlas-hemi"]').forEach((r) => { r.checked = r.value === "both"; });
      op.value = 100; opOut.textContent = "100%";
      setPlane("off", { face: false });
      goView("oblique", HOME_DIST);
      afterVisibility();
      say("View reset.");
    });
  }
  function syncDisplay() {
    $$('input[name="atlas-hemi"]').forEach((r) => { r.checked = r.value === state.hemi; });
    const op = $("[data-opacity]"), opOut = $("[data-opacity-out]");
    op.value = Math.round(state.opacity * 100); opOut.textContent = `${op.value}%`;
    [["[data-names]", "names"], ["[data-show-electrodes]", "electrodes"], ["[data-show-antennas]", "antennas"], ["[data-head]", "head"], ["[data-turn]", "turn"]]
      .forEach(([sel, key]) => { const el = $(sel); if (el) el.checked = !!state[key]; });
  }

  /* -------------------------------------------------------- tabs, pickers */
  const tabs = $$("[data-tab]");
  function setMode(mode, opts) {
    opts = opts || {};
    if (!MODES[mode]) return;
    const changed = state.mode !== mode;
    state.mode = mode;
    tabs.forEach((t) => {
      const on = t.dataset.tab === mode;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
    });
    Object.entries(panes).forEach(([m, p]) => { p.hidden = m !== mode; });
    if (changed && !opts.keepSelection) state.selected = null;
    // the first visit to RF analysis opens on a coronal section through the hippocampi
    if (mode === "em" && !state.rfOpened && !opts.fromHash) {
      state.rfOpened = true;
      if (!isCut() && !state.cutTouched) { state.pos.coronal = PLANES.coronal.def; state.rev = false; setPlane("coronal"); }
    }
    if (mode === "em" && isCut() && state.head && gl && meshes && !head) buildHead();
    afterChange(true);
  }
  function wireTabs() {
    tabs.forEach((t, i) => {
      t.addEventListener("click", () => { touch(); setMode(t.dataset.tab); });
      t.addEventListener("keydown", (e) => {
        let j = null;
        if (e.key === "ArrowRight") j = (i + 1) % tabs.length;
        else if (e.key === "ArrowLeft") j = (i - 1 + tabs.length) % tabs.length;
        else if (e.key === "Home") j = 0;
        else if (e.key === "End") j = tabs.length - 1;
        if (j === null) return;
        e.preventDefault();
        tabs[j].focus();
        touch();
        setMode(tabs[j].dataset.tab);
      });
    });
  }
  function wirePickers() {
    $$("[data-pick]").forEach((sel) => {
      sel.addEventListener("change", () => {
        state[sel.dataset.pick] = sel.value;
        touch();
        afterChange(true);
      });
    });
  }
  function syncPickers() {
    $$("[data-pick]").forEach((sel) => { sel.value = state[sel.dataset.pick]; });
    const customOpt = $('[data-pick="group"] option[value="custom"]');
    if (customOpt) customOpt.disabled = !state.custom;
  }
  function syncControls() {
    $$("[data-for]").forEach((el) => { el.hidden = !el.dataset.for.split(" ").includes(state.mode); });
    syncPickers();
    root.classList.toggle("has-custom", !!state.custom);
    const badge = $("[data-badge]");
    if (badge) badge.textContent = state.mode === "live" ? (liveLink ? (liveSource === "demo" ? "Demo" : "Live") : live ? "Session" : "No signals") : state.mode === "eeg" && state.group === "custom" ? "Your file" : state.mode === "atlas" ? "Reference" : "Published data";
    root.classList.toggle("is-streaming", state.mode === "live" && !!liveLink);
  }

  function afterChange(animate) {
    syncControls();
    setLegend();
    paintMarkers();
    renderList("atlas"); renderList("eeg"); renderList("em"); renderList("live");
    renderDetail();
    renderCaption();
    updateCount();
    drawFlat();
    updateLut();
    if (gl && meshes) { refreshData(animate); requestDraw(); }
    writeHashSoon();
  }
  function afterVisibility() {
    refreshVisibility();
    renderList("atlas");
    renderList("live");
    renderDetail();
    updateCount();
    writeHashSoon();
    requestDraw();
  }

  function renderCaption() {
    if (!captionEl) return;
    let a = "Neuro-VISTA reference brain", b, c;
    if (state.mode === "live") {
      a = state.patient ? `Patient ${state.patient}` : liveSource === "demo" ? "Demo signals, not a person" : "Live test";
      const ago = live && live.updated ? Math.max(0, Math.round((Date.now() - live.updated) / 1000)) : null;
      b = `Live test · ${LIVE_MAPS[state.liveMap].long}${!live ? " · no signals yet" : ago !== null && liveLink ? ` · updated ${ago < 2 ? "now" : ago + " s ago"}` : ""}`;
    } else if (state.mode === "atlas") b = "Anatomy · 22 cortical regions in five lobes";
    else if (state.mode === "eeg") b = `EEG analysis · ${BANDS[state.band].name} ${BANDS[state.band].hz} · ${GROUPS[state.group]}`;
    else b = `RF analysis · ${PROPS[state.prop].short} at 3.5 GHz · ${STAGE_NAMES[state.stage]} stage`;
    if (isCut()) {
      const P = PLANES[state.plane];
      c = `${P.name} section · ${P.label} = ${minus(state.pos[state.plane])} mm${headOn() ? " · with skin, skull and CSF" : ""}`;
    } else if (state.hemi !== "both") c = `${cap1(state.hemi)} hemisphere`;
    captionEl.innerHTML = `<b>${esc(a)}</b><span>${esc(b)}</span>${c ? `<span>${esc(c)}</span>` : ""}`;
  }
  function updateCount() {
    if (!countEl) return;
    if (state.mode === "atlas") {
      const total = regionKeys.filter((k) => k !== "medial_wall").length;
      const shown = regionKeys.filter((k) => k !== "medial_wall" && !state.hidden.has(k)).length;
      countEl.textContent = `${shown} of ${total} regions shown${state.hemi !== "both" ? ` · ${state.hemi} hemisphere` : ""}`;
    } else if (state.mode === "eeg") {
      countEl.textContent = state.group === "custom" ? "Your recording · stays in this browser" : "Group means · OpenNeuro ds004504";
    } else if (state.mode === "live") {
      const e = live && live.fs ? `EEG ${Math.round(live.fs)} Hz, ${Object.keys(live.buffers).length} channels` : live && live.eeg ? "EEG band powers" : "No EEG";
      const r = live && live.rf ? `${live.sFrames} S-parameter sweep${live.sFrames === 1 ? "" : "s"}` : "no S-parameters";
      countEl.textContent = `${e} · ${r} · research use only`;
    } else {
      countEl.textContent = "8 antennas · 3.5 GHz · CST head model";
    }
  }

  /* -------------------------------------------------------- flat fallback */
  function drawFlat() {
    if (!flat) return;
    const pos = {};
    montage.forEach((n) => {
      const e = electrodes[n].scalp;
      const v = [e[0], e[1] + 18, e[2] + 34];
      const l = Math.hypot(...v);
      const el = Math.asin(v[2] / l), az = Math.atan2(v[0], v[1]);
      const r = ((Math.PI / 2 - el) / (Math.PI / 2)) * 0.42;
      pos[n] = [0.5 + r * Math.sin(az), 0.5 - r * Math.cos(az)];
    });
    let s = `<circle cx="50" cy="50" r="42" class="flat__head"/><path d="M45 8.5 L50 3 L55 8.5" class="flat__head"/>`;
    let names = "";
    montage.forEach((n) => {
      const v = channelValue(n, state.group, state.band);
      const c = eegColor(v);
      const [x, y] = pos[n];
      s += `<g class="flat__ch"><circle cx="${x * 100}" cy="${y * 100}" r="3.3" fill="${c ? css(c) : "none"}" class="${v === null ? "flat__empty" : ""}"/></g>`;
      names += `<text x="${x * 100 + 4.4}" y="${y * 100 + 1}">${n}</text>`;
    });
    s += `<g class="flat__ch flat__names">${names}</g>`;
    flat.innerHTML = s;
  }

  /* ------------------------------------------------------------ your file */
  function loadFile(input) {
    const f = input.files && input.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const json = JSON.parse(reader.result);
        const eeg = json.eeg;
        if (!eeg || typeof eeg !== "object") throw new Error("The file needs an “eeg” object with one entry per channel.");
        const out = {};
        let n = 0, big = false;
        Object.entries(eeg).forEach(([ch, v]) => {
          const name = montage.find((m) => m.toLowerCase() === ch.toLowerCase()) || ({ T3: "T7", T4: "T8", T5: "P7", T6: "P8" })[ch];
          if (!name || typeof v !== "object") return;
          out[name] = {};
          ["delta", "theta", "alpha", "beta"].forEach((b) => { if (typeof v[b] === "number") { out[name][b] = v[b]; if (v[b] > 1) big = true; } });
          n++;
        });
        if (!n) throw new Error("None of the channel names matched the 10–20 montage.");
        if (big) Object.values(out).forEach((v) => Object.keys(v).forEach((b) => { v[b] /= 100; }));
        state.custom = out;
        state.group = "custom";
        if (state.mode !== "eeg") setMode("eeg");
        say(`Loaded ${n} channels from ${f.name}${big ? " (percentages converted to fractions)" : ""}. The file stays in this browser.`);
        afterChange(true);
      } catch (err) {
        say(`That file could not be read. ${err.message || ""}`);
      }
      input.value = "";
    };
    reader.readAsText(f);
  }
  function clearFile() {
    state.custom = null;
    if (state.group === "custom") state.group = "ad";
    say("Back to the published group averages.");
    afterChange(true);
  }

  /* ------------------------------------------------- the address (hash) */
  const HASH = "#brain3d?";
  let hashTimer = 0, interacted = false;
  function touch() {
    interacted = true;
    state.lastInteract = performance.now();
    if (!state.touched) { state.touched = true; root.classList.add("is-touched"); }
  }
  function stateParams() {
    const p = new URLSearchParams();
    p.set("tab", state.mode === "em" ? "rf" : state.mode);
    if (state.mode === "eeg") { p.set("data", state.group === "custom" ? "ad" : state.group); p.set("band", state.band); }
    if (state.mode === "em") { p.set("stage", state.stage); p.set("prop", state.prop); }
    if (state.mode === "live") p.set("map", state.liveMap);
    const named = Object.entries(VIEWS).find(([, v]) => Math.abs(nearestAngle(state.yaw, v.yaw) - state.yaw) < 0.01 && Math.abs(v.pitch - state.pitch) < 0.01);
    if (named) p.set("view", named[0]); else p.set("cam", [state.yaw % (2 * Math.PI), state.pitch, state.dist].map((v) => v.toFixed(3)).join(","));
    if (named && Math.abs(state.dist - HOME_DIST) > 0.01) p.set("zoom", state.dist.toFixed(2));
    if (isCut()) { p.set("cut", state.plane); p.set("pos", String(state.pos[state.plane])); if (state.rev) p.set("rev", "1"); }
    if (state.hemi !== "both") p.set("hemi", state.hemi);
    if (state.opacity < 0.999) p.set("opacity", String(Math.round(state.opacity * 100)));
    if (!state.names) p.set("names", "0");
    if (state.mode === "em" && !state.head) p.set("head", "0");
    if (state.hidden.size) p.set("hide", Array.from(state.hidden).join(","));
    const s = state.selected;
    if (s && !s.point && state.mode !== "live") p.set("sel", `${s.kind}:${s.key}${s.side ? ":" + s.side : ""}`);
    return p;
  }
  function viewLink() {
    const base = location.href.split("#")[0];
    return base + HASH + stateParams().toString();
  }
  function writeHashSoon() {
    if (!interacted || !window.history || !history.replaceState) return;
    clearTimeout(hashTimer);
    hashTimer = setTimeout(() => {
      const h = location.hash;
      // leave other parts of the page alone unless the reader is using the atlas
      if (h && !h.startsWith("#brain3d") && !root.contains(document.activeElement) && !state.hovering) return;
      history.replaceState(null, "", HASH + stateParams().toString());
    }, 450);
  }
  function readHash() {
    if (!location.hash.startsWith(HASH)) return false;
    const p = new URLSearchParams(location.hash.slice(HASH.length));
    const tab = p.get("tab");
    if (tab) state.mode = tab === "rf" ? "em" : (MODES[tab] ? tab : "atlas");
    if (state.mode === "em") state.rfOpened = true;
    if (GROUPS[p.get("data")] && p.get("data") !== "custom") state.group = p.get("data");
    if (BANDS[p.get("band")]) state.band = p.get("band");
    if (STAGES.includes(p.get("stage"))) state.stage = p.get("stage");
    if (PROPS[p.get("prop")]) state.prop = p.get("prop");
    if (LIVE_MAPS[p.get("map")]) state.liveMap = p.get("map");
    const view = p.get("view");
    if (VIEWS[view]) { state.yaw = VIEWS[view].yaw; state.pitch = VIEWS[view].pitch; }
    const cam = (p.get("cam") || "").split(",").map(Number);
    if (cam.length === 3 && cam.every(Number.isFinite)) { state.yaw = cam[0]; state.pitch = Math.max(-1.5, Math.min(1.5, cam[1])); state.dist = Math.max(2.2, Math.min(7, cam[2])); }
    const zoom = Number(p.get("zoom"));
    if (zoom) state.dist = Math.max(2.2, Math.min(7, zoom));
    const cut = p.get("cut");
    if (PLANES[cut]) {
      state.plane = cut;
      const pos = Number(p.get("pos"));
      if (Number.isFinite(pos)) state.pos[cut] = Math.max(PLANES[cut].min, Math.min(PLANES[cut].max, pos));
      state.rev = p.get("rev") === "1";
    }
    if (["left", "right"].includes(p.get("hemi"))) state.hemi = p.get("hemi");
    const op = Number(p.get("opacity"));
    if (op >= 15 && op <= 100) state.opacity = op / 100;
    if (p.get("names") === "0") state.names = false;
    if (p.get("head") === "0") state.head = false;
    (p.get("hide") || "").split(",").filter((k) => regionIndex[k] !== undefined).forEach((k) => state.hidden.add(k));
    const sel = (p.get("sel") || "").split(":");
    if (sel.length >= 2) {
      const [kind, key, side] = sel;
      const ok = (kind === "region" && DATA.atlas.regions[key]) || (kind === "electrode" && electrodes[key]) || (kind === "antenna" && antennas[key]) || (kind === "tissue" && TISSUES[key]);
      if (ok) state.selected = { kind, key, side: ["left", "right"].includes(side) ? side : null };
    }
    state.fold = 1;
    return true;
  }

  /* --------------------------------------------------- snapshot, screen */
  function wireBar() {
    const copyBtn = $("[data-copy-link]");
    copyBtn.addEventListener("click", () => {
      interacted = true;
      const url = viewLink();
      const done = () => say("Link to this view copied. It opens the same tab, view and section.");
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, () => fallbackCopy(url, done));
      else fallbackCopy(url, done);
      if (history.replaceState) history.replaceState(null, "", url.slice(url.indexOf("#")));
    });
    $("[data-snapshot]").addEventListener("click", saveImage);
    const fsBtn = $("[data-fullscreen]");
    const canFs = root.requestFullscreen || root.webkitRequestFullscreen;
    if (!canFs) fsBtn.hidden = true;
    fsBtn.addEventListener("click", () => {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      if (fsEl) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
    });
    const onFs = () => {
      const on = (document.fullscreenElement || document.webkitFullscreenElement) === root;
      fsBtn.textContent = on ? "Exit full screen" : "Full screen";
      requestDraw();
    };
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("webkitfullscreenchange", onFs);
  }
  function fallbackCopy(text, done) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); done(); } catch (e) { say(`Copy this link: ${text}`); }
    ta.remove();
  }
  function saveImage() {
    if (!gl || !meshes) return;
    frame(performance.now(), true);
    const w = canvas.width, h = canvas.height;
    const out = document.createElement("canvas");
    out.width = w; out.height = h;
    const g = out.getContext("2d");
    g.drawImage(canvas, 0, 0);
    const s = w / canvas.clientWidth;
    g.fillStyle = "#fff";
    g.shadowColor = "rgba(0,0,0,0.9)"; g.shadowBlur = 4 * s;
    g.textBaseline = "top";
    const lines = Array.from(captionEl.children).map((el) => el.textContent);
    lines.forEach((t, i) => {
      g.font = `${i === 0 ? 700 : 400} ${13 * s}px "DM Sans", Arial, sans-serif`;
      g.fillText(t, 14 * s, 14 * s + i * 19 * s);
    });
    g.font = `700 ${13 * s}px "DM Sans", Arial, sans-serif`;
    g.textAlign = "center";
    if (orientEls.top) g.fillText(orientEls.top.textContent, w / 2, 8 * s);
    if (orientEls.bottom) g.fillText(orientEls.bottom.textContent, w / 2, h - 22 * s);
    g.textBaseline = "middle";
    if (orientEls.left) g.fillText(orientEls.left.textContent, 14 * s, h / 2);
    if (orientEls.right) g.fillText(orientEls.right.textContent, w - 14 * s, h / 2);
    // colour key
    if (state.mode !== "atlas") {
      const stops = state.mode === "eeg" ? RAMPS.eeg : RAMPS.em;
      const kw = 220 * s, kx = w - kw - 16 * s, ky = h - 64 * s;
      const grad = g.createLinearGradient(kx, 0, kx + kw, 0);
      stops.forEach((c, i) => grad.addColorStop(i / (stops.length - 1), c));
      g.shadowBlur = 0;
      g.fillStyle = grad; g.fillRect(kx, ky, kw, 9 * s);
      g.fillStyle = "#fff"; g.textAlign = "left"; g.textBaseline = "bottom";
      g.font = `700 ${11 * s}px "DM Sans", Arial, sans-serif`;
      g.fillText(legend.title.textContent, kx, ky - 4 * s);
      g.textBaseline = "top"; g.font = `400 ${11 * s}px "DM Sans", Arial, sans-serif`;
      g.fillText(legend.min.textContent, kx, ky + 12 * s);
      g.textAlign = "right"; g.fillText(legend.max.textContent, kx + kw, ky + 12 * s);
    }
    // scale bar and colophon
    const barW = parseFloat(scaleBar.style.getPropertyValue("--w")) * s || 0;
    g.shadowBlur = 0; g.strokeStyle = "#fff"; g.lineWidth = 1.5 * s;
    g.beginPath(); g.moveTo(w - 16 * s - barW, h - 24 * s); g.lineTo(w - 16 * s - barW, h - 18 * s); g.lineTo(w - 16 * s, h - 18 * s); g.lineTo(w - 16 * s, h - 24 * s); g.stroke();
    g.fillStyle = "#fff"; g.textAlign = "right"; g.textBaseline = "bottom"; g.font = `600 ${11 * s}px "DM Sans", Arial, sans-serif`;
    g.fillText(scaleLabel.textContent, w - 16 * s - barW - 8 * s, h - 14 * s);
    g.textAlign = "left";
    g.fillText("Neuro-VISTA · not clinical data", 14 * s, h - 14 * s);
    const name = `neuro-vista-${{ atlas: "anatomy", eeg: "eeg", em: "rf" }[state.mode]}${isCut() ? "-" + state.plane : ""}.png`;
    out.toBlob((blob) => {
      if (!blob) { say("The image could not be saved."); return; }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      say(`Image saved as ${name}.`);
    }, "image/png");
  }

  /* -------------------------------------------------------- interaction */
  let lastHover = 0, hoverTimer = 0, hoverXY = null;
  function wirePointer() {
    let drag = null;
    const pointers = new Map();
    let pinch = null;
    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), dist: state.dist };
        drag = null;
      } else {
        drag = { x: e.clientX, y: e.clientY, yaw: state.yaw, pitch: state.pitch, moved: 0 };
      }
      state.tYaw = state.tPitch = state.tDist = null;
      touch();
      hideChip();
      closePops();
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!pointers.has(e.pointerId)) {
        if (e.pointerType === "mouse") scheduleHover(e.clientX, e.clientY);
        return;
      }
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        state.dist = Math.min(7, Math.max(2.2, pinch.dist * (pinch.d / d)));
      } else if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
        if (drag.moved > 3) canvas.classList.add("is-dragging");
        state.yaw = drag.yaw + dx * 0.008;
        state.pitch = Math.max(-1.5, Math.min(1.5, drag.pitch + dy * 0.006));
      }
      state.lastInteract = performance.now();
      requestDraw();
    });
    const end = (e) => {
      if (drag && drag.moved < 6 && pointers.size === 1) {
        const hit = pickAt(e.clientX, e.clientY);
        select(pickToSelection(hit));
      } else if (drag) writeHashSoon();
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      drag = null;
      canvas.classList.remove("is-dragging");
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", (e) => { pointers.delete(e.pointerId); drag = null; pinch = null; canvas.classList.remove("is-dragging"); });
    canvas.addEventListener("pointerleave", () => { hideChip(); });
    canvas.addEventListener("wheel", (e) => {
      const fs = (document.fullscreenElement || document.webkitFullscreenElement) === root;
      if (!fs && !e.ctrlKey && !e.metaKey) return; // plain scrolling keeps scrolling the page
      e.preventDefault();
      touch();
      state.tDist = null;
      state.dist = Math.min(7, Math.max(2.2, state.dist * (e.deltaY > 0 ? 1.08 : 0.93)));
      writeHashSoon();
      requestDraw();
    }, { passive: false });
    viewer.addEventListener("pointerenter", () => { state.hovering = true; });
    viewer.addEventListener("pointerleave", () => { state.hovering = false; });
    canvas.addEventListener("keydown", (e) => {
      const step = 0.12;
      if (e.key === "ArrowLeft") state.yaw -= step;
      else if (e.key === "ArrowRight") state.yaw += step;
      else if (e.key === "ArrowUp") state.pitch = Math.min(1.5, state.pitch + step);
      else if (e.key === "ArrowDown") state.pitch = Math.max(-1.5, state.pitch - step);
      else if (e.key === "+" || e.key === "=") state.dist = Math.max(2.2, state.dist * 0.88);
      else if (e.key === "-" || e.key === "_") state.dist = Math.min(7, state.dist * 1.14);
      else if (e.key === "0") { goView("oblique", HOME_DIST); }
      else if (e.key === "Escape" && state.selected) { select(null); }
      else return;
      e.preventDefault();
      state.tYaw = e.key === "0" ? state.tYaw : null;
      touch();
      writeHashSoon();
      requestDraw();
    });
  }
  function scheduleHover(x, y) {
    hoverXY = [x, y];
    const now = performance.now();
    const wait = Math.max(0, 70 - (now - lastHover));
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      lastHover = performance.now();
      const hit = pickAt(hoverXY[0], hoverXY[1]);
      showChip(hit, hoverXY[0], hoverXY[1]);
    }, wait);
  }
  function hideChip() { if (chip) chip.hidden = true; canvas.classList.remove("is-over"); }
  function showChip(hit, x, y) {
    if (!chip) return;
    const info = hit ? describeHit(hit) : null;
    if (!info) { hideChip(); return; }
    chip.innerHTML = `<b>${esc(info[0])}</b>${info[1] ? `<span>${info[1]}</span>` : ""}`;
    chip.hidden = false;
    canvas.classList.add("is-over");
    const r = viewer.getBoundingClientRect();
    let cx = x - r.left + 14, cy = y - r.top + 16;
    const cw = chip.offsetWidth, ch = chip.offsetHeight;
    if (cx + cw > r.width - 8) cx = x - r.left - cw - 12;
    if (cy + ch > r.height - 8) cy = y - r.top - ch - 12;
    chip.style.transform = `translate(${Math.round(cx)}px, ${Math.round(cy)}px)`;
  }
  function describeHit(hit) {
    const { region, layer, point } = hit;
    const key = region >= 0 ? regionKeys[region] : null;
    const cap = layer >= 20 ? capById(layer) : null;
    const mni = point ? toMNI(point) : null;
    const onCut = cap ? " · cut face" : "";
    if (cap && ["skin", "skull", "csf", "white_matter"].includes(cap.tissue)) {
      const T = TISSUES[cap.tissue];
      const v = tissueValues(cap.tissue, state.stage).values[state.prop];
      return [T.long, state.mode === "em" ? `${esc(PROPS[state.prop].short)} ${esc(propText(v, state.prop))}${onCut}` : `Cut face`];
    }
    if (layer === 7) {
      const v = tissueValues("skin", state.stage).values[state.prop];
      return ["Skin", `${esc(PROPS[state.prop].short)} ${esc(propText(v, state.prop))}`];
    }
    if (!key) return null;
    const side = cap ? cap.side : (meshes.find((m) => m.id === layer) || {}).side;
    const sideText = side && side !== "mid" ? `${side}` : "";
    const name = regionName(key) + (sideText ? `, ${sideText}` : "");
    if (state.mode === "live" && mni) {
      const Mp = LIVE_MAPS[state.liveMap];
      if (Mp.eeg) {
        const v = liveEegAt(mni, Mp.eeg);
        return [name, `${Mp.name}, this patient: ${v === null ? "no value" : "≈ " + v.toFixed(3)}${onCut}`];
      }
      if (Mp.model) {
        const v = liveModel && liveModel.regions ? liveModel.regions[key] : undefined;
        return [name, `${esc(liveModel && liveModel.label ? liveModel.label : "RF model")}: ${typeof v === "number" ? `${v.toFixed(2)} ${esc(liveModel.unit || "")}` : "no value"}${onCut}`];
      }
      const v = rfAt(mni[0], mni[1], mni[2], rfTerms(Mp.rf));
      const R = rfRange(Mp);
      return [name, `${Mp.name}: ${Number.isNaN(v) ? "no value" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(2)} ${R.unit}`}${onCut}`];
    }
    if (state.mode === "eeg" && mni) {
      const v = eegAt(mni, state.group, state.band);
      return [name, `${BANDS[state.band].name} here: ${v === null ? "no value" : "≈ " + v.toFixed(3)}${onCut}`];
    }
    if (state.mode === "em") {
      const tissue = regionTissue(key, mni ? mni[1] : 0);
      if (!tissue) return [name, `Not in the tissue model${onCut}`];
      const tv = tissueValues(tissue, state.stage);
      return [name, `${tissue === "hippocampus" ? "Hippocampus" : "Grey matter"} · ${esc(PROPS[state.prop].short)} ${esc(propText(tv.values[state.prop], state.prop))}${tv.on ? " · affected" : ""}${onCut}`];
    }
    return [name, esc(lobeName(key)) + onCut];
  }
  function pickToSelection(hit) {
    if (!hit) return null;
    const { region, layer, point } = hit;
    const cap = layer >= 20 ? capById(layer) : null;
    const mni = point ? toMNI(point) : null;
    if (cap && ["skin", "skull", "csf", "white_matter"].includes(cap.tissue)) {
      if (state.mode === "em") return { kind: "tissue", key: cap.tissue };
      return null;
    }
    if (layer === 7) return state.mode === "em" ? { kind: "tissue", key: "skin" } : null;
    if (region < 0) return null;
    const key = regionKeys[region];
    const side = cap ? cap.side : (meshes.find((m) => m.id === layer) || {}).side || "mid";
    if (state.mode === "em") {
      const tissue = regionTissue(key, mni ? mni[1] : 0);
      if (tissue) return { kind: "tissue", key: tissue };
    }
    return { kind: "region", key, side, point: state.mode === "eeg" || state.mode === "live" ? mni : null, cut: !!cap };
  }

  /* ---------------------------------------------------------------- draw */
  let proj, view, raf = 0, visible = false, needDraw = true;
  function requestDraw() {
    needDraw = true;
    if (!raf && visible && gl && meshes) raf = requestAnimationFrame(frame);
  }
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return [w, h];
  }
  function visibleParts() {
    return meshes.filter((m) => state.hemi === "both" || m.side === "mid" || m.side === state.hemi);
  }
  function setCommon(p) {
    gl.useProgram(p.p);
    gl.uniformMatrix4fv(p.u.uProj, false, proj);
    gl.uniformMatrix4fv(p.u.uView, false, view);
    if (p.u.uFold) gl.uniform1f(p.u.uFold, state.fold);
    if (p.u.uClip) gl.uniform4fv(p.u.uClip, clipVec());
    if (p.u.uEye) gl.uniform3fv(p.u.uEye, eyePosition(view));
    if (p.u.uRange) gl.uniform2f(p.u.uRange, Math.max(0, state.dist - 3), 6);
  }
  function drawParts(list, picking, alpha) {
    const p = picking ? pickProg : prog;
    setCommon(p);
    if (!picking) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, rampTex); gl.uniform1i(p.u.uRamp, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, lutTex); gl.uniform1i(p.u.uLut, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(p.u.uMode, state.mode === "atlas" ? 0 : 1);
      gl.uniform3fv(p.u.uRim, state.mode === "em" ? [0.72, 0.78, 0.38] : [0.84, 0.87, 0.56]);
      gl.uniform1f(p.u.uAlpha, alpha);
    }
    const sel = state.selected && state.selected.kind === "region" ? state.selected : null;
    const blend = alpha < 0.999;
    if (blend) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); }
    list.forEach((m) => {
      if (picking) gl.uniform1f(p.u.uMesh, m.id);
      else {
        const hl = sel && regionIndex[sel.key] !== undefined && (!sel.side || sel.side === m.side || m.side === "mid" || sel.side === "mid") ? regionIndex[sel.key] : -1;
        gl.uniform1f(p.u.uHighlight, hl);
      }
      bindMesh(m);
      gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
    });
    if (blend) { gl.disable(gl.BLEND); gl.depthMask(true); }
  }
  function drawCaps(picking) {
    const layers = activeCaps();
    if (!layers.length || !vox) return;
    updateQuad();
    const elec = new Float32Array(96);
    const liveEeg = state.mode === "live" && LIVE_MAPS[state.liveMap].eeg;
    const LR = liveEeg ? liveRange(state.liveMap) : null;
    montage.forEach((n, i) => {
      const v = liveEeg ? liveValue(n, liveEeg) : channelValue(n, state.group, state.band);
      elec.set(electrodes[n].cortex, i * 4);
      elec[i * 4 + 3] = v === null ? -1 : Math.max(0, liveEeg ? (v - LR.min) / (LR.max - LR.min) : bandT(v, state.band));
    });
    const sel = state.selected;
    const selRegion = sel && sel.kind === "region" ? regionIndex[sel.key] : -1;
    gl.enable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    layers.forEach((L) => {
      // 1: count how often each pixel's ray crosses this closed part beyond the plane
      gl.stencilMask(0xff);
      gl.clear(gl.STENCIL_BUFFER_BIT);
      gl.colorMask(false, false, false, false);
      gl.depthMask(false);
      gl.disable(gl.DEPTH_TEST);
      gl.stencilFunc(gl.ALWAYS, 0, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
      gl.stencilMask(1);
      setCommon(stencilProg);
      bindMesh(L.mesh);
      gl.drawElements(gl.TRIANGLES, L.mesh.count, gl.UNSIGNED_SHORT, 0);
      // 2: an odd count means the plane is inside it there: draw the cap
      gl.colorMask(true, true, true, true);
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.stencilFunc(gl.EQUAL, 1, 1);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      const p = capProg;
      setCommon(p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, vox.tex); gl.uniform1i(p.u.uVox, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, lutTex); gl.uniform1i(p.u.uLut, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, rampTex); gl.uniform1i(p.u.uRamp, 2);
      gl.uniform3fv(p.u.uVoxMin, vox.min); gl.uniform3fv(p.u.uVoxDim, vox.dim); gl.uniform1f(p.u.uVoxSize, vox.size);
      gl.uniform1f(p.u.uVoxCols, vox.cols); gl.uniform2f(p.u.uVoxTex, vox.W, vox.H);
      gl.uniform1f(p.u.uKind, L.ribbon ? 0 : 1);
      gl.uniform3fv(p.u.uColor, capColor(L));
      gl.uniform1f(p.u.uEeg, state.mode === "eeg" || liveEeg ? 1 : 0);
      gl.uniform1f(p.u.uRf, state.mode === "em" ? 1 : 0);
      gl.uniform4fv(p.u.uElec, elec);
      gl.uniform1f(p.u.uCing, regionIndex.cingulate);
      gl.uniform3fv(p.u.uCingFront, tissueRgb("gm_frontal").map((c) => c / 255));
      gl.uniform3fv(p.u.uCingBack, tissueRgb("gm_parietal").map((c) => c / 255));
      gl.uniform1f(p.u.uMedial, regionIndex.medial_wall);
      gl.uniform1f(p.u.uHighlight, L.ribbon ? selRegion : (sel && sel.kind === "region" && L.region === selRegion ? L.region : -1));
      gl.uniform1f(p.u.uSelected, sel && sel.kind === "tissue" && sel.key === L.tissue && !L.ribbon ? 1 : 0);
      gl.uniform1f(p.u.uPick, picking ? 1 : 0);
      gl.uniform1f(p.u.uLayer, L.id);
      for (let i = 1; i < ATTRS.length; i++) gl.disableVertexAttribArray(i);
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    });
    gl.stencilMask(0xff);
    gl.disable(gl.STENCIL_TEST);
    gl.depthFunc(gl.LESS);
    gl.enable(gl.CULL_FACE);
    gl.activeTexture(gl.TEXTURE0);
  }
  function drawScene(picking) {
    const cut = isCut();
    const ghost = state.opacity < 0.999;
    const parts = visibleParts();
    const capsOn = cut && hasStencil && capProg && vox;
    if (cut && !capsOn) gl.disable(gl.CULL_FACE); else gl.enable(gl.CULL_FACE);
    drawParts(parts.filter((m) => !(ghost && m.cortex)), picking, 1);
    if (capsOn) drawCaps(picking);
    if (!picking) {
      if (ghost) drawParts(parts.filter((m) => m.cortex), false, state.opacity);
      if (headOn() && head && head.skin.buf) drawParts([head.skin], false, 0.16);
    }
    gl.enable(gl.CULL_FACE);
  }
  function frame(now, still) {
    raf = 0;
    if (!visible && !still) return;
    const [w, h] = resize();
    let animating = false;
    if (state.foldStart !== null) {
      const t = Math.min(1, (now - state.foldStart) / 3200);
      state.fold = 1 - Math.pow(1 - t, 3);
      if (t >= 1) state.foldStart = null; else animating = true;
    }
    if (state.tYaw !== null) {
      state.yaw += (state.tYaw - state.yaw) * 0.14;
      state.pitch += (state.tPitch - state.pitch) * 0.14;
      if (Math.abs(state.tYaw - state.yaw) < 0.002 && Math.abs(state.tPitch - state.pitch) < 0.002) { state.yaw = state.tYaw; state.pitch = state.tPitch; state.tYaw = state.tPitch = null; }
      else animating = true;
    }
    if (state.tDist !== null) {
      state.dist += (state.tDist - state.dist) * 0.14;
      if (Math.abs(state.tDist - state.dist) < 0.002) { state.dist = state.tDist; state.tDist = null; } else animating = true;
    }
    if (!reduceMotion && state.turn && !state.hovering && state.tYaw === null && now - state.lastInteract > 6000 && !isCut()) {
      state.yaw += 0.0018;
      animating = true;
    }
    if (dataAnim) { stepData(now); animating = true; }
    const aspect = w / h;
    proj = perspective(aspect < 1.2 ? 2 * Math.atan(Math.tan(0.3) / aspect) : 0.52, aspect, 0.1, 30);
    view = viewMatrix();
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clearStencil(0);
    gl.stencilMask(0xff);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    drawScene(false);
    const cw = canvas.clientWidth, chh = canvas.clientHeight;
    placeOverlays(view, proj, cw, chh);
    placeGizmo(view);
    placeOrientation(view);
    placeScale(proj, chh);
    needDraw = false;
    if (!still && (animating || needDraw)) raf = requestAnimationFrame(frame);
  }

  function pickAt(cx, cy) {
    if (!gl || !meshes || !proj) return null;
    const rect = canvas.getBoundingClientRect();
    const [w, h] = [canvas.width, canvas.height];
    if (!pickFbo || pickSize[0] !== w || pickSize[1] !== h) {
      if (pickFbo) { gl.deleteFramebuffer(pickFbo.fb); gl.deleteTexture(pickFbo.tex); gl.deleteRenderbuffer(pickFbo.rb); }
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      texParams();
      const rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_STENCIL, w, h);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, rb);
      pickFbo = { fb, tex, rb };
      pickSize = [w, h];
    }
    const x = Math.round(((cx - rect.left) / rect.width) * w), y = Math.round((1 - (cy - rect.top) / rect.height) * h);
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, pickFbo.fb);
    gl.viewport(0, 0, w, h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x, y, 1, 1);
    gl.clearColor(0, 0, 0, 0);
    gl.stencilMask(0xff);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    drawScene(true);
    const px = new Uint8Array(4);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clearColor(0, 0, 0, 1);
    if (!px[1]) return null;
    // the point under the pointer, from the stored distance to the eye
    const t = (px[2] + px[3] / 255) / 255;
    const distEye = Math.max(0, state.dist - 3) + t * 6;
    const inv = invert(mul(proj, view));
    let point = null;
    if (inv) {
      const nx = (x + 0.5) / w * 2 - 1, ny = (y + 0.5) / h * 2 - 1;
      const un = (z) => { const p = [nx, ny, z, 1]; const o = [0, 0, 0, 0]; for (let i = 0; i < 4; i++) o[i] = inv[i] * p[0] + inv[4 + i] * p[1] + inv[8 + i] * p[2] + inv[12 + i] * p[3]; return [o[0] / o[3], o[1] / o[3], o[2] / o[3]]; };
      const a = un(-1), b = un(1);
      const eye = eyePosition(view);
      const d = norm3(sub3(b, a));
      point = [eye[0] + d[0] * distEye, eye[1] + d[1] * distEye, eye[2] + d[2] * distEye];
    }
    return { region: px[0] - 1, layer: px[1], point };
  }

  /* ---------------------------------------------------------------- start */
  function fallback(message) {
    root.classList.add("is-fallback");
    root.classList.remove("is-live");
    if (message) say(message);
    drawFlat();
  }
  function startGL() {
    if (!gl || !GEO) {
      fallback(GEO ? "This browser cannot show 3D graphics (WebGL is off), so a picture and a flat electrode map are shown instead. The lists and data still work." : "The 3D model file did not load, so a picture is shown.");
      return;
    }
    try {
      buildMeshes();
      prog = program(VS, FS, BASE_U.concat(["uRamp", "uLut", "uMode", "uHighlight", "uAlpha", "uRim"]));
      pickProg = program(VS, PICK_FS, BASE_U.concat(["uMesh", "uRange"]));
      stencilProg = program(VS, STENCIL_FS, BASE_U);
      if (hasStencil) {
        try {
          capProg = program(CAP_VS, CAP_FS, BASE_U.concat(["uVox", "uVoxMin", "uVoxDim", "uVoxSize", "uVoxCols", "uVoxTex", "uLut", "uRamp", "uKind", "uColor", "uEeg", "uRf",
            "uElec", "uCing", "uCingFront", "uCingBack", "uMedial", "uHighlight", "uSelected", "uPick", "uLayer", "uRange"]));
        } catch (err) {
          capProg = null;
          if (window.console) console.warn("Neuro-VISTA 3D: cut faces are drawn open on this device.", err);
        }
      }
      meshes.forEach(upload);
      buildCapLayers();
      rampTex = texture(rampPixels(RAMPS.eeg), 256);
      lutTex = texture(new Uint8Array(32 * 4), 32);
      quadBuf = gl.createBuffer();
    } catch (err) {
      fallback("The 3D view could not start on this device, so a picture and a flat electrode map are shown instead.");
      if (window.console) console.warn("Neuro-VISTA 3D:", err);
      return;
    }
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); fallback("The graphics card dropped the 3D view. Reload the page to restart it."); });
    root.classList.add("is-live");
    buildMarkers();
    buildLabels();
    buildGizmo();
    wirePointer();
    refreshVisibility();
    setLegend();
    if (isCut()) setPlane(state.plane, { face: false });
    refreshData(false);
    if (state.selected) renderDetail();
    new IntersectionObserver((entries) => {
      visible = entries[0].isIntersecting;
      if (visible && state.foldStart === null && state.fold === 0) state.foldStart = performance.now();
      if (visible) requestDraw();
    }, { threshold: [0, 0.2] }).observe(viewer);
    window.addEventListener("resize", requestDraw);
    if ("ResizeObserver" in window) new ResizeObserver(requestDraw).observe(viewer);
  }

  // Links elsewhere on the page open a tab here: data-open="live", or "live demo" to start
  // the demo signals as well, unless a session is already open. The link itself scrolls.
  document.addEventListener("click", (e) => {
    const link = e.target.closest("[data-open]");
    if (!link || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const [tab, extra] = link.dataset.open.split(" ");
    const mode = tab === "rf" ? "em" : tab;
    if (!MODES[mode]) return;
    touch();
    if (state.mode !== mode) setMode(mode);
    if (extra === "demo" && mode === "live" && !live && !liveLink) connectLive("demo");
  });

  // The panels work at once; the 3D view starts when the section comes near.
  const fromHash = readHash();
  buildPanes();
  wireTabs();
  wirePickers();
  wireDock();
  wireCut();
  wireBar();
  syncDisplay();
  setMode(state.mode, { keepSelection: true, fromHash });
  syncCut();
  if (fromHash) {
    const sec = document.getElementById("brain3d");
    if (sec) requestAnimationFrame(() => sec.scrollIntoView());
  }
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting) return;
      io.disconnect();
      startGL();
    }, { rootMargin: "400px 0px" });
    io.observe(root);
  } else {
    startGL();
  }
})();
