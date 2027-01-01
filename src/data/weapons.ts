// Weapon data for combat (GDD sections 9.4 to 9.8, docs/TECH.md section 15).
// Times are real seconds. Ranges are already scaled by DIST_SCALE (map meters).

import type { WallMaterial } from './forts';

export type ArmorClass = 'none' | 'light' | 'medium' | 'heavy';
export type ShieldSize = 'none' | 'small' | 'large';

export type MeleeWeaponId =
  | 'yari'
  | 'spear'
  | 'naginata'
  | 'bill'
  | 'sword'
  | 'katana'
  | 'scimitar'
  | 'lance'
  | 'tusks'
  | 'sidearm'
  | 'bayonet'
  // Milestone 4.
  | 'pike'
  | 'axe'
  | 'khopesh'
  /** A battering ram: hits structures only (TECH 23). */
  | 'ram'
  /** Guard animals (play-test round 5): a war dog's bite and a lion's claws and jaws. They cannot hurt walls. */
  | 'bite'
  | 'claw'
  /** Rome (play-test round 8): the short stabbing sword of the legions, fast and close behind the scutum. */
  | 'gladius';

export interface MeleeWeaponDef {
  id: MeleeWeaponId;
  /** Reach from the soldier's centre in meters. Longer reach strikes first in a duel. */
  reach: number;
  /** Seconds between swings: a random value in [min, max] each swing. */
  swingMin: number;
  swingMax: number;
  /**
   * Play-test round 13: HP a landed blow takes off the target squad's pool before counters, armour,
   * shield and flank or rear bonus (combat/tables.ts meleeDamage). A man on foot is 100 HP (data/counters.ts).
   */
  damage: number;
  /** 0 to 1: how well it beats armour. */
  pierce: number;
  /** Braced against a cavalry charge, this weapon stops horses (GDD 9.5). 0 none to 1 full. */
  brace: number;
  /**
   * Integrity a landed blow takes off a structure (TECH 23). Soldiers can only hack at wooden pieces
   * and gates; a ram breaks any gate or wall.
   */
  structure: number;
}

export const MELEE: Record<MeleeWeaponId, MeleeWeaponDef> = {
  yari: { id: 'yari', reach: 2.4, swingMin: 1.8, swingMax: 2.6, damage: 20, pierce: 0.35, brace: 1, structure: 1 },
  spear: { id: 'spear', reach: 1.9, swingMin: 1.6, swingMax: 2.4, damage: 20, pierce: 0.35, brace: 0.9, structure: 1 },
  naginata: { id: 'naginata', reach: 1.9, swingMin: 1.8, swingMax: 2.6, damage: 24, pierce: 0.3, brace: 0.5, structure: 3 },
  bill: { id: 'bill', reach: 2.0, swingMin: 2.0, swingMax: 2.8, damage: 24, pierce: 0.45, brace: 0.7, structure: 3 },
  sword: { id: 'sword', reach: 1.15, swingMin: 1.5, swingMax: 2.3, damage: 22, pierce: 0.25, brace: 0, structure: 2 },
  katana: { id: 'katana', reach: 1.2, swingMin: 1.4, swingMax: 2.1, damage: 24, pierce: 0.25, brace: 0, structure: 2 },
  scimitar: { id: 'scimitar', reach: 1.3, swingMin: 1.4, swingMax: 2.2, damage: 22, pierce: 0.2, brace: 0, structure: 2 },
  lance: { id: 'lance', reach: 2.8, swingMin: 1.8, swingMax: 2.6, damage: 26, pierce: 0.5, brace: 0, structure: 1 },
  tusks: { id: 'tusks', reach: 3.2, swingMin: 1.8, swingMax: 2.6, damage: 80, pierce: 0.65, brace: 0, structure: 4 },
  pike: { id: 'pike', reach: 3.2, swingMin: 2.2, swingMax: 3.0, damage: 20, pierce: 0.4, brace: 1, structure: 1 },
  axe: { id: 'axe', reach: 1.4, swingMin: 1.8, swingMax: 2.6, damage: 26, pierce: 0.5, brace: 0, structure: 5 },
  khopesh: { id: 'khopesh', reach: 1.1, swingMin: 1.4, swingMax: 2.2, damage: 22, pierce: 0.3, brace: 0, structure: 2 },
  // Play-test round 13 (conquer): 350 a blow (was 140), so a ram breaks a 1400 stone gate in about 20 s.
  ram: { id: 'ram', reach: 2.6, swingMin: 4.0, swingMax: 5.0, damage: 10, pierce: 0.6, brace: 0, structure: 350 },
  bayonet: { id: 'bayonet', reach: 1.7, swingMin: 1.65, swingMax: 2.25, damage: 19, pierce: 0.28, brace: 0, structure: 1 },
  sidearm: { id: 'sidearm', reach: 0.9, swingMin: 1.6, swingMax: 2.4, damage: 12, pierce: 0.1, brace: 0, structure: 1 },
  // Fast and light: good against unarmoured archers and loose men, poor against armour (low pierce).
  bite: { id: 'bite', reach: 1.25, swingMin: 0.8, swingMax: 1.15, damage: 32, pierce: 0.1, brace: 0, structure: 0 },
  // A pounce can fell a light soldier outright. Shields and armour still soak damage.
  claw: { id: 'claw', reach: 1.85, swingMin: 0.75, swingMax: 1.1, damage: 110, pierce: 0.3, brace: 0, structure: 0 },
  gladius: { id: 'gladius', reach: 1.0, swingMin: 1.3, swingMax: 2.0, damage: 24, pierce: 0.3, brace: 0, structure: 2 },
};

