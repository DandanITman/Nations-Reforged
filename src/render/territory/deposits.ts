// Resource deposits on the map (docs/TECH.md 22.4, 26.6 and 32). Each kind reads from the default camera:
// big pale stone boulders with cut blocks and chips, dark host rock with bands and lumps of copper ore for
// metal, warm gold rock with bright yellow bands and nuggets for gold. The biggest boulders stand in the
// middle and the stones get smaller outward. A draped bed of worn ground out to the deposit's radius (the
// mine area) fades into the grass around it. Oil pools with a
// derrick stub come with the Industrial age (post-MVP). Built once; a few draw calls in all. The rocks and
// beds take the ground's fog of war (TerritoryView patches their materials) and the glints read the same
// fog texture. Rocks, ore lumps, nuggets and their glints are recorded as pieces, so the ones under a mine's
// footprint can be hidden by rewriting the index buffer (DepositPieces.hideUnder).

import { LAST_AGE } from '../../data/ages';
import * as THREE from 'three';
import { OIL_FIRST_AGE } from '../../sim/cities/deposits';
import { pointInRect } from '../../sim/cities/geometry';
import { heightAt, normalAt } from '../../sim/map/heightfield';
import type { Deposit, MapData } from '../../sim/map/types';
import { applyGroundFog, type GroundUniforms } from '../fog/groundShader';
import { deformPart, flatPart } from '../world/geo';
import { pointHash, rnd } from '../world/noise';
import { lin, type RGB } from '../world/palette';
import { applyStrategicTint, type StrategicUniform } from '../world/strategicTint';

type MineKind = 'stone' | 'metal' | 'gold';

/** The look of each mine kind (sRGB hex). Tests read it. */
export const DEPOSIT_LOOK = {
  stone: {
    host: [0xe6e3da, 0xd5d1c6, 0xc6c1b5, 0xdcd8ce],
    vein: [] as number[],
    extra: [0xeceae3],
    share: 0,
    scale: 1.25,
    height: 0.95,
    bedIn: 0xb9b3a5,
    bedRim: 0x8e887b,
  },
  metal: {
    host: [0x3f3b39, 0x4b4542, 0x353130, 0x57504a],
    vein: [0xd9823f, 0xc0612b, 0xa85a2e],
    extra: [0xf0a050, 0xd9823f],
    share: 0.17,
    scale: 1.05,
    height: 0.85,
    bedIn: 0x6b4834,
    bedRim: 0x4a3226,
  },
  gold: {
    host: [0xb98a3e, 0xa47a36, 0xc89a4a, 0x9c7031],
    vein: [0xffc61a, 0xf2b20c],
    extra: [0xffd23f, 0xffc21a],
    share: 0.2,
    scale: 1.0,
    height: 0.8,
    bedIn: 0xc4a05a,
    bedRim: 0x8c6b2c,
  },
} as const;

interface Look {
  host: RGB[];
  vein: RGB[] | null;
  extra: RGB[];
  /** Half width of the ore band across a rock (unit rock). */
  share: number;
  scale: number;
  height: number;
  bedIn: RGB;
  bedRim: RGB;
  glint: readonly [number, number, number] | null;
}

const GOLD_GLINT = [1.0, 0.82, 0.38] as const;
const METAL_GLINT = [1.0, 0.74, 0.45] as const;

function look(kind: MineKind): Look {
  const d = DEPOSIT_LOOK[kind];
  return {
    host: d.host.map(lin),
    vein: d.vein.length > 0 ? d.vein.map(lin) : null,
    extra: d.extra.map(lin),
    share: d.share,
    scale: d.scale,
    height: d.height,
    bedIn: lin(d.bedIn),
    bedRim: lin(d.bedRim),
    glint: kind === 'gold' ? GOLD_GLINT : kind === 'metal' ? METAL_GLINT : null,
  };
}

const OIL = lin(0x16130f);
const OIL_EDGE = lin(0x3a3128);
const DERRICK = lin(0x4a3a2c);

