// Last-round HUD in a small fake DOM (docs/TECH.md sections 25.6 and 30): an AI's message card in its
// colour with its name in front, toasts of every tone, and a city-state's Town Hall showing its capture
// state once (the building panel leaves the bar to the objective card).

import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import type { PlayerInfo } from '../../src/data/players';
import { Selection } from '../../src/input/Selection';
import { cityDefaults, structureDefaults } from '../../src/sim/structures';
import type { Building, City, Objective } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap } from '../sim/helpers';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { Notifications } = await import('../../src/ui/Notifications');
const { BuildingPanel } = await import('../../src/ui/BuildingPanel');
const { toastNote } = await import('../../src/ui/notify');

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'Blue', nation: 'england', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'Lord Takeda', nation: 'japan', color: 0xd63a2f, isHuman: false, difficulty: 'normal' },
  { id: 2, name: 'Neutral', nation: 'england', color: 0x8a8a7a, isHuman: false, neutral: true },
];

const newWorld = (): World => new World(flatMap(300), { players: PLAYERS, seed: 8 });

function notes(world: World): { root: FakeEl; n: InstanceType<typeof Notifications> } {
  const root = new FakeEl('div');
  const n = new Notifications(asHtml(root), { world, player: 0, jump: () => {}, muted: () => [] });
  return { root, n };
}

describe('AI message cards on screen', () => {
  it('show the AI name in its colour in front of its words, on their own card style', () => {
    const world = newWorld();
    const { root, n } = notes(world);
    world.events.push({ kind: 'aiMessage', owner: 1, text: 'Your rice fields will burn.' }, world.tick);
    n.update(0);
    const cards = root.find('rw-note');
    expect(cards).toHaveLength(1);
    const card = cards[0]!;
    expect(card.classList.contains('rw-note-ai')).toBe(true);
    expect((card.style as { getPropertyValue(n: string): string }).getPropertyValue('--rw-note-color')).toBe('#d63a2f');
    expect(card.find('rw-note-who')[0]!.textContent).toBe('Lord Takeda:');
    expect(card.find('rw-note-words')[0]!.textContent).toBe('Your rice fields will burn.');
    expect(card.find('rw-note-text')[0]!.textContent).toBe('Lord Takeda:Your rice fields will burn.');

    // A newer message of the same AI replaces the words on the same card, with no count badge.
    world.events.push({ kind: 'aiMessage', owner: 1, text: 'Too late to hide.' }, world.tick);
    n.update(0);
    expect(root.find('rw-note')).toHaveLength(1);
    expect(card.find('rw-note-words')[0]!.textContent).toBe('Too late to hide.');
    expect(card.find('rw-note-badge')[0]!.hidden).toBe(true);
  });

  it('keep plain cards free of a speaker', () => {
    const world = newWorld();
    const { root, n } = notes(world);
    n.add(toastNote('Game saved', 'info'));
    n.add(toastNote('Not enough food', 'bad'));
    const cards = root.find('rw-note');
    expect(cards).toHaveLength(2);
    expect(root.find('rw-note-who')).toHaveLength(0);
    expect(cards.some((c) => c.classList.contains('rw-note-info'))).toBe(true);
    expect(cards.some((c) => c.classList.contains('rw-note-bad'))).toBe(true);
  });
});

// ---- A city-state with its Town Hall ----

function cityAt(w: World, owner: number, x: number, z: number): City {
  const c: City = {
    id: w.newCityId(),
    owner,
    name: 'Kiso',
    x,
    z,
    level: 1,
    capital: false,
    radius: 60,
    townHall: -1,
    region: -1,
    farmSlots: [],
    founded: 0,
    ...cityDefaults(),
  };
  w.addCity(c);
  return c;
}

function hallAt(w: World, owner: number, city: City, type: BuildingTypeId = 'town_hall'): Building {
  const b: Building = {
    id: w.newBuildingId(),
    type,
    owner,
    city: city.id,
    x: city.x,
    z: city.z,
    rot: 0,
    state: 'done',
    progress: 1,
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
  };
  w.addBuilding(b);
  city.townHall = b.id;
  return b;
}

function cityState(w: World, city: City, hall: Building): Objective {
  const o: Objective = {
    id: w.newObjectiveId(),
    kind: 'cityState',
    x: city.x,
    z: city.z,
    region: -1,
    owner: city.owner,
    building: hall.id,
    city: city.id,
    capture: 0,
    capturer: -1,
    sight: 0,
    used: false,
    timer: 0,
    unit: '',
    reward: null,
    questBy: -1,
    questLeft: 0,
  };
  w.addObjective(o);
  return o;
}

function panel(world: World, selection: Selection): { root: FakeEl; p: InstanceType<typeof BuildingPanel> } {
  const root = new FakeEl('div');
  const p = new BuildingPanel(asHtml(root), { world, selection, humanPlayer: 0, issue: () => {}, toast: () => {} });
  return { root, p };
}

describe('a city-state Town Hall', () => {
  it('leaves its capture bar and how-to hint to the objective card, and keeps them when shown alone', () => {
    const world = newWorld();
    const city = cityAt(world, 2, 150, 150);
    const hall = hallAt(world, 2, city);
    const o = cityState(world, city, hall);
    const selection = new Selection();
    const { root, p } = panel(world, selection);

    // Selected with its objective (a click on the hall): no bar, no how-to hint in the building panel.
    selection.selectObjective(o.id, hall.id);
    p.sync();
    p.refresh();
    expect(root.find('rw-capture')).toHaveLength(1);
    expect(root.find('rw-capture-bar')).toHaveLength(0);
    const hint = root.find('rw-capture')[0]!.find('rw-binfo-hint')[0]!;
    expect(hint.hidden).toBe(true);

    // Contested: the bar still shows only on the objective card.
    city.capture = 0.4;
    city.capturer = 1;
    p.refresh();
    expect(root.find('rw-capture-bar')).toHaveLength(0);

    // The objective card closed (the hall stays selected): the panel shows the bar and the hint again.
    selection.objective = -1;
    p.refresh();
    const bars = root.find('rw-capture-bar');
    expect(bars).toHaveLength(1);
    expect(bars[0]!.hidden).toBe(false);
    expect(bars[0]!.textContent).toContain('40%, Lord Takeda');
    const hint2 = root.find('rw-capture')[0]!.find('rw-binfo-hint')[0]!;
    expect(hint2.hidden).toBe(false);
    expect(hint2.textContent).not.toBe('');
  });

  it('keeps its bar for an ordinary enemy city', () => {
    const world = newWorld();
    const city = cityAt(world, 1, 150, 150);
    const hall = hallAt(world, 1, city);
    const selection = new Selection();
    const { root, p } = panel(world, selection);
    selection.selectBuilding(hall.id);
    p.sync();
    expect(root.find('rw-capture-bar')).toHaveLength(1);
  });
});