export type RangedWeaponId =
  | 'yumi'
  | 'longbow'
  | 'repeater'
  | 'composite'
  | 'horsebow'
  | 'matchlock'
  | 'musket'
  | 'cannon'
  // Milestone 4.
  | 'shortbow'
  | 'sling'
  | 'firepot'
  | 'great_crossbow'
  | 'stone_thrower'
  | 'trebuchet'
  | 'warwolf'
  | 'bombard'
  /** Arrows shot from towers, Town Halls and forts (TECH 23). */
  | 'tower_bow'
  /** Guns shot from loopholes of gun towers (TECH 23): the musket's ball with the old round 8 numbers. */
  | 'tower_gun'
  /** Rome (play-test round 8): light throwing javelins of the velites. Flies as an arrow (an arc, sticks). */
  | 'javelin';

/**
 * 'sling': a small stone. 'firepot': a clay pot of fire that bursts in an area. 'bolt': a great crossbow
 * bolt, nearly flat, that can go through 2 men. 'stone': a siege stone in a high arc that smashes an area.
 */
export type ProjectileKind = 'arrow' | 'bullet' | 'roundshot' | 'sling' | 'firepot' | 'bolt' | 'stone';

export interface RangedWeaponDef {
  id: RangedWeaponId;
  projectile: ProjectileKind;
  /** Seconds to reload between shots: a random value in [min, max] (GDD 9.4). */
  reloadMin: number;
  reloadMax: number;
  /** Longest range in map meters (already scaled). */
  range: number;
  /** Chance to hit a man-sized target at point blank; it falls off with range. */
  accuracy: number;
  /**
   * Share of `accuracy` lost at full range, when it differs from the common FALLOFF (combat/constants.ts,
   * 0.46). Play-test round 16b: hand guns lose far more (deadly up close, fair at full range).
   */
  falloff?: number;
  /** Launch speed in m/s. Arrows fly in arcs; bullets and shot nearly flat. */
  speed: number;
  /**
   * Play-test round 13: HP a hit takes off the target squad's pool before counters, armour and shield
   * (combat/tables.ts shotOn). Fire pots and siege stones: HP per man in the splash, at its centre.
   */
  damage: number;
  /** Round 13: unused by the squad hit path (siege splinters still read it). Of the hits that get past shield and armour: share that kill (the rest wound). */
  killShare: number;
  /** 0 to 1: how well it beats armour and shields. */
  pierce: number;
  /** Fires in volleys by rank (gunpowder infantry). */
  volley: boolean;
  /** Seconds to set up before the first shot after moving (cannons unlimber, GDD 9.3). */
  setup: number;
  /** Cannons only: inside this range they fire canister (a cone) instead of round shot. */
  canisterRange: number;
  /** Integrity a hit takes off a structure (TECH 23); 0 = cannot hurt walls. */
  structure: number;
  /**
   * Round 10b (B2): integrity a hit takes off a building that is not a wall piece (Town Halls, forts,
   * houses), when it differs from `structure`. Walls, gates and towers keep `structure`.
   */
  buildings?: number;
  /** Area hit around the impact point (m); 0 = one target. Fire pots and siege stones. */
  splash: number;
}

