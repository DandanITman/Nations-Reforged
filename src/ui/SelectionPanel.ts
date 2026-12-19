// Bottom panel: one small tile per selected squad and the command buttons (docs/TECH.md sections 14, 15.9,
// 22.5, 24.7 and 32). Tiles are rebuilt only when the selection changes; refresh() patches changed values in
// place. A tile shows the squad's badge, soldiers alive with a health bar (wounded in a lighter part), rank,
// and a state icon (charging, engaged, retreating, or a civil unit's job); the rest is in its tooltip. Many
// squads wrap into rows that scroll, so the panel never grows past two rows of tiles.
// Commands are icon buttons with hidden names (the tutorial matches them): Build (B) for citizens, Stop (H),
// Attack Move (R), Formation (F), and fixed panel keys for Retreat (T), Dig In (Y), Leave Army (Z), Auto
// Scout (O) and Disarm (Shift + backslash) (input/commandKeys.ts, play-test round 8), and the stance row (V
// cycles, G holds fire). Every button shows its key cap; the main commands have bright caps. Play-test round
// 10: Add to army (Shift + N) and Remove from army (Z, the old Leave Army) sit right of Retreat whenever an
// army squad is selected; with only the army selected they pick squads with a click or a box (ToolMode).
// Icon wiring (2026-10-29): the Dig In button shows the painted icons of the age's field works in its corner.

import { DIG_IN, FIELDWORK_LIMIT, FIELDWORKS, FIELDWORKS_PER_SQUAD } from '../data/fieldworks';
import { RETREATING } from '../data/armies';
import { NATIONS } from '../data/nations';
import { RESOURCE_NAMES } from '../data/resources';
import { formsTestudo } from '../data/rome';
import { anyEnemyTrapSeen, canDisarm } from '../input/armyTargets';
import { isCivil } from '../input/civilQueries';
import { shownStance, stanceForClick, toggleAttackArea, toggleAttackMove } from '../input/combatOrders';
import type { Selection } from '../input/Selection';
import { ARMY_ORDER_KEYS, ORDER_KEY_CODES, SQUAD_BUTTON_KEYS } from '../input/commandKeys';
import { type HotkeyAction } from '../input/UiState';
import type { RTSCamera } from '../render/camera/RTSCamera';
import { canRetreat, joinsArmies } from '../sim/armies';
import { dismissable } from '../sim/demolish';
import { cityHealCamp, cityHealCity, cityHealNeed, cityHealState, type CityHealState } from '../sim/economy';
import type { World } from '../sim/World';
import type { Command, Squad, Stance } from '../sim/types';
import { AbilityBar } from './AbilityBar';
import { slotOf } from '../sim/abilities';
import { abilitiesOf } from '../data/abilities';
import { DELETE_ICON, DELETE_KEY, DeleteArm } from './deleteButton';
import { retreatReason, selectedArmy } from './armyText';
import { unitTypeIconUrl } from './badge';
import {
  BUILD_ICON,
  CHARGE_ICON,
  ENGAGED_ICON,
  fieldworkIcon,
  FORM_LOOSE_ICON,
  FORM_TIGHT_ICON,
  JOB_ICONS,
  JOIN_ICON,
  LEAVE_ICON,
  NO_SUPPLY_ICON,
  ORDER_ICONS,
  RETREATING_ICON,
  STANCE_ICONS,
  STOP_ICON,
} from './commandIcons';
import { cssColor, el, isolatePointer, playerColor, setText } from './dom';
import { squadHealth } from '../sim/combat/health';
import { healthCss, healthLine } from './healthBar';
import { costEntries, costText } from './econText';
import { ATTACK_MOVE_ICON, AUTO_SCOUT_ICON, DIG_ICON, DISARM_ICON, HEAL_ICON, rankIcon, RETREAT_ICON } from './icons';
import { iconButton, keyCap, setKeyCap, svgSpan, type IconButton } from './panelKit';
import {
  aliveCount,
  gunRank,
  ladderStatus,
  healthTone,
  jobLabel,
  rankOf,
  STANCE_HINT,
  STANCE_LABEL,
  tileState,
  tileTip,
  volleyStatus,
  hurtShare,
  type TileState,
} from './squadStatus';

/** Tiles shown before the rest fold into a "+N" tile (the grid scrolls past two rows). */
export const MAX_TILES = 48;
/** Tile grid geometry in CSS px (styles.css: --rw-tile and the grid gap). */
const TILE_SIZE = 56;
const TILE_GAP = 3;
const MAX_COLS = 10;
/** Width kept for the grid's scrollbar when it scrolls. */
const TILE_SCROLLBAR = 12;

export interface SelectionPanelDeps {
  world: World;
  selection: Selection;
  humanPlayer: number;
  issue: (cmd: Command) => void;
  /** The camera's facing for a Dig In pressed twice (dig in at once, facing away from the camera). */
  camera?: RTSCamera;
}

/** Hotkey owner of actions confined to the squad panel, including Delete. */
export const SQUAD_KEYS_OWNER = 'squad';

/**
 * Why Dig In is greyed for the selection ('' when it can be pressed): military squads needed, the age's
 * set, the field defense limit.
 */
export function digInReason(world: World, player: number, militaryCount: number): string {
  if (militaryCount === 0) return 'Select military squads first';
  const age = world.player(player).age;
  if ((DIG_IN[age] ?? []).length === 0) return 'No field defenses in this age';
  let n = 0;
  for (const f of world.fieldworks) if (f.owner === player && f.state !== 'razed') n++;
  if (n >= FIELDWORK_LIMIT) return `Field defense limit reached (${FIELDWORK_LIMIT})`;
  return '';
}

/** What Dig In builds in the player's age: "Sharp Stakes (10 Timber)". */
export function digInText(world: World, player: number): string {
  const set = DIG_IN[world.player(player).age] ?? [];
  return set
    .map((k) => {
      const def = FIELDWORKS[k];
      return costEntries(def.cost).length > 0 ? `${def.name} (${costText(def.cost)} each)` : def.name;
    })
    .join(' and ');
}

interface Tile {
  id: number;
  root: HTMLDivElement;
  count: HTMLSpanElement;
  fill: HTMLDivElement;
  wound: HTMLDivElement;
  state: HTMLSpanElement;
  rank: HTMLSpanElement;
  /** City healing icon (military squads only). */
  heal: HTMLSpanElement | null;
  healState: CityHealState | null;
  volley: HTMLSpanElement | null;
  volleyText: string;
  civil: boolean;
  enemy: boolean;
  nation: string;
  // Last shown values (-1 or '\0' = not shown yet).
  alive: number;
  /** Wounded stripe share shown (round 13, hurtShare). */
  woundedN: number;
  /** Health share shown (play-test round 13, squadHealth). */
  share: number;
  stateKey: string;
  rankN: number;
  tip: string;
}

