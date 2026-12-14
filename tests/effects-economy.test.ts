// Economy effects: work strokes, chimneys, recipes and pools (docs/TECH.md section 22.4).

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { BUILDINGS, type BuildingTypeId } from '../src/data/buildings';
import { smokeAnchors } from '../src/render/buildings/models';
import { ChimneySet, MAX_CHIMNEYS, SMOKE_PERIOD } from '../src/render/effects/chimneys';
import { edgePoint } from '../src/render/effects/econRecipes';
import { ECON_GLOW_CAP, ECON_SMOKE_CAP, EconomyEffects } from '../src/render/effects/EconomyEffects';
import {
  hash01,
  pulseCount,
  WORK_PERIOD,
  WORK_SKIP,
  workKindOf,
  WorkScan,
  type WorkKind,
} from '../src/render/effects/workSites';
import type { Building, BuildingState, SimEvent, Squad } from '../src/sim/types';
import { World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';
import { structureDefaults } from '../src/sim/structures';

const SIM_DT = 0.05;

function building(world: World, type: BuildingTypeId, x: number, z: number, state: BuildingState, workers: number[] = [], rot = 0): Building {
  const def = BUILDINGS[type];
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner: 0,
    city: 1,
    x,
    z,
    rot,
    state,
    progress: state === 'site' ? def.buildTime * 0.5 : def.buildTime,
    integrity: def.integrity,
    maxIntegrity: def.integrity,
    resource: def.gathers,
    workers,
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
  ...structureDefaults(type),
  };
  world.addBuilding(b);
  // Workers hold a job here, as the sim sets it (a site is built, a finished gather building worked).
  for (const id of workers) {
    const sq = world.getSquad(id);
    if (sq !== undefined) sq.job = { kind: state === 'site' || def.gathers === null ? 'build' : 'gather', building: b.id };
  }
  return b;
}

/** A citizen standing at (x, z) facing `facing`. */
function citizen(world: World, x: number, z: number, facing = 0): Squad {
  return world.spawnSquad(0, 'jp_citizen', { x, z }, facing);
}

/** Run a scan over `seconds` of sim time in 20 Hz ticks seen at `fps` frames a second. */
function runScan(scan: WorkScan, seconds: number, fps: number, cb: (kind: WorkKind, x: number, z: number, dx: number, dz: number, b: Building) => void): number {
  let simT = 0;
  let wall = 0;
  let lastT = 0;
  let n = 0;
  while (simT < seconds) {
    wall += 1 / fps;
    while (simT + SIM_DT <= wall + 1e-9) simT += SIM_DT;
    n += scan.scan(lastT, simT, 100, 100, 200, cb);
    lastT = simT;
  }
  return n;
}

describe('work timing helpers', () => {
  it('hash01 is deterministic, in [0, 1) and well spread', () => {
    let sum = 0;
    for (let i = 0; i < 2000; i++) {
      const h = hash01(i, 7);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
      expect(hash01(i, 7)).toBe(h);
      sum += h;
    }
    expect(sum / 2000).toBeGreaterThan(0.45);
    expect(sum / 2000).toBeLessThan(0.55);
    expect(hash01(3, 1)).not.toBe(hash01(3, 2));
  });

  it('pulseCount counts beats in (t0, t1], and splitting the span changes nothing', () => {
    expect(pulseCount(0, 10, 1, 0.5)).toBe(10);
    expect(pulseCount(5, 5, 1, 0)).toBe(0);
    expect(pulseCount(6, 5, 1, 0)).toBe(0);
    expect(pulseCount(0, 1, 0, 0)).toBe(0);
    // A beat exactly at t1 counts; one exactly at t0 does not.
    expect(pulseCount(0.5, 1, 1, 0)).toBe(1);
    expect(pulseCount(1, 1.5, 1, 0)).toBe(0);
    let split = 0;
    for (let t = 0; t < 10 - 1e-9; t += 0.05) split += pulseCount(t, t + 0.05, 1.37, 0.4);
    expect(split).toBe(pulseCount(0, 10, 1.37, 0.4));
  });

  it('work kinds follow building state, type and workers', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    expect(workKindOf(building(world, 'barracks', 50, 50, 'site', [1]))).toBe('hammer');
    expect(workKindOf(building(world, 'barracks', 50, 50, 'site', []))).toBeNull();
    expect(workKindOf(building(world, 'woodcutter', 50, 50, 'done', [1]))).toBe('chop');
    expect(workKindOf(building(world, 'mine', 50, 50, 'done', [1]))).toBe('pick');
    expect(workKindOf(building(world, 'farm', 50, 50, 'done', [1]))).toBeNull();
    expect(workKindOf(building(world, 'mine', 50, 50, 'razed', [1]))).toBeNull();
    const hurt = building(world, 'barracks', 50, 50, 'done', [1]);
    expect(workKindOf(hurt)).toBeNull();
    hurt.integrity = hurt.maxIntegrity * 0.5;
    expect(workKindOf(hurt)).toBe('hammer');
  });
});

