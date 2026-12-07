/* Neuro-VISTA AI: randomized test suite (Node 18+, no dependencies).
   node tests/ai/run-tests.js [--quick]
   Loads the site's own scripts (data, live reader, model weights, AI engine)
   and runs thousands of checks; writes tests/ai/results-node.json. */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..", "..");
const JS = (f) => path.join(ROOT, "docs", "assets", "js", f);
const QUICK = process.argv.includes("--quick");
globalThis.window = globalThis;
for (const f of ["neuro-vista-data.js", "live-signals.js", "nv-ai-weights.js", "nv-ai-engine.js"]) {
  vm.runInThisContext(fs.readFileSync(JS(f), "utf8"), { filename: f });
}
const AI = globalThis.NV_AI, LV = globalThis.NV_LIVE, W = globalThis.NV_AI_WEIGHTS;
const I = AI._internals;

/* ------------------------------------------------------------------ harness */
let seed = 20261207;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const gauss = () => { let s = 0; for (let i = 0; i < 12; i++) s += rand(); return s - 6; };
const pick = (a) => a[Math.floor(rand() * a.length)];
const groups = {};
let current = "setup";
function group(name) { current = name; groups[name] = groups[name] || { pass: 0, fail: 0, failures: [], ms: 0 }; }
function check(cond, msg) {
  const g = groups[current];
  if (cond) g.pass++;
  else { g.fail++; if (g.failures.length < 8) g.failures.push(msg); }
  return !!cond;
}
function timed(name, fn) {
  group(name);
  const t0 = Date.now();
  try { fn(); } catch (err) { check(false, `threw: ${err && err.stack ? err.stack.split("\n").slice(0, 3).join(" | ") : err}`); }
  groups[name].ms += Date.now() - t0;
}
const finite = (v) => typeof v === "number" && isFinite(v);
function deepFinite(o, p, bad) {
  bad = bad || [];
  if (typeof o === "number" && !isFinite(o)) bad.push(p);
  else if (o && typeof o === "object") for (const k of Object.keys(o)) deepFinite(o[k], `${p}.${k}`, bad);
  return bad;
}
const N = (q, full) => (QUICK ? q : full);
const mdl = AI.model();
const M = 108, NP = 20;
const regions = W.region_names;

/* ------------------------------------------------------------- helpers */
function analyse(frame, baseline, extra) {
  return AI.analyse(Object.assign({ frame, baseline, history: [], eeg: null, eegBaseline: null }, extra || {}), { data: globalThis.NV_DATA });
}
const base = AI.synthFrame(null, 0);
function frameWith(spec, noise) { return AI.synthFrame(AI.changeFor(spec), noise === undefined ? 1 : noise, rand); }
// a session as the live test makes it: sweeps at the baseline, then sweeps after the change
function session(spec, opts) {
  opts = opts || {};
  const noise = opts.noise === undefined ? 1 / 3 : opts.noise, hist = [];
  for (let q = 0; q < (opts.nBase || 4); q++) hist.push(AI.synthFrame(null, noise, rand));
  const d = spec ? AI.changeFor(spec) : null;
  for (let q = 0; q < (opts.nNow || 8); q++) hist.push(AI.synthFrame(d, noise, rand));
  return { frame: hist[hist.length - 1], baseline: hist[0], baseFrames: hist.slice(0, opts.nBase || 4), history: hist, mode: opts.mode };
}
function analyseSession(spec, opts) { return AI.analyse(session(spec, opts), { data: globalThis.NV_DATA }); }
function randomTheta(scale) { const th = new Array(NP).fill(0); for (let i = 0; i < 8; i++) th[i] = gauss() * 0.6 * scale; for (let i = 8; i < NP; i++) th[i] = gauss() * 0.15 * scale; return th; }

/* ================================================================ 1. health */
timed("engine health and self-test", () => {
  check(AI.health && AI.health.ok, `self-test: ${JSON.stringify(AI.health)}`);
  check(!AI.modelError(), `model error: ${AI.modelError()}`);
  check(mdl.K === W.anomaly.K && mdl.K > 100, "anomaly dictionary size");
  check(typeof globalThis.NV_LIVE_RF_MODEL === "function", "RF model hook defined");
  for (let k = 0; k < 20; k++) check(AI.selfTest().ok, "self-test repeatable");
});

/* ======================================================= 2. Python vs JS */
timed("same results as the Python trainer", () => {
  const vp = path.join(__dirname, "vectors.json");
  if (!fs.existsSync(vp)) { check(false, "vectors.json missing (run tools/ai/train_export.py)"); return; }
  const V = JSON.parse(fs.readFileSync(vp, "utf8"));
  V.cases.forEach((c, ci) => {
    const F = { d: Float64Array.from(c.d), sd: Float64Array.from(V.sd), ok: Uint8Array.from(W.use) };
    const R = I.infer2(mdl, F, { mode: c.mode });
    for (let p = 0; p < NP; p++) check(Math.abs(R.x[p] - c.x[p]) <= 2e-3 * Math.max(1, Math.abs(c.x[p])), `case ${ci} x[${p}] js ${R.x[p]} py ${c.x[p]}`);
    check(Math.abs(R.mahal - c.mahal) <= 1e-3 * Math.max(1, c.mahal), `case ${ci} mahalanobis js ${R.mahal} py ${c.mahal}`);
    let bk = 0, bv = -Infinity;
    for (const H of [R.blood, R.rel]) for (let k = 0; k < mdl.K; k++) if (H.lbf[k] > bv) { bv = H.lbf[k]; bk = k; }
    check(Math.abs(bv - c.best_lbf) <= 2e-3 * Math.max(1, Math.abs(c.best_lbf)), `case ${ci} best score js ${bv} py ${c.best_lbf}`);
    check(bk === c.best_k, `case ${ci} best candidate js ${bk} py ${c.best_k}`);
  });
});

