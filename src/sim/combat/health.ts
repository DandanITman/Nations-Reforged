// Squad health (play-test round 13, GDD 9.7): every squad fights from one HP pool, Rise of Nations
// style. Each man is one chunk of hpPerMan (data/counters.ts); when the pool drops past a chunk, one man
// dies (damage.ts hurtSquad). The pool is stored as Squad.hurt, the damage on the one hurt man, so the
// pool is always alive x hpPerMan - hurt: men added by a refill come at full HP, a man removed by any
// other rule takes his chunk with him, and a squad with living men never reads 0 HP. The renderer and
// UI read squadHealth() only, so they never depend on how the pool is stored.

import { WALL_MEN } from '../../data/armies';
import { hpPerMan } from '../../data/counters';
import type { Soldier, Squad } from '../types';
import { onWall } from './wallMen';

export interface SquadHealth {
  /** Current pool, 0 when the squad is dead. */
  hp: number;
  /** Pool at full strength for the squad's full size (squadSize x hpPerMan). */
  max: number;
  /** hp / max, 0 to 1. */
  share: number;
}

/** Living men of a squad. */
export function aliveMen(sq: Squad): number {
  let n = 0;
  const s = sq.soldiers;
  for (let i = 0; i < s.length; i++) if (s[i]!.alive) n++;
  return n;
}

/** Store hurt in base HP so climbing and leaving a wall always preserve the injured man's health fraction. */
export const healthScale = (sq: Squad): number => onWall(sq) ? WALL_MEN.health : 1;

/** The squad's HP pool now, including any bonus for being posted on a wall. */
export function poolHp(sq: Squad): number {
  const alive = aliveMen(sq);
  return alive > 0 ? (alive * hpPerMan(sq.type) - Math.max(0, sq.hurt)) * healthScale(sq) : 0;
}

/** Health of a squad for bars, cards and the AI. */
export function squadHealth(sq: Squad): SquadHealth {
  const max = Math.max(1, sq.type.squadSize) * hpPerMan(sq.type) * healthScale(sq);
  const hp = poolHp(sq);
  return { hp, max, share: Math.min(1, Math.max(0, hp / max)) };
}

/** True while the pool is below alive x hpPerMan: one man is hurt and healing would help. */
export const isHurt = (sq: Squad): boolean => sq.hurt > 0 && !sq.destroyed;

/**
 * The man who carries the squad's hurt (its first living soldier) while it is hurt, else null. Heal
 * timers that count per soldier (attrition.ts, priests) count on him.
 */
export function hurtMan(sq: Squad): Soldier | null {
  if (!isHurt(sq)) return null;
  const s = sq.soldiers;
  for (let i = 0; i < s.length; i++) if (s[i]!.alive) return s[i]!;
  return null;
}

/** One healing step (a city rest, a priest, a wagon: what healed one wound before round 13) restores this share of a man. */
export const WOUND_SHARE = 0.25;

/** Heal one step: WOUND_SHARE of a man's HP, never past alive x hpPerMan. Returns the HP healed. */
export const healWound = (sq: Squad): number => healSquad(sq, WOUND_SHARE * hpPerMan(sq.type) * healthScale(sq));

/** Healing steps (healWound calls) the squad still needs: 0 when unhurt, at most 1 / WOUND_SHARE. */
export const woundSteps = (sq: Squad): number =>
  isHurt(sq) ? Math.ceil(sq.hurt / (WOUND_SHARE * hpPerMan(sq.type)) - 1e-9) : 0;

/**
 * Hurt a squad by `n` healing steps without killing anyone (tests, scripted events): the pool stays
 * above (alive - 1) x hpPerMan, so at most 1 / WOUND_SHARE steps take.
 */
export function woundSquad(sq: Squad, n: number): void {
  const h = hpPerMan(sq.type);
  sq.hurt = Math.max(sq.hurt, Math.min(h - 1e-3, Math.max(0, n) * WOUND_SHARE * h - 1e-3));
}

/**
 * Heal `amount` HP of the squad's pool (all of it when omitted), never past alive x hpPerMan: the
 * dead stay dead (a refill brings new men). Returns the HP healed.
 */
export function healSquad(sq: Squad, amount = Infinity): number {
  const before = sq.hurt;
  const scale = healthScale(sq);
  sq.hurt = Math.max(0, before - Math.max(0, amount) / scale);
  return (before - sq.hurt) * scale;
}
