// Play-test round 10: the army panel shows every army's orders; the orders that need a general sit in
// their own group, disabled while the army has no general; the general's own abilities (his
// skills, a hero's war cry) are one compact group. Caesar, a hero, counts as the army's general.

import { describe, expect, it } from 'vitest';
import { UNIT_TYPES } from '../../src/data/units';
import { ARMY_ORDER_KEYS } from '../../src/input/commandKeys';
import { Selection } from '../../src/input/Selection';
import type { Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { ORDER_ENTRIES, orderEntryReason } from '../../src/ui/armyText';
import { army, city, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { OrderMenu, groupEntries } = await import('../../src/ui/OrderMenu');
const { ArmyPanel } = await import('../../src/ui/ArmyPanel');
const { SkillBar } = await import('../../src/ui/SkillBar');
const { unitTypeIconUrl } = await import('../../src/ui/badge');
const { iconFile } = await import('../../src/ui/iconFiles');

const spawn = (w: World, typeId: string, x: number, z = 60): Squad => w.spawnSquad(0, typeId, { x, z }, 0);

function panel(w: World, ids: number[]): { root: FakeEl; selection: Selection; p: InstanceType<typeof ArmyPanel> } {
  const root = new FakeEl('div');
  const selection = new Selection();
  const p = new ArmyPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: () => {} });
  selection.select(ids);
  p.sync();
  p.refresh();
  return { root, selection, p };
}

describe('general portraits', () => {
  it('frames a dedicated head for every general in the training, queue and selection tiles', () => {
    const generals = UNIT_TYPES.filter(t => t.special === 'general');
    const urls = new Set<string>();
    for (const t of generals) {
      const portrait = unitTypeIconUrl(0, t);
      expect(portrait, t.id).toBe(iconFile('generals', t.id));
      expect(portrait).not.toBe(iconFile('units', t.id));
      urls.add(portrait);
    }
    expect(urls.size).toBe(generals.length);
    for (const hero of UNIT_TYPES.filter(t => t.special === 'hero')) {
      expect(unitTypeIconUrl(0, hero)).toBe(iconFile('units', hero.id));
    }
  });
});

describe('order groups', () => {
  it('splits the entries: every army order once, the general orders apart, no star inside their own group', () => {
    const armyOnes = groupEntries('army');
    const general = groupEntries('general');
    expect(armyOnes.some((e) => e.needsGeneral)).toBe(false);
    expect(general.every((e) => e.needsGeneral)).toBe(true);
    expect(armyOnes.length + general.length).toBe(ORDER_ENTRIES.length);
    const w = world();
    const deps = { world: w, selection: new Selection(), player: 0, issue: () => {} };
    const am = new OrderMenu(deps, '', 'army').root as unknown as FakeEl;
    expect(am.find('rw-obtn')).toHaveLength(armyOnes.length);
    expect(am.find('rw-orow').map((r) => r.find('rw-obtn').length)).toEqual([6, 6]);
    // Retreat closes the first row.
    expect(am.find('rw-orow')[0]!.find('rw-obtn').at(-1)!.dataset.order).toBe('retreat');
    const gm = new OrderMenu(deps, '', 'general').root as unknown as FakeEl;
    expect(gm.find('rw-obtn')).toHaveLength(general.length);
    expect(gm.find('rw-obtn-gen')).toHaveLength(0);
  });
});

