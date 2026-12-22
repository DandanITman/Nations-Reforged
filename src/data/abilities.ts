// Squad abilities (play-test round 10b, docs/IDEAS_round10.md sections 3 to 5): buttons in the squad bar
// beside the stance buttons. This file is the one registry: an ability is a row in ABILITIES (who has it,
// how it unlocks, toggle or active with a cooldown) plus its tuning below. Its behaviour is one effect
// hook in src/sim/abilities/effects (one file per ability, listed in effects/index.ts). Auto-cast is off by
// default for human players and on for the AI (section 5); the hook's `auto` rule says when it fires.
// The archers' Fire Arrows and the gunners' Fix Bayonets are Forge techs (data/forge.ts), not buttons.

import type { NationId } from './nations';
import type { UnitLine, UnitTypeDef } from './units';
import { RANGED, TORCH, type RangedWeaponDef, type RangedWeaponId } from './weapons';

/** Every squad ability. Nation abilities of the next wave add their ids here. */
export type AbilityId = 'setSpears' | 'charge' | 'plantStakes' | 'holdVolley' | 'scatter' | 'wheelAway' | 'incendiary' | 'palings' | 'hollowSquare' | 'pila' | 'metsubushi' | 'umadome' | 'arrowStorm' | 'kirikomi' |
  'feignedRetreat' | 'deathWhistle' | 'stampede' | 'greekFire' | 'rocketSwarm' | 'walkingWalls' | 'rollingStones';

/** 'toggle': on until switched off. 'active': cast, runs its course, then cools down. */
export type AbilityKind = 'toggle' | 'active';

/**
 * What an `ability` command does: 'use' casts an active ability (or flips a toggle), 'on' and 'off' set a
 * toggle, 'auto' and 'manual' switch its auto-cast.
 */
export type AbilityMode = 'use' | 'on' | 'off' | 'auto' | 'manual';

export interface AbilityDef {
  id: AbilityId;
  name: string;
  /** Tooltip text: what it does and what it costs. */
  help: string;
  kind: AbilityKind;
  /** Seconds before an active ability can be used again (counted from the cast); 0 for toggles. */
  cooldown: number;
  /** Seconds an active ability lasts (0: until it is spent), or a toggle takes to set up. */
  duration: number;
  /** Lines that have it. */
  lines: readonly UnitLine[];
  /** Only these nations (nation abilities), or every nation when absent. */
  nations?: readonly NationId[];
  /** Only these unit type ids (a unique unit's ability), or every type of the lines when absent. */
  units?: readonly string[];
  /** Only squads whose ranged weapon is one of these, when present. */
  ranged?: readonly RangedWeaponId[];
  /** Squads with a ranged weapon do not get it (riders who charge, not horse archers). */
  meleeOnly?: boolean;
  /** 'always', or the tech id (data/techs.ts or data/forge.ts) the owner must have researched. */
  unlock: 'always' | { tech: string };
  /** Auto-cast starts on for human players too (a drill rather than a choice: Pila). */
  autoOn?: boolean;
}

const DEG = Math.PI / 180;

