import { expect, it } from 'vitest';
import { Selection } from '../../src/input/Selection';
import { civilTypeId } from '../../src/sim/economy/skirmish';
import { econOf } from '../../src/sim/economy/state';
import { assignJob } from '../../src/sim/economy/work';
import type { Command } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { PausedProduction } from '../../src/ui/pausedProduction';
import { addBuilding, addCity, flat, FORT_PLAYERS } from '../sim/fortsHelpers';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { BuildingPanel } = await import('../../src/ui/BuildingPanel');

function setup() {
  const world = new World(flat(), { seed: 47, players: [{ ...FORT_PLAYERS[0]!, nation: 'mexica' }, FORT_PLAYERS[1]!] });
  const home = addCity(world, 0, 100, 100), other = addCity(world, 0, 300, 300);
  const farms = [home, other].map(c => addBuilding(world, 'farm', 0, c.id, c.x + 20, c.z));
  const staff = (i: number) => {
    const farm = farms[i]!;
    const worker = world.spawnSquad(0, civilTypeId('mexica', 'citizen'), farm, 0);
    assignJob(world, econOf(world), worker, farm, 'gather');
  };
  const root = new FakeEl('div');
  const selection = new Selection();
  const production = new PausedProduction(world, 0);
  const sent: Command[] = [], notes: string[] = [];
  const panel = new BuildingPanel(asHtml(root), {
    world, selection, humanPlayer: 0, production, issue: c => sent.push(c), toast: text => notes.push(text),
  });
  selection.selectBuilding(home.townHall);
  const part = (name: string) => root.find('rw-levy-' + name)[0]!;
  const click = (name: string) => part(name).dispatch('click');
  return { world, home, other, staff, selection, production, sent, notes, part, click, refresh: () => panel.refresh() };
}

it('previews the cost across cities, supports cancel and never confirms a stale farmer count', () => {
  const t = setup();
  t.refresh();
  expect(t.part('status').textContent).toContain('Gunpowder');
  expect(t.part('open')).toHaveProperty('disabled', true);
  t.world.player(0).age = 4;
  t.staff(0);
  t.refresh();
  expect(t.part('open')).toHaveProperty('disabled', true);
  t.staff(0);
  t.staff(1);
  t.refresh();
  expect(t.part('offer').textContent).toBe('−2 farmers · +1 squad');
  expect(t.part('total').textContent).toContain('+12 soldiers');
  t.click('open');
  t.click('open');
  expect(t.part('confirm').shown).toBe(true);
  expect(t.part('status').textContent).toContain('Permanent');
  t.click('cancel');
  expect(t.part('confirm').shown).toBe(false);
  t.click('open');
  t.staff(1);
  t.click('confirm');
  expect(t.sent).toHaveLength(0);
  expect(t.notes).toHaveLength(1);
  expect(t.part('offer').textContent).toBe('−4 farmers · +2 squads');
  expect(t.part('total').textContent).toContain('+24 soldiers');
});

it('reserves a confirmed levy at every hall while paused and disables it after use', () => {
  const t = setup();
  t.world.player(0).age = 4;
  t.staff(0);
  t.staff(0);
  t.refresh();
  t.click('open');
  t.click('confirm');
  t.click('confirm');
  expect(t.sent).toEqual([{ kind: 'mexicaLevy', player: 0, building: t.home.townHall, eligible: 2 }]);
  expect(t.production.update(t.sent)).toBe(true);
  t.selection.selectBuilding(t.other.townHall);
  t.refresh();
  expect(t.part('status').textContent).toBe('Queued');
  expect(t.part('open')).toHaveProperty('disabled', true);
  expect(t.world.player(0).levyUsed).toBeFalsy();
  t.production.clear();
  t.world.issue(t.sent[0]!);
  t.world.step();
  t.refresh();
  expect(t.part('status').textContent).toBe('Levy used');
  expect(t.part('offer').shown).toBe(false);
  t.click('open');
  t.click('confirm');
  expect(t.sent).toHaveLength(1);
});
