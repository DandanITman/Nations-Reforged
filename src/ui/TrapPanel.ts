// The selected own trap (docs/TECH.md section 23.4, GDD 8.8): its kind, state (arming, armed, reloading or
// spent), charges and numbers, and a Re-arm button with its price. Shares the bottom strip with the squad
// and building panels; built when a trap is selected, patched at about 10 Hz.

import { getTrap, type TrapDef } from '../data/traps';
import type { Selection } from '../input/Selection';
import { keyLabel, PANEL_KEYS, type HotkeyAction } from '../input/UiState';
import type { World } from '../sim/World';
import type { Command, Trap } from '../sim/types';
import { rearmOffer } from '../sim/forts';
import { chargesText, rearmText, trapStateText, trapStatsText, TRIGGER_NAMES } from './cityText';
import { cssColor, el, isolatePointer, playerColor, setText } from './dom';
import { costText } from './econText';
import { iconOr } from './iconFiles';
import { LOOP_ICON, TRAP_ICON } from './icons';
import { ActionSet, costRow, panelButton, svgSpan } from './panelKit';

export interface TrapPanelDeps {
  world: World;
  selection: Selection;
  humanPlayer: number;
  issue: (cmd: Command) => void;
  toast: (text: string) => void;
}

export class TrapPanel {
  readonly root: HTMLDivElement;
  private readonly deps: TrapPanelDeps;
  private readonly actions: ActionSet;
  private readonly hotkeys = new Map<string, HotkeyAction>();
  private builtId = -1;
  private state: HTMLSpanElement | null = null;
  private charges: HTMLSpanElement | null = null;

  constructor(parent: HTMLElement, deps: TrapPanelDeps) {
    this.deps = deps;
    this.actions = new ActionSet(deps.toast);
    this.root = el('div', 'rw-panel rw-bpanel rw-trappanel');
    this.root.hidden = true;
    isolatePointer(this.root);
    parent.append(this.root);
  }

  /** Show the selected trap at once, or hide (call every frame; cheap when nothing changed). */
  sync(): void {
    const { world, selection } = this.deps;
    const id = selection.trap;
    const t = id >= 0 ? world.getTrap(id) : undefined;
    if (!t) {
      if (this.builtId !== -1 || !this.root.hidden) this.hide();
      return;
    }
    if (t.id !== this.builtId) this.build(t);
  }

  /** Patch state, charges and the Re-arm button (about 10 Hz). */
  refresh(): void {
    this.sync();
    if (this.builtId < 0) return;
    const t = this.deps.world.getTrap(this.builtId);
    if (!t) return;
    if (this.state) setText(this.state, trapStateText(t));
    if (this.charges) setText(this.charges, chargesText(t));
    this.actions.patch();
  }

  private hide(): void {
    this.builtId = -1;
    this.root.hidden = true;
    this.root.replaceChildren();
    this.actions.clear();
    this.deps.selection.ui.setHotkeys('trap', null);
  }

  private build(t: Trap): void {
    const { world, humanPlayer } = this.deps;
    this.builtId = t.id;
    this.actions.clear();
    this.hotkeys.clear();
    this.root.replaceChildren();
    const def = getTrap(t.type);
    this.root.style.setProperty('--rw-player', cssColor(playerColor(world.players, t.owner)));
    const info = el('div', 'rw-binfo');
    const head = el('div', 'rw-binfo-head');
    const title = el('div', 'rw-binfo-title');
    title.append(el('div', 'rw-binfo-name', def ? def.name : t.type));
    const sub = el('div', 'rw-binfo-sub');
    if (def) sub.append(el('span', '', TRIGGER_NAMES[def.trigger]));
    title.append(sub);
    head.append(svgSpan('rw-bico rw-bico-lg', iconOr('traps', t.type, TRAP_ICON)), title);
    info.append(head);
    this.state = this.row(info, 'State');
    this.charges = this.row(info, 'Charges');
    if (def) info.append(el('div', 'rw-binfo-hint', trapStatsText(def)));
    this.root.append(info);
    if (t.owner === humanPlayer && def) this.root.append(this.rearmSection(t, def));
    this.deps.selection.ui.setHotkeys('trap', t.owner === humanPlayer ? this.hotkeys : null);
    this.root.hidden = false;
    this.refresh();
  }

  private row(parent: HTMLElement, key: string): HTMLSpanElement {
    const r = el('div', 'rw-binfo-row');
    const val = el('span', 'rw-binfo-val');
    r.append(el('span', 'rw-binfo-key', key), val);
    parent.append(r);
    return val;
  }

  private rearmSection(t: Trap, def: TrapDef): HTMLDivElement {
    const box = el('div', 'rw-bbody');
    const section = el('div', 'rw-bsection');
    section.append(el('div', 'rw-bsection-head', 'Trap'));
    const btn = panelButton('rw-rbtn rw-upbtn');
    const top = el('span', 'rw-rbtn-top');
    top.append(svgSpan('rw-bico', iconOr('commands', 'rearm', LOOP_ICON)), el('span', 'rw-rbtn-name', 'Re-arm'));
    const code = PANEL_KEYS[0]!;
    top.append(el('kbd', '', keyLabel(code)));
    const bottom = el('span', 'rw-tbtn-bottom');
    bottom.append(costRow(def.rearmCost));
    const effect = el('span', 'rw-rbtn-effect', `Refill ${def.charges} charges. It arms again after a short wait.`);
    btn.append(top, effect, bottom);
    const id = t.id;
    const action = this.actions.add(
      btn,
      `Re-arm the ${def.name}: ${costText(def.rearmCost)}.`,
      () => rearmText(rearmOffer(this.deps.world, this.deps.humanPlayer, id)),
      () => this.deps.issue({ kind: 'rearmTrap', player: this.deps.humanPlayer, trap: id }),
    );
    this.hotkeys.set(code, (shift) => this.actions.press(action, shift));
    section.append(btn);
    box.append(section);
    return box;
  }
}