/** Every ability, in button order. */
export const ABILITIES: readonly AbilityDef[] = [
  {
    id: 'setSpears',
    name: 'Set Spears',
    help: 'The spears stay set with no charger near: front rank kneels, second rank levels its spears over them. Both ranks brace (+0.1), against charges from the whole front half. Takes 2 s to set. The squad cannot move (any move order lifts the spears) and fights foot a little worse.',
    kind: 'toggle',
    cooldown: 0,
    duration: 2,
    lines: ['spear'],
    unlock: 'always',
  },
  {
    id: 'charge',
    name: 'Charge!',
    help: 'The next charge gains 1 m/s and knocks enemies down. Japanese swordsmen follow up with two rapid cuts against exposed infantry. Charge within 20 s.',
    kind: 'active',
    cooldown: 45,
    duration: 20,
    lines: ['shock'],
    meleeOnly: true,
    unlock: 'always',
  },
  {
    id: 'plantStakes',
    name: 'Plant Stakes',
    help: 'The squad stops and plants 2 lines of sharp stakes in front of it in 10 s (timber as Dig In). The stakes stop charging cavalry. They are pulled up when the squad moves 30 m away.',
    kind: 'active',
    cooldown: 60,
    duration: 10,
    lines: ['archers'],
    unlock: 'always',
  },
  {
    id: 'holdVolley',
    name: 'Hold Volley',
    help: 'Hold fire until the enemy is within 25 m, then every man fires at once with +15% accuracy. Once per fight. Shooters are not waited for: against them the squad fires as usual.',
    kind: 'toggle',
    cooldown: 0,
    duration: 0,
    lines: ['gunpowder'],
    unlock: 'always',
  },
  {
    id: 'scatter',
    name: 'Scatter',
    help: 'The riders spread out in loose order for 10 s: arrows and bullets hit them 30% less.',
    kind: 'active',
    cooldown: 40,
    duration: 10,
    lines: ['lightCav'],
    unlock: 'always',
  },
  {
    id: 'wheelAway',
    name: 'Wheel Away',
    help: 'After a charge or in a melee: the riders wheel round in an arc and pull out 30 m. Nobody gets a free blow on them for 3 s. Then they charge their target again.',
    kind: 'active',
    cooldown: 30,
    duration: 3,
    lines: ['heavyCav'],
    meleeOnly: true,
    unlock: 'always',
  },
  {
    id: 'incendiary',
    name: 'Incendiary Shot',
    help: 'Burning stones: reload takes 50% longer and they do half the damage to structures, but every hit sets the building on fire.',
    kind: 'toggle',
    cooldown: 0,
    duration: 0,
    lines: ['siege'],
    ranged: ['stone_thrower', 'trebuchet', 'warwolf'],
    unlock: 'always',
  },
  // ---- Nation abilities (play-test round 10b, docs/IDEAS_round10.md section 2) ----
  {
    id: 'palings',
    name: 'Longbow Palings',
    help: 'Each archer carried his own stake: the squad stops and drives 3 lines of sharp stakes in front of it in 8 s, at no cost. They stop charging cavalry, and are pulled up when the squad moves 30 m away.',
    kind: 'active',
    cooldown: 45,
    duration: 8,
    lines: ['archers'],
    nations: ['england'],
    units: ['en_longbowman', 'en_tudor_longbow'],
    unlock: { tech: 'longbow_palings' },
  },
  {
    id: 'hollowSquare',
    name: 'Hollow Square',
    help: 'The gunners form a hollow square in 5 s. It fires and braces bayonets against cavalry on all four sides. The square cannot move: any move order breaks it.',
    kind: 'toggle',
    cooldown: 0,
    duration: 5,
    lines: ['gunpowder'],
    nations: ['england'],
    unlock: { tech: 'hollow_square' },
  },
  {
    id: 'pila',
    name: 'Pila',
    help: 'Every man throws one heavy javelin when the enemy is 8 to 15 m away, just before contact. A pilum that sticks in a shield makes it useless for 30 s. Auto-cast is on by default.',
    kind: 'active',
    cooldown: 40,
    duration: 15,
    lines: ['spear', 'shock'],
    nations: ['rome'],
    units: ['ro_hastatus', 'ro_princeps', 'ro_legionary', 'ro_palatinus', 'ro_praetorian'],
    unlock: { tech: 'pila' },
    autoOn: true,
  },
  // Japan and Egypt (builder japan-egypt; tuning in data/japan.ts and data/egypt.ts).
  {
    id: 'metsubushi',
    name: 'Metsubushi',
    help: 'Smoke bombs: an 8 m cloud of smoke for 8 s where the Shinobi stand. Every squad shooting from it or into it aims half as well, friend or foe, and the Shinobi in it are hidden again at once (seen only from 4 m).',
    kind: 'active',
    cooldown: 60,
    duration: 8,
    lines: ['shock'],
    nations: ['japan'],
    units: ['jp_iga_shinobi'],
    unlock: { tech: 'metsubushi' },
  },
  {
    id: 'umadome',
    name: 'Umadome Fences',
    help: 'The gunners stop and plant 2 bamboo fences in front of them in 10 s (10 timber each). They stop charging cavalry and give light cover, and the men shoot through their gaps. At most 4 per squad; pulled up when the squad moves 30 m away.',
    kind: 'active',
    cooldown: 60,
    duration: 10,
    lines: ['gunpowder'],
    nations: ['japan'],
    units: ['jp_teppo_ashigaru'],
    unlock: { tech: 'umadome' },
  },
  {
    id: 'arrowStorm',
    name: 'Arrow Storm',
    help: 'For 10 s the bowmen shoot 1.5 times as fast. Then every man is tired (+0.3 fatigue).',
    kind: 'active',
    cooldown: 60,
    duration: 10,
    lines: ['archers'],
    nations: ['egypt'],
    ranged: ['shortbow', 'composite'],
    unlock: { tech: 'ta_seti' },
  },
  // Japan's key squad ability (play-test round 16, builder samurai; tuning in data/japan.ts KIRIKOMI).
  {
    id: 'kirikomi',
    name: 'Kirikomi',
    help: 'Rush an enemy within 35 m. Each warrior opens with two rapid cuts against exposed infantry, then duels for the rest of the 20 s. Braced spears and cavalry can break the rush. Survivors tire and close ranks.',
    kind: 'active',
    cooldown: 60,
    duration: 20,
    lines: ['shock'],
    nations: ['japan'],
    units: ['jp_bronze_sword', 'jp_tachi_warrior', 'jp_sohei', 'jp_samurai', 'jp_hatamoto_guard', 'jp_shinsengumi'],
    unlock: 'always',
  },
  // The signature war moves of the expansion nations (play-test round 17; tuning in data/horizonWar.ts).
  {
    id: 'feignedRetreat',
    name: 'Feigned Retreat',
    help: 'The riders turn and run 40 m. Horse archers shoot backwards as they go. Enemy squads that chase fall out of order for 8 s: their spears do not stop a charge. Then the riders turn and charge them, and kill far more. Weak against an enemy who stays put.',
    kind: 'active',
    cooldown: 45,
    duration: 0,
    lines: ['lightCav', 'heavyCav'],
    nations: ['mongols'],
    unlock: 'always',
  },
  {
    id: 'deathWhistle',
    name: 'Death Whistle',
    help: 'A shriek shakes every enemy squad within 25 m for 8 s: they shoot and fight worse. The squad charges 2 m/s faster meanwhile. A shaken squad does not mind the next whistle for 25 s. Weak against squads far apart, and against bows from far off.',
    kind: 'active',
    cooldown: 60,
    duration: 8,
    lines: ['shock'],
    nations: ['mexica'],
    unlock: 'always',
  },
  {
    id: 'stampede',
    name: 'Stampede',
    help: 'Charge an enemy within 40 m and run straight through him: every man trodden on goes down. Enemy horses within 20 m shy. Then the squad is very tired. Set spears and stakes stop it dead.',
    kind: 'active',
    cooldown: 60,
    duration: 0,
    lines: ['heavyCav'],
    nations: ['khmer'],
    meleeOnly: true,
    unlock: 'always',
  },
  {
    id: 'greekFire',
    name: 'Greek Fire',
    help: 'A jet of fire, 12 m long, for 2.5 s. It sets men, siege engines, gates and wooden works alight. Water puts men out. Use it when the enemy is close: it takes 75 s to be ready again.',
    kind: 'active',
    cooldown: 75,
    duration: 2.5,
    lines: ['spear'],
    nations: ['byzantines'],
    unlock: 'always',
  },
  {
    id: 'rocketSwarm',
    name: 'Rocket Swarm',
    help: 'Every man sends off two rocket arrows at an enemy within 42 m. They come down all over the place, hold the squads under them down and set wood alight. A packed block takes most of them, loose order few. Then the men load for 2.5 s.',
    kind: 'active',
    cooldown: 70,
    duration: 1.5,
    lines: ['archers'],
    nations: ['chinese'],
    unlock: 'always',
  },
  {
    id: 'walkingWalls',
    name: 'Walking Walls',
    help: 'The men carry big wooden shields in front: more than half of the arrows and bullets from the front stop there. The squad walks at about half pace and loads much slower. No help from the side, in a melee, or against cannon and fire.',
    kind: 'toggle',
    cooldown: 0,
    duration: 0,
    lines: ['archers', 'gunpowder'],
    nations: ['kievan_rus'],
    unlock: 'always',
  },
  {
    id: 'rollingStones',
    name: 'Rolling Stones',
    help: 'From higher ground, send nine boulders down on an enemy within 45 m. Each knocks men over on its way. It needs an enemy at least 2 m lower. No use on flat ground.',
    kind: 'active',
    cooldown: 90,
    duration: 1,
    lines: ['spear', 'archers'],
    nations: ['inca'],
    unlock: 'always',
  },
];

