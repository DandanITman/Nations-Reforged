// Compact building panel in a small fake DOM (docs/TECH.md section 32): the Town Hall's tiles keep the
// classes and hidden names the tutorial matches, and the Market shows Buy and Sell for every good.

import { describe, expect, it } from 'vitest';
import { TRADE_GOODS } from '../../src/data/market';
import { RESOURCE_NAMES } from '../../src/data/resources';
import { UNIT_TYPES } from '../../src/data/units';
import { Selection } from '../../src/input/Selection';
import type { World } from '../../src/sim/World';
import { building, city, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { BuildingPanel } = await import('../../src/ui/BuildingPanel');

function openPanel(w: World, id: number) {
  const root = new FakeEl('div');
  const selection = new Selection();
  const p = new BuildingPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: () => {}, toast: () => {} });
  selection.selectBuilding(id);
  p.sync();
  p.refresh();
  return { root, panel: p };
}

const panel = (w: World, id: number): FakeEl => openPanel(w, id).root;
const texts = (root: FakeEl, cls: string): string[] => root.find(cls).map((e) => e.textContent);

describe('compact building panel', () => {
  it('gives an own Town Hall icon tiles the tutorial still finds by text', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const { root, panel } = openPanel(w, c.townHall);
    const panelEl = root.find('rw-bldpanel')[0]!;
    expect(panelEl).toBeDefined();
    expect(panelEl.hidden).toBe(false);
    expect(texts(root, 'rw-farmbtn').some((t) => t.includes('Auto Farms'))).toBe(true);
    expect(root.find('rw-farmbtn')[0]!.title).toContain('idle citizens');
    w.player(0).governor = 'off';
    panel.refresh();
    expect(root.find('rw-farmbtn')[0]!.title).toContain('Assign a citizen');
    const def = texts(root, 'rw-defbtn');
    expect(def.some((t) => t.includes('Fortify'))).toBe(true);
    expect(def.some((t) => t.includes('Traps'))).toBe(true);
    const citizen = UNIT_TYPES.find((u) => u.nation === 'japan' && u.role === 'citizen')!.name;
    expect(texts(root, 'rw-tbtn').some((t) => t.includes(citizen))).toBe(true);
    expect(root.find('rw-bellbtn')).toHaveLength(1);
    // Every tile is a compact icon tile with its name hidden, and its cost is in the tooltip.
    for (const t of root.find('rw-ptile')) expect(t.find('rw-sr').length).toBeGreaterThan(0);
    const train = root.find('rw-tbtn')[0]!;
    expect(train.title).toMatch(/population/);
    // The bell tooltip says how many arrows the hall shoots.
    expect(root.find('rw-bellbtn')[0]!.title).toMatch(/arrow/);
  });

  it('updates a selected farm as builders are assigned, arrive and leave', () => {
    const w = world();
    const farm = building(w, 'farm', 0, city(w, 0, 'Edo', 60, 60).id, 85, 85);
    farm.state = 'site';
    const { root, panel } = openPanel(w, farm.id);
    const info = root.find('rw-binfo')[0]!;
    expect(texts(info, 'rw-binfo-key')).toContain('Needs builders');
    expect(info.find('rw-warnrow')).toHaveLength(1);
    for (const label of ['Builder on the way', 'Builders on the way']) {
      const sq = w.spawnSquad(0, 'jp_citizen', { x: 70, z: 70 }, 0);
      sq.job = { kind: 'build', building: farm.id };
      farm.workers.push(sq.id);
      panel.refresh();
      expect(texts(info, 'rw-binfo-key')).toContain(label);
      expect(info.find('rw-warnrow')).toHaveLength(0);
    }
    farm.progress = 15;
    panel.refresh();
    expect(texts(info, 'rw-binfo-key')).toContain('Under construction');
    farm.workers.length = 0;
    panel.refresh();
    expect(texts(info, 'rw-binfo-key')).toContain('Needs builders');
    expect(texts(info, 'rw-binfo-val')).toContain('50%');
  });

  it('keeps enemy sites and self-building camps free of citizen prompts', () => {
    const w = world();
    const enemy = building(w, 'farm', 1, -1);
    const camp = building(w, 'siege_camp', 0, -1);
    enemy.state = camp.state = 'site';
    expect(texts(panel(w, enemy.id), 'rw-binfo-key')).toContain('Being built');
    expect(texts(panel(w, camp.id), 'rw-binfo-key')).toContain('Under construction');
  });

  it('gives a Market a Buy and a Sell button for every good', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const m = building(w, 'market', 0, c.id, 80, 80);
    const root = panel(w, m.id);
    const buy = texts(root, 'rw-mbuy');
    const sell = texts(root, 'rw-msell');
    expect(buy).toHaveLength(TRADE_GOODS.length);
    expect(sell).toHaveLength(TRADE_GOODS.length);
    for (const g of TRADE_GOODS) {
      expect(buy.some((t) => t.includes(`Buy ${RESOURCE_NAMES[g]}`))).toBe(true);
      expect(sell.some((t) => t.includes(`Sell ${RESOURCE_NAMES[g]}`))).toBe(true);
    }
    // The price shows on the button and in its tooltip.
    const b = root.find('rw-mbuy')[0]!;
    expect(b.find('rw-mbtn-price')[0]!.textContent).toMatch(/^\d+$/);
    expect(b.title).toMatch(/Wealth/);
  });
});
