// Play-test round 16 pass 2 (battleline: cavalry on the wings). When the battle line goes in (deploy.ts
// 'go', engage.ts setLineFight) the army's riders do not join the foot's fight across the front. Each rides
// from its wing: it picks a mark (shooters, engines and the general first, on its own wing first, never a
// fresh spear block from the front), and when that mark stands behind the enemy front it rides round the
// end of the enemy line (out past the line's end at the enemy front, then down the flank to the mark's
// depth) and charges from there. An enemy block already held by the foot is charged at once: targeting.ts
// flankPoint rides round it to its flank or rear first. Computer commanders and Skirmish riders can
// pull out and charge again. Other riders commit unless Wheel Away is enabled.
// Round 16b: the riders never open the fight against the enemy's foot. A foot block no own squad holds in
// a melee yet is no mark (the riders wait on their wing until the lines meet, or ride round for the
// shooters behind); enemy riders are a mark only once they come within RIDERS_NEAR m (a counter-charge).
// "Once the lines meet": until a foot squad of the army is in a melee or within
// LINES_MEET m of an enemy block, the riders keep station on their wing, level with the army's front (so a
// line released early, at the first arrow, does not send them round on their own); an army with no foot
// does not wait.
// Runtime only (per squad, like the brain: saves replay commands, which give the same rides).

import { wheeling } from '../abilities/hooks';
import { useAbility } from '../abilities/index';
import { abilitiesOfSquad, type AbilitySlot } from '../abilities/state';
import { squadCombatOf } from '../combat/state';
import type { Squad } from '../types';
import type { World } from '../World';
import { dist, roleOf, type Ctx } from './ctx';
import { arrived, attackSquad, halt, moveTo, setStance, usesOwnTargets } from './drive';
import { candidates } from './engage';
import type { Contact } from './state';

/** Score bonus (m) for a mark that shoots or is an engine, and for an exposed general. */
const PREFER = 45;
const GENERAL = 20;
/** Score penalty (m) for a mark on the other wing, and for a fresh spear block seen from its front. */
const OTHER_WING = 30;
const SPEARS = 90;
/** A spear block is "seen from its front" when the rider stands within this of its facing (rad). */
const FRONT_ARC = (60 * Math.PI) / 180;
/**
 * The ride round passes this far out past the end of the enemy line (m; round 16b: was 15, inside the reach
 * at which a spear block of the line turns on passing riders, engage.ts SPEAR_REACH, so the end block
 * stepped out and caught them)...
 */
const RIDE_WIDE = 28;
/** ...and this far short of the enemy front at the first leg (m). */
const RIDE_SHORT = 6;
/** A leg of the ride counts as done this near its point (m), or after RIDE_MAX s. */
const RIDE_NEAR = 8;
const RIDE_MAX = 15;
/** In a melee this long (s), the riders pull back out this far (m) and charge again; the ride out ends after OUT_MAX s. */
const PULL_AFTER = 6;
const OUT_DIST = 25;
const OUT_MAX = 10;
/** The ride out bends away from enemy hand-to-hand blocks within this of the riders (m). */
const OUT_CLEAR = 30;
/** A spear block in a melee with the riders within this of them, facing them, makes them ride out at once (m). */
const SPEARS_ON = 14;
/** Riders in a melee within this of an engine or gun of the army do not ride out of it (m). */
const ENGINES_NEAR = 40;
/** A ride not looked at for this long (s: the line fight ended) starts afresh. */
const STALE = 3;
/** Enemy riders not in a melee are a mark only within this of the riders (m). */
const RIDERS_NEAR = 45;
/** The lines have met once an own foot squad is in a melee, or this near an enemy hand-to-hand block (m). */
const LINES_MEET = 35;
/** Waiting for that, the riders stand this far outside the end of the army's foot (m), this far behind its front (m). */
const STATION_OUT = 10;
const STATION_BACK = 4;

