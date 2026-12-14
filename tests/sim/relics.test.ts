// Relics (docs/TECH.md sections 26.2 and 26.4): priests carry them slowly, house them outside the
// capital, enemy priests steal them, carriers drop them when they die, housed relics give their bonus,
// priests heal, and the relic victory countdown starts, stops and wins.

import { describe, expect, it } from 'vitest';
import { woundSquad, woundSteps } from '../../src/sim/combat/health';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { PRIEST_HEAL, RELIC_CARRY_SPEED, RELIC_HOLD, RELIC_STEAL_TIME, RELICS } from '../../src/data/relics';
import type { GameRules } from '../../src/data/maps';
import { DEFAULT_RULES } from '../../src/data/maps';
import { combatStateOf, squadCombatOf } from '../../src/sim/combat/state';
import { killSoldier } from '../../src/sim/combat/damage';
import { bonusOf, setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { CITY_HEAL_RADIUS } from '../../src/sim/economy/tuning';
import type { MapSite } from '../../src/sim/map/types';
import { setupObjectives } from '../../src/sim/objectives';
import { razeBuilding } from '../../src/sim/structures';
import type { Building, City, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

const NEUTRAL = 2;
const WITH_NEUTRAL: PlayerInfo[] = [...PLAYERS, { id: NEUTRAL, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true }];
const site = (x: number, z: number): MapSite => ({ kind: 'relicSite', x, z, rot: 0, nation: '' });

function relicWorld(sites: MapSite[], rules: Partial<GameRules> = {}): World {
  const map = flatMap(640);
  map.sites = sites;
  const world = new World(map, { players: WITH_NEUTRAL, seed: 9, rules: { ...DEFAULT_RULES, ...rules } });
  for (const p of world.players) setupSkirmishPlayer(world, p.id);
  setupObjectives(world);
  // Quiet economies: nobody wanders into the test.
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

function built(world: World, p: number, type: Building['type'], x: number, z: number, city: number): Building {
  const b = placeBuilding(world, p, type, x, z, 0, city, false);
  finishBuilding(world, econOf(world), b);
  return b;
}

/** A second (non-capital) city of `p` at (x, z) with a finished temple `dx` m in front of its Town Hall. */
function townWithTemple(world: World, p: number, x: number, z: number): { city: City; temple: Building } {
  const th = built(world, p, 'town_hall', x, z, -1);
  const city = world.getCity(th.city)!;
  const temple = built(world, p, 'temple', x, z + 30, city.id);
  return { city, temple };
}

const capitalOf = (world: World, p: number): City => world.getCity(world.player(p).capital)!;

function wipe(world: World, sq: Squad): void {
  const cs = combatStateOf(world);
  for (const so of sq.soldiers) if (so.alive) killSoldier(world, cs, so, sq, null, 'melee', so.pos.x, so.pos.z + 1, 0);
}

describe('relics', () => {
  it('a priest picks one up and carries it slowly, cannot house it in the capital, and houses it in another city', () => {
    const world = relicWorld([site(260, 400), site(400, 300)]);
    const r = world.relics.find((q) => q.x === 260)!;
    r.type = 'star_chart';
    const capital = capitalOf(world, 0);
    const capTemple = built(world, 0, 'temple', capital.x + 25, capital.z - 20, capital.id);
    const { temple } = townWithTemple(world, 0, 280, 350);
    const priest = world.spawnSquad(0, 'jp_priest', { x: 262, z: 400 }, 0);
    world.issue({ kind: 'pickRelic', squadIds: [priest.id], relic: r.id });
    const log = run(world, 1);
    expect(ofKind(log, 'relicTaken')).toEqual([expect.objectContaining({ relic: r.id, owner: 0, from: -1 })]);
    expect(r.carrier).toBe(priest.id);
    expect(r.owner).toBe(0);
    expect(priest.speedMult).toBe(RELIC_CARRY_SPEED);
    expect(world.objectives.find((o) => o.kind === 'relicSite' && o.x === 260)!.used).toBe(true);

    world.issue({ kind: 'houseRelic', squadIds: [priest.id], building: capTemple.id });
    run(world, 0.1, log);
    expect(ofKind(log, 'refused')).toEqual([expect.objectContaining({ owner: 0, reason: 'Not in your capital' })]);

    world.issue({ kind: 'houseRelic', squadIds: [priest.id], building: temple.id });
    run(world, 90, log, (e) => e.kind === 'relicHoused');
    expect(ofKind(log, 'relicHoused')).toEqual([expect.objectContaining({ relic: r.id, owner: 0, building: temple.id })]);
    expect(r.temple).toBe(temple.id);
    expect(r.carrier).toBe(-1);
    expect(priest.speedMult).toBe(1);
    // Housed, it gives its bonus.
    run(world, 1.1);
    const star = RELICS.find((d) => d.id === 'star_chart')!;
    expect(bonusOf(world, 0).research).toBeCloseTo(1 + star.value, 6);
  });

  it('an enemy priest steals one from a temple, and drops it when he dies', () => {
    const world = relicWorld([site(260, 400)]);
    const r = world.relics[0]!;
    const { city, temple } = townWithTemple(world, 0, 280, 350);
    // A housed relic (by hand); the town's Town Hall is down so it does not shoot the thief.
    r.temple = temple.id;
    r.owner = 0;
    r.x = temple.x;
    r.z = temple.z;
    razeBuilding(world, world.getBuilding(city.townHall)!);
    const thief = world.spawnSquad(1, 'en_priest', { x: temple.x, z: temple.z + 8 }, Math.PI);
    world.issue({ kind: 'pickRelic', squadIds: [thief.id], relic: r.id });
    const log = run(world, RELIC_STEAL_TIME - 1);
    expect(ofKind(log, 'relicTaken')).toEqual([]);
    expect(r.temple).toBe(temple.id);
    run(world, 3, log);
    expect(ofKind(log, 'relicTaken')).toEqual([expect.objectContaining({ relic: r.id, owner: 1, from: 0 })]);
    expect(r.carrier).toBe(thief.id);
    expect(r.owner).toBe(1);

    wipe(world, thief);
    run(world, 0.1, log);
    const dropped = ofKind(log, 'relicDropped');
    expect(dropped).toEqual([expect.objectContaining({ relic: r.id, owner: 1 })]);
    expect(r.carrier).toBe(-1);
    expect(r.owner).toBe(-1);
    expect(Math.hypot(r.x - temple.x, r.z - temple.z)).toBeLessThan(20);

    // A razed temple spills what it holds.
    const priest = world.spawnSquad(0, 'jp_priest', { x: r.x + 1, z: r.z }, 0);
    world.issue({ kind: 'pickRelic', squadIds: [priest.id], relic: r.id });
    run(world, 1, log);
    expect(r.carrier).toBe(priest.id);
    r.carrier = -1;
    r.temple = temple.id;
    r.owner = 0;
    priest.speedMult = 1;
    razeBuilding(world, temple);
    const spill = run(world, 0.1);
    expect(ofKind(spill, 'relicDropped')).toEqual([expect.objectContaining({ relic: r.id, owner: 0 })]);
  });

  it('the Healing Spring Stone heals wounds in own territory', () => {
    const world = relicWorld([site(260, 400)]);
    const r = world.relics[0]!;
    r.type = 'healing_spring';
    const { temple } = townWithTemple(world, 0, 280, 350);
    const capital = capitalOf(world, 0);
    // Own territory, beyond the Town Hall. The city's water is cut, so resting there heals no one (cityHeal.ts).
    capital.waterCut = true;
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: capital.x + 45, z: capital.z - 45 }, 0);
    expect(Math.hypot(sq.anchor.x - capital.x, sq.anchor.z - capital.z)).toBeGreaterThan(CITY_HEAL_RADIUS);
    expect(world.territory.ownerAt(sq.anchor.x, sq.anchor.z)).toBe(0);
    sq.stance = 'standGround';
    woundSquad(sq, 4);
    run(world, 12);
    expect(woundSteps(sq)).toBe(4);
    r.temple = temple.id;
    r.owner = 0;
    run(world, 1.1);
    expect(bonusOf(world, 0).homeHeal).toBeGreaterThan(0);
    run(world, 12);
    expect(woundSteps(sq)).toBe(0);
  });

  it('priests heal wounded soldiers near them', () => {
    const world = relicWorld([]);
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 300, z: 300 }, 0);
    sq.stance = 'standGround';
    woundSquad(sq, 4);
    world.spawnSquad(0, 'jp_priest', { x: 300, z: 296 }, 0);
    run(world, PRIEST_HEAL.seconds + 2);
    const near = sq.soldiers.filter((so) => Math.hypot(so.pos.x - 300, so.pos.z - 296) <= PRIEST_HEAL.radius - 1);
    expect(near.length).toBeGreaterThan(0);
    expect(woundSteps(sq)).toBe(0);
  });

  it('priests heal in a battle too, PRIEST_HEAL.battle s a wound; out of it PRIEST_HEAL.seconds (play-test round 10)', () => {
    expect(PRIEST_HEAL.seconds).toBe(5);
    expect(PRIEST_HEAL.battle).toBe(30);
    const world = relicWorld([]);
    const calm = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 300, z: 300 }, 0);
    const busy = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 300, z: 292 }, Math.PI);
    for (const sq of [calm, busy]) {
      sq.stance = 'standGround';
      woundSquad(sq, 4);
    }
    world.spawnSquad(0, 'jp_priest', { x: 300, z: 296 }, 0);
    const near = (sq: Squad): Squad['soldiers'] => sq.soldiers.filter((so) => Math.hypot(so.pos.x - 300, so.pos.z - 296) <= PRIEST_HEAL.radius - 2);
    // The busy squad strikes at an enemy every tick: it counts as fighting.
    const fight = (s: number): void => {
      for (let t = 0; t < s * 20; t++) {
        squadCombatOf(busy).struckAt = world.time;
        world.step();
      }
    };
    fight(PRIEST_HEAL.seconds + 2);
    expect(near(calm).length).toBeGreaterThan(0);
    expect(woundSteps(calm)).toBe(0);
    expect(near(busy).length).toBeGreaterThan(0);
    expect(woundSteps(busy)).toBe(4);
    fight(PRIEST_HEAL.battle - PRIEST_HEAL.seconds);
    expect(woundSteps(busy)).toBe(0);
  });

  it('an idle priest in an army goes to its own army\'s wounded first (play-test round 10)', () => {
    const world = relicWorld([]);
    const priest = world.spawnSquad(0, 'jp_priest', { x: 300, z: 300 }, 0);
    // A stranger nearer, the army's own squad further off: the priest goes to his own.
    const stranger = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 300, z: 280 }, 0);
    const own = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 300, z: 335 }, 0);
    for (const sq of [stranger, own]) {
      sq.stance = 'standGround';
      woundSquad(sq, 4);
    }
    priest.army = 77;
    own.army = 77;
    run(world, 2);
    expect(priest.order.kind).toBe('move');
    const o = priest.order as { kind: 'move'; target: { x: number; z: number } };
    expect(o.target.z).toBeGreaterThan(310);
  });

  it('a priest in an army does not walk to wounded men more than PRIEST_HEAL.armyLeash from the army (play-test round 10)', () => {
    const world = relicWorld([]);
    const guard = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 300, z: 300 }, 0);
    const priest = world.spawnSquad(0, 'jp_priest', { x: 300, z: 306 }, 0);
    world.issue({ kind: 'createArmy', player: 0, squadIds: [guard.id, priest.id] });
    world.step();
    expect(priest.army).not.toBe(-1);
    // Wounded strangers 35 m off: inside the priest's seek range, outside the army leash.
    const stranger = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 300, z: 335 }, 0);
    stranger.stance = 'standGround';
    woundSquad(stranger, 4);
    run(world, 4);
    expect(Math.hypot(priest.anchor.x - 300, priest.anchor.z - 306)).toBeLessThan(6);
    // One of the army's own men is hurt: the priest tends him.
    woundSquad(guard, 4);
    run(world, PRIEST_HEAL.seconds + 3);
    expect(woundSteps(guard)).toBe(0);
  });

  it('an idle priest walks on its own to wounded men nearby and heals the whole squad (play-test round 9)', () => {
    const world = relicWorld([]);
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 300, z: 300 }, 0);
    sq.stance = 'standGround';
    woundSquad(sq, 4);
    const priest = world.spawnSquad(0, 'jp_priest', { x: 300, z: 300 - (PRIEST_HEAL.seek - 10) }, 0);
    // Out of reach of a squad beyond PRIEST_HEAL.seek: that one is left alone.
    const far = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 300 + PRIEST_HEAL.seek + 40, z: 300 - (PRIEST_HEAL.seek - 10) }, 0);
    far.stance = 'standGround';
    woundSquad(far, 4);
    run(world, 2);
    expect(priest.order.kind).toBe('move');
    run(world, 90);
    expect(woundSteps(sq)).toBe(0);
    expect(woundSteps(far)).toBe(4);
    expect(Math.hypot(priest.anchor.x - 300, priest.anchor.z - 300)).toBeLessThan(PRIEST_HEAL.radius + 6);
  });

  it('a soldier who loses the priest for a while starts his healing over', () => {
    const world = relicWorld([]);
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 300, z: 300 }, 0);
    sq.stance = 'standGround';
    woundSquad(sq, 4);
    const priest = world.spawnSquad(0, 'jp_priest', { x: 300, z: 296 }, 0);
    priest.stance = 'standGround';
    const teleport = (x: number, z: number): void => {
      const dx = x - priest.anchor.x;
      const dz = z - priest.anchor.z;
      priest.anchor.x = priest.prevAnchor.x = x;
      priest.anchor.z = priest.prevAnchor.z = z;
      for (const so of priest.soldiers) {
        so.pos.x = so.prevPos.x = so.pos.x + dx;
        so.pos.z = so.prevPos.z = so.pos.z + dz;
      }
      priest.path = [];
    };
    const near = sq.soldiers.filter((so) => Math.hypot(so.pos.x - 300, so.pos.z - 296) <= PRIEST_HEAL.radius - 3);
    expect(near.length).toBeGreaterThan(0);
    run(world, PRIEST_HEAL.seconds * 0.6);
    teleport(120, 120);
    run(world, 3);
    teleport(300, 296);
    run(world, PRIEST_HEAL.seconds * 0.6);
    // 1.2 heal times in all, but not in one go: still wounded.
    expect(woundSteps(sq)).toBe(4);
    run(world, PRIEST_HEAL.seconds * 0.5);
    expect(woundSteps(sq)).toBe(0);
  });
});