describe('WorkScan', () => {
  it('standing workers strike on a loose beat; walking or far workers never do', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 2 });
    const choppers = [citizen(world, 104, 100, Math.PI / 2), citizen(world, 96, 100, -Math.PI / 2), citizen(world, 100, 112, 0)];
    const walker = citizen(world, 100, 92, 0);
    walker.soldiers[0]!.speed = 1.4;
    const far = citizen(world, 160, 160, 0);
    const camp = building(world, 'woodcutter', 100, 100, 'done', [...choppers.map((s) => s.id), walker.id, far.id]);
    const scan = new WorkScan(world);
    const seconds = 60;
    const near = new Set(choppers.map((s) => s.soldiers[0]!));
    let strokes = 0;
    runScan(scan, seconds, 60, (kind, x, z, dx, dz, b) => {
      expect(kind).toBe('chop');
      expect(b).toBe(camp);
      expect(Math.hypot(dx, dz)).toBeCloseTo(1, 6);
      // The blow lands just in front of one of the standing woodcutters.
      let best = Infinity;
      for (const so of near) best = Math.min(best, Math.hypot(x - so.pos.x, z - so.pos.z));
      expect(best).toBeLessThan(0.7);
      expect(Math.hypot(x - walker.soldiers[0]!.pos.x, z - walker.soldiers[0]!.pos.z)).toBeGreaterThan(1);
      strokes++;
    });
    const expected = (3 * seconds * (1 - WORK_SKIP)) / WORK_PERIOD.chop;
    expect(strokes).toBeGreaterThan(expected * 0.75);
    expect(strokes).toBeLessThan(expected * 1.25);
  });

  it('builders strike toward the site, and the beat does not depend on the frame rate', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 3 });
    const a = citizen(world, 108, 100, 0);
    const b = citizen(world, 100, 93, 0);
    building(world, 'barracks', 100, 100, 'site', [a.id, b.id]);
    const scan = new WorkScan(world);
    const at60 = runScan(scan, 30, 60, (kind, x, z, dx, dz) => {
      expect(kind).toBe('hammer');
      // From the builder toward the building centre.
      const ox = 100 - x;
      const oz = 100 - z;
      expect((ox * dx + oz * dz) / Math.hypot(ox, oz)).toBeGreaterThan(0.99);
    });
    const at144 = runScan(scan, 30, 144, () => undefined);
    const at24 = runScan(scan, 30, 24, () => undefined);
    expect(at60).toBeGreaterThan(30);
    expect(at144).toBe(at60);
    expect(at24).toBe(at60);
  });

  it('skips sites out of range, dead or unknown workers, and stops at the cap', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 4 });
    const crew: number[] = [];
    for (let i = 0; i < 6; i++) crew.push(citizen(world, 300 + i, 306, 0).id);
    building(world, 'mine', 300, 300, 'done', crew);
    const dead = citizen(world, 100, 106, 0);
    dead.soldiers[0]!.alive = false;
    building(world, 'mine', 100, 100, 'done', [dead.id, 9999]);
    const scan = new WorkScan(world);
    // Range 200 around (100, 100): the busy mine at (300, 300) is out of reach.
    expect(scan.scan(0, 60, 100, 100, 200, () => undefined)).toBe(0);
    // In range, a long span gives one stroke per worker at most, and the cap holds.
    expect(scan.scan(0, 60, 300, 300, 50, () => undefined)).toBeLessThanOrEqual(6);
    expect(scan.scan(0, 60, 300, 300, 50, () => undefined, 2)).toBeLessThanOrEqual(2);
  });

  it('farmers hoe on their beat only for a scan that tells farms (play-test round 15: the audio hears them)', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 12 });
    const farmers = [citizen(world, 102, 100, 0), citizen(world, 98, 101, Math.PI)];
    const farm = building(world, 'farm', 100, 100, 'done', farmers.map((s) => s.id));
    // The work effects' scan leaves farms quiet, as before.
    expect(runScan(new WorkScan(world), 30, 60, () => undefined)).toBe(0);
    const seconds = 60;
    let strokes = 0;
    runScan(new WorkScan(world, true), seconds, 60, (kind, x, z, dx, dz, b) => {
      expect(kind).toBe('hoe');
      expect(b).toBe(farm);
      expect(Math.hypot(dx, dz)).toBeCloseTo(1, 6);
      expect(Math.hypot(x - 100, z - 100)).toBeLessThan(4);
      strokes++;
    });
    const expected = (2 * seconds * (1 - WORK_SKIP)) / WORK_PERIOD.hoe;
    expect(strokes).toBeGreaterThan(expected * 0.7);
    expect(strokes).toBeLessThan(expected * 1.3);
    // A farm with no workers, or not finished, stays quiet even so.
    const world2 = new World(flatMap(200), { players: PLAYERS, seed: 13 });
    building(world2, 'farm', 100, 100, 'done');
    const sower = citizen(world2, 101, 100, 0);
    building(world2, 'farm', 100, 100, 'site', [sower.id]);
    runScan(new WorkScan(world2, true), 20, 60, (kind) => expect(kind).toBe('hammer'));
  });

  it('ignores listed workers whose job moved on, and workers who are fighting', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 11 });
    const moved = citizen(world, 104, 100, 0);
    const fighting = citizen(world, 96, 100, 0);
    const swinging = citizen(world, 100, 104, 0);
    const working = citizen(world, 100, 96, 0);
    const camp = building(world, 'woodcutter', 100, 100, 'done', [moved.id, fighting.id, swinging.id, working.id]);
    const other = building(world, 'mine', 150, 150, 'done');
    // Still in the camp's list (the sim prunes it once a second) but sent to the mine.
    moved.job = { kind: 'gather', building: other.id };
    fighting.engaged = true;
    swinging.soldiers[0]!.action = 'swing';
    const scan = new WorkScan(world);
    const hitters = new Set<number>();
    for (let t = 0; t < 30; t += SIM_DT) {
      scan.scan(t, t + SIM_DT, 100, 100, 100, (_k, x, z) => {
        for (const sq of [moved, fighting, swinging, working]) {
          const so = sq.soldiers[0]!;
          if (Math.hypot(x - so.pos.x, z - so.pos.z) < 0.7) hitters.add(sq.id);
        }
      });
    }
    expect([...hitters]).toEqual([working.id]);
    expect(camp.workers).toHaveLength(4);
  });
});

