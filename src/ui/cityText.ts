import { serviceName } from '../data/legacy';
import { districtName } from '../data/districts';
// Text for the city panel, the Fortify and trap menus, wall piece and fort cards, and trap cards
// (docs/TECH.md section 23.4, GDD 7 and 8). Plain functions over sim data, no DOM, so they are easy to test.

import { SIGNATURES } from '../data/signatures';
import { imperialName, WALL_CREW_SECONDS } from '../sim/cities/urban';
import { fromKits } from '../data/nations';
import { isSimpleRoster } from '../data/roster';
import { eraOfAge } from '../data/ages';
import { BUILDINGS, HOUSE_POP, type BuildingTypeId } from '../data/buildings';
import { MOUNTS, type MountId } from '../data/castle';
import { FORGE_NAMES } from '../data/forge';
import {
  CAPTURE,
  ENGLAND_STEPS,
  FORT_STYLES,
  LAYOUTS,
  RENKAKU_PALACE,
  STEP_INTEGRITY,
  TOWER_WEAPONS,
  type FortLayout,
  type FortStyle,
  type TowerWeapon,
  type WallMaterial,
} from '../data/forts';
import type { NationId } from '../data/nations';
import type { Cost, Resource } from '../data/resources';
import { getTrap, type TrapDef, type TrapTrigger } from '../data/traps';
import { getWonder } from '../data/wonders';
import type { FortifyOffer, WallUpgradeOffer } from '../sim/forts';
import type { Building, City, Trap } from '../sim/types';
import type { World } from '../sim/World';
import { formatDuration, shortfallText } from './econText';

/** Art era names (TECH 22.4: 1 primitive, 2 medieval, 3 early modern, 4 modern). */
export const ERA_NAMES: readonly string[] = ['', 'Ancient', 'Medieval', 'Early modern', 'Modern'];

export const MATERIAL_NAMES: Record<WallMaterial, string> = {
  wood: 'Timber',
  earth: 'Earthworks',
  mudbrick: 'Mudbrick',
  stone: 'Stone',
  brick: 'Brick',
  concrete: 'Concrete',
  sand: 'Sand berm',
  hesco: 'Hesco barriers',
};

export const WEAPON_NAMES: Record<TowerWeapon, string> = {
  arrows: 'Arrows',
  guns: 'Guns',
  cannon: 'Cannon',
  mg: 'Machine guns',
  missiles: 'Missiles',
};

export const TRIGGER_NAMES: Record<TrapTrigger, string> = {
  step: 'Step trap',
  gate: 'On a gate',
  tower: 'On a tower',
};

export type FortType = 'watch_fort' | 'border_fort' | 'supply_fort' | 'siege_fort' | 'river_fort';

/** What each nation calls its standalone forts (GDD 8.7). */
export const FORT_NAMES: Record<FortType, Record<NationId, string>> = {
  watch_fort: fromKits<string>({ japan: 'Beacon Tower', egypt: 'Signal Fort', england: 'Pele Tower', rome: 'Watchtower' }, () => 'Watchtower'),
  border_fort: fromKits<string>({ japan: 'Branch Castle', egypt: 'Frontier Fort', england: 'Border Castle', rome: 'Limes Fort' }, () => 'Border Fort'),
  supply_fort: fromKits<string>({ japan: 'Supply Depot', egypt: 'Road Waystation', england: 'Supply Depot', rome: 'Mansio' }, () => 'Supply Depot'),
  siege_fort: fromKits<string>({ japan: 'Tsukejiro', egypt: 'Siege Camp', england: 'Siege Castle', rome: 'Siege Castra' }, (_, n) => isSimpleRoster(n) ? 'Forward Fort' : 'Siege Camp'),
  river_fort: fromKits<string>({ japan: 'Water Castle', egypt: 'Nile Fort', england: 'River Castle', rome: 'River Castellum' }, () => 'River Fort'),
};

