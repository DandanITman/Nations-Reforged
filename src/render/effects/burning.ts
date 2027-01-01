// Pure helpers for torches and building fires (play-test round 2, docs/TECH.md section 33.x): how hard
// a building burns on screen (the sim's fire from combat/torches.ts, or a brief flare on damaged timber),
// how big its flames are for its size,
// and where a thrown torch is along its arc. Shared by Fires.ts, TorchFlights.ts and GameAudio (the
// crackle). Play-test round 12: how many flame tongues, embers and smoke puffs a fire shows by its size
// and the camera distance (LOD), how char grows and fades, how long a put-out fire smoulders, and the
// fire marks (char and heat per building) the building shader reads through its clip channel.
// Plain TypeScript, no three.js, no allocations (the fire marks map grows with burning buildings only).

import { GRAVITY } from '../../sim/combat/constants';
import { buildingFire, extinguishedSinceHit } from '../../sim/combat/torches';
import { repairedSinceHit } from '../../sim/structures';
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import { fireLevel } from './materials';

/** Flame level a sim fire shows at its least (one torch's fire already shows a small flame). */
const FIRE_LOOK_MIN = 0.22;

/** Flame level (0 to 1) a sim fire of `fire` (0 to 1) shows: 0 for none, a small flame for a little. */
export function fireLook(fire: number): number {
  if (!(fire > 0)) return 0;
  const v = FIRE_LOOK_MIN + (1 - FIRE_LOOK_MIN) * fire;
  return v < 1 ? v : 1;
}

/**
 * Follow actual fire as it grows and is beaten down. Other hits on battered timber can flare
 * briefly, but low integrity alone must never make a fire seem inextinguishable.
 */
export function burnLevel(world: World, b: Building): number {
  if (b.state === 'razed') return 0;
  const fire = buildingFire(world, b);
  if (fire > 0) return fireLook(fire);
  const age = world.time - Math.max(0, b.hitAt);
  if (age >= 5 || repairedSinceHit(world, b) || extinguishedSinceHit(b)) return 0;
  return fireLevel(b) * Math.min(1, (5 - age) / 3);
}

/** Flame and smoke size factor for a building's footprint: small huts and wall pieces less, halls more. */
export function fireSize(b: Building): number {
  const s = Math.sqrt(Math.max(0, b.w * b.d)) / 5;
  return s < 0.7 ? 0.7 : s > 1.6 ? 1.6 : s;
}

/** Flame spots (1 to `max`) on a footprint of `area` m^2 burning at `level`: a small fire is one spot. */
export function fireSpots(area: number, level: number, max: number): number {
  const byArea = Math.round(area / 25);
  const byLevel = 1 + Math.floor(level * 3);
  const n = byArea < byLevel ? byArea : byLevel;
  return n < 1 ? 1 : n > max ? max : n;
}

/** Initial upward speed (m/s) of a torch thrown from height `y0` to land at `y1` after `t` s (sim gravity). */
export function torchVy(y0: number, y1: number, t: number): number {
  return (y1 - y0 + 0.5 * GRAVITY * t * t) / t;
}

/** Height (m) at time `s` of an arc leaving `y0` at upward speed `vy`. */
export function arcY(y0: number, vy: number, s: number): number {
  return y0 + vy * s - 0.5 * GRAVITY * s * s;
}

/**
 * The burning end of a torch spinning end over end about the level axis (ax, 0, az) by `angle`, its
 * length along local +y: the unit direction from its middle to its head, into `out` (x, y, z).
 */
export function torchHeadDir(ax: number, az: number, angle: number, out: { x: number; y: number; z: number }): void {
  const s = Math.sin(angle);
  out.x = -az * s;
  out.y = Math.cos(angle);
  out.z = ax * s;
}

// ---- Building fire look (play-test round 12): flame tongues, LOD, char and smoulder ----

/** Most flame tongues on one burning building. */
export const TONGUE_MAX = 14;
/** Camera distance (m) up to which a fire shows in full, and from which it shows its least (LOD_MIN). */
export const LOD_NEAR = 80;
export const LOD_FAR = 280;
export const LOD_MIN = 0.35;

/** Detail factor (LOD_MIN to 1) of a fire `dist` m from the camera: full near, fewer flames and puffs far. */
export function fireLod(dist: number): number {
  if (!(dist > LOD_NEAR)) return 1;
  if (dist >= LOD_FAR) return LOD_MIN;
  return 1 - ((1 - LOD_MIN) * (dist - LOD_NEAR)) / (LOD_FAR - LOD_NEAR);
}

/**
 * Flame tongues (0 to `max`) on a footprint of `area` m^2 burning at `level` (0 to 1), at detail `lod`:
 * one or two licks for a small fire, a roof full of them for a big one. 0 when not burning.
 */
