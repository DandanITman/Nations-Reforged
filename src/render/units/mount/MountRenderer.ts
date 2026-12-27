// Horses under mounted soldiers (docs/TECH.md sections 11 and 15.8).
// UnitRenderer calls begin() once a frame, add() for every living mounted soldier it draws, then
// commit() (with the camera frustum, to cull fallen horses). The rider is drawn by UnitRenderer at
// the returned seat. kill() fells a horse drawn lately; fallAt() also places one that was not.
//
// One instanced draw per nation (horse plus that nation's tack), and one per nation for scouts'
// horses in light tack, bones posed on the CPU and read by the shader from a float texture, like
// soldiers. Gaits (walk, trot, canter, gallop) come from the
// speed and run on the distance travelled, so planted hooves hold still. A horse whose rider dies
// falls over and rots like a man's body (Corpses.ts, play-test round 11): it darkens and settles over
// CORPSE_DECAY, sinks away to a pile of horse bones (bones.ts, one instanced draw), which lies a while
// and fades out.

import { fromKits } from '../../../data/nations';
import * as THREE from 'three';
import { clamp } from '../../../core/math';
import { BonePiles } from '../bones';
import { BONES_FADE, BONES_IN, BONES_KEEP, CORPSE_DECAY } from '../Corpses';
import { hash01 } from '../../../core/rng';
import type { NationId } from '../../../data/nations';
import { surfaceAt } from '../../../sim/map/heightfield';
import type { MapData } from '../../../sim/map/types';
import { buildHorse } from './horseModel';
import { buildElephant } from './elephant';
import { followHaul, HaulLogs, type HaulLook } from './elephantHaul';
import { HorsePoser } from './horsePose';
import { HorseState } from './horseState';
import { HORSE_BONES } from './horseRig';
import { RigidBatch } from './rigidBatch';
import { PAINT_DECAY } from './rigidMaterial';

/** Where the rider sits this frame. */
export interface Seat {
  /**
   * Saddle height above the ground under the horse (m): the rider's pelvis goes here. It is the
   * height of the rider's hip joint (the pelvis bone origin), with the horse's bob included.
   */
  y: number;
  /** Horse body pitch and roll (rad) the rider leans with: same signs as a pelvis x and z rotation (pitch > 0 is nose down). */
  pitch: number;
  roll: number;
  /** Gait cycle fraction 0 to 1 and gallop share 0 to 1, for the rider's bob and forward lean. */
  phase: number;
  gallop: number;
}

export interface MountRenderStats {
  /** Living horses drawn this frame. */
  horses: number;
  /** Fallen horses still on the field. */
  corpses: number;
  /** Instanced draws in the main pass. */
  drawCalls: number;
  /** Triangles drawn in the main pass. */
  triangles: number;
  /** Smoothed CPU time of add() and commit() per frame (ms). */
  cpuMs: number;
}

const KITS: readonly NationId[] = ['japan', 'egypt', 'england', 'rome'];
/** The kits, then the two nations on the English kit whose war tack has its own colours (horseTack.ts CAPARISON). */
const NATIONS: readonly NationId[] = [...KITS, 'byzantines', 'kievan_rus'];
const ENGLAND = 2;
const NATION_INDEX: Record<NationId, number> = { ...fromKits<number>({ japan: 0, egypt: 1, england: 2, rome: 3 }), byzantines: 4, kievan_rus: 5 };

/** The batch a horse draws in (see the constructor). */
function batchOf(st: HorseState): number {
  const own = st.nation >= KITS.length;
  if (st.light) return KITS.length + (own ? ENGLAND : st.nation);
  return own ? st.nation + KITS.length : st.nation;
}