/**
 * Ranges (play-test round 8) follow Rise of Nations ratios (docs/feedback8-notes.md, combat-balance):
 * a foot bow shoots about 0.9 of infantry sight (45 m), slings and javelins about 0.65 of a bow, horse
 * bows 0.8; towers and wall men a little past field bows (height); stone engines and guns 1.35 to 1.8
 * times a tower's reach, so a siege still works from outside the arrows.
 */
export const RANGED: Record<RangedWeaponId, RangedWeaponDef> = {
  yumi: { id: 'yumi', projectile: 'arrow', reloadMin: 6, reloadMax: 9, range: 40, accuracy: 0.65, damage: 58, speed: 55, killShare: 0.41, pierce: 0.2, volley: false, setup: 0, canisterRange: 0, structure: 0, splash: 0 },
  longbow: { id: 'longbow', projectile: 'arrow', reloadMin: 6, reloadMax: 9, range: 44, accuracy: 0.66, damage: 60, speed: 58, killShare: 0.41, pierce: 0.35, volley: false, setup: 0, canisterRange: 0, structure: 0, splash: 0 },
  repeater: { id: 'repeater', projectile: 'arrow', reloadMin: 2.4, reloadMax: 3.8, range: 32, accuracy: 0.61, damage: 36, speed: 51, killShare: 0.37, pierce: 0.13, volley: false, setup: 0, canisterRange: 0, structure: 0, splash: 0 },
  composite: { id: 'composite', projectile: 'arrow', reloadMin: 5.5, reloadMax: 8.5, range: 41, accuracy: 0.65, damage: 58, speed: 56, killShare: 0.41, pierce: 0.25, volley: false, setup: 0, canisterRange: 0, structure: 0, splash: 0 },
  horsebow: { id: 'horsebow', projectile: 'arrow', reloadMin: 4.5, reloadMax: 7, range: 33, accuracy: 0.6, damage: 48, speed: 52, killShare: 0.37, pierce: 0.2, volley: false, setup: 0, canisterRange: 0, structure: 0, splash: 0 },
  // Two hard volleys followed by a long, exposed reload. Bows still reach farther.
  matchlock: { id: 'matchlock', projectile: 'bullet', reloadMin: 12.5, reloadMax: 13.5, range: 39, accuracy: 0.90, falloff: 0.60, damage: 115, speed: 300, killShare: 0.78, pierce: 0.9, volley: true, setup: 0, canisterRange: 0, structure: 0, splash: 0 },
  musket: { id: 'musket', projectile: 'bullet', reloadMin: 12, reloadMax: 13, range: 39, accuracy: 0.93, falloff: 0.60, damage: 115, speed: 300, killShare: 0.78, pierce: 0.9, volley: true, setup: 0, canisterRange: 0, structure: 0, splash: 0 },
  // Shorter field and siege gun reach, still outside the tower line at their usual 85% stand.
  // Keep about 0.7 s of visible flight at full range. Tower batteries use their own profile in forts.ts.
  cannon: { id: 'cannon', projectile: 'roundshot', reloadMin: 30, reloadMax: 38, range: 70, accuracy: 0.75, damage: 200, speed: 100, killShare: 0.9, pierce: 1, volley: false, setup: 4, canisterRange: 34, structure: 625, splash: 0 },
  shortbow: { id: 'shortbow', projectile: 'arrow', reloadMin: 5, reloadMax: 8, range: 34, accuracy: 0.62, damage: 54, speed: 50, killShare: 0.37, pierce: 0.15, volley: false, setup: 0, canisterRange: 0, structure: 0, splash: 0 },
  sling: { id: 'sling', projectile: 'sling', reloadMin: 4, reloadMax: 6, range: 27, accuracy: 0.6, damage: 46, speed: 45, killShare: 0.28, pierce: 0.15, volley: false, setup: 0, canisterRange: 0, structure: 0, splash: 0 },
  firepot: { id: 'firepot', projectile: 'firepot', reloadMin: 8, reloadMax: 12, range: 20, accuracy: 0.6, damage: 35, speed: 18, killShare: 0.46, pierce: 0.3, volley: false, setup: 0, canisterRange: 0, structure: 4, splash: 2.5 },
  great_crossbow: { id: 'great_crossbow', projectile: 'bolt', reloadMin: 14, reloadMax: 18, range: 64, accuracy: 0.6, damage: 120, speed: 90, killShare: 0.7, pierce: 0.8, volley: false, setup: 10, canisterRange: 0, structure: 15, splash: 0 },
  // Round 10b (B2): 250 on buildings (walls keep 90), so 2 engines break a Town Hall in about 200 s (was 600 s).
  // Play-test round 13 (conquer): stone engines break a 10 m stone piece in about 90 s each: the stone
  // thrower 320 a stone (was 90 on walls, 250 on buildings), the trebuchet 550 (was 220 and 400), the
  // Warwolf 1250 (was 500); one figure for every structure now.
  stone_thrower: { id: 'stone_thrower', projectile: 'stone', reloadMin: 18, reloadMax: 24, range: 72, accuracy: 0.5, damage: 60, speed: 45, killShare: 0.8, pierce: 1, volley: false, setup: 20, canisterRange: 0, structure: 320, splash: 2 },
  trebuchet: { id: 'trebuchet', projectile: 'stone', reloadMin: 28, reloadMax: 36, range: 77, accuracy: 0.5, damage: 75, speed: 55, killShare: 0.8, pierce: 1, volley: false, setup: 40, canisterRange: 0, structure: 550, splash: 3 },
  warwolf: { id: 'warwolf', projectile: 'stone', reloadMin: 50, reloadMax: 60, range: 84, accuracy: 0.5, damage: 100, speed: 60, killShare: 0.85, pierce: 1, volley: false, setup: 60, canisterRange: 0, structure: 1250, splash: 4 },
  // A bombard hits a wall twice as hard as a field gun, at slightly closer range.
  bombard: { id: 'bombard', projectile: 'roundshot', reloadMin: 40, reloadMax: 50, range: 66, accuracy: 0.6, damage: 215, speed: 90, killShare: 0.75, pierce: 1, volley: false, setup: 5, canisterRange: 0, structure: 1250, splash: 0 },
  // Javelin (RoN javelineers 6 tiles to a bow's 10): short, slow to throw again, but it hits hard.
  javelin: { id: 'javelin', projectile: 'arrow', reloadMin: 6, reloadMax: 9, range: 24, accuracy: 0.62, damage: 80, speed: 28, killShare: 0.5, pierce: 0.4, volley: false, setup: 0, canisterRange: 0, structure: 0, splash: 0 },
  tower_bow: { id: 'tower_bow', projectile: 'arrow', reloadMin: 4, reloadMax: 6, range: 48, accuracy: 0.45, damage: 45, speed: 55, killShare: 0.45, pierce: 0.3, volley: false, setup: 0, canisterRange: 0, structure: 0, splash: 0 },
  // Fort guns keep a heavier ball against an assault. STRUCTURE_FIRE sets their rate.
  tower_gun: { id: 'tower_gun', projectile: 'bullet', reloadMin: 26, reloadMax: 40, range: 38, accuracy: 0.55, damage: 130, speed: 300, killShare: 0.85, pierce: 0.65, volley: false, setup: 0, canisterRange: 0, structure: 0, splash: 0 },
};

