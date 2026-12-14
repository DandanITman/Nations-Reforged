// Siege, trap, capture and outcome sounds (docs/TECH.md section 23.4), synthesised from scratch like
// the rest: each renders one variant into a sample array for a seed. sounds.ts lists them. The capture
// drums are a seamless loop (GameAudio plays it on its own strip). Pure TypeScript.

import {
  addBrass,
  addCrackle,
  addNoise,
  addPartial,
  addRumble,
  addSweep,
  Biquad,
  buffer,
  fadeEdges,
  mixInto,
  Noise,
  normalize,
  type BrassPoint,
} from './synth';

const TAU = Math.PI * 2;

// ---- Building blocks ----

/**
 * Wood under strain: stick-slip ticks from sample `start` for `dur` s, their rate running from `rate0`
 * to `rate1` per second, each ringing two short wooden resonances near `f1` and `f2` Hz.
 */
function addCreak(out: Float32Array, sr: number, nz: Noise, start: number, dur: number, rate0: number, rate1: number, amp: number, f1: number, f2: number): void {
  let t = 0;
  while (t < dur) {
    const u = t / dur;
    const env = Math.sqrt(Math.sin(Math.PI * u));
    const s = start + Math.round(t * sr);
    const a = amp * env * (0.6 + 0.4 * nz.unit());
    addPartial(out, sr, s, f1 * nz.range(0.94, 1.06), a, 0.014, nz.unit() * TAU, 0.0004);
    addPartial(out, sr, s, f2 * nz.range(0.94, 1.06), a * 0.55, 0.008, nz.unit() * TAU, 0.0004);
    t += nz.range(0.8, 1.2) / (rate0 + (rate1 - rate0) * u);
  }
}

/** Air rushing past from sample `start` for `dur` s: band-passed noise that swells and sweeps from `lo` up toward `hi` and back. */
function addWhoosh(out: Float32Array, sr: number, nz: Noise, start: number, dur: number, lo: number, hi: number, amp: number): void {
  const s0 = Math.max(0, start);
  const len = Math.min(out.length - s0, Math.round(dur * sr));
  const bp = new Biquad();
  const peak = nz.range(0.35, 0.5);
  let env = 0;
  for (let j = 0; j < len; j++) {
    if (j % 32 === 0) {
      const t = j / len;
      env = t < peak ? (t / peak) * (t / peak) : Math.pow((1 - t) / (1 - peak), 1.5);
      bp.bandpass(sr, lo + (hi - lo) * env, 1.3);
    }
    out[s0 + j] = out[s0 + j]! + bp.run(nz.white()) * env * amp;
  }
}

/** A slow wooden moan from sample `start` for `dur` s: a low buzzy tone that wavers, through a body resonance, with a creak. */
function addGroan(out: Float32Array, sr: number, nz: Noise, start: number, dur: number, amp: number): void {
  const n = Math.min(out.length, start + Math.round(dur * sr));
  const bp = new Biquad().bandpass(sr, nz.range(260, 340), 2);
  const f0 = nz.range(62, 78);
  const wob = nz.range(0.5, 0.9);
  let ph = 0;
  const len = Math.max(1, n - start);
  for (let i = Math.max(0, start), j = 0; i < n; i++, j++) {
    const t = j / sr;
    const f = f0 * (1 + 0.12 * Math.sin(TAU * wob * t) + 0.03 * nz.white());
    ph += f / sr;
    if (ph >= 1) ph -= 1;
    const env = Math.pow(Math.sin((Math.PI * j) / len), 1.5);
    out[i] = out[i]! + bp.run(2 * ph - 1) * env * amp * 4;
  }
  addCreak(out, sr, nz, start, dur * 0.8, 14, 30, amp * 0.6, nz.range(300, 380), nz.range(600, 760));
}

// ---- Siege engines ----

/** Trebuchet: the arm strains with a quickening creak, slams into its stop, and the sling whooshes round. */
export function trebuchet(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 1.7);
  addCreak(out, sr, nz, 0, 0.42, 18, 55, 0.35, nz.range(380, 460), nz.range(820, 980));
  const rel = Math.round(0.45 * sr);
  addSweep(out, sr, rel, nz.range(85, 100), 40, 0.05, 1, 0.13, 0.002);
  addPartial(out, sr, rel, nz.range(150, 175), 0.5, 0.07, nz.unit() * TAU, 0.001);
  addPartial(out, sr, rel, nz.range(260, 300), 0.35, 0.045, nz.unit() * TAU, 0.001);
  addNoise(out, sr, rel, nz, 0.6, 0.03, new Biquad().lowpass(sr, 1100), 0.0005);
  addWhoosh(out, sr, nz, rel - Math.round(0.05 * sr), 0.8, 240, 900, 2.2);
  addCrackle(out, sr, nz, rel, 0.3, 0.02, 0.08, 0.35, new Biquad().bandpass(sr, 1500, 1.5));
  return normalize(fadeEdges(out, sr, 0.001, 0.12));
}

