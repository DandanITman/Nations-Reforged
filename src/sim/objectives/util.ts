// Small shared helpers of the objectives module: the neutral side, nation flavours, soldiers in a
// circle, budgeted walking, spawning, quiet removal, and handing squads to another owner.

import { LAST_AGE } from '../../data/ages';
import type { NationId } from '../../data/nations';
import { releaseCombat } from '../combat';
import { squadCombatOf } from '../combat/state';
import { boostSquad, spawnFor } from '../economy/players';
import { nearestFor, walkTo } from '../economy/work';
import type { Squad } from '../types';
import { leadOf } from '../units/formation';
import type { World } from '../World';
import type { ObjState } from './state';
import { BLOCKED_RETRY, SHORT_PATH } from './tuning';

export const NATION_IDS: readonly NationId[] = ['japan', 'egypt', 'england', 'rome'];

const spot = { x: 0, z: 0 };

/** Player id of the neutral side (PlayerInfo.neutral), or -1 when the match has none. */
export function neutralOf(world: World): number {
  for (const p of world.players) if (p.neutral === true) return p.id;
  return -1;
}

/** A site's nation flavour, or one picked from the stream when the site names none. */
export function flavourOf(nation: string, st: ObjState): NationId {
  return (NATION_IDS as readonly string[]).includes(nation) ? (nation as NationId) : st.rng.pick(NATION_IDS);
}

/** Age 1 to the last age of a player (0 for an unknown one). */
export const ageOf = (world: World, player: number): number =>
  Math.min(LAST_AGE, world.playerStates[player]?.age ?? 0);

/** A short refusal for the UI. */
export function refuse(world: World, owner: number, reason: string): void {
  if (owner >= 0) world.events.push({ kind: 'refused', owner, reason }, world.tick);
}

/** A squad that can hold or contest ground: military, alive, not routed, not sheltered. */
export const fighter = (sq: Squad): boolean =>
  !sq.destroyed && sq.type.role === 'military' && !sq.retreating && sq.garrison < 0;

/**
 * Living soldiers of `sq` within `r` of (x, z). The living block's circle from this tick's combat
 * snapshot settles squads wholly inside or outside without visiting soldiers.
 */
export function soldiersIn(sq: Squad, x: number, z: number, r: number): number {
  const sc = squadCombatOf(sq);
  const dx = sc.cx - x;
  const dz = sc.cz - z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d - sc.radius > r) return 0;
  if (d + sc.radius <= r) return sc.alive;
  const r2 = r * r;
  let n = 0;
  const s = sq.soldiers;
  for (let i = 0; i < s.length; i++) {
    const so = s[i]!;
    if (!so.alive) continue;
    const ex = so.pos.x - x;
    const ez = so.pos.z - z;
    if (ex * ex + ez * ez <= r2) n++;
  }
  return n;
}

/** Squared distance from the squad's lead soldier (or its anchor) to (x, z). */
export function dist2(sq: Squad, x: number, z: number): number {
  const lead = leadOf(sq);
  const px = lead !== undefined ? lead.pos.x : sq.anchor.x;
  const pz = lead !== undefined ? lead.pos.z : sq.anchor.z;
  return (px - x) * (px - x) + (pz - z) * (pz - z);
}

/**
 * How a walk went: 'ok' (a path to the goal), 'short' (a path that ends short of it, at a wall or
 * water: the squad walks as near as it can), 'none' (no way at all) or 'wait' (no search this tick:
 * the path budget is spent, or the squad's last walk was blocked and its BLOCKED_RETRY has not run out).
 * Only 'ok' and 'short' set a path.
 */
export type WalkResult = 'ok' | 'short' | 'none' | 'wait';

/**
 * Walk a squad to (x, z) if this tick's path budget allows. True when a path was set. A squad whose
 * last walk found no way there (no path, or one that ends short at a wall or water) waits
 * BLOCKED_RETRY seconds before it searches again: a search for a goal it cannot reach expands up to
 * the nav grid's node limit.
 */
