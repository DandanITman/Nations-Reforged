// The army dock (docs/TECH.md sections 24.7 and 32, GDD 10) sits below the squad panel. The order slots
// stay visible for free squads. Left: army name, general mark, squads and soldiers, and label. Middle: the
// order menu (every army order as an icon, target picking, Retreat among them). Right: the doctrine as three
// joined icons, then Reinforce (a switch), Leave Army for part of an army, and Disband. A retreating army
// shows it with the rw-army-retreating class. Play-test round 8: every button shows its key cap
// (input/commandKeys.ts) and the panel binds the order keys while it shows; one key cycles the doctrine.
// Play-test round 10: the middle shows every army's orders only; the orders that need a general (Conquer
// City, Chain Conquest, Siege, Front Line) stay visible beside them and explain when a general is needed.

import { DOCTRINES, type Doctrine } from '../data/armies';
import type { Selection } from '../input/Selection';
import { hasGeneral } from '../input/armyCommand';
import { ARMY_PANEL_KEYS } from '../input/commandKeys';
import type { HotkeyAction } from '../input/UiState';
import type { Command } from '../sim/types';
import type { World } from '../sim/World';
import { armyCandidates, armySoldiers, armyStateText, selectedArmy } from './armyText';
import { aliveCount, woundedCount } from './squadStatus';
import { auraLine, auraOutside, auraTitle, auraView } from './generalAura';
import { DISBAND_ICON, DOCTRINE_ICONS, REINFORCE_ICON } from './commandIcons';
import { cssColor, el, isolatePointer, playerColor, setText } from './dom';
import { iconOr } from './iconFiles';
import { ARMY_ICON, GENERAL_ICON, MEN_ICON } from './icons';
import { OrderMenu } from './OrderMenu';
import { iconButton, keyCap, setKeyCap, setGeneralMark, svgSpan } from './panelKit';

/** Hotkey owner of the army panel (the order menu and the side buttons). */
export const ARMY_KEYS_OWNER = 'army';

export interface ArmyPanelDeps {
  world: World;
  selection: Selection;
  humanPlayer: number;
  issue: (cmd: Command) => void;
}

const DOCTRINE_ORDER: readonly Doctrine[] = ['bold', 'methodical', 'raider'];

const forceSize = (squads: number, troops: number): string =>
  `${squads} ${squads === 1 ? 'squad' : 'squads'} · ${troops} ${troops === 1 ? 'troop' : 'troops'}`;

export class ArmyPanel {
  readonly root: HTMLDivElement;
  private readonly deps: ArmyPanelDeps;
  private readonly id: HTMLDivElement;
  private readonly name: HTMLSpanElement;
  private readonly general: HTMLSpanElement;
  private readonly size: HTMLSpanElement;
  private readonly wounded = el('div', 'rw-army-wounded');
  private readonly label: HTMLDivElement;
  /** Play-test round 12: the general's aura and how many squads stand in it (hidden without a general). */
  private readonly aura: HTMLDivElement;
  private auraTip = '';
  private readonly disband: HTMLButtonElement;
  private readonly menu: OrderMenu;
  /** The general's orders stay visible as the army gains or loses an officer. */
  private readonly genMenu: OrderMenu;
  private readonly genBox: HTMLDivElement;
  private readonly doctrineButtons = new Map<Doctrine, HTMLButtonElement>();
  private readonly reinforce: HTMLButtonElement;
  private army = -1;
  private dirty = true;
  private idTitle = '';
  /** The order menu's keys and the side buttons' keys, bound while the panel shows. */
  private readonly hotkeys = new Map<string, HotkeyAction>();

