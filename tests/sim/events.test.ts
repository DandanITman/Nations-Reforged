// Map events (docs/TECH.md section 26.3, GDD 12.3): barbarian raiders (announced, then spawned at the
// map edge nearest their target, hunting and pillaging, then leaving) and the gold rush (paying the main
// gold mine's holder), plus the gold mine's wealth.

import { describe, expect, it } from 'vitest';
import { EVENT_ANNOUNCE, RAIDERS } from '../../src/data/events';
import { GOLD } from '../../src/data/objectives';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { GATHER_RATE } from '../../src/data/resources';
import { TORCH } from '../../src/data/weapons';
import { buildingFire } from '../../src/sim/combat/torches';
import { civilPhase, setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import type { MapSite } from '../../src/sim/map/types';
import { isRaider, setupObjectives } from '../../src/sim/objectives';
import { announceRaid } from '../../src/sim/objectives/raiders';
import { objOf } from '../../src/sim/objectives/state';
import { EDGE_INSET } from '../../src/sim/objectives/tuning';
import type { SimEvent, SquadOrder } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addBuilding } from './fortsHelpers';
import { flatMap, PLAYERS } from './helpers';

const NEUTRAL = 2;
const WITH_NEUTRAL: PlayerInfo[] = [...PLAYERS, { id: NEUTRAL, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true }];

