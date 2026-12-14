// Healing in own cities (play-test round 1, docs/TECH.md section 32): military squads that stand
// still in an own city's core, out of combat, heal one wounded soldier at a time, then refill missing
// soldiers for a share of the unit's price.

import { describe, expect, it } from 'vitest';
import { planFarmSlots } from '../../src/sim/cities';
import { combatStateOf, squadCombatOf } from '../../src/sim/combat/state';
import { killSoldier } from '../../src/sim/combat/damage';
import { woundSquad, woundSteps } from '../../src/sim/combat/health';
import { cityCoreAt, cityHealNeed, cityHealState, civilTypeId, setupSkirmishPlayer } from '../../src/sim/economy';
import {
  CITY_HEAL_QUIET,
  CITY_HEAL_RADIUS,
  CITY_REFILL_EVERY,
  CITY_WOUND_EVERY,
  MUSTER_REFILL,
} from '../../src/sim/economy/tuning';
import { cityRadiusOf } from '../../src/sim/cities/territory';
import { applyFortCommand, cityInside, insideAt } from '../../src/sim/forts';
import { squadLayout } from '../../src/sim/units/formation';
import type { Building, City, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { worldHash } from '../../src/save/hash';
import { addBuilding, addCity, flat, makeWorld, rich } from './fortsHelpers';
import { flatMap, PLAYERS, slotWorld } from './helpers';

const TYPE = 'jp_yari_ashigaru';

function skirmish(seed = 5): World {
  const world = new World(flatMap(640), { players: PLAYERS, seed });
  for (const p of world.players) setupSkirmishPlayer(world, p.id);
  for (const ps of world.playerStates) ps.governor = 'off';
  return world;
}

const capitalOf = (world: World, p: number): City => world.getCity(world.player(p).capital)!;

function hallOf(world: World, c: City): { x: number; z: number } {
  const th = world.getBuilding(c.townHall);
  return { x: th?.x ?? c.x, z: th?.z ?? c.z };
}

/** A spot `d` m from the city's hall whose ground is clear for a squad (8 m round it walkable). */
function clearSpot(world: World, c: City, d: number): { x: number; z: number } {
  const h = hallOf(world, c);
  const nav = world.map.nav;
  for (let k = 0; k < 64; k++) {
    const a = (k / 64) * Math.PI * 2;
    const x = h.x + Math.sin(a) * d;
    const z = h.z + Math.cos(a) * d;
    let ok = true;
    for (let dx = -8; dx <= 8 && ok; dx += 2) for (let dz = -8; dz <= 8 && ok; dz += 2) ok = nav.isWalkable(x + dx, z + dz);
    if (ok) return { x, z };
  }
  throw new Error('no clear spot');
}

function squadAt(world: World, owner: number, x: number, z: number, type = TYPE): Squad {
  const sq = world.spawnSquad(owner, type, { x, z }, 0);
  sq.stance = 'standGround';
  return sq;
}

function run(world: World, seconds: number, log: SimEvent[] = [], each?: () => void): SimEvent[] {
  let seq = world.events.lastSeq;
  const ticks = Math.round(seconds * 20);
  for (let t = 0; t < ticks; t++) {
    each?.();
    world.step();
    seq = world.events.forEachSince(seq, (e) => log.push(e));
  }
  return log;
}

const ofKind = <K extends SimEvent['kind']>(log: SimEvent[], kind: K, squad?: number): Extract<SimEvent, { kind: K }>[] =>
  log.filter((e) => e.kind === kind && (squad === undefined || (e as { squad?: number }).squad === squad)) as Extract<
    SimEvent,
    { kind: K }
  >[];

// Play-test round 13: wounds are the squad's HP pool; one old wound is one healing step (WOUND_SHARE of a man).
const woundedOf = (sq: Squad): number => woundSteps(sq);
const aliveOf = (sq: Squad): number => sq.soldiers.filter((s) => s.alive).length;

function wound(sq: Squad, n: number): void {
  woundSquad(sq, n);
}

function kill(world: World, sq: Squad, n: number): void {
  const cs = combatStateOf(world);
  let k = 0;
  for (const so of [...sq.soldiers].reverse()) {
    if (!so.alive || k >= n) continue;
    killSoldier(world, cs, so, sq, null, 'melee', so.pos.x, so.pos.z + 1, 0);
    k++;
  }
}

/** Plenty of every resource for player p. */
function fund(world: World, p: number, n = 10000): void {
  const r = world.player(p).resources;
  for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] = n;
}

