// Build menu for selected citizens (docs/TECH.md sections 22.5, 23.4 and 26.6): one button per building type
// with its icon, cost and hotkey, greyed with the reason when it cannot be built (age, resources, city limit,
// one per city), then the standalone forts (GDD 8.7) under their nation's names, then the nation's wonders
// (GDD 5.9; greyed when built already, too early, or too dear). A click (or the hotkey) starts placement
// mode; the input controller runs the ghost and checkPlacement gives the reasons there. Every building and
// fort button has a key (TECH 30): the 12 panel letters, then the 4 keys beside them ([ ; ' \), then the
// key left of 1 for the House (play-test round 6). Play-test icons (2026-10-29): painted building and wonder
// icons, the nation's own where there is one (buildingIcons.ts).

import { ageDef } from '../data/ages';
import { BUILDINGS, HOUSE_POP, type BuildingTypeId } from '../data/buildings';
import { FORGE_NAMES } from '../data/forge';
import type { NationId } from '../data/nations';
import { SIGNATURES } from '../data/signatures';
import { WONDER_CREW, type WonderDef } from '../data/wonders';
import { buildCost, cityCount, everyCityHas, freeSlotCount, unlockedSlots } from '../input/placement';
import type { Selection } from '../input/Selection';
import { keyLabel, PANEL_KEYS, type HotkeyAction } from '../input/UiState';
import { wonderBlockReason, wonderOffer } from '../input/wonders';
import { houseProblem, nationBuildingProblem } from '../sim/cities';
import { WOOD_RADIUS, WOOD_TREES } from '../sim/cities/placement';
import { firstHallFree, TREE } from '../sim/economy';
import type { World } from '../sim/World';
import type { PlayerState } from '../sim/types';
import { borderHint } from './borderText';
import { buildingIcon, wonderIcon } from './buildingIcons';
import { ERA_NAMES, FORT_NAMES, nationOf, type FortType } from './cityText';
import { costEntries, costText, formatDuration, needsAgeText, shortfallText } from './econText';
import { CLOSE_ICON, el, isolatePointer, setText } from './dom';
import { resourceIcon } from './icons';

/** Building types in menu order: economy first, then military, then the standalone forts. */
export const BUILD_ORDER: readonly BuildingTypeId[] = [
  'town_hall',
  'farm',
  // Play-test round 6.
  'house',
  'woodcutter',
  'mine',
  'market',
  'library',
  'university',
  'temple',
  // Play-test round 10b: the Forge (its nation's name; mouse only, every free key is taken).
  'forge',
  'barracks',
  'stable',
  'siege_works',
  // Standalone forts (milestone 4).
  'watch_fort',
  'border_fort',
  'supply_fort',
  'siege_fort',
  'river_fort',
];

/** Buttons with no panel key (play-test round 10b): the keys after the House's belong to other panels. */
const UNKEYED: ReadonlySet<BuildingTypeId> = new Set<BuildingTypeId>(['forge']);

/**
 * Panel key of each button: the 16 older buttons keep theirs in menu order, the House (play-test round 6)
 * takes the 17th, so no key moved when it came in.
 */
export const BUILD_KEYS: ReadonlyMap<BuildingTypeId, string> = new Map(
  [...BUILD_ORDER.filter((t) => t !== 'house' && !UNKEYED.has(t)), 'house' as const].map((t, i) => [t, PANEL_KEYS[i] ?? '']),
);

