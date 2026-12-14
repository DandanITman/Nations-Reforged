// Fortify and trap placement ghosts (docs/TECH.md 23.4 and 23.5). The Fortify ghost draws every planned
// piece (and the joints between its walls) see-through in its nation and era style, green when the
// plan can be placed and red when not. The trap ghost is the trap's marker with its radius ring on the
// ground. A depth pre-pass keeps only the front surface, like the building ghost.

import * as THREE from 'three';
import type { NationId } from '../../data/nations';
import { getTrap } from '../../data/traps';
import { heightAt } from '../../sim/map/heightfield';
import type { MapData } from '../../sim/map/types';
import type { FortPlan } from '../../sim/forts';
import { FootprintOutline } from '../buildings/Outline';
import { patchFaceDepth } from '../buildings/material';
import { lin } from '../world/palette';
import { lookOf } from './look';
import { analyze, drawDepth, newPlacement, newShape, placePiece, type JointShape, type Shape } from './layout';
import { bucketOf, GATE_OVER, nominal, towerBucket, type Nominal, type PieceModelCache, Variant } from './models';
import type { Anchor, TrapModelCache } from './TrapMarkers';

const VALID = lin(0x5dff7a);
const INVALID = lin(0xff4a3a);

/** Show a mesh at (x, y, z) turned by `rot`. */
function place(m: THREE.Object3D, x: number, y: number, z: number, rot: number): void {
  m.position.set(x, y, z);
  m.rotation.set(0, rot, 0);
  m.visible = true;
  m.updateMatrixWorld(true);
}

/** True when two plans place the same pieces in the same style. */
function samePlan(a: FortPlan, b: FortPlan): boolean {
  if (a === b) return true;
  if (a.era !== b.era || a.owner !== b.owner || a.pieces.length !== b.pieces.length) return false;
  for (let i = 0; i < a.pieces.length; i++) {
    const p = a.pieces[i]!;
    const q = b.pieces[i]!;
    if (p.type !== q.type || p.weapon !== q.weapon || p.x !== q.x || p.z !== q.z || p.rot !== q.rot || p.w !== q.w || p.d !== q.d || p.height !== q.height) return false;
  }
  return true;
}

interface GhostMesh {
  body: THREE.InstancedMesh;
  pre: THREE.InstancedMesh;
  count: number;
}

export class FortGhost {
  private readonly group = new THREE.Group();
  private readonly material: THREE.MeshLambertMaterial;
  private readonly depthOnly: THREE.MeshBasicMaterial;
  private readonly tint = { value: new THREE.Color() };
  private readonly meshes = new Map<THREE.BufferGeometry, GhostMesh>();
  private readonly pieces: PieceModelCache;
  private readonly trapModels: TrapModelCache;
  private readonly map: MapData;
  private readonly ring: FootprintOutline;
  private readonly trapBody: THREE.Mesh;
  private readonly trapPre: THREE.Mesh;
  private readonly empty = new THREE.BufferGeometry();
  private readonly shapes: Shape[] = [];
  private readonly pool: Shape[] = [];
  private readonly joints: JointShape[] = [];
  private readonly nom: Nominal = { len: 0, dep: 0, hgt: 0 };
  private readonly mat = new Float32Array(16);
  private readonly place = newPlacement();
  private plan: FortPlan | null = null;
  private nation: NationId | null = null;
  private valid: boolean | null = null;
  private trapType: string | null = null;
  private trapNation: NationId | null = null;
  private trapX = NaN;
  private trapZ = NaN;
  private trapValid = false;
  /** Pieces and joints drawn by the Fortify ghost (tests and debug). */
  instances = 0;

