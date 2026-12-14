// Fire from every face of England's hollow square (play-test round 10b, data/abilities.ts HOLLOW_SQUARE,
// units/square.ts). A formed square does not shoot at one squad target: each face shoots at the nearest
// enemy man on its own side (the quarter round the square's centre that the face looks into) and his
// squad, so the back face shoots at foes behind the square, and riders that ride round it or crowd one
// face are shot at by the faces they pass. A face volleys when all its free men are loaded and one of
// them is in range: they aim together at that man and fire within VOLLEY_JITTER of each other. ranged.ts
// calls these for a squad whose square is formed (hooks.ts squareLive) and fires the shots. Men in a duel
// do not shoot; the rest of the square keeps firing. Allocation free: one scan of the enemy squads in
// range per square a tick.

import { hiddenFrom } from '../heroes/buffs';
import type { Soldier, Squad } from '../types';
import { squareSlot } from '../units/motion';
import { squareFaceOf } from '../units/square';
import type { World } from '../World';
import { AIM_GUN, VOLLEY_JITTER } from './constants';
import { len } from './scan';
import { foe } from './sides';
import { isDown, type CombatState, type SquadCombat } from './state';

/** Each face's target for the square being stepped (index: face): the squad, and the man to aim at. */
const faceSq: (Squad | null)[] = [null, null, null, null];
const faceX = new Float64Array(4);
const faceZ = new Float64Array(4);
const faceD2 = new Float64Array(4);
/** Per face counts of one volley check. */
const eligible = new Int32Array(4);
const loaded = new Int32Array(4);
const inRange = new Int32Array(4);

/** Men stand this far (m) from the square's centre at most: an enemy man a face's range plus this away is out of reach. */
const SQUARE_REACH = 5;

/**
 * Pick each face's target for squad `sq` (its combat state `sc`): the nearest living enemy man of a
 * visible enemy squad within `range` (by its edge) on that face's side of the square's centre. Returns
 * true when the square may shoot (not retreating, not holding fire) and at least one face has a target.
 * The picks hold until the next call (ranged.ts steps one squad at a time).
 */
export function squareTargets(world: World, cs: CombatState, sq: Squad, sc: SquadCombat, range: number): boolean {
  for (let k = 0; k < 4; k++) {
    faceSq[k] = null;
    faceD2[k] = Infinity;
  }
  if (sq.retreating || sc.fleeRun || sq.stance === 'holdFire' || sc.alive === 0) return false;
  const squads = world.squads;
  const scs = cs.scs;
  const cx = sc.cx;
  const cz = sc.cz;
  // The square's frame: right = (cos f, -sin f), forward = (sin f, cos f).
  const c = Math.cos(sq.facing);
  const s = Math.sin(sq.facing);
  const reach2 = (range + SQUARE_REACH) * (range + SQUARE_REACH);
  let any = false;
  for (let q = 0; q < squads.length; q++) {
    const ec = scs[q];
    if (ec === undefined || ec.alive === 0) continue;
    if (len(ec.cx - cx, ec.cz - cz) - ec.radius > range + SQUARE_REACH) continue;
    const e = squads[q]!;
    // Not a general his guard screens (round 10b, screen.ts).
    if (e.destroyed || e.garrison >= 0 || !foe(cs, e.owner, sq.owner) || hiddenFrom(e, sq.owner) || ec.screened) continue;
    const men = e.soldiers;
    for (let i = 0; i < men.length; i++) {
      const m = men[i]!;
      if (!m.alive) continue;
      const dx = m.pos.x - cx;
      const dz = m.pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 > reach2) continue;
      // The face whose quarter he is in: 0 front, 1 right, 2 back, 3 left.
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      const k = Math.abs(lz) >= Math.abs(lx) ? (lz >= 0 ? 0 : 2) : lx >= 0 ? 1 : 3;
      if (d2 >= faceD2[k]!) continue;
      faceD2[k] = d2;
      faceSq[k] = e;
      faceX[k] = m.pos.x;
      faceZ[k] = m.pos.z;
      any = true;
    }
  }
  return any;
}

/** The target squad of a man's face (squareTargets' pick), or null. */
export function squareTarget(sq: Squad, so: Soldier): Squad | null {
  const code = squareSlot(sq, so.slot);
  return code < 0 ? null : faceSq[squareFaceOf(code)]!;
}

/**
 * The faces' volleys (ranged.ts, in place of the rank volley): a face whose free men are all loaded,
 * with one of them within `range` of its target man, aims together (AIM_GUN plus up to VOLLEY_JITTER
 * each) at him.
 */
export function squareVolley(world: World, cs: CombatState, sq: Squad, range: number): void {
  const time = world.time;
  const soldiers = sq.soldiers;
  const r2 = range * range;
  eligible.fill(0);
  loaded.fill(0);
  inRange.fill(0);
  for (let i = 0; i < soldiers.length; i++) {
    const so = soldiers[i]!;
    if (!so.alive || so.foe !== -1 || isDown(so, time) || so.action === 'aim' || so.action === 'fire') continue;
    const code = squareSlot(sq, so.slot);
    if (code < 0) continue;
    const k = squareFaceOf(code);
    if (faceSq[k] === null) continue;
    eligible[k]!++;
    if (so.reload > 0) continue;
    loaded[k]!++;
    const dx = faceX[k]! - so.pos.x;
    const dz = faceZ[k]! - so.pos.z;
    if (dx * dx + dz * dz <= r2) inRange[k]!++;
  }
  let go = false;
  for (let k = 0; k < 4; k++) if (eligible[k]! > 0 && loaded[k] === eligible[k] && inRange[k]! > 0) go = true;
  if (!go) return;
  for (let i = 0; i < soldiers.length; i++) {
    const so = soldiers[i]!;
    if (!so.alive || so.foe !== -1 || so.reload > 0 || isDown(so, time) || so.action === 'aim' || so.action === 'fire') continue;
    const code = squareSlot(sq, so.slot);
    if (code < 0) continue;
    const k = squareFaceOf(code);
    if (faceSq[k] === null || eligible[k]! === 0 || loaded[k] !== eligible[k] || inRange[k]! === 0) continue;
    const dx = faceX[k]! - so.pos.x;
    const dz = faceZ[k]! - so.pos.z;
    if (dx * dx + dz * dz > r2) continue;
    so.action = 'aim';
    so.actionStart = time;
    so.actionDur = AIM_GUN + world.rng.range(0, VOLLEY_JITTER);
    cs.aimX[so.id] = faceX[k]!;
    cs.aimZ[so.id] = faceZ[k]!;
  }
}