// ---- Tuning (docs/IDEAS_round10.md sections 3 and 5) ----

/** Set Spears: set-up time, the brace arc each side of the front, the brace added, and the cost against foot. */
export const SET_SPEARS = {
  /** Seconds from the order until the spears are set. */
  setTime: 2,
  /** Half-angle of the front the set spears stop charges from (auto brace: 60 degrees). */
  arc: 90 * DEG,
  /** Added to the weapon's brace for both set ranks. */
  brace: 0.1,
  /** Ranks that brace (the front kneels, the second levels over it). */
  ranks: 2,
  /** Melee skill taken off against foot while set (section 5). */
  skillCut: 0.05,
  /** Auto-cast: set when enemy horse comes this close in front, lift when none is within `clear` for `clearTime` s. */
  autoNear: 45,
  autoClear: 60,
  clearTime: 5,
} as const;

/** Charge!: the charge's added speed (m/s), knock-down chance floor and kill chance for men on foot. */
export const CHARGE_BOOST = {
  speed: 1,
  /** Least chance a man the charger meets is knocked over (cavalry nearly always knock). */
  knock: 0.55,
  /** Chance a knocked man is killed (foot charge 0.15, horse 0.3). */
  kill: 0.25,
  /** Auto-cast: cast when the squad's target is within this many meters (charges start at 30). */
  autoRange: 40,
} as const;

