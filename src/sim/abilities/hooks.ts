// What combat, movement and render read of the squad abilities (play-test round 10b, data/abilities.ts).
// Each function is one ability's hook into code that other modules own: charge.ts (Set Spears, Charge!,
// Kirikomi), melee.ts (Set Spears' skill cost, Wheel Away's guard, Kirikomi's duels and blows), ranged.ts
// (Hold Volley, Scatter), artillery.ts and projectiles.ts (Incendiary Shot), movement.ts (the charge speed). This file imports only state and
// data, so combat can import it without a cycle. Every read is allocation free (hot loops).

import { CHARGE_BOOST, HOLD_VOLLEY, HOLLOW_SQUARE, INCENDIARY, PILA, PILUM, SCATTER, SET_SPEARS } from '../../data/abilities';
import { FEINT, STAMPEDE, WALLS, WHISTLE } from '../../data/horizonWar';
import { KIRIKOMI } from '../../data/japan';
import { MELEE, type RangedWeaponDef, type ShieldSize } from '../../data/weapons';
import { BRACE_MIN, GANG_PULL, SPEARS_HOME, SPEARS_HOME_MAX } from '../combat/constants';
import { lured, shy } from '../nations/warState';
import { isBracing, isDown, type CombatState, type SquadCombat } from '../combat/state';
import type { RangedResult, Soldier, Squad } from '../types';
import type { SquadMotion } from '../units/motion';
import type { World } from '../World';
import { live, slotOf } from './state';

// ---- Set Spears ----

/** True while the squad's spears are set (after their set-up time). */
export const spearsSet = (sq: Squad): boolean => live(sq, 'setSpears');

/** True from the moment Set Spears is switched on (setting up or set): the squad does not go after foes. */
export const spearsOn = (sq: Squad): boolean => slotOf(sq, 'setSpears')?.on === true;

/**
 * stepBracing's hook (combat/charge.ts): a set squad's first SET_SPEARS.ranks ranks hold the brace with no
 * charger near (men in a duel, knocked down or in the middle of another clip excepted). True when the
 * squad is set (it then holds its ground like a squad bracing against a charge). A man stepping out to a
 * lone enemy (melee.ts swarm, play-test round 15: his `cs.seek` pick) stands up and goes. After that
 * pick (and any duel it led to) he walks back to his slot (`m`, the squad's layout) and braces there:
 * within SPEARS_HOME of it, or SPEARS_HOME_MAX s on when he cannot reach it (`cs.homeAt`). A man who
 * only fought from his place braces where he stands.
 */
export function holdSpears(sq: Squad, time: number, cs: CombatState, m: SquadMotion): boolean {
  if (!live(sq, 'setSpears')) return false;
  const n = Math.max(1, sq.files) * SET_SPEARS.ranks;
  const soldiers = sq.soldiers;
  const homeAt = cs.homeAt;
  const c = Math.cos(sq.facing);
  const s = Math.sin(sq.facing);
  const ax = sq.anchor.x;
  const az = sq.anchor.z;
  for (let i = 0; i < soldiers.length; i++) {
    const so = soldiers[i]!;
    if (!so.alive || so.slot >= n || isDown(so, time)) continue;
    if (so.foe !== -1) {
      // A duel keeps a man who stepped out on his walk home. A man who fought from his place braces
      // where he stands as before: a front shaken by a cavalry clash must not stay unbraced.
      if (!Number.isNaN(homeAt[so.id]!)) homeAt[so.id] = time;
      continue;
    }
    if (cs.seek[so.id] !== -1) {
      homeAt[so.id] = time;
      if (so.action === 'brace') so.actionDur = 0;
      continue;
    }
    const a = so.action;
    if (a !== 'none' && a !== 'brace' && time < so.actionStart + so.actionDur) continue;
    // Out of his slot after a fight: he walks home (movement.ts) and braces there.
    const out = homeAt[so.id]!;
    if (!Number.isNaN(out)) {
      const lx = m.ox[so.slot] ?? 0;
      const lz = m.oz[so.slot] ?? 0;
      const dx = ax + lx * c + lz * s - so.pos.x;
      const dz = az - lx * s + lz * c - so.pos.z;
      if (dx * dx + dz * dz > SPEARS_HOME * SPEARS_HOME && time - out < SPEARS_HOME_MAX) {
        if (a === 'brace') so.actionDur = 0;
        continue;
      }
      homeAt[so.id] = Number.NaN;
    }
    if (!isBracing(so, time)) {
      so.action = 'brace';
      so.actionStart = time;
    }
    so.actionDur = time - so.actionStart + 0.5;
  }
  return true;
}

