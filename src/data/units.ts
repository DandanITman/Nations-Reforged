// Unit types (GDD sections 5.4 to 5.7). Speeds are real meters per second (GDD 9.3).
// Ranges live in data/weapons.ts and are already scaled by DIST_SCALE.
// Milestone 1 had the Medieval infantry of each nation. Milestone 2 adds Medieval heavy cavalry,
// Gunpowder infantry and Gunpowder artillery so every combat system has a unit that uses it.

import { horizonUnits } from './horizonUnits';
import type { NationId, ExpansionId, HORIZON } from './nations';
import type { Cost } from './resources';
import type { ArmorClass, MeleeWeaponId, RangedWeaponId, ShieldSize } from './weapons';

export const DIST_SCALE = 0.4;

export type UnitLine =
  | 'spear'
  | 'shock'
  | 'archers'
  | 'gunpowder'
  | 'lightCav'
  | 'heavyCav'
  | 'siege'
  | 'artillery'
  | 'support';

/** Visual archetype key. render/units/visuals maps each one to a part list. */
export type VisualId = KitVisualId | `${typeof HORIZON[ExpansionId]['code']}_${string}`;
export type KitVisualId =
  | 'jp_yari_ashigaru'
  | 'jp_sohei'
  | 'jp_bushi_archer'
  | 'eg_fatimid_spear'
  | 'eg_fatimid_guard'
  | 'eg_fatimid_archer'
  | 'en_billman'
  | 'en_man_at_arms'
  | 'en_longbowman'
  | 'jp_mounted_samurai'
  | 'eg_mamluk_horse_archer'
  | 'en_knight'
  | 'jp_teppo_ashigaru'
  | 'eg_tufekci'
  | 'en_musketeer'
  | 'jp_gun_crew'
  | 'eg_gun_crew'
  | 'en_gun_crew'
  // Civil units (milestone 3).
  | 'jp_citizen'
  | 'eg_citizen'
  | 'en_citizen'
  | 'jp_scout'
  | 'eg_scout'
  | 'en_scout'
  | 'jp_supply'
  | 'eg_supply'
  | 'en_supply'
  | 'jp_merchant'
  | 'eg_merchant'
  | 'en_merchant'
  | 'jp_caravan'
  | 'eg_caravan'
  | 'en_caravan'
  | 'jp_scholar'
  | 'eg_scholar'
  | 'en_scholar'
  | 'jp_priest'
  | 'eg_priest'
  | 'en_priest'
  // Ancient to Gunpowder units (milestone 4). Each is named after its unit id.
  | 'jp_hoko_spear'
  | 'jp_sakimori_guard'
  | 'jp_nagae_pike'
  | 'jp_bronze_sword'
  | 'jp_tachi_warrior'
  | 'jp_samurai'
  | 'jp_yumi_hunter'
  | 'jp_yumi_archer'
  | 'jp_kofun_rider'
  | 'jp_bushi_horse_archer'
  | 'jp_kiba_raider'
  | 'jp_akazonae'
  | 'eg_menfat_spear'
  | 'eg_tower_shield'
  | 'eg_azab_pike'
  | 'eg_khopesh'
  | 'eg_medjay'
  | 'eg_mamluk_foot'
  | 'eg_nubian_bow'
  | 'eg_composite_archer'
  | 'eg_naffatun'
  | 'eg_war_chariot'
  | 'eg_heavy_chariot'
  | 'eg_bedouin_raider'
  | 'eg_bedouin_lancer'
  | 'eg_burji_mamluk'
  | 'en_briton_spear'
  | 'en_fyrd_spear'
  | 'en_pikeman'
  | 'en_briton_warband'
  | 'en_huscarl'
  | 'en_yeoman_guard'
  | 'en_briton_slinger'
  | 'en_saxon_archer'
  | 'en_tudor_longbow'
  | 'en_briton_chariot'
  | 'en_saxon_rider'
  | 'en_hobelar'
  | 'en_border_reiver'
  | 'en_ironsides'
  // Siege engine crews (milestone 4): rams, ladders, bolt throwers, stone throwers and trebuchets.
  // Bombards are served by the gun crews.
  | 'jp_engine_crew'
  | 'eg_engine_crew'
  | 'en_engine_crew'
  // Generals and engineers (milestone 5).
  | 'jp_general'
  | 'eg_general'
  | 'en_general'
  | 'jp_engineer'
  | 'eg_engineer'
  | 'en_engineer'
  // Heroes and elite squads (play-test round 4).
  | 'jp_hero'
  | 'eg_hero'
  | 'en_hero'
  | 'jp_shinobi'
  | 'eg_kushite_archer'
  | 'en_templar'
  // Rome (play-test round 8, docs/feedback8-notes.md roman-sim contract).
  | 'ro_hastatus'
  | 'ro_triarius'
  | 'ro_skoutatos'
  | 'ro_menavlatos'
  | 'ro_princeps'
  | 'ro_legionary'
  | 'ro_palatinus'
  | 'ro_varangian'
  | 'ro_veles'
  | 'ro_sagittarius'
  | 'ro_toxotes'
  | 'ro_handgunner'
  | 'ro_eques'
  | 'ro_engine_crew'
  | 'ro_gun_crew'
  | 'ro_general'
  | 'ro_engineer'
  | 'ro_hero'
  | 'ro_praetorian'
  | 'ro_citizen'
  | 'ro_scout'
  | 'ro_supply'
  | 'ro_merchant'
  | 'ro_caravan'
  | 'ro_scholar'
  | 'ro_priest'
  // Thieves' camps (play-test round 17, CAMP_UNITS).
  | 'thief_club'
  | 'thief_bow'
  | 'thief_rider'
  // Guard animals of a walled city (play-test round 5, sim/guards): drawn by render/units/beast, not as soldiers.
  | BeastVisual;

/** Guard animal visuals (play-test round 5): four-legged models with no rider (render/units/beast). */
export type BeastVisual = 'en_mastiff' | 'eg_lion' | 'jp_hound';

/**
 * Weapon family. Drives the carry pose and the combat clips in animation.
 * 'sling': a sling whirled overhead. 'throw': an overhand throw (fire pots, later grenades).
 * 'crew': a siege engine crew with empty hands (pushes, winches, loads; the engine is drawn apart).
 */
export type WeaponKind =
  | 'spear'
  | 'polearm'
  | 'sword'
  | 'bow'
  | 'gun'
  | 'lance'
  | 'rammer'
  | 'tool'
  | 'staff'
  | 'sling'
  | 'throw'
  | 'crew'
  /** A guard animal's jaws and claws (play-test round 5): no carry pose, render/units/beast plays the bite. */
  | 'bite';

