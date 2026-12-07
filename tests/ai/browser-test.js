/* Neuro-VISTA AI: end-to-end tests of the real page in headless Chromium.
   node tests/ai/browser-test.js [--cycles N] [--shots DIR]
   Needs Playwright (npm i -D playwright, or set PLAYWRIGHT_MODULE). Serves docs/
   on a local port, fakes the clock to run the demo quickly, and checks the AI
   panel, the Reports section, Save results, printing, opening a saved report,
   recorded files, fault injection with auto-restart, and random UI sessions. */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..", "..");
const DOCS = path.join(ROOT, "docs");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const CYCLES = Number(arg("--cycles", 40));
const SHOTS = arg("--shots", null);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const results = { checks: 0, failed: 0, failures: [], steps: [] };
function check(cond, msg) { results.checks++; if (!cond) { results.failed++; results.failures.push(msg); console.log(`  FAIL ${msg}`); } return !!cond; }
function step(name) { console.log(`- ${name}`); results.steps.push(name); }
let seed = 4242;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const pick = (a) => a[Math.floor(rand() * a.length)];

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff": "font/woff", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".mp4": "video/mp4" };
function serve() {
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split("?")[0]);
    const p = path.normalize(path.join(DOCS, u === "/" ? "index.html" : u));
    if (!p.startsWith(DOCS)) { res.writeHead(403); res.end(); return; }
    fs.readFile(p, (err, data) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { "Content-Type": MIME[path.extname(p)] || "application/octet-stream" });
      res.end(data);
    });
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server)));
}