/* ======================================================== 3. linear algebra */
timed("linear algebra", () => {
  for (let t = 0; t < N(100, 400); t++) {
    const n = 2 + Math.floor(rand() * 40);
    const A = new Float64Array(n * n), G = new Float64Array(n * n);
    for (let i = 0; i < n * n; i++) G[i] = gauss();
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { let s = 0; for (let k = 0; k < n; k++) s += G[i * n + k] * G[j * n + k]; A[i * n + j] = s + (i === j ? 0.1 : 0); }
    const L = I.cholesky(A, n);
    if (!check(!!L, "cholesky failed on an SPD matrix")) continue;
    let err = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { let s = 0; for (let k = 0; k < n; k++) s += L[i * n + k] * L[j * n + k]; err = Math.max(err, Math.abs(s - A[i * n + j])); }
    check(err < 1e-8 * n * n, `L L' differs by ${err}`);
  }
  const bad = Float64Array.from([1, 2, 2, 1]);
  check(I.cholesky(bad, 2) === null, "indefinite matrix rejected");
  [[3.84, 1, 0.05], [6.63, 1, 0.01], [18.3, 10, 0.05], [124.3, 100, 0.05]].forEach(([x, k, p]) => check(Math.abs(I.chi2Tail(x, k) - p) < 0.012, `chi-square tail ${x},${k}`));
});

/* ============================================================ 4. parsers */
function touchstone(n, fmt, unit, F, vals) {
  const mult = { HZ: 1e9, KHZ: 1e6, MHZ: 1e3, GHZ: 1 }[unit];
  let s = `! generated\n# ${unit} S ${fmt} R 50\n`;
  if (rand() < 0.5) s = `! comment line\n${s}! another\n`;
  F.forEach((f, k) => {
    const nums = [];
    for (let e = 0; e < n * n; e++) {
      const db = vals[k][e], mag = Math.pow(10, db / 20), ph = (rand() - 0.5) * 340;
      if (fmt === "DB") nums.push(db.toFixed(6), ph.toFixed(3));
      else if (fmt === "MA") nums.push(mag.toExponential(9), ph.toFixed(3));
      else nums.push((mag * Math.cos(ph * Math.PI / 180)).toExponential(9), (mag * Math.sin(ph * Math.PI / 180)).toExponential(9));
    }
    const per = rand() < 0.5 ? 8 : 4;   // line wrapping as many tools write it
    let line = (f * mult).toPrecision(10);
    nums.forEach((x, i) => { line += (i % per === 0 && i ? "\n" : " ") + x; });
    s += line + (rand() < 0.3 ? "  ! end\n" : "\n");
  });
  return s;
}
timed("Touchstone reader (random valid files)", () => {
  for (let t = 0; t < N(150, 600); t++) {
    const n = pick([1, 2, 3, 4, 8]), fmt = pick(["DB", "MA", "RI"]), unit = pick(["HZ", "KHZ", "MHZ", "GHZ"]);
    const nf = 1 + Math.floor(rand() * 30);
    const F = Array.from({ length: nf }, (_, k) => 3.3 + (0.4 * k) / Math.max(1, nf - 1));
    const vals = F.map(() => Array.from({ length: n * n }, () => -5 - rand() * 80));
    const r = LV.parseTouchstone(touchstone(n, fmt, unit, F, vals), n);
    check(r.n === n && r.f.length === nf, `ports/frequencies ${r.n}/${r.f.length}`);
    let worst = 0;
    for (let k = 0; k < nf; k++) {
      check(Math.abs(r.f[k] - F[k]) < 1e-6, `frequency ${r.f[k]} vs ${F[k]}`);
      for (let e = 0; e < n * n; e++) {
        const i = n === 2 ? e % 2 : Math.floor(e / n), j = n === 2 ? Math.floor(e / 2) : e % n;
        worst = Math.max(worst, Math.abs(r.mag[i * n + j][k] - vals[k][e]));
      }
    }
    check(worst < 1e-3, `|S| error ${worst} dB (${fmt}, ${unit}, ${n} ports)`);
  }
});
timed("Touchstone reader (broken files fail cleanly)", () => {
  for (let t = 0; t < N(100, 400); t++) {
    const n = pick([2, 4, 8]);
    const F = [3.4, 3.5, 3.6];
    let s = touchstone(n, "DB", "GHZ", F, F.map(() => Array.from({ length: n * n }, () => -20)));
    const cut = Math.floor(rand() * s.length * 0.9) + 10;
    s = s.slice(0, cut) + (rand() < 0.5 ? "" : " 1.0");
    try {
      const r = LV.parseTouchstone(s, n);
      check(r.n === n && r.mag.length === n * n, "a cut file that parses must still be well formed");
    } catch (err) {
      check(err instanceof Error && /Touchstone|ports/.test(err.message), `unhelpful error: ${err.message}`);
    }
  }
});
timed("JSON reader (S-parameters, EEG, spectra, junk)", () => {
  for (let t = 0; t < N(100, 400); t++) {
    const kind = pick(["s", "eeg", "fft", "bp", "junk"]);
    let obj;
    if (kind === "s") { const n = pick([2, 8]); obj = { f_ghz: [3.4, 3.5, 3.6], mag_db: Array.from({ length: n * n }, () => [-10, -11, -12]) }; }
    else if (kind === "eeg") obj = { fs: 256, channels: ["Fp1", "O1", "Cz"], data: [Array(600).fill(0).map(() => gauss()), Array(600).fill(1), Array(600).fill(0).map(() => gauss())] };
    else if (kind === "fft") obj = { f_hz: Array.from({ length: 200 }, (_, k) => k * 0.25), channels: ["O1", "O2"], psd: [Array(200).fill(1), Array(200).fill(2)] };
    else if (kind === "bp") obj = { eeg: { O1: { delta: 0.2, theta: 0.2, alpha: 0.4, beta: 0.2 } } };
    else obj = pick([{}, { a: 1 }, [], { mag_db: 3 }, { fs: "x" }]);
    try {
      const r = LV.parseJSON(JSON.stringify(obj));
      const want = { s: "sparams", eeg: "eeg", fft: "eegfft", bp: "bandpower" }[kind];
      check(r.kind === want, `kind ${r.kind} for ${kind}`);
    } catch (err) {
      check(kind === "junk" || (kind === "s" && false), `${kind} rejected: ${err.message}`);
    }
  }
});

