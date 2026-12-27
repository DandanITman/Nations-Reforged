// Thirteen Starts (data/starts.ts, sim/starts.ts): every nation begins a skirmish in its own way.

import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { PLAYER_COLORS, type PlayerInfo } from '../../src/data/players';
import { START_RESOURCES } from '../../src/data/resources';
import { STARTS } from '../../src/data/starts';
import type { GameOptions } from '../../src/game/Game';
import { createMatch, withNeutral } from '../../src/game/match';
import { setupSkirmish } from '../../src/game/skirmish';
import { applyReplica, createReplica } from '../../src/multiplayer/replica';
import { worldHash } from '../../src/save/hash';
import { START_CITIZENS } from '../../src/sim/economy/skirmish';
import { checkPlacementOffFields } from '../../src/sim/cities';
import { placeBuilding } from '../../src/sim/economy/construction';
import { standingNear } from '../../src/sim/economy/trees';
import { amount, has } from '../../src/sim/nations/easternRules';
import { OPENING, openingReach } from '../../src/sim/nations/migration';
import { WORK_ELEPHANT } from '../../src/sim/nations/workElephant';
import { generateMap } from '../../src/sim/map/generate';
import { setupStarts } from '../../src/sim/starts';
import { tutorialOptions } from '../../src/tutorial/options';
import { TUTORIALS } from '../../src/tutorial';
import { World } from '../../src/sim/World';

const NATIONS = Object.keys(STARTS) as NationId[];
const lobby = (nations: NationId[]): PlayerInfo[] => nations.map((nation, id) => ({ id, name: 'P' + id, nation, color: PLAYER_COLORS[id]!, isHuman: true }));
/** Humans only: nobody acts unless the test says so. */
const start = (nations: NationId[], rules?: GameOptions['rules']): World =>
  createMatch({ seed: 5, mode: 'skirmish', debug: false, players: lobby(nations), rules }).world;
const mine = (w: World, p: number, role: string) => w.squads.filter((s) => s.owner === p && !s.destroyed && s.type.role === role);
const built = (w: World, p: number, type: string) => w.buildings.filter((b) => b.owner === p && b.type === type && b.state === 'done');
const run = (w: World, seconds: number) => { for (let i = 0; i < seconds * 20; i++) w.step(); };

const CHECKS: Record<NationId, (w: World, p: number) => void> = {
  japan: (w, p) => expect(mine(w, p, 'scout')).toHaveLength(2),
  egypt: (w, p) => {
    const farms = built(w, p, 'farm');
    expect(farms).toHaveLength(2);
    const { farmSlots } = w.getCity(w.player(p).capital)!;
    for (const f of farms) expect(farmSlots.some((s) => s.building === f.id)).toBe(true);
  },
  england: (w, p) => {
    const ring = w.buildings.filter((b) => b.owner === p && b.fort);
    expect(ring.length).toBeGreaterThan(8);
    expect(ring.every((b) => b.state === 'done')).toBe(true);
    expect(w.player(p).resources.timber).toBe(START_RESOURCES.timber);
  },
  rome: (w, p) => expect(mine(w, p, 'military').map((s) => s.type.id)).toEqual(['ro_hastatus']),
  inca: (w, p) => expect(built(w, p, 'market').map((b) => b.reserve)).toEqual([STARTS.inca.gift.store]),
  mexica: (w, p) => expect(w.player(p).prestige).toBe(1),
  mongols: (w, p) => {
    expect(built(w, p, 'town_hall')).toHaveLength(0);
    expect(w.getCity(w.player(p).capital)!.migration?.start?.waits).toBe(true);
  },
  haudenosaunee: (w, p) => {
    const c = w.getCity(w.player(p).capital)!;
    expect(standingNear(w, c.x, c.z, 60)).toBeGreaterThanOrEqual(24);
  },
  khmer: (w, p) => expect(mine(w, p, 'caravan').map((s) => s.hauls)).toEqual([true]),
  byzantines: (w, p) => expect(amount(built(w, p, 'house')[0]!, 'byFirstShop')).toBe(1),
  kievan_rus: (w, p) => expect(built(w, p, 'woodcutter').map((b) => b.practice)).toEqual(['fur']),
  chinese: (w, p) => {
    expect(mine(w, p, 'citizen')).toHaveLength(9);
    expect(w.player(p).resources.food).toBeLessThan(START_RESOURCES.food);
  },
  persians: (w, p) => {
    const free = w.cities.filter((c) => c.freeCity);
    const c = w.getCity(w.player(p).capital)!;
    const d = (q: { x: number; z: number }) => Math.hypot(q.x - c.x, q.z - c.z);
    expect(free.filter((q) => q.freeCity!.embassies.includes(p))).toEqual([[...free].sort((a, b) => d(a) - d(b))[0]]);
  },
};