/** Rocks per deposit: about 2.4 per meter of radius, 12 to 24. */
const ROCKS_PER_M = 2.4;
const ROCKS_MIN = 12;
const ROCKS_MAX = 24;
/** Rocks spread out to this share of the radius. */
const SPREAD = 0.95;
/** Glint size (m). */
const GLINT_R = 0.24;
/** Ground bed: lift over the ground (m) and the width it fades out over (m). */
export const BED_LIFT = 0.06;
const BED_RIM = 1.4;
const BED_SEGMENTS = 20;
/** A piece hides under a mine when its centre lies in the footprint grown by this (m). */
const HIDE_PAD = 0.4;

/** Boulders at least this big (m) use the finer shapes. */
const FINE_FROM = 1.5;
/** Flat base of a unit rock (local y), under the ground when placed. */
const BASE_Y = -0.5;
/** Golden angle (rad): spreads the rocks round the outcrop without clumps or gaps. */
const GOLDEN = 2.39996;

/** Stretch (x, y, z) of the rock shapes: long, chunky, slab, upright. */
const STRETCH = [[1.2, 0.72, 0.84], [0.95, 0.85, 1.02], [1.24, 0.56, 1], [0.86, 1, 0.88]] as const;

/** Rounded boulders (unit, flat base at y = BASE_Y), shared by all deposits: `detail` 1 for big ones, 0 for small. */
function rockShapes(detail: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let v = 0; v < STRETCH.length; v++) {
    const [ex, ey, ez] = STRETCH[v]!;
    const g = flatPart(new THREE.IcosahedronGeometry(1, detail));
    deformPart(g, (p) => {
      const j = 0.8 + 0.36 * pointHash(p[0], p[1], p[2], 9173 + v * 31);
      p[0] *= j * ex;
      p[1] = Math.max(p[1] * j * ey, BASE_Y);
      p[2] *= j * ez;
    });
    out.push(g);
  }
  return out;
}

/** A lumpy nugget (unit radius). */
function nuggetShape(): THREE.BufferGeometry {
  const g = flatPart(new THREE.IcosahedronGeometry(1, 0));
  deformPart(g, (p) => {
    const j = 0.75 + 0.4 * pointHash(p[0], p[1], p[2], 4127);
    p[0] *= j;
    p[1] *= j * 0.7;
    p[2] *= j;
  });
  return g;
}

/** Triangle soup with flat normals and colours, cut into pieces (a rock with its extras, a block, a nugget). */
class Soup {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly pStart: number[] = [];
  readonly pEnd: number[] = [];
  readonly pX: number[] = [];
  readonly pZ: number[] = [];

  get vertices(): number {
    return this.pos.length / 3;
  }

  /** Start a piece centred at (x, z); end it with endPiece. */
  beginPiece(x: number, z: number): void {
    this.pStart.push(this.vertices);
    this.pX.push(x);
    this.pZ.push(z);
  }

  endPiece(): void {
    this.pEnd.push(this.vertices);
  }

  /** Append a non-indexed geometry through a matrix with one colour (tops lighter, the foot darker). */
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, c: RGB, shadeSeed: number): void {
    this.addFaces(g, m, c, null, 0, shadeSeed);
  }

  /**
   * Append a non-indexed geometry through a matrix: `host` colour, with one tilted ore band of half width
   * `share` (model space) across it in one of the `vein` colours. Each face gets a small shade.
   */
  addFaces(g: THREE.BufferGeometry, m: THREE.Matrix4, host: RGB, vein: readonly RGB[] | null, share: number, seed: number): void {
    const p = g.getAttribute('position');
    const v = new THREE.Vector3();
    const a = rnd(seed, 3, 53) * Math.PI * 2;
    const off = (rnd(seed, 5, 53) - 0.5) * 0.5;
    for (let i = 0; i < p.count; i += 3) {
      const cx = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3;
      const cy = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
      const cz = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
      const along = cx * Math.sin(a) * 0.8 + cz * Math.cos(a) * 0.8 + cy * 0.6 - off;
      const c = vein !== null && Math.abs(along) < share ? vein[seed % vein.length]! : host;
      const shade = 0.92 + 0.12 * rnd(i, seed, 77);
      for (let k = 0; k < 3; k++) {
        const lit = shade * (0.86 + 0.22 * Math.max(-0.5, Math.min(1, p.getY(i + k) * 1.3)));
        v.fromBufferAttribute(p, i + k).applyMatrix4(m);
        this.pos.push(v.x, v.y, v.z);
        this.col.push(c[0] * lit, c[1] * lit, c[2] * lit);
      }
    }
  }

  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, col: RGB): void {
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    for (let k = 0; k < 3; k++) this.col.push(col[0], col[1], col[2]);
  }

  build(indexed = false): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    if (indexed) g.setIndex(identityIndex(this.vertices));
    return g;
  }
}

