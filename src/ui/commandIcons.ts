// Icons for the compact HUD (docs/TECH.md section 32, compact HUD): army orders, stances, doctrines, general
// skills, squad commands, research tracks and the squad tile states. 16 by 16 view box, drawn in currentColor
// so CSS sets the colour (greyed buttons go muted on their own).
// Icon wiring (2026-10-29): the exported icons wrap their painted files (orders, stances, formations, doctrines,
// skills, cries, fieldworks, commands: iconOr) or MONO files (states: monoOr) from src/assets/icons. The SVGs
// stay as fallbacks. Painted icons are full colour, so greyed buttons grey them in styles.css.

import type { ArmyOrderKind, Doctrine, GeneralSkill } from '../data/armies';
import type { FieldworkKind } from '../data/fieldworks';
import type { TechTrack } from '../data/techs';
import type { Stance } from '../sim/types';
import { BUILDING_ICONS } from './buildingIcons';
import {
  AUTO_SCOUT_ICON,
  CAPTURE_ICON,
  DIG_ICON,
  HEAL_ICON,
  KILLS_ICON,
  POP_ICON,
  resourceIcon,
  RETREAT_ICON,
  SEND_ICON,
  WORKER_ICON,
} from './icons';
import { iconOr, monoOr } from './iconFiles';
import { RARE_ICON } from './rares/rareText';

const svg = (body: string): string =>
  `<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;

/** Detail cuts: the button background shows through. */
const CUT = 'rgba(12,15,20,0.85)';
const S = 'stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round"';
const F = 'fill="currentColor"';

/** A small shield centred on (x, y), `s` its half width. */
const shield = (x: number, y: number, s: number): string =>
  `<path d="M${x} ${y - s * 1.15}l${s} ${s * 0.4}v${s * 0.8}c0 ${s * 0.75}-${s * 0.45} ${s * 1.2}-${s} ${s * 1.45}` +
  `-${s * 0.55}-${s * 0.25}-${s}-${s * 0.7}-${s}-${s * 1.45}v-${s * 0.8}z" ${F}/>`;

/** A small tower with merlons, its foot centred at (x, y), `w` wide and `h` tall. */
const tower = (x: number, y: number, w: number, h: number): string => {
  const l = x - w / 2;
  const m = w / 5;
  const top = y - h;
  return (
    `<path d="M${l} ${y}V${top}h${m}v${m}h${m}v-${m}h${m}v${m}h${m}v-${m}h${m}V${y}z" ${F}/>` +
    `<path d="M${x - m * 0.6} ${y}v-${h * 0.32}a${m * 0.6} ${m * 0.6} 0 0 1 ${m * 1.2} 0V${y}z" fill="${CUT}"/>`
  );
};

/** Every icon of `svgs` as its painted file `category/<key>.png` where there is one. */
const painted = <K extends string>(category: string, svgs: Record<K, string>): Record<K, string> =>
  Object.fromEntries(Object.entries<string>(svgs).map(([id, s]) => [id, iconOr(category, id, s)])) as Record<K, string>;

/** Swallow-tail army flag on a pole at x 3.6 (the base of Reinforce, Leave and Disband). */
const FLAG = `<path d="M3.6 14.6V1.6" ${S} stroke-width="1.4"/><path d="M4.3 2h8.4l-2.3 2.6 2.3 2.6H4.3z" ${F}/>`;

/** Button keys of the order menu: army order kinds, Front Line split into Hold and Push. */
export type OrderIconKey = ArmyOrderKind | 'frontLinePush';

export const orderIconKey = (kind: ArmyOrderKind, push: boolean): OrderIconKey => (kind === 'frontLine' && push ? 'frontLinePush' : kind);

