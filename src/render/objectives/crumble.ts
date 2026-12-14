// Ruins crumbling to dust (play-test round 11): once a scout has explored a ruin in the viewer's sight,
// the ruin shakes, squats and sinks into the ground while it fades out (ordered dither), stones break
// off its top and tumble down, and dust rolls out and rises round it. Then it is gone.
//
// Each crumbling ruin takes a slot: its own building materials (so its fade is its own; the program is
// shared), its own copy of the ruin geometry and a stone chunk batch. Slots are made on demand and kept
// for the next ruin. The dust is one normal-blended puff layer (glows.ts in dust mode). Every piece is a
// pure function of the time since the crumble began, so nothing is simulated and a frame allocates
// nothing.

import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import { hash01 } from '../../core/rng';
import { ModelBatch, NO_CLIP } from '../buildings/Batch';
import { Mesher } from '../buildings/kit/Mesher';
import { createBuildingMaterials, createUniforms, type BuildingMaterials, type BuildingUniforms } from '../buildings/material';
import { lin } from '../world/palette';
import { Glows } from './glows';
import type { ObjectiveModel } from './kit';

/** Seconds from a ruin seen explored to the start of its crumble (the reward's twinkles show first). */
export const CRUMBLE_DELAY = 1.2;
/** Seconds the model takes to shake, sink and fade out. */
export const CRUMBLE_TIME = 8;
/** Seconds until the last dust has settled: the crumble is over. */
export const CRUMBLE_END = 11.5;

/** Stones that break off per ruin, and dust puffs. */
const CHUNKS = 14;
const PUFFS = 40;
/** Peak shake (m) and wobble (rad) as the ruin starts to give way. */
const SHAKE = 0.14;
const WOBBLE = 0.025;
/** Share of the model's height it sinks by, and how much it squats. */
const SINK = 0.6;
const SQUAT = 0.3;
/** Gravity for falling stones (m/s^2). */
const GRAVITY = 9.8;
/** Old dust: pale earth (linear). */
const DUST = lin(0x9c8f78);
const STONE = lin(0x8f877a);
/** Ruin colour as drawn standing (ObjectiveRenderer.drawSite). */
const SHADE = 0.55;

interface Slot {
  /** Objective drawn in this slot this frame, or -1. */
  id: number;
  /** Frame it was last drawn. */
  frame: number;
  /** Model id whose geometry copy the model batch holds, or -1. */
  model: number;
  readonly uniforms: BuildingUniforms;
  readonly materials: BuildingMaterials;
  geometry: THREE.BufferGeometry | null;
  batch: ModelBatch | null;
  readonly chunkGeo: THREE.BufferGeometry;
  readonly chunks: ModelBatch;
}

export class Crumbles {
  private readonly parent: THREE.Object3D;
  private readonly slots: Slot[] = [];
  private readonly dust: Glows;
  /** Scratch matrix of a tumbling stone (column-major). */
  private readonly mat = new Float32Array(16);
  private frame = 0;
  private time = 0;
  private propFade = 1;
  private coreFade = 1;
  private strategic = 0;
  /** Ruins drawn crumbling this frame (tests and debug). */
  active = 0;

  constructor(parent: THREE.Object3D) {
    this.parent = parent;
    this.dust = new Glows(parent, 64, true);
    this.mat[15] = 1;
  }

