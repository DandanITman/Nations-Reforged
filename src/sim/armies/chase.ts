// The army lets go of an enemy it cannot catch. One rule for every order: hand-to-hand squads, or a battle line
// walking on (deploy.ts), go for an enemy squad. Once he is SLIP m farther from where the army set out after him,
// with no blow struck, or CHASE_LONG s pass and it gets no nearer, he is left alone: he is no fight candidate
// (engage.ts addTarget) and no reason to stop, and the order goes on. He is an enemy like any other again once he
// comes within AGAIN m of a squad, fights hand to hand, or stands still for STANDS s (twice as long each further
// time he slips away). One who shoots at the army from afar is answered by its archers or a rider squad (answer).
// Men on walls and squads that are no soldiers are never let go. Runtime only, as the brain is.

import { squadCombatOf } from '../combat/state';
import { shotGap, shotRange } from '../combat/targeting';
import { onWall } from '../combat/wallMen';
import type { Squad } from '../types';
import { dist, roleOf, type Ctx } from './ctx';
import { attackSquad } from './drive';
import { strengthNear } from './sense';
import { memoryOf, recOf, type Brain, type Contact } from './state';
import { aliveOf, strengthOf } from './strength';

const SLIP = 30;
const CHASE_LONG = 40;
/** Nearer by this much counts as gaining on him (m). */
const CLOSER = 10;
const AGAIN = 24;
const STANDS = 20;
/** He stands while he stays within this of one spot (m). */
const STILL = 4;
/** An enemy out of sight this long is forgotten (s). */
const FORGET = 20;
/** An enemy who hit the army this recently still shoots at it (s). */
const SHOT_RECENT = 8;
/** Shooters of a standing army step up to him over this much past their range; they and riders go out this far (m)... */
const STEP_UP = 20;
const RIDE_OUT = 80;
/** ...unless he stands with others this near who are too many for the rider (m). */
const GUARDED = 30;
/** An enemy not let go is answered once he shot this long with no shooters sent at him by the order (s). */
const LEFT_ALONE = 4;

interface Chase {
  /** Where the squad nearest him stood when the army went for him, and how far off he was. */
  x: number;
  z: number;
  off: number;
  /** The nearest the army got since, and when. */
  gap: number;
  at: number;
  gone: boolean;
  /** How often he slipped away. */
  slips: number;
  /** When the army last went for him: he slips out of sight now and then, and that is no new chase. */
  hunt: number;
  /** Where he stands and since when; when he was last seen. */
  sx: number;
  sz: number;
  still: number;
  seenAt: number;
  /** When he last hit the army from range, and since when; when shooters the order sent last attacked him. */
  shotAt: number;
  shotSince: number;
  fought: number;
}

interface Chases {
  serial: number;
  list: Map<number, Chase>;
  /** Whom the army went for since its last think. */
  hunted: Set<number>;
  /** The squads that answer now. */
  busy: Set<Squad>;
}

const all = new WeakMap<Brain, Chases>();
/** The lists of the army that thinks now. */
let now: Map<number, Chase> | null = null;
let hunted = new Set<number>();

/** True when the army that thinks now has let this enemy go. */
export const letGo = (e: Contact): boolean => now !== null && now.get(e.id)?.gone === true;

/** The army goes for this enemy, squad by squad or in line (called while it does). */
export function hunts(e: Contact): void {
  hunted.add(e.id);
}

const chaseOf = (e: Contact, t: number, hunt: number): Chase => ({ x: 0, z: 0, off: Number.NaN, gap: Infinity, at: t, gone: false, slips: 0, hunt, sx: e.x, sz: e.z, still: t, seenAt: t, shotAt: -Infinity, shotSince: t, fought: -Infinity });