describe('healing in own cities', () => {
  it('heals anywhere within the city limits, not only near the Town Hall (play-test round 9)', () => {
    const world = skirmish();
    const cap = capitalOf(world, 0);
    expect(cityRadiusOf(cap)).toBeGreaterThan(CITY_HEAL_RADIUS + 10);
    const p = clearSpot(world, cap, cityRadiusOf(cap) - 8);
    const sq = squadAt(world, 0, p.x, p.z);
    expect(cityCoreAt(world, 0, sq.anchor.x, sq.anchor.z)?.id).toBe(cap.id);
    wound(sq, 2);
    run(world, 2 * CITY_WOUND_EVERY + 2.1);
    expect(woundedOf(sq)).toBe(0);
  });

  it('heals wounded soldiers one at a time while resting near the Town Hall', () => {
    const world = skirmish();
    const p = clearSpot(world, capitalOf(world, 0), 25);
    const sq = squadAt(world, 0, p.x, p.z);
    expect(cityCoreAt(world, 0, sq.anchor.x, sq.anchor.z)?.id).toBe(capitalOf(world, 0).id);
    wound(sq, 4);
    const log = run(world, 3);
    expect(ofKind(log, 'healed')).toHaveLength(0);
    run(world, 2.1, log);
    expect(ofKind(log, 'healed').length).toBeGreaterThanOrEqual(1);
    expect(cityHealState(world, sq)).toBe('healing');
    run(world, 4 * CITY_WOUND_EVERY + 2 - 5.1, log);
    const healed = ofKind(log, 'healed');
    expect(healed).toHaveLength(4);
    expect(woundedOf(sq)).toBe(0);
    for (const e of healed) {
      expect(e.squad).toBe(sq.id);
      expect(e.owner).toBe(0);
    }
    for (let i = 1; i < healed.length; i++) expect(healed[i]!.tick - healed[i - 1]!.tick).toBeGreaterThanOrEqual(3 * 20);
    // Full and unhurt: nothing more to do.
    run(world, 1.1);
    expect(cityHealState(world, sq)).toBe('none');
  });

  it('does not heal outside the city limits, while moving, in an enemy city, or for citizens', () => {
    const world = skirmish();
    const cap = capitalOf(world, 0);
    const far = clearSpot(world, cap, cityRadiusOf(cap) + 12);
    const out = squadAt(world, 0, far.x, far.z);
    expect(cityCoreAt(world, 0, out.anchor.x, out.anchor.z)).toBeNull();
    wound(out, 3);

    const near = clearSpot(world, cap, 25);
    const mover = squadAt(world, 0, near.x, near.z);
    wound(mover, 3);
    const h = hallOf(world, cap);

    const ep = clearSpot(world, capitalOf(world, 1), 25);
    const raider = squadAt(world, 0, ep.x, ep.z);
    wound(raider, 3);

    const cp = clearSpot(world, cap, 30);
    const citizens = squadAt(world, 0, cp.x, cp.z, civilTypeId('japan', 'citizen'));
    wound(citizens, 1);

    let t = 0;
    run(world, 30, [], () => {
      if (t++ % 60 === 0 && t < 20 * 20) {
        const a = t * 0.37;
        world.issue({ kind: 'move', squadIds: [mover.id], target: { x: h.x + Math.sin(a) * 25, z: h.z + Math.cos(a) * 25 }, facing: null, frontage: null });
      }
    });
    expect(woundedOf(out)).toBe(3);
    expect(woundedOf(raider)).toBeGreaterThan(0);
    expect(woundedOf(citizens)).toBe(1);
    expect(cityHealState(world, out)).toBe('none');
  });

  it('a squad walking about inside its city heals too (play-test round 10: was kept wounded)', () => {
    const world = skirmish();
    const cap = capitalOf(world, 0);
    const h = hallOf(world, cap);
    const near = clearSpot(world, cap, 25);
    const sq = squadAt(world, 0, near.x, near.z);
    wound(sq, 3);
    let t = 0;
    let a = Math.atan2(near.x - h.x, near.z - h.z);
    run(world, 20, [], () => {
      if (t++ % 60 === 0) {
        a += 1.1;
        world.issue({ kind: 'move', squadIds: [sq.id], target: { x: h.x + Math.sin(a) * 25, z: h.z + Math.cos(a) * 25 }, facing: null, frontage: null });
      }
    });
    expect(woundedOf(sq)).toBe(0);
  });

  it('heals with an enemy close by, but not while it fights (play-test round 10)', () => {
    const world = skirmish();
    const cap = capitalOf(world, 0);
    const p = clearSpot(world, cap, 25);
    const sq = squadAt(world, 0, p.x, p.z);
    wound(sq, 2);
    const foe = world.spawnSquad(1, 'en_billman', { x: p.x + 22, z: p.z }, 0);
    foe.stance = 'holdFire';
    run(world, 0.2);
    expect(squadCombatOf(sq).enemyGap).toBeLessThan(40);
    // The enemy stands near and does nothing: the defenders heal anyway.
    run(world, 2 * CITY_WOUND_EVERY + 2, [], () => {
      foe.order = { kind: 'hold' };
    });
    expect(woundedOf(sq)).toBe(0);
    // Striking at the enemy, it does not heal.
    wound(sq, 2);
    const log = run(world, 10, [], () => {
      foe.order = { kind: 'hold' };
      squadCombatOf(sq).struckAt = world.time;
    });
    expect(ofKind(log, 'healed', sq.id)).toHaveLength(0);
    const late = run(world, CITY_HEAL_QUIET + CITY_WOUND_EVERY + 1.1, [], () => {
      foe.order = { kind: 'hold' };
    });
    expect(ofKind(late, 'healed', sq.id).length).toBeGreaterThanOrEqual(1);
  });

  it('waits while recently attacked, shot at or striking', () => {
    for (const field of ['attackedAt', 'shotAt', 'struckAt'] as const) {
      const world = skirmish();
      const p = clearSpot(world, capitalOf(world, 0), 25);
      const sq = squadAt(world, 0, p.x, p.z);
      wound(sq, 2);
      let t = 0;
      const early = run(world, 10, [], () => {
        if (t++ % 20 === 0) squadCombatOf(sq)[field] = world.time;
      });
      expect(ofKind(early, 'healed')).toHaveLength(0);
      const late = run(world, CITY_HEAL_QUIET + CITY_WOUND_EVERY + 1.1);
      expect(ofKind(late, 'healed', sq.id).length).toBeGreaterThanOrEqual(1);
    }
  });

  it('refills missing soldiers one at a time for a share of the price, after the wounds', () => {
    const world = skirmish();
    const p = clearSpot(world, capitalOf(world, 0), 25);
    const sq = squadAt(world, 0, p.x, p.z);
    const size = sq.type.squadSize;
    const cost = sq.type.cost;
    wound(sq, 2);
    kill(world, sq, 2);
    const before = sq.soldiers.length;
    const limit = world.soldierIdLimit;
    fund(world, 0);
    const ps = world.player(0);
    const log: SimEvent[] = [];
    const paid: number[] = [];
    let seq = world.events.lastSeq;
    for (let t = 0; t < 20 * (2 * CITY_WOUND_EVERY + 2 * CITY_REFILL_EVERY + 3); t++) {
      const food = ps.resources.food;
      world.step();
      let joined = false;
      seq = world.events.forEachSince(seq, (e) => {
        log.push(e);
        if (e.kind === 'reinforced') joined = true;
      });
      if (joined) paid.push(food - ps.resources.food);
    }
    const kinds = log.filter((e) => e.kind === 'healed' || e.kind === 'reinforced').map((e) => e.kind);
    expect(kinds).toEqual(['healed', 'healed', 'reinforced', 'reinforced']);
    expect(aliveOf(sq)).toBe(size);
    expect(sq.soldiers.length).toBe(before + 2);
    expect(sq.soldiers.filter((s) => !s.alive)).toHaveLength(2);
    const joins = ofKind(log, 'reinforced');
    expect(joins[1]!.tick - joins[0]!.tick).toBe(CITY_REFILL_EVERY * 20);
    for (const e of joins) {
      expect(e.soldier).toBeGreaterThanOrEqual(limit);
      expect(world.squadOfSoldier(e.soldier)).toBe(sq);
      expect(world.soldier(e.soldier)?.alive).toBe(true);
      expect(e.squad).toBe(sq.id);
    }
    // Each join takes its share of the food price (income may come in the same tick, so near).
    for (const d of paid) expect(d).toBeCloseTo((cost.food ?? 0) / size, 0);
    // Full again: no more joins.
    const after = run(world, CITY_REFILL_EVERY + 2);
    expect(ofKind(after, 'reinforced')).toHaveLength(0);
  });

  it('pays exactly 1 / squadSize of the price per soldier', () => {
    const world = skirmish();
    const p = clearSpot(world, capitalOf(world, 0), 25);
    const sq = squadAt(world, 0, p.x, p.z);
    kill(world, sq, 1);
    const ps = world.player(0);
    fund(world, 0, 1000);
    // Watch the resources only around the tick the soldier joins.
    let seq = world.events.lastSeq;
    let delta: Record<string, number> | null = null;
    for (let t = 0; t < 20 * (CITY_REFILL_EVERY + 2) && delta === null; t++) {
      const snap = { ...ps.resources };
      world.step();
      let joined = false;
      seq = world.events.forEachSince(seq, (e) => {
        if (e.kind === 'reinforced') joined = true;
      });
      if (joined) {
        delta = {};
        for (const k of Object.keys(snap) as (keyof typeof snap)[]) delta[k] = snap[k] - ps.resources[k];
      }
    }
    expect(delta).not.toBeNull();
    for (const [k, v] of Object.entries(sq.type.cost)) {
      if (!(v > 0)) continue;
      expect(delta![k]).toBeGreaterThan(0);
      expect(delta![k]!).toBeCloseTo(v / sq.type.squadSize, 0);
    }
  });

  it('waits silently when the refill is unaffordable, then joins as soon as it can pay', () => {
    const world = skirmish();
    const p = clearSpot(world, capitalOf(world, 0), 25);
    const sq = squadAt(world, 0, p.x, p.z);
    kill(world, sq, 1);
    const ps = world.player(0);
    let t = 0;
    const log = run(world, CITY_REFILL_EVERY + 4, [], () => {
      if (t++ % 10 === 0) for (const k of Object.keys(ps.resources) as (keyof typeof ps.resources)[]) ps.resources[k] = 0;
    });
    expect(ofKind(log, 'reinforced')).toHaveLength(0);
    expect(log.some((e) => e.kind === 'refused')).toBe(false);
    expect(cityHealState(world, sq)).toBe('waiting');
    const need = cityHealNeed(world, sq);
    expect(need).not.toBeNull();
    expect(sq.type.cost[need!]).toBeGreaterThan(0);
    fund(world, 0);
    const later = run(world, 1.1);
    expect(ofKind(later, 'reinforced', sq.id)).toHaveLength(1);
    expect(cityHealState(world, sq)).toBe('none');
  });

  it('the new soldier walks to his slot and the squad settles', () => {
    const world = skirmish();
    const p = clearSpot(world, capitalOf(world, 0), 25);
    const sq = squadAt(world, 0, p.x, p.z);
    run(world, 2);
    kill(world, sq, 1);
    fund(world, 0);
    const log = run(world, CITY_REFILL_EVERY + 1.1);
    const join = ofKind(log, 'reinforced', sq.id)[0]!;
    expect(join).toBeDefined();
    run(world, 15);
    expect(sq.moving).toBe(false);
    const alive = sq.soldiers.filter((s) => s.alive);
    const slots = alive.map((s) => s.slot).sort((a, b) => a - b);
    expect(slots).toEqual(alive.map((_, i) => i));
    const offsets = squadLayout(sq.type, alive.length, sq.files, sq.formation);
    const so = world.soldier(join.soldier)!;
    const at = slotWorld(sq, offsets, so.slot);
    expect(Math.hypot(so.pos.x - at.x, so.pos.z - at.z)).toBeLessThan(1.5);
  });

  it('no healing while the city water is cut', () => {
    const world = skirmish();
    const cap = capitalOf(world, 0);
    expect(cap.water).toBeNull();
    cap.waterCut = true;
    const p = clearSpot(world, cap, 25);
    const sq = squadAt(world, 0, p.x, p.z);
    wound(sq, 2);
    run(world, 15);
    expect(woundedOf(sq)).toBe(2);
    cap.waterCut = false;
    const log = run(world, CITY_WOUND_EVERY + 1.1);
    expect(ofKind(log, 'healed', sq.id).length).toBeGreaterThanOrEqual(1);
  });

  it('is deterministic', () => {
    const script = (): string => {
      const world = skirmish(11);
      const p = clearSpot(world, capitalOf(world, 0), 25);
      const sq = squadAt(world, 0, p.x, p.z);
      wound(sq, 3);
      kill(world, sq, 3);
      fund(world, 0);
      run(world, 60);
      expect(aliveOf(sq)).toBe(sq.type.squadSize);
      return worldHash(world).all;
    };
    expect(script()).toBe(script());
  });
});