/** A stance button and its lit state: 0 off, 1 every own squad holds it, 2 some do. */
interface StanceButton {
  stance: Stance;
  button: HTMLButtonElement;
  state: number;
}

/** The V cycle in the joined row; Hold Fire (G) stands apart. */
const STANCE_CYCLE: readonly Stance[] = ['aggressive', 'defensive', 'standGround', 'skirmish'];
const STANCES: readonly Stance[] = [...STANCE_CYCLE, 'holdFire'];

const STATE_ICONS: Record<Exclude<TileState, ''>, string> = {
  retreating: RETREATING_ICON,
  charging: CHARGE_ICON,
  engaged: ENGAGED_ICON,
  noSupply: NO_SUPPLY_ICON,
};

/** The Dig In button's corner strip: the painted icons of the field works it builds in `age` ('' when none). */
export function digInWorksIcons(age: number): string {
  return (DIG_IN[age] ?? []).map((k) => fieldworkIcon(k)).join('');
}

export class SelectionPanel {
  private readonly deps: SelectionPanelDeps;
  /** Full-width layout strip (passes clicks through); the panel sits inside it. */
  readonly root: HTMLDivElement;
  readonly organize = el('div', 'rw-organize');
  private readonly panel: HTMLDivElement;
  private readonly head: HTMLDivElement;
  private readonly ranks = el('div', 'rw-gun-ranks');
  private readonly ladderRow = el('div', 'rw-gun-rank');
  private readonly ladderLabel = el('strong');
  private readonly ladderFill = el('i');
  private readonly ladderHint = el('span');
  private readonly rankRows = ['Front', 'Rear'].map((name) => {
    const row = el('div', 'rw-gun-rank');
    const status = el('strong');
    const progress = el('i');
    row.append(el('span', '', name), status, progress);
    return { row, status, progress };
  });
  private readonly grid: HTMLDivElement;
  private readonly more: HTMLDivElement;
  private readonly orders: HTMLDivElement;
  private readonly commandRow = el('div', 'rw-cmdrow');
  private readonly formButton: IconButton;
  private formState = -1;
  private readonly stanceButtons: StanceButton[] = [];
  private readonly stanceCounts = new Map<Stance, number>();
  private readonly stanceBox: HTMLDivElement;
  /** Squad ability buttons beside the stances (play-test round 10b). */
  private readonly abilityBar: AbilityBar;
  private readonly buildButton: HTMLButtonElement;
  private buildOn: boolean | null = null;
  private readonly digButton: IconButton;
  /** Icons of the field works Dig In builds in the player's age, in the Dig In button's corner. */
  private readonly digWorks: HTMLSpanElement;
  /** Attack Move (R, TECH 32): military squads only. */
  private readonly attackButton: HTMLButtonElement;
  /**
   * Attack Area (play-test round 11): the army order's icon and key (U) for a selection that is not one
   * army (the army panel has it then): squads outside armies go as a group, the armies of the others by order.
   */
  private readonly areaButton: IconButton;
  private readonly disarmButton: IconButton;
  private readonly autoScoutButton: IconButton;
  /** Retreat (GDD 10.3): the squads run to the nearest own city. Its panel letter is the next free one. */
  private readonly retreatButton: IconButton;
  private retreatShown: string | null = null;
  /**
   * Remove from army (Leave Army, play-test round 2; renamed in round 10): the selected squads leave their
   * army; with whole armies selected it picks the squads to take out (ToolMode armyPick).
   */
  private readonly leaveButton: IconButton;
  /** Add to army (play-test round 10): the selected free squads join the selected army, or pick squads to add. */
  private readonly addButton: IconButton;
  private addShown: string | null = null;
  /** Play-test round 11: Delete (press twice, or the Delete key twice) dismisses the own selected squads. */
  private readonly deleteButton: IconButton;
  private readonly deleteArm: DeleteArm;
  private deleteShown: string | null = null;
  /** The whole own selection is retreating: the order buttons are locked. */
  private locked: boolean | null = null;
  /** Auto Scout lit state shown: 1 all on, 2 some, 0 none, -1 not yet drawn. */
  private autoScoutState = -1;
  private readonly squadKeys = new Map<string, HotkeyAction>();
  private readonly troopKeys = new Map<string, HotkeyAction>();
  private digShown: string | null = null;
  private disarmShown: string | null = null;
  private toolShown = '';

  private readonly tiles: Tile[] = [];
  /** Own squads in the selection (all of them, not only the shown tiles). */
  private readonly own: Squad[] = [];
  /** Every selected squad (the head line counts their soldiers). */
  private readonly all: Squad[] = [];
  /** Selection size at the last rebuild, to catch edits that skipped onChange. */
  private builtSize = -1;
  private dirty = true;
  /** Strip width the tile columns were fitted to. */
  private stripWidth = -1;

