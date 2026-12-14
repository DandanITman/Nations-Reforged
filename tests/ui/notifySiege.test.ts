import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import type { PlayerInfo } from '../../src/data/players';
import type { NewEvent } from '../../src/sim/events';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';
import type { Building, City, SimEvent } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { ALERT_LIFE, badgeText, createNote, mergeNote, noteFor } from '../../src/ui/notify';
import { flatMap, PLAYERS } from '../sim/helpers';

function setup(): World {
  const map = flatMap(300);
  map.regions.push({ id: 2, name: 'Pine Ridge', x: 60, z: 60 }, { id: 5, name: 'Salt Marsh', x: 240, z: 240 });
  return new World(map, { players: PLAYERS, seed: 7 });
}

const ev = (e: NewEvent, tick = 0): SimEvent => ({ ...e, seq: 1, tick }) as SimEvent;

function building(w: World, type: BuildingTypeId, owner: number, city: number, x = 70, z = 70): Building {
  const b: Building = {
    id: w.newBuildingId(),
    type,
    owner,
    city,
    x,
    z,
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

function city(w: World, owner: number, name: string, capital: boolean): City {
  const c: City = {
    id: w.newCityId(),
    owner,
    name,
    x: 80,
    z: 90,
    level: 1,
    capital,
    radius: 70,
    townHall: -1,
    region: 0,
    farmSlots: [],
    founded: 0,
    ...cityDefaults(),
  };
  w.addCity(c);
  return c;
}

describe('siege notifications', () => {
  it('warn when an own city is attacked, louder for the capital', () => {
    const w = setup();
    const capital = city(w, 0, 'Edo', true);
    const town = city(w, 0, 'Sakai', false);
    const enemy = city(w, 1, 'York', false);
    const a = noteFor(w, ev({ kind: 'captureStart', city: capital.id, owner: 0, by: 1, x: 80, z: 90 }), 0)!;
    expect(a.text).toBe('Capital under siege!');
    expect(a.tone).toBe('bad');
    expect(a.life).toBe(ALERT_LIFE);
    expect(a.x).toBe(80);
    expect(noteFor(w, ev({ kind: 'captureStart', city: town.id, owner: 0, by: 1, x: 0, z: 0 }), 0)!.text).toBe('Sakai is under attack');
    expect(noteFor(w, ev({ kind: 'captureStart', city: enemy.id, owner: 1, by: 0, x: 0, z: 0 }), 0)).toBeNull();
  });

  it('word captures, losses, fallen capitals, defeat and victory', () => {
    const w = setup();
    const c = city(w, 1, 'York', false);
    const cap = noteFor(w, ev({ kind: 'cityCaptured', city: c.id, from: 1, to: 0, x: 5, z: 6 }), 0)!;
    expect(cap.text).toBe('Captured York');
    expect(cap.tone).toBe('good');
    expect(noteFor(w, ev({ kind: 'cityCaptured', city: c.id, from: 0, to: 1, x: 5, z: 6 }), 0)!.text).toBe('Lost York');
    expect(noteFor(w, ev({ kind: 'cityCaptured', city: c.id, from: 1, to: 2, x: 5, z: 6 }), 0)).toBeNull();
    // Play-test round 12: a capital is captured (its old owner is out).
    expect(noteFor(w, ev({ kind: 'cityCaptured', city: c.id, from: 1, to: 0, x: 5, z: 6, capital: true }), 0)!.text).toBe('Captured the capital York');
    const fell = noteFor(w, ev({ kind: 'cityCaptured', city: c.id, from: 0, to: 1, x: 5, z: 6, capital: true }), 0)!;
    expect(fell.text).toBe('Your capital York has fallen');
    expect(fell.tone).toBe('bad');
    expect(noteFor(w, ev({ kind: 'cityDestroyed', city: c.id, owner: 1, by: 0, x: 0, z: 0 }), 0)!.text).toBe('Destroyed the capital York');
    expect(noteFor(w, ev({ kind: 'cityDestroyed', city: c.id, owner: 0, by: 1, x: 0, z: 0 }), 0)!.text).toBe('Your capital York has fallen');
    expect(noteFor(w, ev({ kind: 'playerDefeated', player: 1, by: 0 }), 0)!.text).toBe('B is defeated');
    expect(noteFor(w, ev({ kind: 'playerDefeated', player: 0, by: 1 }), 0)!.text).toBe('You have been defeated');
    expect(noteFor(w, ev({ kind: 'victory', player: 0 }), 0)!.text).toBe('Victory!');
    const lost = noteFor(w, ev({ kind: 'victory', player: 1 }), 0)!;
    expect(lost.text).toBe('B has won');
    expect(lost.tone).toBe('bad');
  });

  it('merge breached walls of one city, and skip pieces razed by a capture', () => {
    const w = setup();
    const c = city(w, 0, 'Edo', true);
    const tick = 200;
    const pieces = [0, 1, 2].map((i) => building(w, 'wall', 0, c.id, 70 + i * 10, 70));
    for (const p of pieces) {
      p.state = 'razed';
      p.hitAt = tick * SIM_DT;
    }
    const razed = (b: Building): SimEvent => ev({ kind: 'buildingRazed', building: b.id, owner: 0, x: b.x, z: b.z }, tick);
    const n = createNote(noteFor(w, razed(pieces[0]!), 0)!);
    expect(n.text).toBe('Walls breached at Edo');
    expect(n.tone).toBe('bad');
    mergeNote(n, noteFor(w, razed(pieces[1]!), 0)!);
    mergeNote(n, noteFor(w, razed(pieces[2]!), 0)!);
    expect(n.text).toBe('Walls breached at Edo');
    expect(badgeText(n)).toBe('x3');
    expect(n.x).toBe(90);
    // A capture razes pieces without a hit: no breach card. Enemy pieces never show.
    pieces[0]!.hitAt = -Infinity;
    expect(noteFor(w, razed(pieces[0]!), 0)).toBeNull();
    expect(noteFor(w, ev({ kind: 'buildingRazed', building: pieces[1]!.id, owner: 1, x: 0, z: 0 }, tick), 0)).toBeNull();
    // Forts say their nation's name; other buildings stay quiet.
    const fort = building(w, 'border_fort', 0, -1);
    fort.hitAt = tick * SIM_DT;
    expect(noteFor(w, ev({ kind: 'buildingRazed', building: fort.id, owner: 0, x: 0, z: 0 }, tick), 0)!.text).toBe('Branch Castle destroyed');
    const barracks = building(w, 'barracks', 0, c.id);
    barracks.hitAt = tick * SIM_DT;
    expect(noteFor(w, ev({ kind: 'buildingRazed', building: barracks.id, owner: 0, x: 0, z: 0 }, tick), 0)).toBeNull();
  });

  it('tell where an own trap fired, and count enemy traps found', () => {
    const w = setup();
    const fired = noteFor(w, ev({ kind: 'trapFired', trap: 4, owner: 0, trapType: 'spike_pit', x: 230, z: 250 }), 0)!;
    expect(fired.text).toBe('Trap sprung near Salt Marsh');
    expect(fired.x).toBe(230);
    expect(noteFor(w, ev({ kind: 'trapFired', trap: 4, owner: 1, trapType: 'spike_pit', x: 0, z: 0 }), 0)).toBeNull();
    w.addTrap({ id: 9, type: 'sand_pit', owner: 1, x: 40, z: 50, host: -1, state: 'armed', charges: 2, timer: 0, seenBy: 3 });
    w.addTrap({ id: 10, type: 'sand_pit', owner: 1, x: 44, z: 50, host: -1, state: 'armed', charges: 2, timer: 0, seenBy: 3 });
    const found = noteFor(w, ev({ kind: 'trapRevealed', trap: 9, owner: 1, by: 0 }), 0)!;
    expect(found.text).toBe('Enemy trap found');
    expect(found.x).toBe(40);
    const n = createNote(found);
    mergeNote(n, noteFor(w, ev({ kind: 'trapRevealed', trap: 10, owner: 1, by: 0 }), 0)!);
    expect(n.text).toBe('2 enemy traps found');
    expect(badgeText(n)).toBe('');
    // An own trap seen by the enemy, or a trap found by someone else, is not news for the human.
    expect(noteFor(w, ev({ kind: 'trapRevealed', trap: 9, owner: 0, by: 1 }), 0)).toBeNull();
    expect(noteFor(w, ev({ kind: 'trapRevealed', trap: 9, owner: 1, by: 2 }), 0)).toBeNull();
  });

  it('word water, patriots, fortify, upgrades, castles and the watchtower alarm', () => {
    const w = setup();
    const own = city(w, 0, 'Edo', true);
    const foe = city(w, 1, 'York', true);
    expect(noteFor(w, ev({ kind: 'waterCut', city: own.id, owner: 0, cut: true, x: 1, z: 2 }), 0)!.text).toBe('Water cut at Edo');
    const back = noteFor(w, ev({ kind: 'waterCut', city: own.id, owner: 0, cut: false, x: 1, z: 2 }), 0)!;
    expect(back.text).toBe('Water retaken at Edo');
    expect(back.tone).toBe('good');
    expect(noteFor(w, ev({ kind: 'waterCut', city: foe.id, owner: 1, cut: true, x: 1, z: 2 }), 0)).toBeNull();
    expect(noteFor(w, ev({ kind: 'patriots', city: own.id, owner: 0, x: 0, z: 0 }), 0)!.text).toBe('Patriots take up arms');
    expect(noteFor(w, ev({ kind: 'patriots', city: foe.id, owner: 1, x: 0, z: 0 }), 0)!.text).toBe('Enemy patriots take up arms');
    const placed = noteFor(w, ev({ kind: 'fortifyPlaced', city: own.id, owner: 0, layout: 'tight', pieces: 14 }), 0)!;
    expect(placed.text).toBe('Walls planned at Edo: 14 pieces');
    expect(placed.x).toBe(80);
    expect(noteFor(w, ev({ kind: 'wallsUpgraded', city: own.id, owner: 0, era: 2 }), 0)!.text).toBe('Walls upgraded at Edo');
    expect(noteFor(w, ev({ kind: 'wallsUpgraded', city: foe.id, owner: 1, era: 2 }), 0)).toBeNull();
    const castle = building(w, 'siege_fort', 0, -1, 150, 160);
    const mine = noteFor(w, ev({ kind: 'castleRevealed', building: castle.id, owner: 0, city: foe.id }), 0)!;
    expect(mine.text).toBe('Castle revealed: the defenders of York are worn out');
    expect(mine.z).toBe(160);
    const theirs = noteFor(w, ev({ kind: 'castleRevealed', building: castle.id, owner: 1, city: own.id }), 0)!;
    expect(theirs.text).toBe('Enemy castle revealed near Edo');
    expect(theirs.tone).toBe('bad');
    const alarm = noteFor(w, ev({ kind: 'signal', owner: 0, chain: 3, x: 12, z: 34 }), 0)!;
    expect(alarm.text).toBe('Watchtower alarm');
    expect(alarm.key).toBe('signal:3');
    expect(alarm.x).toBe(12);
    expect(noteFor(w, ev({ kind: 'signal', owner: 1, chain: 3, x: 12, z: 34 }), 0)).toBeNull();
  });

  it('keep quiet about the patriots of an ally', () => {
    const players = [...PLAYERS, { id: 2, name: 'C', nation: 'egypt', color: 0x2e9e4f, isHuman: false }].map((p) => ({
      ...p,
      team: p.id === 1 ? 2 : 1,
    })) as PlayerInfo[];
    const w = new World(flatMap(300), { players, seed: 7 });
    const ally = city(w, 2, 'Thebes', false);
    const foe = city(w, 1, 'York', false);
    expect(noteFor(w, ev({ kind: 'patriots', city: ally.id, owner: 2, x: 0, z: 0 }), 0)).toBeNull();
    expect(noteFor(w, ev({ kind: 'patriots', city: foe.id, owner: 1, x: 0, z: 0 }), 0)!.text).toBe('Enemy patriots take up arms');
  });
});
