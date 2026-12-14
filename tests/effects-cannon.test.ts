// Heavy shot (play-test round 8): physics chunks on the heightfield, ground marks, shot shadows, wall
// scars, the heavy shot recipes and their wiring in Effects, the harder death push for round shot, and
// (with PERF=1) the CPU cost of a cannon barrage on a walled town.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { BUILDINGS, type BuildingTypeId } from '../src/data/buildings';
import type { WallMaterial } from '../src/data/forts';
import { UNIT_TYPES } from '../src/data/units';
import { CHUNK_SINK, CHUNK_STEP, Chunks, SHAPE_BLOCK, SHAPE_LUMP, type ChunkKind } from '../src/render/effects/Chunks';
import { CRATER_CAP, CRATER_FADE, CRATER_HOLD, Craters, MARK_CRATER, ShotShadows } from '../src/render/effects/Craters';
import { DECAL_VERTS } from '../src/render/effects/GroundDecals';
import { CHUNK_CAP, damageLevel, HeavyEffects, HIT_BALL, HIT_SKIP } from '../src/render/effects/HeavyEffects';
import { Puffs } from '../src/render/effects/Puffs';
import { ballRadius, RoundShot, viewScale } from '../src/render/effects/RoundShot';
import { StreakLayer } from '../src/render/effects/StreakLayer';
import { SCAR_CAP, Scars } from '../src/render/effects/Scars';
import { combatSetFor } from '../src/render/units/anim/combatSet';
import { buildVisual } from '../src/render/units/build';
import { deathPush, PUSH_MAX, Ragdoll } from '../src/render/units/ragdoll/Ragdoll';
import { BONES_SIZE, POSE_SIZE, solvePose } from '../src/render/units/rig';
import { VISUALS } from '../src/render/units/visuals';
import { heightAt } from '../src/sim/map/heightfield';
import { TerrainKind, type MapData } from '../src/sim/map/types';
import { structureDefaults } from '../src/sim/structures';
import type { Building, Projectile, Squad } from '../src/sim/types';
import { World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

const BLOCK: ChunkKind = { shape: SHAPE_BLOCK, sx: 0.3, sy: 0.2, sz: 0.25, sizeJitter: 0, r: 0.4, g: 0.4, b: 0.4, shade: 0, spin: 6, rest: 10 };
const LUMP: ChunkKind = { ...BLOCK, shape: SHAPE_LUMP };

/** A map whose ground rises 0.5 m per meter toward +x (a steep slope). */
function slopeMap(size = 200): MapData {
  const map = flatMap(size);
  for (let iz = 0; iz < map.hd; iz++) for (let ix = 0; ix < map.hw; ix++) map.heights[iz * map.hw + ix] = 5 + ix * map.heightRes * 0.5;
  return map;
}

/** Run `chunks` for `seconds` at 60 frames per second. */
function run(chunks: Chunks, seconds: number): void {
  const n = Math.round(seconds * 60);
  for (let i = 0; i < n; i++) chunks.update(1 / 60);
}

interface Opts {
  material?: WallMaterial;
  w?: number;
  d?: number;
  height?: number;
  share?: number;
}

/** A finished structure (wall pieces get fort info in `material`). */
function structure(world: World, type: BuildingTypeId, x: number, z: number, o: Opts = {}): Building {
  const def = BUILDINGS[type];
  const piece = def.kind === 'piece';
  const max = piece ? 1000 : def.integrity;
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner: 0,
    city: -1,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: def.buildTime,
    integrity: max * (o.share ?? 1),
    maxIntegrity: max,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
  };
  if (o.w !== undefined) b.w = o.w;
  if (o.d !== undefined) b.d = o.d;
  if (piece) {
    b.fort = { ring: 1, layout: 'tight', era: 1, material: o.material ?? 'stone', buildTime: 100, paid: {}, weapon: null, height: o.height ?? 6 };
  }
  world.addBuilding(b);
  return b;
}

const ball = (id: number, x: number, y: number, z: number): Projectile => ({ id, kind: 'roundshot', owner: 0, shooter: 1, x, y, z, px: x - 8, py: y, pz: z, vx: 160, vy: 0, vz: 0, building: -1 });

