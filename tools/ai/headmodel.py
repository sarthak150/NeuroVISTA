"""Voxel head model for the AI engine, built from the site's own atlas
(docs/assets/js/brain-atlas-geometry.js), antenna positions and tissue table
(docs/assets/data/neuro-vista-data.json), in MNI-like millimetres
(x = patient's right, y = anterior, z = superior).

Labels: 0 air, 1 skin, 2 skull, 3 CSF (subarachnoid, sulcal, fissure),
4 grey matter, 5 white matter, 6 ventricular CSF, 7 hippocampus,
8 cerebellum, 9 brainstem, 10 blood, 11 antenna substrate (FR4).
"""
import base64, json, os, sys
import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
SITE = os.path.join(REPO, "docs")
sys.path.insert(0, os.path.join(REPO, "tools", "atlas"))
from atlas_geom import icosphere          # noqa: E402  (same sphere as the viewer)
from atlas_regions import REGIONS         # noqa: E402

AIR, SKIN, SKULL, CSF, GM, WM, VENT, HIPPO, CEREB, STEM, BLOOD, SUBST = range(12)
NAMES = ["air", "skin", "skull", "csf", "grey_matter", "white_matter", "ventricle_csf", "hippocampus",
         "cerebellum", "brainstem", "blood", "substrate"]
LOBES = ["frontal", "parietal", "temporal", "occipital"]
SIDES = ["L", "R"]
REGION_NAMES = [f"{lobe}_{side}" for lobe in LOBES for side in SIDES]   # index = 2*lobe + side
INTRACRANIAL = (CSF, GM, WM, VENT, HIPPO, CEREB, STEM)
PARENCHYMA = (GM, WM, HIPPO, CEREB, STEM)


def gabriel_blood(f):
    """Blood, 4-Cole-Cole model of Gabriel, Lau & Gabriel, Phys. Med. Biol. 41 (1996) 2271
    (the parameters behind the IT'IS database). Returns (eps_r, sigma_eff S/m)."""
    w = 2 * np.pi * f
    ef, sig = 4.0, 0.7
    terms = [(56.0, 8.377e-12, 0.10), (5200.0, 132.629e-9, 0.10), (0.0, 1e-6, 0.2), (0.0, 1e-3, 0.0)]
    e = ef + sum(d / (1 + (1j * w * t) ** (1 - a)) for d, t, a in terms) + sig / (1j * w * 8.8541878128e-12)
    return float(e.real), float(-e.imag * w * 8.8541878128e-12)


def load_site():
    with open(os.path.join(SITE, "assets", "data", "neuro-vista-data.json")) as fh:
        data = json.load(fh)
    s = open(os.path.join(SITE, "assets", "js", "brain-atlas-geometry.js")).read()
    geo = json.loads(s[s.index("{"):s.rindex("}") + 1])
    return data, geo


def tissue_table(data, f=3.5e9):
    h = data["em"]["healthy_3p5ghz"]
    t = np.zeros((12, 2))
    t[AIR] = (1.0, 0.0)
    t[SKIN] = (h["skin"]["eps_r"], h["skin"]["sigma"])
    t[SKULL] = (h["skull"]["eps_r"], h["skull"]["sigma"])
    t[CSF] = t[VENT] = (h["csf"]["eps_r"], h["csf"]["sigma"])
    t[GM] = t[HIPPO] = t[CEREB] = (h["grey_matter"]["eps_r"], h["grey_matter"]["sigma"])
    t[WM] = t[STEM] = (h["white_matter"]["eps_r"], h["white_matter"]["sigma"])
    t[BLOOD] = gabriel_blood(f)
    t[SUBST] = (4.4, 2 * np.pi * f * 8.8541878128e-12 * 4.4 * 0.02)   # FR4, tan d 0.02
    return t


def _b64(s, dtype):
    return np.frombuffer(base64.b64decode(s), dtype=dtype)


