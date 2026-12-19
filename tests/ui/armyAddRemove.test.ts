// Add to army and Remove from army share the Organize section and show their key caps
// whenever an army squad is selected. Remove takes selected squads out, or with the whole army
// selected starts a pick; Add takes the selected free squads (priests too) into the army, or with only the
// army selected starts a pick. Pressed again, a pick ends.

import { describe, expect, it } from 'vitest';
import { SQUAD_BUTTON_KEYS } from '../../src/input/commandKeys';
import { Selection } from '../../src/input/Selection';
import { keyLabel } from '../../src/input/UiState';
import { applyAbilityCommand, slotOf } from '../../src/sim/abilities';
import type { Command, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { armyCandidates, makeArmyReason } from '../../src/ui/armyText';
import { army, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { ArmiesBar } = await import('../../src/ui/ArmiesBar');
const { SelectionPanel } = await import('../../src/ui/SelectionPanel');

function squads(w: World, owner: number, typeId: string, n: number, x = 40): Squad[] {
  const out: Squad[] = [];
  for (let i = 0; i < n; i++) out.push(w.spawnSquad(owner, typeId, { x: x + i * 12, z: 40 }, 0));
  return out;
}

const kbdOf = (b: FakeEl): FakeEl | undefined => b.children.find((c) => c.tagName === 'KBD');

function panel(w: World): { root: FakeEl; selection: Selection; sent: Command[]; p: InstanceType<typeof SelectionPanel> } {
  const root = new FakeEl('div');
  const selection = new Selection();
  const sent: Command[] = [];
  const p = new SelectionPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: (c) => sent.push(c) });
  return { root, selection, sent, p };
}

