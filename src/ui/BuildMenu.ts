import { serviceName, localService, introductions } from '../data/legacy';
import { districtName } from '../data/districts';
// Build menu for selected citizens (docs/TECH.md sections 22.5, 23.4 and 26.6): one button per building type
// with its icon, cost and hotkey, greyed with the reason when it cannot be built (age, resources, city limit,
// one per city), then the standalone forts (GDD 8.7) under their nation's names, then the nation's wonders
// (GDD 5.9; greyed when built already, too early, or too dear). A click (or the hotkey) starts placement
// mode; the input controller runs the ghost and checkPlacement gives the reasons there. Every building and
// fort button has a key (TECH 30): the 12 panel letters, then the 4 keys beside them ([ ; ' \), then the
// key left of 1 for the House (play-test round 6). Play-test icons (2026-10-29): painted building and wonder
// icons, the nation's own where there is one (buildingIcons.ts).

import { ageDef } from '../data/ages';
import { BUILDINGS, type BuildingTypeId } from '../data/buildings';
import { FORGE_NAMES } from '../data/forge';
import { BARRACKS_HINT, supportsSite } from '../data/militarySites';
import { isSimpleRoster } from '../data/roster';
import type { NationId } from '../data/nations';
import { SIGNATURES } from '../data/signatures';
import { WONDER_CREW, type WonderDef } from '../data/wonders';
import { buildCost, cityCount, everyCityHas, freeSlotCount, unlockedSlots } from '../input/placement';
import type { Selection } from '../input/Selection';
import { keyLabel, PANEL_KEYS, type HotkeyAction } from '../input/UiState';
import { wonderBlockReason, wonderOffer } from '../input/wonders';
import { houseProblem, nationBuildingProblem } from '../sim/cities';
import { buildingRole } from './buildingRoleText';
import type { PausedProduction } from './pausedProduction';
import { firstHallFree, TREE } from '../sim/economy';
import type { World } from '../sim/World';
import { SQUARE_CIVIC, SQUARE_OUTSIDE, squareManaged, SQUARE_BUILD_HINT } from '../sim/cities/placement';
import { CITYFORT_HINT, CITYFORT_TYPES, cityBuildMenu, cityfortOrder, isRus } from '../sim/cities/urban';
import { squareSite } from '../sim/cities/squareBuild';
import type { Command, PlayerState } from '../sim/types';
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

export function buildOrderFor(nation: NationId, types: readonly BuildingTypeId[] = BUILD_ORDER): readonly BuildingTypeId[] {
  return types.filter(type => supportsSite(nation, type) && !localService(nation, type));
}

/** Buttons with no panel key (play-test round 10b): the keys after the House's belong to other panels. */
const UNKEYED: ReadonlySet<BuildingTypeId> = new Set<BuildingTypeId>(['forge']);

/**
 * Panel key of each button: the 16 older buttons keep theirs in menu order, the House (play-test round 6)
 * takes the 17th, so no key moved when it came in.
 */
export const BUILD_KEYS: ReadonlyMap<BuildingTypeId, string> = new Map(
  [...BUILD_ORDER.filter((t) => t !== 'house' && !UNKEYED.has(t)), 'house' as const].map((t, i) => [t, PANEL_KEYS[i] ?? '']),
);

/** Button label: forts and the Forge take their nation's name ("Beacon Tower", "Kaji-ba"), other types their own. */
export function buildLabel(type: BuildingTypeId, nation: NationId): string {
  if (type === 'town_hall' && nation === 'byzantines') return 'City Plaza';
  if (type === 'town_hall' && nation === 'kievan_rus') return 'Cityfort';
  const district = serviceName(nation, type) ?? districtName(nation, type);
  if (district) return district;
  if (type === 'forge') return FORGE_NAMES[nation];
  if (type === SIGNATURES[nation].id) return SIGNATURES[nation].name;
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
  if (w.bonus === 'greatWall') return 'Frontier wonder';
  return w.era === 0 ? 'Great Wonder' : `${ERA_NAMES[w.era] ?? ''} wonder`.trim();
}

export interface BuildMenuDeps {
  world: World;
  selection: Selection;
  player: number;
  production?: PausedProduction;
  issue?: (cmd: Command) => void;
}