  constructor(parent: HTMLElement, deps: SelectionPanelDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-bottom');
    this.panel = el('div', 'rw-panel rw-sel');
    this.panel.hidden = true;
    const col = el('div', 'rw-tilecol');
    this.head = el('div', 'rw-sel-head');
    this.grid = el('div', 'rw-tiles');
    this.more = el('div', 'rw-tile rw-more');
    this.ladderRow.append(el('span', '', 'Ladder'), this.ladderLabel, this.ladderFill);
    col.append(this.head, this.grid, this.ranks);
    this.orders = el('div', 'rw-cmds');

    const row = this.commandRow;
    const build = iconButton('rw-build-btn', BUILD_ICON, 'Build');
    setKeyCap(build.kbd, ORDER_KEY_CODES.build);
    this.buildButton = build.root;
    this.buildButton.title = 'Build: open the build menu for the selected citizens.';
    this.buildButton.addEventListener('click', () => deps.selection.ui.setBuildMenu(!deps.selection.ui.buildMenu));
    this.buildButton.hidden = true;
    const stopButton = iconButton('rw-stop-btn', STOP_ICON, 'Stop');
    setKeyCap(stopButton.kbd, ORDER_KEY_CODES.stop);
    const stop = stopButton.root;
    stop.title = 'Stop: the squads halt and hold where they are. Squads of an army leave its order until you give the army a new one.';
    stop.addEventListener('click', () => this.stop());
    const attack = iconButton('rw-attackmove-btn', ATTACK_MOVE_ICON, 'Attack Move');
    setKeyCap(attack.kbd, ORDER_KEY_CODES.attackMove);
    this.attackButton = attack.root;
    this.attackButton.title = 'Attack Move: click the ground. The squads march there and fight every enemy they meet on the way.';
    this.attackButton.addEventListener('click', () => {
      if (!toggleAttackMove(deps.selection.ui, this.liveOwn())) this.deny(this.attackButton);
    });
    this.attackButton.hidden = true;
    this.areaButton = iconButton('rw-attackarea-btn', ORDER_ICONS.attackRegion, 'Attack Area');
    this.areaButton.root.title =
      'Attack Area: click the ground. The squads march there, fighting back if hit on the way, attack every enemy ' +
      'in the circle (troops, workers, buildings, walls, forts, siege) until none is left, then hold there.';
    this.areaButton.root.addEventListener('click', () => this.pressArea());
    this.areaButton.root.hidden = true;
    this.formButton = iconButton('rw-form-btn', FORM_TIGHT_ICON, 'Formation');
    setKeyCap(this.formButton.kbd, ORDER_KEY_CODES.formation);
    this.formButton.root.addEventListener('click', () => this.toggleFormation());
    this.digButton = iconButton('rw-dig-btn', DIG_ICON, 'Dig In');
    this.digButton.root.addEventListener('click', () => this.pressDigIn());
    this.digButton.root.hidden = true;
    this.digWorks = svgSpan('rw-dig-works', '');
    this.digWorks.hidden = true;
    this.digButton.root.append(this.digWorks);
    this.autoScoutButton = iconButton('rw-autoscout-btn', AUTO_SCOUT_ICON, 'Auto Scout');
    this.autoScoutButton.root.addEventListener('click', () => this.pressAutoScout());
    this.autoScoutButton.root.hidden = true;
    this.disarmButton = iconButton('rw-disarm-btn', DISARM_ICON, 'Disarm');
    this.disarmButton.root.addEventListener('click', () => this.pressDisarm());
    this.disarmButton.root.hidden = true;
    this.retreatButton = iconButton('rw-danger rw-retreat-btn', RETREAT_ICON, 'Retreat');
    this.retreatButton.root.addEventListener('click', () => this.pressRetreat());
    this.retreatButton.root.hidden = true;
    // Add to army and Remove from army sit right of Retreat (play-test round 10).
    this.addButton = iconButton('rw-join-btn', JOIN_ICON, 'Add to army');
    this.addButton.root.addEventListener('click', () => this.pressAdd());
    this.addButton.root.hidden = true;
    this.leaveButton = iconButton('rw-leave-btn', LEAVE_ICON, 'Remove from army');
    this.leaveButton.root.title =
      'Remove from army: the selected squads leave their army and stand where they are. The rest of the army stays together.\n' +
      'With the whole army selected: click or box the squads to take out (Shift keeps picking).';
    this.leaveButton.root.addEventListener('click', () => this.pressLeave());
    this.leaveButton.root.hidden = true;
    this.deleteButton = iconButton('rw-danger rw-delete-btn', DELETE_ICON, 'Delete');
    this.deleteButton.root.addEventListener('click', () => this.pressDelete(false));
    this.deleteButton.root.hidden = true;
    this.deleteArm = new DeleteArm(this.deleteButton.root);
    row.append(
      this.buildButton,
      this.attackButton,
      stop,
      this.areaButton.root,
      this.digButton.root,
      this.autoScoutButton.root,
      this.disarmButton.root,
      this.retreatButton.root,
      this.deleteButton.root,
    );

    this.stanceBox = this.buildStances();
    this.organize.append(this.addButton.root, this.leaveButton.root);
    this.abilityBar = new AbilityBar(this.orders, deps);
    this.orders.append(row, this.stanceBox, this.abilityBar.root, this.organize);
    this.panel.append(col, this.orders);
    this.root.append(this.panel);
    isolatePointer(this.panel);
    this.grid.addEventListener('click', (e) => this.onTileClick(e));
    parent.append(this.root);

    deps.selection.onChange(() => {
      this.dirty = true;
    });
    deps.selection.ui.onChange(() => {
      this.patchBuildButton();
      this.patchToolButtons();
    });
  }

  /** True when the own selection holds a citizen (the build menu can open). */
  get hasCitizens(): boolean {
    for (const sq of this.own) if (sq.type.role === 'citizen' && this.deps.world.getSquad(sq.id) === sq) return true;
    return false;
  }

  private patchBuildButton(): void {
    const on = this.deps.selection.ui.buildMenu;
    if (on === this.buildOn) return;
    this.buildOn = on;
    this.buildButton.classList.toggle('on', on);
  }

  /** Rebuild now if the selection changed since the last call. Cheap when nothing changed. */
  sync(): void {
    if (this.dirty || this.deps.selection.selected.size !== this.builtSize) this.rebuild();
  }

  /** Patch soldier counts, states and button states (call at about 10 Hz). */
  refresh(): void {
    const { world, selection } = this.deps;
    if (this.dirty || selection.selected.size !== this.builtSize) {
      this.rebuild();
      return;
    }
    // The window was resized: refit the tile columns.
    if (!this.panel.hidden && this.root.clientWidth !== this.stripWidth) this.fitTiles();
    for (const tile of this.tiles) {
      const sq = world.getSquad(tile.id);
      // A destroyed squad leaves the world: rebuild without its tile.
      if (!sq || !selection.has(tile.id)) {
        this.rebuild();
        return;
      }
      this.patchTile(tile, sq);
    }
    for (const sq of this.all) {
      if (world.getSquad(sq.id) !== sq) {
        this.rebuild();
        return;
      }
    }
    this.patchHead();
    this.patchOrders();
  }