function identityIndex(n: number): THREE.BufferAttribute {
  const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  const a = new THREE.BufferAttribute(idx, 1);
  a.setUsage(THREE.DynamicDrawUsage);
  return a;
}

/** Pieces of one indexed geometry: vertex ranges and centres; hiding rewrites the index. */
class PieceSet {
  readonly start: Int32Array;
  readonly end: Int32Array;
  readonly x: Float32Array;
  readonly z: Float32Array;
  drawn: number;
  private readonly geometry: THREE.BufferGeometry;

  constructor(geometry: THREE.BufferGeometry, start: number[], end: number[], x: number[], z: number[]) {
    this.geometry = geometry;
    this.start = Int32Array.from(start);
    this.end = Int32Array.from(end);
    this.x = Float32Array.from(x);
    this.z = Float32Array.from(z);
    this.drawn = geometry.index?.count ?? 0;
  }

  get count(): number {
    return this.start.length;
  }

  /** Draw every piece whose centre lies outside the footprints (x, z, rot, w, d each). Returns vertices drawn. */
  hide(foot: Float32Array, count: number): number {
    const a = this.geometry.index!;
    const idx = a.array as Uint32Array;
    let o = 0;
    for (let p = 0; p < this.start.length; p++) {
      const px = this.x[p]!;
      const pz = this.z[p]!;
      let under = false;
      for (let f = 0; f < count && !under; f++) {
        const k = f * 5;
        under = pointInRect(px, pz, foot[k]!, foot[k + 1]!, foot[k + 3]! * 0.5, foot[k + 4]! * 0.5, foot[k + 2]!, HIDE_PAD);
      }
      if (under) continue;
      const e = this.end[p]!;
      for (let v = this.start[p]!; v < e; v++) idx[o++] = v;
    }
    this.drawn = o;
    this.geometry.setDrawRange(0, o);
    a.needsUpdate = true;
    return o;
  }
}

/** The rocks' and glints' pieces, hidden together under mines. */
export class DepositPieces {
  private readonly rocks: PieceSet | null;
  private readonly glints: PieceSet | null;

  constructor(rocks: PieceSet | null, glints: PieceSet | null) {
    this.rocks = rocks;
    this.glints = glints;
  }

  /** Pieces in the rocks mesh (rocks with their extras, blocks, chips, nuggets). */
  get count(): number {
    return this.rocks?.count ?? 0;
  }

  /** Rock vertices drawn now. */
  get drawn(): number {
    return this.rocks?.drawn ?? 0;
  }

  /** Centre of rock piece `i` (tests). */
  pieceX(i: number): number {
    return this.rocks?.x[i] ?? 0;
  }

  pieceZ(i: number): number {
    return this.rocks?.z[i] ?? 0;
  }

  /** First vertex and end of rock piece `i` (tests). */
  pieceRange(i: number): [number, number] {
    return this.rocks ? [this.rocks.start[i]!, this.rocks.end[i]!] : [0, 0];
  }

  /**
   * Hide the pieces under `count` footprints (x, z, rot, w, d each in `foot`) and show the rest. Rewrites
   * the index buffers; call it only when the footprints change. Returns the rock vertices drawn.
   */
  hideUnder(foot: Float32Array, count: number): number {
    this.glints?.hide(foot, count);
    return this.rocks?.hide(foot, count) ?? 0;
  }
}

/** A round patch of worn ground: its middle and edge colours, faded out past the radius. */
export interface GroundBed {
  id: number;
  x: number;
  z: number;
  radius: number;
  bedIn: RGB;
  bedRim: RGB;
}

