"""Stage 1 of the model build: full-wave baseline and Born Jacobians.

Writes tools/ai/build/jacobians.npz with
  base_db (36,3)         model |S| in dB at 3.3/3.5/3.7 GHz, healthy head
  sweep_db (41,8,8)      model |S| in dB over 3.3-3.7 GHz
  J (36,3,20)            dB change per unit of each physiological parameter
  Hb, Hr (36,3,K)        anomaly signatures: blood-filled blob, +100 % tissue change
  cand (K, ...)          candidate centres, radii, regions, depths
  case_* (36,3,C)        Born predictions for the full-wave validation cases
Run from the repository root:  python tools/ai/build_model.py
"""
import json, os, sys, time
import numpy as np
from scipy import ndimage, sparse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import headmodel as hm   # noqa: E402
import forward as fw     # noqa: E402

BUILD = os.path.join(HERE, "build")
os.makedirs(BUILD, exist_ok=True)

# ---------------------------------------------------------------- parameters
LOBES = hm.LOBES
PARAMS = ([dict(key=f"csf_{r}", name=f"Extra-axial CSF thickness, {r.replace('_', ' ')}", unit="mm", kind="csf_thickness",
                region=r, lobe=r.split("_")[0], side=r.split("_")[1]) for r in hm.REGION_NAMES]
          + [dict(key="csf_eps", name="CSF permittivity", unit="fraction", kind="tissue", tissue="csf", prop="eps"),
             dict(key="csf_sig", name="CSF conductivity", unit="fraction", kind="tissue", tissue="csf", prop="sigma"),
             dict(key="wm_eps", name="White-matter permittivity", unit="fraction", kind="tissue", tissue="white_matter", prop="eps"),
             dict(key="wm_sig", name="White-matter conductivity", unit="fraction", kind="tissue", tissue="white_matter", prop="sigma")]
          + [dict(key=f"gm_{lobe}_{p}", name=f"Grey-matter {'permittivity' if p == 'eps' else 'conductivity'}, {lobe} lobes",
                  unit="fraction", kind="tissue", tissue="grey_matter", lobe=lobe, prop="sigma" if p == "sig" else "eps")
             for lobe in LOBES for p in ("eps", "sig")])
AREA_FACTOR = 2.0 / 3.0     # mean |nx|+|ny|+|nz| of a surface is 3/2: face counts overstate area


def region_lobe_array(H):
    lobe = np.full(H.n, -1, np.int8)
    m = H.region >= 0
    lobe[m] = H.region[m] // 2
    return lobe


def param_columns(H):
    """Sparse permittivity-change columns (box cells x 20) per frequency."""
    box = H.brain_box()
    cells = fw.box_cells(H, box)
    lab = H.lab[cells].reshape(-1)
    pial = H.pial[cells].reshape(-1)
    faces = H.pial_faces[cells].reshape(-1).astype(float)
    reg = H.region[cells].reshape(-1)
    lobe = region_lobe_array(H)[cells].reshape(-1)
    P = H.props

    def build(f):
        ec = fw.complex_eps(P[:, 0], P[:, 1], f)
        rows, cols, vals = [], [], []
        # extra-axial CSF thickness, per mm: pial GM converts to CSF over faces*(2/3)*dx^2*1mm
        frac = faces * AREA_FACTOR * (1.0 / H.dx)
        for r in range(8):
            c = np.nonzero(pial & (reg == r))[0]
            rows.append(c); cols.append(np.full(len(c), r)); vals.append((ec[hm.CSF] - ec[hm.GM]) * frac[c])
        def tissue(col, labels, prop, extra=None):
            m = np.isin(lab, labels)
            if extra is not None:
                m &= extra
            c = np.nonzero(m)[0]
            if prop == "eps":
                v = P[lab[c], 0].astype(complex)
            else:
                v = -1j * P[lab[c], 1] / (2 * np.pi * f * 8.8541878128e-12)
            rows.append(c); cols.append(np.full(len(c), col)); vals.append(v)
        tissue(8, (hm.CSF, hm.VENT), "eps")
        tissue(9, (hm.CSF, hm.VENT), "sigma")
        tissue(10, (hm.WM, hm.STEM), "eps")
        tissue(11, (hm.WM, hm.STEM), "sigma")
        for li in range(4):
            tissue(12 + 2 * li, (hm.GM, hm.HIPPO), "eps", lobe == li)
            tissue(13 + 2 * li, (hm.GM, hm.HIPPO), "sigma", lobe == li)
        n = lab.size
        return sparse.csc_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(n, len(PARAMS)))
    return build