/** One-line hint per type for the tooltip. */
const HINT: Record<BuildingTypeId, string> = {
  town_hall: 'Founds a new city. Trains citizens and scouts, and researches the next age.',
  farm: `${BUILDINGS.farm.workers} workers · Food. Uses one field in your city.`,
  woodcutter: `${BUILDINGS.woodcutter.workers} workers · Needs ${WOOD_TREES} trees within ${WOOD_RADIUS} m. Closer trees mean shorter walks.`,
  mine: `${BUILDINGS.mine.workers} workers · Place beside stone, metal or gold.`,
  market: 'Trade routes, caravans, merchants and supply wagons.',
  library: 'Research: tracks and upgrades.',
  university: `${BUILDINGS.university.workers} scholars · Produces Knowledge.`,
  temple: 'Trains priests.',
  barracks: 'Trains foot soldiers.',
  stable: 'Trains cavalry.',
  siege_works: 'Trains siege engines and artillery.',
  wall: 'A wall piece. Placed by Fortify.',
  gate: 'A gate. Open to you, closed to enemies.',
  tower: 'A tower. Shoots at enemies near the wall.',
  watch_fort: 'Vision. Linked forts and towers pass the alarm along the chain.',
  border_fort: 'Pushes your territory and shoots at enemies.',
  supply_fort: 'Heals squads and keeps them in supply around it. Trains supply wagons.',
  siege_fort: 'Goes near an enemy city: supply and a safe base for a siege.',
  river_fort: 'Goes near a ford. Guards it and shoots at enemies crossing.',
  wonder: 'A wonder: a lasting bonus. The Great Wonder can win the match.',
  signal_tower: 'A signal tower on a high point. Hold it for wide vision.',
  landmark: 'Changes with each age of its holder and gives that age\'s bonus.',
  dam: 'Destroy it and the valley below floods.',
  ditch: 'A ditch piece. Dug with Dig ditch round the walls.',
  siege_camp: "A general's camp. Pitched with his Siege Camp skill.",
  house: `+${HOUSE_POP} population. Small: fits between buildings. More per city as it grows.`,
  forge: 'Weapon, armour and gear upgrades for the whole nation. One per city.',
  // Play-test round 10b: signature buildings, one per player (data/signatures.ts).
  royal_keep: `England's signature building. ${SIGNATURES.england.passive} Power: ${SIGNATURES.england.power.name}.`,
  castra: `Rome's signature building. ${SIGNATURES.rome.passive} Power: ${SIGNATURES.rome.power.name}.`,
  relay_station: `Japan's signature building. ${SIGNATURES.japan.passive} Power: ${SIGNATURES.japan.power.name}.`,
  royal_stables: `Egypt's signature building. ${SIGNATURES.egypt.passive} Power: ${SIGNATURES.egypt.power.name}.`,
};

/** Button label: forts and the Forge take their nation's name ("Beacon Tower", "Kaji-ba"), other types their own. */
export function buildLabel(type: BuildingTypeId, nation: NationId): string {
  if (type === 'forge') return FORGE_NAMES[nation];
  return BUILDINGS[type].kind === 'fort' ? FORT_NAMES[type as FortType][nation] : BUILDINGS[type].name;
}

interface Button {
  type: BuildingTypeId;
  root: HTMLButtonElement;
  reason: string;
  /** Shown name (a fort's nation name, a wonder's name). */
  label: string;
  /** The wonder of a wonder button, else null. */
  wonder: WonderDef | null;
  /** The cost row, and the cost text it shows (the Town Hall's changes with the free first hall). */
  cost: HTMLSpanElement;
  costKey: string;
}

/** Era tag of a wonder button: "Great Wonder" or its art era. */
export function wonderTag(w: WonderDef): string {
  return w.era === 0 ? 'Great Wonder' : `${ERA_NAMES[w.era] ?? ''} wonder`.trim();
}

export interface BuildMenuDeps {
  world: World;
  selection: Selection;
  player: number;
}

/** Why `type` cannot be built now ('' when it can). */
export function buildBlockReason(world: World, player: number, ps: PlayerState, type: BuildingTypeId): string {
  const def = BUILDINGS[type];
  if (ps.age < def.minAge) return needsAgeText(def.minAge);
  // Play-test round 10b: a signature building is one per player, for its own nation only.
  if (def.nation !== undefined) {
    const why = nationBuildingProblem(world, player, type);
    if (why !== '') return why;
  }
  if (type === 'town_hall' && cityCount(world, player) >= ps.cityLimit) return `City limit reached (${ps.cityLimit})`;
  if (everyCityHas(world, player, type)) return `Only one ${buildLabel(type, nationOf(world, player))} per city`;
  if (type === 'farm') {
    const why = farmSlotReason(world, player);
    if (why !== '') return why;
  }
  if (type === 'house') {
    const why = houseReason(world, player);
    if (why !== '') return why;
  }
  return shortfallText(buildCost(world, player, type), ps.resources);
}

/** Why no farm can go anywhere ('' when some own city has a free open farm slot). */
function farmSlotReason(world: World, player: number): string {
  let locked = false;
  for (const c of world.cities) {
    if (c.owner !== player) continue;
    if (freeSlotCount(world, c) > 0) return '';
    if (c.farmSlots.length > unlockedSlots(c)) locked = true;
  }
  return locked ? 'More farm slots open at the next city level' : 'No free farm slots';
}

/** Why no House can go anywhere ('' when some own city has room for one). */
function houseReason(world: World, player: number): string {
  let why = '';
  for (const c of world.cities) {
    if (c.owner !== player || c.ruined) continue;
    why = houseProblem(world, c);
    if (why === '') return '';
  }
  return why;
}