/** One-line job of each fort type and wall piece, for tooltips and cards. */
export const STRUCTURE_HINT: Partial<Record<BuildingTypeId, string>> = {
  wall: 'Blocks attackers. Supports ranged troops and a ballista upgrade.',
  gate: 'Only the owner can pass. Towers and traps guard the entrance.',
  tower: 'Add a siege engine under Castle for a separate attack.',
  watch_fort: 'Vision. Linked forts and towers pass the alarm along the chain.',
  border_fort: 'Pushes your territory and shoots at enemies.',
  supply_fort: 'Heals squads and keeps them in supply around it.',
  siege_fort: 'Supply and a safe base for a siege of a nearby enemy city.',
  river_fort: 'Guards a ford and shoots at enemies crossing.',
  // Play-test round 6.
  house: `Population cap +${HOUSE_POP} while it stands.`,
};

const isFortType = (t: BuildingTypeId): t is FortType => BUILDINGS[t].kind === 'fort';

/** The nation of a player, or Japan for an unknown id. */
export function nationOf(world: World, player: number): NationId {
  for (const p of world.players) if (p.id === player) return p.nation;
  return 'japan';
}

/** A player's name, or a fallback. */
export function playerName(world: World, player: number): string {
  for (const p of world.players) if (p.id === player) return p.name;
  return 'Unknown';
}

/** The wall style of a nation in an art era (clamped to 1 to 4). */
export function styleOf(nation: NationId, era: number): FortStyle {
  const list = FORT_STYLES[nation];
  return list[Math.max(1, Math.min(list.length, Math.round(era))) - 1]!;
}

/** What a ring is called: Tight and Roomy take the style's names ("Hilltop Stockade"), specials their own. */
export function ringName(nation: NationId, layout: FortLayout, era: number): string {
  if (layout === 'tight') return styleOf(nation, era).tightName;
  if (layout === 'roomy') return styleOf(nation, era).roomyName;
  return LAYOUTS[layout].name;
}

/** Display name of a building: wall pieces by kind, standalone forts by the owner's nation, wonders by name. */
export function structureName(b: Building, nation: NationId): string {
  if (nation === 'japan' && b.type === 'town_hall' && b.palace) return RENKAKU_PALACE.name;
  if (b.sich && nation === 'kievan_rus') return 'Cossack Sich';
  if (nation === 'byzantines') {
    const name = imperialName(b);
    if (name) return name;
  }
  if (b.type === 'town_hall' && nation === 'kievan_rus') return 'Cityfort';
  if (b.fort?.greatWall !== undefined) return b.type === 'wall' ? 'Great Wall' : b.type === 'tower' ? 'Great Wall Beacon' : 'Great Wall Gate';
  if (b.type === 'wonder') return (b.variant !== null ? getWonder(b.variant)?.name : undefined) ?? BUILDINGS.wonder.name;
  const district = serviceName(nation, b.type) ?? districtName(nation, b.type);
  if (district) return district;
  if (b.type === 'forge') return FORGE_NAMES[nation];
  if (b.type === SIGNATURES[nation].id) return SIGNATURES[nation].name;
  return isFortType(b.type) ? FORT_NAMES[b.type][nation] : BUILDINGS[b.type].name;
}

/** Worker-seconds a building needs (pieces carry their own in Building.fort, wonders in their WonderDef). */
export function buildTimeOf(b: Building): number {
  if (b.type === 'wonder' && b.variant !== null) {
    const w = getWonder(b.variant);
    if (w) return w.buildTime;
  }
  return b.fort !== null && b.fort.buildTime > 0 ? b.fort.buildTime : BUILDINGS[b.type].buildTime;
}

// ---- Fortify menu ----