/** Ballista or great crossbow: the thick string slaps forward, the arms hit their stops and the frame knocks. */
export function ballista(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.7);
  // A low, quickly damped pluck (Karplus-Strong).
  const f0 = nz.range(62, 80);
  const n = Math.max(2, Math.round(sr / f0));
  const line = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    lp += (nz.white() - lp) * 0.35;
    line[i] = lp;
  }
  const g = Math.pow(0.001, 1 / (f0 * nz.range(0.12, 0.18)));
  let idx = 0;
  for (let i = 0; i < out.length; i++) {
    const a = line[idx]!;
    const next = idx + 1 === n ? 0 : idx + 1;
    line[idx] = g * 0.5 * (a + line[next]!);
    idx = next;
    out[i] = a * 1.2;
  }
  addPartial(out, sr, 0, nz.range(130, 150), 1, 0.08, nz.unit() * TAU, 0.0005);
  addPartial(out, sr, 0, nz.range(215, 245), 0.6, 0.05, nz.unit() * TAU, 0.0005);
  addPartial(out, sr, 0, nz.range(350, 390), 0.4, 0.03, nz.unit() * TAU, 0.0005);
  addSweep(out, sr, 0, 90, 42, 0.03, 0.9, 0.07);
  addNoise(out, sr, 0, nz, 0.9, 0.008, new Biquad().bandpass(sr, nz.range(700, 1000), 0.9), 0.0002);
  return normalize(fadeEdges(out, sr));
}

/** Sling: the pouch whirrs round, quickening, then the cord snaps taut and the stone hums away. */
export function sling(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.9);
  const spin = Math.round(nz.range(0.5, 0.58) * sr);
  const bp = new Biquad();
  let ph = nz.unit();
  for (let i = 0; i < spin; i++) {
    const t = i / spin;
    ph += (2.6 + 2.4 * t) / sr;
    // Each turn whooshes as the pouch sweeps past.
    const pass = Math.pow(0.5 + 0.5 * Math.sin(TAU * ph), 4);
    const env = Math.min(1, t * 3) * (0.5 + 0.5 * t);
    if (i % 32 === 0) bp.bandpass(sr, 500 + 900 * pass, 1.6);
    out[i] = bp.run(nz.white()) * (0.15 + pass) * env * 3;
  }
  addNoise(out, sr, spin, nz, 1.2, 0.0025, new Biquad().highpass(sr, 1800), 0.0001);
  addPartial(out, sr, spin, nz.range(2200, 2800), 0.4, 0.012, nz.unit() * TAU, 0.0002);
  addWhoosh(out, sr, nz, spin, 0.3, 700, 1600, 1.2);
  return normalize(fadeEdges(out, sr, 0.001, 0.05));
}

/** Fire pot: clay shatters in bright pings, the oil catches with a low whoomph, then it crackles. */
export function firepot(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 1.6);
  const pings = 8 + Math.floor(nz.unit() * 6);
  for (let k = 0; k < pings; k++) {
    const s = Math.round(Math.pow(nz.unit(), 2) * 0.06 * sr);
    addPartial(out, sr, s, nz.range(1800, 5000), nz.range(0.3, 0.8), nz.range(0.01, 0.035), nz.unit() * TAU, 0.0002);
  }
  addNoise(out, sr, 0, nz, 1, 0.012, new Biquad().highpass(sr, 2500), 0.0001);
  addCrackle(out, sr, nz, 0, 0.25, 0.05, 0.06, 0.9, new Biquad().highpass(sr, 2000));
  const w0 = Math.round(0.03 * sr);
  const lp = new Biquad();
  for (let i = w0, j = 0; i < out.length; i++, j++) {
    const t = j / sr;
    const env = t < 0.06 ? t / 0.06 : Math.exp(-(t - 0.06) / 0.35);
    if (t > 0.1 && env < 1e-4) break;
    if (j % 32 === 0) lp.lowpass(sr, 180 + 500 * env, 0.8);
    out[i] = out[i]! + lp.run(nz.white()) * env * 2.2;
  }
  addSweep(out, sr, w0, 70, 38, 0.08, 0.5, 0.25, 0.04);
  addCrackle(out, sr, nz, Math.round(0.15 * sr), 1.3, 0.01, 0.5, 0.5, new Biquad().bandpass(sr, 2600, 1.5));
  return normalize(fadeEdges(out, sr, 0.0002, 0.1));
}