export class BuildMenu {
  readonly root: HTMLDivElement;
  private readonly deps: BuildMenuDeps;
  private readonly buttons: Button[] = [];
  private readonly hotkeys = new Map<string, HotkeyAction>();
  private shown = false;
  private readonly summary = el('div', 'rw-build-summary');
  private readonly detail = el('div', 'rw-build-detail');
  private readonly price = el('span', 'rw-build-price');
  private readonly chosenName = el('strong', 'rw-build-chosen');
  private readonly hint = el('span', 'rw-build-note');
  private preview: Button | null = null;

  constructor(parent: HTMLElement, deps: BuildMenuDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-panel rw-build');
    this.root.hidden = true;
    const grid = el('div', 'rw-build-grid');
    const nation = nationOf(deps.world, deps.player);
    const group = (name: string): HTMLDivElement => {
      const section = el('div', 'rw-build-group');
      const rows = el('div', 'rw-build-tiles');
      section.append(el('span', 'rw-build-caption', name), rows);
      grid.append(section);
      return rows;
    };
    // Two rows keep every choice one click away. Grouping is independent of the original key assignments.
    const village = group('Village');
    const civic = group('Civic');
    const army = group('Military');
    const forts = group('Forts');
    const add = (rows: HTMLElement, type: BuildingTypeId, wonder: WonderDef | null = null): void => {
      const code = BUILD_KEYS.get(type) ?? '';
      const label = wonder?.name ?? buildLabel(type, nation);
      const cost = wonder?.cost ?? buildCost(deps.world, deps.player, type);
      const b = el('button', 'rw-bbtn');
      b.type = 'button';
      b.tabIndex = -1;
      b.ariaLabel = label;
      b.dataset.building = wonder?.id ?? type;
      if (wonder) b.classList.add('rw-wbtn');
      if (wonder?.era === 0) b.classList.add('rw-great');
      if (type === SIGNATURES[nation].id) b.classList.add('rw-sigbtn');
      const icon = el('span', 'rw-bico');
      icon.innerHTML = wonder ? wonderIcon(wonder.id) : buildingIcon(type, nation);
      b.append(icon, el('span', 'rw-bbtn-name rw-sr', label));
      if (code) b.append(el('kbd', '', keyLabel(code)));
      const button: Button = { type, root: b, reason: '\u0000', label, wonder, cost: costSpan(cost), costKey: costText(cost) };
      b.addEventListener('mousedown', e => e.preventDefault());
      b.addEventListener('pointerenter', () => this.showDetail(button));
      b.addEventListener('focus', () => this.showDetail(button));
      b.addEventListener('click', () => this.choose(button));
      rows.append(b);
      this.buttons.push(button);
      if (code) this.hotkeys.set(code, () => this.choose(button));
    };
    for (const type of BUILD_ORDER) {
      if (BUILDINGS[type].kind === 'fort') add(forts, type);
      else if (['library', 'university', 'temple'].includes(type)) add(civic, type);
      else if (['barracks', 'stable', 'siege_works', 'forge'].includes(type)) add(army, type);
      else add(village, type);
    }
    add(civic, SIGNATURES[nation].id);
    const wonders = wonderOffer(deps.world, deps.player);
    if (wonders.length) {
      const landmarks = group('Wonders');
      for (const w of wonders) add(landmarks, 'wonder', w);
    }
    const footer = el('div', 'rw-build-foot');
    const close = el('button', 'rw-x');
    close.type = 'button';
    close.tabIndex = -1;
    close.title = 'Close (B or Esc)';
    close.ariaLabel = 'Close build menu';
    close.innerHTML = CLOSE_ICON;
    close.addEventListener('click', () => deps.selection.ui.setBuildMenu(false));
    this.summary.append(
      el('strong', 'rw-build-title', 'Build'),
      el('kbd', '', 'Shift'), el('span', '', 'Queue'),
      el('kbd', '', 'Q / E'), el('span', '', 'Rotate 15°'),
    );
    this.detail.append(this.chosenName, this.price, this.hint);
    this.detail.hidden = true;
    footer.append(this.summary, this.detail, close);
    grid.addEventListener('pointerleave', () => this.showDetail(null));
    this.root.append(grid, footer);
    isolatePointer(this.root);
    parent.append(this.root);
  }