const ORDER_SVGS: Record<OrderIconKey, string> = {
  none: svg(`<rect x="4" y="3" width="2.8" height="10" rx="0.7" ${F}/><rect x="9.2" y="3" width="2.8" height="10" rx="0.7" ${F}/>`),
  // Attack Area (play-test round 11): a sword over a dashed circle on the ground.
  attackRegion: svg(
    `<circle cx="8" cy="8" r="6.6" ${S} stroke-width="1.1" stroke-dasharray="2.2 1.6" opacity="0.8"/>` +
      `<path d="M4.4 11.6 10.8 5.2" ${S} stroke-width="1.9"/><path d="M10 4.2l2.2-.6-.6 2.2z" ${F}/>` +
      `<path d="M4.2 8.8l3 3M3.4 12.6l1.2-1.2" ${S} stroke-width="1.5"/>`,
  ),
  defendRegion: svg(
    `<rect x="1.4" y="1.4" width="13.2" height="13.2" rx="2.2" ${S} stroke-width="1.1" stroke-dasharray="2.2 1.6" opacity="0.8"/>` +
      shield(8, 8, 3.3),
  ),
  conquer: svg(tower(8, 15, 7.5, 7.6) + `<path d="M8 7.4V1.4" ${S} stroke-width="1.1"/><path d="M8.5 1.4h4.4l-1.3 1.5 1.3 1.5H8.5z" ${F}/>`),
  chainConquest: svg(
    tower(3.6, 15, 4.6, 5) +
      tower(12.4, 7, 4.6, 5) +
      `<path d="M5.4 8.4C5.6 5 7.4 3.4 9.4 3" ${S} stroke-width="1.3" stroke-dasharray="1.2 1.5"/>` +
      `<path d="M9 1.4l2.2 1.6L9 4.6z" ${F}/>`,
  ),
  captureObjective: CAPTURE_ICON,
  siege: svg(
    tower(8, 11.4, 5, 6.4) +
      [0, 45, 90, 135, 180, 225, 270, 315]
        .map((a) => {
          const r = (a * Math.PI) / 180;
          return `<circle cx="${(8 + Math.cos(r) * 6.4).toFixed(2)}" cy="${(8.2 + Math.sin(r) * 6.4).toFixed(2)}" r="1.05" ${F}/>`;
        })
        .join(''),
  ),
  holdArea: svg(
    `<circle cx="8" cy="8.4" r="6.3" ${S} stroke-width="1.2" opacity="0.75"/>` +
      `<path d="M8 12.6C6.4 10.4 5.2 9 5.2 7.4a2.8 2.8 0 0 1 5.6 0c0 1.6-1.2 3-2.8 5.2z" ${F}/><circle cx="8" cy="7.4" r="1.1" fill="${CUT}"/>`,
  ),
  defendCity: svg(
    `<path d="M1 15v-4.2h1.8V9.6h1.8v1.2h1.6V9.6H8v1.2h1.8V9.6h1.6v1.2h1.8V9.6H15V15z" ${F} opacity="0.75"/>` + shield(8, 5.6, 3.4),
  ),
  digIn: DIG_ICON,
  frontLine: svg(
    `<rect x="1.2" y="5.6" width="13.6" height="2.8" rx="0.8" ${F}/>` + `<path d="M2.8 9.6v3.6M6.2 9.6v3.6M9.8 9.6v3.6M13.2 9.6v3.6" ${S} stroke-width="1.5"/>`,
  ),
  frontLinePush: svg(
    `<rect x="1.2" y="10.2" width="13.6" height="2.8" rx="0.8" ${F}/>` + `<path d="M4 7.6 8 3.4l4 4.2" ${S} stroke-width="2.2"/>`,
  ),
  patrol: svg(
    `<circle cx="2.6" cy="12.6" r="1.6" ${F}/>` +
      `<path d="M3.6 10.6C4.6 4.6 11.4 4.6 12.4 10" ${S} stroke-width="1.5" stroke-dasharray="2 1.6"/>` +
      `<path d="M10.2 9.6l2.4 3.4 2.2-3.6z" ${F}/>`,
  ),
  raid: svg(
    `<path d="M3.4 14.6 8.4 8.4" ${S} stroke-width="2.2"/>` +
      `<path d="M10.6 1.2c.4 2-2.4 2.8-2.4 5.2a2.6 2.6 0 0 0 5.2.4c.2-1.4-.6-2-.6-3 0 0-.8.8-1.2.6.4-1.2-.2-2.6-1-3.2z" ${F}/>`,
  ),
  escort: svg(
    shield(5.2, 7.4, 3.6) +
      `<circle cx="12" cy="11.4" r="3" ${S} stroke-width="1.3"/>` +
      `<path d="M12 8.4v6M9 11.4h6" ${S} stroke-width="0.9"/>`,
  ),
  retreat: RETREAT_ICON,
  autoScout: AUTO_SCOUT_ICON,
};
/** Order menu buttons and army chip states: orders/<key>.png (Idle is orders/none.png). */
export const ORDER_ICONS: Record<OrderIconKey, string> = painted('orders', ORDER_SVGS);

