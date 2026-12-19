// The compact HUD in a small fake DOM (docs/TECH.md section 32): icon order buttons that keep their hidden
// names, squad tiles that never grow past MAX_TILES, the stance row only for soldiers, and the army panel's
// doctrine and Reinforce switches.

import { describe, expect, it } from 'vitest';
import { Selection } from '../../src/input/Selection';
import type { Command, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { ORDER_ENTRIES } from '../../src/ui/armyText';
import { healthTone, tileTip } from '../../src/ui/squadStatus';
import { army, city, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { OrderMenu } = await import('../../src/ui/OrderMenu');
const { SelectionPanel, MAX_TILES } = await import('../../src/ui/SelectionPanel');
const { ArmyPanel } = await import('../../src/ui/ArmyPanel');
const { BuildMenu, BUILD_ORDER, BUILD_KEYS } = await import('../../src/ui/BuildMenu');

describe('villager build palette', () => {
  it('removes age locks when buildings and wonders unlock, even while resources are missing', () => {
    const parent = new FakeEl('div');
    const selection = new Selection();
    const w = world();
    city(w, 0, 'Edo', 60, 60, true);
    const ps = w.player(0);
    for (const r of Object.keys(ps.resources) as (keyof typeof ps.resources)[]) ps.resources[r] = 0;
    const menu = new BuildMenu(asHtml(parent), { world: w, selection, player: 0 });
    menu.setShown(true);
    const stable = parent.find('rw-bbtn').find(t => t.dataset.building === 'stable')!;
    const barracks = parent.find('rw-bbtn').find(t => t.dataset.building === 'barracks')!;
    const great = parent.find('rw-great')[0]!;
    expect(stable.classList.contains('rw-age-locked')).toBe(true);
    expect(great.classList.contains('rw-age-locked')).toBe(true);
    expect(barracks.classList.contains('off')).toBe(true);
    expect(barracks.classList.contains('rw-age-locked')).toBe(false);

    ps.age = 2;
    menu.refresh();
    expect(stable.classList.contains('rw-age-locked')).toBe(false);
    expect(stable.classList.contains('off')).toBe(true);
    expect(stable.title).toMatch(/Need \d+ more /);
    stable.dispatch('click');
    expect(selection.ui.placing).toBeNull();

    ps.age = 3;
    menu.refresh();
    expect(great.classList.contains('rw-age-locked')).toBe(false);
    expect(great.classList.contains('off')).toBe(true);

    ps.resources.timber = 1000;
    ps.resources.wealth = 1000;
    menu.refresh();
    expect(stable.classList.contains('off')).toBe(false);
    expect(stable.classList.contains('rw-age-locked')).toBe(false);
    stable.dispatch('click');
    expect(selection.ui.placing).toBe('stable');
  });

  it('keeps all buildings one click away, shows costs on hover and retains the original keys', () => {
    const parent = new FakeEl('div');
    const selection = new Selection();
    const w = world();
    const menu = new BuildMenu(asHtml(parent), { world: w, selection, player: 0 });
    menu.setShown(true);
    const tiles = parent.find('rw-bbtn');
    for (const type of BUILD_ORDER) {
      expect(tiles.filter(t => t.dataset.building === type)).toHaveLength(1);
    }
    expect(parent.find('rw-sigbtn')).toHaveLength(1);
    expect(parent.find('rw-build-tiles').every(g => g.children.length <= 6)).toBe(true);
    const farm = tiles.find(t => t.dataset.building === 'farm')!;
    farm.dispatch('pointerenter');
    expect(parent.find('rw-build-chosen')[0]!.textContent).toBe('Farm');
    expect(parent.find('rw-build-price')[0]!.find('rw-cost-part').length).toBeGreaterThan(0);
    expect(parent.find('rw-build-note')[0]!.textContent).toMatch(/farm slots/i);
    farm.dispatch('click');
    expect(selection.ui.placing).toBeNull();
    parent.find('rw-build-grid')[0]!.dispatch('pointerleave');
    expect(parent.find('rw-build-detail')[0]!.hidden).toBe(true);
    w.player(0).resources.timber = 1000;
    expect(selection.ui.runHotkey('Backquote', false)).toBe(false);
    expect(selection.ui.runHotkey('Backquote', true)).toBe(true);
    expect(selection.ui.placing).toBe('house');
    selection.ui.setPlacing(null);
    expect(selection.ui.runHotkey(BUILD_KEYS.get('woodcutter')!, false)).toBe(true);
    expect(selection.ui.placing).toBe('woodcutter');
    menu.setShown(false);
    expect(selection.ui.runHotkey(BUILD_KEYS.get('woodcutter')!, false)).toBe(false);
  });
});

function squads(w: World, owner: number, typeId: string, n: number): Squad[] {
  const out: Squad[] = [];
  for (let i = 0; i < n; i++) out.push(w.spawnSquad(owner, typeId, { x: 40 + (i % 10) * 12, z: 40 + Math.floor(i / 10) * 12 }, 0));
  return out;
}

function selectionPanel(w: World, ids: number[]): { root: FakeEl; selection: Selection } {
  const root = new FakeEl('div');
  const selection = new Selection();
  const p = new SelectionPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: () => {} });
  selection.select(ids);
  p.sync();
  return { root, selection };
}

