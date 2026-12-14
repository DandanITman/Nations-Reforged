// The arrow mesh: a low poly shaft, head and three vanes, built along +z with the tip at the origin.
// Siege bolts use the same build, longer and thicker. Far arrows and bolts get thicker in the vertex
// shader so a volley stays readable from RTS height. Javelins and pila (round 10b) have their own
// unfletched mesh; a pilum stuck in a shield draws it with a material that bends the shank.

import * as THREE from 'three';

/** Sizes (m) and colours of a fletched shaft. */
export interface ShaftSpec {
  len: number;
  shaftR: number;
  headLen: number;
  headR: number;
  vaneLen: number;
  vaneH: number;
  shaft: number;
  head: number;
  fletch: number;
}

export const ARROW_LEN = 0.82;
const ARROW: ShaftSpec = { len: ARROW_LEN, shaftR: 0.0075, headLen: 0.075, headR: 0.017, vaneLen: 0.13, vaneH: 0.022, shaft: 0x9b7a4e, head: 0x3b3a3c, fletch: 0xf1ece0 };
/** A great crossbow or ballista bolt: long, thick, with stiff wooden vanes. */
export const BOLT_LEN = 1.5;
const BOLT: ShaftSpec = { len: BOLT_LEN, shaftR: 0.021, headLen: 0.17, headR: 0.046, vaneLen: 0.3, vaneH: 0.06, shaft: 0x84653d, head: 0x37363a, fletch: 0xc8b089 };
/** A thrown javelin or pilum (round 10b): a wooden shaft, a long thin iron shank (a third) and a small point. */
export const JAVELIN_LEN = 1.8;
const JAV_SHAFT_R = 0.0135;
const JAV_SHANK = 0.6;
const JAV_SHANK_R = 0.005;
const JAV_POINT_LEN = 0.06;
const JAV_POINT_R = 0.013;
const JAV_WOOD = 0x8a6a42;
const JAV_IRON = 0x4a4b4f;
/** A pilum stuck in a shield bends at the shank this far behind the tip (z), drooping by this angle (rad). */
export const PILUM_BEND_Z = -0.28;
export const PILUM_BEND = 0.6;
/** Thickness grows with camera distance: x1 at 28 m, capped. */
const THICK_PER_M = 1 / 28;
const THICK_MAX = 3.2;

/** One coloured, non-indexed piece of a shaft mesh. */
function piece(geo: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const g = geo.index !== null ? geo.toNonIndexed() : geo;
  const n = g.getAttribute('position').count;
  const c = new THREE.Color(color);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', g.getAttribute('position').clone());
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

/** A fletched shaft: tip at the origin, nock at z = -spec.len. */
export function shaftGeometry(spec: ShaftSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const shaftLen = spec.len - spec.headLen + 0.01;
  const shaft = new THREE.CylinderGeometry(spec.shaftR, spec.shaftR, shaftLen, 4, 1, true)
    .rotateX(Math.PI / 2)
    .translate(0, 0, -spec.len + shaftLen / 2);
  parts.push(piece(shaft, spec.shaft));
  const head = new THREE.ConeGeometry(spec.headR, spec.headLen, 4).rotateX(Math.PI / 2).translate(0, 0, -spec.headLen / 2);
  parts.push(piece(head, spec.head));
  // Three vanes around the shaft near the nock.
  const vanes: number[] = [];
  const z0 = -spec.len + spec.len * 0.025;
  const z1 = z0 + spec.vaneLen;
  const lead = spec.vaneLen * 0.19;
  const tail = spec.vaneLen * 0.15;
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + Math.PI / 2;
    const cx = Math.cos(a);
    const cy = Math.sin(a);
    const ix = cx * spec.shaftR;
    const iy = cy * spec.shaftR;
    const ox = cx * (spec.shaftR + spec.vaneH);
    const oy = cy * (spec.shaftR + spec.vaneH);
    // Quad: inner rear, outer rear (a little forward), outer front, inner front.
    vanes.push(ix, iy, z0, ox, oy, z0 + lead, ox, oy, z1 - tail);
    vanes.push(ix, iy, z0, ox, oy, z1 - tail, ix, iy, z1);
  }
  const vaneGeo = new THREE.BufferGeometry();
  vaneGeo.setAttribute('position', new THREE.Float32BufferAttribute(vanes, 3));
  parts.push(piece(vaneGeo, spec.fletch));
  return merge(parts);
}

