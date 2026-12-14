// Deposit looks (play-test round 1, TECH 32): each kind reads by colour, clusters are big enough, ground
// beds drape the ground with the fog patch, rocks under a mine the viewer may see are hidden, war-map
// markers show for explored deposits in the mine owner's colour, and a frame allocates nothing. Runs
// three.js without a GPU, with a stand-in vision.

import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FREE, type DepositMarks } from '../../src/render/territory/depositMarks';
import { TerritoryView } from '../../src/render/territory/TerritoryView';
import { pointInRect } from '../../src/sim/cities/geometry';
import { heightAt } from '../../src/sim/map/heightfield';
import type { Deposit, MapData } from '../../src/sim/map/types';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addBuilding } from '../sim/depositFixtures';
import { flatMap, PLAYERS } from '../sim/helpers';

/** A map with gentle hills and the given deposits. */
function hillMap(deposits: Deposit[]): MapData {
  const map = flatMap(400);
  for (let i = 0; i < map.heights.length; i++) {
    const x = (i % map.hw) * map.heightRes;
    const z = Math.floor(i / map.hw) * map.heightRes;
    map.heights[i] = 6 + Math.sin(x * 0.05) * 1.2 + Math.cos(z * 0.04) * 1.0;
  }
  map.deposits.push(...deposits);
  return map;
}

const STONE: Deposit = { id: 1, kind: 'stone', x: 100, z: 100, radius: 6 };
const METAL: Deposit = { id: 2, kind: 'metal', x: 220, z: 100, radius: 5 };
const GOLD: Deposit = { id: 3, kind: 'gold', x: 300, z: 300, radius: 9 };
const OIL: Deposit = { id: 4, kind: 'oil', x: 100, z: 300, radius: 6 };

interface StandIn {
  explored: Set<number>;
  seen: Set<Building>;
  bump: () => void;
}

/** Player 0 has explored the deposits whose x is in `explored` and has seen the enemy buildings in `seen`. */
function standIn(world: World): StandIn {
  let version = 1;
  const st: StandIn = { explored: new Set(), seen: new Set(), bump: () => version++ };
  Object.assign(world.vision, {
    explored: (p: number, x: number) => p !== 0 || st.explored.has(Math.round(x)),
    visible: () => true,
    buildingSeen: (p: number, b: Building) => p !== 0 || b.owner === 0 || st.seen.has(b),
    version: () => version,
  });
  return st;
}

function setup(deposits: Deposit[]): { world: World; scene: THREE.Scene; view: TerritoryView; vis: StandIn } {
  const world = new World(hillMap(deposits), { players: PLAYERS, seed: 4 });
  const vis = standIn(world);
  const scene = new THREE.Scene();
  const view = new TerritoryView(scene, world);
  return { world, scene, view, vis };
}

/** Face colours (linear) of the rocks mesh. */
function faces(scene: THREE.Scene): [number, number, number][] {
  const rocks = scene.getObjectByName('deposits') as THREE.Mesh;
  const c = rocks.geometry.getAttribute('color');
  const out: [number, number, number][] = [];
  for (let i = 0; i < c.count; i += 3) out.push([c.getX(i), c.getY(i), c.getZ(i)]);
  return out;
}

