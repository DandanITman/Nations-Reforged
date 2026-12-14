// The game's sound effects, synthesised from scratch (no files): each renders one variant into a
// sample array for a seed. Pure TypeScript; GameAudio turns them into AudioBuffers at start-up.
// Siege, trap and outcome sounds (milestone 4) render in siegeSounds.ts; army, general, field work and
// alarm sounds (milestone 5) in armySounds.ts; objective, event and countdown sounds (milestone 7) in
// objectiveSounds.ts.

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
import {
  ballista,
  blast,
  crumble,
  defeat,
  firepot,
  gong,
  ram,
  signalHorn,
  sizzle,
  sling,
  stoneHit,
  trapSnap,
  trapThump,
  trebuchet,
  victory,
} from './siegeSounds';
import { attackHorn, bellRelease, bellRing, bellToll, dig, disarm, forcedMarch, inspire, lament, rallyCall, splinter } from './armySounds';
import { announce, coinShower, countBeat, countTick, damBreak, discover, relicChime, warHorn, wonderFanfare } from './objectiveSounds';
import { crackle, torchWhoosh } from './torchSounds';
import { bark, growl } from './beastSounds';

export type SoundId =
  | 'twang'
  | 'whoosh'
  | 'thud'
  | 'hit'
  | 'swish'
  | 'clang'
  | 'knock'
  | 'tick'
  | 'crack'
  | 'boom'
  | 'roar'
  | 'shotThud'
  | 'hooves'
  | 'chargeHorn'
  | 'routHorn'
  | 'drum'
  | 'bell'
  | 'chop'
  | 'clink'
  | 'hammer'
  | 'chime'
  | 'coins'
  | 'trainHorn'
  | 'fanfare'
  | 'refused'
  | 'pageTurn'
  // Sieges, traps, capture and outcome (milestone 4).
  | 'trebuchet'
  | 'stoneHit'
  | 'ballista'
  | 'sling'
  | 'firepot'
  | 'ram'
  | 'crumble'
  | 'trapThump'
  | 'trapSnap'
  | 'sizzle'
  | 'blast'
  | 'gong'
  | 'signalHorn'
  | 'victory'
  | 'defeat'
  // Armies, generals, field works and alarms (milestone 5).
  | 'attackHorn'
  | 'bellToll'
  | 'rallyCall'
  | 'inspire'
  | 'forcedMarch'
  | 'lament'
  | 'dig'
  | 'splinter'
  | 'disarm'
  // Objectives, events and countdowns (milestone 7).
  | 'discover'
  | 'relicChime'
  | 'warHorn'
  | 'announce'
  | 'damBreak'
  | 'wonderFanfare'
  | 'countTick'
  | 'countBeat'
  | 'coinShower'
  // Town bell (play-test round 1)
  | 'bellRing'
  | 'bellRelease'
  // Torches and building fires (play-test round 2)
  | 'torchWhoosh'
  | 'crackle'
  // Guard animals (play-test round 5)
  | 'bark'
  | 'growl'
  | 'musketVolley'
  // Sample-only sounds (play-test round 8): no synth render and not in SOUND_LIST or SOUND_INDEX.
  // They live in samples.ts SAMPLE_ONLY (index them with AUDIO_INDEX) and play recorded files only.
  | 'swordArmor'
  | 'shieldBash'
  | 'fleshHit'
  | 'arrowFlesh'
  | 'arrowShield'
  | 'arrowGround'
  | 'volley'
  | 'gunVolley'
  | 'warCry'
  | 'yell'
  | 'deathCry'
  | 'groan'
  | 'buildPlace'
  | 'battleBed'
  // Play-test round 15: farmers hoeing their fields and miners' picks on the deposit (recorded files only).
  | 'plow'
  | 'pick';

export interface SoundDef {
  id: SoundId;
  variants: number;
  /** Render sample rate in Hz, or 0 for the audio context's rate. Low sounds use a lower rate. */
  rate: number;
  render: (sr: number, seed: number) => Float32Array;
  /** Level at the listener before distance (0 to 1). */
  gain: number;
  /** Distance in meters where the level has dropped to about 0.7 (inverse distance beyond). */
  ref: number;
  /** Random playback rate change, +- this fraction. */
  pitchJitter: number;
  /** Seconds between voices of this sound. Events in between merge into the next voice. */
  minGap: number;
  /** Most layered copies when events merge, spread over `spread` seconds. */
  maxLayers: number;
  spread: number;
  /** Voice stealing rank (higher keeps its voice). */
  priority: number;
  /** Reverb send factor. */
  reverb: number;
}

/** Sample rate for low, long sounds (cannon, hooves, drums): half the work, nothing lost. */
const LOW_RATE = 24000;
/** Rumbles and ringing metal with nothing above 8 kHz (collapses, the gong). */
const DEEP_RATE = 16000;
/** Hiss up to about 12 kHz (hot oil). */
const HISS_RATE = 32000;
const TAU = Math.PI * 2;

// ---- Bows and arrows ----

/** Bow release: a plucked string (Karplus-Strong) with the limb's thwack and the arm's thump. */
function twang(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.6);
  const f0 = nz.range(88, 135);
  const n = Math.max(2, Math.round(sr / f0));
  const line = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    lp += (nz.white() - lp) * 0.55;
    line[i] = lp;
  }
  const g = Math.pow(0.001, 1 / (f0 * nz.range(0.22, 0.34)));
  let idx = 0;
  for (let i = 0; i < out.length; i++) {
    const a = line[idx]!;
    const next = idx + 1 === n ? 0 : idx + 1;
    line[idx] = g * 0.5 * (a + line[next]!);
    idx = next;
    out[i] = a * 0.9;
  }
  addNoise(out, sr, 0, nz, 0.5, 0.004, new Biquad().bandpass(sr, nz.range(1300, 1900), 0.8));
  addSweep(out, sr, 0, 110, 60, 0.03, 0.55, 0.05);
  return normalize(fadeEdges(out, sr));
}

/** Air rushing past: band-passed noise that swells and sweeps up then down. */
function sweepNoise(sr: number, seed: number, dur: number, lo: number, hi: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, dur);
  const bp = new Biquad();
  const n = out.length;
  const peak = nz.range(0.35, 0.5);
  let env = 0;
  for (let i = 0; i < n; i++) {
    if (i % 32 === 0) {
      const t = i / n;
      env = t < peak ? (t / peak) * (t / peak) : Math.pow((1 - t) / (1 - peak), 1.5);
      bp.bandpass(sr, lo + (hi - lo) * env, 1.3);
    }
    out[i] = bp.run(nz.white()) * env;
  }
  return normalize(fadeEdges(out, sr));
}

