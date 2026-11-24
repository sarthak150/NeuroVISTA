/* Neuro-VISTA brain atlas viewer.
   WebGL 2 or WebGL 1, no libraries and no network requests: the geometry comes
   from brain-atlas-geometry.js and the data from neuro-vista-data.js, so the
   page also works when opened straight from disk. */
(function () {
  "use strict";

  const root = document.querySelector("[data-atlas]");
  if (!root) return;
  const GEO = window.NV_ATLAS_GEOMETRY;
  const DATA = window.NV_DATA;

  const $ = (sel) => root.querySelector(sel);
  const $$ = (sel) => Array.from(root.querySelectorAll(sel));
  const canvas = $("[data-canvas]");
  const viewer = $("[data-viewer]");
  const markersEl = $("[data-markers]");
  const labelsEl = $("[data-labels]");
  const readout = $("[data-readout]");
  const status = $("[data-status]");
  const legendTitle = $("[data-legend-title]");
  const legendBar = $("[data-legend-bar]");
  const legendMin = $("[data-legend-min]");
  const legendMax = $("[data-legend-max]");
  const legendKey = $("[data-legend-key]");
  const flat = $("[data-flat]");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (!DATA) {
    if (status) status.textContent = "The data file did not load, so only the picture is shown.";
    return;
  }

  /* ---------------------------------------------------------------- state */
  const BANDS = {
    delta: { name: "Delta", hz: "1–4 Hz", min: 0.1, max: 0.35 },
    theta: { name: "Theta", hz: "4–8 Hz", min: 0.1, max: 0.3 },
    alpha: { name: "Alpha", hz: "8–13 Hz", min: 0.2, max: 0.6 },
    beta: { name: "Beta", hz: "13–30 Hz", min: 0.1, max: 0.3 },
  };
  const PROPS = {
    eps_r: { name: "Relative permittivity εr", short: "εr", min: 36, max: 48, digits: 1, unit: "" },
    sigma: { name: "Conductivity σ", short: "σ", min: 2.5, max: 7.0, digits: 2, unit: " S/m" },
    tan_delta: { name: "Loss tangent tan δ", short: "tan δ", min: 0.28, max: 1.0, digits: 3, unit: "" },
  };
  const STAGES = ["normal", "mild", "moderate", "severe"];
  const STAGE_NAMES = { normal: "Normal", mild: "Mild", moderate: "Moderate", severe: "Severe" };
  const GROUPS = { healthy: "Healthy controls", ad: "Alzheimer’s disease", custom: "Your file" };
  const RAMPS = {
    eeg: ["#6a2b60", "#913f7c", "#b6599a", "#dd8dc2", "#f7d3ea"],
    em: ["#434e1c", "#64722a", "#8a9a38", "#b9c862", "#eef3bf"],
  };
  const VIEWS = {
    left: { yaw: -Math.PI / 2, pitch: 0.12 },
    right: { yaw: Math.PI / 2, pitch: 0.12 },
    front: { yaw: 0, pitch: 0.12 },
    back: { yaw: Math.PI, pitch: 0.12 },
    top: { yaw: Math.PI, pitch: Math.PI / 2 - 0.001 },
    home: { yaw: -1.08, pitch: 0.3 },
  };

  const state = {
    mode: "atlas", group: "ad", band: "alpha", stage: "moderate", prop: "sigma",
    showInside: false, showElectrodes: true,
    yaw: VIEWS.home.yaw, pitch: VIEWS.home.pitch, dist: 4.4,
    tYaw: null, tPitch: null,
    fold: reduceMotion ? 1 : 0, foldStart: null,
    selected: null, // {kind: "region"|"electrode"|"antenna", key, side}
    lastInteract: 0, hovering: false, custom: null,
  };

  const regionKeys = DATA.atlas.keys;
  const regionIndex = Object.fromEntries(regionKeys.map((k, i) => [k, i]));
  const electrodes = DATA.atlas.electrodes;
  const antennas = DATA.atlas.antennas;
  const montage = DATA.eeg.montage24;
  const fmt = (v, d) => (v === null || v === undefined || Number.isNaN(v) ? "–" : Number(v).toFixed(d));

  /* ------------------------------------------------------------- helpers */
  function b64(str, Type) {
    const bin = atob(str);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Type(bytes.buffer);
  }
  function hexRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  // MNI millimetres (x right, y front, z up) to scene units (x to the viewer's
  // right when facing the subject, y up, z towards the viewer at yaw 0)
  const toScene = (x, y, z) => [-x / 100, z / 100, y / 100];
  const TARGET = toScene(0, -17, 14);

  function icosphere(level) {
    const t = (1 + Math.sqrt(5)) / 2;
    const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
    const verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
      [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(norm);
    let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let l = 0; l < level; l++) {
      const cache = new Map();
      const next = [];
      const mid = (a, b) => {
        const key = a < b ? a * 65536 + b : b * 65536 + a;
        let m = cache.get(key);
        if (m === undefined) {
          const va = verts[a], vb = verts[b];
          m = verts.length;
          verts.push(norm([va[0] + vb[0], va[1] + vb[1], va[2] + vb[2]]));
          cache.set(key, m);
        }
        return m;
      };
      for (const [a, b, c] of faces) {
        const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
        next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
      }
      faces = next;
    }
    const dirs = new Float32Array(verts.length * 3);
    verts.forEach((v, i) => dirs.set(v, i * 3));
    const idx = new Uint16Array(faces.length * 3);
    faces.forEach((f, i) => idx.set(f, i * 3));
    return { count: verts.length, dirs, idx };
  }

  function normals(pos, idx) {
    const n = new Float32Array(pos.length);
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const k of [a, b, c]) { n[k] += nx; n[k + 1] += ny; n[k + 2] += nz; }
    }
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
    }
    return n;
  }

  /* --------------------------------------------------------------- meshes */
  // Each mesh keeps MNI positions (for data weights) and scene positions.
  function radialMesh(sphere, part, center, foldMM, regionsArr, fixedRegion) {
    const n = sphere.count;
    const r0 = b64(part.r0, Uint16Array);
    const dep = b64(part.depth, Uint8Array);
    const mni0 = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = r0[i] / 400;
      mni0[i * 3] = center[0] + sphere.dirs[i * 3] * r;
      mni0[i * 3 + 1] = center[1] + sphere.dirs[i * 3 + 1] * r;
      mni0[i * 3 + 2] = center[2] + sphere.dirs[i * 3 + 2] * r;
    }
    const nm0 = normals(mni0, sphere.idx);
    const mni1 = new Float32Array(n * 3);
    const depth = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const d = dep[i] / 255;
      depth[i] = d;
      for (let k = 0; k < 3; k++) mni1[i * 3 + k] = mni0[i * 3 + k] - nm0[i * 3 + k] * d * foldMM;
    }
    return finish(mni0, mni1, sphere.idx, depth, regionsArr || new Uint8Array(n).fill(fixedRegion));
  }
  function tubeMesh(part, region) {
    const mni = new Float32Array(part.pos);
    const idx = new Uint16Array(part.idx);
    const n = mni.length / 3;
    return finish(mni, mni, idx, new Float32Array(n).fill(0.1), new Uint8Array(n).fill(region));
  }
  function finish(mni0, mni1, idx, depth, regions) {
    const n = mni0.length / 3;
    const p0 = new Float32Array(n * 3), p1 = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      p0.set(toScene(mni0[i * 3], mni0[i * 3 + 1], mni0[i * 3 + 2]), i * 3);
      p1.set(toScene(mni1[i * 3], mni1[i * 3 + 1], mni1[i * 3 + 2]), i * 3);
    }
    const color = new Float32Array(n * 3);
    const cache = {};
    for (let i = 0; i < n; i++) {
      const r = regions[i];
      if (!cache[r]) {
        const reg = DATA.atlas.regions[regionKeys[r]];
        cache[r] = hexRgb(reg ? reg.color : "#777777").map((c) => c / 255);
      }
      color.set(cache[r], i * 3);
    }
    return {
      n, idx, mni: mni1, p0, p1, n0: normals(p0, idx), n1: normals(p1, idx), depth, color,
      region: Float32Array.from(regions), data: new Float32Array(n * 2), from: null, to: null,
    };
  }

  let meshes = null;
  function buildMeshes() {
    const meta = GEO.meta;
    const s6 = icosphere(meta.level);
    const s5 = icosphere(meta.cbLevel);
    const L = radialMesh(s6, GEO.left, meta.left.center, meta.foldMM, b64(GEO.left.label, Uint8Array));
    const R = radialMesh(s6, GEO.right, meta.right.center, meta.foldMM, b64(GEO.right.label, Uint8Array));
    const CB = radialMesh(s5, GEO.cerebellum, meta.cerebellum.center, 4.0, null, regionIndex.cerebellum);
    const BS = tubeMesh(GEO.brainstem, regionIndex.brainstem);
    const HL = tubeMesh(GEO.hippocampusL, regionIndex.hippocampus);
    const HR = tubeMesh(GEO.hippocampusR, regionIndex.hippocampus);
    L.side = "left"; R.side = "right"; CB.side = "mid"; BS.side = "mid"; HL.side = "left"; HR.side = "right";
    L.id = 1; R.id = 2; CB.id = 3; BS.id = 4; HL.id = 5; HR.id = 6;
    L.cortex = R.cortex = true; HL.inside = HR.inside = true;
    meshes = [HL, HR, L, R, CB, BS];
  }

  /* -------------------------------------------------------------- WebGL */
  let gl = null, isGL2 = false;
  try {
    gl = canvas.getContext("webgl2", { antialias: true, alpha: false });
    isGL2 = !!gl;
    if (!gl) gl = canvas.getContext("webgl", { antialias: true, alpha: false }) || canvas.getContext("experimental-webgl");
  } catch (e) { gl = null; }

  const VS = `
    attribute vec3 aP0; attribute vec3 aP1; attribute vec3 aN0; attribute vec3 aN1;
    attribute float aDepth; attribute float aRegion; attribute vec2 aData; attribute vec3 aColor;
    uniform mat4 uProj; uniform mat4 uView; uniform float uFold;
    varying vec3 vN; varying vec3 vW; varying float vDepth; varying float vRegion; varying vec2 vData; varying vec3 vColor;
    void main() {
      vec3 p = mix(aP0, aP1, uFold);
      vN = normalize(mix(aN0, aN1, uFold));
      vW = p; vDepth = aDepth * uFold; vRegion = aRegion; vData = aData; vColor = aColor;
      gl_Position = uProj * uView * vec4(p, 1.0);
    }`;
  const FS = `
    precision mediump float;
    uniform sampler2D uRamp;
    uniform float uMode; uniform float uHighlight; uniform float uAlpha; uniform vec3 uEye; uniform vec3 uRim;
    varying vec3 vN; varying vec3 vW; varying float vDepth; varying float vRegion; varying vec2 vData; varying vec3 vColor;
    void main() {
      vec3 n = normalize(vN);
      if (!gl_FrontFacing) n = -n;
      vec3 v = normalize(uEye - vW);
      vec3 atlas = vColor;
      vec3 ramp = texture2D(uRamp, vec2(clamp(vData.x, 0.0, 1.0), 0.5)).rgb;
      vec3 none = vec3(0.30, 0.29, 0.32);
      vec3 dataCol = mix(none, ramp, clamp(vData.y, 0.0, 1.0));
      vec3 base = mix(atlas, dataCol, uMode);
      vec3 L1 = normalize(vec3(0.45, 0.75, 0.55));
      vec3 L2 = normalize(vec3(-0.6, 0.15, -0.35));
      float diff = max(dot(n, L1), 0.0);
      float fill = max(dot(n, L2), 0.0);
      float hemi = 0.5 + 0.5 * n.y;
      float ao = 1.0 - 0.62 * smoothstep(0.05, 0.95, vDepth);
      float lit = mix(0.24 + 0.22 * hemi + 0.62 * diff + 0.16 * fill, 0.46 + 0.16 * hemi + 0.46 * diff + 0.1 * fill, uMode);
      vec3 col = base * lit * mix(ao, 0.45 + 0.55 * ao, uMode);
      vec3 h = normalize(L1 + v);
      col += vec3(0.10) * pow(max(dot(n, h), 0.0), 36.0) * ao;
      float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
      col += uRim * rim * 0.28;
      float sel = 1.0 - step(0.5, abs(vRegion - uHighlight));
      col = mix(col, col * 1.25 + vec3(0.10, 0.10, 0.08), sel * 0.75);
      gl_FragColor = vec4(col, uAlpha);
    }`;
  const PICK_FS = `
    precision mediump float;
    uniform float uMesh;
    varying vec3 vN; varying vec3 vW; varying float vDepth; varying float vRegion; varying vec2 vData; varying vec3 vColor;
    void main() { gl_FragColor = vec4((vRegion + 1.0) / 255.0, uMesh / 255.0, 0.0, 1.0); }`;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    const names = ["aP0", "aP1", "aN0", "aN1", "aDepth", "aRegion", "aData", "aColor"];
    names.forEach((nm, i) => gl.bindAttribLocation(p, i, nm));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    ["uProj", "uView", "uFold", "uRamp", "uMode", "uHighlight", "uAlpha", "uEye", "uRim", "uMesh"].forEach((k) => { u[k] = gl.getUniformLocation(p, k); });
    return { p, u };
  }

  let prog, pickProg, rampTex, pickFbo = null, pickSize = [0, 0];
  function upload(mesh) {
    const mk = (arr, usage) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, arr, usage || gl.STATIC_DRAW); return b; };
    mesh.buf = {
      p0: mk(mesh.p0), p1: mk(mesh.p1), n0: mk(mesh.n0), n1: mk(mesh.n1),
      depth: mk(mesh.depth), region: mk(mesh.region), data: mk(mesh.data, gl.DYNAMIC_DRAW), color: mk(mesh.color),
    };
    mesh.ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, gl.STATIC_DRAW);
    mesh.count = mesh.idx.length;
  }
  function bindMesh(mesh) {
    const b = mesh.buf;
    const attrs = [[b.p0, 3], [b.p1, 3], [b.n0, 3], [b.n1, 3], [b.depth, 1], [b.region, 1], [b.data, 2], [b.color, 3]];
    attrs.forEach(([buf, size], i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, 0, 0);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
  }
  function texture(pixels, width) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  function rampPixels(stops) {
    const px = new Uint8Array(256 * 4);
    const rgb = stops.map(hexRgb);
    for (let i = 0; i < 256; i++) {
      const t = (i / 255) * (rgb.length - 1);
      const k = Math.min(rgb.length - 2, Math.floor(t));
      const f = t - k;
      for (let c = 0; c < 3; c++) px[i * 4 + c] = Math.round(rgb[k][c] * (1 - f) + rgb[k + 1][c] * f);
      px[i * 4 + 3] = 255;
    }
    return px;
  }

  /* -------------------------------------------------------------- matrices */
  function perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  }
  function mul(a, b) {
    const o = new Float32Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
      o[i * 4 + j] = s;
    }
    return o;
  }
  function viewMatrix() {
    const cy = Math.cos(state.yaw), sy = Math.sin(state.yaw), cp = Math.cos(state.pitch), sp = Math.sin(state.pitch);
    const ry = new Float32Array([cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1]);
    const rx = new Float32Array([1, 0, 0, 0, 0, cp, sp, 0, 0, -sp, cp, 0, 0, 0, 0, 1]);
    const t0 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -TARGET[0], -TARGET[1], -TARGET[2], 1]);
    const t1 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -state.dist, 1]);
    return mul(t1, mul(rx, mul(ry, t0)));
  }
  function eyePosition(view) {
    // camera position in scene space: -R^T t
    const r = [view[0], view[1], view[2], view[4], view[5], view[6], view[8], view[9], view[10]];
    const t = [view[12], view[13], view[14]];
    return [-(r[0] * t[0] + r[1] * t[1] + r[2] * t[2]), -(r[3] * t[0] + r[4] * t[1] + r[5] * t[2]), -(r[6] * t[0] + r[7] * t[1] + r[8] * t[2])];
  }
  function project(m, p) {
    const x = p[0], y = p[1], z = p[2];
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [cx / cw, cy / cw, cw];
  }

  /* ------------------------------------------------------------------ data */
  const eegChannels = DATA.eeg.channels;
  function channelValue(ch, group, band) {
    if (group === "custom") {
      const c = state.custom && state.custom[ch];
      return c && typeof c[band] === "number" ? c[band] : null;
    }
    const c = eegChannels[ch];
    if (!c || band === "beta") return null;
    return c[group][band];
  }
  function sensorPoint(e) { return e.cortex; }

  // Gaussian weights from each cortical vertex to the electrodes (in mm)
  function eegWeights(mesh) {
    if (mesh.eegW) return mesh.eegW;
    const names = montage;
    const pts = names.map((n) => electrodes[n].cortex);
    const k = 4, sigma = 24;
    const W = new Float32Array(mesh.n * k), I = new Int16Array(mesh.n * k), near = new Float32Array(mesh.n);
    const d = new Float32Array(names.length);
    for (let i = 0; i < mesh.n; i++) {
      const x = mesh.mni[i * 3], y = mesh.mni[i * 3 + 1], z = mesh.mni[i * 3 + 2];
      for (let e = 0; e < pts.length; e++) d[e] = Math.hypot(x - pts[e][0], y - pts[e][1], z - pts[e][2]);
      const order = Array.from(d.keys()).sort((a, b) => d[a] - d[b]).slice(0, k);
      near[i] = d[order[0]];
      order.forEach((e, q) => { W[i * k + q] = Math.exp(-Math.pow(d[e] / sigma, 2)) + 1e-9; I[i * k + q] = e; });
    }
    mesh.eegW = { W, I, near, k, names };
    return mesh.eegW;
  }

  function stageLobe(mesh, i) {
    const key = regionKeys[mesh.region[i]];
    if (key === "cingulate") return mesh.mni[i * 3 + 1] > -10 ? "frontal" : "parietal";
    const reg = DATA.atlas.regions[key];
    if (!reg) return null;
    return ["frontal", "parietal", "temporal", "occipital"].includes(reg.lobe) ? reg.lobe : null;
  }
  function tissueAt(lobe, stage) {
    // grey matter of a lobe takes the stage values only once the lobe is affected
    const affected = DATA.em.affected_regions[stage] || [];
    const on = lobe === "hippocampus" ? affected.includes("hippocampus") : affected.includes(lobe);
    const tissue = lobe === "hippocampus" ? "hippocampus" : "grey_matter";
    return { on, values: DATA.em.stages[tissue][on ? stage : "normal"] };
  }

  function targetData(mesh) {
    const out = new Float32Array(mesh.n * 2);
    if (state.mode === "eeg") {
      if (!mesh.cortex) return out;
      const band = BANDS[state.band];
      const W = eegWeights(mesh);
      const vals = W.names.map((n) => channelValue(n, state.group, state.band));
      for (let i = 0; i < mesh.n; i++) {
        let s = 0, ws = 0;
        for (let q = 0; q < W.k; q++) {
          const v = vals[W.I[i * W.k + q]];
          if (v === null) continue;
          const w = W.W[i * W.k + q];
          s += w * v; ws += w;
        }
        if (ws > 0 && regionKeys[mesh.region[i]] !== "medial_wall") {
          out[i * 2] = ((s / ws) - band.min) / (band.max - band.min);
          out[i * 2 + 1] = 1 - Math.min(1, Math.max(0, (W.near[i] - 30) / 18));
        }
      }
    } else if (state.mode === "em") {
      const prop = PROPS[state.prop];
      for (let i = 0; i < mesh.n; i++) {
        const lobe = mesh.inside ? "hippocampus" : (mesh.cortex ? stageLobe(mesh, i) : null);
        if (!lobe) continue;
        const v = tissueAt(lobe, state.stage).values[state.prop];
        out[i * 2] = (v - prop.min) / (prop.max - prop.min);
        out[i * 2 + 1] = 1;
      }
    }
    return out;
  }

  let dataAnim = null;
  function refreshData(animate) {
    if (!meshes || !gl) return;
    meshes.forEach((m) => {
      m.from = m.data.slice();
      m.to = targetData(m);
    });
    dataAnim = { start: performance.now(), dur: animate && !reduceMotion ? 520 : 0 };
    stepData(performance.now());
  }
  function stepData(now) {
    if (!dataAnim) return;
    const t = dataAnim.dur ? Math.min(1, (now - dataAnim.start) / dataAnim.dur) : 1;
    const e = t * t * (3 - 2 * t);
    meshes.forEach((m) => {
      for (let i = 0; i < m.data.length; i++) m.data[i] = m.from[i] + (m.to[i] - m.from[i]) * e;
      gl.bindBuffer(gl.ARRAY_BUFFER, m.buf.data);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.data);
    });
    if (t >= 1) dataAnim = null;
  }

  /* --------------------------------------------------------------- legend */
  function setLegend() {
    root.dataset.mode = state.mode;
    if (state.mode === "atlas") {
      legendTitle.textContent = "Lobes and regions";
      legendKey.hidden = false;
      legendBar.parentElement.hidden = true;
      return;
    }
    legendKey.hidden = true;
    legendBar.parentElement.hidden = false;
    let stops, lo, hi, title;
    if (state.mode === "eeg") {
      const b = BANDS[state.band];
      stops = RAMPS.eeg; lo = b.min.toFixed(2); hi = b.max.toFixed(2);
      title = `${b.name} (${b.hz}), relative power`;
    } else {
      const p = PROPS[state.prop];
      stops = RAMPS.em; lo = p.min + p.unit; hi = p.max + p.unit;
      title = `${p.name} at 3.5 GHz, grey matter`;
    }
    legendTitle.textContent = title;
    legendBar.style.background = `linear-gradient(90deg, ${stops.join(", ")})`;
    legendMin.textContent = lo;
    legendMax.textContent = hi;
    if (gl && rampTex) {
      gl.bindTexture(gl.TEXTURE_2D, rampTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rampPixels(stops));
    }
  }

  /* -------------------------------------------------------------- markers */
  const markerEls = new Map();
  function buildMarkers() {
    markersEl.textContent = "";
    markerEls.clear();
    montage.forEach((name) => {
      const e = electrodes[name];
      const b = document.createElement("button");
      b.type = "button";
      b.className = "atlas__marker atlas__marker--eeg";
      b.dataset.kind = "electrode";
      b.dataset.key = name;
      b.innerHTML = `<span class="atlas__dot"></span><span class="atlas__tag">${name}</span>`;
      b.addEventListener("click", () => select({ kind: "electrode", key: name }));
      markersEl.appendChild(b);
      markerEls.set("e:" + name, markerGeom(b, e.surface, "electrode", name));
    });
    Object.entries(antennas).forEach(([num, a]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "atlas__marker atlas__marker--em";
      b.dataset.kind = "antenna";
      b.dataset.key = num;
      b.innerHTML = `<span class="atlas__square">${num}</span><span class="atlas__tag">${a.name.split(",")[0]}</span>`;
      b.addEventListener("click", () => select({ kind: "antenna", key: num }));
      markersEl.appendChild(b);
      markerEls.set("a:" + num, markerGeom(b, a.surface, "antenna", num));
    });
    paintMarkers();
  }
  const HEAD_C = toScene(0, -18, -34);
  function markerGeom(el, mni, kind, key) {
    const pos = toScene(...mni);
    const v = [pos[0] - HEAD_C[0], pos[1] - HEAD_C[1], pos[2] - HEAD_C[2]];
    const l = Math.hypot(...v) || 1;
    return { el, pos, n: v.map((x) => x / l), kind, key };
  }
  function paintMarkers() {
    const band = BANDS[state.band];
    const ramp = RAMPS.eeg.map(hexRgb);
    markerEls.forEach((m) => {
      const isSel = state.selected && state.selected.kind === m.kind && state.selected.key === m.key;
      m.el.classList.toggle("is-selected", !!isSel);
      if (m.kind === "electrode") {
        const v = channelValue(m.key, state.group, state.band);
        m.el.classList.toggle("is-empty", v === null && state.mode === "eeg");
        let color = "";
        if (v !== null && state.mode === "eeg") {
          const t = Math.max(0, Math.min(1, (v - band.min) / (band.max - band.min))) * (ramp.length - 1);
          const k = Math.min(ramp.length - 2, Math.floor(t)), f = t - k;
          const c = [0, 1, 2].map((j) => Math.round(ramp[k][j] * (1 - f) + ramp[k + 1][j] * f));
          color = `rgb(${c.join(",")})`;
        }
        m.el.style.setProperty("--c", color || "transparent");
        const region = DATA.atlas.regions[electrodes[m.key].region].name;
        m.el.setAttribute("aria-label", v === null
          ? `${m.key}, over the ${region}. ${state.mode === "eeg" ? "No published value for this channel." : ""}`
          : `${m.key}, over the ${region}. ${state.mode === "eeg" ? `${band.name} ${v.toFixed(3)} in ${GROUPS[state.group].toLowerCase()}.` : ""}`);
      } else {
        m.el.setAttribute("aria-label", `Antenna ${m.key}, ${antennas[m.key].name}`);
      }
    });
  }

  const LOBE_LABELS = [
    ["Frontal lobe", [-42, 38, 36]], ["Parietal lobe", [-38, -58, 56]], ["Temporal lobe", [-64, -24, -16]], ["Occipital lobe", [-30, -96, 8]],
    ["Frontal lobe", [42, 38, 36]], ["Parietal lobe", [38, -58, 56]], ["Temporal lobe", [64, -24, -16]], ["Occipital lobe", [30, -96, 8]],
    ["Cerebellum", [0, -78, -48]], ["Central sulcus", [-44, -19, 52]], ["Central sulcus", [44, -19, 52]], ["Lateral fissure", [-58, -18, 8]], ["Lateral fissure", [58, -18, 8]],
  ];
  const labelEls = [];
  function buildLabels() {
    labelsEl.textContent = "";
    LOBE_LABELS.forEach(([text, mni]) => {
      const s = document.createElement("span");
      s.className = "atlas__label" + (/sulcus|fissure/.test(text) ? " atlas__label--sulcus" : "");
      s.textContent = text;
      s.setAttribute("aria-hidden", "true");
      labelsEl.appendChild(s);
      const p = toScene(...mni);
      const c = mni[1] < -70 && mni[2] < -30 ? toScene(0, -60, -40) : toScene(mni[0] < 0 ? -30 : 30, -18, 14);
      const nrm = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
      const l = Math.hypot(...nrm);
      labelEls.push({ el: s, p, n: nrm.map((v) => v / l) });
    });
  }

  function placeOverlays(view, proj, w, h) {
    const vp = mul(proj, view);
    const eye = eyePosition(view);
    const facing = (p, nrm) => {
      const v = [eye[0] - p[0], eye[1] - p[1], eye[2] - p[2]];
      const l = Math.hypot(...v);
      return (nrm[0] * v[0] + nrm[1] * v[1] + nrm[2] * v[2]) / l;
    };
    const showE = state.mode === "eeg" || (state.mode === "atlas" && state.showElectrodes);
    const showA = state.mode === "em";
    markerEls.forEach((m) => {
      const visibleKind = m.kind === "electrode" ? showE : showA;
      const f = facing(m.pos, m.n);
      const s = project(vp, m.pos);
      const on = visibleKind && f > 0.12 && s[2] > 0;
      m.el.hidden = !on;
      if (on) {
        m.el.style.transform = `translate(${((s[0] + 1) / 2) * w}px, ${((1 - s[1]) / 2) * h}px)`;
        m.el.style.opacity = String(Math.min(1, (f - 0.12) * 5));
      }
    });
    labelEls.forEach((lb) => {
      const f = facing(lb.p, lb.n);
      const s = project(vp, lb.p);
      const isSulcus = lb.el.classList.contains("atlas__label--sulcus");
      const on = state.mode === "atlas" && f > (isSulcus ? 0.5 : 0.2) && s[2] > 0 && state.fold > 0.85;
      lb.el.hidden = !on;
      if (on) {
        lb.el.style.transform = `translate(${((s[0] + 1) / 2) * w}px, ${((1 - s[1]) / 2) * h}px) translate(-50%, -50%)`;
        lb.el.style.opacity = String(Math.min(1, (f - (isSulcus ? 0.5 : 0.2)) * 4));
      }
    });
  }

  /* -------------------------------------------------------------- readout */
  function regionName(key) { const r = DATA.atlas.regions[key]; return r ? r.name : key; }
  function lobeName(key) {
    const r = DATA.atlas.regions[key];
    return r ? DATA.atlas.lobes[r.lobe].name : "";
  }
  function bars(rows, max) {
    // rows: [{label, healthy, ad}]
    return `<div class="atlas__chart" role="img" aria-label="${rows.map((r) => `${r.label}: healthy ${fmt(r.healthy, 3)}, Alzheimer's ${fmt(r.ad, 3)}`).join("; ")}">
      ${rows.map((r) => `<div class="atlas__chart-row"><span class="atlas__chart-label">${r.label}</span>
        <span class="atlas__chart-bars">
          <span class="atlas__bar atlas__bar--healthy" style="--w:${r.healthy === null ? 0 : (r.healthy / max) * 100}%"><b>${fmt(r.healthy, 3)}</b></span>
          <span class="atlas__bar atlas__bar--ad" style="--w:${r.ad === null ? 0 : (r.ad / max) * 100}%"><b>${fmt(r.ad, 3)}</b></span>
        </span></div>`).join("")}
      <p class="atlas__chart-key"><span class="atlas__swatch atlas__swatch--healthy"></span>Healthy controls <span class="atlas__swatch atlas__swatch--ad"></span>Alzheimer’s disease</p>
    </div>`;
  }
  function pct(a, b) { return b ? `${a > b ? "+" : "−"}${Math.abs(((a - b) / b) * 100).toFixed(0)}%` : ""; }

  function renderReadout() {
    const sel = state.selected;
    let html = "";
    if (sel && sel.kind === "electrode") {
      const e = electrodes[sel.key];
      const c = eegChannels[sel.key];
      html += `<h3 class="atlas__title">${sel.key} <span>over the ${regionName(e.region).toLowerCase()}</span></h3>`;
      if (c) {
        const rows = ["delta", "theta", "alpha"].map((b) => ({ label: BANDS[b].name, healthy: c.healthy[b], ad: c.ad[b] }));
        html += bars(rows, 0.6);
        const b = state.band === "beta" ? "alpha" : state.band;
        html += `<p class="atlas__note">${BANDS[b].name} at ${sel.key}: ${fmt(c.ad[b], 3)} in Alzheimer’s disease against ${fmt(c.healthy[b], 3)} in healthy controls (${pct(c.ad[b], c.healthy[b])}).</p>
          <p class="atlas__meta">Over all 19 channels, ${BANDS[b].name.toLowerCase()} is ${DATA.eeg.stats_ad_vs_healthy[b].replace(/'/g, "’")}.</p>`;
        if (state.custom && state.custom[sel.key]) {
          const u = state.custom[sel.key];
          html += `<p class="atlas__note">Your file: ${["delta", "theta", "alpha", "beta"].map((k) => `${BANDS[k].name.toLowerCase()} ${fmt(u[k], 3)}`).join(", ")}.</p>`;
        }
      } else {
        html += `<p class="atlas__note">${sel.key} is one of the five Neuro-VISTA channels that the published 19-channel recordings do not include, so the map has no value here.</p>`;
      }
      html += `<p class="atlas__meta">${regionName(e.region)}: ${DATA.atlas.regions[e.region].note}</p>`;
    } else if (sel && sel.kind === "antenna") {
      const a = antennas[sel.key];
      const res = DATA.em.results_moderate;
      html += `<h3 class="atlas__title">Antenna ${sel.key} <span>${a.name}</span></h3>`;
      html += `<p class="atlas__note">Sits on the scalp over the ${regionName(a.region).toLowerCase()}. Each antenna transmits in turn at 3.5&nbsp;GHz and all eight record, giving 36 independent S-parameters.</p>`;
      if (a.name === "F") {
        html += `<p class="atlas__note">In the team’s CST model of a moderate-stage head, antenna F’s field changed by ${res.field_change_antenna_F_dB.grey_matter} dB in grey matter, ${res.field_change_antenna_F_dB.white_matter} dB in white matter and ${res.field_change_antenna_F_dB.deep_grey_matter} dB in deep grey matter; skin and skull stayed near 0 dB.</p>`;
      }
      html += `<p class="atlas__meta">All eight antennas together: the inversion from S-parameters estimated the CSF level at 2.4 on a 0–3 scale for a head built at 2 (moderate), and the field map matched CST with a median error under 2&nbsp;dB in every tissue layer.</p>`;
    } else if (sel && sel.kind === "region") {
      const key = sel.key;
      const reg = DATA.atlas.regions[key];
      html += `<h3 class="atlas__title">${reg.name} <span>${sel.side && sel.side !== "mid" ? sel.side + " hemisphere, " : ""}${lobeName(key).toLowerCase()}</span></h3>`;
      html += `<p class="atlas__note">${reg.note}</p>`;
      if (state.mode === "em") {
        const lobe = key === "hippocampus" ? "hippocampus" : (["frontal", "parietal", "temporal", "occipital"].includes(reg.lobe) ? reg.lobe : (key === "cingulate" ? "frontal" : null));
        if (lobe) {
          const t = tissueAt(lobe, state.stage);
          html += `<p class="atlas__note">${STAGE_NAMES[state.stage]} stage: ${t.on ? "affected" : "not yet affected"}. ${key === "hippocampus" ? "Hippocampus" : "Grey matter"} at 3.5&nbsp;GHz: ε<sub>r</sub> ${fmt(t.values.eps_r, 1)}, σ ${fmt(t.values.sigma, 2)}&nbsp;S/m, tan&nbsp;δ ${fmt(t.values.tan_delta, 3)}.</p>`;
        } else {
          html += `<p class="atlas__note">Not part of the tissue groups in the microwave model.</p>`;
        }
      } else {
        const over = montage.filter((n) => electrodes[n].region === key && (electrodes[n].side === (sel.side === "right" ? "R" : "L") || /z$/.test(n)));
        if (over.length) html += `<p class="atlas__meta">Electrode${over.length > 1 ? "s" : ""} above it: ${over.join(", ")}.</p>`;
      }
    } else {
      html += defaultReadout();
    }
    readout.innerHTML = html;
  }

  function defaultReadout() {
    if (state.mode === "atlas") {
      return `<h3 class="atlas__title">Brain atlas <span>for reference</span></h3>
        <p class="atlas__note">Twenty-two cortical regions in five colour families, one per lobe. Turn the brain, then select a region to name it, or an electrode to see the cortex under it.</p>`;
    }
    if (state.mode === "eeg") {
      const b = state.band;
      const avg = DATA.eeg.average_19ch;
      if (state.group === "custom") {
        return `<h3 class="atlas__title">Your file <span>${BANDS[b].name}, ${BANDS[b].hz}</span></h3><p class="atlas__note">Values from the file you loaded. They stay in this browser.</p>`;
      }
      const note = b === "beta"
        ? `Per-channel beta values were not published, so the map is grey. The 19-channel mean is ${avg.healthy.beta[0].toFixed(3)} in healthy controls and ${avg.ad.beta[0].toFixed(3)} in Alzheimer’s disease, with no significant difference after correction.`
        : `19-channel mean: ${avg.ad[b][0].toFixed(3)} in Alzheimer’s disease against ${avg.healthy[b][0].toFixed(3)} in healthy controls (${pct(avg.ad[b][0], avg.healthy[b][0])}). ${BANDS[b].name} is ${DATA.eeg.stats_ad_vs_healthy[b].replace(/'/g, "’")}.`;
      return `<h3 class="atlas__title">${GROUPS[state.group]} <span>${BANDS[b].name}, ${BANDS[b].hz}</span></h3>
        <p class="atlas__note">${note}</p>
        <p class="atlas__meta">Group means from ${DATA.eeg.groups.healthy.n} healthy controls and ${DATA.eeg.groups.ad.n} people with Alzheimer’s disease (OpenNeuro ds004504). Select an electrode for its values.</p>`;
    }
    const s = state.stage;
    const aff = (DATA.em.affected_regions[s] || []).filter((x) => x !== "hippocampus");
    const gm = DATA.em.stages.grey_matter[s];
    return `<h3 class="atlas__title">${STAGE_NAMES[s]} stage <span>3.5 GHz</span></h3>
      <p class="atlas__note">${s === "normal" ? "No region is affected yet; every lobe has healthy grey matter." : `Affected grey matter: ${aff.join(", ")} lobes and the hippocampus. Their grey matter has ε<sub>r</sub> ${fmt(gm.eps_r, 1)} and σ ${fmt(gm.sigma, 2)}&nbsp;S/m, against 47.3 and 2.64&nbsp;S/m when healthy.`}</p>
      <p class="atlas__meta">White matter and CSF change across the whole head. Turn on “Show the hippocampus” to see the first region affected.</p>`;
  }

  /* ------------------------------------------------------------ selection */
  function select(sel) {
    state.selected = sel;
    paintMarkers();
    renderReadout();
    if (gl) requestDraw();
  }

  /* -------------------------------------------------------- flat fallback */
  function drawFlat() {
    if (!flat) return;
    const band = BANDS[state.band];
    const ramp = RAMPS.eeg.map(hexRgb);
    const pos = {};
    montage.forEach((n) => {
      const e = electrodes[n].scalp;
      const v = [e[0], e[1] + 18, e[2] + 34];
      const l = Math.hypot(...v);
      const el = Math.asin(v[2] / l), az = Math.atan2(v[0], v[1]);
      const r = ((Math.PI / 2 - el) / (Math.PI / 2)) * 0.42;
      pos[n] = [0.5 + r * Math.sin(az), 0.5 - r * Math.cos(az)];
    });
    let s = `<circle cx="50" cy="50" r="42" class="flat__head"/><path d="M45 8.5 L50 3 L55 8.5" class="flat__head"/>`;
    montage.forEach((n) => {
      const v = channelValue(n, state.group, state.band);
      let fill = "none";
      if (v !== null) {
        const t = Math.max(0, Math.min(1, (v - band.min) / (band.max - band.min))) * (ramp.length - 1);
        const k = Math.min(ramp.length - 2, Math.floor(t)), f = t - k;
        fill = `rgb(${[0, 1, 2].map((j) => Math.round(ramp[k][j] * (1 - f) + ramp[k + 1][j] * f)).join(",")})`;
      }
      const [x, y] = pos[n];
      s += `<g class="flat__ch"><circle cx="${x * 100}" cy="${y * 100}" r="4.2" fill="${fill}" class="${v === null ? "flat__empty" : ""}"/><text x="${x * 100}" y="${y * 100 + 8.2}">${n}</text></g>`;
    });
    flat.innerHTML = s;
  }

  /* ------------------------------------------------------------ controls */
  function syncControls() {
    $$("[data-for]").forEach((el) => { el.hidden = !el.dataset.for.split(" ").includes(state.mode); });
    const customOpt = $('[name="atlas-group"][value="custom"]');
    if (customOpt) customOpt.closest("label").hidden = !state.custom;
  }
  function wireControls() {
    const on = (name, fn) => $$(`[name="${name}"]`).forEach((r) => r.addEventListener("change", () => { if (r.checked) fn(r.value); }));
    on("atlas-mode", (v) => { state.mode = v; state.selected = null; afterChange(true); });
    on("atlas-group", (v) => { state.group = v; afterChange(true); });
    on("atlas-band", (v) => { state.band = v; afterChange(true); });
    on("atlas-stage", (v) => { state.stage = v; afterChange(true); });
    on("atlas-prop", (v) => { state.prop = v; afterChange(true); });
    const inside = $("[data-inside]");
    if (inside) inside.addEventListener("change", () => { state.showInside = inside.checked; requestDraw(); });
    const showE = $("[data-show-electrodes]");
    if (showE) showE.addEventListener("change", () => { state.showElectrodes = showE.checked; requestDraw(); });
    $$("[data-view]").forEach((b) => b.addEventListener("click", () => {
      const v = VIEWS[b.dataset.view];
      state.tYaw = nearestAngle(state.yaw, v.yaw); state.tPitch = v.pitch;
      state.lastInteract = performance.now();
      requestDraw();
    }));
    const zoom = (f) => { state.dist = Math.min(7, Math.max(2.6, state.dist * f)); state.lastInteract = performance.now(); requestDraw(); };
    const zi = $("[data-zoom-in]"), zo = $("[data-zoom-out]");
    if (zi) zi.addEventListener("click", () => zoom(0.88));
    if (zo) zo.addEventListener("click", () => zoom(1.14));
    const refold = $("[data-refold]");
    if (refold) refold.addEventListener("click", () => { state.fold = 0; state.foldStart = performance.now(); requestDraw(); });
    const fileInput = $("[data-load-file]");
    if (fileInput) fileInput.addEventListener("change", () => loadFile(fileInput));
    const clear = $("[data-clear-file]");
    if (clear) clear.addEventListener("click", () => {
      state.custom = null; root.classList.remove("has-custom");
      if (state.group === "custom") { state.group = "ad"; const r = $('[name="atlas-group"][value="ad"]'); if (r) r.checked = true; }
      status.textContent = "Back to the published group averages.";
      afterChange(true);
    });
    canvas.addEventListener("keydown", (e) => {
      const step = 0.12;
      if (e.key === "ArrowLeft") state.yaw -= step;
      else if (e.key === "ArrowRight") state.yaw += step;
      else if (e.key === "ArrowUp") state.pitch = Math.min(1.5, state.pitch + step);
      else if (e.key === "ArrowDown") state.pitch = Math.max(-1.2, state.pitch - step);
      else if (e.key === "+" || e.key === "=") zoom(0.88);
      else if (e.key === "-" || e.key === "_") zoom(1.14);
      else if (e.key === "0") { state.tYaw = nearestAngle(state.yaw, VIEWS.home.yaw); state.tPitch = VIEWS.home.pitch; state.dist = 4.4; }
      else return;
      e.preventDefault();
      state.lastInteract = performance.now();
      requestDraw();
    });
  }
  function nearestAngle(from, to) {
    let d = (to - from) % (2 * Math.PI);
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    return from + d;
  }
  function afterChange(animate) {
    syncControls();
    setLegend();
    paintMarkers();
    renderReadout();
    drawFlat();
    if (gl && meshes) { refreshData(animate); requestDraw(); }
  }

  function loadFile(input) {
    const f = input.files && input.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const json = JSON.parse(reader.result);
        const eeg = json.eeg;
        if (!eeg || typeof eeg !== "object") throw new Error("The file needs an “eeg” object with one entry per channel.");
        const out = {};
        let n = 0, big = false;
        Object.entries(eeg).forEach(([ch, v]) => {
          const name = montage.find((m) => m.toLowerCase() === ch.toLowerCase()) || ({ T3: "T7", T4: "T8", T5: "P7", T6: "P8" })[ch];
          if (!name || typeof v !== "object") return;
          out[name] = {};
          ["delta", "theta", "alpha", "beta"].forEach((b) => { if (typeof v[b] === "number") { out[name][b] = v[b]; if (v[b] > 1) big = true; } });
          n++;
        });
        if (!n) throw new Error("None of the channel names matched the 10–20 montage.");
        if (big) Object.values(out).forEach((v) => Object.keys(v).forEach((b) => { v[b] /= 100; }));
        state.custom = out;
        root.classList.add("has-custom");
        state.group = "custom";
        const r = $('[name="atlas-group"][value="custom"]');
        if (r) r.checked = true;
        state.mode = "eeg";
        const m = $('[name="atlas-mode"][value="eeg"]');
        if (m) m.checked = true;
        status.textContent = `Loaded ${n} channels from ${f.name}${big ? " (percentages converted to fractions)" : ""}. The file stays in this browser.`;
        afterChange(true);
      } catch (err) {
        status.textContent = `That file could not be read. ${err.message || ""}`;
      }
      input.value = "";
    };
    reader.readAsText(f);
  }

  /* -------------------------------------------------------- interaction */
  function wirePointer() {
    let drag = null;
    const pointers = new Map();
    let pinch = null;
    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), dist: state.dist };
        drag = null;
      } else {
        drag = { x: e.clientX, y: e.clientY, yaw: state.yaw, pitch: state.pitch, moved: 0 };
      }
      state.tYaw = state.tPitch = null;
      state.lastInteract = performance.now();
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        state.dist = Math.min(7, Math.max(2.6, pinch.dist * (pinch.d / d)));
      } else if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
        state.yaw = drag.yaw + dx * 0.008;
        state.pitch = Math.max(-1.2, Math.min(1.5, drag.pitch + dy * 0.006));
      }
      state.lastInteract = performance.now();
      requestDraw();
    });
    const end = (e) => {
      if (drag && drag.moved < 6 && pointers.size === 1) pickAt(e.clientX, e.clientY);
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      drag = null;
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", (e) => { pointers.delete(e.pointerId); drag = null; pinch = null; });
    canvas.addEventListener("wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey) return;   // plain scrolling keeps scrolling the page
      e.preventDefault();
      state.dist = Math.min(7, Math.max(2.6, state.dist * (e.deltaY > 0 ? 1.08 : 0.93)));
      state.lastInteract = performance.now();
      requestDraw();
    }, { passive: false });
    viewer.addEventListener("pointerenter", () => { state.hovering = true; });
    viewer.addEventListener("pointerleave", () => { state.hovering = false; });
  }

  /* ---------------------------------------------------------------- draw */
  let proj, view, raf = 0, visible = false, needDraw = true;
  function requestDraw() {
    needDraw = true;
    if (!raf && visible) raf = requestAnimationFrame(frame);
  }
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return [w, h];
  }
  function drawMeshes(p, picking) {
    gl.useProgram(p.p);
    gl.uniformMatrix4fv(p.u.uProj, false, proj);
    gl.uniformMatrix4fv(p.u.uView, false, view);
    gl.uniform1f(p.u.uFold, state.fold);
    if (!picking) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, rampTex); gl.uniform1i(p.u.uRamp, 0);
      gl.uniform1f(p.u.uMode, state.mode === "atlas" ? 0 : 1);
      gl.uniform3fv(p.u.uEye, eyePosition(view));
      gl.uniform3fv(p.u.uRim, state.mode === "em" ? [0.72, 0.78, 0.38] : [0.84, 0.87, 0.56]);
    }
    const inside = state.showInside && state.mode !== "eeg";
    const sel = state.selected && state.selected.kind === "region" ? state.selected : null;
    // opaque parts first; when the cortex is see-through it is drawn last
    const order = inside ? meshes.filter((m) => !m.cortex).concat(meshes.filter((m) => m.cortex)) : meshes.filter((m) => !m.inside);
    order.forEach((m) => {
      const ghost = inside && m.cortex;
      if (!picking) {
        const hl = sel && regionIndex[sel.key] !== undefined && (sel.side === m.side || m.side === "mid" || sel.side === "mid") ? regionIndex[sel.key] : -1;
        gl.uniform1f(p.u.uHighlight, hl);
        gl.uniform1f(p.u.uAlpha, ghost ? 0.22 : 1);
      } else {
        if (ghost) return;
        gl.uniform1f(p.u.uMesh, m.id);
      }
      if (ghost) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); }
      bindMesh(m);
      gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
      if (ghost) { gl.disable(gl.BLEND); gl.depthMask(true); }
    });
  }
  function frame(now) {
    raf = 0;
    if (!visible) return;
    const [w, h] = resize();
    let animating = false;
    // fold growth
    if (state.foldStart !== null) {
      const t = Math.min(1, (now - state.foldStart) / 3200);
      state.fold = 1 - Math.pow(1 - t, 3);
      if (t >= 1) state.foldStart = null; else animating = true;
    }
    // eased moves to a preset view
    if (state.tYaw !== null) {
      state.yaw += (state.tYaw - state.yaw) * 0.14;
      state.pitch += (state.tPitch - state.pitch) * 0.14;
      if (Math.abs(state.tYaw - state.yaw) < 0.002 && Math.abs(state.tPitch - state.pitch) < 0.002) { state.yaw = state.tYaw; state.pitch = state.tPitch; state.tYaw = state.tPitch = null; }
      else animating = true;
    }
    // slow turn when nobody is interacting
    if (!reduceMotion && !state.hovering && state.tYaw === null && now - state.lastInteract > 5000 && root.classList.contains("is-playing")) {
      state.yaw += 0.0018;
      animating = true;
    }
    if (dataAnim) { stepData(now); animating = true; }
    const aspect = w / h;
    proj = perspective(aspect < 1.2 ? 2 * Math.atan(Math.tan(0.3) / aspect) : 0.52, aspect, 0.1, 30);
    // on tall (phone) viewers lift the brain so the legend fits below it
    if (h > w * 1.08) proj[9] = -0.2;
    view = viewMatrix();
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    drawMeshes(prog, false);
    placeOverlays(view, proj, canvas.clientWidth, canvas.clientHeight);
    needDraw = false;
    if (animating || needDraw) raf = requestAnimationFrame(frame);
  }

  function pickAt(cx, cy) {
    if (!gl || !meshes) return;
    const rect = canvas.getBoundingClientRect();
    const [w, h] = [canvas.width, canvas.height];
    if (!pickFbo || pickSize[0] !== w || pickSize[1] !== h) {
      if (pickFbo) { gl.deleteFramebuffer(pickFbo.fb); gl.deleteTexture(pickFbo.tex); gl.deleteRenderbuffer(pickFbo.rb); }
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
      pickFbo = { fb, tex, rb };
      pickSize = [w, h];
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, pickFbo.fb);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    drawMeshes(pickProg, true);
    const px = new Uint8Array(4);
    const x = Math.round(((cx - rect.left) / rect.width) * w), y = Math.round((1 - (cy - rect.top) / rect.height) * h);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!px[0]) { select(null); return; }
    const key = regionKeys[px[0] - 1];
    const mesh = meshes.find((m) => m.id === px[1]);
    select({ kind: "region", key, side: mesh ? mesh.side : "mid" });
  }

  /* ---------------------------------------------------------------- start */
  function fallback(message) {
    root.classList.add("is-fallback");
    if (status && message) status.textContent = message;
    drawFlat();
  }
  function start() {
    wireControls();
    syncControls();
    setLegend();
    renderReadout();
    if (!gl || !GEO) { fallback(GEO ? "This browser cannot show 3D graphics (WebGL is off), so a picture and a flat electrode map are shown instead. The controls and data still work." : "The 3D model file did not load, so a picture is shown."); return; }
    try {
      buildMeshes();
      prog = program(VS, FS);
      pickProg = program(VS, PICK_FS);
      meshes.forEach(upload);
      rampTex = texture(rampPixels(RAMPS.eeg), 256);
    } catch (err) {
      fallback("The 3D view could not start on this device, so a picture and a flat electrode map are shown instead.");
      if (window.console) console.warn("Neuro-VISTA 3D:", err);
      return;
    }
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); fallback("The graphics card dropped the 3D view. Reload the page to restart it."); });
    root.classList.add("is-live");
    if (!reduceMotion) root.classList.add("is-playing");
    buildMarkers();
    buildLabels();
    wirePointer();
    setLegend();
    refreshData(false);
    new IntersectionObserver((entries) => {
      visible = entries[0].isIntersecting;
      if (visible && state.foldStart === null && state.fold === 0) state.foldStart = performance.now();
      if (visible) requestDraw();
    }, { threshold: [0, 0.3] }).observe(viewer);
    window.addEventListener("resize", requestDraw);
    const play = $("[data-play]");
    if (play) {
      play.setAttribute("aria-pressed", String(!reduceMotion));
      play.addEventListener("click", () => {
        const on = !root.classList.contains("is-playing");
        root.classList.toggle("is-playing", on);
        play.setAttribute("aria-pressed", String(on));
        play.textContent = on ? "Pause turning" : "Turn slowly";
        state.lastInteract = 0;
        requestDraw();
      });
      play.textContent = reduceMotion ? "Turn slowly" : "Pause turning";
    }
  }

  // build only when the section comes near the screen
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting) return;
      io.disconnect();
      start();
    }, { rootMargin: "400px 0px" });
    io.observe(root);
  } else {
    start();
  }
})();
