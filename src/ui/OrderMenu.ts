// The army order menu (docs/TECH.md sections 24.7 and 32, GDD 10.3): one icon button per ARMY_ORDERS entry
// (Front Line as Hold and Push) in two rows, its name hidden (the tutorial matches it), its help in the tooltip, greyed with the reason it cannot be given. Orders without
// a target go out at once; the rest start a target tool (UiState.tool: a region, a city, cities in turn, a
// point, a circle, a line, a route or a squad). Used for one army (the army panel) and for every army
// (Send All on the armies bar). Play-test round 8: each button shows its key cap (input/commandKeys.ts
// ARMY_ORDER_KEYS, the rarer orders on Shift); hotkeys() is the map the owner binds while the menu shows.
// Play-test round 10: a menu shows one group of the entries: every army's orders ('army'), the orders
// that need a general ('general', no star: the group is the general's), or all of them (Send All).

import type { Selection } from '../input/Selection';
import { sendArmyOrder } from '../input/armyCommand';
import { makeOrder, targetHint } from '../input/armyTargets';
import { ARMY_ORDER_KEYS, ORDER_KEY_CODES, orderEntryKey } from '../input/commandKeys';
import type { HotkeyAction } from '../input/UiState';
import type { Command } from '../sim/types';
import type { World } from '../sim/World';
import { entryActive, ORDER_ENTRIES, orderEntryReason, sendAllEntryReason, type OrderEntry } from './armyText';
import { ARMY_ORDER_ROWS, GENERAL_ORDER_ROWS, ORDER_ICONS, ORDER_ROWS, orderIconKey } from './commandIcons';
import { el } from './dom';
import { GENERAL_ICON } from './icons';
import { keyCap, panelButton, setKeyCap, svgSpan } from './panelKit';

export interface OrderMenuDeps {
  world: World;
  selection: Selection;
  player: number;
  issue: (cmd: Command) => void;
}

interface OrderButton {
  entry: OrderEntry;
  root: HTMLButtonElement;
  /** Key badge, the entry's key code ('' none) and whether the badge shows it now. */
  kbd: HTMLElement;
  code: string;
  shown: boolean;
  reason: string;
  on: boolean;
}

/** Which entries a menu shows: every army's orders, the general's orders, or all (Send All). */
export type OrderGroup = 'army' | 'general' | 'all';

/** The entries of a group, in ORDER_ENTRIES order. */
export const groupEntries = (group: OrderGroup): readonly OrderEntry[] =>
  group === 'all' ? ORDER_ENTRIES : ORDER_ENTRIES.filter((e) => e.needsGeneral === (group === 'general'));

const ROWS: Readonly<Record<OrderGroup, readonly (readonly string[])[]>> = { army: ARMY_ORDER_ROWS, general: GENERAL_ORDER_ROWS, all: ORDER_ROWS };

/** The key of an order menu entry ('' when it has none). */
export const orderKeyOf = (e: OrderEntry): string => ARMY_ORDER_KEYS[orderEntryKey(e.kind, e.push)] ?? '';

export class OrderMenu {
  readonly root: HTMLDivElement;
  private readonly deps: OrderMenuDeps;
  private readonly singleArmy: boolean;
  private readonly buttons: OrderButton[] = [];
  /** Order hotkeys on panel keys (Idle's H is the Stop key: the input controller runs it). */
  private readonly keys = new Map<string, HotkeyAction>();
  /** Army the menu orders, or -1 for every army (Send All). */
  private army = -1;
  /** Called after an order went out or a tool started (the Send All popover closes). */
  onChosen: (() => void) | null = null;

  constructor(deps: OrderMenuDeps, className = '', group: OrderGroup = 'all') {
    this.deps = deps;
    this.singleArmy = group !== 'all';
    this.root = el('div', `rw-ordermenu ${className}`.trim());
    // Buttons in ORDER_ENTRIES order (refresh walks them so); the DOM lays them out by the group's rows.
    const byKey = new Map<string, HTMLButtonElement>();
    for (const entry of groupEntries(group)) {
      const key = orderIconKey(entry.kind, entry.push);
      const b = panelButton(entry.kind === 'retreat' ? 'rw-obtn rw-obtn-retreat' : 'rw-obtn');
      b.dataset.order = key;
      b.append(svgSpan('rw-obtn-ico', ORDER_ICONS[key]));
      if (entry.needsGeneral && group === 'all') b.append(svgSpan('rw-obtn-gen', GENERAL_ICON));
      b.append(el('span', 'rw-obtn-name rw-sr', entry.name));
      const code = orderKeyOf(entry);
      const kbd = keyCap(code);
      b.append(kbd);
      const button: OrderButton = { entry, root: b, kbd, code, shown: code !== '', reason: '\u0000', on: false };
      b.addEventListener('click', () => this.choose(button));
      if (code !== '' && code !== ORDER_KEY_CODES.stop) this.keys.set(code, () => this.choose(button));
      byKey.set(key, b);
      this.buttons.push(button);
    }
    const rows = ROWS[group].map((keys) => {
      const row = el('div', 'rw-orow');
      for (const k of keys) {
        const b = byKey.get(k);
        if (b === undefined) continue;
        row.append(b);
        byKey.delete(k);
      }
      return row;
    });
    // Any entry not in the layout goes at the end of the last row.
    for (const b of byKey.values()) rows[rows.length - 1]!.append(b);
    this.root.append(...rows);
  }