describe('physics chunks', () => {
  it('fall, bounce on the ground, come to rest on it, lie a while, sink and go', () => {
    const map = flatMap(200);
    const chunks = new Chunks(new THREE.Scene(), 16, map, new Rng(3));
    chunks.emit(BLOCK, 100, 12, 100, 3, 2, 0);
    let minY = Infinity;
    for (let i = 0; i < 240; i++) {
      chunks.update(1 / 60);
      minY = Math.min(minY, chunks.positionOf(0).y);
    }
    const p = chunks.positionOf(0);
    expect(p.resting).toBe(true);
    expect(p.bounces).toBeGreaterThanOrEqual(1);
    expect(p.bounces).toBeLessThanOrEqual(3);
    // Never through the ground (it beds in a little at rest).
    expect(minY).toBeGreaterThan(5);
    expect(p.y).toBeLessThan(5.3);
    expect(p.x).toBeGreaterThan(101);
    // Lies its rest time (10 s, +-20 percent), then sinks and is gone.
    run(chunks, 7.5);
    expect(chunks.count).toBe(1);
    run(chunks, 12 + CHUNK_SINK + 0.1);
    expect(chunks.count).toBe(0);
  });

  it('the slope turns the bounce: a chunk dropped on a hillside goes downhill', () => {
    const map = slopeMap();
    const chunks = new Chunks(new THREE.Scene(), 4, map, new Rng(4));
    const gy = heightAt(map, 100, 100);
    chunks.emit(LUMP, 100, gy + 6, 100, 0, 0, 0);
    let below = 0;
    for (let i = 0; i < 300; i++) {
      chunks.update(1 / 60);
      const p = chunks.positionOf(0);
      if (p.y < heightAt(map, p.x, p.z) - 0.01) below++;
    }
    expect(below).toBe(0);
    // Downhill is -x.
    expect(chunks.positionOf(0).x).toBeLessThan(99.5);
  });

  it('chunks over water sink at once; a full pool replaces its oldest; long frames are capped', () => {
    const map = flatMap(200);
    for (let i = 0; i < map.kinds.length; i++) map.kinds[i] = TerrainKind.Shallow;
    const wet = new Chunks(new THREE.Scene(), 8, map, new Rng(5));
    wet.emit(BLOCK, 50, 7, 50, 0, 0, 0);
    run(wet, 1);
    expect(wet.positionOf(0).resting).toBe(true);
    run(wet, CHUNK_SINK);
    expect(wet.count).toBe(0);

    const full = new Chunks(new THREE.Scene(), 8, flatMap(200), new Rng(6));
    for (let i = 0; i < 20; i++) full.emit(BLOCK, 100, 20, 100, 0, 0, 0);
    expect(full.count).toBe(8);
    // A 2 s hitch advances at most a few physics steps (no tunnelling, no spiral).
    full.update(2);
    expect(full.positionOf(0).y).toBeGreaterThan(19);
    expect(CHUNK_STEP).toBeLessThan(0.02);
  });
});

