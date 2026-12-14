// Play-test round 12: a line upgrade is researched at the building that trains the line. Its teal tile
// orders it there, greys while it runs (here or at another such building), and the research strip shows it
// with the new unit's name and a cancel button. A building without techs of its own shows the strip too.

import { describe, expect, it } from 'vitest';
import { Selection } from '../../src/input/Selection';
import type { Command } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { economyCue } from '../../src/audio/economyCues';
import { noteFor } from '../../src/ui/notify';
import { building, city, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { BuildingPanel } = await import('../../src/ui/BuildingPanel');

function panel(w: World, id: number, sent: Command[]): { root: FakeEl; refresh: () => void } {
  const root = new FakeEl('div');
  const selection = new Selection();
  const p = new BuildingPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: (c) => sent.push(c), toast: () => {} });
  selection.selectBuilding(id);
  p.sync();
  p.refresh();
  return { root, refresh: () => p.refresh() };
}

function setup(): { w: World; c: ReturnType<typeof city> } {
  const w = world();
  const ps = w.player(0);
  ps.age = 2;
  ps.lineUnit = { spear: 'jp_hoko_spear', shock: 'jp_bronze_sword', archers: 'jp_yumi_hunter' };
  for (const r of ['food', 'timber', 'wealth', 'metal'] as const) ps.resources[r] = 5000;
  return { w, c: city(w, 0, 'Edo', 60, 60, true) };
}

const spearTile = (root: FakeEl): FakeEl => root.find('rw-upbtn').find((t) => t.textContent.includes('Sakimori'))!;

describe('line upgrade research in the building panel', () => {
  it('orders the upgrade at this building and shows it in the research strip', () => {
    const { w, c } = setup();
    const b = building(w, 'barracks', 0, c.id, 80, 80);
    const sent: Command[] = [];
    const { root } = panel(w, b.id, sent);
    const tile = spearTile(root);
    expect(tile).toBeDefined();
    expect(tile.title).toContain('researched here');
    tile.dispatch('click');
    expect(sent).toEqual([{ kind: 'upgradeLine', player: 0, line: 'spear', building: b.id }]);

    // Running here: the strip names it, the tile greys with the reason.
    b.research = { id: 'line:spear', progress: 5, time: 30, paid: {}, typeId: 'jp_sakimori_guard' };
    const again = panel(w, b.id, sent).root;
    const rows = again.find('rw-research-now');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain('Upgrade to Sakimori');
    expect(spearTile(again).classList.contains('off')).toBe(true);
    expect(spearTile(again).title).toContain('Upgrade in progress');
    rows[0]!.find('rw-icon-btn')[0]!.dispatch('click');
    expect(sent[1]).toEqual({ kind: 'cancelResearch', player: 0, building: b.id, index: 0 });
  });

  it('greys the tile at a second barracks while the first researches it', () => {
    const { w, c } = setup();
    const first = building(w, 'barracks', 0, c.id, 80, 80);
    const second = building(w, 'barracks', 0, c.id, 100, 80);
    first.research = { id: 'line:spear', progress: 5, time: 30, paid: {}, typeId: 'jp_sakimori_guard' };
    const { root } = panel(w, second.id, []);
    expect(spearTile(root).classList.contains('off')).toBe(true);
    expect(spearTile(root).title).toContain('Upgrade in progress at another Barracks');
    expect(root.find('rw-research-now')).toHaveLength(0);
  });
});

describe('line upgrade done', () => {
  it('is announced like finished research, with the new unit', () => {
    const { w } = setup();
    const e = { kind: 'lineUpgraded', owner: 0, line: 'spear', typeId: 'jp_sakimori_guard', seq: 1, tick: 0 } as const;
    const n = noteFor(w, e, 0)!;
    expect(n.text).toBe('Research done: Upgrade to Sakimori Guard');
    expect(n.tone).toBe('good');
    expect(noteFor(w, { ...e, owner: 1 }, 0)).toBeNull();
    expect(economyCue(e, 0)).toBe(economyCue({ kind: 'researchDone', owner: 0, tech: 'military_1', seq: 1, tick: 0 }, 0));
    expect(economyCue(e, 0)).not.toBeNull();
  });
});