/** Why `type` cannot be built now ('' when it can). */
export function buildBlockReason(world: World, player: number, ps: PlayerState, type: BuildingTypeId, production?: PausedProduction): string {
  const def = BUILDINGS[type];
  const nation = nationOf(world, player);
  if (!supportsSite(nation, type)) return BARRACKS_HINT;
  if (localService(nation, type)) return introductions[nation] ?? 'Commission this building in town';
  if (def.kind === 'camp') return 'Generals pitch siege camps';
  if (ps.age < def.minAge) return needsAgeText(def.minAge);
  if (cityfortOrder(world, player, type)) return CITYFORT_HINT;
  if (squareManaged(type) && world.cities.some(c => c.owner === player && !c.ruined && c.fortLayout === 'squareFort') &&
      !world.cities.some(c => c.owner === player && !c.ruined && c.fortLayout !== 'squareFort')) return SQUARE_BUILD_HINT;
  // Play-test round 10b: a signature building is one per player, for its own nation only.
  if (def.nation !== undefined) {
    const why = nationBuildingProblem(world, player, type);
    if (why !== '') return why;
  }
  if (type === 'town_hall' && cityCount(world, player) >= ps.cityLimit) return `City limit reached (${ps.cityLimit})`;
  if (everyCityHas(world, player, type)) return `Only one ${buildLabel(type, nationOf(world, player))} per city`;
  if (type === 'farm') {
    const why = farmSlotReason(world, player, production);
    if (why !== '') return why;
  }
  if (type === 'house') {
    const why = houseReason(world, player);
    if (why !== '') return why;
  }
  return shortfallText(buildCost(world, player, type), ps.resources);
}