describe('ChimneySet', () => {
  /** Refresh a few times: anchors of models nobody has built yet are worked out a few per refresh. */
  const refresh = (set: ChimneySet, world: World, cx: number, cz: number, range: number): void => {
    for (let k = 0; k < 4; k++) set.refresh(world.buildings, cx, cz, range, () => 5);
  };

  it('keeps the nearest smoke anchors of finished buildings, capped', () => {
    const world = new World(flatMap(600), { players: PLAYERS, seed: 5 });
    for (let i = 0; i < 40; i++) building(world, 'town_hall', 100 + i * 10, 300, 'done');
    building(world, 'town_hall', 300, 310, 'site');
    building(world, 'farm', 300, 290, 'done');
    building(world, 'barracks', 295, 300, 'done');
    const set = new ChimneySet(world);
    refresh(set, world, 300, 300, 1000);
    expect(set.count).toBe(MAX_CHIMNEYS);
    // Nearest first, and only finished buildings whose model has a hearth.
    let last = -1;
    for (let i = 0; i < set.count; i++) {
      const b = world.getBuilding(set.ids[i]!)!;
      expect(b.state).toBe('done');
      expect(smokeAnchors(b.type, 'japan', 1).length).toBeGreaterThan(0);
      const d = Math.hypot(b.x - 300, b.z - 300);
      expect(d).toBeGreaterThanOrEqual(last);
      last = d;
      expect(set.period[i]).toBeGreaterThan(0);
    }
    // A small range keeps only what is inside it: three halls and the barracks (one vent each in era 1).
    refresh(set, world, 300, 300, 12);
    expect(set.count).toBe(4);
  });

  it('puts the smoke at the anchors of the model, turned with the building and stretched to its size', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 6 });
    // Player 1 is England: its era 3 Town Hall has two chimneys.
    const b = building(world, 'town_hall', 100, 100, 'done', [], 0);
    b.owner = 1;
    b.era = 3;
    const vents = smokeAnchors('town_hall', 'england', 3);
    expect(vents.length).toBe(6);
    const set = new ChimneySet(world);
    refresh(set, world, 100, 100, 50);
    expect(set.count).toBe(2);
    const at = (ax: number, az: number): boolean => {
      for (let i = 0; i < set.count; i++) if (Math.abs(set.x[i]! - ax) < 1e-4 && Math.abs(set.z[i]! - az) < 1e-4) return true;
      return false;
    };
    for (let v = 0; v < vents.length; v += 3) {
      expect(at(100 + vents[v]!, 100 + vents[v + 2]!)).toBe(true);
      expect([set.y[0], set.y[1]]).toContainEqual(expect.closeTo(5 + vents[v + 1]!, 4));
    }
    // Facing +x (rot pi/2): local +x points to -z and forward to +x (TECH 4).
    b.rot = Math.PI / 2;
    refresh(set, world, 100, 100, 50);
    for (let v = 0; v < vents.length; v += 3) expect(at(100 + vents[v + 2]!, 100 - vents[v]!)).toBe(true);
    // A footprint stretched to twice the width stretches the anchors with it.
    b.rot = 0;
    b.w *= 2;
    refresh(set, world, 100, 100, 50);
    for (let v = 0; v < vents.length; v += 3) expect(at(100 + vents[v]! * 2, 100 + vents[v + 2]!)).toBe(true);
    expect(set.period[0]).toBeGreaterThan(SMOKE_PERIOD.town_hall! * 0.8);
  });

  it('models without a hearth do not smoke: a castle keep, fields and wall pieces', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 6 });
    const keep = building(world, 'town_hall', 100, 100, 'done');
    keep.era = 2;
    building(world, 'farm', 130, 100, 'done');
    const set = new ChimneySet(world);
    refresh(set, world, 100, 100, 80);
    expect(smokeAnchors('town_hall', 'japan', 2).length).toBe(0);
    expect(set.count).toBe(0);
  });
});

