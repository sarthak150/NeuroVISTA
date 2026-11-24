"""Neuro-VISTA brain atlas model, built in MNI-like millimetres
(x right, y anterior, z superior). Shared helpers for the generator."""
import numpy as np

def icosphere(level):
    t = (1 + 5 ** 0.5) / 2
    verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
             [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
    verts = [list(np.array(v) / np.linalg.norm(v)) for v in verts]
    faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
             [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]
    for _ in range(level):
        cache = {}
        nxt = []
        def mid(a, b):
            key = a * 65536 + b if a < b else b * 65536 + a
            m = cache.get(key)
            if m is None:
                v = np.array(verts[a]) + np.array(verts[b])
                verts.append(list(v / np.linalg.norm(v)))
                m = len(verts) - 1
                cache[key] = m
            return m
        for a, b, c in faces:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            nxt += [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]
        faces = nxt
    return np.array(verts, dtype=np.float64), np.array(faces, dtype=np.int64)

def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)

def smax(a, b, k):
    return -smin(-a, -b, k)

def ell(p, c, r, rot=None):
    q = p - np.asarray(c, float)
    if rot is not None:
        q = q @ np.asarray(rot).T
    s = np.linalg.norm(q / np.asarray(r, float), axis=-1)
    return (s - 1) * min(r)

def rot_x(deg):
    a = np.radians(deg); c, s = np.cos(a), np.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])

def hemi_sdf(p):
    """Left hemisphere (x < 0). Negative inside."""
    y, z = p[..., 1], p[..., 2]
    front = ell(p, (-22, 20, 12), (40, 52, 52))
    middle = ell(p, (-20, -26, 26), (50, 52, 50))
    back = ell(p, (-18, -72, 14), (38, 34, 38))
    temporal = ell(p, (-47, -30, -18), (21, 52, 22), rot_x(-9))
    d = smin(front, middle, 22)
    d = smin(d, back, 14)
    # the temporal lobe merges smoothly at the back; in front a narrow blend
    # leaves the notch of the Sylvian fissure under the frontal lobe
    k = 2.5 + 10.0 / (1 + np.exp((y + 8) / 6))
    d = smin(d, temporal, k)
    d = smax(d, p[..., 0] + 1.2, 4)
    z_orb = np.where(y > 5, -21 + 0.22 * (y - 5), -21 + 2.5 * (y - 5))
    d = smax(d, z_orb - z, 5)
    z_tent = np.where(y < -30, -40 + 0.45 * (-30 - y), -40 - 2.5 * (y + 30))
    d = smax(d, z_tent - z, 6)
    return d

HEMI_CENTER = np.array([-33.0, -18.0, 12.0])

def raycast(sdf, center, dirs, rmax=140.0, steps=60):
    """Radius along each direction where sdf crosses zero (outermost crossing)."""
    n = len(dirs)
    # coarse march from outside inwards to find the outermost crossing
    rs = np.linspace(rmax, 0.5, 280)
    lo = np.zeros(n); hi = np.full(n, rmax)
    found = np.zeros(n, bool)
    prev = sdf(center + dirs * rs[0])
    for i in range(1, len(rs)):
        cur = sdf(center + dirs * rs[i])
        hit = (~found) & (prev > 0) & (cur <= 0)
        lo[hit] = rs[i]; hi[hit] = rs[i - 1]
        found |= hit
        prev = cur
    for _ in range(steps):
        mid = 0.5 * (lo + hi)
        inside = sdf(center + dirs * mid[:, None]) <= 0
        lo = np.where(inside, mid, lo)
        hi = np.where(inside, hi, mid)
    return 0.5 * (lo + hi), found

def vertex_normals(pos, faces):
    n = np.zeros_like(pos)
    fn = np.cross(pos[faces[:, 1]] - pos[faces[:, 0]], pos[faces[:, 2]] - pos[faces[:, 0]])
    for k in range(3):
        np.add.at(n, faces[:, k], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)

def edges_of(faces):
    e = np.vstack([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    e = np.sort(e, axis=1)
    return np.unique(e, axis=0)
