// Merge a visual's parts into one flat-shaded geometry. Each vertex carries its bone index, paint
// mode and shine, so one instanced draw renders every part of every soldier of that visual.

import * as THREE from 'three';
import { faceDepth } from '../faceDepth';
import { carryFor } from './anim/carry';
import { Bone, BONE_COUNT, BONE_REST, bonePoint, BONES_SIZE, GRIP, MAT_SIZE, solvePose } from './rig';
import { Parts, type Slot, type VisualDef } from './visuals/types';

/** Paint modes read by the unit shader: fixed colour, player colour, skin tone. */
export const Paint = { Fixed: 0, Player: 1, Skin: 2 } as const;

/**
 * A vertex's bone index and item group share one attribute: bone + GROUP_STRIDE x group (see
 * material.ts). The instance picks the group it shows through its paint texel (encodeTone).
 */
export const GROUP_STRIDE = 16;

/** The paint texel's last value: skin tone (0 to 1) and the item group the instance shows. */
export const encodeTone = (tone: number, group: number): number => tone + 2 * group;

/** A held item measured in its forearm's bone space (rest oriented, origin at the elbow). */
export interface HeldItem {
  /** Farthest point of the item from the fist (its tip). */
  tip: readonly [number, number, number];
  /** Unit direction from the fist (GRIP) to the tip. */
  axis: readonly [number, number, number];
  /** Fist to tip distance (m). */
  reach: number;
}

export interface BuiltVisual {
  geometry: THREE.BufferGeometry;
  /** Culling sphere in model space: centre (0, centerY, 0), radius in meters (animation margin included). */
  centerY: number;
  radius: number;
  triangles: number;
  /** Index ranges for complete parts, from the main silhouette down to fine ornament. */
  detail: { indices: Uint16Array | Uint32Array; far: number; mid: number };
  /** Items always held in the right and left hands (authored in the carry pose), or null. */
  heldR: HeldItem | null;
  heldL: HeldItem | null;
}

/** Room for limbs and held items to swing outside the authored pose. */
const CULL_MARGIN = 0.35;

const paintOf = (slot: Slot): number => (slot === 'player' ? Paint.Player : slot === 'skin' ? Paint.Skin : Paint.Fixed);

/** Model space to bone space matrices, for the rest pose and for a carry pose. */
function boneInverses(bones: Float32Array | null): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = [];
  for (let b = 0; b < BONE_COUNT; b++) {
    const m = new THREE.Matrix4();
    if (!bones) {
      const r = BONE_REST[b]!;
      m.makeTranslation(-r[0], -r[1], -r[2]);
    } else {
      const o = b * MAT_SIZE;
      m.set(
        bones[o]!, bones[o + 1]!, bones[o + 2]!, bones[o + 3]!,
        bones[o + 4]!, bones[o + 5]!, bones[o + 6]!, bones[o + 7]!,
        bones[o + 8]!, bones[o + 9]!, bones[o + 10]!, bones[o + 11]!,
        0, 0, 0, 1,
      ).invert();
    }
    out.push(m);
  }
  return out;
}

