// Shared steps of the army orders (docs/TECH.md section 24.2): stances by task, self-defence against
// enemies on top of the army, facing the threat, and holding a zone (fight what enters it, come back
// to the stations after).

import type { Vec2 } from '../../../core/math';
import { hostile } from '../../cities/sides';
import { squadCombatOf } from '../../combat/state';
import type { Squad } from '../../types';
import { away } from '../catchup';
import { letGo } from '../chase';
import { dist, roleOf, type Ctx } from '../ctx';
import { releaseLine } from '../deploy';
import { halt, moveTo, setStance, wasTold } from '../drive';
import { addTarget, beginFight, fight, isTarget, keepsShot, placesSupport, setReach, targetCount, wasSent } from '../engage';
import { slotX, slotZ } from '../layout';
import { memoryOf, recOf, type Contact } from '../state';

/** Enemies this close to any squad of the army are fought whatever the order (m). */
export const CLOSE = 35;
/**
 * Self-defence on the way: a squad answers enemies within this of itself and of
 * the army's route (a shooter: within its range), never farther (m).
 */
export const SELF_LEASH = 35;
/**
 * An enemy that hit one of the army's squads this recently is a threat (s): enemy
 * volleys land every 4.5 to 9 s.
 */
const THREAT_MEMORY = 12;
/** ...and so is one standing this close to a squad (m). */
const MELEE_NEAR = 12;

export type StanceMode = 'march' | 'hold' | 'square' | 'retreat';

/** Stance of one squad for a task: holding squads do not chase off on their own; archers shoot what is in range. */
export function stanceFor(sq: Squad, mode: StanceMode): void {
  const role = roleOf(sq);
  if (mode === 'retreat') setStance(sq, 'defensive');
  else if (mode === 'square') setStance(sq, 'standGround');
  else if (role === 'ranged' || role === 'gun' || role === 'siege') setStance(sq, 'aggressive');
  else setStance(sq, 'defensive');
}

/** Stances for a task for every commandable squad (or the given ones). */
export function stances(c: Ctx, mode: StanceMode, squads: readonly Squad[] = c.squads): void {
  for (let i = 0; i < squads.length; i++) stanceFor(squads[i]!, mode);
}

/** Add the visible enemy squads within CLOSE of the army's squads to the fight. Returns their military strength. */
export function addClose(c: Ctx, r = CLOSE): number {
  let s = 0;
  const list = c.contacts;
  for (let k = 0; k < list.length; k++) {
    const e = list[k]!;
    if (!e.visible || letGo(e)) continue;
    let near = false;
    for (let i = 0; i < c.squads.length && !near; i++) {
      const sq = c.squads[i]!;
      if (dist(sq.anchor.x, sq.anchor.z, e.x, e.z) < r) near = true;
    }
    if (!near) continue;
    addTarget(e);
    if (e.military) s += e.strength;
  }
  return s;
}

/** True when a squad of the army fights hand to hand now. */
export function anyEngaged(c: Ctx): boolean {
  for (let i = 0; i < c.squads.length; i++) if (c.squads[i]!.engaged) return true;
  return false;
}

/** True when the army is in contact: a squad in a melee, or a seen enemy military squad within `r` m of one. */
export function enemyWithin(c: Ctx, r: number): boolean {
  if (anyEngaged(c)) return true;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || !e.military) continue;
    for (let i = 0; i < c.squads.length; i++) if (dist(c.squads[i]!.anchor.x, c.squads[i]!.anchor.z, e.x, e.z) < r) return true;
  }
  return false;
}

/**
 * Add the visible enemy squads within `r` of (x, z) (military only when `military`; not those `skip`
 * leaves out). Returns their military strength.
 */
export function addWithin(c: Ctx, x: number, z: number, r: number, military = false, skip: ((e: Contact) => boolean) | null = null): number {
  let s = 0;
  const list = c.contacts;
  for (let k = 0; k < list.length; k++) {
    const e = list[k]!;
    if (!e.visible || letGo(e) || (military && !e.military) || (skip !== null && skip(e))) continue;
    if (dist(e.x, e.z, x, z) > r) continue;
    addTarget(e);
    if (e.military) s += e.strength;
  }
  return s;
}

/**
 * Hysteresis: squads already fighting a visible enemy within `r` of (x, z) keep it as a candidate,
 * so a target on the edge of a zone does not flip them between attacking and going back each think.
 */
export function keepTargets(c: Ctx, x: number, z: number, r: number): void {
  const seen = memoryOf(c.st, c.owner).seen;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const rec = recOf(c.st, sq);
    if (rec.kind !== 'attack' || rec.at < sq.manualAt) continue;
    const e = seen.get(rec.target);
    if (e !== undefined && e.visible && dist(e.x, e.z, x, z) <= r) addTarget(e);
  }
}

/**
 * Facing for a stand at (x, z): toward the nearest known enemy squad within 300 m, else toward the
 * nearest hostile city, else `fallback`.
 */
export function threatFacing(c: Ctx, x: number, z: number, fallback: number): number {
  let best = 300;
  let bx = Number.NaN;
  let bz = Number.NaN;
  const list = c.contacts;
  for (let k = 0; k < list.length; k++) {
    const e = list[k]!;
    if (!e.military) continue;
    const d = dist(e.x, e.z, x, z);
    if (d < best && d > 3) {
      best = d;
      bx = e.x;
      bz = e.z;
    }
  }
  if (bx !== bx) {
    best = Infinity;
    const cities = c.world.cities;
    for (let k = 0; k < cities.length; k++) {
      const city = cities[k]!;
      if (city.ruined || !hostile(c.world, c.owner, city.owner)) continue;
      const d = dist(city.x, city.z, x, z);
      if (d < best && d > 3) {
        best = d;
        bx = city.x;
        bz = city.z;
      }
    }
  }
  return bx === bx ? Math.atan2(bx - x, bz - z) : fallback;
}