describe('order menu', () => {
  it('has one icon button per entry, its name hidden, the general orders starred', () => {
    const w = world();
    const menu = new OrderMenu({ world: w, selection: new Selection(), player: 0, issue: () => {} });
    const root = menu.root as unknown as FakeEl;
    const buttons = root.find('rw-obtn');
    expect(buttons).toHaveLength(ORDER_ENTRIES.length);
    expect(root.find('rw-orow')).toHaveLength(2);
    const names = buttons.map((b) => b.find('rw-obtn-name')[0]!.textContent).sort();
    expect(names).toEqual(ORDER_ENTRIES.map((e) => e.name).sort());
    for (const b of buttons) {
      expect(b.dataset.order).toBeTruthy();
      expect(b.find('rw-obtn-name')[0]!.className).toContain('rw-sr');
      const entry = ORDER_ENTRIES.find((e) => e.name === b.find('rw-obtn-name')[0]!.textContent)!;
      expect(b.find('rw-obtn-gen').length > 0).toBe(entry.needsGeneral);
    }
  });
});

describe('squad tiles', () => {
  it('show own squads and an enemy squad, the stance row only with soldiers', () => {
    const w = world();
    const own = squads(w, 0, 'jp_yari_ashigaru', 3);
    const foe = squads(w, 1, 'en_man_at_arms', 1);
    const { root } = selectionPanel(w, [...own, ...foe].map((s) => s.id));
    const tiles = root.find('rw-tile');
    expect(tiles).toHaveLength(4);
    expect(tiles.filter((t) => t.className.includes('rw-enemy'))).toHaveLength(1);
    expect(root.find('rw-stance')[0]!.hidden).toBe(false);
    expect(root.find('rw-build-btn')[0]!.hidden).toBe(true);
    expect(root.find('rw-sel-head')[0]!.textContent).toBe('3 squads, 48 soldiers, 1 enemy');
  });

  it('fold past MAX_TILES into a "+N" tile', () => {
    const w = world();
    const own = squads(w, 0, 'jp_yari_ashigaru', MAX_TILES + 4);
    const { root } = selectionPanel(w, own.map((s) => s.id));
    const tiles = root.find('rw-tile');
    expect(tiles).toHaveLength(MAX_TILES + 1);
    expect(tiles[tiles.length - 1]!.textContent).toBe('+4');
  });

  it('give citizens the Build button and no stance row', () => {
    const w = world();
    const citizens = squads(w, 0, 'jp_citizen', 2);
    const { root } = selectionPanel(w, citizens.map((s) => s.id));
    expect(root.find('rw-build-btn')[0]!.hidden).toBe(false);
    expect(root.find('rw-build-btn')[0]!.textContent).toContain('Build');
    expect(root.find('rw-stance')[0]!.hidden).toBe(true);
  });

  it('word the tile tooltip and colour the soldiers bar', () => {
    const w = world();
    const [sq] = squads(w, 0, 'jp_yari_ashigaru', 1);
    // Round 13: wounds are the squad's HP pool; a hurt squad has one wounded man.
    sq!.hurt = 10;
    const tip = tileTip(sq!, 'Japan', false, null);
    expect(tip).toContain(`${sq!.name}: ${sq!.type.name}, Japan`);
    expect(tip).toContain('1 wounded');
    expect(tip).toContain('Click: select only this squad');
    expect(tileTip(sq!, 'Japan', true, null)).not.toContain('Click');
    expect(healthTone(10, 12)).toBe('ok');
    expect(healthTone(6, 12)).toBe('mid');
    expect(healthTone(3, 12)).toBe('low');
  });
});

describe('army panel', () => {
  it('lights the doctrine and flips Reinforce', () => {
    const w = world();
    const own = squads(w, 0, 'jp_yari_ashigaru', 2);
    const a = army(w, 0, own);
    const sent: Command[] = [];
    const root = new FakeEl('div');
    const selection = new Selection();
    const p = new ArmyPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: (c) => sent.push(c) });
    selection.select(own.map((s) => s.id));
    p.sync();
    p.refresh();
    const doctrine = root.find('rw-doctrine-btn');
    expect(doctrine).toHaveLength(3);
    expect(doctrine.filter((b) => b.className.split(' ').includes('on')).map((b) => b.textContent)).toEqual(['Methodical']);
    root.find('rw-reinforce-btn')[0]!.dispatch('click');
    expect(sent).toEqual([{ kind: 'armySettings', player: 0, army: a.id, doctrine: null, reinforce: true, autoSkills: null }]);
  });
});