describe('healing the defenders of a city (play-test round 10)', () => {
  it('a squad on Defend City at half strength, an enemy near, heals and refills to full; new men come out of a Town Hall or barracks door', () => {
    const world = skirmish();
    const cap = capitalOf(world, 0);
    const p = clearSpot(world, cap, 25);
    const sq = world.spawnSquad(0, TYPE, p, 0);
    world.issue({ kind: 'createArmy', player: 0, squadIds: [sq.id] });
    world.step();
    const army = world.armies[world.armies.length - 1]!;
    world.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'defendCity', city: cap.id } });
    world.step();
    const size = sq.type.squadSize;
    const lost = Math.floor(size / 2);
    wound(sq, 2);
    kill(world, sq, lost);
    fund(world, 0);
    // An enemy squad stands at the edge of the city limits and does nothing.
    const edge = clearSpot(world, cap, cityRadiusOf(cap) + 10);
    const foe = world.spawnSquad(1, 'en_billman', edge, 0);
    foe.stance = 'holdFire';
    const houses = world.buildings.filter((b) => b.owner === 0 && b.city === cap.id && b.state === 'done' && (b.type === 'town_hall' || b.type === 'barracks'));
    expect(houses.length).toBeGreaterThan(0);
    const log = run(world, 2 * CITY_WOUND_EVERY + lost * CITY_REFILL_EVERY + 6, [], () => {
      foe.order = { kind: 'hold' };
    });
    expect(woundedOf(sq)).toBe(0);
    expect(aliveOf(sq)).toBe(size);
    const joins = ofKind(log, 'reinforced', sq.id);
    expect(joins).toHaveLength(lost);
    // Each man steps out next to a door and walks to the squad from there.
    for (const e of joins) {
      const gap = Math.min(...houses.map((b) => Math.hypot(b.x - e.x, b.z - e.z) - Math.max(b.w, b.d) / 2));
      expect(gap).toBeLessThan(6);
    }
  });

  it('an own Temple near the squad heals it 3 times faster; healing buildings are not needed', () => {
    const count = (temple: boolean): number => {
      const world = skirmish();
      const cap = capitalOf(world, 0);
      const p = clearSpot(world, cap, 30);
      if (temple) addBuilding(world, 'temple', 0, cap.id, p.x + 14, p.z);
      const sq = squadAt(world, 0, p.x - 4, p.z);
      // Round 13: a squad holds at most 1 / WOUND_SHARE healing steps (one man's worth of hurt).
      wound(sq, 4);
      const log = run(world, 2 * CITY_WOUND_EVERY + 1.1);
      return ofKind(log, 'healed', sq.id).length;
    };
    const plain = count(false);
    const fast = count(true);
    expect(plain).toBeGreaterThanOrEqual(2);
    expect(fast).toBeGreaterThanOrEqual(plain * 2);
    expect(fast).toBeLessThanOrEqual(4);
  });
});