describe('edgePoint', () => {
  it('walks the outline with outward normals and wraps', () => {
    const p = { x: 0, z: 0, nx: 0, nz: 0 };
    expect(edgePoint(4, 2, 0, p)).toEqual({ x: -2, z: 1, nx: 0, nz: 1 });
    expect(edgePoint(4, 2, 4.5, p)).toEqual({ x: 2, z: 0.5, nx: 1, nz: 0 });
    expect(edgePoint(4, 2, 7, p)).toEqual({ x: 1, z: -1, nx: 0, nz: -1 });
    expect(edgePoint(4, 2, 11, p)).toEqual({ x: -2, z: 0, nx: -1, nz: 0 });
    expect(edgePoint(4, 2, 12.5, p)).toEqual({ x: -1.5, z: 1, nx: 0, nz: 1 });
    for (let s = 0; s < 12; s += 0.37) {
      edgePoint(4, 2, s, p);
      // On the outline, and the normal points away from the centre.
      expect(Math.abs(p.x) === 2 || Math.abs(p.z) === 1).toBe(true);
      expect(p.x * p.nx + p.z * p.nz).toBeGreaterThan(0);
    }
  });
});

const ev = (e: Record<string, unknown>, seq = 1): SimEvent => ({ seq, tick: 0, ...e }) as SimEvent;