  constructor(parent: HTMLElement, deps: ArmyPanelDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-panel rw-army');
    this.root.hidden = true;

    this.id = el('div', 'rw-army-id');
    const title = el('div', 'rw-army-title');
    this.name = el('span', 'rw-army-name');
    this.general = svgSpan('rw-army-gen', GENERAL_ICON);
    title.append(svgSpan('rw-bico', ARMY_ICON), this.name, this.general);
    const sizeRow = el('div', 'rw-army-size');
    this.size = el('span', '');
    sizeRow.append(svgSpan('rw-mico', MEN_ICON), this.size);
    this.label = el('div', 'rw-army-label');
    this.aura = el('div', 'rw-army-aura');
    this.aura.hidden = true;
    this.id.append(title, sizeRow, this.aura, this.wounded, this.label);

    const menuDeps = { world: deps.world, selection: deps.selection, player: deps.humanPlayer, issue: deps.issue };
    this.menu = new OrderMenu(menuDeps, 'rw-ordermenu-army', 'army');
    this.genMenu = new OrderMenu(menuDeps, 'rw-ordermenu-gen', 'general');
    this.genBox = el('div', 'rw-army-gencmds');
    this.genBox.title = "The general's orders: they need a general in the army.";
    this.genBox.append(svgSpan('rw-army-gencmds-ico', iconOr('commands', 'generalOrders', GENERAL_ICON)), this.genMenu.root);

    const side = el('div', 'rw-army-side');
    const docRow = el('div', 'rw-army-docrow');
    const docKey = keyCap(ARMY_PANEL_KEYS.doctrine, 'rw-stance-key');
    docKey.title = 'Doctrine (Shift + Z): cycle Bold, Methodical, Raider.';
    const doctrines = el('div', 'rw-seg rw-army-doctrines');
    for (const d of DOCTRINE_ORDER) {
      const def = DOCTRINES[d];
      const b = iconButton('rw-ibtn-sm rw-doctrine-btn', DOCTRINE_ICONS[d], def.name).root;
      b.title = `${def.name} doctrine: ${def.help}\nShift + Z cycles the doctrines.`;
      b.addEventListener('click', () => this.settings({ doctrine: d }));
      doctrines.append(b);
      this.doctrineButtons.set(d, b);
    }
    docRow.append(docKey, doctrines);
    const acts = el('div', 'rw-army-acts');
    const reinforce = iconButton('rw-ibtn-sm rw-reinforce-btn', REINFORCE_ICON, 'Reinforce');
    setKeyCap(reinforce.kbd, ARMY_PANEL_KEYS.reinforce);
    this.reinforce = reinforce.root;
    this.reinforce.title = 'Reinforce\nNew troops, priests and supply wagons join this army and march to it. Click to switch on or off.';
    const toggleReinforce = (): void => {
      const a = this.currentArmy();
      if (a) this.settings({ reinforce: !a.reinforce });
    };
    this.reinforce.addEventListener('click', toggleReinforce);
    const disband = iconButton('rw-ibtn-sm rw-danger rw-disband-btn', DISBAND_ICON, 'Disband');
    setKeyCap(disband.kbd, ARMY_PANEL_KEYS.disband);
    this.disband = disband.root;
    this.disband.title = 'Disband: break up the army. Its squads stay where they are.';
    const disbandArmy = (): void => {
      if (this.army >= 0) deps.issue({ kind: 'disbandArmy', player: deps.humanPlayer, army: this.army });
    };
    this.disband.addEventListener('click', disbandArmy);
    acts.append(this.reinforce, this.disband);
    side.append(docRow, acts);
    for (const [code, run] of this.menu.hotkeys()) this.hotkeys.set(code, run);
    for (const [code, run] of this.genMenu.hotkeys()) this.hotkeys.set(code, run);
    this.hotkeys.set(ARMY_PANEL_KEYS.doctrine, () => this.cycleDoctrine());
    this.hotkeys.set(ARMY_PANEL_KEYS.reinforce, toggleReinforce);
    this.hotkeys.set(ARMY_PANEL_KEYS.disband, disbandArmy);

    this.root.append(this.id, this.menu.root, this.genBox, side);
    isolatePointer(this.root);
    parent.append(this.root);
    deps.selection.onChange(() => {
      this.dirty = true;
    });
  }

  /** The army shown, or -1. */
  get shownArmy(): number {
    return this.army;
  }

