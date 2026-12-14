// Key caps on every command (play-test round 8): the fixed key table never gives one key two commands that
// can show together, every order menu button shows its key (the rarer ones on Shift) and its hotkey runs it,
// the squad bar keeps fixed keys whatever is selected, the main commands get the bright cap, and the army
// panel's keys (orders, doctrine cycle, Reinforce, Disband) are bound only while it shows.

import { describe, expect, it } from 'vitest';
import {
  ARMIES_BAR_KEYS,
  ARMY_ORDER_KEYS,
  ARMY_PANEL_KEYS,
  MAIN_KEYS,
  ORDER_KEY_CODES,
  orderEntryKey,
  SQUAD_BUTTON_KEYS,
  WAR_CRY_KEY,
} from '../../src/input/commandKeys';
import { Selection } from '../../src/input/Selection';
import { keyLabel, PANEL_KEYS, SHIFT_PREFIX, shiftKey, UiState } from '../../src/input/UiState';
import { SKILL_KEYS } from '../../src/ui/SkillBar';
import type { Command, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { ORDER_ENTRIES } from '../../src/ui/armyText';
import { army, city, world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { OrderMenu } = await import('../../src/ui/OrderMenu');
const { SelectionPanel } = await import('../../src/ui/SelectionPanel');
const { ArmyPanel } = await import('../../src/ui/ArmyPanel');

const ORDER_KEYS_OF_ROUTEKEY: string[] = Object.values(ORDER_KEY_CODES);

function squads(w: World, owner: number, typeId: string, n: number): Squad[] {
  const out: Squad[] = [];
  for (let i = 0; i < n; i++) out.push(w.spawnSquad(owner, typeId, { x: 40 + (i % 10) * 12, z: 40 + Math.floor(i / 10) * 12 }, 0));
  return out;
}

const kbdOf = (b: FakeEl): FakeEl | undefined => b.children.find((c) => c.tagName === 'KBD');

describe('the command key table', () => {
  it('uses only panel keys (plain or on Shift) beside the order keys, with one command per key in the squad view', () => {
    // Everything that can show while squads are selected (Auto Scout shares O with Siege: scouts never join armies).
    const squadView: string[] = [
      ...Object.values(SQUAD_BUTTON_KEYS).filter((k) => k !== SQUAD_BUTTON_KEYS.autoScout),
      ...Object.values(ARMY_ORDER_KEYS).filter((k) => k !== ORDER_KEY_CODES.stop),
      ...Object.values(ARMY_PANEL_KEYS),
      ...Object.values(ARMIES_BAR_KEYS),
      ...Object.values(SKILL_KEYS),
      ...['rally', 'inspire', 'forcedMarch'].map((s) => shiftKey(SKILL_KEYS[s as keyof typeof SKILL_KEYS])),
      WAR_CRY_KEY,
    ];
    expect(new Set(squadView).size).toBe(squadView.length);
    for (const code of squadView) {
      const base = code.startsWith(SHIFT_PREFIX) ? code.slice(SHIFT_PREFIX.length) : code;
      expect(PANEL_KEYS).toContain(base);
    }
    expect(ARMY_ORDER_KEYS.none).toBe(ORDER_KEY_CODES.stop);
  });

  it('gives every army order a key and labels Shift keys with the arrow', () => {
    for (const e of ORDER_ENTRIES) expect(ARMY_ORDER_KEYS[orderEntryKey(e.kind, e.push)], e.name).toBeTruthy();
    expect(keyLabel(ARMY_ORDER_KEYS.defendCity!)).toBe('C');
    expect(keyLabel(ARMY_ORDER_KEYS.conquer!)).toBe('X');
    expect(keyLabel(ARMY_ORDER_KEYS.retreat!)).toBe('⇧T');
    expect(keyLabel(shiftKey('Semicolon'))).toBe('⇧;');
    for (const k of ['KeyH', 'KeyR', 'KeyF', 'KeyG', 'KeyV', 'KeyT', 'KeyC', 'KeyX']) expect(MAIN_KEYS.has(k)).toBe(true);
    expect(MAIN_KEYS.has(SQUAD_BUTTON_KEYS.digIn)).toBe(false);
  });
});

describe('the Shift layer', () => {
  it('runs a Shift binding first and falls back to the plain one with shift', () => {
    const ui = new UiState();
    const got: string[] = [];
    ui.setHotkeys('army', new Map([[shiftKey('KeyC'), () => got.push('capture')], ['KeyC', (s: boolean) => got.push(`city ${s}`)]]));
    expect(ui.runHotkey('KeyC', true)).toBe(true);
    expect(ui.runHotkey('KeyC', false)).toBe(true);
    ui.setHotkeys('building', new Map([['KeyZ', (s: boolean) => got.push(`train ${s}`)]]));
    expect(ui.runHotkey('KeyZ', true)).toBe(true);
    expect(got).toEqual(['capture', 'city false', 'train true']);
    // An open menu's Shift binding wins over a panel's.
    ui.setHotkeys('sendAll', new Map([[shiftKey('KeyC'), () => got.push('all capture')]]));
    ui.runHotkey('KeyC', true);
    expect(got[got.length - 1]).toBe('all capture');
  });
});

describe('order menu key caps', () => {
  it('shows each order key on its button, the main ones bright, and runs the order by key', () => {
    const w = world();
    const own = squads(w, 0, 'jp_yari_ashigaru', 2);
    const a = army(w, 0, own);
    city(w, 0, 'Edo', 150, 150, true);
    const selection = new Selection();
    const sent: Command[] = [];
    const menu = new OrderMenu({ world: w, selection, player: 0, issue: (c) => sent.push(c) });
    menu.setArmy(a.id);
    selection.select(own.map((s) => s.id));
    menu.refresh();
    const root = menu.root as unknown as FakeEl;
    for (const b of root.find('rw-obtn')) {
      const name = b.find('rw-obtn-name')[0]!.textContent;
      const entry = ORDER_ENTRIES.find((e) => e.name === name)!;
      const code = ARMY_ORDER_KEYS[orderEntryKey(entry.kind, entry.push)]!;
      const kbd = kbdOf(b)!;
      expect(kbd.hidden, name).toBe(false);
      expect(kbd.textContent).toBe(keyLabel(code));
      expect(kbd.className.split(' ').includes('rw-key-main')).toBe(MAIN_KEYS.has(code));
    }
    // Every order but Idle (the Stop key) is a hotkey of the menu.
    const keys = menu.hotkeys();
    expect(keys.size).toBe(ORDER_ENTRIES.length - 1);
    keys.get(ARMY_ORDER_KEYS.defendCity!)!(false);
    expect(selection.ui.tool).toEqual({ kind: 'army', army: a.id, order: 'defendCity', push: false });
    keys.get(ARMY_ORDER_KEYS.holdArea!)!(false);
    expect(selection.ui.tool).toEqual({ kind: 'army', army: a.id, order: 'holdArea', push: false });
    // Part of the army selected: Idle hides H (Stop then only stops those squads).
    selection.select([own[0]!.id]);
    menu.refresh();
    const idle = root.find('rw-obtn').find((b) => b.dataset.order === 'none')!;
    expect(kbdOf(idle)!.hidden).toBe(true);
  });
});

describe('squad bar key caps', () => {
  it('keep fixed keys: Stop H, Attack Move R, Formation F, Retreat T, Dig In Y, the main ones bright', () => {
    const w = world();
    const own = squads(w, 0, 'jp_yari_ashigaru', 2);
    const root = new FakeEl('div');
    const selection = new Selection();
    const p = new SelectionPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: () => {} });
    selection.select(own.map((s) => s.id));
    p.sync();
    const cap = (cls: string): FakeEl => kbdOf(root.find(cls)[0]!)!;
    expect(cap('rw-stop-btn').textContent).toBe('H');
    expect(cap('rw-attackmove-btn').textContent).toBe('R');
    expect(cap('rw-form-btn').textContent).toBe('F');
    expect(cap('rw-retreat-btn').textContent).toBe('T');
    expect(cap('rw-dig-btn').textContent).toBe('Y');
    for (const cls of ['rw-stop-btn', 'rw-attackmove-btn', 'rw-form-btn', 'rw-retreat-btn']) expect(cap(cls).className).toContain('rw-key-main');
    expect(cap('rw-dig-btn').className).not.toContain('rw-key-main');
    expect(root.find('rw-stance-key')[0]!.textContent).toBe('V');
    expect(kbdOf(root.find('rw-holdfire')[0]!)!.textContent).toBe('G');
    // The keys run the buttons whatever else is shown.
    expect(selection.ui.runHotkey(SQUAD_BUTTON_KEYS.digIn, false)).toBe(true);
    expect(selection.ui.tool).toEqual({ kind: 'digIn' });
  });

  it('give squads outside one army Attack Area on U (the army panel has it for one army)', () => {
    const w = world();
    const own = squads(w, 0, 'jp_yari_ashigaru', 3);
    const root = new FakeEl('div');
    const selection = new Selection();
    const p = new SelectionPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: () => {} });
    selection.select(own.map((s) => s.id));
    p.sync();
    const b = root.find('rw-attackarea-btn')[0]!;
    expect(b.hidden).toBe(false);
    expect(kbdOf(b)!.textContent).toBe('U');
    expect(selection.ui.runHotkey(ARMY_ORDER_KEYS.attackRegion!, false)).toBe(true);
    expect(selection.ui.tool).toEqual({ kind: 'attackArea' });
    expect(b.className).toContain('on');
    // Pressed again: the tool goes away.
    expect(selection.ui.runHotkey(ARMY_ORDER_KEYS.attackRegion!, false)).toBe(true);
    expect(selection.ui.tool).toBeNull();
    // A mixed selection (one squad in an army) keeps the button; one whole army hands it to the army panel.
    army(w, 0, [own[0]!]);
    selection.select([own[1]!.id]);
    p.sync();
    selection.select(own.map((s) => s.id));
    p.sync();
    expect(root.find('rw-attackarea-btn')[0]!.hidden).toBe(false);
    selection.select([own[0]!.id]);
    p.sync();
    expect(root.find('rw-attackarea-btn')[0]!.hidden).toBe(true);
  });

  it('give scouts Auto Scout on O', () => {
    const w = world();
    const scouts = squads(w, 0, 'jp_scout', 1);
    const root = new FakeEl('div');
    const selection = new Selection();
    const p = new SelectionPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: () => {} });
    selection.select(scouts.map((s) => s.id));
    p.sync();
    const b = root.find('rw-autoscout-btn')[0]!;
    expect(b.hidden).toBe(false);
    expect(kbdOf(b)!.textContent).toBe('O');
  });
});

