import { describe, expect, it, vi } from 'vitest';
import { Selection } from '../../src/input/Selection';
import { keyLabel, PANEL_KEYS, UiState } from '../../src/input/UiState';

describe('army selection', () => {
  it('keeps an army chip or recalled army current, but leaves a hand-picked subset alone', () => {
    const s = new Selection();
    const army = [1, 2];
    const members = (id: number) => id === 8 ? army : null;
    s.selectArmy(8, army);
    s.setGroup(3, 8);
    army.push(3);
    s.syncArmy(members);
    expect(s.ids()).toEqual([1, 2, 3]);
    s.select([2]);
    s.syncArmy(members);
    expect(s.ids()).toEqual([2]);
    s.recallGroup(3, members);
    army.splice(0, 1);
    s.syncArmy(members);
    expect(s.ids()).toEqual([2, 3]);
    s.toggle([2]);
    s.syncArmy(members);
    expect(s.ids()).toEqual([3]);
    s.selectArmy(8, army);
    s.selectBuilding(4);
    s.syncArmy(members);
    expect(s.ids()).toEqual([]);
  });
});

describe('building selection', () => {
  it('is exclusive with squads both ways', () => {
    const s = new Selection();
    const changed = vi.fn();
    s.onChange(changed);
    s.select([1, 2]);
    s.selectBuilding(7);
    expect(s.building).toBe(7);
    expect(s.size).toBe(0);
    s.select([3]);
    expect(s.building).toBe(-1);
    expect(s.ids()).toEqual([3]);
    s.selectBuilding(7);
    s.toggle([4]);
    expect(s.building).toBe(-1);
    expect(s.ids()).toEqual([4]);
    expect(changed).toHaveBeenCalledTimes(5);
  });

  it('clears the building on clear, on an empty replace, and when it is gone', () => {
    const s = new Selection();
    s.selectBuilding(9);
    s.clear();
    expect(s.building).toBe(-1);
    s.selectBuilding(9);
    s.select([]);
    expect(s.building).toBe(-1);
    s.selectBuilding(9);
    // An additive empty select (a shift click on nothing) keeps it.
    s.select([], true);
    expect(s.building).toBe(9);
    s.pruneBuilding((id) => id !== 9);
    expect(s.building).toBe(-1);
  });

  it('does not emit when the same building is selected again', () => {
    const s = new Selection();
    s.selectBuilding(5);
    const changed = vi.fn();
    s.onChange(changed);
    s.selectBuilding(5);
    s.selectBuilding(-1);
    s.selectBuilding(-1);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('recalling a control group replaces a selected building', () => {
    const s = new Selection();
    s.select([1, 2]);
    s.setGroup(1);
    s.selectBuilding(3);
    expect(s.recallGroup(1)).toEqual([1, 2]);
    expect(s.building).toBe(-1);
  });
});

describe('UiState', () => {
  it('closes placement first, then the governor, then the build menu', () => {
    const ui = new UiState();
    ui.setBuildMenu(true);
    ui.setGovernor(true);
    ui.setPlacing('farm');
    // Placing closes the build menu by itself.
    expect(ui.buildMenu).toBe(false);
    ui.setBuildMenu(true);
    expect(ui.closeTop()).toBe(true);
    expect(ui.placing).toBeNull();
    expect(ui.closeTop()).toBe(true);
    expect(ui.governor).toBe(false);
    expect(ui.closeTop()).toBe(true);
    expect(ui.buildMenu).toBe(false);
    expect(ui.closeTop()).toBe(false);
  });

  it('runs panel hotkeys per owner and drops them', () => {
    const ui = new UiState();
    const train = vi.fn();
    ui.setHotkeys('building', new Map([['KeyZ', train]]));
    expect(ui.runHotkey('KeyZ', true)).toBe(true);
    expect(train).toHaveBeenCalledWith(true);
    expect(ui.runHotkey('KeyX', false)).toBe(false);
    ui.setHotkeys('building', null);
    expect(ui.runHotkey('KeyZ', false)).toBe(false);
  });

  it('keeps panel keys clear of camera, order, build and audio keys', () => {
    const taken = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyH', 'KeyF', 'KeyR', 'KeyG', 'KeyV', 'KeyM', 'KeyB'];
    for (const k of PANEL_KEYS) expect(taken).not.toContain(k);
    expect(new Set(PANEL_KEYS).size).toBe(PANEL_KEYS.length);
    expect(keyLabel('KeyZ')).toBe('Z');
  });
});
