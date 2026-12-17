import { viewerOf } from '../../game/viewer';
// Trade roads on the terrain (docs/TECH.md 33, trade roads; GDD 6.4). Each road the sim keeps
// (sim/economy/roads.ts) is a dirt ribbon draped on the ground along the exact path its caravan walks:
// 2 m wide and faint as a fresh trail, 4 m and solid as a full road, with soft side edges and two darker
// wheel ruts once it is well worn. Lit like the ground (Lambert), it shares the ground's fog of war and
// receives shadows. A road mesh is rebuilt only when its sim version changes (a wear step or a new line);
// a removed route's road fades through its material opacity. While the first caravan lays the road
// (Rise of Nations style), the shader shows only the laid lengths from each end (aArc against uLaid),
// so the trail grows behind the caravan with a soft head and no rebuilds. In strategic zoom the shader widens and
// lifts the ribbons so they read as thin lines on the war map.

import * as THREE from 'three';
import type { Vec2 } from '../../core/math';
import { footX, footZ } from '../../sim/cities/geometry';
import { cityfortOrder } from '../../sim/cities/urban';
import { ROAD } from '../../data/roads';
import { roadLaid, roadLength, roadShown, roadWear, tradeRoads, type TradeRoad } from '../../sim/economy/roads';
import { surfaceAt } from '../../sim/map/heightfield';
import type { MapData } from '../../sim/map/types';
import type { World } from '../../sim/World';
import { applyGroundFog, groundUniformsFor, type GroundUniforms } from '../fog/groundShader';
import { lin } from '../world/palette';

/** Cross-section: offsets as a share of the half width, alpha share and rut share at each (ruts at 0.42). */
const SIDES = [-1, -0.62, -0.52, -0.42, -0.32, 0, 0.32, 0.42, 0.52, 0.62, 1] as const;
const ALPHAS = [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0] as const;
const RUTS = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0] as const;
/** The road fades in over this many meters at each end (soft ends at the doors). */
const END_FADE = 3;
/** Sharp corners: the miter is at most this many times the half width. */
const MITER_MAX = 1.8;
/** The head of a road being laid fades in over this many meters behind the caravan. */
const LAY_HEAD = 4;
/** uLaid value that shows a whole road (any length). */
const ALL_LAID = 1e6;

const DIRT = lin(ROAD.color);
const RUT = lin(ROAD.rut);

const smooth01 = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Ribbon geometry for a road along `points` at `wear` (0..1), draped on the map surface. Attributes:
 * position, color (rgba, linear), normal, aSide (the side offset in meters, for the strategic widening),
 * aArc (meters along the road from its first point, for laying).
 * Null with fewer than 2 distinct points.
 */