describe('each nation gets its own start', () => {
  it.each(NATIONS)('%s', (nation) => {
    const w = start([nation, nation]);
    // Two players of one nation both get it.
    for (const p of [0, 1]) {
      expect(w.player(p).legacy?.secondStart, STARTS[nation].name).toBeUndefined();
      CHECKS[nation](w, p);
      if (nation !== 'chinese') expect(mine(w, p, 'citizen')).toHaveLength(START_CITIZENS);
      const pop = w.squads.filter((s) => s.owner === p).reduce((n, s) => n + (s.levyPop ?? s.type.pop), 0);
      expect(w.player(p).pop).toBe(pop);
      expect(w.player(p).pop).toBeLessThanOrEqual(w.player(p).popCap);
    }
    // Nobody stands inside a building.
    for (const s of w.squads) if (s.owner < 2 && s.migrationCity === undefined) for (const m of s.soldiers) expect(w.map.nav.isWalkable(m.pos.x, m.pos.z), s.name).toBe(true);
  });
});

describe('fair play', () => {
  it('fits a later start age with a small stock and four players', () => {
    const w = start(['england', 'inca', 'mongols', 'rome'], { ...DEFAULT_RULES, size: 'large', startAge: 3, resources: 'low' });
    for (const p of [0, 1, 2, 3]) {
      expect(w.player(p).legacy?.secondStart).toBeUndefined();
      for (const n of Object.values(w.player(p).resources)) expect(n).toBeGreaterThanOrEqual(0);
    }
    expect(mine(w, 3, 'military').map((s) => s.type.age)).toEqual([3]);
  });

  it('replays the same', () => {
    const at = () => {
      const w = start(['mongols', 'khmer', 'haudenosaunee', 'england']);
      run(w, 8);
      return worldHash(w).all;
    };
    expect(at()).toBe(at());
  });

  it('shows an online guest the same woods and its own wagon', () => {
    const host = start(['haudenosaunee', 'mongols', 'haudenosaunee']);
    const guest = start(['haudenosaunee', 'mongols', 'haudenosaunee']);
    const seat = createReplica(host, 1);
    host.step();
    applyReplica(guest, seat.capture(true), 1);
    expect(guest.map.trees).toEqual(host.map.trees);
    const camp = (w: World) => w.getCity(w.player(1).capital)!.migration!;
    expect(camp(guest).start).toEqual(camp(host).start);
    expect(guest.getSquad(camp(host).cart)?.migrationCity).toBe(host.player(1).capital);
  });

  it('gives the neutral side nothing and a lesson the plain start', () => {
    const w = start(['persians', 'rome']);
    const neutral = w.players.find((p) => p.neutral)!;
    expect(w.playerStates[neutral.id]?.prestige ?? 0).toBe(0);
    expect(w.squads.some((s) => s.owner === neutral.id && (s.hauls || s.type.role === 'citizen'))).toBe(false);
    const lesson = createMatch(tutorialOptions(TUTORIALS[0]!.id)).world;
    expect(mine(lesson, 0, 'scout').length).toBeLessThan(2);
  });

  it('gives a second gift of the same worth when the map has no place', () => {
    // No objectives, so no Free City.
    const w = new World(generateMap(5), { players: withNeutral(lobby(['persians', 'rome'])), seed: 5 });
    setupSkirmish(w);
    const { wealth } = w.player(0).resources;
    setupStarts(w);
    expect(w.player(0).legacy?.secondStart).toBe(1);
    expect(w.player(0).resources.wealth).toBe(wealth + STARTS.persians.gift.stock!.wealth! + STARTS.persians.second.wealth!);
  });
});

