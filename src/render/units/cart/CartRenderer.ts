// Carts under supply and caravan drivers (docs/TECH.md section 22.4).
// UnitRenderer calls begin() once a frame, add() for every living driver it draws, then commit()
// (with the camera frustum, to cull wrecks). The driver is drawn by UnitRenderer seated at the
// returned seat, like a rider on a horse. wreckAt() leaves the cart of a dead driver as a wreck:
// it tips over, the animal falls, and it stays for 60 s before it sinks away.
//
// One instanced draw per cart model (nation and kind, the animal merged in), bones posed on the CPU
// and read by the shader from a float texture, like horses and guns.

import { fromKits } from '../../../data/nations';
import * as THREE from 'three';
import { clamp } from '../../../core/math';
import { hash01 } from '../../../core/rng';
import type { NationId } from '../../../data/nations';
import { surfaceAt } from '../../../sim/map/heightfield';
import type { MapData } from '../../../sim/map/types';
import type { Seat } from '../mount/MountRenderer';
import { RigidBatch } from '../mount/rigidBatch';
import { buildCart, WAGON_KINDS, type CartKind, type CartModel } from './cartModel';
import { CartPoser, CartState } from './cartPose';
import { CART_BONES } from './cartRig';

export type { CartKind } from './cartModel';

export interface CartRenderStats {
  /** Living carts drawn this frame. */
  carts: number;
  /** Wrecks on the field. */
  wrecks: number;
  drawCalls: number;
  triangles: number;
}

const NATIONS: readonly NationId[] = ['japan', 'egypt', 'england', 'rome'];
const NATION_INDEX: Record<NationId, number> = fromKits<number>({ japan: 0, egypt: 1, england: 2, rome: 3 });
const FIRST_WAGON = NATIONS.length * 2;
/** Models after the nations' carts: the Mongols' wagons, then the loads that go without a cart. */
const OTHERS: readonly (readonly [NationId, CartKind])[] = [...WAGON_KINDS.map((k) => ['mongols', k] as const), ['inca', 'llama'], ['mexica', 'bearer']];
const modelIndex = (nation: NationId, kind: CartKind): number => kind==='caravan' || kind==='supply'
  ? NATION_INDEX[nation] * 2 + (kind === 'caravan' ? 1 : 0)
  : FIRST_WAGON + OTHERS.findIndex((o) => o[1] === kind);

/** Coats of the draft animals (body colour, points), sRGB: mules for Japan and Egypt, oxen for England. */
const MULE_COATS: readonly (readonly [number, number])[] = [
  [0x6e5040, 0x2a2018],
  [0x8a8580, 0x3a3532],
  [0x7a4a2a, 0x1d1612],
  [0x4a3a30, 0x1a1512],
];
const OX_COATS: readonly (readonly [number, number])[] = [
  [0x8a4a2a, 0x3a2014],
  [0x2e2a28, 0x1a1716],
  [0xa88a62, 0x5a4632],
  [0xd2c8b6, 0x5a524a],
];

const LLAMA_COATS: readonly (readonly [number, number])[] = [
  [0xe6dcc6, 0xcfc2a6],
  [0xb98a5a, 0x7a5638],
  [0xa67c5c, 0x5c4232],
  [0xcdb48c, 0x8f7450],
];

/** Seconds a wreck stays, then sinks over SINK_TIME until its top is SINK_MARGIN (m) under. */
const WRECK_KEEP = 60;
/** Seconds after which a wreck's pose no longer changes. */
const WRECK_SETTLE = 1.2;
const SINK_TIME = 3;
const SINK_MARGIN = 0.2;
/** Extra culling radius (m) so a wreck just off screen still casts its shadow into view. */
const SHADOW_MARGIN = 2;
/** A cart not updated for this many frames is forgotten. */
const PRUNE_AFTER = 120;
const START_CAPACITY = 8;

