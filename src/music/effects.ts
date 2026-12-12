/**
 * Effects for the whole mix: echo, reverb, and the master bus (DC filter,
 * gentle compressor, loudness, limiter).
 *
 * Seamless loops: with `loop` on, every effect treats the track as a circle.
 * Echo and reverb tails that run past the end are added back onto the start,
 * and the compressor and limiter are "warmed up" on the end of the track
 * before they process the start, so the join sounds like any other moment.
 */

import { powerSpectrum, spectralShape } from './measure';

const TAU = Math.PI * 2;

/**
 * Ping-pong echo. Reads the mono `send`, adds echoes into L/R (and a little
 * into `revSend`, so echoes get reverb too).
 */
export function pingPong(
  send: Float32Array,
  L: Float32Array,
  R: Float32Array,
  revSend: Float32Array | null,
  n: number,
  sr: number,
  delaySeconds: number,
  feedback: number,
  mix: number,
  loop: boolean,
): void {
  const D = Math.max(1, Math.round(delaySeconds * sr));
  const fb = Math.min(0.85, Math.max(0, feedback));
  // Run until the echoes have died away (−60 dB), at most 10 s.
  const repeats = fb > 0.001 ? Math.log(0.001) / Math.log(fb) : 1;
  const tail = Math.min(Math.round(10 * sr), Math.round(2 * D * (repeats + 1)));
  const total = n + (loop ? tail : 0);
  const dl = new Float32Array(D);
  const dr = new Float32Array(D);
  const damp = 1 - Math.exp((-TAU * 4500) / sr);
  let lp = 0;
  let idx = 0;
  const fadeFrom = total - Math.round(tail * 0.2);
  for (let i = 0; i < total; i++) {
    const x = i < n ? send[i] : 0;
    const yl = dl[idx];
    const yr = dr[idx];
    lp += damp * (yr - lp);
    dl[idx] = x + fb * lp;
    dr[idx] = yl;
    idx++;
    if (idx === D) idx = 0;
    let g = mix;
    if (loop && i > fadeFrom) g *= (total - i) / (total - fadeFrom);
    const j = i < n ? i : (i - n) % n;
    L[j] += g * yl;
    R[j] += g * yr;
    if (revSend) revSend[j] += 0.3 * g * (yl + yr);
  }
}

/** Base delay-line lengths (samples at 44.1 kHz) for the reverb's 8 lines. */
const FDN_LEN = [1123, 1327, 1523, 1801, 2063, 2333, 2621, 2903];
const DIFFUSE_LEN = [142, 107, 379, 277];

/**
 * Reverb: a feedback delay network (8 lines mixed by a Hadamard matrix) after
 * four diffusing all-passes. Runs at half rate above 30 kHz (the tail is dark
 * anyway), which halves its cost. Process it in chunks with `process`, so a
 * long render can pause between chunks.
 *
 * `size` 0 … 1 (room to hall), `rt60` seconds to fade by 60 dB, `damp` 0 … 1
 * (bright to dark), `mix` output level.
 */
export class Reverb {
  /** Internal samples to process in all (the track plus its tail when looping). */
  readonly total: number;
  private readonly ds: number;
  private readonly lens: number[];
  private readonly lines: Float32Array[];
  private readonly pos = new Int32Array(8);
  private readonly gains: Float32Array;
  private readonly lpState = new Float32Array(8);
  private readonly dampA: number;
  private readonly diff: Float32Array[];
  private readonly dpos = new Int32Array(4);
  private readonly pre: Float32Array;
  private ppos = 0;
  private readonly totalFull: number;
  private readonly fadeFrom: number;
  private readonly outGain: number;
  private readonly v = new Float32Array(8);
  private prevL = 0;
  private prevR = 0;
  private readonly n: number;
  private readonly loop: boolean;