export interface DepositMeshes {
  rocks: THREE.Mesh | null;
  glints: THREE.Mesh | null;
  /** Ground beds under the stone, metal and gold deposits, and the other worn ground patches. */
  beds: THREE.Mesh | null;
  oil: THREE.Mesh | null;
  derricks: THREE.Mesh | null;
  pieces: DepositPieces;
  /** Rocks built per deposit (index in map.deposits; 0 for oil and hidden kinds). */
  rockCount: Int32Array;
}

/**
 * Uniforms for the glints: time, and the scene's fog of war (render/fog/groundShader.ts), so glints
 * twinkle only where the viewer sees, stay small and dim in explored fog and vanish in unexplored ground.
 */
export interface GlintUniforms {
  uTime: THREE.IUniform<number>;
  uFogTex: THREE.IUniform<THREE.Texture>;
  uFogMap: THREE.IUniform<THREE.Vector4>;
  uFogBlend: THREE.IUniform<number>;
  uFogOn: THREE.IUniform<number>;
}

const GLINT_VERT = /* glsl */ `
uniform float uTime;
uniform sampler2D uFogTex;
uniform vec4 uFogMap;
uniform float uFogBlend;
uniform float uFogOn;
attribute vec3 aCenter;
attribute float aPhase;
attribute vec3 aTint;
varying vec3 vTint;
void main() {
  // Visible and explored shares at the glint (1 and 1 without fog).
  vec2 seen = vec2( 1.0 );
  if ( uFogOn > 0.5 ) {
    vec4 f = texture2D( uFogTex, aCenter.xz * uFogMap.xy );
    seen = mix( f.rg, f.ba, uFogBlend );
  }
  vTint = aTint * mix( 0.35, 1.0, seen.x );
  float tw = pow( max( 0.0, sin( uTime * 1.6 + aPhase ) ), 6.0 ) * seen.x;
  vec3 p = aCenter + ( position - aCenter ) * ( 0.25 + 1.4 * tw ) * step( 0.5, seen.y );
  gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
}
`;

const GLINT_FRAG = /* glsl */ `
varying vec3 vTint;
void main() {
  gl_FragColor = vec4( vTint, 1.0 );
  #include <colorspace_fragment>
}
`;

/** Glint vertex arrays plus their pieces (one per rock that has glints). */
class GlintSoup {
  readonly pos: number[] = [];
  readonly ctr: number[] = [];
  readonly phase: number[] = [];
  readonly tint: number[] = [];
  readonly pStart: number[] = [];
  readonly pEnd: number[] = [];
  readonly pX: number[] = [];
  readonly pZ: number[] = [];

  get vertices(): number {
    return this.pos.length / 3;
  }
}

/**
 * Build the deposit meshes. `rockMat` is a vertex-coloured lit material (rocks and derricks), `bedMat`
 * the same kind for the ground beds (with a polygon offset). `patches` are more beds (patches.ts).
 */
