/**
 * AU (owner, 2026-12-12: "music is super screechy and annoying"): measuring a finished mix, for the tests and the
 * audio notes in tests/BUGS.md. Plain JavaScript, so it runs in node.
 *
 * - peak, and how many samples sit at the master's safety clip (±0.95);
 * - loudness: RMS (dBFS) and integrated loudness in LUFS, K-weighted and gated as ITU-R BS.1770-4 says (400 ms blocks,
 *   75 % overlap, the −70 LUFS absolute and −10 LU relative gates; the K filter is designed for the track's own sample
 *   rate by the bilinear transform, as libebur128 does);
 * - the loudest 3-second stretch over the whole (a loudness jump inside the track);
 * - crest factor (peak over RMS, dB);
 * - the spectrum, from 2048-point Hann-windowed FFTs of the mono sum: centroid (Hz), and the share of the energy above
 *   3 kHz, above 6 kHz and below 150 Hz.
 */

/**
 * The regression limits on how shrill a finished tune or stinger may be (src/music/mix-levels.test.ts and the library
 * tests): at most this share of the sound above 3 kHz (before AU: 5.3% on average, up to 39% for a bell tune and 38%
 * for a stinger) and above 6 kHz (before: 2.4% on average, up to 24%). The master aims at 5% above 3 kHz.
 */
export const HI3K_MAX = 0.085;
export const HI6K_MAX = 0.04;

export interface MixMeasure {
  peak: number;
  /** Samples at the master's safety clip (|x| ≥ 0.9499). */
  clips: number;
  rmsDb: number;
  /** Integrated loudness, LUFS (BS.1770-4). */
  lufs: number;
  /** The loudest 3 s window (short-term loudness) minus the integrated loudness, LU. */
  jump: number;
  /** Peak over RMS, dB. */
  crestDb: number;
  /** Spectral centroid of the mono sum, Hz. */
  centroid: number;
  /** Share (0 … 1) of the energy above 3 kHz, above 6 kHz and below 150 Hz. */
  hi3k: number;
  hi6k: number;
  low: number;
}

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** The two stages of the BS.1770 K-weighting filter at sample rate `sr`. */
export function kWeighting(sr: number): [Biquad, Biquad] {
  // Stage 1: the head's high shelf (+4 dB above about 1.7 kHz).
  let f0 = 1681.974450955533;
  const G = 3.999843853973347;
  let Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / sr);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const shelf: Biquad = {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  };
  // Stage 2: the RLB high-pass (about 38 Hz).
  f0 = 38.13547087602444;
  Q = 0.5003270373238773;
  K = Math.tan((Math.PI * f0) / sr);
  a0 = 1 + K / Q + K * K;
  const hp: Biquad = { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 };
  return [shelf, hp];
}

function runBiquad(x: Float32Array, f: Biquad): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = f.b0 * x[i] + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

/** Mean square of each 400 ms block (75 % overlap), both channels K-weighted and summed. */
function blockPowers(L: Float32Array, R: Float32Array, sr: number, blockS = 0.4): number[] {
  const [s, h] = kWeighting(sr);
  const kl = runBiquad(runBiquad(L, s), h);
  const kr = runBiquad(runBiquad(R, s), h);
  const block = Math.max(1, Math.round(blockS * sr));
  const hop = Math.max(1, Math.round(block / 4));
  // Running sums, so each block is O(1).
  const cum = new Float64Array(L.length + 1);
  for (let i = 0; i < L.length; i++) cum[i + 1] = cum[i] + kl[i] * kl[i] + kr[i] * kr[i];
  const out: number[] = [];
  if (L.length < block) {
    out.push(cum[L.length] / Math.max(1, L.length));
    return out;
  }
  for (let i = 0; i + block <= L.length; i += hop) out.push((cum[i + block] - cum[i]) / block);
  return out;
}