export interface OfferView {
  layout: FortLayout;
  /** "Tight", "Roomy", "Teikaku Ladder". */
  name: string;
  /** The ring's style name ("Hilltop Stockade"), or '' for specials (the name says it). */
  style: string;
  help: string;
  /** Price, or null when the terrain test failed (no plan). */
  cost: Cost | null;
  /** Worker-seconds for the whole ring. */
  time: number;
  /** "120 m of wall, 4 towers, 1 gate", or ''. */
  detail: string;
  /** Why it is greyed ('' when it can be placed). */
  problem: string;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * The Fortify button for an offer: name, style, help, price, and why it is greyed. The sim's problem
 * comes first; a plan the sim allows is still greyed when the player cannot pay for it now.
 */
export function fortifyOfferView(
  offer: FortifyOffer,
  nation: NationId,
  era: number,
  stock: Readonly<Record<Resource, number>>,
): OfferView {
  const layout = offer.layout;
  const plan = offer.plan;
  const name = plan?.palace ? RENKAKU_PALACE.name : LAYOUTS[layout].name;
  const style = ringName(nation, layout, plan ? plan.era : era);
  const help = plan?.palace ? `Upgrade the capital’s keep. +${RENKAKU_PALACE.integrity} maximum integrity.` : LAYOUTS[layout].help;
  let problem = offer.problem ?? '';
  if (problem === '' && plan === null) problem = 'No room for this ring here';
  if (problem === '' && plan !== null) problem = shortfallText(plan.cost, stock);
  return {
    layout,
    name,
    style: style === name ? '' : style,
    help: plan?.towers ? help + ' Towers start unarmed. Choose Upgrade walls to arm them.' : help,
    cost: plan ? plan.cost : null,
    time: !plan ? 0 : nation === 'kievan_rus' ? WALL_CREW_SECONDS : plan.buildTime,
    detail: plan?.palace && !plan.pieces.length ? 'Upgrade in place. No new walls.' : plan
      ? `${Math.round(plan.wallLength)} m of wall, ${plural(plan.towers, 'tower', 'towers')}, ` +
        plural(plan.gates, 'gate', 'gates')
      : '',
    problem,
  };
}

/** The city's walls in a line: "No walls yet" or "Tight: Hilltop Stockade". */
export function wallStateText(city: City, nation: NationId): string {
  if (city.fortLayout === null) return 'No walls yet';
  const layout = city.fortLayout;
  const name = ringName(nation, layout, Math.max(1, city.fortEra));
  return name === LAYOUTS[layout].name ? name : `${LAYOUTS[layout].name}: ${name}`;
}

export interface UpgradeView {
  effect: string;
  detail: string;
  cost: Cost;
  problem: string;
}

/**
 * The Upgrade walls button, or null when the city has no walls to upgrade. `hasOld` is true when some
 * standing piece is of an older era than `age` brings (the sim converts those); by default the newest
 * ring's era decides. Arming towers can be offered even in the same era.
 */
export function upgradeView(
  offer: WallUpgradeOffer | null,
  city: City,
  nation: NationId,
  age: number,
  hasOld = city.fortEra < Math.max(1, Math.min(4, eraOfAge(age))),
): UpgradeView | null {
  if (offer === null || city.fortLayout === null) return null;
  const era = Math.max(1, Math.min(4, eraOfAge(age)));
  const weapon = offer.towerWeapon;
  const arm = weapon === 'cannon' ? 'Install spaced cannons and arm nearby towers with guns.'
    : weapon === 'arrows' ? 'Equip towers with bows for automatic arrow fire.'
    : weapon ? `Equip towers with ${WEAPON_NAMES[weapon].toLowerCase()} for automatic fire.` : '';
  let effect: string;
  if (offer.armOnly) {
    effect = arm;
  } else if (hasOld) {
    effect = `Convert every piece to the ${ringName(nation, city.fortLayout, era)} style.`;
  } else if (nation === 'england' && era === 2 && city.fortStep < ENGLAND_STEPS) {
    effect = `Add wall step ${city.fortStep + 1} of ${ENGLAND_STEPS}: +${Math.round(STEP_INTEGRITY * 100)}% integrity for every piece.`;
  } else effect = 'Every piece is in the newest style.';
  const detail = offer.armOnly && weapon
    ? weapon === 'cannon' ? `Cannons reach ${TOWER_WEAPONS.cannon.range} m. Guns reach ${TOWER_WEAPONS.guns.range} m.`
      : `${WEAPON_NAMES[weapon]} reach ${TOWER_WEAPONS[weapon].range} m. Siege engines are separate Castle upgrades.`
    : hasOld ? arm : '';
  return { effect, detail, cost: offer.cost, problem: offer.problem ?? '' };
}

/** True when a standing wall piece of the city is of an older era than `era` (Upgrade walls converts it). */
export function hasOldPieces(world: World, city: number, era: number): boolean {
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.city === city && b.fort !== null && b.state !== 'razed' && b.fort.era < era && BUILDINGS[b.type].kind === 'piece') {
      return true;
    }
  }
  return false;
}