/** Before the order of each think (brain.ts): note whom the army chases and who got away, and answer their shots. */
export function noteChases(c: Ctx): void {
  let st = all.get(c.b);
  if (st === undefined || st.serial !== c.b.serial) {
    st = { serial: c.b.serial, list: new Map(), hunted: new Set(), busy: new Set() };
    all.set(c.b, st);
  }
  const list = (now = st.list);
  hunted = st.hunted;
  // Nobody the brain may order (its last squad runs, say): nobody chases.
  if (c.squads.length === 0) {
    list.clear();
    hunted.clear();
    return;
  }
  const seen = memoryOf(c.st, c.owner).seen;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (sq.order.kind === 'attack' && (role === 'melee' || role === 'spear' || role === 'cavalry') && recOf(c.st, sq).kind === 'attack') hunted.add(sq.order.target);
  }
  for (const id of hunted) {
    const e = seen.get(id);
    if (list.has(id) || e === undefined || !e.visible || !e.military || onWall(e.sq)) continue;
    list.set(id, chaseOf(e, c.time, c.time));
  }
  for (const sq of c.members) {
    const sc = squadCombatOf(sq);
    const e = seen.get(sc.attackedBy);
    if (e === undefined || c.time - sc.attackedAt > SHOT_RECENT) continue;
    if (!list.has(e.id) && e.visible && e.ranged && e.military && !onWall(e.sq)) list.set(e.id, chaseOf(e, c.time, -Infinity));
    const h = list.get(e.id);
    if (h === undefined) continue;
    if (sc.attackedAt - h.shotAt > SHOT_RECENT) h.shotSince = sc.attackedAt;
    h.shotAt = Math.max(h.shotAt, sc.attackedAt);
  }
  for (const sq of c.squads) {
    const h = sq.order.kind === 'attack' && !st.busy.has(sq) && roleOf(sq) === 'ranged' ? list.get(sq.order.target) : undefined;
    if (h !== undefined) h.fought = c.time;
  }
  for (const [id, h] of list) {
    const e = seen.get(id);
    if (e === undefined || !e.visible) {
      if (c.time - h.seenAt > FORGET) list.delete(id);
      continue;
    }
    h.seenAt = c.time;
    if (dist(e.x, e.z, h.sx, h.sz) > STILL) {
      h.sx = e.x;
      h.sz = e.z;
      h.still = c.time;
    }
    // Nobody went for him yet: he is on the list for his shots only.
    if (h.hunt === -Infinity && !hunted.has(id)) continue;
    let gap = Infinity;
    let near = c.squads[0]!;
    for (let i = 0; i < c.squads.length; i++) {
      const d = dist(c.squads[i]!.anchor.x, c.squads[i]!.anchor.z, e.x, e.z);
      if (d >= gap) continue;
      gap = d;
      near = c.squads[i]!;
    }
    if (h.gone && gap >= AGAIN && !e.sq.engaged && c.time - h.still <= STANDS * 2 ** (h.slips - 1)) continue;
    if (e.sq.engaged) h.slips = 0;
    if (h.gone || e.sq.engaged || c.time - h.hunt > FORGET) h.off = Number.NaN;
    if (hunted.has(id)) h.hunt = c.time;
    h.gone = false;
    if (h.off !== h.off) {
      h.x = near.anchor.x;
      h.z = near.anchor.z;
      h.off = h.gap = gap;
      h.at = c.time;
    }
    if (gap < h.gap - CLOSER || gap < AGAIN) {
      h.gap = gap;
      h.at = c.time;
    }
    const slipped = dist(e.x, e.z, h.x, h.z) > h.off + SLIP;
    if (!slipped && c.time - h.at <= CHASE_LONG) continue;
    h.gone = true;
    h.slips++;
    // One the army could not get at where he stands is not tried again for standing there.
    if (!slipped) h.still = Infinity;
  }
  hunted.clear();
  answer(c, st, seen);
}

/**
 * An enemy who hits the army from range, and whom its order leaves alone, is answered: the shooters near enough shoot
 * back, or step up to their range when the army stands; with none, one rider squad, light first, runs him down. The
 * squads that answer are out of the order's hands this think.
 */
function answer(c: Ctx, st: Chases, seen: ReadonlyMap<number, Contact>): void {
  const busy = st.busy;
  busy.clear();
  const melee = c.squads.some((sq) => sq.engaged);
  // An army at its attack goal fights on in its line: only one told to stand somewhere steps up.
  const stands = c.army.order.kind !== 'attackRegion' && (c.b.march === 'arrived' || c.b.phase === 'there');
  for (const [id, h] of st.list) {
    const e = seen.get(id);
    if (e === undefined || !e.visible || !e.ranged || e.sq.engaged || c.time - h.shotAt > SHOT_RECENT) continue;
    // The order's fight or its battle line has him, or a melee is on.
    if (!h.gone && (melee || c.contacts.some((q) => q.visible && q.military && !q.ranged && dist(q.x, q.z, e.x, e.z) <= GUARDED) || c.time - Math.max(h.fought, h.shotSince) < LEFT_ALONE)) continue;
    const far = dist(e.x, e.z, c.cx, c.cz) > RIDE_OUT;
    let n = 0;
    for (const sq of c.squads) {
      if (far || roleOf(sq) !== 'ranged' || sq.engaged || busy.has(sq) || shotGap(sq, squadCombatOf(sq), e.sq) > shotRange(sq, squadCombatOf(sq)) + (stands ? STEP_UP : 0)) continue;
      if (attackSquad(c.world, c.st, sq, id)) {
        busy.add(sq);
        n++;
      }
    }
    if (n > 0) continue;
    let rider: Squad | null = null;
    if (!far) {
      for (const sq of c.squads) if (roleOf(sq) === 'cavalry' && !busy.has(sq) && (rider === null || (rider.type.line !== 'lightCav' && sq.type.line === 'lightCav'))) rider = sq;
    }
    if (rider !== null && strengthNear(c.contacts, e.x, e.z, GUARDED, true) <= strengthOf(rider, aliveOf(rider)) * 1.5 && attackSquad(c.world, c.st, rider, id)) busy.add(rider);
  }
  if (busy.size > 0 && stands) {
    let n = 0;
    for (const sq of c.squads) if (!busy.has(sq)) c.squads[n++] = sq;
    c.squads.length = n;
  }
}