  /** Start a frame with the renderer's shared fades. */
  begin(time: number, propFade: number, coreFade: number, strategic: number): void {
    this.frame++;
    this.time = time;
    this.propFade = propFade;
    this.coreFade = coreFade;
    this.strategic = strategic;
    this.active = 0;
    this.dust.begin();
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (s.batch !== null) s.batch.count = 0;
      s.chunks.count = 0;
    }
  }

  /**
   * Draw ruin `id` (model `m` standing at (x, y, z), facing cos/sin) `t` seconds into its crumble.
   * `models`: the model and its stones show (not in strategic zoom); the dust always does.
   */
  draw(id: number, m: ObjectiveModel, x: number, y: number, z: number, cos: number, sin: number, t: number, models: boolean): void {
    if (t < 0 || t > CRUMBLE_END) return;
    this.active++;
    const h = m.height;
    // The model's reach on the ground: the culling radius holds half its height too.
    const reach = Math.max(2, Math.sqrt(Math.max(1, m.radius * m.radius - (h * h) / 4)) * 0.75);
    this.puffs(id, x, y, z, h, reach, t);
    if (!models || t > CRUMBLE_TIME) return;
    const slot = this.slotFor(id, m);
    const p = t / CRUMBLE_TIME;
    const fade = 1 - smoothstep(0.3, 1, p);
    // The fade is this slot's own; the strategic fade still applies on top.
    const u = slot.uniforms;
    u.uTime.value = this.time;
    u.uPropFade.value = this.propFade * fade;
    u.uCoreFade.value = this.coreFade * fade;
    u.uStrategic.value = this.strategic;

    // The ruin rumbles (hardest as it starts to give way), squats and sinks.
    const rumble = smoothstep(0, 0.06, p) * (1 - smoothstep(0.5, 1, p));
    const ph = id * 1.7;
    const dx = SHAKE * rumble * (Math.sin(t * 37 + ph) + 0.5 * Math.sin(t * 61 + ph * 2));
    const dz = SHAKE * rumble * (Math.cos(t * 41 + ph) + 0.5 * Math.sin(t * 53 + ph * 3));
    const wob = WOBBLE * rumble * Math.sin(t * 23 + ph);
    const c = cos * Math.cos(wob) - sin * Math.sin(wob);
    const s = sin * Math.cos(wob) + cos * Math.sin(wob);
    const settle = smoothstep(0.08, 1, p);
    const sink = h * SINK * settle * settle;
    const ky = 1 - SQUAT * smoothstep(0.1, 0.85, p);
    slot.batch!.add(x + dx, y - sink, z + dz, c, s, 1, ky, SHADE, SHADE, SHADE * 0.92, NO_CLIP);
    this.stones(slot, id, x, y, z, h, reach, t, p);
  }

  /** Upload this frame's crumbles; `dustFade` fades the dust (strategic zoom). Unused slots are freed. */
  end(dustFade: number): void {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (s.frame !== this.frame) s.id = -1;
      s.batch?.commit();
      s.chunks.commit();
    }
    this.dust.end(dustFade);
  }

  /** Draw calls this frame (tests and debug). */
  get drawCalls(): number {
    let n = this.dust.mesh.visible ? 1 : 0;
    for (const s of this.slots) {
      if (s.batch?.mesh.visible === true) n++;
      if (s.chunks.mesh.visible) n++;
    }
    return n;
  }

  /** Dust puffs drawn this frame (tests and debug). */
  get puffCount(): number {
    return this.dust.count;
  }

  dispose(): void {
    for (const s of this.slots) {
      s.batch?.dispose();
      s.geometry?.dispose();
      s.chunks.dispose();
      s.chunkGeo.dispose();
      s.materials.main.dispose();
      s.materials.site.dispose();
      s.materials.depth.dispose();
    }
    this.slots.length = 0;
    this.dust.dispose();
  }

  /** The slot drawing ruin `id` this frame: its own from last frame, else a free one (one of the same model first), else a new one. */
  private slotFor(id: number, m: ObjectiveModel): Slot {
    const slots = this.slots;
    let pick: Slot | null = null;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i]!;
      if (s.id === id) {
        pick = s;
        break;
      }
      if (s.id >= 0 || s.frame === this.frame) continue;
      if (pick === null || (pick.model !== m.id && s.model === m.id)) pick = s;
    }
    if (pick === null) {
      pick = this.newSlot();
      slots.push(pick);
    }
    pick.id = id;
    pick.frame = this.frame;
    if (pick.model !== m.id) {
      // A batch writes its instance data onto its geometry: each slot draws its own copy.
      pick.batch?.dispose();
      pick.geometry?.dispose();
      pick.geometry = m.geometry.clone();
      pick.batch = new ModelBatch(this.parent, pick.geometry, pick.materials.main, pick.materials.depth, `objectives:crumble:${m.id}`, 1);
      pick.model = m.id;
    }
    return pick;
  }

  private newSlot(): Slot {
    const uniforms = createUniforms();
    const materials = createBuildingMaterials(uniforms);
    const chunkGeo = stoneChunk();
    const chunks = new ModelBatch(this.parent, chunkGeo, materials.main, materials.depth, 'objectives:crumble:stones', CHUNKS);
    return { id: -1, frame: 0, model: -1, uniforms, materials, geometry: null, batch: null, chunkGeo, chunks };
  }

  /** Stones breaking off the ruin's upper parts, tumbling out and down, then sinking with it. */
  private stones(slot: Slot, id: number, x: number, y: number, z: number, h: number, reach: number, t: number, p: number): void {
    const m = this.mat;
    const under = 0.5 * smoothstep(0.55, 1, p);
    for (let i = 0; i < CHUNKS; i++) {
      const k = id * 977 + i * 13;
      const born = (0.04 + 0.5 * hash01(k + 1)) * CRUMBLE_TIME;
      const ta = t - born;
      if (ta < 0) continue;
      const size = 0.3 + 0.45 * hash01(k + 2);
      const a = hash01(k + 3) * Math.PI * 2;
      const r0 = (0.15 + 0.6 * hash01(k + 4)) * reach;
      const y0 = (0.35 + 0.55 * hash01(k + 5)) * h;
      const out = 0.6 + 1.6 * hash01(k + 6);
      const up = 0.4 + 1.6 * hash01(k + 7);
      const spin = (3 + 6 * hash01(k + 8)) * (hash01(k + 9) < 0.5 ? -1 : 1);
      const rest = size * 0.3;
      // Time in the air: from y0 with speed `up` down to its resting height.
      const fall = (up + Math.sqrt(up * up + 2 * GRAVITY * Math.max(0, y0 - rest))) / GRAVITY;
      const tf = Math.min(ta, fall);
      const ly = ta < fall ? y0 + up * ta - 0.5 * GRAVITY * ta * ta : rest;
      const r = r0 + out * tf + (ta > fall ? 0.25 * out * (1 - Math.exp(-(ta - fall) * 4)) : 0);
      const pitch = spin * tf;
      const yaw = a + spin * 0.4 * tf;
      const cp = Math.cos(pitch);
      const sp = Math.sin(pitch);
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      // Turned by the pitch about x, then the yaw about y, scaled by its size (column-major).
      m[0] = cy * size;
      m[1] = 0;
      m[2] = -sy * size;
      m[4] = sy * sp * size;
      m[5] = cp * size;
      m[6] = cy * sp * size;
      m[8] = sy * cp * size;
      m[9] = -sp * size;
      m[10] = cy * cp * size;
      m[12] = x + Math.sin(a) * r;
      m[13] = y + ly - under;
      m[14] = z + Math.cos(a) * r;
      slot.chunks.addMatrix(m, 1, SHADE, SHADE, SHADE, NO_CLIP);
    }
  }

  /** Dust: puffs rolling out low as the ruin settles and clouds rising round it, all fading as they grow. */
  private puffs(id: number, x: number, y: number, z: number, h: number, reach: number, t: number): void {
    const dust = this.dust;
    for (let i = 0; i < PUFFS; i++) {
      const k = id * 613 + i * 17;
      const low = i % 3 === 0;
      // Low puffs come with the collapse; the rising clouds all through it.
      const born = low ? (0.12 + 0.45 * hash01(k + 1)) * CRUMBLE_TIME : (0.02 + 0.8 * hash01(k + 1)) * CRUMBLE_TIME;
      const life = low ? 2.6 + 1.2 * hash01(k + 2) : 3.2 + 1.6 * hash01(k + 2);
      const age = t - born;
      if (age < 0 || age > life) continue;
      const f = age / life;
      const a = hash01(k + 3) * Math.PI * 2;
      const r0 = (low ? 0.6 + 0.4 * hash01(k + 4) : 0.2 + 0.8 * hash01(k + 4)) * reach;
      // Low puffs roll out and slow down; clouds drift out a little and rise.
      const r = low ? r0 + 2.4 * (1 - Math.exp(-age * 1.2)) : r0 + 0.35 * age;
      const py = low ? y + 0.3 + 0.15 * age : y + (0.15 + 0.5 * hash01(k + 5)) * h + (0.35 + 0.45 * hash01(k + 6)) * age;
      const size = (low ? 0.9 : 1.1) * (1 + 1.8 * f) * (0.7 + 0.6 * hash01(k + 7)) * Math.min(1.6, 0.5 + reach * 0.2);
      const alpha = (low ? 0.5 : 0.38) * smoothstep(0, 0.12, f) * (1 - f) * (1 - f);
      const shade = 0.88 + 0.24 * hash01(k + 8);
      dust.add(x + Math.sin(a) * r, py, z + Math.cos(a) * r, size, DUST[0] * shade, DUST[1] * shade, DUST[2] * shade, alpha);
    }
  }
}

/** A broken stone, about a meter across before scaling, centred on the origin so it tumbles about itself. */
function stoneChunk(): THREE.BufferGeometry {
  const m = new Mesher(4127);
  m.jitter = 0.12;
  m.set(STONE);
  m.box(-0.5, -0.32, -0.42, 0.5, 0.3, 0.42, true);
  m.set([STONE[0] * 0.85, STONE[1] * 0.85, STONE[2] * 0.85]);
  m.tbox(0.12, 0.3, -0.05, 0.6, 0.18, 0.5, 0.4, false);
  const out = m.build();
  out.geometry.name = 'objective:crumble-stone';
  return out.geometry;
}
