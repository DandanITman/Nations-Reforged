// Army strength (docs/TECH.md section 24.2): soldiers weighted by line. The brain compares its own
// strength with the enemy strength it sees near a target against the doctrine's engage ratio.

import { GENERAL_AURA } from '../../data/armies';
import { MELEE_COUNTER, RANGED_COUNTER, unitClass, type UnitClass } from '../../data/counters';
import { STRUCTURE_FIRE, TOWER_FIRE } from '../../data/forts';
import { CHINESE_TROOP_HEALTH } from '../../data/horizonUnits';
import type { UnitLine, UnitTypeDef } from '../../data/units';
import { RANGED } from '../../data/weapons';
import type { Building, Squad } from '../types';

/**
 * Fighting weight of one soldier by line. A horseman is worth about two foot soldiers, a heavy one
 * three; a gun crew of 4 serving a field gun counts as a strong squad; siege crews fight poorly.
 */
export const LINE_WEIGHT: Readonly<Record<UnitLine, number>> = {
  spear: 1,
  shock: 1.2,
  archers: 0.9,
  gunpowder: 1.1,
  lightCav: 2,
  heavyCav: 3,
  siege: 0.8,
  artillery: 3,
  support: 0.6,
};

/** A general is one officer on a horse with a guard's skill. */
export const GENERAL_WEIGHT = 4;
/** A hero (sim/heroes) is one famous rider who fights like a squad of heavy horse. */
export const HERO_WEIGHT = 6;
/** Civil units (citizens, scouts, carts) barely fight. */
export const CIVIL_WEIGHT = 0.25;
/** A chariot carries a fighter, a driver and 2 horses. */
export const CHARIOT_MULT = 1.5;
/** Each veterancy rank adds this share. */
export const RANK_BONUS = 0.1;
/** A retreating squad counts for this share. */
export const RETREAT_SHARE = 0.3;

/** Weight of one soldier of `type` (before rank). */
export function soldierWeight(type: UnitTypeDef): number {
  // A full pride is worth about two Classical shock squads in a field fight.
  if (type.role === 'guard') return type.melee === 'claw' ? 10 : type.skill * 2;
  if (type.role !== 'military') return CIVIL_WEIGHT;
  if (type.special === 'general') return GENERAL_WEIGHT;
  if (type.special === 'hero') return HERO_WEIGHT;
  // A six-elephant herd can fight four squads of eight knights in the open (docs/ARMY_BALANCE.md).
  if (type.melee === 'tusks') return 16;
  const w = LINE_WEIGHT[type.line];
  if (type.nation === 'chinese' && !type.special) return w * CHINESE_TROOP_HEALTH;
  return type.mount === 'chariot' ? w * CHARIOT_MULT : w;
}

/** Living soldiers of a squad. */
export function aliveOf(sq: Squad): number {
  if (sq.destroyed) return 0;
  let n = 0;
  const s = sq.soldiers;
  for (let i = 0; i < s.length; i++) if (s[i]!.alive) n++;
  return n;
}

/** Strength of a squad with `alive` living soldiers: soldiers x line weight and rank, less while retreating. */
export function strengthOf(sq: Squad, alive: number): number {
  if (alive <= 0) return 0;
  let s = alive * soldierWeight(sq.type) * (1 + RANK_BONUS * sq.rank);
  if (sq.retreating) s *= RETREAT_SHARE;
  return s;
}

/** Strength of a squad now. */
export const squadStrength = (sq: Squad): number => strengthOf(sq, aliveOf(sq));

// ---- Weighing a fight (play-test round 16b, armybrain: "units don't just suicide") ----
// Before it commits, and every few seconds in a fight, an army weighs itself against the enemy in the
// fight: the line weights above, times what each squad's class does to the enemy's mix (data/counters.ts),
// shooters with or without a line of foot in front of them, the general's aura, men on walls, and the
// towers in reach.