describe('army panel general group', () => {
  it('keeps orders inert for unassigned troops even when another army exists', () => {
    const w = world();
    army(w, 0, [spawn(w, 'jp_yari_ashigaru', 60)]);
    const free = spawn(w, 'jp_yari_ashigaru', 90);
    const { root, selection } = panel(w, [free.id]);
    const orders = root.find('rw-obtn');
    expect(orders).toHaveLength(ORDER_ENTRIES.length);
    expect(orders.every(b => b.classList.contains('off') && b.title.includes('Select or form an army'))).toBe(true);
    orders.find(b => b.dataset.order === 'conquer')!.dispatch('click');
    expect(selection.ui.tool).toBeNull();
  });

  it('keeps every general order visible and explains which commands require an officer', () => {
    const w = world();
    const foot = [spawn(w, 'jp_yari_ashigaru', 60), spawn(w, 'jp_yari_ashigaru', 80)];
    const a = army(w, 0, foot);
    const { root, p } = panel(w, foot.map((s) => s.id));
    const box = root.find('rw-army-gencmds')[0]!;
    expect(box.hidden).toBe(false);
    expect(box.find('rw-obtn')).toHaveLength(5);
    expect(box.find('rw-obtn').every(b => b.classList.contains('off') && b.title.includes('Needs a general'))).toBe(true);
    // The army menu never holds a general order (nothing greyed for want of one).
    const main = root.find('rw-ordermenu-army')[0]!;
    expect(main.find('rw-obtn').some((b) => b.dataset.order === 'siege' || b.dataset.order === 'conquer')).toBe(false);
    // A general joins: commands unlock in the same slots.
    const g = spawn(w, 'jp_taisho', 70);
    a.squads.push(g.id);
    g.army = a.id;
    a.general = g.id;
    p.refresh();
    expect(box.hidden).toBe(false);
    expect(box.find('rw-obtn').some(b => b.title.includes('Needs a general'))).toBe(false);
    const mark = root.find('rw-army-gen')[0]!;
    expect(mark.innerHTML).toContain(iconFile('generals', g.type.id));
    a.general = -1;
    p.refresh();
    expect(mark.hidden).toBe(true);
    a.general = g.id;
    p.refresh();
    expect(mark.hidden).toBe(false);
    const orders = box.find('rw-obtn').map((b) => b.dataset.order);
    expect(orders).toContain('siege');
    expect(orders).toContain('conquer');
  });

  it('binds the general order keys either way (without a general the key says why)', () => {
    const w = world();
    const foot = [spawn(w, 'jp_yari_ashigaru', 60)];
    army(w, 0, foot);
    city(w, 1, 'York', 200, 200);
    const { selection } = panel(w, foot.map((s) => s.id));
    const toasts: string[] = [];
    selection.ui.onToast((t) => toasts.push(t));
    expect(selection.ui.runHotkey(ARMY_ORDER_KEYS.siege!, false)).toBe(true);
    expect(toasts).toContain('Needs a general');
  });

  it('shows for Caesar: a hero leads like a general', () => {
    const w = world();
    const foot = [spawn(w, 'ro_legionary', 60), spawn(w, 'ro_hastatus', 80)];
    const caesar = spawn(w, 'ro_caesar', 70, 50);
    const a = army(w, 0, [...foot, caesar]);
    expect(a.general).toBe(caesar.id);
    city(w, 1, 'York', 200, 200);
    const siege = ORDER_ENTRIES.find((e) => e.kind === 'siege')!;
    expect(orderEntryReason(w, a, siege)).not.toBe('Needs a general');
    const { root } = panel(w, foot.map((s) => s.id));
    expect(root.find('rw-army-gencmds')[0]!.hidden).toBe(false);
  });
});

describe("the general's own group", () => {
  function bar(w: World, ids: number[]): FakeEl {
    const root = new FakeEl('div');
    const selection = new Selection();
    const b = new SkillBar(asHtml(root), { world: w, selection, humanPlayer: 0, issue: () => {} });
    selection.select(ids);
    b.sync();
    return root;
  }

  it("Caesar: his four skills and his war cry, in one grid", () => {
    const w = world();
    const caesar = spawn(w, 'ro_caesar', 70);
    const root = bar(w, [caesar.id]);
    expect(root.find('rw-skills')[0]!.hidden).toBe(false);
    const boxes = root.find('rw-skill');
    // Five skill boxes and the war cry; Japan's Nagashino Volley box stays hidden for a Roman (round 10b).
    expect(boxes).toHaveLength(6);
    expect(boxes.filter((b) => b.shown)).toHaveLength(5);
    expect(root.find('rw-skills-grid')).toHaveLength(1);
  });

  it('a plain general: the four skills, no war cry', () => {
    const w = world();
    const legate = spawn(w, 'ro_legate', 70);
    const root = bar(w, [legate.id]);
    expect(root.find('rw-skills-head')[0]!.find('rw-bico')[0]!.innerHTML).toContain(iconFile('generals', legate.type.id));
    expect(root.find('rw-skill').filter((b) => b.shown)).toHaveLength(4);
    expect(root.find('rw-skill-cry')[0]!.hidden).toBe(true);
  });

  it('shows the four disabled skills without Auto switches for an army without a commander', () => {
    const w = world();
    const foot = [spawn(w, 'jp_yari_ashigaru', 60)];
    army(w, 0, foot);
    const root = bar(w, foot.map((s) => s.id));
    expect(root.find('rw-skills')[0]!.hidden).toBe(false);
    expect(root.find('rw-skillbtn').filter(b => b.shown && b.classList.contains('off'))).toHaveLength(4);
    expect(root.find('rw-skill-auto').filter(b => b.shown)).toHaveLength(0);
  });
});