  /** Follow the selection at once (call every frame; cheap when nothing changed). */
  sync(): void {
    if (!this.dirty && (this.army < 0 || this.deps.world.getArmy(this.army))) return;
    this.dirty = false;
    const { world, selection, humanPlayer } = this.deps;
    const a = selectedArmy(world, selection.selected, humanPlayer);
    const id = a ? a.id : -1;
    const show = a !== null || armyCandidates(world, selection.selected, humanPlayer).length > 0;
    if (id === this.army && this.root.hidden === !show) return;
    this.army = id;
    this.root.hidden = !show;
    this.root.classList.toggle('rw-no-army', id < 0);
    if (id < 0) {
      this.root.classList.remove('rw-army-retreating');
      this.reinforce.classList.remove('on');
      for (const button of this.doctrineButtons.values()) button.classList.remove('on');
    }
    selection.ui.setHotkeys(ARMY_KEYS_OWNER, id >= 0 ? this.hotkeys : null);
    this.menu.setArmy(id);
    this.genMenu.setArmy(id);
    if (a) this.root.style.setProperty('--rw-player', cssColor(playerColor(world.players, a.owner)));
    if (show) this.refresh();
  }

  /** Patch names, counts, settings and the order buttons (about 10 Hz). */
  refresh(): void {
    // Squads join and leave armies between selection events.
    this.dirty = true;
    this.sync();
    if (this.root.hidden) return;
    const a = this.currentArmy();
    const { world, selection, humanPlayer } = this.deps;
    if (!a) {
      const ids = armyCandidates(world, selection.selected, humanPlayer);
      const mixed = ids.some(id => world.getSquad(id)!.army >= 0);
      const troops = ids.reduce((n, id) => n + aliveCount(world.getSquad(id)!), 0);
      this.idTitle = '';
      this.id.title = 'Select an army, or press Enter to form one from the selected squads.';
      this.general.hidden = true;
      this.aura.hidden = true;
      this.wounded.hidden = true;
      setText(this.name, mixed ? 'Selection' : 'Unassigned');
      setText(this.size, forceSize(ids.length, troops));
      setText(this.label, mixed ? 'Select an army' : 'Form an army');
      this.menu.refresh();
      this.genMenu.refresh();
      return;
    }
    const general = hasGeneral(world, a);
    const soldiers = armySoldiers(world, a);
    let wounded = 0;
    for (const id of a.squads) {
      const sq = world.getSquad(id);
      if (sq && !sq.destroyed) wounded += woundedCount(sq);
    }
    this.wounded.hidden = false;
    setText(this.wounded, 'Wounded · ' + wounded);
    setText(this.name, a.name);
    setGeneralMark(this.general, general ? world.getSquad(a.general) : undefined);
    setText(this.size, forceSize(a.squads.length, soldiers));
    const state = armyStateText(a);
    setText(this.label, state);
    // Play-test round 12: the aura line, amber while squads stand outside it.
    const aura = general ? auraView(world, a) : null;
    this.aura.hidden = aura === null;
    if (aura) {
      setText(this.aura, auraLine(aura));
      this.aura.classList.toggle('rw-army-aura-out', auraOutside(aura) > 0 || aura.sheltered);
      const tip = auraTitle(aura);
      if (tip !== this.auraTip) {
        this.auraTip = tip;
        this.aura.title = tip;
      }
    }
    const title = `${a.name}:${a.squads.length} squads, ${soldiers} soldiers\n${general ? 'Led by a general' : 'No general (smart orders need one)'}\n${state}`;
    if (title !== this.idTitle) {
      this.idTitle = title;
      this.id.title = title;
    }
    for (const [d, b] of this.doctrineButtons) b.classList.toggle('on', d === a.doctrine);
    this.root.classList.toggle('rw-army-retreating', a.order.kind === 'retreat');
    this.reinforce.classList.toggle('on', a.reinforce);
    this.menu.refresh();
    this.genMenu.refresh();
  }

  private currentArmy(): ReturnType<World['getArmy']> {
    return this.army >= 0 ? this.deps.world.getArmy(this.army) : undefined;
  }

  private settings(patch: { doctrine?: Doctrine; reinforce?: boolean }): void {
    if (this.army < 0) return;
    this.deps.issue({
      kind: 'armySettings',
      player: this.deps.humanPlayer,
      army: this.army,
      doctrine: patch.doctrine ?? null,
      reinforce: patch.reinforce ?? null,
      autoSkills: null,
    });
  }

  /** Shift + Z: the next doctrine after the army's (Bold, Methodical, Raider, then Bold again). */
  private cycleDoctrine(): void {
    const a = this.currentArmy();
    if (!a) return;
    const i = DOCTRINE_ORDER.indexOf(a.doctrine);
    this.settings({ doctrine: DOCTRINE_ORDER[(i + 1) % DOCTRINE_ORDER.length]! });
  }

}
