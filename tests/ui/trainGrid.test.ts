// The train and research grid of the building panel (play-test round 8, train-grid): tile data (age pips,
// key letter, colour class by kind, the greyed reason) and the tiles and queue strip a Barracks and a
// Library build in a small fake DOM.

import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import { getTech } from '../../src/data/techs';
import { UNIT_TYPES } from '../../src/data/units';
import { Selection } from '../../src/input/Selection';
import { keyLabel, PANEL_KEYS } from '../../src/input/UiState';
import type { Command } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { trainList } from '../../src/ui/trainList';
import { PausedProduction } from '../../src/ui/pausedProduction';
import {
  agePips,
  ageTileSpec,
  lineUpgradeSpec,
  PIP_DOTS_MAX,
  queuedCount,
  romanNumeral,
  techTileSpec,
  tileClass,
  trainBlockReason,
  trainTip,
  unitTileSpec,
} from '../../src/ui/trainGrid';
import { building, city, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { BuildingPanel, QUEUE_MAX } = await import('../../src/ui/BuildingPanel');

const unit = (id: string) => UNIT_TYPES.find((u) => u.id === id)!;

function panel(w: World, id: number, sent: Command[] = []): { root: FakeEl; refresh: () => void } {
  const root = new FakeEl('div');
  const selection = new Selection();
  const p = new BuildingPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: (c) => sent.push(c), toast: () => {} });
  selection.selectBuilding(id);
  p.sync();
  p.refresh();
  return { root, refresh: () => p.refresh() };
}

const kbdOf = (tile: FakeEl): FakeEl | undefined => tile.children.find((c) => c.tagName === 'KBD');
const has = (e: FakeEl, cls: string): boolean => e.className.split(' ').includes(cls);

/** A Japanese Barracks in the Ancient age: three line units, the musketeers later, the general, the shinobi later. */
function barracks(): { w: World; b: ReturnType<typeof building> } {
  const w = world();
  const ps = w.player(0);
  ps.age = 1;
  ps.lineUnit = { spear: 'jp_hoko_spear', shock: 'jp_bronze_sword', archers: 'jp_yumi_hunter' };
  ps.resources.food = 5000;
  ps.resources.timber = 5000;
  ps.resources.wealth = 5000;
  ps.resources.metal = 5000;
  const c = city(w, 0, 'Edo', 60, 60, true);
  const b = building(w, 'barracks', 0, c.id, 80, 80);
  return { w, b };
}