describe('ground marks and shadows', () => {
  it('a mark follows the heightfield, holds, fades and is gone; the pool is capped; none on water', () => {
    const map = slopeMap();
    const world = new World(map, { players: PLAYERS, seed: 2 });
    const craters = new Craters(new THREE.Scene(), world);
    craters.add(MARK_CRATER, 100, 100, 2, 1, 0);
    expect(craters.count).toBe(1);
    // Every vertex sits just over the ground under it, the slope included.
    const center = craters.decals.vertexY(0, 0);
    expect(center).toBeCloseTo(heightAt(map, 100, 100) + 0.05, 3);
    let lo = Infinity;
    let hi = -Infinity;
    for (let v = 0; v < DECAL_VERTS; v++) {
      lo = Math.min(lo, craters.decals.vertexY(0, v));
      hi = Math.max(hi, craters.decals.vertexY(0, v));
    }
    expect(hi - lo).toBeGreaterThan(1);
    expect(craters.decals.alphaAt(0, 0)).toBeGreaterThan(0.5);
    craters.update(CRATER_HOLD - 1);
    craters.update(1);
    expect(craters.strength(0)).toBe(1);
    craters.update(CRATER_FADE / 2);
    craters.update(0.01);
    expect(craters.strength(0)).toBeGreaterThan(0.3);
    expect(craters.strength(0)).toBeLessThan(0.7);
    craters.update(CRATER_FADE);
    expect(craters.strength(0)).toBe(0);
    expect(craters.decals.alphaAt(0, 0)).toBe(0);

    for (let i = 0; i < CRATER_CAP + 30; i++) craters.add(MARK_CRATER, 20 + (i % 15) * 10, 20 + Math.floor(i / 15) * 10, 1, 0, 1);
    expect(craters.count).toBe(CRATER_CAP);

    const wetMap = flatMap(200);
    wetMap.kinds.fill(TerrainKind.Deep);
    const wet = new Craters(new THREE.Scene(), new World(wetMap, { players: PLAYERS, seed: 2 }));
    wet.add(MARK_CRATER, 100, 100, 2, 1, 0);
    expect(wet.count).toBe(0);
  });

  it('a ball in flight casts a blob that grows fainter the higher it flies; fogged balls cast none', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 2 });
    const shadows = new ShotShadows(new THREE.Scene(), world);
    const r = (): number => 0.3;
    expect(shadows.write([ball(1, 100, 7, 100)], 1, 100, 60, 60, r, true, null)).toBe(1);
    const low = shadows.decals.alphaAt(0, 0);
    shadows.write([ball(1, 100, 40, 100)], 1, 100, 60, 60, r, true, null);
    expect(shadows.decals.alphaAt(0, 0)).toBeLessThan(low);
    expect(shadows.write([ball(1, 100, 7, 100)], 1, 100, 60, 60, r, true, new Uint8Array([0]))).toBe(0);
    expect(shadows.write([ball(1, 100, 7, 100)], 1, 100, 60, 60, r, false, null)).toBe(0);
  });
});

describe('wall scars', () => {
  it('hits close together widen one scar, far ones add another; repairs and razing clear them; capped', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 4 });
    const wall = structure(world, 'wall', 200, 200, { w: 10, d: 2, share: 0.9 });
    const scars = new Scars(new THREE.Scene(), world);
    scars.add(wall, 200, 8, 201, 0, 1, 0.6, 0, 0, 0, 1, 1, 1);
    const w0 = scars.widest(wall.id);
    scars.add(wall, 200.1, 8.1, 201, 0, 1, 0.6, 0, 0, 0, 1, 1, 1);
    expect(scars.on(wall.id)).toBe(1);
    expect(scars.widest(wall.id)).toBeGreaterThan(w0);
    for (let i = 0; i < 20; i++) scars.add(wall, 200, 8, 201, 0, 1, 0.6, 0, 0, 0, 1, 1, 1);
    expect(scars.widest(wall.id)).toBeLessThanOrEqual(0.6 * 1.9 + 1e-6);
    scars.add(wall, 203.5, 7, 201, 0, 1, 0.6, 0, 0, 0, 1, 1, 1);
    expect(scars.on(wall.id)).toBe(2);
    // Still damaged: they stay.
    scars.update(1);
    expect(scars.on(wall.id)).toBe(2);
    // Repaired to full: gone.
    wall.integrity = wall.maxIntegrity;
    scars.update(1);
    expect(scars.on(wall.id)).toBe(0);

    wall.integrity = wall.maxIntegrity * 0.5;
    scars.add(wall, 200, 8, 201, 0, 1, 0.6, 0, 0, 0, 1, 1, 1);
    scars.drop(wall.id);
    expect(scars.on(wall.id)).toBe(0);

    for (let i = 0; i < SCAR_CAP + 40; i++) scars.add(wall, 195 + (i % 10), 1 + Math.floor(i / 10) * 1.5, 201, 0, 1, 0.3, 0, 0, 0, 1, 1, 1);
    expect(scars.count).toBe(SCAR_CAP);
  });
});

