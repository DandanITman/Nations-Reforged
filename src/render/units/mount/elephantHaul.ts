// The work elephant's load (sim/nations/workElephant.ts): how its trunk and head move through an errand, and
// the logs and sheaves themselves. The trunk pulls a log out of the tree, it falls before the elephant, is lifted
// on to the tusks, carried, and laid on the pile at the drop place. From a farm it takes a sheaf off the ground.
// One instanced draw for every log and one for every sheaf, each made with its first one.

import * as THREE from 'three';
import { surfaceAt } from '../../../sim/map/heightfield';
import type { MapData } from '../../../sim/map/types';
import { WORK_ELEPHANT } from '../../../sim/nations/workElephant';
import type { Haul } from '../../../sim/types';
import type { HorseState } from './horseState';
import { M34 } from './mat34';

/** What the elephant does now: its errand, the interpolated sim time, and whether the viewer may see its piles. */
export interface HaulLook {
  haul: Haul;
  now: number;
  own: boolean;
}

/** Log length and radius (m). */
export const LOG_LENGTH = 2.7;
export const LOG_RADIUS = 0.2;
/** Where a log lies before the elephant (m ahead of its middle), and where it rides: on the tusks (elephant.ts), from the head's joint. */
const GROUND_AHEAD = 2.65;
const HELD = { y: -0.17, z: 1.42 };
/** Seconds of the lift: the trunk goes down, takes hold, and comes up with the log. */
const DOWN = 2.4;
const GRIP = 3.4;
const UP = 5.2;
/** Seconds the log takes to fall from the tree. */
const TOPPLE = 0.75;
/** Rows of a pile, bottom first. */
const ROWS = [4, 3, 2, 1];
export const PILE_LOGS = 10;

const ease = (a: number, b: number, t: number): number => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Weights 0 to 1 of the trunk stretched into the tree, down at the ground and round a log on the tusks. */
export function haulWeights(h: Haul, now: number, out: { pull: number; reach: number; hold: number }): void {
  const t = Math.max(0, now - h.at);
  out.pull = 0;
  out.reach = 0;
  out.hold = 0;
  if (h.phase === 'lift') {
    // Two tugs, and the log comes with the second. A sheaf is just picked up.
    out.pull = h.grain ? 0 : (ease(0, 0.6, t) - ease(1.5, 2, t)) * (1 - 0.2 * Math.sin(Math.min(t, 1.5) * 8.4) ** 2);
    out.hold = ease(GRIP, UP, t);
    out.reach = ease(h.grain ? 0.2 : 1.7, DOWN + 0.4, t) * (1 - out.hold);
  } else if (h.phase === 'lay') {
    out.hold = 1 - ease(0.1, WORK_ELEPHANT.lay - 0.5, t);
    out.reach = 1 - out.hold;
  } else if (h.phase === 'rest') out.reach = 1 - ease(0.1, 1.1, t);
  else if (h.load > 0) out.hold = 1;
}

const target = { pull: 0, reach: 0, hold: 0 };

/** Move a pose toward its errand; an order in the middle of a lift does not make it jump. */
export function followHaul(st: HorseState, look: HaulLook | null, dt: number): void {
  if (look === null) {
    st.pull = st.reach = st.hold = 0;
    return;
  }
  haulWeights(look.haul, look.now, target);
  const k = st.seen ? Math.min(1, dt * 9) : 1;
  st.pull += (target.pull - st.pull) * k;
  st.reach += (target.reach - st.reach) * k;
  st.hold += (target.hold - st.hold) * k;
}

/** Middle of log `k` of a pile: metres along the pile's facing and above its ground. */
export function pileSlot(k: number, out: { along: number; up: number }): void {
  let row = 0;
  let i = Math.min(k, PILE_LOGS - 1);
  while (i >= ROWS[row]!) i -= ROWS[row++]!;
  out.along = (i - (ROWS[row]! - 1) / 2) * 2.04 * LOG_RADIUS;
  out.up = LOG_RADIUS * (0.9 + 1.72 * row);
}