/**
 * 'cart': the soldier drives a cart pulled by a mule or ox (caravans and supply wagons).
 * 'chariot': the soldier is the fighter on a two-wheeled chariot pulled by 2 horses, with a driver.
 * 'beast': the "soldier" is an animal itself (guard dogs and lions, play-test round 5), with no rider.
 */
export type MountKind = 'none' | 'horse' | 'cart' | 'chariot' | 'beast';

/**
 * Special military units (milestone 5): a general (one mounted officer: aura, skills, smart army
 * orders) or an engineer squad (digs in fast, disarms traps). Null for every other unit.
 */
export type UnitSpecial = 'general' | 'engineer' | 'hero' | null;

/**
 * Leads an army (play-test round 10): a general, and a hero (Caesar and the other famous leaders) too.
 * Either one is the army's general: the orders that need a general, the skills, the aura and the
 * testudo. A hero still fights in person when the player orders him (only a plain general leads from
 * behind on hand orders: generals/follow.ts, combat/targeting.ts).
 */
export const leadsArmies = (t: { readonly special: UnitSpecial }): boolean => t.special === 'general' || t.special === 'hero';

/**
 * What a unit is for. Military units fight; civil units work the economy (GDD 5.8). Guard animals
 * (play-test round 5, sim/guards) fight only on their city's leash: no army, capture, torches or pop.
 */
export type UnitRole = 'military' | 'citizen' | 'caravan' | 'merchant' | 'scholar' | 'supply' | 'scout' | 'priest' | 'guard';

/**
 * Crewed piece model (render/units/artillery): field guns (milestone 2) and siege engines (milestone 4).
 * A squad with a `gun` is a crew serving one piece; the sim keeps the piece's position and facing.
 */
export type GunId =
  | 'kunikuzushi'
  | 'culverin'
  | 'saker'
  // Siege engines (milestone 4).
  | 'oyumi'
  | 'ballista'
  | 'ishihajiki'
  | 'manjaniq'
  | 'trebuchet'
  | 'warwolf'
  | 'ozutsu'
  | 'midfa'
  | 'bombard'
  | 'ram'
  | 'ladder';

/** Siege engines: they attack structures (TECH 23). Rams and ladders do not shoot. */
export const SIEGE_ENGINES: ReadonlySet<GunId> = new Set<GunId>([
  'oyumi',
  'ballista',
  'ishihajiki',
  'manjaniq',
  'trebuchet',
  'warwolf',
  'ozutsu',
  'midfa',
  'bombard',
  'ram',
  'ladder',
]);

/**
 * Release point of each piece in its rest pose: distance ahead of the axle and height (m). Sim fires
 * from here; render puts smoke here. For a ram it is the ram's head, for a ladder its top when raised.
 * The siege engine renderer may tune the milestone 4 values to fit its models.
 */
export const GUN_MUZZLE: Record<GunId, { ahead: number; height: number }> = {
  kunikuzushi: { ahead: 1.0, height: 0.86 },
  culverin: { ahead: 2.66, height: 1.02 },
  saker: { ahead: 1.86, height: 0.95 },
  oyumi: { ahead: 1.1, height: 1.25 },
  ballista: { ahead: 1.0, height: 1.59 },
  ishihajiki: { ahead: 1.26, height: 10.42 },
  manjaniq: { ahead: 6.55, height: 11.87 },
  trebuchet: { ahead: 6.93, height: 12.5 },
  warwolf: { ahead: 13.61, height: 23.74 },
  ozutsu: { ahead: 1.52, height: 0.88 },
  midfa: { ahead: 1.78, height: 1.08 },
  bombard: { ahead: 1.93, height: 0.92 },
  ram: { ahead: 2.6, height: 1.31 },
  ladder: { ahead: 4.1, height: 8.99 },
};

export interface UnitTypeDef {
  id: string;
  /** Shared portrait and war cry artwork when this unit uses an existing kit. */
  artId?: string;
  name: string;
  nation: NationId;
  line: UnitLine;
  /** Age 1 (Ancient) to 8 (Information). */
  age: number;
  unique: boolean;
  squadSize: number;
  /** Default number of files (columns) in tight formation. */
  files: number;
  /** Pace of free soldiers inside a melee and the GDD 9.3 tired or wounded reference. Units never choose to walk. */
  walkSpeed: number;
  /** Travel speed: every unit always runs (TECH 32). */
  runSpeed: number;
  /** Top speed in the last meters of a charge (GDD 9.5: a bit faster than real, the cartoony burst). */
  chargeSpeed: number;
  /** Carry pose and combat clip family. */
  weapon: WeaponKind;
  hasShield: boolean;
  visual: VisualId;
  /** Original animation and equipment rig for a faction-specific uniform. */
  kitVisual?: KitVisualId;

  // ---- Combat (milestone 2) ----
  melee: MeleeWeaponId;
  ranged: RangedWeaponId | null;
  armor: ArmorClass;
  shield: ShieldSize;
  /** Melee skill 0 to 1: parry and hit chance in duels. */
  skill: number;
  /** Unit accuracy multiplier before research. Defaults to 1. */
  aim?: number;
  /** Mass in kg including the mount. Charge impact = mass x speed (GDD 9.5). */
  mass: number;
  /** Body radius in meters (separation, picking, cannon shot hits). */
  radius: number;
  /** Formation spacing multiplier over the infantry spacing (cavalry and guns need more room). */
  spacing: number;
  mount: MountKind;
  /** Artillery only: the gun the crew serves. */
  gun: GunId | null;
  /**
   * Release height of this unit's shot above the ground (m), when its own model differs from the
   * gun's (the Roman onager serves `ishihajiki` but throws from 3.41 m). Default GUN_MUZZLE[gun].height.
   */
  launchHeight?: number;

  // ---- Economy (milestone 3) ----
  role: UnitRole;
  /** Price of one squad. */
  cost: Cost;
  /** Seconds to train one squad. */
  trainTime: number;
  /** Population it takes. */
  pop: number;

  // ---- Milestone 5 ----
  special: UnitSpecial;

  /** Play-test round 13: HP of one man in the squad pool, when it differs from its class default (data/counters.ts hpPerMan). */
  hp?: number;
}

type Base = Omit<UnitTypeDef, 'id' | 'name' | 'nation' | 'line' | 'weapon' | 'hasShield' | 'visual' | 'unique'>;

