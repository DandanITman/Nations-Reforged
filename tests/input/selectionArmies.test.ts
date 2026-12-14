import { describe, expect, it, vi } from 'vitest';
import { Selection } from '../../src/input/Selection';
import { UiState } from '../../src/input/UiState';

describe('objective selection', () => {
  it('is alone, may keep its own building, and clears on any other pick', () => {
    const s = new Selection();
    const changed = vi.fn();
    s.onChange(changed);
    s.select([1, 2]);
    s.selectObjective(4, 9);
    expect(s.objective).toBe(4);
    expect(s.building).toBe(9);
    expect(s.size).toBe(0);
    s.selectObjective(4, 9);
    expect(changed).toHaveBeenCalledTimes(2);
    s.select([3]);
    expect(s.objective).toBe(-1);
    expect(s.building).toBe(-1);
    s.selectObjective(5);
    s.selectBuilding(7);
    expect(s.objective).toBe(-1);
    s.selectObjective(5);
    s.selectTrap(2);
    expect(s.objective).toBe(-1);
    s.selectObjective(5);
    s.clear();
    expect(s.objective).toBe(-1);
  });

  it('keeps the field syntax for the objectives UI', () => {
    const s = new Selection();
    s.objective = 3;
    expect(s.objective).toBe(3);
    s.objective = -1;
    expect(s.objective).toBe(-1);
  });
});

describe('army control groups', () => {
  it('recall the army as it is now, and fall back to the saved squads once it is gone', () => {
    const s = new Selection();
    s.select([10, 11]);
    s.setGroup(2, 7);
    expect(s.groupArmy(2)).toBe(7);
    let squads: number[] | null = [10, 11, 12];
    expect(s.recallGroup(2, () => squads)).toEqual([10, 11, 12]);
    expect(s.ids()).toEqual([10, 11, 12]);
    squads = null;
    s.clear();
    expect(s.recallGroup(2, () => squads)).toEqual([10, 11, 12]);
    expect(s.groupArmy(2)).toBe(-1);
    // Saving plain squads drops the army link.
    s.setGroup(2, 7);
    s.setGroup(2);
    expect(s.groupArmy(2)).toBe(-1);
  });
});

describe('target tools and hubs', () => {
  it('start and stop tools, and a tool replaces placement', () => {
    const ui = new UiState();
    const changed = vi.fn();
    ui.onChange(changed);
    ui.setPlacing('barracks');
    ui.setTool({ kind: 'army', army: 2, order: 'attackRegion', push: false });
    expect(ui.placing).toBeNull();
    expect(ui.tool).toEqual({ kind: 'army', army: 2, order: 'attackRegion', push: false });
    // The same tool again changes nothing.
    const n = changed.mock.calls.length;
    ui.setTool({ kind: 'army', army: 2, order: 'attackRegion', push: false });
    expect(changed.mock.calls.length).toBe(n);
    ui.setPlacing('farm');
    expect(ui.tool).toBeNull();
  });

  it('close the tool first on Escape, then popovers, then menus', () => {
    const ui = new UiState();
    let open = true;
    ui.addCloser(() => {
      const was = open;
      open = false;
      return was;
    });
    ui.setBuildMenu(true);
    ui.setTool({ kind: 'digIn' });
    expect(ui.closeTop()).toBe(true);
    expect(ui.tool).toBeNull();
    expect(ui.closeTop()).toBe(true);
    expect(open).toBe(false);
    expect(ui.buildMenu).toBe(true);
    expect(ui.closeTop()).toBe(true);
    expect(ui.buildMenu).toBe(false);
    expect(ui.closeTop()).toBe(false);
  });

  it('place wonders with their id, pass minimap picks, toasts and the last alert', () => {
    const ui = new UiState();
    ui.setPlacing('wonder', 'great_shrine');
    expect(ui.placingVariant).toBe('great_shrine');
    ui.setPlacing('farm', 'great_shrine');
    expect(ui.placingVariant).toBeNull();
    const picker = vi.fn(() => true);
    ui.setToolPicker(picker);
    expect(ui.pickToolPoint(1, 2, 0)).toBe(false);
    ui.setTool({ kind: 'disarm' });
    expect(ui.pickToolPoint(1, 2, 0)).toBe(true);
    expect(picker).toHaveBeenCalledWith(1, 2, 0);
    const toast = vi.fn();
    ui.onToast(toast);
    ui.toast('Needs a general');
    expect(toast).toHaveBeenCalledWith('Needs a general');
    expect(ui.lastAlert).toBeNull();
    ui.setLastAlert(NaN, 3);
    expect(ui.lastAlert).toBeNull();
    ui.setLastAlert(30, 40);
    expect(ui.lastAlert).toEqual({ x: 30, z: 40 });
  });
});
