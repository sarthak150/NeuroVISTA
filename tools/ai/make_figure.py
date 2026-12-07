"""The validation figure for docs/AI_VALIDATION_REPORT.md (docs/assets/img/ai/validation.png).
Run from the repository root after train_export.py. Uses matplotlib."""
import json, os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
B = os.path.join(HERE, "build")
OUT = os.path.join(REPO, "docs", "assets", "img", "ai", "validation.png")


def draw(plt, style_hook=None):
    vs = json.load(open(os.path.join(B, "validation_summary.json")))
    z = np.load(os.path.join(B, "jacobians.npz"))
    fw = np.load(os.path.join(B, "fullwave_cases.npz"))
    fx = vs["validation"]["modes"]["fixed"]
    base = z["base_db"].reshape(-1)
    fig, ax = plt.subplots(1, 3, figsize=(7.2, 2.55))
    # (a) bleed: best detection probability by depth, per shape and size
    rows = fx["bleed_by_size_depth"]
    shapes = sorted({(r["shape"], r["radius_mm"]) for r in rows}, key=lambda s: (s[0] != "extra_axial", s[1]))
    cols = {("extra_axial", 14.0): "#8a3b76", ("extra_axial", 22.0): "#c985b4", ("blob", 6.0): "#5c6820", ("blob", 10.0): "#8d9a3c", ("blob", 14.0): "#b7c35a"}
    for sh in shapes:
        rr = [r for r in rows if (r["shape"], r["radius_mm"]) == sh]
        x = [np.mean(r["depth_mm"]) if r["depth_mm"][1] < 60 else 30 for r in rr]
        vol = np.median([r["volume_ml"] for r in rr])
        lab = f"{'surface' if sh[0] == 'extra_axial' else 'inside'}, {vol:.0f} mL"
        c = cols.get(sh, "#555")
        if sh[0] == "extra_axial":
            ax[0].plot([0], [rr[0]["analytic_best_low_noise"]], "o", color=c, label=lab, ms=5)
            ax[0].plot([0], [rr[0]["analytic_best"]], "o", color=c, mfc="white", ms=5)
        else:
            ax[0].plot(x, [r["analytic_best_low_noise"] for r in rr], "-o", color=c, label=lab, ms=3.5, lw=1.2)
            ax[0].plot(x, [r["analytic_best"] for r in rr], "--", color=c, lw=1.0)
    ax[0].set_xlabel("Depth below the skull (mm)")
    ax[0].set_ylabel("Best detection probability")
    ax[0].set_title("Bleeds: shallow only", loc="left")
    ax[0].set_ylim(-0.03, 1.62)
    ax[0].set_yticks([0, 0.25, 0.5, 0.75, 1.0])
    ax[0].legend(frameon=False, fontsize=7, loc="upper center", ncol=2, handlelength=1.4, columnspacing=0.8)
    # (b) CSF thickening of 2 mm alone, flag rate per region at two noise levels
    ca = [c for c in fx["csf_alone"] if c["true_mm"] == 2.0]
    regs = [c["region"] for c in ca if c["noise_db"] == 0.03]
    hi = [c["flagged"] for c in ca if c["noise_db"] == 0.03]
    lo = [c["flagged"] for c in ca if c["noise_db"] == 0.01]
    xx = np.arange(len(regs))
    ax[1].bar(xx - 0.2, lo, 0.4, color="#8d9a3c", label="0.01 dB")
    ax[1].bar(xx + 0.2, hi, 0.4, color="#d5de90", label="0.03 dB")
    ax[1].set_xticks(xx)
    ax[1].set_xticklabels([r.replace("frontal", "Fr").replace("parietal", "Par").replace("temporal", "Tem").replace("occipital", "Occ").replace("_", " ") for r in regs], rotation=60, fontsize=7)
    ax[1].set_ylabel("Share flagged")
    ax[1].set_ylim(0, 1.05)
    for i, r in enumerate(regs):
        if r.startswith("temporal"):
            ax[1].text(i, 0.03, "not seen", rotation=90, ha="center", va="bottom", fontsize=7, color="#5f5862")
    ax[1].set_title("CSF +2 mm over one lobe", loc="left")
    ax[1].legend(frameon=False, fontsize=7, title="repeatability", title_fontsize=7, loc="center", bbox_to_anchor=(0.66, 0.62))
    # (c) full wave against the linear (Born) prediction, every feature of every case
    born = z["case_born"].reshape(108, -1)
    names = list(z["case_names"])
    xs, ys = [], []
    for c, n in enumerate(names):
        if n in fw.files and n != "antenna_B_moved_1p5mm":
            xs.append(born[:, c]); ys.append(fw[n].reshape(-1) - base)
    xs, ys = np.concatenate(xs), np.concatenate(ys)
    lim = max(np.abs(xs).max(), np.abs(ys).max()) * 1.05
    ax[2].plot([-lim, lim], [-lim, lim], color="#b9b2bb", lw=0.8)
    ax[2].plot(xs, ys, ".", ms=2.5, color="#5c6820", alpha=0.6)
    ax[2].set_xlim(-lim, lim); ax[2].set_ylim(-lim, lim)
    ax[2].set_xlabel("Linear (Born) prediction (dB)")
    ax[2].set_ylabel("Full-wave change (dB)")
    ax[2].set_title("Linear model against full-wave", loc="left")
    for a, l in zip(ax, "abc"):
        if style_hook:
            style_hook(a, l)
    fig.tight_layout()
    return fig


if __name__ == "__main__":
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    fig = draw(plt)
    fig.savefig(OUT, dpi=200)
    print("wrote", OUT)
