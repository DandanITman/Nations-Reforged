// Damage to the shell belongs to the visible building, not the effects pool.
// Looking away and back must not restart a fall or restore a missing roof.
import * as THREE from 'three';
import { clamp, smoothstep } from '../../core/math';
import { sampleRoof } from '../effects/fireSurface';
import { idHash } from '../effects/math';
import { ModelBatch } from './Batch';
import { Mesher } from './kit/Mesher';
import { PAD_Y } from './kit/parts';
import type { BuildingMaterials } from './material';
import type { BuildingModel } from './models';

/** One entry per burning house, allocated only once it catches. */
export class FireFrame {
  loss = 0;
  cut = 0;
  private height = 0;
  readonly fellAt = new Float64Array(6).fill(Infinity);

  /** A fresh torch on a damaged house cannot topple every post at once.
   * Only repairs raise the shell again. Use sim time so pausing freezes a fall. */
  update(id: number, height: number, damage: number, burning: boolean, now: number): void {
    if (!burning) damage = Math.min(damage, this.loss);
    if (this.loss === damage && this.height === height) return;
    this.height = height;
    this.loss = damage;
    this.cut = this.loss <= 0.19 ? 0 : height + 1 - (height + 0.65) * smoothstep(0.19, 1, this.loss);
    let next = now;
    for (let i = 0; i < this.fellAt.length; i++) {
      const threshold = 0.19 + ((i * 5 + id) % 6 + idHash(id, i)) * 0.126;
      if (this.loss < threshold) this.fellAt[i] = Infinity;
      else if (this.fellAt[i] === Infinity) {
        this.fellAt[i] = next;
        next += 0.48;
      }
    }
  }
}

interface Placement {
  id: number;
  x: number;
  y: number;
  z: number;
  kx: number;
  kz: number;
  gx: number;
  gz: number;
  cos: number;
  sin: number;
  model: BuildingModel;
}

/** One instanced draw for every exposed post and rafter in view. */
export class Timbers {
  readonly batch: ModelBatch;
  private readonly matrix = new THREE.Matrix4();
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly turn = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();

  constructor(parent: THREE.Group, materials: BuildingMaterials) {
    const m = new Mesher();
    m.set([0.065, 0.029, 0.018]).block(0, 0, 0, 1, 1, 1, true);
    // Split, still-hot grain on opposite edges of the blackened timber.
    m.set([0.36, 0.085, 0.012]).block(0.33, 0.11, 0, 0.09, 0.53, 1.03);
    m.block(0, 0.55, -0.25, 1.03, 0.39, 0.08);
    this.batch = new ModelBatch(parent, m.build().geometry, materials.main, materials.depth, 'fire-timbers', 64);
  }

  draw(s: Placement, state: FireFrame, now: number, fire: number): void {
    const frame = sampleRoof(s.model).frame;
    const width = s.model.type === 'farm' ? 0.135 : clamp(0.045 * Math.min(s.model.w, s.model.d), 0.13, 0.23);
    const foot = PAD_Y + width * 0.46;
    for (let i = 0; i < frame.length; i++) {
      const r = frame[i]!;
      const x = r.x * s.kx, z = r.z * s.kz;
      const dx = (r.x - r.ridgeX) * s.kx, dz = (r.z - r.ridgeZ) * s.kz;
      const length = r.eave - foot;
      const t = now - state.fellAt[i]!;
      // Hinge about the foot, accelerating outwards, then bounce once on impact.
      const f = clamp(t / Math.sqrt(length / 4.2), 0, 1.24);
      const angle = Math.PI / 2 * (f <= 1 ? f * f : 1 - 0.07 * Math.sin((f - 1) * Math.PI / 0.24));
      const a = Math.atan2(dx, dz) + (idHash(s.id, 31 + i) - 0.5) * 0.7;
      const reach = Math.sin(angle) * length;
      this.from.set(x, foot, z);
      this.to.set(x + reach * Math.sin(a), foot + Math.cos(angle) * length, z + reach * Math.cos(a));
      this.beam(s, width, fire);
      // The unsupported rafter falls inward. Keep its length as it flattens.
      const span = Math.hypot(dx, dz);
      const rise = r.ridgeY - r.eave;
      const drop = Math.max(0, t - 0.1);
      const y = Math.max(foot, r.eave - 4.9 * drop * drop);
      const peak = Math.max(foot, r.ridgeY - 4.9 * drop * drop);
      const k = Math.sqrt(span * span + rise * rise - (peak - y) ** 2) / span;
      this.from.set(x, y, z);
      this.to.set(x - k * dx, peak, z - k * dz);
      this.beam(s, width * 0.85, fire);
    }
  }

  private beam(s: Placement, width: number, fire: number): void {
    this.from.y += this.from.x * s.gx + this.from.z * s.gz;
    this.to.y += this.to.x * s.gx + this.to.z * s.gz;
    const v = this.axis.subVectors(this.to, this.from);
    this.scale.set(width, v.length(), width);
    v.set(v.x * s.cos + v.z * s.sin, v.y, v.z * s.cos - v.x * s.sin);
    this.turn.setFromUnitVectors(this.up, v.normalize());
    const p = this.from;
    p.set(s.x + p.x * s.cos + p.z * s.sin, s.y + p.y, s.z + p.z * s.cos - p.x * s.sin);
    this.matrix.compose(p, this.turn, this.scale);
    this.batch.addMatrix(this.matrix.elements, 1, 1, 1, 1, fire);
  }
}