const whoosh = (sr: number, seed: number): Float32Array => sweepNoise(sr, seed, 0.5, 480, 2000);
const swish = (sr: number, seed: number): Float32Array => sweepNoise(sr, seed, 0.22, 750, 2700);

/** Arrow into earth: a dull thump and the shaft quivering. */
function thud(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.3);
  addSweep(out, sr, 0, nz.range(130, 170), 55, 0.02, 1, 0.035);
  addNoise(out, sr, 0, nz, 0.7, 0.01, new Biquad().lowpass(sr, 900));
  addPartial(out, sr, Math.round(0.005 * sr), nz.range(210, 300), 0.18, 0.09, nz.unit() * TAU);
  return normalize(fadeEdges(out, sr));
}

/** A blow or shot landing on a body: muffled and short (no gore in sound either). */
function hit(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.25);
  addNoise(out, sr, 0, nz, 1, 0.025, new Biquad().lowpass(sr, nz.range(450, 700), 0.9), 0.001);
  addSweep(out, sr, 0, 120, 70, 0.03, 0.6, 0.05);
  return normalize(fadeEdges(out, sr));
}

// ---- Melee ----

const CLANG_RATIO = [1, 1.47, 2.09, 2.56, 3.39, 4.17, 5.43];
const CLANG_AMP = [1, 0.55, 0.7, 0.4, 0.35, 0.25, 0.2];

/** Blade on blade: inharmonic ringing partials, each with a slightly detuned twin that beats. */
function clang(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.9);
  const f0 = nz.range(520, 900);
  for (let k = 0; k < CLANG_RATIO.length; k++) {
    const f = f0 * CLANG_RATIO[k]! * nz.range(0.985, 1.015);
    const a = CLANG_AMP[k]! * nz.range(0.6, 1.2);
    const tau = (0.42 / (1 + 0.55 * k)) * nz.range(0.8, 1.2);
    addPartial(out, sr, 0, f, a, tau, nz.unit() * TAU);
    addPartial(out, sr, 0, f + nz.range(1.5, 4), a * 0.45, tau * 0.9, nz.unit() * TAU);
  }
  addNoise(out, sr, 0, nz, 1.2, 0.0025, new Biquad().highpass(sr, 2500));
  return normalize(fadeEdges(out, sr, 0.0002, 0.05));
}

const KNOCK_MODE = [1, 1.62, 2.71, 4.1];
const KNOCK_TAU = [0.07, 0.045, 0.028, 0.016];
const KNOCK_AMP = [1, 0.7, 0.5, 0.3];

/** Blow on a wooden shield: a few short wooden modes, a knock of noise and a body thump. */
function knock(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.3);
  const f0 = nz.range(170, 240);
  for (let k = 0; k < KNOCK_MODE.length; k++) {
    addPartial(out, sr, 0, f0 * KNOCK_MODE[k]! * nz.range(0.95, 1.05), KNOCK_AMP[k]!, KNOCK_TAU[k]!, nz.unit() * TAU);
  }
  addNoise(out, sr, 0, nz, 0.9, 0.007, new Biquad().bandpass(sr, nz.range(800, 1200), 1.2));
  addSweep(out, sr, 0, 110, 70, 0.02, 0.5, 0.04);
  return normalize(fadeEdges(out, sr));
}

/** Armour glance: a tiny bright metallic tick with a hint of scrape. */
function tick(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.15);
  addPartial(out, sr, 0, 2900 * nz.range(0.9, 1.1), 1, 0.03, nz.unit() * TAU);
  addPartial(out, sr, 0, 4100 * nz.range(0.9, 1.1), 0.7, 0.02, nz.unit() * TAU);
  addPartial(out, sr, 0, 5600 * nz.range(0.9, 1.1), 0.5, 0.012, nz.unit() * TAU);
  addNoise(out, sr, 0, nz, 0.8, 0.0015, new Biquad().highpass(sr, 3000));
  addNoise(out, sr, Math.round(0.004 * sr), nz, 0.15, 0.025, new Biquad().bandpass(sr, 3500, 2));
  return normalize(fadeEdges(out, sr, 0.0002, 0.02));
}

// ---- Gunpowder ----

/** Musket: a sharp noise crack, a short body and boom, a rolling tail and a slap back off the field. */
function crack(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 1.2);
  const direct = buffer(sr, 0.25);
  addNoise(direct, sr, 0, nz, 1, 0.0045, new Biquad().highpass(sr, 700), 0.0002);
  addNoise(direct, sr, 0, nz, 1.1, 0.035, new Biquad().lowpass(sr, nz.range(1300, 1900), 0.8), 0.0004);
  addSweep(direct, sr, 0, nz.range(90, 110), 45, 0.04, 0.9, 0.075);
  mixInto(out, direct, 0, 1);
  addNoise(out, sr, Math.round(0.01 * sr), nz, 0.2, 0.3, new Biquad().lowpass(sr, 650), 0.02);
  mixInto(out, direct, Math.round(nz.range(0.13, 0.22) * sr), 0.16, new Biquad().lowpass(sr, 1200));
  mixInto(out, direct, Math.round(nz.range(0.35, 0.5) * sr), 0.07, new Biquad().lowpass(sr, 700));
  return normalize(fadeEdges(out, sr, 0.0001, 0.05));
}

/**
 * A rank's musket volley (play-test round 9): six or so cracks ragged over a fifth of a second, one
 * heavy thump under them, a long rolling tail and the slap back off the field. Played once per volley
 * (the gunVolley cue) on top of each shot's own crack, while no recorded volley file is loaded.
 */
