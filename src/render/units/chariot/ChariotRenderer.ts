// Chariots under their fighters (docs/TECH.md section 23.4, GDD 5.6 and 5.7). UnitRenderer calls
// begin() once a frame, add() for every living chariot fighter it draws, then commit() (with the
// camera frustum, to cull wrecks). The fighter is drawn by UnitRenderer standing at the returned
// stand point, with standing clips. wreckAt() leaves the chariot of a dead fighter as a wreck: the car
// tips over, its driver is thrown and its horses fall; it stays for 60 s before it sinks away.
//
// Draws per nation (built on first use): one instanced draw for the cars (car, wheels and driver
// merged) and one for their horses in chariot harness, bones posed on the CPU and read by the shader
// from a float texture, like horses and carts.

import { fromKits } from '../../../data/nations';
import * as THREE from 'three';
import { clamp } from '../../../core/math';
import { hash01 } from '../../../core/rng';
import type { NationId } from '../../../data/nations';
import { surfaceAt } from '../../../sim/map/heightfield';
import type { MapData } from '../../../sim/map/types';
import { buildChariotHorse } from '../mount/horseModel';
import { HORSE_BONES } from '../mount/horseRig';
import type { HorseState } from '../mount/horseState';
import { RigidBatch } from '../mount/rigidBatch';
import { buildChariot, type ChariotModel } from './chariotModel';
import { ChariotPoser, ChariotState, type Stand } from './chariotPose';
import { CHARIOT_BONES } from './chariotRig';

export type { Stand } from './chariotPose';

export interface ChariotRenderStats {
  /** Living chariots drawn this frame. */
  chariots: number;
  /** Wrecks on the field. */
  wrecks: number;
  drawCalls: number;
  triangles: number;
}

const NATIONS: readonly NationId[] = ['japan', 'egypt', 'england', 'rome'];
const NATION_INDEX: Record<NationId, number> = fromKits<number>({ japan: 0, egypt: 1, england: 2, rome: 3 });

/** Team coats per nation (body colour, points), sRGB: a chariot's pair is matched. */
const COATS: Record<NationId, readonly (readonly [number, number])[]> = fromKits<readonly (readonly [number, number])[]>({
  japan: [
    [0x7a4a2a, 0x1d1612],
    [0x4e3020, 0x151110],
  ],
  egypt: [
    [0xb9b6b0, 0x5e5a56],
    [0xe2ded6, 0xb0aaa0],
    [0x9a5a30, 0x7a4524],
    [0x7a4a2a, 0x1d1612],
  ],
  england: [
    [0x4e3020, 0x151110],
    [0x7a4a2a, 0x1d1612],
    [0x221e1c, 0x141111],
    [0x9c9994, 0x4a4643],
  ],
  rome: [
    [0x4e3020, 0x151110],
    [0x7a4a2a, 0x1d1612],
    [0x221e1c, 0x141111],
    [0x9c9994, 0x4a4643],
  ],
});

/** Seconds a wreck stays, then sinks over SINK_TIME until its top is SINK_MARGIN (m) under. */
const WRECK_KEEP = 60;
const SINK_TIME = 3;
const SINK_MARGIN = 0.3;
/** Horse height (m) for sinking fallen horses with their wreck. */
const HORSE_TOP = 1.4;
/** Extra culling radius (m) so a wreck just off screen still casts its shadow into view. */
const SHADOW_MARGIN = 2;
/** A chariot not updated for this many frames is forgotten. */
const PRUNE_AFTER = 120;
const START_CAPACITY = 8;

export class ChariotRenderer {
  private readonly scene: THREE.Scene;
  private readonly map: MapData | null;
  private readonly models: (ChariotModel | null)[] = [null, null, null];
  private readonly cars: (RigidBatch | null)[] = [null, null, null];
  private readonly teams: (RigidBatch | null)[] = [null, null, null];
  private readonly horseTriangles: number[] = [0, 0, 0];
  /** Coat and points colours per nation (linear rgb, 6 floats per coat). */
  private readonly coats: (Float32Array | null)[] = [null, null, null];
  /** Living chariots by fighter soldier id (ids are small and dense). */
  private readonly states: (ChariotState | undefined)[] = [];
  private readonly wrecks: ChariotState[] = [];
  private readonly poser = new ChariotPoser();
  private readonly rootV = new Float64Array(6);
  private readonly sphere = new THREE.Sphere();
  private readonly color = new THREE.Color();
  private frame = 0;
  private dt = 0;
  private opacity = 1;
  private hidden = false;
  private living = 0;
  private readonly statsData: ChariotRenderStats = { chariots: 0, wrecks: 0, drawCalls: 0, triangles: 0 };

  constructor(scene: THREE.Scene, map: MapData | null = null) {
    this.scene = scene;
    this.map = map;
  }

  /** Debug counters, updated every commit. */
  get stats(): Readonly<ChariotRenderStats> {
    return this.statsData;
  }

