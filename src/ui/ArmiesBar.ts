// Armies temporarily replaces the selection dock. Opening it leaves the selection alone.
import { abilitiesOf } from '../data/abilities';
import { NATIONS } from '../data/nations';
import type { Selection } from '../input/Selection';
import { armiesOf } from '../input/armyCommand';
import { ARMIES_BAR_KEYS, SQUAD_BUTTON_KEYS } from '../input/commandKeys';
import type { HotkeyAction } from '../input/UiState';
import { groupCentre } from '../input/squadQueries';
import type { RTSCamera } from '../render/camera/RTSCamera';
import { slotOf } from '../sim/abilities';
import { joinsArmies } from '../sim/armies';
import { squadHealth } from '../sim/combat/health';
import type { Army, Command, Squad } from '../sim/types';
import type { World } from '../sim/World';
import { armyCandidates, armySquadIds, armyTitle, makeArmyReason, selectedArmy } from './armyText';
import { unitTypeIconUrl } from './badge';
import { JOIN_ICON } from './commandIcons';
import { cssColor, el, isolatePointer, playerColor, setText } from './dom';
import { healthCss, healthLine } from './healthBar';
import { setAuraHover } from './generalAura';
import { iconOr } from './iconFiles';
import { ARMY_ICON, PLUS_ICON, POP_ICON, SEND_ICON } from './icons';
import { iconButton, panelButton, setKeyCap } from './panelKit';
import { aliveCount, hurtShare, tileTip } from './squadStatus';

export interface ArmiesBarDeps {
  world: World;
  selection: Selection;
  camera: RTSCamera;
  humanPlayer: number;
  issue: (cmd: Command) => void;
  organize?: HTMLElement;
}

interface Portrait {
  root: HTMLButtonElement;
  count: HTMLSpanElement;
  fill: HTMLSpanElement;
  wound: HTMLSpanElement;
}

interface Regiment {
  root: HTMLDivElement;
  header: HTMLButtonElement;
  total: HTMLSpanElement;
  tiles: Portrait[];
}

export class ArmiesBar {
  readonly root = el('div', 'rw-panel rw-armies');
  private readonly make: HTMLButtonElement;
  private readonly toggle: HTMLButtonElement;
  private readonly join: HTMLButtonElement;
  private choosingArmy = false;
  private readonly list = el('div', 'rw-armies-list');
  private readonly groups: Regiment[] = [];
  private readonly centre = { x: 0, z: 0 };
  private readonly hotkeys = new Map<string, HotkeyAction>();
  private readonly deps: ArmiesBarDeps;
  private readonly hint = el('div', 'rw-roster-hint');
  private makeReason = '\u0000';
  private listKey = '';

  constructor(parent: HTMLElement, deps: ArmiesBarDeps) {
    this.deps = deps;
    const toggle = iconButton('rw-roster-btn', iconOr('commands', 'generalOrders', ARMY_ICON), 'Armies');
    this.toggle = toggle.root;
    setKeyCap(toggle.kbd, ARMIES_BAR_KEYS.roster);
    toggle.name.classList.remove('rw-sr');
    this.toggle.addEventListener('click', () => this.toggleRoster());
    const make = iconButton('rw-armies-btn', iconOr('commands', 'makeArmy', PLUS_ICON), 'Make Army', 'Enter');
    this.make = make.root;
    this.make.hidden = true;
    this.make.addEventListener('click', () => this.makeArmy());
    const join = iconButton('rw-assign-btn', JOIN_ICON, 'Join an army');
    this.join = join.root;
    this.join.hidden = true;
    setKeyCap(join.kbd, SQUAD_BUTTON_KEYS.addToArmy);
    this.join.addEventListener('click', () => this.chooseArmy());
    const slot = el('div', 'rw-roster-slot');
    slot.append(this.toggle);
    this.root.append(slot, this.hint, this.list);
    (deps.organize ?? this.root).append(this.make, this.join);
    isolatePointer(this.root);
    parent.append(this.root);
    this.hotkeys.set(ARMIES_BAR_KEYS.roster, shift => { if (!shift) this.toggleRoster(); });
    const { selection, humanPlayer, world } = deps;
    const { ui } = selection;
    ui.setHotkeys('armies', this.hotkeys);
    selection.onChange(() => {
      // A new non-military selection needs its own controls back immediately.
      if (ui.armyRoster && !armyCandidates(world, selection.selected, humanPlayer).length) ui.setArmyRoster(false);
      this.refresh();
    });
    ui.onChange(() => {
      if (ui.tool?.kind === 'armyPick' && !ui.armyRoster && armyCandidates(world, selection.selected, humanPlayer).length) {
        ui.setArmyRoster(true);
      }
      if (this.root.classList.contains('rw-roster-open') !== ui.armyRoster) this.refresh();
    });
    ui.addCloser(() => {
      if (!ui.armyRoster) return false;
      if (this.choosingArmy) {
        this.choosingArmy = false;
        this.refresh();
      } else ui.setArmyRoster(false);
      return true;
    });
    this.refresh();
  }

