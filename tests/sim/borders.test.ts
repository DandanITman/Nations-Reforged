// Play-test round 13 (Rise of Nations borders): the founding rule (a new Town Hall in own land or at most
// FOUND_REACH past it, CITY_MIN_SPACING 120 m), border growth from Temples, Universities, Wonders, ages and
// research, the contested-cell rule (radius minus distance, ties to the holder, a city keeps its core), the
// command refusal, and territory through a save replay.

import { describe, expect, it } from 'vitest';
import { ageBorderBonus } from '../../src/data/ages';
import { BUILDINGS, CITY_CORE, CITY_MIN_SPACING, FOUND_REACH, TERRITORY_RADIUS, type BuildingTypeId } from '../../src/data/buildings';
import { getTech } from '../../src/data/techs';
import { worldHash } from '../../src/save/hash';
import { borderSources, checkPlacement, cityBorderRadius, foundingInReach, Territory } from '../../src/sim/cities';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding, removeEconomyBuilding } from '../../src/sim/economy/construction';
import { ageUp, applyResearch } from '../../src/sim/economy/research';
import { econOf } from '../../src/sim/economy/state';
import { razeBuilding } from '../../src/sim/structures';
import type { Building, City, Command, SimEvent } from '../../src/sim/types';
import { World, type CommandRecord } from '../../src/sim/World';
import { borderSourcesText, borderValue } from '../../src/ui/borderText';
import { addBuilding, addCity, flat, makeWorld } from './fortsHelpers';
import { flatMap, PLAYERS } from './helpers';

const reason = (w: World, owner: number, type: BuildingTypeId, x: number, z: number): string => {
  const c = checkPlacement(w, owner, type, x, z, 0);
  return c.ok ? '' : c.reason;
};

/** A plain city for Territory tests (only what rebuild reads). */
const plain = (id: number, owner: number, x: number, z: number, radius: number): City =>
  ({ id, owner, x, z, radius, level: 1, ruined: false }) as City;

describe('the founding rule', () => {
  it('lets a Town Hall go inside own land or at most FOUND_REACH past it, CITY_MIN_SPACING from every city', () => {
    expect(CITY_MIN_SPACING).toBe(120);
    expect(FOUND_REACH).toBe(60);
    const w = makeWorld(flat(600));
    const c = addCity(w, 0, 150, 300, 0, false);
    expect(c.radius).toBe(70);
    // The land reaches about 220 (cell edges a little farther).
    expect(reason(w, 0, 'town_hall', 150 + 70 + 50, 300)).toBe('');
    expect(reason(w, 0, 'town_hall', 150 + 70 + 56, 300)).toBe('');
    expect(reason(w, 0, 'town_hall', 150 + 70 + 100, 300)).toBe('Too far from your border');
    expect(foundingInReach(w, 0, 150 + 70 + 100, 300)).toBe(false);
    // A player with no land founds anywhere.
    expect(reason(w, 1, 'town_hall', 150 + 70 + 100, 300)).toBe('');
    // Inside own land: only the spacing counts.
    c.radius = 160;
    w.territory.rebuild(w.cities);
    expect(w.territory.ownerAt(150 + 125, 300)).toBe(0);
    expect(reason(w, 0, 'town_hall', 150 + 115, 300)).toBe('Too close to another city');
    expect(reason(w, 0, 'town_hall', 150 + 125, 300)).toBe('');
  });

  it('counts border fort land as own land', () => {
    const w = makeWorld(flat(600));
    addCity(w, 0, 150, 300, 0, false);
    expect(reason(w, 0, 'town_hall', 320, 300)).toBe('Too far from your border');
    addBuilding(w, 'border_fort', 0, w.cities[0]!.id, 210, 300);
    w.territory.rebuild(w.cities, w.buildings);
    // The fort's land reaches about 264: 320 is within FOUND_REACH of it.
    expect(w.territory.gapTo(0, 320, 300, FOUND_REACH)).toBeLessThanOrEqual(FOUND_REACH);
    expect(reason(w, 0, 'town_hall', 320, 300)).toBe('');
  });

  it('measures the gap to the nearest own cell', () => {
    const w = makeWorld(flat(600));
    addCity(w, 0, 300, 300, 0, false);
    const t = w.territory;
    expect(t.landOf(0)).toBeGreaterThan(200);
    expect(t.landOf(1)).toBe(0);
    expect(t.gapTo(0, 300, 300, 60)).toBe(0);
    const gap = t.gapTo(0, 300 + 70 + 30, 300, 60);
    expect(gap).toBeGreaterThan(24);
    expect(gap).toBeLessThanOrEqual(32);
    expect(t.gapTo(0, 300 + 70 + 70, 300, 60)).toBe(Infinity);
  });
});

