// Bone piles (play-test round 11): what a body leaves once it has rotted away. A man leaves a skull,
// a spine with a few ribs, a pelvis and the long bones of his arms and legs; a horse the same, bigger,
// with a long skull. Low poly (rods with four sides), built with the building kit's Mesher, model
// space: lying on y = 0, the head toward +z.
//
// BonePiles draws every pile of one kind in one instanced draw. A pile fades in and out with an ordered
// dither (no sorting, no transparency), read per instance from an instanced attribute. Instances are
// rewritten each frame into buffers that grow on demand; a frame allocates nothing. Piles cast no
// shadow (they are flat and small).

import * as THREE from 'three';
import { patchFaceDepth } from '../faceDepth';
import { Mesher, type P3 } from '../buildings/kit/Mesher';
import { lin } from '../world/palette';

export type BoneKind = 'human' | 'horse';

const BONE = lin(0xd6ccb4);
const OLD_BONE = lin(0xb0a386);
const SOCKET = lin(0x3a3228);

/** Rod sides of the long bones (ribs have three): a man's pile is under 400 triangles. */
const SIDES = 4;

/** A bone of radius r from a to b, lying on the ground (its centre line r up), with knobbed ends. */
function bone(m: Mesher, a: P3, b: P3, r: number): void {
  m.rod([a[0], a[1] + r, a[2]], [b[0], b[1] + r, b[2]], r, SIDES, false);
  const k = r * 1.7;
  const turn = Math.atan2(b[0] - a[0], b[2] - a[2]);
  m.tbox(a[0], 0, a[2], k * 1.4, k * 1.2, k, turn);
  m.tbox(b[0], 0, b[2], k * 1.4, k * 1.2, k, turn);
}

/** A rib: an arch from the spine at (0, y, z) out to side `s` (+1 or -1), `w` wide and `h` high. */
function rib(m: Mesher, z: number, s: number, w: number, h: number, r: number): void {
  const a: P3 = [0, h * 0.5, z];
  const b: P3 = [s * w * 0.6, h, z - w * 0.12];
  const c: P3 = [s * w, r, z - w * 0.3];
  m.rod(a, b, r, 3, false);
  m.rod(b, c, r, 3, false);
}

/** A man's bones, about 1.7 m from skull to feet. */
function humanPile(m: Mesher): void {
  m.set(BONE);
  // Skull and jaw, turned a little, with dark sockets.
  m.dome(0.04, 0.74, 0, 0.12, 0.15, 6, 2);
  m.tbox(0.06, 0, 0.86, 0.12, 0.05, 0.08, 0.3, true);
  m.set(SOCKET);
  m.tbox(0.0, 0.1, 0.82, 0.035, 0.03, 0.03, 0.3);
  m.tbox(0.09, 0.1, 0.8, 0.035, 0.03, 0.03, 0.3);
  // Spine, ribs and pelvis.
  m.set(OLD_BONE);
  m.rod([0, 0.03, 0.6], [0, 0.03, -0.1], 0.025, SIDES, false);
  m.set(BONE);
  for (let j = 0; j < 4; j++) {
    const z = 0.48 - j * 0.09;
    rib(m, z, 1, 0.17 - j * 0.01, 0.12, 0.014);
    if (j !== 2) rib(m, z, -1, 0.17 - j * 0.01, 0.12, 0.014);
  }
  m.set(OLD_BONE);
  m.tbox(0, 0, -0.14, 0.27, 0.07, 0.13, 0.05, true);
  m.set(BONE);
  // Arms: one alongside, one flung out.
  bone(m, [0.24, 0, 0.5], [0.29, 0, 0.2], 0.022);
  bone(m, [0.3, 0, 0.17], [0.34, 0, -0.08], 0.018);
  bone(m, [-0.24, 0, 0.5], [-0.46, 0, 0.36], 0.022);
  bone(m, [-0.48, 0, 0.33], [-0.68, 0, 0.26], 0.018);
  // Legs: one straight, one apart.
  bone(m, [0.09, 0, -0.2], [0.13, 0, -0.62], 0.032);
  bone(m, [0.14, 0, -0.66], [0.17, 0, -1.0], 0.026);
  bone(m, [-0.09, 0, -0.2], [-0.2, 0, -0.6], 0.032);
  bone(m, [-0.27, 0, -0.58], [-0.42, 0, -0.9], 0.026);
}