/**
 * Play-test round 10: the army panel splits the orders. Every army's orders (row 1 hold and Retreat,
 * row 2 move and attack) always show; the general's orders show in their own group only while the
 * army has a general. Missing entries go at the end.
 */
export const ARMY_ORDER_ROWS: readonly (readonly OrderIconKey[])[] = [
  ['none', 'holdArea', 'defendCity', 'defendRegion', 'digIn', 'retreat'],
  ['attackRegion', 'raid', 'captureObjective', 'patrol', 'escort', 'autoScout'],
];
export const GENERAL_ORDER_ROWS: readonly (readonly OrderIconKey[])[] = [
  ['conquer', 'chainConquest', 'siege'],
  ['frontLine', 'frontLinePush'],
];
/** Send All (every order in one menu): the army rows, the general orders at the end of each. */
export const ORDER_ROWS: readonly (readonly OrderIconKey[])[] = ARMY_ORDER_ROWS.map((row, i) => [...row, ...(GENERAL_ORDER_ROWS[i] ?? [])]);

const STANCE_SVGS: Record<Stance, string> = {
  aggressive: svg(
    `<path d="M5.2 10.8 13.4 2.6" ${S} stroke-width="1.9"/><path d="M12.4 2.2l2-.6-.6 2z" ${F}/>` +
      `<path d="M4.4 8.2l3.4 3.4M3.6 12.4l1.4-1.4" ${S} stroke-width="1.5"/>` +
      `<path d="M1.4 6.4h3M1.4 9h1.6" ${S} stroke-width="1.1" opacity="0.7"/>`,
  ),
  defensive: svg(
    `<path d="M8 1.4l5.6 2v4.2c0 3.4-2.4 5.6-5.6 7-3.2-1.4-5.6-3.6-5.6-7V3.4z" ${F}/>` + `<path d="M8 3.4v9.4" stroke="${CUT}" stroke-width="1.1"/>`,
  ),
  standGround: svg(
    `<path d="M8 13V3.6" ${S} stroke-width="1.5"/><path d="M8 0.8l1.8 3.4H6.2z" ${F}/>` +
      `<rect x="1.4" y="13" width="13.2" height="2" rx="0.6" ${F}/>` +
      `<path d="M4.2 11.8 5.6 9.8M11.8 11.8l-1.4-2" ${S} stroke-width="1.2"/>`,
  ),
  skirmish: svg(
    `<path d="M2.6 7.2C4 3 12 3 13.4 7.2" ${S} stroke-width="1.5"/><path d="M2.6 7.2h10.8" ${S} stroke-width="0.8" opacity="0.7"/>` +
      `<path d="M3.4 11.8h9.2" ${S} stroke-width="1.4"/><path d="M1.2 11.8l2.6-2v4zM14.8 11.8l-2.6-2v4z" ${F}/>`,
  ),
  holdFire: svg(
    `<path d="M4.4 2.2C10 3.6 10 12.4 4.4 13.8" ${S} stroke-width="1.5"/><path d="M4.4 2.2v11.6" ${S} stroke-width="0.8" opacity="0.7"/>` +
      `<path d="M2 14 14 2" ${S} stroke-width="1.9"/>`,
  ),
};

export const STANCE_ICONS: Record<Stance, string> = painted('stances', STANCE_SVGS);

const DOCTRINE_SVGS: Record<Doctrine, string> = {
  bold: svg(`<path d="M2.4 3.2 7 8l-4.6 4.8M8.4 3.2 13 8l-4.6 4.8" ${S} stroke-width="2.3"/>`),
  methodical: svg(
    `<rect x="1.6" y="9.4" width="6" height="5" rx="0.6" ${F}/><rect x="8.4" y="9.4" width="6" height="5" rx="0.6" ${F}/>` +
      `<rect x="5" y="3.6" width="6" height="5" rx="0.6" ${F}/>`,
  ),
  raider: svg(`<path d="M9.6 1 3.4 9h4l-1.2 6 6.4-8.4h-4z" ${F}/>`),
};