// ---- Border growth (with the economy) ----

function econWorld(seed = 1, size = 480): World {
  const world = new World(flatMap(size), { players: PLAYERS, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  return world;
}

const capitalOf = (world: World, p: number): City => world.getCity(world.player(p).capital)!;

/** A finished building placed directly (no placement rules). */
function built(world: World, p: number, type: BuildingTypeId, x: number, z: number, city: number): Building {
  const b = placeBuilding(world, p, type, x, z, 0, city, false);
  finishBuilding(world, econOf(world), b);
  return b;
}

describe('border growth', () => {
  it('has the border numbers in the data', () => {
    expect(BUILDINGS.temple.borderBonus).toBe(20);
    expect(BUILDINGS.university.borderBonus).toBe(10);
    expect(BUILDINGS.wonder.borderBonus).toBe(30);
    expect(BUILDINGS.barracks.borderBonus).toBeUndefined();
    expect(getTech('theocracy')!.borderBonus).toBe(15);
    expect(getTech('civic_2')!.borderBonus).toBe(10);
    expect(getTech('civic_4')!.borderBonus).toBe(10);
    expect(getTech('theocracy')!.effect).toContain('Territory radius +15 m');
    expect(ageBorderBonus(1)).toBe(0);
    expect(ageBorderBonus(2)).toBe(5);
    expect(ageBorderBonus(5)).toBe(20);
  });

  it('a Temple, University and Wonder push their own city out; ages and research push every city', () => {
    const world = econWorld();
    const st = econOf(world);
    const cap = capitalOf(world, 0);
    const other = capitalOf(world, 1);
    expect(cap.radius).toBe(TERRITORY_RADIUS[1]);
    const far = (r: number): number => world.territory.ownerAt(cap.x + r - 6, cap.z);

    const temple = built(world, 0, 'temple', cap.x - 30, cap.z, cap.id);
    expect(cap.radius).toBe(90);
    expect(far(90)).toBe(0);
    built(world, 0, 'university', cap.x + 30, cap.z, cap.id);
    expect(cap.radius).toBe(100);
    built(world, 0, 'wonder', cap.x, cap.z - 40, cap.id);
    expect(cap.radius).toBe(130);
    expect(far(130)).toBe(0);
    // Player 1's city is not touched by player 0's buildings.
    expect(other.radius).toBe(70);

    ageUp(world, 0, null);
    expect(world.player(0).age).toBe(2);
    expect(cap.radius).toBe(135);
    world.player(0).techs.push('theocracy');
    applyResearch(world, st, 0);
    expect(cap.radius).toBe(150);
    world.player(0).techs.push('civic_2');
    applyResearch(world, st, 0);
    expect(cap.radius).toBe(160);
    expect(cityBorderRadius(world, cap)).toBe(160);
    expect(far(160)).toBe(0);
    expect(other.radius).toBe(70);

    // The city panel's line and its sources.
    expect(borderSources(world, cap).map((s) => [s.label, s.m])).toEqual([
      ['City level 1', 70],
      ['Ages', 5],
      ['Theocracy', 15],
      ['Administration', 10],
      ['Temple', 20],
      ['University', 10],
      ['Wonder', 30],
    ]);
    expect(borderValue(cap)).toBe('160 m');
    expect(borderSourcesText(world, cap)).toBe('City level 1 70 m, Ages +5 m, Theocracy +15 m, Administration +10 m, Temple +20 m, University +10 m, Wonder +30 m');

    // A Temple taken away gives its 20 m back at once.
    removeEconomyBuilding(world, st, temple);
    expect(cap.radius).toBe(140);
  });

  it('a razed University shrinks the border on the next economy tick and the land on the next sync', () => {
    const world = econWorld();
    const cap = capitalOf(world, 0);
    const uni = built(world, 0, 'university', cap.x + 30, cap.z, cap.id);
    expect(cap.radius).toBe(80);
    const v = world.territory.version;
    razeBuilding(world, uni);
    world.step();
    expect(cap.radius).toBe(70);
    for (let i = 0; i < 20; i++) world.step();
    expect(world.territory.version).toBeGreaterThan(v);
    expect(world.territory.ownerAt(cap.x + 76, cap.z)).toBe(-1);
  });
});

describe('contested land', () => {
  it('gives a cell to the larger radius minus distance, not the nearer city', () => {
    const t = new Territory(flat(600));
    const a = plain(1, 0, 100, 204, 90);
    const b = plain(2, 1, 250, 204, 75);
    t.rebuild([a, b]);
    // At x 180: 80 m from A (90 - 80 = 10), 70 m from B (75 - 70 = 5): A holds it, though B is nearer.
    expect(t.ownerAt(180, 204)).toBe(0);
    expect(t.cityAt(180, 204)).toBe(1);
    // At x 196: A 96 m (outside), B 54 m.
    expect(t.ownerAt(196, 204)).toBe(1);
    // B's Temple: 20 m more pushes A's border back.
    b.radius = 95;
    t.rebuild([a, b]);
    expect(t.ownerAt(180, 204)).toBe(1);
    expect(t.ownerAt(156, 204)).toBe(0);
  });

  it('keeps every city its core however far a rival pushes', () => {
    const t = new Territory(flat(600));
    const a = plain(1, 0, 100, 204, 70);
    const b = plain(2, 1, 220, 204, 300);
    t.rebuild([a, b]);
    expect(t.ownerAt(100, 204)).toBe(0);
    expect(t.ownerAt(100 + CITY_CORE - 6, 204)).toBe(0);
    expect(t.ownerAt(100 - CITY_CORE + 6, 204)).toBe(0);
    expect(t.ownerAt(100 + CITY_CORE + 6, 204)).toBe(1);
  });

  it('gives a tie to the city that held the cell, else to the lower id', () => {
    // Cell centre x 180 lies 80 m from both centres: equal radii tie there.
    const early = plain(5, 1, 260, 204, 100);
    const late = plain(2, 0, 100, 204, 100);
    const t = new Territory(flat(600));
    t.rebuild([early]);
    expect(t.cityAt(180, 204)).toBe(5);
    t.rebuild([early, late]);
    expect(t.cityAt(180, 204)).toBe(5);
    t.rebuild([late, early]);
    expect(t.cityAt(180, 204)).toBe(5);
    // A fresh grid has no holder: the lower id.
    const fresh = new Territory(flat(600));
    fresh.rebuild([early, late]);
    expect(fresh.cityAt(180, 204)).toBe(2);
  });

  it('border forts still take only ground no city holds', () => {
    const w = makeWorld(flat(600));
    addCity(w, 0, 150, 300, 0, false);
    addBuilding(w, 'border_fort', 1, -1, 240, 300);
    w.territory.rebuild(w.cities, w.buildings);
    expect(w.territory.ownerAt(200, 300)).toBe(0);
    expect(w.territory.ownerAt(240, 300)).toBe(1);
  });
});

// ---- Commands and save replay ----

/** The nearest spot to (x, z) where `type` may go for `p` (spiral scan), or null. */
function spotNear(world: World, p: number, type: BuildingTypeId, x: number, z: number, maxR = 40): { x: number; z: number } | null {
  for (let r = 0; r <= maxR; r += 2) {
    const n = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / 2);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (checkPlacement(world, p, type, px, pz, 0).ok) return { x: px, z: pz };
    }
  }
  return null;
}