interface Ride {
  /** 0 pick a mark, 1 first leg round the line's end, 2 second leg down the flank, 3 charging, 4 riding out. */
  phase: number;
  /** The mark (squad id). */
  target: number;
  /** When the phase began, when the riders were first seen in this melee (NaN: not in one), when last looked at. */
  at: number;
  melee: number;
  seen: number;
  /** The leg's point. */
  px: number;
  pz: number;
}

const rides = new WeakMap<Squad, Ride>();

/** The squad's Wheel Away slot, or null. */
function wheelSlot(world: World, sq: Squad): AbilitySlot | null {
  const slots = abilitiesOfSquad(world, sq).slots;
  for (let i = 0; i < slots.length; i++) if (slots[i]!.def.id === 'wheelAway') return slots[i]!;
  return null;
}

/** The enemy line: the axis from the army to it, its front (along) and its ends (lateral), from this fight's candidates. */
const ax = { cx: 0, cz: 0, ux: 0, uz: 1, front: 0, left: 0, right: 0 };

const handBlock = (e: Contact): boolean => e.military && !e.ranged && !e.siege && e.sq.type.special !== 'general';

/** Fill `ax`; false with no candidate. */
function enemyLine(c: Ctx, list: readonly Contact[]): boolean {
  let ex = 0;
  let ez = 0;
  let n = 0;
  for (let k = 0; k < list.length; k++) {
    if (!handBlock(list[k]!)) continue;
    ex += list[k]!.x;
    ez += list[k]!.z;
    n++;
  }
  const hands = n > 0;
  if (n === 0) {
    for (let k = 0; k < list.length; k++) {
      ex += list[k]!.x;
      ez += list[k]!.z;
      n++;
    }
  }
  if (n === 0) return false;
  ex /= n;
  ez /= n;
  const l = dist(ex, ez, c.cx, c.cz);
  ax.cx = c.cx;
  ax.cz = c.cz;
  ax.ux = l > 1e-6 ? (ex - c.cx) / l : 0;
  ax.uz = l > 1e-6 ? (ez - c.cz) / l : 1;
  ax.front = Infinity;
  ax.left = Infinity;
  ax.right = -Infinity;
  for (let k = 0; k < list.length; k++) {
    const e = list[k]!;
    if (hands && !handBlock(e)) continue;
    const r = squadCombatOf(e.sq).radius;
    const al = along(e.x, e.z);
    const la = lateral(e.x, e.z);
    ax.front = Math.min(ax.front, al - r);
    ax.left = Math.min(ax.left, la - r);
    ax.right = Math.max(ax.right, la + r);
  }
  if (ax.front === Infinity) {
    ax.front = l;
    ax.left = 0;
    ax.right = 0;
  }
  return true;
}

const along = (x: number, z: number): number => (x - ax.cx) * ax.ux + (z - ax.cz) * ax.uz;
/** Right of the way to the enemy: (uz, -ux). */
const lateral = (x: number, z: number): number => (x - ax.cx) * ax.uz - (z - ax.cz) * ax.ux;
const toX = (al: number, la: number): number => ax.cx + ax.ux * al + ax.uz * la;
const toZ = (al: number, la: number): number => ax.cz + ax.uz * al - ax.ux * la;

/** True when the rider stands within FRONT_ARC of the block's facing (in front of it). */
function inFront(sq: Squad, e: Contact): boolean {
  const a = Math.atan2(sq.anchor.x - e.x, sq.anchor.z - e.z) - e.sq.facing;
  const d = Math.abs(a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI)));
  return d < FRONT_ARC;
}

