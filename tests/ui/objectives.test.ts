// Objectives UI helpers (docs/TECH.md section 26.6): offer and quest texts, countdown and event banners,
// relic states, and the minimap marks (positions, filtering, highlights).

import { describe, expect, it, vi } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import { RAIDERS } from '../../src/data/events';
import { BRIBE_COST, MERCENARY, type ObjectiveKind } from '../../src/data/objectives';
import type { PlayerInfo } from '../../src/data/players';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';
import type { Building, MapEvent, Objective, Relic } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import {
  collectObjectiveMarks,
  markUnit,
  MINIMAP_CSS,
  slotCount,
  slotOffset,
  type ObjectiveMark,
} from '../../src/ui/objectives/minimapMarks';
import {
  bannerIcon,
  LANDMARK_STAGES,
  landmarkStage,
  OBJECTIVE_PATHS,
  objectiveCardIcon,
  objectiveIcon,
  objectiveIconSvg,
  relicIcon,
  type ObjectiveGlyph,
} from '../../src/ui/objectives/objectiveIcons';
import {
  actionKindOf,
  ageRows,
  bribeCostFor,
  clockText,
  contestSeen,
  cooldownText,
  costKey,
  countdownBanner,
  damBroken,
  damIntegrityText,
  eventBanner,
  exploreReason,
  givesLines,
  holdBar,
  holdCapturer,
  holderName,
  holdLine,
  holdRule,
  isNeutralSide,
  landmarkLine,
  offerCost,
  offerReason,
  placeName,
  questRaid,
  questText,
  raidWarning,
  relicAtSite,
  relicState,
  relicStatusText,
  scoutsFor,
  signalSight,
  unitName,
} from '../../src/ui/objectives/objectiveText';
import { flatMap } from '../sim/helpers';
import { city } from './armyFixtures';

// ---- Fixtures ----

const OBJ_PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'Blue', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'Red', nation: 'england', color: 0xd63a2f, isHuman: false },
  { id: 2, name: 'Gold', nation: 'egypt', color: 0xe0b81f, isHuman: false },
  { id: 3, name: 'Neutral', nation: 'england', color: 0x8a8a7a, isHuman: false, neutral: true },
];

const NEUTRAL = 3;

/**
 * A 400 m world with two named regions; `teams` sets lobby teams per player id. Vision answers "explored"
 * and "in sight" everywhere until a test says otherwise.
 */
function objWorld(teams?: (number | undefined)[]): World {
  const players = OBJ_PLAYERS.map((p) => ({ ...p, team: teams?.[p.id] }));
  const w = new World(flatMap(400), { players, seed: 7 });
  w.map.regions.push({ id: 0, name: 'West Vale', x: 100, z: 200 }, { id: 1, name: 'East Hills', x: 300, z: 200 });
  vi.spyOn(w.vision, 'explored').mockReturnValue(true);
  vi.spyOn(w.vision, 'squadVisible').mockReturnValue(true);
  vi.spyOn(w.vision, 'visible').mockReturnValue(true);
  return w;
}

function objective(w: World, kind: ObjectiveKind, x: number, z: number, over: Partial<Objective> = {}): Objective {
  const o: Objective = {
    id: w.newObjectiveId(),
    kind,
    x,
    z,
    region: -1,
    owner: -1,
    building: -1,
    city: -1,
    capture: 0,
    capturer: -1,
    sight: 0,
    used: false,
    timer: 0,
    unit: '',
    reward: null,
    questBy: -1,
    questLeft: 0,
    ...over,
  };
  w.addObjective(o);
  return o;
}

function relic(w: World, type: string, x: number, z: number, over: Partial<Relic> = {}): Relic {
  const r: Relic = { id: w.newRelicId(), type, x, z, carrier: -1, temple: -1, owner: -1, ...over };
  w.addRelic(r);
  return r;
}

function building(w: World, type: BuildingTypeId, owner: number, x: number, z: number, over: Partial<Building> = {}): Building {
  const b: Building = {
    id: w.newBuildingId(),
    type,
    owner,
    city: -1,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: 0,
    integrity: 1000,
    maxIntegrity: 1000,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
    ...over,
  };
  w.addBuilding(b);
  return b;
}

function mapEvent(w: World, kind: MapEvent['kind'], target: number, x: number, z: number, over: Partial<MapEvent> = {}): MapEvent {
  const e: MapEvent = { id: w.newEventId(), kind, target, x, z, announceAt: 0, startAt: 45, state: 'announced', ...over };
  w.mapEvents.push(e);
  return e;
}

// ---- Text helpers ----