function musketVolley(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 2.2);
  const direct = buffer(sr, 0.5);
  const guns = 5 + Math.floor(nz.unit() * 3);
  for (let g = 0; g < guns; g++) {
    const at = Math.round(nz.unit() * nz.unit() * 0.22 * sr);
    const a = nz.range(0.6, 1);
    addNoise(direct, sr, at, nz, a, 0.004, new Biquad().highpass(sr, nz.range(600, 900)), 0.0002);
    addNoise(direct, sr, at, nz, a * 1.1, 0.04, new Biquad().lowpass(sr, nz.range(1200, 1900), 0.8), 0.0004);
  }
  addSweep(direct, sr, 0, nz.range(80, 95), 38, 0.05, 1.3, 0.12);
  mixInto(out, direct, 0, 1);
  addRumble(out, sr, nz, Math.round(0.03 * sr), 0.9, 0.55, 420, 0.06);
  addNoise(out, sr, Math.round(0.02 * sr), nz, 0.3, 0.4, new Biquad().lowpass(sr, 700), 0.03);
  mixInto(out, direct, Math.round(nz.range(0.28, 0.4) * sr), 0.22, new Biquad().lowpass(sr, 1100));
  mixInto(out, direct, Math.round(nz.range(0.7, 0.95) * sr), 0.1, new Biquad().lowpass(sr, 600));
  return normalize(fadeEdges(out, sr, 0.0001, 0.2));
}

/** Cannon: a deep thump and blast, a long rolling rumble, and echoes off the hills. */
function boom(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 4.5);
  const blast = buffer(sr, 0.8);
  addSweep(blast, sr, 0, nz.range(70, 85), 30, 0.12, 1, 0.42, 0.003);
  addNoise(blast, sr, 0, nz, 1.3, 0.055, new Biquad().lowpass(sr, 2400, 0.8), 0.0005);
  addNoise(blast, sr, 0, nz, 0.5, 0.008, new Biquad().highpass(sr, 900), 0.0002);
  mixInto(out, blast, 0, 1);
  addRumble(out, sr, nz, Math.round(0.03 * sr), 0.85, 1.3, 200, 0.08);
  mixInto(out, blast, Math.round(nz.range(0.4, 0.55) * sr), 0.24, new Biquad().lowpass(sr, 500));
  mixInto(out, blast, Math.round(nz.range(1.1, 1.5) * sr), 0.12, new Biquad().lowpass(sr, 350));
  return normalize(fadeEdges(out, sr, 0.0002, 0.3));
}

/** Canister: the roar and crackle of the balls tearing through (played over the cannon's boom). */
function roar(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 2);
  const bp = new Biquad().bandpass(sr, 1800, 0.9);
  const lp = new Biquad().lowpass(sr, 900, 0.7);
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const env = t < 0.02 ? t / 0.02 : Math.exp(-(t - 0.02) / 0.4);
    const imp = nz.unit() < 0.06 * Math.exp(-t / 0.5) ? nz.white() * 3 : 0;
    const w = nz.white();
    out[i] = (bp.run(w * 0.6 + imp) * 0.8 + lp.run(w) * 0.5) * env;
  }
  return normalize(fadeEdges(out, sr, 0.0005, 0.1));
}

/** Round shot striking the ground: a heavy thud and a spray of grit. */
function shotThud(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.7);
  addSweep(out, sr, 0, 75, 32, 0.05, 1, 0.14);
  addNoise(out, sr, 0, nz, 0.8, 0.07, new Biquad().lowpass(sr, 1000), 0.002);
  const lp = new Biquad().lowpass(sr, 3000);
  const n = Math.min(out.length, Math.round(0.4 * sr));
  for (let i = 0; i < n; i++) {
    const imp = nz.unit() < 0.03 * Math.exp(-i / sr / 0.15) ? nz.white() : 0;
    out[i] = out[i]! + lp.run(imp) * 0.9;
  }
  return normalize(fadeEdges(out, sr));
}

// ---- Cavalry, signals and veterancy ----

const GALLOP = [0, 0.1, 0.19, 0.27];

/** A charge: many horses galloping (four beat hoof thuds) over a ground rumble; swells then fades. */
function hooves(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const dur = 3.8;
  const out = buffer(sr, dur);
  const end = dur - 0.1;
  const env = (t: number): number => Math.min(1, t / 0.7) * Math.min(1, Math.max(0, (end - t) / 1.2));
  // A few hoof thuds rendered once, then mixed in many times.
  const thuds: Float32Array[] = [];
  for (let k = 0; k < 4; k++) {
    const t = buffer(sr, 0.12);
    const pitch = 0.85 + k * 0.12;
    addSweep(t, sr, 0, 140 * pitch, 70 * pitch, 0.015, 1, 0.035, 0.001);
    addNoise(t, sr, 0, nz, 0.5, 0.012, new Biquad().lowpass(sr, 500, 0.8), 0.0005);
    thuds.push(fadeEdges(t, sr, 0.0005, 0.02));
  }
  for (let h = 0; h < 9; h++) {
    const stride = nz.range(0.42, 0.5);
    const thud = thuds[h % thuds.length]!;
    const level = nz.range(0.6, 1);
    let t = nz.range(0, stride);
    while (t < end) {
      for (let b = 0; b < GALLOP.length; b++) {
        const tb = t + GALLOP[b]! + nz.range(-0.01, 0.01);
        if (tb >= end) break;
        const a = env(tb) * level * (b === 0 ? 1 : 0.8);
        if (a >= 0.02) mixInto(out, thud, Math.round(tb * sr), a);
      }
      t += stride * nz.range(0.95, 1.05);
    }
  }
  const bed = buffer(sr, dur);
  addRumble(bed, sr, nz, 0, 0.35, 1e3, 140, 0.01);
  for (let i = 0; i < out.length; i++) out[i] = out[i]! + bed[i]! * env(i / sr);
  return normalize(fadeEdges(out, sr, 0.001, 0.1));
}

interface Note {
  at: number;
  dur: number;
  f: number;
}

/** Horn notes from the natural harmonic series: a rising call with a long top note. */
const CHARGE_CALL: Note[] = [
  { at: 0, dur: 0.14, f: 392 },
  { at: 0.17, dur: 0.14, f: 523.3 },
  { at: 0.34, dur: 0.14, f: 659.3 },
  { at: 0.51, dur: 0.95, f: 784 },
];