  constructor(n: number, sr: number, size: number, rt60: number, damp: number, mix: number, loop: boolean) {
    this.n = n;
    this.loop = loop;
    const ds = (this.ds = sr > 30000 ? 2 : 1);
    const rate = sr / ds;
    const scale = (rate / 44100) * (0.45 + 0.9 * size);
    this.lens = FDN_LEN.map((l) => Math.max(8, Math.round(l * scale)));
    this.lines = this.lens.map((l) => new Float32Array(l));
    this.gains = new Float32Array(this.lens.map((l) => Math.pow(10, (-3 * l) / (rt60 * rate))));
    this.dampA = 1 - Math.exp((-TAU * (9500 - 7500 * damp)) / rate);
    this.diff = DIFFUSE_LEN.map((l) => new Float32Array(Math.max(4, Math.round((l * rate) / 44100))));
    this.pre = new Float32Array(Math.max(1, Math.round(0.018 * rate)));
    const tailFull = Math.min(Math.round(rt60 * 1.1 * sr), Math.round(12 * sr));
    this.totalFull = n + (loop ? tailFull : 0);
    this.total = Math.ceil(this.totalFull / ds);
    this.fadeFrom = this.total - Math.round((tailFull / ds) * 0.15);
    this.outGain = mix * 0.35;
  }

  /** Process internal samples [from, to): read `send`, add the reverb into L/R. */
  process(send: Float32Array, L: Float32Array, R: Float32Array, from: number, to: number): void {
    const { ds, n, lines, lens, pos, gains, lpState, dampA, diff, dpos, pre, v, loop, total, fadeFrom, outGain, totalFull } = this;
    let { ppos, prevL, prevR } = this;
    const end = Math.min(to, total);
    for (let i = from; i < end; i++) {
      // Input (averaged down to the internal rate).
      let x = 0;
      for (let k = 0; k < ds; k++) {
        const j = i * ds + k;
        if (j < n) x += send[j];
      }
      x /= ds;
      // Pre-delay.
      const xd = pre[ppos];
      pre[ppos] = x;
      if (++ppos === pre.length) ppos = 0;
      // Diffusion.
      let d = xd;
      for (let k = 0; k < 4; k++) {
        const buf = diff[k];
        const p = dpos[k];
        const z = buf[p];
        const w = d + 0.62 * z;
        buf[p] = w;
        d = z - 0.62 * w;
        dpos[k] = p + 1 === buf.length ? 0 : p + 1;
      }
      // Read the lines, damp them.
      for (let k = 0; k < 8; k++) {
        const y = lines[k][pos[k]];
        lpState[k] += dampA * (y - lpState[k]);
        v[k] = lpState[k] * gains[k];
      }
      const outL = v[0] - v[2] + v[4] - v[6];
      const outR = v[1] - v[3] + v[5] - v[7];
      // Hadamard mix (fast Walsh-Hadamard, scaled to keep energy), fed back with the input.
      const a0 = v[0] + v[1];
      const a1 = v[0] - v[1];
      const a2 = v[2] + v[3];
      const a3 = v[2] - v[3];
      const a4 = v[4] + v[5];
      const a5 = v[4] - v[5];
      const a6 = v[6] + v[7];
      const a7 = v[6] - v[7];
      const b0 = a0 + a2;
      const b2 = a0 - a2;
      const b1 = a1 + a3;
      const b3 = a1 - a3;
      const b4 = a4 + a6;
      const b6 = a4 - a6;
      const b5 = a5 + a7;
      const b7 = a5 - a7;
      const s = 0.35355339;
      v[0] = (b0 + b4) * s + d;
      v[4] = (b0 - b4) * s + d;
      v[1] = (b1 + b5) * s - d;
      v[5] = (b1 - b5) * s - d;
      v[2] = (b2 + b6) * s + d;
      v[6] = (b2 - b6) * s + d;
      v[3] = (b3 + b7) * s - d;
      v[7] = (b3 - b7) * s - d;
      for (let k = 0; k < 8; k++) {
        const p = pos[k];
        lines[k][p] = v[k];
        pos[k] = p + 1 === lens[k] ? 0 : p + 1;
      }
      let g = outGain;
      if (loop && i > fadeFrom) g *= (total - i) / (total - fadeFrom);
      const yl = outL * g;
      const yr = outR * g;
      // Back up to the full rate (linear in-between for half rate).
      for (let k = 0; k < ds; k++) {
        const j = i * ds + k;
        if (j >= totalFull) break;
        const t = (k + 1) / ds;
        const ol = prevL + (yl - prevL) * t;
        const or = prevR + (yr - prevR) * t;
        if (j < n) {
          L[j] += ol;
          R[j] += or;
        } else if (loop) {
          const w = (j - n) % n;
          L[w] += ol;
          R[w] += or;
        }
      }
      prevL = yl;
      prevR = yr;
    }
    this.ppos = ppos;
    this.prevL = prevL;
    this.prevR = prevR;
  }
}

// ---------------------------------------------------------------------------
// Master bus