/* ======================================================= 5. EEG features */
timed("EEG band powers on synthetic rhythms", () => {
  for (let t = 0; t < N(80, 300); t++) {
    const fs_ = pick([128, 250, 256, 500, 512]), fa = 8.2 + rand() * 4.3, amp = 5 + rand() * 40;
    const n = fs_ * 10, x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = amp * Math.sin(2 * Math.PI * fa * i / fs_) + gauss() * amp * 0.1 + 3 * Math.sin(2 * Math.PI * 50 * i / fs_);
    const p = LV.bandPowers(x, fs_);
    check(p && p.alpha > 0.7, `alpha share ${p && p.alpha} at ${fa.toFixed(2)} Hz`);
    check(p && Math.abs(p.paf - fa) < 0.35, `peak alpha ${p && p.paf} vs ${fa.toFixed(2)}`);
    check(p && Math.abs(p.delta + p.theta + p.alpha + p.beta - 1) < 0.05 + (p.hf || 0), "band shares add up");
    check(p && p.mains > 0 && p.mains < 0.5, "mains share");
    check(p && finite(p.entropy) && p.entropy >= 0 && p.entropy <= 1, "entropy in [0, 1]");
  }
});
timed("EEG spectra sent by the board (FFT input)", () => {
  for (let t = 0; t < N(80, 300); t++) {
    const df = pick([0.25, 0.5, 1, 0.125]), top = pick([64, 100, 128]), fp = 8 + rand() * 4.5;
    const f = [], psd = [], mag = [];
    for (let k = 0; k * df <= top; k++) { const x = k * df; f.push(x); const v = 1 / (1 + x) + 20 * Math.exp(-Math.pow((x - fp) / 0.6, 2)); psd.push(v); mag.push(Math.sqrt(v)); }
    const a = LV.fftFeatures(f, psd, false), b = LV.fftFeatures(f, mag, true);
    check(a && Math.abs(a.paf - fp) < Math.max(0.3, df), `PAF ${a && a.paf} vs ${fp.toFixed(2)} (df ${df})`);
    check(a && b && Math.abs(a.alpha - b.alpha) < 1e-6, "psd and amplitude give the same shares");
    check(a && a.alpha > 0.5, "alpha dominant");
  }
  check(LV.fftFeatures([1, 2], [1, 2]) === null, "too few bins rejected");
  check(LV.fftFeatures([0, 1, 2, 3, 4, 5, 6, NaN], [1, 1, 1, 1, 1, 1, 1, 1]) === null, "NaN bins rejected");
});
timed("live session with random message streams", () => {
  for (let t = 0; t < N(60, 300); t++) {
    const S = new LV.Session();
    const fsr = pick([128, 256, 500]);
    let sframes = 0;
    for (let m = 0; m < 40; m++) {
      const r = rand();
      try {
        if (r < 0.1) S.handle({ type: "meta", fs: fsr, channels: ["Fp1", "O1", "Cz", "T7"], ports: 8, f0_ghz: 3.5 });
        else if (r < 0.45) S.handle({ type: "eeg", data: Array.from({ length: 32 }, () => [gauss(), gauss(), gauss(), gauss()]) });
        else if (r < 0.65) { S.handle(AI.demoSweep(pick(["none", "bleed", "atrophy", "loose"]), rand() * 60)); sframes++; }
        else if (r < 0.8) S.handle({ type: "eeg_fft", f_hz: Array.from({ length: 160 }, (_, k) => k * 0.25), channels: ["O1", "O2"], psd: [Array(160).fill(1), Array(160).fill(0)] });
        else if (r < 0.85) S.setBaseline();
        else S.handle(pick([null, 5, "x", {}, { type: "eeg" }, { type: "sparams", f_ghz: [3.5], mag_db: [[1], [2], [3]] }]));
      } catch (err) {
        check(/n × n|ports|JSON/.test(err.message), `session threw: ${err.message}`);
      }
      if (S.samples && rand() < 0.2) S.computeEEG();
    }
    check(S.history.length <= 16 && S.baseFrames.length <= 4, "history bounded");
    check(!S.baseline || S.baseFrames[0] === S.baseline, "baseline sweeps start at the baseline");
    check(!S.rf || (S.baseline && S.baseline.n === S.rf.n), "baseline matches frame size");
    check(S.sFrames >= 0, "frame count");
  }
});