  private rebuild(): void {
    const { world, selection, humanPlayer } = this.deps;
    this.dirty = false;
    this.builtSize = selection.selected.size;

    const squads: Squad[] = [];
    for (const id of selection.selected) {
      const sq = world.getSquad(id);
      if (sq) squads.push(sq);
    }
    // Own squads first, troops then support then civilians, then by type and id.
    squads.sort(
      (a, b) =>
        Number(a.owner !== humanPlayer) - Number(b.owner !== humanPlayer) ||
        Number(isCivil(a)) - Number(isCivil(b)) ||
        Number(a.type.role !== 'military') - Number(b.type.role !== 'military') ||
        (a.type.id < b.type.id ? -1 : a.type.id > b.type.id ? 1 : 0) ||
        a.id - b.id,
    );

    this.all.length = 0;
    this.all.push(...squads);
    this.own.length = 0;
    for (const sq of squads) if (sq.owner === humanPlayer) this.own.push(sq);

    this.tiles.length = 0;
    if (squads.length === 0) {
      this.grid.replaceChildren();
      this.panel.hidden = true;
      this.deps.selection.ui.setHotkeys(SQUAD_KEYS_OWNER, null);
      this.deps.selection.ui.setHotkeys('troops', null);
      this.abilityBar.setSquads([]);
      return;
    }

    const shown = Math.min(squads.length, MAX_TILES);
    const nodes: HTMLElement[] = [];
    for (let i = 0; i < shown; i++) {
      const tile = this.makeTile(squads[i]!);
      this.tiles.push(tile);
      nodes.push(tile.root);
    }
    if (squads.length > shown) {
      this.more.textContent = `+${squads.length - shown}`;
      this.more.title = `${squads.length - shown} more squads selected`;
      nodes.push(this.more);
    }
    this.grid.replaceChildren(...nodes);
    this.grid.classList.toggle('rw-tiles-one', squads.length === 1);
    const ladder = squads.length === 1 && this.own[0]?.type.gun === 'ladder';
    this.ranks.hidden = squads.length !== 1 || (!ladder && !this.tiles[0]?.volley);
    if (ladder) this.ranks.replaceChildren(this.ladderRow, this.ladderHint);
    else if (!this.ranks.hidden) this.ranks.replaceChildren(...this.rankRows.map(({ row }) => row));
    this.orders.hidden = this.own.length === 0;
    // Citizens get the Build button; stances only matter when a military squad is in the selection.
    let citizens = false;
    let military = false;
    let scouts = false;
    for (const sq of this.own) {
      if (sq.type.role === 'citizen') citizens = true;
      if (sq.type.role === 'military') military = true;
      if (sq.type.role === 'scout') scouts = true;
    }
    this.buildButton.hidden = !citizens;
    const troops = this.own.some(joinsArmies);
    this.panel.classList.toggle('rw-citizens', citizens && !troops);
    this.panel.classList.toggle('rw-military', troops);
    // Formation belongs to Tactics for soldiers. Civilians have no stance row.
    (military ? this.stanceBox : this.commandRow).append(this.formButton.root);
    this.stanceBox.hidden = !military;
    this.abilityBar.setSquads(military ? this.own : []);
    this.attackButton.hidden = !military;
    this.formState = -1;
    for (const b of this.stanceButtons) b.state = -1;
    this.patchBuildButton();
    this.bindSquadButtons(military, scouts, this.own.some(canDisarm));
    this.panel.hidden = false;
    this.patchHead();
    this.patchOrders();
    this.fitTiles();
  }

  /**
   * Size the tile grid to whole columns that fit beside the commands (at most 10), so no gap opens
   * between the tiles and the commands. Past two rows the grid scrolls and keeps room for its scrollbar.
   */
  fitTiles(): void {
    const n = this.grid.childElementCount;
    const strip = this.root.clientWidth;
    this.stripWidth = strip;
    if (n === 0 || !Number.isFinite(strip) || strip <= 0) return;
    const cmds = this.orders.hidden ? 0 : this.orders.offsetWidth + 8;
    // Panel padding and border, and room for a scrollbar.
    const avail = strip - cmds - 16 - TILE_SCROLLBAR;
    let cols = Math.max(1, Math.min(n, MAX_COLS, Math.floor((avail + TILE_GAP) / (TILE_SIZE + TILE_GAP))));
    const rows = Math.ceil(n / cols);
    // Two rows: share the tiles evenly between them (11 squads: 6 and 5, not 10 and 1).
    if (rows === 2) cols = Math.ceil(n / 2);
    this.grid.style.setProperty('--rw-cols', String(cols));
    this.grid.classList.toggle('rw-tiles-scroll', rows > 2);
  }

  /** One squad: its name. Several: how many squads and soldiers. */
  private patchHead(): void {
    if (this.own.length && this.all.length === this.own.length && this.own.every(sq => sq.type.role === 'citizen')) {
      setText(this.head, `Citizens × ${this.own.length}`);
      return;
    }
    if (this.all.length === 1) {
      const sq = this.all[0]!;
      const name = sq.owner === this.deps.humanPlayer ? sq.name : `${sq.name} (enemy)`;
      setText(this.head, name);
      if (!this.ranks.hidden && sq.type.gun === 'ladder') {
        const { label, hint, progress } = ladderStatus(sq);
        setText(this.ladderLabel, label);
        setText(this.ladderHint, hint);
        this.ladderFill.style.transform = 'scaleX(' + progress.toFixed(2) + ')';
        this.ladderRow.classList.toggle('rw-ready', progress === 1);
      } else if (!this.ranks.hidden) {
        for (let i = 0; i < this.rankRows.length; i++) {
          const { label, progress } = gunRank(sq, i === 1);
          const elements = this.rankRows[i]!;
          setText(elements.status, label);
          elements.progress.style.transform = 'scaleX(' + progress.toFixed(2) + ')';
          elements.row.classList.toggle('rw-ready', progress === 1);
        }
      }
      return;
    }
    let men = 0;
    for (const sq of this.all) if (sq.owner === this.deps.humanPlayer) men += aliveCount(sq);
    const enemies = this.all.length - this.own.length;
    const own = this.own.length > 0 ? `${this.own.length} squads, ${men} soldiers` : '';
    const foe = enemies > 0 ? `${enemies} enemy` : '';
    setText(this.head, [own, foe].filter((s) => s !== '').join(', '));
  }