  constructor(parent: THREE.Object3D, pieces: PieceModelCache, trapModels: TrapModelCache, map: MapData) {
    this.pieces = pieces;
    this.trapModels = trapModels;
    this.map = map;
    this.group.name = 'fort-ghost';
    this.group.visible = false;
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false });
    this.material.onBeforeCompile = (shader) => {
      patchFaceDepth(shader);
      shader.uniforms.uGhostTint = this.tint;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uGhostTint;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix( diffuseColor.rgb, uGhostTint, 0.55 );')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uGhostTint * 0.22;');
    };
    this.material.customProgramCacheKey = () => 'rw-fort-ghost-2';
    this.depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
    this.depthOnly.onBeforeCompile = patchFaceDepth;
    this.trapPre = new THREE.Mesh(this.empty, this.depthOnly);
    this.trapBody = new THREE.Mesh(this.empty, this.material);
    this.trapPre.renderOrder = 30;
    this.trapBody.renderOrder = 31;
    this.trapBody.name = 'trap-ghost';
    for (const m of [this.trapPre, this.trapBody]) {
      m.frustumCulled = false;
      m.visible = false;
      this.group.add(m);
    }
    parent.add(this.group);
    this.ring = new FootprintOutline(parent, map, 0.85, 32, 'trap-ghost-ring', 64);
  }

  private setTint(valid: boolean): void {
    if (valid === this.valid) return;
    this.valid = valid;
    const c = valid ? VALID : INVALID;
    this.tint.value.setRGB(c[0], c[1], c[2]);
  }

  private refreshVisible(): void {
    this.group.visible = this.instances > 0 || this.trapBody.visible;
  }

  /** Show a Fortify plan in `nation`'s style (null hides it). */
  setPlan(plan: FortPlan | null, valid: boolean, nation: NationId): void {
    if (plan === null) {
      if (this.plan !== null) {
        this.plan = null;
        this.clearPieces();
        this.refreshVisible();
      }
      return;
    }
    this.setTint(valid);
    // The UI may hand over a fresh plan object every frame: rebuild only when the pieces change.
    if (nation === this.nation && this.plan !== null && samePlan(plan, this.plan)) {
      this.plan = plan;
      return;
    }
    this.plan = plan;
    this.nation = nation;
    this.clearPieces();
    const shapes = this.shapes;
    shapes.length = 0;
    for (let i = 0; i < plan.pieces.length; i++) {
      const p = plan.pieces[i]!;
      const s = this.pool[i] ?? (this.pool[i] = newShape());
      s.type = p.type;
      s.x = p.x;
      s.z = p.z;
      s.rot = p.rot;
      s.w = p.w;
      s.d = p.d;
      s.h = p.height;
      s.ring = 0;
      shapes.push(s);
    }
    const nj = analyze(shapes, this.joints);
    const l = lookOf(nation, plan.era);
    for (let i = 0; i < shapes.length; i++) {
      const s = shapes[i]!;
      const ext = s.type === 'wall' ? s.e0 + s.e1 : 0;
      const L = Math.max(0.5, s.w + ext);
      const bucket = s.type === 'tower' ? towerBucket(plan.era, plan.pieces[i]!.weapon) : bucketOf(L, s.type);
      nominal(s.type, l, bucket, this.nom);
      const sh = s.type === 'wall' ? (s.e1 - s.e0) / 2 : 0;
      const x = s.x + Math.cos(s.drot) * sh;
      const z = s.z - Math.sin(s.drot) * sh;
      const D = s.type === 'tower' ? s.d : drawDepth(s.d, this.nom.dep);
      const h = s.h > 0 ? s.h : this.nom.hgt;
      placePiece(this.mat, 0, this.map, x, z, s.drot, this.nom, L, D, h, s.type !== 'tower', s.type === 'gate' ? GATE_OVER : 0, this.place);
      this.push(this.pieces.get(s.type, nation, plan.era, bucket, Variant.Whole).geometry);
    }
    for (let i = 0; i < nj; i++) {
      const j = this.joints[i]!;
      nominal('joint', l, 0, this.nom);
      const t = drawDepth(j.t, this.nom.dep);
      placePiece(this.mat, 0, this.map, j.x, j.z, j.rot, this.nom, t, t, j.h > 0 ? j.h : this.nom.hgt, false, 0, this.place);
      this.push(this.pieces.get('joint', nation, plan.era, 0, Variant.Whole).geometry);
    }
    for (const g of this.meshes.values()) this.commit(g);
    this.refreshVisible();
  }

  /**
   * Show the trap ghost of `type` at (x, z) with its radius ring (null hides it). A gate or tower
   * trap over its host stands at the host's `anchor` (its deck) instead of the ground.
   */
  setTrap(type: string | null, x: number, z: number, valid: boolean, nation: NationId, anchor: Anchor | null = null): void {
    if (type === null) {
      if (this.trapBody.visible) {
        this.trapBody.visible = false;
        this.trapPre.visible = false;
        this.trapType = null;
        this.ring.begin();
        this.ring.end();
        this.refreshVisible();
      }
      return;
    }
    this.setTint(valid);
    const body = this.trapBody;
    const ax = anchor ? anchor.x : x;
    const ay = anchor ? anchor.y : heightAt(this.map, x, z);
    const az = anchor ? anchor.z : z;
    const ar = anchor ? anchor.rot : 0;
    if (ax !== body.position.x || ay !== body.position.y || az !== body.position.z || ar !== body.rotation.y || !body.visible) {
      place(this.trapBody, ax, ay, az, ar);
      place(this.trapPre, ax, ay, az, ar);
    }
    if (type === this.trapType && nation === this.trapNation && x === this.trapX && z === this.trapZ && valid === this.trapValid) return;
    this.trapType = type;
    this.trapNation = nation;
    this.trapX = x;
    this.trapZ = z;
    this.trapValid = valid;
    const model = this.trapModels.get(type, nation, false);
    this.trapBody.geometry = model.geometry;
    this.trapPre.geometry = model.geometry;
    const c = valid ? VALID : INVALID;
    this.ring.begin();
    this.ring.circle(x, z, getTrap(type)?.radius ?? 2, 0.22, c[0], c[1], c[2]);
    this.ring.end();
    this.refreshVisible();
  }

  get visible(): boolean {
    return this.group.visible;
  }

  private clearPieces(): void {
    for (const g of this.meshes.values()) {
      g.count = 0;
      this.commit(g);
    }
    this.instances = 0;
  }

  private push(geometry: THREE.BufferGeometry): void {
    let g = this.meshes.get(geometry);
    if (!g) {
      g = this.allocate(geometry, 8);
      this.meshes.set(geometry, g);
    }
    if (g.count >= g.body.instanceMatrix.count) {
      const old = g;
      g = this.allocate(geometry, old.body.instanceMatrix.count * 2);
      (g.body.instanceMatrix.array as Float32Array).set(old.body.instanceMatrix.array as Float32Array);
      g.count = old.count;
      for (const m of [old.body, old.pre]) {
        this.group.remove(m);
        m.dispose();
      }
      this.meshes.set(geometry, g);
    }
    (g.body.instanceMatrix.array as Float32Array).set(this.mat, g.count * 16);
    g.count++;
    this.instances++;
  }

  private commit(g: GhostMesh): void {
    for (const m of [g.body, g.pre]) {
      m.count = g.count;
      m.visible = g.count > 0;
      if (m !== g.body && g.count > 0) (m.instanceMatrix.array as Float32Array).set((g.body.instanceMatrix.array as Float32Array).subarray(0, g.count * 16));
      m.instanceMatrix.needsUpdate = true;
    }
  }

  private allocate(geometry: THREE.BufferGeometry, capacity: number): GhostMesh {
    const body = new THREE.InstancedMesh(geometry, this.material, capacity);
    const pre = new THREE.InstancedMesh(geometry, this.depthOnly, capacity);
    pre.renderOrder = 30;
    body.renderOrder = 31;
    for (const m of [body, pre]) {
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = false;
      m.count = 0;
      m.visible = false;
      this.group.add(m);
    }
    return { body, pre, count: 0 };
  }

  dispose(): void {
    for (const g of this.meshes.values()) {
      g.body.dispose();
      g.pre.dispose();
    }
    this.meshes.clear();
    this.group.removeFromParent();
    this.empty.dispose();
    this.material.dispose();
    this.depthOnly.dispose();
    this.ring.dispose();
  }
}