describe('train grid tile data', () => {
  it('shows an age as dots, and a later age as its numeral', () => {
    expect(agePips(1)).toEqual({ dots: 1, numeral: '' });
    expect(agePips(3)).toEqual({ dots: 3, numeral: '' });
    expect(agePips(PIP_DOTS_MAX)).toEqual({ dots: PIP_DOTS_MAX, numeral: '' });
    expect(agePips(7)).toEqual({ dots: 0, numeral: 'VII' });
    // Out of range ages clamp.
    expect(agePips(0)).toEqual({ dots: 1, numeral: '' });
    expect(romanNumeral(4)).toBe('IV');
  });

  it('colours units bronze and upgrades and research teal, with a gold rim and a lock', () => {
    const w = world();
    const ps = w.player(0);
    ps.age = 1;
    ps.lineUnit = { spear: 'jp_hoko_spear', shock: 'jp_bronze_sword', archers: 'jp_yumi_hunter' };
    const entries = trainList(ps, 'japan', BUILDINGS.barracks);
    const spear = entries.find((e) => e.type.id === 'jp_hoko_spear')!;
    const s = unitTileSpec(spear, 'KeyQ');
    expect(s).toEqual({ kind: 'unit', age: 1, unique: false, locked: false, key: 'KeyQ' });
    expect(tileClass(s)).toBe('bp-tile bp-unit');
    // The musketeers wait for the Gunpowder age: locked, four pips, no key.
    const gun = entries.find((e) => e.type.line === 'gunpowder')!;
    const g = unitTileSpec(gun, 'KeyW');
    expect(g.locked).toBe(true);
    expect(g.age).toBe(4);
    expect(g.key).toBe('');
    expect(tileClass(g)).toContain('bp-locked');
    // A unique unit gets the gold rim.
    const uniq = UNIT_TYPES.find((u) => u.unique)!;
    expect(tileClass(unitTileSpec({ type: uniq, unlock: 0, extra: true }, ''))).toContain('bp-unique');
    // Line upgrades, techs and the age-up are research tiles.
    expect(tileClass(lineUpgradeSpec(unit('jp_sakimori_guard'), ''))).toContain('bp-tech');
    const tech = getTech('military_2')!;
    const t = techTileSpec(tech, ps, 'KeyE');
    expect(t.kind).toBe('research');
    expect(t.age).toBe(Math.max(1, tech.minAge));
    expect(t.locked).toBe(ps.age < tech.minAge);
    expect(tileClass(t)).toMatch(/^bp-tile bp-tech/);
    expect(ageTileSpec(2, 'KeyR')).toEqual({ kind: 'research', age: 2, unique: false, locked: false, key: 'KeyR' });
  });

  it('says why a unit cannot be trained: the age, a full queue, the price', () => {
    const { w, b } = barracks();
    const spear = unit('jp_hoko_spear');
    expect(trainBlockReason(w, b, spear, 0, QUEUE_MAX)).toBe('');
    expect(trainBlockReason(w, b, unit('jp_teppo_ashigaru'), 4, QUEUE_MAX)).toBe('Needs the Gunpowder Age');
    for (let i = 0; i < QUEUE_MAX; i++) b.queue.push({ typeId: spear.id, progress: 0, time: 20, paid: {} });
    expect(trainBlockReason(w, b, spear, 0, QUEUE_MAX)).toBe('Queue is full');
    expect(queuedCount(b, spear.id)).toBe(QUEUE_MAX);
    expect(queuedCount(b, 'jp_bronze_sword')).toBe(0);
    b.queue.length = 0;
    const ps = w.player(0);
    for (const r of Object.keys(ps.resources) as (keyof typeof ps.resources)[]) ps.resources[r] = 0;
    expect(trainBlockReason(w, b, spear, 0, QUEUE_MAX)).toMatch(/^Need \d+ more /);
  });

  it('puts the price, time, population and age in the tooltip', () => {
    const w = world();
    const ps = w.player(0);
    const spear = unit('jp_hoko_spear');
    const tip = trainTip(spear, ps, 1, 5);
    expect(tip.split('\n')[0]).toMatch(new RegExp(`^${spear.name}: `));
    expect(tip).toContain(`${spear.pop} population. Ancient Age.`);
    expect(tip).toContain('Shift: 5');
    expect(tip).toContain('cavalry');
  });
});

