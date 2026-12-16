// The University panel (play-test round 6): the scholar train tile says what scholars do and how many
// study, and a training building says on the panel when the population cap holds new units back.
// Play-test round 14: scholars take no population (no cap note on the University) and the tile greys
// with a reason once seven belong to the University.

import { describe, expect, it } from 'vitest';
import { getUnitType } from '../../src/data/units';
import { Selection } from '../../src/input/Selection';
import type { Command } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { building, city, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { BuildingPanel, QUEUE_MAX } = await import('../../src/ui/BuildingPanel');
const { trainBlockReason, trainTip } = await import('../../src/ui/trainGrid');

function panel(w: World, id: number): FakeEl {
  const root = new FakeEl('div');
  const selection = new Selection();
  const p = new BuildingPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: (_c: Command) => {}, toast: () => {} });
  selection.selectBuilding(id);
  p.sync();
  p.refresh();
  return root;
}

const hints = (root: FakeEl): string[] => root.find('rw-binfo-hint').map((e) => e.textContent);

describe('university panel', () => {
  it('tells what scholars do on their train tile', () => {
    expect(trainTip(getUnitType('jp_scholar'), world().player(0), 2, 5)).toContain('up to 7 per University');
  });

  it('says on the panel when the population cap holds training back, but not on a University', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const uni = building(w, 'university', 0, c.id, 80, 80);
    const barracks = building(w, 'barracks', 0, c.id, 100, 80);
    const ps = w.player(0);
    ps.age = 2;
    ps.popCap = 30;
    ps.pop = 12;
    expect(hints(panel(w, barracks.id)).some((t) => t.startsWith('Population full'))).toBe(false);
    ps.pop = 30;
    expect(hints(panel(w, barracks.id))).toContain('Population full (30/30): new units wait.');
    // Scholars take no population: they never wait.
    expect(hints(panel(w, uni.id)).some((t) => t.startsWith('Population full'))).toBe(false);
  });

  it('shows 0 population on the scholar tile and greys it once seven belong to the University', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const uni = building(w, 'university', 0, c.id, 80, 80);
    const ps = w.player(0);
    ps.age = 2;
    const type = getUnitType('jp_scholar');
    expect(type.pop).toBe(0);
    expect(trainTip(type, ps, 2, 5)).toContain('0 population');
    expect(trainBlockReason(w, uni, type, 0, QUEUE_MAX)).not.toBe('Only 7 scholars per University');
    for (let i = 0; i < 7; i++) uni.queue.push({ typeId: type.id, progress: 0, time: 15, paid: {} });
    expect(trainBlockReason(w, uni, type, 0, QUEUE_MAX)).toBe('Only 7 scholars per University');
  });
});