export interface RebuildView {
  label: string;
  cost: Cost;
  problem: string;
}

/** The Rebuild button: "Rebuild 3 foundations", or null when nothing is razed. */
export function rebuildView(offer: { count: number; cost: Cost; problem: string | null } | null): RebuildView | null {
  if (offer === null || offer.count <= 0) return null;
  const label = `Rebuild ${plural(offer.count, 'foundation', 'foundations')}`;
  return { label, cost: offer.cost, problem: offer.problem ?? '' };
}

// ---- Capture state ----

export interface CaptureView {
  /** True while someone fills the capture bar. */
  contested: boolean;
  /** 0 to 1. */
  capture: number;
  capturer: number;
  capturerName: string;
  /** Seconds left of unrest and of the capture shield (0 when over). */
  unrest: number;
  shield: number;
  waterCut: boolean;
  ruined: boolean;
}

/** A city's capture state now (TECH 23.2). */
export function captureView(world: World, city: City): CaptureView {
  const contested = city.capture > 0 && city.capturer >= 0;
  return {
    contested,
    capture: Math.min(1, Math.max(0, city.capture)),
    capturer: city.capturer,
    capturerName: contested ? playerName(world, city.capturer) : '',
    unrest: Math.max(0, city.unrestUntil - world.time),
    shield: Math.max(0, city.shieldUntil - world.time),
    waterCut: city.waterCut,
    ruined: city.ruined,
  };
}

/** "45%, Player B". */
export function captureLine(v: CaptureView): string {
  return `${Math.floor(v.capture * 100)}%, ${v.capturerName}`;
}

/**
 * A broken Town Hall's capture countdown on the city panel (play-test round 2): "Falls in 23 s, Player B",
 * "Contested, Player B" while defenders hold the square, "Waiting, Player B" while the capturer has nobody near.
 */
export function hallLine(left: number, contested: boolean, waiting: boolean, capturerName: string): string {
  if (waiting) return `Waiting, ${capturerName}`;
  if (contested) return `Contested, ${capturerName}`;
  return `Falls in ${Math.max(0, Math.ceil(left - 1e-9))} s, ${capturerName}`;
}

/** Countdown for unrest and the shield: "1:20", or '' when over. */
export function countdownText(seconds: number): string {
  return seconds > 0 ? formatDuration(seconds) : '';
}

/** Wall upkeep per minute: "4 Wealth/min", or "None". */
export function upkeepText(perMin: number): string {
  const v = Math.round(perMin * 10) / 10;
  return v > 0 ? `${v} Wealth/min` : 'None';
}

/** Hint under an enemy city's capture state: the sim's reason, or how to take it. */
export function captureHint(problem: string | null, capital: boolean): string {
  if (problem !== null && problem !== '') return problem;
  return capital
    ? `Burn the Town Hall down to ${Math.round(CAPTURE.hallBreakShare * 100)} percent, then hold it or the square to capture it. Its owner is out.`
    : 'Hold the square with infantry, or break the Town Hall, to capture it.';
}

/**
 * True when the objective card beside the building panel already shows Town Hall `b`'s capture bar: the
 * selected objective (`objective`, or -1) is the city-state `b` belongs to. The capture state then shows
 * once (TECH 30): the building panel keeps unrest, shield, water and upkeep, and drops its bar and the how
 * to take it hint (the card says both, under fog rules).
 */
