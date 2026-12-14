// Play-test round 12: the army panel's aura line (amber while squads stand outside it) and the skill
// buttons noting the hovered skill for the ground ring.

import { describe, expect, it } from 'vitest';
import { GENERAL_AURA } from '../../src/data/armies';
import { Selection } from '../../src/input/Selection';
import { auraHover } from '../../src/ui/generalAura';
import { army, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { ArmyPanel } = await import('../../src/ui/ArmyPanel');
const { SkillBar } = await import('../../src/ui/SkillBar');

const R = GENERAL_AURA.radius;

describe('army panel aura line', () => {
  it('shows the in-range count, turns amber when squads are out, and hides without a general', () => {
    const w = world();
    const general = w.spawnSquad(0, 'jp_taisho', { x: 100, z: 100 }, 0);
    const near = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100 + R * 0.5, z: 100 }, 0);
    const far = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100 + R * 2, z: 100 }, 0);
    const a = army(w, 0, [general, near, far]);
    const root = new FakeEl('div');
    const selection = new Selection();
    const p = new ArmyPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: () => {} });
    selection.select([near.id]);
    p.sync();
    p.refresh();
    const line = root.find('rw-army-aura')[0]!;
    expect(line.hidden).toBe(false);
    expect(line.textContent).toBe(`Aura ${R} m: 1/2 in range`);
    expect(line.classList.contains('rw-army-aura-out')).toBe(true);
    // Bring the far squad in.
    far.anchor.x = 100 + R * 0.3;
    p.refresh();
    expect(line.textContent).toBe(`Aura ${R} m: 2/2 in range`);
    expect(line.classList.contains('rw-army-aura-out')).toBe(false);
    // No general: no line.
    a.general = -1;
    p.refresh();
    expect(line.hidden).toBe(true);
  });
});

describe('skill button hover', () => {
  it('notes the hovered skill for the ring and clears it on leave', () => {
    const w = world();
    const general = w.spawnSquad(0, 'jp_taisho', { x: 100, z: 100 }, 0);
    army(w, 0, [general]);
    const root = new FakeEl('div');
    const selection = new Selection();
    const bar = new SkillBar(asHtml(root), { world: w, selection, humanPlayer: 0, issue: () => {} });
    selection.select([general.id]);
    bar.sync();
    const btn = root.find('rw-skillbtn')[0]!;
    btn.dispatch('pointerenter');
    expect(auraHover(selection)).toBe('rally');
    btn.dispatch('pointerleave');
    expect(auraHover(selection)).toBeNull();
    // A selection change that swaps the bar drops a hover left behind.
    btn.dispatch('pointerenter');
    selection.select([]);
    bar.sync();
    expect(auraHover(selection)).toBeNull();
  });
});
