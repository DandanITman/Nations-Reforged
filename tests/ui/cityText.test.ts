import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import type { FortifyOffer, FortPlan } from '../../src/sim/forts';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';
import type { Building, City, Trap } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import {
  buildTimeOf,
  captureHint,
  captureLine,
  captureView,
  chargesText,
  countdownText,
  fortifyOfferView,
  rearmText,
  rebuildView,
  razedHint,
  ringName,
  structureName,
  structureRows,
  trapStateText,
  upgradeView,
  upkeepText,
  hasOldPieces,
  wallStateText,
} from '../../src/ui/cityText';
import { getTrap } from '../../src/data/traps';
import { flatMap, PLAYERS } from '../sim/helpers';

function world(): World {
  return new World(flatMap(300), { players: PLAYERS, seed: 3 });
}

function building(w: World, type: BuildingTypeId, owner = 0, city = -1): Building {
  const b: Building = {
    id: w.newBuildingId(),
    type,
    owner,
    city,
    x: 100,
    z: 100,
    rot: 0,
    state: 'done',
    progress: 0,
    integrity: 500,
    maxIntegrity: 500,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
  };
  w.addBuilding(b);
  return b;
}

function city(w: World, owner: number, hall: number): City {
  const c: City = {
    id: w.newCityId(),
    owner,
    name: 'Kyo',
    x: 100,
    z: 100,
    level: 1,
    capital: false,
    radius: 70,
    townHall: hall,
    region: 0,
    farmSlots: [],
    founded: 0,
    ...cityDefaults(),
  };
  w.addCity(c);
  return c;
}

function plan(cost: FortPlan['cost'], era = 1): FortPlan {
  return { city: 1, owner: 0, layout: 'tight', era, pieces: [], cost, buildTime: 600, wallLength: 118.6, towers: 4, gates: 1 };
}

const rich = { food: 0, timber: 1000, stone: 1000, metal: 0, wealth: 0, knowledge: 0, oil: 0 };
const poor = { ...rich, timber: 10 };

