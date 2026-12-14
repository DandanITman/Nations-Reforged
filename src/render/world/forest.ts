// Felled and growing trees (play-test round 5, sim/economy/trees.ts). The tree instances are built once
// (world/trees.ts); this view rewrites only the instances of trees whose stage changed, read from the
// tree state's change log: a felled tree topples over FALL seconds, lies LIE seconds, then leaves a stump
// (its trunk instance cut short, its crown hidden); a sapling scales up from SAPLING to full size while
// it grows. The contact shadow under a tree (feedback round 8) shrinks as it falls, stays small under the
// stump and grows with a sapling. Only falling trees are touched every frame, saplings every GROW_PERIOD
// seconds. The fog of war needs nothing here: the tree material reads it per fragment from the world
// position.

import * as THREE from 'three';
import { hash01 } from '../../core/rng';
import { peekTrees, TREE_LOG, TREE_SAPLING, TREE_STUMP, type TreeState } from '../../sim/economy/trees';
import type { World } from '../../sim/World';
import type { TreeMeshes } from './trees';

/** Seconds a felled tree takes to fall, and lies on the ground before only its stump is left. */
export const FALL = 1.6;
export const LIE = 2.5;
/** Fallen trees come to rest this short of flat (rad), as if on their branches. */
const REST_TILT = 0.12;
/** Stump height over the ground (m) and its widening over the trunk's base radius. */
const STUMP_H = 0.45;
const STUMP_WIDEN = 1.1;
/** Trees sink this far into the ground (world/trees.ts SINK). */
const SINK = 0.35;
/** Contact shadow size under a stump, and at the end of a fall (of full). */
const STUMP_BLOB = 0.3;
const FALLEN_BLOB = 0.45;
/** A new sapling's size (of full), and seconds between sapling size updates. */
export const SAPLING = 0.18;
const GROW_PERIOD = 0.25;

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class ForestView {
  private meshes: TreeMeshes | null = null;
  /** Tree state version drawn so far (-1: draw everything again). */
  private seen = -1;
  /** Trees toppling or lying, and the saplings growing. */
  private readonly falling = new Set<number>();
  private readonly growing = new Set<number>();
  private growClock = 0;
  private readonly touched = new Set<THREE.InstancedMesh>();
  /** Trees set from the change log this frame (the falling pass skips them). */
  private readonly fresh = new Set<number>();
  private readonly base = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();
  private readonly back = new THREE.Matrix4();
  private readonly col = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  /** Instances rewritten so far (tests). */
  writes = 0;

  constructor(private readonly world: World) {}

  /** Draw on these meshes (after they were built or built again): every changed tree is set again. */
  attach(meshes: TreeMeshes): void {
    this.meshes = meshes;
    this.seen = -1;
    this.falling.clear();
    this.growing.clear();
  }

  /** Follow the sim's trees. Call once per frame. */
  update(dt: number): void {
    const meshes = this.meshes;
    const ts = peekTrees(this.world);
    if (meshes === null || meshes.trunks === null || ts === undefined) return;
    const n = Math.min(ts.n, meshes.trunks.count);
    if (this.seen < 0 || ts.version - this.seen > TREE_LOG) {
      // Everything: the first frame, after a rebuild, or after falling far behind.
      for (let i = 0; i < n; i++) if (ts.stage[i] !== 0 || ts.cycle[i]! > 0) this.fresh.add(i);
    } else {
      for (let v = this.seen; v < ts.version; v++) {
        const i = ts.log[v % TREE_LOG]!;
        if (i < n) this.fresh.add(i);
      }
    }
    this.seen = ts.version;
    for (const i of this.fresh) this.apply(ts, i);
    for (const i of this.falling) if (!this.fresh.has(i)) this.apply(ts, i);
    this.fresh.clear();
    this.growClock += dt;
    if (this.growClock >= GROW_PERIOD) {
      this.growClock = 0;
      for (const i of this.growing) this.apply(ts, i);
    }
    for (const mesh of this.touched) mesh.instanceMatrix.needsUpdate = true;
    this.touched.clear();
  }

  /** Set tree `i`'s trunk and crown instances for its stage now. */
  private apply(ts: TreeState, i: number): void {
    const time = this.world.time;
    const stage = ts.stage[i];
    if (stage === TREE_STUMP) {
      this.growing.delete(i);
      const age = time - ts.at[i]!;
      if (age < FALL + LIE) {
        this.falling.add(i);
        this.fall(ts, i, Math.max(0, age) / FALL);
      } else {
        this.falling.delete(i);
        this.stump(i);
      }
    } else if (stage === TREE_SAPLING) {
      this.falling.delete(i);
      this.growing.add(i);
      const span = Math.max(1e-3, ts.due[i]! - ts.at[i]!);
      const k = Math.min(1, Math.max(0, (time - ts.at[i]!) / span));
      this.scaled(i, SAPLING + (1 - SAPLING) * k);
    } else {
      this.falling.delete(i);
      this.growing.delete(i);
      this.scaled(i, 1);
    }
  }

  /** Both instances at `k` of full size about the tree's base. */
  private scaled(i: number, k: number): void {
    const meshes = this.meshes!;
    this.base.fromArray(meshes.trunkBase, i * 16);
    this.p.setFromMatrixPosition(this.base);
    const pivot = this.t.makeTranslation(this.p.x, this.p.y, this.p.z).multiply(this.m.makeScale(k, k, k)).multiply(this.back.makeTranslation(-this.p.x, -this.p.y, -this.p.z));
    this.write(meshes.trunks!, i, this.m.multiplyMatrices(pivot, this.base));
    this.base.fromArray(meshes.crownBase, i * 16);
    const crown = meshes.crown[i];
    if (crown !== undefined) this.write(crown, meshes.crownSlot[i]!, this.m.multiplyMatrices(pivot, this.base));
    this.blob(i, k);
  }

  /** The contact shadow at `k` of its full size. */
  private blob(i: number, k: number): void {
    const meshes = this.meshes!;
    if (meshes.blobs === null) return;
    this.base.fromArray(meshes.blobBase, i * 16);
    this.write(meshes.blobs, i, this.m.multiplyMatrices(this.base, this.t.makeScale(k, 1, k)));
  }

  /** Both instances turned about the tree's base toward its fall direction, `u` (0..1+) of the way down. */
  private fall(ts: TreeState, i: number, u: number): void {
    const meshes = this.meshes!;
    const e = Math.min(1, u);
    const angle = (Math.PI / 2 - REST_TILT) * e * e;
    const a = hash01(Math.imul(i + 1, 0x2f6b) ^ Math.imul(ts.cycle[i]! + 7, 0x9e37)) * Math.PI * 2;
    // Falling toward (sin a, cos a): turn about the horizontal axis across it.
    this.axis.set(Math.cos(a), 0, -Math.sin(a));
    this.base.fromArray(meshes.trunkBase, i * 16);
    this.p.setFromMatrixPosition(this.base);
    const rot = this.t.makeTranslation(this.p.x, this.p.y, this.p.z).multiply(this.m.makeRotationAxis(this.axis, angle)).multiply(this.back.makeTranslation(-this.p.x, -this.p.y, -this.p.z));
    this.write(meshes.trunks!, i, this.m.multiplyMatrices(rot, this.base));
    this.base.fromArray(meshes.crownBase, i * 16);
    const crown = meshes.crown[i];
    if (crown !== undefined) this.write(crown, meshes.crownSlot[i]!, this.m.multiplyMatrices(rot, this.base));
    this.blob(i, 1 - (1 - FALLEN_BLOB) * e);
  }

  /** The trunk cut down to a stump, the crown hidden. */
  private stump(i: number): void {
    const meshes = this.meshes!;
    this.base.fromArray(meshes.trunkBase, i * 16);
    // The trunk's own height scale is its column length: cut it to the stump height (plus the sunk part).
    const sy = this.col.setFromMatrixColumn(this.base, 1).length();
    const ratio = sy > 1e-6 ? Math.min(1, (STUMP_H + SINK) / sy) : 1;
    this.write(meshes.trunks!, i, this.m.multiplyMatrices(this.base, this.t.makeScale(STUMP_WIDEN, ratio, STUMP_WIDEN)));
    const crown = meshes.crown[i];
    if (crown !== undefined) this.write(crown, meshes.crownSlot[i]!, ZERO);
    this.blob(i, STUMP_BLOB);
  }

  private write(mesh: THREE.InstancedMesh, k: number, m: THREE.Matrix4): void {
    mesh.setMatrixAt(k, m);
    mesh.instanceMatrix.addUpdateRange(k * 16, 16);
    this.touched.add(mesh);
    this.writes++;
  }
}