  /** Show Dig In, Auto Scout, Disarm, Retreat, Add to army and Remove from army for the selection, each on its fixed key (commandKeys.ts). */
  private bindSquadButtons(military: boolean, scouts: boolean, disarmers: boolean): void {
    this.squadKeys.clear();
    this.troopKeys.clear();
    // Armies shares the selected troops' commands. Keep civilian actions and Delete on the squad panel.
    const troops = this.own.some(joinsArmies);
    const commands = troops ? this.troopKeys : this.squadKeys;
    const bind = (button: IconButton, on: boolean, code: string, run: () => void, keys = commands): void => {
      button.root.hidden = !on;
      setKeyCap(button.kbd, code);
      if (on) keys.set(code, run);
    };
    // One army selected: the army panel gives Attack Area on the same key.
    const { world, selection, humanPlayer } = this.deps;
    bind(this.areaButton, military && selectedArmy(world, selection.selected, humanPlayer) === null, ARMY_ORDER_KEYS.attackRegion!, () => this.pressArea());
    bind(this.digButton, military, SQUAD_BUTTON_KEYS.digIn, () => this.pressDigIn());
    bind(this.autoScoutButton, scouts, SQUAD_BUTTON_KEYS.autoScout, () => this.pressAutoScout());
    bind(this.disarmButton, disarmers, SQUAD_BUTTON_KEYS.disarm, () => this.pressDisarm());
    bind(this.retreatButton, troops, SQUAD_BUTTON_KEYS.retreat, () => this.pressRetreat());
    const inArmy = this.inArmy();
    bind(this.addButton, inArmy, SQUAD_BUTTON_KEYS.addToArmy, () => this.pressAdd());
    bind(this.leaveButton, inArmy, SQUAD_BUTTON_KEYS.leaveArmy, () => this.pressLeave());
    selection.ui.setHotkeys('troops', troops ? this.troopKeys : null);
    // A new selection starts unarmed.
    this.deleteArm.disarm();
    bind(this.deleteButton, this.own.length > 0, DELETE_KEY, () => this.pressDelete(true), this.squadKeys);
    this.deleteShown = null;
    this.addShown = null;
    this.retreatShown = null;
    this.locked = null;
    this.autoScoutButton.root.title =
      'Auto Scout: rides out alone to ground you have not explored, explores ruins it finds ' +
      'and keeps away from enemy soldiers and towers. When all is explored it checks places not seen for a while.\n' +
      'Press again to stop it. Any order turns it off.';
    this.autoScoutState = -1;
    this.digShown = null;
    this.disarmShown = null;
    this.deps.selection.ui.setHotkeys(SQUAD_KEYS_OWNER, this.squadKeys.size > 0 ? this.squadKeys : null);
    this.patchSquadButtons();
    this.patchToolButtons();
  }

  /** Grey Dig In, Disarm, Retreat and Delete with their reasons (about 10 Hz). */
  private patchSquadButtons(): void {
    const { world, humanPlayer } = this.deps;
    this.patchDelete();
    const dig = this.digButton.root;
    if (!dig.hidden) {
      let n = 0;
      for (const sq of this.own) if (sq.type.role === 'military') n++;
      const reason = digInReason(world, humanPlayer, n);
      const key = `${reason}|${world.player(humanPlayer).age}`;
      if (key !== this.digShown) {
        this.digShown = key;
        dig.classList.toggle('off', reason !== '');
        const works = digInWorksIcons(world.player(humanPlayer).age);
        this.digWorks.innerHTML = works;
        this.digWorks.hidden = works === '';
        const what = digInText(world, humanPlayer);
        dig.title =
          `Dig In: each squad builds up to ${FIELDWORKS_PER_SQUAD} field defenses in front of it (${what || 'none in this age'}), then holds.\n` +
          'Click, then click the ground to face away from the camera, or drag toward the enemy. Press again to dig in at once.' +
          (reason !== '' ? `\n${reason}` : '');
      }
    }
    const disarm = this.disarmButton.root;
    if (!disarm.hidden) {
      const reason = anyEnemyTrapSeen(world, humanPlayer) ? '' : 'No enemy traps found yet';
      if (reason !== this.disarmShown) {
        this.disarmShown = reason;
        disarm.classList.toggle('off', reason !== '');
        disarm.title =
          'Disarm: engineers (and scouts, 3 times slower) walk to an enemy trap you have found and take it apart.\n' +
          'Click, then click the trap.' +
          (reason !== '' ? `\n${reason}` : '');
      }
    }
    // Squads leave or join armies between selection events (the Leave command lands a tick later).
    if (this.leaveButton.root.hidden === this.inArmy()) this.dirty = true;
    const add = this.addButton.root;
    if (!add.hidden) {
      const reason = this.targetArmy() < 0 ? 'Select squads of one army' : '';
      if (reason !== this.addShown) {
        this.addShown = reason;
        add.classList.toggle('off', reason !== '');
        add.title =
          'Add to army: the selected free squads join the army of the selected army squads and run to their places.\n' +
          'With only the army selected: click or box the squads to add (Shift keeps picking). A squad of another army moves over. Priests march behind the line.' +
          (reason !== '' ? `\n${reason}` : '');
      }
    }
    const retreat = this.retreatButton.root;
    if (!retreat.hidden) {
      const reason = retreatReason(world, humanPlayer, this.own);
      if (reason !== this.retreatShown) {
        this.retreatShown = reason;
        retreat.classList.toggle('off', reason !== '');
        retreat.title =
          'Retreat: the squads run to the nearest own city. They take 25% less damage, ' +
          'do not fight back and take no orders until they get there.' +
          (reason !== '' ? `\n${reason}` : '');
      }
    }
  }

  /** Own selected squads Delete would dismiss. */
  private deletable(): Squad[] {
    const { world, humanPlayer } = this.deps;
    return this.own.filter((sq) => world.getSquad(sq.id) === sq && dismissable(world, humanPlayer, sq));
  }

  /** Grey Delete when nothing selected can be dismissed; its tooltip counts the squads (about 10 Hz). */
  private patchDelete(): void {
    const del = this.deleteButton.root;
    if (del.hidden) return;
    const n = this.deletable().length;
    const reason = n > 0 ? '' : this.own.some((sq) => sq.type.role === 'guard') ? 'Guard animals stay with their city' : 'Already dismissed';
    const key = `${n}|${reason}`;
    if (key === this.deleteShown) return;
    this.deleteShown = key;
    del.classList.toggle('off', reason !== '');
    const what = n === 1 ? 'the selected squad' : `the ${n} selected squads`;
    del.title =
      `Delete: press twice (click or the Delete key) to dismiss ${n > 0 ? what : 'the selected squads'}. ` +
      'Each soldier falls where he stands; nothing is given back.' +
      (reason !== '' ? `
${reason}` : '');
  }

  /** Delete: the first press arms (a note above the button), the second dismisses the squads. */
  private pressDelete(byKey: boolean): void {
    const { humanPlayer, selection, issue } = this.deps;
    const squads = this.deletable();
    if (squads.length === 0) {
      selection.ui.toast(this.own.some((sq) => sq.type.role === 'guard') ? 'Guard animals stay with their city' : 'Already dismissed');
      this.deny(this.deleteButton.root);
      return;
    }
    if (!this.deleteArm.press(byKey)) return;
    issue({ kind: 'deleteSquads', player: humanPlayer, squadIds: squads.map((sq) => sq.id) });
    selection.clear();
  }