function eventWorld(sites: MapSite[] = [], seed = 11): World {
  const map = flatMap(640);
  map.sites = sites;
  map.deposits.push({ id: 90, kind: 'gold', x: 205, z: 435, radius: 9 });
  const world = new World(map, { players: WITH_NEUTRAL, seed });
  for (const p of world.players) setupSkirmishPlayer(world, p.id);
  setupObjectives(world);
  for (const ps of world.playerStates) ps.governor = 'off';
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

/** Distance from (x, z) to the nearest map edge. */
const edgeGap = (world: World, x: number, z: number): number => Math.min(x, z, world.map.width - x, world.map.depth - z);

describe('raiders', () => {
  it('are announced, then spawn at the map edge nearest their target and go for it', () => {
    const world = eventWorld();
    // Not before RAIDERS.first.
    expect(objOf(world).nextRaid).toBe(RAIDERS.first);
    objOf(world).nextRaid = world.time;
    const log = run(world, 0.1);
    const ann = ofKind(log, 'eventAnnounced');
    expect(ann).toHaveLength(1);
    const a = ann[0]!;
    expect(a.eventKind).toBe('raiders');
    expect([0, 1]).toContain(a.target);
    const wait = a.startAt - world.time;
    expect(wait).toBeGreaterThanOrEqual(EVENT_ANNOUNCE.min - 0.2);
    expect(wait).toBeLessThanOrEqual(EVENT_ANNOUNCE.max);
    // Its place is the target's capital area (no other city, no farms yet).
    const capital = world.getCity(world.player(a.target).capital)!;
    expect(Math.hypot(a.x - capital.x, a.z - capital.z)).toBeLessThan(1);
    const approach = world.mapEvents.find((e) => e.id === a.event)?.raid;
    expect(approach?.city).toBe(capital.id);
    expect(world.squads.some((s) => s.owner === NEUTRAL)).toBe(false);

    run(world, wait + 0.2, log);
    expect(ofKind(log, 'eventStarted')).toEqual([expect.objectContaining({ eventKind: 'raiders', target: a.target })]);
    const raid = objOf(world).raids[0]!;
    expect(approach).toMatchObject({ fromX: raid.ex, fromZ: raid.ez });
    const raiders = raid.squads.map((id) => world.getSquad(id)!);
    expect(raiders).toHaveLength(RAIDERS.squads[1]!);
    // The nearest edge to the target, inset a little.
    const want = edgeGap(world, a.x, a.z);
    expect(Math.abs(Math.hypot(raid.ex - a.x, raid.ez - a.z) - want)).toBeLessThan(EDGE_INSET + 12);
    for (const sq of raiders) {
      expect(sq.owner).toBe(NEUTRAL);
      expect(isRaider(world, sq.id)).toBe(true);
      expect(edgeGap(world, sq.anchor.x, sq.anchor.z)).toBeLessThan(EDGE_INSET + 20);
      expect(sq.stance).toBe('aggressive');
    }
    // They march on the target.
    run(world, 2, log);
    for (const sq of raiders) {
      expect(sq.order.kind).toBe('move');
      const t = sq.order.kind === 'move' ? sq.order.target : { x: 0, z: 0 };
      expect(Math.hypot(t.x - a.x, t.z - a.z)).toBeLessThan(30);
    }
  });

  it('hunt citizens, pillage farms, then leave the map', () => {
    const world = eventWorld();
    objOf(world).nextRaid = world.time;
    const log = run(world, 0.1);
    const a = ofKind(log, 'eventAnnounced')[0]!;
    run(world, a.startAt - world.time + 0.2, log);
    const raid = objOf(world).raids[0]!;
    const sq = world.getSquad(raid.squads[0]!)!;
    // Bring a raider to the target's citizens: it attacks one.
    const citizen = world.squads.find((s) => s.owner === a.target && s.type.role === 'citizen')!;
    const lead = citizen.soldiers[0]!.pos;
    for (const so of sq.soldiers) {
      so.pos.x = so.prevPos.x = lead.x + 30;
      so.pos.z = so.prevPos.z = lead.z;
    }
    sq.anchor.x = sq.prevAnchor.x = lead.x + 30;
    sq.anchor.z = sq.prevAnchor.z = lead.z;
    sq.path = [];
    sq.order = { kind: 'hold' };
    run(world, 1.1, log);
    const order = sq.order as SquadOrder;
    expect(order.kind).toBe('attack');
    const target = order.kind === 'attack' ? world.getSquad(order.target) : undefined;
    expect(target?.type.role).not.toBe('military');
    expect(target?.owner).not.toBe(NEUTRAL);

    // A raider standing in a field wrecks its farm.
    const city = world.getCity(world.player(a.target).capital)!;
    const slot = city.farmSlots[0]!;
    const farm = placeBuilding(world, a.target, 'farm', slot.x, slot.z, slot.rot, city.id, false);
    finishBuilding(world, econOf(world), farm);
    slot.building = farm.id;
    const other = world.getSquad(raid.squads[1]!)!;
    for (const so of other.soldiers) {
      so.pos.x = so.prevPos.x = farm.x;
      so.pos.z = so.prevPos.z = farm.z;
    }
    other.anchor.x = other.prevAnchor.x = farm.x;
    other.anchor.z = other.prevAnchor.z = farm.z;
    other.path = [];
    other.order = { kind: 'hold' };
    other.stance = 'holdFire';
    const full = farm.integrity;
    run(world, 3, log);
    expect(farm.integrity).toBeLessThan(full);

    // Time is up: the raid ends and the raiders head out; at the edge they leave the map.
    run(world, RAIDERS.stay, log, (e) => e.kind === 'eventEnded');
    expect(ofKind(log, 'eventEnded')).toEqual([expect.objectContaining({ eventKind: 'raiders' })]);
    expect(raid.leaving).toBe(true);
    for (const id of raid.squads) {
      const r = world.getSquad(id)!;
      for (const so of r.soldiers) {
        so.pos.x = so.prevPos.x = raid.ex;
        so.pos.z = so.prevPos.z = raid.ez;
      }
      r.anchor.x = raid.ex;
      r.anchor.z = raid.ez;
    }
    run(world, 1.2, log);
    expect(world.squads.some((s) => s.owner === NEUTRAL)).toBe(false);
    expect(objOf(world).raids).toHaveLength(0);
  });

  it('leave a burning farm for a second target belonging to the announced player', () => {
    const world = eventWorld();
    const farm = addBuilding(world, 'farm', 0, -1, 62, 320);
    const other = addBuilding(world, 'market', 1, -1, 62, 340);
    const house = addBuilding(world, 'house', 0, -1, 94, 320);
    const raid = announceRaid(world, objOf(world), 0, -1, farm, 1, 1)!;
    const log = run(world, raid.event.startAt + 45, [], e => e.kind === 'torchThrown' && e.building === house.id);
    expect(ofKind(log, 'torchThrown').some(e => e.building === house.id)).toBe(true);
    expect(buildingFire(world, farm)).toBeGreaterThanOrEqual(TORCH.sustained);
    expect(farm.state).toBe('done');
    run(world, 15);
    expect(buildingFire(world, house)).toBeGreaterThanOrEqual(TORCH.sustained);
    expect(other.integrity).toBe(other.maxIntegrity);
    expect(world.getSquad(raid.squads[0]!)!.targetBuilding).toBe(-1);
  });

  it('do not come without a neutral side', () => {
    const world = new World(flatMap(640), { players: PLAYERS, seed: 3 });
    setupSkirmishPlayer(world, 0);
    setupSkirmishPlayer(world, 1);
    setupObjectives(world);
    objOf(world).nextRaid = world.time;
    expect(ofKind(run(world, 0.2), 'eventAnnounced')).toEqual([]);
  });
});

describe('the main gold mine and the gold rush', () => {
  it('a mine on gold gathers wealth at GOLD.wealthMul, and its holder gets the gold rush', () => {
    const world = eventWorld([{ kind: 'goldMine', x: 205, z: 435, rot: 0, nation: '' }]);
    const o = world.objectives.find((q) => q.kind === 'goldMine')!;
    expect(o.owner).toBe(-1);
    const capital = world.getCity(world.player(0).capital)!;
    const mine = placeBuilding(world, 0, 'mine', 205, 435, 0, capital.id, false);
    finishBuilding(world, econOf(world), mine);
    expect(mine.resource).toBe('wealth');
    const log = run(world, 1.1);
    expect(ofKind(log, 'objectiveCaptured')).toEqual([expect.objectContaining({ objective: o.id, owner: 0, from: -1 })]);
    expect(o.owner).toBe(0);

    // A citizen at work there.
    const citizen = world.squads.find((s) => s.owner === 0 && s.type.role === 'citizen')!;
    world.issue({ kind: 'work', player: 0, squadIds: [citizen.id], building: mine.id });
    for (let i = 0; i < 2000 && civilPhase(world, citizen) !== 'working'; i++) world.step();
    expect(civilPhase(world, citizen)).toBe('working');
    const ps = world.player(0);
    const g0 = ps.stats.gathered.wealth;
    run(world, 10);
    expect(ps.stats.gathered.wealth - g0).toBeCloseTo(GATHER_RATE.wealth * GOLD.wealthMul * 10, 0);

    // The gold rush: announced for the holder, then paid over its duration (the worker stops first).
    citizen.job = null;
    objOf(world).nextRush = world.time;
    const rush = run(world, 0.1);
    const ann = ofKind(rush, 'eventAnnounced');
    expect(ann).toEqual([expect.objectContaining({ eventKind: 'goldRush', target: 0 })]);
    const w0 = ps.resources.wealth;
    run(world, ann[0]!.startAt - world.time + 0.1, rush);
    expect(ofKind(rush, 'goldRush')).toEqual([expect.objectContaining({ owner: 0, amount: GOLD.rushPayout })]);
    run(world, GOLD.rushDuration + 1, rush);
    expect(ofKind(rush, 'eventEnded')).toEqual([expect.objectContaining({ eventKind: 'goldRush', target: 0 })]);
    // Everything paid.
    expect(ps.resources.wealth - w0).toBeCloseTo(GOLD.rushPayout, 6);
  });

  it('no holder, no rush', () => {
    const world = eventWorld([{ kind: 'goldMine', x: 205, z: 435, rot: 0, nation: '' }]);
    objOf(world).nextRush = world.time;
    expect(ofKind(run(world, 0.2), 'eventAnnounced')).toEqual([]);
  });
});