  /** Show or hide the menu, binding its hotkeys while shown. */
  setShown(shown: boolean): void {
    if (shown === this.shown) return;
    this.shown = shown;
    this.root.hidden = !shown;
    this.deps.selection.ui.setHotkeys('build', shown ? this.hotkeys : null);
    if (shown) this.refresh();
    else this.showDetail(null);
  }

  /** Grey buttons that cannot be used, with the reason in the tooltip (call at about 10 Hz). */
  refresh(): void {
    if (!this.shown) return;
    const { world, player } = this.deps;
    const ps = world.player(player);
    const ui = this.deps.selection.ui;
    const placing = ui.placing;
    for (const b of this.buttons) {
      const w = b.wonder;
      const reason = w !== null ? wonderBlockReason(world, player, w) : buildBlockReason(world, player, ps, b.type);
      // A padlock means a future age. Cost, capacity and placement restrictions only dim the tile.
      b.root.classList.toggle('rw-age-locked', ps.age < (w?.minAge ?? BUILDINGS[b.type].minAge));
      b.root.classList.toggle('on', placing === b.type && (w === null || ui.placingVariant === w.id));
      // The Town Hall's price drops while the first new city is free: swap its cost row.
      const price = b.type === 'town_hall' ? buildCost(world, player, b.type) : null;
      if (price !== null && costText(price) !== b.costKey) {
        const next = costSpan(price);
        b.cost = next;
        b.costKey = costText(price);
        b.reason = '\u0000';
      }
      if (reason === b.reason) continue;
      b.reason = reason;
      b.root.classList.toggle('off', reason !== '');
      b.root.ariaDisabled = String(reason !== '');
      if (this.preview === b) this.showDetail(b);
      if (w !== null) {
        const age = ageDef(w.minAge).name;
        b.root.title =
          `${w.name} (${wonderTag(w)}): ${w.help}${borderHint(BUILDINGS.wonder.borderBonus)}\n${costText(w.cost)}. From the ${age}. ` +
          `Build time ${formatDuration(w.buildTime / WONDER_CREW)} with a full crew of ${WONDER_CREW} citizens.` +
          (reason !== '' ? `\n${reason}` : '');
        continue;
      }
      const def = BUILDINGS[b.type];
      const head = b.label === def.name ? def.name : `${b.label} (${def.name})`;
      b.root.title =
        `${head}: ${HINT[b.type]}${borderHint(def.borderBonus)}\n${costText(buildCost(world, player, b.type))}. Build time ${formatDuration(def.buildTime)} for one citizen.` +
        (b.type === 'woodcutter' ? `\nWorkers look within ${TREE.reach} m first, then up to ${TREE.far} m. Tree density does not change capacity.` : '') +
        (b.type === 'town_hall' && firstHallFree(world, player) ? '\nYour first new city costs no Wealth.' : '') +
        (reason !== '' ? `\n${reason}` : '');
    }
  }

  /** One shared row for exact costs, lock reasons and the building's role. */
  private showDetail(b: Button | null): void {
    this.preview = b;
    this.summary.hidden = b !== null;
    this.detail.hidden = b === null;
    if (!b) return;
    setText(this.chosenName, b.label);
    this.price.replaceChildren(b.cost);
    this.hint.classList.toggle('blocked', !!b.reason);
    setText(this.hint, b.reason || b.wonder?.help || HINT[b.type]);
  }

  private choose(b: Button): void {
    // Re-check now: the 10 Hz state may be stale.
    const { world, player } = this.deps;
    const w = b.wonder;
    const reason = w !== null ? wonderBlockReason(world, player, w) : buildBlockReason(world, player, world.player(player), b.type);
    if (reason !== '') {
      b.reason = '\u0000';
      this.refresh();
      this.showDetail(b);
      this.flash(b);
      return;
    }
    this.deps.selection.ui.setPlacing(b.type, w !== null ? w.id : null);
  }

  /** Shake a greyed button briefly so a click on it is not silent. */
  private flash(b: Button): void {
    b.root.classList.remove('deny');
    void b.root.offsetWidth;
    b.root.classList.add('deny');
  }
}

/** A cost row of resource icons and amounts. */
function costSpan(cost: Parameters<typeof costEntries>[0]): HTMLSpanElement {
  const row = el('span', 'rw-cost');
  for (const [r, n] of costEntries(cost)) {
    const part = el('span', 'rw-cost-part');
    const ico = el('span', 'rw-cost-ico');
    ico.innerHTML = resourceIcon(r);
    part.append(ico, el('span', '', String(n)));
    row.append(part);
  }
  return row;
}