const RAM_MODE = [105, 172, 265, 390];
const RAM_AMP = [0.6, 0.45, 0.3, 0.2];
const RAM_TAU = [0.28, 0.2, 0.13, 0.08];

/** Ram: the log strikes with a deep boom and the ring of heavy timbers, and the gate groans under it. */
export function ram(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 2);
  addSweep(out, sr, 0, nz.range(72, 82), 36, 0.08, 1, 0.38, 0.002);
  addNoise(out, sr, 0, nz, 1, 0.06, new Biquad().lowpass(sr, 650), 0.0005);
  for (let k = 0; k < RAM_MODE.length; k++) {
    addPartial(out, sr, 0, RAM_MODE[k]! * nz.range(0.95, 1.05), RAM_AMP[k]!, RAM_TAU[k]!, nz.unit() * TAU, 0.001);
  }
  addGroan(out, sr, nz, Math.round(0.22 * sr), 1.3, 0.35);
  return normalize(fadeEdges(out, sr, 0.0005, 0.15));
}

// ---- Impacts and collapses ----

/** A siege stone strikes: the crack of stone on stone, a deep thud, a rumble and grit pattering down. */
export function stoneHit(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 2.4);
  addNoise(out, sr, 0, nz, 1.3, 0.006, new Biquad().highpass(sr, 1400), 0.0001);
  addPartial(out, sr, 0, nz.range(1300, 1800), 0.35, 0.02, nz.unit() * TAU, 0.0002);
  addSweep(out, sr, 0, nz.range(90, 110), 32, 0.06, 1, 0.2, 0.001);
  addNoise(out, sr, 0, nz, 0.9, 0.07, new Biquad().lowpass(sr, 900), 0.0005);
  addRumble(out, sr, nz, Math.round(0.02 * sr), 0.55, 0.55, 170, 0.03);
  addCrackle(out, sr, nz, Math.round(0.06 * sr), 1.2, 0.02, 0.35, 0.8, new Biquad().bandpass(sr, 2000, 1.2));
  return normalize(fadeEdges(out, sr, 0.0002, 0.2));
}

/** A wall comes down: a crash, a long rumble, blocks landing one after another and stones clattering. */
export function crumble(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 4);
  addNoise(out, sr, 0, nz, 1.2, 0.12, new Biquad().lowpass(sr, 1800), 0.004);
  addSweep(out, sr, 0, nz.range(65, 80), 28, 0.12, 1, 0.35, 0.005);
  addRumble(out, sr, nz, Math.round(0.05 * sr), 1.2, 1.3, 180, 0.2);
  const blocks = 6 + Math.floor(nz.unit() * 4);
  const lp = new Biquad().lowpass(sr, 1200);
  for (let k = 0; k < blocks; k++) {
    const at = 0.15 + Math.pow(nz.unit(), 1.4) * 2.6;
    const s = Math.round(at * sr);
    const a = nz.range(0.25, 0.6) * (1 - at / 3.5);
    addSweep(out, sr, s, nz.range(100, 130), 45, 0.02, a, 0.08, 0.001);
    addNoise(out, sr, s, nz, a * 0.8, 0.03, lp, 0.0005, 0.2);
  }
  addCrackle(out, sr, nz, Math.round(0.05 * sr), 3, 0.03, 0.9, 1.4, new Biquad().bandpass(sr, 1600, 1));
  return normalize(fadeEdges(out, sr, 0.001, 0.4));
}

/** A powder blast: a sharp crack and a deep boom, a long roll and debris raining down, with an echo. */
export function blast(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 3.5);
  const crack = buffer(sr, 0.6);
  addNoise(crack, sr, 0, nz, 0.8, 0.005, new Biquad().highpass(sr, 1500), 0.0001);
  addNoise(crack, sr, 0, nz, 1.5, 0.09, new Biquad().lowpass(sr, 2800, 0.8), 0.0004);
  addSweep(crack, sr, 0, nz.range(55, 65), 24, 0.15, 1.1, 0.5, 0.002);
  mixInto(out, crack, 0, 1);
  addRumble(out, sr, nz, Math.round(0.03 * sr), 0.9, 1.1, 220, 0.06);
  addCrackle(out, sr, nz, Math.round(0.2 * sr), 2.3, 0.015, 0.8, 1, new Biquad().bandpass(sr, 1800, 1));
  mixInto(out, crack, Math.round(nz.range(0.45, 0.6) * sr), 0.2, new Biquad().lowpass(sr, 500));
  return normalize(fadeEdges(out, sr, 0.0002, 0.3));
}