describe('HeavyEffects', () => {
  const setup = () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 4 });
    const rng = new Rng(9);
    const smoke = new Puffs(2000, rng);
    const heavy = new HeavyEffects(new THREE.Scene(), world, rng, smoke);
    return { world, heavy, smoke };
  };

  it('round shot on the ground: a crater or a gouge, a fountain of earth and clods that settle', () => {
    const { heavy, smoke } = setup();
    heavy.shotGround(HIT_BALL, 200, 200, 1, 0);
    expect(heavy.craters.count).toBe(1);
    expect(heavy.chunks.count).toBeGreaterThanOrEqual(6);
    expect(smoke.count).toBeGreaterThan(6);
    heavy.shotGround(HIT_SKIP, 220, 200, 1, 0);
    expect(heavy.craters.count).toBe(2);
    for (let i = 0; i < 300; i++) heavy.update(1 / 60);
    expect(heavy.chunks.flying).toBe(0);
    heavy.stoneGround(150, 150, 0.45, 0, 1);
    expect(heavy.craters.count).toBe(3);
  });

  it('a heavy hit knocks chunks off the face, toward the shooter, and scars a wall piece', () => {
    const { world, heavy } = setup();
    const wall = structure(world, 'wall', 200, 200, { w: 10, d: 2, share: 0.95 });
    const gy = world.surfaceY(200, 201);
    heavy.structureHit(wall, 'roundshot', 200, gy + 3, 201, 150, false);
    const n = heavy.chunks.count;
    expect(n).toBeGreaterThanOrEqual(5);
    expect(heavy.scars.on(wall.id)).toBe(1);
    for (let i = 0; i < 120; i++) heavy.update(1 / 60);
    // They flew out of the +z face.
    let out = 0;
    for (let i = 0; i < heavy.chunks.count; i++) if (heavy.chunks.positionOf(i).z > 201) out++;
    expect(out).toBeGreaterThan(n * 0.6);
    // A bolt chips one piece; blows and arrows leave nothing here (recipes show them).
    const before = heavy.chunks.count;
    heavy.structureHit(wall, 'bolt', 198, gy + 2, 201, 10, false);
    expect(heavy.chunks.count).toBe(before + 1);
    heavy.structureHit(wall, 'melee', 198, gy + 2, 201, 10, false);
    heavy.structureHit(wall, 'arrow', 198, gy + 2, 201, 10, false);
    expect(heavy.chunks.count).toBe(before + 1);
  });

  it('a hit that cracks a piece brings the parapet down; a collapse leaves rubble lying a while', () => {
    const { world, heavy } = setup();
    expect(damageLevel(800, 1000)).toBe(0);
    expect(damageLevel(600, 1000)).toBe(1);
    expect(damageLevel(300, 1000)).toBe(2);
    const a = structure(world, 'wall', 100, 100, { w: 10, d: 2, share: 0.8 });
    const b = structure(world, 'wall', 300, 100, { w: 10, d: 2, share: 0.65 });
    const gy = world.surfaceY(100, 101);
    heavy.structureHit(a, 'stone', 100, gy + 3, 101, 50, false);
    const plain = heavy.chunks.count;
    heavy.chunks.clear();
    // 0.8 before the hit, 0.65 after: cracked.
    heavy.structureHit(b, 'stone', 300, gy + 3, 101, 150, false);
    expect(heavy.chunks.count).toBeGreaterThan(plain + 4);

    heavy.chunks.clear();
    const tower = structure(world, 'tower', 200, 300, { w: 7, d: 7, height: 11, share: 0.2 });
    heavy.structureHit(tower, 'roundshot', 200, gy + 4, 303.5, 150, false);
    expect(heavy.scars.on(tower.id)).toBe(1);
    heavy.chunks.clear();
    heavy.razed(tower, false);
    expect(heavy.scars.on(tower.id)).toBe(0);
    const rubble = heavy.chunks.count;
    expect(rubble).toBeGreaterThanOrEqual(10);
    for (let i = 0; i < 40 * 60; i++) heavy.update(1 / 60);
    expect(heavy.chunks.count).toBe(rubble);
    expect(heavy.chunks.flying).toBe(0);
    for (let i = 0; i < 100 * 60; i++) heavy.update(1 / 60);
    expect(heavy.chunks.count).toBe(0);
    expect(CHUNK_CAP).toBe(300);
  });
});