/* ===================================================== 6. engine on random data */
timed("engine on random physics-based data", () => {
  let slow = 0;
  for (let t = 0; t < N(150, 1000); t++) {
    const spec = { theta: randomTheta(rand() * 1.5) };
    if (rand() < 0.4) spec.anomaly = { k: Math.floor(rand() * mdl.K), kind: pick(["blood", "rel"]), amp: (rand() - 0.3) * 1.2 };
    if (rand() < 0.3) { spec.nuisance = new Array(24).fill(0); spec.nuisance[Math.floor(rand() * 24)] = gauss() * 1.5; }
    const fr = frameWith(spec, rand() * 2);
    const hist = rand() < 0.5 ? [base, frameWith({}, 1), frameWith({}, 1), fr] : [];
    const t0 = Date.now();
    const rep = analyse(fr, base, { history: hist });
    if (Date.now() - t0 > 400) slow++;
    const bad = deepFinite(JSON.parse(JSON.stringify(AI.reportJSON())), "report");
    check(bad.length === 0, `non-finite values at ${bad.slice(0, 3)}`);
    check(rep.agents.every((a) => ["ok", "warn", "skip"].includes(a.status)), `agent states ${rep.agents.map((a) => `${a.name}:${a.status}:${a.error || ""}`).join(",")}`);
    check(rep.csf && rep.csf.regions.length === 8 && rep.csf.regions.every((r) => r.sd_mm > 0), "CSF table");
    const sp = rep.csf.stage.probs.reduce((a, b) => a + b, 0);
    check(Math.abs(sp - 1) < 0.01, `stage probabilities sum ${sp}`);
    check(rep.anomaly.findings.every((f) => f.probability >= 0 && f.probability <= 1 && f.score > rep.anomaly.threshold), "findings above threshold");
    check(rep.anomaly.findings.length <= 3, "at most three findings");
    check(rep.physics && finite(rep.physics.mahal_per_dof), "physics check value");
    check(JSON.stringify(AI.reportJSON()).length < 250000, "report size");
  }
  check(slow < N(10, 30), `${slow} slow analyses (> 400 ms)`);
});
timed("engine on damaged or odd data (fails cleanly)", () => {
  const mutations = [
    (f) => { f.mag[Math.floor(rand() * 64)][Math.floor(rand() * 41)] = NaN; },
    (f) => { for (let e = 0; e < 64; e++) f.mag[e] = f.mag[e].slice(15, 26); f.f = f.f.slice(15, 26); },   // narrow sweep
    (f) => { for (let e = 0; e < 64; e++) f.mag[e] = f.mag[e].slice(20, 21); f.f = f.f.slice(20, 21); },   // one frequency
    (f) => { f.n = 4; f.mag = f.mag.slice(0, 16); },                                                     // wrong headset
    (f) => { f.mag[9] = f.mag[9].map(() => -0.5); },                                                    // antenna off the head
    (f) => { f.mag.forEach((m) => { for (let k = 0; k < m.length; k++) m[k] += 40; }); },              // impossible gains
    (f) => { f.mag[3] = f.mag[3].map((v) => v - 25); },                                                 // non-reciprocal path
    (f) => { f.mag.forEach((m, e) => { if (e % 9 !== 0) for (let k = 0; k < m.length; k++) m[k] = -140; }); }, // no transmission
  ];
  for (let t = 0; t < N(150, 600); t++) {
    const fr = frameWith({ theta: randomTheta(rand()) }, 1);
    const mut = pick(mutations);
    mut(fr);
    let rep;
    try { rep = analyse(fr, base); } catch (err) { check(false, `analyse threw: ${err.message}`); continue; }
    check(rep && Array.isArray(rep.agents), "report produced");
    check(rep.agents.every((a) => a.status !== "fail" || (a.error && a.error.length)), "a failed agent says why");
    const bad = deepFinite(JSON.parse(JSON.stringify(AI.reportJSON() || {})), "r");
    check(bad.length === 0, `non-finite values ${bad.slice(0, 3)}`);
    if (fr.n === 4) check(rep.features.status === "warn" && /8-antenna/.test(rep.features.reason) && rep.summary.lines.some((l) => /8-antenna/.test(l)), "4-port data refused with a message");
  }
});