const INFANTRY: Base = {
  age: 3,
  squadSize: 12,
  files: 6,
  walkSpeed: 1.4,
  runSpeed: 3.0,
  chargeSpeed: 5.0,
  melee: 'sword',
  ranged: null,
  armor: 'light',
  shield: 'none',
  skill: 0.5,
  mass: 80,
  radius: 0.3,
  spacing: 1,
  mount: 'none',
  gun: null,
  role: 'military',
  cost: {},
  trainTime: 25,
  pop: 4,
  special: null,
};

const CAVALRY: Base = {
  ...INFANTRY,
  squadSize: 8,
  files: 4,
  walkSpeed: 1.8,
  runSpeed: 6.0,
  chargeSpeed: 11,
  armor: 'heavy',
  skill: 0.75,
  mass: 600,
  radius: 0.75,
  spacing: 1.8,
  mount: 'horse',
};

const GUNNERS: Base = { ...INFANTRY, age: 4, armor: 'none', skill: 0.4, melee: 'bayonet' };

const ARTILLERY: Base = {
  ...INFANTRY,
  age: 4,
  squadSize: 4,
  files: 4,
  walkSpeed: 1.35,
  runSpeed: 2.15,
  chargeSpeed: 2.15,
  melee: 'sidearm',
  ranged: 'cannon',
  armor: 'none',
  skill: 0.2,
  spacing: 1.4,
};

const LIGHT_CAV: Base = {
  ...CAVALRY,
  armor: 'light',
  skill: 0.6,
  mass: 450,
  runSpeed: 6.5,
};

/** Each soldier is the fighter on one chariot; the driver and the 2 horses are drawn with it. */
const CHARIOT: Base = {
  ...CAVALRY,
  squadSize: 4,
  files: 4,
  walkSpeed: 1.8,
  runSpeed: 6.0,
  chargeSpeed: 10,
  armor: 'none',
  skill: 0.6,
  mass: 900,
  radius: 1.4,
  spacing: 3,
  mount: 'chariot',
};

/** A crew serving one siege engine (TECH 23). The engine is the squad's `gun`. */
const ENGINE: Base = {
  ...INFANTRY,
  age: 2,
  squadSize: 4,
  files: 4,
  walkSpeed: 1.2,
  runSpeed: 1.75,
  chargeSpeed: 1.75,
  melee: 'sidearm',
  armor: 'none',
  skill: 0.2,
  spacing: 1.6,
};

/** Rams: 6 men under a roofed frame (the roof shields them from arrows). */
const RAM: Base = { ...ENGINE, squadSize: 6, files: 2, walkSpeed: 1.35, runSpeed: 1.9, chargeSpeed: 1.9, melee: 'ram', armor: 'medium' };

/** A small crew runs the light carriage out to the wall and holds the ladder there. */
const LADDER = {
  squadSize: 6, files: 3, walkSpeed: 1.65, runSpeed: 3.65, chargeSpeed: 3.65,
  gun: 'ladder', cost: { timber: 75, food: 35 }, trainTime: 16, pop: 2,
} as const;

/** Default price, train time and population per military line (GDD 13.2 pace). */
const LINE_ECON: Record<UnitLine, { cost: Cost; trainTime: number; pop: number }> = {
  spear: { cost: { food: 60, timber: 30 }, trainTime: 22, pop: 4 },
  shock: { cost: { food: 80, metal: 40 }, trainTime: 26, pop: 4 },
  archers: { cost: { food: 50, timber: 50 }, trainTime: 24, pop: 4 },
  // Round 10b (B1): 120 instead of 140, so guns beat bows at equal price.
  gunpowder: { cost: { food: 70, metal: 40, wealth: 10 }, trainTime: 28, pop: 4 },
  lightCav: { cost: { food: 80, wealth: 40 }, trainTime: 28, pop: 4 },
  heavyCav: { cost: { food: 100, metal: 60, wealth: 40 }, trainTime: 34, pop: 4 },
  siege: { cost: { timber: 140, metal: 60 }, trainTime: 35, pop: 3 },
  artillery: { cost: { timber: 120, metal: 120, wealth: 40 }, trainTime: 38, pop: 3 },
  support: { cost: { food: 50 }, trainTime: 15, pop: 1 },
};

interface Extra {
  unique?: boolean;
  hasShield?: boolean;
}

const unit = (
  id: string,
  name: string,
  nation: NationId,
  line: UnitLine,
  weapon: WeaponKind,
  visual: VisualId,
  base: Base,
  over: Partial<Base> & Extra = {},
): UnitTypeDef => {
  const { unique = false, hasShield, ...rest } = over;
  const merged = { ...base, ...(base.role === 'military' ? LINE_ECON[line] : {}), ...rest };
  return {
    id,
    name,
    nation,
    line,
    unique,
    weapon,
    hasShield: hasShield ?? merged.shield !== 'none',
    visual,
    ...merged,
  };
};

const CIVIL: Base = {
  ...INFANTRY,
  age: 1,
  squadSize: 1,
  files: 1,
  chargeSpeed: 3.0,
  melee: 'sidearm',
  armor: 'none',
  skill: 0.15,
  mass: 70,
  role: 'citizen',
  cost: { food: 50 },
  trainTime: 12,
  pop: 1,
};

type CivilRole = Exclude<UnitRole, 'military' | 'guard'>;

/** The seven civil units of a nation (GDD 5.8). Ids are `${prefix}_${role}`. */
function civil(nation: NationId, prefix: 'jp' | 'eg' | 'en' | 'ro', names: Record<CivilRole, string>): UnitTypeDef[] {
  const v = (r: CivilRole): VisualId => `${prefix}_${r}` as VisualId;
  const c = (r: CivilRole, weapon: WeaponKind, over: Partial<Base>): UnitTypeDef =>
    unit(`${prefix}_${r}`, names[r], nation, 'support', weapon, v(r), CIVIL, { role: r, ...over });
  return [
    c('citizen', 'tool', {}),
    c('scout', 'sword', { walkSpeed: 2.0, runSpeed: 5.0, cost: { food: 40 }, trainTime: 10, skill: 0.3, mount: 'horse', mass: 500, radius: 0.75, spacing: 1.8 }),
    c('supply', 'staff', { walkSpeed: 1.3, runSpeed: 2.2, cost: { timber: 60, wealth: 40 }, trainTime: 20, mount: 'cart', mass: 500, radius: 1.2, spacing: 2.5 }),
    c('merchant', 'staff', { cost: { food: 60, timber: 30 }, trainTime: 15 }),
    c('caravan', 'staff', { walkSpeed: 1.5, runSpeed: 2.5, cost: { timber: 60, wealth: 30 }, trainTime: 18, mount: 'cart', mass: 500, radius: 1.2, spacing: 2.5 }),
    // Play-test round 14: scholars take no population (a building trains at most SCHOLAR.perBuilding).
    c('scholar', 'staff', { cost: { food: 30, wealth: 50 }, trainTime: 15, pop: 0 }),
    c('priest', 'staff', { cost: { wealth: 80 }, trainTime: 20 }),
  ];
}

