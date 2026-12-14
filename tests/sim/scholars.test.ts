// Scholars in their city (play-test round 6, src/sim/economy/scholars.ts): training seven, wandering
// inside the city, talking, running home and sheltering on trouble, the home shooting back, coming
// out again, and the knowledge rate. Play-test round 14: they take no population, and a building
// trains no more once SCHOLAR.perBuilding belong to it (by hand or on repeat; one more after a death).

import { describe, expect, it } from 'vitest';
import { killSoldier } from '../../src/sim/combat/damage';
import { woundSquad } from '../../src/sim/combat/health';
import { combatStateOf } from '../../src/sim/combat/state';
import { localToWorld } from '../../src/core/math';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import { GATHER_RATE } from '../../src/data/resources';
import { SCHOLAR } from '../../src/data/scholars';
import { worldHash } from '../../src/save/hash';
import { countJobs, scholarActivity, scholarsInside, scholarsOfBuilding, setupSkirmishPlayer, trainProblem } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { shelterArrows } from '../../src/sim/economy/scholarState';
import { econOf } from '../../src/sim/economy/state';
import type { Building, City, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

/** Two human players (no AI moves the test's enemy squads), player 0 in the Medieval age with a University. */
function uniWorld(seed = 3): { world: World; city: City; uni: Building } {
  const map = flatMap(480);
  map.regions.push({ id: 0, name: 'W', x: 120, z: 360 }, { id: 1, name: 'E', x: 360, z: 120 });
  const players = PLAYERS.map((p) => ({ ...p, isHuman: true }));
  const world = new World(map, { players, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  const ps = world.player(0);
  ps.age = 2;
  for (const k of Object.keys(ps.resources) as (keyof typeof ps.resources)[]) ps.resources[k] = 5000;
  const city = world.getCity(ps.capital)!;
  const th = world.getBuilding(city.townHall)!;
  // A few more buildings to wander between.
  const st = econOf(world);
  const at = (type: BuildingTypeId, lx: number, lz: number): Building => {
    const p = localToWorld(th, th.rot, lx, lz);
    const b = placeBuilding(world, 0, type, p.x, p.z, th.rot, city.id, false);
    finishBuilding(world, st, b);
    return b;
  };
  const uni = at('university', 0, 34);
  at('library', 26, 14);
  at('market', -26, 14);
  return { world, city, uni };
}

function run(world: World, seconds: number, each?: () => void): SimEvent[] {
  const log: SimEvent[] = [];
  let seq = world.events.lastSeq;
  const ticks = Math.round(seconds * 20);
  for (let t = 0; t < ticks; t++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => {
      log.push(e);
    });
    each?.();
  }
  return log;
}

const scholarsOf = (world: World): Squad[] => world.squads.filter((s) => s.owner === 0 && s.type.role === 'scholar');
const lead = (sq: Squad): { x: number; z: number } => sq.soldiers.find((s) => s.alive)!.pos;
const shotsAt = (log: SimEvent[], b: Building): number => log.filter((e) => e.kind === 'structureShot' && e.building === b.id).length;

/** Train `n` scholars at the University and let them settle in. */
function trainScholars(world: World, uni: Building, n: number): Squad[] {
  world.issue({ kind: 'train', player: 0, building: uni.id, typeId: 'jp_scholar', count: n });
  run(world, n * 15 + 10);
  return scholarsOf(world);
}

describe('scholars', () => {
  it('trains seven scholars and all seven study', () => {
    const { world, uni } = uniWorld();
    const sch = trainScholars(world, uni, 7);
    expect(sch).toHaveLength(7);
    expect(countJobs(world, uni, 'gather')).toBe(7);
    expect(BUILDINGS.university.workers).toBeGreaterThanOrEqual(7);
  });

  it('wander the city, stay inside it, read at stops and stop to talk', () => {
    const { world, city, uni } = uniWorld();
    const sch = trainScholars(world, uni, 5);
    const out = { x: 0, z: 0 };
    let outside = 0;
    let talks = 0;
    let reads = 0;
    let pairs = 0;
    let slow = 0;
    const far = new Map<number, number>();
    run(world, 240, () => {
      if (world.tick % 10 !== 0) return;
      for (const s of sch) {
        const p = lead(s);
        if (Math.hypot(p.x - city.x, p.z - city.z) > city.radius) outside++;
        far.set(s.id, Math.max(far.get(s.id) ?? 0, Math.hypot(p.x - uni.x, p.z - uni.z)));
        if (s.speedMult === SCHOLAR.pace) slow++;
        const a = scholarActivity(world, s, out);
        if (a === 1) reads++;
        if (a === 2) {
          talks++;
          // The one he talks to stands close by.
          if (Math.hypot(out.x - p.x, out.z - p.z) < SCHOLAR.talkGap + 3.5) pairs++;
        }
      }
    });
    expect(outside).toBe(0);
    expect(talks).toBeGreaterThan(10);
    expect(pairs).toBe(talks);
    expect(reads).toBeGreaterThan(10);
    expect(slow).toBeGreaterThan(10);
    // They leave the University for other buildings and the square.
    for (const s of sch) expect(far.get(s.id)!).toBeGreaterThan(15);
  });

  it('keeps the knowledge rate while they wander', () => {
    const { world, uni } = uniWorld();
    trainScholars(world, uni, 4);
    const ps = world.player(0);
    run(world, 5);
    const before = ps.resources.knowledge;
    run(world, 60);
    const got = ps.resources.knowledge - before;
    const want = 4 * GATHER_RATE.knowledge * 60;
    expect(got).toBeGreaterThan(want * 0.97);
    expect(got).toBeLessThan(want * 1.03);
  });

  it('run home and shelter when enemies come, the home shoots, and they come out when it is clear', () => {
    const { world, uni } = uniWorld();
    const sch = trainScholars(world, uni, 7);
    run(world, 30);
    // No shooting while nobody shelters.
    expect(shotsAt(run(world, 2), uni)).toBe(0);

    const p = localToWorld(uni, uni.rot, 0, 40);
    const foe = world.spawnSquad(1, 'en_longbowman', p, uni.rot + Math.PI);
    foe.stance = 'holdFire';
    run(world, 25);
    for (const s of sch) {
      expect(s.garrison).toBe(uni.id);
      expect(lead(s).x).toBe(uni.x);
      expect(lead(s).z).toBe(uni.z);
      expect(s.job).toEqual({ kind: 'gather', building: uni.id });
    }
    expect(scholarsInside(world, uni.id)).toBe(7);
    // The University shoots: 1 + 7 / 3 = 3 arrows every 4 s.
    expect(shelterArrows(7)).toBe(3);
    const shots = shotsAt(run(world, 40), uni);
    expect(shots).toBeGreaterThan(10);
    expect(shots).toBeLessThan(45);
    // No knowledge while inside.
    const k0 = world.player(0).resources.knowledge;
    run(world, 5);
    expect(world.player(0).resources.knowledge).toBeLessThan(k0 + 1);

    // The enemy goes: after the calm wait they come out by the door and wander again.
    for (const so of foe.soldiers) so.alive = false;
    foe.destroyed = true;
    run(world, SCHOLAR.calm + 2);
    for (const s of sch) expect(s.garrison).toBe(-1);
    expect(scholarsInside(world, uni.id)).toBe(0);
    const k1 = world.player(0).resources.knowledge;
    run(world, 30);
    expect(world.player(0).resources.knowledge).toBeGreaterThan(k1 + 7 * GATHER_RATE.knowledge * 25);
    expect(shotsAt(run(world, 5), uni)).toBe(0);
  });

  it('the town bell and a wound send them home too', () => {
    const { world, city, uni } = uniWorld();
    const sch = trainScholars(world, uni, 3);
    run(world, 20);
    world.issue({ kind: 'ringBell', player: 0, city: city.id, on: true });
    run(world, 25);
    for (const s of sch) expect(s.garrison).toBe(uni.id);
    world.issue({ kind: 'ringBell', player: 0, city: city.id, on: false });
    run(world, SCHOLAR.calm + 2);
    for (const s of sch) expect(s.garrison).toBe(-1);

    run(world, 20);
    const hurt = sch[0]!;
    woundSquad(hurt, 1);
    let went = false;
    let others = false;
    run(world, 25, () => {
      if (hurt.garrison === uni.id) went = true;
      if (sch[1]!.garrison >= 0 || sch[2]!.garrison >= 0) others = true;
    });
    expect(went).toBe(true);
    expect(others).toBe(false);
    // A wound alone is over at once: he comes out after the calm wait.
    expect(hurt.garrison).toBe(-1);
  });

  it('all reach the University alive when riders charge into the city (play-test round 10)', () => {
    const { world, city, uni } = uniWorld();
    const sch = trainScholars(world, uni, 7);
    run(world, 15);
    const foe = world.spawnSquad(1, 'en_knight', { x: city.x + 140, z: city.z }, 0);
    world.issue({ kind: 'attackMove', squadIds: [foe.id], target: { x: city.x, z: city.z }, facing: null, frontage: null });
    // Every scholar who had an enemy within SCHOLAR.dangerNear was already inside or running home.
    let late = 0;
    run(world, 40, () => {
      for (const s of sch) {
        if (s.destroyed || s.garrison >= 0) continue;
        const p = lead(s);
        if (Math.hypot(foe.anchor.x - p.x, foe.anchor.z - p.z) <= SCHOLAR.dangerNear && scholarActivity(world, s, { x: 0, z: 0 }) !== 0) late++;
      }
    });
    expect(late).toBe(0);
    for (const s of sch) {
      expect(s.destroyed).toBe(false);
      expect(s.garrison).toBe(uni.id);
    }
  });

  it('go in at the nearest side of the University, not only its door', () => {
    const { world, city, uni } = uniWorld();
    const sch = trainScholars(world, uni, 1);
    run(world, 10);
    const s = sch[0]!;
    // Stand him right behind the University and ring the bell: he is in at once.
    const back = localToWorld(uni, uni.rot, 0, -(uni.d / 2 + 1.5));
    for (const so of s.soldiers) {
      so.pos.x = so.prevPos.x = back.x;
      so.pos.z = so.prevPos.z = back.z;
    }
    s.anchor.x = back.x;
    s.anchor.z = back.z;
    s.path = [];
    s.order = { kind: 'hold' };
    world.issue({ kind: 'ringBell', player: 0, city: city.id, on: true });
    run(world, 1.5);
    expect(s.garrison).toBe(uni.id);
  });

  it('wander the same way in two runs of the same seed', () => {
    const trace = (): string => {
      const { world, uni } = uniWorld(9);
      const sch = trainScholars(world, uni, 4);
      run(world, 60);
      return sch.map((s) => `${lead(s).x.toFixed(4)},${lead(s).z.toFixed(4)}`).join(' ');
    };
    expect(trace()).toBe(trace());
  });

  it('come out when the home is razed', () => {
    const { world, city, uni } = uniWorld();
    const sch = trainScholars(world, uni, 2);
    world.issue({ kind: 'ringBell', player: 0, city: city.id, on: true });
    run(world, 25);
    expect(sch.every((s) => s.garrison === uni.id)).toBe(true);
    uni.state = 'razed';
    run(world, 0.2);
    for (const s of sch) expect(s.garrison).toBe(-1);
  });
});

describe('scholars: no population and seven per building (play-test round 14)', () => {
  const kill = (world: World, sq: Squad): void => {
    for (const so of sq.soldiers) killSoldier(world, combatStateOf(world), so, sq, null, 'attrition', 0, 0, 0);
  };
  const refusals = (log: SimEvent[]): string[] => log.flatMap((e) => (e.kind === 'refused' ? [e.reason] : []));

  it('take no population and come out at a full population cap', () => {
    const { world, uni } = uniWorld();
    const ps = world.player(0);
    run(world, 0.1);
    const before = ps.pop;
    ps.popCap = before;
    const log: SimEvent[] = [];
    world.issue({ kind: 'train', player: 0, building: uni.id, typeId: 'jp_scholar', count: 3 });
    log.push(...run(world, 3 * 15 + 5));
    expect(scholarsOf(world)).toHaveLength(3);
    expect(ps.pop).toBe(before);
    expect(refusals(log)).not.toContain('Population cap reached. Build houses');
    // Over the cap (houses lost) they still come out.
    ps.popCap = before - 10;
    world.issue({ kind: 'train', player: 0, building: uni.id, typeId: 'jp_scholar', count: 1 });
    run(world, 20);
    expect(scholarsOf(world)).toHaveLength(4);
  });

  it('a University trains no more than seven by hand', () => {
    expect(SCHOLAR.perBuilding).toBe(7);
    const { world, uni } = uniWorld();
    const log: SimEvent[] = [];
    world.issue({ kind: 'train', player: 0, building: uni.id, typeId: 'jp_scholar', count: 9 });
    log.push(...run(world, 0.1));
    expect(uni.queue).toHaveLength(7);
    expect(refusals(log)).toContain('Only 7 scholars per University');
    log.push(...run(world, 7 * 15 + 10));
    expect(scholarsOf(world)).toHaveLength(7);
    expect(scholarsOfBuilding(world, uni)).toBe(7);
    expect(trainProblem(world, uni, 'jp_scholar')).toBe('Only 7 scholars per University');
    world.issue({ kind: 'train', player: 0, building: uni.id, typeId: 'jp_scholar', count: 1 });
    run(world, 20);
    expect(scholarsOf(world)).toHaveLength(7);
  });

  it('idle scholars count for the building that trained them', () => {
    const { world, uni } = uniWorld();
    // The governor sends nobody to study.
    const weights = { food: 1, timber: 1, stone: 1, metal: 1, wealth: 1, knowledge: 0, oil: 1 };
    world.issue({ kind: 'setGovernor', player: 0, focus: 'custom', weights });
    world.issue({ kind: 'train', player: 0, building: uni.id, typeId: 'jp_scholar', count: 7 });
    run(world, 7 * 15 + 10);
    const sch = scholarsOf(world);
    expect(sch).toHaveLength(7);
    expect(sch.every((s) => s.job === null)).toBe(true);
    expect(scholarsOfBuilding(world, uni)).toBe(7);
    expect(trainProblem(world, uni, 'jp_scholar')).not.toBe('');
  });

  it('repeat stops at seven and makes one more after a scholar dies', () => {
    const { world, uni } = uniWorld();
    world.issue({ kind: 'setRepeat', player: 0, building: uni.id, typeId: 'jp_scholar' });
    run(world, 9 * 15 + 10);
    expect(scholarsOf(world)).toHaveLength(7);
    expect(uni.queue).toHaveLength(0);
    expect(uni.repeat).toBe('jp_scholar');
    const dead = scholarsOf(world)[0]!;
    kill(world, dead);
    run(world, 0.2);
    expect(dead.destroyed).toBe(true);
    expect(uni.queue).toHaveLength(1);
    run(world, 30);
    expect(scholarsOf(world).filter((s) => !s.destroyed)).toHaveLength(7);
    expect(uni.queue).toHaveLength(0);
  });

  it('the limit plays out the same in two runs of the same seed (save and replay)', () => {
    const trace = (): string => {
      const { world, uni } = uniWorld(5);
      world.issue({ kind: 'setRepeat', player: 0, building: uni.id, typeId: 'jp_scholar' });
      run(world, 8 * 15);
      kill(world, scholarsOf(world)[2]!);
      run(world, 40);
      return `${scholarsOf(world).map((s) => s.id).join(',')}|${worldHash(world)}`;
    };
    expect(trace()).toBe(trace());
  });
});
