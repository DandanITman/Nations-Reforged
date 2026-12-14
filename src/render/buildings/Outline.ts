// Footprint outlines draped on the ground: selected buildings (owner's colour) and the placement ghost
// (green or red). Each edge is cut into short strips that follow the terrain. One instanced draw.

import * as THREE from 'three';
import { surfaceAt } from '../../sim/map/heightfield';
import type { MapData } from '../../sim/map/types';

/** Strip length along an edge (m). */
const SEG = 1.4;
const LIFT = 0.14;

export class FootprintOutline {
  mesh: THREE.InstancedMesh;
  readonly material: THREE.MeshBasicMaterial;
  private readonly map: MapData;
  private readonly parent: THREE.Object3D;
  private count = 0;
  private readonly color = new THREE.Color();
  private readonly name: string;

  constructor(parent: THREE.Object3D, map: MapData, opacity: number, renderOrder: number, name: string, capacity = 128) {
    this.parent = parent;
    this.name = name;
    this.map = map;
    this.material = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
      side: THREE.DoubleSide,
      toneMapped: false,
      fog: false,
    });
    this.mesh = this.allocate(capacity, renderOrder);
  }

  begin(): void {
    this.count = 0;
  }

  /**
   * Outline a w by d footprint at (x, z) facing `rot`, `margin` outside it, strips `width` wide,
   * in linear colour (r, g, b).
   */
  rect(x: number, z: number, rot: number, w: number, d: number, margin: number, width: number, r: number, g: number, b: number): void {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const hw = w / 2 + margin;
    const hd = d / 2 + margin;
    const ext = width / 2;
    // Corners in local (x, z): front-left, front-right, back-right, back-left.
    this.edge(x, z, c, s, -hw - ext, hd, hw + ext, hd, width, r, g, b);
    this.edge(x, z, c, s, hw + ext, -hd, -hw - ext, -hd, width, r, g, b);
    this.edge(x, z, c, s, hw, hd, hw, -hd, width, r, g, b);
    this.edge(x, z, c, s, -hw, -hd, -hw, hd, width, r, g, b);
  }

  /** A ring of radius `radius` around (x, z), strips `width` wide, in linear colour (trap ghosts). */
  circle(x: number, z: number, radius: number, width: number, r: number, g: number, b: number): void {
    const n = Math.max(12, Math.ceil((Math.PI * 2 * radius) / SEG));
    let px = x;
    let pz = z + radius;
    let py = surfaceAt(this.map, px, pz) + LIFT;
    for (let i = 1; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const qx = x + Math.sin(a) * radius;
      const qz = z + Math.cos(a) * radius;
      const qy = surfaceAt(this.map, qx, qz) + LIFT;
      const dx = qx - px;
      const dz = qz - pz;
      const l = Math.hypot(dx, dz) || 1;
      this.strip(px, py, pz, qx, qy, qz, (-dz / l) * width, (dx / l) * width, r, g, b);
      px = qx;
      py = qy;
      pz = qz;
    }
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }

  private edge(x: number, z: number, c: number, s: number, ax: number, az: number, bx: number, bz: number, width: number, r: number, g: number, b: number): void {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len / SEG));
    // World direction of the edge and its side vector.
    const dxl = (bx - ax) / len;
    const dzl = (bz - az) / len;
    const dx = dxl * c + dzl * s;
    const dz = -dxl * s + dzl * c;
    const sx = -dz;
    const sz = dx;
    let px = x + ax * c + az * s;
    let pz = z - ax * s + az * c;
    let py = surfaceAt(this.map, px, pz) + LIFT;
    const step = len / n;
    for (let i = 0; i < n; i++) {
      const qx = px + dx * step;
      const qz = pz + dz * step;
      const qy = surfaceAt(this.map, qx, qz) + LIFT;
      this.strip(px, py, pz, qx, qy, qz, sx * width, sz * width, r, g, b);
      px = qx;
      py = qy;
      pz = qz;
    }
  }

  private strip(ax: number, ay: number, az: number, bx: number, by: number, bz: number, sx: number, sz: number, r: number, g: number, b: number): void {
    if (this.count >= capacityOf(this.mesh)) this.grow();
    const i = this.count++;
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const o = i * 16;
    // Unit strip: x in [-0.5, 0.5] across, z in [0, 1] along.
    m[o] = sx;
    m[o + 1] = 0;
    m[o + 2] = sz;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = 1;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = bx - ax;
    m[o + 9] = by - ay;
    m[o + 10] = bz - az;
    m[o + 11] = 0;
    m[o + 12] = ax;
    m[o + 13] = ay;
    m[o + 14] = az;
    m[o + 15] = 1;
    this.mesh.setColorAt(i, this.color.setRGB(r, g, b));
  }

  private grow(): void {
    const old = this.mesh;
    const cap = capacityOf(old) * 2;
    const next = this.allocate(cap, old.renderOrder);
    (next.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
    if (old.instanceColor && next.instanceColor) (next.instanceColor.array as Float32Array).set(old.instanceColor.array as Float32Array);
    this.parent.remove(old);
    old.geometry.dispose();
    old.dispose();
    this.mesh = next;
  }

  private allocate(capacity: number, renderOrder: number): THREE.InstancedMesh {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
    const mesh = new THREE.InstancedMesh(geo, this.material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, this.color.setRGB(1, 1, 1));
    mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    mesh.visible = false;
    mesh.renderOrder = renderOrder;
    mesh.name = this.name;
    this.parent.add(mesh);
    return mesh;
  }

  dispose(): void {
    this.parent.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.material.dispose();
  }
}

const capacityOf = (m: THREE.InstancedMesh): number => m.instanceMatrix.count;
