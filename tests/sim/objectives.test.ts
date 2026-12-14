// Map objectives (docs/TECH.md section 26.2): sites into objectives at the start, hold squares,
// city-states (bribe, quest, unique unit), ruins, mercenaries, and determinism.

import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import { BRIBE_COST, CITY_STATE_UNITS, MERCENARY, OBJECTIVES, QUEST, RUIN_RESOURCES, SIGNAL_SIGHT } from '../../src/data/objectives';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { RELICS_PER_SIZE } from '../../src/data/relics';
import { combatStateOf } from '../../src/sim/combat/state';
import { killSoldier } from '../../src/sim/combat/damage';
import { setupSkirmishPlayer, trainProblem } from '../../src/sim/economy';
import type { MapSite } from '../../src/sim/map/types';
import { objectiveAt, objectiveOffer, setupObjectives } from '../../src/sim/objectives';
import { objOf } from '../../src/sim/objectives/state';
import { REVEAL_TIME } from '../../src/sim/objectives/tuning';
import type { Objective, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

// ---- Fixtures ----

const NEUTRAL = 2;
const WITH_NEUTRAL: PlayerInfo[] = [...PLAYERS, { id: NEUTRAL, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true }];

const site = (kind: MapSite['kind'], x: number, z: number, nation = ''): MapSite => ({ kind, x, z, rot: 0, nation });

/** A 640 m flat map: players at (160, 480) and (480, 160), the neutral side, the given sites. */
function objWorld(sites: MapSite[], seed = 5, prep?: (w: World) => void): World {
  const map = flatMap(640);
  map.sites = sites;
  map.deposits.push({ id: 90, kind: 'gold', x: 320, z: 330, radius: 9 });
  const world = new World(map, { players: WITH_NEUTRAL, seed });
  for (const p of world.players) setupSkirmishPlayer(world, p.id);
  prep?.(world);
  setupObjectives(world);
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

const objective = (world: World, kind: Objective['kind']): Objective => world.objectives.find((o) => o.kind === kind)!;

/** A military squad of `p` standing its ground at (x, z). */
function stand(world: World, p: number, typeId: string, x: number, z: number): Squad {
  const sq = world.spawnSquad(p, typeId, { x, z }, 0);
  sq.stance = 'standGround';
  return sq;
}

function wipe(world: World, sq: Squad): void {
  const cs = combatStateOf(world);
  for (const so of sq.soldiers) if (so.alive) killSoldier(world, cs, so, sq, null, 'melee', so.pos.x, so.pos.z + 1, 0);
}

const ALL_SITES: MapSite[] = [
  site('cityState', 480, 480, 'egypt'),
  site('neutralFort', 320, 470),
  site('signalTower', 320, 250),
  site('landmark', 250, 330),
  site('ruins', 300, 400),
  site('goldMine', 330, 330),
  site('mercenaryCamp', 400, 300),
  site('supplyDepot', 220, 260),
  site('sacredGrove', 400, 380),
  site('relicSite', 200, 300),
  site('relicSite', 260, 200),
  site('relicSite', 420, 230),
  site('relicSite', 380, 420),
  site('relicSite', 230, 420),
];

// ---- Tests ----

describe('setup from sites', () => {
  it('turns every site into an objective, with neutral cities, forts, site buildings, rewards and relics', () => {
    const world = objWorld(ALL_SITES);
    const kinds = world.objectives.map((o) => o.kind);
    for (const k of ['cityState', 'neutralFort', 'signalTower', 'landmark', 'ruins', 'goldMine', 'mercenaryCamp', 'supplyDepot', 'sacredGrove']) {
      expect(kinds).toContain(k);
    }
    // Relics: as many as the map size allows, each of its own type.
    expect(world.relics).toHaveLength(RELICS_PER_SIZE.normal);
    expect(new Set(world.relics.map((r) => r.type)).size).toBe(world.relics.length);
    expect(kinds.filter((k) => k === 'relicSite')).toHaveLength(RELICS_PER_SIZE.normal);
    for (const r of world.relics) expect(r.carrier === -1 && r.temple === -1 && r.owner === -1).toBe(true);

    // The neutral side: no stock, no governor, never a capital.
    const nps = world.player(NEUTRAL);
    expect(Object.values(nps.resources).every((v) => v === 0)).toBe(true);
    expect(nps.governor).toBe('off');
    expect(nps.capital).toBe(-1);

    // The city-state.
    const cs = objective(world, 'cityState');
    const city = world.getCity(cs.city)!;
    expect(city.owner).toBe(NEUTRAL);
    expect(city.capital).toBe(false);
    expect(cs.owner).toBe(NEUTRAL);
    expect(CITY_STATE_UNITS).toContain(cs.unit);
    const th = world.getBuilding(city.townHall)!;
    expect(th.state).toBe('done');
    expect(cs.building).toBe(th.id);
    const others = world.buildings.filter((b) => b.city === city.id && BUILDINGS[b.type].kind === 'normal' && b.type !== 'town_hall');
    expect(others.length).toBeGreaterThanOrEqual(3);
    expect(others.length).toBeLessThanOrEqual(5);
    expect(others.every((b) => b.state === 'done' && b.owner === NEUTRAL)).toBe(true);
    expect(others.some((b) => b.type === 'temple')).toBe(true);
    // Its walls stand finished.
    const pieces = world.buildings.filter((b) => b.city === city.id && b.fort !== null);
    expect(pieces.length).toBeGreaterThan(0);
    expect(pieces.every((b) => b.state === 'done' && b.integrity === b.maxIntegrity)).toBe(true);
    expect(city.fortLayout).toBe('tight');
    // Garrison: 3 or 4 neutral squads of its nation flavour (its unique unit may be one), in the square.
    const garrison = world.squads.filter((s) => s.owner === NEUTRAL && Math.hypot(s.anchor.x - th.x, s.anchor.z - th.z) < OBJECTIVES.cityState.holdRadius);
    expect(garrison.length).toBeGreaterThanOrEqual(3);
    expect(garrison.length).toBeLessThanOrEqual(4);
    expect(garrison.every((s) => s.stance === 'defensive' && (s.type.nation === 'egypt' || s.type.id === cs.unit))).toBe(true);
    // Its ground is the neutral side's.
    expect(world.territory.ownerAt(th.x, th.z + 30)).toBe(NEUTRAL);

    // The pass fort: a finished neutral border fort with 2 squads.
    const nf = objective(world, 'neutralFort');
    const fort = world.getBuilding(nf.building)!;
    expect(fort.type).toBe('border_fort');
    expect(fort.state).toBe('done');
    expect(fort.owner).toBe(NEUTRAL);
    expect(nf.owner).toBe(NEUTRAL);
    const fortGuards = world.squads.filter((s) => s.owner === NEUTRAL && Math.hypot(s.anchor.x - fort.x, s.anchor.z - fort.z) < 25);
    expect(fortGuards).toHaveLength(2);

    // Site buildings of the neutral side; nobody holds them yet.
    for (const [kind, type] of [['signalTower', 'signal_tower'], ['landmark', 'landmark']] as const) {
      const o = objective(world, kind);
      const b = world.getBuilding(o.building)!;
      expect(b.type).toBe(type);
      expect(b.state).toBe('done');
      expect(b.owner).toBe(NEUTRAL);
      expect(o.owner).toBe(-1);
      expect(o.sight).toBe(0);
    }
    // Ruins hold a reward; the gold mine sits on the gold deposit.
    expect(objective(world, 'ruins').reward).not.toBeNull();
    const gm = objective(world, 'goldMine');
    expect([gm.x, gm.z]).toEqual([320, 330]);
    // Picking finds objectives by footprint or circle.
    expect(objectiveAt(world, th.x + 1, th.z - 1)?.id).toBe(cs.id);
    expect(objectiveAt(world, 300, 403)?.kind).toBe('ruins');
    expect(objectiveAt(world, 10, 10)).toBeNull();
  });

  it('skips the neutral parts without a neutral side, and caps relics by map size', () => {
    const map = flatMap(640);
    map.sites = ALL_SITES;
    const world = new World(map, { players: PLAYERS, seed: 2, rules: { map: 'nileValley', size: 'small', startAge: 1, lastAge: 5, resources: 'normal', relicVictory: false, wonderVictory: false } });
    setupSkirmishPlayer(world, 0);
    setupSkirmishPlayer(world, 1);
    setupObjectives(world);
    expect(world.objectives.some((o) => o.kind === 'cityState' || o.kind === 'neutralFort')).toBe(false);
    expect(world.relics).toHaveLength(RELICS_PER_SIZE.small);
    expect(world.cities).toHaveLength(2);
  });
});

describe('hold squares', () => {
  it('holds and loses a signal tower', () => {
    const world = objWorld([site('signalTower', 320, 320)]);
    const o = objective(world, 'signalTower');
    const tower = world.getBuilding(o.building)!;
    const a = stand(world, 0, 'jp_yari_ashigaru', o.x + 6, o.z);
    const log = run(world, OBJECTIVES.signalTower.holdTime - 2);
    expect(o.owner).toBe(-1);
    expect(o.capturer).toBe(0);
    expect(o.capture).toBeGreaterThan(0.7);
    run(world, 3, log);
    expect(ofKind(log, 'objectiveCaptured')).toEqual([expect.objectContaining({ objective: o.id, owner: 0, from: -1 })]);
    expect(o.owner).toBe(0);
    expect(tower.owner).toBe(0);
    run(world, 1.1, log);
    expect(o.sight).toBe(SIGNAL_SIGHT[1]);

    // Player 1 comes; player 0 has gone: the square is taken back.
    wipe(world, a);
    stand(world, 1, 'en_briton_spear', o.x - 6, o.z);
    run(world, OBJECTIVES.signalTower.holdTime + 1, log);
    expect(ofKind(log, 'objectiveLost')).toEqual([expect.objectContaining({ objective: o.id, owner: 0, by: 1 })]);
    expect(o.owner).toBe(1);
    expect(tower.owner).toBe(1);
  });

  it('a defender in the square stops the bar, and two sides freeze it', () => {
    const world = objWorld([site('sacredGrove', 320, 320)]);
    const o = objective(world, 'sacredGrove');
    stand(world, 0, 'jp_yari_ashigaru', o.x + 5, o.z);
    run(world, OBJECTIVES.sacredGrove.holdTime + 1);
    expect(o.owner).toBe(0);
    // Player 1 alone against the holder's squad: nothing happens.
    stand(world, 1, 'en_briton_spear', o.x - 5, o.z + 50);
    const b = stand(world, 1, 'en_briton_spear', o.x - 5, o.z);
    b.stance = 'holdFire';
    run(world, 3);
    expect(o.capture).toBe(0);
    expect(o.owner).toBe(0);
  });
});

describe('pass forts and the neutral side', () => {
  it('a pass fort is taken by holding its square once its garrison is gone', () => {
    const world = objWorld([site('neutralFort', 320, 320)]);
    const o = objective(world, 'neutralFort');
    const fort = world.getBuilding(o.building)!;
    expect(world.territory.ownerAt(fort.x + 20, fort.z)).toBe(NEUTRAL);
    // The garrison defends the square: nothing fills while it stands.
    for (const sq of world.squads.filter((q) => q.owner === NEUTRAL)) wipe(world, sq);
    const sq = stand(world, 0, 'jp_yari_ashigaru', fort.x + Math.sin(fort.rot) * 12, fort.z + Math.cos(fort.rot) * 12);
    sq.stance = 'holdFire';
    const log = run(world, OBJECTIVES.neutralFort.holdTime + 1);
    expect(ofKind(log, 'objectiveCaptured')).toEqual([expect.objectContaining({ objective: o.id, owner: 0, from: NEUTRAL })]);
    expect(ofKind(log, 'objectiveLost')).toEqual([]);
    expect(fort.owner).toBe(0);
    // The fort pushes territory for its new holder.
    expect(world.territory.ownerAt(fort.x + 20, fort.z)).toBe(0);
  });

  it('neutral raiders never capture a city or take an objective', () => {
    const world = objWorld([site('signalTower', 320, 320)]);
    const o = objective(world, 'signalTower');
    stand(world, NEUTRAL, 'en_briton_spear', o.x + 4, o.z);
    const capital = world.getCity(world.player(1).capital)!;
    const th = world.getBuilding(capital.townHall)!;
    th.integrity = 1;
    stand(world, NEUTRAL, 'en_briton_spear', th.x, th.z + 12).stance = 'holdFire';
    run(world, 40);
    expect(o.owner).toBe(-1);
    expect(o.capture).toBe(0);
    expect(capital.capture).toBe(0);
    expect(capital.owner).toBe(1);
  });
});

describe('city-states', () => {
  it('a bribe wins the city with its garrison and walls, no unrest; refused with enemies in the square', () => {
    const world = objWorld([site('cityState', 480, 480, 'japan')]);
    const o = objective(world, 'cityState');
    const city = world.getCity(o.city)!;
    const th = world.getBuilding(city.townHall)!;
    const ps = world.player(0);
    ps.resources.wealth = 1000;
    expect(objectiveOffer(world, 0, o.id)).toEqual({ cost: BRIBE_COST[1], problem: null });
    // An enemy squad in the square blocks it.
    const enemy = stand(world, 1, 'en_briton_spear', th.x, th.z + 14);
    expect(objectiveOffer(world, 0, o.id)!.problem).toBe('Enemies in its square');
    world.issue({ kind: 'bribe', player: 0, objective: o.id });
    let log = run(world, 0.05);
    expect(ofKind(log, 'refused')).toEqual([expect.objectContaining({ owner: 0, reason: 'Enemies in its square' })]);
    expect(city.owner).toBe(NEUTRAL);
    wipe(world, enemy);
    run(world, 0.1);

    const garrison = world.squads.filter((s) => s.owner === NEUTRAL);
    const pieces = world.buildings.filter((b) => b.city === city.id && b.fort !== null);
    world.issue({ kind: 'bribe', player: 0, objective: o.id });
    log = run(world, 0.3);
    expect(ofKind(log, 'bribed')).toEqual([expect.objectContaining({ objective: o.id, owner: 0 })]);
    expect(ofKind(log, 'cityCaptured')).toEqual([expect.objectContaining({ city: city.id, from: NEUTRAL, to: 0 })]);
    expect(ofKind(log, 'objectiveCaptured')).toEqual([expect.objectContaining({ objective: o.id, owner: 0, from: NEUTRAL })]);
    expect(ofKind(log, 'objectiveLost')).toEqual([]);
    expect(ps.resources.wealth).toBe(1000 - BRIBE_COST[1]!.wealth!);
    expect(city.owner).toBe(0);
    expect(o.owner).toBe(0);
    expect(world.time < city.unrestUntil).toBe(false);
    expect(pieces.every((b) => b.state === 'done' && b.owner === 0)).toBe(true);
    expect(garrison.every((s) => s.owner === 0)).toBe(true);
    // Its Town Hall trains its unique unit (another nation's) once the age allows it.
    const unique = o.unit;
    const need = trainProblem(world, th, unique);
    expect(need === '' || need.startsWith('Needs the')).toBe(true);
    ps.age = 5;
    expect(trainProblem(world, th, unique)).toBe('');
    expect(objectiveOffer(world, 0, o.id)!.problem).toBe('Already yours');
  });

  it('a quest: raiders come, the first army to its aid takes its defenses, and holding the square wins it', () => {
    const world = objWorld([site('cityState', 480, 480, 'england')]);
    const o = objective(world, 'cityState');
    const city = world.getCity(o.city)!;
    const th = world.getBuilding(city.townHall)!;
    o.timer = 0.01;
    const log = run(world, 0.3);
    const ann = ofKind(log, 'eventAnnounced');
    expect(ann).toEqual([expect.objectContaining({ eventKind: 'raiders', target: NEUTRAL })]);
    expect(world.mapEvents).toHaveLength(1);
    expect(o.questLeft).toBe(QUEST.defendTime);
    run(world, ann[0]!.startAt - world.time + 0.1, log);
    expect(ofKind(log, 'eventStarted')).toHaveLength(1);
    const raid = objOf(world).raids[0]!;
    expect(raid.squads.length).toBe(QUEST.raiderSquads);
    expect(ofKind(log, 'questStarted')).toEqual([]);
    // Player 0's army comes to the city's aid: the first to arrive takes the quest.
    stand(world, 0, 'jp_yari_ashigaru', th.x, th.z + 45).stance = 'holdFire';
    run(world, 0.5, log);
    expect(ofKind(log, 'questStarted')).toEqual([expect.objectContaining({ objective: o.id, owner: 0 })]);
    expect(o.questBy).toBe(0);
    // The town's defenses fight for player 0 during the quest; the city stays neutral and shielded.
    expect(th.owner).toBe(0);
    expect(city.owner).toBe(NEUTRAL);
    expect(world.time < city.shieldUntil).toBe(true);
    expect(trainProblem(world, th, 'en_citizen')).toBe('Not your city');
    // The army marches into the square (the gates are open to it now); the raiders fall: the raid is
    // over with player 0 holding the square.
    stand(world, 0, 'jp_yari_ashigaru', th.x, th.z + 14).stance = 'holdFire';
    for (const id of raid.squads) wipe(world, world.getSquad(id)!);
    run(world, 0.6, log);
    expect(ofKind(log, 'questDone')).toEqual([expect.objectContaining({ objective: o.id, owner: 0, won: true })]);
    expect(ofKind(log, 'eventEnded')).toHaveLength(1);
    expect(city.owner).toBe(0);
    expect(o.owner).toBe(0);
    expect(o.questBy).toBe(-1);
    expect(world.time < city.unrestUntil).toBe(false);
  });

  it('a quest is lost when the army leaves, and the defenses go back', () => {
    const world = objWorld([site('cityState', 480, 480, 'england')]);
    const o = objective(world, 'cityState');
    const city = world.getCity(o.city)!;
    const th = world.getBuilding(city.townHall)!;
    o.timer = 0.01;
    const log = run(world, 0.3);
    const startAt = ofKind(log, 'eventAnnounced')[0]!.startAt;
    run(world, startAt - world.time + 0.1, log);
    const sq = stand(world, 0, 'jp_yari_ashigaru', th.x, th.z + 45);
    sq.stance = 'holdFire';
    run(world, 0.5, log);
    expect(o.questBy).toBe(0);
    const lent = world.squads.filter((s) => s.owner === 0 && s.type.nation === 'england');
    expect(lent.length).toBeGreaterThan(0);
    wipe(world, sq);
    run(world, 12, log);
    expect(ofKind(log, 'questDone')).toEqual([expect.objectContaining({ owner: 0, won: false })]);
    expect(o.questBy).toBe(-1);
    expect(th.owner).toBe(NEUTRAL);
    expect(lent.filter((s) => !s.destroyed).every((s) => s.owner === NEUTRAL)).toBe(true);
    expect(city.owner).toBe(NEUTRAL);
  });
});

describe('ruins', () => {
  it('a scout explores each ruin once for its reward', () => {
    const world = objWorld([site('ruins', 300, 380), site('ruins', 340, 380), site('ruins', 300, 420), site('ruins', 340, 420)]);
    const ruins = world.objectives.filter((o) => o.kind === 'ruins');
    const rewards = ['resources', 'squad', 'reveal', 'tech'] as const;
    ruins.forEach((o, i) => (o.reward = rewards[i]!));
    const ps = world.player(0);
    const before = { ...ps.resources };
    const squadsBefore = world.squads.filter((s) => s.owner === 0).length;
    const scouts = ruins.map((o) => world.spawnSquad(0, 'jp_scout', { x: o.x + 2, z: o.z }, 0));
    ruins.forEach((o, i) => world.issue({ kind: 'exploreRuin', squadIds: [scouts[i]!.id], objective: o.id }));
    const log = run(world, 12);
    const done = ofKind(log, 'ruinExplored');
    expect(done.map((e) => e.reward).sort()).toEqual([...rewards].sort());
    expect(ruins.every((o) => o.used && o.owner === 0)).toBe(true);
    expect(ps.resources.food).toBeGreaterThanOrEqual(before.food + RUIN_RESOURCES.food! - 1);
    expect(world.squads.filter((s) => s.owner === 0).length).toBe(squadsBefore + scouts.length + 1);
    expect(ps.techs).toHaveLength(1);
    expect(ruins[2]!.sight).toBeGreaterThan(0);
    // Explored ruins are gone from the map: the cursor no longer picks them (round 11).
    expect(objectiveAt(world, ruins[0]!.x, ruins[0]!.z)).toBeNull();
    // Once only.
    world.issue({ kind: 'exploreRuin', squadIds: [scouts[0]!.id], objective: ruins[0]!.id });
    const again = run(world, 12);
    expect(ofKind(again, 'ruinExplored')).toEqual([]);
    expect(ofKind(again, 'refused')).toEqual([expect.objectContaining({ owner: 0, reason: 'Already explored' })]);
    // The reveal ends.
    run(world, REVEAL_TIME);
    expect(ruins[2]!.sight).toBe(0);
    // Only scouts explore.
    const fresh = objWorld([site('ruins', 300, 380)]);
    const sq = fresh.spawnSquad(0, 'jp_yari_ashigaru', { x: 302, z: 380 }, 0);
    fresh.issue({ kind: 'exploreRuin', squadIds: [sq.id], objective: fresh.objectives[0]!.id });
    expect(ofKind(run(fresh, 0.1), 'refused')).toEqual([expect.objectContaining({ reason: 'Needs a scout' })]);
  });
});

describe('mercenary camps', () => {
  it('hires a squad for wealth near the camp, then waits the cooldown', () => {
    const world = objWorld([site('mercenaryCamp', 320, 320)]);
    const o = objective(world, 'mercenaryCamp');
    const ps = world.player(0);
    ps.resources.wealth = 2000;
    ps.resources.food = 2000;
    expect(objectiveOffer(world, 0, o.id)).toEqual({ cost: MERCENARY.cost, problem: 'Needs a squad at the camp' });
    stand(world, 0, 'jp_yari_ashigaru', o.x + 10, o.z);
    expect(objectiveOffer(world, 0, o.id)!.problem).toBeNull();
    world.issue({ kind: 'hireMercenaries', player: 0, objective: o.id });
    let log = run(world, 0.1);
    const hired = ofKind(log, 'mercenariesHired');
    expect(hired).toEqual([expect.objectContaining({ objective: o.id, owner: 0 })]);
    const merc = world.getSquad(hired[0]!.squad)!;
    expect(merc.owner).toBe(0);
    expect(['shock', 'heavyCav']).toContain(merc.type.line);
    expect(ps.resources.wealth).toBe(2000 - MERCENARY.cost.wealth!);
    expect(o.timer).toBeGreaterThan(MERCENARY.cooldown - 1);
    world.issue({ kind: 'hireMercenaries', player: 0, objective: o.id });
    log = run(world, 0.1);
    expect(ofKind(log, 'refused')[0]!.reason).toMatch(/^Ready in \d+ s$/);
    run(world, MERCENARY.cooldown);
    expect(o.timer).toBe(0);
    world.issue({ kind: 'hireMercenaries', player: 0, objective: o.id });
    expect(ofKind(run(world, 0.1), 'mercenariesHired')).toHaveLength(1);
  });

  it('takes no payment when the camp has no ground for the squad', () => {
    const world = objWorld([site('mercenaryCamp', 320, 320)]);
    const o = objective(world, 'mercenaryCamp');
    const nav = world.map.nav;
    // Water all round the camp: no walkable cell within reach.
    for (let cz = nav.cellZ(o.z - 40); cz <= nav.cellZ(o.z + 40); cz++) {
      for (let cx = nav.cellX(o.x - 40); cx <= nav.cellX(o.x + 40); cx++) nav.setCell(cx, cz, 0);
    }
    const ps = world.player(0);
    ps.resources.wealth = 2000;
    ps.resources.food = 2000;
    stand(world, 0, 'jp_yari_ashigaru', o.x + 10, o.z);
    world.issue({ kind: 'hireMercenaries', player: 0, objective: o.id });
    const log = run(world, 0.1);
    expect(ofKind(log, 'mercenariesHired')).toEqual([]);
    expect(ofKind(log, 'refused').map((e) => e.reason)).toContain('No room at the camp');
    expect(ps.resources.wealth).toBe(2000);
    expect(ps.resources.food).toBe(2000);
    expect(o.timer).toBe(0);
  });
});

describe('determinism', () => {
  it('two worlds from one seed set up and run the same', () => {
    const snap = (w: World): string =>
      JSON.stringify({
        objectives: w.objectives,
        relics: w.relics,
        events: w.mapEvents,
        squads: w.squads.map((s) => [s.id, s.owner, s.type.id, Math.round(s.anchor.x * 100), Math.round(s.anchor.z * 100)]),
        buildings: w.buildings.map((b) => [b.id, b.type, b.owner, b.x, b.z, b.state]),
      });
    const go = (): World => {
      const w = objWorld(ALL_SITES, 77);
      objOf(w).nextRaid = 5;
      objective(w, 'cityState').timer = 3;
      w.spawnSquad(0, 'jp_yari_ashigaru', { x: 320, z: 250 }, 0);
      run(w, 80);
      return w;
    };
    const a = go();
    const b = go();
    expect(snap(a)).toBe(snap(b));
    expect(a.mapEvents.length).toBeGreaterThan(0);
  });
});
