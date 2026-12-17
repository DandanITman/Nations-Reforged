import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import { PROJECTS } from '../../src/data/districts';
import type { NationId } from '../../src/data/nations';
import { withNeutral } from '../../src/game/match';
import { setupSkirmish } from '../../src/game/skirmish';
import { Selection } from '../../src/input/Selection';
import { CITY_TIERS } from '../../src/sim/cities/urban';
import { econOf } from '../../src/sim/economy/state';
import { rebuildRoutes } from '../../src/sim/economy/trade';
import { setupObjectives } from '../../src/sim/objectives';
import type { Command } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { PausedProduction } from '../../src/ui/pausedProduction';
import { flat } from '../sim/fortsHelpers';
import { PLAYERS } from '../sim/helpers';
import { building } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { BuildingPanel } = await import('../../src/ui/BuildingPanel');
const { iconFile } = await import('../../src/ui/iconFiles');
const { resourceIcon } = await import('../../src/ui/icons');

function panel(nation: NationId, type: BuildingTypeId) {
  const players = withNeutral([{ ...PLAYERS[0]!, nation }, PLAYERS[1]!]);
  const w = new World(flat(640), { players, seed: 31 });
  setupSkirmish(w);
  const ps = w.player(0);
  ps.age = 4;
  const c = w.getCity(ps.capital)!;
  const b = building(w, type, 0, c.id, c.x + 18, c.z);
  if (nation === 'persians') {
    setupObjectives(w);
    rebuildRoutes(w, econOf(w));
  }
  const root = new FakeEl('div');
  const selection = new Selection();
  const production = new PausedProduction(w, 0);
  const sent: Command[] = [];
  const p = new BuildingPanel(asHtml(root), {
    world: w, selection, humanPlayer: 0, production, issue: cmd => sent.push(cmd), toast: () => {},
  });
  selection.selectBuilding(b.id);
  p.refresh();
  const tile = () => root.find('rw-district-tile')[0]!;
  const button = () => tile().find('rw-district-btn')[0]!;
  const prices = () => tile().find('rw-cost-part').map(part => part.textContent);
  return { w, b, root, ps, sent, production, selection, tile, button, prices, refresh: () => p.refresh() };
}

