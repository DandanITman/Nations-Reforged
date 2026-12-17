// The armies bar (docs/TECH.md sections 24.7 and 32, GDD 10.1): a compact row at the bottom left, above the
// squad panel. Make Army (from the selected military squads) and Send All (an order menu that gives one order
// to every army) as icon buttons, then a one-line chip per own army with its name, general mark, squad count
// and its order as an icon (the label is in the tooltip). A click on a
// chip selects the army's squads, a double click jumps the camera there, a right click adds the selected
// squads to it. Play-test round 8: Make Army (backquote) and Send All (Shift + backquote) show their key
// caps; while the Send All menu is open its order keys (the army panel's) give the order to every army.

import type { Selection } from '../input/Selection';
import { armiesOf, hasGeneral } from '../input/armyCommand';
import { ARMIES_BAR_KEYS } from '../input/commandKeys';
import { SEND_ALL_KEYS, type HotkeyAction } from '../input/UiState';
import { groupCentre } from '../input/squadQueries';
import type { RTSCamera } from '../render/camera/RTSCamera';
import type { Army, Command } from '../sim/types';
import type { World } from '../sim/World';
import { armyCandidates, armySquadIds, armyTitle, makeArmyReason, selectedArmy } from './armyText';
import { ORDER_ICONS, orderIconKey } from './commandIcons';
import { cssColor, el, isolatePointer, playerColor, setText } from './dom';
import { ARMY_ICON, GENERAL_ICON, PLUS_ICON, SEND_ICON } from './icons';
import { OrderMenu } from './OrderMenu';
import { iconButton, panelButton, setKeyCap, setGeneralMark, svgSpan } from './panelKit';

/** Hotkey owner of Make Army and Send All. */
const ARMIES_KEYS_OWNER = 'armies';

export interface ArmiesBarDeps {
  world: World;
  selection: Selection;
  camera: RTSCamera;
  humanPlayer: number;
  issue: (cmd: Command) => void;
}

interface Chip {
  army: number;
  root: HTMLButtonElement;
  name: HTMLSpanElement;
  count: HTMLSpanElement;
  general: HTMLSpanElement;
  state: HTMLSpanElement;
  stateKey: string;
  title: string;
}

export class ArmiesBar {
  readonly root: HTMLDivElement;
  private readonly deps: ArmiesBarDeps;
  private readonly make: HTMLButtonElement;
  private readonly send: HTMLButtonElement;
  private readonly sendBox: HTMLDivElement;
  private readonly sendMenu: OrderMenu;
  private readonly list: HTMLDivElement;
  private readonly chips: Chip[] = [];
  private listKey = '';
  private makeReason = '\u0000';
  private sendOpen = false;
  private readonly centre = { x: 0, z: 0 };
  /** Make Army and Send All keys, bound while the bar shows. */
  private readonly hotkeys = new Map<string, HotkeyAction>();
  private keysBound = false;

  constructor(parent: HTMLElement, deps: ArmiesBarDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-panel rw-armies');
    this.root.hidden = true;
    this.make = armiesButton(PLUS_ICON, 'Make Army', ARMIES_BAR_KEYS.makeArmy);
    this.make.addEventListener('click', () => this.makeArmy());
    this.hotkeys.set(ARMIES_BAR_KEYS.makeArmy, () => this.makeArmy());

    const sendWrap = el('div', 'rw-armies-send');
    this.send = armiesButton(SEND_ICON, 'Send All', ARMIES_BAR_KEYS.sendAll);
    this.send.title = 'Send All: give one order to every army. While it is open the order keys go to every army.';
    this.send.addEventListener('click', () => this.setSendOpen(!this.sendOpen));
    this.hotkeys.set(ARMIES_BAR_KEYS.sendAll, () => this.setSendOpen(!this.sendOpen));
    this.sendBox = el('div', 'rw-panel rw-armies-pop');
    this.sendBox.hidden = true;
    this.sendBox.append(el('div', 'rw-bsection-head', 'Send all armies'));
    this.sendMenu = new OrderMenu({ world: deps.world, selection: deps.selection, player: deps.humanPlayer, issue: deps.issue }, 'rw-ordermenu-all');
    this.sendMenu.setArmy(-1);
    this.sendMenu.onChosen = () => this.setSendOpen(false);
    this.sendBox.append(this.sendMenu.root);
    sendWrap.append(this.send, this.sendBox);

    this.list = el('div', 'rw-armies-list');
    this.root.append(this.make, sendWrap, this.list);
    isolatePointer(this.root);
    parent.append(this.root);
  }

  /** Close the Send All menu. True when it was open. */
  closeMenu(): boolean {
    if (!this.sendOpen) return false;
    this.setSendOpen(false);
    return true;
  }