  /** Retreat: the own squads that can retreat run to the nearest own city (a whole army retreats as an army). */
  private pressRetreat(): void {
    const { world, humanPlayer, selection, issue } = this.deps;
    const reason = retreatReason(world, humanPlayer, this.own);
    if (reason !== '') {
      selection.ui.toast(reason);
      this.deny(this.retreatButton.root);
      return;
    }
    const ids: number[] = [];
    for (const sq of this.own) if (world.getSquad(sq.id) === sq && canRetreat(sq)) ids.push(sq.id);
    if (ids.length > 0) issue({ kind: 'retreat', player: humanPlayer, squadIds: ids });
  }

  /** True when some selected own squad is in an army and not all of that army is selected. */
  private partOfArmy(): boolean {
    const { world, selection } = this.deps;
    for (const sq of this.own) {
      if (sq.army < 0) continue;
      const a = world.getArmy(sq.army);
      if (a !== undefined && a.squads.some((id) => !selection.has(id))) return true;
    }
    return false;
  }

  /** True when some selected own squad is in an army. */
  private inArmy(): boolean {
    const world = this.deps.world;
    for (const sq of this.own) if (sq.army >= 0 && world.getSquad(sq.id) === sq) return true;
    return false;
  }

  /** The one army of the selected own army squads, or -1 (none, or squads of more than one army). */
  private targetArmy(): number {
    const world = this.deps.world;
    let army = -1;
    for (const sq of this.own) {
      if (sq.army < 0 || world.getSquad(sq.id) !== sq) continue;
      if (army >= 0 && sq.army !== army) return -1;
      army = sq.army;
    }
    return army;
  }

  /** True while the Add to army (`add`) or Remove from army pick waits for squads. */
  private picking(add: boolean): boolean {
    const t = this.deps.selection.ui.tool;
    return t !== null && t.kind === 'armyPick' && t.add === add;
  }

  /**
   * Remove from army: the selected own squads leave their armies (an army is only disbanded when none stay).
   * With whole armies selected the squads to take out are picked instead (click or box); pressed again, the pick ends.
   */
  private pressLeave(): void {
    const { world, humanPlayer, issue, selection } = this.deps;
    const ui = selection.ui;
    if (this.picking(false)) {
      ui.setTool(null);
      return;
    }
    if (!this.partOfArmy()) {
      ui.setTool({ kind: 'armyPick', army: this.targetArmy(), add: false });
      return;
    }
    const ids: number[] = [];
    for (const sq of this.own) if (world.getSquad(sq.id) === sq && sq.army >= 0) ids.push(sq.id);
    if (ids.length > 0) issue({ kind: 'armyRemove', player: humanPlayer, squadIds: ids });
  }

  /**
   * Add to army: the selected free squads (and squads of no army) join the army of the selected army squads.
   * With only that army selected, the squads to add are picked (click or box); pressed again, the pick ends.
   */
  private pressAdd(): void {
    const { world, humanPlayer, issue, selection } = this.deps;
    const ui = selection.ui;
    if (this.picking(true)) {
      ui.setTool(null);
      return;
    }
    const army = this.targetArmy();
    if (army < 0) {
      ui.toast('Select squads of one army');
      this.deny(this.addButton.root);
      return;
    }
    const ids: number[] = [];
    for (const sq of this.own) if (world.getSquad(sq.id) === sq && sq.army < 0 && joinsArmies(sq) && sq.garrison < 0) ids.push(sq.id);
    if (ids.length > 0) issue({ kind: 'armyAdd', player: humanPlayer, army, squadIds: ids });
    else ui.setTool({ kind: 'armyPick', army, add: true });
  }

  /** Light Dig In, Disarm, Attack Move, Add to army or Remove from army while its tool waits for the click. */
  private patchToolButtons(): void {
    const t = this.deps.selection.ui.tool;
    const kind = t === null ? '' : t.kind === 'armyPick' ? (t.add ? 'armyAdd' : 'armyRemove') : t.kind;
    if (kind === this.toolShown) return;
    this.toolShown = kind;
    this.digButton.root.classList.toggle('on', kind === 'digIn');
    this.disarmButton.root.classList.toggle('on', kind === 'disarm');
    this.attackButton.classList.toggle('on', kind === 'attackMove');
    this.areaButton.root.classList.toggle('on', kind === 'attackArea');
    this.addButton.root.classList.toggle('on', kind === 'armyAdd');
    this.leaveButton.root.classList.toggle('on', kind === 'armyRemove');
  }

  /** Attack Area: start the circle tool (pressed again while it waits, put it away). */
  private pressArea(): void {
    const { world, humanPlayer, selection } = this.deps;
    if (!toggleAttackArea(selection.ui, world, humanPlayer, this.liveOwn())) this.deny(this.areaButton.root);
  }

  /** Dig In: start the facing tool; pressed again while it waits, dig in now facing away from the camera. */
  private pressDigIn(): void {
    const { world, humanPlayer, selection, issue, camera } = this.deps;
    const ids: number[] = [];
    for (const sq of this.liveOwn()) if (sq.type.role === 'military') ids.push(sq.id);
    const reason = digInReason(world, humanPlayer, ids.length);
    if (reason !== '') {
      selection.ui.toast(reason);
      this.deny(this.digButton.root);
      return;
    }
    const ui = selection.ui;
    if (ui.tool !== null && ui.tool.kind === 'digIn') {
      issue({ kind: 'digIn', squadIds: ids, facing: camera ? camera.yaw : null });
      ui.setTool(null);
      return;
    }
    ui.setTool({ kind: 'digIn' });
  }

  /** Disarm: start the trap tool (click a seen enemy trap), or put it away. */
  private pressDisarm(): void {
    const { world, humanPlayer, selection } = this.deps;
    const ui = selection.ui;
    if (ui.tool !== null && ui.tool.kind === 'disarm') {
      ui.setTool(null);
      return;
    }
    if (!this.liveOwn().some(canDisarm)) {
      ui.toast('Needs engineers or scouts');
      this.deny(this.disarmButton.root);
      return;
    }
    if (!anyEnemyTrapSeen(world, humanPlayer)) {
      ui.toast('No enemy traps found yet');
      this.deny(this.disarmButton.root);
      return;
    }
    ui.setTool({ kind: 'disarm' });
  }

  /** Auto Scout: switch it on for the selected scouts, or off when all of them have it on already. */
  private pressAutoScout(): void {
    const scouts = this.liveOwn().filter((sq) => sq.type.role === 'scout');
    if (scouts.length === 0) {
      this.deps.selection.ui.toast('Only scouts can auto scout');
      this.deny(this.autoScoutButton.root);
      return;
    }
    const allOn = scouts.every((sq) => sq.autoScout);
    this.deps.issue({ kind: 'setAutoScout', squadIds: scouts.map((sq) => sq.id), on: !allOn });
  }