/** Cavalry horn: the charge call. */
function chargeHorn(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 1.7);
  addBrass(out, sr, 12, (t: number, p: BrassPoint) => {
    p.a = 0;
    for (const n of CHARGE_CALL) {
      const tn = t - n.at;
      if (tn < 0 || tn > n.dur) continue;
      const atk = Math.min(1, tn / 0.025);
      const rel = Math.min(1, (n.dur - tn) / 0.05);
      const vib = 1 + 0.006 * Math.sin(TAU * 5.5 * tn) * Math.min(1, Math.max(0, (tn - 0.25) / 0.25));
      p.f = n.f * (1 - 0.05 * Math.exp(-tn / 0.025)) * vib;
      p.a = atk * rel * (n.dur > 0.5 ? 1 : 0.85);
      p.bright = 0.45 + 0.3 * Math.min(1, tn / 0.05);
      return;
    }
  });
  addNoise(out, sr, 0, nz, 0.02, 1.5, new Biquad().highpass(sr, 2000), 0.02, 1.5);
  return normalize(fadeEdges(out, sr, 0.001, 0.08));
}

/** Rout horn: a short note, then a long one that sags and wavers downward. Kept for a retreat horn. */
function routHorn(sr: number, seed: number): Float32Array {
  const out = buffer(sr, 2.6);
  void seed;
  addBrass(out, sr, 10, (t: number, p: BrassPoint) => {
    p.bright = 0.38;
    if (t < 0.4) {
      p.f = 330 * (1 - 0.04 * Math.exp(-t / 0.03));
      p.a = Math.min(1, t / 0.06) * Math.min(1, (0.4 - t) / 0.06) * 0.8;
      return;
    }
    const tn = t - 0.45;
    if (tn < 0 || tn > 2) {
      p.a = 0;
      return;
    }
    const fall = tn < 0.55 ? 0 : 1 - Math.exp(-(tn - 0.55) / 0.5);
    p.f = 294 * Math.pow(220 / 294, fall) * (1 + 0.01 * Math.sin(TAU * 4.5 * tn));
    p.a = Math.min(1, tn / 0.08) * Math.min(1, (2 - tn) / 0.35);
  });
  return normalize(fadeEdges(out, sr, 0.001, 0.1));
}

const DRUM_HITS = [0, 0.3, 0.6, 1];
const DRUM_ACCENT = [0.75, 0.6, 0.7, 1];

/** Rally drum: four big skin hits, the last one accented. */
function drum(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 2);
  const lp = new Biquad().lowpass(sr, 1400);
  for (let k = 0; k < DRUM_HITS.length; k++) {
    const start = Math.round(DRUM_HITS[k]! * sr);
    const a = DRUM_ACCENT[k]!;
    addSweep(out, sr, start, 150, 62, 0.025, a, 0.33, 0.001);
    addPartial(out, sr, start, 95, a * 0.25, 0.2);
    addNoise(out, sr, start, nz, a * 0.45, 0.018, lp, 0.0005, 0.2);
  }
  return normalize(fadeEdges(out, sr, 0.001, 0.1));
}

const BELL_RATIO = [0.5, 1, 1.19, 1.5, 2, 2.52, 2.66, 3.01];
const BELL_AMP = [0.3, 1, 0.45, 0.25, 0.4, 0.18, 0.12, 0.1];
const BELL_TAU = [1.8, 1.3, 0.9, 0.8, 0.55, 0.35, 0.3, 0.22];

/** Rank up: a soft, warm bell. */
function bell(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 2.8);
  const f0 = 784;
  for (let k = 0; k < BELL_RATIO.length; k++) {
    addPartial(out, sr, 0, f0 * BELL_RATIO[k]!, BELL_AMP[k]!, BELL_TAU[k]!, nz.unit() * TAU, 0.004);
  }
  addNoise(out, sr, 0, nz, 0.1, 0.004, new Biquad().lowpass(sr, 3000));
  return normalize(fadeEdges(out, sr, 0.001, 0.2));
}

// ---- Economy: work, buildings, trade, training, research and ages ----

const CHOP_MODE = [1, 1.58, 2.37, 3.62];
const CHOP_AMP = [1, 0.6, 0.4, 0.22];
const CHOP_TAU = [0.09, 0.06, 0.035, 0.02];

/** Axe into a trunk: the bite of the blade, the dull wooden ring of the log and a crackle of fibres. */
function chop(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.5);
  const f0 = nz.range(120, 165);
  for (let k = 0; k < CHOP_MODE.length; k++) {
    addPartial(out, sr, 0, f0 * CHOP_MODE[k]! * nz.range(0.96, 1.04), CHOP_AMP[k]!, CHOP_TAU[k]!, nz.unit() * TAU, 0.0008);
  }
  addNoise(out, sr, 0, nz, 1.2, 0.005, new Biquad().bandpass(sr, nz.range(1600, 2400), 0.9), 0.0002);
  addSweep(out, sr, 0, 130, 62, 0.02, 0.8, 0.045);
  addCrackle(out, sr, nz, Math.round(0.006 * sr), 0.12, 0.04, 0.04, 0.5, new Biquad().highpass(sr, 1800));
  return normalize(fadeEdges(out, sr));
}

/** Pick on rock: a hard metallic ping, the crunch of chipped stone and a trickle of grit. */
function clink(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.45);
  const f0 = nz.range(1800, 2500);
  addPartial(out, sr, 0, f0, 1, 0.07, nz.unit() * TAU, 0.0003);
  addPartial(out, sr, 0, f0 * nz.range(2.6, 2.9), 0.55, 0.04, nz.unit() * TAU, 0.0003);
  addPartial(out, sr, 0, f0 * nz.range(4.9, 5.6), 0.3, 0.02, nz.unit() * TAU, 0.0003);
  addNoise(out, sr, 0, nz, 1, 0.0025, new Biquad().highpass(sr, 2800), 0.0001);
  addNoise(out, sr, 0, nz, 0.7, 0.018, new Biquad().bandpass(sr, nz.range(550, 850), 0.8), 0.0004);
  addSweep(out, sr, 0, 160, 80, 0.015, 0.35, 0.03);
  addCrackle(out, sr, nz, Math.round(0.02 * sr), 0.25, 0.012, 0.1, 0.6, new Biquad().bandpass(sr, 3500, 1.2));
  return normalize(fadeEdges(out, sr));
}