/* =============================================== 7. accuracy self-consistency */
const thr = W.anomaly.threshold.fixed;
timed("no change: false findings", () => {
  let falseFind = 0, falseCsf = 0, n = N(100, 400);
  for (let t = 0; t < n; t++) {
    const rep = analyseSession(null, { noise: pick([1 / 3, 1, 1.5]) });
    if (rep.anomaly.findings.length) falseFind++;
    if (rep.csf.regions.some((r) => r.flag === "increase" || r.flag === "decrease")) falseCsf++;
    check(!(rep.csf.broad_change && rep.csf.broad_change.detected), "no broad change without a change");
  }
  check(falseFind / n <= 0.03, `false anomaly rate ${(falseFind / n).toFixed(3)}`);
  check(falseCsf / n <= 0.05, `false CSF flag rate ${(falseCsf / n).toFixed(3)}`);
  groups[current].rates = { false_anomaly: falseFind / n, false_csf: falseCsf / n, n };
});
timed("bleeds: found where the physics says they are visible", () => {
  const vis = AI.visibility("fixed", 1 / 3), rows = [];
  let hiN = 0, hiHit = 0, loN = 0, loHit = 0, regionOk = 0;
  const reps = N(3, 8);
  for (let r = 0; r < 8; r++) for (const kind of [0, 1]) {
    const k = AI.bestCandidate(r, kind);
    if (k < 0) continue;
    let hit = 0;
    for (let t = 0; t < reps; t++) {
      const rep = analyseSession({ anomaly: { k, kind: "blood", amp: 1.0 } });
      const f = rep.anomaly.findings[0];
      if (f) { hit++; regionOk += f.region === regions[mdl.cand.region[k]] ? 1 : 0; }
    }
    rows.push({ region: regions[r], shape: kind ? "extra-axial" : "blob", volume_ml: mdl.cand.volume_ml[k], snr: +vis[k].toFixed(2), found: hit / reps });
    if (vis[k] >= 5) { hiN += reps; hiHit += hit; }
    if (vis[k] < 2) { loN += reps; loHit += hit; }
  }
  groups[current].rates = { visible_snr5_found: hiN ? hiHit / hiN : null, faint_snr2_found: loN ? loHit / loN : null, right_region_of_found: regionOk / Math.max(1, rows.reduce((a, b) => a + b.found * reps, 0)), table: rows };
  check(hiN > 0, "some candidates are visible at 0.01 dB");
  if (hiN) check(hiHit / hiN >= 0.7, `visible bleeds found ${(hiHit / hiN).toFixed(2)}`);
  if (loN) check(loHit / loN <= 0.35, `faint bleeds should mostly be missed, found ${(loHit / loN).toFixed(2)}`);
});
timed("CSF thickening: found where the array sees it, 'not measured' where it does not", () => {
  const out = {}, n = N(4, 12);
  for (let r = 0; r < 8; r++) {
    const th = new Array(NP).fill(0);
    th[r] = 2.5;
    const o = out[regions[r]] = { n: 0, flagged: 0, not_measured: 0, est: 0 };
    for (let t = 0; t < n; t++) {
      const row = analyseSession({ theta: th }).csf.regions[r];
      o.n++; o.flagged += row.flag === "increase"; o.not_measured += row.flag === "not_measured"; o.est += row.delta_mm;
    }
    o.flagged /= o.n; o.not_measured /= o.n; o.mean_estimate_mm = +(o.est / o.n).toFixed(2); delete o.est;
  }
  groups[current].rates = out;
  ["parietal_L", "parietal_R"].forEach((r) => check(out[r].flagged >= 0.6, `${r} 2.5 mm flagged ${out[r].flagged}`));
  ["temporal_L", "temporal_R"].forEach((r) => check(out[r].not_measured === 1, `${r} should be reported as not measured (${JSON.stringify(out[r])})`));
});
timed("loose antenna is blamed on the antenna, not the brain", () => {
  const n = N(32, 120);
  let right = 0, noFind = 0;
  for (let t = 0; t < n; t++) {
    const a = t % 8, nu = new Array(24).fill(0);
    nu[a] = 2.0 + rand(); nu[16 + a] = -1.0 - rand();
    const rep = analyseSession({ nuisance: nu });
    const flagged = rep.physics.antennas.filter((x) => x.flag).map((x) => x.antenna - 1);
    right += flagged.includes(a);
    noFind += rep.anomaly.findings.length === 0 && rep.csf.regions.every((x) => x.flag !== "increase" && x.flag !== "decrease");
  }
  groups[current].rates = { antenna_flagged: right / n, no_false_finding: noFind / n };
  check(right / n >= 0.8, `moved antenna flagged ${(right / n).toFixed(2)}`);
  check(noFind / n >= 0.8, `no false finding ${(noFind / n).toFixed(2)}`);
});
timed("re-seated setup", () => {
  const n = N(20, 80);
  let falseFind = 0;
  for (let t = 0; t < n; t++) {
    const nu = Array.from({ length: 24 }, (_, i) => gauss() * (i < 16 ? 0.4 : 0.25));
    const rep = analyseSession({ nuisance: nu }, { mode: "reseated" });
    falseFind += rep.anomaly.findings.length > 0;
    check(rep.setup && /taken off/.test(rep.setup), "setup recorded");
  }
  check(falseFind / n <= 0.1, `false findings with re-seated antennas ${(falseFind / n).toFixed(2)}`);
  groups[current].rates = { false_finding: falseFind / n };
});