  /** Rebuild the chips when the armies change, patch counts and labels (about 10 Hz). */
  refresh(): void {
    const { world, selection, humanPlayer } = this.deps;
    const armies = armiesOf(world, humanPlayer);
    const candidates = armyCandidates(world, selection.selected, humanPlayer);
    const show = armies.length > 0 || candidates.length > 0;
    if (this.root.hidden === show) this.root.hidden = !show;
    if (this.keysBound !== show) {
      this.keysBound = show;
      selection.ui.setHotkeys(ARMIES_KEYS_OWNER, show ? this.hotkeys : null);
    }
    if (!show) {
      if (this.sendOpen) this.setSendOpen(false);
      return;
    }
    let key = '';
    for (const a of armies) key += `${a.id},`;
    if (key !== this.listKey) this.rebuild(armies, key);
    const current = selectedArmy(world, selection.selected, humanPlayer);
    for (let i = 0; i < this.chips.length; i++) {
      const chip = this.chips[i]!;
      const a = armies[i]!;
      setText(chip.name, a.name);
      setText(chip.count, String(a.squads.length));
      setGeneralMark(chip.general, hasGeneral(world, a) ? world.getSquad(a.general) : undefined);
      const k = orderIconKey(a.order.kind, a.order.kind === 'frontLine' && a.order.push);
      if (k !== chip.stateKey) {
        chip.stateKey = k;
        chip.state.innerHTML = a.order.kind === 'none' ? '' : ORDER_ICONS[k];
      }
      chip.root.classList.toggle('on', current !== null && current.id === a.id);
      const title = armyTitle(world, a);
      if (title !== chip.title) {
        chip.title = title;
        chip.root.title = title;
      }
    }
    const reason = makeArmyReason(world, selection.selected, humanPlayer);
    if (reason !== this.makeReason) {
      this.makeReason = reason;
      this.make.classList.toggle('off', reason !== '');
      this.make.title = 'Make Army: a new army from the selected military squads.' + (reason !== '' ? `\n${reason}` : '');
    }
    this.send.classList.toggle('off', armies.length === 0);
    if (this.sendOpen) this.sendMenu.refresh();
  }

  private rebuild(armies: readonly Army[], key: string): void {
    this.listKey = key;
    this.chips.length = 0;
    const nodes: HTMLElement[] = [];
    const color = cssColor(playerColor(this.deps.world.players, this.deps.humanPlayer));
    for (const a of armies) {
      const root = panelButton('rw-achip');
      root.style.setProperty('--rw-player', color);
      const name = el('span', 'rw-achip-name');
      const general = svgSpan('rw-achip-gen', GENERAL_ICON);
      const count = el('span', 'rw-achip-count');
      const state = el('span', 'rw-achip-state');
      root.append(svgSpan('rw-achip-ico', ARMY_ICON), name, general, count, state);
      const id = a.id;
      root.addEventListener('click', () => this.selectArmy(id));
      root.addEventListener('dblclick', () => this.jumpTo(id));
      root.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        this.addSelected(id);
      });
      nodes.push(root);
      this.chips.push({ army: id, root, name, count, general, state, stateKey: '', title: '' });
    }
    this.list.replaceChildren(...nodes);
  }

  private setSendOpen(open: boolean): void {
    if (open && armiesOf(this.deps.world, this.deps.humanPlayer).length === 0) {
      this.deps.selection.ui.toast('You have no armies');
      return;
    }
    this.sendOpen = open;
    this.sendBox.hidden = !open;
    this.send.classList.toggle('on', open);
    this.deps.selection.ui.setHotkeys(SEND_ALL_KEYS, open ? this.sendMenu.hotkeys() : null);
    if (open) this.sendMenu.refresh();
  }

  private makeArmy(): void {
    const { world, selection, humanPlayer, issue } = this.deps;
    const reason = makeArmyReason(world, selection.selected, humanPlayer);
    if (reason !== '') {
      selection.ui.toast(reason);
      this.make.classList.remove('deny');
      void this.make.offsetWidth;
      this.make.classList.add('deny');
      return;
    }
    issue({ kind: 'createArmy', player: humanPlayer, squadIds: armyCandidates(world, selection.selected, humanPlayer) });
  }

  private selectArmy(id: number): void {
    const { world, selection } = this.deps;
    const a = world.getArmy(id);
    if (!a) return;
    const ids = armySquadIds(world, a);
    if (ids.length > 0) selection.selectArmy(a.id, ids);
  }

  private jumpTo(id: number): void {
    const { world, camera } = this.deps;
    const a = world.getArmy(id);
    if (a && groupCentre(world, armySquadIds(world, a), 1, this.centre)) camera.focus(this.centre.x, this.centre.z);
  }

  /** Right click on a chip: the selected own military squads join that army. */
  private addSelected(id: number): void {
    const { world, selection, humanPlayer, issue } = this.deps;
    const ids = armyCandidates(world, selection.selected, humanPlayer).filter((sid) => world.getSquad(sid)?.army !== id);
    if (ids.length === 0) {
      selection.ui.toast('Select military squads to add');
      return;
    }
    issue({ kind: 'armyAdd', player: humanPlayer, army: id, squadIds: ids });
  }
}

/** A small icon button of the bar with its key cap; its hidden name keeps the tutorial's "Make Army" match. */
function armiesButton(icon: string, label: string, code: string): HTMLButtonElement {
  const b = iconButton('rw-ibtn-sm rw-armies-btn', icon, label);
  b.name.classList.add('rw-btn-label');
  setKeyCap(b.kbd, code);
  return b.root;
}