const PIECES = new Set(['wall', 'gate', 'tower']);

/** Player 1's second city at (150, 200) inside a finished Roomy ring (as in captureWalls.test.ts), wide enough to reach past 50 m. */
function walledRoomy(): { world: World; city: City; pieces: Building[] } {
  const world = makeWorld(flat(400));
  addCity(world, 0, 330, 60);
  addCity(world, 1, 330, 330);
  const city = addCity(world, 1, 150, 200, 0, false);
  addBuilding(world, 'barracks', 1, city.id, 200, 200);
  addBuilding(world, 'market', 1, city.id, 100, 200);
  addBuilding(world, 'library', 1, city.id, 150, 150);
  addBuilding(world, 'barracks', 1, city.id, 150, 250);
  city.farmSlots = planFarmSlots(world, city);
  city.level = 5;
  // Level 5 territory (the fixture made it at level 1).
  city.radius = 110;
  world.territory.rebuild(world.cities);
  rich(world, 1);
  for (const ps of world.playerStates) ps.governor = 'off';
  applyFortCommand(world, { kind: 'fortify', player: 1, city: city.id, layout: 'roomy' });
  const pieces = world.buildings.filter((b) => b.city === city.id && PIECES.has(b.type));
  for (const b of pieces) {
    b.state = b.type === 'tower' ? 'site' : 'done';
    b.integrity = b.maxIntegrity;
  }
  world.step();
  return { world, city, pieces };
}