/** Guard animals (play-test round 5): a pack of war dogs, fast, light and soft-skinned, no rider. */
const BEAST: Base = {
  ...INFANTRY,
  age: 2,
  squadSize: 6,
  files: 3,
  walkSpeed: 1.8,
  runSpeed: 7.0,
  chargeSpeed: 9.0,
  melee: 'bite',
  armor: 'none',
  skill: 0.45,
  mass: 45,
  radius: 0.35,
  spacing: 1.3,
  mount: 'beast',
  role: 'guard',
  cost: {},
  trainTime: 0,
  pop: 0,
};

const SPEAR: Partial<Base> = { squadSize: 16, files: 8, melee: 'spear', skill: 0.45 };
const ARCHER: Partial<Base> = { armor: 'none', melee: 'sidearm', skill: 0.3, runSpeed: 3.3 };

const coreUnits: readonly UnitTypeDef[] = [
  // Medieval infantry (milestone 1).
  unit('jp_yari_ashigaru', 'Yari Ashigaru', 'japan', 'spear', 'spear', 'jp_yari_ashigaru', INFANTRY, { ...SPEAR, melee: 'yari' }),
  unit('jp_sohei', 'Sōhei', 'japan', 'shock', 'polearm', 'jp_sohei', INFANTRY, { unique: true, melee: 'naginata', skill: 0.6 }),
  unit('jp_bushi_archer', 'Bushi Archers', 'japan', 'archers', 'bow', 'jp_bushi_archer', INFANTRY, { ...ARCHER, ranged: 'yumi', armor: 'medium' }),
  unit('eg_fatimid_spear', 'Fatimid Spear Guard', 'egypt', 'spear', 'spear', 'eg_fatimid_spear', INFANTRY, { ...SPEAR, shield: 'large' }),
  unit('eg_fatimid_guard', 'Fatimid Guard', 'egypt', 'shock', 'sword', 'eg_fatimid_guard', INFANTRY, { melee: 'scimitar', armor: 'medium', shield: 'large', skill: 0.6 }),
  unit('eg_fatimid_archer', 'Fatimid Archers', 'egypt', 'archers', 'bow', 'eg_fatimid_archer', INFANTRY, { ...ARCHER, ranged: 'composite' }),
  unit('en_billman', 'Billmen', 'england', 'spear', 'polearm', 'en_billman', INFANTRY, { ...SPEAR, unique: true, melee: 'bill' }),
  unit('en_man_at_arms', 'Men-at-Arms', 'england', 'shock', 'sword', 'en_man_at_arms', INFANTRY, { armor: 'heavy', shield: 'large', skill: 0.6 }),
  unit('en_longbowman', 'Longbowmen', 'england', 'archers', 'bow', 'en_longbowman', INFANTRY, { ...ARCHER, unique: true, ranged: 'longbow', shield: 'small', hasShield: false }),

  // Medieval heavy cavalry (milestone 2).
  unit('jp_mounted_samurai', 'Mounted Samurai', 'japan', 'heavyCav', 'lance', 'jp_mounted_samurai', CAVALRY, { melee: 'yari', armor: 'medium' }),
  unit('eg_mamluk_horse_archer', 'Mamluk Horse Archers', 'egypt', 'heavyCav', 'bow', 'eg_mamluk_horse_archer', CAVALRY, { unique: true, melee: 'scimitar', ranged: 'horsebow', armor: 'medium' }),
  unit('en_knight', 'Knights', 'england', 'heavyCav', 'lance', 'en_knight', CAVALRY, { melee: 'lance', shield: 'small' }),

  // Gunpowder infantry (milestone 2). Play-test round 16b (guns): all four gun squads wear light armour for
  // the same 120 (the Teppo and the Tufekci had none, and lost the equal price bow fight far more often).
  unit('jp_teppo_ashigaru', 'Teppō Ashigaru', 'japan', 'gunpowder', 'gun', 'jp_teppo_ashigaru', GUNNERS, { unique: true, ranged: 'matchlock', armor: 'light' }),
  unit('eg_tufekci', 'Tüfekçi Musketeers', 'egypt', 'gunpowder', 'gun', 'eg_tufekci', GUNNERS, { ranged: 'musket', armor: 'light' }),
  unit('en_musketeer', 'Musketeers', 'england', 'gunpowder', 'gun', 'en_musketeer', GUNNERS, { ranged: 'musket', armor: 'light' }),

  // Gunpowder artillery (milestone 2): a crew of 4 serving one gun.
  unit('jp_kunikuzushi', 'Kunikuzushi Cannon', 'japan', 'artillery', 'rammer', 'jp_gun_crew', ARTILLERY, { unique: true, gun: 'kunikuzushi' }),
  unit('eg_culverin', 'Mamluk Culverin', 'egypt', 'artillery', 'rammer', 'eg_gun_crew', ARTILLERY, { gun: 'culverin' }),
  unit('en_saker', 'Saker Cannon', 'england', 'artillery', 'rammer', 'en_gun_crew', ARTILLERY, { gun: 'saker' }),

  // ---- Ancient to Gunpowder units (milestone 4, GDD 5.5 to 5.7) ----
  // Japan.
  unit('jp_hoko_spear', 'Hoko Spearmen', 'japan', 'spear', 'spear', 'jp_hoko_spear', INFANTRY, { ...SPEAR, age: 1, armor: 'none', skill: 0.35 }),
  unit('jp_sakimori_guard', 'Sakimori Guard', 'japan', 'spear', 'spear', 'jp_sakimori_guard', INFANTRY, { ...SPEAR, age: 2, shield: 'small', skill: 0.4 }),
  unit('jp_nagae_pike', 'Nagae Pikemen', 'japan', 'spear', 'spear', 'jp_nagae_pike', INFANTRY, { ...SPEAR, age: 4, melee: 'pike' }),
  unit('jp_bronze_sword', 'Bronze Swordsmen', 'japan', 'shock', 'sword', 'jp_bronze_sword', INFANTRY, { age: 1, armor: 'none', shield: 'small', skill: 0.45 }),
  unit('jp_tachi_warrior', 'Tachi Warriors', 'japan', 'shock', 'sword', 'jp_tachi_warrior', INFANTRY, { age: 2, melee: 'katana', armor: 'medium', skill: 0.5 }),
  unit('jp_samurai', 'Samurai', 'japan', 'shock', 'sword', 'jp_samurai', INFANTRY, { unique: true, age: 4, melee: 'katana', armor: 'heavy', skill: 0.7 }),
  unit('jp_yumi_hunter', 'Yumi Hunters', 'japan', 'archers', 'bow', 'jp_yumi_hunter', INFANTRY, { ...ARCHER, age: 1, ranged: 'shortbow' }),
  unit('jp_yumi_archer', 'Yumi Archers', 'japan', 'archers', 'bow', 'jp_yumi_archer', INFANTRY, { ...ARCHER, age: 2, ranged: 'yumi' }),
  unit('jp_kofun_rider', 'Kofun Riders', 'japan', 'lightCav', 'sword', 'jp_kofun_rider', LIGHT_CAV, { age: 2, melee: 'sword' }),
  unit('jp_bushi_horse_archer', 'Bushi Horse Archers', 'japan', 'lightCav', 'bow', 'jp_bushi_horse_archer', LIGHT_CAV, { unique: true, age: 3, melee: 'katana', ranged: 'horsebow', armor: 'medium', skill: 0.7 }),
  unit('jp_kiba_raider', 'Kiba Raiders', 'japan', 'lightCav', 'spear', 'jp_kiba_raider', LIGHT_CAV, { age: 4, melee: 'yari' }),
  unit('jp_akazonae', 'Akazonae Cavalry', 'japan', 'heavyCav', 'lance', 'jp_akazonae', CAVALRY, { unique: true, age: 4, melee: 'yari', skill: 0.8 }),
  unit('jp_oyumi', 'Ōyumi', 'japan', 'siege', 'crew', 'jp_engine_crew', ENGINE, { age: 2, ranged: 'great_crossbow', gun: 'oyumi' }),
  unit('jp_ishihajiki', 'Ishihajiki', 'japan', 'siege', 'crew', 'jp_engine_crew', ENGINE, { age: 3, squadSize: 6, files: 3, ranged: 'stone_thrower', gun: 'ishihajiki' }),
  unit('jp_ozutsu', 'Ōzutsu Bombard', 'japan', 'siege', 'rammer', 'jp_gun_crew', ARTILLERY, { age: 4, ranged: 'bombard', gun: 'ozutsu' }),
  unit('jp_ram', 'Battering Ram', 'japan', 'siege', 'crew', 'jp_engine_crew', RAM, { gun: 'ram' }),
  unit('jp_ladder_crew', 'Siege Ladder Crew', 'japan', 'siege', 'crew', 'jp_engine_crew', ENGINE, LADDER),

  // Egypt.
  unit('eg_menfat_spear', 'Menfat Spearmen', 'egypt', 'spear', 'spear', 'eg_menfat_spear', INFANTRY, { ...SPEAR, age: 1, armor: 'none', shield: 'large', skill: 0.35 }),
  unit('eg_tower_shield', 'Tower-Shield Spearmen', 'egypt', 'spear', 'spear', 'eg_tower_shield', INFANTRY, { ...SPEAR, age: 2, shield: 'large', skill: 0.4 }),
  unit('eg_azab_pike', 'Azab Pikemen', 'egypt', 'spear', 'spear', 'eg_azab_pike', INFANTRY, { ...SPEAR, age: 4, melee: 'pike' }),
  unit('eg_khopesh', 'Khopesh Warriors', 'egypt', 'shock', 'sword', 'eg_khopesh', INFANTRY, { unique: true, age: 1, melee: 'khopesh', armor: 'none', shield: 'small', skill: 0.5 }),
  unit('eg_medjay', 'Medjay', 'egypt', 'shock', 'polearm', 'eg_medjay', INFANTRY, { unique: true, age: 2, melee: 'axe', shield: 'small', skill: 0.55 }),
  unit('eg_mamluk_foot', 'Mamluk Foot Guard', 'egypt', 'shock', 'sword', 'eg_mamluk_foot', INFANTRY, { age: 4, melee: 'scimitar', armor: 'heavy', shield: 'small', skill: 0.65 }),
  unit('eg_nubian_bow', 'Nubian Bowmen', 'egypt', 'archers', 'bow', 'eg_nubian_bow', INFANTRY, { ...ARCHER, age: 1, ranged: 'shortbow', skill: 0.35 }),
  unit('eg_composite_archer', 'Composite Archers', 'egypt', 'archers', 'bow', 'eg_composite_archer', INFANTRY, { ...ARCHER, age: 2, ranged: 'composite' }),
  unit('eg_naffatun', 'Naffatun', 'egypt', 'archers', 'throw', 'eg_naffatun', INFANTRY, { ...ARCHER, unique: true, age: 4, ranged: 'firepot' }),
  unit('eg_war_chariot', 'War Chariots', 'egypt', 'lightCav', 'bow', 'eg_war_chariot', CHARIOT, { unique: true, age: 2, ranged: 'composite' }),
  unit('eg_heavy_chariot', 'Heavy Chariots', 'egypt', 'heavyCav', 'spear', 'eg_heavy_chariot', CHARIOT, { unique: true, age: 2, melee: 'spear', armor: 'medium', skill: 0.65, mass: 1000 }),
  unit('eg_bedouin_raider', 'Bedouin Raiders', 'egypt', 'lightCav', 'sword', 'eg_bedouin_raider', LIGHT_CAV, { age: 3, melee: 'scimitar' }),
  unit('eg_bedouin_lancer', 'Bedouin Lancers', 'egypt', 'lightCav', 'lance', 'eg_bedouin_lancer', LIGHT_CAV, { age: 4, melee: 'lance' }),
  unit('eg_burji_mamluk', 'Burji Mamluks', 'egypt', 'heavyCav', 'lance', 'eg_burji_mamluk', CAVALRY, { unique: true, age: 4, melee: 'lance', shield: 'small', skill: 0.85 }),
  unit('eg_ladder_crew', 'Siege Ladder Crew', 'egypt', 'siege', 'crew', 'eg_engine_crew', ENGINE, LADDER),
  unit('eg_manjaniq', 'Manjaniq', 'egypt', 'siege', 'crew', 'eg_engine_crew', ENGINE, { age: 3, squadSize: 6, files: 3, ranged: 'trebuchet', gun: 'manjaniq' }),
  unit('eg_midfa', 'Midfa Bombard', 'egypt', 'siege', 'rammer', 'eg_gun_crew', ARTILLERY, { age: 4, ranged: 'bombard', gun: 'midfa' }),
  unit('eg_ram', 'Battering Ram', 'egypt', 'siege', 'crew', 'eg_engine_crew', RAM, { gun: 'ram' }),

  // England.
  unit('en_briton_spear', 'Briton Spearmen', 'england', 'spear', 'spear', 'en_briton_spear', INFANTRY, { ...SPEAR, age: 1, armor: 'none', shield: 'small', skill: 0.35 }),
  unit('en_fyrd_spear', 'Fyrd Spearmen', 'england', 'spear', 'spear', 'en_fyrd_spear', INFANTRY, { ...SPEAR, age: 2, shield: 'large', skill: 0.4 }),
  unit('en_pikeman', 'Pikemen', 'england', 'spear', 'spear', 'en_pikeman', INFANTRY, { ...SPEAR, age: 4, melee: 'pike' }),
  unit('en_briton_warband', 'Briton Warband', 'england', 'shock', 'sword', 'en_briton_warband', INFANTRY, { age: 1, armor: 'none', shield: 'small', skill: 0.45, chargeSpeed: 5.5 }),
  unit('en_huscarl', 'Huscarls', 'england', 'shock', 'polearm', 'en_huscarl', INFANTRY, { age: 2, melee: 'axe', armor: 'medium', skill: 0.6 }),
  unit('en_yeoman_guard', 'Yeomen of the Guard', 'england', 'shock', 'polearm', 'en_yeoman_guard', INFANTRY, { unique: true, age: 4, melee: 'bill', armor: 'medium', skill: 0.65 }),
  unit('en_briton_slinger', 'Briton Slingers', 'england', 'archers', 'sling', 'en_briton_slinger', INFANTRY, { ...ARCHER, unique: true, age: 1, ranged: 'sling' }),
  unit('en_saxon_archer', 'Saxon Archers', 'england', 'archers', 'bow', 'en_saxon_archer', INFANTRY, { ...ARCHER, age: 2, ranged: 'shortbow' }),
  unit('en_tudor_longbow', 'Tudor Longbowmen', 'england', 'archers', 'bow', 'en_tudor_longbow', INFANTRY, { ...ARCHER, unique: true, age: 4, ranged: 'longbow', armor: 'light' }),
  unit('en_briton_chariot', 'Briton Chariots', 'england', 'lightCav', 'spear', 'en_briton_chariot', CHARIOT, { unique: true, age: 1, melee: 'spear', mass: 800 }),
  unit('en_saxon_rider', 'Saxon Riders', 'england', 'lightCav', 'sword', 'en_saxon_rider', LIGHT_CAV, { age: 2, shield: 'small' }),
  unit('en_hobelar', 'Hobelars', 'england', 'lightCav', 'spear', 'en_hobelar', LIGHT_CAV, { age: 3, melee: 'spear' }),
  unit('en_border_reiver', 'Border Reivers', 'england', 'lightCav', 'lance', 'en_border_reiver', LIGHT_CAV, { unique: true, age: 4, melee: 'lance', skill: 0.7 }),
  unit('en_ironsides', 'Ironsides', 'england', 'heavyCav', 'sword', 'en_ironsides', CAVALRY, { unique: true, age: 4, melee: 'sword', skill: 0.8 }),
  unit('en_ballista', 'Ballista Crew', 'england', 'siege', 'crew', 'en_engine_crew', ENGINE, { age: 2, ranged: 'great_crossbow', gun: 'ballista' }),
  unit('en_trebuchet', 'Trebuchet', 'england', 'siege', 'crew', 'en_engine_crew', ENGINE, { age: 3, squadSize: 6, files: 3, ranged: 'trebuchet', gun: 'trebuchet' }),
  unit('en_warwolf', 'Warwolf', 'england', 'siege', 'crew', 'en_engine_crew', ENGINE, { unique: true, age: 3, squadSize: 8, files: 4, walkSpeed: 0.8, runSpeed: 1.1, chargeSpeed: 1.1, ranged: 'warwolf', gun: 'warwolf', cost: { timber: 400, metal: 150, wealth: 100 }, trainTime: 70, pop: 6 }),
  unit('en_bombard', 'Bombard', 'england', 'siege', 'rammer', 'en_gun_crew', ARTILLERY, { age: 4, ranged: 'bombard', gun: 'bombard' }),
  unit('en_ram', 'Battering Ram', 'england', 'siege', 'crew', 'en_engine_crew', RAM, { gun: 'ram' }),
  unit('en_ladder_crew', 'Siege Ladder Crew', 'england', 'siege', 'crew', 'en_engine_crew', ENGINE, LADDER),

  // ---- Generals and engineers (milestone 5, GDD 5.8, 10.2) ----
  // Play-test round 11: generals belong to the Classical age (their train tile showed the Medieval age before).
  unit('jp_taisho', 'Taisho', 'japan', 'support', 'sword', 'jp_general', CAVALRY, { age: 2, squadSize: 1, files: 1, melee: 'katana', skill: 0.8, cost: { food: 150, wealth: 200 }, trainTime: 40, pop: 2, special: 'general' }),
  unit('eg_commander', 'Commander', 'egypt', 'support', 'sword', 'eg_general', CAVALRY, { age: 2, squadSize: 1, files: 1, melee: 'scimitar', skill: 0.8, cost: { food: 150, wealth: 200 }, trainTime: 40, pop: 2, special: 'general' }),
  unit('en_general', 'General', 'england', 'support', 'sword', 'en_general', CAVALRY, { age: 2, squadSize: 1, files: 1, melee: 'sword', skill: 0.8, cost: { food: 150, wealth: 200 }, trainTime: 40, pop: 2, special: 'general' }),
  unit('jp_kanahori', 'Kanahori Sappers', 'japan', 'support', 'tool', 'jp_engineer', INFANTRY, { unique: true, age: 3, squadSize: 6, files: 3, melee: 'sidearm', armor: 'light', skill: 0.3, cost: { food: 60, timber: 40, wealth: 30 }, trainTime: 25, pop: 3, special: 'engineer' }),
  unit('eg_engineer', 'Engineers', 'egypt', 'support', 'tool', 'eg_engineer', INFANTRY, { age: 3, squadSize: 6, files: 3, melee: 'sidearm', armor: 'light', skill: 0.3, cost: { food: 60, timber: 40, wealth: 30 }, trainTime: 25, pop: 3, special: 'engineer' }),
  unit('en_sapper', 'Sappers', 'england', 'support', 'tool', 'en_engineer', INFANTRY, { age: 3, squadSize: 6, files: 3, melee: 'sidearm', armor: 'light', skill: 0.3, cost: { food: 60, timber: 40, wealth: 30 }, trainTime: 25, pop: 3, special: 'engineer' }),

  // Civil units (milestone 3): one person per squad, except carts.
  ...civil('japan', 'jp', { citizen: 'Hyakusho', scout: 'Scout', supply: 'Konidaba', merchant: 'Merchant', caravan: 'Caravan', scholar: 'Scholar', priest: 'Kannushi' }),
  ...civil('egypt', 'eg', { citizen: 'Fellah', scout: 'Desert Guide', supply: 'Supply Caravan', merchant: 'Merchant', caravan: 'Caravan', scholar: 'Scholar', priest: 'Priest of Amun' }),
  ...civil('england', 'en', { citizen: 'Villager', scout: 'Outrider', supply: 'Supply Wagon', merchant: 'Merchant', caravan: 'Caravan', scholar: 'Scholar', priest: 'Priest' }),

  // ---- Heroes and elite squads (play-test round 4, data/heroes.ts) ----
  // A hero: one famous mounted leader, one alive at a time, with an aura and a war cry (sim/heroes).
  unit('jp_yoshitsune', 'Minamoto no Yoshitsune', 'japan', 'support', 'sword', 'jp_hero', CAVALRY, { unique: true, squadSize: 1, files: 1, runSpeed: 6.5, chargeSpeed: 12, melee: 'katana', skill: 0.9, cost: { food: 200, metal: 100, wealth: 250 }, trainTime: 45, pop: 3, special: 'hero' }),
  unit('eg_saladin', 'Saladin', 'egypt', 'support', 'sword', 'eg_hero', CAVALRY, { unique: true, squadSize: 1, files: 1, melee: 'scimitar', skill: 0.9, cost: { food: 200, metal: 100, wealth: 250 }, trainTime: 45, pop: 3, special: 'hero' }),
  unit('en_lionheart', 'Richard the Lionheart', 'england', 'support', 'sword', 'en_hero', CAVALRY, { unique: true, squadSize: 1, files: 1, melee: 'sword', skill: 0.9, mass: 650, cost: { food: 200, metal: 100, wealth: 250 }, trainTime: 45, pop: 3, special: 'hero' }),
  // Elite squads: Iga Shinobi stay hidden until they strike or an enemy comes close (data/heroes STEALTH).
  unit('jp_iga_shinobi', 'Iga Shinobi', 'japan', 'shock', 'sword', 'jp_shinobi', INFANTRY, { unique: true, squadSize: 8, files: 4, walkSpeed: 1.6, runSpeed: 4.0, chargeSpeed: 6.0, armor: 'none', skill: 0.65, mass: 70, cost: { food: 60, metal: 30, wealth: 60 }, trainTime: 28, pop: 3 }),
  unit('eg_kushite_archer', 'Kushite Archers', 'egypt', 'archers', 'bow', 'eg_kushite_archer', INFANTRY, { ...ARCHER, unique: true, age: 2, squadSize: 14, files: 7, ranged: 'composite', armor: 'light', skill: 0.4, cost: { food: 60, timber: 60, wealth: 20 }, trainTime: 26 }),
  unit('en_templar', 'Knights Templar', 'england', 'heavyCav', 'lance', 'en_templar', CAVALRY, { unique: true, squadSize: 6, files: 3, runSpeed: 5.6, melee: 'lance', shield: 'small', skill: 0.8, mass: 650, cost: { food: 120, metal: 90, wealth: 80 }, trainTime: 40, pop: 4 }),

  // ---- Guard animals (play-test round 5, data/guards.ts, sim/guards) ----
  // Kept free by a walled city's kennel: never trained, no population, they stay on the city's leash.
  unit('en_war_mastiff', 'War Mastiffs', 'england', 'support', 'bite', 'en_mastiff', BEAST, { hp: 175, skill: 0.65, mass: 60 }),
  unit('eg_war_lion', 'War Lions', 'egypt', 'support', 'bite', 'eg_lion', BEAST, { squadSize: 3, files: 3, walkSpeed: 1.5, runSpeed: 6.5, chargeSpeed: 9.5, melee: 'claw', skill: 0.86, mass: 180, radius: 0.5, spacing: 1.6 }),
  unit('jp_matagi_hound', 'Matagi Hounds', 'japan', 'support', 'bite', 'jp_hound', BEAST, { runSpeed: 7.8, chargeSpeed: 10, skill: 0.5, mass: 30, radius: 0.32 }),

  // ---- Rome (play-test round 8, data/rome.ts) ----
  // Republic and Empire in the Ancient and Classical ages, the Eastern Empire (Byzantium) after. Every
  // Roman foot unit but the pure missile men carries a large shield (the scutum); the spear and shock
  // lines and the Praetorians form the testudo (sim/combat/testudo.ts). One cavalry type only.
  unit('ro_hastatus', 'Hastati', 'rome', 'spear', 'spear', 'ro_hastatus', INFANTRY, { ...SPEAR, age: 1, armor: 'none', shield: 'large', skill: 0.35 }),
  unit('ro_triarius', 'Triarii', 'rome', 'spear', 'spear', 'ro_triarius', INFANTRY, { ...SPEAR, unique: true, age: 2, armor: 'medium', shield: 'large', skill: 0.45 }),
  unit('ro_skoutatos', 'Skoutatoi', 'rome', 'spear', 'spear', 'ro_skoutatos', INFANTRY, { ...SPEAR, age: 3, armor: 'medium', shield: 'large', skill: 0.45 }),
  unit('ro_menavlatos', 'Menavlatoi', 'rome', 'spear', 'spear', 'ro_menavlatos', INFANTRY, { ...SPEAR, unique: true, age: 4, melee: 'pike', armor: 'medium', shield: 'large', skill: 0.5 }),
  unit('ro_princeps', 'Principes', 'rome', 'shock', 'sword', 'ro_princeps', INFANTRY, { age: 1, melee: 'gladius', armor: 'light', shield: 'large', skill: 0.45 }),
  unit('ro_legionary', 'Legionaries', 'rome', 'shock', 'sword', 'ro_legionary', INFANTRY, { unique: true, age: 2, melee: 'gladius', armor: 'medium', shield: 'large', skill: 0.6 }),
  unit('ro_palatinus', 'Palatini', 'rome', 'shock', 'sword', 'ro_palatinus', INFANTRY, { age: 3, melee: 'sword', armor: 'medium', shield: 'large', skill: 0.6 }),
  unit('ro_varangian', 'Varangian Guard', 'rome', 'shock', 'polearm', 'ro_varangian', INFANTRY, { unique: true, age: 4, melee: 'axe', armor: 'heavy', shield: 'large', skill: 0.65 }),
  unit('ro_veles', 'Velites', 'rome', 'archers', 'throw', 'ro_veles', INFANTRY, { ...ARCHER, age: 1, ranged: 'javelin', shield: 'small', skill: 0.35 }),
  unit('ro_sagittarius', 'Sagittarii', 'rome', 'archers', 'bow', 'ro_sagittarius', INFANTRY, { ...ARCHER, age: 2, ranged: 'composite' }),
  unit('ro_toxotes', 'Toxotai', 'rome', 'archers', 'bow', 'ro_toxotes', INFANTRY, { ...ARCHER, age: 3, ranged: 'composite', armor: 'light' }),
  unit('ro_handgunner', 'Byzantine Handgunners', 'rome', 'gunpowder', 'gun', 'ro_handgunner', GUNNERS, { ranged: 'matchlock', armor: 'light' }),
  // The weakness: Equites are the only Roman horse, lighter, slower and fewer than any other nation's riders.
  unit('ro_eques', 'Equites', 'rome', 'lightCav', 'spear', 'ro_eques', LIGHT_CAV, { age: 2, squadSize: 6, files: 3, runSpeed: 6.0, chargeSpeed: 10, melee: 'spear', shield: 'small', skill: 0.5, mass: 400 }),
  unit('ro_scorpio', 'Scorpio', 'rome', 'siege', 'crew', 'ro_engine_crew', ENGINE, { age: 2, ranged: 'great_crossbow', gun: 'ballista' }),
  unit('ro_onager', 'Onager', 'rome', 'siege', 'crew', 'ro_engine_crew', ENGINE, { age: 3, squadSize: 6, files: 3, ranged: 'stone_thrower', gun: 'ishihajiki', launchHeight: 3.41 }),
  unit('ro_bombard', 'Byzantine Bombard', 'rome', 'siege', 'rammer', 'ro_gun_crew', ARTILLERY, { age: 4, ranged: 'bombard', gun: 'bombard' }),
  unit('ro_ram', 'Battering Ram', 'rome', 'siege', 'crew', 'ro_engine_crew', RAM, { gun: 'ram' }),
  unit('ro_ladder_crew', 'Siege Ladder Crew', 'rome', 'siege', 'crew', 'ro_engine_crew', ENGINE, LADDER),
  unit('ro_culverin', 'Byzantine Culverin', 'rome', 'artillery', 'rammer', 'ro_gun_crew', ARTILLERY, { gun: 'culverin' }),
  unit('ro_legate', 'Legatus', 'rome', 'support', 'sword', 'ro_general', CAVALRY, { age: 2, squadSize: 1, files: 1, melee: 'sword', skill: 0.8, cost: { food: 150, wealth: 200 }, trainTime: 40, pop: 2, special: 'general' }),
  unit('ro_fabri', 'Fabri', 'rome', 'support', 'tool', 'ro_engineer', INFANTRY, { unique: true, age: 3, squadSize: 6, files: 3, melee: 'sidearm', armor: 'light', shield: 'large', hasShield: false, skill: 0.3, cost: { food: 60, timber: 40, wealth: 30 }, trainTime: 25, pop: 3, special: 'engineer' }),
  ...civil('rome', 'ro', { citizen: 'Colonus', scout: 'Explorator', supply: 'Impedimenta', merchant: 'Mercator', caravan: 'Caravan', scholar: 'Scholar', priest: 'Pontifex' }),
  unit('ro_caesar', 'Julius Caesar', 'rome', 'support', 'sword', 'ro_hero', CAVALRY, { unique: true, squadSize: 1, files: 1, melee: 'gladius', skill: 0.9, cost: { food: 200, metal: 100, wealth: 250 }, trainTime: 45, pop: 3, special: 'hero' }),
  // The elite squad: the Praetorian Guard, heavy shock foot that forms the testudo.
  unit('ro_praetorian', 'Praetorian Guard', 'rome', 'shock', 'sword', 'ro_praetorian', INFANTRY, { unique: true, age: 2, squadSize: 10, files: 5, melee: 'gladius', armor: 'heavy', shield: 'large', skill: 0.7, cost: { food: 90, metal: 60, wealth: 40 }, trainTime: 32, pop: 4 }),
  unit('ro_molossian', 'Molossian Hounds', 'rome', 'support', 'bite', 'en_mastiff', BEAST, { hp: 160, skill: 0.57, mass: 55 }),
];