timed("full-wave truth cases through the browser engine", () => {
  const fp = path.join(__dirname, "fullwave-cases.json");
  if (!fs.existsSync(fp)) { check(false, "fullwave-cases.json missing"); return; }
  const FW = JSON.parse(fs.readFileSync(fp, "utf8"));
  const rows = {};
  const reps = N(3, 8);
  Object.entries(FW).forEach(([name, c]) => {
    const d = Float64Array.from(c.d);
    const out = { fixed: { finding: 0, kinds: {}, regions: {}, csf_flags: {}, antennas: {}, fits: 0, broad: 0 }, reseated: { stage: {} } };
    for (let t = 0; t < reps; t++) {
      const hist = [];
      for (let q = 0; q < 4; q++) hist.push(AI.synthFrame(null, 1 / 3, rand));
      for (let q = 0; q < 8; q++) hist.push(AI.synthFrame(d, 1 / 3, rand));
      const inp = { frame: hist[11], baseline: hist[0], baseFrames: hist.slice(0, 4), history: hist };
      const r = AI.analyse(Object.assign({ mode: "fixed" }, inp), { data: globalThis.NV_DATA });
      const o = out.fixed;
      if (r.anomaly.findings.length) { o.finding++; const f = r.anomaly.findings[0]; o.kinds[f.kind] = (o.kinds[f.kind] || 0) + 1; o.regions[f.region] = (o.regions[f.region] || 0) + 1; }
      r.csf.regions.filter((x) => x.flag === "increase" || x.flag === "decrease").forEach((x) => { o.csf_flags[`${x.region}:${x.flag}`] = (o.csf_flags[`${x.region}:${x.flag}`] || 0) + 1; });
      r.physics.antennas.filter((a) => a.flag).forEach((a) => { o.antennas[a.antenna] = (o.antennas[a.antenna] || 0) + 1; });
      o.fits += r.physics.fits ? 1 : 0;
      o.broad += r.csf.broad_change && r.csf.broad_change.detected ? 1 : 0;
      const r2_ = AI.analyse(Object.assign({ mode: "reseated" }, inp), { data: globalThis.NV_DATA });
      out.reseated.stage[r2_.csf.stage.most_likely] = (out.reseated.stage[r2_.csf.stage.most_likely] || 0) + 1;
    }
    out.fixed.finding /= reps; out.fixed.fits /= reps; out.fixed.broad /= reps;
    rows[name] = out;
  });
  groups[current].rates = rows;
  const sub = rows.subdural_R1_r16.fixed;
  check(sub.finding >= 0.8 && (sub.kinds.bleed || 0) >= 0.8 * reps, `subdural bleed found as a bleed: ${JSON.stringify(sub)}`);
  check(Object.keys(sub.regions).every((r) => /parietal_R|temporal_R/.test(r)), `subdural placed on the right side: ${JSON.stringify(sub.regions)}`);
  const ant = rows.antenna_B_moved_1p5mm.fixed;
  check((ant.antennas[3] || 0) >= 0.8 * reps, `moved antenna 3 flagged: ${JSON.stringify(ant.antennas)}`);
  check(ant.finding <= 0.2 && Object.keys(ant.csf_flags).length === 0, `moved antenna not called a lesion: ${JSON.stringify(ant)}`);
  const par = rows.csf_parietal_LR.fixed;
  check(Object.keys(par.csf_flags).some((k) => /parietal_.*increase/.test(k)), `parietal CSF thickening flagged: ${JSON.stringify(par.csf_flags)}`);
  ["bleed_deep_r9_d40", "oedema_crownFR_r12_d12"].forEach((n) => check(rows[n].fixed.finding <= 0.25, `${n}: below the noise, no finding expected: ${JSON.stringify(rows[n].fixed)}`));
  ["stage_mild_props", "stage_moderate"].forEach((n) => {
    check(!rows[n].reseated.stage.normal || rows[n].reseated.stage.normal < reps, `${n}: staging sees a change against a reference: ${JSON.stringify(rows[n].reseated.stage)}`);
    check(rows[n].fixed.broad >= 0.8 && rows[n].fixed.finding <= 0.2, `${n}: a broad change is recognised, not called a bleed: ${JSON.stringify(rows[n].fixed)}`);
  });
  Object.keys(rows).filter((n) => !n.startsWith("stage_")).forEach((n) => check(rows[n].fixed.broad === 0, `${n}: no broad change claimed: ${rows[n].fixed.broad}`));
});