describe('clockText', () => {
  it('formats minutes and seconds, rounding up and never negative', () => {
    expect(clockText(0)).toBe('0:00');
    expect(clockText(4.2)).toBe('0:05');
    expect(clockText(59.99)).toBe('1:00');
    expect(clockText(572)).toBe('9:32');
    expect(clockText(900)).toBe('15:00');
    expect(clockText(-3)).toBe('0:00');
    expect(clockText(NaN)).toBe('0:00');
    expect(clockText(Infinity)).toBe('0:00');
  });
});

describe('holders', () => {
  it('names nobody, the neutral side, the viewer, allies and enemies', () => {
    const w = objWorld([1, undefined, 1]);
    expect(holderName(w, -1, 0)).toBe('Nobody');
    expect(holderName(w, NEUTRAL, 0)).toBe('Neutral');
    expect(holderName(w, 0, 0)).toBe('You');
    expect(holderName(w, 2, 0)).toBe('Gold (ally)');
    expect(holderName(w, 1, 0)).toBe('Red');
    expect(isNeutralSide(w, NEUTRAL)).toBe(true);
    expect(isNeutralSide(w, 1)).toBe(false);
    expect(isNeutralSide(w, -1)).toBe(false);
  });

  it('reads the hold bar from the objective, or from the city of a city-state', () => {
    const w = objWorld();
    const fort = objective(w, 'neutralFort', 100, 100, { owner: NEUTRAL, capture: 0.456, capturer: 1 });
    expect(holdCapturer(w, fort)).toBe(1);
    expect(holdBar(w, fort)).toBeCloseTo(0.456);
    expect(holdLine(w, fort, 0)).toBe('45%, Red');
    fort.capture = 0;
    expect(holdCapturer(w, fort)).toBe(-1);
    expect(holdLine(w, fort, 0)).toBe('');

    const hall = building(w, 'town_hall', NEUTRAL, 200, 200);
    const cityId = w.newCityId();
    w.addCity({
      id: cityId,
      owner: NEUTRAL,
      name: 'Thebes',
      x: 200,
      z: 200,
      level: 1,
      capital: false,
      radius: 60,
      townHall: hall.id,
      region: 0,
      farmSlots: [],
      founded: 0,
      ...cityDefaults(),
      capture: 0.7,
      capturer: 0,
    });
    const cs = objective(w, 'cityState', 200, 200, { owner: NEUTRAL, city: cityId });
    expect(holdCapturer(w, cs)).toBe(0);
    expect(holdLine(w, cs, 0)).toBe('70%, You');
  });

  it('says how each kind is taken', () => {
    const w = objWorld();
    expect(holdRule(objective(w, 'signalTower', 10, 10))).toBe('Hold its square alone for 15 s');
    expect(holdRule(objective(w, 'ruins', 10, 10))).toBe('');
    expect(holdRule(objective(w, 'goldMine', 10, 10))).toContain('mine');
    expect(holdRule(objective(w, 'cityState', 10, 10))).toContain('bribe');
  });
});