/** Hammering: two or three blows on plank and nail, the last one hardest. */
function hammer(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.95);
  const taps = nz.unit() < 0.5 ? 2 : 3;
  let at = 0;
  for (let k = 0; k < taps; k++) {
    const s = Math.round(at * sr);
    const a = k === taps - 1 ? 1 : nz.range(0.55, 0.8);
    const f0 = nz.range(360, 480);
    addPartial(out, sr, s, f0, a, 0.035, nz.unit() * TAU, 0.0005);
    addPartial(out, sr, s, f0 * nz.range(2.2, 2.5), a * 0.5, 0.02, nz.unit() * TAU, 0.0005);
    // The steel head on the nail: a short bright ping.
    addPartial(out, sr, s, nz.range(2700, 3300), a * 0.4, 0.03, nz.unit() * TAU, 0.0003);
    addNoise(out, sr, s, nz, a * 0.9, 0.004, new Biquad().bandpass(sr, nz.range(1400, 2000), 1), 0.0002, 0.05);
    addSweep(out, sr, s, 140, 80, 0.012, a * 0.4, 0.025);
    at += nz.range(0.24, 0.32);
  }
  return normalize(fadeEdges(out, sr));
}

const CHIME_RATIO = [1, 2, 3, 4.16];
const CHIME_AMP = [1, 0.22, 0.1, 0.05];
const CHIME_TAU = [0.75, 0.45, 0.28, 0.16];
/** A rising fifth: G5 then D6. */
const CHIME_NOTES = [
  { at: 0, f: 783.99, a: 0.8 },
  { at: 0.14, f: 1174.66, a: 1 },
];

/** Building done: a soft two-note chime. */
function chime(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 2.6);
  for (const n of CHIME_NOTES) {
    const s = Math.round(n.at * sr);
    for (let k = 0; k < CHIME_RATIO.length; k++) {
      addPartial(out, sr, s, n.f * CHIME_RATIO[k]!, n.a * CHIME_AMP[k]!, CHIME_TAU[k]!, nz.unit() * TAU, 0.006);
    }
  }
  return normalize(fadeEdges(out, sr, 0.001, 0.2));
}

/** Coins: a handful chinking into a purse, bright inharmonic pings over a soft thump. */
function coins(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.8);
  addSweep(out, sr, 0, 210, 120, 0.02, 0.25, 0.04);
  addNoise(out, sr, 0, nz, 0.25, 0.02, new Biquad().bandpass(sr, 900, 0.8), 0.001, 0.1);
  const pings = 6 + Math.floor(nz.unit() * 4);
  for (let k = 0; k < pings; k++) {
    const at = k === 0 ? 0.005 : 0.01 + Math.pow(nz.unit(), 1.6) * 0.4;
    const s = Math.round(at * sr);
    const f = nz.range(3200, 5600);
    const a = nz.range(0.4, 1);
    addPartial(out, sr, s, f, a, nz.range(0.05, 0.12), nz.unit() * TAU, 0.0003);
    addPartial(out, sr, s, f * nz.range(1.38, 1.5), a * 0.6, nz.range(0.03, 0.07), nz.unit() * TAU, 0.0003);
    addPartial(out, sr, s, f * nz.range(2.3, 2.6), a * 0.3, 0.025, nz.unit() * TAU, 0.0003);
    addNoise(out, sr, s, nz, a * 0.4, 0.0015, new Biquad().highpass(sr, 4000), 0.0001, 0.02);
  }
  return normalize(fadeEdges(out, sr));
}

/** Two soft wooden notes, G3 then C4, like a marimba. */
const TRAIN_NOTES = [
  { at: 0, f: 196, a: 0.8 },
  { at: 0.12, f: 261.63, a: 1 },
];

/** Unit trained: a short, soft wooden tap (play-test round 5: the horn call grated when units kept coming). */
function trainHorn(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.7);
  for (const n of TRAIN_NOTES) {
    const s = Math.round(n.at * sr);
    addPartial(out, sr, s, n.f, n.a, 0.22, nz.unit() * TAU, 0.006);
    addPartial(out, sr, s, n.f * 3.93, n.a * 0.18, 0.04, nz.unit() * TAU, 0.002);
    addPartial(out, sr, s, n.f * 2, n.a * 0.12, 0.09, nz.unit() * TAU, 0.004);
  }
  return normalize(fadeEdges(out, sr, 0.001, 0.08));
}

/** Fanfare voices: C4, E4, G4, then the high C on top, each entering in turn and all holding together. */
const FANFARE = [
  { at: 0, f: 261.63, a: 0.75 },
  { at: 0.15, f: 329.63, a: 0.65 },
  { at: 0.3, f: 392, a: 0.65 },
  { at: 0.45, f: 523.25, a: 0.8 },
];
const FANFARE_END = 1.95;
const FANFARE_RELEASE = 0.4;
/** Four brass voices are the costliest render: a low rate and 8 harmonics (the rest are under 2 percent) keep it quick. */
const FANFARE_RATE = 16000;
const FANFARE_HARMONICS = 8;

/** Age up: a short rising brass chord over a soft drum and a shimmer. */
function fanfare(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 2.5);
  for (let v = 0; v < FANFARE.length; v++) {
    const n = FANFARE[v]!;
    // A hair of detune between the voices, so the chord sounds played.
    const detune = 1 + (v - 1.5) * 0.0015;
    addBrass(out, sr, FANFARE_HARMONICS, (t: number, p: BrassPoint) => {
      const tn = t - n.at;
      p.f = n.f * detune;
      if (tn < 0 || t > FANFARE_END) {
        p.a = 0;
        return;
      }
      const rel = Math.min(1, (FANFARE_END - t) / FANFARE_RELEASE);
      const vib = 1 + 0.005 * Math.sin(TAU * 5.2 * tn + v) * Math.min(1, Math.max(0, (tn - 0.3) / 0.3));
      p.f *= (1 - 0.035 * Math.exp(-tn / 0.025)) * vib;
      p.a = Math.min(1, tn / 0.035) * rel * (0.85 + 0.15 * Math.min(1, tn / 0.4)) * n.a;
      p.bright = 0.35 + 0.25 * Math.min(1, tn / 0.08) * rel;
    });
  }
  const top = Math.round(0.45 * sr);
  addSweep(out, sr, top, 120, 55, 0.03, 0.6, 0.3, 0.002);
  addNoise(out, sr, top, nz, 0.06, 0.5, new Biquad().highpass(sr, 3000), 0.02, 1.2);
  return normalize(fadeEdges(out, sr, 0.001, 0.1));
}