/** Armour deflect chance of a melee blow before pierce (GDD 9.7). Effective = base x (1 - pierce). */
export const ARMOR_DEFLECT: Record<ArmorClass, number> = { none: 0, light: 0.15, medium: 0.35, heavy: 0.6 };

/**
 * Armour deflect chance of a missile before pierce (play-test round 8): mail and plate turn arrows and
 * sling stones far better than blows. Effective = base x (1 - pierce), so bullets (pierce 0.65) mostly
 * go through.
 */
export const ARMOR_RANGED: Record<ArmorClass, number> = { none: 0, light: 0.2, medium: 0.45, heavy: 0.7 };

/** Melee: shield block chance of a landed blow from the front arc, before pierce. */
export const SHIELD_BLOCK: Record<ShieldSize, number> = { none: 0, small: 0.3, large: 0.55 };

/**
 * Ranged (play-test round 8): chance a shield stops a missile that would hit its man, by where the
 * shot comes from. `front`: within SHIELD_ARC of his facing; `flank`: within SHIELD_FLANK_ARC (only a
 * large shield covers some of it); `wall` and `wallFlank`: the same arcs for a man in a shield wall (a
 * standing, formed squad with large shields that is not in a melee). No shield, no block; nothing from
 * behind. Times SHIELD_KIND for the missile and (1 - SHIELD_PIERCE x pierce).
 */
