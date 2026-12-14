// Age-up wave (GDD 4, docs/TECH.md 22.4): a ring of light sweeps out from the capital at about 60 m/s.
// The ring is draped on the terrain (a glowing band with a soft curtain above it) and fades at the end.
// Buildings swap to the new era's model as the ring passes them (BuildingRenderer).

import * as THREE from 'three';
import { surfaceAt } from '../../sim/map/heightfield';
import type { MapData } from '../../sim/map/types';

export const WAVE_SPEED = 60;
/** Samples around the ring. */
const SEGS = 192;
/** Band widths behind and ahead of the crest, curtain height (m). */
const TRAIL = 9;
const LEAD = 2;
const CURTAIN = 7;
const LIFT = 0.45;
const FADE_IN = 0.25;
const COLOR = [1.0, 0.82, 0.48] as const;

export interface Wave {
  owner: number;
  x: number;
  z: number;
  /** Current radius and the radius where it ends. */
  r: number;
  maxR: number;
  age: number;
  active: boolean;
}

class WaveMesh {
  readonly mesh: THREE.Mesh;
  readonly pos: Float32Array;
  readonly wave: Wave = { owner: -1, x: 0, z: 0, r: 0, maxR: 0, age: 0, active: false };

  constructor(parent: THREE.Object3D, material: THREE.Material) {
    // Per sample: trail edge, crest, lead edge, curtain top.
    this.pos = new Float32Array(SEGS * 4 * 3);
    const col = new Float32Array(SEGS * 4 * 4);
    for (let i = 0; i < SEGS; i++) {
      const o = i * 16;
      const alphas = [0, 1, 0, 0];
      for (let k = 0; k < 4; k++) {
        col[o + k * 4] = COLOR[0];
        col[o + k * 4 + 1] = COLOR[1];
        col[o + k * 4 + 2] = COLOR[2];
        col[o + k * 4 + 3] = alphas[k]!;
      }
    }
    const idx: number[] = [];
    for (let i = 0; i < SEGS; i++) {
      const a = i * 4;
      const b = ((i + 1) % SEGS) * 4;
      // Trail band, lead band, curtain.
      idx.push(a, b, b + 1, a, b + 1, a + 1);
      idx.push(a + 1, b + 1, b + 2, a + 1, b + 2, a + 2);
      idx.push(a + 1, b + 1, b + 3, a + 1, b + 3, a + 3);
    }
    const g = new THREE.BufferGeometry();
    const pa = new THREE.BufferAttribute(this.pos, 3);
    pa.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', pa);
    g.setAttribute('color', new THREE.BufferAttribute(col, 4));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 20;
    this.mesh.name = 'age-wave';
    parent.add(this.mesh);
  }
}

export class AgeWaves {
  private readonly map: MapData;
  private readonly pool: WaveMesh[] = [];
  private readonly parent: THREE.Object3D;
  private readonly material: THREE.MeshBasicMaterial;

  constructor(parent: THREE.Object3D, map: MapData) {
    this.parent = parent;
    this.map = map;
    this.material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      fog: false,
    });
  }

  /** Start a wave of `owner` from (x, z) that ends at `maxR`. */
  start(owner: number, x: number, z: number, maxR: number): Wave {
    let wm = this.pool.find((p) => !p.wave.active);
    if (!wm) {
      wm = new WaveMesh(this.parent, this.material);
      this.pool.push(wm);
    }
    const w = wm.wave;
    w.owner = owner;
    w.x = x;
    w.z = z;
    w.r = 0;
    w.maxR = maxR;
    w.age = 0;
    w.active = true;
    wm.mesh.visible = true;
    return w;
  }

  /** The newest active wave of an owner, or null. */
  of(owner: number): Wave | null {
    let best: Wave | null = null;
    for (let i = 0; i < this.pool.length; i++) {
      const w = this.pool[i]!.wave;
      if (w.active && w.owner === owner && (best === null || w.age < best.age)) best = w;
    }
    return best;
  }

  /** Grow every running ring; a ring ends once its trail has passed `maxR`. */
  update(dt: number): void {
    for (let p = 0; p < this.pool.length; p++) {
      const wm = this.pool[p]!;
      const w = wm.wave;
      if (!w.active) continue;
      w.age += dt;
      w.r += WAVE_SPEED * dt;
      if (w.r > w.maxR + TRAIL) {
        w.active = false;
        wm.mesh.visible = false;
        continue;
      }
      this.drape(wm);
      const fadeOut = 1 - Math.max(0, (w.r - w.maxR * 0.75) / (w.maxR * 0.25 + TRAIL));
      const fadeIn = Math.min(1, w.age / FADE_IN);
      // One shared material: the brightest wave sets it (waves rarely overlap).
      this.material.opacity = Math.max(0, Math.min(1, fadeIn * fadeOut));
    }
  }

  /** Any wave running. */
  get running(): boolean {
    for (let p = 0; p < this.pool.length; p++) if (this.pool[p]!.wave.active) return true;
    return false;
  }

  private drape(wm: WaveMesh): void {
    const w = wm.wave;
    const map = this.map;
    const pos = wm.pos;
    const rt = Math.max(0, w.r - TRAIL);
    const rl = w.r + LEAD;
    for (let i = 0; i < SEGS; i++) {
      const a = (i / SEGS) * Math.PI * 2;
      const sx = Math.sin(a);
      const cz = Math.cos(a);
      const o = i * 12;
      const tx = w.x + sx * rt;
      const tz = w.z + cz * rt;
      const cx = w.x + sx * w.r;
      const czz = w.z + cz * w.r;
      const lx = w.x + sx * rl;
      const lz = w.z + cz * rl;
      const cy = surfaceAt(map, cx, czz) + LIFT;
      pos[o] = tx;
      pos[o + 1] = surfaceAt(map, tx, tz) + LIFT;
      pos[o + 2] = tz;
      pos[o + 3] = cx;
      pos[o + 4] = cy;
      pos[o + 5] = czz;
      pos[o + 6] = lx;
      pos[o + 7] = surfaceAt(map, lx, lz) + LIFT;
      pos[o + 8] = lz;
      pos[o + 9] = cx;
      pos[o + 10] = cy + CURTAIN;
      pos[o + 11] = czz;
    }
    const attr = wm.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  dispose(): void {
    for (const wm of this.pool) {
      wm.mesh.removeFromParent();
      wm.mesh.geometry.dispose();
    }
    this.pool.length = 0;
    this.material.dispose();
  }
}