describe('Armies bar', () => {
  it('opens even with no troops and restores the covered selection and menu on Escape', () => {
    const w = world();
    const selection = new Selection();
    const root = new FakeEl('div');
    const { ui } = selection;
    const bar = new ArmiesBar(asHtml(root), {
      world: w, selection, humanPlayer: 0, issue: () => {}, camera: { focus() {} } as never,
    });
    selection.selectBuilding(7);
    ui.setDefenseMenu('fortify', 3);
    let fortify = 0;
    ui.setHotkeys('defense', new Map([['KeyZ', () => fortify++]]));
    const button = root.find('rw-roster-btn')[0]!;
    button.dispatch('click');
    expect(bar.root.classList.contains('rw-roster-open')).toBe(true);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(root.find('rw-roster-hint')[0]!.textContent).toContain('No troops available');
    expect(selection.building).toBe(7);
    expect(ui.runHotkey('KeyZ', false)).toBe(false);
    expect(ui.closeTop()).toBe(true);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(ui.defenseMenu).toBe('fortify');
    ui.runHotkey('KeyZ', false);
    expect(fortify).toBe(1);
    selection.clear();
    button.dispatch('click');
    expect(ui.armyRoster).toBe(true);
    button.dispatch('click');
    expect(ui.armyRoster).toBe(false);
  });

  it('browses without selecting troops, follows live counts, and leaves Build when choosing an army', () => {
    const w = world();
    const own = squads(w, 0, 'jp_yari_ashigaru', 3);
    const a = army(w, 0, own.slice(0, 2));
    const citizen = squads(w, 0, 'jp_citizen', 1)[0]!;
    const { root, selection, p, sent } = panel(w);
    const { ui } = selection;
    const bar = new ArmiesBar(asHtml(root), {
      world: w, selection, humanPlayer: 0, organize: p.organize, issue: c => sent.push(c), camera: { focus() {} } as never,
    });
    selection.select([citizen.id]);
    p.sync();
    ui.setBuildMenu(true);
    expect(ui.runHotkey('Backquote', false)).toBe(true);
    expect(selection.ids()).toEqual([citizen.id]);
    expect(ui.buildMenu).toBe(true);
    expect(ui.runHotkey('Delete', false)).toBe(false);
    expect(root.find('rw-roster-unit')).toHaveLength(3);
    expect(root.find('rw-reserves')[0]!.classList.contains('on')).toBe(false);
    const count = root.find('rw-achip-count')[1]!;
    const before = Number.parseInt(count.textContent);
    own[0]!.soldiers[0]!.alive = false;
    bar.refresh();
    expect(count.textContent).toBe(`${before - 1} troops`);
    root.find('rw-achip')[1]!.dispatch('click');
    p.sync();
    expect(ui.buildMenu).toBe(false);
    expect(selection.ids()).toEqual(a.squads);
    expect(ui.armyRoster).toBe(true);
    expect(root.find('rw-achip')[1]!.classList.contains('on')).toBe(true);
    expect(ui.runHotkey('KeyZ', false)).toBe(true);
    expect(ui.tool?.kind).toBe('armyPick');
    root.find('rw-roster-btn')[0]!.dispatch('click');
    expect(ui.tool).toBeNull();
    expect(ui.armyRoster).toBe(false);
    expect(selection.ids()).toEqual(a.squads);
    ui.setPlacing('house');
    ui.runHotkey('Backquote', false);
    expect(ui.placing).toBeNull();
    selection.selectBuilding(4);
    expect(ui.armyRoster).toBe(false);
    expect(root.find('rw-roster-unit')).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it('allows Dig In on Y while the roster is open but blocks the hidden Delete action', () => {
    const w = world();
    const a = army(w, 0, squads(w, 0, 'jp_yari_ashigaru', 2));
    const { root, selection, sent, p } = panel(w);
    new ArmiesBar(asHtml(root), {
      world: w, selection, humanPlayer: 0, organize: p.organize, issue: c => sent.push(c), camera: { focus() {} } as never,
    });
    selection.selectArmy(a.id, a.squads);
    p.sync();
    root.find('rw-roster-btn')[0]!.dispatch('click');
    const { ui } = selection;
    expect(ui.armyRoster).toBe(true);
    expect(ui.runHotkey('Delete', false)).toBe(false);
    expect(ui.runHotkey('KeyY', false)).toBe(true);
    expect(ui.tool).toEqual({ kind: 'digIn' });
    expect(ui.runHotkey('KeyY', false)).toBe(true);
    expect(sent).toEqual([{ kind: 'digIn', squadIds: a.squads, facing: null }]);
    expect(ui.armyRoster).toBe(true);
  });

  it('keeps manual casts, both ability keys and Auto available when selecting an army from the roster', () => {
    const w = world();
    const spears = squads(w, 0, 'jp_yari_ashigaru', 2);
    const shock = squads(w, 0, 'jp_sohei', 1, 80)[0]!;
    const a = army(w, 0, [...spears, shock]);
    const reserve = squads(w, 0, 'jp_yari_ashigaru', 1, 110)[0]!;
    const priest = squads(w, 0, 'jp_priest', 1, 140)[0]!;
    const { root, selection, sent, p } = panel(w);
    const bar = new ArmiesBar(asHtml(root), {
      world: w, selection, humanPlayer: 0, organize: p.organize, issue: c => sent.push(c), camera: { focus() {} } as never,
    });
    root.find('rw-roster-btn')[0]!.dispatch('click');
    root.find('rw-achip').find(b => !b.classList.contains('rw-reserves'))!.dispatch('click');
    p.sync();
    const { ui } = selection;
    expect(ui.armyRoster).toBe(true);
    const apply = (expected: Command): void => {
      expect(sent).toEqual([expected]);
      applyAbilityCommand(w, sent.pop()!);
      p.refresh();
      bar.refresh();
    };
    const setSpears = root.find('rw-abtn').find(b => b.shown && b.title.startsWith('Set Spears'))!;
    const ids = spears.map(s => s.id);
    setSpears.dispatch('click');
    apply({ kind: 'ability', player: 0, squadIds: ids, ability: 'setSpears', mode: 'on' });
    expect(slotOf(reserve, 'setSpears')?.on).toBe(false);
    expect(ui.runHotkey('Digit0', false)).toBe(true);
    apply({ kind: 'ability', player: 0, squadIds: ids, ability: 'setSpears', mode: 'off' });
    expect(ui.runHotkey('Digit0', true)).toBe(true);
    apply({ kind: 'ability', player: 0, squadIds: [shock.id], ability: 'charge', mode: 'use' });

    const auto = setSpears.parent!.find('rw-skill-auto')[0]!;
    auto.dispatch('click');
    apply({ kind: 'ability', player: 0, squadIds: [ids[0]!], ability: 'setSpears', mode: 'auto', playerWide: true });
    expect(auto.classList.contains('on')).toBe(true);
    expect(slotOf(reserve, 'setSpears')?.auto).toBe(true);
    setSpears.dispatch('contextmenu');
    apply({ kind: 'ability', player: 0, squadIds: [ids[0]!], ability: 'setSpears', mode: 'manual', playerWide: true });
    expect(auto.classList.contains('on')).toBe(false);
    expect(slotOf(reserve, 'setSpears')?.auto).toBe(false);
    expect(selection.ids()).toEqual(a.squads);
    expect(ui.armyRoster).toBe(true);

    root.find('rw-roster-unit').find(b => b.dataset.id === String(priest.id))!.dispatch('click');
    p.sync();
    expect(ui.armyRoster).toBe(true);
    expect(root.find('rw-abtn').some(b => b.shown)).toBe(false);
    expect(ui.runHotkey('Digit0', false)).toBe(false);
    expect(ui.runHotkey('Digit0', true)).toBe(false);
  });

  it('toggles grouped portraits with backquote, leaves Shift + backquote inactive and forms an army on Enter', () => {
    const w = world();
    const own = squads(w, 0, 'jp_yari_ashigaru', 4);
    army(w, 0, own.slice(0, 2));
    const root = new FakeEl('div');
    const selection = new Selection();
    const sent: Command[] = [];
    const bar = new ArmiesBar(asHtml(root), {
      world: w, selection, humanPlayer: 0, issue: (c) => sent.push(c),
      camera: { focus() {} } as never,
    });
    const ids = own.slice(2).map((s) => s.id);
    selection.select(ids);
    bar.refresh();
    expect(root.find('rw-armies-btn')).toHaveLength(1);
    expect(root.find('rw-achip')).toHaveLength(0);
    selection.ui.runHotkey('Backquote', true);
    expect(sent).toHaveLength(0);
    expect(root.find('rw-armies-pop')).toHaveLength(0);
    selection.ui.runHotkey('Backquote', false);
    expect(sent).toHaveLength(0);
    expect(root.find('rw-roster-unit')).toHaveLength(4);
    expect(root.find('rw-regiment')).toHaveLength(2);
    expect(root.find('rw-roster-unit').filter(b => b.classList.contains('on'))).toHaveLength(2);
    expect(root.find('rw-automatic')).toHaveLength(0);
    expect(selection.ui.runHotkey('Enter', false)).toBe(true);
    expect(sent).toEqual([{ kind: 'createArmy', player: 0, squadIds: ids }]);
    selection.ui.runHotkey('Backquote', false);
    expect(root.find('rw-roster-unit')).toHaveLength(0);
  });

  it('picks reinforcements and removals directly from the roster without changing the active army', () => {
    const w = world();
    const own = squads(w, 0, 'jp_yari_ashigaru', 3);
    const a = army(w, 0, own.slice(0, 2));
    squads(w, 1, 'en_billman', 1, 200);
    const { root, selection, sent } = panel(w);
    const bar = new ArmiesBar(asHtml(root), {
      world: w, selection, humanPlayer: 0, issue: (c) => sent.push(c),
      camera: { focus() {} } as never,
    });
    selection.selectArmy(a.id, a.squads);
    selection.ui.setTool({ kind: 'armyPick', army: a.id, add: true });
    bar.refresh();
    const portraits = root.find('rw-roster-unit');
    expect(portraits).toHaveLength(3);
    portraits[0]!.dispatch('click');
    expect(sent.at(-1)).toEqual({ kind: 'armyAdd', player: 0, army: a.id, squadIds: [own[2]!.id] });
    expect(selection.ui.tool).toBeNull();
    selection.ui.setTool({ kind: 'armyPick', army: a.id, add: false });
    portraits[1]!.dispatch('click');
    expect(sent.at(-1)).toEqual({ kind: 'armyRemove', player: 0, squadIds: [own[0]!.id] });
    expect(selection.ui.tool).toBeNull();
    expect([...selection.selected]).toEqual(a.squads);
  });
});

describe('Add to army and Remove from army buttons', () => {
  it('show as a pair with their key caps only when an army squad is selected', () => {
    const w = world();
    const own = squads(w, 0, 'jp_yari_ashigaru', 3);
    army(w, 0, own.slice(0, 2));
    const { root, selection, p } = panel(w);
    selection.select([own[2]!.id]);
    p.sync();
    const add = root.find('rw-join-btn')[0]!;
    const remove = root.find('rw-leave-btn')[0]!;
    expect(add.hidden).toBe(true);
    expect(remove.hidden).toBe(true);
    selection.select([own[0]!.id]);
    p.sync();
    expect(add.hidden).toBe(false);
    expect(remove.hidden).toBe(false);
    expect(add.find('rw-ibtn-ico')[0]!.innerHTML).toContain('commands/joinArmy.webp');
    expect(remove.find('rw-ibtn-ico')[0]!.innerHTML).toContain('commands/leaveArmy.webp');
    expect(kbdOf(add)!.textContent).toBe(keyLabel(SQUAD_BUTTON_KEYS.addToArmy));
    expect(kbdOf(remove)!.textContent).toBe('Z');
    expect(add.parent!.classList.contains('rw-organize')).toBe(true);
    expect(add.parent!.children).toEqual([add, remove]);
  });

  it('Remove takes part of an army out; with the whole army selected it starts a pick, pressed again it ends', () => {
    const w = world();
    const own = squads(w, 0, 'jp_yari_ashigaru', 3);
    const a = army(w, 0, own);
    const { selection, sent, p } = panel(w);
    selection.select([own[0]!.id]);
    p.sync();
    expect(selection.ui.runHotkey(SQUAD_BUTTON_KEYS.leaveArmy, false)).toBe(true);
    expect(sent).toEqual([{ kind: 'armyRemove', player: 0, squadIds: [own[0]!.id] }]);
    selection.select(own.map((s) => s.id));
    p.sync();
    selection.ui.runHotkey(SQUAD_BUTTON_KEYS.leaveArmy, false);
    expect(sent).toHaveLength(1);
    expect(selection.ui.tool).toEqual({ kind: 'armyPick', army: a.id, add: false });
    selection.ui.runHotkey(SQUAD_BUTTON_KEYS.leaveArmy, false);
    expect(selection.ui.tool).toBeNull();
  });

  it('adds free troops, priests and wagons together and starts a pick with only the army selected', () => {
    const w = world();
    const own = squads(w, 0, 'jp_yari_ashigaru', 3);
    const priest = w.spawnSquad(0, 'jp_priest', { x: 100, z: 80 }, 0);
    const supply = w.spawnSquad(0, 'jp_supply', { x: 100, z: 90 }, 0);
    const citizen = w.spawnSquad(0, 'jp_citizen', { x: 110, z: 80 }, 0);
    const a = army(w, 0, own.slice(0, 2));
    const { selection, sent, p } = panel(w);
    selection.select([own[0]!.id, own[2]!.id, priest.id, supply.id, citizen.id]);
    p.sync();
    expect(selection.ui.runHotkey(SQUAD_BUTTON_KEYS.addToArmy, false)).toBe(true);
    expect(sent).toEqual([{ kind: 'armyAdd', player: 0, army: a.id, squadIds: [own[2]!.id, priest.id, supply.id] }]);
    selection.select(own.slice(0, 2).map((s) => s.id));
    p.sync();
    selection.ui.runHotkey(SQUAD_BUTTON_KEYS.addToArmy, false);
    expect(selection.ui.tool).toEqual({ kind: 'armyPick', army: a.id, add: true });
    expect(sent).toHaveLength(1);
  });

  it('Add is greyed when squads of two armies are selected', () => {
    const w = world();
    const own = squads(w, 0, 'jp_yari_ashigaru', 2);
    army(w, 0, [own[0]!]);
    army(w, 0, [own[1]!], '2nd Army');
    const { root, selection, sent, p } = panel(w);
    selection.select(own.map((s) => s.id));
    p.sync();
    p.refresh();
    const add = root.find('rw-join-btn')[0]!;
    expect(add.classList.contains('off')).toBe(true);
    selection.ui.runHotkey(SQUAD_BUTTON_KEYS.addToArmy, false);
    expect(sent).toHaveLength(0);
    expect(selection.ui.tool).toBeNull();
  });
});

describe('Make Army with support', () => {
  it('takes priests and wagons along with troops and explains how to add them separately', () => {
    const w = world();
    const own = squads(w, 0, 'jp_yari_ashigaru', 1);
    const priest = w.spawnSquad(0, 'jp_priest', { x: 100, z: 80 }, 0);
    const supply = w.spawnSquad(0, 'jp_supply', { x: 100, z: 90 }, 0);
    const ids = [own[0]!.id, priest.id, supply.id];
    expect(armyCandidates(w, ids, 0)).toEqual(ids);
    expect(makeArmyReason(w, [priest.id, supply.id], 0)).toContain('right-click an existing army');
    expect(makeArmyReason(w, ids, 0)).toBe('');
  });
});

describe('the pick tool', () => {
  it('adds the clicked or boxed own squads, refuses others with a note, Shift keeps it out', async () => {
    const { ToolMode } = await import('../../src/input/ToolMode');
    const w = world();
    const own = squads(w, 0, 'jp_yari_ashigaru', 4);
    const enemy = squads(w, 1, 'en_billman', 1, 200)[0]!;
    const a = army(w, 0, own.slice(0, 2));
    const selection = new Selection();
    const sent: Command[] = [];
    const toasts: string[] = [];
    selection.ui.onToast((t) => toasts.push(t));
    let under: Squad | null = null;
    const tool = new ToolMode({
      world: w,
      player: 0,
      camera: { yaw: 0 } as never,
      selection,
      issue: (c) => sent.push(c),
      overlay: asHtml(new FakeEl('div')),
      squadAt: () => under,
      buildingAt: () => null,
      attackMoveAt: () => {},
    });
    selection.ui.setTool({ kind: 'armyPick', army: a.id, add: true });
    expect(tool.boxes).toBe(true);
    // Nothing (or an enemy, which squadAt never returns) under the cursor: a note, the tool stays.
    tool.pickClick(0, 0, false);
    expect(toasts.at(-1)).toBe('Click one of your own squads');
    tool.pickBox([enemy.id, own[0]!.id], false);
    expect(toasts.at(-1)).toBe('Only your own squads can join');
    expect(sent).toHaveLength(0);
    // A box with Shift adds and keeps picking; a click adds and closes.
    tool.pickBox([own[0]!.id, own[2]!.id], true);
    expect(sent.at(-1)).toEqual({ kind: 'armyAdd', player: 0, army: a.id, squadIds: [own[2]!.id] });
    expect(selection.ui.tool).not.toBeNull();
    under = own[3]!;
    tool.pickClick(0, 0, false);
    expect(sent.at(-1)).toEqual({ kind: 'armyAdd', player: 0, army: a.id, squadIds: [own[3]!.id] });
    expect(selection.ui.tool).toBeNull();
    // Remove: a squad of the army leaves; one outside it gets a note.
    selection.ui.setTool({ kind: 'armyPick', army: a.id, add: false });
    tool.sync();
    under = own[2]!;
    tool.pickClick(0, 0, false);
    expect(toasts.at(-1)).toBe(`Click a squad of ${a.name}`);
    under = own[1]!;
    tool.pickClick(0, 0, false);
    expect(sent.at(-1)).toEqual({ kind: 'armyRemove', player: 0, squadIds: [own[1]!.id] });
    expect(selection.ui.tool).toBeNull();
  });
});