  private chooseArmy(): void {
    if (this.join.hidden) return;
    if (!armiesOf(this.deps.world, this.deps.humanPlayer).length) {
      return this.deps.selection.ui.toast('Form an army first');
    }
    this.choosingArmy = !this.choosingArmy;
    this.deps.selection.ui.setArmyRoster(true);
    if (this.choosingArmy) this.deps.selection.ui.toast('Choose an army to join', 'info');
    this.refresh();
  }

  private toggleRoster(): void {
    const { ui } = this.deps.selection;
    ui.setPlacing(null);
    ui.setPlacingTrap(null);
    ui.setTool(null);
    ui.setFortGhost(null, false);
    ui.setArmyRoster(!ui.armyRoster);
  }

  private reserves(): Squad[] {
    const { world, humanPlayer } = this.deps;
    return world.squads.filter(sq => sq.owner === humanPlayer && sq.army < 0 && sq.garrison < 0 && !sq.destroyed && joinsArmies(sq));
  }

  /** Patch the portraits in place. A membership or unit type change rebuilds their groups. */
  refresh(): void {
    const { world, selection, humanPlayer } = this.deps;
    const armies = armiesOf(world, humanPlayer);
    const candidates = armyCandidates(world, selection.selected, humanPlayer);
    const expanded = selection.ui.armyRoster;
    if (!expanded) {
      this.choosingArmy = false;
      if (this.root.classList.contains('rw-roster-open')) setAuraHover(selection, null);
    }
    this.root.classList.toggle('rw-roster-open', expanded);
    this.toggle.classList.toggle('on', expanded);
    this.toggle.setAttribute('aria-expanded', String(expanded));
    this.toggle.title = expanded ? 'Armies: return to the selection panel (Esc).' : 'Armies: view squads, form armies and give orders.';
    const current = selectedArmy(world, selection.selected, humanPlayer);
    const free = candidates.length > 0 && candidates.every(id => world.getSquad(id)?.army === -1);
    this.join.hidden = !free;
    this.join.classList.toggle('off', !armies.length);
    this.join.title = armies.length ? 'Join an army: choose its name or a portrait.' : 'Join an army: form an army first.';
    if (free && !this.hotkeys.has(SQUAD_BUTTON_KEYS.addToArmy)) this.hotkeys.set(SQUAD_BUTTON_KEYS.addToArmy, () => this.chooseArmy());
    if (!free || !armies.length) this.choosingArmy = false;
    if (!free) this.hotkeys.delete(SQUAD_BUTTON_KEYS.addToArmy);
    this.join.classList.toggle('on', this.choosingArmy);
    this.root.classList.toggle('rw-choosing-army', this.choosingArmy);
    const reason = makeArmyReason(world, selection.selected, humanPlayer);
    if (reason !== this.makeReason) {
      this.makeReason = reason;
      this.make.classList.toggle('off', reason !== '');
      this.make.title = 'Make Army: form a new army from the selected military squads.' + (reason ? '\n' + reason : '');
      if (!reason) this.hotkeys.set('Enter', () => this.makeArmy());
      else this.hotkeys.delete('Enter');
    }
    this.make.hidden = !candidates.length || (current !== null && reason !== '');
    this.hint.hidden = !expanded || candidates.length > 0;
    if (!expanded) {
      if (this.groups.length) {
        this.groups.length = 0;
        this.listKey = '';
        this.list.replaceChildren();
      }
      return;
    }
    const groups: { army?: Army; members: Squad[] }[] = [];
    const reserves = this.reserves();
    if (reserves.length) groups.push({ members: reserves });
    setText(this.hint, armies.length || reserves.length
      ? 'Select an army by name or choose individual squads.'
      : 'No troops available. Train soldiers or bring them out of garrison to form an army.');
    for (const army of armies) {
      const members: Squad[] = [];
      for (const id of armySquadIds(world, army)) {
        const sq = world.getSquad(id);
        if (!sq || sq.destroyed || sq.owner !== humanPlayer) continue;
        if (id === army.general) members.unshift(sq);
        else members.push(sq);
      }
      groups.push({ army, members });
    }
    const key = groups.map(({ army, members }) => String(army?.id ?? -1) + ':' +
      members.map(s => s.id + '/' + s.type.id).join(',')).join('|');
    if (key !== this.listKey) {
      this.listKey = key;
      this.groups.length = 0;
      for (const { army, members } of groups) this.groups.push(this.buildGroup(army, members));
      this.list.replaceChildren(...this.groups.map(g => g.root));
    }
    for (const [i, group] of this.groups.entries()) {
      const { army, members } = groups[i]!;
      let total = 0;
      for (const [j, sq] of members.entries()) {
        const alive = aliveCount(sq);
        total += alive;
        this.patchPortrait(group.tiles[j]!, sq, alive);
      }
      setText(group.total, total + (total === 1 ? ' troop' : ' troops'));
      group.header.classList.toggle('on', army ? army.id === current?.id : free);
      group.header.title = army ? armyTitle(world, army) : 'Select all unassigned troops.';
    }
  }

