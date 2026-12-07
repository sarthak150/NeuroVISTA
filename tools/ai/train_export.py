"""Stage 3 of the model build: learned priors, Monte Carlo calibration,
full-wave validation and export of docs/assets/js/nv-ai-weights.js.

The inference here (infer()) is the same algorithm the browser runs
(docs/assets/js/nv-ai-engine.js); tests/ai/ compares the two on shared cases.
Run from the repository root after build_model.py (and validate_fullwave.py):
    python tools/ai/train_export.py
"""
import base64, json, os, sys, time
import numpy as np
from scipy.linalg import solve_triangular

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import headmodel as hm   # noqa: E402
import build_model as bm  # noqa: E402

REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
OUT_JS = os.path.join(REPO, "docs", "assets", "js", "nv-ai-weights.js")
RNG = np.random.default_rng(20261206)
FM_GHZ = [3.3, 3.5, 3.7]
NP = len(bm.PARAMS)
LEVEL_FLOOR_DB = -80.0          # model pairs weaker than this are not used
DRIFT_DB = 0.03                 # sweep-to-sweep drift floor, dB
VNA_FLOOR_DB = -85.0            # assumed effective noise floor of the mini VNA after averaging, dB
NOISE_K = 20 / np.log(10) / np.sqrt(2)   # dB of |S| per unit relative complex noise
MODEL_ERR = 0.15                # relative model error (updated from the full-wave set below)
# antenna nuisance per setup (dB, per antenna): "fixed" = the headset has not been
# moved since the baseline (same session, or a phantom in a rig); "reseated" = it
# was taken off and put back (a follow-up visit)
NUIS_MODES = dict(fixed=dict(offset=0.05, slope=0.05, gain=0.05, prior="local"),
                  reseated=dict(offset=0.5, slope=0.5, gain=0.3, prior="cohort"))
NUIS_SD = NUIS_MODES["fixed"]
# "local" prior for monitoring a session or a phantom rig: CSF thickness changes
# up to about a millimetre per lobe-side, tissue values within a few per cent;
# "cohort" prior (learned) for comparisons against a healthy reference
LOCAL_SD = dict(thickness_mm=1.0, tissue=0.03)
NOISE_SCALE = (0.33, 1.67)      # per-session noise level, relative to the default, used in the Monte Carlo
TAU = dict(blood=1.0, rel=0.12)  # prior SD of anomaly amplitudes
STAGE_P = np.array([0.4, 0.2, 0.2, 0.2])
STAGE_NAMES = ["normal", "mild", "moderate", "severe"]


# ------------------------------------------------------------------ helpers
def default_sd(level_db):
    """Noise SD (dB) of a feature measured at `level_db` when no repeat sweeps
    are available: drift floor plus thermal noise relative to the VNA floor."""
    return np.sqrt(DRIFT_DB ** 2 + (NOISE_K * 10 ** ((VNA_FLOOR_DB - np.asarray(level_db)) / 20)) ** 2)


def rt32(a):
    return np.asarray(a, np.float32).astype(np.float64)

def b64(a, dtype):
    return base64.b64encode(np.ascontiguousarray(a, dtype=dtype).tobytes()).decode("ascii")


def nuisance_matrix(sdd=None):
    """(108, 24): per antenna an S11 offset, an S11 slope over frequency and a
    transmission gain (added to every pair the antenna takes part in)."""
    sdd = sdd or NUIS_SD
    N = np.zeros((36 * 3, 24))
    for e, (i, j) in enumerate(bm.fw.PAIRS):
        for fi in range(3):
            r = e * 3 + fi
            if i == j:
                N[r, i] = 1.0
                N[r, 8 + i] = fi - 1.0
            else:
                N[r, 16 + i] += 1.0
                N[r, 16 + j] += 1.0
    sd = np.r_[np.full(8, sdd["offset"]), np.full(8, sdd["slope"]), np.full(8, sdd["gain"])]
    return N, sd


def stage_table(data):
    st = data["em"]["stages"]
    out = {}
    for t in ("grey_matter", "white_matter", "csf"):
        out[t] = {s: (st[t][s]["eps_r"] / st[t]["normal"]["eps_r"] - 1, st[t][s]["sigma"] / st[t]["normal"]["sigma"] - 1)
                  for s in ("mild", "moderate", "severe")}
    return out