/** The rider's mark among the candidates (-1: none worth a charge). `wait`: the lines have not met, only enemy riders near are a mark. */
function pick(sq: Squad, side: number, list: readonly Contact[], wait: boolean): number {
  let best = -1;
  let bestS = Infinity;
  for (let k = 0; k < list.length; k++) {
    const e = list[k]!;
    if (squadCombatOf(e.sq).screened) continue;
    let s = dist(e.x, e.z, sq.anchor.x, sq.anchor.z);
    // Round 16b: the foot open the fight, not the riders. Fresh enemy foot is no mark, nor are far riders.
    if (handBlock(e) && !e.sq.engaged && (!e.cavalry || s > RIDERS_NEAR)) continue;
    // Round 16b (guard): nor a spear block whose fight is with these riders (it faces them: they rode out of it).
    if (e.sq.type.line === 'spear' && e.sq.target === sq.id && inFront(sq, e)) continue;
    if (wait && !(e.cavalry && s <= RIDERS_NEAR)) continue;
    if (e.ranged || e.siege) s -= PREFER;
    if (e.sq.type.special === 'general') s -= GENERAL;
    if (!e.military) s += 10;
    if (lateral(e.x, e.z) * side < 0) s += OTHER_WING;
    // Never into braced spears from the front (they beat horse): a fresh spear block only from a flank.
    if (e.sq.type.line === 'spear' && !e.sq.engaged && inFront(sq, e)) s += SPEARS;
    if (s < bestS) {
      bestS = s;
      best = k;
    }
  }
  if (best >= 0) {
    const e = list[best]!;
    if (e.sq.type.line === 'spear' && !e.sq.engaged && inFront(sq, e)) return -1;
  }
  return best;
}

/** Round 16b (guard): true when an enemy spear block within SPEARS_ON of rider squad `sq` has it as its target and faces it. */
function spearsOn(c: Ctx, sq: Squad, list: readonly Contact[]): boolean {
  for (let k = 0; k < list.length; k++) {
    const e = list[k]!;
    if (e.sq.type.line !== 'spear' || e.cavalry || e.sq.target !== sq.id || !e.sq.engaged) continue;
    if (dist(e.x, e.z, sq.anchor.x, sq.anchor.z) <= SPEARS_ON && inFront(sq, e)) return true;
  }
  return false;
}

/** Round 16b (guard): true when an engine or gun of the army stands within ENGINES_NEAR of rider squad `sq`. */
function byEngines(c: Ctx, sq: Squad): boolean {
  for (let i = 0; i < c.members.length; i++) {
    const m = c.members[i]!;
    const role = roleOf(m);
    if ((role === 'siege' || role === 'gun') && dist(m.anchor.x, m.anchor.z, sq.anchor.x, sq.anchor.z) <= ENGINES_NEAR) return true;
  }
  return false;
}

function find(list: readonly Contact[], id: number): Contact | null {
  for (let k = 0; k < list.length; k++) if (list[k]!.id === id) return list[k]!;
  return null;
}

/**
 * Handle flanking and charging after engage.ts assigns the main line. Riders with
 * a reactive stance defend their position using their own combat targeting.
 */