export function buildDeposits(map: MapData, rockMat: THREE.Material, bedMat: THREE.Material, oilMat: THREE.Material, glintU: GlintUniforms, patches: readonly GroundBed[] = []): DepositMeshes {
  const fine = rockShapes(1);
  const small = rockShapes(0);
  const nugget = nuggetShape();
  const block = flatPart(new THREE.BoxGeometry(1, 1, 1));
  const looks: Record<MineKind, Look> = { stone: look('stone'), metal: look('metal'), gold: look('gold') };
  const rocks = new Soup();
  const beds = new BedSoup();
  for (const g of patches) bed(map, g, beds);
  const oil = new Soup();
  const derricks = new Soup();
  const gl = new GlintSoup();
  const rockCount = new Int32Array(map.deposits.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const glint = new THREE.OctahedronGeometry(GLINT_R, 0);
  const gp = glint.getAttribute('position');
  const addGlint = (cx: number, cy: number, cz: number, phase: number, tint: readonly [number, number, number]): void => {
    for (let i = 0; i < gp.count; i++) {
      gl.pos.push(cx + gp.getX(i), cy + gp.getY(i), cz + gp.getZ(i));
      gl.ctr.push(cx, cy, cz);
      gl.phase.push(phase);
      gl.tint.push(tint[0], tint[1], tint[2]);
    }
  };
  /** Place a part: centre, Euler angles, scale. */
  const place = (x: number, y: number, z: number, rx: number, ry: number, rz: number, sx: number, sy: number, sz: number): THREE.Matrix4 => {
    e.set(rx, ry, rz);
    q.setFromEuler(e);
    p.set(x, y, z);
    s.set(sx, sy, sz);
    return m.compose(p, q, s);
  };

  for (let di = 0; di < map.deposits.length; di++) {
    const d = map.deposits[di]!;
    if (d.kind === 'oil') {
      // Oil comes with the Industrial age, which is post-MVP (GDD 4): no pools until a game can reach it.
      if (LAST_AGE < OIL_FIRST_AGE) continue;
      oilPool(map, d, oil);
      derrick(map, d, derricks, m, q, p, s);
      continue;
    }
    const lk = looks[d.kind];
    const id = d.id;
    const R = Math.max(1, d.radius);
    bed(map, { id, x: d.x, z: d.z, radius: d.radius, bedIn: lk.bedIn, bedRim: lk.bedRim }, beds);
    const n = Math.max(ROCKS_MIN, Math.min(ROCKS_MAX, Math.round(d.radius * ROCKS_PER_M)));
    rockCount[di] = n;
    for (let k = 0; k < n; k++) {
      // The biggest rocks stand together in the middle, smaller ones lie around them.
      const u = (k + 0.3 + 0.4 * rnd(id, k * 5 + 1, 311)) / n;
      const a = id * 1.7 + k * GOLDEN + (rnd(id, k * 5, 311) - 0.5) * 0.9;
      const r = Math.pow(u, 0.75) * d.radius * SPREAD;
      const x = d.x + Math.sin(a) * r;
      const z = d.z + Math.cos(a) * r;
      const size = (0.45 + 1.75 * (1 - r / R) * (0.65 + 0.35 * rnd(id, k * 5 + 2, 311))) * lk.scale;
      const sy = size * lk.height;
      const y = heightAt(map, x, z) + size * 0.02;
      place(x, y, z, (rnd(id, k * 5 + 3, 311) - 0.5) * 0.5, rnd(id, k * 5 + 4, 311) * 6.28, (rnd(id, k, 907) - 0.5) * 0.4, size, sy, size * (0.8 + 0.3 * rnd(id, k, 911)));
      rocks.beginPiece(x, z);
      const big = size >= FINE_FROM;
      const shape = (big ? fine : small)[(id + k) % STRETCH.length]!;
      // Big rocks carry a band of ore; a small one is ore all through or plain rock.
      const ore = !big && lk.vein !== null && rnd(id, k, 919) < 0.45;
      rocks.addFaces(shape, m, ore ? lk.vein![k % lk.vein!.length]! : lk.host[(id * 3 + k) % lk.host.length]!, big ? lk.vein : null, lk.share, id * 31 + k);
      const top = y + sy * 0.62;
      if (d.kind === 'metal' && rnd(id, k, 613) < 0.6) {
        // Lumps of copper ore set in the rock's shoulders.
        const nc = 1 + Math.floor(rnd(id, k, 617) * 2.4);
        for (let c = 0; c < nc; c++) {
          const la = rnd(id, k * 7 + c, 619) * Math.PI * 2;
          const w = size * (0.17 + 0.09 * rnd(id, k * 7 + c, 641));
          place(x + Math.sin(la) * size * 0.6, y + sy * 0.38, z + Math.cos(la) * size * 0.5, la, la * 3, 0, w, w, w);
          rocks.add(nugget, m, lk.extra[c % lk.extra.length]!, id * 37 + k * 7 + c);
        }
      }
      if (d.kind === 'gold' && k % 2 === 0) {
        const nr = 0.3 + 0.25 * rnd(id, k, 661);
        place(x + (rnd(id, k, 667) - 0.5) * size * 0.4, top - nr * 0.2, z + (rnd(id, k, 673) - 0.5) * size * 0.4, 0, rnd(id, k, 677) * 6.28, 0, nr, nr, nr);
        rocks.add(nugget, m, lk.extra[k % lk.extra.length]!, id * 41 + k);
      }
      rocks.endPiece();
      if (lk.glint !== null) {
        // Glints on the upper faces.
        const cx = x + (rnd(id, k, 17) - 0.5) * size * 0.5;
        const cz = z + (rnd(id, k, 19) - 0.5) * size * 0.5;
        gl.pStart.push(gl.vertices);
        gl.pX.push(x);
        gl.pZ.push(z);
        addGlint(cx, top, cz, rnd(id, k, 23) * 6.28, lk.glint);
        gl.pEnd.push(gl.vertices);
      }
    }
    if (d.kind === 'stone') {
      // Cut blocks round the outcrop and small chips.
      for (let b = 0; b < 4; b++) {
        const a = rnd(id, b, 701) * Math.PI * 2;
        const r = (0.55 + 0.35 * rnd(id, b, 709)) * d.radius;
        const x = d.x + Math.sin(a) * r;
        const z = d.z + Math.cos(a) * r;
        const j = (u: number): number => 0.8 + 0.4 * rnd(id, b * 3 + u, 719);
        const bw = 1.3 * j(0);
        const bh = 0.75 * j(1);
        const bd = 0.9 * j(2);
        place(x, heightAt(map, x, z) + bh * 0.42, z, (rnd(id, b, 727) - 0.5) * 0.3, rnd(id, b, 733) * 6.28, (rnd(id, b, 739) - 0.5) * 0.3, bw, bh, bd);
        rocks.beginPiece(x, z);
        rocks.add(block, m, lk.extra[0]!, id * 43 + b);
        rocks.endPiece();
      }
      for (let c = 0; c < 6; c++) {
        const a = rnd(id, c, 751) * Math.PI * 2;
        const r = (0.3 + 0.65 * rnd(id, c, 757)) * d.radius;
        const x = d.x + Math.sin(a) * r;
        const z = d.z + Math.cos(a) * r;
        const cs = 0.3 + 0.2 * rnd(id, c, 761);
        place(x, heightAt(map, x, z) - cs * 0.1, z, 0, rnd(id, c, 769) * 6.28, 0, cs, cs * 0.8, cs);
        rocks.beginPiece(x, z);
        rocks.add(small[c % small.length]!, m, lk.host[c % lk.host.length]!, id * 47 + c);
        rocks.endPiece();
      }
    }
    if (d.kind === 'gold') {
      // Nuggets on the ground.
      for (let c = 0; c < 12; c++) {
        const a = rnd(id, c, 787) * Math.PI * 2;
        const r = Math.sqrt(rnd(id, c, 797)) * d.radius * 0.9;
        const x = d.x + Math.sin(a) * r;
        const z = d.z + Math.cos(a) * r;
        const nr = 0.3 + 0.25 * rnd(id, c, 809);
        place(x, heightAt(map, x, z) + nr * 0.15, z, 0, rnd(id, c, 811) * 6.28, 0, nr, nr, nr);
        rocks.beginPiece(x, z);
        rocks.add(nugget, m, lk.extra[c % lk.extra.length]!, id * 53 + c);
        rocks.endPiece();
      }
    }
  }
  glint.dispose();
  nugget.dispose();
  block.dispose();
  for (const g of [...fine, ...small]) g.dispose();

  let rockSet: PieceSet | null = null;
  let glintSet: PieceSet | null = null;
  const out: DepositMeshes = { rocks: null, glints: null, beds: null, oil: null, derricks: null, pieces: new DepositPieces(null, null), rockCount };
  if (rocks.pos.length > 0) {
    const g = rocks.build(true);
    out.rocks = new THREE.Mesh(g, rockMat);
    out.rocks.castShadow = true;
    out.rocks.receiveShadow = true;
    out.rocks.name = 'deposits';
    rockSet = new PieceSet(g, rocks.pStart, rocks.pEnd, rocks.pX, rocks.pZ);
  }
  if (gl.pos.length > 0) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(gl.pos, 3));
    g.setAttribute('aCenter', new THREE.Float32BufferAttribute(gl.ctr, 3));
    g.setAttribute('aPhase', new THREE.Float32BufferAttribute(gl.phase, 1));
    g.setAttribute('aTint', new THREE.Float32BufferAttribute(gl.tint, 3));
    g.setIndex(identityIndex(gl.vertices));
    g.computeBoundingSphere();
    const uniforms = { uTime: glintU.uTime, uFogTex: glintU.uFogTex, uFogMap: glintU.uFogMap, uFogBlend: glintU.uFogBlend, uFogOn: glintU.uFogOn };
    const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: GLINT_VERT, fragmentShader: GLINT_FRAG, toneMapped: false, fog: false });
    out.glints = new THREE.Mesh(g, mat);
    out.glints.name = 'deposit-glints';
    glintSet = new PieceSet(g, gl.pStart, gl.pEnd, gl.pX, gl.pZ);
  }
  out.pieces = new DepositPieces(rockSet, glintSet);
  if (beds.pos.length > 0) {
    out.beds = new THREE.Mesh(beds.build(), bedMat);
    out.beds.receiveShadow = true;
    out.beds.castShadow = false;
    out.beds.renderOrder = 1;
    out.beds.name = 'deposit-beds';
  }
  if (oil.pos.length > 0) {
    out.oil = new THREE.Mesh(oil.build(), oilMat);
    out.oil.receiveShadow = true;
    out.oil.name = 'oil-pools';
  }
  if (derricks.pos.length > 0) {
    out.derricks = new THREE.Mesh(derricks.build(), rockMat);
    out.derricks.castShadow = true;
    out.derricks.receiveShadow = true;
    out.derricks.name = 'oil-derricks';
  }
  for (const mesh of [out.rocks, out.glints, out.beds, out.oil, out.derricks]) {
    if (!mesh) continue;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
  }
  return out;
}