describe('Effects wiring', () => {
  it('a gun shot marks the ground, a skip gouges it, a ball that ends cratered it, a wall hit scars it', async () => {
    const g = globalThis as { document?: unknown };
    const had = 'document' in g;
    const saved = g.document;
    g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
    try {
      const { Effects } = await import('../src/render/effects/Effects');
      const world = new World(flatMap(400), { players: PLAYERS, seed: 9 });
      world.vision.revealAll = true;
      const wall = structure(world, 'wall', 250, 200, { w: 10, d: 2, share: 0.9 });
      const effects = new Effects(new THREE.Scene(), world);
      const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 4000);
      camera.position.set(200, 60, 120);
      camera.lookAt(200, 5, 200);
      camera.updateMatrixWorld();
      const gy = world.surfaceY(200, 200);
      world.events.push({ kind: 'shot', shooter: -1, squad: -1, projectile: -5, weapon: 'cannon', x: 150, y: gy + 1, z: 200 }, 1);
      effects.update(1, 1 / 60, camera, 0);
      expect(effects.heavy.craters.count).toBe(1);
      world.events.push({ kind: 'bounce', projectile: 7, x: 180, y: gy, z: 200 }, 2);
      effects.update(1, 1 / 60, camera, 0);
      expect(effects.heavy.craters.count).toBe(2);
      world.events.push({ kind: 'impact', projectile: 7, projectileKind: 'roundshot', target: -1, result: 'miss', x: 210, y: gy, z: 200 }, 3);
      effects.update(1, 1 / 60, camera, 0);
      expect(effects.heavy.craters.count).toBe(3);
      world.events.push({ kind: 'structureHit', building: wall.id, owner: 0, cause: 'roundshot', damage: 150, x: 250, y: gy + 3, z: 199 }, 4);
      effects.update(1, 1 / 60, camera, 0);
      expect(effects.heavy.scars.on(wall.id)).toBe(1);
      expect(effects.heavy.chunks.count).toBeGreaterThan(10);
      world.events.push({ kind: 'buildingRazed', building: wall.id, owner: 0, x: 250, z: 200 }, 5);
      effects.update(1, 1 / 60, camera, 0);
      expect(effects.heavy.scars.on(wall.id)).toBe(0);
      effects.dispose();
    } finally {
      if (had) g.document = saved;
      else delete g.document;
    }
  });
});

describe('death push', () => {
  it('round shot, stones and canister throw harder than the sim force; others keep it', () => {
    expect(deathPush('roundshot', 1)).toBeCloseTo(2);
    expect(deathPush('canister', 0.6)).toBeCloseTo(0.84);
    expect(deathPush('stone', 0.9)).toBeCloseTo(1.215);
    expect(deathPush('melee', 0.3)).toBe(0.3);
    expect(deathPush('roundshot', 5)).toBe(PUSH_MAX);
  });

  it('a man killed by round shot is thrown farther along its flight than one cut down', () => {
    const type = UNIT_TYPES.find((t) => t.id === 'jp_yari_ashigaru')!;
    const def = VISUALS[type.visual];
    const set = combatSetFor(def.weapon, def.shield, false, buildVisual(def));
    const map = flatMap(200);
    const travel = (force: number): number => {
      const bones = new Float32Array(BONES_SIZE);
      const pose = new Float32Array(POSE_SIZE);
      pose.set(set.carry.base);
      solvePose(pose, bones);
      const r = new Ragdoll();
      r.init(bones, 100, 5, 100, 1, 0, 1, null, null, map);
      r.push(0, -1, force, 0, 1, 1, false);
      for (let s = 0; s < 600 && r.awake; s++) r.step(map);
      for (let i = 0; i < r.x.length / 3; i++) expect(r.x[i * 3 + 1]!).toBeGreaterThanOrEqual(5 - 1e-6);
      return 100 - r.x[2]!;
    };
    const cut = travel(deathPush('melee', 0.3));
    const shot = travel(deathPush('roundshot', 1));
    expect(shot).toBeGreaterThan(cut + 1);
  });
});

