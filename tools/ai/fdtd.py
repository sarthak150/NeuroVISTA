"""Small 3D FDTD (Yee) solver with lumped ports, for the Neuro-VISTA AI model.

SI units, uniform cubic cells of side dx, non-dispersive relative permittivity
and conductivity per cell (the values at the band centre, 3.5 GHz). Ports are
lumped resistive sources (Taflove & Hagness, Computational Electrodynamics,
3rd ed., on lumped circuit elements). The outer boundary is a graded matched absorbing layer
(isotropic electric and magnetic loss, cubic grading) in front of a PEC wall.

Array layout: every field array has shape (nx+1, ny+1, nz+1) for nx*ny*nz cells.
  Ex[i,j,k] at (i+1/2, j, k), Ey at (i, j+1/2, k), Ez at (i, j, k+1/2)
  Hx[i,j,k] at (i, j+1/2, k+1/2), Hy at (i+1/2, j, k+1/2), Hz at (i+1/2, j+1/2, k)
Cell (i,j,k) spans nodes i..i+1 etc.; materials are given per cell.
"""
import numpy as np
import numba as nb
from numba import prange

EPS0 = 8.8541878128e-12
MU0 = 1.25663706212e-6
C0 = 1.0 / np.sqrt(EPS0 * MU0)
Z0 = 50.0


@nb.njit(parallel=True, cache=True)
def _update_h(Ex, Ey, Ez, Hx, Hy, Hz, Dx, Dy, Dz, c):
    nx = Ex.shape[0] - 1
    ny = Ex.shape[1] - 1
    nz = Ex.shape[2] - 1
    for i in prange(nx + 1):
        for j in range(ny):
            for k in range(nz):
                d = Dx[i, j, k]
                Hx[i, j, k] = d * Hx[i, j, k] - c * (0.5 + 0.5 * d) * ((Ez[i, j + 1, k] - Ez[i, j, k]) - (Ey[i, j, k + 1] - Ey[i, j, k]))
    for i in prange(nx):
        for j in range(ny + 1):
            for k in range(nz):
                d = Dy[i, j, k]
                Hy[i, j, k] = d * Hy[i, j, k] - c * (0.5 + 0.5 * d) * ((Ex[i, j, k + 1] - Ex[i, j, k]) - (Ez[i + 1, j, k] - Ez[i, j, k]))
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz + 1):
                d = Dz[i, j, k]
                Hz[i, j, k] = d * Hz[i, j, k] - c * (0.5 + 0.5 * d) * ((Ey[i + 1, j, k] - Ey[i, j, k]) - (Ex[i, j + 1, k] - Ex[i, j, k]))


@nb.njit(parallel=True, cache=True)
def _update_e(Ex, Ey, Ez, Hx, Hy, Hz, Cax, Cbx, Cay, Cby, Caz, Cbz):
    nx = Ex.shape[0] - 1
    ny = Ex.shape[1] - 1
    nz = Ex.shape[2] - 1
    for i in prange(nx):
        for j in range(1, ny):
            for k in range(1, nz):
                Ex[i, j, k] = Cax[i, j, k] * Ex[i, j, k] + Cbx[i, j, k] * ((Hz[i, j, k] - Hz[i, j - 1, k]) - (Hy[i, j, k] - Hy[i, j, k - 1]))
    for i in prange(1, nx):
        for j in range(ny):
            for k in range(1, nz):
                Ey[i, j, k] = Cay[i, j, k] * Ey[i, j, k] + Cby[i, j, k] * ((Hx[i, j, k] - Hx[i, j, k - 1]) - (Hz[i, j, k] - Hz[i - 1, j, k]))
    for i in prange(1, nx):
        for j in range(1, ny):
            for k in range(nz):
                Ez[i, j, k] = Caz[i, j, k] * Ez[i, j, k] + Cbz[i, j, k] * ((Hy[i, j, k] - Hy[i - 1, j, k]) - (Hx[i, j, k] - Hx[i, j - 1, k]))


@nb.njit(parallel=True, cache=True)
def _accumulate(F, E, i0, j0, k0, wr, wi):
    nf = F.shape[0]
    ni = F.shape[1]
    nj = F.shape[2]
    nk = F.shape[3]
    for a in prange(ni):
        for b in range(nj):
            for c in range(nk):
                e = E[i0 + a, j0 + b, k0 + c]
                for f in range(nf):
                    F[f, a, b, c] += complex(wr[f] * e, wi[f] * e)