# ---------------------------------------------------------------- anomalies
def candidates(H, spacing=8.0, reach=46.0):
    """Interior blobs (radius 5 and 9 mm) and extra-axial lenses near the antennas."""
    feeds = H.feed_mm()
    ax = H.centres()
    step = int(round(spacing / H.dx))
    I, J, K = np.meshgrid(*(np.arange(H.n_abs, H.n[d] - H.n_abs, step) for d in range(3)), indexing="ij")
    I, J, K = I.ravel(), J.ravel(), K.ravel()
    pos = np.stack([ax[0][I], ax[1][J], ax[2][K]], 1)
    dmin = np.min(np.linalg.norm(pos[:, None, :] - feeds[None], axis=2), axis=1)
    lab = H.lab[I, J, K]
    skull = H.lab == hm.SKULL
    dsk = ndimage.distance_transform_edt(~skull, sampling=H.dx)
    out = []
    interior = np.isin(lab, hm.PARENCHYMA) & (dmin <= reach) & (H.region[I, J, K] >= 0)
    for n in np.nonzero(interior)[0]:
        for r in (6.0, 10.0, 14.0):          # about 0.9, 4 and 11 mL
            out.append(dict(kind="blob", centre=pos[n], radius=r, region=int(H.region[I[n], J[n], K[n]]),
                            depth=float(dsk[I[n], J[n], K[n]]), feed=float(dmin[n]), thick=0.0))
    # extra-axial lenses (subdural or epidural type): CSF cells on the inner skull
    csf_in = (H.lab == hm.CSF) & (dsk <= H.dx * 1.01)
    idx = np.argwhere(csf_in)
    if len(idx):
        p = H.origin + (idx + 0.5) * H.dx
        dm = np.min(np.linalg.norm(p[:, None, :] - feeds[None], axis=2), axis=1)
        keep = dm <= reach - 6
        idx, p, dm = idx[keep], p[keep], dm[keep]
        taken = []
        order = np.argsort(dm)
        for n in order:
            if all(np.linalg.norm(p[n] - q) >= 10.0 for q in taken):
                taken.append(p[n])
                # region: nearest brain voxel's region
                for rad, th in ((14.0, 4.5), (22.0, 7.5)):   # about 2-3 and 9-12 mL
                    out.append(dict(kind="extra_axial", centre=p[n], radius=rad, region=-1, depth=0.0, feed=float(dm[n]), thick=th))
    # region of the lenses from the nearest pial voxel
    pial_idx = np.argwhere(H.pial)
    pial_pos = H.origin + (pial_idx + 0.5) * H.dx
    from scipy.spatial import cKDTree
    tree = cKDTree(pial_pos)
    for c in out:
        if c["region"] < 0:
            _, k = tree.query(c["centre"])
            c["region"] = int(H.region[tuple(pial_idx[k])])
    return out, dsk


def candidate_mask(H, c, dsk, cells_shape=None):
    """Boolean mask over the full grid of the cells a candidate changes, and its
    filling rule: interior blob = intracranial cells in the sphere; lens = CSF
    and GM cells within 4.5 mm of the skull and 14 mm of the centre."""
    ax = H.centres()
    r = c["radius"]
    lo = [max(0, int((c["centre"][d] - r - H.origin[d]) / H.dx) - 1) for d in range(3)]
    hi = [min(H.n[d], int((c["centre"][d] + r - H.origin[d]) / H.dx) + 2) for d in range(3)]
    sl = tuple(slice(lo[d], hi[d]) for d in range(3))
    X, Y, Z = np.meshgrid(ax[0][sl[0]], ax[1][sl[1]], ax[2][sl[2]], indexing="ij")
    inside = (X - c["centre"][0]) ** 2 + (Y - c["centre"][1]) ** 2 + (Z - c["centre"][2]) ** 2 <= r * r
    lab = H.lab[sl]
    if c["kind"] == "blob":
        m = inside & np.isin(lab, hm.INTRACRANIAL)
    else:
        m = inside & np.isin(lab, (hm.CSF, hm.GM)) & (dsk[sl] <= c.get("thick", 4.5) + 1e-6)
    return sl, m