describe('Fortify offers', () => {
  it('name the ring in the nation style, with price, numbers and help', () => {
    const offer: FortifyOffer = { layout: 'tight', problem: null, plan: plan({ timber: 500 }) };
    const v = fortifyOfferView(offer, 'japan', 1, rich);
    expect(v.name).toBe('Tight');
    expect(v.style).toBe('Hilltop Stockade');
    expect(v.cost).toEqual({ timber: 500 });
    expect(v.time).toBe(600);
    expect(v.detail).toBe('119 m of wall, 4 towers, 1 gate');
    expect(v.help).toContain('close ring');
    expect(v.help).toContain('Towers start unarmed');
    expect(v.problem).toBe('');
  });

  it('grey with the sim problem first, then the price, and with no plan', () => {
    const special: FortifyOffer = { layout: 'teikaku', problem: 'Needs a cliff or river edge', plan: null };
    const s = fortifyOfferView(special, 'japan', 2, rich);
    expect(s.problem).toBe('Needs a cliff or river edge');
    expect(s.style).toBe('');
    expect(s.cost).toBeNull();
    expect(s.detail).toBe('');
    const pricey: FortifyOffer = { layout: 'roomy', problem: null, plan: plan({ timber: 500 }, 2) };
    expect(fortifyOfferView(pricey, 'egypt', 1, poor).problem).toBe('Need 490 more Timber');
    // The plan's own era names the style (an Egyptian Roomy ring of era 2).
    expect(fortifyOfferView(pricey, 'egypt', 1, rich).style).toBe('Town Wall with Great Gates');
    const lost: FortifyOffer = { layout: 'roomy', problem: null, plan: null };
    expect(fortifyOfferView(lost, 'england', 1, rich).problem).toBe('No room for this ring here');
  });

  it('say what walls a city has and offer upgrades and rebuilds', () => {
    const w = world();
    const hall = building(w, 'town_hall');
    const c = city(w, 0, hall.id);
    expect(wallStateText(c, 'england')).toBe('No walls yet');
    expect(upgradeView({ cost: { stone: 100 }, problem: null }, c, 'england', 3)).toBeNull();
    c.fortLayout = 'roomy';
    c.fortEra = 1;
    expect(wallStateText(c, 'england')).toBe('Roomy: Hillfort Ramparts');
    c.fortLayout = 'castleTown';
    expect(wallStateText(c, 'england')).toBe('Castle-and-Town');
    c.fortLayout = 'tight';
    const up = upgradeView({ cost: { stone: 100 }, problem: null }, c, 'england', 3)!;
    expect(up.effect).toBe('Convert every piece to the Motte and Stone Keep style.');
    expect(up.problem).toBe('');
    c.fortEra = 2;
    expect(upgradeView({ cost: { stone: 100 }, problem: 'All steps taken' }, c, 'england', 3)!.problem).toBe('All steps taken');
    expect(upgradeView(null, c, 'england', 3)).toBeNull();
    expect(rebuildView(null)).toBeNull();
    expect(rebuildView({ count: 0, cost: {}, problem: null })).toBeNull();
    expect(rebuildView({ count: 1, cost: { timber: 30 }, problem: null })!.label).toBe('Rebuild 1 foundation');
    expect(rebuildView({ count: 3, cost: { timber: 90 }, problem: 'Under attack' })).toEqual({
      label: 'Rebuild 3 foundations',
      cost: { timber: 90 },
      problem: 'Under attack',
    });
    expect(ringName('japan', 'renkaku', 2)).toBe('Renkaku Line');
    expect(ringName('egypt', 'tight', 9)).toBe('Sand Berm Strongpoint');
  });

  it('word Upgrade walls by what it would do: convert old pieces, an English step, or nothing left', () => {
    const w = world();
    const hall = building(w, 'town_hall');
    const c = city(w, 0, hall.id);
    c.fortLayout = 'tight';
    c.fortEra = 2;
    const offer = { cost: { stone: 100 }, problem: null };
    // Every piece is current: only England's Medieval steps are left.
    expect(upgradeView(offer, c, 'england', 3)!.effect).toBe('Add wall step 1 of 2: +20% integrity for every piece.');
    c.fortStep = 2;
    expect(upgradeView(offer, c, 'england', 3)!.effect).toBe('Every piece is in the newest style.');
    expect(upgradeView({ cost: {}, problem: 'Walls are up to date' }, c, 'japan', 3)!.effect).toBe('Every piece is in the newest style.');
    // An older inner ring kept under a newer outer one is converted.
    expect(upgradeView(offer, c, 'england', 3, true)!.effect).toBe('Convert every piece to the Motte and Stone Keep style.');
    const piece = building(w, 'wall', 0, c.id);
    piece.fort = { ring: 1, layout: 'tight', era: 1, material: 'wood', buildTime: 10, paid: {}, weapon: null, height: 4 };
    expect(hasOldPieces(w, c.id, 2)).toBe(true);
    expect(hasOldPieces(w, c.id, 1)).toBe(false);
    piece.state = 'razed';
    expect(hasOldPieces(w, c.id, 2)).toBe(false);
  });
});

describe('capture state', () => {
  it('shows the bar, the capturer, unrest and shield countdowns, water and upkeep', () => {
    const w = world();
    const hall = building(w, 'town_hall');
    const c = city(w, 0, hall.id);
    let v = captureView(w, c);
    expect(v.contested).toBe(false);
    expect(v.unrest).toBe(0);
    c.capture = 0.456;
    c.capturer = 1;
    c.unrestUntil = 80;
    c.shieldUntil = 65.5;
    c.waterCut = true;
    v = captureView(w, c);
    expect(v.contested).toBe(true);
    expect(captureLine(v)).toBe('45%, B');
    expect(countdownText(v.unrest)).toBe('1:20');
    expect(countdownText(v.shield)).toBe('1:06');
    expect(countdownText(0)).toBe('');
    expect(v.waterCut).toBe(true);
    expect(upkeepText(0)).toBe('None');
    expect(upkeepText(4.04)).toBe('4 Wealth/min');
    expect(captureHint(null, false)).toBe('Hold the square with infantry, or break the Town Hall, to capture it.');
    expect(captureHint(null, true)).toBe('Burn the Town Hall down to 10 percent, then hold it or the square to capture it. Its owner is out.');
    expect(captureHint('Shielded for 1:20', true)).toBe('Shielded for 1:20');
  });
});

