// The town bell (docs/TECH.md section 24.4, GDD 7.5): citizens shelter in the Town Hall, become
// untargetable, add Town Hall arrows, and come out when the bell stops or the hall falls.

import { describe, expect, it } from 'vitest';
import { TOWN_BELL } from '../../src/data/alerts';
import { BUILDINGS } from '../../src/data/buildings';
import { RANGED } from '../../src/data/weapons';
import { setFootprint } from '../../src/sim/cities/footprint';
import { hitChanceLabel } from '../../src/sim/combat';
import { isHurt } from '../../src/sim/combat/health';
import { launchFrom } from '../../src/sim/combat/projectiles';
import { combatStateOf } from '../../src/sim/combat/state';
import { structureShots, townHallArrows } from '../../src/sim/combat/structureFire';
import { footprintDistance } from '../../src/sim/combat/structureHits';
import { placeBuilding } from '../../src/sim/economy/construction';
import { shelterCapacity, shelteredIn } from '../../src/sim/fieldworks';
import { cityDefaults, razeBuilding, structureDefaults } from '../../src/sim/structures';
import type { Building, City, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { flatWorld, ofKind, run } from './combatHelpers';

/** A city of `owner` with a finished Town Hall at (x, z) facing +z (its door looks south). */
function city(world: World, owner: number, x: number, z: number): { c: City; th: Building } {
  const id = world.newCityId();
  const def = BUILDINGS.town_hall;
  const th: Building = {
    id: world.newBuildingId(),
    type: 'town_hall',
    owner,
    city: id,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: def.buildTime,
    integrity: def.integrity,
    maxIntegrity: def.integrity,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults('town_hall'),
  };
  world.addBuilding(th);
  setFootprint(world, th, true);
  const c: City = {
    id,
    owner,
    name: 'Testburg',
    x,
    z,
    level: 1,
    capital: false,
    radius: 60,
    townHall: th.id,
    region: -1,
    farmSlots: [],
    founded: 0,
    ...cityDefaults(),
  };
  world.addCity(c);
  world.territory.rebuild(world.cities);
  return { c, th };
}

const citizens = (world: World, owner: number, n: number, x: number, z: number): Squad[] => {
  const out: Squad[] = [];
  for (let i = 0; i < n; i++) out.push(world.spawnSquad(owner, 'jp_citizen', { x: x + (i % 6) * 2.5, z: z + Math.floor(i / 6) * 2.5 }, 0));
  return out;
};

describe('town bell', () => {
  it('shelters the citizens near the city, hides them and puts them out when it stops', () => {
    const world = flatWorld(1, 400);
    const { c, th } = city(world, 0, 200, 200);
    const near = citizens(world, 0, 4, 190, 240);
    const far = world.spawnSquad(0, 'jp_citizen', { x: 200, z: 330 }, 0);
    world.issue({ kind: 'ringBell', player: 0, city: c.id, on: true });
    const log = run(world, 40, () => near.every((s) => s.garrison >= 0));
    expect(ofKind(log, 'bell')).toEqual([expect.objectContaining({ city: c.id, owner: 0, on: true })]);
    expect(c.bell).toBe(true);
    for (const s of near) {
      expect(s.garrison).toBe(th.id);
      expect(s.job).toBeNull();
      expect(s.soldiers[0]!.pos.x).toBe(th.x);
      expect(s.soldiers[0]!.pos.z).toBe(th.z);
    }
    expect(far.garrison).toBe(-1);
    expect(shelteredIn(world, th.id)).toBe(4);
    // They stay inside.
    run(world, 5);
    for (const s of near) expect(s.soldiers[0]!.pos.x).toBe(th.x);

    world.issue({ kind: 'ringBell', player: 0, city: c.id, on: false });
    const off = run(world, 0.05);
    expect(ofKind(off, 'bell')).toEqual([expect.objectContaining({ city: c.id, on: false })]);
    expect(c.bell).toBe(false);
    for (const s of near) {
      expect(s.garrison).toBe(-1);
      const p = s.soldiers[0]!.pos;
      expect(footprintDistance(th, p.x, p.z)).toBeGreaterThan(1);
      expect(footprintDistance(th, p.x, p.z)).toBeLessThan(8);
      expect(world.map.nav.isWalkable(p.x, p.z)).toBe(true);
    }
    expect(shelteredIn(world, th.id)).toBe(0);
  });

  it('sheltered citizens cannot be targeted or hit', () => {
    const world = flatWorld(2, 400);
    const { c, th } = city(world, 0, 200, 200);
    const folk = citizens(world, 0, 3, 195, 215);
    world.issue({ kind: 'ringBell', player: 0, city: c.id, on: true });
    run(world, 30, () => folk.every((s) => s.garrison >= 0));
    expect(folk.every((s) => s.garrison === th.id)).toBe(true);
    // Enemy archers right by the hall find no target among them.
    const archers = world.spawnSquad(1, 'en_longbowman', { x: 200, z: 240 }, Math.PI);
    expect(hitChanceLabel(world, archers, folk[0]!)).toBeNull();
    world.issue({ kind: 'attack', squadIds: [archers.id], target: folk[0]!.id });
    // A stone bursting on the hall hurts nobody inside.
    const cs = combatStateOf(world);
    const w = RANGED.trebuchet;
    launchFrom(world, cs, 'stone', w, 1, -1, null, -1, 200, 30, 300, th.x, world.groundY(th.x, th.z), th.z, 3, null, null, 'miss');
    run(world, 4);
    expect(archers.order.kind).not.toBe('attack');
    expect(folk.every((s) => s.soldiers[0]!.alive && !isHurt(s))).toBe(true);
    expect(folk.some((s) => archers.target === s.id)).toBe(false);
  });

  it('the Town Hall shoots one more arrow per volley for each few sheltered citizens', () => {
    const world = flatWorld(3, 400);
    const { c, th } = city(world, 0, 200, 200);
    expect(structureShots(world, th)).toBe(1);
    citizens(world, 0, 5, 190, 230);
    world.issue({ kind: 'ringBell', player: 0, city: c.id, on: true });
    run(world, 40, () => shelteredIn(world, th.id) === 5);
    expect(shelteredIn(world, th.id)).toBe(5);
    expect(structureShots(world, th)).toBe(1 + Math.ceil(5 / TOWN_BELL.citizensPerArrow));
    expect(townHallArrows(world, th, 1)).toBe(2);
    expect(townHallArrows(world, th, TOWN_BELL.capacity)).toBe(1 + Math.ceil(TOWN_BELL.capacity / TOWN_BELL.citizensPerArrow));
  });

  it('an empty Town Hall shoots slowly, a full one about five times as much, in bursts', () => {
    const shotsOf = (full: boolean): number[] => {
      const world = flatWorld(7, 400);
      const { c, th } = city(world, 0, 200, 200);
      if (full) {
        citizens(world, 0, TOWN_BELL.capacity, 185, 225);
        world.issue({ kind: 'ringBell', player: 0, city: c.id, on: true });
        run(world, 60, () => shelteredIn(world, th.id) === TOWN_BELL.capacity);
        expect(shelteredIn(world, th.id)).toBe(TOWN_BELL.capacity);
      }
      // Enemies 38 m north of the hall (inside its 48 m arrows) that never shoot back.
      const foes = [0, 1, 2].map((k) => world.spawnSquad(1, 'jp_yari_ashigaru', { x: 185 + k * 15, z: 162 }, 0));
      world.issue({ kind: 'setStance', squadIds: foes.map((f) => f.id), stance: 'holdFire' });
      const log = run(world, 36);
      return ofKind(log, 'structureShot')
        .filter((s) => s.building === th.id)
        .map((s) => s.tick);
    };
    const empty = shotsOf(false);
    const full = shotsOf(true);
    expect(empty.length).toBeGreaterThanOrEqual(9);
    expect(empty.length).toBeLessThanOrEqual(14);
    const ratio = full.length / empty.length;
    expect(ratio).toBeGreaterThan(4);
    expect(ratio).toBeLessThan(6.5);
    // A full hall's volley is a burst: its arrows are at most 3 ticks apart, never two in one tick,
    // and the volleys start at least 2.4 s apart.
    const starts: number[] = [];
    for (let i = 0; i < full.length; i++) {
      if (i > 0) expect(full[i]!).toBeGreaterThan(full[i - 1]!);
      if (i === 0 || full[i]! - full[i - 1]! > 3) starts.push(full[i]!);
    }
    for (let i = 1; i < starts.length; i++) expect((starts[i]! - starts[i - 1]!) * 0.05).toBeGreaterThanOrEqual(2.4);
    expect(full.length / starts.length).toBeGreaterThan(4);
  });

  it('counts per city: only the hall whose bell rings shoots more', () => {
    const world = flatWorld(5, 400);
    const a = city(world, 0, 120, 120);
    const b = city(world, 0, 300, 300);
    citizens(world, 0, 6, 110, 150);
    world.issue({ kind: 'ringBell', player: 0, city: a.c.id, on: true });
    run(world, 40, () => shelteredIn(world, a.th.id) === 6);
    expect(structureShots(world, a.th)).toBe(1 + Math.ceil(6 / TOWN_BELL.citizensPerArrow));
    expect(structureShots(world, b.th)).toBe(1);
  });

  it('holds at most its capacity; a razed Town Hall throws everyone out', () => {
    const world = flatWorld(4, 400);
    const { c, th } = city(world, 0, 200, 200);
    // Level 1: the base plus one level's worth.
    const cap = shelterCapacity(world, th);
    expect(cap).toBe(TOWN_BELL.capacity + TOWN_BELL.perLevel);
    const folk = citizens(world, 0, cap + 2, 185, 225);
    world.issue({ kind: 'ringBell', player: 0, city: c.id, on: true });
    run(world, 60, () => shelteredIn(world, th.id) === cap);
    run(world, 5);
    expect(shelteredIn(world, th.id)).toBe(cap);
    expect(folk.filter((s) => s.garrison >= 0)).toHaveLength(cap);
    razeBuilding(world, th);
    const log = run(world, 0.05);
    expect(ofKind(log, 'bell')).toEqual([expect.objectContaining({ city: c.id, on: false })]);
    expect(c.bell).toBe(false);
    expect(folk.every((s) => s.garrison === -1)).toBe(true);
  });

  it('refuses another player and a city without a Town Hall', () => {
    const world = flatWorld(5, 400);
    const { c, th } = city(world, 0, 200, 200);
    world.issue({ kind: 'ringBell', player: 1, city: c.id, on: true });
    expect(ofKind(run(world, 0.05), 'refused')[0]?.reason).toBe('Not your city');
    razeBuilding(world, th);
    world.issue({ kind: 'ringBell', player: 0, city: c.id, on: true });
    expect(ofKind(run(world, 0.05), 'refused')[0]?.reason).toBe('No Town Hall to shelter in');
    expect(c.bell).toBe(false);
  });

  it('leaves alone a citizen the player orders elsewhere while it rings', () => {
    const world = flatWorld(6, 400);
    const { c } = city(world, 0, 200, 200);
    const [a, b] = citizens(world, 0, 2, 190, 260);
    world.issue({ kind: 'ringBell', player: 0, city: c.id, on: true });
    run(world, 1);
    world.issue({ kind: 'move', squadIds: [b!.id], target: { x: 300, z: 300 }, facing: null, frontage: null });
    run(world, 40);
    expect(a!.garrison).toBeGreaterThan(0);
    expect(b!.garrison).toBe(-1);
    expect(b!.anchor.x).toBeGreaterThan(280);
  });
});

describe('shelter places (play-test round 10)', () => {
  /** A finished own fort of player 0 at (x, z), its door to the south (+z). */
  const fort = (world: World, type: 'watch_fort' | 'border_fort', x: number, z: number): Building => placeBuilding(world, 0, type, x, z, 0, -1, true);
  /** Living men inside building `id` (by Squad.garrison). */
  const inside = (folk: Squad[], id: number): number => folk.filter((s) => !s.destroyed && s.garrison === id).length;

  it('a Town Hall holds 5 more per city level, a fort 20 and a Watch Fort 10', () => {
    const world = flatWorld(11, 400);
    const { c, th } = city(world, 0, 200, 200);
    c.level = 0;
    expect(shelterCapacity(world, th)).toBe(20);
    c.level = 5;
    expect(shelterCapacity(world, th)).toBe(45);
    expect(shelterCapacity(world, fort(world, 'watch_fort', 100, 100))).toBe(10);
    expect(shelterCapacity(world, fort(world, 'border_fort', 300, 100))).toBe(20);
    expect(shelterCapacity(world, placeBuilding(world, 0, 'house', 100, 300, 0, c.id, true))).toBe(0);
  });

  it('citizens fill the nearest Watch Fort first, the rest run to the Town Hall', () => {
    const world = flatWorld(12, 400);
    const { c, th } = city(world, 0, 200, 200);
    const wf = fort(world, 'watch_fort', 200, 275);
    const folk = citizens(world, 0, 14, 188, 250);
    world.issue({ kind: 'ringBell', player: 0, city: c.id, on: true });
    run(world, 60, () => folk.every((s) => s.garrison >= 0));
    expect(inside(folk, wf.id)).toBe(TOWN_BELL.watchCapacity);
    expect(inside(folk, th.id)).toBe(14 - TOWN_BELL.watchCapacity);
    expect(shelteredIn(world, wf.id)).toBe(TOWN_BELL.watchCapacity);
    // They stay inside at the fort's centre.
    run(world, 3);
    for (const s of folk.filter((q) => q.garrison === wf.id)) {
      expect(s.soldiers[0]!.pos.x).toBe(wf.x);
      expect(s.soldiers[0]!.pos.z).toBe(wf.z);
    }
    // Release: everyone comes out by their own door.
    world.issue({ kind: 'ringBell', player: 0, city: c.id, on: false });
    run(world, 0.05);
    expect(folk.every((s) => s.garrison === -1)).toBe(true);
    const out = folk.filter((s) => footprintDistance(wf, s.soldiers[0]!.pos.x, s.soldiers[0]!.pos.z) < 8);
    expect(out).toHaveLength(TOWN_BELL.watchCapacity);
    expect(shelteredIn(world, wf.id)).toBe(0);
  });

  it('a citizen ordered away or killed on the way frees its room in the fort', () => {
    const world = flatWorld(13, 400);
    const { c, th } = city(world, 0, 200, 200);
    const wf = fort(world, 'watch_fort', 200, 275);
    const folk = citizens(world, 0, TOWN_BELL.watchCapacity, 188, 250);
    world.issue({ kind: 'ringBell', player: 0, city: c.id, on: true });
    run(world, 0.2);
    // One is sent elsewhere, one dies: two rooms in the fort are free again.
    world.issue({ kind: 'move', squadIds: [folk[0]!.id], target: { x: 350, z: 350 }, facing: null, frontage: null });
    folk[1]!.soldiers[0]!.alive = false;
    run(world, 0.5);
    const late = citizens(world, 0, 2, 192, 258);
    const all = late.concat(folk.slice(2));
    run(world, 60, () => all.every((s) => s.garrison >= 0));
    expect(late.every((s) => s.garrison === wf.id)).toBe(true);
    expect(inside(world.squads, th.id)).toBe(0);
    expect(shelteredIn(world, wf.id)).toBe(TOWN_BELL.watchCapacity);
    expect(folk[0]!.garrison).toBe(-1);
  });

  it('a razed fort puts its men out and they run on to the Town Hall', () => {
    const world = flatWorld(14, 400);
    const { c, th } = city(world, 0, 200, 200);
    const bf = fort(world, 'border_fort', 200, 275);
    const folk = citizens(world, 0, 5, 188, 250);
    world.issue({ kind: 'ringBell', player: 0, city: c.id, on: true });
    run(world, 60, () => folk.every((s) => s.garrison >= 0));
    expect(inside(folk, bf.id)).toBe(5);
    razeBuilding(world, bf);
    run(world, 0.1);
    expect(folk.every((s) => s.garrison === -1)).toBe(true);
    expect(c.bell).toBe(true);
    run(world, 60, () => folk.every((s) => s.garrison >= 0));
    expect(inside(folk, th.id)).toBe(5);
  });

  it('sheltered citizens add arrows to a fort; a Watch Fort shoots only with them', () => {
    const world = flatWorld(15, 400);
    const { c } = city(world, 0, 200, 200);
    const wf = fort(world, 'watch_fort', 200, 275);
    const bf = fort(world, 'border_fort', 120, 230);
    expect(structureShots(world, wf)).toBe(0);
    expect(structureShots(world, bf)).toBe(6);
    const folk = citizens(world, 0, 7, 188, 250).concat(citizens(world, 0, 7, 125, 212));
    world.issue({ kind: 'ringBell', player: 0, city: c.id, on: true });
    run(world, 60, () => folk.every((s) => s.garrison >= 0));
    expect(shelteredIn(world, wf.id)).toBe(7);
    expect(shelteredIn(world, bf.id)).toBe(7);
    expect(structureShots(world, wf)).toBe(Math.ceil(7 / TOWN_BELL.citizensPerArrow));
    expect(structureShots(world, bf)).toBe(6 + Math.ceil(7 / TOWN_BELL.citizensPerArrow));
    // The watch fort shoots at enemies in reach.
    const foes = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 200, z: 310 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [foes.id], stance: 'holdFire' });
    const log = run(world, 12);
    expect(ofKind(log, 'structureShot').filter((s) => s.building === wf.id).length).toBeGreaterThan(0);
  });
});