export const DOCTRINE_ICONS: Record<Doctrine, string> = painted('doctrines', DOCTRINE_SVGS);

const SKILL_SVGS: Record<GeneralSkill, string> = {
  rally: svg(
    `<path d="M1.6 9.6c3.6 0 7.4-2.6 10.6-6.2l1.6 9.6c-3.6-1.8-7.6-2-12.2-1.4z" ${F}/>` +
      `<path d="M3.6 11.8l.8 2.6" ${S} stroke-width="1.4"/>`,
  ),
  inspire: svg(
    `<circle cx="8" cy="8" r="3.2" ${F}/>` +
      `<path d="M8 1.2v2M8 12.8v2M1.2 8h2M12.8 8h2M3.2 3.2l1.4 1.4M11.4 11.4l1.4 1.4M3.2 12.8l1.4-1.4M11.4 4.6l1.4-1.4" ${S} stroke-width="1.4"/>`,
  ),
  forcedMarch: svg(
    `<path d="M7.2 1.8h4v7.4l3.4 2.2c.4.4.4 1.4.4 2.4H6.4c-.6 0-.8-.4-.8-1V9.2c.8 0 1.6-.6 1.6-1.6z" ${F}/>` +
      `<path d="M1 7h3.2M1.6 10h2.6M1 13h3.4" ${S} stroke-width="1.2" opacity="0.8"/>`,
  ),
  // Play-test round 5: a tent with a pennant over a small fire.
  siegeCamp: svg(
    `<path d="M1 13.6 6.6 4.2l5.6 9.4z" ${F}/>` +
      `<path d="M6.6 4.2V1.2l3.2 1.1-3.2 1.1" ${S} stroke-width="1.1"/>` +
      `<path d="M12.6 13.6c-.6-1.2.2-1.8.9-2.8.4 1 1.6 1.5 1 2.8z" ${F}/>`,
  ),
  // Play-test round 10b (Japan): a raised war fan over three gun barrels, a flash at each muzzle.
  nagashino: svg(
    `<path d="M8 1.2 4.4 6.4h7.2z" ${F}/>` +
      `<path d="M8 6.4v2.2M2 11.2h9M2 13.2h9M2 9.2h9" ${S} stroke-width="1.3"/>` +
      `<circle cx="13" cy="9.2" r="1" ${F}/><circle cx="13" cy="11.2" r="1" ${F}/><circle cx="13" cy="13.2" r="1" ${F}/>`,
  ),
};
export const SKILL_ICONS: Record<GeneralSkill, string> = painted('skills', SKILL_SVGS);
/** The Siege Camp button while the camp stands (it reads Strike Camp): skills/strikeCamp.png, else the camp. */
export const STRIKE_CAMP_ICON = iconOr('skills', 'strikeCamp', SKILL_ICONS.siegeCamp);

export const TRACK_ICONS: Record<TechTrack, string> = {
  military: iconOr('tracks', 'military', KILLS_ICON),
  civic: iconOr('tracks', 'civic', POP_ICON),
  commerce: iconOr('tracks', 'commerce', resourceIcon('wealth')),
  science: iconOr('tracks', 'science', resourceIcon('knowledge')),
};

/** A target with an arrow in it: Ballistics. */
const TARGET_ICON = svg(
  `<circle cx="8" cy="8" r="6" ${S} stroke-width="1.4"/><circle cx="8" cy="8" r="2.6" ${S} stroke-width="1.4"/>` +
    `<path d="M8 8l6.2-6.2" ${S} stroke-width="1.5"/><path d="M12 1.4h2.6V4" ${S} stroke-width="1.3"/>`,
);
/** A relic on its stand: Reliquary. */
const RELIC_ICON = svg(`<path d="M8 1.2 11.6 5.4 8 10.2 4.4 5.4Z M6.6 10.8H9.4V12.6H11.6V14.8H4.4V12.6H6.6Z" ${F}/>`);