// synthetic recordings made with the engine itself (Node side)
function makeFiles(dir) {
  globalThis.window = globalThis;
  for (const f of ["neuro-vista-data.js", "live-signals.js", "nv-ai-weights.js", "nv-ai-engine.js"]) vm.runInThisContext(fs.readFileSync(path.join(DOCS, "assets", "js", f), "utf8"));
  const AI = globalThis.NV_AI;
  const k = AI.bestCandidate(AI.model().regions.indexOf("frontal_R"), 1);
  const frames = {};
  for (let q = 1; q <= 4; q++) frames[`baseline-${q}.s8p`] = AI.synthFrame(null, 1 / 3);
  for (let q = 1; q <= 8; q++) frames[`followup-${q}.s8p`] = AI.synthFrame(AI.changeFor({ anomaly: { k, kind: "blood", amp: 1 } }), 1 / 3);
  frames["baseline.s8p"] = frames["baseline-1.s8p"];
  frames["followup.s8p"] = frames["followup-8.s8p"];
  const out = {};
  Object.entries(frames).forEach(([name, fr]) => {
    let s = "! synthetic NV 01 sweep made by the AI engine for tests\n# GHz S DB R 50\n";
    for (let q = 0; q < fr.f.length; q++) {
      let line = fr.f[q].toFixed(4);
      for (let e = 0; e < 64; e++) line += ` ${fr.mag[e][q].toFixed(5)} 0`;
      s += line + "\n";
    }
    out[name] = path.join(dir, name);
    fs.writeFileSync(out[name], s);
  });
  out.sweeps = Object.keys(frames).filter((n) => /-\d+\.s8p$/.test(n)).map((n) => out[n]);
  const f = Array.from({ length: 257 }, (_, i) => i * 0.25);
  const chans = ["Fp1", "Fp2", "F3", "F4", "T7", "T8", "P3", "P4", "O1", "O2", "Cz", "Pz"];
  const psd = chans.map((c) => f.map((x) => 4 / (1 + x) + (c === "T7" ? 6 : 1) * Math.exp(-Math.pow((x - 6) / 1.2, 2)) + 8 * Math.exp(-Math.pow((x - 10) / 0.8, 2))));
  out["spectra.json"] = path.join(dir, "spectra.json");
  fs.writeFileSync(out["spectra.json"], JSON.stringify({ f_hz: f, channels: chans, psd }));
  return { files: out, region: AI.model().regions[AI.model().cand.region[k]] };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nvai-"));
  const synth = makeFiles(tmp);
  const server = await serve();
  const url = `http://127.0.0.1:${server.address().port}/index.html`;
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  // reduced motion stops the 3D brain's idle turning, which would otherwise redraw 60 times a second of fake time
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|WebGL|GPU stall|Automatic fallback/i.test(m.text())) errors.push(`console: ${m.text()}`); });
  await page.clock.install({ time: new Date("2026-12-07T10:00:00Z") });
  await page.goto(url, { waitUntil: "load" });
  // the fake clock also stops the page's own timers, so poll from Node, not with waitForFunction
  for (let i = 0; i < 50 && !(await page.evaluate(() => !!(window.NV_AI && window.NV_AI.health && window.NV_LIVE)).catch(() => false)); i++) await new Promise((r) => setTimeout(r, 200));
  const run = (ms) => page.clock.runFor(ms);
  const rep = () => page.evaluate(() => window.NV_AI.reportJSON());

  step("page loads, AI engine passes its self-test");
  const health = await page.evaluate(() => window.NV_AI.health);
  check(health.ok, `self-test in the page: ${JSON.stringify(health)}`);
  check(/self-test passed/.test(await page.textContent("[data-ai-health]")), "Reports section shows the engine health");
  check(await page.isVisible("#reports"), "Reports section present");
  check(await page.isVisible('.site-nav a[href="#reports"]'), "Reports link in the navigation");

  step("open the live test");
  await page.click('.site-nav a[data-open="live"]');
  await run(500);
  check(await page.isVisible('[data-live-src="demo"]'), "live test controls visible");
  const opts = await page.$$eval("[data-live-demo] option", (o) => o.map((x) => x.value));
  check(opts.join() === "atrophy,bleed,loose,none", `demo scenarios ${opts}`);

  async function demo(scenario, seconds) {
    await page.selectOption("[data-live-demo]", scenario);
    await page.click('[data-live-src="demo"]');
    await run(seconds * 1000);
    return rep();
  }

  step("demo: a blood-like collection appears under the skull");
  let r = await demo("bleed", 42);
  const bf = r && r.anomaly && r.anomaly.findings.find((f) => f.kind === "bleed");
  check(!!bf, `bleed found: ${JSON.stringify(r && r.anomaly && r.anomaly.findings)}`);
  const panel = await page.textContent("[data-ai]");
  check(/Blood-like/.test(panel) && (!bf || panel.toLowerCase().includes(bf.where)), "AI panel names the finding and the lobe");
  check(await page.$("[data-ai] .ai__head--urgent, [data-ai] .ai__head--review") !== null, "panel header raised");
  check(/Bleed, clot-territory and injury scan/.test(await page.textContent("[data-ai-report]")), "Reports section shows the live report");
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await (await page.$("[data-ai]")).screenshot({ path: path.join(SHOTS, "ai-panel-bleed.png") }); await (await page.$("#reports")).screenshot({ path: path.join(SHOTS, "reports-bleed.png") }); }

  step("Save results includes the AI report");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("[data-live-report]")]);
  const saved = path.join(tmp, "saved.json");
  await dl.saveAs(saved);
  const js = JSON.parse(fs.readFileSync(saved, "utf8"));
  check(js.ai && js.ai.engine && js.ai.engine.name === "NV-AI" && js.ai.anomaly.findings.length > 0, "saved JSON has the AI findings");
  check(js.rf && js.eeg, "saved JSON keeps the site's own sections");

  step("print the report");
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; window.__cls = document.documentElement.className; }; });
  await page.click("[data-ai-print]");
  await run(100);
  check(await page.evaluate(() => window.__printed === 1 && /ai-printing/.test(window.__cls)), "print called with the report-only print mode");
  await run(2000);
  check(!(await page.evaluate(() => document.documentElement.classList.contains("ai-printing"))), "print mode removed afterwards");

  step("fault injection: an agent crashes twice and is restarted");
  await page.evaluate(() => {
    const A = window.NV_AI._internals.AGENTS, orig = A[2].run;
    let n = 0;
    A[2].run = function (ctx, safe) { if (n++ < 2) throw new Error("injected test fault"); A[2].run = orig; return orig.call(this, ctx, safe); };
  });
  await run(3000);
  let after = await rep();
  const sup = await page.evaluate(() => window.NV_AI.supervisor().restarts);
  check(sup >= 1, `supervisor restarted the agent (${sup})`);
  await run(4000);
  after = await rep();
  check(after && after.agents.find((a) => a.name === "csf").status === "ok", `agent recovered: ${JSON.stringify(after && after.agents)}`);
  check(after.log.some((l) => /restarting it|recovered/.test(l.text)), "restart written to the agent log");

  step("stop and clear removes the report");
  await page.click("[data-live-stop]");
  await run(1500);
  check((await rep()) === null, "no report after clearing");
  check(/No AI report yet/.test(await page.textContent("[data-ai-report]")), "Reports section cleared");

  step("open the saved report in the Reports section");
  await page.setInputFiles("[data-ai-file]", saved);
  await run(500);
  check(/Blood-like/.test(await page.textContent("[data-ai-report]")), "saved report shown");
  check(await page.isVisible("[data-ai-close]"), "back button shown");
  await page.click("[data-ai-close]");
  await run(200);

  const expect = {
    none: (x) => x.anomaly.findings.length === 0,
    loose: (x) => x.physics.antennas[2].flag && x.anomaly.findings.length === 0,
    atrophy: (x) => x.csf.regions.some((q) => q.flag === "increase" && /parietal/.test(q.region)),
  };
  for (const sc of Object.keys(expect)) {
    step(`demo: ${sc}`);
    r = await demo(sc, 42);
    check(r && expect[sc](r), `${sc}: ${JSON.stringify({ f: r && r.anomaly && r.anomaly.findings, csf: r && r.csf && r.csf.regions.map((q) => [q.region, q.delta_mm, q.flag]), ant: r && r.physics && r.physics.antennas.filter((a) => a.flag) })}`);
    await page.click("[data-live-stop]");
    await run(1000);
  }

  step("setup choice: re-seated headset");
  r = await demo("bleed", 42);
  await page.selectOption("[data-ai-mode]", "reseated");
  await run(1600);
  const r2 = await rep();
  check(r2 && /taken off/.test(r2.setup), "report records the setup");
  check(r2.physics.mode === "reseated", "re-seated prior used");
  await page.selectOption("[data-ai-mode]", "fixed");
  await page.click("[data-live-stop]");
  await run(1000);

  step("recorded files: baseline and follow-up sweeps, and EEG spectra");
  await page.setInputFiles("[data-live-files]", synth.files.sweeps.concat([synth.files["spectra.json"]]));
  // the files are read with real I/O, which the fake clock does not wait for
  for (let i = 0; i < 40; i++) {
    await run(300);
    r = await rep();
    if (r && r.eeg && r.eeg.channels) break;
    await new Promise((ok) => setTimeout(ok, 250));
  }
  const engErr = await page.evaluate(() => { const x = window.NV_AI.report(); return x && x.error ? x.error : null; });
  check(!engErr, `engine error after opening files: ${engErr}`);
  check(r && r.anomaly && r.anomaly.findings.some((f) => f.region === synth.region), `bleed in the follow-up file found in ${synth.region}: ${JSON.stringify(r && r.anomaly && r.anomaly.findings)}`);
  check(r && r.eeg && r.eeg.channels >= 10, "EEG spectra analysed");
  check(r && r.eeg && r.eeg.focal.some((f) => f.channel === "T7"), `focal slowing at T7: ${JSON.stringify(r && r.eeg && r.eeg.focal)}`);
  await page.click("[data-live-stop]");
  await run(500);

  step(`random sessions (${CYCLES})`);
  for (let c = 0; c < CYCLES; c++) {
    const a = pick(["demo", "demo", "baseline", "wait", "mode", "stop", "files", "analyse"]);
    try {
      if (a === "demo") { await page.selectOption("[data-live-demo]", pick(["atrophy", "bleed", "loose", "none"])); await page.click('[data-live-src="demo"]'); await run(1000 + rand() * 15000); }
      else if (a === "baseline") { if (await page.isEnabled("[data-live-baseline]")) await page.click("[data-live-baseline]"); await run(1500); }
      else if (a === "wait") await run(rand() * 20000);
      else if (a === "mode") { if (await page.$("[data-ai-mode]")) await page.selectOption("[data-ai-mode]", pick(["fixed", "reseated"])); await run(500); }
      else if (a === "stop") { if (await page.isEnabled("[data-live-stop]")) await page.click("[data-live-stop]"); await run(500); }
      else if (a === "files") { await page.setInputFiles("[data-live-files]", pick([[synth.files["baseline.s8p"], synth.files["followup.s8p"]], [synth.files["spectra.json"]], [synth.files["followup.s8p"]]])); await run(1500); await new Promise((ok) => setTimeout(ok, 500)); await run(500); }
      else if (a === "analyse") { if (await page.$("[data-ai-run]")) await page.click("[data-ai-run]"); await run(300); }
    } catch (err) { check(false, `cycle ${c} (${a}) threw: ${err.message}`); }
    const st = await page.evaluate(() => { const r = window.NV_AI.report(); return r ? (r.error ? `error:${r.error}` : `ok:${r.agents.map((x) => x.status).join(",")}`) : "none"; });
    check(!/^error:/.test(st) && !/fail/.test(st), `cycle ${c} (${a}): ${st}`);
  }
  check(errors.length === 0, `page errors: ${errors.slice(0, 5).join(" | ")}`);
  results.page_errors = errors;
  await browser.close();
  server.close();
  console.log(`\n${results.checks} browser checks: ${results.checks - results.failed} passed, ${results.failed} failed`);
  fs.writeFileSync(path.join(__dirname, "results-browser.json"), JSON.stringify(Object.assign({ when: new Date().toISOString(), cycles: CYCLES }, results), null, 1));
  process.exit(results.failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(2); });