/** Material of ground beds: lit like the grass, see-through at the edge, drawn just over the ground, dark in the fog. */
export function makeBedMaterial(tint: StrategicUniform, ground: GroundUniforms): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  applyStrategicTint(m, tint);
  applyGroundFog(m, ground);
  return m;
}

/** Bed triangles with an opacity per corner and the ground's own normals, so the bed is lit like the grass round it. */
class BedSoup {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];

  corner(map: MapData, x: number, z: number, c: RGB, shade: number, alpha: number): void {
    const [nx, ny, nz] = normalAt(map, x, z);
    this.pos.push(x, heightAt(map, x, z) + BED_LIFT, z);
    this.nrm.push(nx, ny, nz);
    this.col.push(c[0] * shade, c[1] * shade, c[2] * shade, alpha);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 4));
    g.computeBoundingSphere();
    return g;
  }
}

/** Opacity of the bed's middle, its inner ring and its edge ring; outside the edge it fades to nothing. */
const BED_ALPHA = [0.95, 0.88, 0.6, 0] as const;

/**
 * The ground bed of a deposit, draped on the ground: worn earth out to about the deposit's radius (where a
 * mine's centre may go) in two uneven rings, and a band BED_RIM m wide outside it that fades into the grass.
 */
function bed(map: MapData, d: GroundBed, out: BedSoup): void {
  const n = BED_SEGMENTS;
  const put = (i: number, ring: number): void => {
    const s = i % n;
    const a = (s / n) * Math.PI * 2;
    const edge = d.radius * (0.8 + 0.2 * rnd(d.id, s, 4451));
    const r = ring === 0 ? 0 : ring === 1 ? edge * 0.6 : ring === 2 ? edge : d.radius + BED_RIM * (0.35 + 0.65 * rnd(d.id, s, 4463));
    const c = ring < 2 ? d.bedIn : d.bedRim;
    out.corner(map, d.x + Math.sin(a) * r, d.z + Math.cos(a) * r, c, 0.88 + 0.24 * rnd(d.id, s + ring * n, 4457), BED_ALPHA[ring]!);
  };
  // Counter-clockwise seen from above (the angle runs from +z to +x).
  for (let i = 0; i < n; i++) {
    put(i, 0), put(i, 1), put(i + 1, 1);
    for (let ring = 1; ring < 3; ring++) {
      put(i, ring), put(i, ring + 1), put(i + 1, ring + 1);
      put(i, ring), put(i + 1, ring + 1), put(i + 1, ring);
    }
  }
}