describe('heavy shot frame cost', () => {
  it.skipIf(!process.env.PERF)('a cannon barrage on a walled town stays within budget', async () => {
    const g = globalThis as { document?: unknown };
    const had = 'document' in g;
    const saved = g.document;
    g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
    try {
      const { Effects } = await import('../src/render/effects/Effects');
      const world = new World(flatMap(400), { players: PLAYERS, seed: 9 });
      world.vision.revealAll = true;
      const squads: Squad[] = [];
      for (let i = 0; i < 24; i++) squads.push(world.spawnSquad(i % 2, 'en_man_at_arms', { x: 60 + (i % 8) * 35, z: 80 + Math.floor(i / 8) * 50 }, 0));
      const pieces: Building[] = [];
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        pieces.push(structure(world, i % 5 === 0 ? 'tower' : 'wall', 200 + Math.cos(a) * 70, 200 + Math.sin(a) * 70, { share: 0.9, w: 10, d: 2 }));
      }
      const effects = new Effects(new THREE.Scene(), world);
      const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 4000);
      camera.position.set(200, 90, 40);
      camera.lookAt(200, 5, 160);
      camera.updateMatrixWorld();
      const rng = new Rng(11);
      let nextId = 1;
      let total = 0;
      let frames = 0;
      let worst = 0;
      for (let f = 0; f < 900; f++) {
        const list = world.projectiles;
        while (list.length > 0 && rng.next() < 0.15) {
          const p = list.shift()!;
          world.events.push({ kind: 'impact', projectile: p.id, projectileKind: p.kind, target: -1, result: 'miss', x: p.x, y: world.surfaceY(p.x, p.z), z: p.z }, f);
        }
        // About 12 balls and 6 stones in the air; 6 guns firing every second; skips; wall hits.
        let balls = 0;
        let stones = 0;
        for (const p of list) {
          if (p.kind === 'roundshot') balls++;
          else if (p.kind === 'stone') stones++;
        }
        const fly = (kind: Projectile['kind']): Projectile => {
          const x = rng.range(60, 340);
          const z = rng.range(60, 340);
          return { id: nextId++, kind, owner: 0, shooter: 1, x, y: 6, z, px: x - 3, py: 6.1, pz: z, vx: 150, vy: -1, vz: 0, building: -1 };
        };
        for (; balls < 12; balls++) list.push(fly('roundshot'));
        for (; stones < 6; stones++) list.push(fly('stone'));
        if (f % 10 === 0) world.events.push({ kind: 'shot', shooter: -1, squad: -1, projectile: -5, weapon: f % 40 === 0 ? 'bombard' : 'cannon', x: 200, y: 6, z: 40 }, f);
        if (f % 6 === 0) world.events.push({ kind: 'bounce', projectile: nextId - 1, x: rng.range(60, 340), y: 5, z: rng.range(60, 340) }, f);
        if (f % 12 === 0) {
          const b = pieces[Math.floor(rng.next() * pieces.length)]!;
          b.integrity = Math.max(1, b.integrity - 60);
          world.events.push({ kind: 'structureHit', building: b.id, owner: 0, cause: f % 24 === 0 ? 'stone' : 'roundshot', damage: 60, x: b.x, y: 3, z: b.z + 1 }, f);
        }
        if (f % 200 === 0) {
          const b = pieces[(f / 200) % pieces.length]!;
          world.events.push({ kind: 'buildingRazed', building: b.id, owner: 0, x: b.x, z: b.z }, f);
        }
        if (f % 20 === 0) world.events.push({ kind: 'death', soldier: squads[2]!.soldiers[0]!.id, squad: squads[2]!.id, cause: 'roundshot', dirX: 1, dirZ: 0, force: 1 }, f);
        const t0 = performance.now();
        effects.update(0.5, 1 / 60, camera, 0);
        const ms = performance.now() - t0;
        if (f >= 300) {
          total += ms;
          frames++;
          worst = Math.max(worst, ms);
        }
        world.events.trim(f);
      }
      const avg = total / frames;
      console.log(`Effects.update with a cannon barrage: ${avg.toFixed(3)} ms per frame avg, ${worst.toFixed(2)} ms worst; chunks ${effects.heavy.chunks.count}, marks ${effects.heavy.craters.count}, scars ${effects.heavy.scars.count}`);
      expect(effects.heavy.chunks.count).toBeLessThanOrEqual(CHUNK_CAP);
      expect(avg).toBeLessThan(1.5);
      effects.dispose();
    } finally {
      if (had) g.document = saved;
      else delete g.document;
    }
  });

  it.skipIf(!process.env.PERF)('300 chunks in flight cost little', () => {
    const chunks = new Chunks(new THREE.Scene(), CHUNK_CAP, slopeMap(400), new Rng(1));
    const rng = new Rng(2);
    let total = 0;
    let frames = 0;
    for (let f = 0; f < 600; f++) {
      // Keep the pool full of fresh, flying chunks.
      for (let k = 0; k < 10; k++) chunks.emit(BLOCK, rng.range(50, 350), 160, rng.range(50, 350), rng.range(-4, 4), rng.range(2, 6), rng.range(-4, 4));
      const t0 = performance.now();
      chunks.update(1 / 60);
      chunks.write(true);
      const ms = performance.now() - t0;
      if (f >= 120) {
        total += ms;
        frames++;
      }
    }
    const avg = total / frames;
    console.log(`Chunks update and write, 300 chunks: ${avg.toFixed(3)} ms per frame`);
    expect(avg).toBeLessThan(0.4);
  });
});