/* ======================================================= 8. EEG agent */
timed("EEG agent on synthetic channel sets", () => {
  const chans = ["Fp1", "Fp2", "F7", "F3", "Fz", "F4", "F8", "T7", "C3", "Cz", "C4", "T8", "P7", "P3", "Pz", "P4", "P8", "O1", "O2"];
  for (let t = 0; t < N(80, 300); t++) {
    const per = {}, slowCh = pick(["T7", "P3", "O2", "F8", null]);
    chans.forEach((c) => {
      let d = 0.17 + rand() * 0.03, th = 0.11 + rand() * 0.02, a = 0.45 + rand() * 0.05;
      if (c === slowCh) { d *= 2.5; th *= 2; a *= 0.4; }
      const b = Math.max(0.05, 1 - d - th - a);
      per[c] = { delta: d, theta: th, alpha: a, beta: b, paf: 9.5 + rand(), quality: { level: rand() < 0.05 ? "flat" : "good" } };
    });
    const e = I.eegAnalyse(per, null, globalThis.NV_DATA);
    check(finite(e.global.slowing) && e.channels > 10, "global values");
    if (slowCh && per[slowCh].quality.level === "good") {
      const mirror = { T7: "T8", P3: "P4", O2: "O1", F8: "F7" }[slowCh];
      if (per[mirror].quality.level === "good") check(e.focal.some((f) => f.channel === slowCh), `focal slowing at ${slowCh} missed`);
    }
    if (!slowCh) check(e.focal.length === 0, "no focal slowing invented");
    check(e.between_hc_ad === null || finite(e.between_hc_ad), "group scale value");
  }
});

timed("task protocol agent", () => {
  const post = ["O1", "O2", "Oz", "P3", "P4", "Pz", "POz"], front = ["Fz", "F3", "F4", "FCz"], cent = ["C3", "C4", "Cz"];
  for (let t = 0; t < N(40, 150); t++) {
    const store = I.newProtocol();
    const react = 1 + rand() * 3, cog = 1 + rand(), mu = 0.4 + rand() * 0.8;
    let clock = 0;
    const per = (task) => {
      const o = {};
      ["Fp1", "Fp2", "F3", "F4", "Fz", "FCz", "C3", "C4", "Cz", "P3", "P4", "Pz", "POz", "O1", "O2", "Oz", "T7", "T8"].forEach((c) => {
        let a = 0.3, th = 0.12;
        if (post.includes(c) && task === "rest_ec") a *= react;
        if (front.includes(c) && task === "cognitive") th *= cog;
        if (cent.includes(c) && task === "motor") a *= mu;
        o[c] = { alpha: a, theta: th, delta: 0.2, beta: 0.15, quality: { level: "good" } };
      });
      return o;
    };
    let res;
    for (const [task, secs] of [["rest_ec", 61], ["rest_eo", 61], ["cognitive", 91], ["motor", 61]]) {
      for (let s = 0; s < secs; s += 2) { clock += 2000; res = I.protocolStep(store, per(task), task, clock); }
    }
    check(Math.abs(res.alpha_reactivity - react) < 0.02, `reactivity ${res.alpha_reactivity} vs ${react.toFixed(2)}`);
    check(Math.abs(res.cognitive_theta_ratio - cog) < 0.02, `cognitive theta ${res.cognitive_theta_ratio} vs ${cog.toFixed(2)}`);
    check(Math.abs(res.motor_mu_ratio - mu) < 0.02, `motor mu ${res.motor_mu_ratio} vs ${mu.toFixed(2)}`);
    check(res.next === "Protocol complete." && res.steps.every((d) => d.done), `protocol progress ${res.next}`);
    check((res.status === "warn") === (res.alpha_reactivity < 1.3), "low reactivity flagged");
  }
  const S = new LV.Session();
  S.handle({ type: "marker", task: "rest_eo" });
  check(S.task === "rest_eo" && S.markers.length === 1, "device markers set the task");
});

/* ================================================ 9. supervisor, auto-restart */
timed("supervisor restarts failing agents", () => {
  const agents = I.AGENTS;
  const orig = agents.map((a) => a.run);
  for (let t = 0; t < N(60, 250); t++) {
    const victim = Math.floor(rand() * agents.length);
    const mode = pick(["once", "always", "random"]);
    let calls = 0;
    agents[victim].run = function (ctx, safe) {
      calls++;
      if (mode === "once" && calls === 1) throw new Error("injected fault");
      if (mode === "always") throw new Error("injected fault");
      if (mode === "random" && rand() < 0.5) throw new Error("injected fault");
      return orig[victim].call(this, ctx, safe);
    };
    const S = new I.Supervisor();
    let ctxOut;
    try {
      for (let c = 0; c < 3; c++) ctxOut = S.run(mdl, { frame: frameWith({}, 1), baseline: base, history: [] }, globalThis.NV_DATA).ctx;
      const st = ctxOut.results[agents[victim].name].status;
      const ran = calls > 0;
      if (mode === "once") check(["ok", "warn", "skip"].includes(st), `recovered from one fault: ${st}`);
      if (mode === "always" && ran) check(["fail", "restarting"].includes(st) && S.restarts >= 1, `persistent fault reported: ${st}`);
      if (mode === "always" && !ran) check(st === "skip", `an agent with nothing to do is skipped: ${st}`);
      check(S.log.length > 0 || mode === "random" || !ran, "faults logged");
      Object.keys(ctxOut.results).forEach((k) => check(ctxOut.results[k] && ctxOut.results[k].status, `agent ${k} result`));
    } catch (err) {
      check(false, `supervisor let an error through: ${err.message}`);
    }
    agents[victim].run = orig[victim];
  }
});
timed("engine restarts itself after a crash", () => {
  const S = new LV.Session();
  for (let k = 0; k < 6; k++) S.handle(AI.demoSweep("none", k));
  const ok1 = AI.update(S, { force: true });
  check(ok1 && !ok1.error, "first update");
  const saved = I.AGENTS[1].run;
  I.AGENTS[1].run = () => { throw new Error("injected"); };
  const r2 = AI.update(S, { force: true });
  check(r2 && Array.isArray(r2.agents), "update survives a failing agent");
  I.AGENTS[1].run = saved;
  const before = AI.supervisor().restarts;
  AI.restart("test");
  const r3 = AI.update(S, { force: true });
  check(r3 && !r3.error && AI.supervisor().cycles >= 1, "fresh engine works after restart");
  check(AI.supervisor().log.some((l) => /restarted/.test(l.text)), "restart logged");
  check(before >= 0, "counter");
});

