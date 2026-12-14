import { describe, expect, it } from 'vitest';
import type { NewEvent } from '../../src/sim/events';
import type { Building, SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';
import {
  badgeText,
  createNote,
  mergeNote,
  noteFor,
  NOTE_LIFE,
  refusedNote,
  REFUSED_LIFE,
  type NoteSpec,
} from '../../src/ui/notify';
import { structureDefaults } from '../../src/sim/structures';

function setup() {
  const map = flatMap(200);
  map.regions.push({ id: 3, name: 'Red Hills', x: 50, z: 50 }, { id: 4, name: 'Long Ford', x: 150, z: 150 });
  const world = new World(map, { players: PLAYERS, seed: 4 });
  return world;
}

const ev = (e: NewEvent): SimEvent => ({ ...e, seq: 1, tick: 0 }) as SimEvent;

function barracks(world: World, owner: number): Building {
  const b: Building = {
    id: world.newBuildingId(),
    type: 'barracks',
    owner,
    city: -1,
    x: 80,
    z: 90,
    rot: 0,
    state: 'done',
    progress: 60,
    integrity: 1500,
    maxIntegrity: 1500,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
  ...structureDefaults('barracks'),
  };
  world.addBuilding(b);
  return b;
}

describe('noteFor', () => {
  it('names the region of a route missing a caravan and jumps there', () => {
    const world = setup();
    const n = noteFor(world, ev({ kind: 'routeMissing', owner: 0, route: 7, region: 3, x: 40, z: 60 }), 0)!;
    expect(n.text).toBe('Trade route needs a caravan: Red Hills');
    expect(n.tone).toBe('warn');
    expect(n.x).toBe(40);
    expect(n.z).toBe(60);
    expect(n.life).toBe(NOTE_LIFE);
  });

  it('only shows the human player own events', () => {
    const world = setup();
    expect(noteFor(world, ev({ kind: 'routeMissing', owner: 1, route: 7, region: 3, x: 0, z: 0 }), 0)).toBeNull();
    expect(noteFor(world, ev({ kind: 'refused', owner: 1, reason: 'No' }), 0)).toBeNull();
    expect(noteFor(world, ev({ kind: 'rankUp', squad: 3, rank: 1 }), 0)).toBeNull();
  });

  it('words age, research and refusals', () => {
    const world = setup();
    expect(noteFor(world, ev({ kind: 'ageUp', owner: 0, age: 2, x: 1, z: 2 }), 0)!.text).toBe('Reached the Classical Age');
    expect(noteFor(world, ev({ kind: 'researchDone', owner: 0, tech: 'civic_1' }), 0)!.text).toBe('Research done: Taxation');
    const r = noteFor(world, ev({ kind: 'refused', owner: 0, reason: 'Not enough food' }), 0)!;
    expect(r.tone).toBe('bad');
    expect(r.life).toBe(REFUSED_LIFE);
    expect(Number.isNaN(r.x)).toBe(true);
  });

  it('keeps unit training quiet until the queue runs empty', () => {
    const world = setup();
    const b = barracks(world, 0);
    b.queue.push({ typeId: 'jp_yari_ashigaru', progress: 0, time: 20, paid: {} });
    const e = ev({ kind: 'unitTrained', squad: 1, building: b.id, owner: 0 });
    expect(noteFor(world, e, 0)).toBeNull();
    b.queue.length = 0;
    b.repeat = 'jp_yari_ashigaru';
    expect(noteFor(world, e, 0)).toBeNull();
    b.repeat = null;
    const n = noteFor(world, e, 0)!;
    expect(n.tone).toBe('quiet');
    expect(n.text).toBe('Training done at the Barracks');
  });

  it('names a finished building and points at it', () => {
    const world = setup();
    const b = barracks(world, 0);
    const n = noteFor(world, ev({ kind: 'buildingDone', building: b.id, owner: 0 }), 0)!;
    expect(n.text).toBe('Barracks finished');
    expect(n.x).toBe(80);
    expect(n.z).toBe(90);
  });
});

describe('merging', () => {
  const route = (id: number, region: string): NoteSpec => ({
    kind: 'route',
    key: 'route',
    tone: 'warn',
    text: `Trade route needs a caravan: ${region}`,
    id,
    x: id,
    z: id,
    life: NOTE_LIFE,
  });

  it('counts distinct routes and jumps to the newest', () => {
    const n = createNote(route(1, 'Red Hills'));
    n.age = 5;
    mergeNote(n, route(1, 'Red Hills'));
    expect(n.text).toBe('Trade route needs a caravan: Red Hills');
    expect(badgeText(n)).toBe('x2');
    expect(n.age).toBe(0);
    mergeNote(n, route(2, 'Long Ford'));
    mergeNote(n, route(3, 'Long Ford'));
    expect(n.text).toBe('3 routes need caravans');
    expect(badgeText(n)).toBe('');
    expect(n.x).toBe(3);
  });

  it('stacks identical refusals with a count badge', () => {
    const n = createNote(refusedNote('Not enough food'));
    expect(badgeText(n)).toBe('');
    mergeNote(n, refusedNote('Not enough food'));
    mergeNote(n, refusedNote('Not enough food'));
    expect(n.text).toBe('Not enough food');
    expect(badgeText(n)).toBe('x3');
  });

  it('keeps a place when a merged repeat has none', () => {
    const n = createNote(route(1, 'Red Hills'));
    mergeNote(n, { ...route(1, 'Red Hills'), x: NaN, z: NaN });
    expect(n.x).toBe(1);
  });
});