export function buildRoadGeometry(map: MapData, points: readonly Vec2[], wear: number): THREE.BufferGeometry | null {
  // Rows along the road: every corner plus points at most ROAD.maxSeg apart on each segment.
  const xs: number[] = [];
  const zs: number[] = [];
  const tx: number[] = [];
  const tz: number[] = [];
  const miter: number[] = [];
  const n = points.length;
  for (let i = 0; i + 1 < n; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-3) continue;
    const ux = dx / len;
    const uz = dz / len;
    const k = Math.max(1, Math.ceil(len / ROAD.maxSeg));
    for (let s = 0; s < k; s++) {
      if (s === 0 && xs.length > 0) {
        // A corner: the tangent halves the turn and the side reaches out to keep the width.
        const j = xs.length - 1;
        if (Math.abs(xs[j]! - a.x) < 0.01 && Math.abs(zs[j]! - a.z) < 0.01) {
          let mx = tx[j]! + ux;
          let mz = tz[j]! + uz;
          const ml = Math.hypot(mx, mz);
          if (ml > 1e-6) {
            mx /= ml;
            mz /= ml;
            const cos = mx * ux + mz * uz;
            tx[j] = mx;
            tz[j] = mz;
            miter[j] = Math.min(MITER_MAX, 1 / Math.max(1e-3, cos));
          }
          continue;
        }
      }
      xs.push(a.x + (dx * s) / k);
      zs.push(a.z + (dz * s) / k);
      tx.push(ux);
      tz.push(uz);
      miter.push(1);
    }
    xs.push(b.x);
    zs.push(b.z);
    tx.push(ux);
    tz.push(uz);
    miter.push(1);
  }
  const rows = xs.length;
  if (rows < 2) return null;
  // Arc length for the soft ends.
  const arc = new Float32Array(rows);
  for (let r = 1; r < rows; r++) arc[r] = arc[r - 1]! + Math.hypot(xs[r]! - xs[r - 1]!, zs[r]! - zs[r - 1]!);
  const total = arc[rows - 1]!;

  const w = Math.min(1, Math.max(0, wear));
  const half = (ROAD.trailWidth + (ROAD.fullWidth - ROAD.trailWidth) * w) / 2;
  const mid = ROAD.trailAlpha + (ROAD.fullAlpha - ROAD.trailAlpha) * w;
  const rut = smooth01(ROAD.rutFrom, 1, w) * 0.75;
  const C = SIDES.length;
  const pos = new Float32Array(rows * C * 3);
  const col = new Float32Array(rows * C * 4);
  const side = new Float32Array(rows * C * 2);
  const arcAt = new Float32Array(rows * C);
  for (let r = 0; r < rows; r++) {
    const nx = -tz[r]!;
    const nz = tx[r]!;
    const ends = Math.min(1, arc[r]! / END_FADE, (total - arc[r]!) / END_FADE);
    const reach = half * miter[r]!;
    for (let k = 0; k < C; k++) {
      const v = r * C + k;
      const ox = nx * SIDES[k] * reach;
      const oz = nz * SIDES[k] * reach;
      const x = xs[r]! + ox;
      const z = zs[r]! + oz;
      pos[v * 3] = x;
      pos[v * 3 + 1] = surfaceAt(map, x, z);
      pos[v * 3 + 2] = z;
      side[v * 2] = ox;
      side[v * 2 + 1] = oz;
      arcAt[v] = arc[r]!;
      const m = RUTS[k] * rut;
      col[v * 4] = DIRT[0] + (RUT[0] - DIRT[0]) * m;
      col[v * 4 + 1] = DIRT[1] + (RUT[1] - DIRT[1]) * m;
      col[v * 4 + 2] = DIRT[2] + (RUT[2] - DIRT[2]) * m;
      col[v * 4 + 3] = ALPHAS[k] * mid * Math.max(0, ends);
    }
  }
  const quads = (rows - 1) * (C - 1);
  const index = rows * C > 65535 ? new Uint32Array(quads * 6) : new Uint16Array(quads * 6);
  let q = 0;
  for (let r = 0; r + 1 < rows; r++) {
    const a = r * C;
    const b = a + C;
    // Counter-clockwise seen from above, so the ribbon faces up (front faces only are drawn).
    for (let k = 0; k + 1 < C; k++) {
      index[q++] = a + k;
      index[q++] = b + k + 1;
      index[q++] = b + k;
      index[q++] = a + k;
      index[q++] = a + k + 1;
      index[q++] = b + k + 1;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  g.setAttribute('aSide', new THREE.BufferAttribute(side, 2));
  g.setAttribute('aArc', new THREE.BufferAttribute(arcAt, 1));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeVertexNormals();
  return g;
}

/** Strategic widening and lift, shared by every road material. */
interface RoadUniforms {
  uRoadWiden: THREE.IUniform<number>;
  uRoadLift: THREE.IUniform<number>;
}

/** Laid lengths of one road: x from the first point, y from the last, z the road's length (m). */
type LaidUniform = THREE.IUniform<THREE.Vector3>;

/** A road material: lit dirt with vertex alpha, widened and lifted in strategic zoom, in the ground's fog. */
function roadMaterial(u: RoadUniforms, laid: LaidUniform, ground: GroundUniforms): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uRoadWiden = u.uRoadWiden;
    shader.uniforms.uRoadLift = u.uRoadLift;
    shader.uniforms.uLaid = laid;
    shader.vertexShader =
      'uniform float uRoadWiden;\nuniform float uRoadLift;\nattribute vec2 aSide;\nattribute float aArc;\nvarying float vArc;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ntransformed.xz += aSide * uRoadWiden;\ntransformed.y += uRoadLift;\nvArc = aArc;',
      );
    // Only the laid lengths show: from the first point up to uLaid.x, and the last uLaid.y meters.
    shader.fragmentShader =
      'uniform vec3 uLaid;\nvarying float vArc;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