describe('building projects', () => {
  it('reserves a paused extension once and replaces its price with a disabled Extended state', () => {
    const p = panel('haudenosaunee', 'house');
    p.ps.resources.timber = 100;
    p.refresh();
    p.button().dispatch('click');
    p.production.update(p.sent);
    p.refresh();
    p.button().dispatch('click');
    expect(p.sent).toHaveLength(1);
    expect(p.production.queues.player(0).resources.timber).toBe(45);
    expect(p.b.project).toBeUndefined();
    expect(p.tile().textContent).toContain('Queued');
    p.production.clear();
    p.b.project = {id:'extension', progress:7, time:20};
    p.refresh();
    expect(p.tile().textContent).toContain('13 s left');
    delete p.b.project;
    p.b.practice = 'extension';
    p.refresh();
    expect(p.tile().find('rw-project-status')[0]!.textContent).toBe('Extended');
    expect(p.tile().find('rw-cost')[0]!.hidden).toBe(true);
    expect(p.button().classList.contains('active')).toBe(false);
    expect(p.button().classList.contains('off')).toBe(true);
    expect(p.tile().classList.contains('rw-project-done')).toBe(true);
  });

  it('starts a map pick from the Town Hall or Lodge without immediately paying', () => {
    for (const type of ['woodcutter', 'town_hall'] as const) {
      const p = panel('haudenosaunee', type);
      p.ps.resources.food = 60;
      p.refresh();
      const button = p.root.find('rw-project-action').at(-1)!;
      button.dispatch('click');
      expect(p.selection.ui.tool).toEqual({kind:'plantForest', building:p.b.id});
      expect(p.sent).toHaveLength(0);
      button.dispatch('click');
      expect(p.selection.ui.tool).toBeNull();
    }
  });

  it('supplies a distinct painted icon for every district action and both Byzantine levels', () => {
    const projects = Object.values(PROJECTS).flatMap(nation => Object.values(nation).flat());
    const tiers = Object.keys(CITY_TIERS).flatMap(id => [id + '_1', id + '_2']);
    const ids = [...projects.map(p => p.id), ...tiers, 'sich', 'charter', 'agriculture', 'treasury', 'works'];
    const urls = ids.map(id => iconFile('districts', id));
    expect(urls).not.toContain(null);
    expect(new Set(urls).size).toBe(ids.length);
  });

  it('keeps the 45 and timber icon visible on an unaffordable trapline', () => {
    const p = panel('kievan_rus', 'woodcutter');
    p.ps.resources.timber = 44;
    p.refresh();
    expect(p.prices()).toEqual(['45']);
    expect(p.tile().find('rw-cost-ico')[0]!.innerHTML).toBe(resourceIcon('timber'));
    expect(p.button().classList.contains('off')).toBe(true);
    p.button().dispatch('click');
    expect(p.sent).toHaveLength(0);
    p.ps.resources.timber = 45;
    p.refresh();
    p.button().dispatch('click');
    expect(p.sent).toEqual([{ kind: 'districtProject', project: 'fur', player: 0, building: p.b.id }]);
  });

  it('reserves a tier once while paused, then updates the art, countdown and price', () => {
    const p = panel('byzantines', 'house');
    p.ps.resources.wealth = 150;
    p.refresh();
    expect(p.prices()).toEqual(['50','70','40']);
    const first = p.button().find('rw-ibtn-ico')[0]!.innerHTML;
    p.button().dispatch('click');
    p.production.update(p.sent);
    p.refresh();
    p.button().dispatch('click');
    expect(p.sent).toHaveLength(1);
    expect(p.production.queues.player(0).resources.wealth).toBe(110);
    expect(p.ps.resources.wealth).toBe(150);
    expect(p.tile().textContent).toContain('30 s left');
    p.production.clear();
    p.b.floor = 1;
    p.refresh();
    expect(p.prices()).toEqual(['80','160','100']);
    expect(p.button().find('rw-ibtn-ico')[0]!.innerHTML).not.toBe(first);
    p.b.floor = 2;
    p.refresh();
    expect(p.root.find('rw-district-btn')).toHaveLength(0);
  });

  it('orders trade from the named town tile and keeps inspection on the number', () => {
    const p = panel('persians', 'market');
    const button = p.root.find('rw-caravan')[1]!;
    const town = p.w.cities.filter(c => c.freeCity)[1]!;
    expect(button.textContent).toContain(town.name);
    expect(button.find('rw-caravan-icon')[0]!.innerHTML).toBe(resourceIcon(town.freeCity!.specialty));
    button.dispatch('click');
    expect(p.sent).toHaveLength(0);
    p.ps.resources.wealth = 100;
    p.refresh();
    button.dispatch('click');
    expect(p.sent[0]).toMatchObject({ kind: 'train', building: p.b.id, tradeTo: town.id, count: 1 });
    p.production.update(p.sent);
    p.refresh();
    expect(button.textContent).toContain('Queued');
    button.dispatch('click');
    expect(p.sent).toHaveLength(1);
    p.root.find('rw-trade-number')[1]!.dispatch('click');
    expect(p.w.getObjective(p.selection.objective)?.city).toBe(town.id);
  });

  it('reserves one idle caravan for one town while paused without moving it', () => {
    const p = panel('persians', 'market');
    const sq = p.w.spawnSquad(0, 'pe_caravan', { x: p.b.x + 8, z: p.b.z }, 0);
    p.refresh();
    const [first, second] = p.root.find('rw-caravan');
    expect(first!.textContent).toContain('Send');
    first!.dispatch('click');
    p.production.update(p.sent);
    p.refresh();
    expect(first!.textContent).toContain('Sending');
    expect(second!.textContent).toContain('Train');
    expect(sq.job).toBeNull();
    expect(p.production.queues.player(0).resources.wealth).toBe(0);
    expect(p.production.queues.getBuilding(p.b.id)!.queue).toHaveLength(0);
  });
});