/** Army flag with a plus: Reinforce. */
export const REINFORCE_ICON = iconOr('commands', 'reinforce', svg(FLAG + `<path d="M11.6 9.4v5.2M9 12h5.2" ${S} stroke-width="1.7"/>`));
/** Army flag with an arrow leaving it: Leave Army. */
export const LEAVE_ICON = iconOr('commands', 'leaveArmy', svg(FLAG + `<path d="M7.6 12h5.4" ${S} stroke-width="1.6"/><path d="M12.2 9.6l2.8 2.4-2.8 2.4z" ${F}/>`));
/** Army flag with an arrow coming in to the pole: Add to army (play-test round 10; painted file commands/joinArmy.png when there is one). */
export const JOIN_ICON = iconOr('commands', 'joinArmy', svg(FLAG + `<path d="M8.4 12h6.2" ${S} stroke-width="1.6"/><path d="M8.2 9.6l-2.8 2.4 2.8 2.4z" ${F}/>`));
/** Army flag struck through: Disband. */
export const DISBAND_ICON = iconOr('commands', 'disband', svg(FLAG + `<path d="M9.2 9.6l4.6 4.6M13.8 9.6l-4.6 4.6" ${S} stroke-width="1.7"/>`));
export const STOP_ICON = iconOr('commands', 'stop', svg(`<rect x="3.4" y="3.4" width="9.2" height="9.2" rx="1.6" ${F}/>`));
/** Hammer over a brick: Build. */
export const BUILD_ICON = iconOr('commands', 'build', svg(
  `<rect x="1.4" y="11.2" width="8" height="3.6" rx="0.5" ${F} opacity="0.7"/>` +
    `<path d="M10.2 5.8 5 11" ${S} stroke-width="1.8"/><path d="M7.6 3l3-2.2 4.6 4.6-2.2 3z" ${F}/>`,
));
const dots = (gap: number): string => {
  let body = '';
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) body += `<circle cx="${8 + i * gap}" cy="${8 + j * gap}" r="1.35" ${F}/>`;
  return svg(body);
};
export const FORM_TIGHT_ICON = iconOr('formations', 'tight', dots(3));
export const FORM_LOOSE_ICON = iconOr('formations', 'loose', dots(5.4));
/** Arrow with speed lines: a charging squad. */
export const CHARGE_ICON = monoOr('states', 'charging', svg(
  `<path d="M5.6 8h7" ${S} stroke-width="1.9"/><path d="M11.2 4.4 15 8l-3.8 3.6z" ${F}/>` + `<path d="M1 5h3.2M1 11h3.2M2 8h1.6" ${S} stroke-width="1.3"/>`,
));
/** An engaged squad's tile state: states/engaged.png, else the crossed swords of the kills count. */
export const ENGAGED_ICON = monoOr('states', 'engaged', KILLS_ICON);
/** A retreating squad's tile state: states/retreating.png, else the Retreat order icon. */
export const RETREATING_ICON = monoOr('states', 'retreating', RETREAT_ICON);
/** An out of supply squad's tile state (round 10b): states/noSupply.png, else a struck-through cart wheel. */
export const NO_SUPPLY_ICON = monoOr('states', 'noSupply', svg(
  `<circle cx="8" cy="8" r="5.6" ${S} stroke-width="1.5"/><circle cx="8" cy="8" r="1.3" ${F}/>` +
    `<path d="M8 2.4v11.2M2.4 8h11.2" ${S} stroke-width="1.1"/><path d="M2 14 14 2" ${S} stroke-width="1.9"/>`,
));
/** Three steps with an up arrow: advance to the next age. */
export const AGE_UP_ICON = svg(
  `<path d="M1.4 15v-3.4h4.2V8.2h4.2V4.8H14V15z" ${F} opacity="0.85"/>` + `<path d="M4.6 7.6V2" ${S} stroke-width="1.5"/><path d="M2.4 3.4 4.6 1l2.2 2.4z" ${F}/>`,
);

/**
 * A civil squad's job (jobLabel) as a tile icon. Idle shows states/idle.png when it exists (no SVG fallback:
 * the tile also gets a yellow edge).
 */
export const JOB_ICONS: Record<string, string> = {
  Idle: monoOr('states', 'idle', ''),
  Farming: BUILDING_ICONS.farm,
  Woodcutting: BUILDING_ICONS.woodcutter,
  Mining: BUILDING_ICONS.mine,
  Studying: BUILDING_ICONS.university,
  Building: BUILD_ICON,
  Repairing: BUILD_ICON,
  Trading: BUILDING_ICONS.market,
  'Trading with ally': BUILDING_ICONS.market,
  'Trading rare goods': RARE_ICON,
  Working: WORKER_ICON,
  Moving: SEND_ICON,
  Scouting: AUTO_SCOUT_ICON,
};

