import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import type { NationId } from '../../src/data/nations';
import { Selection } from '../../src/input/Selection';
import { ToolMode } from '../../src/input/ToolMode';
import { CHARTERS } from '../../src/sim/cities/urban';
import type { Command } from '../../src/sim/types';
import { building, city, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { BuildingPanel } = await import('../../src/ui/BuildingPanel');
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