describe('what an objective gives', () => {
  it('follows the holder age for the signal tower and the landmark', () => {
    const w = objWorld();
    w.player(1).age = 4;
    const tower = objective(w, 'signalTower', 50, 50, { owner: 1 });
    expect(givesLines(w, tower, 0)).toEqual([`Vision ${signalSight(4)} m around it`]);
    tower.sight = 175;
    expect(givesLines(w, tower, 0)).toEqual(['Vision 175 m around it']);
    const mark = objective(w, 'landmark', 60, 60, { owner: 1 });
    expect(givesLines(w, mark, 0)).toEqual([landmarkLine(4)]);
    expect(landmarkLine(4)).toBe('Star Fort: A free cannon battery, once per age');
    // Nobody holds it: the viewer's age shows what it would give.
    const free = objective(w, 'landmark', 70, 70);
    expect(givesLines(w, free, 0)).toEqual(['Stone Circle: Big vision']);
  });

  it('names the city-state unit, the relic at a relic site and the dam state', () => {
    const w = objWorld();
    const cs = objective(w, 'cityState', 100, 100, { owner: NEUTRAL, unit: 'en_longbowman' });
    expect(givesLines(w, cs, 0)).toEqual(['Gain land, population and output.']);
    expect(unitName('en_longbowman')).not.toBe('en_longbowman');
    expect(unitName('nope')).toBe('nope');
    const site = objective(w, 'relicSite', 300, 300);
    const r = relic(w, 'star_chart', 302, 301);
    expect(relicAtSite(w, site)).toBe(r);
    expect(givesLines(w, site, 0)).toEqual(['Star Chart: Research is 15 percent faster.']);
    r.carrier = 99;
    expect(relicAtSite(w, site)).toBeNull();
    expect(givesLines(w, site, 0)).toEqual(['Its relic was taken']);

    const damB = building(w, 'dam', NEUTRAL, 200, 50, { integrity: 2400, maxIntegrity: 4000 });
    const dam = objective(w, 'dam', 200, 50, { owner: NEUTRAL, building: damB.id });
    expect(damBroken(w, dam)).toBe(false);
    expect(damIntegrityText(w, dam)).toBe('2400 / 4000');
    expect(givesLines(w, dam, 0)[0]).toBe('Destroy it to flood the valley');
    damB.state = 'razed';
    expect(damBroken(w, dam)).toBe(true);
    expect(damIntegrityText(w, dam)).toBe('Destroyed');
    expect(givesLines(w, dam, 0)).toEqual(['Destroyed: the valley below is flooded']);
  });

  it('lists sight and bonus by age up to the last age of the match', () => {
    const towers = ageRows('signalTower', 5);
    expect(towers.map((r) => r.value)).toEqual(['140 m', '150 m', '170 m', '190 m', '220 m']);
    expect(towers[0]!.name).toBe('Ancient');
    const marks = ageRows('landmark', 3);
    expect(marks).toHaveLength(3);
    expect(marks[2]!.value).toBe('Castle: 2 free defender squads, once per age');
    // Never past the Enlightenment.
    expect(ageRows('signalTower', 8)).toHaveLength(5);
  });
});