const citizens = (world: World, p: number): number[] =>
  world.squads.filter((s) => s.owner === p && s.type.role === 'citizen' && !s.destroyed).map((s) => s.id);

function rich(world: World, p: number): void {
  const r = world.player(p).resources;
  for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] = 5000;
}

describe('commands and replay', () => {
  it('refuses a Town Hall order too far past the border', () => {
    const world = econWorld();
    rich(world, 0);
    const cap = capitalOf(world, 0);
    // Toward the map centre, 100 m past the land.
    const dx = Math.sign(world.map.width / 2 - cap.x) || 1;
    const x = cap.x + dx * (cap.radius + 100);
    expect(foundingInReach(world, 0, x, cap.z)).toBe(false);
    let seq = world.events.lastSeq;
    const log: SimEvent[] = [];
    world.issue({ kind: 'build', player: 0, squadIds: citizens(world, 0).slice(0, 2), building: 'town_hall', x, z: cap.z, rot: 0 });
    world.step();
    seq = world.events.forEachSince(seq, (e) => log.push(e));
    expect(log.some((e) => e.kind === 'refused' && e.reason === 'Too far from your border')).toBe(true);
    expect(world.buildings.some((b) => b.type === 'town_hall' && b.state === 'site')).toBe(false);
  });

  it('replays a match with a Temple and a new city to the same territory', () => {
    const TICKS = 2400;
    const script = (w: World, t: number): Command[] => {
      const cap = capitalOf(w, 0);
      const crew = citizens(w, 0);
      if (t === 3) {
        const at = spotNear(w, 0, 'temple', cap.x - 30, cap.z + 10)!;
        return [{ kind: 'build', player: 0, squadIds: crew.slice(0, 3), building: 'temple', x: at.x, z: at.z, rot: 0 }];
      }
      if (t === 5) {
        // 50 m past the border, toward the map centre.
        const dx = Math.sign(w.map.width / 2 - cap.x) || 1;
        const dz = Math.sign(w.map.depth / 2 - cap.z) || 1;
        const r = (cap.radius + 50) / Math.SQRT2;
        const at = spotNear(w, 0, 'town_hall', cap.x + dx * r, cap.z + dz * r, 12)!;
        return [{ kind: 'build', player: 0, squadIds: crew.slice(3), building: 'town_hall', x: at.x, z: at.z, rot: 0 }];
      }
      return [];
    };
    const a = econWorld(3);
    rich(a, 0);
    a.recorder = [];
    for (let t = 0; t < TICKS; t++) {
      for (const cmd of script(a, t)) a.issue(cmd);
      a.step();
    }
    const records: CommandRecord[] = a.recorder;
    expect(records.filter((r) => r.cmd.kind === 'build')).toHaveLength(2);
    const capA = capitalOf(a, 0);
    expect(a.buildings.some((b) => b.type === 'temple' && b.state === 'done')).toBe(true);
    expect(capA.radius).toBe(90);
    expect(a.cities.filter((c) => c.owner === 0)).toHaveLength(2);

    const b = econWorld(3);
    rich(b, 0);
    let i = 0;
    for (let t = 0; t < TICKS; t++) {
      while (i < records.length && records[i]!.tick === b.tick) b.issue(records[i++]!.cmd);
      b.step();
    }
    expect(worldHash(b).all).toBe(worldHash(a).all);
    expect(Array.from(b.territory.owner)).toEqual(Array.from(a.territory.owner));
    expect(Array.from(b.territory.city)).toEqual(Array.from(a.territory.city));
    expect(b.cities.map((c) => c.radius)).toEqual(a.cities.map((c) => c.radius));
  });
});