  /** The model of a nation's chariots (built on first use): stand point, culling sphere. */
  model(nation: NationId): ChariotModel {
    return this.ensure(NATION_INDEX[nation]);
  }

  /** Start a frame. strategicT fades chariots out like soldiers. */
  begin(dt: number, strategicT: number): void {
    this.frame++;
    this.dt = dt > 0 ? Math.min(dt, 0.25) : 0;
    this.living = 0;
    this.opacity = 1 - clamp(strategicT, 0, 1);
    this.hidden = this.opacity <= 0;
    for (let n = 0; n < 3; n++) {
      const car = this.cars[n];
      const team = this.teams[n];
      if (!car || !team) continue;
      car.count = 0;
      team.count = 0;
      car.setOpacity(this.opacity);
      team.setOpacity(this.opacity);
    }
  }

  /**
   * Pose and queue the chariot of a fighter whose axle stands at ground point (x, y, z) heading
   * `facing`, at ground speed `speed` (m/s). The returned stand (where the fighter stands, the floor's
   * tilt) is reused: read it before the next call.
   */
  add(soldierId: number, x: number, y: number, z: number, facing: number, speed: number, playerColor: THREE.Color, nation: NationId): Stand {
    const n = NATION_INDEX[nation];
    const model = this.ensure(n);
    let st = this.states[soldierId];
    if (st === undefined || st.model !== n) {
      st = new ChariotState(soldierId);
      this.paintNew(st, n);
      this.states[soldierId] = st;
    }
    if (st.frame !== this.frame) {
      st.frame = this.frame;
      const v = this.poser.input;
      v[0] = x;
      v[1] = y;
      v[2] = z;
      v[3] = facing;
      v[4] = speed;
      v[5] = this.dt;
      this.poser.step(st, model, this.map);
    }
    this.paint(st, playerColor);
    if (!this.hidden) {
      this.write(st, n, 0);
      this.living++;
    }
    return st.stand;
  }

  /**
   * The fighter of a chariot died: it is left as a wreck. A chariot drawn in the last frames tips over
   * from where it is; one not drawn lately (culled, hidden) first stands at the fighter's ground point.
   * (dirX, dirZ) and force push the horses as they fall.
   */
  wreckAt(soldierId: number, x: number, y: number, z: number, facing: number, playerColor: THREE.Color, nation: NationId, dirX: number, dirZ: number, force: number): void {
    const n = NATION_INDEX[nation];
    const model = this.ensure(n);
    let st = this.states[soldierId];
    if (st !== undefined && st.wreck) return;
    for (let i = 0; i < this.wrecks.length; i++) if (this.wrecks[i]!.id === soldierId) return;
    if (st === undefined || st.model !== n || !st.seen || st.frame < this.frame - 2) {
      if (st === undefined || st.model !== n) {
        st = new ChariotState(soldierId);
        this.paintNew(st, n);
      }
      st.seen = false;
      const v = this.poser.input;
      v[0] = x;
      v[1] = y;
      v[2] = z;
      v[3] = facing;
      v[4] = 0;
      v[5] = 0;
      this.poser.step(st, model, this.map);
    }
    this.states[soldierId] = undefined;
    this.paint(st, playerColor);
    this.poser.wreck(st, dirX, dirZ, force);
    this.wrecks.push(st);
  }

  /** Upload this frame's chariots (living ones added since begin(), plus wrecks). `view` culls wrecks. */
  commit(view: THREE.Frustum | null = null): void {
    const list = this.wrecks;
    const dt = this.dt;
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const c = list[i]!;
      c.age += dt;
      if (c.age > WRECK_KEEP + SINK_TIME) continue;
      list[w++] = c;
      if (this.hidden) continue;
      const m = this.models[c.model]!;
      if (view !== null) {
        const sf = Math.sin(c.facing);
        const cf = Math.cos(c.facing);
        this.sphere.center.set(c.x + sf * m.centerZ, c.y + 0.6, c.z + cf * m.centerZ);
        this.sphere.radius = m.radius + SHADOW_MARGIN;
        if (!view.intersectsSphere(this.sphere)) continue;
      }
      // Pose only while it falls; afterwards the bones hold still.
      if (!c.settled) this.poser.poseWreck(c, m);
      const k = c.age > WRECK_KEEP ? (c.age - WRECK_KEEP) / SINK_TIME : 0;
      this.write(c, c.model, k);
    }
    list.length = w;