/**
 * Hold a zone with the stations already laid out in slotX / slotZ (indexed like c.squads): fight the
 * visible enemies that enter it (radius `r` around (x, z)) or come close to the army. See holdFight.
 */
export function holdZone(c: Ctx, x: number, z: number, r: number, leash: number, facing: number, minRatio: number, line = false): number {
  beginFight();
  const close = addClose(c);
  const inZone = addWithin(c, x, z, r);
  keepTargets(c, x, z, leash);
  return holdFight(c, x, z, leash, facing, minRatio, close, close + inZone, null, line);
}

/**
 * With this think's fight candidates gathered: fight them while the army is at least `minRatio` x
 * their strength `enemy` (or `close` enemies are on top of it); squads beyond `leash` of (x, z), and
 * squads with no enemy left to fight, go back to their stations in slotX / slotZ, facing `facing` (or
 * facings[i] when given). Returns the number of squads sent to fight. `line`: the zone's
 * squads fight as a battle line (engage.ts setLineFight: reserves behind the front, riders on the wings,
 * cavalry.ts), and a reserve or a rider on its ride is not called back to its station.
 */
export function holdFight(
  c: Ctx,
  x: number,
  z: number,
  leash: number,
  facing: number,
  minRatio: number,
  close: number,
  enemy: number,
  facings: readonly number[] | null = null,
  line = false,
): number {
  let sent = 0;
  placesSupport();
  if (targetCount() > 0 && (close > 0 || c.strength >= enemy * minRatio)) {
    sent = line ? releaseLine(c, x, z, leash) : fight(c, x, z, leash);
  }
  const fighting = sent > 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (line && fighting && wasTold(sq) && !wasSent(sq)) continue;
    const out = dist(sq.anchor.x, sq.anchor.z, x, z) > leash;
    const rec = recOf(c.st, sq);
    if (!out && fighting && rec.kind === 'attack' && isTarget(rec.target)) continue;
    if (!out && fighting && rec.kind === 'building') continue;
    // A shooter with a live attack keeps it (steady orders).
    if (!out && keepsShot(c, sq)) continue;
    stanceFor(sq, 'hold');
    moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, facings !== null ? facings[i]! : facing, out);
  }
  return sent;
}

/** Distance from (x, z) to the polyline `route` (Infinity when it has no leg). */
function routeDist(route: readonly Vec2[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]!;
    const b = route[i]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2)) : 0;
    const d = Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
    if (d < best) best = d;
  }
  return best;
}

/**
 * Self-defence on the way: the visible enemies that hit one of the army's squads
 * in the last THREAT_MEMORY s, or stand within MELEE_NEAR of one, into the fight. One that stands more
 * than SELF_LEASH off the army's route (the march's by default; empty: no route check) is left out,
 * unless it shoots at the army: then only the army's own shooters within range answer it (setReach).
 * `skip` leaves some out (defenders by their walls). Returns their military strength.
 */
export function addThreats(c: Ctx, skip: ((e: Contact) => boolean) | null = null, route: readonly Vec2[] = c.b.route): number {
  let s = 0;
  const list = c.contacts;
  for (let k = 0; k < list.length; k++) {
    const e = list[k]!;
    if (!e.visible || letGo(e) || isTarget(e.id) || (skip !== null && skip(e))) continue;
    let threat = false;
    let hit = false;
    for (let i = 0; i < c.members.length && !threat; i++) {
      const sq = c.members[i]!;
      const sc = squadCombatOf(sq);
      if (sc.attackedBy === e.id && c.time - sc.attackedAt <= THREAT_MEMORY) {
        threat = true;
        hit = true;
      } else if (e.military && dist(sq.anchor.x, sq.anchor.z, e.x, e.z) < MELEE_NEAR) threat = true;
    }
    if (!threat) continue;
    if (!hit && route.length > 1 && routeDist(route, e.x, e.z) > SELF_LEASH) continue;
    if (hit && !e.ranged && route.length > 1 && routeDist(route, e.x, e.z) > SELF_LEASH) continue;
    addTarget(e);
    if (e.military) s += e.strength;
  }
  return s;
}

/**
 * Fight back on the way, with this think's candidates gathered (addClose,
 * addThreats): only squads within SELF_LEASH of a candidate (a shooter: within its range) are sent;
 * the general and carts keep behind them; the other foot and riders stop and wait where they are,
 * and a squad that chased past the leash comes back to them; engines and guns walk on. Returns the
 * number sent: 0 when nobody can answer (a shooter out of everyone's reach), and the order goes on.
 */
export function fightBack(c: Ctx): number {
  if (targetCount() === 0) return 0;
  setReach(SELF_LEASH);
  const n = fight(c, Number.NaN, Number.NaN, Infinity, true);
  if (n === 0) return 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role === 'siege' || role === 'gun' || role === 'general' || role === 'support' || wasSent(sq)) continue;
    // A squad away from the main body (left at home, joining late) does not wait
    // there; it comes on to the army (catchup.ts).
    if (away(sq)) continue;
    // A shooter whose target is still seen and near keeps shooting at it (steady orders).
    if (keepsShot(c, sq)) continue;
    // A squad still on an attack the brain gave it, its target now out of reach: back where it stands.
    if (sq.order.kind === 'attack' && recOf(c.st, sq).kind === 'attack') moveTo(c.world, c.st, sq, sq.anchor.x, sq.anchor.z, Number.NaN);
    else halt(c.world, c.st, sq);
  }
  return n;
}