describe('EconomyEffects', () => {
  it('bursts of dust, sparkle and light from events; the age-up burst is only for the human', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 7 });
    const fx = new EconomyEffects(new THREE.Scene(), world, new Rng(1));
    const hall = building(world, 'town_hall', 150, 150, 'done');
    fx.handle(ev({ kind: 'buildingDone', building: hall.id, owner: 0 }));
    const dust = fx.smoke.count;
    expect(dust).toBeGreaterThanOrEqual(16);
    const farm = building(world, 'farm', 100, 100, 'done');
    fx.handle(ev({ kind: 'buildingDone', building: farm.id, owner: 1 }));
    // A field has no scaffold to come down: ring dust only.
    expect(fx.smoke.count - dust).toBeGreaterThanOrEqual(10);
    expect(fx.smoke.count - dust).toBeLessThanOrEqual(30);
    fx.handle(ev({ kind: 'buildingDone', building: 9999, owner: 0 }));
    fx.handle(ev({ kind: 'tradeArrived', owner: 1, route: 1, amount: 20, x: 120, z: 130 }));
    expect(fx.glow.count).toBe(15);
    fx.handle(ev({ kind: 'ageUp', owner: 1, age: 2, x: 150, z: 150 }));
    expect(fx.glow.count).toBe(15);
    fx.handle(ev({ kind: 'ageUp', owner: 0, age: 2, x: 150, z: 150 }));
    expect(fx.glow.count).toBeGreaterThan(100);
    expect(fx.glow.count).toBeLessThanOrEqual(ECON_GLOW_CAP);
    // Everything fades away.
    for (let i = 0; i < 60 * 12; i++) fx.update(1 / 60, 150, 150, 0);
    expect(fx.smoke.count).toBe(0);
    expect(fx.glow.count).toBe(0);
    fx.dispose();
  });

  it('smokes chimneys and raises dust and chips at work, only near the view and when zoomed in', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 8 });
    const fx = new EconomyEffects(new THREE.Scene(), world, new Rng(2));
    building(world, 'town_hall', 100, 100, 'done');
    const builders = [citizen(world, 140, 112, 0), citizen(world, 148, 100, 0)];
    building(world, 'barracks', 140, 100, 'site', builders.map((s) => s.id));
    const cutters = [citizen(world, 60, 100, 1), citizen(world, 66, 104, 2), citizen(world, 64, 96, 3)];
    building(world, 'woodcutter', 64, 100, 'done', cutters.map((s) => s.id));
    let maxChips = 0;
    const step = (seconds: number, focus: number, strategicT: number): void => {
      for (let f = 0; f < seconds * 60; f++) {
        if (f % 3 === 0) world.time += SIM_DT;
        fx.update(1 / 60, focus, focus, strategicT);
        maxChips = Math.max(maxChips, fx.chips.count);
      }
    };
    // Zoomed out to the war map: nothing new.
    step(5, 100, 0.8);
    expect(fx.smoke.count).toBe(0);
    expect(fx.chips.count).toBe(0);
    // Looking far away: nothing.
    step(5, 390, 0);
    expect(fx.smoke.count).toBe(0);
    // Looking at the city: chimney smoke, site dust and wood chips.
    step(20, 100, 0);
    expect(fx.chimneyCount).toBe(1);
    expect(fx.smoke.count).toBeGreaterThan(8);
    expect(fx.smoke.count).toBeLessThanOrEqual(ECON_SMOKE_CAP);
    expect(maxChips).toBeGreaterThan(0);
    // Paused sim: puffs age but nothing new comes.
    for (let f = 0; f < 60 * 12; f++) fx.update(1 / 60, 100, 100, 0);
    expect(fx.smoke.count).toBe(0);
    expect(fx.chips.count).toBe(0);
    fx.dispose();
  });

  it('writes its puffs into a layer and stays inside its pools under load', () => {
    const world = new World(flatMap(600), { players: PLAYERS, seed: 9 });
    const fx = new EconomyEffects(new THREE.Scene(), world, new Rng(3));
    for (let i = 0; i < 30; i++) {
      const b = building(world, 'town_hall', 60 + (i % 6) * 80, 60 + Math.floor(i / 6) * 80, 'done');
      fx.handle(ev({ kind: 'buildingDone', building: b.id, owner: 0 }, i + 1));
      fx.handle(ev({ kind: 'ageUp', owner: 0, age: 2, x: b.x, z: b.z }, i + 1));
    }
    expect(fx.smoke.count).toBeLessThanOrEqual(ECON_SMOKE_CAP);
    expect(fx.glow.count).toBe(ECON_GLOW_CAP);
    const pushed: number[] = [];
    const layer = { push: (...a: number[]) => pushed.push(a.length) } as unknown as Parameters<EconomyEffects['writeSmoke']>[0];
    fx.update(0.05, 300, 300, 0);
    fx.writeSmoke(layer, 0);
    expect(pushed.length).toBeGreaterThan(0);
    pushed.length = 0;
    fx.writeGlow(layer, 0.9);
    // In strategic zoom only the big age-up light stays (faintly).
    expect(pushed.length).toBeGreaterThan(0);
    expect(pushed.length).toBeLessThan(fx.glow.count);
    fx.dispose();
  });
});