export function flameTongues(level: number, area: number, lod: number, max: number): number {
  if (!(level > 0)) return 0;
  const byArea = 0.6 + Math.sqrt(Math.max(0, area)) / 8;
  const n = Math.round((1 + 9 * level) * byArea * lod);
  return n < 1 ? 1 : n > max ? max : n;
}

/** Embers per second from a fire at `level`, footprint size factor `size` (fireSize), detail `lod`. */
export function emberRate(level: number, size: number, lod: number): number {
  if (!(level > 0)) return 0;
  return (0.6 + 3 * level) * size * (0.4 + 0.6 * lod);
}

/** Smoke puffs per second from a fire at `level`, size factor `size`, detail `lod`: a thick column. */
export function smokeRate(level: number, size: number, lod: number): number {
  if (!(level > 0)) return 0;
  return (1.5 + 4 * level) * size * (0.5 + 0.5 * lod);
}

/** Seconds a full fire takes to char a building black; a repaired building's char fades over CHAR_FADE s. */
export const CHAR_TIME = 45;
export const CHAR_FADE = 30;

/**
 * Char (0 to 1) after `dt` s: it grows while the building burns at `level` (faster the harder it burns),
 * stays when the fire is out, and fades only once the building is `repaired`.
 */
export function charStep(char: number, level: number, dt: number, repaired: boolean): number {
  if (level > 0) {
    const c = char + (dt * (0.15 + 0.85 * level)) / CHAR_TIME;
    return c < 1 ? c : 1;
  }
  if (!repaired) return char;
  const c = char - dt / CHAR_FADE;
  return c > 0 ? c : 0;
}

/** Seconds a building smoulders after its fire at peak `level` is out or it is destroyed. */
export function smoulderTime(level: number): number {
  return 3 + 5 * Math.max(0, Math.min(1, level));
}

/** Thin smoke puffs per second of a smoulder with `left` of its `total` seconds to go (fades away). */
export function smoulderRate(left: number, total: number): number {
  if (!(left > 0) || !(total > 0)) return 0;
  return 1.6 * Math.min(1, left / total);
}

/**
 * The building shader reads char and fire heat from the clip channel of a finished building's instance
 * (render/buildings/material.ts): a clip of FIRE_CLIP_BASE (= Batch.ts NO_CLIP) plus 10 x char (0 to 99)
 * plus heat (0 to 9). A burning shell can also carry a cut height in the higher digits.
 */
export const FIRE_CLIP_BASE = 1e4;

/** The clip value carrying `char` and `heat` (0 to 1 each); FIRE_CLIP_BASE when both are 0. */
export function encodeFireClip(char: number, heat: number): number {
  const c = Math.round(Math.max(0, Math.min(1, char)) * 99);
  const h = Math.round(Math.max(0, Math.min(1, heat)) * 9);
  return FIRE_CLIP_BASE + c * 10 + h;
}

/** For a burning shell, the higher digits carry the surviving roof height in cm.
 * Still an exact float32 integer even for a 100 m tall building. Zero means uncut. */
export function cutFireClip(fire: number, height: number): number {
  return fire + 1000 * Math.round(height * 100);
}

/** Char and heat (0 to 1) back from a clip value (the shader does the same), into `out`. */
export function decodeFireClip(clip: number, out: { char: number; heat: number }): void {
  const v = (clip - FIRE_CLIP_BASE) % 1000;
  if (!(v > 0.5)) {
    out.char = 0;
    out.heat = 0;
    return;
  }
  const c = Math.floor((v + 0.5) / 10);
  out.char = c / 99;
  out.heat = Math.round(v - c * 10) / 9;
}

/** Char and fire heat per building id, kept by the building fires (render only, never saved). */
export interface FireMarks {
  char: Map<number, number>;
  heat: Map<number, number>;
}

const marks = new WeakMap<object, FireMarks>();

/** The fire marks of `world` (made on first use). */
export function fireMarksOf(world: object): FireMarks {
  let m = marks.get(world);
  if (m === undefined) {
    m = { char: new Map(), heat: new Map() };
    marks.set(world, m);
  }
  return m;
}

/** Clip value for building `id`'s finished model: FIRE_CLIP_BASE unless it is charred or burning. */
export function fireClipOf(world: object, id: number): number {
  const m = marks.get(world);
  if (m === undefined || (m.char.size === 0 && m.heat.size === 0)) return FIRE_CLIP_BASE;
  const c = m.char.get(id) ?? 0;
  const h = m.heat.get(id) ?? 0;
  return c > 0 || h > 0 ? encodeFireClip(c, h) : FIRE_CLIP_BASE;
}
