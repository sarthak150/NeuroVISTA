"""Full-wave forward runs and Born Jacobians for the Neuro-VISTA AI model.

simulate()  -> S-parameters of the 8-antenna headset on a head (one FDTD run
               per antenna), optionally with the E-fields inside the head.
jacobians() -> derivatives of the model features (dB change of |Sij| at
               3.3, 3.5 and 3.7 GHz for the 36 distinct antenna pairs) with
               respect to tissue parameters and candidate anomalies, from the
               discrete Born formula dS_ji = -(j w e0 / 2) sum_c de_c Ei.Ej dV
               (fields normalised to unit incident wave; checked against direct
               re-simulation in tests/test_fdtd.py).
"""
import copy
import numpy as np
from scipy import ndimage, sparse
import fdtd
import headmodel as hm

FS = np.linspace(3.3e9, 3.7e9, 41)          # sweep kept for the report and QA
FM = np.array([3.3e9, 3.5e9, 3.7e9])        # model feature frequencies
PAIRS = [(i, j) for i in range(8) for j in range(i, 8)]
T_END = 7.0e-9
DB = 20.0 / np.log(10.0)


def simulate(H, eps=None, sig=None, fields=False, antenna_shift=None, log=print):
    """Run the 8 sources. antenna_shift = (a, cells) moves antenna a outward."""
    Hs = H
    if antenna_shift is not None:
        Hs = copy.copy(H)
        Hs.antennas = [dict(A) for A in H.antennas]
        a, n = antenna_shift
        A = Hs.antennas[a]
        A["kp"] += A["sign"] * n
        A["kg"] += A["sign"] * n
        A["ks"] += A["sign"] * n
    if eps is None:
        eps, sig = H.materials()
    if antenna_shift is not None:      # move the substrate slab with the antenna
        eps, sig = eps.copy(), sig.copy()
        A0, A1 = H.antennas[antenna_shift[0]], Hs.antennas[antenna_shift[0]]
        for A, (e, s) in ((A0, (1.0, 0.0)), (A1, tuple(H.props[hm.SUBST]))):
            sl = [slice(None)] * 3
            sl[A["axis"]] = slice(A["ks"], A["ks"] + 1)
            sl[A["u"]] = slice(A["c"][A["u"]] - A["hg"], A["c"][A["u"]] + A["hg"])
            sl[A["v"]] = slice(A["c"][A["v"]] - A["hg"], A["c"][A["v"]] + A["hg"])
            eps[tuple(sl)] = e
            sig[tuple(sl)] = s
    pec, ports = Hs.pec_and_ports()
    sim = fdtd.Sim(eps, sig, H.dx * 1e-3, pec=pec, n_abs=H.n_abs)
    for p in ports:
        sim.add_port(*p)
    box = H.brain_box() if fields else None
    S = np.zeros((len(FS), 8, 8), complex)
    F = []
    tails = []
    for src in range(8):
        rec = sim.run(src, T_END, field_freqs=FM if fields else (), box=box)
        a, b = fdtd.port_waves(rec, sim.ports, FS)
        S[:, :, src] = b / a[:, None]
        tails.append(rec["tail"])
        if fields:
            F.append(fdtd.normalised_fields(rec, FM))
        rec = None
    log(f"  8 sources done, worst tail {max(tails):.1e}")
    return dict(S=S, F=F, box=box, tails=tails)


def features(S):
    """dB of |Sij| at the three model frequencies for the 36 pairs, averaging
    Sij and Sji. Returns (36, 3)."""
    idx = [int(np.argmin(abs(FS - f))) for f in FM]
    out = np.zeros((len(PAIRS), len(FM)))
    for e, (i, j) in enumerate(PAIRS):
        m = 0.5 * (abs(S[idx, i, j]) + abs(S[idx, j, i]))
        out[e] = 20 * np.log10(np.maximum(m, 1e-12))
    return out


def complex_eps(eps, sig, f):
    return eps - 1j * sig / (2 * np.pi * f * fdtd.EPS0)


def box_cells(H, box):
    i0, i1, j0, j1, k0, k1 = box
    return (slice(i0, i1), slice(j0, j1), slice(k0, k1))


def jacobians(H, base, columns, log=print):
    """columns: dict name -> function(f) returning a sparse (ncells_box x n)
    complex matrix of permittivity changes per unit parameter, on the box
    cells (C order). Returns dict name -> array (36, 3, n) of dB derivatives
    and the Born-predicted complex dS (36, 3, n)."""
    box = base["box"]
    cells = box_cells(H, box)
    dV = (H.dx * 1e-3) ** 3
    Sm = base["S"][[int(np.argmin(abs(FS - f))) for f in FM]]
    mats = {k: [fn(f) for f in FM] for k, fn in columns.items()}
    out = {k: np.zeros((len(PAIRS), len(FM), m[0].shape[1])) for k, m in mats.items()}
    raw = {k: np.zeros((len(PAIRS), len(FM), m[0].shape[1]), complex) for k, m in mats.items()}
    F = base["F"]
    for e, (i, j) in enumerate(PAIRS):
        prod = fdtd.cell_products(F[i], F[j])           # (3, ni, nj, nk)
        for fi, f in enumerate(FM):
            w = (-1j * 2 * np.pi * f * fdtd.EPS0 / 2 * dV) * prod[fi].reshape(-1)
            s_e = 0.5 * (Sm[fi, i, j] + Sm[fi, j, i])
            for k, m in mats.items():
                dS = m[fi].T @ w
                raw[k][e, fi] = dS
                out[k][e, fi] = DB * np.real(dS / s_e)
        if e % 9 == 8:
            log(f"  Jacobian pairs {e + 1}/36")
    return out, raw