export const SHIELD_RANGED: Readonly<Record<'front' | 'flank' | 'wall' | 'wallFlank', Readonly<Record<ShieldSize, number>>>> = {
  front: { none: 0, small: 0.4, large: 0.8 },
  flank: { none: 0, small: 0, large: 0.3 },
  wall: { none: 0, small: 0.4, large: 0.94 },
  wallFlank: { none: 0, small: 0, large: 0.45 },
};

/** Share of a shield's block that holds against each missile: bullets mostly go through, bolts partly. */
export const SHIELD_KIND: Readonly<Record<ProjectileKind, number>> = {
  arrow: 1,
  sling: 1,
  bolt: 0.5,
  bullet: 0.15,
  roundshot: 0,
  firepot: 0,
  stone: 0,
};

/** Pierce takes this share of itself off a shield's block against missiles. */
export const SHIELD_PIERCE = 0.3;

/**
 * Torches (play-test round 2, docs/TECH.md section 33.x): foot soldiers and cavalry with a building
 * target throw a burning torch at it every few seconds from within `range` of its footprint. A torch
 * that lands does `damage` x the material's `direct` share and adds `fireAdd` to the building's fire
 * (0 to 1). Fire burns `burn[material]` of the building's maximum integrity per second at full fire
 * (less with less fire), and goes out by itself at `decay` per second, faster with the owner's
 * builders at work on it. Normal buildings burn as wood; Town Halls, forts and wonders as stone;
 * gates at least at `gateWood` of the wood rate. Sites burn as wood, times `siteMult`.
 * Including sapping, a squad of 16 takes about 11 s to open a wooden wall, 30 s for stone and
 * a minute to bring down a stone tower (tests/sim/torches.test.ts).
 */
export const TORCH = {
  /** Most distance from a soldier to the footprint for a throw (m). */
  range: 8,
  /** The squad's front stands this far from the footprint (m), well inside `range`. */
  standoff: 3,
  /** Seconds between a soldier's throws: a random value in [min, max]. */
  intervalMin: 3,
  intervalMax: 5,
  /** First throw after reaching range: a random delay in [min, max] (s), so a squad's torches stagger. */
  firstMin: 0.2,
  firstMax: 2.5,
  /** Length of the throw clip (s) and the time into it when the torch leaves the hand. */
  clip: 0.9,
  release: 0.35,
  /** Launch angle of the arc (radians above level) and the landing spread (m, standard deviation). */
  angle: 0.8,
  scatter: 0.8,
  /** A torch counts as landing on the building within this distance of its footprint (m). */
  landSlack: 0.8,
  /** Integrity a landing torch takes off a wooden building (times the material's `direct`). */
  damage: 3,
  /** Fire a landing torch adds (fire is 0 to 1). */
  fireAdd: 0.1,
  /** On ordinary buildings a blaze this strong sustains itself until brought below the threshold. */
  sustained: 0.7,
  /** Smaller fires and fires on defenses die down at this rate (full to out in 28 s). */
  decay: 1 / 28,
  /** Fire beaten down per builder-second, even while repairs are on hold. */
  douse: 0.5,
  /** Farmers pause harvesting to help once incoming torches stop for this many seconds. */
  farmDelay: 1.5,
  farmDouse: 0.2,
  /** Seconds between burn ticks (each one a 'fire' structure hit). */
  tick: 0.5,
  /** A site (scaffolding) burns as wood, this many times faster, and takes this many times the torch damage. */
  siteMult: 4,
  /** Gates (timber leaves) burn at least this share of the wood rate whatever their wall. */
  gateWood: 0.35,
  /** Share of a torch's damage each material takes. */
  direct: { wood: 1, earth: 0.4, mudbrick: 0.5, stone: 1 / 3, brick: 1 / 3, concrete: 0.15, sand: 0.2, hesco: 0.3 } as Readonly<Record<WallMaterial, number>>,
  /** Share of maximum integrity burnt per second at full fire, by material. */
  burn: { wood: 0.02, earth: 0.004, mudbrick: 0.006, stone: 0.0035, brick: 0.0035, concrete: 0.0015, sand: 0.002, hesco: 0.003 } as Readonly<Record<WallMaterial, number>>,
} as const;