def _edge_average(cell, axis):
    """Average a per-cell array onto the edges along `axis` (4 adjacent cells),
    returned on the (nx+1, ny+1, nz+1) layout; edges on the outer faces use the
    available cells."""
    nx, ny, nz = cell.shape
    p = np.pad(cell, 1, mode="edge")  # p[i+1] = cell[i]
    if axis == 0:   # Ex at (i+1/2, j, k): cells (i, j-1|j, k-1|k)
        s = p[1:-1, 0:-1, 0:-1] + p[1:-1, 1:, 0:-1] + p[1:-1, 0:-1, 1:] + p[1:-1, 1:, 1:]
        out = np.zeros((nx + 1, ny + 1, nz + 1), cell.dtype)
        out[:nx] = s / 4
    elif axis == 1:  # Ey at (i, j+1/2, k): cells (i-1|i, j, k-1|k)
        s = p[0:-1, 1:-1, 0:-1] + p[1:, 1:-1, 0:-1] + p[0:-1, 1:-1, 1:] + p[1:, 1:-1, 1:]
        out = np.zeros((nx + 1, ny + 1, nz + 1), cell.dtype)
        out[:, :ny] = s / 4
    else:            # Ez at (i, j, k+1/2): cells (i-1|i, j-1|j, k)
        s = p[0:-1, 0:-1, 1:-1] + p[1:, 0:-1, 1:-1] + p[0:-1, 1:, 1:-1] + p[1:, 1:, 1:-1]
        out = np.zeros((nx + 1, ny + 1, nz + 1), cell.dtype)
        out[:, :, :nz] = s / 4
    return out


def _abs_profile(n, n_abs, smax, half):
    """Graded absorber conductivity along one axis at node (half=False) or
    half-node (half=True) positions, for an axis with n cells."""
    x = np.arange(n + 1, dtype=np.float64) + (0.5 if half else 0.0)
    d = np.maximum(np.maximum(n_abs - x, x - (n - n_abs)), 0.0) / n_abs
    return smax * np.minimum(d, 1.0) ** 3


class Sim:
    """A cubic-cell FDTD model with lumped ports.

    eps, sig : per-cell relative permittivity and conductivity (S/m), (nx,ny,nz)
    dx       : cell size in metres
    pec      : optional list of three boolean arrays (Ex, Ey, Ez layout) marking
               PEC edges (tangential E forced to zero)
    """

    def __init__(self, eps, sig, dx, pec=None, n_abs=10, r0=1e-5, courant=0.99):
        self.nx, self.ny, self.nz = eps.shape
        self.dx = dx
        self.dt = courant * dx / (C0 * np.sqrt(3.0))
        self.n_abs = n_abs
        smax = -4.0 * np.log(r0) / (2.0 * np.sqrt(MU0 / EPS0) * n_abs * dx)
        nx, ny, nz = self.nx, self.ny, self.nz
        prof = {}
        for ax, n in enumerate((nx, ny, nz)):
            prof[(ax, False)] = _abs_profile(n, n_abs, smax, False)
            prof[(ax, True)] = _abs_profile(n, n_abs, smax, True)

        def absorber(half):  # half = (hx, hy, hz) flags of the component's position
            sx = prof[(0, half[0])][:, None, None]
            sy = prof[(1, half[1])][None, :, None]
            sz = prof[(2, half[2])][None, None, :]
            return (sx + sy + sz).astype(np.float32)

        dt = self.dt
        self.Ca, self.Cb, self.eps_e, self.sig_e = [], [], [], []
        epos = [(True, False, False), (False, True, False), (False, False, True)]
        for ax in range(3):
            ee = _edge_average(eps.astype(np.float32), ax)
            ss = _edge_average(sig.astype(np.float32), ax) + absorber(epos[ax])
            ee = np.where(ee > 0, ee, 1.0).astype(np.float32)
            s = ss * dt / (2 * EPS0 * ee)
            self.Ca.append(((1 - s) / (1 + s)).astype(np.float32))
            self.Cb.append(((dt / (EPS0 * ee * dx)) / (1 + s)).astype(np.float32))
            self.eps_e.append(ee)
            self.sig_e.append(ss)
        hpos = [(False, True, True), (True, False, True), (True, True, False)]
        self.Da = []
        for ax in range(3):
            s = absorber(hpos[ax]) * dt / (2 * EPS0)
            self.Da.append(((1 - s) / (1 + s)).astype(np.float32))
        self.ch = np.float32(dt / (MU0 * dx))
        if pec is not None:
            for ax in range(3):
                self.Ca[ax][pec[ax]] = 0.0
                self.Cb[ax][pec[ax]] = 0.0
        self.ports = []

    def add_port(self, axis, i, j, k, R=Z0):
        ee = float(self.eps_e[axis][i, j, k])
        ss = float(self.sig_e[axis][i, j, k])
        dt, dx = self.dt, self.dx
        beta = dt / (2 * R * EPS0 * ee * dx)
        s = ss * dt / (2 * EPS0 * ee)
        self.Ca[axis][i, j, k] = (1 - beta - s) / (1 + beta + s)
        self.Cb[axis][i, j, k] = (dt / (EPS0 * ee * dx)) / (1 + beta + s)
        cs = (dt / (R * EPS0 * ee * dx * dx)) / (1 + beta + s)
        self.ports.append(dict(axis=axis, idx=(i, j, k), R=R, cs=cs))
        return len(self.ports) - 1

    def run(self, src, t_end, f0=3.5e9, tau=0.5e-9, t0=1.6e-9, field_freqs=(), box=None, dec=16, v0=1.0):
        """Drive port `src` with a Gaussian-modulated sine; every other port is
        a matched load. Returns the port voltage records and, if field_freqs and
        box=(i0,i1,j0,j1,k0,k1) (inclusive node ranges) are given, the DFT of the
        three E components over that box."""
        nx, ny, nz = self.nx, self.ny, self.nz
        shp = (nx + 1, ny + 1, nz + 1)
        Ex, Ey, Ez = (np.zeros(shp, np.float32) for _ in range(3))
        Hx, Hy, Hz = (np.zeros(shp, np.float32) for _ in range(3))
        E = (Ex, Ey, Ez)
        dt = self.dt
        nsteps = int(np.ceil(t_end / dt))
        th = (np.arange(nsteps) + 0.5) * dt
        vs = v0 * np.exp(-((th - t0) / tau) ** 2) * np.sin(2 * np.pi * f0 * (th - t0))
        npt = len(self.ports)
        V = np.zeros((nsteps + 1, npt))
        ff = np.asarray(field_freqs, dtype=np.float64)
        F = None
        if len(ff) and box is not None:
            i0, i1, j0, j1, k0, k1 = box
            F = [np.zeros((len(ff), i1 - i0 + 1, j1 - j0 + 1, k1 - k0 + 1), np.complex64) for _ in range(3)]
        P = self.ports
        for n in range(nsteps):
            _update_h(Ex, Ey, Ez, Hx, Hy, Hz, self.Da[0], self.Da[1], self.Da[2], self.ch)
            _update_e(Ex, Ey, Ez, Hx, Hy, Hz, self.Ca[0], self.Cb[0], self.Ca[1], self.Cb[1], self.Ca[2], self.Cb[2])
            p = P[src]
            E[p["axis"]][p["idx"]] -= np.float32(p["cs"] * vs[n])
            for q, p in enumerate(P):
                V[n + 1, q] = -float(E[p["axis"]][p["idx"]]) * self.dx
            if F is not None and (n + 1) % dec == 0:
                t = (n + 1) * dt
                w = np.exp(-2j * np.pi * ff * t) * dt * dec
                for ax in range(3):
                    _accumulate(F[ax], E[ax], i0, j0, k0, w.real.astype(np.float32), w.imag.astype(np.float32))
        return dict(V=V, vs=vs, dt=dt, nsteps=nsteps, F=F, ff=ff, box=box, src=src,
                    tail=float(np.abs(V[-200:]).max() / max(np.abs(V).max(), 1e-30)))