describe('healing inside wall rings', () => {
  it('counts the ground inside the rings beyond 50 m, not beyond the city limits, and refills twice as fast in a Roomy ring', () => {
    const { world, city } = walledRoomy();
    expect(city.fortLayout).toBe('roomy');
    const inside = cityInside(world, city)!;
    expect(inside).not.toBeNull();
    const h = hallOf(world, city);
    const nav = world.map.nav;
    // A clear spot inside the ring, as far from the hall as there is.
    let best: { x: number; z: number; d: number } | null = null;
    for (let x = h.x - 120; x <= h.x + 120; x += 2) {
      for (let z = h.z - 120; z <= h.z + 120; z += 2) {
        let ok = true;
        for (let dx = -6; dx <= 6 && ok; dx += 2) for (let dz = -6; dz <= 6 && ok; dz += 2) ok = nav.isWalkable(x + dx, z + dz) && insideAt(inside, x + dx, z + dz);
        if (!ok) continue;
        const d = Math.hypot(x - h.x, z - h.z);
        if (best === null || d > best.d) best = { x, z, d };
      }
    }
    expect(best).not.toBeNull();
    const sq = squadAt(world, 1, best!.x, best!.z, 'en_billman');
    expect(best!.d).toBeGreaterThan(CITY_HEAL_RADIUS + 10);
    expect(cityCoreAt(world, 1, sq.anchor.x, sq.anchor.z)?.id).toBe(city.id);
    // Outside the ring and beyond the city limits does not count.
    const outD = Math.max(best!.d + 20, Math.hypot(city.x - h.x, city.z - h.z) + cityRadiusOf(city) + 10);
    let outSpot: { x: number; z: number } | null = null;
    for (let k = 0; k < 64 && outSpot === null; k++) {
      const a = (k / 64) * Math.PI * 2;
      const x = h.x + Math.sin(a) * outD;
      const z = h.z + Math.cos(a) * outD;
      let ok = true;
      for (let dx = -6; dx <= 6 && ok; dx += 2) for (let dz = -6; dz <= 6 && ok; dz += 2) ok = nav.isWalkable(x + dx, z + dz) && !insideAt(inside, x + dx, z + dz);
      if (ok) outSpot = { x, z };
    }
    expect(outSpot).not.toBeNull();
    expect(cityCoreAt(world, 1, outSpot!.x, outSpot!.z)).toBeNull();
    const outside = squadAt(world, 1, outSpot!.x, outSpot!.z, 'en_billman');
    wound(outside, 2);
    wound(sq, 1);
    kill(world, sq, 2);
    rich(world, 1);
    const log = run(world, CITY_WOUND_EVERY + 2 * (CITY_REFILL_EVERY / MUSTER_REFILL) + 3);
    expect(ofKind(log, 'healed', sq.id)).toHaveLength(1);
    expect(woundedOf(outside)).toBe(2);
    const joins = ofKind(log, 'reinforced', sq.id);
    expect(joins).toHaveLength(2);
    expect(joins[1]!.tick - joins[0]!.tick).toBe((CITY_REFILL_EVERY / MUSTER_REFILL) * 20);
  });
});