/** RMS of both channels together (linear). */
export function rmsOf(L: Float32Array, R: Float32Array, n = L.length): number {
  let s = 0;
  for (let i = 0; i < n; i++) s += L[i] * L[i] + R[i] * R[i];
  return Math.sqrt(s / Math.max(1, 2 * n));
}

export function peakOf(L: Float32Array, R: Float32Array, n = L.length): number {
  let p = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(L[i]);
    const b = Math.abs(R[i]);
    if (a > p) p = a;
    if (b > p) p = b;
  }
  return p;
}

export const toDb = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
export const fromDb = (db: number) => Math.pow(10, db / 20);

/** Remove DC (a 1-pole high-pass around 15 Hz). Warmed up on the end of the track when looping. */
export function dcBlock(buf: Float32Array, n: number, sr: number, loop: boolean): void {
  const a = Math.exp((-TAU * 15) / sr);
  let x1 = 0;
  let y1 = 0;
  if (loop) {
    for (let i = Math.max(0, n - Math.round(sr)); i < n; i++) {
      const x = buf[i];
      y1 = x - x1 + a * y1;
      x1 = x;
    }
  }
  for (let i = 0; i < n; i++) {
    const x = buf[i];
    y1 = x - x1 + a * y1;
    x1 = x;
    buf[i] = y1;
  }
}

/** A gentle stereo-linked compressor (soft knee), working on blocks of 64 samples. */
export function compress(L: Float32Array, R: Float32Array, n: number, sr: number, thresholdDb: number, ratio: number, loop: boolean): void {
  const B = 64;
  const nb = Math.ceil(n / B);
  const gains = new Float32Array(nb + 1);
  const att = Math.exp(-B / (0.012 * sr));
  const rel = Math.exp(-B / (0.25 * sr));
  const knee = 6;
  const slope = 1 - 1 / ratio;
  let env = thresholdDb - 20;
  const level = (b: number) => {
    const i0 = b * B;
    const i1 = Math.min(n, i0 + B);
    let p = 0;
    for (let i = i0; i < i1; i++) p += L[i] * L[i] + R[i] * R[i];
    return 10 * Math.log10(p / (2 * (i1 - i0)) + 1e-12);
  };
  if (loop) {
    for (let b = Math.max(0, nb - Math.ceil(sr / B)); b < nb; b++) {
      const lvl = level(b);
      env = lvl + (env - lvl) * (lvl > env ? att : rel);
    }
  }
  for (let b = 0; b < nb; b++) {
    const lvl = level(b);
    env = lvl + (env - lvl) * (lvl > env ? att : rel);
    const over = env - thresholdDb;
    let gr = 0;
    if (over >= knee / 2) gr = over * slope;
    else if (over > -knee / 2) gr = ((over + knee / 2) * (over + knee / 2) * slope) / (2 * knee);
    gains[b] = fromDb(-gr);
  }
  gains[nb] = loop ? gains[0] : gains[nb - 1];
  for (let b = 0; b < nb; b++) {
    const i0 = b * B;
    const i1 = Math.min(n, i0 + B);
    const g0 = gains[b];
    const dg = (gains[b + 1] - g0) / B;
    for (let i = i0; i < i1; i++) {
      const g = g0 + dg * (i - i0);
      L[i] *= g;
      R[i] *= g;
    }
  }
}

/**
 * Look-ahead peak limiter: the gain starts falling a few milliseconds before a
 * peak, so peaks never pass `ceiling` and nothing clicks. `a`, `b` are
 * scratch arrays at least n long.
 */