export function buildVisual(def: VisualDef): BuiltVisual {
  const carry = carryFor(def.weapon, def.shield);
  const carryBones = new Float32Array(BONES_SIZE);
  solvePose(carry.base, carryBones);
  const gl = { x: 0, y: 0, z: 0 };
  const gr = { x: 0, y: 0, z: 0 };
  bonePoint(carryBones, Bone.ForearmL, GRIP, gl);
  bonePoint(carryBones, Bone.ForearmR, GRIP, gr);
  const parts = new Parts([gl.x, gl.y, gl.z], [gr.x, gr.y, gr.z]);
  def.build(parts);

  const restInv = boneInverses(null);
  const carryInv = boneInverses(carryBones);

  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const rw: number[] = [];
  const core: number[] = [];
  const trim: number[] = [];
  const fine: number[] = [];
  const spans: { first: number; end: number; dst: number[] }[] = [];
  const color = new THREE.Color();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  let minY = Infinity;
  let maxY = -Infinity;
  let maxR2 = 0;
  // Farthest held vertex from each fist, in forearm bone space.
  const far = [
    { d2: 0, x: 0, y: 0, z: 0 },
    { d2: 0, x: 0, y: 0, z: 0 },
  ];

  const push = (v: THREE.Vector3, n: THREE.Vector3, bone: number, paint: number, shine: number): void => {
    pos.push(v.x, v.y, v.z);
    nor.push(n.x, n.y, n.z);
    col.push(color.r, color.g, color.b);
    rw.push(bone, paint, shine);
  };

  for (const part of parts.list) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const toBone = (part.carry ? carryInv : restInv)[part.bone]!;
    const hex = part.slot === 'player' ? (part.color ?? 0xffffff) : (part.color ?? def.palette[part.slot]);
    color.setHex(hex);
    const paint = paintOf(part.slot);
    const shine = part.shine ?? (part.slot === 'metal' ? 0.85 : 0);
    const id = part.bone + GROUP_STRIDE * (part.group ?? 0);

    const first = pos.length / 3;
    let area = 0;
    for (let i = 0; i + 2 < p.count; i += 3) {
      a.fromBufferAttribute(p, i);
      b.fromBufferAttribute(p, i + 1);
      c.fromBufferAttribute(p, i + 2);
      for (const v of [a, b, c]) {
        minY = Math.min(minY, v.y);
        maxY = Math.max(maxY, v.y);
        maxR2 = Math.max(maxR2, v.x * v.x + v.z * v.z);
      }
      a.applyMatrix4(toBone);
      b.applyMatrix4(toBone);
      c.applyMatrix4(toBone);
      // Swappable items (a citizen's tools) are not always in hand: they do not count as held.
      const hand = part.carry && !part.group ? (part.bone === Bone.ForearmR ? 0 : part.bone === Bone.ForearmL ? 1 : -1) : -1;
      if (hand >= 0) {
        const f = far[hand]!;
        for (const v of [a, b, c]) {
          const dx = v.x - GRIP[0];
          const dy = v.y - GRIP[1];
          const dz = v.z - GRIP[2];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > f.d2) {
            f.d2 = d2;
            f.x = v.x;
            f.y = v.y;
            f.z = v.z;
          }
        }
      }
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      const n = ab.cross(ac);
      const len = n.length();
      if (len < 1e-10) continue; // degenerate (cone tips)
      area += len * 0.5;
      n.multiplyScalar(1 / len);
      push(a, n, id, paint, shine);
      push(b, n, id, paint, shine);
      push(c, n, id, paint, shine);
      if (part.double) {
        n.negate();
        push(a, n, id, paint, shine);
        push(c, n, id, paint, shine);
        push(b, n, id, paint, shine);
      }
    }
    // Cull complete pieces, never arbitrary faces. Preserve hands, faces, long
    // implements, swappable tools and the team colours even in an overhead view.
    if (!g.boundingBox) g.computeBoundingBox();
    const span = g.boundingBox!.getSize(a);
    const length = Math.max(span.x, span.y, span.z);
    const essential = part.group || part.slot === 'skin' || (part.slot === 'player' && length > 0.14);
    const dst = essential || length >= 0.39 || area >= 0.073 ? core :
      length >= 0.2 || area >= 0.018 ? trim : fine;
    spans.push({first, end: pos.length/3, dst});
    if (g !== part.geo) g.dispose();
    part.geo.dispose();
  }

  const depth = faceDepth(pos, rw);
  for (const {first,end,dst} of spans) {
    // Flat quads share a diagonal. Reuse a vertex only within the same part
    // and face plane so a crease, tint or bone assignment is never lost.
    for (let i = first; i < end; i += 3) {
      const v = i * 3;
      const share = i > first && depth[i] === depth[i-3] && nor[v] === nor[v - 9] && nor[v + 1] === nor[v - 8] && nor[v + 2] === nor[v - 7];
      for (let j = i; j < i + 3; j++) {
        let index = j;
        if (share) {
          for (let prev = i - 3; prev < i; prev++) {
            if (pos[3 * j] === pos[3 * prev] && pos[3 * j + 1] === pos[3 * prev + 1] && pos[3 * j + 2] === pos[3 * prev + 2]) {
              index = prev;
              break;
            }
          }
        }
        dst.push(index);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geometry.setAttribute('rwPart', new THREE.Float32BufferAttribute(rw, 3));
  geometry.setAttribute('bDepth', new THREE.BufferAttribute(depth, 1));

  const Index = pos.length / 3 < 65535 ? Uint16Array : Uint32Array;
  const indices = new Index(pos.length / 3);
  indices.set(core);
  indices.set(trim, core.length);
  indices.set(fine, core.length + trim.length);
  const centerY = (minY + maxY) / 2;
  const half = (maxY - minY) / 2;
  const held = (i: number): HeldItem | null => {
    const f = far[i]!;
    if (f.d2 < 0.01) return null;
    const reach = Math.sqrt(f.d2);
    return {
      tip: [f.x, f.y, f.z],
      axis: [(f.x - GRIP[0]) / reach, (f.y - GRIP[1]) / reach, (f.z - GRIP[2]) / reach],
      reach,
    };
  };
  return {
    geometry,
    centerY,
    radius: Math.sqrt(maxR2 + half * half) + CULL_MARGIN,
    triangles: pos.length / 9,
    detail: { indices, far: core.length, mid: core.length + trim.length },
    heldR: held(0),
    heldL: held(1),
  };
}
