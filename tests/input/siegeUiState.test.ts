import { describe, expect, it, vi } from 'vitest';
import { Selection } from '../../src/input/Selection';
import { MENU_TOGGLES, UiState } from '../../src/input/UiState';
import type { FortPlan } from '../../src/sim/forts';

const plan: FortPlan = { city: 1, owner: 0, layout: 'tight', era: 1, pieces: [], cost: {}, buildTime: 0, wallLength: 0, towers: 0, gates: 0 };

describe('trap selection', () => {
  it('is exclusive with squads and buildings both ways', () => {
    const s = new Selection();
    const changed = vi.fn();
    s.onChange(changed);
    s.select([1, 2]);
    s.selectTrap(4);
    expect(s.trap).toBe(4);
    expect(s.size).toBe(0);
    s.selectBuilding(7);
    expect(s.trap).toBe(-1);
    expect(s.building).toBe(7);
    s.selectTrap(4);
    expect(s.building).toBe(-1);
    s.select([3]);
    expect(s.trap).toBe(-1);
    s.selectTrap(4);
    s.toggle([5]);
    expect(s.trap).toBe(-1);
    s.selectTrap(4);
    // The same trap again, or clearing nothing, is not a change.
    s.selectTrap(4);
    s.selectBuilding(-1);
    expect(changed).toHaveBeenCalledTimes(8);
    s.clear();
    expect(s.trap).toBe(-1);
    s.selectTrap(6);
    s.pruneTrap((id) => id !== 6);
    expect(s.trap).toBe(-1);
  });
});

describe('city menus and trap placement', () => {
  it('close innermost first: placement, then the city menu, then the governor and build menu', () => {
    const ui = new UiState();
    ui.setBuildMenu(true);
    ui.setGovernor(true);
    ui.setDefenseMenu('fortify', 3);
    expect(ui.defenseMenu).toBe('fortify');
    expect(ui.defenseCity).toBe(3);
    // Placing a trap closes the city menu; placing a building stops trap placement.
    ui.setPlacingTrap('spike_pit');
    expect(ui.defenseMenu).toBeNull();
    expect(ui.placingTrap).toBe('spike_pit');
    ui.setPlacing('barracks');
    expect(ui.placingTrap).toBeNull();
    ui.setPlacingTrap('spike_pit');
    expect(ui.placing).toBeNull();
    // Building placement closed the build menu; open it again for the Escape order below.
    ui.setBuildMenu(true);
    ui.setDefenseMenu('traps', 3);
    expect(ui.closeTop()).toBe(true);
    expect(ui.placingTrap).toBeNull();
    expect(ui.defenseMenu).toBe('traps');
    expect(ui.closeTop()).toBe(true);
    expect(ui.defenseMenu).toBeNull();
    expect(ui.defenseCity).toBe(-1);
    expect(ui.closeTop()).toBe(true);
    expect(ui.governor).toBe(false);
    expect(ui.closeTop()).toBe(true);
    expect(ui.buildMenu).toBe(false);
    expect(ui.closeTop()).toBe(false);
  });

  it('keeps the Fortify ghost until the menu closes, bumping its version on change', () => {
    const ui = new UiState();
    ui.setDefenseMenu('fortify', 1);
    const v0 = ui.fortGhostVersion;
    ui.setFortGhost(plan, true);
    expect(ui.fortGhost).toBe(plan);
    expect(ui.fortGhostValid).toBe(true);
    expect(ui.fortGhostVersion).toBe(v0 + 1);
    ui.setFortGhost(plan, true);
    expect(ui.fortGhostVersion).toBe(v0 + 1);
    ui.setFortGhost(plan, false);
    expect(ui.fortGhostVersion).toBe(v0 + 2);
    ui.setDefenseMenu(null);
    expect(ui.fortGhost).toBeNull();
    expect(ui.fortGhostVersion).toBe(v0 + 3);
  });

  it('runs an open menu hotkey before the building panel one', () => {
    const ui = new UiState();
    const train = vi.fn();
    const fortify = vi.fn();
    ui.setHotkeys('building', new Map([['KeyZ', train], ['KeyX', train]]));
    ui.setHotkeys('defense', new Map([['KeyZ', fortify]]));
    expect(ui.runHotkey('KeyZ', false)).toBe(true);
    expect(fortify).toHaveBeenCalledTimes(1);
    expect(train).not.toHaveBeenCalled();
    expect(ui.runHotkey('KeyX', true)).toBe(true);
    expect(train).toHaveBeenCalledWith(true);
    ui.setHotkeys('defense', null);
    ui.runHotkey('KeyZ', false);
    expect(train).toHaveBeenCalledTimes(2);
  });

  it('lets the key that opened a city menu close it again, before the menu keys', () => {
    const ui = new UiState();
    const toggle = vi.fn();
    const layout = vi.fn();
    ui.setHotkeys(MENU_TOGGLES, new Map([['KeyC', toggle]]));
    ui.setHotkeys('defense', new Map([['KeyC', layout], ['KeyZ', layout]]));
    expect(ui.isMenuToggleKey('KeyC')).toBe(true);
    expect(ui.isMenuToggleKey('KeyZ')).toBe(false);
    ui.runHotkey('KeyC', false);
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(layout).not.toHaveBeenCalled();
    ui.setHotkeys(MENU_TOGGLES, null);
    expect(ui.isMenuToggleKey('KeyC')).toBe(false);
  });
});