export function limit(L: Float32Array, R: Float32Array, n: number, sr: number, ceiling: number, loop: boolean, a: Float32Array, b: Float32Array): void {
  const w = Math.max(2, Math.round(0.004 * sr));
  // The gain each sample needs on its own.
  for (let i = 0; i < n; i++) {
    const p = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    a[i] = p > ceiling ? ceiling / p : 1;
  }
  // b[i] = the smallest need over [i, i + w): a sliding minimum (monotonic queue).
  let cap = 4;
  while (cap < w + 2) cap *= 2;
  const mask = cap - 1;
  const q = new Int32Array(cap);
  const qv = new Float32Array(cap);
  let head = 0;
  let size = 0;
  for (let j = 0; j < n + w - 1; j++) {
    const val = j < n ? a[j] : loop ? a[j % n] : 1;
    while (size > 0 && qv[(head + size - 1) & mask] >= val) size--;
    const slot = (head + size) & mask;
    q[slot] = j;
    qv[slot] = val;
    size++;
    const start = j - w + 1;
    if (start >= 0) {
      while (q[head] < start) {
        head = (head + 1) & mask;
        size--;
      }
      b[start] = qv[head];
    }
  }
  // Smooth it: average over the w samples before, so the gain glides down in time.
  // AU: before a one-shot's start the need is b[0], not 1 (no reduction): a hit on the very first samples (a stinger's
  // opening drum) went past the ceiling into the safety clip (16 clipped samples in the chiptune death stinger).
  const pre = loop ? 1 : b[0];
  let sum = 0;
  for (let k = 0; k < w; k++) {
    const j = -k;
    sum += j >= 0 ? b[j] : loop ? b[n + j] : pre;
  }
  for (let i = 0; i < n; i++) {
    a[i] = sum / w;
    const out = i - w + 1;
    sum -= out >= 0 ? b[out] : loop ? b[n + out] : pre;
    sum += i + 1 < n ? b[i + 1] : loop ? b[(i + 1) % n] : 1;
  }
  // Release: the gain climbs back slowly.
  const rel = 1 - Math.exp(-1 / (0.12 * sr));
  let g = 1;
  if (loop) for (let i = Math.max(0, n - Math.round(sr)); i < n; i++) g = Math.min(a[i], g + (1 - g) * rel);
  for (let i = 0; i < n; i++) {
    g = Math.min(a[i], g + (1 - g) * rel);
    L[i] *= g;
    R[i] *= g;
  }
}

// ---------------------------------------------------------------------------
// AU (owner, 2026-12-12: "music is super screechy and annoying … needs better overall mixing"): the master bus keeps
// the low end in the middle, takes back treble a mix has too much of, and sets every track to the same loudness as
// people hear it (K-weighted LUFS) rather than the same RMS, so a bright tune is no longer louder than a dark one.

/** Second-order filter coefficients (normalised, a0 = 1). */
export interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** RBJ high shelf: `gainDb` above about `f0` Hz, slope `S` (1: the steepest without a bump). */
export function highShelf(sr: number, f0: number, gainDb: number, S = 0.8): Biquad {
  const A = Math.pow(10, gainDb / 40);
  const w = (TAU * Math.min(f0, sr * 0.45)) / sr;
  const cw = Math.cos(w);
  const alpha = (Math.sin(w) / 2) * Math.sqrt((A + 1 / A) * (1 / S - 1) + 2);
  const sa = 2 * Math.sqrt(A) * alpha;
  const a0 = A + 1 - (A - 1) * cw + sa;
  return {
    b0: (A * (A + 1 + (A - 1) * cw + sa)) / a0,
    b1: (-2 * A * (A - 1 + (A + 1) * cw)) / a0,
    b2: (A * (A + 1 + (A - 1) * cw - sa)) / a0,
    a1: (2 * (A - 1 - (A + 1) * cw)) / a0,
    a2: (A + 1 - (A - 1) * cw - sa) / a0,
  };
}

/** Butterworth-style low-pass (Q 0.707) at `f0` Hz. */
export function lowPass(sr: number, f0: number, q = Math.SQRT1_2): Biquad {
  const w = (TAU * Math.min(f0, sr * 0.45)) / sr;
  const cw = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  return { b0: (1 - cw) / 2 / a0, b1: (1 - cw) / a0, b2: (1 - cw) / 2 / a0, a1: (-2 * cw) / a0, a2: (1 - alpha) / a0 };
}

/** Butterworth-style high-pass (Q 0.707) at `f0` Hz. */
export function highPass(sr: number, f0: number, q = Math.SQRT1_2): Biquad {
  const w = (TAU * Math.min(f0, sr * 0.45)) / sr;
  const cw = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  return { b0: (1 + cw) / 2 / a0, b1: -(1 + cw) / a0, b2: (1 + cw) / 2 / a0, a1: (-2 * cw) / a0, a2: (1 - alpha) / a0 };
}

/**
 * Run a biquad over a buffer in place. Looping: the filter is first run over the end of the track (its state only),
 * so the start continues from the end like any other sample.
 */