    const stats = this.statsData;
    stats.chariots = this.living;
    stats.wrecks = list.length;
    stats.drawCalls = 0;
    stats.triangles = 0;
    for (let n = 0; n < 3; n++) {
      const car = this.cars[n];
      const team = this.teams[n];
      if (!car || !team) continue;
      if (this.hidden) {
        car.hide();
        team.hide();
      } else {
        car.commit();
        team.commit();
      }
      if (car.count > 0) {
        stats.drawCalls++;
        stats.triangles += car.count * this.models[n]!.built.triangles;
      }
      if (team.count > 0) {
        stats.drawCalls++;
        stats.triangles += team.count * this.horseTriangles[n]!;
      }
    }
    if (this.frame % PRUNE_AFTER === 0) this.prune();
  }

  dispose(): void {
    for (const b of [...this.cars, ...this.teams]) b?.dispose();
    this.cars.fill(null);
    this.teams.fill(null);
    this.states.length = 0;
    this.wrecks.length = 0;
  }

  /** Build a nation's chariot model and batches on first use. */
  private ensure(n: number): ChariotModel {
    let m = this.models[n];
    if (m) return m;
    const nation = NATIONS[n]!;
    m = buildChariot(nation);
    this.models[n] = m;
    const car = new RigidBatch(this.scene, `chariots:${nation}`, m.built.geometry, CHARIOT_BONES, START_CAPACITY);
    const horse = buildChariotHorse(nation);
    const team = new RigidBatch(this.scene, `chariots:${nation}:horses`, horse.geometry, HORSE_BONES, START_CAPACITY * 2);
    car.setOpacity(this.opacity);
    team.setOpacity(this.opacity);
    this.cars[n] = car;
    this.teams[n] = team;
    this.horseTriangles[n] = horse.triangles;
    const list = COATS[nation];
    const cols = new Float32Array(list.length * 6);
    list.forEach(([coat, pts], i) => {
      this.color.setHex(coat);
      cols.set([this.color.r, this.color.g, this.color.b], i * 6);
      this.color.setHex(pts);
      cols.set([this.color.r, this.color.g, this.color.b], i * 6 + 3);
    });
    this.coats[n] = cols;
    return m;
  }

  /** A matched pair of coats for a new chariot's team. */
  private paintNew(st: ChariotState, n: number): void {
    st.model = n;
    const cols = this.coats[n]!;
    const count = cols.length / 6;
    const k = Math.floor(hash01(st.id * 13 + 7) * count) % count;
    for (const h of st.horses) {
      h.nation = n;
      h.paint.set(cols.subarray(k * 6, k * 6 + 3), 4);
      h.paint.set(cols.subarray(k * 6 + 3, k * 6 + 6), 8);
    }
  }

  private paint(st: ChariotState, c: THREE.Color): void {
    st.paint[0] = c.r;
    st.paint[1] = c.g;
    st.paint[2] = c.b;
    for (let i = 0; i < 2; i++) {
      const h = st.horses[i]!;
      h.paint[0] = c.r;
      h.paint[1] = c.g;
      h.paint[2] = c.b;
    }
  }

  /** Queue a chariot and its two horses; `sink` 0 to 1 lowers a wreck out of sight. */
  private write(st: ChariotState, n: number, sink: number): void {
    const m = this.models[n]!;
    const car = this.cars[n]!;
    const team = this.teams[n]!;
    const r = this.rootV;
    const ground = st.wreck && this.map !== null ? surfaceAt(this.map, st.x, st.z) : st.y;
    let i = car.next();
    r[0] = st.x;
    r[1] = ground - sink * (m.top + SINK_MARGIN);
    r[2] = st.z;
    r[3] = Math.cos(st.facing);
    r[4] = Math.sin(st.facing);
    r[5] = 1;
    car.rootFrom(i, r);
    car.data.set(st.bones, car.bonesAt(i));
    car.paintFrom(i, st.paint);
    for (let h = 0; h < 2; h++) {
      const hs: HorseState = st.horses[h]!;
      i = team.next();
      if (hs.dead) {
        // A fallen horse slides on a little along its facing while it goes down.
        const sf = Math.sin(hs.facing);
        const cf = Math.cos(hs.facing);
        const x = hs.x + sf * hs.slide;
        const z = hs.z + cf * hs.slide;
        const g = this.map !== null ? surfaceAt(this.map, x, z) : hs.y + hs.gz * hs.slide;
        r[0] = x;
        r[1] = g - sink * (HORSE_TOP + SINK_MARGIN);
        r[2] = z;
        r[3] = cf;
        r[4] = sf;
      } else {
        const o = h * 4;
        r[0] = st.hRoot[o]!;
        r[1] = st.hRoot[o + 1]! - sink * (HORSE_TOP + SINK_MARGIN);
        r[2] = st.hRoot[o + 2]!;
        r[3] = Math.cos(st.hRoot[o + 3]!);
        r[4] = Math.sin(st.hRoot[o + 3]!);
      }
      r[5] = hs.scale;
      team.rootFrom(i, r);
      team.data.set(hs.bones, team.bonesAt(i));
      team.paintFrom(i, hs.paint);
    }
  }

  /** Forget chariots not drawn for a while (their fighters are off screen, dead or gone). */
  private prune(): void {
    const cutoff = this.frame - PRUNE_AFTER;
    const states = this.states;
    for (let i = 0; i < states.length; i++) {
      const s = states[i];
      if (s !== undefined && s.frame < cutoff) states[i] = undefined;
    }
  }
}