export class CartRenderer {
  private readonly models: CartModel[] = [];
  private readonly batches: RigidBatch[] = [];
  /** Living carts by driver soldier id (ids are small and dense). */
  private readonly states: (CartState | undefined)[] = [];
  private readonly wrecks: CartState[] = [];
  private readonly poser = new CartPoser();
  private readonly seat: Seat = { y: 1, pitch: 0, roll: 0, phase: 0, gallop: 0 };
  private readonly rootV = new Float64Array(6);
  private readonly sphere = new THREE.Sphere();
  private readonly coat = new THREE.Color();
  private readonly map: MapData | null;
  private frame = 0;
  private dt = 0;
  private hidden = false;
  private living = 0;
  private readonly statsData: CartRenderStats = { carts: 0, wrecks: 0, drawCalls: 0, triangles: 0 };

  constructor(scene: THREE.Scene, map: MapData | null = null) {
    this.map = map;
    for (const n of NATIONS) {
      for (const kind of ['supply', 'caravan'] as const) {
        const m = buildCart(n, kind);
        this.models.push(m);
        this.batches.push(new RigidBatch(scene, `carts:${n}:${kind}`, m.built.geometry, CART_BONES, START_CAPACITY));
      }
    }
    for (const [n, kind] of OTHERS) {
      const m = buildCart(n, kind);
      this.models.push(m);
      this.batches.push(new RigidBatch(scene, `carts:${n}:${kind}`, m.built.geometry, CART_BONES, START_CAPACITY));
    }
  }

  /** Debug counters, updated every commit. */
  get stats(): Readonly<CartRenderStats> {
    return this.statsData;
  }

  /** The model of a nation's carts of a kind (its culling sphere: centre ahead of the driver, radius). */
  model(nation: NationId, kind: CartKind): CartModel {
    return this.models[modelIndex(nation, kind)]!;
  }

  /** Start a frame. strategicT fades carts out like soldiers. */
  begin(dt: number, strategicT: number): void {
    this.frame++;
    this.dt = dt > 0 ? Math.min(dt, 0.25) : 0;
    this.living = 0;
    const opacity = 1 - clamp(strategicT, 0, 1);
    this.hidden = opacity <= 0;
    for (const b of this.batches) {
      b.count = 0;
      b.setOpacity(opacity);
    }
  }

  /**
   * Pose and queue the cart of a driver at ground point (x, y, z) facing `facing`. speed:
   * interpolated ground speed (m/s); stride: meters travelled (drives the walk). The returned seat
   * is reused: read it before the next call.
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
    kind: CartKind,
  ): Seat {
    const mi = modelIndex(nation, kind);
    let st = this.states[soldierId];
    if (st === undefined || st.model !== mi) {
      st = new CartState(soldierId);
      this.paintNew(st, mi);
      this.states[soldierId] = st;
    }
    const model = this.models[mi]!;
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
      this.poser.step(st, model, this.map);
    }
    st.paint[0] = playerColor.r;
    st.paint[1] = playerColor.g;
    st.paint[2] = playerColor.b;
    if (!this.hidden) {
      this.write(st, x, y, z, facing);
      this.living++;
    }
    const seat = this.seat;
    seat.y = st.seatY;
    seat.pitch = st.pitch;
    seat.roll = st.roll;
    seat.phase = st.phase;
    seat.gallop = 0;
    return seat;
  }

  /**
   * The driver of a cart died: the cart is left as a wreck. A cart drawn in the last frames tips
   * over from where it is; one not drawn lately (culled, hidden) first stands at the driver's
   * ground point (x, y, z) facing `facing`.
   */
  wreckAt(soldierId: number, x: number, y: number, z: number, facing: number, playerColor: THREE.Color, nation: NationId, kind: CartKind): void {
    let st = this.states[soldierId];
    const mi = st && st.model >= FIRST_WAGON ? st.model : modelIndex(nation, kind);
    if (st !== undefined && st.wreck) return;
    for (let i = 0; i < this.wrecks.length; i++) if (this.wrecks[i]!.id === soldierId) return;
    if (st === undefined || st.model !== mi || !st.seen || st.frame < this.frame - 2) {
      if (st === undefined || st.model !== mi) {
        st = new CartState(soldierId);
        this.paintNew(st, mi);
      }
      st.seen = false;
      const v = this.poser.input;
      v[0] = x;
      v[1] = y;
      v[2] = z;
      v[3] = facing;
      v[4] = 0;
      v[5] = 0;
      v[6] = 0;
      this.poser.step(st, this.models[mi]!, this.map);
    }
    this.states[soldierId] = undefined;
    st.paint[0] = playerColor.r;
    st.paint[1] = playerColor.g;
    st.paint[2] = playerColor.b;
    st.wreck = true;
    st.age = 0;
    this.wrecks.push(st);
  }