def anomaly_columns(H, cands, dsk):
    box = H.brain_box()
    i0, i1, j0, j1, k0, k1 = box
    shape = (i1 - i0, j1 - j0, k1 - k0)
    P = H.props
    rows_b, cols_b, eps_b, sig_b = [], [], [], []
    rows_r, cols_r, lab_r = [], [], []
    for n, c in enumerate(cands):
        sl, m = candidate_mask(H, c, dsk)
        g = np.argwhere(m)
        gi = g + np.array([s.start for s in sl])
        ok = (gi[:, 0] >= i0) & (gi[:, 0] < i1) & (gi[:, 1] >= j0) & (gi[:, 1] < j1) & (gi[:, 2] >= k0) & (gi[:, 2] < k1)
        gi = gi[ok]
        flat = np.ravel_multi_index((gi[:, 0] - i0, gi[:, 1] - j0, gi[:, 2] - k0), shape)
        labs = H.lab[gi[:, 0], gi[:, 1], gi[:, 2]]
        rows_b.append(flat); cols_b.append(np.full(len(flat), n))
        eps_b.append(P[hm.BLOOD, 0] - P[labs, 0]); sig_b.append(P[hm.BLOOD, 1] - P[labs, 1])
        par = np.isin(labs, hm.PARENCHYMA)
        rows_r.append(flat[par]); cols_r.append(np.full(int(par.sum()), n)); lab_r.append(labs[par])
        c["cells"] = int(len(flat))
        c["volume_ml"] = len(flat) * H.dx ** 3 / 1000.0
    rb, cb = np.concatenate(rows_b), np.concatenate(cols_b)
    eb, sb = np.concatenate(eps_b), np.concatenate(sig_b)
    rr, cr, lr = np.concatenate(rows_r), np.concatenate(cols_r), np.concatenate(lab_r)
    N = int(np.prod(shape))

    def blood(f):
        return sparse.csc_matrix((eb - 1j * sb / (2 * np.pi * f * 8.8541878128e-12), (rb, cb)), shape=(N, len(cands)))

    def rel(f):
        return sparse.csc_matrix((P[lr, 0] - 1j * P[lr, 1] / (2 * np.pi * f * 8.8541878128e-12), (rr, cr)), shape=(N, len(cands)))
    return blood, rel


# ---------------------------------------------------------------- validation cases
def point_under(H, a, depth):
    """Point `depth` mm below the brain envelope on the line from antenna a's
    feed towards the head centre."""
    f = H.feed_mm()[a]
    centre = np.array([0.0, -18.0, 15.0])
    u = (centre - f) / np.linalg.norm(centre - f)
    for s in np.arange(0, 150, 0.5):
        p = f + u * s
        q = tuple(((p - H.origin) / H.dx).astype(int))
        if H.env[q]:
            return p + u * depth
    raise ValueError("no brain on this line")