/** Coats per nation: body colour, points (mane, tail, lower legs), weight. sRGB hex. */
const COATS: Record<NationId, readonly (readonly [number, number, number])[]> = fromKits<readonly (readonly [number, number, number])[]>({
  japan: [
    [0x7a4a2a, 0x1d1612, 0.35],
    [0x4e3020, 0x151110, 0.25],
    [0xa8865a, 0x2a2018, 0.2],
    [0x221e1c, 0x141111, 0.2],
  ],
  egypt: [
    [0xb9b6b0, 0x5e5a56, 0.3],
    [0xe2ded6, 0xb0aaa0, 0.2],
    [0x9a5a30, 0x7a4524, 0.25],
    [0x7a4a2a, 0x1d1612, 0.25],
  ],
  england: [
    [0x221e1c, 0x141111, 0.3],
    [0x4e3020, 0x151110, 0.3],
    [0x7a4a2a, 0x1d1612, 0.2],
    [0x9c9994, 0x4a4643, 0.2],
  ],
  // Rome: Equites on lighter horses, more bays and greys.
  rome: [
    [0x8a5a34, 0x221a14, 0.35],
    [0xa88e70, 0x4a3a2c, 0.2],
    [0x5a3a24, 0x1a1410, 0.25],
    [0xc4c0b8, 0x6a6660, 0.2],
  ],
});

/** A fallen horse settles this far (m) as it rots, then sinks SINK_DEPTH as its bones come. */
const SETTLE_DEPTH = 0.15;
const SINK_DEPTH = 1.2;
/** Age a fallen horse's bones are gone at (s). */
const GONE = CORPSE_DECAY + BONES_KEEP + BONES_FADE;
/** Most fallen horses lying; past this the oldest sink away to bones at once. */
const CORPSE_CAP = 150;
/** Most piles of horse bones; past this the oldest fade out. */
const BONES_CAP = 200;
/** Culling radius of a fallen horse (m), shadow included. */
const CORPSE_RADIUS = 3.2;
/** A horse not updated for this many frames is forgotten. */
const PRUNE_AFTER = 120;
/** Starting capacity per nation batch, and per light tack (scout) batch. */
const START_CAPACITY = 32;
const LIGHT_CAPACITY = 8;

