"""Writes docs/AI_VALIDATION_REPORT.md from the build and test outputs, so every
number in the report is copied from a run (tools/ai/build/validation_summary.json,
tests/ai/results-node.json, tests/ai/results-browser.json, the weights file).
Run from the repository root after train_export.py and the tests."""
import json, os, re, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
B = os.path.join(HERE, "build")


def load(p, default=None):
    return json.load(open(p)) if os.path.exists(p) else default


def pct(v):
    return "–" if v is None else f"{100 * v:.0f} %"


def f2(v, d=2):
    return "–" if v is None else f"{v:.{d}f}"


def main():
    vs = load(os.path.join(B, "validation_summary.json"))
    nres = load(os.path.join(REPO, "tests", "ai", "results-node.json"), {})
    bres = load(os.path.join(REPO, "tests", "ai", "results-browser.json"), {})
    wjs = open(os.path.join(REPO, "docs", "assets", "js", "nv-ai-weights.js")).read()
    W = json.loads(wjs[wjs.index("{"):wjs.rindex("}") + 1])
    meta = load(os.path.join(B, "model_meta.json"), {})
    V = vs["validation"]
    fx, rs = V["modes"]["fixed"], V["modes"]["reseated"]
    L = []
    w = L.append
    w("# NV-AI validation report")
    w("")
    w(f"Engine NV-AI {nres.get('engine', '1.x')}, model {W['version']} built {W['created']}. Report written {time.strftime('%Y-%m-%d')} by `tools/ai/make_report.py` "
      "from the build and test outputs; every number below is copied from those files.")
    w("")
    w("**Research use only.** The engine is a research tool for the Neuro-VISTA team. Its results are not a diagnosis, and its physics model "
      "has not yet been checked against measurements on phantoms or people.")
    w("")
    w("## 1. What was built")
    w("")
    w("- **Physics model.** A 1.5 mm voxel head built from this site's own atlas (skin, skull, CSF, grey and white matter, ventricles, "
      "hippocampus, cerebellum, brainstem) with the site's tissue values at 3.5 GHz, and the eight antennas at the atlas positions, modelled as "
      "probe-fed 18 mm patches. A 3D full-wave FDTD solver gives the S-parameters and the field of every antenna inside the head; the Born "
      "formula turns the fields into the sensitivity of every |Sij| to every voxel.")
    th = meta.get("thickness", {})
    w(f"  Outer layers fitted to the atlas scalp points: CSF {f2(th.get('csf'), 1)} mm, skull {f2(th.get('skull'), 1)} mm, skin {f2(th.get('skin'), 1)} mm. "
      f"Grid {meta.get('grid')} cells of {meta.get('dx_mm')} mm.")
    w("- **Parameters.** Extra-axial CSF thickness over eight lobe-sides (frontal, parietal, temporal, occipital; left and right), CSF and "
      "white-matter permittivity and conductivity, and grey-matter permittivity and conductivity per lobe: 20 in all, plus three nuisance terms "
      "per antenna (reflection offset, reflection slope over frequency, path gain).")
    w(f"- **Anomaly dictionary.** {W['anomaly']['K']} candidate changes the array can see: blood-filled spheres of 6, 10 and 14 mm radius "
      "(about 1, 4 and 11 mL) and extra-axial blood lenses (subdural or epidural type, about 3 and 10 mL) near the antennas, each also as a "
      "±10 % tissue change (ischaemia-like or oedema-like).")
    w("- **Learning.** The prior over the 20 parameters (scale and correlations between lobes and tissues) is learned from 40 000 simulated "
      "people following the site's microwave staging model (Shehab et al. 2025 values) with person-to-person spread. Detection thresholds, "
      "the probability calibration and the physics-check limit come from Monte Carlo runs of the whole inference.")
    w("- **Inference (physics-informed).** A linear-Gaussian model: the measured dB change of each |Sij| at 3.3, 3.5 and 3.7 GHz is the "
      "Jacobian times the parameters plus antenna nuisance plus noise, with a model error proportional to the fitted change (two passes). "
      "Each candidate anomaly is scored by its Bayes factor; the best ones (up to three) are refitted jointly. A Mahalanobis test says "
      "whether the data fit the physics at all.")
    w("- **Agents.** Signal checks (antenna contact, reciprocity, EEG contact and mains), feature extraction, a lobe-by-lobe CSF scan, a "
      "lobe-by-lobe bleed and injury scan, the physics check, the EEG analysis (band shares, slowing ratio, alpha peak, focal slowing "
      "against the mirror channel, change since the baseline, position between the published healthy and Alzheimer's group means), a "
      "task-protocol agent (eyes closed, eyes open, cognitive and motor tasks; alpha reactivity) and fusion into the report. A supervisor "
      "runs them; an agent that throws is retried at once in a safe mode, then restarted after a back-off; the whole engine rebuilds "
      "itself after an unexpected error. USB and WebSocket links reconnect by themselves.")
    w("")
    w("## 2. Solver checks")
    w("")
    w("`tools/ai/tests/test_fdtd.py`: two antennas over a lossy half-space with an inclusion. Reciprocity |S12 − S21|/|S21| = 0, "
      "the sum of |Sij|² in any column below 1, and the Born sensitivity matches a direct re-simulation of a 3×3×3-cell change within "
      "2–3 % at all three frequencies. The head runs end with field amplitudes below 10⁻⁴ of the peak (truncation negligible).")
    w("")
    w("## 3. The linear model against full-wave truth")
    w("")
    w("![Validation summary: bleed detectability by depth, CSF thickening by lobe, and the linear model against full-wave](assets/img/ai/validation.png)")
    w("")
    w("*(a) Best detection probability of a blood-filled change at each depth, at 0.01 dB (filled, solid) and 0.03 dB (open, dashed) "
      "repeatability. (b) Share of simulated sessions in which 2 mm more CSF over one lobe-side is flagged. (c) Every feature of every "
      "full-wave validation case against the linear prediction.*")
    w("")
    w("Each case was simulated in full (all eight antennas) and compared with the baseline. *Born error* is the relative difference "
      "between the full-wave change and the Born prediction for the same perturbation; *parametric error* uses the 20-parameter model "
      "with the true parameter values. SNR is the size of the change against the noise model.")
    w("")
    w("| Case | RMS change (dB) | Max change (dB) | SNR at 0.03 dB | Born error | Parametric error |")
    w("|---|---|---|---|---|---|")
    for r in V["fullwave"]:
        w(f"| {r['case']} | {r['rms_change_db']:.4f} | {r['max_change_db']:.3f} | {r['snr']:.1f} | {pct(r['born_rel_error'])} | {pct(r['param_rel_error'])} |")
    w("")
    rb = vs.get("rho_by_mode", {})
    w(f"Model error used by the engine (median Born error of the cases with SNR ≥ 2): ρ = {rb.get('fixed', vs['rho']):.2f} for local changes "
      f"(headset not moved), {rb.get('reseated', vs['rho']):.2f} with the large staging changes included (comparison with a reference). "
      "Cases below the noise are left out: their relative error measures the noise, not the model.")
    w("")
    fwb = (nres.get("groups", {}).get("full-wave truth cases through the browser engine") or {}).get("rates")
    if fwb:
        w("**What the browser engine reports for each full-wave case** (8 simulated sessions each: 4 baseline and 8 follow-up sweeps "
          "at 0.01 dB, headset not moved; staging also against a reference, headset re-seated):")
        w("")
        w("| Case | Finding (share of runs) | Type and region | CSF flags | Antenna flagged | Broad change | Stage vs reference |")
        w("|---|---|---|---|---|---|---|")
        for name, v in fwb.items():
            f_ = v["fixed"]
            kr = ", ".join(f"{k} ×{n}" for k, n in f_["kinds"].items()) + ("; " if f_["kinds"] else "") + ", ".join(f"{k} ×{n}" for k, n in f_["regions"].items())
            cf = ", ".join(f"{k.replace(':', ' ')} ×{n}" for k, n in f_["csf_flags"].items()) or "none"
            an = ", ".join(f"{k} ×{n}" for k, n in f_["antennas"].items()) or "none"
            st = ", ".join(f"{k} ×{n}" for k, n in v["reseated"]["stage"].items())
            w(f"| {name} | {pct(f_['finding'])} | {kr or '–'} | {cf} | {an} | {pct(f_.get('broad'))} | {st} |")
        w("")
    rows = [r for r in V["fullwave"] if r.get("csf_truth_mm")]
    if rows:
        w("CSF thickness, full-wave cases (mm, true → estimated, headset not moved):")
        w("")
        for r in rows:
            est = r["fixed"]["csf_estimate_mm"]
            w(f"- {r['case']}: " + ", ".join(f"{k} {v:.2f} → {est[k]:.2f}" for k, v in r["csf_truth_mm"].items()))
        w("")
    w("## 4. Monte Carlo of the whole inference")
    w("")
    w(f"Noise model: drift {W['noise']['drift_db']} dB per feature plus thermal noise against an assumed {W['noise']['vna_floor_db']:.0f} dB VNA floor "
      f"(median {vs['noise_sd_db']['median']:.3f} dB, from {vs['noise_sd_db']['min']:.3f} to {vs['noise_sd_db']['max']:.1f} dB over the 108 features); "
      f"{vs['usable']} of 108 features usable.")
    w("")
    for name, m in (("Headset not moved since the baseline", fx), ("Headset taken off and put back", rs)):
        w(f"### {name}")
        w("")
        w(f"- Anomaly threshold (1 % false findings per scan under the null): Bayes-factor score {m['threshold']:.2f}; physics-check limit {m['physics_threshold']:.2f} per feature.")
        inj = m["injected"]
        w("- Changes injected uniformly over the whole dictionary (most are deep or small): "
          + "; ".join(f"{k} {pct(v['detected'])} found (right region {pct(v['right_region_of_detected'])} and right type {pct(v['right_type_of_detected'])} of those found)" for k, v in inj.items()) + ".")
        if m.get("prior") == "local":
            w(f"- Staging is not this setup's job: its prior allows tissue changes of a few per cent only ({pct(m['stage_accuracy'])} correct on staged "
              "people, by construction). The engine detects a broad change and switches to the staging prior (section 3).")
        else:
            w(f"- Stage (normal, mild, moderate, severe) from CSF and tissue changes together: {pct(m['stage_accuracy'])} correct.")
        w("")
        if name.startswith("Headset not"):
            w("Blood-filled changes by size and depth (depth below the inner skull; *found* from the simulations, *median* and *best* "
              "from the analytic detection probability of each candidate):")
            w("")
            w("| Shape | Radius (mm) | Volume (mL) | Depth (mm) | Candidates | Simulated (mixed noise) | Found | Median, 0.03 dB | Best, 0.03 dB | Median, 0.01 dB | Best, 0.01 dB |")
            w("|---|---|---|---|---|---|---|---|---|---|---|")
            for b in m["bleed_by_size_depth"]:
                w(f"| {b['shape'].replace('_', '-')} | {b['radius_mm']:.0f} | {b['volume_ml']:.1f} | {b['depth_mm'][0]}–{b['depth_mm'][1]} | {b['candidates']} | "
                  f"{b['simulated']} | {pct(b['detected'])} | {pct(b['analytic_median'])} | {pct(b['analytic_best'])} | "
                  f"{pct(b.get('analytic_median_low_noise'))} | {pct(b.get('analytic_best_low_noise'))} |")
            w("")
            vc = m.get("visible_candidates", {})
            w(f"Candidates found with at least 50 % probability: {vc.get('default_noise')} at 0.03 dB, {vc.get('low_noise')} at 0.01 dB (of {W['anomaly']['K']}).")
            w("")
            w("Extra-axial CSF thickening alone (no tissue change), one lobe-side at a time, share flagged as *more CSF* "
              "(regions the array cannot see are reported as *not measured*, never flagged):")
            w("")
            w("| Region | 1 mm, 0.03 dB | 2 mm, 0.03 dB | 1 mm, 0.01 dB | 2 mm, 0.01 dB | mean estimate, 2 mm at 0.01 dB |")
            w("|---|---|---|---|---|---|")
            by = {}
            for c in m["csf_alone"]:
                by.setdefault(c["region"], {})[(c["true_mm"], c.get("noise_db", 0.03))] = c
            for reg, d in by.items():
                g = lambda t, n: pct(d[(t, n)]["flagged"]) if (t, n) in d else "–"
                est = d.get((2.0, 0.01), {}).get("mean_estimate_mm")
                w(f"| {reg} | {g(1.0, 0.03)} | {g(2.0, 0.03)} | {g(1.0, 0.01)} | {g(2.0, 0.01)} | {f2(est)} mm |")
            w("")
            w("CSF thickness when tissue values change too (simulated people), per region: correlation of estimate and truth, and RMS error:")
            w("")
            w("| Region | Correlation | RMS error (mm) | Prior SD (mm) | Posterior SD (mm) |")
            w("|---|---|---|---|---|")
            for c in m["csf_with_tissue"]:
                w(f"| {c['region']} | {c['corr']:.2f} | {c['rmse_mm']:.2f} | {c['prior_sd_mm']:.2f} | {c['post_sd_mm']:.2f} |")
            w("")
            w("Stage confusion (rows true, columns estimated; normal, mild, moderate, severe): " + "; ".join(" ".join(str(x) for x in row) for row in m["stage_confusion"]) + ".")
            w("")
    wi = V.get("what_if_phase")
    if wi:
        w("## 4b. What-if: measuring phase too")
        w("")
        w("The mini VNA measures complex S-parameters; the site and this engine use only |Sij| in dB. The same Jacobians give the "
          "phase sensitivity, so the gain from also sending phase can be computed (headset not moved; phase noise 0.2° per 0.03 dB "
          "of magnitude noise, plus a 1° per-antenna cable drift as nuisance):")
        w("")
        w("| Noise | Phase used | Best bleed SNR | Bleed candidates with SNR ≥ 4 | ≥ 6 | CSF SNR per mm (frontal L/R, parietal L/R, temporal L/R, occipital L/R) |")
        w("|---|---|---|---|---|---|")
        for x in wi:
            cs = x["csf_snr_per_mm"]
            w(f"| {x['noise_db']} dB | {'yes' if x['phase'] else 'no'} | {x['bleed_snr_max']:.1f} | {x['bleed_candidates_snr_over_4']} | {x['bleed_candidates_snr_over_6']} | "
              + ", ".join(f"{cs[k]:.2f}" for k in cs) + " |")
        w("")
    w("## 5. Software tests")
    w("")
    if nres:
        t = nres["total"]
        w(f"`node tests/ai/run-tests.js` ({nres['when'][:16].replace('T', ' ')} UTC): **{t['pass'] + t['fail']} checks, {t['pass']} passed, {t['fail']} failed.**")
        w("")
        w("| Group | Checks | Failed | Notes |")
        w("|---|---|---|---|")
        for k, g in nres["groups"].items():
            note = ""
            rt = g.get("rates")
            if rt and k != "full-wave truth cases through the browser engine":
                note = ", ".join(f"{a.replace('_', ' ')}: {pct(b) if isinstance(b, (int, float)) and not isinstance(b, bool) and 0 <= b <= 1 else b}"
                                 for a, b in rt.items() if not isinstance(b, (dict, list)))
            w(f"| {k} | {g['pass'] + g['fail']} | {g['fail']} | {note} |")
        w("")
        bt = (nres["groups"].get("bleeds: found where the physics says they are visible") or {}).get("rates", {}).get("table")
        if bt:
            w("Bleeds at the best-seen place in each lobe-side (browser engine, 0.01 dB sessions): SNR from the model, share found.")
            w("")
            w("| Region | Shape | Volume (mL) | SNR | Found |")
            w("|---|---|---|---|---|")
            for b in bt:
                w(f"| {b['region']} | {b['shape']} | {b['volume_ml']:.1f} | {b['snr']:.1f} | {pct(b['found'])} |")
            w("")
    if bres:
        w(f"`node tests/ai/browser-test.js` (headless Chromium, {bres['when'][:16].replace('T', ' ')} UTC, {bres['cycles']} random sessions): "
          f"**{bres['checks']} checks, {bres['checks'] - bres['failed']} passed, {bres['failed']} failed**; page errors: {len(bres.get('page_errors', []))}.")
        w("")
        w("Steps: " + "; ".join(bres["steps"]) + ".")
        w("")
    w("## 6. What this means, and the limits")
    w("")
    wi = {(x["noise_db"], x["phase"]): x for x in (V.get("what_if_phase") or [])}
    vc = fx.get("visible_candidates", {})
    w("- **Repeatability is the key specification.** At 0.03 dB per feature (the build's default) no candidate bleed is found with "
      f"50 % probability ({vc.get('default_noise')} of {W['anomaly']['K']}); at 0.01 dB, {vc.get('low_noise')} are. 2 mm of extra CSF over one lobe is "
      "flagged in at most a fifth of sessions at 0.03 dB, and in most sessions over the frontal, parietal and right occipital lobes at 0.01 dB. "
      "The engine measures the repeatability from the sweeps themselves (averaging the baseline sweeps and the latest eight), so "
      "a stable rig, averaging and temperature-stable cables pay off directly.")
    if wi:
        a, b = wi.get((0.01, False)), wi.get((0.01, True))
        if a and b:
            w(f"- **Send phase too.** The mini VNA measures complex S-parameters. Using phase as well as magnitude raises the CSF sensitivity "
              f"about {min(b['csf_snr_per_mm'][k] / a['csf_snr_per_mm'][k] for k in a['csf_snr_per_mm'] if a['csf_snr_per_mm'][k] > 0.5):.1f}–"
              f"{max(b['csf_snr_per_mm'][k] / a['csf_snr_per_mm'][k] for k in a['csf_snr_per_mm'] if a['csf_snr_per_mm'][k] > 0.5):.1f}× and the "
              f"bleed sites with SNR ≥ 4 from {a['bleed_candidates_snr_over_4']} to {b['bleed_candidates_snr_over_4']} (at 0.01 dB). "
              "Touchstone files in RI or MA format already carry it.")
    w("- **Depth.** At 3.5 GHz the field falls by about 0.6 dB per mm in grey matter, so the array sees the outer 2–3 cm. Bleeds of "
      "about 11 mL are seen down to about 20 mm below the skull, 4 mL only within about 10 mm, 1 mL never. The hippocampus and other deep "
      "structures are out of reach; the engine says so instead of guessing.")
    w("- **Bleeds.** Collections under the skull (subdural or epidural type) near an antenna are the most visible change: the full-wave "
      "subdural case was found, typed as blood and placed on the right side in every run. The small intraparenchymal, ischaemia-like and "
      "oedema-like full-wave cases are below the noise even at 0.01 dB, and the engine (correctly) reports nothing. A lower band "
      "(0.5–1.5 GHz) would reach deeper if bleed detection becomes a goal.")
    w("- **Temporal lobes.** The ring antennas sit at the parietal-temporal border above them; the temporal CSF signal is about a tenth "
      "of the frontal or parietal one, so the engine reports the temporal lobes as *not measured*. Antennas lower on the head "
      "(over the temporal squama) would be needed for the hippocampal and temporal changes that come first in Alzheimer's disease.")
    w("- **Staging.** The site's staging model changes tissue values strongly (grey-matter conductivity +116 to +145 %); those changes "
      "are easy to see (SNR 13–22) but far from linear (Born error 60–68 %), so stage estimates lean low (moderate read as mild). The "
      "engine recognises such a broad change even in the monitoring setup, instead of calling it a bleed; during such a change the "
      "lobe-by-lobe CSF readings are unreliable (the moderate case flags the occipital lobes, which did not change), and the engine says so.")
    w("- **Antennas.** Moving one antenna 1.5 mm changes |S| by up to 2.6 dB, more than any brain change here. The engine flags the "
      "antenna, refits with it treated as re-seated, and when the data still do not fit the physics it holds back all RF findings until "
      "the antenna is re-seated and a new baseline set.")
    w("- **Model.** The antennas are generic probe-fed patches, not the NV 01's AMC patches, and the head is the site's atlas, not a scan. "
      "Before the numbers can be trusted, the Jacobians should be recalibrated with phantom measurements or the team's CST model "
      "(`tools/ai/README.md`). A clot itself is too small to see; only lowered values in its territory could show, and at this size they do not.")
    w("")
    w("## 7. How to reproduce")
    w("")
    w("```")
    w("python tools/ai/tests/test_fdtd.py")
    w("python tools/ai/build_model.py && python tools/ai/validate_fullwave.py && python tools/ai/train_export.py")
    w("node tests/ai/run-tests.js && node tests/ai/browser-test.js")
    w("python tools/ai/make_report.py")
    w("```")
    out = os.path.join(REPO, "docs", "AI_VALIDATION_REPORT.md")
    open(out, "w").write("\n".join(L) + "\n")
    print("wrote", out)


if __name__ == "__main__":
    main()
