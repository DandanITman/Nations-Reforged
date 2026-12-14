// Broken Town Hall capture (play-test round 2, docs/TECH.md section 33.x): a Town Hall hit down to
// CAPTURE.hallBreakShare holds at that floor, cannot be repaired for CAPTURE.hallRepairLock seconds, and a
// CAPTURE.hallCountdown second countdown takes the city for the enemy that broke it, no general needed.

import { describe, expect, it } from 'vitest';
import { CAPTURE } from '../../src/data/forts';
import { flipCity, hallInfo, hallRepairLock, newHallInfo } from '../../src/sim/capture';
import { captureOf } from '../../src/sim/capture/state';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { damageBuilding } from '../../src/sim/structures';
import type { Building, City, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

// ---- Fixtures ----

function hallWorld(seed = 1): World {
  const world = new World(flatMap(480), { players: PLAYERS, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  return world;
}

function run(world: World, seconds: number, log: SimEvent[] = [], until?: (e: SimEvent) => boolean): SimEvent[] {
  let seq = world.events.lastSeq;
  let done = false;
  const ticks = Math.round(seconds * 20);
  for (let t = 0; t < ticks && !done; t++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => {
      log.push(e);
      if (until?.(e)) done = true;
    });
  }
  return log;
}

const ofKind = <K extends SimEvent['kind']>(log: SimEvent[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  log.filter((e) => e.kind === kind) as Extract<SimEvent, { kind: K }>[];

/** Events pushed while `fn` runs (direct calls, outside a tick). */
function during(world: World, log: SimEvent[], fn: () => void): void {
  const seq = world.events.lastSeq;
  fn();
  world.events.forEachSince(seq, (e) => log.push(e));
}

/** A second, non-capital city of `p` with a finished Town Hall at (x, z). */
function secondCity(world: World, p: number, x: number, z: number): City {
  const th = placeBuilding(world, p, 'town_hall', x, z, 0, -1, false);
  finishBuilding(world, econOf(world), th);
  return world.getCity(th.city)!;
}

const hallOf = (world: World, city: City): Building => world.getBuilding(city.townHall)!;

/** Hit the Town Hall of `city` down to (or past) the break line for `by`. */
function breakHall(world: World, city: City, by: number, log: SimEvent[] = []): Building {
  const th = hallOf(world, city);
  during(world, log, () => damageBuilding(world, th, th.integrity * 0.95, 'stone', th.x, 5, th.z, by));
  return th;
}

/** `count` squads of `typeId` for `p` at distance `r` round the city's Town Hall, standing their ground. */
function ring(world: World, p: number, typeId: string, city: City, count: number, r: number): Squad[] {
  const th = hallOf(world, city);
  const out: Squad[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const x = th.x + Math.sin(a) * r;
    const z = th.z + Math.cos(a) * r;
    const sq = world.spawnSquad(p, typeId, { x, z }, Math.atan2(th.x - x, th.z - z));
    sq.stance = 'standGround';
    out.push(sq);
  }
  return out;
}

/** Move squads far away at once (soldiers and anchors). */
function sendAway(squads: Squad[]): void {
  for (const sq of squads) {
    for (const so of sq.soldiers) so.pos.x = so.pos.z = 30;
    sq.anchor.x = sq.anchor.z = 30;
  }
}

const info = newHallInfo();

// ---- Break and floor ----

describe('a broken Town Hall', () => {
  it('breaks at 10 percent, holds at the floor and never razes from damage', () => {
    const world = hallWorld();
    const city = secondCity(world, 1, 360, 330);
    const th = hallOf(world, city);
    const max = th.maxIntegrity;
    const log: SimEvent[] = [];
    // Above the line: not broken.
    during(world, log, () => damageBuilding(world, th, max * 0.5, 'stone', th.x, 5, th.z, 0));
    expect(hallInfo(world, city, info)).toBe(false);
    expect(ofKind(log, 'hallBroken')).toHaveLength(0);
    // One big hit takes it past the line: it holds at the floor, broken by the hit's owner.
    let razed = false;
    during(world, log, () => (razed = damageBuilding(world, th, max, 'stone', th.x, 5, th.z, 0)));
    expect(razed).toBe(false);
    expect(th.state).toBe('done');
    expect(th.integrity).toBeCloseTo(max * CAPTURE.hallBreakShare, 6);
    expect(ofKind(log, 'hallBroken')).toEqual([expect.objectContaining({ city: city.id, owner: 1, by: 0 })]);
    expect(hallInfo(world, city, info)).toBe(true);
    // More hits hold it there and do not break it again.
    for (let i = 0; i < 5; i++) during(world, log, () => damageBuilding(world, th, max, 'roundshot', th.x, 5, th.z, 0));
    expect(th.state).toBe('done');
    expect(th.integrity).toBeCloseTo(max * CAPTURE.hallBreakShare, 6);
    expect(ofKind(log, 'hallBroken')).toHaveLength(1);
    // Other structures still raze at 0.
    const wall = placeBuilding(world, 1, 'wall', 360, 296, 0, city.id, false);
    finishBuilding(world, econOf(world), wall);
    expect(damageBuilding(world, wall, wall.integrity + 1, 'stone', wall.x, 2, wall.z, 0)).toBe(true);
  });

  it('cannot be repaired for the lock time, then citizens repair it and it is whole again', () => {
    const world = hallWorld(2);
    const city = secondCity(world, 1, 360, 330);
    world.issue({ kind: 'setGovernor', player: 1, focus: 'off', weights: null });
    const th = breakHall(world, city, 0);
    const floor = th.integrity;
    expect(hallRepairLock(world, th)).toBeCloseTo(CAPTURE.hallRepairLock, 6);
    const crew = world.squads.filter((s) => s.owner === 1 && s.type.role === 'citizen').slice(0, 3);
    for (const sq of crew) for (const so of sq.soldiers) (so.pos.x = th.x + 12), (so.pos.z = th.z + 12);
    for (const sq of crew) (sq.anchor.x = th.x + 12), (sq.anchor.z = th.z + 12);
    const log: SimEvent[] = [];
    world.issue({ kind: 'work', player: 1, squadIds: crew.map((s) => s.id), building: th.id });
    run(world, 1, log);
    const refused = ofKind(log, 'refused');
    expect(refused.length).toBeGreaterThan(0);
    expect(refused[0]!.reason).toMatch(/^Town Hall is broken: no repair for [23]:\d\d$/);
    expect(crew.every((s) => s.job === null)).toBe(true);
    // Past the 45 s hit rule but inside the lock: still no repair, even with the governor on.
    world.issue({ kind: 'setGovernor', player: 1, focus: 'balanced', weights: null });
    run(world, 60, log);
    expect(th.integrity).toBeCloseTo(floor, 6);
    expect(crew.every((s) => s.job === null || s.job.kind !== 'build' || s.job.building !== th.id)).toBe(true);
    // The lock runs out: the work order is taken and the hall rises above its floor.
    const cap = captureOf(world).cities.get(city.id)!;
    cap.hallAt = world.time - CAPTURE.hallRepairLock - 0.1;
    expect(hallRepairLock(world, th)).toBe(0);
    world.issue({ kind: 'setGovernor', player: 1, focus: 'off', weights: null });
    world.issue({ kind: 'work', player: 1, squadIds: crew.map((s) => s.id), building: th.id });
    run(world, 30, log);
    expect(th.integrity).toBeGreaterThan(floor + 1);
    expect(hallInfo(world, city, info)).toBe(false);
  });
});

// ---- The countdown ----

describe('the broken Town Hall countdown', () => {
  it('takes an ordinary city for the breaker with cavalry alone, no general and no army', () => {
    const world = hallWorld(3);
    const city = secondCity(world, 1, 360, 330);
    const riders = ring(world, 0, 'jp_mounted_samurai', city, 2, 30);
    run(world, 1);
    const log: SimEvent[] = [];
    breakHall(world, city, 0, log);
    run(world, 1, log);
    const starts = ofKind(log, 'hallCountdown');
    expect(starts).toEqual([expect.objectContaining({ city: city.id, owner: 1, by: 0, on: true })]);
    expect(hallInfo(world, city, info)).toBe(true);
    expect(info.by).toBe(0);
    expect(info.left).toBeLessThan(CAPTURE.hallCountdown);
    expect(info.left).toBeGreaterThan(CAPTURE.hallCountdown - 2);
    // Cavalry do not fill the infantry bar.
    expect(city.capture).toBe(0);
    run(world, CAPTURE.hallCountdown + 2, log, (e) => e.kind === 'cityCaptured');
    expect(ofKind(log, 'cityCaptured')).toEqual([expect.objectContaining({ city: city.id, from: 1, to: 0 })]);
    expect(city.owner).toBe(0);
    expect(world.time).toBeLessThan(CAPTURE.hallCountdown + 6);
    expect(city.shieldUntil).toBeGreaterThan(world.time);
    expect(hallInfo(world, city, info)).toBe(false);
    expect(riders.some((s) => !s.destroyed)).toBe(true);
  });

  it('captures a capital (play-test round 12: not destroyed) and puts its owner out', () => {
    const world = hallWorld(4);
    const capital = world.getCity(world.player(1).capital)!;
    ring(world, 0, 'jp_yari_ashigaru', capital, 3, 35);
    run(world, 1);
    const log: SimEvent[] = [];
    const th = breakHall(world, capital, 0, log);
    run(world, CAPTURE.hallCountdown + 3, log, (e) => e.kind === 'victory');
    expect(ofKind(log, 'cityDestroyed')).toHaveLength(0);
    expect(ofKind(log, 'cityCaptured')).toEqual([expect.objectContaining({ city: capital.id, from: 1, to: 0, capital: true })]);
    expect(capital.ruined).toBe(false);
    expect(capital.owner).toBe(0);
    expect(capital.capital).toBe(false);
    // The hall stands at its floor for the new owner to repair.
    expect(th.state).toBe('done');
    expect(th.owner).toBe(0);
    expect(th.integrity).toBeCloseTo(CAPTURE.hallBreakShare * th.maxIntegrity, 6);
    expect(world.player(1).defeated).toBe(true);
    expect(world.outcome?.winner).toBe(0);
  });

  it('pauses while defenders hold the square and the capturer has nobody in it', () => {
    const world = hallWorld(5);
    const city = secondCity(world, 1, 360, 330);
    // The capturer stands within reach but outside the square; a defender stands in it.
    ring(world, 0, 'jp_mounted_samurai', city, 2, 45);
    const guard = ring(world, 1, 'en_briton_spear', city, 1, 8);
    run(world, 1);
    const log: SimEvent[] = [];
    breakHall(world, city, 0, log);
    run(world, 2, log);
    expect(hallInfo(world, city, info)).toBe(true);
    expect(info.by).toBe(0);
    expect(info.contested).toBe(true);
    const held = info.left;
    run(world, 8, log);
    hallInfo(world, city, info);
    expect(info.left).toBeCloseTo(held, 6);
    expect(info.contested).toBe(true);
    // A capturer squad in the square too: it runs again.
    ring(world, 0, 'jp_yari_ashigaru', city, 1, 14);
    run(world, 3, log);
    hallInfo(world, city, info);
    expect(info.contested).toBe(false);
    expect(info.left).toBeLessThan(held - 1);
    // The defender leaves: no longer contested either way.
    sendAway(guard);
    run(world, 1, log);
    hallInfo(world, city, info);
    expect(info.contested).toBe(false);
    expect(city.owner).toBe(1);
  });

  it('is cancelled when the capturer leaves for the grace time; another enemy may then start one', () => {
    const world = hallWorld(6);
    const city = secondCity(world, 1, 360, 330);
    const riders = ring(world, 0, 'jp_mounted_samurai', city, 2, 30);
    run(world, 1);
    const log: SimEvent[] = [];
    breakHall(world, city, 0, log);
    run(world, 2, log);
    expect(hallInfo(world, city, info) && info.by === 0).toBe(true);
    sendAway(riders);
    run(world, 2, log);
    hallInfo(world, city, info);
    expect(info.waiting).toBe(true);
    const left = info.left;
    run(world, CAPTURE.hallLeaveGrace - 3, log);
    // While nobody is near it waits, it does not run.
    hallInfo(world, city, info);
    expect(info.left).toBeCloseTo(left, 6);
    run(world, 2, log);
    const off = ofKind(log, 'hallCountdown').filter((e) => !e.on);
    expect(off).toEqual([expect.objectContaining({ city: city.id, by: 0, on: false })]);
    // Still broken, no countdown, nothing nearby: nothing starts.
    expect(hallInfo(world, city, info)).toBe(true);
    expect(info.by).toBe(-1);
    run(world, 3, log);
    expect(ofKind(log, 'hallCountdown')).toHaveLength(2);
    expect(city.owner).toBe(1);
    // Back within reach: a fresh countdown starts for whoever has the most military near.
    ring(world, 0, 'jp_mounted_samurai', city, 1, 30);
    run(world, 1, log);
    const ons = ofKind(log, 'hallCountdown').filter((e) => e.on);
    expect(ons).toHaveLength(2);
    expect(hallInfo(world, city, info) && info.by === 0).toBe(true);
    expect(info.left).toBeGreaterThan(CAPTURE.hallCountdown - 2);
  });

  it('a city falls once when the infantry bar and the countdown both run', () => {
    const world = hallWorld(7);
    const city = secondCity(world, 1, 360, 330);
    ring(world, 0, 'jp_yari_ashigaru', city, 5, 15);
    // The bar has a head start, so both run out within a few seconds of each other.
    const log: SimEvent[] = [];
    run(world, 4, log);
    expect(city.capture).toBeGreaterThan(0);
    breakHall(world, city, 0, log);
    run(world, CAPTURE.hallCountdown + 10, log);
    expect(ofKind(log, 'cityCaptured')).toHaveLength(1);
    expect(city.owner).toBe(0);
    expect(hallInfo(world, city, info)).toBe(false);
    expect(city.capture).toBe(0);
  });

  it('a shielded city starts no countdown; its Town Hall still holds at the floor', () => {
    const world = hallWorld(8);
    const city = secondCity(world, 1, 360, 330);
    flipCity(world, city, 0);
    expect(city.shieldUntil).toBeGreaterThan(world.time);
    ring(world, 1, 'en_briton_spear', city, 2, 30);
    run(world, 1);
    const log: SimEvent[] = [];
    const th = breakHall(world, city, 1, log);
    for (let i = 0; i < 3; i++) during(world, log, () => damageBuilding(world, th, th.maxIntegrity, 'stone', th.x, 5, th.z, 1));
    expect(th.state).toBe('done');
    expect(th.integrity).toBeCloseTo(th.maxIntegrity * CAPTURE.hallBreakShare, 6);
    expect(ofKind(log, 'hallBroken')).toHaveLength(1);
    run(world, 5, log);
    expect(ofKind(log, 'hallCountdown')).toHaveLength(0);
    expect(hallInfo(world, city, info) && info.by === -1).toBe(true);
    // The shield ends with the hall still broken: the old owner's countdown starts.
    city.shieldUntil = world.time;
    run(world, 1, log);
    expect(ofKind(log, 'hallCountdown')).toEqual([expect.objectContaining({ city: city.id, owner: 0, by: 1, on: true })]);
  });
});