  private deny(b: HTMLButtonElement): void {
    b.classList.remove('deny');
    void b.offsetWidth;
    b.classList.add('deny');
  }

  private makeTile(sq: Squad): Tile {
    const { world, humanPlayer } = this.deps;
    const type = sq.type;
    const color = playerColor(world.players, sq.owner);
    const enemy = sq.owner !== humanPlayer;
    const civil = isCivil(sq);
    let cls = 'rw-tile';
    if (enemy) cls += ' rw-enemy';
    if (type.unique) cls += ' rw-unique';
    const root = el('div', cls);
    root.dataset.id = String(sq.id);
    root.style.setProperty('--rw-player', cssColor(color));

    // Give a general's head the spare space above the single-soldier count.
    const badge = el('img', type.special === 'general' ? 'rw-tile-badge rw-general-head' : 'rw-tile-badge');
    badge.src = unitTypeIconUrl(color, type);
    badge.alt = '';
    badge.draggable = false;
    const rank = el('span', 'rw-tile-rank');
    rank.hidden = true;
    const state = el('span', 'rw-tile-state');
    state.hidden = true;
    const count = el('span', 'rw-tile-count');
    const barBox = el('div', 'rw-tile-bar');
    const fill = el('div', 'rw-tile-fill');
    const wound = el('div', 'rw-tile-wound');
    barBox.append(fill, wound);
    root.append(badge, rank, state, count, barBox);
    // Healing in an own city: shown only while resting there.
    let heal: HTMLSpanElement | null = null;
    if (!civil) {
      heal = el('span', 'rw-tile-heal');
      heal.innerHTML = HEAL_ICON;
      heal.hidden = true;
      root.append(heal);
    }
    const volley = !enemy && type.line === 'gunpowder' ? el('span', 'rw-tile-volley') : null;
    if (volley) root.append(volley);
    const tile: Tile = {
      volley,
      volleyText: '',
      id: sq.id,
      root,
      count,
      fill,
      wound,
      state,
      rank,
      heal,
      healState: null,
      civil,
      enemy,
      nation: NATIONS[type.nation].name,
      alive: -1,
      woundedN: -1,
      share: -1,
      stateKey: '\u0000',
      rankN: -1,
      tip: '',
    };
    this.patchTile(tile, sq);
    return tile;
  }

  private patchTile(tile: Tile, sq: Squad): void {
    if (!tile.enemy && !tile.civil) {
      tile.root.classList.toggle('rw-automatic', abilitiesOf(sq.type).some(def => slotOf(sq, def.id)?.auto));
    }
    const alive = aliveCount(sq);
    // Round 13: the wounded stripe is the HP the squad's hurt man has lost (squadStatus hurtShare).
    const wounded = hurtShare(sq);
    // Play-test round 13: the bar is the squad's health (squadHealth), coloured like the bar over the squad.
    const share = squadHealth(sq).share;
    if (alive !== tile.alive || wounded !== tile.woundedN || share !== tile.share) {
      tile.alive = alive;
      tile.woundedN = wounded;
      tile.share = share;
      const size = Math.max(1, sq.migrationCity === undefined ? sq.type.squadSize : sq.soldiers.length);
      tile.count.textContent = String(alive);
      const a = Math.min(100, Math.max(0, share * 100));
      const w = Math.min(100 - a, wounded * 100);
      tile.fill.style.width = `${a}%`;
      tile.fill.style.background = healthCss(share);
      tile.fill.dataset.tone = healthTone(share * size, size);
      // The wounded: what the hurt man lost, just past the health fill, drawn lighter (healing restores it).
      tile.wound.style.left = `${a}%`;
      tile.wound.style.width = `${w}%`;
      tile.wound.hidden = w <= 0;
    }
    const rank = rankOf(sq);
    if (rank !== tile.rankN) {
      tile.rankN = rank;
      tile.rank.hidden = rank === 0;
      tile.rank.innerHTML = rank > 0 ? rankIcon(rank) : '';
    }
    const job = tile.civil ? jobLabel(this.deps.world, sq) : null;
    const state = tile.civil ? (sq.retreating ? 'retreating' : `job:${job}`) : tileState(sq);
    if (state !== tile.stateKey) {
      tile.stateKey = state;
      let svg = '';
      if (state.startsWith('job:')) svg = JOB_ICONS[job ?? ''] ?? '';
      else if (state !== '') svg = STATE_ICONS[state as Exclude<TileState, ''>];
      tile.state.innerHTML = svg;
      tile.state.hidden = svg === '';
      tile.state.dataset.state = state.startsWith('job:') ? 'job' : state;
      tile.root.classList.toggle('rw-retreating', state === 'retreating');
      tile.root.classList.toggle('idle', job === 'Idle');
    }
    if (tile.heal !== null) this.patchHeal(tile, sq);
    if (tile.volley) {
      const status = volleyStatus(sq);
      if (tile.volleyText !== status) {
        tile.volleyText = status;
        const loading = status.startsWith('Reloading ');
        const ready = status === 'Loaded' || status.endsWith('ready');
        tile.volley.dataset.phase = loading ? 'reload' : ready ? 'loaded' : 'fire';
        setText(tile.volley, loading ? status.slice(10) : ready ? 'RDY' : status === 'Volley' ? 'FIRE' : status.endsWith('aiming') ? 'AIM' : '');
      }
    }
    const tip = this.tipOf(tile, sq, job);
    if (tip !== tile.tip) {
      tile.tip = tip;
      tile.root.title = tip;
    }
  }

  /** The tile tooltip, with the healing line while it rests in a city. */
  private tipOf(tile: Tile, sq: Squad, job: string | null): string {
    let tip = tileTip(sq, tile.nation, tile.enemy, job);
    // Play-test round 13: "Health hp / max" under the soldiers line.
    const h = squadHealth(sq);
    const at = tip.indexOf('\n', tip.indexOf('\n') + 1);
    const line = healthLine(h.hp, h.max);
    tip = at < 0 ? `${tip}\n${line}` : `${tip.slice(0, at)}\n${line}${tip.slice(at)}`;
    if (tile.volleyText) tip += '\n' + tile.volleyText;
    if (!tile.enemy && sq.type.gun === 'ladder') tip += '\n' + ladderStatus(sq).hint;
    if (tile.heal !== null && !tile.heal.hidden && tile.heal.dataset.note) tip += `\n${tile.heal.dataset.note}`;
    return tip;
  }