const lufsOf = (ms: number) => -0.691 + 10 * Math.log10(Math.max(1e-12, ms));

/** Integrated loudness (LUFS) of a stereo signal, BS.1770-4 gating. */
export function integratedLufs(L: Float32Array, R: Float32Array, sr: number): number {
  const p = blockPowers(L, R, sr).filter((ms) => lufsOf(ms) > -70);
  if (p.length === 0) return -70;
  const absMean = p.reduce((a, b) => a + b, 0) / p.length;
  const rel = lufsOf(absMean) - 10;
  const q = p.filter((ms) => lufsOf(ms) > rel);
  if (q.length === 0) return lufsOf(absMean);
  return lufsOf(q.reduce((a, b) => a + b, 0) / q.length);
}

/** The loudest 3-second (short-term) loudness, LUFS. `blockS` 0.4: the loudest momentary loudness (a sound effect's). */
export function maxShortTermLufs(L: Float32Array, R: Float32Array, sr: number, blockS = 3): number {
  const p = blockPowers(L, R, sr, blockS);
  let m = 0;
  for (const x of p) if (x > m) m = x;
  return lufsOf(m);
}

/** In-place radix-2 FFT of (re, im), length a power of two. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/** The average power spectrum of the mono sum (bin k is k × sr / size Hz), a window every `hop` samples. */
export function powerSpectrum(L: Float32Array, R: Float32Array, size = 2048, hop = size / 2): Float64Array {
  const N = size;
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const acc = new Float64Array(N / 2 + 1);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const n = L.length;
  for (let s = 0; s + N <= Math.max(n, N); s += hop) {
    for (let i = 0; i < N; i++) {
      const j = s + i;
      re[i] = j < n ? 0.5 * (L[j] + R[j]) * win[i] : 0;
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k <= N / 2; k++) acc[k] += re[k] * re[k] + im[k] * im[k];
  }
  return acc;
}

/** Centroid and band shares of a power spectrum. */
export function spectralShape(P: Float64Array, sr: number, size = 2048): { centroid: number; hi3k: number; hi6k: number; low: number } {
  const df = sr / size;
  let tot = 0;
  let fw = 0;
  let h3 = 0;
  let h6 = 0;
  let lo = 0;
  for (let k = 1; k < P.length; k++) {
    const f = k * df;
    if (f < 20) continue;
    const p = P[k];
    tot += p;
    fw += f * p;
    if (f >= 3000) h3 += p;
    if (f >= 6000) h6 += p;
    if (f < 150) lo += p;
  }
  if (tot <= 0) return { centroid: 0, hi3k: 0, hi6k: 0, low: 0 };
  return { centroid: fw / tot, hi3k: h3 / tot, hi6k: h6 / tot, low: lo / tot };
}

/** Everything about one finished mix. */
export function measureMix(L: Float32Array, R: Float32Array, sr: number): MixMeasure {
  let peak = 0;
  let clips = 0;
  let s2 = 0;
  for (let i = 0; i < L.length; i++) {
    const a = Math.abs(L[i]);
    const b = Math.abs(R[i]);
    const m = a > b ? a : b;
    if (m > peak) peak = m;
    if (a >= 0.9499) clips++;
    if (b >= 0.9499) clips++;
    s2 += L[i] * L[i] + R[i] * R[i];
  }
  const rms = Math.sqrt(s2 / Math.max(1, 2 * L.length));
  const lufs = integratedLufs(L, R, sr);
  const st = L.length >= 3 * sr ? maxShortTermLufs(L, R, sr) : lufs;
  const shape = spectralShape(powerSpectrum(L, R), sr);
  return {
    peak,
    clips,
    rmsDb: 20 * Math.log10(Math.max(1e-9, rms)),
    lufs,
    jump: st - lufs,
    crestDb: 20 * Math.log10(Math.max(1e-9, peak) / Math.max(1e-9, rms)),
    ...shape,
  };
}