/** A horse's bones, about 2.7 m from skull to tail, lying on its side. */
function horsePile(m: Mesher): void {
  m.set(BONE);
  // The long skull: a tapering block with a jaw, sockets near the back.
  m.frustum(0.1, 1.35, 0, 0.2, 0.24, 0.62, 0.16, 0.5);
  m.tbox(0.16, 0, 1.4, 0.07, 0.07, 0.5, 0.05, true);
  m.set(SOCKET);
  m.tbox(0.0, 0.17, 1.2, 0.06, 0.04, 0.06, 0);
  m.tbox(0.19, 0.17, 1.2, 0.06, 0.04, 0.06, 0);
  // Neck and spine, a ribcage on its side and the pelvis.
  m.set(OLD_BONE);
  m.rod([0.05, 0.06, 1.05], [0, 0.06, 0.6], 0.05, SIDES, false);
  m.rod([0, 0.06, 0.6], [0, 0.06, -1.0], 0.045, SIDES, false);
  m.set(BONE);
  for (let j = 0; j < 7; j++) {
    const z = 0.5 - j * 0.13;
    const w = 0.42 - Math.abs(j - 2.5) * 0.04;
    rib(m, z, 1, w, 0.3, 0.025);
    if (j % 3 !== 1) rib(m, z, -1, w * 0.8, 0.22, 0.025);
  }
  m.set(OLD_BONE);
  m.tbox(0, 0, -1.0, 0.5, 0.14, 0.32, 0.1, true);
  m.set(BONE);
  // Legs: four long bones each, splayed as it lay.
  bone(m, [0.35, 0, 0.4], [0.75, 0, 0.25], 0.05);
  bone(m, [0.78, 0, 0.22], [1.15, 0, 0.3], 0.04);
  bone(m, [0.3, 0, 0.1], [0.62, 0, -0.2], 0.05);
  bone(m, [0.65, 0, -0.24], [0.95, 0, -0.2], 0.04);
  bone(m, [0.32, 0, -0.95], [0.75, 0, -1.1], 0.06);
  bone(m, [0.78, 0, -1.12], [1.2, 0, -1.0], 0.045);
  bone(m, [-0.25, 0, -1.05], [-0.5, 0, -1.4], 0.06);
  bone(m, [-0.52, 0, -1.44], [-0.62, 0, -1.8], 0.045);
}

/** Geometry of a bone pile: position, normal and colour. */
export function buildBonePile(kind: BoneKind): { geometry: THREE.BufferGeometry; triangles: number; radius: number } {
  const m = new Mesher(kind === 'horse' ? 811 : 523);
  m.jitter = 0.08;
  if (kind === 'horse') horsePile(m);
  else humanPile(m);
  const out = m.build();
  out.geometry.deleteAttribute('bInfo');
  out.geometry.name = `bones:${kind}`;
  const ex = Math.max(-out.min.x, out.max.x);
  const ez = Math.max(-out.min.z, out.max.z);
  return { geometry: out.geometry, triangles: out.triangles, radius: Math.hypot(ex, ez) };
}

const FADE_PARS = /* glsl */ `
attribute float bFade;
varying float vBoneFade;
`;

/** Ordered fade: interleaved gradient noise against the instance's fade. */
const FADE_TEST = /* glsl */ `
#include <clipping_planes_fragment>
if ( vBoneFade < 0.999 && vBoneFade <= fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) ) discard;
`;

function replaceOnce(src: string, find: string, repl: string): string {
  if (!src.includes(find)) throw new Error(`bones shader patch: '${find}' not found`);
  return src.replace(find, repl);
}

