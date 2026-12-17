// Gather upgrades in the building panel (play-test round 6): the Woodcutter Camp, the Mine and the
// Farm show the steps of their own line (researched and queued ones leave the grid), a done tile when
// the line is complete, and the research queue with cancel buttons.

import { describe, expect, it } from 'vitest';
import { GATHER_UPGRADES } from '../../src/data/techs';
import { Selection } from '../../src/input/Selection';
import type { Command } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { building, city, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { BuildingPanel } = await import('../../src/ui/BuildingPanel');

function panel(w: World, id: number, sent: Command[]): FakeEl {
  const root = new FakeEl('div');
  const selection = new Selection();
  const p = new BuildingPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: (c) => sent.push(c), toast: () => {} });
  selection.selectBuilding(id);
  p.sync();
  p.refresh();
  return root;
}

const names = (root: FakeEl): string[] => root.find('rw-rbtn').map((e) => e.textContent);

describe('gather upgrade panel', () => {
  it('shows each gather building its own line, and the button queues the step', () => {
    for (const [type, line] of [['woodcutter', 'Woodcutting'], ['mine', 'Mining'], ['farm', 'Farming']] as const) {
      const w = world();
      w.player(0).age = 2;
      w.player(0).resources.wealth = GATHER_UPGRADES[type][0]!.cost.wealth ?? 0;
      const c = city(w, 0, 'Edo', 60, 60, true);
      const b = building(w, type, 0, c.id, 80, 80);
      const sent: Command[] = [];
      const root = panel(w, b.id, sent);
      const tiles = names(root);
      expect(tiles).toHaveLength(3);
      GATHER_UPGRADES[type].forEach((t, i) => expect(tiles[i]).toContain(`${line} ${t.level}: ${t.name}`));
      expect(tiles.some((t) => t.includes('Wheelbarrow') || t.includes('Advance to the'))).toBe(false);
      root.find('rw-rbtn')[0]!.dispatch('click');
      expect(sent).toEqual([{ kind: 'research', player: 0, building: b.id, tech: `${type}_1` }]);
    }
  });

  it('drops researched and queued steps, lists the queue, and says when the line is done', () => {
    const w = world();
    const ps = w.player(0);
    ps.age = 4;
    ps.techs.push('mine_1');
    const c = city(w, 0, 'Edo', 60, 60, true);
    const mine = building(w, 'mine', 0, c.id, 80, 80);
    mine.research = { id: 'mine_2', progress: 5, time: 50, paid: {} };
    const sent: Command[] = [];
    let root = panel(w, mine.id, sent);
    let tiles = names(root);
    expect(tiles).toHaveLength(1);
    expect(tiles[0]).toContain('Mining 3: Blasting Powder');
    const rows = root.find('rw-research-now');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain('Ore Carts');
    rows[0]!.find('rw-icon-btn')[0]!.dispatch('click');
    expect(sent).toEqual([{ kind: 'cancelResearch', player: 0, building: mine.id, index: 0 }]);

    mine.research = null;
    ps.techs.push('mine_2', 'mine_3');
    root = panel(w, mine.id, []);
    tiles = names(root);
    expect(tiles).toEqual([expect.stringContaining('Mining: all researched')]);
  });
});