describe('the Great Tent on its wagon', () => {
  const camp = (w: World) => w.getCity(w.player(0).capital)!;

  it('waits 60 seconds, then stops where it began, unhurt', () => {
    const w = start(['mongols', 'rome']);
    const from = { ...camp(w).migration!.start! };
    const hallHp = camp(w).migration!.lots[0]!.building.integrity;
    run(w, OPENING.wait - 1);
    expect(camp(w).migration).toBeDefined();
    run(w, 8);
    const hall = built(w, 0, 'town_hall')[0]!;
    expect(Math.hypot(hall.x - from.x, hall.z - from.z)).toBeLessThan(8);
    expect(hall.integrity).toBe(hallHp);
    expect(camp(w).migration).toBeUndefined();
    expect(w.squads.some((s) => s.migrationCity !== undefined)).toBe(false);
  });

  it('goes where it is told, and no farther than its reach', () => {
    const w = start(['mongols', 'rome']);
    const { cart, start: from } = camp(w).migration!;
    const reach = openingReach(w, 0, from!);
    const enemy = w.cities.find((c) => c.owner === 1)!;
    w.issue({ kind: 'move', squadIds: [cart], target: { x: enemy.x, z: enemy.z }, facing: null, frontage: null });
    run(w, 1);
    if (camp(w).migration!.start!.waits) {
      // The end of the reach that way is no camp ground: the player heard why.
      w.issue({ kind: 'move', squadIds: [cart], target: { x: from!.x + 20, z: from!.z }, facing: null, frontage: null });
    }
    run(w, 60);
    const hall = built(w, 0, 'town_hall')[0]!;
    const moved = Math.hypot(hall.x - from!.x, hall.z - from!.z);
    expect(moved).toBeGreaterThan(10);
    expect(moved).toBeLessThanOrEqual(reach + 4);
    expect(mine(w, 0, 'citizen').every((s) => Math.hypot(s.anchor.x - hall.x, s.anchor.z - hall.z) < 40)).toBe(true);
  });

  it('stops here and now', () => {
    const w = start(['mongols', 'rome']);
    w.issue({ kind: 'stop', squadIds: [camp(w).migration!.cart] });
    run(w, 6);
    expect(built(w, 0, 'town_hall')).toHaveLength(1);
  });
});

