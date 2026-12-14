// Instanced rocks (docs/TECH.md section 10): each map rock is a small cluster, one main stone with up to
// three smaller ones around it, in mixed shapes (chunky, round, slab, tall), deformed low poly solids with
// strongly faceted shading. A cluster shares one tone (greys with a little warm, cool and green) with small
// variation per stone, and some shapes carry moss on their tops. A biome may bring its own tones and top
// colour (the Desert, play-test round 14: sandstone with sand dust on top). Stones lean partly into slopes and sink
// until their flat base is under the rendered ground, so none float on steep hillsides or cliffs.

import * as THREE from 'three';
import { heightAt, normalAt } from '../../sim/map/heightfield';
import type { MapData } from '../../sim/map/types';
import { deformPart, flatPart, mergeParts } from './geo';
import { pointHash, rnd } from './noise';
import { biomeOf, lin, ROCK_MOSS, ROCKS, type RGB } from './palette';
import { meshHeightAt } from './terrainGeometry';

/** Shape per variant: base solid, stretch (x, y, z), and whether its top is mossy. */
const SHAPES: { solid: 'dodeca' | 'icosa'; sx: number; sy: number; sz: number; moss: boolean }[] = [
  { solid: 'dodeca', sx: 1, sy: 0.72, sz: 1, moss: false },
  { solid: 'icosa', sx: 1, sy: 0.8, sz: 0.9, moss: true },
  { solid: 'dodeca', sx: 1.25, sy: 0.45, sz: 0.95, moss: false },
  { solid: 'icosa', sx: 0.8, sy: 1.15, sz: 0.75, moss: false },
  { solid: 'dodeca', sx: 1.1, sy: 0.62, sz: 0.8, moss: true },
  { solid: 'icosa', sx: 1.05, sy: 0.55, sz: 1.1, moss: false },
];
const VARIANTS = SHAPES.length;
/** Stones sink this fraction of their size into the ground. */
const SINK = 0.24;
/** Largest random tilt (radians). */
const TILT = 0.22;
/** Flat base of the unit rock (local y). */
const BASE_Y = -0.35;
/** How far (0..1) a rock's up axis leans toward the ground normal. */
const SLOPE_ALIGN = 0.6;
/** The base stays at least this far under the ground at every base vertex (m). */
const BASE_DEPTH = 0.05;
/** The main stone is drawn this much larger than the map's rock radius. */
const MAIN_SCALE = 1.12;
/** Most smaller stones around a main one. */
const MAX_SIDE = 3;

interface RockShape {
  geometry: THREE.BufferGeometry;
  /** Local (x, z) of each distinct vertex on the flat base. */
  base: Float32Array;
}

function rockShape(v: number, seed: number, mossTone: RGB): RockShape {
  const sh = SHAPES[v]!;
  const g = flatPart(sh.solid === 'dodeca' ? new THREE.DodecahedronGeometry(1, 0) : new THREE.IcosahedronGeometry(1, 0));
  deformPart(g, (p) => {
    const j = 0.74 + 0.46 * pointHash(p[0], p[1], p[2], seed);
    p[0] *= j * sh.sx;
    p[1] = Math.max(p[1] * j * sh.sy, BASE_Y);
    p[2] *= j * sh.sz;
  });
  // Faces vary in tone, the tops catch more light than the undersides, and mossy shapes go green on top.
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let f = 0; f < pos.count; f += 3) {
    a.fromBufferAttribute(pos, f);
    b.fromBufferAttribute(pos, f + 1);
    c.fromBufferAttribute(pos, f + 2);
    const y = (a.y + b.y + c.y) / 3;
    const ny = b.sub(a).cross(c.sub(a)).normalize().y;
    const v0 = (0.84 + 0.24 * rnd(f, 0, seed)) * (y > 0 ? 1.05 : 0.86) * (0.92 + 0.12 * Math.abs(ny));
    const moss = sh.moss && Math.abs(ny) > 0.7 && y > 0.1 ? Math.min(1, (Math.abs(ny) - 0.7) * 5) : 0;
    for (let k = 0; k < 3; k++) {
      // A cooler shaded foot, pale worn shoulders, and uneven moss
      // following the upper facets. Uses only the existing vertex colours.
      const h = Math.max(0, Math.min(1, (pos.getY(f + k) + 0.1) / sh.sy));
      const shade = v0 * (0.68 + 0.47 * h);
      const cover = moss * (0.3 + 0.7 * h);
      col[f * 3 + k * 3] = shade * (0.91 + h * 0.16) * (1 + (mossTone[0] * 1.3 - 1) * cover);
      col[f * 3 + k * 3 + 1] = shade * (1 + (mossTone[1] * 1.3 - 1) * cover);
      col[f * 3 + k * 3 + 2] = shade * (1.1 - h * 0.14) * (1 + (mossTone[2] * 1.3 - 1) * cover);
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));

  const seen = new Set<string>();
  const base: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > BASE_Y + 1e-4) continue;
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 1e4)},${Math.round(z * 1e4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    base.push(x, z);
  }
  return { geometry: mergeParts([g]), base: new Float32Array(base) };
}

/** One stone to place. */
interface Stone {
  x: number;
  z: number;
  size: number;
  yaw: number;
  variant: number;
  /** Tone index and brightness. */
  tone: number;
  bright: number;
}