/**
 * Melee skill a man of `sq` loses fighting a man of `foe` (section 5: set spears fight foot a little
 * worse). 0 for every other pair.
 */
export function spearsSkillCut(sq: Squad, foe: Squad): number {
  return foe.type.mount === 'none' && live(sq, 'setSpears') ? SET_SPEARS.skillCut : 0;
}

/**
 * Brace a man of a set squad adds against a charger coming from `fromAngle` (world facing angle from the
 * man to the charger): SET_SPEARS.brace inside the wider arc. Returns -1 when the charger comes from
 * outside the arc (behind the set front: the man is not braced against it), 0 when the squad is not set.
 */
export function setBrace(sq: Squad, so: Soldier, fromAngle: number): number {
  if (!live(sq, 'setSpears')) return 0;
  let d = fromAngle - so.facing;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d) <= SET_SPEARS.arc ? SET_SPEARS.brace : -1;
}

// ---- Charge! ----

/** Speed (m/s) added to the squad's charge burst: the fastest of its running abilities (Charge!, Kirikomi, the war moves). */
export function chargeBoost(sq: Squad): number {
  if (live(sq, 'kirikomi')) return KIRIKOMI.speed;
  if (live(sq, 'deathWhistle')) return WHISTLE.speed;
  if (feintCharge(sq)) return FEINT.speed;
  return live(sq, 'charge') ? CHARGE_BOOST.speed : 0;
}

/** True while the beasts of the squad stampede (round 17). */
export const stampeding = (sq: Squad): boolean => live(sq, 'stampede');

/**
 * How far out (m) the last sprint of a charge begins, instead of CHARGE_BURST (round 18): a stampede runs
 * flat out from the start, Charge! sprints from twice as far, so the click shows at once.
 */
export function burstRange(sq: Squad, usual: number): number {
  return stampeding(sq) ? Infinity : live(sq, 'charge') ? usual * 2 : usual;
}

/** True while the squad's next charge knocks men flat as cavalry do (Charge!). */
export const chargeKnocks = (sq: Squad): boolean => live(sq, 'charge');

// ---- Hold Volley ----

/** heldVolley results: volley as usual, hold fire, or the held volley was just given. */
export const VOLLEY_GO = 0;
export const VOLLEY_HOLD = 1;
export const VOLLEY_FIRED = 2;

/**
 * stepVolley's hook (combat/ranged.ts): while Hold Volley is on and armed (slot.n 1), a squad shooting at
 * foot or horse (not at shooters) holds fire until the target's edge is within HOLD_VOLLEY.range of its
 * centre. Then every loaded man in range aims at once for exactly `aim` seconds, so all fire on the same
 * tick, and the shots get HOLD_VOLLEY.accuracy (volleyAim) until they are away. The hold is spent until
 * the fight ends (effects/holdVolley.ts arms it again).
 */