def cohort(data, n):
    """Simulated people: stage, extra-axial CSF thickness change per lobe-side
    (mm, assumed magnitudes) and tissue property changes (the site's staging
    model, Shehab et al. 2025 values, with person-to-person spread)."""
    tab = stage_table(data)
    involve = {1: {"temporal", "parietal"}, 2: {"temporal", "parietal", "frontal"}, 3: {"temporal", "parietal", "frontal", "occipital"}}
    mag = {1: 0.5, 2: 1.0, 3: 1.6}
    X = np.zeros((n, NP))
    S = RNG.choice(4, size=n, p=STAGE_P)
    for k in range(n):
        s = S[k]
        x = X[k]
        if s == 0:
            x[:8] = RNG.normal(0, 0.2, 8)
            x[8:] = RNG.normal(0, 0.03, NP - 8)
            continue
        sname = STAGE_NAMES[s]
        indiv = RNG.lognormal(0, 0.3)
        for r, rn in enumerate(hm.REGION_NAMES):
            lobe, side = rn.split("_")
            if lobe in involve[s]:
                x[r] = mag[s] * indiv * RNG.lognormal(0, 0.25) * (1 + RNG.normal(0, 0.12))
            else:
                x[r] = RNG.normal(0.1 * s, 0.15)
        f = RNG.normal(1, 0.25, 6).clip(0.3, 1.8)
        x[8], x[9] = tab["csf"][sname][0] * f[0], tab["csf"][sname][1] * f[1]
        x[10], x[11] = tab["white_matter"][sname][0] * f[2], tab["white_matter"][sname][1] * f[3]
        for li, lobe in enumerate(hm.LOBES):
            if lobe in involve[s]:
                x[12 + 2 * li] = tab["grey_matter"][sname][0] * f[4] * RNG.normal(1, 0.1)
                x[13 + 2 * li] = tab["grey_matter"][sname][1] * f[5] * RNG.normal(1, 0.1)
            else:
                x[12 + 2 * li: 14 + 2 * li] = RNG.normal(0, 0.03, 2)
    return X, S


# ------------------------------------------------------------------ inference (mirrors the browser)
class Model:
    def __init__(self, J, mu, Lam, N, nsd, Hb, Hr, use, model_err):
        self.J, self.mu, self.Lam, self.N, self.nsd = J, mu, Lam, N, nsd
        self.Hb, self.Hr, self.use, self.rho = Hb, Hr, use, model_err
        self.A = np.hstack([J, N])
        self.m = np.r_[mu, np.zeros(N.shape[1])]
        self.B = np.zeros((NP + 24, NP + 24))
        self.B[:NP, :NP] = Lam
        self.B[NP:, NP:] = np.diag(nsd ** 2)
        self.prior_feat_var = np.einsum("ij,jk,ik->i", J, Lam, J)


def _infer(M, d, sd, u, model_var, scan):
    A, B = M.A[u], M.B
    r0 = d[u] - A @ M.m
    C = A @ B @ A.T + np.diag(sd[u] ** 2 + model_var[u])
    L = np.linalg.cholesky(C)
    w = solve_triangular(L, r0, lower=True)
    alpha = solve_triangular(L.T, w, lower=False)
    x = M.m + B @ A.T @ alpha
    G = solve_triangular(L, A @ B, lower=True)
    P = B - G.T @ G
    out = dict(x=x, P=P, mahal=float(w @ w), dof=int(u.sum()), u=u)
    if scan:
        for kind, Hm, tau in (("blood", M.Hb, TAU["blood"]), ("rel", M.Hr, TAU["rel"])):
            Y = solve_triangular(L, Hm[u], lower=True)
            q = np.einsum("ij,ij->j", Y, Y)
            z = Y.T @ w
            t2 = tau ** 2
            out[kind] = dict(lbf=0.5 * (t2 * z ** 2 / (1 + t2 * q) - np.log1p(t2 * q)), amp=t2 * z / (1 + t2 * q), se=np.sqrt(t2 / (1 + t2 * q)))
    return out


def infer(M, d, sd, use=None):
    """Two passes: fit without model error, then with a model error of rho times
    the fitted physical change of each feature (heteroscedastic), and scan."""
    u = M.use.copy() if use is None else (M.use & use)
    first = _infer(M, d, sd, u, np.zeros(len(d)), scan=False)
    yhat = M.J @ first["x"][:NP]
    return _infer(M, d, sd, u, (M.rho * yhat) ** 2, scan=True)


def best_anomaly(res, region_of):
    """Largest log Bayes factor over both dictionaries, and its type."""
    lb, lr = res["blood"]["lbf"], res["rel"]["lbf"]
    kb, kr = int(np.argmax(lb)), int(np.argmax(lr))
    if lb[kb] >= lr[kr]:
        k, kind = kb, ("bleed" if res["blood"]["amp"][kb] > 0 else "low_contrast")
        amp = res["blood"]["amp"][kb]
        score = lb[kb]
    else:
        k, kind = kr, ("oedema_like" if res["rel"]["amp"][kr] > 0 else "ischaemia_like")
        amp = res["rel"]["amp"][kr]
        score = lr[kr]
    return dict(k=k, kind=kind, amp=float(amp), lbf=float(score), region=int(region_of[k]))


