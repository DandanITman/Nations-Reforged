// Territory border ribbons and the strategic fill tint (docs/TECH.md 22.4). Ribbons are draped strips
// along each owner's border: a bright thin core at the edge fading softly inward, widened and lifted
// in strategic zoom by the shader. The fill is a faint per-owner tint over the 4 m height grid, faded at
// the border, shown in strategic zoom.

import type { GroundUniforms } from '../fog/groundShader';
import * as THREE from 'three';
import { splitBC, surfaceAt } from '../../sim/map/heightfield';
import type { MapData } from '../../sim/map/types';
import { contours, densify, ownerField, relax, sampleField, smooth, type Polyline } from './contours';

/** Cross-section of a ribbon: inward offsets (m) and alpha at each. */
const SIDES = [-0.12, 0.32, 0.9, 3.4] as const;
const ALPHAS = [0, 0.95, 0.5, 0] as const;
/** Smoothing passes and the longest draped segment (m). */
const SMOOTH = 3;
/** Laplacian passes before corner cutting (takes the cell staircase out). */
const RELAX = 3;
const MAX_SEG = 2.5;

export interface BorderUniforms {
  uTime: THREE.IUniform<number>;
  uWidth: THREE.IUniform<number>;
  uLift: THREE.IUniform<number>;
  uOpacity: THREE.IUniform<number>;
}

const RIBBON_VERT = /* glsl */ `
uniform float uTime;
uniform float uWidth;
uniform float uLift;
uniform float uOpacity;
attribute vec2 aDir;
attribute float aSide;
attribute float aAlpha;
attribute float aArc;
attribute vec3 aColor;
varying vec3 vCol;
varying float vA;
void main() {
  vec3 p = position;
  p.xz += aDir * aSide * ( uWidth - 1.0 );
  p.y += uLift;
  float glow = 0.82 + 0.18 * sin( aArc * 0.11 - uTime * 1.7 );
  float core = 1.0 - smoothstep( 0.0, 0.8, abs( aSide - 0.32 ) );
  vCol = aColor * ( glow + 0.45 * core );
  vA = aAlpha * uOpacity;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
}
`;

const FILL_VERT = /* glsl */ `
uniform float uOpacity;
uniform float uLift;
attribute float aAlpha;
attribute vec3 aColor;
varying vec3 vCol;
varying float vA;
void main() {
  vec3 p = position;
  p.y += uLift;
  vCol = aColor;
  vA = aAlpha * uOpacity;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
}
`;

const FRAG = /* glsl */ `
varying vec3 vCol;
varying float vA;
void main() {
  if ( vA <= 0.002 ) discard;
  gl_FragColor = vec4( vCol, vA );
  #include <colorspace_fragment>
}
`;

/**
 * Fog of war on border ribbons and the fill (TECH 24.7): they fade out over ground the viewer has not
 * explored, so unexplored enemy borders do not give cities away. Uses the shared ground fog uniforms.
 */
export function applyBorderFog(mat: THREE.ShaderMaterial, u: GroundUniforms): void {
  mat.uniforms.uFogTex = u.uFogTex;
  mat.uniforms.uFogMap = u.uFogMap;
  mat.uniforms.uFogBlend = u.uFogBlend;
  mat.uniforms.uFogOn = u.uFogOn;
  mat.vertexShader = mat.vertexShader
    .replace('varying float vA;', 'varying float vA;\nvarying vec2 vFogXZ;')
    .replace('gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );', 'vFogXZ = ( modelMatrix * vec4( p, 1.0 ) ).xz;\n  gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );');
  mat.fragmentShader = mat.fragmentShader
    .replace('varying float vA;', 'varying float vA;\nvarying vec2 vFogXZ;\nuniform sampler2D uFogTex;\nuniform vec4 uFogMap;\nuniform float uFogBlend;\nuniform float uFogOn;')
    .replace('if ( vA <= 0.002 ) discard;', 'float fogA = vA;\n  if ( uFogOn > 0.5 ) {\n    vec4 ft = texture2D( uFogTex, vFogXZ * uFogMap.xy );\n    fogA *= smoothstep( 0.15, 0.6, mix( ft.g, ft.a, uFogBlend ) );\n  }\n  if ( fogA <= 0.002 ) discard;')
    .replace('gl_FragColor = vec4( vCol, vA );', 'gl_FragColor = vec4( vCol, fogA );');
  mat.needsUpdate = true;
}

