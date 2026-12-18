// Merge the parts of a rigid model (horse, gun) into one flat-shaded geometry. Parts are authored in
// model space in the rest pose; each vertex is stored relative to its bone's rest joint, with its
// bone index, paint mode and shine, so one instanced draw renders every part of every copy.

import * as THREE from 'three';
import { faceDepth } from '../../faceDepth';
import type { V3 } from '../visuals/shapes';
import { RigidPaint } from './rigidMaterial';

export interface RigidPartOptions {
  /** 0 matte to 1 polished. */
  shine?: number;
  /** Also emit back faces (open sheets such as cloths and flags). */
  double?: boolean;
}

export interface RigidPart {
  bone: number;
  paint: RigidPaint;
  /** sRGB hex. For player, coat and points paint it is a shade multiplier (white = pure). */
  color: number;
  shine: number;
  double: boolean;
  geo: THREE.BufferGeometry;
}

/** Collects parts while a rigid model is authored. */
export class RigidParts {
  readonly list: RigidPart[] = [];

  add(bone: number, paint: RigidPaint, color: number, geo: THREE.BufferGeometry | THREE.BufferGeometry[], opts: RigidPartOptions = {}): void {
    const geos = Array.isArray(geo) ? geo : [geo];
    for (const g of geos) this.list.push({ bone, paint, color, shine: opts.shine ?? 0, double: opts.double ?? false, geo: g });
  }

  /** Fixed colour part. */
  fixed(bone: number, color: number, geo: THREE.BufferGeometry | THREE.BufferGeometry[], opts?: RigidPartOptions): void {
    this.add(bone, RigidPaint.Fixed, color, geo, opts);
  }
}

export interface BuiltRigid {
  geometry: THREE.BufferGeometry;
  triangles: number;
  /** Model-space bounds of the rest pose. */
  min: V3;
  max: V3;
}

/** Merge `parts` into one geometry. `joints` holds each bone's rest joint (model space). */
export function buildRigid(parts: readonly RigidPart[], joints: readonly V3[]): BuiltRigid {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const rw: number[] = [];
  const color = new THREE.Color();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];

  const push = (v: THREE.Vector3, n: THREE.Vector3, j: V3, bone: number, paint: number, shine: number): void => {
    pos.push(v.x - j[0], v.y - j[1], v.z - j[2]);
    nor.push(n.x, n.y, n.z);
    col.push(color.r, color.g, color.b);
    rw.push(bone, paint, shine);
  };

  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const j = joints[part.bone];
    if (!j) throw new Error(`rigid part: no joint for bone ${part.bone}`);
    color.setHex(part.color);
    for (let i = 0; i + 2 < p.count; i += 3) {
      a.fromBufferAttribute(p, i);
      b.fromBufferAttribute(p, i + 1);
      c.fromBufferAttribute(p, i + 2);
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      const n = ab.cross(ac);
      const len = n.length();
      if (len < 1e-10) continue; // degenerate (cone tips, closed rings)
      n.multiplyScalar(1 / len);
      for (const v of [a, b, c]) {
        if (v.x < min[0]!) min[0] = v.x;
        if (v.y < min[1]!) min[1] = v.y;
        if (v.z < min[2]!) min[2] = v.z;
        if (v.x > max[0]!) max[0] = v.x;
        if (v.y > max[1]!) max[1] = v.y;
        if (v.z > max[2]!) max[2] = v.z;
      }
      push(a, n, j, part.bone, part.paint, part.shine);
      push(b, n, j, part.bone, part.paint, part.shine);
      push(c, n, j, part.bone, part.paint, part.shine);
      if (part.double) {
        n.negate();
        push(a, n, j, part.bone, part.paint, part.shine);
        push(c, n, j, part.bone, part.paint, part.shine);
        push(b, n, j, part.bone, part.paint, part.shine);
      }
    }
    if (g !== part.geo) g.dispose();
    part.geo.dispose();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geometry.setAttribute('rwPart', new THREE.Float32BufferAttribute(rw, 3));
  geometry.setAttribute('bDepth', new THREE.BufferAttribute(faceDepth(pos, rw), 1));
  return {
    geometry,
    triangles: pos.length / 9,
    min: [min[0]!, min[1]!, min[2]!],
    max: [max[0]!, max[1]!, max[2]!],
  };
}