def stage_probs(x, P, stage_mu, stage_cov):
    th, Pt = x[:NP], P[:NP, :NP]
    lp = np.zeros(4)
    for s in range(4):
        C = stage_cov[s] + Pt
        dlt = th - stage_mu[s]
        sign, logdet = np.linalg.slogdet(C)
        lp[s] = np.log(STAGE_P[s]) - 0.5 * (dlt @ np.linalg.solve(C, dlt) + logdet)
    lp -= lp.max()
    p = np.exp(lp)
    return p / p.sum()


# ------------------------------------------------------------------ main
def analytic_detect(M, Hm, feat_noise, thr, amp, tau):
    """Probability that a candidate of amplitude `amp` scores above the
    threshold on its own (no model error), from z ~ N(amp q, q)."""
    from scipy.stats import norm
    u = M.use
    C = M.A[u] @ M.B @ M.A[u].T + np.diag(feat_noise[u] ** 2)
    L = np.linalg.cholesky(C)
    Y = solve_triangular(L, Hm[u], lower=True)
    q = np.einsum("ij,ij->j", Y, Y)
    t2 = tau ** 2
    zstar = np.sqrt(np.maximum((2 * thr + np.log1p(t2 * q)) * (1 + t2 * q) / t2, 0))
    sq = np.sqrt(np.maximum(q, 1e-30))
    return norm.cdf((amp * q - zstar) / sq) + norm.cdf((-amp * q - zstar) / sq), q