export function createRibbonMaterial(u: BorderUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: u.uTime, uWidth: u.uWidth, uLift: u.uLift, uOpacity: u.uOpacity },
    vertexShader: RIBBON_VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -6,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
  });
}

export function createFillMaterial(opacity: THREE.IUniform<number>, lift: THREE.IUniform<number>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uOpacity: opacity, uLift: lift },
    vertexShader: FILL_VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -3,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
  });
}

export interface OwnerLines {
  owner: number;
  lines: Polyline[];
}

/** Smoothed border lines of every owner present in the grid, plus each owner's field for later use. */
export function borderLines(owner: Int8Array, cols: number, rows: number, cell: number, fields: Map<number, Float32Array>): OwnerLines[] {
  const owners = new Set<number>();
  for (let i = 0; i < owner.length; i++) if (owner[i]! >= 0) owners.add(owner[i]!);
  const tmp = new Float32Array(cols * rows);
  const out: OwnerLines[] = [];
  for (const p of [...owners].sort((a, b) => a - b)) {
    const field = new Float32Array(cols * rows);
    ownerField(owner, cols, rows, p, field, tmp);
    fields.set(p, field);
    const lines = contours(field, cols, rows, cell, 0.5)
      .filter((l) => l.pts.length >= 4)
      .map((l) => densify(smooth(relax(l, RELAX), SMOOTH), MAX_SEG));
    out.push({ owner: p, lines });
  }
  return out;
}