def port_waves(rec, ports, freqs):
    """Incident and outgoing power waves at every port for one run."""
    dt = rec["dt"]
    n = rec["nsteps"]
    th = (np.arange(n) + 0.5) * dt
    Vh = 0.5 * (rec["V"][:-1] + rec["V"][1:])               # V at half steps
    kern = np.exp(-2j * np.pi * np.outer(freqs, th)) * dt     # (nf, n)
    vsf = kern @ rec["vs"]
    a_src = vsf / (2 * np.sqrt(Z0))
    b = np.zeros((len(freqs), len(ports)), complex)
    for q, p in enumerate(ports):
        vsq = rec["vs"] if q == rec["src"] else 0.0
        I = (vsq - Vh[:, q]) / p["R"]
        Vf = kern @ Vh[:, q]
        If = kern @ I
        b[:, q] = (Vf - Z0 * If) / (2 * np.sqrt(Z0))
    return a_src, b


def normalised_fields(rec, a_freqs):
    """Divide the field DFTs by the incident wave a_i at each field frequency."""
    th = (np.arange(rec["nsteps"]) + 0.5) * rec["dt"]
    vsf = np.array([np.sum(rec["vs"] * np.exp(-2j * np.pi * f * th)) * rec["dt"] for f in a_freqs])
    a = vsf / (2 * np.sqrt(Z0))
    return [(Fa / a[:, None, None, None]).astype(np.complex64) for Fa in rec["F"]]


def cell_products(Fi, Fj):
    """Sum over the 12 edges of every cell of Ei*Ej / 4 (the discrete Born
    weight of a cell whose permittivity spreads onto its edges by averaging).
    Fi, Fj: lists of 3 arrays (nf, ni+1, nj+1, nk+1). Returns (nf, ni, nj, nk)."""
    A = Fi[0] * Fj[0]
    out = A[:, :-1, :-1, :-1] + A[:, :-1, 1:, :-1] + A[:, :-1, :-1, 1:] + A[:, :-1, 1:, 1:]
    A = Fi[1] * Fj[1]
    out += A[:, :-1, :-1, :-1] + A[:, 1:, :-1, :-1] + A[:, :-1, :-1, 1:] + A[:, 1:, :-1, 1:]
    A = Fi[2] * Fj[2]
    out += A[:, :-1, :-1, :-1] + A[:, 1:, :-1, :-1] + A[:, :-1, 1:, :-1] + A[:, 1:, 1:, :-1]
    return out * 0.25
