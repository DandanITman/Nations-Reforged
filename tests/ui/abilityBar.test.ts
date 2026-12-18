// Squad ability buttons (play-test round 10b): shown in the squad bar for the abilities of the selected
// own squads, with the keys 0 and Shift + 0 that clash with nothing in the squad view (and are no group
// key); a click or the key uses the ability, a right click switches auto-cast.

import { describe, expect, it } from 'vitest';
import { ARMIES_BAR_KEYS, ARMY_ORDER_KEYS, ARMY_PANEL_KEYS, ORDER_KEY_CODES, SQUAD_BUTTON_KEYS, WAR_CRY_KEY } from '../../src/input/commandKeys';
import { Selection } from '../../src/input/Selection';
import { keyLabel, PANEL_KEYS, SHIFT_PREFIX, shiftKey } from '../../src/input/UiState';
import { digitOf, routeKey } from '../../src/input/hotkeys';
import type { Command, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { SKILL_KEYS } from '../../src/ui/SkillBar';
import { world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { SelectionPanel } = await import('../../src/ui/SelectionPanel');
const { ABILITY_KEYS } = await import('../../src/ui/AbilityBar');

function spawn(w: World, owner: number, typeId: string, n: number, x0 = 40): Squad[] {
  const out: Squad[] = [];
  for (let i = 0; i < n; i++) out.push(w.spawnSquad(owner, typeId, { x: x0 + i * 12, z: 40 }, 0));
  return out;
}

const kbdOf = (el: FakeEl): FakeEl | undefined => el.children.find((c) => c.tagName === 'KBD');

describe('the ability bar', () => {
  it('uses keys that are panel keys and clash with nothing else in the squad view', () => {
    const squadView = [
      ...Object.values(SQUAD_BUTTON_KEYS),
      ...Object.values(ARMY_ORDER_KEYS),
      ...Object.values(ARMY_PANEL_KEYS),
      ...Object.values(ARMIES_BAR_KEYS),
      ...Object.values(SKILL_KEYS),
      ...Object.values(SKILL_KEYS).map(shiftKey),
      ...Object.values(ORDER_KEY_CODES),
      WAR_CRY_KEY,
    ];
    for (const k of ABILITY_KEYS) {
      expect(squadView).not.toContain(k);
      const base = k.startsWith(SHIFT_PREFIX) ? k.slice(SHIFT_PREFIX.length) : k;
      expect(PANEL_KEYS).not.toContain(base);
      expect(digitOf(base)).toBe(0);
      for (const shift of [false, true]) expect(routeKey(base, { ctrl: false, alt: false, shift, numpadShift: false, repeat: false }, false).action).toBe('panel');
    }
    expect(keyLabel(ABILITY_KEYS[0]!)).toBe('0');
    expect(keyLabel(ABILITY_KEYS[1]!)).toBe('⇧0');
  });

  it('shows one button per ability of the selection, and the key and clicks issue the command', () => {
    const w = world();
    const spears = spawn(w, 0, 'jp_yari_ashigaru', 2);
    const shock = spawn(w, 0, 'jp_sohei', 1, 120);
    const sent: Command[] = [];
    const root = new FakeEl('div');
    const selection = new Selection();
    const p = new SelectionPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: (c) => sent.push(c) });
    selection.select([...spears, ...shock].map((s) => s.id));
    p.sync();
    const shown = root.find('rw-abtn').filter((b) => b.shown);
    // Set Spears, Charge! and Japan's Kirikomi (round 16, the Sohei are of Japan's sword line).
    expect(shown).toHaveLength(3);
    expect(kbdOf(shown[0]!)!.textContent).toBe('0');
    expect(kbdOf(shown[1]!)!.textContent).toBe('⇧0');
    // 0 sets the spears of both spear squads.
    expect(selection.ui.runHotkey(ABILITY_KEYS[0]!, false)).toBe(true);
    expect(sent.at(-1)).toEqual({ kind: 'ability', player: 0, squadIds: spears.map((s) => s.id), ability: 'setSpears', mode: 'on' });
    // A click on the second casts Charge!; a right click switches its auto-cast on.
    shown[1]!.dispatch('click');
    expect(sent.at(-1)).toEqual({ kind: 'ability', player: 0, squadIds: [shock[0]!.id], ability: 'charge', mode: 'use' });
    shown[1]!.dispatch('contextmenu');
    expect(sent.at(-1)).toEqual({ kind: 'ability', player: 0, squadIds: [shock[0]!.id], ability: 'charge', mode: 'auto', playerWide: true });
    // Kirikomi has no key; with no enemy in reach a click sends nothing, a right click switches its auto-cast.
    const n = sent.length;
    shown[2]!.dispatch('click');
    expect(sent).toHaveLength(n);
    shown[2]!.dispatch('contextmenu');
    expect(sent.at(-1)).toEqual({ kind: 'ability', player: 0, squadIds: [shock[0]!.id], ability: 'kirikomi', mode: 'auto', playerWide: true });
    // Civil squads only: no buttons, and the keys are let go.
    const cit = spawn(w, 0, 'jp_citizen', 1, 200);
    selection.select([cit[0]!.id]);
    p.sync();
    expect(root.find('rw-abtn').filter((b) => b.shown)).toHaveLength(0);
    expect(selection.ui.runHotkey(ABILITY_KEYS[0]!, false)).toBe(false);
  });
});