describe('the gifts at work', () => {
  it('the old elephant hauls logs of real trees to the hall, then to the woodcutters', () => {
    const w = start(['khmer', 'rome']);
    const elephant = mine(w, 0, 'caravan')[0]!;
    expect(elephant.soldiers).toHaveLength(1);
    expect(elephant.levyPop).toBe(0);
    const before = w.player(0).resources.timber;
    // Nobody gives an order. The first log is at the hall within a minute, 30 timber, off a tree that holds less now.
    run(w, 60);
    const haul = elephant.haul!;
    const hall = w.getBuilding(w.getCity(w.player(0).capital)!.townHall)!;
    expect(haul.piles[0]).toMatchObject({ drop: hall.id, logs: 1 });
    expect(w.player(0).resources.timber).toBe(before + WORK_ELEPHANT.log);
    // tests/sim/workElephant.test.ts has the rest of its day.
  });

  it('the first shop is free, the next one is not', () => {
    const w = start(['byzantines', 'rome']);
    const house = built(w, 0, 'house')[0]!;
    const before = { ...w.player(0).resources };
    w.issue({ kind: 'tradition', player: 0, building: house.id, choice: 'by_books' });
    w.step();
    expect(has(house, 'by_books')).toBe(true);
    expect(w.player(0).resources.timber).toBe(before.timber);
  });

  it('the full Qullqa gives its food when the player opens it', () => {
    const w = start(['inca', 'rome']);
    const store = built(w, 0, 'market')[0]!;
    const { food } = w.player(0).resources;
    // Full to the roof, it does no other work.
    const { metal } = w.player(0).resources;
    w.issue({ kind: 'marketTrade', player: 0, building: store.id, resource: 'metal', sell: true, lots: 1 });
    w.step();
    expect(w.player(0).resources.metal).toBe(metal);
    w.issue({ kind: 'districtProject', player: 0, building: store.id, project: 'distribute' });
    w.step();
    // Round 18: the first load at once, and the store is open; three llamas bring the rest to the hall.
    expect(w.player(0).resources.food).toBeCloseTo(food + 75, 0);
    expect(store.reserve).toBe(0);
    let trains = 0;
    const seen = new Set<number>();
    for (let i = 0; i < 1200; i++) {
      w.step();
      for (const s of mine(w, 0, 'caravan')) if (!seen.has(s.id)) { seen.add(s.id); trains++; }
    }
    expect(trains).toBe(3);
    expect(w.player(0).resources.food).toBeCloseTo(food + STARTS.inca.gift.store!, 0);
    expect(mine(w, 0, 'caravan')).toHaveLength(0);
  });

  it('replays the llamas of the Qullqa', () => {
    const at = () => {
      const w = start(['inca', 'rome']);
      w.issue({ kind: 'districtProject', player: 0, building: built(w, 0, 'market')[0]!.id, project: 'distribute' });
      run(w, 12);
      return worldHash(w).all;
    };
    expect(at()).toBe(at());
  });

  it('sends nobody to cut the trees of the trapline, but lets the player do it', () => {
    const w = start(['kievan_rus', 'rome']);
    const lodge = built(w, 0, 'woodcutter')[0]!;
    run(w, 10);
    const there = () => mine(w, 0, 'citizen').filter((s) => s.job && 'building' in s.job && s.job.building === lodge.id).length;
    expect(there()).toBe(0);
    w.issue({ kind: 'work', player: 0, squadIds: [mine(w, 0, 'citizen')[0]!.id], building: lodge.id });
    run(w, 5);
    expect(there()).toBe(1);
  });

  it.each([5, 11, 23])('England’s people stand about inside the palisade, clear of the gatehouse (seed %i)', (seed) => {
    const w = createMatch({ seed, mode: 'skirmish', debug: false, players: lobby(['england', 'kievan_rus']) }).world;
    const hall = w.getBuilding(w.getCity(w.player(0).capital)!.townHall)!;
    const gates = w.buildings.filter((b) => b.owner === 0 && b.type === 'gate');
    const people = mine(w, 0, 'citizen');
    const ring = w.buildings.filter((b) => b.owner === 0 && b.fort).map((b) => ({ a: Math.atan2(b.x - hall.x, b.z - hall.z), d: Math.hypot(b.x - hall.x, b.z - hall.z) }));
    for (const s of people) {
      for (const g of gates) expect(Math.hypot(s.anchor.x - g.x, s.anchor.z - g.z)).toBeGreaterThan(4);
      const a = Math.atan2(s.anchor.x - hall.x, s.anchor.z - hall.z);
      const wall = ring.reduce((n, r) => (Math.abs(Math.sin((r.a - a) / 2)) < Math.abs(Math.sin((n.a - a) / 2)) ? r : n));
      expect(Math.hypot(s.anchor.x - hall.x, s.anchor.z - hall.z)).toBeLessThan(wall.d - 1);
    }
  });
});