describe('sheltered citizens and the fight outside', () => {
  it('an enemy in a duel with a citizen lets go once it is inside', () => {
    const world = flatWorld(7, 400);
    const { th } = city(world, 0, 200, 200);
    const cit = world.spawnSquad(0, 'jp_citizen', { x: 200, z: 230 }, 0);
    const foes = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 200, z: 231.5 }, Math.PI);
    const man = cit.soldiers[0]!;
    const e = foes.soldiers[0]!;
    e.foe = man.id;
    // Inside the hall (as the bell puts it) though still standing right by the enemy.
    cit.garrison = th.id;
    run(world, 0.05);
    expect(e.foe).not.toBe(man.id);
    run(world, 2);
    expect(man.alive).toBe(true);
    expect(isHurt(cit)).toBe(false);
    expect(foes.soldiers.every((s) => s.foe !== man.id)).toBe(true);
  });

  it('citizens inside carry no suppression', () => {
    const world = flatWorld(8, 400);
    const { th } = city(world, 0, 200, 200);
    const cit = world.spawnSquad(0, 'jp_citizen', { x: 200, z: 230 }, 0);
    cit.garrison = th.id;
    cit.suppression = 0.6;
    run(world, 0.05);
    expect(cit.suppression).toBe(0);
    expect(cit.retreating).toBe(false);
  });
});