describe('offers, quests and exploring', () => {
  it('picks the card button per kind and state', () => {
    const w = objWorld();
    const cs = objective(w, 'cityState', 10, 10, { owner: NEUTRAL });
    expect(actionKindOf(w, cs)).toBe('bribe');
    cs.owner = 1;
    expect(actionKindOf(w, cs)).toBe('none');
    expect(actionKindOf(w, objective(w, 'mercenaryCamp', 10, 10))).toBe('hire');
    const ruins = objective(w, 'ruins', 10, 10);
    expect(actionKindOf(w, ruins)).toBe('explore');
    ruins.used = true;
    expect(actionKindOf(w, ruins)).toBe('none');
    expect(actionKindOf(w, objective(w, 'sacredGrove', 10, 10))).toBe('none');
  });

  it('turns the sim offer into a reason and a price', () => {
    expect(offerReason(null, 'It cannot be bribed now')).toBe('It cannot be bribed now');
    expect(offerReason({ cost: { wealth: 300 }, problem: null }, 'x')).toBe('');
    expect(offerReason({ cost: { wealth: 300 }, problem: 'Enemy squads in its square' }, 'x')).toBe('Enemy squads in its square');
    expect(offerCost(null, MERCENARY.cost)).toEqual(MERCENARY.cost);
    expect(offerCost({ cost: { wealth: 1 }, problem: null }, MERCENARY.cost)).toEqual({ wealth: 1 });
    expect(bribeCostFor(3)).toEqual(BRIBE_COST[3]);
    expect(bribeCostFor(8)).toEqual(BRIBE_COST[5]);
    expect(bribeCostFor(0)).toEqual(BRIBE_COST[1]);
  });

  it('greys an offer the player cannot pay, after the sim problem', () => {
    const stock = { food: 0, timber: 0, stone: 0, metal: 0, wealth: 120, knowledge: 0, oil: 0 };
    expect(offerReason({ cost: { wealth: 300 }, problem: null }, 'x', stock)).toBe('Need 180 more Wealth');
    expect(offerReason({ cost: { wealth: 100 }, problem: null }, 'x', stock)).toBe('');
    expect(offerReason({ cost: { wealth: 300 }, problem: 'On cooldown' }, 'x', stock)).toBe('On cooldown');
    expect(offerReason(null, 'Nothing to hire now', stock)).toBe('Nothing to hire now');
    expect(costKey({ wealth: 250, food: 100 })).toBe(costKey({ food: 100, wealth: 250 }));
    expect(costKey({ wealth: 250 })).not.toBe(costKey({ wealth: 300 }));
    expect(costKey({})).toBe('');
  });

  it('does not promise raid quests when the match rules prevent them', () => {
    const w = objWorld();
    const cs = objective(w, 'cityState', 10, 10, { owner: NEUTRAL });
    w.rules.peaceMinutes = 5;
    expect(questText(w, cs, 0)).toBe('Raid quests begin after peace ends');
    w.time = 300;
    expect(questText(w, cs, 0)).toBe('Raiders may march on it at any time');
    w.rules.raiders = false;
    expect(questText(w, cs, 0)).toBe('Neutral raiders are disabled');
  });

  it('describes the quest and the camp cooldown', () => {
    const w = objWorld();
    const cs = objective(w, 'cityState', 10, 10, { owner: NEUTRAL });
    expect(questText(w, cs, 0)).toBe('Raiders may march on it at any time');
    cs.timer = 75;
    expect(questText(w, cs, 0)).toBe('No raid now. Next quest in 1:15');
    cs.questBy = 0;
    cs.questLeft = 130;
    expect(questText(w, cs, 0)).toBe('You hold its square: 2:10 left');
    cs.questBy = 1;
    expect(questText(w, cs, 0)).toBe('Red holds its square: 2:10 left');
    const camp = objective(w, 'mercenaryCamp', 10, 10);
    expect(cooldownText(camp)).toBe('Ready');
    camp.timer = 61;
    expect(cooldownText(camp)).toBe('Ready in 1:01');
  });

  it('tells a quest raid on its way or under way', () => {
    const w = objWorld();
    w.time = 10;
    const cs = objective(w, 'cityState', 100, 100, { owner: NEUTRAL, timer: 40 });
    // A raid on a player, or on the neutral side far away, is not this city-state's quest.
    mapEvent(w, 'raiders', 0, 100, 100, { startAt: 50 });
    mapEvent(w, 'raiders', NEUTRAL, 300, 300, { startAt: 50 });
    expect(questRaid(w, cs)).toBeNull();
    expect(questText(w, cs, 0)).toBe('No raid now. Next quest in 0:40');
    const raid = mapEvent(w, 'raiders', NEUTRAL, 110, 95, { startAt: 55 });
    expect(questRaid(w, cs)).toBe(raid);
    expect(questText(w, cs, 0)).toBe('Raiders march on it in 0:45');
    raid.state = 'active';
    expect(questText(w, cs, 0)).toBe('Raiders attack it now. Hold its square');
    cs.questBy = 1;
    cs.questLeft = 90;
    expect(questText(w, cs, 0)).toBe('Red holds its square: 1:30 left');
    raid.state = 'over';
    cs.questBy = -1;
    expect(questRaid(w, cs)).toBeNull();
  });

  it('sends the selected scouts, else the nearest idle one', () => {
    const w = objWorld();
    const ruins = objective(w, 'ruins', 200, 200);
    expect(exploreReason(w, ruins, 0)).toContain('no scout');
    expect(scoutsFor(w, 0, [], 200, 200)).toEqual([]);
    const far = w.spawnSquad(0, 'jp_scout', { x: 300, z: 300 }, 0);
    const near = w.spawnSquad(0, 'jp_scout', { x: 210, z: 210 }, 0);
    const enemy = w.spawnSquad(1, 'en_scout', { x: 200, z: 201 }, 0);
    const soldiers = w.spawnSquad(0, 'jp_sohei', { x: 200, z: 200 }, 0);
    expect(exploreReason(w, ruins, 0)).toBe('');
    expect(scoutsFor(w, 0, [], 200, 200)).toEqual([near.id]);
    // A busy scout loses to an idle one further away.
    near.moving = true;
    expect(scoutsFor(w, 0, [], 200, 200)).toEqual([far.id]);
    // Selected own scouts win; soldiers and enemy scouts in the selection do not count.
    expect(scoutsFor(w, 0, [near.id, soldiers.id, enemy.id], 200, 200)).toEqual([near.id]);
    ruins.used = true;
    expect(exploreReason(w, ruins, 0)).toBe('Already explored');
  });
});

describe('relics', () => {
  it('tells ground, carried and housed relics apart', () => {
    const w = objWorld();
    const r = relic(w, 'sun_disk', 50, 50);
    expect(relicState(r)).toBe('ground');
    expect(relicStatusText(w, r, 0)).toBe('Sun Disk: on the ground');
    r.carrier = 5;
    r.owner = 0;
    expect(relicState(r)).toBe('carried');
    expect(relicStatusText(w, r, 0)).toBe('Sun Disk: carried by your priest');
    r.carrier = -1;
    r.temple = 9;
    r.owner = 1;
    expect(relicState(r)).toBe('housed');
    expect(relicStatusText(w, r, 0)).toBe("Sun Disk: in Red's temple");
  });
});