export function biquadInPlace(buf: Float32Array, n: number, f: Biquad, sr: number, loop: boolean): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  const { b0, b1, b2, a1, a2 } = f;
  if (loop)
    for (let i = Math.max(0, n - Math.round(sr)); i < n; i++) {
      const x = buf[i];
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
    }
  for (let i = 0; i < n; i++) {
    const x = buf[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    buf[i] = y;
  }
}

/**
 * The low end in the middle: the side signal (L − R) loses what is below about `fc` Hz (12 dB an octave), so the
 * bass, the kick and the pads' sub sit centred and solid; the stereo width above is untouched.
 */
export function monoLows(L: Float32Array, R: Float32Array, n: number, sr: number, fc: number, loop: boolean, scratch: Float32Array): void {
  const S = scratch;
  for (let i = 0; i < n; i++) S[i] = 0.5 * (L[i] - R[i]);
  const hp = highPass(sr, fc, 0.6);
  biquadInPlace(S, n, hp, sr, loop);
  for (let i = 0; i < n; i++) {
    const m = 0.5 * (L[i] + R[i]);
    L[i] = m + S[i];
    R[i] = m - S[i];
  }
}

/**
 * How much of a mix's energy is above 3 kHz and above 6 kHz (0 … 1), measured as the tests measure it
 * (src/music/measure.ts: Hann-windowed FFTs of the mono sum). A track over 20 s takes every fourth window to keep it
 * quick (within 0.2 % of the full count, measured on the library); a short one, a stinger, every window.
 */
export function trebleShares(L: Float32Array, R: Float32Array, n: number, sr: number): { hi3k: number; hi6k: number } {
  const hop = n > 20 * sr ? 4096 : 1024;
  const s = spectralShape(powerSpectrum(L.subarray(0, n), R.subarray(0, n), 2048, hop), sr, 2048);
  return { hi3k: s.hi3k, hi6k: s.hi6k };
}

/** The shelf gain (dB, ≤ 0) that brings a band's energy share `s` to `target`, at most `max` dB; 0 when it is there. */
function shelfCut(s: number, target: number, max: number): number {
  if (s <= target * 1.05 || s >= 1) return 0;
  return Math.max(-max, 10 * Math.log10((target * (1 - s)) / (s * (1 - target))));
}