/** Plant Stakes: pieces, planting time and the distance at which they are pulled up. */
export const PLANT_STAKES = {
  pieces: 2,
  /** Seconds to plant them. */
  time: 10,
  /** The squad more than this far (m) from a stake pulls it up (section 5). */
  leash: 30,
  /** Auto-cast: the squad stood this long (s) with an enemy in front within `autoRange` m. */
  autoHalt: 3,
  autoRange: 80,
  autoArc: 60 * DEG,
} as const;

/** Hold Volley: trigger distance (m), accuracy multiplier of the held volley, and the re-arm wait (s). */
export const HOLD_VOLLEY = {
  range: 25,
  accuracy: 1.15,
  /** Seconds with no target after which the hold is armed again (a new fight). */
  rearm: 8,
} as const;

/** Scatter: share of ranged hits that still land, and the auto-cast trigger (shot at within this many s). */
export const SCATTER = {
  hitMult: 0.7,
  autoShotAt: 1.5,
} as const;

/** Wheel Away: pull-out distance and the arc's side step (m), the guard (s), and the auto-cast window after an impact (s). */
export const WHEEL_AWAY = {
  distance: 30,
  side: 9,
  /** Seconds since a charge's impact during which the squad may wheel away when not in a melee. */
  afterImpact: 6,
  /** Seconds after the cast the squad gives up riding out and stands. */
  giveUp: 15,
  autoMin: 1.5,
  autoMax: 4,
} as const;

