// HUD review idea 2: the queue of the selected building hangs on the map under it (click an item to cancel), goes
// back to the dock when the building is out of view, and other busy own buildings show a ring, with a cap.

import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UNIT_TYPES } from '../../src/data/units';
import { Selection } from '../../src/input/Selection';
import type { RTSCamera } from '../../src/render/camera/RTSCamera';
import type { Building, Command } from '../../src/sim/types';
import { building, city, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { BuildingPanel } = await import('../../src/ui/BuildingPanel');
const { busyWith, MAX_RINGS, QueueCard } = await import('../../src/ui/QueueCard');

const spear = UNIT_TYPES.find((u) => u.nation === 'japan' && u.line === 'spear')!;
const train = (b: Building, n: number, progress = 5): void => {
  for (let i = 0; i < n; i++) b.queue.push({ typeId: spear.id, progress: i === 0 ? progress : 0, time: 20, paid: {} });
};

function setup() {
  const w = world();
  const c = city(w, 0, 'Edo', 150, 150, true);
  const b = building(w, 'barracks', 0, c.id, 160, 150);
  const cam = new THREE.PerspectiveCamera(50, 1600 / 900, 1, 2000);
  const rts = { camera: cam, yaw: Math.PI, strategicT: 0 };
  const look = (x: number, z: number): void => {
    cam.position.set(x, 90, z + 70);
    cam.lookAt(x, 0, z);
    cam.updateMatrixWorld();
  };
  look(150, 150);
  const root = new FakeEl('div');
  const selection = new Selection();
  const sent: Command[] = [];
  const panel = new BuildingPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: (c) => sent.push(c), toast: () => {} });
  const cards = new QueueCard(asHtml(root), { world: w, camera: rts as unknown as RTSCamera, humanPlayer: 0 });
  const frame = (dt = 1): void => {
    panel.refresh();
    cards.update(dt, selection.building, panel);
  };
  return { w, c, b, rts, look, root, selection, sent, panel, cards, frame, card: () => root.find('rw-queuecard')[0]! };
}

beforeEach(() => {
  vi.stubGlobal('window', { innerWidth: 1600, innerHeight: 900 });
});

describe('queue card', () => {
  it('hangs under the selected building with the time left, and a click cancels an item', () => {
    const t = setup();
    train(t.b, 3);
    t.selection.selectBuilding(t.b.id);
    t.frame();
    expect(t.card().hidden).toBe(false);
    expect(t.card().find('bp-qitem')).toHaveLength(3);
    expect(t.card().find('bp-qtime')[0]!.textContent).toBe('15 s');
    expect(t.root.find('rw-bldpanel')[0]!.find('bp-queues')).toHaveLength(0);
    t.card().find('bp-qitem')[1]!.dispatch('click');
    expect(t.sent).toEqual([{ kind: 'cancelTrain', player: 0, building: t.b.id, index: 1 }]);
  });

  it('gives the queue back to the dock while the building is out of view', () => {
    const t = setup();
    train(t.b, 2);
    t.selection.selectBuilding(t.b.id);
    t.look(150, 20);
    t.frame();
    expect(t.card().hidden).toBe(true);
    expect(t.root.find('rw-bldpanel')[0]!.find('bp-qitem')).toHaveLength(2);
    t.look(150, 150);
    t.frame();
    expect(t.card().find('bp-qitem')).toHaveLength(2);
    // Far out on the war map the buildings are icons.
    t.rts.strategicT = 1;
    t.frame();
    expect(t.card().hidden).toBe(true);
  });

  it('keeps the strips on the card through a rebuild of the panel, with one copy', () => {
    const t = setup();
    train(t.b, 2);
    t.selection.selectBuilding(t.b.id);
    t.frame();
    t.w.player(0).age = 3;
    t.panel.refresh();
    expect(t.root.find('bp-queues')).toHaveLength(1);
    expect(t.card().find('bp-qitem')).toHaveLength(2);
  });

  it('is not there for an idle building or a rival building', () => {
    const t = setup();
    t.selection.selectBuilding(t.b.id);
    t.frame();
    expect(t.card().hidden).toBe(true);
    const rival = building(t.w, 'barracks', 1, city(t.w, 1, 'York', 130, 130).id, 140, 150);
    train(rival, 2);
    t.selection.selectBuilding(rival.id);
    t.frame();
    expect(t.card().hidden).toBe(true);
    expect(t.cards.shown).toBe(0);
  });
});

describe('progress rings', () => {
  it('shows a ring on the other busy own buildings, with the progress of the first item', () => {
    const t = setup();
    train(t.b, 1, 10);
    const lib = building(t.w, 'library', 0, t.c.id, 140, 150);
    lib.research = { id: 'civic1', progress: 6, time: 60, paid: {} };
    t.frame();
    expect(t.cards.shown).toBe(2);
    const arcs = t.root.find('rw-ring').map((r) => [r.className.includes('rw-ring-research'), (r.find('rw-ring-arc')[0]!.style as unknown as CSSStyleDeclaration).getPropertyValue('--done')]);
    expect(arcs).toEqual(expect.arrayContaining([[false, '50%'], [true, '10%']]));
    // The selected building has its card.
    t.selection.selectBuilding(t.b.id);
    t.frame();
    expect(t.cards.shown).toBe(1);
    lib.research = null;
    t.frame();
    expect(t.cards.shown).toBe(0);
    expect(t.root.find('rw-ring').every((r) => r.hidden)).toBe(true);
  });

  it('caps the rings in a dense city and keeps the ones nearest to the middle', () => {
    const t = setup();
    for (let i = 0; i < 30; i++) train(building(t.w, 'barracks', 0, t.c.id, 120 + (i % 6) * 10, 130 + Math.floor(i / 6) * 9), 1);
    t.frame();
    expect(t.cards.shown).toBe(MAX_RINGS);
    expect(t.root.find('rw-ring')).toHaveLength(MAX_RINGS);
  });

  it('has nothing for a site', () => {
    const t = setup();
    train(t.b, 1);
    t.b.state = 'site';
    expect(busyWith(t.b)).toBeNull();
  });
});