export function walk(world: World, st: ObjState, sq: Squad, x: number, z: number, facing: number): boolean {
  const r = walkFor(world, st, sq, x, z, facing);
  return r === 'ok' || r === 'short';
}

/** Walk like `walk`, telling how the search went. */
export function walkFor(world: World, st: ObjState, sq: Squad, x: number, z: number, facing: number): WalkResult {
  const until = st.blocked.get(sq.id);
  if (until !== undefined) {
    if (world.time < until) return 'wait';
    st.blocked.delete(sq.id);
  }
  if (st.pathBudget <= 0) return 'wait';
  st.pathBudget--;
  if (!nearestFor(world, sq.owner, x, z, 16, spot)) {
    st.blocked.set(sq.id, world.time + BLOCKED_RETRY);
    return 'none';
  }
  const ok = walkTo(world, sq, spot.x, spot.z, facing);
  const end = ok && sq.order.kind === 'move' ? sq.order.target : null;
  if (end === null || (end.x - spot.x) ** 2 + (end.z - spot.z) ** 2 > SHORT_PATH * SHORT_PATH) {
    st.blocked.set(sq.id, world.time + BLOCKED_RETRY);
    return ok ? 'short' : 'none';
  }
  return 'ok';
}

/** Forget blocked walks that have run out or whose squads are gone (once a second). */
export function pruneBlocked(world: World, st: ObjState): void {
  if (st.blocked.size === 0) return;
  for (const [id, until] of st.blocked) {
    if (world.time >= until || world.getSquad(id) === undefined) st.blocked.delete(id);
  }
}

/** Spawn a squad of `owner` on walkable ground near (x, z), or null when there is none. */
export function spawnNear(world: World, owner: number, typeId: string, x: number, z: number, facing: number): Squad | null {
  if (!nearestFor(world, owner, x, z, 24, spot)) return null;
  return spawnFor(world, owner, typeId, spot.x, spot.z, facing);
}

/** Take a squad off the map without a fight (raiders leaving at the edge): it leaves world.squads this tick. */
export function vanish(sq: Squad): void {
  for (const so of sq.soldiers) {
    so.alive = false;
    so.foe = -1;
  }
  sq.destroyed = true;
  sq.engaged = false;
}

/**
 * Hand squads to player `to` (a city-state's garrison joining, or lent for a quest): out of any army,
 * the new owner's research boosts, a guarding stance, and every duel with or between them dropped.
 */
export function changeOwner(world: World, squads: readonly Squad[], to: number): void {
  if (squads.length === 0) return;
  const moved = new Set<Squad>();
  for (const sq of squads) {
    if (sq.destroyed || sq.owner === to) continue;
    if (sq.army >= 0) {
      const a = world.getArmy(sq.army);
      if (a !== undefined) {
        const i = a.squads.indexOf(sq.id);
        if (i >= 0) a.squads.splice(i, 1);
        if (a.general === sq.id) a.general = -1;
      }
      sq.army = -1;
    }
    sq.owner = to;
    sq.retreating = false;
    sq.target = -1;
    sq.targetBuilding = -1;
    sq.stance = 'defensive';
    // Whatever it was told to do was for its old side.
    sq.order = { kind: 'hold' };
    sq.queue.length = 0;
    sq.path = [];
    squadCombatOf(sq).combatPath = false;
    boostSquad(world, sq);
    moved.add(sq);
  }
  if (moved.size === 0) return;
  // Duels across the old line make no sense now: free everyone fighting them, and them.
  const tangled: Squad[] = [...moved];
  for (const sq of world.squads) {
    if (sq.destroyed || moved.has(sq)) continue;
    for (const so of sq.soldiers) {
      if (!so.alive || so.foe === -1) continue;
      const other = world.squadOfSoldier(so.foe);
      if (other !== undefined && moved.has(other)) {
        tangled.push(sq);
        break;
      }
    }
  }
  releaseCombat(world, tangled);
}