// ---- Traps ----

/** A pit or barrier springs: a heavy thump, a wooden crack and splinters. */
export function trapThump(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.6);
  addSweep(out, sr, 0, nz.range(105, 125), 45, 0.025, 1, 0.09, 0.001);
  addNoise(out, sr, 0, nz, 0.9, 0.04, new Biquad().lowpass(sr, 800), 0.0005);
  addPartial(out, sr, 0, nz.range(280, 330), 0.35, 0.03, nz.unit() * TAU, 0.0005);
  addPartial(out, sr, 0, nz.range(500, 560), 0.25, 0.02, nz.unit() * TAU, 0.0005);
  addCrackle(out, sr, nz, Math.round(0.01 * sr), 0.25, 0.04, 0.08, 0.9, new Biquad().highpass(sr, 1500));
  return normalize(fadeEdges(out, sr));
}

/** Caltrops, wire and stakes: a sharp snap and a small metal ping. */
export function trapSnap(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.35);
  addNoise(out, sr, 0, nz, 1.2, 0.0025, new Biquad().highpass(sr, 2200), 0.0001);
  addPartial(out, sr, 0, nz.range(2200, 2700), 0.6, 0.04, nz.unit() * TAU, 0.0002);
  addPartial(out, sr, 0, nz.range(3500, 4100), 0.4, 0.025, nz.unit() * TAU, 0.0002);
  addSweep(out, sr, 0, 160, 80, 0.02, 0.4, 0.03);
  addNoise(out, sr, Math.round(0.03 * sr), nz, 0.25, 0.04, new Biquad().bandpass(sr, 900, 1), 0.002, 0.12);
  return normalize(fadeEdges(out, sr, 0.0002, 0.03));
}

/** Hot oil: a thick glug as it pours, then a bright hiss that holds and dies away, spitting and popping. */
export function sizzle(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 2.4);
  const lp = new Biquad().lowpass(sr, 380, 1.2);
  const pour = Math.round(0.7 * sr);
  const glug = nz.range(9, 13);
  for (let i = 0; i < pour; i++) {
    const t = i / sr;
    const am = 0.5 + 0.5 * Math.sin(TAU * glug * t);
    out[i] = out[i]! + lp.run(nz.white()) * am * Math.min(1, t / 0.05) * (1 - i / pour) * 1.6;
  }
  const hp = new Biquad().highpass(sr, 2800);
  const bp = new Biquad().bandpass(sr, nz.range(4200, 5600), 0.7);
  const h0 = Math.round(0.15 * sr);
  for (let i = h0, j = 0; i < out.length; i++, j++) {
    const t = j / sr;
    const env = t < 0.12 ? t / 0.12 : t < 0.6 ? 1 : Math.exp(-(t - 0.6) / 0.55);
    const w = nz.white();
    out[i] = out[i]! + (hp.run(w) * 0.4 + bp.run(w) * 0.9) * env * (0.8 + 0.2 * nz.unit());
  }
  addCrackle(out, sr, nz, h0, 2.1, 0.008, 0.9, 1.4, new Biquad().bandpass(sr, 3200, 2));
  return normalize(fadeEdges(out, sr, 0.001, 0.2));
}

// ---- Signals, alarms and outcomes ----

const GONG_RATIO = [1, 1.52, 2.02, 2.61, 3.3, 4.18, 5.1, 6.39];
const GONG_AMP = [1, 0.62, 0.5, 0.45, 0.36, 0.3, 0.24, 0.18];
const GONG_TAU = [3.4, 2.8, 2.3, 1.8, 1.5, 1.2, 0.95, 0.75];