describe('banners', () => {
  it('words the relic countdown for the holder, an ally and an enemy', () => {
    const w = objWorld([1, undefined, 1]);
    w.time = 100;
    const c = { kind: 'relic' as const, player: 1, endsAt: 672, building: -1 };
    const enemy = countdownBanner(w, c, 0);
    expect(enemy.tone).toBe('bad');
    expect(enemy.text).toBe('Red holds every relic: they win in 9:32');
    expect(enemy.hint).toContain('Take back one relic');
    expect(Number.isNaN(enemy.x)).toBe(true);
    const mine = countdownBanner(w, { ...c, player: 0 }, 0);
    expect(mine.tone).toBe('good');
    expect(mine.text).toBe('You hold every relic: you win in 9:32');
    const ally = countdownBanner(w, { ...c, player: 2 }, 0);
    expect(ally.text).toBe('Gold holds every relic: your team wins in 9:32');
  });

  it('names the Great Wonder and points at it', () => {
    const w = objWorld();
    const b = building(w, 'wonder', 1, 320, 80, { variant: 'westminster' });
    const v = countdownBanner(w, { kind: 'wonder', player: 1, endsAt: 900, building: b.id }, 0);
    expect(v.title).toBe('Wonder victory');
    expect(v.text).toBe("Red's Palace of Westminster stands: they win in 15:00");
    expect(v.hint).toBe('Capture its city or raze the wonder to stop it.');
    expect([v.x, v.z]).toEqual([320, 80]);
    const own = countdownBanner(w, { kind: 'wonder', player: 1, endsAt: 900, building: b.id }, 1);
    expect(own.text).toBe('Your Palace of Westminster stands: you win in 15:00');
  });

  it('marks the city above its outlying fields from the announcement until the raid ends', () => {
    const w = objWorld();
    const home = city(w, 0, 'Kyoto', 100, 100, true);
    const e = mapEvent(w, 'raiders', 0, 75, 130, { raid: { city: home.id, fromX: 5, fromZ: 5 } });
    vi.mocked(w.vision.explored).mockReturnValue(false);
    expect(raidWarning(w, e, 0)).toMatchObject({ city: home, fromX: 5, fromZ: 5, title: 'Raiders from the northwest' });
    expect(eventBanner(w, e, 0)).toMatchObject({ x: 100, z: 100, text: 'Defend Kyoto · Raid in 0:45' });
    expect(raidWarning(w, e, 1)).toBeNull();
    expect(eventBanner(w, e, 1)!.text).not.toContain('Kyoto');
    e.state = 'active';
    expect(raidWarning(w, e, 0)?.city).toBe(home);
    home.owner = 1;
    expect(raidWarning(w, e, 0)).toBeNull();
    home.owner = 0;
    e.state = 'over';
    expect(raidWarning(w, e, 0)).toBeNull();
  });

  it('only marks the approaches to discovered city-states', () => {
    const w = objWorld();
    const town = city(w, NEUTRAL, 'Thebes', 100, 200);
    const e = mapEvent(w, 'raiders', NEUTRAL, 100, 200, { raid: { city: town.id, fromX: 100, fromZ: 395 } });
    const site = objective(w, 'cityState', 100, 200, { city: town.id, owner: NEUTRAL });
    expect(questRaid(w, objective(w, 'cityState', 110, 210, { city: 99, owner: NEUTRAL }))).toBeNull();
    expect(questText(w, site, 0)).toContain('Raiders from the south');
    expect(raidWarning(w, e, 0)?.title).toBe('Raiders from the south');
    expect(eventBanner(w, e, 0)?.text).toContain(town.name);
    vi.mocked(w.vision.explored).mockReturnValue(false);
    expect(raidWarning(w, e, 0)).toBeNull();
    expect(eventBanner(w, e, 0)?.text).not.toContain(town.name);
  });

  it('announces raiders with the place and the time to start, then the time to leave', () => {
    const w = objWorld();
    w.time = 3;
    const e = mapEvent(w, 'raiders', 0, 90, 210, { startAt: 45 });
    expect(placeName(w, 90, 210)).toBe('West Vale');
    const mine = eventBanner(w, e, 0)!;
    expect(mine.tone).toBe('bad');
    expect(mine.text).toBe('Raiders strike your land near West Vale in 0:42');
    expect([mine.x, mine.z]).toEqual([90, 210]);
    const other = eventBanner(w, e, 1)!;
    expect(other.text).toBe("Raiders strike Blue's land near West Vale in 0:42");
    expect(other.hint).toBe('');
    e.state = 'active';
    w.time = 45;
    expect(eventBanner(w, e, 0)!.text).toBe(`Raiders are in your land near West Vale: they leave in ${clockText(RAIDERS.stay)}`);
    e.state = 'over';
    expect(eventBanner(w, e, 0)).toBeNull();
    const quest = mapEvent(w, 'raiders', NEUTRAL, 310, 190, { startAt: 75 });
    expect(eventBanner(w, quest, 0)!.text).toBe('Raiders march on the city-state near East Hills in 0:30');
  });

  it('announces the gold rush for its holder', () => {
    const w = objWorld();
    const e = mapEvent(w, 'goldRush', 1, 200, 200, { startAt: 40 });
    expect(eventBanner(w, e, 0)!.text).toBe("Gold rush in 0:40: Red's mine gets 600 wealth over 60 s");
    expect(eventBanner(w, e, 1)!.tone).toBe('good');
    e.target = -1;
    expect(eventBanner(w, e, 0)!.text).toBe('Gold rush at the main gold mine in 0:40');
    e.target = 1;
    e.state = 'active';
    w.time = 50;
    expect(eventBanner(w, e, 1)!.text).toBe('Gold rush: your mine gets 600 wealth over 60 s, 0:50 left');
  });
});

