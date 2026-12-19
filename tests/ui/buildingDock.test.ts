import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import type { NationId } from '../../src/data/nations';
import { Selection } from '../../src/input/Selection';
import { ToolMode } from '../../src/input/ToolMode';
import { CHARTERS } from '../../src/sim/cities/urban';
import { applyFortCommand, upgradeOffer } from '../../src/sim/forts';
import { PausedProduction } from '../../src/ui/pausedProduction';
import type { Command } from '../../src/sim/types';
import { building, city, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { BuildingPanel } = await import('../../src/ui/BuildingPanel');
const { BuildMenu, BUILD_KEYS } = await import('../../src/ui/BuildMenu');
const { DefenseMenu } = await import('../../src/ui/DefenseMenu');

function dock(nation: NationId, type: BuildingTypeId) {
  const w = world();
  w.players[0] = { ...w.players[0]!, nation };
  const c = city(w, 0, 'Capital', 140, 140, true);
  const ps = w.player(0);
  ps.age = 3;
  ps.capital = c.id;
  ps.resources.timber = ps.resources.wealth = ps.resources.stone = 500;
  const b = type === 'town_hall' ? w.getBuilding(c.townHall)! : building(w, type, 0, c.id);
  const root = new FakeEl('div');
  const selection = new Selection();
  const sent: Command[] = [];
  const deps = { world: w, selection, humanPlayer: 0, issue: (cmd: Command) => sent.push(cmd), toast: () => {} };
  const panel = new BuildingPanel(asHtml(root), deps);
  selection.selectBuilding(b.id);
  panel.refresh();
  const choice = (id: string) => root.find('rw-tradition-action').find(el => el.dataset.tradition === id)!;
  return { w, b, root, selection, panel, deps, sent, choice };
}

describe('building dock', () => {
  it('keeps the five wagon orders at the Great Tent and out of the villager palette and its hotkeys', () => {
    const {w,root,b,sent,choice} = dock('mongols','town_hall');
    const selection = new Selection();
    const menu = new BuildMenu(asHtml(root),{world:w,selection,player:0});
    menu.setShown(true);
    const tiles = root.find('rw-bbtn').map(t=>t.dataset.building);
    expect(tiles).toContain('stable');
    expect(root.find('rw-tradition-hint')[0]!.textContent).toContain('Great Tent');
    for (const type of ['forge','market','university','temple','library'] as const) {
      expect(tiles).not.toContain(type);
      const key = BUILD_KEYS.get(type);
      if (key) expect(selection.ui.runHotkey(key,false)).toBe(false);
      expect(selection.ui.placing).toBeNull();
      expect(choice('mo_dispatch_'+type)).toBeDefined();
    }
    w.getCity(b.city)!.fortLayout = 'squareFort';
    selection.ui.setBuildMenu(true,b.city);
    menu.setShown(true);
    expect(root.find('rw-bbtn').map(t=>t.dataset.building)).toEqual(['house','farm','barracks','stable','siege_works']);
    menu.setShown(false);
    choice('mo_dispatch_market').dispatch('click');
    expect(sent).toContainEqual({kind:'tradition',player:0,building:b.id,choice:'mo_dispatch_market'});
  });

  it('shows the actual tower weapons, reserves a paused upgrade once and refreshes the same-era offer', () => {
    const { w, b, root, deps, selection, sent, panel } = dock('japan', 'town_hall');
    const c = w.getCity(b.city)!;
    c.fortLayout = 'tight';
    c.fortEra = 2;
    const tower = building(w, 'tower', 0, c.id);
    tower.fort = { ring: 1, layout: 'tight', era: 2, material: 'stone', buildTime: 32, paid: { stone: 45 }, weapon: null, height: 11 };
    const production = new PausedProduction(w, 0);
    const menu = new DefenseMenu(asHtml(root), { ...deps, production });
    selection.ui.setDefenseMenu('fortify', c.id);
    menu.sync();
    const upgrade = () => root.find('rw-upwalls')[0]!;
    const preview = () => root.find('rw-defense-reading')[0]!.textContent;
    expect(upgrade().find('rw-ibtn-ico')[0]!.innerHTML).toContain('upgradeWalls');
    expect(upgrade().parent!.find('rw-command-caption')[0]!.textContent).toBe('Upgrade walls');
    expect(preview()).toContain('Arrows reach 48 m');
    const price = upgradeOffer(w, c.id)!.cost.stone!;
    upgrade().dispatch('click');
    production.update(sent);
    menu.refresh(0.3);
    upgrade().dispatch('click');
    expect(sent).toEqual([{ kind: 'upgradeWalls', player: 0, city: c.id }]);
    expect(production.queues.player(0).resources.stone).toBe(w.player(0).resources.stone - price);
    expect(upgrade().classList.contains('off')).toBe(true);
    applyFortCommand(w, sent[0]!);
    production.clear();
    menu.refresh(0.3);
    expect(upgrade().classList.contains('off')).toBe(true);
    w.player(0).age = 4;
    menu.refresh(0.3);
    expect(upgrade().classList.contains('off')).toBe(false);
    expect(preview()).toContain('Guns reach 38 m');
    selection.selectBuilding(tower.id);
    panel.refresh();
    expect(root.find('rw-binfo')[0]!.textContent).toContain('Medieval');
    expect(root.find('rw-binfo')[0]!.textContent).toContain('Arrows (48 m)');
    applyFortCommand(w, sent[0]!);
    panel.refresh();
    expect(root.find('rw-binfo')[0]!.textContent).toContain('Gunpowder');
    expect(root.find('rw-binfo')[0]!.textContent).toContain('Guns (38 m)');
  });

  it('keeps Cancel and hides the builder button on automatic Cityfort sites only', () => {
    const { b, root, panel, sent } = dock('kievan_rus', 'barracks');
    b.state = 'site';
    b.municipal = 'cityfort';
    panel.refresh();
    expect(root.textContent).toContain('Automatic construction');
    expect(root.textContent).not.toContain('Needs builders');
    expect(root.find('rw-workers')[0]!.find('rw-sbtn-sm')).toHaveLength(0);
    root.find('rw-cancel-site')[0]!.dispatch('click');
    expect(sent).toEqual([{ kind: 'cancelSite', player: 0, building: b.id }]);

    const rural = dock('kievan_rus', 'stable');
    rural.b.state = 'site';
    rural.panel.refresh();
    expect(rural.root.find('rw-workers')[0]!.find('rw-sbtn-sm')).toHaveLength(1);
    expect(rural.root.textContent).toContain('Needs builders');
  });

  it('shows every charter, training and city command while keeping traps and wall options in separate trays', () => {
    const { root, deps, panel, selection } = dock('byzantines', 'town_hall');
    const defense = new DefenseMenu(asHtml(root), deps);
    expect(root.find('rw-charters')[0]!.find('rw-ptile')).toHaveLength(Object.keys(CHARTERS).length);
    expect(root.find('rw-defense-actions')[0]!.find('rw-ptile').filter(b => b.shown)).toHaveLength(4);
    expect(root.find('rw-agebtn')[0]!.shown).toBe(true);
    expect(root.find('rw-tbtn')[0]!.shown).toBe(true);
    expect(root.find('rw-defmenu')[0]!.hidden).toBe(true);
    const launchers = root.find('rw-defense-opener').map(group => group.find('rw-defbtn')[0]!);
    expect(launchers.map(btn => btn.getAttribute('aria-label'))).toEqual(['Fortify', 'Traps']);
    launchers[1]!.dispatch('click');
    defense.sync();
    panel.refresh();
    expect(launchers[1]!.getAttribute('aria-expanded')).toBe('true');
    expect(root.find('rw-trap-group')).toHaveLength(3);
    const trap = root.find('rw-trapbtn')[1]!;
    trap.dispatch('mouseenter');
    expect(root.find('rw-defense-reading')[0]!.textContent).toContain(trap.getAttribute('aria-label'));
    launchers[0]!.dispatch('click');
    defense.sync();
    expect(root.find('rw-trapbtn')).toHaveLength(0);
    expect(selection.ui.defenseMenu).toBe('fortify');
    expect(root.find('rw-charters')[0]!.shown).toBe(true);
    selection.clear();
    defense.sync();
    expect(root.find('rw-defmenu')[0]!.hidden).toBe(true);
  });

  it('places a rally flag from the map or minimap, then leaves placement mode', () => {
    const { root, selection, b, deps, sent } = dock('japan', 'town_hall');
    const tool = new ToolMode({
      ...deps, player: 0, overlay: asHtml(root), camera: { yaw: 0 } as never,
      squadAt: () => null, buildingAt: () => null, attackMoveAt: () => {},
    });
    const flag = root.find('rw-rally-btn')[0]!;
    flag.dispatch('click');
    tool.press({x: 10, z: 20});
    tool.release(5, 6, {x: 10, z: 20});
    expect(selection.ui.tool).toBeNull();
    flag.dispatch('click');
    tool.sync();
    expect(tool.pickPoint(30, 40, 0)).toBe(true);
    expect(selection.ui.tool).toBeNull();
    expect(sent).toEqual([
      { kind: 'setRally', player: 0, building: b.id, x: 10, z: 20 },
      { kind: 'setRally', player: 0, building: b.id, x: 30, z: 40 },
    ]);
  });

  it('routes distinct porcelain buttons to each manufacture choice', () => {
    const { choice, sent, b } = dock('chinese', 'market');
    for (const [mode, icon] of [['use', 'porcelainDomestic'], ['sell', 'porcelainExport']] as const) {
      const id = 'cn_porcelain_' + mode;
      const button = choice(id);
      expect(button.find('rw-ibtn-ico')[0]!.innerHTML).toContain(icon);
      expect(button.find('rw-command-caption')).toHaveLength(0);
      const caption = button.parent!.find('rw-command-caption')[0]!;
      expect(caption.textContent).toContain(mode === 'use' ? 'Domestic' : 'Export');
      expect(caption.textContent).toContain(mode === 'use' ? 'food' : 'wealth');
      button.dispatch('click');
      expect(sent.at(-1)).toEqual({ kind: 'tradition', player: 0, building: b.id, choice: id });
    }
  });

  it('shows all prefect, ministry, and printing choices in the same view', () => {
    const { root, panel, b, choice } = dock('chinese', 'university');
    b.legacy = { cnMode: 1 };
    b.additions = ['cn_print', 'cn_ministry_war'];
    panel.refresh();
    const ministries = root.find('rw-ministries')[0]!.find('rw-tradition-action');
    expect(root.find('rw-prefects')[0]!.find('rw-district-btn')).toHaveLength(3);
    expect(ministries).toHaveLength(5);
    expect(new Set(ministries.map(btn => btn.find('rw-ibtn-ico')[0]!.innerHTML)).size).toBe(5);
    expect(choice('cn_ministry_war').getAttribute('aria-pressed')).toBe('true');
    expect(root.find('rw-workshop')[0]!.find('rw-tradition-action')).toHaveLength(3);
  });

  it('uses the New Fire painting when the Great Pyramid reaches its final tier', () => {
    const { b, panel, choice } = dock('mexica', 'temple');
    b.service = 'mx_pyramid';
    b.additions = ['mx_stage2', 'mx_stage3', 'mx_stage4', 'mx_stage5'];
    panel.refresh();
    expect(choice('mx_fire').find('rw-ibtn-ico')[0]!.innerHTML).toContain('newFire');
  });
});
