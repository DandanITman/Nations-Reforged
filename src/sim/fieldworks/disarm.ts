// Disarming traps (docs/TECH.md section 24.4, GDD 8.8): engineers, or scouts at a third of the speed,
// walk up to an enemy trap their owner has seen and stand just outside its area; after DISARM_TIME
// seconds of work the trap is removed (`trapDisarmed`). Unseen traps cannot be disarmed. A direct
// order to the squad, a retreat or the trap's end stops the job.

import { getTrap } from '../../data/traps';
import { hostile } from '../cities/sides';
import { releaseCombat } from '../combat';
import { refuse } from '../economy/players';
import type { Squad, Trap } from '../types';
import { orderMove } from '../units/orders';
import type { World } from '../World';
import { atPeace, PEACE_REASON } from '../peace';
import { isEngineer } from './dig';
import { fieldStateOf, swapRemove, type DisarmJob, type FieldState } from './state';
import { DISARM_REPATH, DISARM_SCOUT, DISARM_SLACK, DISARM_STANDOFF, DISARM_TIME } from './tuning';

const stand = { x: 0, z: 0 };

/** Engineers disarm at full speed, scouts at DISARM_SCOUT. */
export const canDisarm = (sq: Squad): boolean => isEngineer(sq) || sq.type.role === 'scout';

/** True when `player` has seen trap `t` (its owner always has). */
export const trapSeen = (t: Trap, player: number): boolean =>
  player === t.owner || (player >= 0 && player < 31 && (t.seenBy & (1 << player)) !== 0);

/** Radius of a trap's area around its point (m): a gate trap counts from the gate's faces. */
function areaRadius(world: World, t: Trap): number {
  const def = getTrap(t.type);
  if (def === undefined) return 2;
  if (def.trigger !== 'gate') return def.radius;
  const host = world.getBuilding(t.host);
  return def.radius + (host !== undefined ? host.d * 0.5 : 0);
}

/** Why squad `sq` cannot disarm trap `t` (short UI text), or null when it can. */
export function disarmProblem(world: World, sq: Squad, t: Trap | undefined): string | null {
  if (atPeace(world)) return PEACE_REASON;
  if (!canDisarm(sq)) return 'Only engineers and scouts disarm traps';
  if (t === undefined) return 'No such trap';
  if (!hostile(world, t.owner, sq.owner)) return 'Not an enemy trap';
  if (!trapSeen(t, sq.owner)) return 'Trap not seen';
  return null;
}

/**
 * Send engineer and scout squads to disarm trap `trap` (the `disarmTrap` command). Each walks to a
 * spot just outside the trap's area. Refused (one `refused` event) when none can. Returns how many went.
 */
export function orderDisarm(world: World, squads: readonly Squad[], trap: number): number {
  const st = fieldStateOf(world);
  const t = world.getTrap(trap);
  let sent = 0;
  let why: string | null = null;
  let owner = -1;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || sq.garrison >= 0 || sq.retreating) continue;
    const p = disarmProblem(world, sq, t);
    if (p !== null) {
      if (why === null) {
        why = p;
        owner = sq.owner;
      }
      continue;
    }
    const reach = areaRadius(world, t!) + DISARM_STANDOFF;
    standPoint(world, sq, t!, reach);
    let job: DisarmJob | undefined;
    for (let i = 0; i < st.disarms.length; i++) if (st.disarms[i]!.squad === sq) job = st.disarms[i];
    if (job === undefined) {
      job = { squad: sq, trap, done: 0, rate: 1, standX: 0, standZ: 0, reach, stamp: sq.manualAt, repathT: 0 };
      st.disarms.push(job);
    } else if (job.trap !== trap) {
      job.done = 0;
    }
    job.trap = trap;
    job.rate = isEngineer(sq) ? 1 : DISARM_SCOUT;
    job.standX = stand.x;
    job.standZ = stand.z;
    job.reach = reach;
    job.stamp = sq.manualAt;
    job.repathT = DISARM_REPATH;
    releaseCombat(world, [sq]);
    if (sq.type.role !== 'military') sq.job = null;
    walkTo(world, sq, t!);
    sent++;
  }
  if (sent === 0 && why !== null && owner >= 0) refuse(world, owner, why);
  return sent;
}

/** The spot `reach` from the trap toward the squad, on ground its owner can walk (into `stand`). */
function standPoint(world: World, sq: Squad, t: Trap, reach: number): void {
  let dx = sq.anchor.x - t.x;
  let dz = sq.anchor.z - t.z;
  const l = Math.sqrt(dx * dx + dz * dz);
  if (l < 1e-6) {
    dx = -Math.sin(sq.facing);
    dz = -Math.cos(sq.facing);
  } else {
    dx /= l;
    dz /= l;
  }
  const x = t.x + dx * reach;
  const z = t.z + dz * reach;
  const nav = world.map.nav;
  nav.mover = sq.owner;
  const ok = nav.nearestWalkableInto(x, z, 10, stand);
  nav.mover = -1;
  if (!ok) {
    stand.x = x;
    stand.z = z;
  }
}

function walkTo(world: World, sq: Squad, t: Trap): void {
  const facing = Math.atan2(t.x - stand.x, t.z - stand.z);
  orderMove(world.map.nav, [sq], { kind: 'move', squadIds: [sq.id], target: { x: stand.x, z: stand.z }, facing, frontage: null });
}

/** One tick of every disarm job: squads at their trap work it off; the rest keep walking there. */
export function stepDisarm(world: World, st: FieldState, dt: number): void {
  const jobs = st.disarms;
  for (let i = jobs.length - 1; i >= 0; i--) {
    const job = jobs[i]!;
    const sq = job.squad;
    const t = world.getTrap(job.trap);
    if (
      t === undefined ||
      sq.destroyed ||
      world.getSquad(sq.id) !== sq ||
      sq.manualAt > job.stamp ||
      sq.retreating ||
      sq.garrison >= 0
    ) {
      swapRemove(jobs, i);
      continue;
    }
    const d = nearestMan(sq, t.x, t.z);
    if (d <= job.reach + DISARM_SLACK) {
      if (sq.engaged) continue;
      job.done += dt * job.rate;
      if (job.done < DISARM_TIME - 1e-9) continue;
      world.removeTrap(t.id);
      world.events.push({ kind: 'trapDisarmed', trap: t.id, owner: t.owner, by: sq.owner, x: t.x, z: t.z }, world.tick);
      swapRemove(jobs, i);
      continue;
    }
    if (sq.path.length > 0 || sq.order.kind === 'move') continue;
    job.repathT -= dt;
    if (job.repathT > 0) continue;
    job.repathT = DISARM_REPATH;
    stand.x = job.standX;
    stand.z = job.standZ;
    walkTo(world, sq, t);
  }
}

/** Distance from (x, z) to the nearest living soldier of `sq` (Infinity when none). */
function nearestMan(sq: Squad, x: number, z: number): number {
  let best = Infinity;
  const s = sq.soldiers;
  for (let i = 0; i < s.length; i++) {
    const so = s[i]!;
    if (!so.alive) continue;
    const dx = so.pos.x - x;
    const dz = so.pos.z - z;
    const d = dx * dx + dz * dz;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}
