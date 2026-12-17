// Research in the building panel: the Library shows its tracks and its upgrades (queued ones leave the
// grid), the Town Hall the age-up (play-test round 10), the Temple only its own techs, and the side lists
// the queue with a cancel button on each item.

import { describe, expect, it } from 'vitest';
import { ageDef } from '../../src/data/ages';
import { LIBRARY_UPGRADES, TEMPLE_TECHS } from '../../src/data/techs';
import { Selection } from '../../src/input/Selection';
import { econOf } from '../../src/sim/economy/state';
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

describe('research panel', () => {
  it('lists Library tracks and upgrades (no age-up), and the queue with cancel buttons', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const lib = building(w, 'library', 0, c.id, 80, 80);
    lib.research = { id: 'military_1', progress: 10, time: 40, paid: {} };
    lib.researchQueue.push({ id: 'wheelbarrow', progress: 0, time: 35, paid: {} });
    const sent: Command[] = [];
    const root = panel(w, lib.id, sent);
    const tiles = names(root);
    // Drill is queued: the Military tile offers Standing Army next; Wheelbarrow left the grid.
    expect(tiles.some((t) => t.includes('Military 2: Standing Army'))).toBe(true);
    expect(tiles.some((t) => t.includes('Wheelbarrow'))).toBe(false);
    expect(tiles.some((t) => t.includes('Masonry'))).toBe(true);
    expect(tiles.some((t) => t.includes('Fervor'))).toBe(false);
    expect(tiles.some((t) => t.includes('Advance to the'))).toBe(false);
    const rows = root.find('rw-research-now');
    expect(rows).toHaveLength(2);
    expect(rows[1]!.textContent).toContain('2. Wheelbarrow');
    // Play-test round 15: the research in progress is a large card that shows its name (the rest only hide it).
    expect(rows[0]!.classList.contains('bp-qnow')).toBe(true);
    expect(rows[1]!.classList.contains('bp-qnow')).toBe(false);
    expect(rows[0]!.find('bp-qname')[0]!.textContent).toBe('Drill');
    expect(rows[0]!.find('bp-qtime')).toHaveLength(1);
    expect(rows[1]!.find('bp-qname')).toHaveLength(0);
    rows[1]!.find('rw-icon-btn')[0]!.dispatch('click');
    expect(sent).toEqual([{ kind: 'cancelResearch', player: 0, building: lib.id, index: 1 }]);
    expect(LIBRARY_UPGRADES.length).toBeGreaterThan(0);
  });

  it('offers the next age at the Town Hall and shows it in research with a cancel button', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const sent: Command[] = [];
    let root = panel(w, c.townHall, sent);
    root.find('rw-agebtn')[0]!.dispatch('click');
    expect(sent).toHaveLength(0);
    w.player(0).resources.wealth = ageDef(2).cost.wealth!;
    root = panel(w, c.townHall, sent);
    const age = root.find('rw-agebtn');
    expect(age).toHaveLength(1);
    expect(age[0]!.textContent).toContain('Advance to the Classical Age');
    // The age tile is the first research tile (after the citizen and scout tiles, before Auto Farms).
    expect(names(root)[0]).toContain('Advance to the');
    age[0]!.dispatch('click');
    expect(sent).toEqual([{ kind: 'research', player: 0, building: c.townHall, tech: 'age' }]);
    // Queued: the tile leaves the grid and the research strip shows the age with a cancel button.
    const hall = w.getBuilding(c.townHall)!;
    hall.research = { id: 'age', progress: 5, time: 40, paid: {} };
    sent.length = 0;
    root = panel(w, c.townHall, sent);
    expect(root.find('rw-agebtn')).toHaveLength(0);
    const rows = root.find('rw-research-now');
    expect(rows).toHaveLength(1);
    rows[0]!.find('rw-icon-btn')[0]!.dispatch('click');
    expect(sent).toEqual([{ kind: 'cancelResearch', player: 0, building: c.townHall, index: 0 }]);
  });

  // Review of round 15: stepResearch adds dt times the owner's research speed, so the card shows real seconds.
  it('shows the time left in real seconds with a research speed bonus', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const lib = building(w, 'library', 0, c.id, 80, 80);
    lib.research = { id: 'military_1', progress: 0, time: 60, paid: {} };
    lib.researchQueue.push({ id: 'wheelbarrow', progress: 0, time: 30, paid: {} });
    econOf(w).players[0]!.bonus.research = 1.5;
    const root = panel(w, lib.id, []);
    const rows = root.find('rw-research-now');
    expect(rows[0]!.find('bp-qtime')[0]!.textContent).toBe('40 s');
    expect(rows[0]!.find('rw-icon-btn')[0]!.title).toContain('40 s left');
    expect(rows[1]!.textContent).toContain('20 s');
    expect(rows[1]!.find('rw-icon-btn')[0]!.title).toContain('20 s');
    // Without a bonus the time is the item's own.
    econOf(w).players[0]!.bonus.research = 1;
    const plain = panel(w, lib.id, []).find('rw-research-now');
    expect(plain[0]!.find('bp-qtime')[0]!.textContent).toBe('1:00');
  });

  // Review of round 15: an empty research strip is there to keep the first card's room (styles.css).
  it('keeps an empty research strip beside the grid of a research building', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const lib = building(w, 'library', 0, c.id, 80, 80);
    const root = panel(w, lib.id, []);
    const strips = root.find('bp-rqueue');
    expect(strips).toHaveLength(1);
    expect(strips[0]!.children).toHaveLength(0);
    const queues = strips[0]!.parent!;
    expect(queues.children).toHaveLength(1);
    expect(queues.children[0]).toBe(strips[0]);
    // A Temple also trains: its empty research strip sits beside the unit strip (styles.css hides it there).
    const temple = building(w, 'temple', 0, c.id, 100, 80);
    const both = panel(w, temple.id, []).find('bp-queues')[0]!.children.map((e) => e.className);
    expect(both).toEqual(['bp-queue bp-tqueue', 'bp-queue bp-rqueue']);
  });

  it('shows the Temple only its own techs', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const temple = building(w, 'temple', 0, c.id, 80, 80);
    const root = panel(w, temple.id, []);
    const tiles = names(root);
    expect(tiles).toHaveLength(TEMPLE_TECHS.length);
    for (const t of TEMPLE_TECHS) expect(tiles.some((x) => x.includes(t.name))).toBe(true);
  });
});