export const UNIT_TYPES: readonly UnitTypeDef[] = [...coreUnits, ...horizonUnits(coreUnits)];

/**
 * Thieves (play-test round 17, sim/objectives/thieves.ts): nobody trains them, so they are not in UNIT_TYPES
 * and in no roster. A camp beaten may join its winner as one light squad.
 */
export const CAMP_UNITS: readonly UnitTypeDef[] = [
  unit('thief_club', 'Thieves', 'england', 'shock', 'sword', 'thief_club', INFANTRY, { artId: 'en_briton_warband', age: 1, squadSize: 10, files: 5, runSpeed: 3.3, melee: 'axe', armor: 'none', skill: 0.45, hp: 150, cost: {}, pop: 2 }),
  unit('thief_bow', 'Thief Bowmen', 'england', 'archers', 'bow', 'thief_bow', INFANTRY, { ...ARCHER, artId: 'en_saxon_archer', age: 1, squadSize: 10, files: 5, ranged: 'shortbow', skill: 0.3, hp: 130, cost: {}, pop: 2 }),
  unit('thief_rider', 'Thief Riders', 'england', 'lightCav', 'sword', 'thief_rider', LIGHT_CAV, { artId: 'en_border_reiver', age: 1, squadSize: 6, files: 3, melee: 'sword', armor: 'none', skill: 0.6, hp: 280, cost: {}, pop: 2 }),
];

const byId = new Map([...UNIT_TYPES, ...CAMP_UNITS].map((u) => [u.id, u]));

export const getUnitType = (id: string): UnitTypeDef => {
  const u = byId.get(id);
  if (!u) throw new Error(`Unknown unit type: ${id}`);
  return u;
};
