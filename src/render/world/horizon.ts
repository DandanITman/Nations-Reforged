// Distant scenery around the map, so the world does not end at a flat plain (render only, no sim).
// One flat-shaded, vertex-coloured mesh in a ring outside the map: low rolling hills near the edge and a
// broken mountain range further out, with rock and snow on the high slopes. The ring's inner rows sit
// under the outer ground, so the hills rise out of it with no seam or z-fight. One draw call.
// Its material has the strategic tint and the fog of war (past the map edge that is the explored look,
// like the outer ground), and a stronger fog of its own: an aerial haze toward the sky's horizon colour
// that grows with distance, so far ridges fade back in layers and never look like a dark wall.
//
// The ring is built along rays from the map centre: each row is a set distance past the map's rectangle,
// so the ring hugs a map of any size and shape. A biome may bring its own colours (the Desert, play-test
// round 14: sand hills and sandstone ranges with pale tops instead of snow).

import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import type { MapData } from '../../sim/map/types';
import { fbm2, rnd, valueNoise } from './noise';
import { biomeOf, GROUND, lin, type RGB } from './palette';
import { TINT_FRAGMENT, TINT_PARS, type StrategicUniform } from './strategicTint';

/** Rays around the ring. */
const SEGMENTS = 240;
/** Row distances past the map edge along each ray (m). The first and last rows sit under the outer ground. */
const ROWS = [160, 200, 245, 295, 350, 410, 480, 560, 650, 750, 860, 980, 1110, 1250, 1400, 1560, 1730, 1910, 2100, 2300];
/** Rows start this far under the outer plain (m, more than the plain's roll), so only real hills show. */
const SINK = 4;
/** Rolling hills: band (m past the edge) and height (m). They start well past the outer ground's blend band. */
const HILL_FROM = 210;
const HILL_TO = 520;
const HILL_HEIGHT = 24;
/** Mountains: band (m past the edge) and peak height (m). */
const MOUNT_FROM = 480;
const MOUNT_TO = 950;
const MOUNT_END = 1950;
const MOUNT_HEIGHT = 240;
/** Heights above the outer ground (m) where rock and snow begin. */
const ROCK_FROM = 55;
const SNOW_FROM = 175;
/** Blue colour shift of the far faces: from, to (m past the edge) and the most it shifts. */
const TINT_FROM = 160;
const TINT_TO = 1800;
const TINT_MAX = 0.3;
/** Aerial haze toward the fog colour by camera distance (m): from, to, and the most it covers. */
const HAZE_NEAR = 0;
const HAZE_FAR = 1000;
const HAZE_MAX = 0.75;

/** Vertex jitter: share of a ray step (sideways) and of a row gap (outward), so the facets do not form a quilt. */
const JITTER_SIDE = 0.4;
const JITTER_OUT = 0.3;

interface Colors {
  meadow: RGB;
  grass: RGB;
  forest: RGB;
  rock: RGB;
  rockDark: RGB;
  snow: RGB;
  haze: RGB;
}

const COLORS: Colors = {
  /** Matches the outer plain a few hundred metres out (grass muted toward the outer tone). */
  meadow: mixRGB(GROUND.grassLush, GROUND.outer, 0.3),
  grass: lin(0x7a9450),
  forest: lin(0x5a7746),
  rock: lin(0x9a8d7a),
  rockDark: lin(0x7c7267),
  snow: lin(0xedf0f2),
  haze: lin(0xaab6bc),
};

/** The ring's colours on a map kind: its biome's own, else the temperate ones. */
function colorsOf(kind: string | undefined): Colors {
  const h = biomeOf(kind).horizon;
  if (h === undefined) return COLORS;
  return { meadow: lin(h.meadow), grass: lin(h.grass), forest: lin(h.forest), rock: lin(h.rock), rockDark: lin(h.rockDark), snow: lin(h.snow), haze: lin(h.haze) };
}

