// Which sounds army, general, field work and alarm events make (docs/TECH.md section 24.7). Pure
// TypeScript; cues are built once, so looking one up never allocates.

import type { AbilityId } from '../data/abilities';
import { isAttackOrder } from '../data/armies';
import type { FieldworkKind } from '../data/fieldworks';
import { worksMaterialOf } from '../render/effects/fieldSites';
import type { ExpansionId, NationId } from '../data/nations';
import type { DeathCause, MeleeResult, RangedResult, SimEvent, StructureHitCause } from '../sim/types';
import type { CueMode } from './economyCues';
import type { SoundId } from './sounds';

/** A sound an event makes and how it is heard (see CueMode). */
export interface SoundCue {
  readonly sound: SoundId;
  readonly mode: CueMode;
  readonly weight: number;
  /** Distance and camera height never bring a 'near' cue below this share of its level. */
  readonly floor: number;
}

export const cue = (sound: SoundId, mode: CueMode, weight = 1, floor = 0): SoundCue => ({ sound, mode, weight, floor });

const OWN_BELL = cue('bellRing', 'near', 1, 0.55);
const OWN_RELEASE = cue('bellRelease', 'near', 0.9, 0.45);
const SEEN_BELL = cue('bellToll', 'world', 0.9);
// General skills are heard where they are used (play-test round 4: no floor, silent past the reach).
const RALLY_OWN = cue('rallyCall', 'world');
const RALLY_SEEN = cue('rallyCall', 'world', 0.85);
const INSPIRE_OWN = cue('inspire', 'world');
const INSPIRE_SEEN = cue('inspire', 'world', 0.85);
const MARCH_OWN = cue('forcedMarch', 'world');
const MARCH_SEEN = cue('forcedMarch', 'world', 0.85);
const LAMENT_OWN = cue('lament', 'near', 1, 0.55);
const LAMENT_SEEN = cue('lament', 'world');
const WORKS_DONE = cue('knock', 'world', 0.7);
/** Pitching a siege camp: stakes knocked in, not a horn (play-test round 5). */
const CAMP_PITCHED = cue('knock', 'world', 0.8);
const DISARM = cue('disarm', 'world');
/** The war moves of the expansion nations (round 17); the rockets, stones and shields make their own noise too. */
const WAR_MOVE: Readonly<Record<ExpansionId, SoundCue>> = {
  mongols: cue('hooves', 'world'),
  mexica: cue('warCry', 'world'),
  khmer: cue('chargeHorn', 'world'),
  byzantines: cue('firepot', 'world'),
  haudenosaunee: cue('yell', 'world'),
  chinese: cue('volley', 'world'),
  persians: cue('rallyCall', 'world', 0.6),
  kievan_rus: cue('knock', 'world'),
  inca: cue('crumble', 'world', 0.6),
};
/** Round 18: the other squad abilities, at the click. */
const ABILITY: Partial<Record<AbilityId, SoundCue>> = {
  charge: cue('chargeHorn', 'world', 0.8),
  kirikomi: cue('warCry', 'world'),
  pila: cue('yell', 'world', 0.8),
  wheelAway: cue('hooves', 'world'),
  scatter: cue('hooves', 'world', 0.8),
  setSpears: cue('clang', 'world', 0.8),
  hollowSquare: cue('drum', 'world', 0.8),
  holdVolley: cue('drum', 'world', 0.6),
  arrowStorm: cue('whoosh', 'world'),
  incendiary: cue('torchWhoosh', 'world'),
  metsubushi: cue('firepot', 'world', 0.6),
};
/** Stakes and fences going in. */
const ABILITY_OTHER = cue('knock', 'world', 0.8);
/** The expansion heroes' own cries (round 17), and an enemy squad that falls near Itzcoatl. */
const CRY: Readonly<Record<ExpansionId, SoundCue>> = {
  mongols: cue('hooves', 'world'),
  mexica: cue('drum', 'world'),
  khmer: cue('relicChime', 'world'),
  byzantines: cue('warHorn', 'world'),
  haudenosaunee: cue('chime', 'world'),
  chinese: cue('gong', 'world'),
  persians: cue('inspire', 'world'),
  kievan_rus: cue('whoosh', 'world'),
  inca: cue('signalHorn', 'world'),
};
const CRY_PAID = cue('coins', 'world', 0.8);
/** The Last Bell (round 17): the bell itself, and what the nation's last stand sounds like. */
const LAST_BELL_TOLL = cue('bellToll', 'near', 1, 0.7);
export const LAST_STAND: Readonly<Record<NationId, SoundCue>> = {
  japan: cue('drum', 'near', 1, 0.4),
  egypt: cue('damBreak', 'near', 0.8, 0.4),
  england: cue('volley', 'near', 1, 0.4),
  rome: cue('fanfare', 'near', 0.8, 0.4),
  inca: cue('crumble', 'near', 1, 0.4),
  mexica: cue('warCry', 'near', 1, 0.4),
  mongols: cue('hooves', 'near', 1, 0.4),
  haudenosaunee: cue('yell', 'near', 1, 0.4),
  khmer: cue('chargeHorn', 'near', 1, 0.4),
  byzantines: cue('torchWhoosh', 'near', 1, 0.4),
  kievan_rus: cue('bellRing', 'near', 1, 0.5),
  chinese: cue('relicChime', 'near', 1, 0.5),
  persians: cue('warHorn', 'near', 1, 0.4),
};
const ATTACK_ORDER = cue('clang', 'ui', 0.35);
const OTHER_ORDER = cue('pageTurn', 'ui', 0.7);