// Play-test round 12 ("i see cannons shooting but no balls flying"): the ball, its trail and the men it
// kills must read at the battle view, where the camera is about 180 m from the field.
describe('round shot at play zoom', () => {
  /** Meters a screen pixel covers at distance d on a 45 degree, 1080 px high view. */
  const pixel = (d: number): number => (2 * Math.tan((22.5 * Math.PI) / 180) * d) / 1080;

  it('a ball is about 10 px across at the battle view and never a speck', () => {
    for (const d of [60, 120, 180, 250]) {
      const across = (2 * ballRadius(0, d, 0)) / pixel(d);
      expect(across).toBeGreaterThan(8);
      expect(across).toBeLessThan(14);
    }
    expect(viewScale(30)).toBe(1);
    expect(viewScale(180)).toBeCloseTo(3);
    expect(viewScale(5000)).toBe(4);
  });

  /** Fly one ball from (20, 1, 100) along +x at `vx` for `seconds`, the camera `camDist` m above; returns the smoke. */
  function fly(vx: number, seconds: number, camDist: number, rolling: boolean): { smoke: Puffs; shot: RoundShot } {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    const scene = new THREE.Scene();
    const rng = new Rng(12);
    const smoke = new Puffs(2000, rng);
    const shot = new RoundShot(scene, world, smoke, rng);
    const trails = new StreakLayer(scene, 64, false, 6);
    const gy = world.groundY(20, 100);
    const p: Projectile = { id: 7, kind: 'roundshot', owner: 0, building: -1, shooter: 1, x: 20, y: gy + 1, z: 100, px: 20, py: gy + 1, pz: 100, vx, vy: rolling ? 0 : 0.5, vz: 0 };
    const dt = 1 / 60;
    for (let t = 0; t < seconds; t += dt) {
      p.px = p.x;
      p.py = p.y;
      p.x += vx * dt;
      trails.begin();
      shot.write([p], 1, t, p.x, gy + camDist, p.z, trails, true, null);
      trails.end();
    }
    return { smoke, shot };
  }

  it('a ball in flight leaves a trail of powder smoke along its whole path, spaced for the view', () => {
    // 72 m of flight seen from 180 m: a puff every 2.7 m.
    const { smoke, shot } = fly(120, 0.6, 180, false);
    expect(shot.puffs).toBeGreaterThan(20);
    expect(shot.puffs).toBeLessThan(32);
    expect(smoke.count).toBe(shot.puffs);
    // Close up the puffs come thicker (every 0.9 m) and stay small.
    const near = fly(120, 0.6, 20, false);
    expect(near.shot.puffs).toBeGreaterThan(70);
  });

  it('a rolling ball throws up turf while it is fast, none when it creeps', () => {
    expect(fly(20, 1, 180, true).shot.puffs).toBeGreaterThan(2);
    expect(fly(2, 1, 180, true).shot.puffs).toBe(0);
  });

  it('a man killed by round shot is thrown up and well along its flight', () => {
    const type = UNIT_TYPES.find((t) => t.id === 'jp_yari_ashigaru')!;
    const def = VISUALS[type.visual];
    const set = combatSetFor(def.weapon, def.shield, false, buildVisual(def));
    const map = flatMap(200);
    const bones = new Float32Array(BONES_SIZE);
    const pose = new Float32Array(POSE_SIZE);
    pose.set(set.carry.base);
    solvePose(pose, bones);
    const r = new Ragdoll();
    r.init(bones, 100, 5, 100, 1, 0, 1, null, null, map);
    const y0 = r.x[1]!;
    r.push(0, -1, deathPush('roundshot', 1), 0, 1, 1, false);
    let top = y0;
    for (let s = 0; s < 600 && r.awake; s++) {
      r.step(map);
      top = Math.max(top, r.x[1]!);
    }
    // Point 0 (the pelvis) goes most of a meter up (the head and arms higher) and lands about 5 m along.
    expect(top - y0).toBeGreaterThan(0.8);
    expect(100 - r.x[2]!).toBeGreaterThan(4.5);
  });
});