diffuseColor.a *= max(1.0 - smoothstep(uLaid.x - ${LAY_HEAD.toFixed(1)}, uLaid.x, vArc),
  smoothstep(uLaid.z - uLaid.y, uLaid.z - uLaid.y + ${LAY_HEAD.toFixed(1)}, vArc));`,
      );
  };
  m.customProgramCacheKey = () => 'row-road';
  applyGroundFog(m, ground);
  return m;
}

interface RoadMesh {
  road: TradeRoad;
  mesh: THREE.Mesh;
  laid: LaidUniform;
  version: number;
  /** Frame stamp of the last sync that found the road shown. */
  seen: number;
}

/** Draws the sim's trade roads. Owned by TerritoryView. */
export class RoadView {
  private readonly world: World;
  private readonly group = new THREE.Group();
  private readonly uniforms: RoadUniforms = { uRoadWiden: { value: 0 }, uRoadLift: { value: ROAD.lift } };
  private readonly ground: GroundUniforms;
  private readonly meshes: RoadMesh[] = [];
  private readonly streets: THREE.Mesh[] = [];
  private readonly cityPlayer?: number;
  private streetVersion = '';
  private frame = 0;
  /** Road mesh builds so far (tests and debug). */
  builds = 0;

  constructor(parent: THREE.Object3D, scene: THREE.Scene, world: World) {
    this.world = world;
    const viewer = viewerOf(world);
    if (world.players[viewer]?.nation === 'kievan_rus') this.cityPlayer = viewer;
    this.group.name = 'trade-roads';
    this.ground = groundUniformsFor(scene);
    parent.add(this.group);
  }

  /** Match the meshes to the sim's roads; widen and lift with strategicT (0..1). */
  update(strategicT: number): void {
    const st = Math.min(1, Math.max(0, strategicT));
    this.uniforms.uRoadWiden.value = (ROAD.strategicWiden - 1) * st;
    this.uniforms.uRoadLift.value = ROAD.lift + ROAD.strategicLift * st;
    if (this.cityPlayer !== undefined) this.updateStreets(this.cityPlayer);
    const stamp = ++this.frame;
    const roads = tradeRoads(this.world);
    const list = this.meshes;
    for (let i = 0; i < roads.length; i++) {
      const road = roads[i]!;
      if (!roadShown(road)) continue;
      let rm: RoadMesh | undefined;
      for (let k = 0; k < list.length; k++) {
        if (list[k]!.road === road) {
          rm = list[k];
          break;
        }
      }
      if (rm === undefined) {
        const laid: LaidUniform = { value: new THREE.Vector3() };
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), roadMaterial(this.uniforms, laid, this.ground));
        mesh.name = 'trade-road';
        mesh.frustumCulled = false;
        mesh.matrixAutoUpdate = false;
        mesh.receiveShadow = true;
        mesh.renderOrder = 1;
        this.group.add(mesh);
        rm = { road, mesh, laid, version: -1, seen: 0 };
        list.push(rm);
      }
      rm.seen = stamp;
      if (rm.version !== road.version) {
        rm.version = road.version;
        rm.mesh.geometry.dispose();
        rm.mesh.geometry = buildRoadGeometry(this.world.map, road.points, roadWear(road)) ?? new THREE.BufferGeometry();
        this.builds++;
      }
      // The laid lengths: everything once laid in full, else the first caravan's progress from each end.
      if (roadLaid(road)) rm.laid.value.set(ALL_LAID, 0, 0);
      else rm.laid.value.set(road.laidA, road.laidB, roadLength(road));
      const mat = rm.mesh.material as THREE.MeshLambertMaterial;
      mat.opacity = Math.min(1, Math.max(0, road.fade));
    }
    // Roads gone from the sim (faded out, or never shown again) lose their meshes.
    for (let k = list.length - 1; k >= 0; k--) {
      const rm = list[k]!;
      if (rm.seen === stamp) continue;
      this.drop(rm);
      list.splice(k, 1);
    }
  }

  /** The four avenues left clear by squareSite. Draw them only on our own dry ground,
   * ending a street at a blocked wall segment rather than painting a path through it. */
  private updateStreets(owner: number): void {
    const { map, territory, buildings } = this.world;
    const nav = map.nav;
    const version = nav.version + '/' + territory.version + '/' + buildings.length;
    if (this.streetVersion === version) return;
    this.streetVersion = version;
    this.clearStreets();
    for (const city of this.world.cities) {
      if (city.owner !== owner || city.ruined) continue;
      const hall = this.world.getBuilding(city.townHall);
      if (!hall) continue;
      let reach = 14;
      for (const b of buildings) {
        if (b.city === city.id && cityfortOrder(this.world, owner, b.type)) reach = Math.max(reach, Math.hypot(b.x - hall.x, b.z - hall.z) + 5);
      }
      for (let i = 0; i < 4; ++i) {
        const face = hall.rot + i * Math.PI / 2;
        const local = (u: number, v: number) => ({ x: footX(hall.x, face, u, v), z: footZ(hall.z, face, u, v) });
        const points: Vec2[] = [local(0, 5)];
        for (let v = 7; v <= reach; ++v) {
          const p = local(0, v);
          if (!nav.speed[nav.index(nav.cellX(p.x), nav.cellZ(p.z))]) break;
          points.push(p);
        }
        const geometry = buildRoadGeometry(map, points, 0.94);
        if (!geometry) continue;
        const mesh = new THREE.Mesh(geometry, roadMaterial(this.uniforms, { value: new THREE.Vector3(ALL_LAID, 0, 0) }, this.ground));
        mesh.name = 'cityfort-avenue';
        mesh.receiveShadow = true;
        mesh.renderOrder = 1;
        this.group.add(mesh);
        this.streets.push(mesh);
      }
    }
  }

  private clearStreets(): void {
    for (const mesh of this.streets) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.streets.length = 0;
  }

  private drop(rm: RoadMesh): void {
    rm.mesh.removeFromParent();
    rm.mesh.geometry.dispose();
    (rm.mesh.material as THREE.Material).dispose();
  }

  dispose(): void {
    this.clearStreets();
    for (const rm of this.meshes) this.drop(rm);
    this.meshes.length = 0;
    this.group.removeFromParent();
  }

  /** Road meshes drawn now (tests and debug). */
  get count(): number {
    return this.meshes.length;
  }

  /** The mesh drawing `road`, if any (tests and debug). */
  meshOf(road: TradeRoad): THREE.Mesh | undefined {
    for (const rm of this.meshes) if (rm.road === road) return rm.mesh;
    return undefined;
  }
}
