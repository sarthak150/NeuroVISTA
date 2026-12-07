/* Neuro-VISTA live test: the signal side.
   Reads EEG (EDF/EDF+, CSV, JSON) and S-parameters (Touchstone .sNp, JSON),
   takes live frames from the NV 01 over USB (Web Serial) or from a local app
   (WebSocket), and turns them into results:
   - EEG: relative band power per channel (Welch: 2 s Hann segments, half
     overlap), as a share of 1-45 Hz power, the measure of the published data;
     channel quality from amplitude and mains noise;
   - S-parameters: |Sij| at the operating frequency and each reflection's
     resonance, and their change since a baseline.
   Everything runs in this browser; nothing is uploaded. For research use:
   the results are not a diagnosis.

   Live frames are JSON, one per line (USB) or per message (WebSocket):
     {"type":"meta","fs":256,"channels":["Fp1","Fp2",...],"ports":8,"f0_ghz":3.5}
     {"type":"eeg","data":[[v_ch1, v_ch2, ...], ...]}          rows are samples, in microvolts
     {"type":"sparams","f_ghz":[3.3, ...],"mag_db":[[...], ...]} n*n rows (S11, S12, ... row by row), one value per frequency */
(function () {
  "use strict";

  const MONTAGE = ["Fp1", "Fpz", "Fp2", "F7", "F3", "Fz", "F4", "F8", "FCz", "T7", "C3", "Cz", "C4", "T8", "CPz", "P7", "P3", "Pz", "P4", "P8", "POz", "O1", "Oz", "O2"];
  const ALIASES = { T3: "T7", T4: "T8", T5: "P7", T6: "P8" };
  const BANDS = { delta: [1, 4], theta: [4, 8], alpha: [8, 13], beta: [13, 30] };
  const BUFFER_S = 12;
  const WINDOW_S = 8;

  function channelName(label) {
    const raw = String(label || "").trim();
    const clean = raw.replace(/^(EEG|EXG)\s*/i, "").replace(/[\s:_-]+(REF|A1|A2|M1|M2|LE|AVG|AR|CZ|REF\d*)$/i, "").trim();
    const pick = (s) => {
      const m = MONTAGE.find((x) => x.toLowerCase() === s.toLowerCase());
      if (m) return m;
      const a = Object.keys(ALIASES).find((x) => x.toLowerCase() === s.toLowerCase());
      return a ? ALIASES[a] : null;
    };
    const direct = pick(clean);
    if (direct) return direct;
    const m = raw.match(/(?:^|[^a-z])(Fp[12z]|FCz|CPz|POz|F[3478z]|C[34z]|T[345678]|P[3478z]|O[12z])(?![a-z0-9])/i);
    return m ? pick(m[1]) : null;
  }

  /* ------------------------------------------------------------- spectra */
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < half; k++) {
          const p = i + k, q = p + half;
          const br = re[q] * cr - im[q] * ci, bi = re[q] * ci + im[q] * cr;
          re[q] = re[p] - br; im[q] = im[p] - bi;
          re[p] += br; im[p] += bi;
          const t = cr * wr - ci * wi;
          ci = cr * wi + ci * wr;
          cr = t;
        }
      }
    }
  }
  const nextPow2 = (n) => 1 << Math.ceil(Math.log2(Math.max(2, n)));
  const hannCache = {};
  function hann(n) {
    if (!hannCache[n]) {
      const w = new Float64Array(n);
      for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
      hannCache[n] = w;
    }
    return hannCache[n];
  }
  // Features of one power spectrum (bins df Hz apart from 0 Hz): relative power
  // in each band as a share of the 1-45 Hz power, mains share, peak alpha
  // frequency, 90 % spectral edge, spectral entropy and the slowing ratio
  function spectrumFeatures(psd, df, nyq) {
    const sum = (lo, hi) => {
      let s = 0;
      for (let k = Math.ceil(lo / df); k < psd.length && k * df < Math.min(hi, nyq); k++) s += psd[k];
      return s;
    };
    const total = sum(1, 45);
    if (!(total > 0) || !isFinite(total)) return null;
    const out = {};
    Object.entries(BANDS).forEach(([b, [lo, hi]]) => { out[b] = sum(lo, hi) / total; });
    const mains = Math.max(sum(48, 52), sum(58, 62));
    out.mains = mains / (total + mains);
    // peak alpha frequency: largest bin in 7-13 Hz, refined with a parabola
    let kp = -1;
    for (let k = Math.ceil(7 / df); k < psd.length && k * df <= 13; k++) if (kp < 0 || psd[k] > psd[kp]) kp = k;
    if (kp > 0 && kp < psd.length - 1) {
      const a = psd[kp - 1], b = psd[kp], c = psd[kp + 1], den = a - 2 * b + c;
      out.paf = (kp + (den < 0 ? 0.5 * (a - c) / den : 0)) * df;
    } else out.paf = null;
    let acc = 0, sef = null, ent = 0, nb = 0;
    for (let k = Math.ceil(1 / df); k < psd.length && k * df < Math.min(45, nyq); k++) {
      acc += psd[k];
      if (sef === null && acc >= 0.9 * total) sef = k * df;
      const q = psd[k] / total;
      if (q > 0) ent -= q * Math.log(q);
      nb++;
    }
    out.sef90 = sef;
    out.entropy = nb > 1 ? ent / Math.log(nb) : null;
    out.slowing = (out.alpha + out.beta) > 1e-9 ? (out.delta + out.theta) / (out.alpha + out.beta) : null;
    out.hf = sum(30, 45) / total;
    return out;
  }
  // Welch: relative power in each band, as a share of the 1-45 Hz power
  function bandPowers(x, fs, maxSegments) {
    const seg = nextPow2(Math.round(fs * 2));
    if (!x || x.length < seg) return null;
    const hop = seg >> 1, win = hann(seg);
    const psd = new Float64Array((seg >> 1) + 1);
    const re = new Float64Array(seg), im = new Float64Array(seg);
    let count = 0;
    for (let start = x.length - seg; start >= 0 && count < (maxSegments || 400); start -= hop) {
      let mean = 0;
      for (let i = 0; i < seg; i++) mean += x[start + i];
      mean /= seg;
      for (let i = 0; i < seg; i++) { re[i] = (x[start + i] - mean) * win[i]; im[i] = 0; }
      fft(re, im);
      for (let k = 0; k < psd.length; k++) psd[k] += re[k] * re[k] + im[k] * im[k];
      count++;
    }
    const out = spectrumFeatures(psd, fs / seg, fs / 2);
    if (out) out.segments = count;
    return out;
  }
  // A spectrum sent by the headset (FFT already done on the board): f_hz and,
  // per channel, power (psd, µV²/Hz) or amplitude (mag, µV). Bins may be uneven:
  // they are resampled onto a 0.25 Hz grid.
  function fftFeatures(fHz, spec, isAmplitude) {
    const f = Array.from(fHz, Number), p = Array.from(spec, (v) => (isAmplitude ? Number(v) * Number(v) : Number(v)));
    if (f.length < 8 || f.length !== p.length || !f.every(isFinite) || !p.every(isFinite)) return null;
    const df = 0.25, top = Math.min(f[f.length - 1], 128);
    const n = Math.floor(top / df) + 1, psd = new Float64Array(n);
    let j = 0;
    for (let k = 0; k < n; k++) {
      const x = k * df;
      while (j < f.length - 2 && f[j + 1] < x) j++;
      if (x < f[0] || x > f[f.length - 1]) continue;
      const t = f[j + 1] > f[j] ? Math.min(1, Math.max(0, (x - f[j]) / (f[j + 1] - f[j]))) : 0;
      psd[k] = Math.max(0, p[j] + t * (p[j + 1] - p[j]));   // power is interpolated, amplitude squared first
    }
    return spectrumFeatures(psd, df, top);
  }
  function stats(x, from) {
    let s = 0, s2 = 0, n = 0;
    for (let i = from || 0; i < x.length; i++) { s += x[i]; s2 += x[i] * x[i]; n++; }
    if (!n) return { mean: 0, sd: 0 };
    const mean = s / n;
    return { mean, sd: Math.sqrt(Math.max(0, s2 / n - mean * mean)) };
  }
  function quality(sd, mains) {
    if (sd < 0.5) return { level: "flat", text: "Flat: check the electrode" };
    if (sd > 150) return { level: "noisy", text: "Very large signal: movement or a loose electrode" };
    if (mains > 0.5) return { level: "noisy", text: "Mostly mains noise" };
    return { level: "good", text: "Good" };
  }

  /* -------------------------------------------------------------- readers */
  function parseEDF(buf) {
    const u8 = new Uint8Array(buf);
    const str = (o, n) => { let s = ""; for (let i = o; i < o + n && i < u8.length; i++) s += String.fromCharCode(u8[i]); return s.trim(); };
    if (u8.length < 256 || str(0, 8) !== "0") throw new Error("This is not an EDF file.");
    const headerBytes = parseInt(str(184, 8), 10);
    let nRec = parseInt(str(236, 8), 10);
    const recDur = parseFloat(str(244, 8)) || 1;
    const ns = parseInt(str(252, 4), 10);
    let o = 256;
    const field = (len) => { const a = []; for (let i = 0; i < ns; i++) a.push(str(o + i * len, len)); o += ns * len; return a; };
    const labels = field(16); field(80); const dims = field(8);
    const pmin = field(8).map(Number), pmax = field(8).map(Number), dmin = field(8).map(Number), dmax = field(8).map(Number);
    field(80);
    const nsamp = field(8).map((v) => parseInt(v, 10));
    const recSamples = nsamp.reduce((a, b) => a + b, 0);
    if (!(nRec > 0)) nRec = Math.floor((u8.length - headerBytes) / (recSamples * 2));
    nRec = Math.min(nRec, Math.floor((u8.length - headerBytes) / (recSamples * 2)));
    const off = [];
    nsamp.reduce((acc, n) => { off.push(acc); return acc + n; }, 0);
    const dv = new DataView(buf, headerBytes);
    const channels = [];
    for (let s = 0; s < ns; s++) {
      if (/annotation/i.test(labels[s])) continue;
      const name = channelName(labels[s]);
      if (!name || channels.some((c) => c.name === name)) continue;
      const scale = (pmax[s] - pmin[s]) / ((dmax[s] - dmin[s]) || 1);
      const unit = /^mV$/i.test(dims[s]) ? 1000 : /^V$/i.test(dims[s]) ? 1e6 : /^nV$/i.test(dims[s]) ? 1e-3 : 1;
      const n = nsamp[s];
      const data = new Float32Array(nRec * n);
      for (let r = 0; r < nRec; r++) {
        const base = r * recSamples * 2 + off[s] * 2;
        for (let k = 0; k < n; k++) data[r * n + k] = ((dv.getInt16(base + k * 2, true) - dmin[s]) * scale + pmin[s]) * unit;
      }
      channels.push({ name, fs: n / recDur, data });
    }
    if (!channels.length) throw new Error("No EEG channel in the file has a 10–20 name.");
    return { kind: "eeg", format: "EDF", channels, seconds: nRec * recDur };
  }

  function parseCSV(text, fsHint) {
    const lines = text.split(/\r?\n/);
    let fs = fsHint || null;
    lines.forEach((l) => {
      const m = /^\s*[#%]/.test(l) && l.match(/(?:fs|sampling[\s_-]?rate|srate)\s*[=:]\s*([\d.]+)/i);
      if (m) fs = parseFloat(m[1]);
    });
    const rows = lines.filter((l) => l.trim() && !/^\s*[#%]/.test(l));
    if (rows.length < 3) throw new Error("The file has too few rows.");
    const sep = rows[0].includes("\t") ? "\t" : rows[0].includes(";") ? ";" : ",";
    const head = rows[0].split(sep).map((h) => h.trim().replace(/^"|"$/g, ""));
    const timeCol = head.findIndex((h) => /^(t|time|timestamp|seconds|time_s|time \(s\)|time_ms|time \(ms\))$/i.test(h));
    const ms = timeCol >= 0 && /ms/i.test(head[timeCol]);
    const cols = head.map((h, i) => ({ i, name: i === timeCol ? null : channelName(h) })).filter((c, k, all) => c.name && all.findIndex((d) => d.name === c.name) === k);
    if (!cols.length) throw new Error("No column has a 10–20 channel name, such as Fp1 or O2.");
    const n = rows.length - 1;
    const data = cols.map(() => new Float32Array(n));
    const times = timeCol >= 0 ? new Float64Array(n) : null;
    for (let r = 1; r <= n; r++) {
      const parts = rows[r].split(sep);
      cols.forEach((c, k) => { data[k][r - 1] = parseFloat(parts[c.i]) || 0; });
      if (times) times[r - 1] = parseFloat(parts[timeCol]) * (ms ? 0.001 : 1);
    }
    if (times && n > 3) {
      const d = [];
      for (let i = 1; i < Math.min(n, 2000); i++) d.push(times[i] - times[i - 1]);
      d.sort((a, b) => a - b);
      const dt = d[d.length >> 1];
      if (dt > 0) fs = 1 / dt;
      if (Math.abs(fs - Math.round(fs)) < 0.05) fs = Math.round(fs);
    }
    if (!fs) throw new Error("The file does not give its sampling rate. Add a time column, or a first line such as “# fs=256”.");
    return { kind: "eeg", format: "CSV", channels: cols.map((c, k) => ({ name: c.name, fs, data: data[k] })), seconds: n / fs };
  }

  function parseTouchstone(text, ports) {
    let unit = 1e9, fmt = "MA", n = ports;
    const nums = [];
    text.split(/\r?\n/).forEach((raw) => {
      const line = raw.replace(/!.*$/, "").trim();
      if (!line) return;
      if (line[0] === "#") {
        line.slice(1).trim().toUpperCase().split(/\s+/).forEach((w) => {
          if (w in { HZ: 1, KHZ: 1, MHZ: 1, GHZ: 1 }) unit = { HZ: 1, KHZ: 1e3, MHZ: 1e6, GHZ: 1e9 }[w];
          if (w === "MA" || w === "DB" || w === "RI") fmt = w;
        });
        return;
      }
      if (line[0] === "[") {
        const m = line.match(/\[Number of Ports\]\s*(\d+)/i);
        if (m) n = Number(m[1]);
        return;
      }
      line.split(/[\s,]+/).forEach((v) => { if (v) nums.push(parseFloat(v)); });
    });
    if (!n) throw new Error("The number of ports is unknown: name the file .s8p (8 ports), .s4p and so on.");
    const per = 1 + 2 * n * n;
    if (!nums.length || nums.length % per) throw new Error(`The numbers do not fit a ${n}-port Touchstone file.`);
    const F = nums.length / per;
    const f = new Float64Array(F);
    const mag = Array.from({ length: n * n }, () => new Float32Array(F));
    for (let k = 0; k < F; k++) {
      const o = k * per;
      f[k] = (nums[o] * unit) / 1e9;
      for (let e = 0; e < n * n; e++) {
        // two-port files list S11 S21 S12 S22; larger ones go row by row
        const i = n === 2 ? e % 2 : Math.floor(e / n), j = n === 2 ? Math.floor(e / 2) : e % n;
        const a = nums[o + 1 + 2 * e], b = nums[o + 2 + 2 * e];
        mag[i * n + j][k] = fmt === "DB" ? a : fmt === "MA" ? 20 * Math.log10(Math.max(Math.abs(a), 1e-12)) : 10 * Math.log10(Math.max(a * a + b * b, 1e-24));
      }
    }
    return { kind: "sparams", format: "Touchstone", f, n, mag };
  }

  function parseJSON(text) {
    const j = JSON.parse(text);
    if (j.eeg && typeof j.eeg === "object" && !Array.isArray(j.eeg)) return { kind: "bandpower", eeg: j.eeg };
    if (j.mag_db && j.f_ghz) return sparamsFrame(j);
    if (Array.isArray(j.f_hz) && (Array.isArray(j.psd) || Array.isArray(j.mag))) return { kind: "eegfft", format: "FFT", msg: j };
    const fs = Number(j.fs || j.sampling_rate);
    const names = j.channels || j.labels;
    if (fs && Array.isArray(names)) {
      let cols = j.data;
      if (!cols && Array.isArray(j.samples)) cols = names.map((_, c) => j.samples.map((row) => row[c]));
      if (Array.isArray(cols)) {
        const channels = [];
        names.forEach((nm, c) => {
          const name = channelName(nm);
          if (name && cols[c] && !channels.some((x) => x.name === name)) channels.push({ name, fs, data: Float32Array.from(cols[c]) });
        });
        if (channels.length) return { kind: "eeg", format: "JSON", channels, seconds: channels[0].data.length / fs };
      }
    }
    throw new Error("The JSON file is neither EEG (fs, channels, data), EEG spectra (f_hz, channels, psd) nor S-parameters (f_ghz, mag_db).");
  }
  function sparamsFrame(j) {
    const f = Float64Array.from(j.f_ghz);
    const rows = j.mag_db;
    const n = Math.round(Math.sqrt(rows.length));
    if (n * n !== rows.length) throw new Error("mag_db needs n × n rows, one for each Sij.");
    return { kind: "sparams", format: "JSON", f, n, mag: rows.map((r) => Float32Array.from(Array.isArray(r) ? r : [r])) };
  }

  async function readFile(file) {
    const name = file.name.toLowerCase();
    if (/\.(edf|bdf)$/.test(name)) {
      if (/\.bdf$/.test(name)) throw new Error("BDF (24-bit) files are not read yet; export EDF instead.");
      return parseEDF(await file.arrayBuffer());
    }
    const text = await file.text();
    const sn = name.match(/\.s(\d+)p$/);
    if (sn) return parseTouchstone(text, Number(sn[1]));
    if (/\.json$/.test(name)) return parseJSON(text);
    if (/^\s*[!#]/.test(text) && /#\s*(hz|khz|mhz|ghz)/i.test(text)) return parseTouchstone(text, 8);
    return parseCSV(text);
  }

  /* --------------------------------------------------------- S-parameters */
  function nearestIndex(f, f0) {
    let best = 0;
    for (let k = 1; k < f.length; k++) if (Math.abs(f[k] - f0) < Math.abs(f[best] - f0)) best = k;
    return best;
  }
  // frequency of the deepest dip, refined with a parabola through its neighbours
  function resonance(f, m) {
    if (f.length < 5) return null;
    let k = 0;
    for (let i = 1; i < m.length; i++) if (m[i] < m[k]) k = i;
    if (k === 0 || k === m.length - 1) return null;
    const a = m[k - 1], b = m[k], c = m[k + 1];
    const den = a - 2 * b + c;
    const x = den > 0 ? 0.5 * (a - c) / den : 0;
    return f[k] + x * (f[k + 1] - f[k - 1]) / 2;
  }
  function rfFeatures(frame, f0) {
    const k0 = nearestIndex(frame.f, f0);
    const n = frame.n;
    const at = new Float32Array(n * n);
    for (let e = 0; e < n * n; e++) at[e] = frame.mag[e][k0];
    const res = [];
    for (let i = 0; i < n; i++) res.push(resonance(frame.f, frame.mag[i * n + i]));
    return { n, f0: frame.f[k0], at, res, f: frame.f, mag: frame.mag, sweep: frame.f.length > 4 };
  }

  /* -------------------------------------------------------------- session */
  function Session(onUpdate) {
    this.onUpdate = onUpdate || (() => {});
    this.reset();
  }
  Session.prototype.reset = function () {
    this.fs = null;
    this.order = [];          // montage name for each incoming column, or null
    this.buffers = {};        // name -> {data: Float32Array ring, at, filled}
    this.samples = 0;
    this.eeg = null;          // latest results per channel
    this.rf = null;           // latest S-parameter features
    this.baseline = null;
    this.history = [];        // the latest S-parameter frames (for averaging and noise estimates)
    this.baseFrames = [];     // the baseline frame and up to 3 frames right after it
    this.seq = 0;
    this.eegBaseline = null;
    this.f0 = 3.5;
    this.lastS = null;
    this.sFrames = 0;
    this.file = null;
    this.updated = 0;
    this.dirty = false;
  };
  Session.prototype.meta = function (m) {
    if (m.fs) this.fs = Number(m.fs);
    if (Array.isArray(m.channels)) this.order = m.channels.map(channelName);
    if (m.f0_ghz) this.f0 = Number(m.f0_ghz);
    this.buffers = {};
    const size = Math.round((this.fs || 256) * BUFFER_S);
    this.order.forEach((name) => { if (name) this.buffers[name] = { data: new Float32Array(size), at: 0, filled: 0 }; });
  };
  Session.prototype.pushRows = function (rows) {
    if (!this.fs || !this.order.length) return;
    rows.forEach((row) => {
      for (let c = 0; c < this.order.length; c++) {
        const b = this.buffers[this.order[c]];
        if (!b) continue;
        b.data[b.at] = Number(row[c]) || 0;
        b.at = (b.at + 1) % b.data.length;
        if (b.filled < b.data.length) b.filled++;
      }
    });
    this.samples += rows.length;
    this.dirty = true;
  };
  Session.prototype.latest = function (name, seconds) {
    const b = this.buffers[name];
    if (!b || !this.fs) return null;
    const n = Math.min(b.filled, Math.round(seconds * this.fs));
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = b.data[(b.at - n + i + b.data.length) % b.data.length];
    return out;
  };
  Session.prototype.computeEEG = function () {
    if (!this.fs || !this.samples) return;
    const per = {};
    Object.keys(this.buffers).forEach((name) => {
      const x = this.latest(name, WINDOW_S);
      if (!x || x.length < this.fs * 2) return;
      const p = bandPowers(x, this.fs);
      const st = stats(x, Math.max(0, x.length - Math.round(this.fs * 2)));
      if (!p) { per[name] = { quality: quality(st.sd, 0), rms: st.sd }; return; }
      per[name] = Object.assign(p, { quality: quality(st.sd, p.mains), rms: st.sd });
    });
    this.eeg = { per, fs: this.fs, seconds: Math.min(WINDOW_S, this.samples / this.fs), live: true };
    this.updated = Date.now();
    this.dirty = false;
  };
  Session.prototype.analyseRecording = function (rec) {
    const per = {};
    rec.channels.forEach((c) => {
      const p = bandPowers(c.data, c.fs);
      const st = stats(c.data);
      per[c.name] = p ? Object.assign(p, { quality: quality(st.sd, p.mains), rms: st.sd }) : { quality: quality(st.sd, 0), rms: st.sd };
    });
    this.fs = rec.channels[0].fs;
    // keep the last seconds for the trace view
    this.order = rec.channels.map((c) => c.name);
    this.buffers = {};
    rec.channels.forEach((c) => {
      const size = Math.round(c.fs * BUFFER_S);
      const data = new Float32Array(size);
      const take = Math.min(size, c.data.length);
      data.set(c.data.subarray(c.data.length - take));
      this.buffers[c.name] = { data, at: take % size, filled: take };
    });
    this.samples = Math.round(rec.seconds * this.fs);
    this.eeg = { per, fs: this.fs, seconds: rec.seconds, live: false, format: rec.format };
    this.updated = Date.now();
  };
  Session.prototype.pushS = function (frame) {
    const feat = rfFeatures(frame, this.f0);
    feat.seq = ++this.seq;
    if (!this.baseline || this.baseline.n !== feat.n) { this.baseline = feat; this.baseFrames = [feat]; this.history = []; }
    else if (this.baseFrames.length < 4 && this.baseFrames[this.baseFrames.length - 1].seq === feat.seq - 1 && feat.n === this.baseline.n) this.baseFrames.push(feat);
    this.rf = feat;
    this.history.push(feat);
    if (this.history.length > 16) this.history.shift();
    this.sFrames++;
    this.updated = Date.now();
  };
  Session.prototype.setBaseline = function () {
    if (this.rf) { this.baseline = this.rf; this.baseFrames = [this.rf]; this.history = [this.rf]; }
    if (this.eeg) this.eegBaseline = JSON.parse(JSON.stringify(this.eeg.per));
  };
  // one spectrum message: {"type":"eeg_fft","f_hz":[…],"channels":[…],"psd":[[…],…]} (or "mag")
  Session.prototype.pushFFT = function (msg) {
    const names = (Array.isArray(msg.channels) ? msg.channels : this.order).map(channelName);
    const rows = Array.isArray(msg.psd) ? msg.psd : msg.mag;
    if (!Array.isArray(msg.f_hz) || !Array.isArray(rows)) return;
    const per = {};
    rows.forEach((row, c) => {
      const name = names[c];
      if (!name || !Array.isArray(row) || per[name]) return;
      const p = fftFeatures(msg.f_hz, row, !Array.isArray(msg.psd));
      if (!p) { per[name] = { quality: quality(0, 0), rms: null }; return; }
      let tot = 0;
      for (let k = 0; k < row.length; k++) if (msg.f_hz[k] >= 1 && msg.f_hz[k] <= 45) tot += Math.max(0, Number(row[k]) || 0) * (Array.isArray(msg.psd) ? 1 : Number(row[k]) || 0);
      const flat = !(tot > 1e-12);
      per[name] = Object.assign(p, { quality: flat ? quality(0, 0) : quality(10, p.mains), rms: null });
    });
    if (!Object.keys(per).length) return;
    this.eeg = { per, fs: this.fs, seconds: Number(msg.seconds) || null, live: true, format: "FFT" };
    this.updated = Date.now();
    this.dirty = false;
    this.fftFrames = (this.fftFrames || 0) + 1;
  };
  Session.prototype.handle = function (msg) {
    if (!msg || typeof msg !== "object") return;
    const type = msg.type || (msg.mag_db ? "sparams" : msg.psd || (msg.f_hz && msg.mag) ? "eeg_fft" : msg.data ? "eeg" : null);
    if (type === "meta") this.meta(msg);
    else if (type === "eeg") {
      if (!this.order.length && Array.isArray(msg.channels)) this.meta({ fs: msg.fs || this.fs, channels: msg.channels });
      if (msg.fs && !this.fs) this.meta({ fs: msg.fs, channels: msg.channels || this.order });
      if (Array.isArray(msg.data)) this.pushRows(msg.data);
    } else if (type === "sparams") this.pushS(sparamsFrame(msg));
    else if (type === "eeg_fft" || type === "eeg_psd") this.pushFFT(msg);
    else if (type === "marker" && typeof msg.task === "string") {   // {"type":"marker","task":"rest_eo"} from the headset app
      this.task = msg.task.slice(0, 40);
      this.markers = (this.markers || []).concat([{ t: Date.now(), task: this.task }]).slice(-200);
    }
  };

  /* ---------------------------------------------------------- live links */
  function lineReader(onMessage, onError) {
    let buf = "";
    return (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        try { onMessage(JSON.parse(line)); } catch (e) { onError("A line from the device was not valid JSON."); }
      }
      if (buf.length > 1e6) buf = "";
    };
  }
  // USB serial link to the NV 01. If the device drops (cable bumped, board reset),
  // the same port, which the browser has already allowed, is reopened by itself.
  async function openSerial(onMessage, onState, baudRate) {
    if (!("serial" in navigator)) throw new Error("This browser cannot open USB serial devices. Use Chrome or Edge on a computer, or connect through the local app.");
    const port = await navigator.serial.requestPort();
    let stopped = false, reader = null, piped = null, tries = 0;
    const feed = lineReader(onMessage, (m) => onState("warn", m));
    const open = async () => {
      await port.open({ baudRate: baudRate || 115200 });
      const decoder = new TextDecoderStream();
      piped = port.readable.pipeTo(decoder.writable).catch(() => {});
      reader = decoder.readable.getReader();
    };
    const loop = async () => {
      for (;;) {
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done || stopped) break;
            tries = 0;
            feed(value);
          }
        } catch (e) { /* dropped */ }
        if (stopped) return;
        try { await reader.cancel(); } catch (e) { /* closed */ }
        try { await piped; } catch (e) { /* closed */ }
        try { await port.close(); } catch (e) { /* closed */ }
        if (tries >= 6) { onState("error", "The USB connection dropped and could not be reopened. Reconnect the NV 01."); return; }
        const wait = Math.min(15, Math.pow(2, tries++));
        onState("warn", `The USB connection dropped; reopening in ${wait} s…`);
        await new Promise((r) => setTimeout(r, wait * 1000));
        if (stopped) return;
        try { await open(); onState("open", "NV 01 reconnected over USB."); } catch (e) { /* try again */ }
      }
    };
    await open();
    onState("open", "NV 01 connected over USB.");
    loop();
    return {
      async stop() {
        stopped = true;
        try { await reader.cancel(); } catch (e) { /* already closed */ }
        try { await piped; } catch (e) { /* closed */ }
        try { await port.close(); } catch (e) { /* already closed */ }
      },
    };
  }
  // A WebSocket link that reconnects by itself (1, 2, 4 … 15 s apart) when the
  // app drops it, until stop() is called.
  function openSocket(url, onMessage, onState) {
    let ws = null, stopped = false, tries = 0, timer = null, everOpen = false;
    const feed = lineReader(onMessage, (m) => onState("warn", m));
    const connect = () => {
      if (stopped) return;
      try { ws = new WebSocket(url); } catch (e) { onState("error", `Could not reach the app at ${url}.`); return; }
      ws.onopen = () => { tries = 0; everOpen = true; onState("open", `Connected to ${url}.`); };
      ws.onmessage = (e) => { if (typeof e.data === "string") feed(e.data.endsWith("\n") ? e.data : e.data + "\n"); };
      ws.onerror = () => {};
      ws.onclose = () => {
        if (stopped) return;
        if (!everOpen && tries >= 2) { onState("error", `Could not reach the app at ${url}.`); return; }
        const wait = Math.min(15, Math.pow(2, tries++));
        onState("warn", `The app closed the connection; reconnecting in ${wait} s…`);
        timer = setTimeout(connect, wait * 1000);
      };
    };
    connect();
    return { stop() { stopped = true; clearTimeout(timer); try { if (ws) ws.close(); } catch (e) { /* closed */ } }, reconnecting: () => !!timer };
  }

  /* --------------------------------------------------------- demo signals */
  // Synthetic signals to try the live test without a device: slowed EEG
  // (more theta, less alpha at the back) and eight resonances near 3.5 GHz, two
  // of which drift. They are made up and say nothing about any person.
  function openDemo(onMessage, onState, antennaPos, rfSource) {
    const fs = 256;
    const ch = MONTAGE;
    let n = 0;
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const gauss = () => { let s = 0; for (let i = 0; i < 6; i++) s += rnd(); return s - 3; };
    const par = ch.map((c) => {
      const back = /^(O|P|POz|CPz)/.test(c) ? 1 : 0, front = /^(Fp|F)/.test(c) ? 1 : 0;
      return {
        a: 10 - 4 * back, t: 9 + 3 * front, d: 12 + 2 * front, b: 3,
        fa: 9.2 + rnd() * 0.6, ft: 5.5 + rnd(), fd: 2 + rnd(), fb: 18 + rnd() * 4,
        pa: rnd() * 6.28, pt: rnd() * 6.28, pd: rnd() * 6.28, pb: rnd() * 6.28, brown: 0,
      };
    });
    onMessage({ type: "meta", fs, channels: ch, ports: 8, f0_ghz: 3.5 });
    const F = Array.from({ length: 41 }, (_, i) => 3.3 + i * 0.01);
    const pos = antennaPos || [];
    const t0 = Date.now();
    const sweep = () => {
      const t = (Date.now() - t0) / 1000;
      if (typeof rfSource === "function") {
        try { const m = rfSource(t); if (m) { onMessage(m); return; } } catch (e) { /* fall back to the simple demo */ }
      }
      const drift = Math.min(1, t / 40);
      const f0 = [3.5, 3.503 + 0.012 * drift, 3.498, 3.501 + 0.01 * drift, 3.502, 3.497, 3.499, 3.501];
      const mag = [];
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
        if (i === j) {
          const depth = 24 - (i === 1 || i === 3 ? 4 * drift : 0);
          mag.push(F.map((f) => -1.5 - depth / (1 + Math.pow((f - f0[i]) / 0.045, 2)) + gauss() * 0.08));
        } else {
          const d = pos[i] && pos[j] ? Math.hypot(pos[i][0] - pos[j][0], pos[i][1] - pos[j][1], pos[i][2] - pos[j][2]) : 120;
          const temporal = (i === 1 || i === 3 || j === 1 || j === 3) ? -1.5 * drift : 0;
          mag.push(F.map(() => -18 - 0.13 * d + temporal + gauss() * 0.1));
        }
      }
      onMessage({ type: "sparams", f_ghz: F, mag_db: mag });
    };
    const tick = () => {
      const rows = [];
      for (let k = 0; k < 32; k++, n++) {
        const t = n / fs;
        rows.push(par.map((p) => {
          p.brown = 0.995 * p.brown + gauss() * 1.2;
          return p.a * Math.sin(2 * Math.PI * p.fa * t + p.pa) + p.t * Math.sin(2 * Math.PI * p.ft * t + p.pt)
            + p.d * Math.sin(2 * Math.PI * p.fd * t + p.pd) + p.b * Math.sin(2 * Math.PI * p.fb * t + p.pb) + p.brown + gauss() * 2;
        }));
      }
      onMessage({ type: "eeg", data: rows });
    };
    const eegTimer = setInterval(tick, 125);
    const sTimer = setInterval(sweep, 1000);
    sweep();
    onState("open", "Demo signals: synthetic EEG and S-parameters, not a person.");
    return { stop() { clearInterval(eegTimer); clearInterval(sTimer); } };
  }

  window.NV_LIVE = {
    MONTAGE, BANDS, channelName, bandPowers, spectrumFeatures, fftFeatures, fft, readFile, parseEDF, parseCSV, parseTouchstone, parseJSON,
    rfFeatures, resonance, Session, openSerial, openSocket, openDemo,
    canSerial: typeof navigator !== "undefined" && "serial" in navigator,
  };
})();