  private buildGroup(army: Army | undefined, members: Squad[]): Regiment {
    const root = el('div', 'rw-regiment');
    const flag = iconButton(army ? 'rw-achip' : 'rw-achip rw-reserves', army ? SEND_ICON : POP_ICON, army?.name ?? 'Unassigned');
    const header = flag.root;
    const total = el('span', 'rw-achip-count');
    const row = el('div', 'rw-roster-portraits');
    const tiles: Portrait[] = [];
    const id = army?.id ?? -1;
    // Keep name and count in the same hit target, including double-click and right-click.
    const caption = el('span', 'rw-achip-caption');
    flag.name.className = 'rw-achip-name';
    caption.append(flag.name, total);
    header.append(caption);
    header.addEventListener('click', () => {
      if (army && this.choosingArmy) this.addSelected(id);
      else if (army) this.selectArmy(id);
      else {
        this.leavePlacement();
        this.deps.selection.select(this.reserves().map(s => s.id));
      }
    });
    if (army) {
      header.addEventListener('dblclick', () => this.jumpTo(id));
      header.addEventListener('contextmenu', e => {
        e.preventDefault();
        this.addSelected(id);
      });
    }
    root.append(header, row);
    const color = playerColor(this.deps.world.players, this.deps.humanPlayer);
    for (const sq of members) {
      const tile = panelButton('rw-roster-unit');
      tile.dataset.id = String(sq.id);
      tile.style.setProperty('--rw-player', cssColor(color));
      const icon = el('img');
      icon.draggable = false;
      icon.alt = '';
      icon.src = unitTypeIconUrl(color, sq.type);
      const count = el('span', 'rw-tile-count');
      const bar = el('span', 'rw-tile-bar');
      const fill = el('span', 'rw-tile-fill');
      const wound = el('span', 'rw-tile-wound');
      bar.append(fill, wound);
      tile.append(icon, count, bar);
      row.append(tile);
      const squadId = sq.id;
      tile.addEventListener('click', e => this.pickPortrait(squadId, e.shiftKey));
      tiles.push({ root: tile, count, fill, wound });
    }
    return { root, header, total, tiles };
  }

