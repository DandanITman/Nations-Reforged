import { traditionChoices } from '../sim/nations/traditions';
import { traditionPanel } from './traditionPanel';
import { serviceName } from '../data/legacy';
import { districtName } from '../data/districts';
import { districtProjects, districtTile } from './districtProjects';
import { finalLevy } from './finalLevy';
import { functionMark } from './functionMark';
// Building panel (docs/TECH.md sections 22.5 and 23.4): what the selected building does. Train buttons (cost,
// time, hotkey; right click toggles repeat; extra units such as rams after the line units), the queue with
// progress (click to cancel), research (tracks, upgrades) and its queue at a library, the age-up at a Town Hall, and priest techs at a
// temple, line upgrades at training buildings, Auto
// Farms at the Town Hall, workers with add and remove at gather buildings, and construction progress with a
// cancel button for sites.
// Milestone 4: the Town Hall shows its city's capture state (bar and capturer, unrest, shield, water, wall
// upkeep) and a Defense section (Fortify and Traps open their menus above the panel; Rebuild); an enemy Town
// Hall shows its capture state and what stops the human taking it. Wall pieces and forts show their style,
// era, material and integrity, gates and towers list their traps, a standalone fort offers border walls to
// the own forts near it, and a razed foundation says how to rebuild.
// Milestone 5: the Town Hall's Ring Bell / Release button (GDD 7.5) with the citizens sheltered inside
// and the arrows per volley they give the hall (play-test round 1).
// Play-test round 3: Dig ditch and Flood moat tiles beside Fortify (shown while the sim offers them).
// Play-test round 5: a Castle section on finished wall pieces and shooting forts (castle upgrades).
// Milestone 7: a wonder shows what it gives. Last round (TECH 30): a city-state's Town Hall leaves its capture
// bar to the objective card beside it, so the capture state shows once.
// Square tiles keep a name for screen readers, with a key, a count and a tooltip (HudTip).
// The production queues hang on the map at the building (QueueCard), or stand as a tab over the dock while it is out of
// view, so a busy queue never displaces a command.
// Play-test icons (2026-10-29): painted building, wonder, age and command icons (iconFiles.ts), the flat
// SVGs as fallback.
// The DOM is rebuilt when the building or its offer changes; numbers are patched in place at about 10 Hz.

import { queueTime, unitCost } from '../sim/economy/training';
import { ageDef } from '../data/ages';
import { KENNELS } from '../data/guards';
import { TOWN_BELL } from '../data/alerts';
import { BUILDINGS, houseCapacity, HOUSE_POP, type BuildingDef } from '../data/buildings';
import { libraryLimit } from '../data/library';
import { EXTENSION_POP } from '../data/districts';
import { CAPTURE, DITCH, STRUCTURE_FIRE } from '../data/forts';
import { TRADE_GOODS, type TradeGood } from '../data/market';
import type { NationId } from '../data/nations';
import { RESOURCE_NAMES, type Cost } from '../data/resources';
import { isSimpleRoster, trainingLines, unitForAge } from '../data/roster';
import { GATHER_LINE_NAMES, GATHER_UPGRADES, getTech, isGatherSite, siteTechs, type GatherSite, type TechDef } from '../data/techs';
import { FORGE_NAMES } from '../data/forge';
import { NATIONS } from '../data/nations';
import { getTrap } from '../data/traps';
import { getWonder } from '../data/wonders';
import { UNIT_TYPES, type UnitLine, type UnitTypeDef } from '../data/units';
import {
  builderSlots,
  gatherRole,
  lastWorkerOf,
  nearestIdle,
  workerRole,
  workerSlots,
} from '../input/civilQueries';
import { freeSlotCount, unlockedSlots } from '../input/placement';
import type { Selection } from '../input/Selection';
import { trapCount, trapsOn } from '../input/trapPick';
import { keyLabel, MENU_TOGGLES, PANEL_KEYS, type DefenseMenu, type HotkeyAction } from '../input/UiState';
import { captureProblem, rebuildOffer } from '../sim/capture';
import { hallInfo, lockClock, newHallInfo } from '../sim/capture/hall';
import { structureShots, townHallArrows } from '../sim/combat/structureFire';
import { shelterCapacity } from '../sim/fieldworks/shelter';
import { borderWallOffer, ditchOffer, hasUpgrades, moatOffer, mountOf, rearmOffer, upgradeOffers, upgradeProblem, upgradesFor } from '../sim/forts';
import { greatWallOf, repairGreatWallOffer, type WallProject } from '../sim/forts/greatWall';
import { activeOffice, examProblem, EXAM_COST, EXAM_INTERVAL, OFFICES, type Office } from '../sim/economy/examinations';
import { castleHas, castleIcon, castleJob, castleKey, castleTitle } from './castleText';
import { campBare, countJobs, lineOfResearch, lineResearchId, lineUpgradeFor, marketPrice, queuedAt, researchItems, researchOffer, researchProblem, scholarsInside } from '../sim/economy';
import { econOf } from '../sim/economy/state';
import { CHARTER_COST, CHARTERS, CITY_TIERS, cityBuildMenu, cityfortSite, isRus, tierCost, tierDuration, tierEffect } from '../sim/cities/urban';
import { improveProblem, SICH_COST, sichProblem } from '../sim/economy/urban';
import { needsBuilders } from '../sim/economy/work';
import { campArmy } from '../sim/camps/state';
import { RESEARCH_QUEUE_MAX, TRAIN_QUEUE_MAX } from '../sim/economy/tuning';
import { guardOffer, kennelOf } from '../sim/guards';
import type { World } from '../sim/World';
import type { Building, City, Command, PlayerState, Trap } from '../sim/types';
import { unitTypeIconUrl } from './badge';
import { BUILDING_ICONS, buildingIcon } from './buildingIcons';
import { guardLabel, guardTitle, PAW_ICON } from './guardText';
import {
  buildTimeOf,
  captureHint,
  captureLine,
  captureOnObjectiveCard,
  captureView,
  chargesText,
  countdownText,
  hallLine,
  nationOf,
  playerName,
  razedHint,
  rearmText,
  rebuildView,
  STRUCTURE_HINT,
  structureName,
  structureRows,
  trapStateText,
  upkeepText,
  wallStateText,
} from './cityText';
import { borderSourcesText, borderValue } from './borderText';
import { cssColor, el, isolatePointer, playerColor, setText } from './dom';
import {
  ageName,
  ageUpCost,
  bonusText,
  costText,
  formatDuration,
  MAX_AGE,
  nextTech,
  popWarning,
  shortfallText,
  TRACK_NAMES,
  TRACKS,
  upgradeCost,
} from './econText';
import { AGE_UP_ICON, BUILD_ICON, ORDER_ICONS, STOP_ICON, TECH_ICONS, techIcon, TRACK_ICONS } from './commandIcons';
import { iconOr } from './iconFiles';
import { BELL_ICON, CANCEL_ICON, CAPTURE_ICON, chevronsIcon, LOOP_ICON, REBUILD_ICON, resourceIcon, SEND_ICON, TRAP_ICON, WORKER_ICON } from './icons';
import { MARKET_SHIFT_LOTS, marketReason, marketTitle } from './marketText';
import { tradeDirectory } from './objectives/FreeCities';
import { pendingCaravan } from '../sim/economy/production';
import { campPanel } from './CampPanel';
import { ActionSet, bar, captionedButton, costRow, countBadge, panelButton, smallButton, svgSpan, type Action } from './panelKit';
import { buildSignatureSection, type SignatureSection } from './signaturePanel';
import { buildingDeleteButton, DELETE_KEY, type BuildingDelete } from './deleteButton';
import { unitRoleText } from './unitRoleText';
import { BUILDING_ROLE, buildingRole } from './buildingRoleText';
import type { PausedProduction } from './pausedProduction';
import { trainList } from './trainList';
import {
  ageTileSpec,
  dressTile,
  lineUpgradeSpec,
  queuedCount,
  techTileSpec,
  tileClass,
  trainBlockReason,
  trainTip,
  unitTileSpec,
  type TileSpec,
} from './trainGrid';

/** Most items a building queues (the sim holds the same limit). */
export const QUEUE_MAX = TRAIN_QUEUE_MAX;
/** Shift + click queues this many. */
const SHIFT_COUNT = 5;

export interface BuildingPanelDeps {
  world: World;
  selection: Selection;
  humanPlayer: number;
  issue: (cmd: Command) => void;
  production?: PausedProduction;
  /** Show a short red note (a click on a greyed button). */
  toast: (text: string) => void;
}

interface TrainButton {
  typeId: string;
  loop: HTMLSpanElement;
  repeat: boolean | null;
  /** How many of this unit are queued (top right of the tile). */
  count: HTMLSpanElement;
  shownCount: number;
}

interface QueueRow {
  root: HTMLDivElement;
  /** The progress bar: only the first item in the queue has one. */
  fill: HTMLDivElement | null;
  /** The time left on the first item's card (play-test round 15), else null. */
  time: HTMLSpanElement | null;
  shown: number;
}

/** Train and research share a tile grid. Their queues sit under the building portrait. */
interface ProdArea {
  box: HTMLDivElement;
  grid: HTMLDivElement;
  queues: HTMLDivElement;
}

/** The capture state rows of a Town Hall card, patched in place. */
interface CaptureRows {
  /** The capture bar, or null when the city-state's objective card beside the panel shows it. */
  bar: { root: HTMLDivElement; fill: HTMLDivElement; text: HTMLSpanElement } | null;
  unrest: HTMLDivElement;
  unrestText: HTMLSpanElement;
  shield: HTMLDivElement;
  shieldText: HTMLSpanElement;
  water: HTMLDivElement;
  ruined: HTMLDivElement;
  upkeep: HTMLSpanElement | null;
  /** Enemy city: what stops the human taking it. */
  hint: HTMLDivElement | null;
  /** The hint shows only the sim's reason (the objective card says how to take a city-state). */
  hintProblemOnly: boolean;
  color: number;
  /** Own city: "Broken: no repair for 2:40" while its Town Hall's repair lock runs (play-test round 2). */
  broken: HTMLDivElement | null;
}

/** The Defense section of an own Town Hall, patched in place (a razed Town Hall has only Rebuild). */
interface DefenseRows {
  city: number;
  fortify: Action | null;
  traps: Action | null;
  trapsBadge: HTMLSpanElement | null;
  rebuild: Action;
  rebuildBadge: HTMLSpanElement;
  /** Dig ditch and Flood moat (play-test round 3): shown only while the sim offers them. */
  ditch: Action | null;
  moat: Action | null;
  /** The guard animal kennel (play-test round 5): shown once the city has walls; its badge counts the pack. */
  guards: { action: Action; badge: HTMLSpanElement } | null;
}

/** A border wall button of a fort card: the other fort, and the sim's price and problem (refetched now and then). */
interface BorderRow {
  to: number;
  offer: { cost: Cost; problem: string | null };
  action: Action;
  /** Tooltip head without the price. */
  title: string;
}

/** One good on a Market card: Buy and Sell with their prices, patched when a price changes (TECH 32). */
interface MarketRow {
  good: TradeGood;
  buy: Action;
  sell: Action;
  buyCost: HTMLSpanElement;
  sellCost: HTMLSpanElement;
  buyPrice: number;
  sellPrice: number;
}

/** Building panel tile: icon (SVG or an element), hidden name, key badge. */
function ptile(className: string, icon: string | HTMLElement, label: string, code: string): { root: HTMLButtonElement; name: HTMLSpanElement } {
  const root = panelButton(`rw-ibtn rw-ptile ${className}`);
  const ico = svgSpan('rw-ibtn-ico', typeof icon === 'string' ? icon : '');
  if (typeof icon !== 'string') ico.append(icon);
  const name = el('span', 'rw-ptile-name rw-sr', label);
  const kbd = el('kbd', '', code ? keyLabel(code) : '');
  kbd.hidden = code === '';
  root.append(ico, name, kbd);
  return { root, name };
}

/** A worker + or - button: the painted icon (commands/workerAdd.png) when there is one, else the sign. */
function workerButton(sign: string, icon: string, title: string): HTMLButtonElement {
  const b = smallButton(sign, title);
  const painted = iconOr('commands', icon, '');
  if (painted !== '') {
    b.innerHTML = painted;
    b.classList.add('rw-icon-btn');
  }
  return b;
}

/** A Market column head ("Buy") with its small painted icon before the text, when there is one. */
function marketLabel(text: string, icon: string): HTMLSpanElement {
  const head = el('span', 'rw-mlabel');
  const painted = iconOr('commands', icon, '');
  if (painted !== '') head.append(svgSpan('rw-mlabel-ico', painted));
  head.append(el('span', '', text));
  return head;
}

/** A tiny section head, with an optional tooltip. */
function sectionHead(text: string, title = ''): HTMLDivElement {
  const h = el('div', 'rw-bsection-head', text);
  if (title !== '') h.title = title;
  return h;
}

/** A small unit badge image for a tile. */
function unitImg(color: number, type: UnitTypeDef): HTMLImageElement {
  const img = el('img', 'rw-tbtn-icon');
  img.src = unitTypeIconUrl(color, type);
  img.alt = '';
  img.draggable = false;
  return img;
}

/** A dashed teal tile that says a research line is done or all queued (not a button). */
function doneTile(icon: string, text: string): HTMLDivElement {
  const done = el('div', 'rw-ibtn rw-ptile rw-rbtn rw-rdone bp-tile bp-tech');
  done.append(svgSpan('rw-ibtn-ico', icon), el('span', 'rw-rbtn-name rw-sr', text));
  done.title = text;
  return done;
}

/** The age-up icon (commands/ageUp.png, else the flat SVG): also the fallback of a tech without its own. */
const AGE_UP = iconOr('commands', 'ageUp', AGE_UP_ICON);

