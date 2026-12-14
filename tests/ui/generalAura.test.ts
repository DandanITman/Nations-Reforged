// Play-test round 12 ("general range should be visible in army"): the aura the selection stands for, the
// in-range count by the sim's rule, the army panel line and the hovered skill's radius.

import { describe, expect, it } from 'vitest';
import { GENERAL_AURA, GENERAL_SKILLS } from '../../src/data/armies';
import { Selection } from '../../src/input/Selection';
import { auraHover, auraLine, auraOutside, auraTitle, auraView, hoverRadius, selectedAura, setAuraHover } from '../../src/ui/generalAura';
import { army, world } from './armyFixtures';

const R = GENERAL_AURA.radius;

function setup() {
  const w = world();
  const general = w.spawnSquad(0, 'jp_taisho', { x: 100, z: 100 }, 0);
  const near = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100 + R * 0.4, z: 100 }, 0);
  const edge = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 + R * 0.8 }, 0);
  const far = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100 + R * 1.6, z: 100 }, 0);
  const a = army(w, 0, [general, near, edge, far]);
  return { w, a, general, near, edge, far };
}

describe('general aura view', () => {
  it('counts the field squads within the data radius of the general, the general left out', () => {
    const { w, a, general } = setup();
    const v = auraView(w, a)!;
    expect(v.general).toBe(general);
    expect(v.radius).toBe(R);
    expect(v.total).toBe(3);
    expect(v.inRange).toBe(2);
    expect(auraOutside(v)).toBe(1);
    expect(auraLine(v)).toBe(`Aura ${R} m: 2/3 in range`);
    expect(auraTitle(v)).toContain('2 of 3 squads in range. 1 outside');
  });

  it('measures from the general himself: he walks away and the count follows', () => {
    const { w, a, general } = setup();
    for (const so of general.soldiers) so.pos.x += R * 3;
    const v = auraView(w, a)!;
    expect(v.inRange).toBe(0);
    expect(auraOutside(v)).toBe(3);
  });

  it('leaves out sheltered squads, and a sheltered general has no aura', () => {
    const { w, a, general, near } = setup();
    near.garrison = 1;
    let v = auraView(w, a)!;
    expect(v.total).toBe(2);
    expect(v.inRange).toBe(1);
    general.garrison = 1;
    v = auraView(w, a)!;
    expect(v.sheltered).toBe(true);
    expect(v.inRange).toBe(0);
    expect(auraOutside(v)).toBe(0);
    expect(auraLine(v)).toBe(`Aura ${R} m: off, in shelter`);
  });

  it('is null for an army without a living general', () => {
    const { w, a, general } = setup();
    for (const so of general.soldiers) so.alive = false;
    expect(auraView(w, a)).toBeNull();
    a.general = -1;
    expect(auraView(w, a)).toBeNull();
  });

  it('shows for the general, the army or any of its squads, not for an enemy or a general in no army', () => {
    const { w, a, general, far } = setup();
    expect(selectedAura(w, [general.id], 0)?.army).toBe(a);
    expect(selectedAura(w, [far.id], 0)?.army).toBe(a);
    expect(selectedAura(w, a.squads, 0)?.army).toBe(a);
    expect(selectedAura(w, [], 0)).toBeNull();
    expect(selectedAura(w, [general.id], 1)).toBeNull();
    const loner = w.spawnSquad(0, 'jp_taisho', { x: 200, z: 200 }, 0);
    expect(selectedAura(w, [loner.id], 0)).toBeNull();
  });
});

describe('skill hover', () => {
  it('keeps a hovered skill per selection and swaps the radius only when it differs', () => {
    const { w, a } = setup();
    const v = auraView(w, a)!;
    const sel = new Selection();
    expect(auraHover(sel)).toBeNull();
    setAuraHover(sel, 'rally');
    expect(auraHover(sel)).toBe('rally');
    expect(auraHover(new Selection())).toBeNull();
    expect(hoverRadius(v, 'rally')).toBe(GENERAL_SKILLS.rally.radius === R ? 0 : GENERAL_SKILLS.rally.radius);
    // No radius (Forced March) or the aura's own radius: the aura ring stays.
    expect(hoverRadius(v, 'forcedMarch')).toBe(0);
    expect(hoverRadius(v, 'inspire')).toBe(GENERAL_SKILLS.inspire.radius === R ? 0 : GENERAL_SKILLS.inspire.radius);
    expect(hoverRadius(v, null)).toBe(0);
    setAuraHover(sel, null);
    expect(auraHover(sel)).toBeNull();
  });
});