/** Incendiary Shot: reload and structure damage multipliers, fire added per hit, and the auto-cast rule. */
export const INCENDIARY = {
  reload: 1.5,
  structure: 0.5,
  /** Fire (0 to 1) a hit adds to the building (a torch adds 0.1). */
  fire: 0.5,
  /** Auto-cast: on against buildings that burn at least this share per second (mudbrick and wood). */
  autoBurn: 0.006,
} as const;

/** Longbow Palings (England): like Plant Stakes, but 3 pieces, faster, free. */
export const PALINGS = {
  pieces: 3,
  /** Seconds to drive them in. */
  time: 8,
  /** The squad more than this far (m) from a stake pulls it up. */
  leash: 30,
  /** Auto-cast: as Plant Stakes (stood this long with an enemy in front within `autoRange` m). */
  autoHalt: 2,
  autoRange: 90,
  autoArc: 60 * DEG,
} as const;

/** Hollow Square (England, gunners): forming time, the brace on every side, and the auto-cast rule. */
export const HOLLOW_SQUARE = {
  /** Seconds to form. */
  formTime: 5,
  /** Brace against charges from any side once formed (as a pike front). */
  brace: 1,
  /** A man of the square is braced against chargers within this angle each side of where he looks (he faces outward). */
  arc: 120 * DEG,
  /** Auto-cast: form when enemy horse comes within this many meters; break when none is within `autoClear` for `clearTime` s. */
  autoNear: 50,
  autoClear: 70,
  clearTime: 6,
} as const;

/** Pila (Rome): the throw window, the shield strip and the throw itself. */
export const PILA = {
  /** The squad throws when the nearest enemy man is between these distances (m) from its front. */
  minRange: 8,
  maxRange: 15,
  /** Seconds a man's shield is useless after a pilum sticks in it. */
  strip: 30,
  /** Share of pila stopped by a shield that stick in it (the rest glance off as javelins do). */
  stick: 0.6,
  /** Seconds over which the men throw, each at his own moment (the throws ripple along the line). */
  spread: 0.5,
  /** The throw clip (the right-arm overhand throw, render clipsTorch.ts): its length and the release (s). */
  clip: TORCH.clip,
  release: TORCH.release,
  /** Farthest a thrower picks a target man (m): the rear ranks throw over the front. */
  reach: 24,
  /** Auto-cast: an enemy squad's anchor this close in front (maxRange + 10), within `autoArc` of the facing. */
  autoRange: 25,
  autoArc: 60 * DEG,
} as const;

/**
 * The pilum: a javelin with the Velites' javelin numbers (data/weapons.ts), its own object so a pilum's
 * flight can be told from a Velite's (projectiles.ts asks hooks.ts pilumHit about the shield).
 */
export const PILUM: RangedWeaponDef = { ...RANGED.javelin };

// ---- Lookups ----

/** The definition of `id`. */
export const abilityDef = (id: AbilityId): AbilityDef => BY_ID.get(id)!;

const BY_ID = new Map<AbilityId, AbilityDef>(ABILITIES.map((a) => [a.id, a]));

/** True for a known ability id (commands come from saves and the UI as plain strings). */
export const isAbilityId = (id: string): id is AbilityId => BY_ID.has(id as AbilityId);

/** True when units of type `t` have ability `a`. */
export function hasAbility(t: UnitTypeDef, a: AbilityDef): boolean {
  if (t.role !== 'military' || t.special !== null) return false;
  if (!a.lines.includes(t.line)) return false;
  if (a.nations !== undefined && !a.nations.includes(t.nation)) return false;
  if (a.units !== undefined && !a.units.includes(t.id)) return false;
  if (a.ranged !== undefined && (t.ranged === null || !a.ranged.includes(t.ranged))) return false;
  if (a.meleeOnly === true && t.ranged !== null) return false;
  return true;
}

const byType = new Map<string, readonly AbilityDef[]>();

/** The abilities units of type `t` have, in button order (cached per type id). */
export function abilitiesOf(t: UnitTypeDef): readonly AbilityDef[] {
  let list = byType.get(t.id);
  if (list === undefined) {
    list = ABILITIES.filter((a) => hasAbility(t, a));
    byType.set(t.id, list);
  }
  return list;
}