/** Builds all rock meshes for the map. Returns an empty list when there are no rocks. */
export function buildRocks(map: MapData, material: THREE.Material): THREE.InstancedMesh[] {
  const rocks = map.rocks;
  if (rocks.length === 0) return [];
  const seed = Math.imul(map.seed, 0x6a09e667) ^ 0x2b7e;
  const biome = biomeOf(map.kind);
  const tones = biome.rocks !== undefined ? biome.rocks.map(lin) : ROCKS;
  const mossTone = biome.rockMoss !== undefined ? lin(biome.rockMoss) : ROCK_MOSS;

  // Every stone of every cluster first, so the meshes can be sized.
  const stones: Stone[] = [];
  for (let i = 0; i < rocks.length; i++) {
    const r = rocks[i]!;
    const tone = Math.floor(rnd(i, 6, seed) * tones.length);
    const bright = 0.88 + 0.2 * rnd(i, 7, seed);
    stones.push({ x: r.x, z: r.z, size: r.radius * MAIN_SCALE, yaw: r.rot, variant: Math.floor(rnd(i, 0, seed) * VARIANTS), tone, bright });
    const sides = Math.min(MAX_SIDE, Math.floor(rnd(i, 8, seed) * (r.radius > 1.4 ? 4 : 3)));
    for (let k = 0; k < sides; k++) {
      const a = r.rot + (k * Math.PI * 2) / Math.max(2, sides) + (rnd(i, 10 + k, seed) - 0.5) * 1.4;
      const d = r.radius * (0.85 + 0.5 * rnd(i, 20 + k, seed));
      const x = r.x + Math.cos(a) * d;
      const z = r.z + Math.sin(a) * d;
      if (heightAt(map, x, z) < map.waterLevel + 0.1) continue;
      stones.push({
        x,
        z,
        size: Math.max(0.28, r.radius * (0.26 + 0.26 * rnd(i, 30 + k, seed))),
        yaw: rnd(i, 40 + k, seed) * Math.PI * 2,
        variant: Math.floor(rnd(i, 50 + k, seed) * VARIANTS),
        tone: rnd(i, 60 + k, seed) < 0.8 ? tone : Math.floor(rnd(i, 70 + k, seed) * tones.length),
        bright: bright * (0.92 + 0.16 * rnd(i, 80 + k, seed)),
      });
    }
  }

  const counts = new Array<number>(VARIANTS).fill(0);
  for (const s of stones) counts[s.variant] = (counts[s.variant] ?? 0) + 1;
  const shapes: (RockShape | null)[] = counts.map((n, v) => (n > 0 ? rockShape(v, seed + v * 104729, mossTone) : null));
  const meshes = shapes.map((shape, v) => {
    if (!shape) return null;
    const mesh = new THREE.InstancedMesh(shape.geometry, material, counts[v]!);
    mesh.name = `rocks-${v}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    return mesh;
  });
  const fill = new Array<number>(VARIANTS).fill(0);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const qa = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, 'YXZ');
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const n = new THREE.Vector3();
  const w = new THREE.Vector3();
  const c = new THREE.Color();

  for (let i = 0; i < stones.length; i++) {
    const st = stones[i]!;
    const v = st.variant;
    const mesh = meshes[v]!;
    const base = shapes[v]!.base;
    const k = fill[v] ?? 0;
    fill[v] = k + 1;

    // Random tilt and yaw, then lean part way into the slope.
    e.set((rnd(i, 1, seed) - 0.5) * 2 * TILT, st.yaw, (rnd(i, 2, seed) - 0.5) * 2 * TILT);
    q.setFromEuler(e);
    const [nx, ny, nz] = normalAt(map, st.x, st.z);
    n.set(nx * SLOPE_ALIGN, 1 - SLOPE_ALIGN + ny * SLOPE_ALIGN, nz * SLOPE_ALIGN).normalize();
    q.premultiply(qa.setFromUnitVectors(up, n));

    p.set(st.x, heightAt(map, st.x, st.z) - st.size * SINK, st.z);
    s.set(st.size * (0.85 + 0.35 * rnd(i, 3, seed)), st.size * (0.8 + 0.4 * rnd(i, 4, seed)), st.size * (0.85 + 0.35 * rnd(i, 5, seed)));
    m.compose(p, q, s);

    // On steep ground the downhill edge of the base would show: sink until every base vertex is buried.
    let drop = 0;
    for (let b = 0; b < base.length; b += 2) {
      w.set(base[b]!, BASE_Y, base[b + 1]!).applyMatrix4(m);
      drop = Math.max(drop, w.y - meshHeightAt(map, w.x, w.z) + BASE_DEPTH);
    }
    if (drop > 0) {
      p.y -= drop;
      m.compose(p, q, s);
    }
    mesh.setMatrixAt(k, m);

    const tone = tones[Math.min(tones.length - 1, st.tone)]!;
    mesh.setColorAt(k, c.setRGB(tone[0] * st.bright, tone[1] * st.bright, tone[2] * st.bright));
  }

  const out: THREE.InstancedMesh[] = [];
  for (const mesh of meshes) {
    if (!mesh) continue;
    mesh.computeBoundingSphere();
    out.push(mesh);
  }
  return out;
}