/** A side's shooters count this much more with own foot or riders to stand behind (at least half the shooters' strength)... */
export const RANGED_COVERED = 1.2;
/** ...and this much less with none, or under a fifth of it (archers without cover are ridden down). */
export const RANGED_BARE = 0.7;
const COVER_BARE = 5;
/**
 * Round 16b (weigh): a gun squad (a volley weapon) that stands (Weighed.stand) counts this much against the
 * enemy's hand-to-hand foot, in place of RANGED_COVERED or RANGED_BARE, with a line in front of it or not. That
 * foot must close on it through the closing volley (combat/ranged.ts CLOSE_VOLLEY, volleyStops).
 * Measured (tests/sim/scenarioWeigh.test.ts, Attack Area at 4 standing musketeer squads, 3 seeds each): 4 to 6
 * samurai squads (1 to 1.5 times their price) lose 70 to 98 percent of their men and kill 0 to 50 percent; 7
 * win 2 of 3; 8 (twice the price) win 3 of 3 with 31 to 36 percent lost. 3.5 weighs 4 against 4 at 0.52, 6 at
 * 0.77, 8 at 1.01 (it was 2.53 for 4: "sure"). A gun squad of the same price alone against one sword squad
 * (scenarioGuns: wins 73 percent) weighs 2.1 to 1, a little high: a line of gun squads covers its neighbours.
 * Pikes are not counted here (4 pike squads beat 3 gun squads of their price 16 of 16), nor horse (it rides
 * gunners down: 0 of 24). A gun squad on the move, or one of an army that weighs whether to close (caution.ts
 * weighPlace), gets none: the closing volley is the standing side's.
 */
export const GUN_CLOSE = 3.5;
/** A squad within its general's aura (GENERAL_AURA.radius) counts this much more. */
export const AURA_EDGE = 1.06;
/** Men on a wall count this much more (cover, range), and foot cannot reach them. */
export const WALL_EDGE = 1.5;
/** An engine crew that cannot fight squads (a ram, a ladder, a stone thrower) counts this share in a field fight. */
export const CREW_SHARE = 0.25;
/** A general keeps behind the line and does not fight (GDD 10.2): he counts this share of his weight in a weighing (his aura counts on the squads near him). */
export const GENERAL_SHARE = 0.25;
/** A field gun crew counts this share of its line weight in a weighing: in a fight at close quarters it shoots little (30 s a shot, friends in the way). */
export const GUN_SHARE = 0.4;
/** A tower of 4 arrows every 6 s counts as this much strength (about a small archer squad that cannot be cut down); others by their volleys. */
export const TOWER_VALUE = 9;
const TOWER_RATE = 4 / 6;

/** One side's squad in a weighing: its type, its strength (line weights), where it stands, and whether it stands on a wall. */
export interface Weighed {
  type: UnitTypeDef;
  strength: number;
  x: number;
  z: number;
  wall: boolean;
  /** It stands and the other side must close on it (a gun squad then counts GUN_CLOSE against foot). Absent: false. */
  stand?: boolean;
}

const CLASSES: readonly UnitClass[] = ['spear', 'foot', 'archer', 'gun', 'cav', 'siege', 'civil', 'beast'];
const mix: Record<UnitClass, number> = { spear: 0, foot: 0, archer: 0, gun: 0, cav: 0, siege: 0, civil: 0, beast: 0 };

/** True when a squad of this type shoots enemy squads (bows, guns, field guns and bolt throwers; not rams, ladders or stone engines). */
export function shootsSquads(t: UnitTypeDef): boolean {
  if (t.ranged === null) return false;
  return t.gun === null || t.line === 'artillery';
}

/** True when a squad of this type shoots squads in volleys by rank (gun squads; not field guns). */
export const volleys = (t: UnitTypeDef): boolean => t.ranged !== null && t.gun === null && RANGED[t.ranged].volley;