export function heldVolley(cs: CombatState, sq: Squad, sc: SquadCombat, tsq: Squad | undefined, tsc: SquadCombat, range: number, aim: number, time: number): number {
  const s = slotOf(sq, 'holdVolley');
  if (s === null || !s.live || s.n !== 1) return VOLLEY_GO;
  if (tsq !== undefined && tsq.type.ranged !== null) return VOLLEY_GO;
  if (Math.hypot(tsc.cx - sc.cx, tsc.cz - sc.cz) - tsc.radius > HOLD_VOLLEY.range) return VOLLEY_HOLD;
  let n = 0;
  const soldiers = sq.soldiers;
  for (let i = 0; i < soldiers.length; i++) {
    const so = soldiers[i]!;
    if (!so.alive || so.foe !== -1 || isDown(so, time) || so.action === 'aim' || so.action === 'fire' || so.reload > 0) continue;
    if (Math.hypot(tsc.cx - so.pos.x, tsc.cz - so.pos.z) - tsc.radius > range) continue;
    so.action = 'aim';
    so.actionStart = time;
    so.actionDur = aim;
    cs.aimX[so.id] = tsc.cx;
    cs.aimZ[so.id] = tsc.cz;
    n++;
  }
  if (n === 0) return VOLLEY_HOLD;
  s.n = 0;
  s.until = time + aim + 0.25;
  return VOLLEY_FIRED;
}

/** Accuracy multiplier of the squad's shots now: the held volley's +15 percent while it is in the air. */
export function volleyAim(sq: Squad, time: number): number {
  const s = slotOf(sq, 'holdVolley');
  return s !== null && time < s.until ? HOLD_VOLLEY.accuracy : 1;
}

// ---- Scatter ----

/** Share of ranged hits that land on the squad: less while it is scattered. */
export const scatterHit = (sq: Squad): number => (live(sq, 'scatter') ? SCATTER.hitMult : 1);

// ---- Wheel Away ----

/** True while the squad wheels away (or turns to feign a retreat): no blow lands on it (no free hits on the riders pulling out). */
export const wheeling = (sq: Squad): boolean => live(sq, 'wheelAway') || live(sq, 'feignedRetreat');

// ---- Incendiary Shot ----

/** True while the engine shoots burning stones. */
export const incendiary = (sq: Squad | null): boolean => sq !== null && live(sq, 'incendiary');

/** Reload multiplier of an engine's next shot (Incendiary Shot loads slower). */
export const incendiaryReload = (sq: Squad): number => (live(sq, 'incendiary') ? INCENDIARY.reload : 1);

// ---- Pila ----

/**
 * Shields made useless by a pilum stuck in them, per squad (Rome's Pila, effects/pila.ts): soldier ids
 * and the sim time each shield is useless until, and the latest of those times (a quick no). Beside
 * the squad, not in the save (saves replay the commands). Grown only when a shield is stripped.
 */
interface Stripped {
  ids: number[];
  until: number[];
  last: number;
}

const stripped = new WeakMap<Squad, Stripped>();

/**
 * Sim time until which soldier `so` of `sq` has no use of his shield (a pilum stuck in it), or
 * -Infinity. Allocation free: one WeakMap read, then a scan of the squad's stripped men while any are.
 */
export function shieldStripUntil(sq: Squad, so: Soldier): number {
  const s = stripped.get(sq);
  if (s === undefined) return -Infinity;
  const ids = s.ids;
  for (let i = 0; i < ids.length; i++) if (ids[i] === so.id) return s.until[i]!;
  return -Infinity;
}

/**
 * The shield soldier `so` of `sq` fights with at `time`: the squad's, or 'none' while a pilum is stuck
 * in it. Read per missile (tables.ts shieldBlockOn) and per blow (melee.ts land): a hot loop, allocation
 * free, and a squad without shields or without a strip costs one compare or one WeakMap read.
 */
export function shieldOf(sq: Squad, so: Soldier, time: number): ShieldSize {
  const shield = sq.type.shield;
  if (shield === 'none') return shield;
  // Japan's Kirikomi (round 16): men who broke ranks to cut in do not cover with a shield.
  if (sq.type.nation === 'japan' && live(sq, 'kirikomi')) return 'none';
  const s = stripped.get(sq);
  if (s === undefined || !(time < s.last)) return shield;
  return time < shieldStripUntil(sq, so) ? 'none' : shield;
}