  /** The city healing icon: pulsing while healing, dim while a refill waits for resources. */
  private patchHeal(tile: Tile, sq: Squad): void {
    const heal = tile.heal!;
    const world = this.deps.world;
    const state = cityHealState(world, sq);
    if (state === tile.healState && state !== 'waiting') return;
    tile.healState = state;
    heal.hidden = state === 'none';
    heal.dataset.state = state;
    if (state === 'waiting') {
      const need = cityHealNeed(world, sq);
      heal.dataset.note = need !== null ? `Reinforcing needs ${RESOURCE_NAMES[need]}` : 'Reinforcing';
    } else if (state === 'healing') {
      const city = world.getCity(cityHealCity(world, sq));
      if (city !== undefined) heal.dataset.note = `Healing in ${city.name}`;
      else heal.dataset.note = cityHealCamp(world, sq) >= 0 ? 'Healing in the siege camp' : 'Healing in the city';
    } else {
      heal.dataset.note = '';
    }
  }

  private patchOrders(): void {
    if (this.own.length === 0) return;
    this.patchSquadButtons();
    const locked = this.own.every((sq) => sq.retreating);
    if (locked !== this.locked) {
      this.locked = locked;
      this.orders.classList.toggle('rw-locked', locked);
      this.orders.title = locked ? RETREATING : '';
    }
    if (!this.autoScoutButton.root.hidden) {
      let scouts = 0;
      let auto = 0;
      for (const sq of this.own) {
        if (sq.type.role !== 'scout') continue;
        scouts++;
        if (sq.autoScout) auto++;
      }
      const state = scouts > 0 && auto === scouts ? 1 : auto > 0 ? 2 : 0;
      if (state !== this.autoScoutState) {
        this.autoScoutState = state;
        this.autoScoutButton.root.classList.toggle('on', state === 1);
        this.autoScoutButton.root.classList.toggle('some', state === 2);
      }
    }
    let tight = 0;
    let testudo = false;
    const counts = this.stanceCounts;
    for (const s of STANCES) counts.set(s, 0);
    for (const sq of this.own) {
      if (sq.formation === 'tight') tight++;
      if (formsTestudo(sq.type)) testudo = true;
      const shown = shownStance(sq);
      counts.set(shown, (counts.get(shown) ?? 0) + 1);
    }
    const n = this.own.length;
    this.patchFormation((tight === n ? 1 : tight === 0 ? 2 : 3) + (testudo ? 10 : 0));
    for (const b of this.stanceButtons) {
      const c = counts.get(b.stance) ?? 0;
      const state = c === n ? 1 : c > 0 ? 2 : 0;
      if (state === b.state) continue;
      b.state = state;
      b.button.classList.toggle('on', state === 1);
      b.button.classList.toggle('some', state === 2);
    }
    if (!this.abilityBar.root.hidden) this.abilityBar.patch();
  }

  /**
   * Formation button: 1 all tight, 2 all loose, 3 mixed; plus 10 when a selected squad can form the
   * Roman testudo (play-test round 8: tight order lets it form in a fight, loose order keeps it open).
   * The icon shows the current spacing.
   */
  private patchFormation(code: number): void {
    if (code === this.formState) return;
    this.formState = code;
    const state = code % 10;
    const f = this.formButton;
    f.ico.innerHTML = state === 2 ? FORM_LOOSE_ICON : FORM_TIGHT_ICON;
    f.root.classList.toggle('some', state === 3);
    f.root.title =
      (state === 1
        ? 'Formation: tight. Click for loose.'
        : state === 2
          ? 'Formation: loose. Click for tight.'
          : 'Formation: mixed. Click for tight.') + (code >= 10 ? ' Roman heavy foot in tight order lock shields into a testudo when they fight, but only near their army general.' : '');
  }

  /** The stance row: the V key cap, the V cycle as joined buttons, then Hold Fire (G). */
  private buildStances(): HTMLDivElement {
    const box = el('div', 'rw-stance');
    const key = keyCap(ORDER_KEY_CODES.stance, 'rw-stance-key');
    key.title = 'Stance (V): cycle Aggressive, Defensive, Stand Ground, Skirmish.';
    const seg = el('div', 'rw-seg');
    for (const stance of STANCES) {
      const hold = stance === 'holdFire';
      const ib = iconButton('rw-ibtn-sm rw-stbtn', STANCE_ICONS[stance], STANCE_LABEL[stance]);
      if (hold) setKeyCap(ib.kbd, ORDER_KEY_CODES.holdFire);
      const b = ib.root;
      b.title = `${STANCE_LABEL[stance]}: ${STANCE_HINT[stance]}` + (hold ? '' : '\nV cycles the stances.') +
        '\nSelect the whole army to include reinforcements. Select individual squads to change only their stance.';
      b.addEventListener('click', () => this.setStance(stance));
      if (hold) b.classList.add('rw-holdfire');
      (hold ? box : seg).append(b);
      this.stanceButtons.push({ stance, button: b, state: -1 });
      if (stance === 'skirmish') box.append(key, seg);
    }
    return box;
  }

  private onTileClick(e: MouseEvent): void {
    const target = e.target as HTMLElement | null;
    const tile = target?.closest<HTMLElement>('.rw-tile[data-id]');
    if (!tile) return;
    const id = Number(tile.dataset.id);
    if (!Number.isFinite(id)) return;
    if (e.shiftKey) this.deps.selection.toggle([id]);
    else this.deps.selection.select([id]);
  }

  /** Own selected squads that still exist and are not retreating (a retreating squad takes no orders). */
  private liveOwn(): Squad[] {
    const out: Squad[] = [];
    for (const sq of this.own) if (this.deps.world.getSquad(sq.id) === sq && !sq.retreating) out.push(sq);
    return out;
  }

  private stop(): void {
    const squads = this.liveOwn();
    if (squads.length > 0) this.deps.issue({ kind: 'stop', squadIds: squads.map((sq) => sq.id) });
  }

  /** All tight goes loose; a loose or mixed selection goes back to tight. */
  private toggleFormation(): void {
    const squads = this.liveOwn();
    if (squads.length === 0) return;
    const allTight = squads.every((sq) => sq.formation === 'tight');
    this.deps.issue({ kind: 'setFormation', squadIds: squads.map((sq) => sq.id), formation: allTight ? 'loose' : 'tight' });
  }

  /** Set a stance for the own selection. Hold Fire toggles back to Aggressive when all already hold fire. */
  private setStance(stance: Stance): void {
    const squads = this.liveOwn();
    if (squads.length === 0) return;
    this.deps.issue({ kind: 'setStance', squadIds: squads.map((sq) => sq.id), stance: stanceForClick(squads, stance) });
  }
}