/** The icon of advancing to age `next`: that age's painting (ages/age_3.png), else the age-up icon. */
export function ageUpIcon(next: number): string {
  return iconOr('ages', `age_${next}`, AGE_UP);
}

/** The icon of a research queue item: the age-up to `nextAge`, a track level, a one-off or a gather step. */
export function researchIcon(id: string, nextAge: number): string {
  if (id === 'age') return ageUpIcon(nextAge);
  const tech = getTech(id);
  if (!tech) return AGE_UP;
  if (tech.track !== null) return techIcon(tech.id, TRACK_ICONS[tech.track]);
  if (tech.at === 'forge') return techIcon(tech.id, TECH_ICONS[tech.id] ?? BUILDING_ICONS.forge);
  // A nation's own tech (play-test round 10b): its painting (techs/<id>.png), else its building.
  if (tech.nation !== undefined) return techIcon(tech.id, BUILDING_ICONS[tech.at]);
  return TECH_ICONS[tech.id] ?? (isGatherSite(tech.at) ? BUILDING_ICONS[tech.at] : AGE_UP);
}

const RALLY_HINT = 'Right click the ground to set the rally point.';
const RESEARCH_HINT = `Click to queue, up to ${RESEARCH_QUEUE_MAX} at a time. Each is paid when queued.`;
const AUTO_FARMS_TITLE = 'Auto Farms places one farm per click on the best free slot.';
const FORTIFY_TITLE = 'Fortify this city. Preview a layout and price, or choose Upgrade walls to arm the towers.';
const TRAPS_TITLE = 'Traps: hidden defenses with a few charges. Place them on the ground, on gates or on towers.';
const REBUILD_TITLE = 'Rebuild every razed foundation in this city at half its price.';
const DITCH_TITLE =
  'Dig ditch: a trench 6 m outside the walls, with a causeway before each gate. Foot soldiers cross it slowly; horses, carts and siege engines must use the causeways. Enemy foot can fill it. Citizens dig it.';
const MOAT_TITLE = 'Flood moat: let the river into the ditch. A moat stops everyone but at the causeways, and takes three times as long to fill.';

/** A border wall reaches at most this far between two forts (m; TECH 23.3, the sim holds the same limit). */
export const BORDER_WALL_REACH = 400;
/** Most border wall buttons on a fort card (the nearest forts first). */
const BORDER_ROWS = 3;
/** The border wall planner is costly: its offers are fetched this often while the card shows (sim s). */
const BORDER_REFRESH = 2;

/**
 * Own finished standalone forts other than `from` within reach of it, nearest first, at most `max`.
 * Plain data for the fort card (and tests).
 */
export function borderWallTargets(world: World, from: Building, max = BORDER_ROWS): Building[] {
  const out: { b: Building; d: number }[] = [];
  for (const b of world.buildings) {
    if (b.id === from.id || b.owner !== from.owner || b.state !== 'done' || BUILDINGS[b.type].kind !== 'fort') continue;
    const d = Math.hypot(b.x - from.x, b.z - from.z);
    if (d <= BORDER_WALL_REACH) out.push({ b, d });
  }
  out.sort((p, q) => p.d - q.d || p.b.id - q.b.id);
  return out.slice(0, max).map((o) => o.b);
}

/** Citizens sheltered in Town Hall or fort `hall` (Squad.garrison, GDD 7.5). */
export function shelteredCount(world: World, hall: number): number {
  let n = 0;
  const list = world.squads;
  for (let i = 0; i < list.length; i++) if (list[i]!.garrison === hall) n++;
  return n;
}

/**
 * The bell button's label and line: Ring Bell, or Release with how many are inside. `arrows` is the
 * Town Hall's volley now, `full` its volley with the hall full (`cap` citizens), every `period` seconds.
 */
export function bellView(
  ringing: boolean,
  sheltered: number,
  arrows: number,
  full: number,
  period: number,
  cap: number = TOWN_BELL.capacity,
): { label: string; text: string } {
  const now = `${arrows} ${arrows === 1 ? 'arrow' : 'arrows'} every ${period} s`;
  if (!ringing) {
    return {
      label: 'Ring Bell',
      text: `Citizens within ${TOWN_BELL.radius} m run into the Town Hall or the nearest fort with room. The Town Hall shoots ${now} now, ${full} with ${cap} inside.`,
    };
  }
  return {
    label: 'Release',
    text: `Sheltered ${sheltered}/${cap} in the Town Hall. Arrows: ${arrows} every ${period} s. Release sends everyone back to work.`,
  };
}

/** The Town Hall's bell row, patched in place. */
interface BellRow {
  city: number;
  hall: number;
  action: Action;
  label: HTMLSpanElement;
  badge: HTMLSpanElement;
}

/** A trap row on a gate or tower card. */
interface HostTrapRow {
  trap: Trap;
  state: HTMLSpanElement;
  charges: HTMLSpanElement;
}

/** The unit a line trains for a player now, or null when the line has no unit yet. */
export function lineUnitOf(ps: PlayerState, line: UnitLine): string | null {
  return ps.lineUnit[line] ?? null;
}

/** First age after `age` in which `line` has a unit for `nation`, or 0 when none. */
export function unlockAge(nation: NationId, line: UnitLine, age: number): number {
  for (let a = age + 1; a <= MAX_AGE; a++) if (unitForAge(nation, line, a) !== null) return a;
  return 0;
}

/** The newer unit a line can upgrade to, or null (no unit yet, or already the newest). */
export function lineUpgradeOf(ps: PlayerState, nation: NationId, line: UnitLine): string | null {
  const cur = ps.lineUnit[line];
  if (cur === undefined) return null;
  const next = unitForAge(nation, line, ps.age);
  return next !== null && next !== cur ? next : null;
}

const unitById = new Map(UNIT_TYPES.map((u) => [u.id, u]));

/**
 * What the queue list shows: the queued type ids, or (for an empty queue) whether the building repeats.
 * The list is rebuilt when this changes.
 */
export function queueKeyOf(b: Building): string {
  if (b.queue.length === 0) return b.repeat !== null ? 'repeat' : 'empty';
  let key = '';
  for (const item of b.queue) key += `${item.typeId},`;
  return key;
}

/**
 * Real seconds a research item still needs: stepResearch adds dt times the owner's research speed (relics, wonders,
 * the Observatory) to its progress, and its time does not include that speed.
 */
export function researchSecondsLeft(world: World, owner: number, item: { time: number; progress: number }): number {
  const speed = econOf(world).players[owner]?.bonus.research ?? 1;
  return Math.max(0, item.time - item.progress) / (speed > 0 ? speed : 1);
}

/** Unit type by id, or null for null or an unknown id. */
export function unitTypeOrNull(id: string | null): UnitTypeDef | null {
  return id === null ? null : (unitById.get(id) ?? null);
}

function unitNameOf(typeId: string): string {
  return unitById.get(typeId)?.name ?? typeId;
}

export class BuildingPanel {
  /** The panel (inside the bottom strip). */
  readonly root: HTMLDivElement;
  private readonly deps: BuildingPanelDeps;
  private readonly info: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private readonly side: HTMLDivElement;

  private builtId = -1;
  private builtKey = '';
  private queueKey = '';
  private readonly actions: ActionSet;
  private readonly trainButtons: TrainButton[] = [];
  private readonly queueRows: QueueRow[] = [];
  private readonly hotkeys = new Map<string, HotkeyAction>();
  /** Keys of the buttons that open and close the city menus (they win over the open menu's keys). */
  private readonly toggleKeys = new Map<string, HotkeyAction>();
  private readonly hostTraps: HostTrapRow[] = [];
  private readonly trapScratch: Trap[] = [];

  // Patched values (null when the section is not shown).
  private progressFill: HTMLDivElement | null = null;
  private progressText: HTMLSpanElement | null = null;
  private siteStatus: { row: HTMLDivElement; label: HTMLSpanElement } | null = null;
  private integrity: { root: HTMLDivElement; fill: HTMLDivElement; text: HTMLSpanElement } | null = null;
  private sheltered: HTMLSpanElement | null = null;
  private workersText: HTMLSpanElement | null = null;
  private farm: { action: Action; badge: HTMLSpanElement } | null = null;
  private rally: HTMLButtonElement | null = null;
  private routeText: HTMLSpanElement | null = null;
  /** The research in progress: its bar, the hidden time text and the strip item whose tooltip says the time. */
  private researchRow: { fill: HTMLDivElement; text: HTMLSpanElement; item: HTMLButtonElement | null; label: string } | null = null;
  /** The train and research grid with its queue strips (made on first use). */
  private prod: ProdArea | null = null;
  /** Where the queue strips show: this panel, or the card at the building (QueueCard). */
  private queueHost: HTMLElement;
  private cancel: { action: Action; name: string } | null = null;
  private queueList: HTMLDivElement | null = null;
  /** Under the train buttons: why new units wait (the population cap). */
  private trainNote: HTMLDivElement | null = null;
  private capture: CaptureRows | null = null;
  private readonly hall = newHallInfo();
  private defense: DefenseRows | null = null;
  private bell: BellRow | null = null;
  /** Castle upgrades (play-test round 5): the running upgrade's line and bar. */
  private castle: { fill: HTMLDivElement; text: HTMLSpanElement } | null = null;
  private tier: { fill: HTMLDivElement; text: HTMLSpanElement } | null = null;
  private readonly border: BorderRow[] = [];
  private readonly market: MarketRow[] = [];
  private patchDistrict: (() => void) | null = null;
  private patchLevy: (() => void) | null = null;
  private patchTradeDirectory: (() => void) | null = null;
  private patchCamp: (() => void) | null = null;
  private borderAt = -Infinity;
  private shownProgress = -1;
  private shownIntegrity = -1;
  private shownWorkers = '';
  /** A fort's citizens sheltered by the town bell, "n/capacity" (play-test round 10). */
  private shelterText: HTMLSpanElement | null = null;
  /** Play-test round 10b: the power section of an own signature building (signaturePanel.ts). */
  private sigPower: SignatureSection | null = null;
  /** Play-test round 11: the Delete button in the header of an own building (ui/deleteButton.ts). */
  private del: BuildingDelete | null = null;

  constructor(parent: HTMLElement, deps: BuildingPanelDeps) {
    this.deps = deps;
    this.actions = new ActionSet(deps.toast);
    this.root = el('div', 'rw-panel rw-bpanel rw-bldpanel');
    this.root.hidden = true;
    this.queueHost = this.root;
    this.info = el('div', 'rw-binfo');
    this.body = el('div', 'rw-bbody');
    this.side = el('div', 'rw-bside');
    this.root.append(this.info, this.body, this.side);
    isolatePointer(this.root);
    parent.append(this.root);
  }

  /** Show the queue strips in `host` (the card at the building), or null: as a tab on this panel. */
  hostQueues(host: HTMLElement | null): void {
    this.queueHost = host ?? this.root;
    // Called each frame the camera moves: adding it again would drop a click under way.
    if (this.prod && this.prod.queues.parentElement !== this.queueHost) this.queueHost.append(this.prod.queues);
  }

  private get queues() {
    return this.deps.production?.queues ?? this.deps.world;
  }

  /** Show the selected building at once, or hide (call every frame; cheap when nothing changed). */
  sync(): void {
    const id = this.deps.selection.building;
    const b = id >= 0 ? this.queues.getBuilding(id) : undefined;
    if (!b) {
      if (this.builtId !== -1 || !this.root.hidden) this.hide();
      return;
    }
    if (b.id !== this.builtId) this.build(b, this.structureKey(b));
  }

  /** Rebuild when the offer changed (state, age, research), else patch progress, counts and buttons (about 10 Hz). */
  refresh(): void {
    this.sync();
    if (this.builtId < 0) return;
    const b = this.queues.getBuilding(this.builtId);
    if (!b) return;
    const key = this.structureKey(b);
    if (key !== this.builtKey) {
      this.build(b, key);
      return;
    }
    this.patch(b);
  }

  private hide(): void {
    this.del?.arm.disarm();
    this.del = null;
    this.builtId = -1;
    this.builtKey = '';
    this.root.hidden = true;
    this.deps.selection.ui.setHotkeys('building', null);
    this.deps.selection.ui.setHotkeys(MENU_TOGGLES, null);
  }

  /**
   * What decides the panel's buttons and header: state, owner, age, techs, line units, research in progress,
   * the city level a Town Hall shows, a wall piece's era, and the traps a gate or tower holds.
   */
  private bridgeFor(b: Building): Building | undefined {
    if (b.drawbridge) return b;
    if (b.type === 'gate' && b.fort?.layout === 'squareFort') {
      return this.deps.world.buildings.find(deck => deck.drawbridge?.gate === b.id);
    }
    return undefined;
  }

  private buildBridgeControl(bridge: Building): void {
    const deck = bridge.drawbridge!;
    const box = el('div', 'rw-bsection');
    box.append(sectionHead('Drawbridge'));
    if (bridge.state === 'done') {
      const label = deck.raised ? 'Lower bridge' : 'Raise bridge';
      const tile = ptile('rw-rbtn rw-defbtn', BUILDING_ICONS.drawbridge, label, '');
      tile.root.setAttribute('aria-label', label);
      this.actions.add(tile.root, label + '. The crossing is blocked until fully lowered.', () => '', () =>
        this.deps.issue({ kind: 'setDrawbridge', building: bridge.id, player: this.deps.humanPlayer, raised: !deck.raised }));
      box.append(tile.root);
    } else box.append(el('div', 'rw-binfo-hint', bridge.state === 'site' ? 'Rebuilding' : 'Destroyed. Use Rebuild at the Town Hall.'));
    this.body.append(box);
  }