describe('structure cards', () => {
  it('name forts by nation and list a piece style, era, material and weapon', () => {
    const w = world();
    const fort = building(w, 'watch_fort');
    expect(structureName(fort, 'japan')).toBe('Beacon Tower');
    expect(structureName(fort, 'england')).toBe('Pele Tower');
    expect(structureRows(fort, 'japan')).toEqual([['Era', 'Ancient']]);
    const tower = building(w, 'tower');
    tower.fort = { ring: 1, layout: 'roomy', era: 2, material: 'stone', buildTime: 48, paid: { stone: 90 }, weapon: 'guns', height: 11 };
    expect(structureName(tower, 'japan')).toBe('Tower');
    expect(structureRows(tower, 'japan')).toEqual([
      ['Style', 'Rinkaku Rings'],
      ['Era', 'Gunpowder'],
      ['Material', 'Stone'],
      ['Weapon', 'Guns (38 m)'],
    ]);
    tower.fort.weapon = 'cannon';
    expect(structureRows(tower, 'japan')).toContainEqual(['Weapon', 'Cannon (44 m)']);
    tower.fort.weapon = null;
    expect(structureRows(tower, 'japan')).toContainEqual(['Weapon', 'Unarmed']);
    const mounted = structureRows(tower, 'japan', 'ballista');
    expect(mounted).toContainEqual(['Engine', 'Oyumi Platform']);
    expect(mounted).not.toContainEqual(['Weapon', 'Unarmed']);
    expect(buildTimeOf(tower)).toBe(48);
    expect(buildTimeOf(fort)).toBe(60);
    expect(razedHint(tower, true)).toContain('Rebuild');
    expect(razedHint(building(w, 'barracks'), true)).toBe('Razed. Rebuild it from the Town Hall of its city.');
    expect(razedHint(tower, false)).toBe('Razed: only the foundation is left.');
    expect(razedHint(fort, true)).toBe('Razed. Inside your land, the Town Hall of that city can rebuild it.');
    expect(razedHint(building(w, 'town_hall'), true)).toBe('Razed. Rebuild brings it back with the other foundations of its city.');
  });
});

describe('trap cards', () => {
  const trap = (over: Partial<Trap>): Trap => ({
    id: 1,
    type: 'hot_oil',
    owner: 0,
    x: 0,
    z: 0,
    host: -1,
    state: 'armed',
    charges: 3,
    timer: 0,
    seenBy: 1,
    ...over,
  });

  it('tell the state, the charges and when it can be re-armed', () => {
    const def = getTrap('hot_oil');
    expect(trapStateText(trap({ state: 'arming', timer: 12.2 }))).toBe('Arming 13 s');
    expect(trapStateText(trap({}))).toBe('Armed');
    expect(trapStateText(trap({ timer: 4 }))).toBe('Reloading 4 s');
    expect(trapStateText(trap({ state: 'spent', charges: 0 }))).toBe('Spent');
    expect(chargesText(trap({ charges: 2 }))).toBe('2 / 3');
    expect(rearmText({ cost: def!.rearmCost, problem: 'Trap is still armed' })).toBe('Trap is still armed');
    expect(rearmText({ cost: def!.rearmCost, problem: null })).toBe('');
    expect(rearmText(null)).toBe('Not your trap');
  });
});