  private patchPortrait(tile: Portrait, sq: Squad, alive: number): void {
    const { selection } = this.deps;
    const h = squadHealth(sq);
    const percent = Math.round(h.share * 100);
    const wounded = Math.min(100 - percent, Math.round(hurtShare(sq) * 100));
    const auto = abilitiesOf(sq.type).filter(def => slotOf(sq, def.id)?.auto);
    const tool = selection.ui.tool;
    const pick = this.choosingArmy && sq.army >= 0 ? 'Join this army.'
      : tool?.kind === 'armyPick' ? (tool.add ? 'Add to army.' : 'Remove from army.') + ' Hold Shift to keep picking.'
      : 'Click to select this squad. Shift+click to add or remove it from the selection.';
    tile.root.classList.toggle('on', selection.has(sq.id));
    tile.root.classList.toggle('rw-automatic', auto.length > 0);
    setText(tile.count, sq.type.special === 'general' || sq.type.special === 'hero' ? '★' : String(alive));
    tile.fill.style.width = percent + '%';
    tile.fill.style.background = healthCss(h.share);
    tile.wound.hidden = !wounded;
    tile.wound.style.left = percent + '%';
    tile.wound.style.width = wounded + '%';
    const names = auto.map(def => def.name).join(', ');
    const tip = tileTip(sq, NATIONS[sq.type.nation].name, false, null, false) + '\n' + healthLine(h.hp, h.max)
      + (names ? '\nAuto: ' + names : '') + '\n' + pick;
    if (tile.root.title !== tip) tile.root.title = tip;
  }

  /** The Add and Remove tools work on roster portraits as well as in the field. */
  private pickPortrait(id: number, shift: boolean): void {
    const { world, humanPlayer, selection, issue } = this.deps;
    const sq = world.getSquad(id);
    if (!sq || sq.owner !== humanPlayer || sq.destroyed) return;
    if (this.choosingArmy && sq.army >= 0) return this.addSelected(sq.army);
    const t = selection.ui.tool;
    if (t?.kind === 'armyPick') {
      if (t.add) {
        if (sq.army === t.army) return selection.ui.toast('That squad is in this army');
        if (!joinsArmies(sq) || sq.garrison >= 0) return selection.ui.toast('That squad cannot join this army');
        issue({ kind: 'armyAdd', player: humanPlayer, army: t.army, squadIds: [id] });
      } else {
        if (sq.army < 0 || (t.army >= 0 && sq.army !== t.army)) return selection.ui.toast('Select a squad in this army');
        issue({ kind: 'armyRemove', player: humanPlayer, squadIds: [id] });
      }
      if (!shift) selection.ui.setTool(null);
    } else {
      this.leavePlacement();
      if (shift && armyCandidates(world, selection.selected, humanPlayer).length) selection.toggle([id]);
      else selection.select([id]);
    }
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
    selection.ui.setArmyRoster(true);
  }

  private selectArmy(id: number): void {
    const { world, selection } = this.deps;
    const a = world.getArmy(id);
    if (!a) return;
    const ids = armySquadIds(world, a);
    if (ids.length > 0) {
      this.leavePlacement();
      selection.selectArmy(a.id, ids);
    }
  }

  /** The next map click should order the troops, even from a citizen or Town Hall build menu. */
  private leavePlacement(): void {
    const { ui } = this.deps.selection;
    ui.setBuildMenu(false);
    ui.setDefenseMenu(null);
    ui.setPlacing(null);
    ui.setPlacingTrap(null);
    ui.setTool(null);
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
    this.choosingArmy = false;
  }
}
