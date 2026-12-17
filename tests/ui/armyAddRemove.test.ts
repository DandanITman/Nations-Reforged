// Add to army and Remove from army on the squad bar (play-test round 10): both sit right of Retreat with
// key caps whenever an army squad is selected. Remove takes selected squads out, or with the whole army
// selected starts a pick; Add takes the selected free squads (priests too) into the army, or with only the
// army selected starts a pick. Pressed again, a pick ends.

import { describe, expect, it } from 'vitest';
import { SQUAD_BUTTON_KEYS } from '../../src/input/commandKeys';
import { Selection } from '../../src/input/Selection';
import { keyLabel } from '../../src/input/UiState';
import type { Command, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { armyCandidates, makeArmyReason } from '../../src/ui/armyText';
import { army, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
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

describe('Add to army and Remove from army buttons', () => {
  it('show right of Retreat with their key caps only when an army squad is selected', () => {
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
    const plus = add.find('rw-ibtn-ico')[0]!.innerHTML;
    const minus = remove.find('rw-ibtn-ico')[0]!.innerHTML;
    expect(plus).toContain('d="M2 8h12M8 2v12"');
    expect(plus).toContain('stroke="#60ed85"');
    expect(minus).toContain('d="M2 8h12"');
    expect(minus).toContain('stroke="#ff6262"');
    expect(kbdOf(add)!.textContent).toBe(keyLabel(SQUAD_BUTTON_KEYS.addToArmy));
    expect(kbdOf(remove)!.textContent).toBe('Z');
    // Right of Retreat, Add first.
    const row = add.parent!;
    const order = row.children;
    const retreat = order.indexOf(root.find('rw-retreat-btn')[0]!);
    expect(order.indexOf(add)).toBe(retreat + 1);
    expect(order.indexOf(remove)).toBe(retreat + 2);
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