/** Make soldier `so`'s shield useless until sim time `until` (a pilum stuck in it). */
export function stripShield(sq: Squad, so: Soldier, until: number): void {
  let s = stripped.get(sq);
  if (s === undefined) {
    s = { ids: [], until: [], last: -Infinity };
    stripped.set(sq, s);
  }
  // The man's own place, else the place of a strip that is over (it ended PILA.strip before `until`), else a new one.
  const now = until - PILA.strip;
  let k = s.ids.indexOf(so.id);
  for (let i = 0; i < s.until.length && k < 0; i++) if (s.until[i]! <= now) k = i;
  if (k < 0) {
    s.ids.push(so.id);
    s.until.push(until);
  } else {
    s.ids[k] = so.id;
    s.until[k] = Math.max(s.until[k]!, until);
  }
  if (until > s.last) s.last = until;
}

/**
 * projectiles.ts's hook when a missile reaches its man: a pilum (PILUM) his shield stopped sticks in it
 * with chance PILA.stick, and the shield is useless for PILA.strip s. Velites' javelins never stick.
 */
export function pilumHit(world: World, weapon: RangedWeaponDef, tsq: Squad, target: Soldier, result: RangedResult): void {
  if (weapon !== PILUM || result !== 'shield' || !target.alive) return;
  const time = world.time;
  if (shieldOf(tsq, target, time) === 'none' || !world.rng.chance(PILA.stick)) return;
  stripShield(tsq, target, time + PILA.strip);
}

// ---- Hollow Square ----

/**
 * True from the moment the Hollow Square is switched on (forming or formed): the men take the square's
 * slots (units/motion.ts), the squad does not turn, and its bracing is the square's (charge.ts).
 */
export const squareOn = (sq: Squad): boolean => sq.type.line === 'gunpowder' && slotOf(sq, 'hollowSquare')?.on === true;

/** True once the square is formed (HOLLOW_SQUARE.formTime after the order): it braces on every face and fires from every face. */
export const squareLive = (sq: Squad): boolean => sq.type.line === 'gunpowder' && live(sq, 'hollowSquare');

/**
 * resolveImpacts' hook (combat/charge.ts): brace a man of a formed square meets a charger coming from
 * `fromAngle` (world facing angle from the man to the charger) with. HOLLOW_SQUARE.brace when he looks
 * within HOLLOW_SQUARE.arc of it and is not in a duel or down; else 0. The men face outward on every
 * face, so a charge at any side meets them braced.
 */
export function squareBrace(sq: Squad, so: Soldier, fromAngle: number, time: number): number {
  if (sq.type.line !== 'gunpowder' || so.foe !== -1 || !live(sq, 'hollowSquare') || isDown(so, time)) return 0;
  let d = fromAngle - so.facing;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d) <= HOLLOW_SQUARE.arc ? HOLLOW_SQUARE.brace : 0;
}

// ---- Kirikomi (Japan, round 16) ----

/** True while the squad cuts in (Kirikomi): loose order, duels, no shields (effects/kirikomi.ts). */
export const kirikomiOn = (sq: Squad): boolean => live(sq, 'kirikomi');

/**
 * Two opening cuts per man. Spent on starting a swing, even if a flinch or a
 * falling opponent interrupts it. A second enemy never resets the combo.
 */
const cuts = new WeakMap<Squad, { used: Uint8Array; until: number }>();

/** Prepare both cuts per soldier. A timed Charge uses the same allowance as Kirikomi. */
export function armCuts(sq: Squad, until = 0): void {
  let c = cuts.get(sq);
  if (c === undefined || c.used.length < sq.soldiers.length) {
    c = { used: new Uint8Array(sq.soldiers.length), until };
    cuts.set(sq, c);
  }
  c.until = until;
  c.used.fill(0);
}

export function cuttingIn(sq: Squad, time: number): boolean {
  return sq.type.nation === 'japan' && sq.type.line === 'shock' && !sq.retreating &&
    (kirikomiOn(sq) || (cuts.get(sq)?.until ?? 0) > time);
}