  /** Upload this frame's carts (living ones added since begin(), plus wrecks). `view` culls wrecks. */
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
      const ground = this.map !== null ? surfaceAt(this.map, c.x, c.z) : c.y;
      if (view !== null) {
        const sf = Math.sin(c.facing);
        const cf = Math.cos(c.facing);
        this.sphere.center.set(c.x + sf * m.centerZ, ground + 0.6, c.z + cf * m.centerZ);
        this.sphere.radius = m.radius + SHADOW_MARGIN;
        if (!view.intersectsSphere(this.sphere)) continue;
      }
      // Pose only while it falls; afterwards the bones hold still.
      if (!c.settled) {
        this.poser.poseWreck(c, m);
        c.settled = c.age >= WRECK_SETTLE;
      }
      const sink = c.age > WRECK_KEEP ? ((c.age - WRECK_KEEP) / SINK_TIME) * (m.top + SINK_MARGIN) : 0;
      this.write(c, c.x, ground - sink, c.z, c.facing);
    }
    list.length = w;

    const stats = this.statsData;
    stats.carts = this.living;
    stats.wrecks = list.length;
    stats.drawCalls = 0;
    stats.triangles = 0;
    for (let i = 0; i < this.batches.length; i++) {
      const b = this.batches[i]!;
      if (this.hidden) b.hide();
      else b.commit();
      if (b.count > 0) {
        stats.drawCalls++;
        stats.triangles += b.count * this.models[i]!.built.triangles;
      }
    }
    if (this.frame % PRUNE_AFTER === 0) this.prune();
  }

  dispose(): void {
    for (const b of this.batches) b.dispose();
    this.batches.length = 0;
    this.states.length = 0;
    this.wrecks.length = 0;
  }

  /** Pick the animal's coat for a new cart. */
  private paintNew(st: CartState, mi: number): void {
    st.model = mi;
    const coats = this.models[mi]!.kind === 'llama' ? LLAMA_COATS : this.models[mi]!.nation === 'england' || this.models[mi]!.nation === 'rome' ? OX_COATS : MULE_COATS;
    const pick = coats[Math.floor(hash01(st.id * 13 + 1) * coats.length) % coats.length]!;
    this.coat.setHex(pick[0]);
    st.paint[4] = this.coat.r;
    st.paint[5] = this.coat.g;
    st.paint[6] = this.coat.b;
    this.coat.setHex(pick[1]);
    st.paint[8] = this.coat.r;
    st.paint[9] = this.coat.g;
    st.paint[10] = this.coat.b;
  }

  /** Queue one cart: root, bones and paint. */
  private write(st: CartState, x: number, y: number, z: number, facing: number): void {
    const b = this.batches[st.model]!;
    const i = b.next();
    const r = this.rootV;
    r[0] = x;
    r[1] = y;
    r[2] = z;
    r[3] = Math.cos(facing);
    r[4] = Math.sin(facing);
    r[5] = 1;
    b.rootFrom(i, r);
    b.data.set(st.bones, b.bonesAt(i));
    b.paintFrom(i, st.paint);
  }

  /** Forget carts not drawn for a while (their drivers are off screen, dead or gone). */
  private prune(): void {
    const cutoff = this.frame - PRUNE_AFTER;
    const states = this.states;
    for (let i = 0; i < states.length; i++) {
      const s = states[i];
      if (s !== undefined && s.frame < cutoff) states[i] = undefined;
    }
  }
}