/** Water cut: a big gong, its higher modes blooming after the strike, beating as they ring. */
export function gong(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 5.5);
  const f0 = nz.range(96, 108);
  for (let k = 0; k < GONG_RATIO.length; k++) {
    const f = f0 * GONG_RATIO[k]! * nz.range(0.995, 1.005);
    const attack = 0.002 + k * 0.03;
    addPartial(out, sr, 0, f, GONG_AMP[k]!, GONG_TAU[k]!, nz.unit() * TAU, attack);
    // A slightly detuned twin on the low modes: the slow beating of a big gong.
    if (k < 4) addPartial(out, sr, 0, f + nz.range(0.6, 1.8), GONG_AMP[k]! * 0.5, GONG_TAU[k]! * 0.9, nz.unit() * TAU, attack);
  }
  addSweep(out, sr, 0, 150, 70, 0.04, 0.5, 0.06);
  addNoise(out, sr, 0, nz, 0.3, 0.01, new Biquad().lowpass(sr, 2500));
  return normalize(fadeEdges(out, sr, 0.001, 1));
}

/** Signal: a war horn from the watch towers, a short low call then a long one that rises a step and swells. */
export function signalHorn(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 2.6);
  const f0 = nz.range(140, 150);
  addBrass(out, sr, 7, (t: number, p: BrassPoint) => {
    p.bright = 0.34;
    if (t < 0.45) {
      p.f = f0 * (1 - 0.05 * Math.exp(-t / 0.04));
      p.a = Math.min(1, t / 0.06) * Math.min(1, Math.max(0, (0.45 - t) / 0.08)) * 0.75;
      return;
    }
    const tn = t - 0.55;
    if (tn < 0 || tn > 1.85) {
      p.a = 0;
      return;
    }
    p.f = f0 * (1.125 - 0.125 * Math.exp(-tn / 0.12)) * (1 + 0.006 * Math.sin(TAU * 4.8 * tn) * Math.min(1, tn / 0.5));
    p.a = Math.min(1, tn / 0.12) * Math.min(1, (1.85 - tn) / 0.4) * (0.8 + 0.2 * Math.min(1, tn / 0.8));
    p.bright = 0.32 + 0.12 * Math.min(1, tn / 0.6);
  });
  addNoise(out, sr, 0, nz, 0.03, 2, new Biquad().bandpass(sr, 900, 0.8), 0.05, 2.4);
  return normalize(fadeEdges(out, sr, 0.001, 0.1));
}

interface Note {
  at: number;
  dur: number;
  f: number;
}

/** Victory call: G, G, G, then the high C held over the chord. */
const VICTORY_CALL: Note[] = [
  { at: 0, dur: 0.13, f: 392 },
  { at: 0.15, dur: 0.13, f: 392 },
  { at: 0.3, dur: 0.13, f: 392 },
  { at: 0.45, dur: 1.95, f: 523.25 },
];
/** The chord under the held note: C4, E4, G4. */
const VICTORY_CHORD = [
  { f: 261.63, a: 0.6 },
  { f: 329.63, a: 0.5 },
  { f: 392, a: 0.5 },
];
const STING_RELEASE = 0.5;

/** Victory: a brass call over a drum roll, landing on a held major chord with a cymbal shimmer. */
export function victory(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 3.2);
  addBrass(out, sr, 7, (t: number, p: BrassPoint) => {
    p.a = 0;
    for (const n of VICTORY_CALL) {
      const tn = t - n.at;
      if (tn < 0 || tn > n.dur) continue;
      const held = n.dur > 0.5;
      p.f = n.f * (1 - 0.035 * Math.exp(-tn / 0.02)) * (held ? 1 + 0.005 * Math.sin(TAU * 5.3 * tn) * Math.min(1, tn / 0.4) : 1);
      p.a = Math.min(1, tn / 0.02) * Math.min(1, (n.dur - tn) / (held ? STING_RELEASE : 0.04));
      p.bright = 0.42 + 0.2 * Math.min(1, tn / 0.08);
      return;
    }
  });
  const start = 0.45;
  const end = start + 1.95;
  for (let v = 0; v < VICTORY_CHORD.length; v++) {
    const c = VICTORY_CHORD[v]!;
    const detune = 1 + (v - 1) * 0.0015;
    addBrass(out, sr, 4, (t: number, p: BrassPoint) => {
      p.f = c.f * detune;
      const tn = t - start;
      if (tn < 0 || t > end) {
        p.a = 0;
        return;
      }
      p.a = Math.min(1, tn / 0.08) * Math.min(1, (end - t) / STING_RELEASE) * c.a;
      p.bright = 0.36;
    });
  }
  for (let k = 0; k < 6; k++) addSweep(out, sr, Math.round(k * 0.075 * sr), 160, 80, 0.02, 0.18 + 0.04 * k, 0.07, 0.001);
  const hit = Math.round(start * sr);
  addSweep(out, sr, hit, 120, 50, 0.03, 0.9, 0.3, 0.001);
  addNoise(out, sr, hit, nz, 0.25, 0.9, new Biquad().highpass(sr, 4000), 0.002, 2);
  return normalize(fadeEdges(out, sr, 0.001, 0.2));
}