  private buildExaminations(hall: Building): void {
    const { world, humanPlayer, issue } = this.deps;
    const box = el('div', 'rw-bsection rw-projects rw-prefects');
    const row = el('div', 'rw-district-row');
    const post = world.getCity(hall.city)?.prefect;
    const current = activeOffice(world, hall);
    const status = post ? OFFICES[post.office].name + (current ? ' · ' + OFFICES[current].effect : ' · Needs a staffed hall')
      : 'Assign a scholar to appoint one city prefect.';
    const title = sectionHead('City prefect');
    title.append(costRow(EXAM_COST));
    box.append(title);
    for (const office of Object.keys(OFFICES) as Office[]) {
      const { name, effect } = OFFICES[office];
      const tile = districtTile(office, name, EXAM_COST);
      tile.button.setAttribute('aria-label', 'Appoint ' + name);
      tile.button.setAttribute('aria-pressed', String(post?.office === office));
      this.actions.add(tile.button,
        `${name} · ${tile.quote}\n${effect}\nKeep a scholar assigned. Replace the prefect after ${EXAM_INTERVAL}s.`,
        () => examProblem(world, humanPlayer, hall, office),
        () => issue({ kind: 'examination', player: humanPlayer, building: hall.id, office }));
      row.append(tile.root);
    }
    box.append(row, el('div', 'rw-project-state', status));
    this.body.append(box);
  }

  private buildGreatWall(project: WallProject): void {
    const { world, humanPlayer, issue } = this.deps;
    const box = el('div', 'rw-bsection');
    const next = project.sections[project.next];
    const status = project.wait || (project.paused && next ? 'Funding paused' : next ? 'Next · ' + costText(next.cost) :
      project.current.length ? 'Finishing construction' : 'Patrols move at 2× speed');
    box.append(sectionHead(`Great Wall · ${project.next} / ${project.sections.length} funded`), el('div', 'rw-binfo-hint', status));
    const row = el('div', 'rw-prow rw-wall-policies');
    const policy = (mode: Extract<Command, {kind: 'greatWallPolicy'}>['policy'], label: string, icon: string, help: string, code = '') => {
      const tile = captionedButton('rw-ptile rw-wall-policy', icon, label, code ? keyLabel(code) : '');
      const button = tile.root;
      if (mode === 'right') tile.ico.classList.add('rw-turn-right');
      if (mode === 'hold' || mode === 'local' || mode === 'all') {
        button.setAttribute('aria-pressed', String(mode === project.response));
      }
      this.actions.add(button, help, () => '', () => issue({ kind: 'greatWallPolicy', player: humanPlayer, policy: mode }));
      row.append(tile.label);
    };
    if (next) policy('fund', project.paused ? 'Resume' : 'Pause', iconOr('hud', project.paused ? 'play' : 'pause', STOP_ICON),
      'Pause or resume payments for upcoming sections. Paid sections finish automatically.');
    if (next && project.heading !== undefined) {
      policy('left', 'Left', iconOr('hud', 'slower', '↶'), 'Turn the remaining wall left by 15°. Paid sections stay in place.', 'KeyQ');
      policy('right', 'Right', iconOr('hud', 'slower', '↶'), 'Turn the remaining wall right by 15°. Paid sections stay in place.', 'KeyE');
    }
    const repair = repairGreatWallOffer(world, project);
    if (repair.broken.length) policy('rebuild', 'Rebuild', iconOr('commands', 'rebuild', REBUILD_ICON), 'Restore the breached sections for ' + costText(repair.cost));
    policy('hold', 'Hold', ORDER_ICONS.holdArea, 'Keep all wall squads where they are when beacons light.');
    policy('local', 'Local', ORDER_ICONS.defendRegion, 'Send nearby idle wall squads toward a beacon at double speed.');
    policy('all', 'All', SEND_ICON, 'Call idle squads from anywhere along the connected wall at double speed.');
    box.append(row);
    this.body.append(box);
  }

  private structureKey(b: Building): string {
    const { world } = this.deps;
    const ps = world.player(this.deps.humanPlayer);
    const def = BUILDINGS[b.type];
    let key = `${b.id}|${b.state}|${b.owner}|${ps.age}|${ps.techs.length}|${b.research ? b.research.id : '-'}`;
    if (b.owner === this.deps.humanPlayer && b.state === 'done') {
      key += '|traditions:' + traditionChoices(world,b).map(c=>c.id + Number(c.active ?? false) + (c.prestige ?? 0) + c.name).join(',');
    }
    if (b.floor) key += '|floor' + b.floor;
    if (b.practice === 'extension') key += '|extended';
    if (b.floorProgress !== undefined) key += '|upgrading';
    if (b.type === 'university' && this.nation() === 'chinese') {
      const post = world.getCity(b.city)?.prefect;
      key += '|Exam' + post?.office + post?.hall + activeOffice(world, b);
    }
    if (b.sich) key += '|sich';
    if (b.palace) key += '|palace';
    for (const q of b.researchQueue) key += `,${q.id}`;
    for (const line of trainingLines(this.nation(), def.id)) key += `|${ps.lineUnit[line] ?? '-'}`;
    if (b.type === 'town_hall') {
      const city = world.getCity(b.city);
      key += `|L${city?.level ?? 0}|${city?.ruined ? 'R' : ''}|B${city?.radius ?? 0}`;
      if (city?.fortLayout === 'squareFort') key += '|Square';
      if (city?.charter) key += '|charter' + city.charter;
      if (city?.noCurtain) key += '|noCurtain';
      if (city?.curtain) key += '|curtain';
      // The capture bar moves to and from the city-state's objective card as that card opens and closes.
      if (captureOnObjectiveCard(world, this.deps.selection.objective, b)) key += '|O';
    }
    const bridge = this.bridgeFor(b);
    if (bridge) key += '|D' + bridge.id + bridge.state + bridge.drawbridge!.raised;
    if (b.fort !== null) key += `|E${b.fort.era}|${b.fort.weapon ?? '-'}`;
    if (b.fort?.greatWall !== undefined) {
      const p = greatWallOf(world, b.owner);
      if (p) key += `|GW${p.next}|${p.revision}|${p.paused}|${p.response}|${p.wait}|${p.current.length > 0}|${repairGreatWallOffer(world, p).broken.length}`;
    }
    if (hasUpgrades(b)) key += `|C${castleKey(world, b)}`;
    if (b.type === 'gate' || b.type === 'tower') key += `|T${trapsOn(world, b.id, this.trapScratch).length}`;
    if (def.kind === 'fort') {
      // New forts in reach add border wall buttons.
      let n = 0;
      for (const o of world.buildings) {
        if (o.owner === b.owner && o.state === 'done' && BUILDINGS[o.type].kind === 'fort') n++;
      }
      key += `|F${n}`;
    }
    return key;
  }

  // ---- Build ----

  private build(b: Building, key: string): void {
    this.builtId = b.id;
    this.builtKey = key;
    this.queueKey = '';
    this.actions.clear();
    this.trainButtons.length = 0;
    this.queueRows.length = 0;
    this.hostTraps.length = 0;
    this.hotkeys.clear();
    this.toggleKeys.clear();
    this.progressFill = null;
    this.progressText = null;
    this.siteStatus = null;
    this.integrity = null;
    this.sheltered = null;
    this.workersText = null;
    this.farm = null;
    this.rally = null;
    this.routeText = null;
    this.researchRow = null;
    this.prod?.queues.remove();
    this.prod = null;
    this.cancel = null;
    this.queueList = null;
    this.trainNote = null;
    this.capture = null;
    this.defense = null;
    this.bell = null;
    this.castle = null;
    this.tier = null;
    this.border.length = 0;
    this.market.length = 0;
    this.patchTradeDirectory = null;
    this.patchDistrict = null;
    this.patchLevy = null;
    this.patchCamp = null;
    this.borderAt = -Infinity;
    this.shownProgress = -1;
    this.shownIntegrity = -1;
    this.shownWorkers = '';
    this.shelterText = null;
    this.sigPower = null;
    this.del?.arm.disarm();
    this.del = null;
    this.info.replaceChildren();
    this.body.replaceChildren();
    this.side.replaceChildren();

    const { world, humanPlayer } = this.deps;
    const def = BUILDINGS[b.type];
    const own = b.owner === humanPlayer;
    this.root.style.setProperty('--rw-player', cssColor(playerColor(world.players, b.owner)));
    this.root.classList.toggle('rw-enemy', !own);
    this.root.classList.toggle('rw-hall', b.type === 'town_hall');
    this.buildInfo(b, def, own);
    if (own && b.fort?.greatWall !== undefined) {
      const project = greatWallOf(world, humanPlayer);
      if (project) this.buildGreatWall(project);
    }

    if (own && b.state === 'site') {
      this.buildSite(b);
    } else if (own && b.state === 'done') {
      const ps = world.player(humanPlayer);
      const nation = this.nation();
      const bridge = this.bridgeFor(b);
      if (bridge) this.buildBridgeControl(bridge);
      if (b.additions?.includes('ha_medicine')) this.buildTraining(b,{...def,trainsRoles:['priest']},ps,nation);
      else if (b.type === 'temple' && b.service === 'in_sun' && ps.age>=2) this.buildTraining(b,{...def,trainsRoles:['priest','scholar']},ps,nation);
      else if (def.trainsLines.length > 0 || def.trainsRoles.length > 0) this.buildTraining(b, def, ps, nation);
      if (b.type === 'university' && nation === 'chinese') this.buildExaminations(b);
      if (def.research) this.buildResearch(b, ps);
      // Reserve the research queue before assembling the City controls.
      const age = b.type === 'town_hall' ? this.buildAgeUp(b, ps) : null;
      if (!isSimpleRoster(nation) && def.trainsLines.length > 0 && b.type !== 'siege_camp') this.buildUpgrades(b, def, ps, nation);
      if (b.type === 'town_hall') {
        this.buildAutoFarms(b, age);
        const city = world.getCity(b.city);
        if (city && !city.ruined) this.buildDefense(city);
        // Auto Farms takes its key after Defense's, so the Fortify and Traps letters stay where they were;
        // the age-up's key comes last for the same reason.
        const farm = this.farm as { action: Action } | null;
        if (farm) this.lateKey(farm.action);
        if (age) this.lateKey(age);
        // Play-test round 10b: England's and Rome's own Town Hall techs (their queue is the age-up's strip).
        this.buildNationRow(b, ps, nation, (id) => queuedAt(b, id));
        if (nation === 'mexica') this.patchLevy = finalLevy(this.body, this.deps, b);
      }
      if (b.type === 'gate' || b.type === 'tower') this.buildHostTraps(b);
      if (def.kind === 'fort') this.buildBorderWalls(b);
      if (hasUpgrades(b)) this.buildCastle(b);
      if (b.type === 'market') this.buildMarket(b);
      if (nation === 'byzantines') this.buildImperial(b);
      if (nation === 'kievan_rus' && b.type === 'stable' && !b.sich) this.buildSich(b);
      if (b.type === 'market') this.patchTradeDirectory = tradeDirectory(this.body, this.deps, this.actions);
      if (nation === 'mongols') this.patchCamp = campPanel(this.body, world, b, this.actions, this.deps.issue);
      const live = world.getBuilding(b.id)!;
      const projects = districtProjects(this.body, this.deps, live, this.actions);
      const traditions = traditionPanel(this.body, this.deps, live, this.actions);
      this.patchDistrict = () => { traditions?.(); projects?.(); };
      this.sigPower = buildSignatureSection(world, b, humanPlayer, this.actions, this.deps.issue);
      if (this.sigPower) {
        this.body.append(this.sigPower.root);
        this.lateKey(this.sigPower.action);
      }
    } else if (own && b.state === 'razed' && b.type === 'town_hall') {
      // A Town Hall razed by siege fire: its city lives on, and only Rebuild brings it (and the rest) back.
      const city = world.getCity(b.city);
      if (city && !city.ruined) this.buildDefense(city, true);
    }
    // Play-test round 11: Delete sits in the header and takes the Delete key (after every letter key is given out).
    const head = this.info.firstElementChild as HTMLElement | null;
    if (own && head !== null && b.fort?.greatWall === undefined && (b.state === 'done' || b.state === 'site')) {
      const { issue, selection } = this.deps;
      this.del = buildingDeleteButton(world, humanPlayer, b, structureName(b, this.nation()), head, this.actions, issue, () => selection.clear());
      this.hotkeys.set(DELETE_KEY, this.del.key);
    }
    this.body.hidden = this.body.childElementCount === 0;
    this.side.hidden = this.side.childElementCount === 0;
    this.deps.selection.ui.setHotkeys('building', own ? this.hotkeys : null);
    this.deps.selection.ui.setHotkeys(MENU_TOGGLES, own ? this.toggleKeys : null);
    this.root.hidden = false;
    this.patch(b);
  }

