"""Read per-channel values from EEGLAB-style topographic maps (Fig. 2 of
Ghassemkhani et al. 2025, npj Aging 11:50, CC BY 4.0) using the colour bar."""
import os, sys, json, numpy as np, cv2
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from paths import BUILD

def load(p):
    return cv2.imread(p)[:, :, ::-1].astype(float)

def sat(img):
    mx = img.max(axis=2); mn = img.min(axis=2)
    return (mx - mn)

def find_heads(img):
    g = cv2.cvtColor(img.astype(np.uint8), cv2.COLOR_RGB2GRAY)
    g = cv2.medianBlur(g, 5)
    c = cv2.HoughCircles(g, cv2.HOUGH_GRADIENT, dp=1, minDist=300, param1=80, param2=40, minRadius=135, maxRadius=165)
    return sorted([tuple(map(float, x)) for x in c[0]], key=lambda t: t[0])

def find_bar(img, x0, x1):
    s = sat(img[:, x0:x1])
    colmask = (s > 60).mean(axis=0)
    cols = np.where(colmask > 0.6)[0]
    bx0, bx1 = x0 + cols.min(), x0 + cols.max()
    inner = img[:, bx0 + 3:bx1 - 2]
    rows = np.where((sat(inner) > 40).mean(axis=1) > 0.9)[0]
    return bx0, bx1, rows.min(), rows.max()

def tick_rows(img, bx1, n):
    band = img[:, bx1 + 6:bx1 + 75]
    dark = (band.sum(axis=2) < 360).any(axis=1)
    ys = np.where(dark)[0]
    groups = []
    for y in ys:
        if groups and y - groups[-1][-1] <= 2: groups[-1].append(y)
        else: groups.append([y])
    groups = [g for g in groups if len(g) >= 6]
    centers = [ (g[0] + g[-1]) / 2 for g in groups ]
    return centers

def lut_from_bar(img, bx0, bx1, by0, by1):
    cols = img[by0:by1 + 1, bx0 + 4:bx1 - 3]
    return np.median(cols, axis=1), np.arange(by0, by1 + 1)

def to_lab(rgb):
    a = np.clip(rgb, 0, 255).astype(np.uint8).reshape(-1, 1, 3)
    return cv2.cvtColor(a, cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(float)

# EEGLAB 10-20 layout: (angle from nose, degrees clockwise; radius as fraction of the rim)
LAYOUT = {
 "Fp1": (-18, 1.0), "Fp2": (18, 1.0), "F7": (-54, 1.0), "F8": (54, 1.0),
 "T3": (-90, 1.0), "T4": (90, 1.0), "T5": (-126, 1.0), "T6": (126, 1.0),
 "O1": (-162, 1.0), "O2": (162, 1.0),
 "F3": (-39.5, 0.652), "Fz": (0, 0.5), "F4": (39.5, 0.652),
 "C3": (-90, 0.5), "Cz": (0, 0.0), "C4": (90, 0.5),
 "P3": (-140.5, 0.652), "Pz": (180, 0.5), "P4": (140.5, 0.652),
}

def dots(img, cx, cy, R):
    dark = (img.sum(axis=2) < 150).astype(np.uint8)
    n, lab, st, ce = cv2.connectedComponentsWithStats(dark)
    out = []
    for i in range(1, n):
        x, y, w, h, a = st[i]
        if 25 <= a <= 160 and 5 <= w <= 16 and 5 <= h <= 16:
            px, py = ce[i]
            if np.hypot(px - cx, py - cy) < R + 8: out.append((px, py))
    return out

def sample(img, x, y, cx, cy, R, lab_lut, vals, rim, ang=None):
    H, W, _ = img.shape
    yy, xx = np.mgrid[0:H, 0:W]
    rr = np.hypot(xx - cx, yy - cy)
    if rim:
        a = np.degrees(np.arctan2(xx - cx, cy - yy))
        da = np.abs((a - ang + 180) % 360 - 180)
        region = (rr >= R - 20) & (rr <= R - 5) & (da <= 7)
    else:
        d = np.hypot(xx - x, yy - y)
        region = (d >= 7) & (d <= 13) & (rr <= R - 5)
    px = img[region]
    px = px[px.sum(axis=1) > 90]
    if len(px) < 8: return None, 0
    lab = to_lab(px)
    dd = ((lab[:, None, :] - lab_lut[None, :, :]) ** 2).sum(axis=2)
    idx = dd.argmin(axis=1)
    err = np.sqrt(dd[np.arange(len(idx)), idx])
    good = err < 9
    if good.sum() < 8: return None, int(good.sum())
    v = vals[idx[good]]
    return float(np.median(v)), int(good.sum())

def run(path, ticks, bar_search):
    img = load(path)
    heads = find_heads(img)
    bx0, bx1, by0, by1 = find_bar(img, *bar_search)
    centers = tick_rows(img, bx1, len(ticks))
    print(path, "heads", [(round(a), round(b), round(r)) for a, b, r in heads], "bar", (bx0, bx1, by0, by1), "tick rows", [round(c, 1) for c in centers])
    assert len(centers) == len(ticks), "tick label count mismatch"
    fit = np.polyfit(centers, ticks, 1)
    resid = np.polyval(fit, centers) - np.array(ticks)
    rgb, rows = lut_from_bar(img, bx0, bx1, by0, by1)
    vals = np.polyval(fit, rows)
    lab_lut = to_lab(rgb)
    print("   scale fit residual max", float(np.abs(resid).max()), "bar range", round(vals.min(), 4), round(vals.max(), 4))
    res = {}
    for gi, (cx, cy, R) in enumerate(heads[:2]):
        group = ["Control", "AD"][gi]
        found = dots(img, cx, cy, R)
        res[group] = {}
        for ch, (ang, rf) in LAYOUT.items():
            a = np.radians(ang)
            ex, ey = cx + R * rf * np.sin(a), cy - R * rf * np.cos(a)
            # snap to a detected dot if one is close
            if found:
                dd = [np.hypot(fx - ex, fy - ey) for fx, fy in found]
                j = int(np.argmin(dd))
                if dd[j] < 12: ex, ey = found[j]
            v, n = sample(img, ex, ey, cx, cy, R, lab_lut, vals, rf >= 0.99, ang)
            res[group][ch] = (round(v, 4) if v is not None else None, n, round(ex, 1), round(ey, 1))
    return res

if __name__ == "__main__":
    out = {}
    for band, ticks in [("delta", [0.35, 0.3, 0.25, 0.2, 0.15, 0.1]), ("theta", [0.3, 0.25, 0.2, 0.15, 0.1]), ("alpha", [0.6, 0.5, 0.4, 0.3, 0.2])]:
        r = run(os.path.join(BUILD, f"fig2-{band}.png"), ticks, (330, 400))
        out[band] = r
        for g in r:
            print("  ", band, g, {k: v[0] for k, v in r[g].items()})
            print("      samples", {k: v[1] for k, v in r[g].items()})
    json.dump(out, open(os.path.join(BUILD, "digitized-fig2.json"), "w"), indent=1)