def main():
    t0 = time.time()
    log = lambda *a: print(f"[{time.time() - t0:6.0f} s]", *a, flush=True)
    z = np.load(os.path.join(bm.BUILD, "jacobians.npz"))
    meta = json.load(open(os.path.join(bm.BUILD, "model_meta.json")))
    data, _ = hm.load_site()
    base = z["base_db"].reshape(-1)                       # (108,)
    J = z["J"].reshape(108, NP)
    Hb_all = z["Hb"].reshape(108, -1)
    Hr_all = z["Hr"].reshape(108, -1)
    use = base > LEVEL_FLOOR_DB
    feat_noise = default_sd(base)
    log(f"usable features {int(use.sum())}/108; noise SD median {np.median(feat_noise):.3f} dB")
    vis = (np.abs(Hb_all[use]).max(0) >= 0.01) | (np.abs(Hr_all[use] * 0.1).max(0) >= 0.01)
    keep = np.nonzero(vis)[0]
    Hb, Hr = Hb_all[:, keep], Hr_all[:, keep]
    cand = {k: z[k][keep] for k in z.files if k.startswith("cand_")}
    log(f"anomaly candidates kept {len(keep)}/{Hb_all.shape[1]}")

    # learned prior from the simulated cohort (zero mean: change since the baseline)
    X, S = cohort(data, 40000)
    mu = rt32(np.zeros(NP))
    Lam = rt32(X.T @ X / len(X) + np.eye(NP) * 1e-6)
    stage_mu = rt32(np.array([X[S == s].mean(0) for s in range(4)]))
    stage_cov = rt32(np.array([np.cov(X[S == s].T) + np.eye(NP) * 1e-4 for s in range(4)]))
    J = rt32(J)
    qz = lambda a: (np.round(a / np.maximum(np.abs(a).max(0), 1e-30) * 32767).astype(np.int16), np.abs(a).max(0).astype(np.float32))
    Hbq, Hbs = qz(Hb)
    Hrq, Hrs = qz(Hr)
    Hb = Hbq.astype(np.float64) * (Hbs.astype(np.float64) / 32767)
    Hr = Hrq.astype(np.float64) * (Hrs.astype(np.float64) / 32767)
    Lloc = np.zeros((NP, NP))
    Lloc[:8, :8] = np.eye(8) * LOCAL_SD["thickness_mm"] ** 2
    Lloc[8:, 8:] = np.eye(NP - 8) * LOCAL_SD["tissue"] ** 2
    Lloc = rt32(Lloc)
    priors = dict(local=Lloc, cohort=Lam)
    models = {m: Model(J, mu, priors[sd["prior"]], *nuisance_matrix(sd), Hb, Hr, use, MODEL_ERR) for m, sd in NUIS_MODES.items()}
    region_of = cand["cand_region"]

    # --- full-wave validation: model error of the linear (Born) prediction
    fwp = os.path.join(bm.BUILD, "fullwave_cases.npz")
    truth = json.load(open(os.path.join(bm.BUILD, "cases_truth.json")))
    names = list(z["case_names"])
    born = z["case_born"].reshape(108, -1)
    fw_rows, fwz = [], None
    if os.path.exists(fwp):
        fwz = np.load(fwp)
        errs, errs_local = [], []
        for c, name in enumerate(names):
            if name not in fwz.files:
                continue
            dfw = fwz[name].reshape(-1) - base
            db = born[:, c]
            th = np.zeros(NP)
            for p, prm in enumerate(bm.PARAMS):
                if prm["key"] in truth[name]:
                    th[p] = truth[name][prm["key"]]
            dpar = J @ th
            sig = np.linalg.norm(dfw[use])
            e_born = np.linalg.norm((dfw - db)[use]) / max(sig, 1e-9)
            e_par = np.linalg.norm((dfw - dpar)[use]) / max(sig, 1e-9) if th.any() else None
            snr = float(np.linalg.norm(dfw[use] / feat_noise[use]))
            # model error: only from cases whose change is above the noise (SNR >= 2); in the
            # others the relative error says more about the noise than about the model.
            # Local changes (CSF, bleeds) set it for the monitoring setup; all cases,
            # including the large staging changes, for the reference setup.
            if name != "antenna_B_moved_1p5mm" and snr >= 2:
                errs.append(e_born)
                if not name.startswith("stage_"):
                    errs_local.append(e_born)
            fw_rows.append(dict(case=name, rms_change_db=float(np.sqrt(np.mean(dfw[use] ** 2))), max_change_db=float(np.abs(dfw[use]).max()),
                                snr=snr, born_rel_error=float(e_born), param_rel_error=None if e_par is None else float(e_par)))
            log(f"{name:28s} rms {fw_rows[-1]['rms_change_db']:.4f} dB, max {fw_rows[-1]['max_change_db']:.3f} dB, SNR {snr:6.2f}, "
                f"Born rel.err {e_born:.2f}" + ("" if e_par is None else f", parametric rel.err {e_par:.2f}"))
        if errs:
            rho_all = float(max(MODEL_ERR, np.median(errs)))
            rho_loc = float(max(MODEL_ERR, np.median(errs_local))) if errs_local else rho_all
            for m, Mm in models.items():
                Mm.rho = rho_loc if NUIS_MODES[m]["prior"] == "local" else rho_all
            log(f"model error (median Born relative error, cases with SNR >= 2): local changes {rho_loc:.3f} "
                f"({len(errs_local)} cases), all {rho_all:.3f} ({len(errs)} cases)")

    def draw_null(Mm, n, scale=None):
        th = RNG.multivariate_normal(mu, Mm.Lam, n)
        nu = RNG.normal(0, 1, (n, 24)) * Mm.nsd
        phys = th @ J.T
        sc = RNG.uniform(*NOISE_SCALE, n) if scale is None else np.full(n, scale)
        err = RNG.normal(0, 1, (n, 108)) * np.sqrt((feat_noise[None] * sc[:, None]) ** 2 + (Mm.rho * phys) ** 2)
        return th, phys + nu @ Mm.N.T + err, sc

    per_mode, export_mode = {}, {}
    for mode, Mm in models.items():
        big = mode == "fixed"
        # null: anomaly score and physics check
        n_null = 1500 if big else 600
        th0, D0, sc0 = draw_null(Mm, n_null)
        null_best, null_mahal = np.zeros(n_null), np.zeros(n_null)
        for k in range(n_null):
            r = infer(Mm, D0[k], feat_noise * sc0[k])
            null_best[k] = max(r["blood"]["lbf"].max(), r["rel"]["lbf"].max())
            null_mahal[k] = r["mahal"] / r["dof"]
        thr = float(np.quantile(null_best, 0.99))
        thr_mahal = float(np.quantile(null_mahal, 0.999))
        log(f"[{mode}] null: anomaly score 99th pct {thr:.2f}; Mahalanobis/dof 99.9th pct {thr_mahal:.2f}")
        # analytic single-candidate detection probability (full blood fill; 10 % tissue change)
        pdet_b, qb = analytic_detect(Mm, Hb, feat_noise, thr, 1.0, TAU["blood"])
        pdet_r, qr = analytic_detect(Mm, Hr, feat_noise, thr, 0.10, TAU["rel"])
        # injected anomalies (uniform over the dictionary)
        n_inj = 1800 if big else 600
        th1, D1, sc1 = draw_null(Mm, n_inj)
        ks = RNG.integers(0, len(keep), n_inj)
        kinds = RNG.choice(["bleed", "ischaemia", "oedema"], n_inj, p=[0.5, 0.25, 0.25])
        rec = []
        lbf_all, lab_all = list(null_best), [0] * n_null
        for n in range(n_inj):
            k, kind = ks[n], kinds[n]
            amp = RNG.uniform(0.6, 1.0) if kind == "bleed" else (-0.10 if kind == "ischaemia" else 0.08)
            d = D1[n] + (Hb[:, k] if kind == "bleed" else Hr[:, k]) * amp
            r = infer(Mm, d, feat_noise * sc1[n])
            b = best_anomaly(r, region_of)
            hit = b["lbf"] > thr
            want = {"bleed": ("bleed",), "ischaemia": ("ischaemia_like",), "oedema": ("oedema_like", "bleed")}[kind]
            rec.append((kind, k, hit, hit and b["region"] == region_of[k], hit and b["kind"] in want))
            lbf_all.append(b["lbf"]); lab_all.append(1)
        rec_arr = rec
        summ = {}
        for kind in ("bleed", "ischaemia", "oedema"):
            rows = [x for x in rec_arr if x[0] == kind]
            hits = [x for x in rows if x[2]]
            summ[kind] = dict(n=len(rows), detected=float(np.mean([x[2] for x in rows])),
                              right_region_of_detected=float(np.mean([x[3] for x in hits])) if hits else None,
                              right_type_of_detected=float(np.mean([x[4] for x in hits])) if hits else None)
        # detection of bleeds by size and depth (simulated, uniform placement)
        bins = []
        kind_arr, rad_arr, dep_arr = cand["cand_kind"], cand["cand_radius"], cand["cand_depth"]
        for kk, rr in sorted(set(zip(kind_arr.tolist(), rad_arr.tolist()))):
            for d0, d1 in ((0, 1), (1, 10), (10, 20), (20, 60)):
                sel = [x for x in rec_arr if x[0] == "bleed" and kind_arr[x[1]] == kk and rad_arr[x[1]] == rr and d0 <= dep_arr[x[1]] < d1]
                msk = (kind_arr == kk) & (rad_arr == rr) & (dep_arr >= d0) & (dep_arr < d1)
                if not msk.any():
                    continue
                bins.append(dict(shape="extra_axial" if kk == 1 else "blob", radius_mm=rr, depth_mm=[d0, d1], candidates=int(msk.sum()),
                                 volume_ml=float(np.median(cand["cand_volume"][msk])), simulated=len(sel),
                                 detected=float(np.mean([x[2] for x in sel])) if sel else None,
                                 analytic_median=float(np.median(pdet_b[msk])), analytic_best=float(np.max(pdet_b[msk]))))
        # logistic calibration of P(anomaly | score)
        s_all, y_all = np.array(lbf_all), np.array(lab_all, float)
        a_, b_ = 1.0, -thr
        for _ in range(300):
            p = 1 / (1 + np.exp(-np.clip(a_ * s_all + b_, -40, 40)))
            g = np.array([np.sum((p - y_all) * s_all), np.sum(p - y_all)]) / len(s_all)
            w_ = p * (1 - p)
            Hs = np.array([[np.sum(w_ * s_all ** 2), np.sum(w_ * s_all)], [np.sum(w_ * s_all), np.sum(w_)]]) / len(s_all)
            step = np.linalg.solve(Hs + 1e-6 * np.eye(2), g)
            a_, b_ = a_ - step[0], b_ - step[1]
        log(f"[{mode}] injected: {json.dumps(summ)}")
        # CSF thickening alone (no tissue change), one region at a time
        csf_alone = []
        for noise_db in (0.03, 0.01):
            scale = noise_db / DRIFT_DB
            for r in range(8):
                for dt in (1.0, 2.0):
                    flags, ests = 0, []
                    nrep = 40 if big else 15
                    for _ in range(nrep):
                        th = np.zeros(NP); th[r] = dt
                        nu = RNG.normal(0, 1, 24) * Mm.nsd
                        phys = J @ th
                        d = phys + Mm.N @ nu + RNG.normal(0, 1, 108) * np.sqrt((feat_noise * scale) ** 2 + (Mm.rho * phys) ** 2)
                        rr_ = infer(Mm, d, feat_noise * scale)
                        m_, s_ = rr_["x"][r], np.sqrt(rr_["P"][r, r])
                        cov = 1 - s_ / np.sqrt(Mm.Lam[r, r])
                        seen = np.linalg.norm(J[use, r] / (feat_noise[use] * scale)) >= 1.0      # as the browser's "not measured" rule
                        flags += (cov >= 0.2) and seen and m_ >= 0.3 and m_ / s_ >= 2
                        ests.append(m_)
                    csf_alone.append(dict(region=hm.REGION_NAMES[r], true_mm=dt, noise_db=noise_db, flagged=flags / nrep, mean_estimate_mm=float(np.mean(ests))))
        log(f"[{mode}] CSF alone, flag rate at 2 mm (0.03 / 0.01 dB): " + ", ".join(
            f"{c['region']} {c['flagged']:.2f}" for c in csf_alone if c["true_mm"] == 2.0))
        # CSF and stage on simulated people (thickness and tissue change together)
        Xt, St = cohort(data, 300 if big else 1200)
        nu = RNG.normal(0, 1, (len(Xt), 24)) * Mm.nsd
        phys_t = Xt @ J.T
        Dt = phys_t + nu @ Mm.N.T + RNG.normal(0, 1, (len(Xt), 108)) * np.sqrt(feat_noise ** 2 + (Mm.rho * phys_t) ** 2)
        est, sdp, conf = [], [], np.zeros((4, 4))
        for k in range(len(Xt)):
            r = infer(Mm, Dt[k], feat_noise)
            est.append(r["x"][:NP]); sdp.append(np.sqrt(np.diag(r["P"])[:NP]))
            conf[St[k], int(np.argmax(stage_probs(r["x"], r["P"], stage_mu, stage_cov)))] += 1
        est, sdp = np.array(est), np.array(sdp)
        err = est[:, :8] - Xt[:, :8]
        csf_stats = [dict(region=hm.REGION_NAMES[r], bias_mm=float(err[:, r].mean()), rmse_mm=float(np.sqrt(np.mean(err[:, r] ** 2))),
                          prior_sd_mm=float(np.sqrt(Lam[r, r])), post_sd_mm=float(sdp[:, r].mean()),
                          corr=float(np.corrcoef(est[:, r], Xt[:, r])[0, 1])) for r in range(8)]
        stage_acc = float(np.trace(conf) / conf.sum())
        log(f"[{mode}] stage accuracy {stage_acc:.3f}; CSF corr " + ", ".join(f"{c['corr']:.2f}" for c in csf_stats))
        # analytic detectability at the default noise and at a third of it (0.01 dB drift)
        fn_low = feat_noise / 3
        pdet_low, _ = analytic_detect(Mm, Hb, fn_low, thr, 1.0, TAU["blood"])
        for b in bins:
            msk = (kind_arr == (1 if b["shape"] == "extra_axial" else 0)) & (rad_arr == b["radius_mm"]) & (dep_arr >= b["depth_mm"][0]) & (dep_arr < b["depth_mm"][1])
            b["analytic_median_low_noise"] = float(np.median(pdet_low[msk]))
            b["analytic_best_low_noise"] = float(np.max(pdet_low[msk]))
        per_mode[mode] = dict(null_runs=n_null, threshold=thr, physics_threshold=thr_mahal, injected=summ, bleed_by_size_depth=bins,
                              csf_alone=csf_alone, csf_with_tissue=csf_stats, stage_accuracy=stage_acc, stage_confusion=conf.astype(int).tolist(),
                              calib=[float(a_), float(b_)], prior=NUIS_MODES[mode]["prior"],
                              visible_candidates=dict(default_noise=int((pdet_b >= 0.5).sum()), low_noise=int((pdet_low >= 0.5).sum())))
        export_mode[mode] = dict(threshold=thr, physics=thr_mahal, calib=[float(a_), float(b_)], pdet_b=pdet_b, pdet_r=pdet_r, pdet_low=pdet_low)

    # --- what-if: measuring phase as well as magnitude (complex S-parameters)
    whatif = None
    if "J_c" in z.files:
        DBK, DEG = 20 / np.log(10), 180 / np.pi
        Sf = z["S_feat"].reshape(108)
        Jc = z["J_c"].reshape(108, NP) / Sf[:, None]
        Hc = z["Hb_c"].reshape(108, -1)[:, keep] / Sf[:, None]
        Jm, Jp, Hm_, Hp_ = DBK * Jc.real, DEG * Jc.imag, DBK * Hc.real, DEG * Hc.imag
        Mf = models["fixed"]
        # phase nuisance per antenna (cable): offset and slope over frequency, 1 degree each when the headset is fixed
        Np_ = np.zeros((108, 16))
        for e, (i, j) in enumerate(bm.fw.PAIRS):
            for fi in range(3):
                r = e * 3 + fi
                for a in {i, j}:
                    Np_[r, a] += 2.0 if i == j else 1.0
                    Np_[r, 8 + a] += (2.0 if i == j else 1.0) * (fi - 1)
        whatif = []
        for drift_db in (0.03, 0.01):
            sdm = default_sd(base) * drift_db / DRIFT_DB
            sdp = np.sqrt((drift_db * 6.7) ** 2 + (DEG * 10 ** ((VNA_FLOOR_DB - base) / 20) / np.sqrt(2)) ** 2)   # 0.03 dB ~ 0.2 degree
            for with_phase in (False, True):
                if with_phase:
                    A2 = np.vstack([np.hstack([Jm, Mf.N, np.zeros((108, 16))]), np.hstack([Jp, np.zeros((108, 24)), Np_])])
                    sd2 = np.r_[sdm, sdp]
                    H2 = np.vstack([Hm_, Hp_])
                    u2 = np.r_[use, use]
                    B2 = np.zeros((NP + 40, NP + 40)); B2[:NP + 24, :NP + 24] = Mf.B; B2[NP + 24:, NP + 24:] = np.eye(16)
                else:
                    A2, sd2, H2, u2, B2 = np.hstack([Jm, Mf.N]), sdm, Hm_, use, Mf.B
                C = A2[u2] @ B2 @ A2[u2].T + np.diag(sd2[u2] ** 2)
                Lc = np.linalg.cholesky(C)
                Y = solve_triangular(Lc, H2[u2], lower=True)
                snr_b = np.sqrt(np.einsum("ij,ij->j", Y, Y))
                csf = []
                for r in range(8):
                    Br = B2.copy(); Br[r, :] = 0; Br[:, r] = 0
                    Cr = A2[u2] @ Br @ A2[u2].T + np.diag(sd2[u2] ** 2)
                    y = solve_triangular(np.linalg.cholesky(Cr), A2[u2][:, r], lower=True)
                    csf.append(round(float(np.linalg.norm(y)), 2))
                whatif.append(dict(noise_db=drift_db, phase=with_phase, csf_snr_per_mm=dict(zip(hm.REGION_NAMES, csf)),
                                   bleed_snr_max=float(snr_b.max()), bleed_candidates_snr_over_4=int((snr_b >= 4).sum()),
                                   bleed_candidates_snr_over_6=int((snr_b >= 6).sum())))
                log(f"what-if noise {drift_db} dB, phase {with_phase}: bleed SNR max {snr_b.max():.2f}, n>=4 {(snr_b >= 4).sum()}; CSF SNR/mm {csf}")
        log("check: magnitude Jacobian from the complex one matches the stored one:", bool(np.allclose(Jm, J, rtol=1e-3, atol=1e-6)))

    # --- how close the dictionary comes to each full-wave anomaly (whitened cosine of the best candidate)
    if fwz is not None:
        Mf = models["fixed"]
        sdw = feat_noise / 3
        u = Mf.use
        Wn = 1 / sdw[u]
        Hn = Hb[u] * Wn[:, None]
        Hn /= np.linalg.norm(Hn, axis=0, keepdims=True) + 1e-30
        for row in fw_rows:
            if row["case"].startswith(("bleed", "subdural", "ischaemia", "oedema")):
                dfw = (fwz[row["case"]].reshape(-1) - base)[u] * Wn
                cos = np.abs(Hn.T @ dfw) / (np.linalg.norm(dfw) + 1e-30)
                row["dictionary_match"] = float(cos.max())
                log(f"{row['case']:28s} best dictionary match (cosine) {cos.max():.2f}")

    # --- full-wave cases through the whole inference
    if fwz is not None:
        for row in fw_rows:
            name = row["case"]
            for mode, Mm in models.items():
                d = fwz[name].reshape(-1) - base + RNG.normal(0, 1, 108) * feat_noise / 3
                r = infer(Mm, d, feat_noise / 3)
                b = best_anomaly(r, region_of)
                thr = export_mode[mode]["threshold"]
                nuis = np.abs(r["x"][NP:]).reshape(3, 8) / Mm.nsd.reshape(3, 8)
                row[mode] = dict(anomaly_score=b["lbf"], anomaly_flag=bool(b["lbf"] > thr), anomaly_kind=b["kind"],
                                 anomaly_region=hm.REGION_NAMES[b["region"]] if b["region"] >= 0 else None,
                                 physics_check=float(r["mahal"] / r["dof"]), physics_ok=bool(r["mahal"] / r["dof"] <= export_mode[mode]["physics"]),
                                 csf_estimate_mm={hm.REGION_NAMES[i]: round(float(r["x"][i]), 2) for i in range(8)},
                                 tissue_estimate={bm.PARAMS[i]["key"]: round(float(r["x"][i]), 3) for i in range(8, NP)},
                                 stage_probs=[round(float(v), 3) for v in stage_probs(r["x"], r["P"], stage_mu, stage_cov)],
                                 antenna_flagged=[int(i) + 1 for i in np.nonzero(nuis.max(0) > 2.5)[0]])
            row["csf_truth_mm"] = {k[4:]: round(v, 2) for k, v in truth[name].items() if k.startswith("csf_") and k[4:] in hm.REGION_NAMES}
            f_ = row["fixed"]
            log(f"{name:28s} flag {f_['anomaly_flag']!s:5s} {f_['anomaly_kind']:15s} {f_['anomaly_region']!s:12s} score {f_['anomaly_score']:7.2f} "
                f"check {f_['physics_check']:.2f} stage {f_['stage_probs']} antennas {f_['antenna_flagged']}")

    # --- export
    em = export_mode
    weights = dict(
        version="nv-ai-1.1", created=time.strftime("%Y-%m-%d"),
        about=("Physics-informed model for the Neuro-VISTA 8-antenna 3.5 GHz headset. Jacobians from full-wave FDTD on a voxel "
               "head built from this site's atlas and tissue table; priors learned from a simulated cohort; thresholds from Monte "
               "Carlo. Research use only, not a diagnosis."),
        freqs_ghz=FM_GHZ, ports=8, pairs=bm.fw.PAIRS, antennas=[a["name"] for a in meta["antennas"]],
        base_db=np.round(base, 3).tolist(), use=use.astype(int).tolist(), level_floor_db=LEVEL_FLOOR_DB,
        sweep_ghz=np.round(bm.fw.FS / 1e9, 4).tolist(), sweep_s11_db=np.round(np.array([z["sweep_db"][:, a, a] for a in range(8)]), 2).tolist(),
        params=bm.PARAMS, J=b64(J, np.float32), mu=np.round(mu, 6).tolist(), Lam=b64(Lam, np.float32),
        priors={k: b64(v, np.float32) for k, v in priors.items()}, local_prior_sd=LOCAL_SD,
        stage_names=STAGE_NAMES, stage_prior=STAGE_P.tolist(), stage_mu=b64(stage_mu, np.float32), stage_cov=b64(stage_cov, np.float32),
        nuisance=dict(modes=NUIS_MODES, default="fixed",
                      note="per antenna: S11 offset, S11 slope (3.3 to 3.7 GHz), transmission gain; fixed = not moved since the baseline, reseated = taken off and put back"),
        noise=dict(drift_db=DRIFT_DB, vna_floor_db=VNA_FLOOR_DB, k=NOISE_K, model_error={m: Mm.rho for m, Mm in models.items()}, min_db=0.005, average_sweeps=8),
        region_names=hm.REGION_NAMES, region_area_cm2=np.round(z["region_area_cm2"], 1).tolist(),
        anomaly=dict(K=len(keep), tau=TAU, threshold={m: em[m]["threshold"] for m in em}, calib={m: em[m]["calib"] for m in em},
                     Hb=b64(Hbq, np.int16), Hb_scale=b64(Hbs, np.float32), Hr=b64(Hrq, np.int16), Hr_scale=b64(Hrs, np.float32),
                     kind=cand["cand_kind"].tolist(), centre=np.round(cand["cand_centre"], 1).tolist(), radius=cand["cand_radius"].tolist(),
                     region=cand["cand_region"].tolist(), depth=np.round(cand["cand_depth"], 1).tolist(), volume_ml=np.round(cand["cand_volume"], 2).tolist(),
                     thick=cand["cand_thick"].tolist() if "cand_thick" in cand else None,
                     detect_p=np.round(em["fixed"]["pdet_b"], 3).tolist(), detect_p_low_noise=np.round(em["fixed"]["pdet_low"], 3).tolist()),
        physics_check=dict(threshold={m: em[m]["physics"] for m in em}),
        validation=dict(modes=per_mode, fullwave=fw_rows, what_if_phase=whatif),
        head_model=dict(dx_mm=meta["dx_mm"], thickness_mm=meta["thickness"], gm_band_mm=meta["gm_band_mm"], antennas=meta["antennas"],
                        tissue_props_3p5ghz={hm.NAMES[i]: [round(v, 3) for v in meta["props"][i]] for i in range(len(hm.NAMES))}),
    )
    js = ("/* Neuro-VISTA AI model weights (generated by tools/ai/train_export.py; do not edit by hand).\n"
          "   Arrays named J, Lam, stage_mu, stage_cov, Hb, Hr are base64 little-endian (float32; Hb, Hr int16 with per-column scales). */\n"
          "window.NV_AI_WEIGHTS = " + json.dumps(weights, separators=(",", ":")) + ";\n")
    with open(OUT_JS, "w") as fh:
        fh.write(js)
    with open(os.path.join(bm.BUILD, "validation_summary.json"), "w") as fh:
        json.dump(dict(validation=weights["validation"], rho=models["fixed"].rho, rho_by_mode={m: Mm.rho for m, Mm in models.items()}, usable=int(use.sum()), candidates=len(keep),
                       noise_sd_db=dict(min=float(feat_noise.min()), median=float(np.median(feat_noise)), max=float(feat_noise.max()))), fh, indent=1)
    # shared test vectors for the browser engine (tests/ai)
    tv = []
    for mode, n_null_v, n_inj_v in (("fixed", 3, 3), ("reseated", 1, 1)):
        Mm = models[mode]
        _, Dn, _ = draw_null(Mm, n_null_v + n_inj_v, scale=1.0)
        for k in range(n_null_v + n_inj_v):
            kk = int(np.argmax(em[mode]["pdet_b"])) if k >= n_null_v else 0
            d = Dn[k] + (Hb[:, kk] * 0.9 if k >= n_null_v else 0)
            r = infer(Mm, d, feat_noise)
            b = best_anomaly(r, region_of)
            tv.append(dict(mode=mode, d=np.round(d, 6).tolist(), x=np.round(r["x"][:NP], 5).tolist(), mahal=r["mahal"], best_k=b["k"], best_lbf=b["lbf"]))
    os.makedirs(os.path.join(REPO, "tests", "ai"), exist_ok=True)
    with open(os.path.join(REPO, "tests", "ai", "vectors.json"), "w") as fh:
        json.dump(dict(sd=np.round(feat_noise, 6).tolist(), cases=tv), fh)
    log(f"wrote {OUT_JS} ({os.path.getsize(OUT_JS) / 1024:.0f} kB)")


if __name__ == "__main__":
    main()