// ---- Minimap marks ----

describe('collectObjectiveMarks', () => {
  it('marks explored objectives in place with their holder, and skips relic sites', () => {
    const w = objWorld();
    objective(w, 'signalTower', 100, 100, { owner: 1 });
    objective(w, 'ruins', 300, 300);
    objective(w, 'relicSite', 150, 150);
    const out: ObjectiveMark[] = [];
    const n = collectObjectiveMarks(w, 0, out);
    expect(n).toBe(2);
    expect(out[0]).toMatchObject({ kind: 'signalTower', x: 100, z: 100, owner: 1, faded: false });
    expect(out[1]).toMatchObject({ kind: 'ruins', x: 300, z: 300, owner: -1, faded: false });
  });

  it('leaves out ruins a scout has explored: they crumbled to dust (round 11)', () => {
    const w = objWorld();
    objective(w, 'ruins', 300, 300, { used: true });
    objective(w, 'ruins', 200, 300);
    const out: ObjectiveMark[] = [];
    expect(collectObjectiveMarks(w, 0, out)).toBe(1);
    expect(out[0]).toMatchObject({ kind: 'ruins', x: 200, z: 300 });
  });

  it('shows only what the viewer explored', () => {
    const w = objWorld();
    objective(w, 'sacredGrove', 100, 100);
    objective(w, 'goldMine', 300, 300);
    relic(w, 'iron_crown', 320, 80);
    relic(w, 'sun_disk', 60, 60);
    vi.mocked(w.vision.explored).mockImplementation((_p: number, x: number) => x < 200);
    const out: ObjectiveMark[] = [];
    const n = collectObjectiveMarks(w, 0, out);
    expect(out.slice(0, n).map((m) => m.kind)).toEqual(['sacredGrove', 'relic']);
    expect(out[1]).toMatchObject({ x: 60, z: 60, owner: -1, carried: false });
    // A negative viewer (no fog) sees everything.
    expect(collectObjectiveMarks(w, -1, out)).toBe(4);
  });

  it('puts a carried relic at its carrier and hides an enemy carrier out of sight', () => {
    const w = objWorld();
    const priest = w.spawnSquad(1, 'en_priest', { x: 250, z: 120 }, 0);
    relic(w, 'golden_scale', 10, 10, { carrier: priest.id, owner: 1 });
    const out: ObjectiveMark[] = [];
    expect(collectObjectiveMarks(w, 0, out)).toBe(1);
    const m = out[0]!;
    expect(m.carried).toBe(true);
    expect(m.owner).toBe(1);
    let sx = 0;
    let sz = 0;
    for (const s of priest.soldiers) {
      sx += s.pos.x;
      sz += s.pos.z;
    }
    expect(m.x).toBeCloseTo(sx / priest.soldiers.length);
    expect(m.z).toBeCloseTo(sz / priest.soldiers.length);
    vi.mocked(w.vision.squadVisible).mockReturnValue(false);
    expect(collectObjectiveMarks(w, 0, out)).toBe(0);
    // The carrier's own side always sees it.
    expect(collectObjectiveMarks(w, 1, out)).toBe(1);
  });

  it('lines up relics housed in one temple and highlights them during a relic countdown', () => {
    const w = objWorld();
    const temple = building(w, 'temple', 1, 240, 160);
    relic(w, 'sun_disk', 0, 0, { temple: temple.id, owner: 1 });
    relic(w, 'star_chart', 0, 0, { temple: temple.id, owner: 1 });
    relic(w, 'war_banner', 50, 50);
    const out: ObjectiveMark[] = [];
    let n = collectObjectiveMarks(w, 0, out);
    expect(n).toBe(3);
    expect(out[0]).toMatchObject({ x: 240, z: 160, host: temple.id, slot: 0, highlight: false });
    expect(out[1]).toMatchObject({ x: 240, z: 160, host: temple.id, slot: 1 });
    expect(out[2]).toMatchObject({ host: -1, slot: 0 });
    expect(slotCount(out, n, 0)).toBe(2);
    expect(slotCount(out, n, 2)).toBe(1);
    expect(slotOffset(0, 2, 1)).toBeCloseTo(-slotOffset(1, 2, 1));
    w.countdowns.push({ kind: 'relic', player: 1, endsAt: 600, building: -1 });
    n = collectObjectiveMarks(w, 0, out);
    expect(n).toBe(3);
    expect(out[0]!.highlight).toBe(true);
    expect(out[1]!.highlight).toBe(true);
    expect(out[2]!.highlight).toBe(false);
  });

  it('adds a counting Great Wonder for everyone and highlights quests and gold rushes', () => {
    const w = objWorld();
    const b = building(w, 'wonder', 2, 330, 330, { variant: 'great_pyramid' });
    w.countdowns.push({ kind: 'wonder', player: 2, endsAt: 900, building: b.id });
    const cs = objective(w, 'cityState', 100, 300, { owner: NEUTRAL });
    const mine = objective(w, 'goldMine', 200, 200, { owner: 1 });
    vi.mocked(w.vision.explored).mockReturnValue(false);
    const out: ObjectiveMark[] = [];
    expect(collectObjectiveMarks(w, 0, out)).toBe(1);
    expect(out[0]).toMatchObject({ kind: 'wonder', x: 330, z: 330, owner: 2, highlight: true });
    vi.mocked(w.vision.explored).mockReturnValue(true);
    let n = collectObjectiveMarks(w, 0, out);
    const byId = (id: number): ObjectiveMark => out.slice(0, n).find((m) => m.id === id && m.kind !== 'wonder')!;
    expect(byId(cs.id).highlight).toBe(false);
    expect(byId(mine.id).highlight).toBe(false);
    cs.questBy = 0;
    mapEvent(w, 'goldRush', 1, 200, 200);
    n = collectObjectiveMarks(w, 0, out);
    expect(byId(cs.id).highlight).toBe(true);
    expect(byId(mine.id).highlight).toBe(true);
    // A razed wonder stops counting and drops off.
    b.state = 'razed';
    n = collectObjectiveMarks(w, 0, out);
    expect(out.slice(0, n).some((m) => m.kind === 'wonder')).toBe(false);
  });

  it('shows who takes an objective only where the viewer may see it', () => {
    const w = objWorld([1, undefined, 1]);
    const fort = objective(w, 'neutralFort', 100, 100, { owner: NEUTRAL, capture: 0.4, capturer: 1 });
    const out: ObjectiveMark[] = [];
    vi.mocked(w.vision.visible).mockReturnValue(false);
    expect(contestSeen(w, fort, 1, 0)).toBe(false);
    collectObjectiveMarks(w, 0, out);
    expect(out[0]!.capturer).toBe(-1);
    // The capturer's side, and a team mate of the holder, always see it; so does a viewer in sight.
    expect(contestSeen(w, fort, 1, 1)).toBe(true);
    fort.owner = 2;
    expect(contestSeen(w, fort, 1, 0)).toBe(true);
    fort.owner = NEUTRAL;
    vi.mocked(w.vision.visible).mockReturnValue(true);
    collectObjectiveMarks(w, 0, out);
    expect(out[0]!.capturer).toBe(1);
    expect(contestSeen(w, fort, 1, -1)).toBe(true);
  });

  it('shows housed relics under a relic countdown to everyone and pulses a city-state under a quest raid', () => {
    const w = objWorld();
    const temple = building(w, 'temple', 1, 240, 160);
    relic(w, 'sun_disk', 0, 0, { temple: temple.id, owner: 1 });
    relic(w, 'war_banner', 50, 50);
    const cs = objective(w, 'cityState', 100, 300, { owner: NEUTRAL });
    vi.mocked(w.vision.explored).mockImplementation((_p: number, x: number, z: number) => x === 100 && z === 300);
    const out: ObjectiveMark[] = [];
    let n = collectObjectiveMarks(w, 0, out);
    expect(out.slice(0, n).map((m) => m.kind)).toEqual(['cityState']);
    expect(out[0]!.highlight).toBe(false);
    w.countdowns.push({ kind: 'relic', player: 1, endsAt: 600, building: -1 });
    mapEvent(w, 'raiders', NEUTRAL, cs.x, cs.z);
    n = collectObjectiveMarks(w, 0, out);
    expect(out.slice(0, n).map((m) => m.kind)).toEqual(['cityState', 'relic']);
    expect(out[0]!.highlight).toBe(true);
    expect(out[1]).toMatchObject({ x: 240, z: 160, host: temple.id, highlight: true });
  });

  it('marks the capturer while contested and reuses its pool', () => {
    const w = objWorld();
    const grove = objective(w, 'sacredGrove', 100, 100, { owner: 0, capture: 0.3, capturer: 1 });
    const out: ObjectiveMark[] = [];
    collectObjectiveMarks(w, 0, out);
    const first = out[0];
    expect(first!.capturer).toBe(1);
    grove.capture = 0;
    collectObjectiveMarks(w, 0, out);
    expect(out[0]).toBe(first);
    expect(out[0]!.capturer).toBe(-1);
  });
});