/** Defeat line: E, D, then C held and sagging, over A minor. */
const DEFEAT_LINE: Note[] = [
  { at: 0, dur: 0.55, f: 329.63 },
  { at: 0.6, dur: 0.55, f: 293.66 },
  { at: 1.2, dur: 1.7, f: 261.63 },
];
const DEFEAT_LOW = [
  { at: 0, f: 220, a: 0.55 },
  { at: 1.2, f: 110, a: 0.5 },
];
const DEFEAT_END = 2.9;

/** Defeat: a dark brass line falling over a low minor drone, slow drum strokes, the last note sagging. */
export function defeat(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 3.4);
  addBrass(out, sr, 5, (t: number, p: BrassPoint) => {
    p.a = 0;
    for (const n of DEFEAT_LINE) {
      const tn = t - n.at;
      if (tn < 0 || tn > n.dur) continue;
      const last = n.dur > 1;
      const sag = last ? 1 - 0.03 * Math.max(0, (tn - 0.9) / 0.8) : 1;
      p.f = n.f * (1 - 0.03 * Math.exp(-tn / 0.03)) * sag;
      p.a = Math.min(1, tn / 0.05) * Math.min(1, (n.dur - tn) / (last ? 0.6 : 0.08)) * 0.9;
      p.bright = 0.28;
      return;
    }
  });
  for (const low of DEFEAT_LOW) {
    addBrass(out, sr, 4, (t: number, p: BrassPoint) => {
      p.f = low.f;
      const tn = t - low.at;
      if (tn < 0 || t > DEFEAT_END) {
        p.a = 0;
        return;
      }
      p.a = Math.min(1, tn / 0.15) * Math.min(1, (DEFEAT_END - t) / 0.7) * low.a;
      p.bright = 0.25;
    });
  }
  addSweep(out, sr, 0, 90, 40, 0.05, 0.8, 0.5, 0.002);
  addSweep(out, sr, Math.round(1.2 * sr), 90, 38, 0.05, 0.9, 0.6, 0.002);
  addNoise(out, sr, 0, nz, 0.15, 0.03, new Biquad().lowpass(sr, 700), 0.001, 0.2);
  return normalize(fadeEdges(out, sr, 0.001, 0.2));
}

// ---- Capture drums (a loop) ----

/** One bar of war drums, 8 beats: accent per beat, 0 for a rest (a rim click). */
const DRUM_BAR = [1, 0, 0.55, 0.7, 1, 0, 0.6, 0.85];
/** Length of the capture drum loop (s): one bar. */
export const CAPTURE_LOOP_SECONDS = 2.4;
/** Render rate of the loop (low drums and rim clicks need no more). */
export const CAPTURE_LOOP_RATE = 16000;

/**
 * Capture drums: one bar of big war drums with rim clicks on the rests, rendered over two bars and the
 * second folded back onto the first, so the ringing tails wrap round and the loop has no seam.
 */
export function captureDrumLoop(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const n = Math.round(CAPTURE_LOOP_SECONDS * sr);
  const two = new Float32Array(n * 2);
  const beat = CAPTURE_LOOP_SECONDS / DRUM_BAR.length;
  const lp = new Biquad().lowpass(sr, 1100);
  const hp = new Biquad().highpass(sr, 1500);
  for (let k = 0; k < DRUM_BAR.length; k++) {
    const a = DRUM_BAR[k]!;
    const s = Math.round(k * beat * sr);
    if (a > 0) {
      addSweep(two, sr, s, nz.range(118, 128), 56, 0.025, a, 0.25, 0.001);
      addPartial(two, sr, s, 84, a * 0.3, 0.18, 0, 0.003);
      addNoise(two, sr, s, nz, a * 0.4, 0.015, lp, 0.0005, 0.15);
    } else {
      addPartial(two, sr, s, nz.range(900, 1100), 0.18, 0.012, 0, 0.0002);
      addNoise(two, sr, s, nz, 0.15, 0.004, hp, 0.0001, 0.03);
    }
  }
  const loop = new Float32Array(n);
  for (let i = 0; i < n; i++) loop[i] = two[i]! + two[i + n]!;
  return normalize(loop);
}