/* ======================================================== 10. reports */
timed("report HTML is safe and complete", () => {
  for (let t = 0; t < N(60, 250); t++) {
    const spec = rand() < 0.5 ? { anomaly: { k: AI.bestCandidate(null, 0), kind: "blood", amp: 0.9 } } : { theta: randomTheta(1) };
    const name = pick(["<script>alert(1)</script>", "Ann & Bob", "\"quoted\"", "रोगी १", "x".repeat(60), null]);
    AI.analyse({ frame: frameWith(spec, 1), baseline: base, history: [] }, { patient: name, source: "demo signals", data: globalThis.NV_DATA });
    const rep = AI.reportJSON();
    const html = AI.reportHTML(rep);
    check(!/<script>/i.test(html), "script tags escaped");
    check(!/undefined|NaN/.test(html), `undefined or NaN in the report: ${(html.match(/.{30}(undefined|NaN).{30}/) || [""])[0]}`);
    check(/Limits/.test(html) && /CSF, lobe by lobe/.test(html), "report sections present");
    const again = JSON.parse(JSON.stringify(rep));
    check(AI.reportHTML(again) === html, "a saved report renders the same");
  }
  const rf = globalThis.NV_LIVE_RF_MODEL({ f_ghz: [3.5], ports: 8, mag_db: [], baseline_db: [] });
  check(rf && typeof rf.min === "number" && rf.max > rf.min && rf.regions, "3D map hook output");
});

/* ======================================================== 11. demos */
timed("demo scenarios give the expected answer", () => {
  const kb = AI.bestCandidate(null, 1), wantRegion = regions[mdl.cand.region[kb]];
  const want = { none: (r) => !r.anomaly.findings.length, bleed: (r) => r.anomaly.findings.some((f) => f.kind === "bleed" && f.region === wantRegion),
                 atrophy: (r) => r.csf.regions.some((x) => x.flag === "increase" && /parietal/.test(x.region)),
                 loose: (r) => r.physics.antennas[2].flag && !r.anomaly.findings.length };
  const rates = {};
  Object.keys(want).forEach((sc) => {
    let ok = 0;
    const n = N(10, 40);
    for (let t = 0; t < n; t++) {
      const S = new LV.Session();
      S.handle(AI.demoSweep(sc, 0));
      S.setBaseline();
      for (let s = 1; s <= 4; s++) S.handle(AI.demoSweep(sc, s));
      for (let s = 1; s <= 30; s++) S.handle(AI.demoSweep(sc, 14 + s));
      const rep = AI.analyse({ frame: S.rf, baseline: S.baseline, baseFrames: S.baseFrames, history: S.history }, { data: globalThis.NV_DATA });
      ok += want[sc](rep) ? 1 : 0;
    }
    rates[sc] = ok / n;
    check(ok / n >= 0.8, `${sc}: ${ok}/${n}`);
  });
  groups[current].rates = rates;
});

/* ================================================================ summary */
let pass = 0, fail = 0;
const out = { when: new Date().toISOString(), quick: QUICK, engine: AI.version, model: W.version, model_built: W.created, groups: {} };
Object.entries(groups).forEach(([k, g]) => {
  pass += g.pass; fail += g.fail;
  out.groups[k] = { pass: g.pass, fail: g.fail, ms: g.ms, failures: g.failures, rates: g.rates };
  console.log(`${g.fail ? "FAIL" : "ok  "} ${k}: ${g.pass} passed${g.fail ? `, ${g.fail} failed` : ""} (${(g.ms / 1000).toFixed(1)} s)`);
  g.failures.forEach((f) => console.log(`       - ${f}`));
  if (g.rates) console.log(`       ${JSON.stringify(g.rates)}`);
});
out.total = { pass, fail };
console.log(`\n${pass + fail} checks: ${pass} passed, ${fail} failed`);
if (!QUICK) fs.writeFileSync(path.join(__dirname, "results-node.json"), JSON.stringify(out, null, 1));
process.exit(fail ? 1 : 0);