describe('mark sizing and icons', () => {
  it('derives the CSS pixel unit from toPx in CSS or device pixels', () => {
    const w = objWorld();
    expect(markUnit(w, (v) => (v / 400) * MINIMAP_CSS)).toBeCloseTo(1);
    expect(markUnit(w, (v) => (v / 400) * MINIMAP_CSS * 2)).toBeCloseTo(2);
    expect(markUnit(w, () => 0)).toBe(0);
    expect(markUnit(w, () => NaN)).toBe(0);
  });

  it('has an icon for every objective kind and the wonder', () => {
    const kinds = Object.keys(OBJECTIVE_PATHS) as ObjectiveGlyph[];
    expect(kinds).toHaveLength(13);
    for (const k of kinds) expect(objectiveIconSvg(k)).toContain('fill-rule="evenodd"');
  });
});

describe('painted objective, landmark, relic and banner icons (icon round)', () => {
  it('picks the painted file per objective kind, and the countdown mark for the wonder', () => {
    const kinds = (Object.keys(OBJECTIVE_PATHS) as ObjectiveGlyph[]).filter((k) => k !== 'wonder');
    for (const k of kinds) {
      const html = objectiveIcon(k);
      expect(html).toContain('rw-picon');
      // Thieves share the raiders' picture (play-test round 17).
      expect(html).toContain(k === 'thievesCamp' ? 'raiders.webp' : `${k}.webp`);
    }
    expect(objectiveIcon('wonder')).toContain('countdown.webp');
  });

  it('shows the landmark at its holder age, stage 1 for nobody and the neutral side', () => {
    const w = objWorld();
    const o = objective(w, 'landmark', 100, 100);
    expect(landmarkStage(w, o)).toBe(1);
    expect(objectiveCardIcon(w, o)).toContain('landmark_1.webp');
    o.owner = NEUTRAL;
    w.player(NEUTRAL).age = 4;
    expect(landmarkStage(w, o)).toBe(1);
    o.owner = 1;
    w.player(1).age = 3;
    expect(landmarkStage(w, o)).toBe(3);
    expect(objectiveCardIcon(w, o)).toContain('landmark_3.webp');
    w.player(1).age = 99;
    expect(landmarkStage(w, o)).toBeLessThanOrEqual(LANDMARK_STAGES);
  });

  it('shows the relic lying at a relic site, else the site icon', () => {
    const w = objWorld();
    const o = objective(w, 'relicSite', 200, 200);
    expect(objectiveCardIcon(w, o)).toContain('relicSite.webp');
    relic(w, 'star_chart', 200, 200);
    expect(objectiveCardIcon(w, o)).toContain('star_chart.webp');
    expect(objectiveCardIcon(w, objective(w, 'dam', 50, 50))).toContain('dam.webp');
  });

  it('has a painted icon per relic and keeps the fallback for an unknown one', () => {
    for (const id of ['sun_disk', 'war_banner', 'star_chart', 'healing_spring', 'golden_scale', 'iron_crown']) {
      expect(relicIcon(id)).toContain(`${id}.webp`);
    }
    expect(relicIcon('no_such_relic', 'x')).toBe('x');
  });

  it('gives the countdown and gold rush banners an icon, the raiders none', () => {
    expect(bannerIcon('wonder')).toContain('countdown.webp');
    expect(bannerIcon('relic')).toContain('relic.webp');
    expect(bannerIcon('goldRush')).toContain('goldMine.webp');
    expect(bannerIcon('raiders')).toBe('');
  });
});