function logGeometry(): THREE.BufferGeometry {
  const at: number[] = [];
  const col: number[] = [];
  const bark = [new THREE.Color(0xa8764a), new THREE.Color(0x8f6038), new THREE.Color(0xb98656)];
  const wood = new THREE.Color(0xe9c184);
  const heart = new THREE.Color(0xc98f4e);
  const seg = 9;
  const half = LOG_LENGTH / 2;
  const p = (a: number, r: number, x: number): number[] => [x, Math.cos(a) * r, Math.sin(a) * r];
  const tri = (c: THREE.Color, ...v: number[][]): void => {
    for (const q of v) {
      at.push(...q);
      col.push(c.r, c.g, c.b);
    }
  };
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * 2 * Math.PI;
    const b = ((i + 1) / seg) * 2 * Math.PI;
    const c = bark[i % 3]!;
    // One end is a little thicker, as a trunk is.
    const r0 = LOG_RADIUS * 1.08;
    const r1 = LOG_RADIUS * 0.9;
    tri(c, p(a, r0, -half), p(b, r1, half), p(a, r1, half), p(a, r0, -half), p(b, r0, -half), p(b, r1, half));
    for (const [x, r] of [[-half, r0], [half, r1]] as const) {
      const [m, n] = x < 0 ? [b, a] : [a, b];
      tri(wood, p(m, r * 0.55, x), p(m, r, x), p(n, r, x), p(m, r * 0.55, x), p(n, r, x), p(n, r * 0.55, x));
      tri(heart, p(m, 0, x), p(m, r * 0.55, x), p(n, r * 0.55, x));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** A bound sheaf of grain along x: cut stalks at one end, the tie, the ears fanned at the other. */
function sheafGeometry(): THREE.BufferGeometry {
  const at: number[] = [];
  const col: number[] = [];
  const rings = [[-0.95, 0.27], [-0.3, 0.17], [-0.12, 0.14], [0.06, 0.17], [0.5, 0.3], [0.95, 0.36]] as const;
  const straw = [new THREE.Color(0xd9ae3f), new THREE.Color(0xc4952f)];
  const tie = new THREE.Color(0x8a4f28);
  const ears = new THREE.Color(0xf4d566);
  const seg = 10;
  const p = (a: number, [x, r]: readonly [number, number]): number[] => [x, Math.cos(a) * r, Math.sin(a) * r];
  const tri = (c: THREE.Color, ...v: number[][]): void => {
    for (const q of v) {
      at.push(...q);
      col.push(c.r, c.g, c.b);
    }
  };
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * 2 * Math.PI;
    const b = ((i + 1) / seg) * 2 * Math.PI;
    for (let k = 0; k + 1 < rings.length; k++) {
      const c = k === 2 ? tie : k >= 3 ? ears : straw[i % 2]!;
      tri(c, p(a, rings[k]!), p(b, rings[k + 1]!), p(a, rings[k + 1]!), p(a, rings[k]!), p(b, rings[k]!), p(b, rings[k + 1]!));
    }
    const first = rings[0]!;
    const last = rings[rings.length - 1]!;
    tri(straw[1]!, [first[0], 0, 0], p(b, first), p(a, first));
    tri(ears, [last[0] + 0.18, 0, 0], p(a, last), p(b, last));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** One instanced draw, made with its first load. */
class Batch {
  private mesh: THREE.InstancedMesh | null = null;
  private count = 0;

  constructor(private readonly scene: THREE.Scene, private readonly name: string, private readonly shape: () => THREE.BufferGeometry) {}

  begin(): void {
    this.count = 0;
  }

  add(m: THREE.Matrix4): void {
    if (this.mesh === null || this.count >= this.mesh.instanceMatrix.count) {
      const old = this.mesh;
      const geometry = old?.geometry ?? this.shape();
      const material = (old?.material as THREE.Material | undefined) ?? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, transparent: false });
      this.mesh = new THREE.InstancedMesh(geometry, material, Math.max(24, this.count * 2));
      this.mesh.name = this.name;
      this.mesh.castShadow = this.mesh.receiveShadow = true;
      this.mesh.frustumCulled = false;
      this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (old !== null) {
        this.mesh.instanceMatrix.array.set(old.instanceMatrix.array);
        this.scene.remove(old);
        old.dispose();
      }
      this.scene.add(this.mesh);
    }
    this.mesh.setMatrixAt(this.count++, m);
  }

  commit(hidden: boolean): void {
    const { mesh } = this;
    if (mesh === null) return;
    mesh.count = hidden ? 0 : this.count;
    mesh.visible = mesh.count > 0;
    if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    if (this.mesh === null) return;
    this.scene.remove(this.mesh);
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh = null;
  }
}

/** Every log and sheaf on the map. add() for each work elephant between begin() and commit(). */
export class HaulLogs {
  private readonly logs: Batch;
  private readonly sheaves: Batch;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly tilt = new THREE.Quaternion();
  private readonly at = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly ahead = new THREE.Vector3(0, 0, 1);
  private readonly slot = { along: 0, up: 0 };

  constructor(scene: THREE.Scene) {
    this.logs = new Batch(scene, 'haul-logs', logGeometry);
    this.sheaves = new Batch(scene, 'haul-sheaves', sheafGeometry);
  }

  begin(): void {
    this.logs.begin();
    this.sheaves.begin();
  }

  /** The piles of an elephant: its owner sees them also while it is out of the picture. */
  piles(look: HaulLook, map: MapData): void {
    if (!look.own) return;
    for (const p of look.haul.piles) {
      for (let k = 0; k < Math.min(p.logs, PILE_LOGS); k++) {
        this.slotAt(p, k, map);
        // No two logs lie quite alike.
        this.q.setFromAxisAngle(this.up, p.rot + 0.05 * Math.sin(k * 2.4) + (k % 2) * Math.PI);
        this.write(p.grain ? this.sheaves : this.logs, this.to);
      }
    }
  }

  /** The log of the elephant `st` posed at (x, y, z), before it or on its tusks. */
  carry(st: HorseState, x: number, y: number, z: number, facing: number, look: HaulLook, map: MapData | null): void {
    const { haul, now } = look;
    if (haul.load <= 0) return;
    const s = Math.sin(facing);
    const c = Math.cos(facing);
    const k = st.scale;
    const { at, to, q } = this;
    const batch = haul.grain ? this.sheaves : this.logs;
    const gx = x + s * GROUND_AHEAD;
    const gz = z + c * GROUND_AHEAD;
    const gy = (map !== null ? surfaceAt(map, gx, gz) : y) + LOG_RADIUS;
    q.setFromAxisAngle(this.up, facing);
    if (haul.phase === 'lift' && now - haul.at < GRIP) {
      // The cut sheaf waits on the ground.
      if (haul.grain) {
        if (now - haul.at >= WORK_ELEPHANT.pull) this.write(batch, at.set(gx, gy, gz));
        return;
      }
      // It drops out of the crown and falls across the elephant's way.
      const u = Math.min(1, Math.max(0, (now - haul.at - WORK_ELEPHANT.pull) / TOPPLE));
      const fall = u * u;
      at.set(gx + s * 1.5 * (1 - u), gy + 2.2 * (1 - fall), gz + c * 1.5 * (1 - u));
      q.multiply(this.tilt.setFromAxisAngle(this.ahead, (1 - fall) * 1.2));
      this.write(batch, at);
      return;
    }
    // On the tusks it goes with the head (bone 1).
    const b = st.bones;
    const o = M34;
    const hx = b[o + 1]! * HELD.y + b[o + 2]! * HELD.z + b[o + 3]!;
    const hy = b[o + 5]! * HELD.y + b[o + 6]! * HELD.z + b[o + 7]!;
    const hz = b[o + 9]! * HELD.y + b[o + 10]! * HELD.z + b[o + 11]!;
    at.set(x + (hx * c + hz * s) * k, y + hy * k, z + (-hx * s + hz * c) * k);
    to.set(gx, gy, gz);
    if (haul.phase === 'lay' && map !== null) {
      const p = haul.piles.find((e) => e.drop === haul.drop && (e.grain === true) === (haul.grain === true));
      if (p !== undefined) this.slotAt(p, p.logs, map);
    }
    const down = 1 - st.hold;
    // Out before the tusks first, then down.
    const lift = 1 - down * down;
    at.set(at.x + (to.x - at.x) * down, to.y + (at.y - to.y) * lift, at.z + (to.z - at.z) * down);
    this.write(batch, at);
  }

  private slotAt(p: Haul['piles'][number], k: number, map: MapData): void {
    pileSlot(k, this.slot);
    // Sheaves are fatter than logs.
    const size = p.grain ? 1.45 : 1;
    const x = p.x + Math.sin(p.rot) * this.slot.along * size;
    const z = p.z + Math.cos(p.rot) * this.slot.along * size;
    this.to.set(x, surfaceAt(map, x, z) + this.slot.up * size, z);
  }

  private write(batch: Batch, at: THREE.Vector3): void {
    batch.add(this.m.compose(at, this.q, this.one));
  }

  commit(hidden: boolean): void {
    this.logs.commit(hidden);
    this.sheaves.commit(hidden);
  }

  dispose(): void {
    this.logs.dispose();
    this.sheaves.dispose();
  }
}