/** The two stages of the ITU-R BS.1770 K-weighting filter at sample rate `sr` (designed as libebur128 does). */
export function kWeighting(sr: number): [Biquad, Biquad] {
  let K = Math.tan((Math.PI * 1681.974450955533) / sr);
  let Q = 0.7071752369554196;
  const Vh = Math.pow(10, 3.999843853973347 / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const shelf: Biquad = {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  };
  K = Math.tan((Math.PI * 38.13547087602444) / sr);
  Q = 0.5003270373238773;
  a0 = 1 + K / Q + K * K;
  const hp: Biquad = { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 };
  return [shelf, hp];
}

const lufsOf = (meanSquare: number) => -0.691 + 10 * Math.log10(Math.max(1e-12, meanSquare));

/**
 * Integrated loudness, LUFS (ITU-R BS.1770-4: K-weighted, 400 ms blocks overlapping by 75 %, gated at −70 LUFS and
 * 10 LU under the ungated level). `scratch` must hold n samples. A loop is measured round its join (the filters warm up
 * on its end).
 */
export function loudnessLufs(L: Float32Array, R: Float32Array, n: number, sr: number, loop: boolean, scratch: Float32Array): number {
  const [shelf, hp] = kWeighting(sr);
  // 100 ms steps, four to a block (the block must be a whole number of steps, whatever the rate).
  const hop = Math.max(1, Math.round(0.1 * sr));
  const block = 4 * hop;
  const nb = n < block ? 1 : Math.floor((n - block) / hop) + 1;
  const sums = new Float64Array(nb);
  for (const ch of [L, R]) {
    scratch.set(ch.subarray(0, n));
    biquadInPlace(scratch, n, shelf, sr, loop);
    biquadInPlace(scratch, n, hp, sr, loop);
    // Running sum of squares, read off per block.
    let acc = 0;
    let at = 0;
    const cum = new Float64Array(Math.ceil(n / hop) + 2);
    let ci = 0;
    for (let i = 0; i < n; i++) {
      if (i === at) {
        cum[ci++] = acc;
        at += hop;
      }
      acc += scratch[i] * scratch[i];
    }
    cum[ci] = acc;
    if (n < block) sums[0] += acc / Math.max(1, n);
    else for (let b = 0; b < nb; b++) sums[b] += (cum[b + 4] - cum[b]) / block;
  }
  let k = 0;
  let tot = 0;
  for (let b = 0; b < nb; b++)
    if (lufsOf(sums[b]) > -70) {
      tot += sums[b];
      k++;
    }
  if (k === 0) return -70;
  const rel = lufsOf(tot / k) - 10;
  let k2 = 0;
  let tot2 = 0;
  for (let b = 0; b < nb; b++)
    if (lufsOf(sums[b]) > rel) {
      tot2 += sums[b];
      k2++;
    }
  return k2 ? lufsOf(tot2 / k2) : lufsOf(tot / k);
}

/** AU: the master's tonal balance: a mix with more than this share of its energy above 3 kHz is shelved down to it. */
export const TREBLE_TARGET = 0.05;
/** The most the treble shelf takes away, dB. */
export const TREBLE_MAX_CUT = 7;
/** AU: and above 6 kHz (hats, crackle, fizz), with a second shelf there. */
export const AIR_TARGET = 0.025;
export const AIR_MAX_CUT = 6;

export interface MasterOptions {
  /** Integrated loudness to set, LUFS. */
  targetLufs: number;
  /** Peak ceiling for the limiter (linear). */
  ceiling: number;
  loop: boolean;
}

/**
 * The master bus: remove DC; keep the lows centred; shelve away treble beyond TREBLE_TARGET (and AIR_TARGET above
 * 6 kHz); compress gently; set the loudness to `targetLufs` (K-weighted, so a bright mix and a dark one sound equally
 * loud); then limit peaks to `ceiling`. `a`, `b` are scratch arrays at least n long.
 */
export function master(L: Float32Array, R: Float32Array, n: number, sr: number, o: MasterOptions, a: Float32Array, b: Float32Array): void {
  const steps = masterGen(L, R, n, sr, o, a, b);
  while (!steps.next().done);
}

/** The master bus in steps, so a long track made in the background does not hold up the game (see renderScoreGen). */
export function* masterGen(
  L: Float32Array,
  R: Float32Array,
  n: number,
  sr: number,
  o: MasterOptions,
  a: Float32Array,
  b: Float32Array,
): Generator<void, void, void> {
  const { loop, ceiling } = o;
  dcBlock(L, n, sr, loop);
  dcBlock(R, n, sr, loop);
  const before = rmsOf(L, R, n);
  if (before < 1e-7) return;
  monoLows(L, R, n, sr, 140, loop, a);
  yield;
  // Too much treble: gentle high shelves take the excess back (never a boost, so dark tunes stay as they are): one
  // from 2.6 kHz toward TREBLE_TARGET, then one from 6 kHz toward AIR_TARGET. Measured again after each (a shelf
  // takes only part of what is just above 3 kHz, so a bell-bright mix takes a few rounds).
  if (sr >= 16000) {
    for (let pass = 0; pass < 6; pass++) {
      const s = trebleShares(L, R, n, sr);
      const c3 = shelfCut(s.hi3k, TREBLE_TARGET, TREBLE_MAX_CUT);
      const c6 = shelfCut(s.hi6k, AIR_TARGET, AIR_MAX_CUT);
      const f = c3 <= -0.3 ? highShelf(sr, 2600, c3, 0.7) : c6 <= -0.3 ? highShelf(sr, 6000, c6, 0.7) : null;
      if (!f) break;
      biquadInPlace(L, n, f, sr, loop);
      biquadInPlace(R, n, f, sr, loop);
      yield;
    }
  }
  compress(L, R, n, sr, toDb(rmsOf(L, R, n)) + 4, 2.2, loop);
  yield;
  for (let pass = 0; pass < 4; pass++) {
    const diff = o.targetLufs - loudnessLufs(L, R, n, sr, loop, a);
    if (pass > 0 && Math.abs(diff) < 0.25) break;
    const g = fromDb(pass === 0 ? diff : Math.min(diff, 4));
    for (let i = 0; i < n; i++) {
      L[i] *= g;
      R[i] *= g;
    }
    limit(L, R, n, sr, ceiling, loop, a, b);
    yield;
  }
  // Safety: never past ±0.95.
  for (let i = 0; i < n; i++) {
    if (L[i] > 0.95) L[i] = 0.95;
    else if (L[i] < -0.95) L[i] = -0.95;
    if (R[i] > 0.95) R[i] = 0.95;
    else if (R[i] < -0.95) R[i] = -0.95;
  }
}