const lum = (c: [number, number, number]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

describe('deposit looks', () => {
  it('stone is pale and grey', () => {
    const { scene, view } = setup([STONE]);
    const f = faces(scene);
    const mean = f.reduce((s, c) => s + lum(c), 0) / f.length;
    expect(mean).toBeGreaterThan(0.45);
    for (const c of f) {
      const mx = Math.max(...c);
      expect((mx - Math.min(...c)) / mx).toBeLessThan(0.2);
    }
    view.dispose();
  });

  it('metal is dark host rock with copper veins and crystals', () => {
    const { scene, view } = setup([METAL]);
    const f = faces(scene);
    const copper = f.filter((c) => c[0] > 2 * c[1] && c[0] > 4 * c[2]);
    expect(copper.length / f.length).toBeGreaterThanOrEqual(0.15);
    const host = f.filter((c) => !(c[0] > 2 * c[1] && c[0] > 4 * c[2])).map(lum).sort((a, b) => a - b);
    expect(host[Math.floor(host.length / 2)]!).toBeLessThan(0.1);
    view.dispose();
  });

  it('gold has bright yellow veins and nuggets', () => {
    const { scene, view } = setup([GOLD]);
    const f = faces(scene);
    const bright = f.filter((c) => c[0] > 0.7 && c[1] > 0.35 && c[2] < 0.1);
    expect(bright.length / f.length).toBeGreaterThanOrEqual(0.2);
    view.dispose();
  });

  it('builds at least 12 rocks per deposit of 5 m or more', () => {
    const { view } = setup([STONE, METAL, GOLD]);
    const counts = view.depositMeshes.rockCount;
    for (let i = 0; i < 3; i++) expect(counts[i]!).toBeGreaterThanOrEqual(12);
    view.dispose();
  });
});

describe('deposit beds', () => {
  it('drapes one bed per mine deposit on the ground, with a polygon offset and the ground fog', () => {
    const deposits = [STONE, METAL, GOLD, OIL];
    const { world, scene, view } = setup(deposits);
    const beds = scene.getObjectByName('deposit-beds') as THREE.Mesh;
    const p = beds.geometry.getAttribute('position');
    // 20 segments of 5 triangles each per stone, metal and gold deposit.
    expect(p.count).toBe(3 * 20 * 5 * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const d = deposits.slice(0, 3).map((dd) => ({ dd, dist: Math.hypot(x - dd.x, z - dd.z) })).sort((a, b) => a.dist - b.dist)[0]!;
      expect(d.dist).toBeLessThan(d.dd.radius + 1.6);
      const lift = p.getY(i) - heightAt(world.map, x, z);
      expect(lift).toBeGreaterThan(0.03);
      expect(lift).toBeLessThan(0.15);
    }
    const mat = beds.material as THREE.MeshLambertMaterial;
    expect(mat.polygonOffset).toBe(true);
    expect(mat.customProgramCacheKey()).toContain('row-ground');
    view.dispose();
  });
});

/** Rock pieces drawn now: their first vertex is in the index buffer's draw range. */
function drawnPieces(view: TerritoryView, scene: THREE.Scene): number[] {
  const rocks = scene.getObjectByName('deposits') as THREE.Mesh;
  const idx = rocks.geometry.index!.array as Uint32Array;
  const drawn = new Set<number>();
  for (let i = 0; i < rocks.geometry.drawRange.count && i < idx.length; i++) drawn.add(idx[i]!);
  const pieces = view.depositMeshes.pieces;
  const out: number[] = [];
  for (let i = 0; i < pieces.count; i++) if (drawn.has(pieces.pieceRange(i)[0])) out.push(i);
  return out;
}

describe('rocks under mines', () => {
  it('hides the rocks under an own mine or a seen enemy one, not under an unseen enemy mine', () => {
    const { world, scene, view, vis } = setup([STONE, GOLD]);
    view.update(0.6, 0);
    const all = view.depositVerticesDrawn;
    expect(all).toBeGreaterThan(0);
    const own = addBuilding(world, 'mine', STONE.x, STONE.z, 0, 'site');
    view.update(0.6, 0);
    const afterOwn = view.depositVerticesDrawn;
    expect(afterOwn).toBeLessThan(all);
    const pieces = view.depositMeshes.pieces;
    for (const i of drawnPieces(view, scene)) {
      expect(pointInRect(pieces.pieceX(i), pieces.pieceZ(i), own.x, own.z, own.w / 2, own.d / 2, own.rot)).toBe(false);
    }
    const enemy = addBuilding(world, 'mine', GOLD.x, GOLD.z, 1);
    view.update(0.6, 0);
    expect(view.depositVerticesDrawn).toBe(afterOwn);
    vis.seen.add(enemy);
    view.update(0.6, 0);
    expect(view.depositVerticesDrawn).toBeLessThan(afterOwn);
    own.state = 'razed';
    enemy.state = 'razed';
    view.update(0.6, 0);
    expect(view.depositVerticesDrawn).toBe(all);
    view.dispose();
  });
});

/** Instance colour (iData rgb) of instance i. */
function instanceColor(mesh: THREE.Mesh, i: number): [number, number, number] {
  const a = mesh.geometry.getAttribute('iData').array as Float32Array;
  return [a[i * 4]!, a[i * 4 + 1]!, a[i * 4 + 2]!];
}

describe('war-map deposit markers', () => {
  it('keeps unchanged marker buffers on the GPU and refreshes on fog and zoom changes', () => {
    const { world, scene, view, vis } = setup([STONE, METAL, GOLD]);
    vis.explored.add(STONE.x);
    vis.bump();
    view.update(1 / 60, 1);
    const base = scene.getObjectByName('deposits:marker-base') as THREE.InstancedMesh;
    const version = base.instanceMatrix.version;
    expect(base.count).toBe(1);
    view.update(1 / 60, 1);
    expect(base.instanceMatrix.version).toBe(version);
    view.update(0.6, 1);
    expect(base.instanceMatrix.version).toBe(version);
    vis.explored.add(GOLD.x);
    vis.bump();
    view.update(1 / 60, 1);
    expect(base.count).toBe(2);
    expect(base.instanceMatrix.version).toBeGreaterThan(version);
    view.update(1 / 60, 0);
    expect(view.markerDrawCalls).toBe(0);
    expect(base.count).toBe(0);
    addBuilding(world, 'mine', STONE.x, STONE.z, 0);
    view.update(0.6, 0);
    view.update(1 / 60, 1);
    expect(base.count).toBe(2);
    const blue = new THREE.Color().setHex(PLAYERS[0]!.color);
    expect(instanceColor(base, 0)[0]).toBeCloseTo(blue.r, 5);
    view.dispose();
  });

  it('show for explored mine deposits in strategic zoom, in the seen mine owner colour', () => {
    const { world, scene, view, vis } = setup([STONE, METAL, GOLD, OIL]);
    vis.explored.add(STONE.x).add(GOLD.x).add(OIL.x);
    vis.bump();
    view.update(1 / 60, 0);
    expect(view.markersDrawn).toBe(0);
    view.update(1 / 60, 1);
    expect(view.markersDrawn).toBe(2);
    expect(view.markerDrawCalls).toBeLessThanOrEqual(4);
    const base = scene.getObjectByName('deposits:marker-base') as THREE.Mesh;
    const free = instanceColor(base, 0);
    for (let k = 0; k < 3; k++) expect(free[k]).toBeCloseTo(FREE[k]!, 5);
    addBuilding(world, 'mine', STONE.x, STONE.z, 0);
    view.update(0.6, 1);
    const blue = new THREE.Color().setHex(PLAYERS[0]!.color);
    const c = instanceColor(scene.getObjectByName('deposits:marker-base') as THREE.Mesh, 0);
    expect(c[0]).toBeCloseTo(blue.r, 5);
    expect(c[1]).toBeCloseTo(blue.g, 5);
    expect(c[2]).toBeCloseTo(blue.b, 5);
    // An enemy mine the viewer has not seen leaves the plate free.
    addBuilding(world, 'mine', GOLD.x, GOLD.z, 1);
    view.update(0.6, 1);
    const g = instanceColor(scene.getObjectByName('deposits:marker-base') as THREE.Mesh, 1);
    for (let k = 0; k < 3; k++) expect(g[k]).toBeCloseTo(FREE[k]!, 5);
    view.dispose();
  });

  it('the markers and the mine scan allocate nothing once warm', async () => {
    const { world, scene, view, vis } = setup([STONE, METAL, GOLD]);
    vis.explored.add(STONE.x).add(METAL.x).add(GOLD.x);
    vis.bump();
    addBuilding(world, 'mine', METAL.x, METAL.z, 0);
    for (let i = 0; i < 400; i++) view.update(1 / 60, (i % 200) / 199);
    const before = new Map<string, THREE.Object3D>();
    scene.traverse((o) => before.set(o.name, o));
    const buffers = new Map<string, unknown>();
    for (const [name, o] of before) if (o instanceof THREE.Mesh) buffers.set(name, o.geometry.getAttribute('position').array);
    // The border uniforms box a number every frame (time), so measure the deposit parts on their own.
    const inner = view as unknown as { marks: DepositMarks; hideUnderMines(): void };
    const frame = (st: number): void => {
      inner.marks.sync(st, 1 / 60);
      inner.hideUnderMines();
    };
    const gc = exposeGc();
    const frames = 10_000;
    const drawFrames = (st: number): void => {
      for (let i = 0; i < frames; i++) frame(st);
    };
    const zooms = [0, 0.4, 1];
    // Warm the same call site with both integer and fractional zooms before sampling. Starting
    // with only 0 lets V8 specialize for integers, then recompile inside the first 0.4 sample.
    // A busy runner can still be compiling after 20,000 calls to the fast hidden-marker path.
    for (let pass = 0; pass < 8; pass++) {
      for (const st of zooms) drawFrames(st);
      // Yield between batches so background optimization can finish before measuring heap use.
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
    for (const st of zooms) {
      drawFrames(st);
      drawFrames(st);
      let perFrame = Infinity;
      for (let run = 0; run < 3; run++) {
        gc?.();
        // Re-enter the render loop after GC before measuring the next 10,000 steady-state frames.
        for (let i = 0; i < 1000; i++) frame(st);
        const h0 = process.memoryUsage().heapUsed;
        drawFrames(st);
        perFrame = Math.min(perFrame, (process.memoryUsage().heapUsed - h0) / frames);
      }
      if (gc !== null) expect(perFrame, `strategic ${st}`).toBeLessThan(8);
    }
    expect(view.markersDrawn).toBe(3);
    const after = new Map<string, THREE.Object3D>();
    scene.traverse((o) => after.set(o.name, o));
    for (const [name, o] of before) expect(after.get(name)).toBe(o);
    for (const [name, a] of buffers) expect((after.get(name) as THREE.Mesh).geometry.getAttribute('position').array).toBe(a);
    view.dispose();
  });
});

/** The V8 garbage collector, when it can be exposed in this process. */
function exposeGc(): (() => void) | null {
  try {
    setFlagsFromString('--expose-gc');
    const gc: unknown = runInNewContext('gc');
    return typeof gc === 'function' ? (gc as () => void) : null;
  } catch {
    return null;
  }
}