/** One four-sided rod along z from z0 (radius r0) to z1 (radius r1), z0 < z1. */
function rod(r0: number, r1: number, z0: number, z1: number, color: number, open = true): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, z1 - z0, 4, 1, open).rotateX(Math.PI / 2).translate(0, 0, (z0 + z1) / 2);
  return piece(g, color);
}

/**
 * The javelin mesh: tip at the origin, butt at z = -JAVELIN_LEN, no fletching. The shank is split at
 * PILUM_BEND_Z so the bent material (arrowMaterial with a bend) folds it there.
 */
export function javelinGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const joint = -JAV_SHANK;
  parts.push(rod(JAV_SHAFT_R * 0.8, JAV_SHAFT_R, -JAVELIN_LEN, joint + 0.02, JAV_WOOD));
  // A small block where the shank meets the shaft.
  parts.push(rod(JAV_SHAFT_R * 1.35, JAV_SHAFT_R * 1.1, joint - 0.04, joint + 0.03, JAV_IRON, false));
  parts.push(rod(JAV_SHANK_R, JAV_SHANK_R, joint + 0.02, PILUM_BEND_Z, JAV_IRON));
  parts.push(rod(JAV_SHANK_R, JAV_SHANK_R, PILUM_BEND_Z, -JAV_POINT_LEN + 0.005, JAV_IRON));
  const point = new THREE.ConeGeometry(JAV_POINT_R, JAV_POINT_LEN, 4).rotateX(Math.PI / 2).translate(0, 0, -JAV_POINT_LEN / 2);
  parts.push(piece(point, JAV_IRON));
  return merge(parts);
}

/** Merge coloured pieces into one non-indexed geometry with flat normals. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let total = 0;
  for (const p of parts) total += p.getAttribute('position').count;
  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const p of parts) {
    const pa = p.getAttribute('position').array as Float32Array;
    const ca = p.getAttribute('color').array as Float32Array;
    pos.set(pa, o);
    col.set(ca, o);
    o += pa.length;
    p.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Vertex chunk: fold everything behind PILUM_BEND_Z down (to local -y) by `angle` about the local x axis. */
function bendChunk(angle: number): string {
  const c = Math.cos(angle).toFixed(5);
  const s = Math.sin(angle).toFixed(5);
  const z = PILUM_BEND_Z.toFixed(4);
  return `
  if (transformed.z < ${z}) {
    float rwBz = transformed.z - (${z});
    transformed.yz = vec2(transformed.y * ${c} + rwBz * ${s}, rwBz * ${c} - transformed.y * ${s} + (${z}));
  }`;
}

/** The arrow mesh: tip at the origin, nock at z = -ARROW_LEN. */
export function arrowGeometry(): THREE.BufferGeometry {
  return shaftGeometry(ARROW);
}

/** The siege bolt mesh: tip at the origin, nock at z = -BOLT_LEN. */
export function boltGeometry(): THREE.BufferGeometry {
  return shaftGeometry(BOLT);
}

/**
 * Flat shaded arrow and bolt material; instances get thicker with camera distance. With `bend` (rad),
 * everything behind PILUM_BEND_Z folds down by that angle after the thickening (a bent pilum).
 */
export function arrowMaterial(bend = 0): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.72,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uThickPerM = { value: THICK_PER_M };
    shader.uniforms.uThickMax = { value: THICK_MAX };
    shader.vertexShader =
      'uniform float uThickPerM;\nuniform float uThickMax;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec3 rwBase = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  transformed.xy *= clamp(distance(rwBase, cameraPosition) * uThickPerM, 1.0, uThickMax);
#endif${bend > 0 ? bendChunk(bend) : ''}`,
      );
  };
  m.customProgramCacheKey = () => (bend > 0 ? `rw-arrow-bend-${bend}` : 'rw-arrow');
  return m;
}