const HAZE_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
  fogFactor = max(fogFactor, smoothstep(${HAZE_NEAR.toFixed(1)}, ${HAZE_FAR.toFixed(1)}, vFogDepth) * ${HAZE_MAX.toFixed(2)});
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
#endif
`;

/** Plain vertex-colour material with the strategic tint and the aerial haze (the caller adds the fog of war). */
export function makeHorizonMaterial(tint: StrategicUniform): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uStrategic = tint;
    shader.fragmentShader = (TINT_PARS + shader.fragmentShader)
      .replace('#include <tonemapping_fragment>', TINT_FRAGMENT)
      .replace('#include <fog_fragment>', HAZE_FRAGMENT);
  };
  material.customProgramCacheKey = () => 'row-horizon';
  return material;
}

/** The ring mesh for this map. `baseY` is the outer ground's height. No shadows (far outside the shadow box). */
export function buildHorizon(map: MapData, baseY: number, material: THREE.Material): THREE.Mesh {
  const width = (map.hw - 1) * map.heightRes;
  const depth = (map.hd - 1) * map.heightRes;
  const cx = width / 2;
  const cz = depth / 2;
  const seed = Math.imul(map.seed, 0x51ed270b) ^ 0x3c6ef372;
  const colors = colorsOf(map.kind);

  // Grid of ring vertices: x, y, z and distance past the edge.
  const rows = ROWS.length;
  const grid = new Float32Array(SEGMENTS * rows * 4);
  for (let a = 0; a < SEGMENTS; a++) {
    for (let r = 0; r < rows; r++) {
      const last = r === 0 || r === rows - 1;
      const k = a * rows + r;
      const side = last ? 0 : (rnd(k, 0, seed) - 0.5) * 2 * JITTER_SIDE;
      const gap = Math.min(ROWS[r]! - (ROWS[r - 1] ?? ROWS[r]!), (ROWS[r + 1] ?? ROWS[r]!) - ROWS[r]!);
      const past = ROWS[r]! + (last ? 0 : (rnd(k, 1, seed) - 0.5) * 2 * JITTER_OUT * gap);
      const ang = ((a + side) / SEGMENTS) * Math.PI * 2;
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);
      // Distance from the centre to the map's rectangle along this ray.
      const edge = Math.min(Math.abs(dx) > 1e-6 ? cx / Math.abs(dx) : Infinity, Math.abs(dz) > 1e-6 ? cz / Math.abs(dz) : Infinity);
      const x = cx + dx * (edge + past);
      const z = cz + dz * (edge + past);
      const o = (a * rows + r) * 4;
      grid[o] = x;
      grid[o + 1] = baseY - SINK + (last ? 0 : heightAt(x, z, past, seed));
      grid[o + 2] = z;
      grid[o + 3] = past;
    }
  }

  const cells = SEGMENTS * (rows - 1);
  const pos = new Float32Array(cells * 6 * 3);
  const col = new Float32Array(cells * 6 * 3);
  let v = 0;
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const tri = (i0: number, i1: number, i2: number, face: number): void => {
    const p = [i0, i1, i2];
    let hy = 0;
    let past = 0;
    for (const i of p) {
      const o = i * 4;
      pos[v * 3] = grid[o]!;
      pos[v * 3 + 1] = grid[o + 1]!;
      pos[v * 3 + 2] = grid[o + 2]!;
      hy += grid[o + 1]! / 3;
      past += grid[o + 3]! / 3;
      v++;
    }
    const b = (v - 3) * 3;
    e1.set(pos[b + 3]! - pos[b]!, pos[b + 4]! - pos[b + 1]!, pos[b + 5]! - pos[b + 2]!);
    e2.set(pos[b + 6]! - pos[b]!, pos[b + 7]! - pos[b + 1]!, pos[b + 8]! - pos[b + 2]!);
    nrm.crossVectors(e1, e2).normalize();
    if (nrm.y < 0) {
      // Keep every face pointing up (front side toward the sky).
      for (let k = 0; k < 3; k++) {
        const t = pos[b + 3 + k]!;
        pos[b + 3 + k] = pos[b + 6 + k]!;
        pos[b + 6 + k] = t;
      }
      nrm.negate();
    }
    const c = faceColor(colors, hy - (baseY - SINK), nrm.y, past, face, seed);
    for (let k = 0; k < 3; k++) {
      col[b + k * 3] = c[0];
      col[b + k * 3 + 1] = c[1];
      col[b + k * 3 + 2] = c[2];
    }
  };
  for (let a = 0; a < SEGMENTS; a++) {
    const a1 = (a + 1) % SEGMENTS;
    for (let r = 0; r < rows - 1; r++) {
      const i00 = a * rows + r;
      const i01 = a * rows + r + 1;
      const i10 = a1 * rows + r;
      const i11 = a1 * rows + r + 1;
      const face = (a * rows + r) * 2;
      // Alternate the diagonal, so ridges do not all run one way.
      if ((a + r) % 2 === 0) {
        tri(i00, i10, i11, face);
        tri(i00, i11, i01, face + 1);
      } else {
        tri(i00, i10, i01, face);
        tri(i10, i11, i01, face + 1);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'horizon';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

/** Height (m) above the sunk base at (x, z), `past` metres past the map edge. */
function heightAt(x: number, z: number, past: number, seed: number): number {
  // Rolling hills near the edge, easing off where the mountains start.
  const hillBand = smoothstep(HILL_FROM, HILL_TO, past) * (1 - 0.4 * smoothstep(MOUNT_FROM, MOUNT_TO, past));
  const hills = HILL_HEIGHT * hillBand * (0.25 + 0.75 * fbm2(x / 140, z / 140, seed));

  // Mountains: ridged noise, gated so the range breaks into massifs with low passes between them.
  const gate = smoothstep(0.3, 0.68, valueNoise(x / 700, z / 700, seed ^ 0x2b1));
  const ridge = 1 - Math.abs(2 * fbm2(x / 230, z / 230, seed ^ 0x77) - 1);
  const band = smoothstep(MOUNT_FROM, MOUNT_TO, past) * (1 - smoothstep(MOUNT_END, ROWS[ROWS.length - 1]!, past));
  const mount = MOUNT_HEIGHT * band * (0.18 + 0.82 * gate) * (0.25 + 0.75 * ridge * ridge);
  return hills + mount;
}

const out: [number, number, number] = [0, 0, 0];

/** Face colour (of the ring's colours) by height above the base (m), upward normal, distance past the edge and a face id. */
function faceColor(colors: Colors, h: number, ny: number, past: number, face: number, seed: number): RGB {
  const jitter = 0.94 + 0.12 * valueNoise(face * 0.37, 0.5, seed);
  const steep = smoothstep(0.86, 0.66, ny);
  // Ground: meadow near the map, greener hills, darker forest on middling slopes.
  let c = mixRGB(colors.meadow, colors.grass, 0.5 * smoothstep(2, 22, h));
  c = mixRGB(c, colors.forest, smoothstep(16, 45, h) * (0.3 + 0.4 * valueNoise(face * 0.11, 3.3, seed)));
  // Rock on high ground and steep faces.
  const rock = mixRGB(colors.rock, colors.rockDark, valueNoise(face * 0.23, 7.7, seed));
  c = mixRGB(c, rock, Math.max(smoothstep(ROCK_FROM - 15, ROCK_FROM + 25, h), steep * smoothstep(20, 50, h)));
  // Snow caps on the highest, flatter faces.
  c = mixRGB(c, colors.snow, smoothstep(SNOW_FROM, SNOW_FROM + 25, h) * smoothstep(0.55, 0.75, ny));
  const haze = smoothstep(TINT_FROM, TINT_TO, past) * TINT_MAX;
  out[0] = (c[0] + (colors.haze[0] - c[0]) * haze) * jitter;
  out[1] = (c[1] + (colors.haze[1] - c[1]) * haze) * jitter;
  out[2] = (c[2] + (colors.haze[2] - c[2]) * haze) * jitter;
  return out;
}

/** Linear blend of two colours (build time only). */
function mixRGB(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