describe('train grid in the building panel', () => {
  it('keeps unaffordable unit upgrades grey without a lock once their age is reached', () => {
    const { w, b } = barracks();
    const ps = w.player(0);
    ps.age = 2;
    for (const r of Object.keys(ps.resources) as (keyof typeof ps.resources)[]) ps.resources[r] = 0;
    const sent: Command[] = [];
    const { root, refresh } = panel(w, b.id, sent);
    const upgrades = root.find('rw-upbtn');
    expect(upgrades.length).toBeGreaterThan(0);
    for (const tile of upgrades) {
      expect(has(tile, 'off')).toBe(true);
      expect(has(tile, 'bp-locked')).toBe(false);
      expect(tile.find('bp-lock')).toHaveLength(0);
      expect(tile.title).toMatch(/Need \d+ more /);
    }
    const first = upgrades[0]!;
    expect(asHtml(first).ariaDisabled).toBe('true');
    first.dispatch('click');
    expect(sent).toHaveLength(0);
    for (const r of Object.keys(ps.resources) as (keyof typeof ps.resources)[]) ps.resources[r] = 5000;
    refresh();
    expect(asHtml(first).ariaDisabled).toBe('false');
    expect(has(first, 'off')).toBe(false);
    expect(first.find('bp-lock')).toHaveLength(0);
    first.dispatch('click');
    expect(sent[0]?.kind).toBe('upgradeLine');
  });

  it('removes a research age lock on age-up while keeping the unaffordable tile grey', () => {
    const w = world();
    const ps = w.player(0);
    ps.age = 1;
    for (const r of Object.keys(ps.resources) as (keyof typeof ps.resources)[]) ps.resources[r] = 0;
    const c = city(w, 0, 'Edo', 60, 60, true);
    const lib = building(w, 'library', 0, c.id, 80, 80);
    const { root, refresh } = panel(w, lib.id);
    const name = getTech('masonry')!.name;
    const findTile = (): FakeEl => root.find('rw-rbtn').find(t => t.textContent.includes(name))!;
    expect(has(findTile(), 'bp-locked')).toBe(true);
    expect(findTile().find('bp-lock')).toHaveLength(1);

    ps.age = getTech('masonry')!.minAge;
    refresh();
    const unlocked = findTile();
    expect(has(unlocked, 'off')).toBe(true);
    expect(has(unlocked, 'bp-locked')).toBe(false);
    expect(unlocked.find('bp-lock')).toHaveLength(0);
    expect(unlocked.title).toMatch(/Need \d+ more /);
  });

  it('builds bronze tiles with pips, the key letter, a lock, and no side column', () => {
    const { w, b } = barracks();
    const { root } = panel(w, b.id);
    const tiles = root.find('rw-tbtn');
    const entries = trainList(w.player(0), 'japan', BUILDINGS.barracks);
    expect(root.find('rw-binfo-head')[0]!.title).toMatch(/Train infantry.*\nRight click/);
    expect(tiles[0]!.title).toContain('cavalry');
    expect(tiles[1]!.title).toContain('spearmen and archers');
    expect(tiles).toHaveLength(entries.length);
    for (const t of tiles) {
      expect(has(t, 'bp-tile')).toBe(true);
      expect(has(t, 'bp-unit')).toBe(true);
    }
    // The first tile has one pip and the first panel key.
    expect(tiles[0]!.find('bp-pip')).toHaveLength(1);
    expect(kbdOf(tiles[0]!)!.textContent).toBe(keyLabel(PANEL_KEYS[0]!));
    // The musketeers' tile is locked: four pips, the padlock, no key, the age in the tooltip.
    const gi = entries.findIndex((e) => e.type.line === 'gunpowder');
    const gun = tiles[gi]!;
    expect(has(gun, 'bp-locked')).toBe(true);
    expect(gun.find('bp-pip')).toHaveLength(4);
    expect(gun.find('bp-lock')).toHaveLength(1);
    expect(kbdOf(gun)!.hidden).toBe(true);
    expect(gun.title).toContain('Needs the Gunpowder Age');
    expect(has(gun, 'off')).toBe(true);
    // The queue moved out of the side column.
    expect(root.find('rw-bside')[0]!.hidden).toBe(true);
    expect(root.find('bp-tqueue')).toHaveLength(1);
  });

  it('previews paused training, cancellation and repeat, then resumes exactly once', () => {
    const { w, b } = barracks();
    const root = new FakeEl('div');
    const selection = new Selection();
    const waiting: Command[] = [];
    const production = new PausedProduction(w, 0);
    const issue = (cmd: Command) => {
      w.issue(cmd);
      waiting.push(cmd);
      production.update(waiting);
    };
    const p = new BuildingPanel(asHtml(root), { world: w, selection, humanPlayer: 0, production, issue, toast: () => {} });
    w.recorder = [];
    const before = { ...w.player(0).resources };
    selection.selectBuilding(b.id);
    p.refresh();
    selection.ui.runHotkey(PANEL_KEYS[0]!, true);
    p.refresh();
    const spear = root.find('rw-tbtn')[0]!;
    expect(spear.find('bp-count')[0]!.textContent).toBe('5');
    expect(root.find('bp-qitem')).toHaveLength(5);
    expect(root.find('bp-qbar')[0]!.find('rw-pbar-fill')[0]!.style.width).toBe('0%');
    spear.dispatch('contextmenu');
    root.find('bp-qitem')[1]!.dispatch('click');
    p.refresh();
    expect(has(spear, 'repeat')).toBe(true);
    expect(spear.find('bp-count')[0]!.textContent).toBe('4');
    spear.dispatch('contextmenu');
    p.refresh();
    expect(has(spear, 'repeat')).toBe(false);
    expect(w.tick).toBe(0);
    expect(w.recorder).toEqual([]);
    expect(b.queue).toEqual([]);
    expect(w.player(0).resources).toEqual(before);
    const projected = production.queues.player(0).resources;
    expect(projected.food).toBe(before.food - 4 * unit('jp_hoko_spear').cost.food!);

    w.step();
    production.clear();
    p.refresh();
    expect(w.recorder).toHaveLength(waiting.length);
    expect(w.player(0).resources).toEqual(projected);
    expect(b.queue).toHaveLength(4);
    expect(b.queue[0]!.progress).toBeGreaterThan(0);
    expect(root.find('bp-qitem')).toHaveLength(4);
    expect(production.queues).toBe(w);
  });

  it('shares paused costs and line upgrades across buildings and refunds cancellations', () => {
    const { w, b } = barracks();
    const second = building(w, 'barracks', 0, b.city, 100, 80);
    w.player(0).age = 2;
    const before = { ...w.player(0).resources };
    const production = new PausedProduction(w, 0);
    const orders: Command[] = [];
    const selection = new Selection();
    const root = new FakeEl('div');
    const issue = (cmd: Command) => {
      orders.push(cmd);
      production.update(orders);
    };
    const p = new BuildingPanel(asHtml(root), { world: w, selection, humanPlayer: 0, production, issue, toast: () => {} });
    selection.selectBuilding(b.id);
    p.refresh();
    root.find('rw-upbtn')[0]!.dispatch('click');
    p.refresh();
    expect(root.find('bp-rqueue')[0]!.textContent).toContain('Sakimori');
    expect(b.research).toBeNull();
    expect(production.queues.player(0).resources.food).toBeLessThan(before.food);
    selection.selectBuilding(second.id);
    p.refresh();
    expect(root.find('rw-upbtn')[0]!.title).toContain('Upgrade in progress at another Barracks');
    selection.selectBuilding(b.id);
    p.refresh();
    root.find('bp-qbtn')[0]!.dispatch('click');
    p.refresh();
    expect(root.find('rw-research-now')).toHaveLength(0);
    expect(production.queues.player(0).resources).toEqual(before);
  });

  it('limits a paused batch to the affordable units across all buildings', () => {
    const { w, b } = barracks();
    const second = building(w, 'barracks', 0, b.city, 100, 80);
    const spear = unit('jp_hoko_spear');
    w.player(0).resources.food = 2 * spear.cost.food!;
    const production = new PausedProduction(w, 0);
    production.update([{ kind: 'train', player: 0, building: b.id, typeId: spear.id, count: 5 }]);
    expect(production.queues.getBuilding(b.id)!.queue).toHaveLength(2);
    expect(trainBlockReason(w, second, spear, 0, QUEUE_MAX, production.queues)).toMatch(/more Food/);
    expect(w.player(0).resources.food).toBe(2 * spear.cost.food!);
    expect(b.queue).toHaveLength(0);
  });

  it('previews construction and market transactions before later training without changing live prices', () => {
    const { w, b } = barracks();
    const c = w.getCity(b.city)!;
    c.farmSlots.push({ x: 50, z: 50, rot: 0, building: -1 });
    const market = building(w, 'market', 0, c.id, 100, 80);
    const ps = w.player(0);
    ps.resources.timber = 100;
    ps.resources.food = 200;
    const production = new PausedProduction(w, 0);
    const orders: Command[] = [
      { kind: 'autoFarms', player: 0, city: c.id },
      { kind: 'marketTrade', player: 0, building: market.id, resource: 'food', sell: true, lots: 1 },
      { kind: 'train', player: 0, building: b.id, typeId: 'jp_hoko_spear', count: 5 },
    ];
    production.update(orders);
    const projected = production.queues.player(0);
    expect(production.freeFields(c)).toBe(0);
    expect(production.queues.getBuilding(b.id)!.queue).toHaveLength(1);
    expect(projected.resources).toMatchObject({ timber: 10, food: 40 });
    expect(projected.market.food).toBeLessThan(ps.market.food);
    expect(ps.resources).toMatchObject({ timber: 100, food: 200 });
    production.clear();
    expect(production.freeFields(c)).toBe(1);
  });

  it('counts queued units on their tile and shows a compact queue with one bar', () => {
    const { w, b } = barracks();
    const sent: Command[] = [];
    const { root, refresh } = panel(w, b.id, sent);
    b.queue.push(
      { typeId: 'jp_hoko_spear', progress: 5, time: 20, paid: {} },
      { typeId: 'jp_hoko_spear', progress: 0, time: 20, paid: {} },
      { typeId: 'jp_bronze_sword', progress: 0, time: 20, paid: {} },
    );
    refresh();
    const tiles = root.find('rw-tbtn');
    const count = tiles[0]!.find('bp-count')[0]!;
    expect(count.hidden).toBe(false);
    expect(count.textContent).toBe('2');
    expect(tiles[2]!.find('bp-count')[0]!.hidden).toBe(true);
    const items = root.find('bp-qitem');
    expect(items).toHaveLength(3);
    expect(items[0]!.find('bp-qbar')).toHaveLength(1);
    expect(items[1]!.find('bp-qbar')).toHaveLength(0);
    expect(items[0]!.find('rw-pbar-fill')[0]!.style.width).toBe('25%');
    // Play-test round 15: the unit in training is a large card with its name and time left; the rest wait small.
    expect(has(items[0]!, 'bp-qnow')).toBe(true);
    expect(has(items[1]!, 'bp-qnow')).toBe(false);
    expect(items[0]!.find('bp-qname')[0]!.textContent).toBe(UNIT_TYPES.find((t) => t.id === 'jp_hoko_spear')!.name);
    expect(items[0]!.find('bp-qtime')[0]!.textContent).toBe('15 s');
    expect(items[1]!.find('bp-qtime')).toHaveLength(0);
    items[2]!.dispatch('click');
    expect(sent).toEqual([{ kind: 'cancelTrain', player: 0, building: b.id, index: 2 }]);
    // Right click still toggles repeat, and the tile shows the loop.
    tiles[0]!.dispatch('contextmenu');
    expect(sent[1]).toEqual({ kind: 'setRepeat', player: 0, building: b.id, typeId: 'jp_hoko_spear' });
    b.repeat = 'jp_hoko_spear';
    refresh();
    expect(has(tiles[0]!, 'repeat')).toBe(true);
    expect(tiles[0]!.find('rw-loop')[0]!.hidden).toBe(false);
  });

  it('keeps separate styling hooks for line upgrades and generals in the training grid', () => {
    const { w, b } = barracks();
    w.player(0).age = 2;
    const { root } = panel(w, b.id);
    const generals = root.find('bp-general');
    expect(generals).toHaveLength(1);
    expect(generals[0]!.textContent).toContain('Taisho');
    expect(has(generals[0]!, 'bp-unit')).toBe(true);
    const ups = root.find('rw-upbtn');
    expect(ups.length).toBeGreaterThan(0);
    for (const u of ups) {
      expect(has(u, 'bp-general')).toBe(false);
      expect(has(u, 'bp-tech')).toBe(true);
      // (Its key cap is set through querySelector('kbd'), which the fake DOM does not do.)
      expect(u.parent).toBe(root.find('bp-grid')[0]);
    }
  });

  it('gives a Library teal research tiles with their levels, and the Town Hall the age-up with the next age', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    // Play-test round 10: the age-up tile is on the Town Hall, teal, with the next age's pips.
    const hall = panel(w, c.townHall).root;
    const age = hall.find('rw-agebtn')[0]!;
    expect(has(age, 'bp-tech')).toBe(true);
    expect(age.find('bp-pip')).toHaveLength(w.player(0).age + 1);
    const lib = building(w, 'library', 0, c.id, 80, 80);
    lib.research = { id: 'military_1', progress: 10, time: 40, paid: {} };
    const { root } = panel(w, lib.id);
    for (const t of root.find('rw-rbtn')) expect(has(t, 'bp-tech')).toBe(true);
    expect(root.find('rw-agebtn')).toHaveLength(0);
    const level = root.find('rw-rbtn').find((t) => t.textContent.includes('Military 2'))!;
    expect(level.find('bp-count')[0]!.textContent).toBe('2');
    // The research queue is a strip beside the grid.
    expect(root.find('bp-rqueue')).toHaveLength(1);
    expect(root.find('rw-bside')[0]!.hidden).toBe(true);
  });
});