/** Library upgrades, Temple techs and gather upgrade steps (data/techs.ts) by tech id. */
const TECH_SVGS: Readonly<Record<string, string>> = {
  wheelbarrow: BUILDING_ICONS.farm,
  masonry: BUILDING_ICONS.wall,
  husbandry: BUILDING_ICONS.stable,
  herbal_medicine: HEAL_ICON,
  shaft_mining: BUILDING_ICONS.mine,
  architecture: BUILD_ICON,
  ballistics: TARGET_ICON,
  guilds: BUILDING_ICONS.market,
  conscription: BUILDING_ICONS.barracks,
  hoardings: BUILDING_ICONS.tower,
  sanitation: POP_ICON,
  fervor: SEND_ICON,
  illumination: HEAL_ICON,
  benediction: WORKER_ICON,
  theocracy: BUILDING_ICONS.temple,
  reliquary: RELIC_ICON,
  woodcutter_1: BUILDING_ICONS.woodcutter,
  woodcutter_2: BUILDING_ICONS.woodcutter,
  woodcutter_3: BUILDING_ICONS.woodcutter,
  mine_1: BUILDING_ICONS.mine,
  mine_2: BUILDING_ICONS.mine,
  mine_3: BUILDING_ICONS.mine,
  farm_1: BUILDING_ICONS.farm,
  farm_2: BUILDING_ICONS.farm,
  farm_3: BUILDING_ICONS.farm,
  // Forge tiers (play-test round 10b): the Forge until their paintings come (techs/<id>.png).
  bronze_edges: BUILDING_ICONS.forge,
  iron_weapons: BUILDING_ICONS.forge,
  steel_weapons: BUILDING_ICONS.forge,
  padded_coats: BUILDING_ICONS.forge,
  mail: BUILDING_ICONS.forge,
  plate: BUILDING_ICONS.forge,
  fletching: TARGET_ICON,
  bodkin_points: TARGET_ICON,
  paper_cartridges: TARGET_ICON,
  flintlocks: TARGET_ICON,
  horseshoes: BUILDING_ICONS.stable,
  barding: BUILDING_ICONS.stable,
  couched_lances: BUILDING_ICONS.stable,
  plug_bayonets: BUILDING_ICONS.barracks,
};
/** TECH_SVGS with the painted icon (techs/<id>.png) in place of the SVG where there is one. */
export const TECH_ICONS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(TECH_SVGS).map(([id, svg]) => [id, iconOr('techs', id, svg)]),
);

/** A research tile's icon: the painted level icon of a track tech (techs/civic_2.png), else `fallback`. */
export function techIcon(id: string, fallback: string): string {
  return iconOr('techs', id, fallback);
}


/** A hero's war cry (play-test round 4): a sword raised in a burst. */
export const HERO_CRY_ICON = svg(
  `<path d="M8 1.2l1.2 1.6v7.6H6.8V2.8z" ${F}/>` +
    `<path d="M4.8 10.8h6.4M8 11v3.4" ${S} stroke-width="1.4"/>` +
    `<path d="M2 4.4l2 1.2M14 4.4l-2 1.2M1.6 8.6h2.2M14.4 8.6h-2.2" ${S} stroke-width="1.2"/>`,
);

/** The war cry of a hero unit type (jp_yoshitsune): its own painted cry (cries/<hero>.png), else the shared sword. */
export function heroCryIcon(heroType: string): string {
  return iconOr('cries', heroType, HERO_CRY_ICON);
}

/** Japan's bamboo fences (round 10b) until fieldworks/umadome.png is painted: posts, rails and canes. */
const UMADOME_SVG = svg(
  '<path d="M3 14V3M13 14V3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
    '<path d="M3 5.6 13 4.4M3 10.4 13 9.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>' +
    '<path d="M5.5 14V4.6M8 14V4.4M10.5 14V4.2" stroke="currentColor" stroke-width="1" opacity="0.6"/>',
);

/** A field work kind (fieldworks/<kind>.png), or '' when there is no file (field works had no icon before). */
export function fieldworkIcon(kind: FieldworkKind): string {
  return iconOr('fieldworks', kind, kind === 'umadome' ? UMADOME_SVG : '');
}