describe('Economy effects frame cost', () => {
  it.skipIf(!process.env.PERF)('stays well under budget with 150 buildings and 300 workers', () => {
    const world = new World(flatMap(600), { players: PLAYERS, seed: 10 });
    const fx = new EconomyEffects(new THREE.Scene(), world, new Rng(4));
    const types: BuildingTypeId[] = ['woodcutter', 'mine', 'barracks', 'town_hall', 'market'];
    for (let i = 0; i < 150; i++) {
      const x = 40 + (i % 15) * 36;
      const z = 40 + Math.floor(i / 15) * 52;
      const type = types[i % types.length]!;
      const workers: number[] = [];
      for (let k = 0; k < 2; k++) workers.push(citizen(world, x + 7 + k, z + 4, k).id);
      building(world, type, x, z, type === 'barracks' ? 'site' : 'done', workers);
    }
    let total = 0;
    let frames = 0;
    for (let f = 0; f < 1200; f++) {
      if (f % 3 === 0) world.time += SIM_DT;
      const t0 = performance.now();
      fx.update(1 / 60, 300, 300, 0);
      const ms = performance.now() - t0;
      if (f >= 240) {
        total += ms;
        frames++;
      }
    }
    const avg = total / frames;
    console.log(`EconomyEffects.update: ${avg.toFixed(3)} ms per frame (150 buildings, 300 workers)`);
    expect(avg).toBeLessThan(0.3);
    fx.dispose();
  });
});