describe('army panel keys', () => {
  it('bind the orders, the doctrine cycle, Reinforce and Disband while the panel shows', () => {
    const w = world();
    const own = squads(w, 0, 'jp_yari_ashigaru', 2);
    const a = army(w, 0, own);
    const sent: Command[] = [];
    const root = new FakeEl('div');
    const selection = new Selection();
    const p = new ArmyPanel(asHtml(root), { world: w, selection, humanPlayer: 0, issue: (c) => sent.push(c) });
    selection.select(own.map((s) => s.id));
    p.sync();
    p.refresh();
    expect(kbdOf(root.find('rw-reinforce-btn')[0]!)!.textContent).toBe('⇧;');
    expect(kbdOf(root.find('rw-disband-btn')[0]!)!.textContent).toBe("⇧'");
    const ui = selection.ui;
    expect(ui.runHotkey('KeyZ', true)).toBe(true);
    expect(ui.runHotkey('Semicolon', true)).toBe(true);
    expect(ui.runHotkey('KeyX', false)).toBe(true);
    expect(sent).toEqual([
      // Methodical is the default: the cycle goes on to Raider.
      { kind: 'armySettings', player: 0, army: a.id, doctrine: 'raider', reinforce: null, autoSkills: null },
      { kind: 'armySettings', player: 0, army: a.id, doctrine: null, reinforce: true, autoSkills: null },
    ]);
    // Conquer needs a general: the key is refused like the button (no command, a toast).
    expect(ui.tool).toBeNull();
    selection.select([]);
    p.sync();
    expect(ui.runHotkey('KeyC', false)).toBe(false);
  });
});
