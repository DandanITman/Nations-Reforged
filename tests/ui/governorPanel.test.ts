import { describe, expect, it } from 'vitest';
import type { Command } from '../../src/sim/types';
import { civilTypeId } from '../../src/sim/economy';
import { PausedProduction } from '../../src/ui/pausedProduction';
import { building, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { GovernorPanel } = await import('../../src/ui/GovernorPanel');

function setup() {
  const w = world();
  const root = new FakeEl('div');
  const waiting: Command[] = [];
  const preview = new PausedProduction(w, 0);
  const panel = new GovernorPanel(asHtml(root), {
    player: 0, close() {},
    issue(cmd) {
      w.issue(cmd);
      waiting.push(cmd);
      preview.update(waiting);
    },
  });
  const refresh = () => panel.update(preview.queues.player(0), w);
  const click = (focus: string) => {
    root.find('rw-gov-focus').find(b => b.textContent === focus)!.dispatch('click');
    refresh();
  };
  const targets = () => root.find('rw-gov-val').map(e => e.textContent);
  panel.setOpen(true);
  refresh();
  return { w, root, refresh, click, targets, preview };
}

describe('Worker targets in the governor panel', () => {
  it('shows preset percentages immediately while paused and preserves the live state until resume', () => {
    const { w, root, click, targets, preview, refresh } = setup();
    expect(targets()).toEqual(Array(5).fill('20%'));
    click('Boom');
    expect(targets()).toEqual(['40%', '35%', '10%', '10%', '5%']);
    click('Military');
    expect(targets()).toEqual(['30%', '15%', '5%', '30%', '20%']);
    expect(root.find('rw-gov-note')[0]!.textContent).toContain('when play resumes');
    expect(w.player(0).governor).toBe('balanced');
    w.step();
    preview.clear();
    refresh();
    expect(root.find('rw-gov-note')[0]!.textContent).not.toContain('when play resumes');
    expect(w.player(0).governor).toBe('military');
    expect(targets()[3]).toBe('30%');
    click('Off');
    expect(root.find('rw-gov-range').every(e => (e as unknown as HTMLInputElement).disabled)).toBe(true);
  });

  it('redistributes all five targets during a drag, remembers Custom, and keeps scholars separate', () => {
    const { w, root, click, targets, refresh } = setup();
    const slider = Object.assign(root.find('rw-gov-range')[0]!, { value: '20', blur() {} });
    const drag = (value: string) => {
      slider.dispatch('pointerdown');
      slider.value = value;
      slider.dispatch('input');
      refresh();
      expect(targets().reduce((sum, pct) => sum + parseInt(pct), 0)).toBe(100);
      expect(targets()[0]).toBe(value + '%');
      slider.dispatch('change');
      refresh();
    };
    drag('100');
    expect(targets().slice(1)).toEqual(Array(4).fill('0%'));
    drag('36');
    const custom = ['36%', '16%', '16%', '16%', '16%'];
    expect(targets()).toEqual(custom);
    expect(w.player(0).weights.food).toBe(.2);
    const study = root.find('rw-gov-study')[0]!;
    study.checked = false;
    study.dispatch('change');
    click('Boom');
    click('Custom');
    expect(targets()).toEqual(custom);
    expect(study.checked).toBe(false);
    w.step();
    expect(w.player(0).weights).toMatchObject({ food: .36, knowledge: 0 });
  });

  it('shows assigned shares independently of the target, construction jobs and missing work sites', () => {
    const { w, root, refresh } = setup();
    const farm = building(w, 'farm', 0, 0);
    farm.resource = 'food';
    const mine = building(w, 'mine', 0, 0);
    mine.resource = 'metal';
    for (const b of [farm, farm, mine, null]) {
      const sq = w.spawnSquad(0, civilTypeId('japan', 'citizen'), { x: 90, z: 90 }, 0);
      sq.job = b ? { kind: 'gather', building: b.id } : { kind: 'build', building: farm.id };
    }
    refresh();
    expect(root.find('rw-gov-live').map(e => e.textContent)).toEqual(['2 (67%)', 'No site', 'No site', '1 (33%)', 'No site']);
    expect(root.find('rw-gov-totals')[0]!.textContent).toContain('3 gathering  ·  1 building');
  });
});