  /** The order hotkeys, for the owner to bind while the menu shows (UiState.setHotkeys). */
  hotkeys(): Map<string, HotkeyAction> {
    return this.keys;
  }

  /** Point the menu at an army (-1: every army). */
  setArmy(id: number): void {
    if (id === this.army) return;
    this.army = id;
    for (const b of this.buttons) b.reason = '\u0000';
  }

  /** Re-check every button: greyed reason, the army's current order lit, the waiting tool marked (about 10 Hz). */
  refresh(): void {
    const { world, player, selection } = this.deps;
    const army = this.army >= 0 ? world.getArmy(this.army) : undefined;
    if (this.army >= 0 && !army) return;
    const tool = selection.ui.tool;
    // Idle shows H only while the whole army is selected: Stop then ends its order (manual.ts). Not for Send All.
    let whole = army !== undefined;
    if (army) for (let i = 0; i < army.squads.length && whole; i++) if (!selection.has(army.squads[i]!)) whole = false;
    for (const b of this.buttons) {
      const e = b.entry;
      if (b.code === ORDER_KEY_CODES.stop && b.shown !== whole) {
        b.shown = whole;
        setKeyCap(b.kbd, whole ? b.code : '');
      }
      const reason = army ? orderEntryReason(world, army, e) : this.singleArmy ? 'Select or form an army' : sendAllEntryReason(world, player, e);
      const waiting = tool !== null && tool.kind === 'army' && tool.army === this.army && tool.order === e.kind && tool.push === e.push;
      const on = waiting || (army !== undefined && entryActive(army, e));
      if (on !== b.on) {
        b.on = on;
        b.root.classList.toggle('on', on);
      }
      b.root.classList.toggle('waiting', waiting);
      if (reason === b.reason) continue;
      b.reason = reason;
      b.root.classList.toggle('off', reason !== '');
      const hint = e.mode === 'none' ? 'Click to give the order.' : `Click, then: ${lower(targetHint(e.kind))}.`;
      const gen = e.needsGeneral && !this.singleArmy ? ' Needs a general.' : '';
      // "Front Line: Hold" reads "Front Line (Hold)" so the tooltip's name ends at the first colon.
      const name = e.name.replace(/^(.+): (.+)$/, '$1 ($2)');
      b.root.title = `${name}: ${e.help}${gen}\n${hint}` + (reason !== '' ? `\n${reason}` : '');
    }
  }

  private choose(b: OrderButton): void {
    const { world, player, selection, issue } = this.deps;
    const army = this.army >= 0 ? world.getArmy(this.army) : undefined;
    const e = b.entry;
    const reason = army ? orderEntryReason(world, army, e) : this.singleArmy ? 'Select or form an army' : this.army < 0 ? sendAllEntryReason(world, player, e) : 'That army is gone';
    if (reason !== '') {
      selection.ui.toast(reason);
      b.root.classList.remove('deny');
      void b.root.offsetWidth;
      b.root.classList.add('deny');
      return;
    }
    const ui = selection.ui;
    // Clicking the waiting order again puts the tool away.
    const tool = ui.tool;
    if (tool !== null && tool.kind === 'army' && tool.army === this.army && tool.order === e.kind && tool.push === e.push) {
      ui.setTool(null);
      return;
    }
    if (e.mode === 'none') {
      const order = makeOrder(e.kind, e.push, { mode: 'none' });
      if (order && sendArmyOrder(world, issue, (t) => ui.toast(t), player, this.army, order)) this.onChosen?.();
      return;
    }
    ui.setTool({ kind: 'army', army: this.army, order: e.kind, push: e.push });
    this.onChosen?.();
  }
}

const lower = (s: string): string => (s.length > 0 ? s[0]!.toLowerCase() + s.slice(1) : s);