def cases(H, dsk):
    """The full-wave validation set: name -> (eps, sig, truth dict, antenna_shift)."""
    e0, s0 = H.materials()
    out = {}
    lobe = region_lobe_array(H)

    def pial_to_csf(regions):
        e, s = e0.copy(), s0.copy()
        m = H.pial & np.isin(H.region, regions)
        e[m], s[m] = H.props[hm.CSF]
        area = (H.pial_faces[m].sum() * AREA_FACTOR * H.dx ** 2)
        truth = {}
        for r in regions:
            mr = m & (H.region == r)
            ar = H.pial_faces[H.pial & (H.region == r)].sum() * AREA_FACTOR * H.dx ** 2
            truth[f"csf_{hm.REGION_NAMES[r]}"] = float(mr.sum() * H.dx ** 3 / ar)
        return e, s, m, truth

    e, s, _, t = pial_to_csf([0])
    out["csf_frontal_L"] = (e, s, t, None)
    e, s, _, t = pial_to_csf([2, 3])
    out["csf_parietal_LR"] = (e, s, t, None)

    def stage(name, regions, csf, wm, gm, gm_lobes):
        if regions:
            e, s, _, t = pial_to_csf(regions)
        else:
            e, s, t = e0.copy(), s0.copy(), {}
        cm = np.isin(H.lab, (hm.CSF, hm.VENT)) | (H.pial & np.isin(H.region, regions))
        e[cm] *= 1 + csf[0]; s[cm] *= 1 + csf[1]
        wm_m = np.isin(H.lab, (hm.WM, hm.STEM))
        e[wm_m] *= 1 + wm[0]; s[wm_m] *= 1 + wm[1]
        t.update(csf_eps=csf[0], csf_sig=csf[1], wm_eps=wm[0], wm_sig=wm[1])
        for li, lb in enumerate(LOBES):
            if lb in gm_lobes:
                gm_m = np.isin(H.lab, (hm.GM, hm.HIPPO)) & (lobe == li) & ~(H.pial & np.isin(H.region, regions))
                e[gm_m] *= 1 + gm[0]; s[gm_m] *= 1 + gm[1]
                t[f"gm_{lb}_eps"], t[f"gm_{lb}_sig"] = gm
        out[name] = (e, s, t, None)
    stage("stage_mild_props", [], (-0.15, 0.15), (-0.10, 0.46), (-0.16, 1.16), ("temporal", "parietal"))
    stage("stage_moderate", [0, 1, 2, 3, 4, 5], (-0.25, 0.25), (-0.12, 0.66), (-0.18, 1.35), ("temporal", "parietal", "frontal"))

    def sphere(name, a, depth, r, kind, value):
        p = point_under(H, a, depth)
        c = dict(kind="blob", centre=p, radius=r)
        sl, m = candidate_mask(H, c, dsk)
        e, s = e0.copy(), s0.copy()
        full = np.zeros(H.n, bool)
        full[sl] = m
        if kind == "blood":
            e[full], s[full] = H.props[hm.BLOOD]
        else:
            full &= np.isin(H.lab, hm.PARENCHYMA)
            e[full] *= 1 + value; s[full] *= 1 + value
        out[name] = (e, s, dict(kind=kind, centre=p.tolist(), radius=r, volume_ml=float(full.sum() * H.dx ** 3 / 1000),
                                region=hm.REGION_NAMES[int(H.region[tuple(((p - H.origin) / H.dx).astype(int))])],
                                amplitude=value), None)
    sphere("bleed_R1_r9_d12", 1, 12.0, 9.0, "blood", 1.0)
    sphere("bleed_crownFL_r6_d10", 7, 10.0, 6.0, "blood", 1.0)
    sphere("bleed_deep_r9_d40", 1, 40.0, 9.0, "blood", 1.0)
    sphere("ischaemia_L1_r15_d15", 3, 15.0, 15.0, "rel", -0.10)
    sphere("oedema_crownFR_r12_d12", 4, 12.0, 12.0, "rel", 0.08)
    # extra-axial (subdural-like) blood under R1
    p = point_under(H, 1, 0.0)
    c = dict(kind="extra_axial", centre=p, radius=16.0)
    sl, m = candidate_mask(H, c, dsk)
    e, s = e0.copy(), s0.copy()
    full = np.zeros(H.n, bool)
    full[sl] = m
    e[full], s[full] = H.props[hm.BLOOD]
    out["subdural_R1_r16"] = (e, s, dict(kind="extra_axial_blood", centre=p.tolist(), radius=16.0,
                                         volume_ml=float(full.sum() * H.dx ** 3 / 1000), region="temporal/parietal R"), None)
    out["antenna_B_moved_1p5mm"] = (e0, s0, dict(kind="antenna", antenna=2, shift_mm=1.5), (2, 1))
    return out