  private buildInfo(b: Building, def: BuildingDef, own: boolean): void {
    const { world } = this.deps;
    const nation = nationOf(world, b.owner);
    const head = el('div', 'rw-binfo-head');
    const baseIcon = buildingIcon(b.type, nation, b.variant);
    const upgraded = b.floor ? `${b.type}_${b.floor}` : b.sich ? 'sich' : null;
    const icon = svgSpan('rw-bico rw-bico-lg', upgraded ? iconOr('districts', upgraded, baseIcon) : baseIcon);
    const title = el('div', 'rw-binfo-title');
    title.append(el('div', 'rw-binfo-name', structureName(b, nation)));
    const city = world.getCity(b.city);
    const sub = el('div', 'rw-binfo-sub');
    if (def.kind === 'fort' && structureName(b, nation) !== def.name) sub.append(el('span', '', def.name));
    if (city) sub.append(el('span', 'rw-building-city', city.name));
    if (city?.capital) sub.append(el('span', 'rw-capital', 'Capital'));
    if (city && b.type === 'town_hall' && b.state !== 'razed') sub.append(el('span', 'rw-level', `Level ${city.level}`));
    if (b.state === 'razed') sub.append(el('span', 'rw-tag-razed', 'Razed'));
    if (!own) {
      const p = world.players.find((pl) => pl.id === b.owner);
      sub.append(el('span', 'rw-tag-enemy', p ? p.name : 'Enemy'));
    }
    title.append(sub);
    head.append(icon, title);
    const role = b.type === 'wonder' ? wonderHint(b.variant) ?? BUILDING_ROLE.wonder : buildingRole(b.type, nation);
    head.title = structureName(b, nation) + ': ' + role;
    if (own && b.state === 'done' && (def.trainsLines.length > 0 || def.trainsRoles.length > 0)) head.title += '\n' + RALLY_HINT;
    this.info.append(head);

    if (b.state === 'razed') {
      this.info.append(el('div', 'rw-binfo-hint', own && b.fort?.greatWall !== undefined ? 'Use Rebuild on a Great Wall section.' : razedHint(b, own)));
      // A razed Town Hall's city can still be captured: show its state.
      if (b.type === 'town_hall' && city && !city.ruined) this.buildCaptureRows(b, city, own);
      return;
    }
    if (b.state === 'site') {
      const row = el('div', 'rw-binfo-row');
      const label = el('span', 'rw-binfo-key', !own ? 'Being built' : cityfortSite(b) ? 'Automatic construction' : 'Under construction');
      if (own && needsBuilders(b)) this.siteStatus = { row, label };
      this.progressText = el('span', 'rw-binfo-val');
      row.append(label, this.progressText);
      const p = bar('rw-pbar-build');
      this.progressFill = p.fill;
      this.info.append(row, p.root);
      return;
    }
    // Keep integrity visible, even at full strength, so damage never moves the buttons.
    const integ = bar('rw-pbar-hp');
    const text = el('span', 'rw-binfo-val');
    const row = el('div', 'rw-binfo-row');
    row.append(el('span', 'rw-binfo-key', 'Integrity'), text);
    const box = el('div', 'rw-binfo-integrity');
    box.append(row, integ.root);
    this.info.append(box);
    this.integrity = { root: box, fill: integ.fill, text };
    // Keep wall details alongside the portrait so the commands stay close to the map.
    const mount = mountOf(world, b);
    const stats = structureRows(b, nation, mount);
    const details = stats.length > 1 ? el('div', 'rw-fort-stats') : this.info;
    if (details !== this.info) {
      details.append(sectionHead('Structure'));
      this.info.append(details);
    }
    for (const [k, v] of stats) {
      const stat = el('div', 'rw-binfo-row');
      stat.append(el('span', 'rw-binfo-key', k), el('span', 'rw-binfo-val', v));
      details.append(stat);
    }
    // Play-test round 13: the city's border radius and its sources (ui/borderText.ts).
    if (b.type === 'town_hall' && city && !city.ruined) {
      head.title += `\nBorder ${borderValue(city)} · ${borderSourcesText(world, city)}`;
      if (own) {
        this.sheltered = el('span', 'rw-binfo-val');
        const shelter = el('div', 'rw-binfo-row');
        shelter.append(el('span', 'rw-binfo-key', 'Sheltered'), this.sheltered);
        this.info.append(shelter);
      }
    }
    if (b.type === 'town_hall' && city) this.buildCaptureRows(b, city, own);
    if (!own) return;

    if (gatherRole(b) !== null) this.buildWorkers(b);
    if (b.type === 'market') {
      this.routeText = el('span', 'rw-binfo-val');
      const r = el('div', 'rw-binfo-row');
      r.append(el('span', 'rw-binfo-key', 'Trade routes'), this.routeText);
      this.info.append(r);
    }
    if ((def.kind === 'fort' || b.type === 'royal_keep') && shelterCapacity(world, b) > 0) {
      // Citizens of a nearby city shelter here when its bell rings (play-test round 10).
      this.shelterText = el('span', 'rw-binfo-val');
      const r = el('div', 'rw-binfo-row');
      r.title = `Citizens shelter here when a nearby Town Hall rings its bell; every ${TOWN_BELL.citizensPerArrow} inside add an arrow.`;
      r.append(el('span', 'rw-binfo-key', 'Sheltered'), this.shelterText);
      this.info.append(r);
    }
    const hint = b.fort?.greatWall !== undefined && b.type === 'wall'
      ? 'Right-click to post melee or ranged infantry. Right-click another section to march at 2× speed.'
      : mount && b.fort ? 'This siege engine fires automatically.'
      : b.type === 'tower' && b.city >= 0 && !b.fort?.weapon ? 'Open Fortify at the city center and choose Upgrade walls for tower fire.'
      : b.type === 'wonder' ? wonderHint(b.variant)
      : b.type === 'house' && this.nation() === 'chinese' ? `Population cap +${houseCapacity(this.nation())} while it stands.`
      : b.practice === 'extension' ? `Population cap +${HOUSE_POP + EXTENSION_POP} while it stands.` : STRUCTURE_HINT[b.type];
    if (hint !== undefined) this.info.append(el('div', 'rw-binfo-hint', hint));
  }

  /**
   * A Town Hall's capture state: bar and capturer, unrest, shield, water, wall upkeep or the capture hint. A
   * city-state's objective card shows the bar and how to take it, so then the panel shows neither.
   */
  private buildCaptureRows(b: Building, city: City, own: boolean): void {
    const onCard = captureOnObjectiveCard(this.deps.world, this.deps.selection.objective, b);
    const row = (cls: string, key: string, icon?: string): { root: HTMLDivElement; val: HTMLSpanElement } => {
      const r = el('div', `rw-binfo-row ${cls}`);
      if (icon) r.append(svgSpan('rw-mico', icon));
      const val = el('span', 'rw-binfo-val');
      r.append(el('span', 'rw-binfo-key', key), val);
      r.hidden = true;
      return { root: r, val };
    };
    const box = el('div', 'rw-capture');
    let capBar: CaptureRows['bar'] = null;
    if (!onCard) {
      const contested = el('div', 'rw-capture-bar');
      const head = row('rw-capture-head', own ? 'Under attack' : 'Capture', CAPTURE_ICON);
      head.root.hidden = false;
      const p = bar('rw-pbar-capture');
      contested.append(head.root, p.root);
      contested.hidden = true;
      box.append(contested);
      capBar = { root: contested, fill: p.fill, text: head.val };
    }
    const unrest = row('rw-warnrow', 'Unrest');
    const shield = row('', 'Capture shield');
    const water = el('div', 'rw-binfo-row rw-badrow', own ? 'Water cut: the garrison loses heart' : 'Water cut');
    water.hidden = true;
    const ruined = el('div', 'rw-binfo-row rw-badrow', 'Ruined: no land, people or output');
    ruined.hidden = true;
    box.append(unrest.root, shield.root, water, ruined);
    let broken: HTMLDivElement | null = null;
    if (own) {
      broken = el('div', 'rw-binfo-row rw-badrow');
      broken.hidden = true;
      box.append(broken);
    }
    let upkeep: HTMLSpanElement | null = null;
    let hint: HTMLDivElement | null = null;
    if (own) {
      const u = row('', 'Wall upkeep');
      u.root.hidden = false;
      u.root.title = 'Wealth per minute for all your walls and towers';
      upkeep = u.val;
      box.append(u.root);
    } else {
      hint = el('div', 'rw-binfo-hint');
      box.append(hint);
    }
    this.info.append(box);
    this.capture = {
      bar: capBar,
      unrest: unrest.root,
      unrestText: unrest.val,
      shield: shield.root,
      shieldText: shield.val,
      water,
      ruined,
      upkeep,
      hint,
      hintProblemOnly: onCard,
      color: -1,
      broken,
    };
  }

  /** Workers n / max with remove and add buttons (gather buildings). */
  private buildWorkers(b: Building): void {
    const row = el('div', 'rw-binfo-row rw-workers');
    const ico = svgSpan('rw-mico', WORKER_ICON);
    const role = gatherRole(b);
    row.append(ico, el('span', 'rw-binfo-key', role === 'scholar' ? 'Scholars' : 'Workers'));
    this.workersText = el('span', 'rw-binfo-val');
    const minus = workerButton('−', 'workerRemove', 'Send a worker away (idle)');
    const plus = workerButton('+', 'workerAdd', 'Send the nearest idle worker here');
    row.append(this.workersText, minus, plus);
    this.info.append(row);
    this.actions.add(
      minus,
      'Send a worker away (idle)',
      () => (lastWorkerOf(this.deps.world, b) === null ? 'Nobody works here' : ''),
      () => this.removeWorker(),
    );
    this.actions.add(plus, 'Send the nearest idle worker here', () => this.addWorkerReason(), () => this.addWorker());
  }

  /** Construction: progress, builders with an add button, and Cancel. */
  private buildSite(b: Building): void {
    const box = el('div', 'rw-bsection');
    box.append(sectionHead('Construction'));
    const row = el('div', 'rw-binfo-row rw-workers');
    if (cityfortSite(b)) {
      row.append(el('span', 'rw-binfo-key', 'No citizens needed'));
    } else {
      row.append(svgSpan('rw-mico', WORKER_ICON), el('span', 'rw-binfo-key', 'Builders'));
      this.workersText = el('span', 'rw-binfo-val');
      const plus = workerButton('+', 'workerAdd', 'Send the nearest idle citizen to build');
      row.append(this.workersText, plus);
      this.actions.add(plus, 'Send the nearest idle citizen to build', () => this.addWorkerReason(), () => this.addWorker());
    }
    if (b.fort?.greatWall !== undefined) {
      box.append(row);
      this.body.append(box);
      return;
    }
    const name = structureName(b, this.nation());
    const cancel = ptile('rw-ibtn-sm rw-danger rw-cancel-site', iconOr('commands', 'cancel', CANCEL_ICON), 'Cancel', '');
    const action = this.actions.add(
      cancel.root,
      `Cancel the ${name}: all of the cost back before work starts, half after.`,
      () => '',
      () => this.deps.issue({ kind: 'cancelSite', player: this.deps.humanPlayer, building: b.id }),
    );
    this.cancel = { action, name };
    this.lateKey(action);
    row.append(cancel.root);
    box.append(row);
    this.body.append(box);
  }

  /**
   * The train and research area (play-test round 8): one grid of square tiles. The queue strips go to the queue host.
   * Made on first use, so a building that only researches gets the same grid, and the line upgrades
   * and research of a training building join its units' grid.
   */
  private prodArea(title = 'Research'): ProdArea {
    if (this.prod) return this.prod;
    const box = el('div', 'rw-bsection bp-prod');
    const row = el('div', 'bp-prod-row');
    const grid = el('div', 'bp-grid');
    const queues = el('div', 'bp-queues');
    row.append(grid);
    box.append(sectionHead(title), row);
    this.queueHost.append(queues);
    this.body.append(box);
    this.prod = { box, grid, queues };
    return this.prod;
  }