/** True when a squad of this type fights hand to hand in the line (foot and riders). */
const fightsHand = (t: UnitTypeDef): boolean => t.role === 'guard' ||
  (t.role === 'military' && t.ranged === null && t.gun === null && t.special !== 'general');

/**
 * The fighting value of `side` against `other`: every squad's strength times the mean counter of its
 * class against the other side's mix (missile counters for shooters), times RANGED_COVERED or RANGED_BARE
 * for shooters (GUN_CLOSE for standing gun squads against hand-to-hand foot), AURA_EDGE near the side's own general,
 * WALL_EDGE on a wall, CREW_SHARE for crews that cannot fight squads.
 */
export function sideValue(side: readonly Weighed[], other: readonly Weighed[]): number {
  let total = 0;
  for (let k = 0; k < CLASSES.length; k++) mix[CLASSES[k]!] = 0;
  for (let i = 0; i < other.length; i++) {
    const o = other[i]!;
    mix[unitClass(o.type)] += o.strength;
    total += o.strength;
  }
  let hands = 0;
  let shooters = 0;
  let gx = Number.NaN;
  let gz = Number.NaN;
  for (let i = 0; i < side.length; i++) {
    const s = side[i]!;
    if (s.strength <= 0) continue;
    if (fightsHand(s.type)) hands += s.strength;
    else if (shootsSquads(s.type)) shooters += s.strength;
    if (s.type.special === 'general') {
      gx = s.x;
      gz = s.z;
    }
  }
  // By strength: a remnant of four spearmen does not cover two archer squads.
  const cover = shooters === 0 ? 1 : hands * 2 >= shooters ? RANGED_COVERED : hands * COVER_BARE < shooters ? RANGED_BARE : 1;
  let v = 0;
  for (let i = 0; i < side.length; i++) {
    const s = side[i]!;
    if (s.strength <= 0) continue;
    const shoots = shootsSquads(s.type);
    const volley = shoots && s.stand === true && volleys(s.type);
    let w = s.strength;
    if (total > 0) {
      const row = (shoots ? RANGED_COUNTER : MELEE_COUNTER)[unitClass(s.type)];
      let edge = 0;
      for (let k = 0; k < CLASSES.length; k++) {
        const cl = CLASSES[k]!;
        // A gun squad that stands: GUN_CLOSE on the enemy's hand-to-hand foot, its cover on the rest.
        if (mix[cl] > 0) edge += mix[cl] * (row[cl] ?? 1) * (volley ? (cl === 'foot' ? GUN_CLOSE : cover) : 1);
      }
      w *= edge / total;
    } else if (volley) w *= cover;
    if (shoots && !volley) w *= cover;
    else if (s.type.gun !== null) w *= CREW_SHARE;
    if (s.type.special === 'general') w *= GENERAL_SHARE;
    if (s.type.line === 'artillery' && s.type.gun !== null) w *= GUN_SHARE;
    if (s.wall) w *= WALL_EDGE;
    if (gx === gx && s.type.special !== 'general' && Math.hypot(s.x - gx, s.z - gz) <= GENERAL_AURA.radius) w *= AURA_EDGE;
    v += w;
  }
  return v;
}

/**
 * What a finished shooting structure adds to its side of a weighing: TOWER_VALUE for a tower of 4 arrows
 * every 6 s, others in proportion to `shots` (its volley now, combat/structureFire.ts structureShots) over
 * its period. 0 when it does not shoot.
 */
export function towerValue(b: Building, shots: number): number {
  if (b.state !== 'done' || shots <= 0) return 0;
  const fire = b.type === 'tower' ? TOWER_FIRE[b.fort?.weapon ?? 'arrows'] : STRUCTURE_FIRE[b.type as keyof typeof STRUCTURE_FIRE];
  if (fire === undefined || fire.period <= 0) return 0;
  return (TOWER_VALUE * (shots / fire.period)) / TOWER_RATE;
}