def case_columns(H, cs):
    box = H.brain_box()
    cells = fw.box_cells(H, box)
    e0, s0 = H.materials()
    names = list(cs)
    rows, cols, de, ds = [], [], [], []
    for n, name in enumerate(names):
        a = (cs[name][0] - e0)[cells].reshape(-1)
        b = (cs[name][1] - s0)[cells].reshape(-1)
        nz = np.nonzero((a != 0) | (b != 0))[0]
        rows.append(nz); cols.append(np.full(len(nz), n)); de.append(a[nz]); ds.append(b[nz])
    rows, cols, de, ds = map(np.concatenate, (rows, cols, de, ds))
    N = int(np.prod([c.stop - c.start for c in cells]))

    def build(f):
        return sparse.csc_matrix((de - 1j * ds / (2 * np.pi * f * 8.8541878128e-12), (rows, cols)), shape=(N, len(names)))
    return names, build


def main():
    t0 = time.time()
    log = lambda *a: print(f"[{time.time() - t0:6.0f} s]", *a, flush=True)
    H = hm.Head(dx=1.5, patch_cells=6)
    for A in H.antennas:
        A["feed"] = (A["c"][A["u"]] + FEED_OFFSET, A["c"][A["v"]])
    log("head model", H.n.tolist(), H.thickness)
    cands, dsk = candidates(H)
    log(f"{len(cands)} anomaly candidates")
    cs = cases(H, dsk)
    log(f"{len(cs)} validation cases")
    base = fw.simulate(H, fields=True, log=log)
    log("baseline full-wave done")
    names, case_build = case_columns(H, cs)
    blood, rel = anomaly_columns(H, cands, dsk)
    D, raw = fw.jacobians(H, base, dict(params=param_columns(H), blood=blood, rel=rel, cases=case_build), log=log)
    cand_arr = dict(
        cand_kind=np.array([0 if c["kind"] == "blob" else 1 for c in cands]),
        cand_centre=np.array([c["centre"] for c in cands]), cand_radius=np.array([c["radius"] for c in cands]),
        cand_region=np.array([c["region"] for c in cands]), cand_depth=np.array([c["depth"] for c in cands]),
        cand_feed=np.array([c["feed"] for c in cands]), cand_volume=np.array([c["volume_ml"] for c in cands]),
        cand_thick=np.array([c.get("thick", 0.0) for c in cands]))
    areas = np.array([H.pial_faces[H.pial & (H.region == r)].sum() * AREA_FACTOR * H.dx ** 2 / 100.0 for r in range(8)])
    np.savez_compressed(os.path.join(BUILD, "jacobians.npz"), base_db=fw.features(base["S"]),
                        sweep_db=20 * np.log10(np.maximum(abs(base["S"]), 1e-12)), S_complex=base["S"],
                        J=D["params"], Hb=D["blood"], Hr=D["rel"], case_born=D["cases"], case_names=np.array(names),
                        J_c=raw["params"].astype(np.complex64), Hb_c=raw["blood"].astype(np.complex64),
                        S_feat=np.array([[0.5 * (base["S"][int(np.argmin(abs(fw.FS - f))), i, j] + base["S"][int(np.argmin(abs(fw.FS - f))), j, i])
                                          for f in fw.FM] for (i, j) in fw.PAIRS]).astype(np.complex64),
                        region_area_cm2=areas, feeds_mm=H.feed_mm(), tails=np.array(base["tails"]), **cand_arr)
    with open(os.path.join(BUILD, "cases_truth.json"), "w") as fh:
        json.dump({n: cs[n][2] for n in names}, fh, indent=1)
    meta = dict(thickness=H.thickness, grid=H.n.tolist(), dx_mm=H.dx, origin=H.origin.tolist(), gm_band_mm=H.gm_mm,
                antennas=[dict(name=A["name"], axis=A["axis"], sign=A["sign"], patch_mm=2 * A["h"] * H.dx, ground_mm=2 * A["hg"] * H.dx)
                          for A in H.antennas], props=H.props.tolist(), labels=hm.NAMES, params=PARAMS, feed_offset_cells=FEED_OFFSET)
    with open(os.path.join(BUILD, "model_meta.json"), "w") as fh:
        json.dump(meta, fh, indent=1, default=float)
    log("saved jacobians.npz")
    return H, cs


FEED_OFFSET = 4   # probe feed 6 mm from the patch centre: S11 about -10 to -13 dB near 3.5 GHz

if __name__ == "__main__":
    main()