/** Refused order: a low, dull wooden click. */
function refused(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.2);
  addSweep(out, sr, 0, 210, 95, 0.012, 1, 0.03, 0.0005);
  addPartial(out, sr, 0, 140, 0.5, 0.05, 0, 0.001);
  addNoise(out, sr, 0, nz, 0.5, 0.002, new Biquad().lowpass(sr, 1800), 0.0002);
  return normalize(fadeEdges(out, sr));
}

/** Research done: a page turning, a papery swish with a little crinkle, then the soft flap as it lands. */
function pageTurn(sr: number, seed: number): Float32Array {
  const nz = new Noise(seed);
  const out = buffer(sr, 0.6);
  const ns = Math.round(nz.range(0.3, 0.38) * sr);
  const bp = new Biquad();
  const hp = new Biquad().highpass(sr, 2500);
  let env = 0;
  for (let i = 0; i < ns; i++) {
    if (i % 32 === 0) {
      const t = i / ns;
      env = Math.pow(Math.sin(Math.PI * t), 1.5);
      bp.bandpass(sr, 1400 + 3200 * t, 0.9);
    }
    const crinkle = nz.unit() < 0.02 * env ? nz.white() * 2.5 : 0;
    out[i] = bp.run(nz.white()) * env * 0.8 + hp.run(crinkle) * 0.5;
  }
  const land = ns - Math.round(0.02 * sr);
  addNoise(out, sr, land, nz, 0.5, 0.025, new Biquad().lowpass(sr, 900), 0.002, 0.15);
  addSweep(out, sr, land, 110, 70, 0.02, 0.2, 0.04);
  return normalize(fadeEdges(out, sr));
}

const def = (
  id: SoundId,
  render: SoundDef['render'],
  o: Omit<SoundDef, 'id' | 'render'>,
): SoundDef => ({ id, render, ...o });