/** A dark pool draped on the ground: two rings of irregular radius around the centre. */
function oilPool(map: MapData, d: Deposit, out: Soup): void {
  const n = 14;
  const lift = 0.07;
  const c = new THREE.Vector3(d.x, heightAt(map, d.x, d.z) + lift, d.z);
  const ring = (rk: number, i: number): THREE.Vector3 => {
    const a = (i / n) * Math.PI * 2;
    const r = d.radius * rk * (0.75 + 0.35 * rnd(d.id, i, 4441));
    const x = d.x + Math.sin(a) * r;
    const z = d.z + Math.cos(a) * r;
    return new THREE.Vector3(x, heightAt(map, x, z) + lift, z);
  };
  for (let i = 0; i < n; i++) {
    const a0 = ring(0.5, i);
    const a1 = ring(0.5, (i + 1) % n);
    const b0 = ring(0.85, i);
    const b1 = ring(0.85, (i + 1) % n);
    out.tri(c, a0, a1, OIL);
    out.tri(a0, b0, b1, OIL);
    out.tri(a0, b1, a1, OIL);
    // A muddy rim just outside.
    const e0 = ring(1.0, i);
    const e1 = ring(1.0, (i + 1) % n);
    e0.y -= 0.03;
    e1.y -= 0.03;
    out.tri(b0, e0, e1, OIL_EDGE);
    out.tri(b0, e1, b1, OIL_EDGE);
  }
  // The soup winds faces both ways; normals come from computeVertexNormals per triangle order, so
  // make every face wind counter-clockwise seen from above.
  fixWinding(out);
}