describe('relic victory', () => {
  it('starts when one player holds every relic outside capitals, stops when one is lost, and wins', () => {
    const world = relicWorld([site(260, 400), site(400, 300), site(300, 250)], { relicVictory: true, size: 'small' });
    expect(world.relics).toHaveLength(3);
    const { temple } = townWithTemple(world, 0, 280, 350);
    const capital = capitalOf(world, 0);
    const capTemple = built(world, 0, 'temple', capital.x + 25, capital.z - 20, capital.id);
    const house = (b: Building): void => {
      for (const r of world.relics) {
        r.temple = b.id;
        r.owner = b.owner;
        r.carrier = -1;
        r.x = b.x;
        r.z = b.z;
      }
    };
    // In the capital they do not count.
    house(capTemple);
    let log = run(world, 1.1);
    expect(ofKind(log, 'countdown')).toEqual([]);
    house(temple);
    run(world, 1.1, log);
    expect(ofKind(log, 'countdown')).toEqual([expect.objectContaining({ countdown: 'relic', player: 0, on: true })]);
    expect(world.countdowns).toHaveLength(1);
    // One relic leaves: the countdown stops.
    const r = world.relics[1]!;
    r.temple = -1;
    r.owner = -1;
    run(world, 1.1, log);
    expect(ofKind(log, 'countdown').map((e) => e.on)).toEqual([true, false]);
    expect(world.countdowns).toHaveLength(0);
    // Back again: it starts over and runs out.
    house(temple);
    log = run(world, 1.1);
    const on = ofKind(log, 'countdown')[0]!;
    expect(on.on).toBe(true);
    expect(on.endsAt - world.time).toBeGreaterThan(RELIC_HOLD - 2);
    expect(world.outcome).toBeNull();
    run(world, RELIC_HOLD, log, (e) => e.kind === 'victory');
    expect(world.outcome).toEqual({ winner: 0, time: expect.any(Number) });
    expect(ofKind(log, 'victory')).toEqual([expect.objectContaining({ player: 0 })]);
  });

  it('is off unless the lobby turns it on', () => {
    const world = relicWorld([site(260, 400)]);
    const { temple } = townWithTemple(world, 0, 280, 350);
    const r = world.relics[0]!;
    r.temple = temple.id;
    r.owner = 0;
    expect(ofKind(run(world, 1.1), 'countdown')).toEqual([]);
  });
});