/** A charge cannot cut through a pike line, a square, a testudo or a mounted opponent. */
export function openCut(sq: Squad, target: Squad, i: number, time: number): number {
  if (!cuttingIn(sq, time) || target.type.mount !== 'none' || target.testudo || squareLive(target) ||
      MELEE[target.type.melee].brace > BRACE_MIN || target.type.special !== null) return 0;
  const c = cuts.get(sq);
  if (!c || i >= c.used.length || c.used[i]! >= 2) return 0;
  const next = c.used[i]! + 1;
  c.used[i] = next;
  return next;
}

/** Melee skill a man of `sq` gains while it cuts in (his blows and his guard). Allocation free. */
export const kirikomiSkill = (sq: Squad): number => (live(sq, 'kirikomi') ? KIRIKOMI.skill : 0);

/**
 * Opening cuts against exposed foot. A spear or pike blow on a man cutting in
 * (no shield, no ranks) does KIRIKOMI.spearTaken.
 */
export function kirikomiBlow(asq: Squad, a: Soldier, bsq: Squad, time: number): number {
  let m = 1;
  if (a.actionDur === KIRIKOMI.swingDur && cuttingIn(asq, time)) {
    const used = cuts.get(asq)?.used[asq.soldiers.indexOf(a)];
    m = used === 1 ? KIRIKOMI.firstBlow : KIRIKOMI.returnBlow;
  }
  if (live(bsq, 'kirikomi') && MELEE[asq.type.melee].brace > BRACE_MIN) m *= KIRIKOMI.spearTaken;
  return m;
}

/**
 * melee.ts's gang-up pull (GANG_PULL: an enemy who already fights counts that much nearer). Men cutting
 * in pick a free foe first instead (the pull turns into a push of KIRIKOMI.duelPush): duels, man against man.
 */
export const duelPull = (sq: Squad): number => (live(sq, 'kirikomi') ? -KIRIKOMI.duelPush : GANG_PULL);

/** resolveImpacts' hook: kill chance multiplier of a cavalry charge (`horse`) on men of `esq` (KIRIKOMI.cavTaken while they cut in). */
export const chargeTaken = (esq: Squad, horse: boolean): number => (horse && live(esq, 'kirikomi') ? KIRIKOMI.cavTaken : 1);

// ---- The war moves of the expansion nations (round 17, data/horizonWar.ts) ----

/** True while Mongol riders run in a Feigned Retreat, and while they charge back out of it. */
export const feigning = (sq: Squad): boolean => sq.type.nation === 'mongols' && feintPhase(sq) === 0;
export const feintCharge = (sq: Squad): boolean => sq.type.nation === 'mongols' && feintPhase(sq) === 1;
function feintPhase(sq: Squad): number {
  const s = slotOf(sq, 'feignedRetreat');
  return s !== null && s.on ? s.n : -1;
}

/** resolveImpacts' hooks: men who chased a feint do not brace; the charge out of it kills more; shy horses hit softer. */
export const outOfOrder = (sq: Squad, time: number): boolean => lured(sq, time);
export const feintKill = (sq: Squad, esq: Squad, time: number): number => (feintCharge(sq) ? (lured(esq, time) ? FEINT.killLured : FEINT.kill) : 1);
export const shyForce = (sq: Squad, time: number): number => (shy(sq, time) ? STAMPEDE.shyForce : 1);

/** True while the squad carries its Walking Walls, and what loading behind them costs. */
export const wallsUp = (sq: Squad): boolean => sq.type.nation === 'kievan_rus' && live(sq, 'walkingWalls');
export const wallsReload = (sq: Squad): number => (wallsUp(sq) ? WALLS.reload : 1);

/** True while a war move of its own drives the riders (Feigned Retreat, Stampede): the army brain leaves them alone. */
export const ownRide = (sq: Squad): boolean => feintPhase(sq) >= 0 || slotOf(sq, 'stampede')?.on === true;
