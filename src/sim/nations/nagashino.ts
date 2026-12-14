// Nagashino Volley (play-test round 10b, Japan's signature; data/japan.ts NAGASHINO; builder japan-egypt):
// a general skill (generals/index.ts castSkill). The general raises his arm (the sim 'point' action); when
// it drops, NAGASHINO.signal seconds later, every own hand gun squad that was within his aura fires its
// next volley together: each loaded man in range aims for the same time, so all shots leave on one tick,
// at NAGASHINO.aim times their chance. Then for NAGASHINO.fast seconds the squad reloads NAGASHINO.reload
// times as long. A squad with no target in range keeps the volley ready
// for NAGASHINO.wait seconds. State lives in a WeakMap beside each squad (not saved: saves replay the
// command). Hooks are allocation free (combat/ranged.ts calls them per volley and per shot).

import { GENERAL_SKILLS } from '../../data/armies';
import { isGunId } from '../../data/forge';
import { NAGASHINO } from '../../data/japan';
import { isDown, type CombatState, type SquadCombat } from '../combat/state';
import type { Soldier, Squad } from '../types';
import type { World } from '../World';

interface Signal {
  /** Sim time the arm drops (the volley may go), and the time a volley not yet given lapses. */
  dropAt: number;
  lapse: number;
  /** The signal volley is still to be given. */
  armed: boolean;
  /** Its shots aim better until this time; its men reload faster until `fastUntil`. */
  aimUntil: number;
  fastUntil: number;
}

const signals = new WeakMap<Squad, Signal>();

/** True for a squad of hand gunners (foot or mounted), the squads the signal reaches. */
export const handGuns = (sq: Squad): boolean =>
  sq.type.role === 'military' && sq.type.ranged !== null && sq.gun === null && isGunId(sq.type.ranged);

/** Lead soldier of a squad, or undefined. */
function leadOf(sq: Squad): Soldier | undefined {
  const s = sq.soldiers;
  for (let i = 0; i < s.length; i++) if (s[i]!.alive) return s[i];
  return undefined;
}

/**
 * Cast by general `g` standing at (gx, gz): he raises his arm, and every own hand gun squad within the
 * skill's radius gets the signal. Returns how many squads got it.
 */
export function signalVolley(world: World, g: Squad, gx: number, gz: number): number {
  const time = world.time;
  const lead = leadOf(g);
  if (lead !== undefined && lead.foe === -1) {
    lead.action = 'point';
    lead.actionStart = time;
    lead.actionDur = NAGASHINO.point;
  }
  const r = GENERAL_SKILLS.nagashino.radius;
  const r2 = r * r;
  let n = 0;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const s = squads[q]!;
    if (s.owner !== g.owner || s.destroyed || s.garrison >= 0 || !handGuns(s)) continue;
    const dx = s.anchor.x - gx;
    const dz = s.anchor.z - gz;
    if (dx * dx + dz * dz > r2) continue;
    let sig = signals.get(s);
    if (sig === undefined) {
      sig = { dropAt: 0, lapse: 0, armed: false, aimUntil: -Infinity, fastUntil: -Infinity };
      signals.set(s, sig);
    }
    sig.dropAt = time + NAGASHINO.signal;
    sig.lapse = sig.dropAt + NAGASHINO.wait;
    sig.armed = true;
    n++;
  }
  return n;
}

/** signalHold results: volley as usual, hold fire, or the signal volley was just given. */
export const SIGNAL_GO = 0;
export const SIGNAL_HOLD = 1;
export const SIGNAL_FIRED = 2;

/**
 * stepVolley's hook (combat/ranged.ts), before its rank volley: while the squad holds a signal, it waits
 * for the arm to drop, then every loaded free man within `range` of the target aims for exactly `aim`
 * seconds at once. A lapsed signal lets the squad volley as usual.
 */
export function signalHold(cs: CombatState, sq: Squad, tsc: SquadCombat, range: number, aim: number, time: number): number {
  const sig = signals.get(sq);
  if (sig === undefined || !sig.armed) return SIGNAL_GO;
  if (time >= sig.lapse) {
    sig.armed = false;
    return SIGNAL_GO;
  }
  if (time < sig.dropAt) return SIGNAL_HOLD;
  let n = 0;
  const soldiers = sq.soldiers;
  for (let i = 0; i < soldiers.length; i++) {
    const so = soldiers[i]!;
    if (!so.alive || so.foe !== -1 || isDown(so, time) || so.action === 'aim' || so.action === 'fire' || so.reload > 0) continue;
    const dx = tsc.cx - so.pos.x;
    const dz = tsc.cz - so.pos.z;
    if (Math.sqrt(dx * dx + dz * dz) - tsc.radius > range) continue;
    so.action = 'aim';
    so.actionStart = time;
    so.actionDur = aim;
    cs.aimX[so.id] = tsc.cx;
    cs.aimZ[so.id] = tsc.cz;
    n++;
  }
  if (n === 0) return SIGNAL_HOLD;
  sig.armed = false;
  sig.aimUntil = time + aim + 0.25;
  sig.fastUntil = time + aim + NAGASHINO.fast;
  return SIGNAL_FIRED;
}

/** Accuracy multiplier of the squad's shots now: the signal volley's while it is in the air. */
export function signalAim(sq: Squad, time: number): number {
  const sig = signals.get(sq);
  return sig !== undefined && time < sig.aimUntil ? NAGASHINO.aim : 1;
}

/** Reload time multiplier of the squad's next reload: faster for a while after the signal volley. */
export function signalReload(sq: Squad, time: number): number {
  const sig = signals.get(sq);
  return sig !== undefined && time < sig.fastUntil ? NAGASHINO.reload : 1;
}

/** True while the squad waits for (or holds) a signal volley (tests, UI). */
export function signalArmed(sq: Squad): boolean {
  return signals.get(sq)?.armed === true;
}

/**
 * Auto-cast rule (armies/brain.ts): at least NAGASHINO.autoSquads own hand gun squads within the radius
 * of (gx, gz) have an enemy squad within NAGASHINO.autoRange and no signal of their own pending.
 */
export function signalUseful(world: World, owner: number, gx: number, gz: number, hostileTo: (a: number, b: number) => boolean): boolean {
  const r = GENERAL_SKILLS.nagashino.radius;
  const r2 = r * r;
  const e2 = NAGASHINO.autoRange * NAGASHINO.autoRange;
  const squads = world.squads;
  let n = 0;
  for (let q = 0; q < squads.length; q++) {
    const s = squads[q]!;
    if (s.owner !== owner || s.destroyed || s.garrison >= 0 || !handGuns(s) || signalArmed(s)) continue;
    const dx = s.anchor.x - gx;
    const dz = s.anchor.z - gz;
    if (dx * dx + dz * dz > r2) continue;
    for (let k = 0; k < squads.length; k++) {
      const e = squads[k]!;
      if (e.destroyed || e.retreating || e.garrison >= 0 || e.type.role !== 'military' || !hostileTo(owner, e.owner)) continue;
      const ex = e.anchor.x - s.anchor.x;
      const ez = e.anchor.z - s.anchor.z;
      if (ex * ex + ez * ez <= e2) {
        n++;
        break;
      }
    }
    if (n >= NAGASHINO.autoSquads) return true;
  }
  return false;
}