  /** Train tiles for each line, the extra units and civil roles. */
  private buildTraining(b: Building, def: BuildingDef, ps: PlayerState, nation: NationId): void {
    const entries = trainList(ps, nation, def);
    if (entries.length === 0) return;
    const area = this.prodArea(def.research ? 'Train & research' : 'Train');
    const color = playerColor(this.deps.world.players, this.deps.humanPlayer);
    for (const entry of entries) {
      const type = entry.type;
      if (nation === 'persians' && type.role === 'caravan') continue;
      const code = entry.unlock === 0 ? this.nextKey() : '';
      const spec = unitTileSpec(entry, code);
      const tile = ptile(`${entry.extra ? 'rw-tbtn rw-tbtn-extra' : 'rw-tbtn'} ${tileClass(spec)}`, unitImg(color, type), type.name, code);
      if (type.special === 'general') tile.root.classList.add('bp-general');
      if (type.role === 'merchant') {
        const mark = el('span', 'rw-merchant-corner');
        mark.innerHTML = functionMark('merchant');
        tile.root.append(mark);
      }
      const btn = tile.root;
      tile.name.className = 'rw-tbtn-name rw-sr';
      const { count } = dressTile(btn, spec);
      // The loop mark stays a direct child (patch lights its parent).
      const loop = svgSpan('rw-loop', iconOr('commands', 'repeat', LOOP_ICON));
      loop.hidden = true;
      btn.append(loop);
      area.grid.append(btn);
      const typeId = type.id;
      const unlock = entry.unlock;
      const seconds = queueTime(this.deps.world,b,type);
      const title = trainTip(type, ps, spec.age, SHIFT_COUNT, seconds, unitCost(this.deps.world, b.owner, type, b));
      const action = this.actions.add(
        btn,
        title,
        () => trainBlockReason(this.deps.world, b, type, unlock, QUEUE_MAX, this.queues),
        (shift) => this.train(b, typeId, shift ? SHIFT_COUNT : 1),
        () => popWarning(this.deps.world.player(this.deps.humanPlayer), type.pop),
      );
      if (code) this.hotkeys.set(code, (shift) => this.actions.press(action, shift));
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (unlock > 0) return;
        const cur = this.queues.getBuilding(b.id);
        if (!cur) return;
        this.deps.issue({
          kind: 'setRepeat',
          player: this.deps.humanPlayer,
          building: b.id,
          typeId: cur.repeat === typeId ? null : typeId,
        });
      });
      this.trainButtons.push({ typeId, loop, repeat: null, count, shownCount: -1 });
    }
    this.trainNote = el('div', 'rw-binfo-hint bp-note');
    this.trainNote.hidden = true;
    this.info.append(this.trainNote);
    // Click a queue icon to cancel. The first card displays live progress.
    this.queueList = el('div', 'bp-queue bp-tqueue');
    area.queues.append(this.queueList);
  }

  /**
   * Library: one tile per track (its next level not queued here yet) and the one-off upgrades (the age-up
   * moved to the Town Hall in play-test round 10); Temple: its priest techs; Stable and Forge (play-test round 10b):
   * theirs, and the Forge a second row of the nation's own techs under its crest. Researched and queued techs leave the
   * grid; locked ones stay greyed with the reason. The research queue is a strip beside the grid.
   */
  private buildResearch(b: Building, ps: PlayerState): void {
    const nation = this.nation();
    const queued = (id: string): boolean => queuedAt(b, id);
    const grid = this.prodArea().grid;
    if (b.type === 'library') {
      const limit = libraryLimit(nation);
      for (const track of TRACKS) {
        const tech = nextTech(ps, track, nation, queued);
        const tile = tech
          ? this.researchButton(b, tech, techIcon(tech.id, TRACK_ICONS[track]), `${TRACK_NAMES[track]} ${tech.level}: ${tech.name}`)
          : doneTile(TRACK_ICONS[track], `${TRACK_NAMES[track]} ${limit} · ${ps.techs.includes(`${track}_${limit}`) ? 'Complete' : 'Queued'}`);
        tile.dataset.branch = track;
        grid.append(tile);
      }
    }
    const line = isGatherSite(b.type) ? b.type : null;
    if (line !== null) {
      this.buildGatherLine(b, ps, line, queued);
      this.buildNationRow(b, ps, this.nation(), queued);
      this.buildResearchQueue(b, ps);
      return;
    }
    const extra = siteTechs(b.type, nation, false).filter((t) => !ps.techs.includes(t.id) && !queued(t.id));
    const fallback = b.type === 'forge' ? BUILDING_ICONS.forge : AGE_UP;
    for (const t of extra) grid.append(this.researchButton(b, t, techIcon(t.id, TECH_ICONS[t.id] ?? fallback), t.name));
    this.buildNationRow(b, ps, nation, queued);
    this.buildResearchQueue(b, ps);
  }

  /**
   * The nation's own row (play-test round 10b): the nation's own techs of this building (TechDef.nation) under
   * its crest, or a done tile once they are all researched or queued. No row while the nation has none here.
   * The Forge had it first; the Barracks, Stable, Farm and Temple have Japan's and Egypt's (builder japan-egypt).
   */
  private buildNationRow(b: Building, ps: PlayerState, nation: NationId, queued: (id: string) => boolean): void {
    const own = siteTechs(b.type, nation, true);
    if (own.length === 0) return;
    const grid = this.prodArea().grid;
    const icon = BUILDING_ICONS[b.type];
    const site = serviceName(nation, b.type) ?? districtName(nation, b.type) ?? (b.type === 'forge' ? FORGE_NAMES[nation] : BUILDINGS[b.type].name);
    const head = el('div', 'bp-crest-row');
    const crest = el('span', 'bp-crest');
    crest.innerHTML = iconOr('nations', nation, icon);
    head.append(crest, el('span', 'bp-crest-name', `${NATIONS[nation].name}: ${site} techs`));
    head.title = head.textContent ?? '';
    grid.append(head);
    const open = own.filter((t) => !ps.techs.includes(t.id) && !queued(t.id));
    if (open.length === 0) {
      grid.append(doneTile(icon, `${NATIONS[nation].name}: ${own.every((t) => ps.techs.includes(t.id)) ? 'all researched' : 'all queued'}`));
    }
    for (const t of open) grid.append(this.researchButton(b, t, techIcon(t.id, TECH_ICONS[t.id] ?? icon), t.name));
  }

  /**
   * Woodcutter Camp, Mine or Farm: the steps of its gather upgrade line not researched or queued here
   * (locked ones greyed with the reason), or one tile saying the line is done. Researched once, a step
   * counts at every such building the player owns.
   */
  private buildGatherLine(b: Building, ps: PlayerState, site: GatherSite, queued: (id: string) => boolean): void {
    const steps = GATHER_UPGRADES[site];
    const name = GATHER_LINE_NAMES[site];
    const open = steps.filter((t) => !ps.techs.includes(t.id) && !queued(t.id));
    const grid = this.prodArea().grid;
    if (open.length === 0) {
      const text = `${name}: ${steps.every((t) => ps.techs.includes(t.id)) ? 'all researched' : 'all queued'}`;
      grid.append(doneTile(BUILDING_ICONS[site], text));
    }
    const note = `Each counts at every ${BUILDINGS[site].name}.`;
    for (const t of open) grid.append(this.researchButton(b, t, TECH_ICONS[t.id] ?? BUILDING_ICONS[site], `${name} ${t.level}: ${t.name}`, note));
  }

  /**
   * The research queue: a strip of small icons beside the grid, the item in progress first with its bar.
   * Click an icon to cancel it (full refund); its tooltip names it (and the first says the time left).
   * The strip is there while empty too, but hidden (queueCard.css).
   */
  private buildResearchQueue(b: Building, ps: PlayerState): void {
    const items = researchItems(b);
    if (items.length === 0 && !this.prod) return;
    const strip = el('div', 'bp-queue bp-rqueue');
    if (items.length > 0) strip.title = `Researching ${items.length}/${RESEARCH_QUEUE_MAX}. ${RESEARCH_HINT} Cancel gives the full price back.`;
    items.forEach((item, i) => {
      // Play-test round 12: a line upgrade ('line:<line>') shows the unit it makes.
      const up = lineOfResearch(item.id) !== null ? unitTypeOrNull(item.typeId ?? null) : null;
      const label = item.id === 'age' ? ageName(ps.age + 1) : up ? `Upgrade to ${up.name}` : (getTech(item.id)?.name ?? item.id);
      // Play-test round 15: the item in progress is a large card with its name, time left and bar.
      const row = el('div', i === 0 ? 'rw-research-now bp-qitem bp-qnow' : 'rw-research-now bp-qitem');
      const name = el('span', i === 0 ? 'rw-rnow-name bp-qname' : 'rw-rnow-name rw-sr', i === 0 ? label : `${i + 1}. ${label}`);
      // Real seconds: the owner's research speed is not in item.time.
      const secs = formatDuration(researchSecondsLeft(this.deps.world, b.owner, item));
      const text = el('span', i === 0 ? 'rw-binfo-val bp-qtime' : 'rw-binfo-val rw-sr', i === 0 ? '' : secs);
      const cancel = panelButton('rw-icon-btn bp-qbtn');
      cancel.title = `${i === 0 ? label : `${i + 1}. ${label}`}: ${secs}. Click to cancel (refund).`;
      if (up) cancel.append(unitImg(playerColor(this.deps.world.players, this.deps.humanPlayer), up));
      else cancel.innerHTML = researchIcon(item.id, ps.age + 1);
      cancel.addEventListener('click', () =>
        this.deps.issue({ kind: 'cancelResearch', player: this.deps.humanPlayer, building: b.id, index: i }),
      );
      row.append(cancel, name, text);
      if (i === 0) {
        const p = bar('rw-pbar-research bp-qbar');
        row.append(p.root);
        this.researchRow = { fill: p.fill, text, item: cancel, label };
      }
      strip.append(row);
    });
    this.prodArea().queues.append(strip);
  }

  private researchButton(b: Building, tech: TechDef, icon: string, label: string, note = ''): HTMLButtonElement {
    const code = this.nextKey();
    const spec: TileSpec = techTileSpec(tech, this.ps(), code);
    const tile = ptile(`rw-rbtn ${tileClass(spec)}`, icon, label, code);
    const { count: level } = dressTile(tile.root, spec);
    if (tech.level > 0) {
      // The tech's level sits where a unit tile shows its queue count.
      level.textContent = String(tech.level);
      level.hidden = false;
    }
    const time = researchOffer(this.deps.world, this.deps.humanPlayer, tech.id)?.time ?? tech.time;
    const where =
      tech.track !== null
        ? `${TRACK_NAMES[tech.track]} ${tech.level}/${libraryLimit(this.nation())}`
        : tech.nation !== undefined && tech.at !== 'forge'
          ? `${BUILDINGS[tech.at].name}, ${NATIONS[tech.nation].name} only`
          : isGatherSite(tech.at)
          ? `${GATHER_LINE_NAMES[tech.at]} ${tech.level}`
          : tech.at === 'temple'
            ? 'Temple'
            : tech.at === 'forge'
              ? tech.nation !== undefined
                ? `${FORGE_NAMES[tech.nation]}, ${NATIONS[tech.nation].name} only`
                : FORGE_NAMES[this.nation()]
              : tech.at === 'stable'
                ? 'Stable'
                : 'Upgrade';
    const needs = tech.requires !== null ? ` Needs ${getTech(tech.requires)?.name ?? tech.requires}.` : '';
    const action = this.actions.add(
      tile.root,
      `${tech.name} (${where}): ${tech.effect}${needs}
${costText(tech.cost)}, ${formatDuration(time)}. ${ageName(spec.age)}.${note ? ` ${note}` : ''}`,
      () => this.researchReason(b, tech.id, tech.cost),
      () => this.deps.issue({ kind: 'research', player: this.deps.humanPlayer, building: b.id, tech: tech.id }),
    );
    if (code) this.hotkeys.set(code, (shift) => this.actions.press(action, shift));
    return tile.root;
  }

  /**
   * Town Hall (play-test round 10): the age-up tile while there is a next age and none is queued here,
   * then the research strip with the age in progress (click to cancel). Returns the tile's action, for a
   * late key, or null.
   */
  private buildAgeUp(b: Building, ps: PlayerState): Action | null {
    let action: Action | null = null;
    if (ps.age < Math.min(MAX_AGE, this.deps.world.rules.lastAge) && !queuedAt(b, 'age')) {
      action = this.ageButton(b, ps);
    }
    this.buildResearchQueue(b, ps);
    return action;
  }

  /** The age-up tile (built without a key: the caller gives it a late one). */
  private ageButton(b: Building, ps: PlayerState): Action {
    const next = ps.age + 1;
    const def = ageDef(next);
    const code = '';
    const tile = ptile(`rw-rbtn rw-agebtn ${tileClass(ageTileSpec(next, code))}`, ageUpIcon(next), `Advance to the ${def.name}`, code);
    dressTile(tile.root, ageTileSpec(next, code));
    const bonus = bonusText(def.bonus);
    const offer = researchOffer(this.deps.world, this.deps.humanPlayer, 'age');
    const cost = offer?.cost ?? ageUpCost(ps);
    const time = offer?.time ?? def.time;
    const action = this.actions.add(
      tile.root,
      `Advance to the ${def.name}: ${bonus ? `Bonus ${bonus}. ` : ''}New units and building styles.
${costText(cost)}, ${formatDuration(time)}.`,
      () => this.researchReason(b, 'age', cost),
      () => this.deps.issue({ kind: 'research', player: this.deps.humanPlayer, building: b.id, tech: 'age' }),
    );
    return action;
  }

  /**
   * Line upgrade tiles (green, after the units in the grid) for the lines this building trains, when the age allows a
   * newer unit. Play-test round 12: an upgrade is researched here like a tech (greyed while it runs here or at
   * another such building); a building without techs of its own shows its research strip here.
   */
  private buildUpgrades(b: Building, def: BuildingDef, ps: PlayerState, nation: NationId): void {
    const color = playerColor(this.deps.world.players, this.deps.humanPlayer);
    for (const line of def.trainsLines) {
      const next = lineUpgradeOf(ps, nation, line);
      if (next === null) continue;
      const curName = unitNameOf(ps.lineUnit[line]!);
      const type = unitTypeOrNull(next);
      if (!type) continue;
      const offer = lineUpgradeFor(this.deps.world, this.deps.humanPlayer, line);
      const cost = offer?.cost ?? upgradeCost(type.cost);
      const time = offer !== null ? `, ${formatDuration(offer.time)}` : '';
      const spec = lineUpgradeSpec(type, '');
      const tile = ptile(`rw-rbtn rw-upbtn ${tileClass(spec)}`, unitImg(color, type), `Upgrade to ${type.name}`, '');
      dressTile(tile.root, spec);
      tile.root.append(svgSpan('rw-ptile-up', iconOr('commands', 'lineUpgrade', chevronsIcon(1))));
      const upAction = this.actions.add(
        tile.root,
        `Upgrade to ${type.name}: ${unitRoleText(type)}\nOnce researched here, every ${curName} squad upgrades.\n${costText(cost)}${time}. ${ageName(spec.age)}.`,
        () => this.researchReason(b, lineResearchId(line), cost),
        () => this.deps.issue({ kind: 'upgradeLine', player: this.deps.humanPlayer, line, building: b.id }),
      );
      this.lateKey(upAction);
      this.prodArea().grid.append(tile.root);
    }
    if (!def.research) this.buildResearchQueue(b, ps);
  }

  private buildSich(b: Building): void {
    const { world, humanPlayer, issue } = this.deps;
    const box = el('div', 'rw-bsection rw-district');
    const tile = districtTile('sich', 'Cossack Sich', SICH_COST);
    tile.details.append(el('span', 'rw-binfo-hint', 'Age IV · Trains Cossacks'));
    this.actions.add(tile.button, 'Cossack Sich\nFortify the stable for +350 integrity and unlock Cossack cavalry.\n' + tile.quote,
      () => sichProblem(world, humanPlayer, b),
      () => issue({ kind: 'improveDistrict', player: humanPlayer, building: b.id, sich: true }));
    box.append(sectionHead('Frontier upgrade'), tile.root);
    this.body.append(box);
  }

  /** Imperial districts keep ordinary building roles and develop in place. */
  private buildImperial(b: Building): void {
    const { world, humanPlayer, issue } = this.deps;
    const city = world.getCity(b.city);
    if (!city || city.ruined) return;
    const box = el('div', 'rw-bsection rw-district');
    if (b.type === 'town_hall') {
      box.append(sectionHead('District charter'));
      if (city.charter) {
        const [name, effect] = CHARTERS[city.charter];
        box.append(el('strong', '', name), el('span', 'rw-binfo-hint', effect));
      } else {
        const art: Record<keyof typeof CHARTERS, [string, string]> = {
          commercial: ['resources', 'wealth'], academic: ['units', 'by_scholar'],
          housing: ['buildings', 'house'], military: ['units', 'by_knight'],
          production: ['commands', 'build'], religious: ['buildings', 'temple'],
          administration: ['districts', 'charter'], entertainment: ['districts', 'festival'],
        };
        const row = el('div', 'rw-prow rw-charters');
        for (const charter of Object.keys(CHARTERS) as (keyof typeof CHARTERS)[]) {
          const [name, effect] = CHARTERS[charter];
          const tile = ptile('rw-rbtn', iconOr(...art[charter], BUILD_ICON), name, '');
          tile.root.setAttribute('aria-label', 'Adopt ' + name + ' charter');
          this.actions.add(tile.root, `${name} charter\n${effect}. Permanent choice.\n${costText(CHARTER_COST)}`,
            () => improveProblem(world, humanPlayer, b, charter) || shortfallText(CHARTER_COST, this.ps().resources),
            () => issue({ kind: 'improveDistrict', player: humanPlayer, building: b.id, charter }));
          row.append(tile.root);
        }
        box.append(row);
      }
    } else {
      const tiers = CITY_TIERS[b.type];
      if (!tiers) return;
      if (b.floor === 2) {
        box.append(sectionHead('Level 3 · Fully upgraded'), el('span', 'rw-binfo-hint', tierEffect(b.type) + ' per upgrade'));
      } else {
        const floor = b.floor ?? 0;
        const name = tiers[floor];
        const running = b.floorProgress !== undefined;
        const seconds = tierDuration(b);
        const tile = districtTile(`${b.type}_${floor + 1}`, name, running ? {} : tierCost(b));
        const label = 'Upgrade to ' + name;
        const effect = tierEffect(b.type);
        box.append(sectionHead(`${running ? 'Upgrading' : 'Upgrade'} to level ${floor + 2} · ${formatDuration(seconds)}`));
        tile.button.setAttribute('aria-label', label);
        if (running) {
          const progress = bar('rw-pbar-build');
          const text = el('span', 'rw-district-remaining');
          tile.button.classList.add('active');
          tile.details.append(text, progress.root);
          this.tier = { fill: progress.fill, text };
        } else {
          tile.details.append(el('span', 'rw-binfo-hint', effect));
        }
        this.actions.add(tile.button, [label, effect + ' and +20% integrity.', tile.quote].filter(Boolean).join('\n'),
          () => improveProblem(world, humanPlayer, b) || shortfallText(tierCost(b), this.ps().resources),
          () => issue({ kind: 'improveDistrict', player: humanPlayer, building: b.id }));
        box.append(tile.root);
      }
    }
    this.body.append(box);
  }

  /** Town Hall: Auto Farms, one farm per click on the city's next best free slot, and the bell. */
  private buildAutoFarms(b: Building, age: Action | null): void {
    const box = el('div', 'rw-bsection rw-city-actions');
    box.append(sectionHead('City'));
    const row = el('div', 'rw-prow');
    if (age) row.append(age.root);
    const city = this.deps.world.getCity(b.city);
    if (city && cityBuildMenu(this.deps.world, city) && !city.ruined) {
      const ui = this.deps.selection.ui;
      const build = ptile('rw-rbtn rw-city-build', BUILD_ICON, 'Build', 'KeyB');
      build.root.ariaLabel = 'Build';
      this.actions.add(build.root, isRus(this.deps.world, b.owner)
        ? 'Choose a building. City crews place it and expand the Cityfort walls. Rural buildings need citizens.'
        : 'Build in this city. Citizens place civic buildings inside the fort and homes, farms and military buildings beyond the moat.',
        () => '', () => ui.setBuildMenu(!ui.buildMenu, b.city));
      row.append(build.root);
    }
    const tile = ptile('rw-rbtn rw-farmbtn', iconOr('commands', 'autoFarms', BUILDING_ICONS.farm), 'Auto Farms', '');
    const badge = countBadge();
    tile.root.append(badge);
    const action = this.actions.add(
      tile.root,
      AUTO_FARMS_TITLE,
      () => {
        const city = this.deps.world.getCity(b.city);
        if (!city) return 'No city';
        if (this.freeFields(city) === 0) return 'Every farm slot is used';
        return shortfallText(BUILDINGS.farm.cost, this.ps().resources);
      },
      () => this.deps.issue({ kind: 'autoFarms', player: this.deps.humanPlayer, city: b.city }),
    );
    this.farm = { action, badge };
    row.append(tile.root);
    if (city && !city.ruined) row.append(this.buildBell(b, city));
    const flag = ptile('rw-rbtn rw-rally-btn', iconOr('markers', 'rally', BUILD_ICON), 'Rally point', '');
    const ui = this.deps.selection.ui;
    this.actions.add(flag.root, 'Set the rally point for new units. Click the map or minimap to place the flag.', () => '', () => {
      ui.setTool(ui.tool?.kind === 'rallyPoint' ? null : { kind: 'rallyPoint', building: b.id });
    });
    this.rally = flag.root;
    row.append(flag.root);
    if (city?.noCurtain || city?.curtain) {
      box.append(el('span', 'rw-binfo-hint', city.curtain ? 'Expanding walls' : 'Walls need clear ground'));
    }
    box.append(row);
    this.body.append(box);
  }

  /** Town Hall: Ring Bell (citizens shelter inside) or Release, with the count sheltered (GDD 7.5). */
  private buildBell(b: Building, city: City): HTMLButtonElement {
    const code = this.nextKey();
    const tile = ptile('rw-rbtn rw-farmbtn rw-bellbtn', iconOr('commands', 'ringBell', BELL_ICON), 'Ring Bell', code);
    const badge = countBadge();
    tile.root.append(badge);
    const cityId = city.id;
    const action = this.actions.add(
      tile.root,
      'Ring Bell: citizens of this city run into the Town Hall and are safe; ring again to release them. Each citizen inside adds Town Hall arrows.',
      () => (this.deps.world.getCity(cityId) ? '' : 'No city'),
      () => {
        const c = this.deps.world.getCity(cityId);
        if (c) this.deps.issue({ kind: 'ringBell', player: this.deps.humanPlayer, city: cityId, on: !c.bell });
      },
    );
    if (code) this.hotkeys.set(code, (shift) => this.actions.press(action, shift));
    this.bell = { city: cityId, hall: b.id, action, label: tile.name, badge };
    return tile.root;
  }

  /**
   * Own Town Hall: Fortify and Traps open their menus above the panel (GDD 8.2: select a city and open
   * Fortify); Rebuild turns every razed foundation of the city into a site at half price. A razed Town
   * Hall shows only Rebuild (`rebuildOnly`).
   */
  private buildDefense(city: City, rebuildOnly = false): void {
    const box = el('div', 'rw-bsection rw-defense-actions');
    box.append(sectionHead('Defense'));
    const row = el('div', 'rw-prow');
    const menuButton = (menu: DefenseMenu, icon: string, label: string, title: string): { action: Action; badge: HTMLSpanElement } => {
      const code = this.nextKey();
      const tile = ptile('rw-rbtn rw-defbtn', icon, label, code);
      const badge = countBadge();
      tile.root.append(badge);
      const action = this.actions.add(
        tile.root,
        title,
        () => '',
        () => this.toggleMenu(menu, city.id),
      );
      if (code) this.toggleKeys.set(code, (shift) => this.actions.press(action, shift));
      return { action, badge };
    };
    const fortify = rebuildOnly ? null : menuButton('fortify', iconOr('commands', 'fortify', BUILDING_ICONS.wall), 'Fortify', FORTIFY_TITLE);
    const traps = rebuildOnly ? null : menuButton('traps', iconOr('commands', 'traps', TRAP_ICON), 'Traps', TRAPS_TITLE);

    const code = this.nextKey();
    const rebuild = ptile('rw-rbtn rw-defbtn', iconOr('commands', 'rebuild', REBUILD_ICON), 'Rebuild', code);
    const rebuildBadge = countBadge();
    rebuild.root.append(rebuildBadge);
    rebuild.root.hidden = true;
    const rebuildAction = this.actions.add(
      rebuild.root,
      REBUILD_TITLE,
      () => this.rebuildReason(city.id),
      () => this.deps.issue({ kind: 'rebuild', player: this.deps.humanPlayer, city: city.id }),
    );
    if (code) this.hotkeys.set(code, (shift) => this.actions.press(rebuildAction, shift));
    // Dig ditch and Flood moat (play-test round 3) sit beside Fortify; their keys come after Rebuild's.
    const earthwork = (icon: string, label: string, title: string, why: () => string, kind: 'digDitch' | 'floodMoat'): Action => {
      const key = this.nextKey();
      const tile = ptile('rw-rbtn rw-defbtn', icon, label, key);
      tile.root.hidden = true;
      const action = this.actions.add(tile.root, title, why, () => this.deps.issue({ kind, player: this.deps.humanPlayer, city: city.id }));
      if (key) this.hotkeys.set(key, (shift) => this.actions.press(action, shift));
      return action;
    };
    const ditch = rebuildOnly ? null : earthwork(iconOr('commands', 'digDitch', BUILDING_ICONS.ditch), 'Dig ditch', DITCH_TITLE, () => this.ditchReason(city.id), 'digDitch');
    const moat = rebuildOnly ? null : earthwork(iconOr('commands', 'floodMoat', BUILDING_ICONS.dam), 'Flood moat', MOAT_TITLE, () => this.moatReason(city.id), 'floodMoat');
    const guards = rebuildOnly ? null : this.buildGuards(city.id);
    for (const [label, entry] of [['Fortify', fortify], ['Traps', traps]] as const) {
      if (!entry) continue;
      const section = el('div', 'rw-bsection rw-defense-opener');
      entry.action.root.setAttribute('aria-label', label);
      entry.action.root.setAttribute('aria-controls', 'rw-defense-options');
      section.append(sectionHead(label), entry.action.root);
      this.side.append(section);
    }
    if (ditch) row.append(ditch.root);
    if (moat) row.append(moat.root);
    if (guards) row.append(guards.action.root);
    row.append(rebuild.root);
    box.append(row);
    this.body.append(box);
    this.defense = {
      city: city.id,
      fortify: fortify ? fortify.action : null,
      traps: traps ? traps.action : null,
      trapsBadge: traps ? traps.badge : null,
      rebuild: rebuildAction,
      rebuildBadge,
      ditch,
      moat,
      guards,
    };
  }

  /** The guard animal button (play-test round 5, sim/guards): buy the city's kennel once. */
  private buildGuards(cityId: number): { action: Action; badge: HTMLSpanElement } {
    const nation = this.nation();
    const key = this.nextKey();
    const tile = ptile('rw-rbtn rw-defbtn', iconOr('units', KENNELS[nation].unit, PAW_ICON), guardLabel(nation), key);
    const badge = countBadge();
    tile.root.append(badge);
    tile.root.hidden = true;
    const why = (): string => {
      const o = guardOffer(this.deps.world, cityId);
      if (o === null) return 'Needs walls';
      return o.problem ?? '';
    };
    const title = `${guardTitle(nation)}\n${costText(KENNELS[nation].cost)}.`;
    const action = this.actions.add(tile.root, title, why, () =>
      this.deps.issue({ kind: 'buyGuards', player: this.deps.humanPlayer, city: cityId }),
    );
    if (key) this.hotkeys.set(key, (shift) => this.actions.press(action, shift));
    return { action, badge };
  }

  /** Why Dig ditch is greyed (the sim's reason, then the price), or ''. */
  private ditchReason(city: number): string {
    const o = ditchOffer(this.deps.world, city);
    if (o === null) return 'No walls to dig round';
    return o.problem ?? '';
  }

  /** Why Flood moat is greyed (the sim's reason, then the price), or ''. */
  private moatReason(city: number): string {
    const o = moatOffer(this.deps.world, city);
    if (o === null) return 'No water near the ditch';
    return o.problem ?? '';
  }

  /**
   * Standalone fort: a border wall (a wall line with a gate in the middle, GDD 8.7) to each of the nearest
   * own forts in reach, with the sim's price and the reason when it cannot be built.
   */
  private buildBorderWalls(b: Building): void {
    const { world, humanPlayer } = this.deps;
    const targets = borderWallTargets(world, b);
    if (targets.length === 0) return;
    const nation = this.nation();
    const box = el('div', 'rw-bsection');
    box.append(sectionHead('Border wall'));
    const tiles = el('div', 'rw-prow');
    for (const to of targets) {
      const name = structureName(to, nation);
      const code = this.nextKey();
      const tile = ptile('rw-rbtn rw-defbtn', iconOr('commands', 'wallTo', BUILDING_ICONS.wall), `Wall to the ${name}`, code);
      const dist = Math.round(Math.hypot(to.x - b.x, to.z - b.z));
      const badge = countBadge();
      badge.textContent = `${dist}m`;
      badge.hidden = false;
      tile.root.append(badge);
      const title = `Border wall to the ${name}: ${dist} m, a wall line with a gate in the middle, in your current style. Citizens build it.`;
      const offer = borderWallOffer(world, humanPlayer, b.id, to.id);
      const toId = to.id;
      const check = (): string => {
        const r = this.border.find((x) => x.to === toId);
        const o = r ? r.offer : offer;
        return o.problem ?? shortfallText(o.cost, this.ps().resources);
      };
      const action = this.actions.add(tile.root, `${title}\n${costText(offer.cost)}.`, check, () =>
        this.deps.issue({ kind: 'borderWall', player: this.deps.humanPlayer, from: b.id, to: toId }),
      );
      if (code) this.hotkeys.set(code, (shift) => this.actions.press(action, shift));
      tiles.append(tile.root);
      this.border.push({ to: toId, offer, action, title });
    }
    box.append(tiles);
    this.borderAt = world.time;
    this.body.append(box);
  }

  /**
   * Market: buy or sell each good for wealth, one lot of 100 per click (shift: 5). A small grid: a column
   * per good (its icon, Buy with its price, Sell with its price), the row names on the left.
   */
  private buildMarket(b: Building): void {
    const { world, humanPlayer } = this.deps;
    const ps = world.player(humanPlayer);
    const box = el('div', 'rw-bsection rw-market');
    box.append(sectionHead('Market', `Prices in Wealth per lot. Shift trades ${MARKET_SHIFT_LOTS} lots.`));
    const grid = el('div', 'rw-mgrid');
    grid.append(el('span', 'rw-mlabel'), marketLabel('Buy', 'buy'), marketLabel('Sell', 'sell'));
    const price = (n: number): HTMLSpanElement => el('span', 'rw-mbtn-price', String(n));
    for (const good of TRADE_GOODS) {
      const name = svgSpan('rw-mgood', resourceIcon(good));
      name.title = RESOURCE_NAMES[good];
      const buyPrice = marketPrice(ps, good, false);
      const sellPrice = marketPrice(ps, good, true);
      const buyBtn = panelButton('rw-ibtn rw-mbtn rw-mbuy');
      const buyCost = price(buyPrice);
      buyBtn.append(el('span', 'rw-mbtn-label rw-sr', `Buy ${RESOURCE_NAMES[good]}`), buyCost);
      const sellBtn = panelButton('rw-ibtn rw-mbtn rw-msell');
      const sellCost = price(sellPrice);
      sellBtn.append(el('span', 'rw-mbtn-label rw-sr', `Sell ${RESOURCE_NAMES[good]}`), sellCost);
      const trade = (sell: boolean, shift: boolean): void =>
        this.deps.issue({ kind: 'marketTrade', player: humanPlayer, building: b.id, resource: good, sell, lots: shift ? MARKET_SHIFT_LOTS : 1 });
      const row: MarketRow = {
        good,
        buy: this.actions.add(buyBtn, marketTitle(good, false, buyPrice), () => marketReason(this.ps(), good, false, row.buyPrice), (shift) => trade(false, shift)),
        sell: this.actions.add(sellBtn, marketTitle(good, true, sellPrice), () => marketReason(this.ps(), good, true, row.sellPrice), (shift) => trade(true, shift)),
        buyCost,
        sellCost,
        buyPrice,
        sellPrice,
      };
      grid.append(name, buyBtn, sellBtn);
      this.market.push(row);
    }
    box.append(grid);
    this.body.append(box);
  }

  /** Rewrite a Market price only when it changed (prices drift back over time). */
  private patchMarket(): void {
    const ps = this.ps();
    for (const row of this.market) {
      const buy = marketPrice(ps, row.good, false);
      if (buy !== row.buyPrice) {
        row.buyPrice = buy;
        setText(row.buyCost, String(buy));
        this.actions.retitle(row.buy, marketTitle(row.good, false, buy));
      }
      const sell = marketPrice(ps, row.good, true);
      if (sell !== row.sellPrice) {
        row.sellPrice = sell;
        setText(row.sellCost, String(sell));
        this.actions.retitle(row.sell, marketTitle(row.good, true, sell));
      }
    }
  }

  private ps(): PlayerState {
    return this.queues.player(this.deps.humanPlayer);
  }

  private freeFields(city: City): number {
    return this.deps.production?.freeFields(city) ?? freeSlotCount(this.deps.world, city);
  }

  /** Refetch the border wall offers now and then (the planner is costly) and put their prices in the tooltips. */
  private patchBorder(b: Building): void {
    const { world, humanPlayer } = this.deps;
    if (world.time - this.borderAt >= BORDER_REFRESH) {
      this.borderAt = world.time;
      for (const row of this.border) row.offer = borderWallOffer(world, humanPlayer, b.id, row.to);
    }
    for (const row of this.border) this.actions.retitle(row.action, `${row.title}\n${costText(row.offer.cost)}.`);
  }

  /**
   * Castle upgrades (play-test round 5) of an own finished wall piece or shooting fort: what it has, the
   * one being built with its bar, and a tile per upgrade (greyed with the sim's reason: the age, a fire,
   * enemies near, the price). Shown only for finished pieces; the panel rebuilds when one finishes.
   */
  private buildCastle(b: Building): void {
    const { world, humanPlayer } = this.deps;
    if (upgradesFor(b).length === 0) return;
    const box = el('div', 'rw-bsection');
    box.append(sectionHead('Castle', 'Upgrades for this piece. Each costs resources and is built in a short time.'));
    const has = castleHas(world, b);
    if (has !== '') box.append(el('div', 'rw-binfo-hint', `Has: ${has}`));
    const job = castleJob(world, b);
    if (job !== null) {
      const row = el('div', 'rw-binfo-row');
      const text = el('span', 'rw-binfo-val', job.text);
      row.append(el('span', 'rw-binfo-key', 'Building'), text);
      const p = bar('rw-pbar-build');
      box.append(row, p.root);
      this.castle = { fill: p.fill, text };
    }
    const tiles = el('div', 'rw-prow');
    const color = playerColor(world.players, b.owner);
    for (const o of upgradeOffers(world, humanPlayer, b)) {
      const code = this.nextKey();
      const tile = ptile('rw-rbtn rw-defbtn', castleIcon(o.id, color), o.name, code);
      const id = o.id;
      const action = this.actions.add(
        tile.root,
        castleTitle(o),
        () => {
          const cur = this.deps.world.getBuilding(b.id);
          return cur ? (upgradeProblem(this.deps.world, this.deps.humanPlayer, cur, id) ?? '') : 'Gone';
        },
        () => this.deps.issue({ kind: 'upgradePiece', player: this.deps.humanPlayer, building: b.id, upgrade: id }),
      );
      if (code) this.hotkeys.set(code, (shift) => this.actions.press(action, shift));
      tiles.append(tile.root);
    }
    box.append(tiles);
    this.body.append(box);
  }

  /** The running castle upgrade's seconds left and bar. */
  private patchCastle(b: Building): void {
    const rows = this.castle!;
    const job = castleJob(this.deps.world, b);
    if (job === null) return;
    setText(rows.text, job.text);
    rows.fill.style.width = `${Math.floor(job.share * 100)}%`;
  }

  /** Gate or tower: the traps it holds, each with its state, charges and a Re-arm button. */
  private buildHostTraps(b: Building): void {
    const box = el('div', 'rw-bsection rw-hosttraps');
    box.append(el('div', 'rw-bsection-head', 'Traps'));
    const list = trapsOn(this.deps.world, b.id, this.trapScratch);
    if (list.length === 0) {
      box.append(el('div', 'rw-binfo-hint', `None. Add ${b.type} traps from the Town Hall's Traps menu.`));
    }
    for (const t of list) {
      const def = getTrap(t.type);
      const row = el('div', 'rw-binfo-row rw-traprow');
      const state = el('span', 'rw-trap-state');
      const charges = el('span', 'rw-binfo-val');
      const rearm = smallButton('', '');
      rearm.innerHTML = iconOr('commands', 'rearm', LOOP_ICON);
      rearm.classList.add('rw-icon-btn');
      row.append(el('span', 'rw-trap-name', def ? def.name : t.type), state, charges, rearm);
      const trap = t;
      this.actions.add(
        rearm,
        `Re-arm: ${costText(def ? def.rearmCost : {})}`,
        () => rearmText(rearmOffer(this.deps.world, this.deps.humanPlayer, trap.id)),
        () => this.deps.issue({ kind: 'rearmTrap', player: this.deps.humanPlayer, trap: trap.id }),
      );
      box.append(row);
      this.hostTraps.push({ trap: t, state, charges });
    }
    this.body.append(box);
  }

  // ---- Patch ----

  private patch(b: Building): void {
    const { world } = this.deps;
    if (this.cancel) {
      const refund = b.progress > 0 ? 'half of the cost back' : 'all of the cost back';
      this.actions.retitle(this.cancel.action, `Cancel the ${this.cancel.name}: ${refund}.`);
    }
    if (this.progressFill && this.progressText) {
      const pct = Math.floor(Math.min(1, Math.max(0, b.progress / Math.max(1, buildTimeOf(b)))) * 100);
      if (pct !== this.shownProgress) {
        this.shownProgress = pct;
        this.progressFill.style.width = `${pct}%`;
        setText(this.progressText, `${pct}%`);
      }
    }
    if (this.integrity) {
      const max = Math.max(1, b.maxIntegrity);
      const v = Math.round(Math.min(max, Math.max(0, b.integrity)));
      if (v !== this.shownIntegrity) {
        this.shownIntegrity = v;
        this.integrity.fill.style.width = `${(v / max) * 100}%`;
        this.integrity.fill.classList.toggle('low', v < max * 0.35);
        setText(this.integrity.text, `${v} / ${Math.round(max)}`);
      }
    }
    if (this.workersText) {
      // Gatherers out of the slots (repairers do not take one); builders at a site.
      const slots = workerSlots(b);
      const n = countJobs(world, b, slots > 0 ? 'gather' : 'build');
      if (this.siteStatus) {
        const { row, label } = this.siteStatus;
        row.classList.toggle('rw-warnrow', n === 0 && b.fort?.greatWall === undefined);
        if (b.fort?.greatWall !== undefined) setText(label, 'Imperial crew');
        else if (n === 0) setText(label, 'Needs builders');
        else if (b.progress === 0) setText(label, n === 1 ? 'Builder on the way' : 'Builders on the way');
        else setText(label, 'Under construction');
      }
      let text = slots > 0 ? `${n} / ${slots}` : String(n);
      // Woodcutters with no standing tree in reach wait at the camp (play-test round 5).
      if (b.type === 'woodcutter' && campBare(world, b)) text += ' (no trees left)';
      // Scholars sheltering from enemies (play-test round 6).
      const inside = b.type === 'university' ? scholarsInside(world, b.id) : 0;
      if (inside > 0) text += ` (${inside} inside)`;
      if (text !== this.shownWorkers) {
        this.shownWorkers = text;
        setText(this.workersText, text);
      }
    }
    if (this.farm) {
      const city = world.getCity(b.city);
      const free = city ? this.freeFields(city) : 0;
      const open = city ? unlockedSlots(city) : 0;
      const more = city ? city.farmSlots.length - open : 0;
      const staffing = world.player(b.owner).governor === 'off'
        ? 'The Governor is off. Assign a citizen to build it.'
        : 'The Governor sends idle citizens to build it.';
      setText(this.farm.badge, `${open - free}/${open}`);
      this.farm.badge.hidden = open === 0;
      this.actions.retitle(
        this.farm.action,
        `${AUTO_FARMS_TITLE}\n${staffing}\nFarms on ${open - free} of ${open} slots.` +
          (more > 0 ? ` ${more} more open with city levels.` : '') +
          `\n${costText(BUILDINGS.farm.cost)} each.`,
      );
    }
    if (this.routeText) {
      let n = 0;
      let missing = 0;
      for (const r of world.routes) {
        if (r.owner !== b.owner || r.from !== b.city) continue;
        n++;
        if (r.caravan < 0 && !(world.getCity(r.to)?.freeCity && pendingCaravan(this.queues, b.owner, r.to))) missing++;
      }
      setText(this.routeText, missing > 0 ? `${n} (${missing} need a caravan)` : String(n));
    }
    if (this.researchRow && b.research) {
      const r = b.research;
      const row = this.researchRow;
      const pct = Math.floor(Math.min(1, r.progress / Math.max(0.01, r.time)) * 100);
      row.fill.style.width = `${pct}%`;
      const left = formatDuration(researchSecondsLeft(world, b.owner, r));
      if (row.text.textContent !== left) {
        setText(row.text, left);
        // The card shows the time left; its tooltip says it too.
        if (row.item) row.item.title = `${row.label}: ${left} left. Click to cancel (refund).`;
      }
    }
    for (const t of this.trainButtons) {
      const n = queuedCount(b, t.typeId);
      if (n !== t.shownCount) {
        t.shownCount = n;
        setText(t.count, String(n));
        t.count.hidden = n === 0;
      }
      const on = b.repeat === t.typeId;
      if (on === t.repeat) continue;
      t.repeat = on;
      t.loop.hidden = !on;
      t.loop.parentElement?.classList.toggle('repeat', on);
    }
    if (this.trainNote) {
      // The population cap holds new units back (play-test round 6: say so on the panel, not only in the tooltip).
      const ps = world.player(this.deps.humanPlayer);
      // Play-test round 14: not on a building whose units take no population (scholars never wait).
      const waits = this.trainButtons.some((t) => (unitById.get(t.typeId)?.pop ?? 0) > 0);
      let note = waits && ps.pop >= ps.popCap ? `Population full (${ps.pop}/${ps.popCap}): new units wait.` : '';
      if (!note && b.type === 'siege_camp') {
        const army = campArmy(world, b);
        note = army ? `Crews join ${army.name}. Right-click ground to rally elsewhere.`
          : b.rally ? 'Rally set. Right-click the tents to reset.' : 'Crews gather outside the camp.';
      }
      setText(this.trainNote, note);
      this.trainNote.hidden = note === '';
    }
    if (this.capture) this.patchCapture(b);
    if (this.defense) this.patchDefense();
    if (this.bell) this.patchBell();
    if (this.rally) {
      const placing = this.deps.selection.ui.tool?.kind === 'rallyPoint';
      this.rally.classList.toggle('on', placing);
      this.rally.setAttribute('aria-pressed', String(placing));
    }
    if (this.shelterText) setText(this.shelterText, `${shelteredCount(world, b.id)}/${shelterCapacity(world, b)}`);
    if (this.castle) this.patchCastle(b);
    if (this.tier && b.floorProgress !== undefined) {
      const duration = tierDuration(b);
      setText(this.tier.text, formatDuration(duration - b.floorProgress) + ' left');
      this.tier.fill.style.width = `${Math.min(100, Math.floor(100 * b.floorProgress / duration))}%`;
    }
    if (this.border.length > 0) this.patchBorder(b);
    if (this.market.length > 0) this.patchMarket();
    this.patchTradeDirectory?.();
    this.patchDistrict?.();
    this.patchLevy?.();
    this.patchCamp?.();
    for (const row of this.hostTraps) {
      setText(row.state, trapStateText(row.trap));
      setText(row.charges, chargesText(row.trap));
    }
    this.patchQueue(b);
    this.actions.patch();
    this.sigPower?.patch();
  }

  private patchCapture(b: Building): void {
    const rows = this.capture!;
    const { world } = this.deps;
    const city = world.getCity(b.city);
    if (!city) return;
    const v = captureView(world, city);
    const h = this.hall;
    const broken = hallInfo(world, city, h);
    // A broken Town Hall's countdown takes the bar's place while it runs (play-test round 2).
    const countdown = broken && h.by >= 0;
    const capBar = rows.bar;
    if (capBar) {
      capBar.root.hidden = !v.contested && !countdown;
      if (countdown) {
        capBar.fill.style.width = `${Math.floor(Math.min(1, h.left / CAPTURE.hallCountdown) * 100)}%`;
        setText(capBar.text, hallLine(h.left, h.contested, h.waiting, playerName(world, h.by)));
        const color = playerColor(world.players, h.by);
        if (color !== rows.color) {
          rows.color = color;
          capBar.fill.style.background = cssColor(color);
        }
      } else if (v.contested) {
        capBar.fill.style.width = `${Math.floor(v.capture * 100)}%`;
        setText(capBar.text, captureLine(v));
        const color = playerColor(world.players, v.capturer);
        if (color !== rows.color) {
          rows.color = color;
          capBar.fill.style.background = cssColor(color);
        }
      }
    }
    rows.unrest.hidden = v.unrest <= 0;
    if (v.unrest > 0) setText(rows.unrestText, countdownText(v.unrest));
    rows.shield.hidden = v.shield <= 0;
    if (v.shield > 0) setText(rows.shieldText, countdownText(v.shield));
    rows.water.hidden = !v.waterCut;
    rows.ruined.hidden = !v.ruined;
    if (rows.broken) {
      rows.broken.hidden = !broken || h.lock <= 0;
      if (broken && h.lock > 0) setText(rows.broken, `Broken: no repair for ${lockClock(h.lock)}`);
    }
    if (rows.upkeep) {
      const upkeep = world.player(this.deps.humanPlayer).upkeep;
      setText(rows.upkeep, upkeepText(upkeep));
      if (rows.upkeep.parentElement) rows.upkeep.parentElement.hidden = upkeep <= 0;
    }
    if (rows.hint) {
      const problem = v.ruined ? 'Ruined' : captureProblem(world, this.deps.humanPlayer, city.id);
      const hint = rows.hintProblemOnly ? (problem ?? '') : captureHint(problem, city.capital);
      setText(rows.hint, hint);
      // The shield countdown and ruin warning already have their own rows.
      rows.hint.hidden = hint === '' || (rows.hintProblemOnly &&
        (v.ruined || (v.shield > 0 && hint.startsWith('Capture shield:'))));
    }
  }

  private patchBell(): void {
    const row = this.bell!;
    const c = this.deps.world.getCity(row.city);
    if (!c) return;
    const world = this.deps.world;
    const hall = world.getBuilding(row.hall);
    const arrows = hall ? structureShots(world, hall) : 0;
    const cap = hall ? shelterCapacity(world, hall) : TOWN_BELL.capacity;
    const full = hall ? townHallArrows(world, hall, cap) : 0;
    const n = shelteredCount(world, row.hall);
    if (this.sheltered) setText(this.sheltered, `${n} / ${cap}`);
    const v = bellView(c.bell, n, arrows, full, STRUCTURE_FIRE.town_hall?.period ?? 3, cap);
    setText(row.label, v.label);
    setText(row.badge, `${n}/${cap}`);
    row.badge.hidden = !c.bell;
    this.actions.retitle(row.action, `${v.label}: ${v.text}`);
    row.action.root.classList.toggle('on', c.bell);
  }

  private patchDefense(): void {
    const d = this.defense!;
    const { world, humanPlayer, selection } = this.deps;
    const city = world.getCity(d.city);
    if (!city) return;
    const ui = selection.ui;
    if (d.fortify) {
      this.actions.retitle(d.fortify, `${FORTIFY_TITLE}\nNow: ${wallStateText(city, nationOf(world, humanPlayer))}.`);
      d.fortify.root.classList.toggle('on', ui.defenseMenu === 'fortify' && ui.defenseCity === city.id);
      d.fortify.root.setAttribute('aria-expanded', String(ui.defenseMenu === 'fortify' && ui.defenseCity === city.id));
    }
    if (d.traps && d.trapsBadge) {
      const traps = trapCount(world, humanPlayer);
      setText(d.trapsBadge, String(traps));
      d.trapsBadge.hidden = traps === 0;
      this.actions.retitle(d.traps, `${TRAPS_TITLE}\n${traps > 0 ? `${traps} placed.` : 'None placed yet.'}`);
      d.traps.root.classList.toggle('on', ui.defenseMenu === 'traps' && ui.defenseCity === city.id);
      d.traps.root.setAttribute('aria-expanded', String(ui.defenseMenu === 'traps' && ui.defenseCity === city.id));
    }
    if (d.ditch) {
      const o = ditchOffer(world, city.id);
      d.ditch.root.hidden = false;
      this.actions.retitle(d.ditch, o ? `${DITCH_TITLE}\n${Math.round(o.length)} m in ${o.pieces} pieces: ${costText(o.cost)}.` : DITCH_TITLE);
    }
    if (d.guards) {
      const o = guardOffer(world, city.id);
      d.guards.action.root.hidden = false;
      const k = o !== null && o.bought ? kennelOf(world, city.id) : undefined;
      const pack = k !== undefined ? world.getSquad(k.squad) : undefined;
      const alive = pack !== undefined && !pack.destroyed ? pack.soldiers.filter((so) => so.alive).length : 0;
      setText(d.guards.badge, String(alive));
      d.guards.badge.hidden = k === undefined;
      d.guards.action.root.classList.toggle('on', k !== undefined);
    }
    if (d.moat) {
      const o = moatOffer(world, city.id);
      d.moat.root.hidden = false;
      this.actions.retitle(d.moat, o ? `${MOAT_TITLE}\n${costText(o.cost)}, ${DITCH.floodTime} s.` : MOAT_TITLE);
    }
    const offer = rebuildOffer(world, city.id);
    const view = rebuildView(offer);
    d.rebuild.root.hidden = false;
    d.rebuildBadge.hidden = view === null;
    if (view === null || offer === null) {
      this.actions.retitle(d.rebuild, REBUILD_TITLE);
      return;
    }
    setText(d.rebuildBadge, String(offer.count));
    d.rebuildBadge.hidden = false;
    const staffing = this.nation() === 'kievan_rus' ? 'Cityfort buildings and walls rebuild automatically.' : 'Citizens build them again.';
    this.actions.retitle(d.rebuild, `${view.label}: every razed foundation of this city becomes a site at half its price. ${staffing}\n${costText(view.cost)}.`);
  }

  /** Rebuild the queue rows when the queue changed, else move the first bar. */
  private patchQueue(b: Building): void {
    const section = this.queueList;
    if (!section) return;
    const key = queueKeyOf(b);
    if (key !== this.queueKey) {
      this.queueKey = key;
      this.queueRows.length = 0;
      const nodes: HTMLElement[] = [];
      const color = playerColor(this.deps.world.players, this.deps.humanPlayer);
      b.queue.forEach((item, i) => {
        const type = unitTypeOrNull(item.typeId);
        // Play-test round 15: the unit in training is a large card with its name, time left and bar.
        const row = el('div', i === 0 ? 'bp-qitem bp-qnow' : 'bp-qitem');
        const name = type ? type.name : item.typeId;
        row.title = `${i + 1}. ${name}: ${type ? unitRoleText(type) + '\n' : ''}Click to cancel (refund).`;
        const img = el('img', 'bp-qicon');
        if (type) img.src = unitTypeIconUrl(color, type);
        img.alt = '';
        img.draggable = false;
        row.append(img);
        // Only the unit in training gets a bar (the rest wait).
        let fill: HTMLDivElement | null = null;
        let time: HTMLSpanElement | null = null;
        if (i === 0) {
          time = el('span', 'bp-qtime');
          row.append(el('span', 'bp-qname', name), time);
          const p = bar('rw-pbar-queue bp-qbar');
          row.append(p.root);
          fill = p.fill;
        }
        row.addEventListener('click', () =>
          this.deps.issue({ kind: 'cancelTrain', player: this.deps.humanPlayer, building: b.id, index: i }),
        );
        nodes.push(row);
        this.queueRows.push({ root: row, fill, time, shown: -1 });
      });
      section.replaceChildren(...nodes);
    }
    for (let i = 0; i < this.queueRows.length; i++) {
      const item = b.queue[i];
      const row = this.queueRows[i]!;
      if (!item || row.fill === null) continue;
      if (row.time) {
        const left = formatDuration(Math.max(0, item.time - item.progress));
        if (row.time.textContent !== left) setText(row.time, left);
      }
      const pct = Math.floor(Math.min(1, item.progress / Math.max(0.01, item.time)) * 100);
      if (pct === row.shown) continue;
      row.shown = pct;
      row.fill.style.width = `${pct}%`;
    }
  }

  // ---- Actions ----

  private nextKey(): string {
    return PANEL_KEYS[this.hotkeys.size + this.toggleKeys.size] ?? '';
  }

  /** Play-test round 8: give an action built without a key the next free panel key and show its cap. */
  private lateKey(action: Action): void {
    const code = this.nextKey();
    if (!code) return;
    const kbd = action.root.querySelector('kbd');
    if (kbd) {
      kbd.textContent = keyLabel(code);
      kbd.hidden = false;
    }
    this.hotkeys.set(code, (shift) => this.actions.press(action, shift));
  }

  private nation(): NationId {
    return nationOf(this.deps.world, this.deps.humanPlayer);
  }

  /** Open a city menu, or close it when it is already open for this city. */
  private toggleMenu(menu: DefenseMenu, city: number): void {
    const ui = this.deps.selection.ui;
    if (ui.defenseMenu === menu && ui.defenseCity === city) ui.setDefenseMenu(null);
    else ui.setDefenseMenu(menu, city);
  }

  private rebuildReason(city: number): string {
    const view = rebuildView(rebuildOffer(this.deps.world, city));
    if (view === null) return 'Nothing to rebuild';
    if (view.problem !== '') return view.problem;
    return shortfallText(view.cost, this.ps().resources);
  }

  private train(b: Building, typeId: string, count: number): void {
    const free = QUEUE_MAX - (this.queues.getBuilding(b.id) ?? b).queue.length;
    const n = Math.max(1, Math.min(count, free));
    this.deps.issue({ kind: 'train', player: this.deps.humanPlayer, building: b.id, typeId, count: n });
  }

  /** Why `b` cannot queue research `id` now ('' when it can): the sim's rules, then the price. */
  private researchReason(b: Building, id: string, cost: Cost): string {
    const { world } = this.deps;
    const cur = this.queues.getBuilding(b.id);
    if (!cur || cur.state !== 'done') return 'Not built yet';
    const why = researchProblem(world, cur, id, this.queues.buildings);
    if (why !== '') return why;
    return shortfallText(cost, this.ps().resources);
  }

  /** Why the plus button cannot send anyone ('' when it can). */
  private addWorkerReason(): string {
    const b = this.deps.world.getBuilding(this.builtId);
    if (!b) return 'Gone';
    const role = workerRole(b);
    if (role === null) return 'Nobody works here';
    const { world } = this.deps;
    const slots = workerSlots(b);
    if (slots > 0 && countJobs(world, b, 'gather') >= slots) return 'Every work place is taken';
    if (b.state === 'site' && countJobs(world, b, 'build') >= builderSlots(b)) return 'No room for more builders';
    if (!nearestIdle(world, this.deps.humanPlayer, role, b.x, b.z)) {
      return role === 'scholar' ? 'No idle scholars' : 'No idle citizens';
    }
    return '';
  }

  private addWorker(): void {
    const b = this.deps.world.getBuilding(this.builtId);
    if (!b) return;
    const role = workerRole(b);
    if (role === null) return;
    const sq = nearestIdle(this.deps.world, this.deps.humanPlayer, role, b.x, b.z);
    if (!sq) return;
    this.deps.issue({ kind: 'work', player: this.deps.humanPlayer, squadIds: [sq.id], building: b.id });
  }

  /**
   * Minus: the last worker still working here leaves and stands idle where it is (a direct order the
   * governor respects). Squads that already left for other work are skipped.
   */
  private removeWorker(): void {
    const { world } = this.deps;
    const b = world.getBuilding(this.builtId);
    if (!b) return;
    const sq = lastWorkerOf(world, b);
    if (!sq) return;
    this.deps.issue({
      kind: 'move',
      squadIds: [sq.id],
      target: { x: sq.anchor.x, z: sq.anchor.z },
      facing: null,
      frontage: null,
    });
  }
}

/** A wonder card's hint: what it gives. */
function wonderHint(variant: string | null): string | undefined {
  const w = variant !== null ? getWonder(variant) : undefined;
  return w ? w.help : undefined;
}