/** Patch a Lambert shader for the per-instance dither fade. Exported for tests. */
export function patchBonesShader(shader: { vertexShader: string; fragmentShader: string }): void {
  let v = shader.vertexShader;
  v = replaceOnce(v, '#include <common>', `#include <common>\n${FADE_PARS}`);
  v = replaceOnce(v, '#include <begin_vertex>', '#include <begin_vertex>\nvBoneFade = bFade;');
  shader.vertexShader = v;
  patchFaceDepth(shader);
  let f = shader.fragmentShader;
  f = replaceOnce(f, '#include <common>', '#include <common>\nvarying float vBoneFade;');
  f = replaceOnce(f, '#include <clipping_planes_fragment>', FADE_TEST);
  shader.fragmentShader = f;
}

export class BonePiles {
  readonly kind: BoneKind;
  readonly triangles: number;
  /** Culling radius of a pile at scale 1 (m). */
  readonly radius: number;
  mesh: THREE.InstancedMesh;
  count = 0;
  capacity = 0;

  private readonly parent: THREE.Object3D;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshLambertMaterial;
  private matrices!: Float32Array;
  private fade!: THREE.InstancedBufferAttribute;
  private fades!: Float32Array;
  /** Reused upload ranges (no per-frame allocations). */
  private readonly matrixRange = { start: 0, count: 0 };
  private readonly fadeRange = { start: 0, count: 0 };

  constructor(parent: THREE.Object3D, kind: BoneKind, capacity = 32) {
    this.parent = parent;
    this.kind = kind;
    const built = buildBonePile(kind);
    this.geometry = built.geometry;
    this.triangles = built.triangles;
    this.radius = built.radius;
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.material.onBeforeCompile = (shader) => patchBonesShader(shader);
    this.material.customProgramCacheKey = () => 'rw-bones-1';
    this.mesh = this.allocate(capacity);
  }

  begin(): void {
    this.count = 0;
  }

  /** Add a pile at ground point (x, y, z), its head toward (sin, cos) on the ground, scale k, shown `fade` (0 to 1). */
  add(x: number, y: number, z: number, cos: number, sin: number, k: number, fade: number): void {
    if (fade <= 0.001) return;
    if (this.count >= this.capacity) this.grow();
    const i = this.count++;
    const m = this.matrices;
    const o = i * 16;
    m[o] = cos * k;
    m[o + 1] = 0;
    m[o + 2] = -sin * k;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = k;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = sin * k;
    m[o + 9] = 0;
    m[o + 10] = cos * k;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    this.fades[i] = fade;
  }

  /** Upload this frame's piles and show or hide the mesh. */
  commit(): void {
    const mesh = this.mesh;
    mesh.count = this.count;
    mesh.visible = this.count > 0;
    if (this.count === 0) return;
    const im = mesh.instanceMatrix;
    im.updateRanges.length = 0;
    this.matrixRange.count = this.count * 16;
    im.updateRanges.push(this.matrixRange);
    im.needsUpdate = true;
    const f = this.fade;
    f.updateRanges.length = 0;
    this.fadeRange.count = this.count;
    f.updateRanges.push(this.fadeRange);
    f.needsUpdate = true;
  }

  hide(): void {
    this.count = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.parent.remove(this.mesh);
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }

  private grow(): void {
    const old = this.mesh;
    const keepM = this.matrices;
    const keepF = this.fades;
    this.geometry.dispose();
    this.mesh = this.allocate(this.capacity * 2);
    this.matrices.set(keepM.subarray(0, this.count * 16));
    this.fades.set(keepF.subarray(0, this.count));
    this.mesh.visible = old.visible;
    this.parent.remove(old);
    old.dispose();
  }

  private allocate(capacity: number): THREE.InstancedMesh {
    const fades = new Float32Array(capacity);
    const attr = new THREE.InstancedBufferAttribute(fades, 1);
    attr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('bFade', attr);
    this.fade = attr;
    this.fades = fades;
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.matrices = mesh.instanceMatrix.array as Float32Array;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    // Culled per pile on the CPU.
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    mesh.visible = false;
    mesh.name = `bones:${this.kind}`;
    this.parent.add(mesh);
    this.capacity = capacity;
    return mesh;
  }
}