/**
 * The cue of army event `e` for player `human`, or null when it makes no sound. Events the human
 * cannot see are filtered out before this (FogFilter). Attack alerts stay visual.
 */
export function armyCue(e: SimEvent, human: number): SoundCue | null {
  switch (e.kind) {
    case 'armyOrdered':
      if (e.owner !== human || e.command === undefined) return null;
      return isAttackOrder(e.command) ? ATTACK_ORDER : OTHER_ORDER;
    case 'bell':
      if (e.owner !== human) return e.on ? SEEN_BELL : null;
      return e.on ? OWN_BELL : OWN_RELEASE;
    case 'skillUsed': {
      const own = e.owner === human;
      if (e.skill === 'rally') return own ? RALLY_OWN : RALLY_SEEN;
      if (e.skill === 'inspire') return own ? INSPIRE_OWN : INSPIRE_SEEN;
      if (e.skill === 'siegeCamp') return CAMP_PITCHED;
      return own ? MARCH_OWN : MARCH_SEEN;
    }
    case 'heroAbility':
      if (e.nation !== undefined) return CRY[e.nation];
      return e.owner === human ? RALLY_OWN : RALLY_SEEN;
    case 'cryPaid':
      return CRY_PAID;
    case 'lastBell':
      return LAST_BELL_TOLL;
    case 'abilityUsed':
      return ABILITY[e.ability] ?? ABILITY_OTHER;
    case 'warMove':
      return WAR_MOVE[e.nation];
    case 'generalDied':
      return e.owner === human ? LAMENT_OWN : LAMENT_SEEN;
    case 'fieldworkDone':
      return WORKS_DONE;
    case 'trapDisarmed':
      return DISARM;
    default:
      return null;
  }
}

/** One sound of a cue list, at `weight` times its normal level. */
export interface WeightedSound {
  readonly sound: SoundId;
  readonly weight: number;
}

const WOOD_BREAKS: readonly WeightedSound[] = [{ sound: 'splinter', weight: 1 }];
const EARTH_BREAKS: readonly WeightedSound[] = [
  { sound: 'crumble', weight: 0.35 },
  { sound: 'shotThud', weight: 0.7 },
];
const METAL_BREAKS: readonly WeightedSound[] = [
  { sound: 'clang', weight: 0.6 },
  { sound: 'knock', weight: 0.6 },
];

/** Field works of `kind` breaking (null when the kind is no longer known: timber is the common case). */
export function worksBrokenCues(kind: FieldworkKind | null): readonly WeightedSound[] {
  const m = kind === null ? 'wood' : worksMaterialOf(kind);
  return m === 'earth' ? EARTH_BREAKS : m === 'metal' ? METAL_BREAKS : WOOD_BREAKS;
}