/** Why no farm can go anywhere ('' when some own city has a free open farm slot). */
function farmSlotReason(world: World, player: number, production?: PausedProduction): string {
  let locked = false;
  for (const c of world.cities) {
    if (c.owner !== player) continue;
    if ((production?.freeFields(c) ?? freeSlotCount(world, c)) > 0) return '';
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
  private cityId = -1;
  private siteKey = '';
  private readonly siteProblems = new Map<BuildingTypeId, string>();
  private readonly grid = el('div', 'rw-build-grid');
  private readonly summary = el('div', 'rw-build-summary');
  private readonly detail = el('div', 'rw-build-detail');
  private readonly price = el('span', 'rw-build-price');
  private readonly chosenName = el('strong', 'rw-build-chosen');
  private readonly portrait = el('span', 'rw-build-portrait');
  private readonly duration = el('span', 'rw-build-duration');
  private readonly hint = el('span', 'rw-build-note');
  private preview: Button | null = null;

  constructor(parent: HTMLElement, deps: BuildMenuDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-panel rw-build');
    this.root.hidden = true;
    const grid = this.grid;
    this.populate();
    const footer = el('div', 'rw-build-foot');
    const close = el('button', 'rw-x');
    close.type = 'button';
    close.tabIndex = -1;
    close.title = 'Close (B or Esc)';
    close.ariaLabel = 'Close build menu';
    close.innerHTML = CLOSE_ICON;
    close.addEventListener('click', () => deps.selection.ui.setBuildMenu(false));
    this.detail.append(this.chosenName, this.portrait, this.price, this.duration, this.hint);
    this.detail.hidden = true;
    footer.append(this.summary, this.detail, close);
    grid.addEventListener('pointerleave', () => this.showDetail(null));
    this.root.append(grid, footer);
    isolatePointer(this.root);
    parent.append(this.root);
  }

  /** Reuse the same palette and bindings, grouping city orders by which side of the moat they need. */
  private populate(): void {
    const { deps, grid } = this;
    this.showDetail(null);
    this.buttons.length = 0;
    this.hotkeys.clear();
    grid.replaceChildren();
    this.summary.replaceChildren();
    const nation = nationOf(deps.world, deps.player);
    this.root.classList.toggle('rw-builder-palette', this.cityId < 0);
    const group = (name: string, container = grid): HTMLDivElement => {
      const section = el('div', 'rw-build-group');
      const rows = el('div', 'rw-build-tiles');
      section.append(el('span', 'rw-build-caption', name), rows);
      container.append(section);
      return rows;
    };
    const add = (rows: HTMLElement, type: BuildingTypeId, wonder: WonderDef | null = null): void => {
      const key = BUILD_KEYS.get(type) ?? '';
      const code = this.cityId >= 0 && deps.selection.ui.isMenuToggleKey(key) ? '' : key;
      const label = wonder?.name ?? buildLabel(type, nation);
      const cost = wonder?.cost ?? buildCost(deps.world, deps.player, type);
      const b = el('button', 'rw-bbtn');
      b.type = 'button';
      b.tabIndex = -1;
      b.ariaLabel = label;
      b.dataset.building = wonder?.id ?? type;
      const age = wonder?.minAge ?? BUILDINGS[type].minAge;
      b.dataset.era = ['','I','II','III','IV','V','VI','VII','VIII'][age] ?? String(age);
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
    if (this.cityId >= 0) {
      if (isRus(deps.world, deps.player)) {
        const inside = group('Cityfort');
        for (const type of buildOrderFor(nation, CITYFORT_TYPES)) add(inside, type);
        this.summary.append(
          el('strong', 'rw-build-title', deps.world.getCity(this.cityId)?.name ?? 'Cityfort'),
          el('span', '', 'Buildings and walls rise automatically. Includes 15 timber for walls.'),
        );
        return;
      }
      const civic = buildOrderFor(nation, SQUARE_CIVIC);
      if (civic.length) {
        const inside = group('Inside the fort');
        for (const type of civic) add(inside, type);
      }
      const outside = group('Beyond the moat');
      // A captured square fort can belong to a nation with a different roster.
      for (const type of buildOrderFor(nation, SQUARE_OUTSIDE)) add(outside, type);
      this.summary.append(
        el('strong', 'rw-build-title', deps.world.getCity(this.cityId)?.name ?? 'Square Fort'),
        el('span', '', 'Choose a building. Local citizens handle placement and construction.'),
      );
      return;
    }
    this.summary.append(
      el('strong', 'rw-build-title', 'Build'),
      el('kbd', '', 'Shift'), el('span', '', 'Queue'),
      el('kbd', '', 'Q / E'), el('span', '', 'Rotate 15°'),
    );
    if (introductions[nation]) this.summary.append(el('span','rw-tradition-hint',introductions[nation]!));
    if (nation === 'kievan_rus') this.summary.append(el('span', '', 'Select the Cityfort to build in town.'));
    if (nation === 'byzantines') this.summary.append(el('span', '', 'Link new plazas inside the green band.'));
    if (isSimpleRoster(nation)) this.summary.append(el('span', '', BARRACKS_HINT));
    // Two rows keep every choice one click away. Grouping is independent of the original key assignments.
    const town = el('div', 'rw-build-band');
    const field = el('div', 'rw-build-band');
    grid.append(town, field);
    const village = group('Village', town);
    const civic = group('Civic', town);
    const army = group('Military', field);
    const forts = group('Forts', field);
    for (const type of buildOrderFor(nation)) {
      if (BUILDINGS[type].kind === 'fort') add(forts, type);
      else if (['library', 'university', 'temple'].includes(type)) add(civic, type);
      else if (['barracks', 'stable', 'siege_works', 'forge'].includes(type)) add(army, type);
      else add(village, type);
    }
    add(civic, SIGNATURES[nation].id);
    const wonders = wonderOffer(deps.world, deps.player);
    if (wonders.length) {
      const landmarks = group('Wonders', field);
      for (const w of wonders) add(landmarks, 'wonder', w);
    }
    for (const band of [town, field]) {
      const cells = Array.from(band.children).reduce((n, g) => n + g.children[1]!.children.length, 0);
      band.style.setProperty('--plots', String(Math.max(1, cells)));
    }
  }

  /** Show or hide the menu, binding its hotkeys while shown. */
  setShown(shown: boolean): void {
    const next = this.deps.selection.ui.buildCity;
    if (shown === this.shown && (!shown || this.cityId === next)) return;
    if (shown && this.cityId !== next) {
      this.cityId = next;
      this.populate();
    }
    this.shown = shown;
    this.siteKey = '';
    this.root.hidden = !shown;
    this.deps.selection.ui.setHotkeys('build', shown ? this.hotkeys : null);
    if (shown) this.refresh();
    else this.showDetail(null);
  }

  private reason(b: Button, ps: PlayerState): string {
    const { world, player, production } = this.deps;
    if (this.cityId >= 0) {
      const def = BUILDINGS[b.type];
      if (ps.age < def.minAge) return needsAgeText(def.minAge);
      let problem = this.siteProblems.get(b.type);
      if (problem === undefined) {
        const spot = squareSite(world, player, this.cityId, b.type, production?.citySites);
        problem = typeof spot === 'string' ? spot : '';
        this.siteProblems.set(b.type, problem);
      }
      return problem || shortfallText(buildCost(world, player, b.type), ps.resources);
    }
    return b.wonder !== null ? wonderBlockReason(world, player, b.wonder, ps.resources) : buildBlockReason(world, player, ps, b.type, production);
  }

  /** Grey buttons that cannot be used, with the reason in the tooltip (call at about 10 Hz). */
  refresh(): void {
    if (!this.shown) return;
    const { world, player } = this.deps;
    const ps = (this.deps.production?.queues ?? world).player(player);
    const ui = this.deps.selection.ui;
    if (this.cityId >= 0) {
      const city = world.getCity(this.cityId);
      if (city?.owner !== player || city.ruined || !cityBuildMenu(world, city) || world.getBuilding(city.townHall)?.state !== 'done') {
        ui.setBuildMenu(false);
        return;
      }
      // Site searches can cover the full city. Reuse them through resource-only HUD updates.
      const key = [world.map.nav.version, world.territory.version, world.buildings.length, this.deps.production?.citySites.length,
        city.level, city.radius, ps.age, Math.floor(world.time)].join('/');
      if (key !== this.siteKey) {
        this.siteKey = key;
        this.siteProblems.clear();
      }
    }
    const placing = ui.placing;
    for (const b of this.buttons) {
      const w = b.wonder;
      const reason = this.reason(b, ps);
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
        if (w.bonus === 'greatWall') {
          b.root.title = `${w.name} (Frontier wonder) · ${age}\n${w.help}\n${costText(w.cost)} starts the project. Further sections charge as they start. Select a section to pause funding.${reason ? '\n' + reason : ''}`;
          continue;
        }
        b.root.title =
          `${w.name} (${wonderTag(w)}): ${w.help}${borderHint(BUILDINGS.wonder.borderBonus)}\n${costText(w.cost)}. From the ${age}. ` +
          `Build time ${formatDuration(w.buildTime / WONDER_CREW)} with a full crew of ${WONDER_CREW} citizens.` +
          (reason !== '' ? `\n${reason}` : '');
        continue;
      }
      const def = BUILDINGS[b.type];
      const nation = nationOf(world, player);
      const timing = cityfortOrder(world, player, b.type)
        ? 'Includes 15 timber for city walls. Automatic construction in ' + formatDuration(def.buildTime * 1.5) + '.'
        : 'Build time ' + formatDuration(def.buildTime) + ' for one citizen.';
      const head = def.nation || b.label === def.name ? b.label : `${b.label} (${def.name})`;
      b.root.title =
        `${head}: ${buildingRole(b.type, nation)}${borderHint(def.borderBonus)}\n${costText(buildCost(world, player, b.type))}. ${timing}` +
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
    this.portrait.innerHTML = b.wonder ? wonderIcon(b.wonder.id) : buildingIcon(b.type, nationOf(this.deps.world, this.deps.player));
    const time = b.wonder ? b.wonder.buildTime / WONDER_CREW : BUILDINGS[b.type].buildTime;
    setText(this.duration, formatDuration(time * (cityfortOrder(this.deps.world, this.deps.player, b.type) ? 1.5 : 1)));
    this.price.replaceChildren(b.cost);
    this.hint.classList.toggle('blocked', !!b.reason);
    setText(this.hint, b.reason || b.wonder?.help || buildingRole(b.type, nationOf(this.deps.world, this.deps.player)));
  }

  private choose(b: Button): void {
    // Re-check now: the 10 Hz state may be stale.
    this.siteProblems.delete(b.type);
    const { world, player } = this.deps;
    const w = b.wonder;
    const ps = (this.deps.production?.queues ?? world).player(player);
    const reason = this.reason(b, ps);
    if (reason !== '') {
      b.reason = '\u0000';
      this.refresh();
      this.showDetail(b);
      this.flash(b);
      return;
    }
    if (this.cityId >= 0) {
      const city = world.getCity(this.cityId);
      if (!city || city.townHall !== this.deps.selection.building) return;
      this.deps.issue?.({ kind: 'build', player, building: b.type, squadIds: [], autoCity: city.id, x: city.x, z: city.z, rot: 0 });
      this.refresh();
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