export class MountRenderer {
  private readonly seat: Seat = { y: 1.5, pitch: 0, roll: 0, phase: 0, gallop: 0 };
  private readonly batches: RigidBatch[] = [];
  private elephants?: RigidBatch;
  private workers?: RigidBatch;
  private readonly logs: HaulLogs;
  private readonly triangles: number[] = [];
  /** Living horses by rider soldier id (ids are small and dense). */
  private readonly states: (HorseState | undefined)[] = [];
  /** Fallen horses, oldest first. */
  private readonly corpses: HorseState[] = [];
  private readonly poser = new HorsePoser();
  /** Bones of the horses that have rotted away. */
  private readonly piles: BonePiles;
  /** Coat and points colours per nation (linear rgb, 6 floats per coat) and cumulative weights. */
  private readonly coats: Float32Array[] = [];
  private readonly coatWeights: Float32Array[] = [];
  private map: MapData | null;
  private frame = 0;
  private dt = 0;
  private hidden = false;
  /** Strategic zoom fade, for the bone piles' dither. */
  private opacity = 1;
  private cpu = 0;
  private living = 0;
  /** Root of the instance being written: x, y, z, cos and sin of the facing, scale. */
  private readonly rootV = new Float64Array(6);
  /** Culling sphere of a fallen horse: its length plus a margin for the shadow. */
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), CORPSE_RADIUS);
  private readonly statsData: MountRenderStats = { horses: 0, corpses: 0, drawCalls: 0, triangles: 0, cpuMs: 0 };

  /** `map` (optional) lets horses pitch to slopes and fallen horses follow the ground. */
  constructor(private readonly scene: THREE.Scene, map: MapData | null = null) {
    this.map = map;
    this.logs = new HaulLogs(scene);
    this.piles = new BonePiles(scene, 'horse', 8);
    const c = new THREE.Color();
    // Batches: war tack per kit, light tack (scouts) per kit, then the war tack of the two other nations.
    for (const [list, light] of [[KITS, false], [KITS, true], [NATIONS.slice(KITS.length), false]] as const) {
      for (const n of list) {
        const built = buildHorse(n, light);
        this.triangles.push(built.triangles);
        this.batches.push(new RigidBatch(scene, `horses:${n}${light ? ':light' : ''}`, built.geometry, HORSE_BONES, light ? LIGHT_CAPACITY : START_CAPACITY));
      }
    }
    for (const n of NATIONS) {
      const list = COATS[n];
      const cols = new Float32Array(list.length * 6);
      const acc = new Float32Array(list.length);
      let sum = 0;
      list.forEach(([coat, pts, w], i) => {
        c.setHex(coat);
        cols.set([c.r, c.g, c.b], i * 6);
        c.setHex(pts);
        cols.set([c.r, c.g, c.b], i * 6 + 3);
        sum += w;
        acc[i] = sum;
      });
      for (let i = 0; i < acc.length; i++) acc[i] = acc[i]! / sum;
      this.coats.push(cols);
      this.coatWeights.push(acc);
    }
  }

  /** Ground for slopes; without it horses learn the slope from height changes while moving. */
  setGround(map: MapData | null): void {
    this.map = map;
  }

  /** Debug counters, updated every commit. */
  get stats(): Readonly<MountRenderStats> {
    return this.statsData;
  }

  /** Start a frame. strategicT fades horses out like soldiers. */
  begin(dt: number, strategicT: number): void {
    this.frame++;
    this.dt = dt > 0 ? Math.min(dt, 0.25) : 0;
    this.cpu = 0;
    this.living = 0;
    this.logs.begin();
    const opacity = 1 - clamp(strategicT, 0, 1);
    this.hidden = opacity <= 0;
    this.opacity = opacity;
    for (const b of this.batches) {
      b.count = 0;
      b.setOpacity(opacity);
    }
  }

  /**
   * Pose and queue one horse for a mounted soldier at ground point (x, y, z) facing `facing`.
   * speed: interpolated ground speed (m/s); stride: interpolated meters travelled (drives the gait).
   * light: a scout's horse in light tack. paw: a front hoof pawing (0 to 1, the general's rally point).
   * The returned seat is reused: read it before the next call.
   */
  add(
    soldierId: number,
    x: number,
    y: number,
    z: number,
    facing: number,
    speed: number,
    stride: number,
    playerColor: THREE.Color,
    nation: NationId,
    light = false,
    paw = 0,
    elephant = false,
    haul: HaulLook | null = null,
  ): Seat {
    // Time one frame in 8 (the clock call costs more than a horse's bookkeeping).
    const timed = (this.frame & 7) === 0;
    const t0 = timed ? performance.now() : 0;
    let st = this.states[soldierId];
    if (st === undefined) {
      st = new HorseState(soldierId);
      this.paintNew(st, nation);
      this.states[soldierId] = st;
    } else if (st.nation !== NATION_INDEX[nation]) this.paintNew(st, nation);
    st.light = light;
    st.elephant = elephant;
    st.work = haul !== null;
    st.paw = paw;
    if (st.frame !== this.frame) {
      st.frame = this.frame;
      const v = this.poser.input;
      v[0] = x;
      v[1] = y;
      v[2] = z;
      v[3] = facing;
      v[4] = speed;
      v[5] = stride;
      v[6] = this.dt;
      if (elephant) followHaul(st, haul, this.dt);
      this.poser.step(st, this.map);
    }
    const paint = st.paint;
    paint[0] = playerColor.r;
    paint[1] = playerColor.g;
    paint[2] = playerColor.b;
    if (!this.hidden) {
      const r = this.rootV;
      r[0] = x;
      r[1] = y;
      r[2] = z;
      r[3] = Math.cos(facing);
      r[4] = Math.sin(facing);
      this.write(st);
      if (haul !== null) this.logs.carry(st, x, y, z, facing, haul, this.map);
      this.living++;
    }

    const seat = this.seat;
    seat.y = st.seatY * st.scale;
    seat.pitch = st.pitch;
    seat.roll = st.roll;
    seat.phase = st.phase;
    seat.gallop = st.gallop;
    if (timed) this.cpu += performance.now() - t0;
    return seat;
  }

  /** The log piles of a work elephant, drawn also while the elephant itself is out of the picture. */
  haulPiles(look: HaulLook): void {
    if (this.map !== null) this.logs.piles(look, this.map);
  }

  /**
   * Upload this frame's horses (living ones added since begin(), plus the fallen). `view` (optional,
   * the camera frustum) skips fallen horses out of sight; living ones are culled by the caller.
   */
  commit(view: THREE.Frustum | null = null): void {
    const t0 = performance.now();
    const dt = this.dt;
    const list = this.corpses;
    const sphere = this.sphere;
    const piles = this.piles;
    piles.begin();
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const c = list[i]!;
      c.age += dt;
      if (c.age > GONE) continue;
      list[w++] = c;
      const body = c.age < CORPSE_DECAY;
      if (body && !c.settled) this.poser.poseCorpse(c);
      if (this.hidden) continue;
      const sf = Math.sin(c.facing);
      const cf = Math.cos(c.facing);
      const x = c.x + sf * c.slide;
      const z = c.z + cf * c.slide;
      // Without the map, follow the slope the horse learned along its facing (the way it slid).
      const ground = this.map !== null ? surfaceAt(this.map, x, z) : c.y + c.gz * c.slide;
      if (view !== null) {
        sphere.radius = c.elephant ? 4.5 : CORPSE_RADIUS;
        sphere.center.set(x, ground + 0.5, z);
        if (!view.intersectsSphere(sphere)) continue;
      }
      // Rotting: it darkens and settles, then sinks away while its bones fade in, which later fade out.
      const u = clamp((c.age - (CORPSE_DECAY - BONES_IN)) / BONES_IN, 0, 1);
      if (u > 0) piles.add(x, ground, z, cf, sf, c.scale, Math.min(u, 1 - clamp((c.age - CORPSE_DECAY - BONES_KEEP) / BONES_FADE, 0, 1)) * this.opacity);
      if (!body) continue;
      const p = c.age / CORPSE_DECAY;
      c.paint[PAINT_DECAY] = 1 - (1 - p) * (1 - p);
      const r = this.rootV;
      r[0] = x;
      r[1] = ground - SETTLE_DEPTH * p - (c.elephant ? 2 : SINK_DEPTH) * u * u;
      r[2] = z;
      r[3] = cf;
      r[4] = sf;
      this.write(c);
    }
    list.length = w;
    if (this.hidden) piles.hide();
    else piles.commit();
    this.logs.commit(this.opacity < 0.6);

    const stats = this.statsData;
    stats.horses = this.living;
    stats.drawCalls = 0;
    stats.triangles = 0;
    stats.corpses = list.length;
    for (let i = 0; i < this.batches.length; i++) {
      const b = this.batches[i]!;
      if (this.hidden) b.hide();
      else b.commit();
      if (b.count > 0) {
        stats.drawCalls++;
        stats.triangles += b.count * this.triangles[i]!;
      }
    }
    if (this.frame % PRUNE_AFTER === 0) this.prune();
    if ((this.frame & 7) === 0) {
      this.cpu += performance.now() - t0;
      stats.cpuMs += (this.cpu - stats.cpuMs) * 0.3;
    }
  }

  /** The horse of `soldierId` died with its rider: it falls (dirX, dirZ is the push, force 0 to 1). */
  kill(soldierId: number, dirX: number, dirZ: number, force: number): void {
    const st = this.states[soldierId];
    if (st === undefined || st.dead) return;
    this.states[soldierId] = undefined;
    // Only a horse seen in the last frames knows where it stands (fallAt places a stale one first).
    if (!st.seen || st.frame < this.frame - 2) return;
    this.poser.kill(st, dirX, dirZ, force);
    this.corpses.push(st);
    // Over the caps: the oldest still lying sink away to bones now, the oldest bones start to fade.
    const list = this.corpses;
    let bodies = 0;
    let piles = 0;
    for (let i = 0; i < list.length; i++) {
      const age = list[i]!.age;
      if (age < CORPSE_DECAY - BONES_IN) bodies++;
      else if (age >= CORPSE_DECAY && age < CORPSE_DECAY + BONES_KEEP) piles++;
    }
    let over = bodies - CORPSE_CAP;
    let overBones = piles - BONES_CAP;
    for (let i = 0; i < list.length && (over > 0 || overBones > 0); i++) {
      const c = list[i]!;
      if (over > 0 && c.age < CORPSE_DECAY - BONES_IN) {
        c.age = CORPSE_DECAY - BONES_IN;
        over--;
      } else if (overBones > 0 && c.age >= CORPSE_DECAY && c.age < CORPSE_DECAY + BONES_KEEP) {
        c.age = CORPSE_DECAY + BONES_KEEP;
        overBones--;
      }
    }
  }

  /**
   * kill() for a rider whose horse may not have been drawn lately (culled, or hidden in strategic
   * zoom), so its last pose is stale or missing: the horse first stands at the rider's ground point
   * (x, y, z) facing `facing`, then falls. A horse drawn in the last frames falls from where it is.
   */
  fallAt(
    soldierId: number,
    x: number,
    y: number,
    z: number,
    facing: number,
    playerColor: THREE.Color,
    nation: NationId,
    dirX: number,
    dirZ: number,
    force: number,
    light = false,
    elephant = false,
    work = false,
  ): void {
    let st = this.states[soldierId];
    if (st === undefined || !st.seen || st.frame < this.frame - 2) {
      if (st === undefined) {
        // This horse already fell (a repeated death): keep the one corpse.
        for (let i = 0; i < this.corpses.length; i++) if (this.corpses[i]!.id === soldierId) return;
        st = new HorseState(soldierId);
        this.states[soldierId] = st;
      }
      if (st.nation !== NATION_INDEX[nation]) this.paintNew(st, nation);
      // A fresh standing pose where the rider is.
      st.elephant = elephant;
      st.work = work;
      st.seen = false;
      st.frame = this.frame;
      const v = this.poser.input;
      v[0] = x;
      v[1] = y;
      v[2] = z;
      v[3] = facing;
      v[4] = 0;
      v[5] = 0;
      v[6] = 0;
      this.poser.step(st, this.map);
    }
    st.paint[0] = playerColor.r;
    st.paint[1] = playerColor.g;
    st.paint[2] = playerColor.b;
    st.light = light;
    this.kill(soldierId, dirX, dirZ, force);
  }

  dispose(): void {
    for (const b of this.batches) b.dispose();
    this.batches.length = 0;
    this.piles.dispose();
    this.logs.dispose();
    this.states.length = 0;
    this.corpses.length = 0;
  }

  /** Pick a coat for a new (or re-nationed) horse. */
  private paintNew(st: HorseState, nation: NationId): void {
    const n = NATION_INDEX[nation];
    st.nation = n;
    const acc = this.coatWeights[n]!;
    const h = hash01(st.id * 5 + 6);
    let k = 0;
    while (k < acc.length - 1 && h > acc[k]!) k++;
    st.paint.set(this.coats[n]!.subarray(k * 6, k * 6 + 3), 4);
    st.paint.set(this.coats[n]!.subarray(k * 6 + 3, k * 6 + 6), 8);
  }

  /** Allocate one shared elephant draw only in matches that need it. */
  private elephantBatch(work: boolean): RigidBatch {
    const known = work ? this.workers : this.elephants;
    if (known) return known;
    const built = buildElephant(work ? 'work' : 'war');
    const batch = new RigidBatch(this.scene, work ? 'elephants:work' : 'elephants:khmer', built.geometry, HORSE_BONES, work ? 2 : 8);
    batch.setOpacity(this.opacity);
    this.batches.push(batch);
    this.triangles.push(built.triangles);
    if (work) this.workers = batch;
    else this.elephants = batch;
    return batch;
  }

  /** Queue one mount: its root, bones and paint. */
  private write(st: HorseState): void {
    const b = st.elephant ? this.elephantBatch(st.work) : this.batches[batchOf(st)]!;
    const i = b.next();
    this.rootV[5] = st.scale;
    b.rootFrom(i, this.rootV);
    b.data.set(st.bones, b.bonesAt(i));
    b.paintFrom(i, st.paint);
  }

  /** Forget horses not drawn for a while (their riders are off screen, dead or gone). */
  private prune(): void {
    const cutoff = this.frame - PRUNE_AFTER;
    const states = this.states;
    for (let i = 0; i < states.length; i++) {
      const s = states[i];
      if (s !== undefined && s.frame < cutoff) states[i] = undefined;
    }
  }
}
