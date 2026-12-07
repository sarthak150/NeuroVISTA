# NV-AI validation report

Engine NV-AI 1.0.0, model nv-ai-1.1 built 2026-12-07. Report written 2026-12-07 by `tools/ai/make_report.py` from the build and test outputs; every number below is copied from those files.

**Research use only.** The engine is a research tool for the Neuro-VISTA team. Its results are not a diagnosis, and its physics model has not yet been checked against measurements on phantoms or people.

## 1. What was built

- **Physics model.** A 1.5 mm voxel head built from this site's own atlas (skin, skull, CSF, grey and white matter, ventricles, hippocampus, cerebellum, brainstem) with the site's tissue values at 3.5 GHz, and the eight antennas at the atlas positions, modelled as probe-fed 18 mm patches. A 3D full-wave FDTD solver gives the S-parameters and the field of every antenna inside the head; the Born formula turns the fields into the sensitivity of every |Sij| to every voxel.
  Outer layers fitted to the atlas scalp points: CSF 2.2 mm, skull 8.9 mm, skin 3.0 mm. Grid [156, 186, 131] cells of 1.5 mm.
- **Parameters.** Extra-axial CSF thickness over eight lobe-sides (frontal, parietal, temporal, occipital; left and right), CSF and white-matter permittivity and conductivity, and grey-matter permittivity and conductivity per lobe: 20 in all, plus three nuisance terms per antenna (reflection offset, reflection slope over frequency, path gain).
- **Anomaly dictionary.** 2269 candidate changes the array can see: blood-filled spheres of 6, 10 and 14 mm radius (about 1, 4 and 11 mL) and extra-axial blood lenses (subdural or epidural type, about 3 and 10 mL) near the antennas, each also as a ±10 % tissue change (ischaemia-like or oedema-like).
- **Learning.** The prior over the 20 parameters (scale and correlations between lobes and tissues) is learned from 40 000 simulated people following the site's microwave staging model (Shehab et al. 2025 values) with person-to-person spread. Detection thresholds, the probability calibration and the physics-check limit come from Monte Carlo runs of the whole inference.
- **Inference (physics-informed).** A linear-Gaussian model: the measured dB change of each |Sij| at 3.3, 3.5 and 3.7 GHz is the Jacobian times the parameters plus antenna nuisance plus noise, with a model error proportional to the fitted change (two passes). Each candidate anomaly is scored by its Bayes factor; the best ones (up to three) are refitted jointly. A Mahalanobis test says whether the data fit the physics at all.
- **Agents.** Signal checks (antenna contact, reciprocity, EEG contact and mains), feature extraction, a lobe-by-lobe CSF scan, a lobe-by-lobe bleed and injury scan, the physics check, the EEG analysis (band shares, slowing ratio, alpha peak, focal slowing against the mirror channel, change since the baseline, position between the published healthy and Alzheimer's group means), a task-protocol agent (eyes closed, eyes open, cognitive and motor tasks; alpha reactivity) and fusion into the report. A supervisor runs them; an agent that throws is retried at once in a safe mode, then restarted after a back-off; the whole engine rebuilds itself after an unexpected error. USB and WebSocket links reconnect by themselves.

## 2. Solver checks

`tools/ai/tests/test_fdtd.py`: two antennas over a lossy half-space with an inclusion. Reciprocity |S12 − S21|/|S21| = 0, the sum of |Sij|² in any column below 1, and the Born sensitivity matches a direct re-simulation of a 3×3×3-cell change within 2–3 % at all three frequencies. The head runs end with field amplitudes below 10⁻⁴ of the peak (truncation negligible).

## 3. The linear model against full-wave truth

![Validation summary: bleed detectability by depth, CSF thickening by lobe, and the linear model against full-wave](assets/img/ai/validation.png)

*(a) Best detection probability of a blood-filled change at each depth, at 0.01 dB (filled, solid) and 0.03 dB (open, dashed) repeatability. (b) Share of simulated sessions in which 2 mm more CSF over one lobe-side is flagged. (c) Every feature of every full-wave validation case against the linear prediction.*

Each case was simulated in full (all eight antennas) and compared with the baseline. *Born error* is the relative difference between the full-wave change and the Born prediction for the same perturbation; *parametric error* uses the 20-parameter model with the true parameter values. SNR is the size of the change against the noise model.

| Case | RMS change (dB) | Max change (dB) | SNR at 0.03 dB | Born error | Parametric error |
|---|---|---|---|---|---|
| csf_frontal_L | 0.0142 | 0.099 | 1.3 | 28 % | 42 % |
| csf_parietal_LR | 0.0190 | 0.072 | 2.3 | 20 % | 39 % |
| stage_mild_props | 0.0934 | 0.239 | 13.1 | 68 % | 68 % |
| stage_moderate | 0.1508 | 0.322 | 22.4 | 61 % | 65 % |
| bleed_R1_r9_d12 | 0.0059 | 0.049 | 0.1 | 92 % | – |
| bleed_crownFL_r6_d10 | 0.0027 | 0.015 | 0.3 | 228 % | – |
| bleed_deep_r9_d40 | 0.0068 | 0.059 | 0.0 | 19 % | – |
| ischaemia_L1_r15_d15 | 0.0024 | 0.016 | 0.1 | 87 % | – |
| oedema_crownFR_r12_d12 | 0.0007 | 0.005 | 0.1 | 53 % | – |
| subdural_R1_r16 | 0.0285 | 0.149 | 3.6 | 11 % | – |
| antenna_B_moved_1p5mm | 0.8267 | 2.559 | 151.7 | 100 % | – |

Model error used by the engine (median Born error of the cases with SNR ≥ 2): ρ = 0.15 for local changes (headset not moved), 0.40 with the large staging changes included (comparison with a reference). Cases below the noise are left out: their relative error measures the noise, not the model.

**What the browser engine reports for each full-wave case** (8 simulated sessions each: 4 baseline and 8 follow-up sweeps at 0.01 dB, headset not moved; staging also against a reference, headset re-seated):

| Case | Finding (share of runs) | Type and region | CSF flags | Antenna flagged | Broad change | Stage vs reference |
|---|---|---|---|---|---|---|
| csf_frontal_L | 0 % | – | frontal_L increase ×8 | none | 0 % | normal ×8 |
| csf_parietal_LR | 0 % | – | parietal_L increase ×8, parietal_R increase ×8 | none | 0 % | normal ×8 |
| stage_mild_props | 0 % | – | none | none | 100 % | mild ×8 |
| stage_moderate | 0 % | – | frontal_R increase ×3, parietal_L increase ×2, occipital_L increase ×8, occipital_R increase ×6, parietal_R increase ×1 | none | 100 % | mild ×7, moderate ×1 |
| bleed_R1_r9_d12 | 0 % | – | none | none | 0 % | normal ×8 |
| bleed_crownFL_r6_d10 | 0 % | – | none | none | 0 % | normal ×8 |
| bleed_deep_r9_d40 | 0 % | – | none | none | 0 % | normal ×8 |
| ischaemia_L1_r15_d15 | 0 % | – | none | none | 0 % | normal ×8 |
| oedema_crownFR_r12_d12 | 0 % | – | none | none | 0 % | normal ×8 |
| subdural_R1_r16 | 100 % | bleed ×8; parietal_R ×8 | none | none | 0 % | normal ×8 |
| antenna_B_moved_1p5mm | 0 % | – | none | 3 ×8 | 0 % | normal ×8 |

CSF thickness, full-wave cases (mm, true → estimated, headset not moved):

- csf_frontal_L: frontal_L 1.31 → 0.35
- csf_parietal_LR: parietal_L 1.25 → 0.71, parietal_R 1.26 → 0.56
- stage_moderate: frontal_L 1.31 → 0.66, frontal_R 1.32 → 1.17, parietal_L 1.25 → 0.59, parietal_R 1.26 → 1.02, temporal_L 1.32 → -0.14, temporal_R 1.32 → -0.21

## 4. Monte Carlo of the whole inference

Noise model: drift 0.03 dB per feature plus thermal noise against an assumed -85 dB VNA floor (median 0.153 dB, from 0.030 to 5.8 dB over the 108 features); 107 of 108 features usable.

### Headset not moved since the baseline

- Anomaly threshold (1 % false findings per scan under the null): Bayes-factor score 4.31; physics-check limit 1.45 per feature.
- Changes injected uniformly over the whole dictionary (most are deep or small): bleed 2 % found (right region 48 % and right type 86 % of those found); ischaemia 1 % found (right region 40 % and right type 0 % of those found); oedema 2 % found (right region 20 % and right type 60 % of those found).
- Staging is not this setup's job: its prior allows tissue changes of a few per cent only (40 % correct on staged people, by construction). The engine detects a broad change and switches to the staging prior (section 3).

Blood-filled changes by size and depth (depth below the inner skull; *found* from the simulations, *median* and *best* from the analytic detection probability of each candidate):

| Shape | Radius (mm) | Volume (mL) | Depth (mm) | Candidates | Simulated (mixed noise) | Found | Median, 0.03 dB | Best, 0.03 dB | Median, 0.01 dB | Best, 0.01 dB |
|---|---|---|---|---|---|---|---|---|---|---|
| blob | 6 | 0.9 | 1–10 | 118 | 51 | 0 % | 0 % | 0 % | 0 % | 3 % |
| blob | 6 | 0.9 | 10–20 | 140 | 67 | 1 % | 0 % | 0 % | 0 % | 0 % |
| blob | 6 | 0.9 | 20–60 | 52 | 28 | 0 % | 0 % | 0 % | 0 % | 0 % |
| blob | 10 | 3.8 | 1–10 | 277 | 115 | 2 % | 0 % | 3 % | 0 % | 72 % |
| blob | 10 | 4.2 | 10–20 | 269 | 103 | 2 % | 0 % | 0 % | 0 % | 13 % |
| blob | 10 | 4.2 | 20–60 | 90 | 34 | 0 % | 0 % | 0 % | 0 % | 0 % |
| blob | 14 | 9.3 | 1–10 | 346 | 137 | 0 % | 0 % | 19 % | 0 % | 100 % |
| blob | 14 | 11.5 | 10–20 | 388 | 153 | 1 % | 0 % | 5 % | 0 % | 97 % |
| blob | 14 | 11.5 | 20–60 | 98 | 33 | 0 % | 0 % | 0 % | 0 % | 3 % |
| extra-axial | 14 | 2.6 | 0–1 | 243 | 82 | 10 % | 0 % | 31 % | 0 % | 100 % |
| extra-axial | 22 | 10.3 | 0–1 | 248 | 94 | 7 % | 0 % | 25 % | 10 % | 100 % |

Candidates found with at least 50 % probability: 0 at 0.03 dB, 145 at 0.01 dB (of 2269).

Extra-axial CSF thickening alone (no tissue change), one lobe-side at a time, share flagged as *more CSF* (regions the array cannot see are reported as *not measured*, never flagged):

| Region | 1 mm, 0.03 dB | 2 mm, 0.03 dB | 1 mm, 0.01 dB | 2 mm, 0.01 dB | mean estimate, 2 mm at 0.01 dB |
|---|---|---|---|---|---|
| frontal_L | 0 % | 0 % | 40 % | 90 % | 1.51 mm |
| frontal_R | 8 % | 12 % | 65 % | 100 % | 1.74 mm |
| parietal_L | 0 % | 18 % | 70 % | 100 % | 1.64 mm |
| parietal_R | 2 % | 15 % | 48 % | 100 % | 1.66 mm |
| temporal_L | 0 % | 0 % | 0 % | 0 % | 0.04 mm |
| temporal_R | 0 % | 0 % | 0 % | 0 % | 0.02 mm |
| occipital_L | 0 % | 0 % | 8 % | 22 % | 1.06 mm |
| occipital_R | 0 % | 8 % | 35 % | 88 % | 1.54 mm |

CSF thickness when tissue values change too (simulated people), per region: correlation of estimate and truth, and RMS error:

| Region | Correlation | RMS error (mm) | Prior SD (mm) | Posterior SD (mm) |
|---|---|---|---|---|
| frontal_L | 0.67 | 0.63 | 1.00 | 0.85 |
| frontal_R | 0.77 | 0.59 | 1.00 | 0.70 |
| parietal_L | 0.75 | 0.59 | 1.03 | 0.69 |
| parietal_R | 0.81 | 0.76 | 1.04 | 0.73 |
| temporal_L | -0.17 | 1.01 | 1.04 | 1.00 |
| temporal_R | -0.20 | 1.08 | 1.03 | 1.00 |
| occipital_L | 0.67 | 0.56 | 0.86 | 0.90 |
| occipital_R | 0.46 | 0.77 | 0.87 | 0.79 |

Stage confusion (rows true, columns estimated; normal, mild, moderate, severe): 121 0 0 0; 50 0 0 0; 65 0 0 0; 53 0 11 0.

### Headset taken off and put back

- Anomaly threshold (1 % false findings per scan under the null): Bayes-factor score 5.58; physics-check limit 2.05 per feature.
- Changes injected uniformly over the whole dictionary (most are deep or small): bleed 0 % found (right region – and right type – of those found); ischaemia 0 % found (right region – and right type – of those found); oedema 1 % found (right region 0 % and right type 0 % of those found).
- Stage (normal, mild, moderate, severe) from CSF and tissue changes together: 72 % correct.

## 4b. What-if: measuring phase too

The mini VNA measures complex S-parameters; the site and this engine use only |Sij| in dB. The same Jacobians give the phase sensitivity, so the gain from also sending phase can be computed (headset not moved; phase noise 0.2° per 0.03 dB of magnitude noise, plus a 1° per-antenna cable drift as nuisance):

| Noise | Phase used | Best bleed SNR | Bleed candidates with SNR ≥ 4 | ≥ 6 | CSF SNR per mm (frontal L/R, parietal L/R, temporal L/R, occipital L/R) |
|---|---|---|---|---|---|
| 0.03 dB | no | 3.0 | 0 | 0 | 0.62, 1.04, 1.06, 0.97, 0.06, 0.08, 0.50, 0.81 |
| 0.03 dB | yes | 3.5 | 0 | 0 | 1.18, 1.79, 1.70, 1.46, 0.09, 0.13, 1.02, 1.46 |
| 0.01 dB | no | 7.3 | 113 | 27 | 1.58, 2.47, 2.66, 2.27, 0.18, 0.20, 1.05, 1.86 |
| 0.01 dB | yes | 9.4 | 193 | 61 | 2.68, 4.02, 4.14, 3.41, 0.20, 0.24, 1.99, 2.77 |

## 5. Software tests

`node tests/ai/run-tests.js` (2026-12-07 13:43 UTC): **31544 checks, 31544 passed, 0 failed.**

| Group | Checks | Failed | Notes |
|---|---|---|---|
| engine health and self-test | 24 | 0 |  |
| same results as the Python trainer | 184 | 0 |  |
| linear algebra | 805 | 0 |  |
| Touchstone reader (random valid files) | 10398 | 0 |  |
| Touchstone reader (broken files fail cleanly) | 400 | 0 |  |
| JSON reader (S-parameters, EEG, spectra, junk) | 400 | 0 |  |
| EEG band powers on synthetic rhythms | 1500 | 0 |  |
| EEG spectra sent by the board (FFT input) | 902 | 0 |  |
| live session with random message streams | 1505 | 0 |  |
| engine on random physics-based data | 8001 | 0 |  |
| engine on damaged or odd data (fails cleanly) | 1871 | 0 |  |
| no change: false findings | 402 | 0 | false anomaly: 0 %, false csf: 0 %, n: 400 |
| bleeds: found where the physics says they are visible | 3 | 0 | visible snr5 found: 100 %, faint snr2 found: 0 %, right region of found: 94 % |
| CSF thickening: found where the array sees it, 'not measured' where it does not | 4 | 0 |  |
| loose antenna is blamed on the antenna, not the brain | 2 | 0 | antenna flagged: 100 %, no false finding: 99 % |
| re-seated setup | 81 | 0 | false finding: 0 % |
| full-wave truth cases through the browser engine | 20 | 0 |  |
| EEG agent on synthetic channel sets | 881 | 0 |  |
| task protocol agent | 751 | 0 |  |
| supervisor restarts failing agents | 2400 | 0 |  |
| engine restarts itself after a crash | 5 | 0 |  |
| report HTML is safe and complete | 1001 | 0 |  |
| demo scenarios give the expected answer | 4 | 0 | none: 100 %, bleed: 95 %, atrophy: 100 %, loose: 100 % |

Bleeds at the best-seen place in each lobe-side (browser engine, 0.01 dB sessions): SNR from the model, share found.

| Region | Shape | Volume (mL) | SNR | Found |
|---|---|---|---|---|
| frontal_L | blob | 9.0 | 4.3 | 100 % |
| frontal_L | extra-axial | 2.5 | 6.9 | 100 % |
| frontal_R | blob | 10.0 | 4.7 | 100 % |
| frontal_R | extra-axial | 2.5 | 6.7 | 100 % |
| parietal_L | blob | 9.8 | 5.9 | 100 % |
| parietal_L | extra-axial | 2.6 | 6.8 | 100 % |
| parietal_R | blob | 10.6 | 5.4 | 100 % |
| parietal_R | extra-axial | 2.5 | 6.8 | 100 % |
| temporal_L | blob | 8.1 | 0.7 | 0 % |
| temporal_L | extra-axial | 10.8 | 4.5 | 100 % |
| temporal_R | blob | 8.1 | 1.0 | 0 % |
| temporal_R | extra-axial | 10.9 | 2.6 | 100 % |
| occipital_L | blob | 7.3 | 6.3 | 100 % |
| occipital_L | extra-axial | 2.7 | 6.4 | 100 % |
| occipital_R | blob | 7.3 | 6.2 | 100 % |
| occipital_R | extra-axial | 2.7 | 7.3 | 100 % |

`node tests/ai/browser-test.js` (headless Chromium, 2026-12-07 13:39 UTC, 60 random sessions): **91 checks, 91 passed, 0 failed**; page errors: 0.

Steps: page loads, AI engine passes its self-test; open the live test; demo: a blood-like collection appears under the skull; Save results includes the AI report; print the report; fault injection: an agent crashes twice and is restarted; stop and clear removes the report; open the saved report in the Reports section; demo: none; demo: loose; demo: atrophy; setup choice: re-seated headset; recorded files: baseline and follow-up sweeps, and EEG spectra; random sessions (60).

## 6. What this means, and the limits

- **Repeatability is the key specification.** At 0.03 dB per feature (the build's default) no candidate bleed is found with 50 % probability (0 of 2269); at 0.01 dB, 145 are. 2 mm of extra CSF over one lobe is flagged in at most a fifth of sessions at 0.03 dB, and in most sessions over the frontal, parietal and right occipital lobes at 0.01 dB. The engine measures the repeatability from the sweeps themselves (averaging the baseline sweeps and the latest eight), so a stable rig, averaging and temperature-stable cables pay off directly.
- **Send phase too.** The mini VNA measures complex S-parameters. Using phase as well as magnitude raises the CSF sensitivity about 1.5–1.9× and the bleed sites with SNR ≥ 4 from 113 to 193 (at 0.01 dB). Touchstone files in RI or MA format already carry it.
- **Depth.** At 3.5 GHz the field falls by about 0.6 dB per mm in grey matter, so the array sees the outer 2–3 cm. Bleeds of about 11 mL are seen down to about 20 mm below the skull, 4 mL only within about 10 mm, 1 mL never. The hippocampus and other deep structures are out of reach; the engine says so instead of guessing.
- **Bleeds.** Collections under the skull (subdural or epidural type) near an antenna are the most visible change: the full-wave subdural case was found, typed as blood and placed on the right side in every run. The small intraparenchymal, ischaemia-like and oedema-like full-wave cases are below the noise even at 0.01 dB, and the engine (correctly) reports nothing. A lower band (0.5–1.5 GHz) would reach deeper if bleed detection becomes a goal.
- **Temporal lobes.** The ring antennas sit at the parietal-temporal border above them; the temporal CSF signal is about a tenth of the frontal or parietal one, so the engine reports the temporal lobes as *not measured*. Antennas lower on the head (over the temporal squama) would be needed for the hippocampal and temporal changes that come first in Alzheimer's disease.
- **Staging.** The site's staging model changes tissue values strongly (grey-matter conductivity +116 to +145 %); those changes are easy to see (SNR 13–22) but far from linear (Born error 60–68 %), so stage estimates lean low (moderate read as mild). The engine recognises such a broad change even in the monitoring setup, instead of calling it a bleed; during such a change the lobe-by-lobe CSF readings are unreliable (the moderate case flags the occipital lobes, which did not change), and the engine says so.
- **Antennas.** Moving one antenna 1.5 mm changes |S| by up to 2.6 dB, more than any brain change here. The engine flags the antenna, refits with it treated as re-seated, and when the data still do not fit the physics it holds back all RF findings until the antenna is re-seated and a new baseline set.
- **Model.** The antennas are generic probe-fed patches, not the NV 01's AMC patches, and the head is the site's atlas, not a scan. Before the numbers can be trusted, the Jacobians should be recalibrated with phantom measurements or the team's CST model (`tools/ai/README.md`). A clot itself is too small to see; only lowered values in its territory could show, and at this size they do not.

## 7. How to reproduce

```
python tools/ai/tests/test_fdtd.py
python tools/ai/build_model.py && python tools/ai/validate_fullwave.py && python tools/ai/train_export.py
node tests/ai/run-tests.js && node tests/ai/browser-test.js
python tools/ai/make_report.py
```