/** Every sound, in a fixed order (GameAudio indexes its buckets by position). */
export const SOUND_LIST: readonly SoundDef[] = [
  def('twang', twang, { variants: 4, rate: 0, gain: 0.35, ref: 22, pitchJitter: 0.06, minGap: 0.05, maxLayers: 4, spread: 0.12, priority: 1, reverb: 0.3 }),
  def('whoosh', whoosh, { variants: 3, rate: 0, gain: 0.2, ref: 16, pitchJitter: 0.1, minGap: 0.08, maxLayers: 3, spread: 0.25, priority: 0.6, reverb: 0.2 }),
  def('thud', thud, { variants: 3, rate: 0, gain: 0.4, ref: 18, pitchJitter: 0.12, minGap: 0.04, maxLayers: 4, spread: 0.15, priority: 0.8, reverb: 0.2 }),
  def('hit', hit, { variants: 3, rate: 0, gain: 0.45, ref: 16, pitchJitter: 0.12, minGap: 0.05, maxLayers: 3, spread: 0.08, priority: 1, reverb: 0.15 }),
  def('swish', swish, { variants: 2, rate: 0, gain: 0.16, ref: 12, pitchJitter: 0.12, minGap: 0.08, maxLayers: 2, spread: 0.1, priority: 0.4, reverb: 0.1 }),
  def('clang', clang, { variants: 4, rate: 0, gain: 0.42, ref: 22, pitchJitter: 0.12, minGap: 0.06, maxLayers: 3, spread: 0.1, priority: 1.2, reverb: 0.35 }),
  def('knock', knock, { variants: 3, rate: 0, gain: 0.45, ref: 20, pitchJitter: 0.12, minGap: 0.05, maxLayers: 3, spread: 0.1, priority: 1, reverb: 0.25 }),
  def('tick', tick, { variants: 3, rate: 0, gain: 0.3, ref: 14, pitchJitter: 0.12, minGap: 0.05, maxLayers: 3, spread: 0.08, priority: 0.8, reverb: 0.2 }),
  def('crack', crack, { variants: 4, rate: 0, gain: 0.7, ref: 60, pitchJitter: 0.08, minGap: 0.06, maxLayers: 6, spread: 0.14, priority: 2, reverb: 0.5 }),
  def('boom', boom, { variants: 2, rate: LOW_RATE, gain: 1, ref: 140, pitchJitter: 0.06, minGap: 0, maxLayers: 1, spread: 0, priority: 4, reverb: 0.6 }),
  def('roar', roar, { variants: 2, rate: LOW_RATE, gain: 0.75, ref: 110, pitchJitter: 0.05, minGap: 0, maxLayers: 1, spread: 0, priority: 3.5, reverb: 0.5 }),
  def('shotThud', shotThud, { variants: 2, rate: LOW_RATE, gain: 0.55, ref: 40, pitchJitter: 0.1, minGap: 0.08, maxLayers: 2, spread: 0.06, priority: 1.5, reverb: 0.35 }),
  def('hooves', hooves, { variants: 1, rate: LOW_RATE, gain: 0.6, ref: 60, pitchJitter: 0.05, minGap: 0.5, maxLayers: 2, spread: 0.4, priority: 2.5, reverb: 0.3 }),
  def('chargeHorn', chargeHorn, { variants: 1, rate: LOW_RATE, gain: 0.5, ref: 120, pitchJitter: 0.02, minGap: 1.2, maxLayers: 1, spread: 0, priority: 3, reverb: 0.5 }),
  def('routHorn', routHorn, { variants: 1, rate: LOW_RATE, gain: 0.5, ref: 160, pitchJitter: 0.03, minGap: 1.5, maxLayers: 1, spread: 0, priority: 3, reverb: 0.55 }),
  def('drum', drum, { variants: 1, rate: LOW_RATE, gain: 0.5, ref: 120, pitchJitter: 0.03, minGap: 1.5, maxLayers: 1, spread: 0, priority: 2.5, reverb: 0.4 }),
  def('bell', bell, { variants: 1, rate: 0, gain: 0.3, ref: 200, pitchJitter: 0.02, minGap: 0.8, maxLayers: 1, spread: 0, priority: 2, reverb: 0.4 }),
  // Economy. Work sounds are quiet, low priority and rate limited; UI cues (ref 1000) are heard anywhere.
  def('chop', chop, { variants: 4, rate: 0, gain: 0.3, ref: 16, pitchJitter: 0.08, minGap: 0.4, maxLayers: 2, spread: 0.18, priority: 0.3, reverb: 0.35 }),
  def('clink', clink, { variants: 4, rate: 0, gain: 0.22, ref: 14, pitchJitter: 0.08, minGap: 0.35, maxLayers: 2, spread: 0.15, priority: 0.3, reverb: 0.3 }),
  def('hammer', hammer, { variants: 3, rate: 0, gain: 0.24, ref: 14, pitchJitter: 0.06, minGap: 0.5, maxLayers: 2, spread: 0.2, priority: 0.3, reverb: 0.3 }),
  def('chime', chime, { variants: 1, rate: 0, gain: 0.26, ref: 60, pitchJitter: 0, minGap: 0.8, maxLayers: 1, spread: 0, priority: 1.6, reverb: 0.35 }),
  def('coins', coins, { variants: 3, rate: 0, gain: 0.3, ref: 28, pitchJitter: 0.05, minGap: 0.3, maxLayers: 2, spread: 0.12, priority: 1, reverb: 0.2 }),
  def('trainHorn', trainHorn, { variants: 1, rate: 0, gain: 0.095, ref: 60, pitchJitter: 0.02, minGap: 5, maxLayers: 1, spread: 0, priority: 1.2, reverb: 0.4 }),
  def('fanfare', fanfare, { variants: 1, rate: FANFARE_RATE, gain: 0.45, ref: 1000, pitchJitter: 0, minGap: 3, maxLayers: 1, spread: 0, priority: 6, reverb: 0.4 }),
  def('refused', refused, { variants: 1, rate: 0, gain: 0.32, ref: 1000, pitchJitter: 0.03, minGap: 0.3, maxLayers: 1, spread: 0, priority: 3, reverb: 0.05 }),
  def('pageTurn', pageTurn, { variants: 2, rate: 0, gain: 0.3, ref: 1000, pitchJitter: 0.05, minGap: 0.7, maxLayers: 1, spread: 0, priority: 2, reverb: 0.12 }),
  // Sieges: engines, impacts and collapses carry far and keep their voices; traps are local.
  def('trebuchet', trebuchet, { variants: 2, rate: LOW_RATE, gain: 0.55, ref: 70, pitchJitter: 0.05, minGap: 0.25, maxLayers: 2, spread: 0.3, priority: 2.5, reverb: 0.45 }),
  def('stoneHit', stoneHit, { variants: 3, rate: LOW_RATE, gain: 0.8, ref: 90, pitchJitter: 0.08, minGap: 0.12, maxLayers: 3, spread: 0.15, priority: 3.2, reverb: 0.5 }),
  def('ballista', ballista, { variants: 2, rate: 0, gain: 0.5, ref: 40, pitchJitter: 0.06, minGap: 0.15, maxLayers: 2, spread: 0.2, priority: 1.8, reverb: 0.35 }),
  def('sling', sling, { variants: 3, rate: 0, gain: 0.3, ref: 22, pitchJitter: 0.08, minGap: 0.12, maxLayers: 3, spread: 0.3, priority: 0.9, reverb: 0.2 }),
  def('firepot', firepot, { variants: 3, rate: 0, gain: 0.5, ref: 40, pitchJitter: 0.08, minGap: 0.12, maxLayers: 2, spread: 0.1, priority: 2, reverb: 0.35 }),
  def('ram', ram, { variants: 2, rate: LOW_RATE, gain: 0.75, ref: 80, pitchJitter: 0.05, minGap: 0.4, maxLayers: 1, spread: 0, priority: 3, reverb: 0.5 }),
  def('crumble', crumble, { variants: 2, rate: DEEP_RATE, gain: 0.9, ref: 140, pitchJitter: 0.05, minGap: 0.6, maxLayers: 2, spread: 0.5, priority: 3.8, reverb: 0.6 }),
  def('trapThump', trapThump, { variants: 2, rate: 0, gain: 0.5, ref: 30, pitchJitter: 0.08, minGap: 0.2, maxLayers: 2, spread: 0.1, priority: 1.6, reverb: 0.3 }),
  def('trapSnap', trapSnap, { variants: 2, rate: 0, gain: 0.35, ref: 18, pitchJitter: 0.1, minGap: 0.15, maxLayers: 2, spread: 0.1, priority: 1.2, reverb: 0.2 }),
  def('sizzle', sizzle, { variants: 1, rate: HISS_RATE, gain: 0.45, ref: 30, pitchJitter: 0.05, minGap: 0.8, maxLayers: 1, spread: 0, priority: 1.8, reverb: 0.3 }),
  def('blast', blast, { variants: 2, rate: LOW_RATE, gain: 1, ref: 150, pitchJitter: 0.06, minGap: 0.2, maxLayers: 2, spread: 0.3, priority: 4, reverb: 0.6 }),
  // Alarms and outcomes for the human player: heard wherever the camera is.
  def('gong', gong, { variants: 1, rate: DEEP_RATE, gain: 0.5, ref: 1000, pitchJitter: 0, minGap: 4, maxLayers: 1, spread: 0, priority: 6, reverb: 0.5 }),
  def('signalHorn', signalHorn, { variants: 1, rate: LOW_RATE, gain: 0.45, ref: 200, pitchJitter: 0.02, minGap: 6, maxLayers: 1, spread: 0, priority: 4, reverb: 0.55 }),
  def('victory', victory, { variants: 1, rate: FANFARE_RATE, gain: 0.55, ref: 1000, pitchJitter: 0, minGap: 5, maxLayers: 1, spread: 0, priority: 8, reverb: 0.4 }),
  def('defeat', defeat, { variants: 1, rate: FANFARE_RATE, gain: 0.55, ref: 1000, pitchJitter: 0, minGap: 5, maxLayers: 1, spread: 0, priority: 8, reverb: 0.45 }),
  // Armies and alarms. The player's town bell is placed at its source but heard anywhere.
  def('attackHorn', attackHorn, { variants: 1, rate: LOW_RATE, gain: 0.5, ref: 160, pitchJitter: 0.01, minGap: 2.5, maxLayers: 1, spread: 0, priority: 6, reverb: 0.5 }),
  def('bellToll', bellToll, { variants: 2, rate: LOW_RATE, gain: 0.4, ref: 180, pitchJitter: 0.02, minGap: 1.2, maxLayers: 1, spread: 0, priority: 3, reverb: 0.55 }),
  def('rallyCall', rallyCall, { variants: 2, rate: LOW_RATE, gain: 0.5, ref: 90, pitchJitter: 0.03, minGap: 1, maxLayers: 2, spread: 0.15, priority: 3, reverb: 0.45 }),
  def('inspire', inspire, { variants: 1, rate: LOW_RATE, gain: 0.4, ref: 80, pitchJitter: 0.01, minGap: 1.5, maxLayers: 1, spread: 0, priority: 2.5, reverb: 0.45 }),
  def('forcedMarch', forcedMarch, { variants: 1, rate: HISS_RATE, gain: 0.42, ref: 80, pitchJitter: 0.03, minGap: 1.5, maxLayers: 1, spread: 0, priority: 2.2, reverb: 0.35 }),
  def('lament', lament, { variants: 1, rate: LOW_RATE, gain: 0.5, ref: 200, pitchJitter: 0.01, minGap: 3, maxLayers: 1, spread: 0, priority: 4, reverb: 0.6 }),
  def('dig', dig, { variants: 3, rate: 0, gain: 0.26, ref: 14, pitchJitter: 0.08, minGap: 0.35, maxLayers: 2, spread: 0.15, priority: 0.3, reverb: 0.25 }),
  def('splinter', splinter, { variants: 2, rate: 0, gain: 0.5, ref: 40, pitchJitter: 0.07, minGap: 0.25, maxLayers: 2, spread: 0.15, priority: 2, reverb: 0.35 }),
  def('disarm', disarm, { variants: 2, rate: 0, gain: 0.35, ref: 20, pitchJitter: 0.05, minGap: 0.5, maxLayers: 1, spread: 0, priority: 1.5, reverb: 0.2 }),
  // Objectives and events. Announcements, the wonder fanfare and the countdown are UI cues (ref 1000).
  def('discover', discover, { variants: 1, rate: HISS_RATE, gain: 0.32, ref: 90, pitchJitter: 0, minGap: 1, maxLayers: 1, spread: 0, priority: 2.5, reverb: 0.4 }),
  def('relicChime', relicChime, { variants: 1, rate: HISS_RATE, gain: 0.34, ref: 100, pitchJitter: 0, minGap: 1, maxLayers: 1, spread: 0, priority: 2.8, reverb: 0.5 }),
  def('warHorn', warHorn, { variants: 1, rate: LOW_RATE, gain: 0.55, ref: 220, pitchJitter: 0.01, minGap: 4, maxLayers: 1, spread: 0, priority: 5, reverb: 0.6 }),
  def('announce', announce, { variants: 1, rate: HISS_RATE, gain: 0.3, ref: 1000, pitchJitter: 0, minGap: 1.5, maxLayers: 1, spread: 0, priority: 4, reverb: 0.3 }),
  def('damBreak', damBreak, { variants: 1, rate: DEEP_RATE, gain: 0.9, ref: 220, pitchJitter: 0.02, minGap: 5, maxLayers: 1, spread: 0, priority: 7, reverb: 0.6 }),
  def('wonderFanfare', wonderFanfare, { variants: 1, rate: FANFARE_RATE, gain: 0.5, ref: 1000, pitchJitter: 0, minGap: 5, maxLayers: 1, spread: 0, priority: 7, reverb: 0.45 }),
  def('countTick', countTick, { variants: 2, rate: 0, gain: 0.22, ref: 1000, pitchJitter: 0.01, minGap: 0.5, maxLayers: 1, spread: 0, priority: 3, reverb: 0.1 }),
  def('countBeat', countBeat, { variants: 1, rate: 0, gain: 0.3, ref: 1000, pitchJitter: 0, minGap: 0.5, maxLayers: 1, spread: 0, priority: 3.5, reverb: 0.12 }),
  def('coinShower', coinShower, { variants: 1, rate: 0, gain: 0.32, ref: 60, pitchJitter: 0.03, minGap: 1.5, maxLayers: 1, spread: 0, priority: 2.5, reverb: 0.25 }),
  // Town bell (play-test round 1): one peal when rung, one all clear when released; placed at the city, heard anywhere (floors).
  def('bellRing', bellRing, { variants: 1, rate: LOW_RATE, gain: 0.42, ref: 180, pitchJitter: 0.01, minGap: 1, maxLayers: 1, spread: 0, priority: 4, reverb: 0.55 }),
  def('bellRelease', bellRelease, { variants: 1, rate: LOW_RATE, gain: 0.36, ref: 180, pitchJitter: 0.01, minGap: 1, maxLayers: 1, spread: 0, priority: 3, reverb: 0.5 }),
  // Torches and building fires (play-test round 2): a soft flutter as a torch flies, crackle near burning buildings (repeated, low priority).
  def('torchWhoosh', torchWhoosh, { variants: 3, rate: 0, gain: 0.18, ref: 14, pitchJitter: 0.1, minGap: 0.25, maxLayers: 2, spread: 0.2, priority: 0.5, reverb: 0.15 }),
  def('crackle', crackle, { variants: 2, rate: HISS_RATE, gain: 0.3, ref: 22, pitchJitter: 0.08, minGap: 1.1, maxLayers: 2, spread: 0.4, priority: 0.4, reverb: 0.25 }),
  // Guard animals (play-test round 5): a dog's bark or a lion's growl as the pack sets on an enemy (GameAudio paces them per pack).
  def('bark', bark, { variants: 4, rate: 0, gain: 0.22, ref: 16, pitchJitter: 0.1, minGap: 0.35, maxLayers: 2, spread: 0.25, priority: 0.7, reverb: 0.2 }),
  def('growl', growl, { variants: 2, rate: LOW_RATE, gain: 0.28, ref: 18, pitchJitter: 0.08, minGap: 1.2, maxLayers: 1, spread: 0.2, priority: 0.8, reverb: 0.25 }),
  // A rank's musket volley (play-test round 9): the synth stand-in for the sample-only 'gunVolley'. Loud and far-carrying.
  def('musketVolley', musketVolley, { variants: 3, rate: 0, gain: 0.95, ref: 100, pitchJitter: 0.05, minGap: 0.3, maxLayers: 2, spread: 0.15, priority: 2.6, reverb: 0.55 }),
];

/** Position of each sound in SOUND_LIST. */
export const SOUND_INDEX: Readonly<Record<SoundId, number>> = Object.fromEntries(
  SOUND_LIST.map((d, i) => [d.id, i]),
) as Record<SoundId, number>;

/** Stable seed for variant `v` of sound `index`. */
export const soundSeed = (index: number, v: number): number => (index + 1) * 7919 + v * 104729;
