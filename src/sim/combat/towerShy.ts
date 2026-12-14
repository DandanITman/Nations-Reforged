// Play-test round 16b (weigh; guard's item 5): "sometimes i click attack zone and i feel like they walk to
// their deaths". An attack move by hand (sweep.ts) walked into the shot of enemy towers: to its goal under them,
// and after every enemy squad that stood there. It now keeps out from under them the way an army on Attack Area
// does (armies/orders/field.ts towerBlock, standOffGoal; armies/caution.ts reachOf, weighPlace):
//  - Its goal lies under seen enemy shooting structures (towers, forts, Town Halls): the squads go in only when
//    their value is SHY_GO_IN times the enemy's there (the seen squads within SHY_FOE_R of the goal and the
//    structures' fire, armies/strength.ts). Else the goal moves back toward the squads to SHY_MARGIN beyond the
//    reach of every such structure, and the player gets a card (an 'attackMoveShort' event).
//  - On its way, and at that goal, the sweep does not go after an enemy that stands under those structures, unless
//    the order's own goal lies under them (the player sent it in, strong enough), the enemy is at this squad, or a
//    shooter reaches it from where it stands. A shooter may still shoot in from outside.
// Siege engines in the group stop at the same goal; those that outrange the structures shoot them from there
// (sweep.ts sweepStructure). The player's way in is an order on the tower itself, or an army's Conquer City.
// Nothing new is saved: the goal is the order's own, and the rest is worked out from the world each time.

import { hostile } from '../cities/sides';
import { sideValue, squadStrength, towerValue, type Weighed } from '../armies/strength';
import type { Building, Squad } from '../types';
import type { World } from '../World';
import { structureShots, structureWeapon } from './structureFire';

/** A structure reaches a point within its range plus this (m: a squad's half depth, as caution.ts REACH_PAD). */
export const SHY_PAD = 6;
/** The goal moves back to this far beyond the reach of every structure over it (m, as field.ts STAND_MARGIN). */
export const SHY_MARGIN = 14;
/** The squads go in under the structures with this many times the enemy's value there, their fire counted (as field.ts GO_IN). */
export const SHY_GO_IN = 2.5;
/** Seen enemy squads within this of the goal are weighed there (m). */
export const SHY_FOE_R = 60;
/** Structures farther than this from a point are not looked at (m: past the longest tower reach). */
const FAR = 120;
/** The way back from the goal is looked along in steps of this (m), up to SHY_BACK_MAX. */
const STEP = 6;
const SHY_BACK_MAX = 240;

/** Card text for the player (ui/notifyWar.ts). */
export const SHORT_TEXT = 'Attack move stopped out of tower range: attack the towers or bring siege engines';

const ownSide: Weighed[] = [];
const foeSide: Weighed[] = [];

/** True when `b` is a finished hostile structure that shoots and that `owner` has seen. */
function shoots(world: World, owner: number, b: Building): boolean {
  if (b.state !== 'done' || b.owner === owner || !hostile(world, owner, b.owner)) return false;
  if (!world.vision.buildingSeen(owner, b)) return false;
  return structureShots(world, b) > 0;
}

/** How many seen enemy shooting structures of `owner`'s foes reach (x, z) with `pad` m to spare. */
export function towerReach(world: World, owner: number, x: number, z: number, pad = SHY_PAD): number {
  const list = world.buildings;
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (Math.abs(b.x - x) > FAR || Math.abs(b.z - z) > FAR) continue;
    if (!shoots(world, owner, b)) continue;
    if (Math.hypot(b.x - x, b.z - z) <= structureWeapon(b).range + pad) n++;
  }
  return n;
}

/** The weighing value of the seen enemy shooting structures that reach (x, z) (armies/strength.ts towerValue). */
function towersAt(world: World, owner: number, x: number, z: number): number {
  const list = world.buildings;
  let v = 0;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (Math.abs(b.x - x) > FAR || Math.abs(b.z - z) > FAR) continue;
    if (!shoots(world, owner, b)) continue;
    if (Math.hypot(b.x - x, b.z - z) <= structureWeapon(b).range + SHY_PAD) v += towerValue(b, structureShots(world, b));
  }
  return v;
}

const weighed = (sq: Squad, stand: boolean): Weighed => ({ type: sq.type, strength: squadStrength(sq), x: sq.anchor.x, z: sq.anchor.z, wall: false, stand });

/**
 * The goal of an attack move by `squads` (all of one owner) to (x, z): (x, z) itself when no seen enemy
 * structure shoots there or the squads are strong enough to go in (SHY_GO_IN), else the nearest point back
 * toward the squads SHY_MARGIN beyond the reach of every such structure. Written to `out`; true when it moved.
 */
export function shyGoal(world: World, squads: readonly Squad[], x: number, z: number, out: { x: number; z: number }): boolean {
  out.x = x;
  out.z = z;
  if (squads.length === 0) return false;
  const owner = squads[0]!.owner;
  if (towerReach(world, owner, x, z) === 0) return false;
  // Weigh: the squads closing on the place (no closing volley of their own) against what the owner sees there.
  ownSide.length = 0;
  foeSide.length = 0;
  let cx = 0;
  let cz = 0;
  for (const sq of squads) {
    ownSide.push(weighed(sq, false));
    cx += sq.anchor.x;
    cz += sq.anchor.z;
  }
  cx /= squads.length;
  cz /= squads.length;
  for (const e of world.squads) {
    if (e.destroyed || e.type.role !== 'military' || e.garrison >= 0 || !hostile(world, owner, e.owner)) continue;
    if (Math.hypot(e.anchor.x - x, e.anchor.z - z) > SHY_FOE_R || !world.vision.visible(owner, e.anchor.x, e.anchor.z)) continue;
    foeSide.push(weighed(e, !e.moving));
  }
  const own = sideValue(ownSide, foeSide);
  const foe = sideValue(foeSide, ownSide) + towersAt(world, owner, x, z);
  ownSide.length = 0;
  foeSide.length = 0;
  if (own >= foe * SHY_GO_IN) return false;
  // Back from the goal toward the squads, out of every structure's reach.
  let ux = cx - x;
  let uz = cz - z;
  const l = Math.hypot(ux, uz);
  if (l < 1e-6) {
    ux = 0;
    uz = -1;
  } else {
    ux /= l;
    uz /= l;
  }
  for (let d = STEP; d <= SHY_BACK_MAX; d += STEP) {
    const px = x + ux * d;
    const pz = z + uz * d;
    if (towerReach(world, owner, px, pz, SHY_MARGIN) > 0) continue;
    out.x = px;
    out.z = pz;
    return true;
  }
  out.x = x + ux * SHY_BACK_MAX;
  out.z = z + uz * SHY_BACK_MAX;
  return true;
}

/**
 * True when an attack move (its goal gx, gz) should leave enemy squad `t` alone: `t` stands under seen enemy
 * shooting structures and the goal does not (the player did not send it in there), `t` is not at `sq`
 * (`attackedBy`), and `sq` is not a shooter that reaches it from where it stands (`range`, 0 for melee).
 */
export function shunned(world: World, sq: Squad, t: Squad, gx: number, gz: number, attackedBy: number, range: number): boolean {
  if (attackedBy === t.id) return false;
  if (range > 0 && Math.hypot(t.anchor.x - sq.anchor.x, t.anchor.z - sq.anchor.z) <= range) return false;
  if (towerReach(world, sq.owner, t.anchor.x, t.anchor.z) === 0) return false;
  return towerReach(world, sq.owner, gx, gz) === 0;
}