// Struck: heavy shot cracks timber and thumps into earth; bolts and blows knock; light shot ticks.
const WOOD_HEAVY: readonly WeightedSound[] = [
  { sound: 'splinter', weight: 0.8 },
  { sound: 'knock', weight: 0.9 },
];
const WOOD_BLOW: readonly WeightedSound[] = [{ sound: 'knock', weight: 0.8 }];
const WOOD_LIGHT: readonly WeightedSound[] = [{ sound: 'knock', weight: 0.35 }];
const EARTH_HEAVY: readonly WeightedSound[] = [
  { sound: 'shotThud', weight: 0.9 },
  { sound: 'thud', weight: 0.7 },
];
const EARTH_BLOW: readonly WeightedSound[] = [{ sound: 'thud', weight: 0.7 }];
const EARTH_LIGHT: readonly WeightedSound[] = [{ sound: 'thud', weight: 0.3 }];
const METAL_HEAVY: readonly WeightedSound[] = [
  { sound: 'clang', weight: 0.8 },
  { sound: 'shotThud', weight: 0.5 },
];
const METAL_BLOW: readonly WeightedSound[] = [{ sound: 'clang', weight: 0.55 }];
const METAL_LIGHT: readonly WeightedSound[] = [{ sound: 'tick', weight: 0.6 }];

/**
 * A field work of `kind` (null when unknown: timber) struck by `cause`: splinters and knocks off
 * timber, dull thuds in earth, clangs and ticks off wire and steel; heavy shot loudest. The shot's
 * own impact (a stone's crash, a fire pot's burst) is heard from its impact event.
 */
export function worksHitCues(kind: FieldworkKind | null, cause: StructureHitCause): readonly WeightedSound[] {
  const m = kind === null ? 'wood' : worksMaterialOf(kind);
  const heavy = cause === 'stone' || cause === 'roundshot';
  const light = cause === 'arrow' || cause === 'bullet' || cause === 'sling' || cause === 'firepot';
  if (m === 'earth') return heavy ? EARTH_HEAVY : light ? EARTH_LIGHT : EARTH_BLOW;
  if (m === 'metal') return heavy ? METAL_HEAVY : light ? METAL_LIGHT : METAL_BLOW;
  return heavy ? WOOD_HEAVY : light ? WOOD_LIGHT : WOOD_BLOW;
}

// ---- Blows, arrows and voices (play-test round 8) ----
// The sample-only sounds of samples.ts: silent (or their fallback synth sound) until recorded files
// for them are listed in public/sfx/manifest.json.

/** The sound of a melee blow by its result: steel rings on a parry, hits by what they struck. */
export function meleeSound(result: MeleeResult): SoundId {
  switch (result) {
    case 'parry':
      return 'clang';
    case 'shield':
      return 'shieldBash';
    case 'armor':
      return 'swordArmor';
    case 'miss':
      return 'swish';
    default:
      return 'fleshHit';
  }
}

/** An arrow's end by what it struck: the ground (a miss), a shield, armour or a man. */
export function arrowHitSound(miss: boolean, result: RangedResult): SoundId {
  if (miss) return 'arrowGround';
  if (result === 'shield') return 'arrowShield';
  if (result === 'armor') return 'tick';
  return 'arrowFlesh';
}

/** A man killed by `cause` cries out (not those who starve or freeze: they fade quietly). */
export function deathVoice(cause: DeathCause): SoundId | null {
  return cause === 'attrition' ? null : 'deathCry';
}

/** A man wounded by `cause` groans. */
export function woundVoice(cause: DeathCause): SoundId | null {
  return cause === 'attrition' ? null : 'groan';
}

/**
 * How often a voice may sound: never closer than `gap` s to the last one, only `chance` of the events
 * that pass, only within `range` m (ground distance) of the listener and with the camera at most `top` m up.
 */
export interface VoiceRule {
  readonly gap: number;
  readonly chance: number;
  readonly range: number;
  readonly top: number;
}