export function captureOnObjectiveCard(world: World, objective: number, b: Building): boolean {
  if (objective < 0 || b.type !== 'town_hall' || b.city < 0) return false;
  const o = world.getObjective(objective);
  return o !== undefined && o.kind === 'cityState' && o.city === b.city;
}

// ---- Wall pieces and forts ----

/** Rows for a wall piece or fort card: [label, value]. */
export function structureRows(b: Building, nation: NationId, mount: MountId | null = null): [string, string][] {
  const rows: [string, string][] = [];
  const fort = b.fort;
  if (b.type === 'ditch') {
    // A castle ditch piece (play-test round 3): its size, not a wall style.
    rows.push(['Length', `${Math.round(b.w)} m`]);
    rows.push(['Width', `${Math.round(b.d)} m`]);
  } else if (fort !== null) {
    rows.push(['Style', ringName(nation, fort.layout, fort.era)]);
    // The same stone model serves two ages. A tower with muskets is a Gunpowder upgrade.
    const era = fort.era === 2 && fort.weapon === 'guns' ? 'Gunpowder' : ERA_NAMES[Math.max(1, Math.min(4, fort.era))]!;
    rows.push(['Era', era]);
    rows.push(['Material', MATERIAL_NAMES[fort.material]]);
    if (b.type === 'tower' && fort.weapon !== null) {
      rows.push(['Weapon', `${WEAPON_NAMES[fort.weapon]} (${TOWER_WEAPONS[fort.weapon].range} m)`]);
    } else if (b.type === 'tower' && !mount) {
      rows.push(['Weapon', 'Unarmed']);
    }
    if (mount) rows.push(['Engine', MOUNTS[mount].names[nation]]);
  } else if (BUILDINGS[b.type].kind === 'fort') {
    rows.push(['Era', ERA_NAMES[Math.max(1, Math.min(4, b.era))]!]);
  }
  return rows;
}

/** Hint on a razed building's card. */
export function razedHint(b: Building, own: boolean): string {
  if (!own) return 'Razed: only the foundation is left.';
  const kind = BUILDINGS[b.type].kind;
  // A standalone fort is rebuilt by the city whose land it stands in (none outside your land).
  if (kind === 'fort') return 'Razed. Inside your land, the Town Hall of that city can rebuild it.';
  if (b.type === 'town_hall') return 'Razed. Rebuild brings it back with the other foundations of its city.';
  if (b.type === 'ditch') return 'Filled in. Rebuild at the Town Hall of its city digs it out again.';
  return kind === 'normal'
    ? 'Razed. Rebuild it from the Town Hall of its city.'
    : 'Razed. Select the Town Hall of its city and click Rebuild.';
}

// ---- Traps ----

/** "Arming 12 s", "Armed", "Reloading 4 s" or "Spent". */
export function trapStateText(t: Trap): string {
  if (t.state === 'arming') return `Arming ${formatDuration(t.timer)}`;
  if (t.state === 'spent') return 'Spent';
  return t.timer > 0 ? `Reloading ${formatDuration(t.timer)}` : 'Armed';
}

/** Why the Re-arm button is greyed ('' when it can be used), from the sim's re-arm offer. */
export function rearmText(offer: { cost: Cost; problem: string | null } | null): string {
  if (offer === null) return 'Not your trap';
  return offer.problem ?? '';
}

/** Charges left out of the trap's full load: "2 / 3". */
export function chargesText(t: Trap): string {
  const def = getTrap(t.type);
  return def ? `${t.charges} / ${def.charges}` : String(t.charges);
}

/** Tooltip numbers of a trap: chances, radius, charges and the re-arm price. */
export function trapStatsText(def: TrapDef): string {
  const kill = Math.round(def.killChance * 100);
  const wound = Math.round(def.woundChance * 100);
  return `${kill}% kill, ${wound}% wound within ${def.radius} m. ${plural(def.charges, 'charge', 'charges')}.`;
}
