// Delete buttons (play-test round 11, ui/deleteButton.ts): the building panel and the squad bar show Delete
// for own buildings and squads. A first press (click or the Delete key) arms it and shows a small note
// above it; the second issues the command and drops the selection. It disarms after ARM_MS or when the
// selection changes. A finished Town Hall's Delete is greyed with the reason. The Delete key routes to the
// panels.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routeKey } from '../../src/input/hotkeys';
import { Selection } from '../../src/input/Selection';
import { keyLabel } from '../../src/input/UiState';
import type { Command, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { ARM_MS, armNote, DELETE_KEY } from '../../src/ui/deleteButton';
import { building, city, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { BuildingPanel } = await import('../../src/ui/BuildingPanel');
const { SelectionPanel } = await import('../../src/ui/SelectionPanel');

const note = (btn: FakeEl): FakeEl => btn.find('rw-del-note')[0]!;
const kbdOf = (b: FakeEl): FakeEl | undefined => b.children.find((c) => c.tagName === 'KBD');

function buildingPanel(w: World, id: number): { root: FakeEl; selection: Selection; sent: Command[]; toasts: string[] } {
  const root = new FakeEl('div');
  const selection = new Selection();
  const sent: Command[] = [];
  const toasts: string[] = [];
  const p = new BuildingPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: (c) => sent.push(c), toast: (t) => toasts.push(t) });
  selection.selectBuilding(id);
  p.sync();
  p.refresh();
  return { root, selection, sent, toasts };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Delete key', () => {
  it('routes to the panels, once per press', () => {
    const mods = { ctrl: false, shift: false, alt: false, repeat: false, numpadShift: false };
    expect(routeKey('Delete', mods, false)).toEqual({ action: 'panel', prevent: true, n: 0 });
    expect(routeKey('Delete', { ...mods, repeat: true }, false).action).toBe('none');
    expect(routeKey('Delete', { ...mods, ctrl: true }, false).action).toBe('none');
    expect(keyLabel(DELETE_KEY)).toBe('Del');
  });
});

describe('building panel Delete', () => {
  it('arms on the first click with a note, deletes on the second and drops the selection', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const b = building(w, 'barracks', 0, c.id, 90, 90);
    const { root, selection, sent } = buildingPanel(w, b.id);
    const btn = root.find('rw-delete-btn')[0]!;
    expect(btn).toBeDefined();
    expect(btn.className).toContain('rw-danger');
    expect(kbdOf(btn)!.textContent).toBe('Del');
    expect(btn.title).toMatch(/press twice/);
    expect(note(btn).hidden).toBe(true);
    btn.dispatch('click');
    expect(sent).toEqual([]);
    expect(note(btn).hidden).toBe(false);
    expect(note(btn).textContent).toBe(armNote(false));
    btn.dispatch('click');
    expect(sent).toEqual([{ kind: 'deleteBuilding', player: 0, building: b.id }]);
    expect(note(btn).hidden).toBe(true);
    expect(selection.building).toBe(-1);
  });

  it('takes the Delete key twice, and disarms by itself after a while', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const b = building(w, 'library', 0, c.id, 90, 90);
    const { root, selection, sent } = buildingPanel(w, b.id);
    const btn = root.find('rw-delete-btn')[0]!;
    expect(selection.ui.runHotkey(DELETE_KEY, false)).toBe(true);
    expect(note(btn).textContent).toBe(armNote(true));
    vi.advanceTimersByTime(ARM_MS + 10);
    expect(note(btn).hidden).toBe(true);
    // Disarmed: the next press arms again instead of deleting.
    selection.ui.runHotkey(DELETE_KEY, false);
    expect(sent).toEqual([]);
    selection.ui.runHotkey(DELETE_KEY, false);
    expect(sent).toEqual([{ kind: 'deleteBuilding', player: 0, building: b.id }]);
  });

  it('greys a finished Town Hall with the reason and sends nothing', () => {
    const w = world();
    const c = city(w, 0, 'Edo', 60, 60, true);
    const { root, sent, toasts } = buildingPanel(w, c.townHall);
    const btn = root.find('rw-delete-btn')[0]!;
    expect(btn.className).toContain('off');
    expect(btn.title).toMatch(/cannot lose its Town Hall/);
    btn.dispatch('click');
    btn.dispatch('click');
    expect(sent).toEqual([]);
    expect(toasts).toContain('A city cannot lose its Town Hall');
  });

  it('shows no Delete on an enemy building', () => {
    const w = world();
    const c = city(w, 1, 'Kyo', 60, 60, true);
    const b = building(w, 'barracks', 1, c.id, 90, 90);
    const { root } = buildingPanel(w, b.id);
    expect(root.find('rw-delete-btn')).toHaveLength(0);
  });
});

describe('squad bar Delete', () => {
  function squads(w: World, owner: number, n: number): Squad[] {
    const out: Squad[] = [];
    for (let i = 0; i < n; i++) out.push(w.spawnSquad(owner, 'jp_yari_ashigaru', { x: 40 + i * 12, z: 40 }, 0));
    return out;
  }

  it('dismisses the own selected squads on the second press, and a new selection disarms it', () => {
    const w = world();
    const own = squads(w, 0, 2);
    const foe = squads(w, 1, 1);
    const root = new FakeEl('div');
    const selection = new Selection();
    const sent: Command[] = [];
    const p = new SelectionPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: (c) => sent.push(c) });
    selection.select([own[0]!.id]);
    p.sync();
    const btn = root.find('rw-delete-btn')[0]!;
    expect(btn.hidden).toBe(false);
    expect(kbdOf(btn)!.textContent).toBe('Del');
    btn.dispatch('click');
    expect(note(btn).hidden).toBe(false);
    // Another selection: unarmed again.
    selection.select([...own.map((s) => s.id), foe[0]!.id]);
    p.sync();
    expect(note(btn).hidden).toBe(true);
    expect(btn.title).toMatch(/the 2 selected squads/);
    expect(selection.ui.runHotkey(DELETE_KEY, false)).toBe(true);
    expect(sent).toEqual([]);
    expect(selection.ui.runHotkey(DELETE_KEY, false)).toBe(true);
    expect(sent).toEqual([{ kind: 'deleteSquads', player: 0, squadIds: own.map((s) => s.id) }]);
    expect(selection.size).toBe(0);
  });

  it('is hidden for an enemy-only selection', () => {
    const w = world();
    const foe = squads(w, 1, 1);
    const root = new FakeEl('div');
    const selection = new Selection();
    const p = new SelectionPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: () => {} });
    selection.select([foe[0]!.id]);
    p.sync();
    expect(root.find('rw-delete-btn')[0]!.hidden).toBe(true);
  });
});