/** Ribbon geometry for every owner's border lines. Colours are linear rgb per owner. */
export function buildRibbons(map: MapData, owners: OwnerLines[], fields: Map<number, Float32Array>, cols: number, rows: number, cell: number, colorOf: (owner: number) => THREE.Color): THREE.BufferGeometry {
  const S = SIDES.length;
  let points = 0;
  let quads = 0;
  // A closed loop repeats its first point at the end with the full arc length, so the glow along the
  // arc runs on smoothly across the seam.
  for (const { lines } of owners) {
    for (const line of lines) {
      const n = line.pts.length / 2;
      if (n < 2) continue;
      const rows = line.closed ? n + 1 : n;
      points += rows;
      quads += (rows - 1) * (S - 1);
    }
  }
  const pos = new Float32Array(points * S * 3);
  const dir = new Float32Array(points * S * 2);
  const side = new Float32Array(points * S);
  const alpha = new Float32Array(points * S);
  const arc = new Float32Array(points * S);
  const col = new Float32Array(points * S * 3);
  const index = new Uint32Array(quads * 6);
  let v = 0;
  let q = 0;
  for (const { owner, lines } of owners) {
    const field = fields.get(owner)!;
    const c = colorOf(owner);
    for (const line of lines) {
      const pts = line.pts;
      const n = pts.length / 2;
      if (n < 2) continue;
      const rows = line.closed ? n + 1 : n;
      let len = 0;
      const base = v;
      for (let r = 0; r < rows; r++) {
        const i = r % n;
        const x = pts[i * 2]!;
        const z = pts[i * 2 + 1]!;
        // Tangent from the neighbours.
        const pi = line.closed ? (i - 1 + n) % n : Math.max(0, i - 1);
        const ni = line.closed ? (i + 1) % n : Math.min(n - 1, i + 1);
        let tx = pts[ni * 2]! - pts[pi * 2]!;
        let tz = pts[ni * 2 + 1]! - pts[pi * 2 + 1]!;
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl;
        tz /= tl;
        // Inward normal: toward the owner's side of the field.
        let nx = -tz;
        let nz = tx;
        const fin = sampleField(field, cols, rows, cell, x + nx * 3, z + nz * 3);
        const fout = sampleField(field, cols, rows, cell, x - nx * 3, z - nz * 3);
        if (fout > fin) {
          nx = -nx;
          nz = -nz;
        }
        if (r > 0) {
          const p = (r - 1) % n;
          len += Math.hypot(x - pts[p * 2]!, z - pts[p * 2 + 1]!);
        }
        for (let k = 0; k < S; k++, v++) {
          const sx = x + nx * SIDES[k];
          const sz = z + nz * SIDES[k];
          pos[v * 3] = sx;
          pos[v * 3 + 1] = surfaceAt(map, sx, sz);
          pos[v * 3 + 2] = sz;
          dir[v * 2] = nx;
          dir[v * 2 + 1] = nz;
          side[v] = SIDES[k];
          alpha[v] = ALPHAS[k];
          arc[v] = len;
          col[v * 3] = c.r;
          col[v * 3 + 1] = c.g;
          col[v * 3 + 2] = c.b;
        }
      }
      for (let i = 0; i + 1 < rows; i++) {
        const a = base + i * S;
        const b = a + S;
        for (let k = 0; k + 1 < S; k++) {
          index[q++] = a + k;
          index[q++] = b + k;
          index[q++] = b + k + 1;
          index[q++] = a + k;
          index[q++] = b + k + 1;
          index[q++] = a + k + 1;
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aDir', new THREE.BufferAttribute(dir, 2));
  g.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  g.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  g.setAttribute('aArc', new THREE.BufferAttribute(arc, 1));
  g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

/** A faint tint over each owner's territory on the height grid, fading out at the border. */
export function buildFill(map: MapData, fields: Map<number, Float32Array>, cols: number, rows: number, cell: number, colorOf: (owner: number) => THREE.Color): THREE.BufferGeometry {
  const res = map.heightRes;
  const hw = map.hw;
  const hd = map.hd;
  const heights = map.heights;
  // Each owner covers a box of the height grid: its fields' non-zero cells plus the blur margin.
  const boxes: [number, Float32Array, number, number, number, number][] = [];
  let verts = 0;
  let quads = 0;
  for (const [owner, field] of fields) {
    let c0 = cols;
    let r0 = rows;
    let c1 = -1;
    let r1 = -1;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        if (field[j * cols + i]! <= 0.25) continue;
        if (i < c0) c0 = i;
        if (i > c1) c1 = i;
        if (j < r0) r0 = j;
        if (j > r1) r1 = j;
      }
    }
    if (c1 < 0) continue;
    const ix0 = Math.max(0, Math.floor((c0 * cell) / res) - 1);
    const iz0 = Math.max(0, Math.floor((r0 * cell) / res) - 1);
    const ix1 = Math.min(hw - 1, Math.ceil(((c1 + 1) * cell) / res) + 1);
    const iz1 = Math.min(hd - 1, Math.ceil(((r1 + 1) * cell) / res) + 1);
    boxes.push([owner, field, ix0, iz0, ix1, iz1]);
    verts += (ix1 - ix0 + 1) * (iz1 - iz0 + 1);
    quads += (ix1 - ix0) * (iz1 - iz0);
  }
  const pos = new Float32Array(verts * 3);
  const alpha = new Float32Array(verts);
  const col = new Float32Array(verts * 3);
  // Allocate once on entry to strategic zoom. Empty cells skip their six indices.
  const index = verts > 65535 ? new Uint32Array(quads * 6) : new Uint16Array(quads * 6);
  let q = 0;
  let base = 0;
  for (const [owner, field, ix0, iz0, ix1, iz1] of boxes) {
    const c = colorOf(owner);
    const w = ix1 - ix0 + 1;
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        const v = base + (iz - iz0) * w + (ix - ix0);
        const x = ix * res;
        const z = iz * res;
        pos[v * 3] = x;
        pos[v * 3 + 1] = Math.max(heights[iz * hw + ix]!, map.waterLevel);
        pos[v * 3 + 2] = z;
        // Soft edge, then a flat faint tint inside.
        const f = sampleField(field, cols, rows, cell, x, z);
        const t = Math.min(1, Math.max(0, (f - 0.25) / 0.5));
        alpha[v] = t * t * (3 - 2 * t);
        col[v * 3] = c.r;
        col[v * 3 + 1] = c.g;
        col[v * 3 + 2] = c.b;
      }
    }
    for (let iz = iz0; iz < iz1; iz++) {
      for (let ix = ix0; ix < ix1; ix++) {
        const a = base + (iz - iz0) * w + (ix - ix0);
        if (alpha[a]! + alpha[a + 1]! + alpha[a + w]! + alpha[a + w + 1]! < 0.004) continue;
        // Split each cell along the same diagonal as the terrain mesh, so the tint never dips under it.
        const h = iz * hw + ix;
        index[q++] = a;
        index[q++] = a + w;
        if (splitBC(heights[h]!, heights[h + 1]!, heights[h + hw]!, heights[h + hw + 1]!)) {
          index[q++] = a + 1;
          index[q++] = a + 1;
          index[q++] = a + w;
          index[q++] = a + w + 1;
        } else {
          index[q++] = a + w + 1;
          index[q++] = a;
          index[q++] = a + w + 1;
          index[q++] = a + 1;
        }
      }
    }
    base += w * (iz1 - iz0 + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(index.subarray(0, q), 1));
  return g;
}