export function rideWings(c: Ctx): number {
  const list = candidates();
  if (list.length === 0 || !enemyLine(c, list)) return 0;
  const time = c.time;
  // The army's foot: its front and ends on the axis, and whether the lines have met.
  let foot = 0;
  let met = false;
  let ownFront = -Infinity;
  let ownLeft = Infinity;
  let ownRight = -Infinity;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role !== 'melee' && role !== 'spear') continue;
    foot++;
    ownFront = Math.max(ownFront, along(sq.anchor.x, sq.anchor.z));
    const la = lateral(sq.anchor.x, sq.anchor.z);
    const half = (sq.files * sq.type.spacing) / 2;
    ownLeft = Math.min(ownLeft, la - half);
    ownRight = Math.max(ownRight, la + half);
    if (sq.engaged) met = true;
    for (let k = 0; k < list.length && !met; k++) if (handBlock(list[k]!) && dist(list[k]!.x, list[k]!.z, sq.anchor.x, sq.anchor.z) < LINES_MEET) met = true;
  }
  if (foot === 0) met = true;
  // Round 16b (guard): an enemy with no hand-to-hand block in the fight (a gun line) has no line to meet: the
  // riders go at his shooters at once (a closing volley does not stop horse; it beats the foot they waited for).
  let blocks = 0;
  for (let k = 0; k < list.length; k++) if (handBlock(list[k]!)) blocks++;
  if (blocks === 0) met = true;
  let n = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (roleOf(sq) !== 'cavalry' || usesOwnTargets(sq)) continue;
    n++;
    let r = rides.get(sq);
    if (r === undefined) {
      r = { phase: 0, target: -1, at: time, melee: Number.NaN, seen: time, px: 0, pz: 0 };
      rides.set(sq, r);
    }
    if (time - r.seen > STALE) {
      r.phase = 0;
      r.melee = Number.NaN;
    }
    r.seen = time;
    const la = lateral(sq.anchor.x, sq.anchor.z);
    const side = la >= 0 ? 1 : -1;
    if (sq.engaged && r.phase === 4 && time - r.at < OUT_MAX && dist(sq.anchor.x, sq.anchor.z, r.px, r.pz) > 6) {
      // Riding out: enemy men still at their stirrups do not draw them back in.
      moveTo(c.world, c.st, sq, r.px, r.pz, Number.NaN, true);
      continue;
    }
    // Round 16b (guard): caught again where the ride out ended (the enemy came after them), or a spear block
    // has turned on them: they ride on at once, they do not stand in that melee for PULL_AFTER.
    const caught = sq.engaged && (r.phase === 4 || spearsOn(c, sq, list));
    // Wheel Away (heavy cavalry's ability) under way: it rides them out and charges again by itself.
    const wa = wheelSlot(c.world, sq);
    if (wa !== null && wa.on) continue;
    if (sq.engaged) {
      if (r.melee !== r.melee) r.melee = time;
      // Pull back out and charge again: with Wheel Away when its auto-cast is on (the player's switch), else
      // by a ride out.
      // Round 16b (guard): riders in a melee by the army's engines stay in it: they are what stands between
      // the enemy and the guns (riders that rode out let a sally's knights through to the battery).
      const pull = (caught || time - r.melee >= PULL_AFTER) && !byEngines(c, sq);
      if (pull && wa !== null && wa.auto && useAbility(c.world, sq, wa, true) === '') {
        r.melee = Number.NaN;
        continue;
      }
      // A player charge commits to contact. Keep explicit Wheel Away and Skirmish available.
      const cycle = !c.world.players[c.owner]?.isHuman || sq.stanceWish === 'skirmish';
      if (cycle && pull && !wheeling(sq)) {
        const t = sq.target >= 0 ? c.world.getSquad(sq.target) : undefined;
        let dx = t !== undefined ? sq.anchor.x - t.anchor.x : -ax.ux;
        let dz = t !== undefined ? sq.anchor.z - t.anchor.z : -ax.uz;
        let l = Math.hypot(dx, dz);
        dx = l > 1e-6 ? dx / l : -ax.ux;
        dz = l > 1e-6 ? dz / l : -ax.uz;
        // Round 16b (guard): away from the enemy's hand-to-hand blocks near them too (they rode out along the
        // enemy line into the next billmen).
        for (let k = 0; k < list.length; k++) {
          const e = list[k]!;
          if (!handBlock(e) || (t !== undefined && e.id === t.id)) continue;
          const d = dist(e.x, e.z, sq.anchor.x, sq.anchor.z);
          if (d > OUT_CLEAR || d < 1e-6) continue;
          const w = 1.5 * (1 - d / OUT_CLEAR);
          dx += ((sq.anchor.x - e.x) / d) * w;
          dz += ((sq.anchor.z - e.z) / d) * w;
        }
        l = Math.hypot(dx, dz);
        dx = l > 1e-6 ? dx / l : -ax.ux;
        dz = l > 1e-6 ? dz / l : -ax.uz;
        r.px = sq.anchor.x + dx * OUT_DIST + ax.uz * side * 6;
        r.pz = sq.anchor.z + dz * OUT_DIST - ax.ux * side * 6;
        setStance(sq, 'defensive');
        if (moveTo(c.world, c.st, sq, r.px, r.pz, Math.atan2(-dx, -dz), true)) {
          r.phase = 4;
          r.at = time;
          r.melee = Number.NaN;
        }
      } else {
        const id = sq.order.kind === 'attack' ? sq.order.target : sq.target >= 0 ? sq.target : r.target;
        if (id >= 0) attackSquad(c.world, c.st, sq, id);
        else halt(c.world, c.st, sq);
      }
      continue;
    }
    r.melee = Number.NaN;
    if (r.phase === 4) {
      if (!arrived(c.st, sq, 6) && time - r.at < OUT_MAX) {
        moveTo(c.world, c.st, sq, r.px, r.pz, Number.NaN);
        continue;
      }
      r.phase = 0;
    }
    const e = r.phase !== 0 ? find(list, r.target) : null;
    if (r.phase !== 0 && e === null) r.phase = 0;
    if (r.phase === 3 && e !== null) {
      setStance(sq, 'aggressive');
      attackSquad(c.world, c.st, sq, e.id);
      continue;
    }
    if ((r.phase === 1 || r.phase === 2) && e !== null) {
      if (dist(sq.anchor.x, sq.anchor.z, r.px, r.pz) > RIDE_NEAR && time - r.at < RIDE_MAX) {
        moveTo(c.world, c.st, sq, r.px, r.pz, Number.NaN);
        continue;
      }
      if (r.phase === 1) {
        // Reach the mark's depth before turning in. The leg ends up to
        // RIDE_NEAR early, so aim that much farther down the flank.
        r.phase = 2;
        r.at = time;
        const lw = side > 0 ? ax.right + RIDE_WIDE : ax.left - RIDE_WIDE;
        const depth = along(e.x, e.z) + RIDE_NEAR;
        r.px = toX(depth, lw);
        r.pz = toZ(depth, lw);
        moveTo(c.world, c.st, sq, r.px, r.pz, Number.NaN);
        continue;
      }
      r.phase = 3;
      setStance(sq, 'aggressive');
      attackSquad(c.world, c.st, sq, e.id);
      continue;
    }
    // Pick a mark.
    const k = pick(sq, side, list, !met);
    if (k < 0) {
      // No mark yet (the lines have not met): keep station on the wing, level with the army's front.
      setStance(sq, 'defensive');
      if (!met) {
        const lw = side > 0 ? ownRight + STATION_OUT : ownLeft - STATION_OUT;
        moveTo(c.world, c.st, sq, toX(ownFront - STATION_BACK, lw), toZ(ownFront - STATION_BACK, lw), Math.atan2(ax.ux, ax.uz));
      } else halt(c.world, c.st, sq);
      continue;
    }
    const m = list[k]!;
    r.target = m.id;
    r.at = time;
    // A mark behind the enemy front, with the rider not already out past the line's end: ride round.
    const end = side > 0 ? ax.right : -ax.left;
    const behind = !handBlock(m) && along(m.x, m.z) > ax.front + 2;
    if (behind && (Math.abs(la) < end + 4 || along(sq.anchor.x, sq.anchor.z) < ax.front - RIDE_SHORT)) {
      r.phase = 1;
      const lw = side > 0 ? ax.right + RIDE_WIDE : ax.left - RIDE_WIDE;
      r.px = toX(ax.front - RIDE_SHORT, lw);
      r.pz = toZ(ax.front - RIDE_SHORT, lw);
      setStance(sq, 'defensive');
      moveTo(c.world, c.st, sq, r.px, r.pz, Number.NaN);
      continue;
    }
    r.phase = 3;
    setStance(sq, 'aggressive');
    attackSquad(c.world, c.st, sq, m.id);
  }
  return n;
}