/** Death cries: about one in three deaths near the camera, at most about three a second. */
export const DEATH_CRY: VoiceRule = { gap: 0.3, chance: 0.35, range: 70, top: 160 };
/** Groans: a quarter of the wounds close by, at most about two a second. */
export const GROAN: VoiceRule = { gap: 0.5, chance: 0.25, range: 50, top: 130 };
/** A man's yell as he cuts one down: one kill in five close by. */
export const KILL_YELL: VoiceRule = { gap: 0.7, chance: 0.2, range: 55, top: 150 };
/**
 * The war cry (play-test round 15: "once in a blue moon"). Charge starts heard within WAR_CRY_GROUP s of
 * each other are one attack, and one attack cries at most once: WAR_CRY_CHANCE of the attacks, never within
 * WAR_CRY_COOLDOWN s of the last cry. The same for the human's charges and the enemy's seen on screen.
 */
export const WAR_CRY_CHANCE = 0.25;
export const WAR_CRY_COOLDOWN = 45;
export const WAR_CRY_GROUP = 1.5;
export const WAR_CRY: VoiceRule = { gap: WAR_CRY_COOLDOWN, chance: WAR_CRY_CHANCE, range: 220, top: 320 };
/** A squad's volley: once per loose, one squad at most every VOLLEY.gap s, squads of VOLLEY_MIN men or more. */
export const VOLLEY: VoiceRule = { gap: 1.5, chance: 1, range: 260, top: 400 };
export const VOLLEY_MIN = 6;

/** Rate limit for one voice heard from anywhere: VoiceRule over one shared clock. */
export class VoicePacer {
  private last = -1e9;

  constructor(readonly rule: VoiceRule) {}

  /**
   * True when a voice `dx`, `dz` m from the listener (camera `height` m up) may sound at `clock`;
   * `roll` is a random number in [0, 1). A voice that passes starts the gap.
   */
  allow(clock: number, dx: number, dz: number, height: number, roll: number): boolean {
    const r = this.rule;
    if (height > r.top || dx * dx + dz * dz > r.range * r.range || clock - this.last < r.gap || roll >= r.chance) return false;
    this.last = clock;
    return true;
  }
}

/** Rate limit per squad: VoiceRule with one clock per squad id. */
export class SquadPacer {
  private readonly last = new Map<number, number>();

  constructor(readonly rule: VoiceRule) {}

  /** True when squad `squad`'s voice `dx`, `dz` m from the listener may sound at `clock` (see VoicePacer). */
  allow(squad: number, clock: number, dx: number, dz: number, height: number, roll = 0): boolean {
    const r = this.rule;
    if (height > r.top || dx * dx + dz * dz > r.range * r.range || roll >= r.chance) return false;
    if (clock - (this.last.get(squad) ?? -1e9) < r.gap) return false;
    this.last.set(squad, clock);
    return true;
  }

  /** Forget squads that are gone (keeps the map small over a long match). */
  forget(squad: number): void {
    this.last.delete(squad);
  }
}

/**
 * The war cry's pacer: one cry per attack at most, not one per squad. A charge start heard less than
 * `group` s after the last heard one belongs to the same attack (so a staggered line of squads stays one
 * attack). The first of a new attack rolls once: it cries when `roll` is under the chance and the last cry
 * is at least the rule's gap ago.
 */
export class WarCryPacer {
  private groupAt = -1e9;
  private cryAt = -1e9;

  constructor(
    readonly rule: VoiceRule = WAR_CRY,
    readonly group: number = WAR_CRY_GROUP,
  ) {}

  /** A squad `dx`, `dz` m from the listener (camera `height` m up) starts a charge at `clock`: true when the attack's cry sounds now. */
  allow(clock: number, dx: number, dz: number, height: number, roll: number): boolean {
    const r = this.rule;
    if (height > r.top || dx * dx + dz * dz > r.range * r.range) return false;
    const fresh = clock - this.groupAt >= this.group;
    this.groupAt = clock;
    if (!fresh || clock - this.cryAt < r.gap || roll >= r.chance) return false;
    this.cryAt = clock;
    return true;
  }
}