class Head:
    """Voxel head. `dx` in mm. Builds labels, the lobe-side region of every
    brain voxel and the antenna geometry (probe-fed patches facing the head)."""

    def __init__(self, dx=1.5, margin_air=10.0, n_abs=10, csf_mm=2.2, skin_mm=3.0, gm_mm=6.0, patch_cells=6):
        self.dx = dx
        self.gm_mm = gm_mm   # effective cortical band: folded grey matter in the outer mantle
        self.data, self.geo = load_site()
        self.props = tissue_table(self.data)
        ant = self.data["atlas"]["antennas"]
        self.ant_names = [ant[str(i)]["name"] for i in range(1, 9)]
        self.ant_scalp = np.array([ant[str(i)]["scalp"] for i in range(1, 9)], float)
        self.ant_surface = np.array([ant[str(i)]["surface"] for i in range(1, 9)], float)
        pad = margin_air + n_abs * dx + 8.0
        lo = np.array([min(self.ant_scalp[:, 0].min(), -80) - pad, self.ant_scalp[:, 1].min() - pad, -75.0])
        hi = np.array([max(self.ant_scalp[:, 0].max(), 80) + pad, self.ant_scalp[:, 1].max() + pad, self.ant_scalp[:, 2].max() + pad])
        self.n = np.ceil((hi - lo) / dx).astype(int)
        self.origin = lo
        self.n_abs = n_abs
        self._build_brain()
        self._build_layers(csf_mm, skin_mm)
        self._regions()
        self._antennas(patch_cells)

    # ---------------------------------------------------------------- geometry
    def centres(self, sl=None):
        nx, ny, nz = self.n
        ax = [self.origin[d] + (np.arange(self.n[d]) + 0.5) * self.dx for d in range(3)]
        return ax

    def _hemi(self, part, center, level, fold_mm):
        dirs, _ = icosphere(level)
        r0 = _b64(part["r0"], np.uint16).astype(float) / 400.0
        dep = _b64(part["depth"], np.uint8).astype(float) / 255.0 * fold_mm
        lab = _b64(part["label"], np.uint8) if "label" in part else None
        tree = cKDTree(dirs)
        ax = self.centres()
        c = np.asarray(center, float)
        rmax = r0.max() + 2
        sl = [slice(max(0, int((c[d] - rmax - self.origin[d]) / self.dx)), min(self.n[d], int((c[d] + rmax - self.origin[d]) / self.dx) + 1)) for d in range(3)]
        X, Y, Z = np.meshgrid(ax[0][sl[0]] - c[0], ax[1][sl[1]] - c[1], ax[2][sl[2]] - c[2], indexing="ij")
        P = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1)
        r = np.linalg.norm(P, axis=1)
        keep = r < rmax
        u = P[keep] / np.maximum(r[keep, None], 1e-9)
        d, idx = tree.query(u, k=3)
        wgt = 1.0 / (d + 1e-6)
        wgt /= wgt.sum(1, keepdims=True)
        rh = (r0[idx] * wgt).sum(1)
        dp = (dep[idx] * wgt).sum(1)
        out = np.full(r.shape, -1, np.int8)        # -1 outside, 0 sulcal CSF, 1 GM, 2 WM
        rk = r[keep]
        cls = np.full(rk.shape, -1, np.int8)
        inside = rk <= rh
        pial = rh - dp
        cls[inside & (rk > pial)] = 0
        cls[inside & (rk <= pial) & (rk > pial - self.gm_mm)] = 1
        cls[inside & (rk <= pial - self.gm_mm)] = 2
        out[keep] = cls
        labout = np.full(r.shape, 255, np.uint8)
        if lab is not None:
            labout[keep] = lab[idx[:, 0]]
        shp = tuple(s.stop - s.start for s in sl)
        return tuple(sl), out.reshape(shp), labout.reshape(shp)

    def _tube(self, part):
        pos = np.asarray(part["pos"], float).reshape(-1, 3)
        segs = 20
        m = (len(pos) // segs) * segs
        rings = pos[:m].reshape(-1, segs, 3)
        cen = rings.mean(1)
        rad = np.linalg.norm(rings - cen[:, None], axis=2).mean(1)
        return cen, rad

    def _capsules(self, cen, rad):
        ax = self.centres()
        mask = np.zeros(self.n, bool)
        for a, b, ra, rb in zip(cen[:-1], cen[1:], rad[:-1], rad[1:]):
            rr = max(ra, rb) + 1
            lo = np.minimum(a, b) - rr
            hi = np.maximum(a, b) + rr
            sl = [slice(max(0, int((lo[d] - self.origin[d]) / self.dx)), min(self.n[d], int((hi[d] - self.origin[d]) / self.dx) + 2)) for d in range(3)]
            X, Y, Z = np.meshgrid(ax[0][sl[0]], ax[1][sl[1]], ax[2][sl[2]], indexing="ij")
            P = np.stack([X, Y, Z], -1)
            ab = b - a
            t = np.clip(((P - a) @ ab) / max(ab @ ab, 1e-9), 0, 1)
            d = np.linalg.norm(P - (a + t[..., None] * ab), axis=-1)
            mask[tuple(sl)] |= d <= ra + t * (rb - ra)
        return mask

    def _ellipsoid(self, c, r):
        ax = self.centres()
        X, Y, Z = np.meshgrid(*ax, indexing="ij", sparse=True)
        return ((X - c[0]) / r[0]) ** 2 + ((Y - c[1]) / r[1]) ** 2 + ((Z - c[2]) / r[2]) ** 2 <= 1

    def _build_brain(self):
        g = self.geo
        meta = g["meta"]
        keys = meta["keys"]
        lab = np.zeros(self.n, np.uint8)
        region_key = np.full(self.n, 255, np.uint8)       # index into meta.keys
        side = np.full(self.n, -1, np.int8)
        ax = self.centres()
        for s_i, part, c in ((0, g["left"], meta["left"]["center"]), (1, g["right"], meta["right"]["center"])):
            sl, cls, rk = self._hemi(part, c, meta["level"], meta["foldMM"])
            xs = ax[0][sl[0]]
            own = (xs < 0) if s_i == 0 else (xs >= 0)
            cls = np.where(own[:, None, None], cls, -1)
            sub = lab[sl]
            put = cls >= 0
            sub[put & (cls == 0)] = CSF
            sub[put & (cls == 1)] = GM
            sub[put & (cls == 2)] = WM
            region_key[sl][put] = rk[put]
            side[sl][put] = s_i
        sl, cls, _ = self._hemi(g["cerebellum"], meta["cerebellum"]["center"], meta["cbLevel"], 4.0)
        sub = lab[sl]
        free = sub == AIR
        sub[free & (cls == 0)] = CSF
        sub[free & (cls >= 1)] = CEREB
        cen, rad = self._tube(g["brainstem"])
        bs = self._capsules(cen, rad)
        lab[bs & (lab == AIR)] = STEM
        for nm in ("hippocampusL", "hippocampusR"):
            cen, rad = self._tube(g[nm])
            lab[self._capsules(cen, rad) & np.isin(lab, (WM, GM))] = HIPPO
        # lateral and third ventricles (approximate MNI ellipsoids; about 22 mL)
        for c, r in (((-13, -12, 16), (6.5, 24, 8)), ((13, -12, 16), (6.5, 24, 8)), ((0, -15, 2), (2.2, 12, 8))):
            lab[self._ellipsoid(c, r) & np.isin(lab, (WM, GM))] = VENT
        self.region_key, self.side, self.keys = region_key, side, keys
        self.lab = lab

    def _build_layers(self, csf_mm, skin_mm):
        brain = self.lab != AIR
        ball = ndimage.generate_binary_structure(3, 1)
        # a 9 mm closing smooths the envelope across the midline notches, as the skull does
        ball = ndimage.iterate_structure(ball, 6)
        env = ndimage.binary_closing(np.pad(brain, 8), structure=ball, iterations=1)[8:-8, 8:-8, 8:-8]
        env = ndimage.binary_fill_holes(env)
        self.lab[env & (self.lab == AIR)] = CSF          # interhemispheric fissure, gaps
        d = ndimage.distance_transform_edt(~env, sampling=self.dx)
        # outer thickness chosen so that the scalp passes through the atlas antenna
        # and electrode scalp positions (median distance from the brain envelope)
        pts = np.vstack([self.ant_scalp, [e["scalp"] for e in self.data["atlas"]["electrodes"].values()]])
        dist = ndimage.map_coordinates(d, ((pts - self.origin) / self.dx - 0.5).T, order=1)
        total = float(np.median(dist))
        skull_mm = total - csf_mm - skin_mm
        self.thickness = dict(csf=csf_mm, skull=skull_mm, skin=skin_mm, scalp_fit_mm=total,
                              scalp_fit_spread_mm=float(np.percentile(dist, 90) - np.percentile(dist, 10)))
        out = ~env
        self.lab[out & (d > 0) & (d <= csf_mm)] = CSF
        self.lab[out & (d > csf_mm) & (d <= csf_mm + skull_mm)] = SKULL
        self.lab[out & (d > csf_mm + skull_mm) & (d <= total)] = SKIN
        self.env = env

    def _regions(self):
        """Lobe-side index (0..7, see REGION_NAMES) of every brain voxel, from the
        nearest cortical vertex label; -1 elsewhere."""
        lobe_of_key = []
        for k in self.keys:
            lobe = REGIONS[k][1] if k in REGIONS else "other"
            lobe_of_key.append(LOBES.index(lobe) if lobe in LOBES else -1)
        lok = np.array(lobe_of_key + [-1] * (256 - len(lobe_of_key)), np.int16)
        lobe = lok[self.region_key]
        reg = np.where((lobe >= 0) & (self.side >= 0), 2 * lobe + self.side, -1).astype(np.int8)
        # cerebellar and stem voxels have no lobe; temporal/occipital labels reach
        # them only through the hemisphere test, which is fine
        self.region = reg
        # GM voxels on the CSF boundary (outer cortex) and their exposed face count
        csf = self.lab == CSF
        gm = self.lab == GM
        faces = np.zeros(self.n, np.int8)
        for a in range(3):
            for sh in (1, -1):
                faces += np.roll(csf, sh, axis=a)
        self.pial = gm & (faces > 0) & (reg >= 0)
        self.pial_faces = np.where(self.pial, faces, 0)

    def _antennas(self, h):
        """Probe-fed square patches (2h cells a side, on 1-cell FR4 over a ground
        plate 2h+8 cells a side), parallel to the axis plane closest to the
        local scalp tangent, one air cell above the skin."""
        lab = self.lab
        self.antennas = []
        head = lab != AIR
        for a in range(8):
            nrm = self.ant_scalp[a] - self.ant_surface[a]
            nrm /= np.linalg.norm(nrm)
            axn = int(np.argmax(np.abs(nrm)))
            sgn = 1 if nrm[axn] > 0 else -1
            # skin point along the normal
            p = self.ant_scalp[a].copy()
            for _ in range(80):
                q = ((p - self.origin) / self.dx).astype(int)
                if head[tuple(q)]:
                    p += nrm * 0.5
                else:
                    break
            for _ in range(80):
                q = ((p - self.origin) / self.dx).astype(int)
                if not head[tuple(q)]:
                    p -= nrm * 0.5
                else:
                    break
            c = ((p - self.origin) / self.dx).astype(int)
            uv = [d for d in range(3) if d != axn]
            # resonant direction: vertical (z) for the ring, front-back (y) for the crown
            u = 2 if axn != 2 else 1
            v = [d for d in uv if d != u][0]
            hg = h + 4
            fp = [slice(None)] * 3
            fp[u] = slice(c[u] - hg, c[u] + hg)
            fp[v] = slice(c[v] - hg, c[v] + hg)
            col = head[tuple(fp)]
            occ = np.nonzero(col)[axn]
            if sgn > 0:
                kp = int(occ.max()) + 2           # patch node plane
                kg = kp + 1
                ks = kp                           # substrate cell index along axn
            else:
                kp = int(occ.min()) - 1
                kg = kp - 1
                ks = kg
            self.antennas.append(dict(name=self.ant_names[a], axis=axn, sign=sgn, u=u, v=v, c=c, h=h, hg=hg,
                                      kp=kp, kg=kg, ks=ks, feed=(c[u] + max(1, h // 3), c[v]),
                                      skin_mm=(p).tolist()))
            # substrate cells
            sl = [slice(None)] * 3
            sl[axn] = slice(ks, ks + 1)
            sl[u] = slice(c[u] - hg, c[u] + hg)
            sl[v] = slice(c[v] - hg, c[v] + hg)
            self.lab[tuple(sl)] = SUBST

    # ---------------------------------------------------------------- outputs
    def materials(self, lab=None):
        lab = self.lab if lab is None else lab
        return self.props[lab, 0].astype(np.float32), self.props[lab, 1].astype(np.float32)

    def pec_and_ports(self):
        """PEC edge masks for patches and grounds, and the port edge of each antenna."""
        shp = tuple(self.n + 1)
        pec = [np.zeros(shp, bool) for _ in range(3)]
        ports = []
        for A in self.antennas:
            axn, u, v, c, h, hg = A["axis"], A["u"], A["v"], A["c"], A["h"], A["hg"]
            for plane, half in ((A["kp"], h), (A["kg"], hg)):
                for comp in (u, v):                 # tangential components in the plane
                    sl = [slice(None)] * 3
                    sl[axn] = plane
                    if comp == u:
                        sl[u] = slice(c[u] - half, c[u] + half)          # edges between nodes
                        sl[v] = slice(c[v] - half, c[v] + half + 1)
                    else:
                        sl[u] = slice(c[u] - half, c[u] + half + 1)
                        sl[v] = slice(c[v] - half, c[v] + half)
                    pec[comp][tuple(sl)] = True
            idx = [0, 0, 0]
            idx[axn] = A["ks"]
            idx[u], idx[v] = A["feed"]
            ports.append((axn, *idx))
        return pec, ports

    def feed_mm(self):
        out = []
        for A in self.antennas:
            idx = np.zeros(3)
            idx[A["axis"]] = A["ks"] + 0.5
            idx[A["u"]], idx[A["v"]] = A["feed"]
            out.append(self.origin + idx * self.dx)
        return np.array(out)

    def brain_box(self, pad=1):
        """Inclusive node box around everything that is not air or antenna."""
        m = np.isin(self.lab, INTRACRANIAL + (SKIN, SKULL))
        lo = [int(np.nonzero(m.any(axis=tuple(d for d in range(3) if d != a)))[0].min()) - pad for a in range(3)]
        hi = [int(np.nonzero(m.any(axis=tuple(d for d in range(3) if d != a)))[0].max()) + 1 + pad for a in range(3)]
        lo = [max(lo[a], self.n_abs) for a in range(3)]
        hi = [min(hi[a], self.n[a] - self.n_abs) for a in range(3)]
        return (lo[0], hi[0], lo[1], hi[1], lo[2], hi[2])