/** Make every triangle of the soup face up (pools are seen from above). */
function fixWinding(s: Soup): void {
  const p = s.pos;
  for (let i = 0; i < p.length; i += 9) {
    const ux = p[i + 3]! - p[i]!;
    const uz = p[i + 5]! - p[i + 2]!;
    const vx = p[i + 6]! - p[i]!;
    const vz = p[i + 8]! - p[i + 2]!;
    // y of (u x v) = uz * vx - ux * vz.
    if (uz * vx - ux * vz < 0) {
      for (let k = 0; k < 3; k++) {
        const t = p[i + 3 + k]!;
        p[i + 3 + k] = p[i + 6 + k]!;
        p[i + 6 + k] = t;
      }
    }
  }
}

/** A short derrick: four legs leaning together, a platform and a crown block. */
function derrick(map: MapData, d: Deposit, out: Soup, m: THREE.Matrix4, q: THREE.Quaternion, p: THREE.Vector3, s: THREE.Vector3): void {
  const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  const y0 = heightAt(map, d.x, d.z);
  const h = 5.5;
  const ox = d.x + d.radius * 0.2;
  const oz = d.z - d.radius * 0.15;
  const up = new THREE.Vector3(0, 1, 0);
  const leg = (bx: number, bz: number, tx: number, tz: number): void => {
    const a = new THREE.Vector3(bx, y0 - 0.2, bz);
    const b = new THREE.Vector3(tx, y0 + h, tz);
    const dir = b.clone().sub(a);
    const len = dir.length();
    q.setFromUnitVectors(up, dir.normalize());
    p.copy(a).add(b).multiplyScalar(0.5);
    s.set(0.18, len, 0.18);
    m.compose(p, q, s);
    out.add(box, m, DERRICK, 5);
  };
  const w = 1.3;
  const t = 0.35;
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) leg(ox + sx * w, oz + sz * w, ox + sx * t, oz + sz * t);
  q.identity();
  p.set(ox, y0 + h * 0.45, oz);
  s.set(w * 1.3, 0.15, w * 1.3);
  m.compose(p, q, s);
  out.add(box, m, DERRICK, 6);
  p.set(ox, y0 + h + 0.2, oz);
  s.set(0.9, 0.4, 0.9);
  m.compose(p, q, s);
  out.add(box, m, DERRICK, 7);
  box.dispose();
}
