// Play-test round 16 (battleline: "npcs kind of crowd together instead of making it look like a
// battlefield fight"): every man in a melee has his own place. A free man of a squad in contact walks to
// an enemy (gang-up, melee.ts) only when the place he would stand at there is free: no friend within
// PLACE_FREE of it, and no other man walking to that flank. Against a line of enemies the
// flank places of the men in it are taken by their own neighbours, so the men behind the first rank hold
// their rank (their slots) until a place opens: a duel ends, a man falls, or the line's end is free to lap
// round. Each man's place is kept as an angle off his enemy's facing (the flank he took, or a spot round a
// lone man); movement.ts stands him there. A man face to face with his foe stands on the line between them.
// Runtime only, like the picks (combat/state.ts seek): it follows from the sim, so it is not saved.

import { MELEE } from '../../data/weapons';
import type { Soldier, Squad } from '../types';
import type { World } from '../World';
import { DUEL_SPACING, MAX_ATTACKERS } from './constants';
import type { CombatState } from './state';

/** A place counts as free when no other living man stands within this of it (m). */
export const PLACE_FREE = 0.8;
/** A man helping against an enemy who fights someone else stands this far round from that enemy's facing (play-test round 10). */
export const FLANK_ANGLE = (100 * Math.PI) / 180;
/** Places tried round an enemy fought by many (a swarm, round 15), as turns (rad) from the way the man comes. */
const RING = [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8, 2.4, -2.4, Math.PI];
/** Duellists stand at least the two body radii times this apart (movement.ts separation scale). */
const BODY_SCALE = 1.15;

/** No place for him there. */
export const NO_PLACE = Infinity;

interface Spots {
  /** Per soldier id: the place, as an angle off the enemy's facing (NaN: face to face, on the line between them). */
  rel: Float64Array;
  /** Per enemy soldier id: flanks taken this tick by men walking there (bit 1 left, bit 2 right). */
  claim: Uint8Array;
  /** Query buffer (callers loop over the combat state's own buffer while a place is tested). */
  nbuf: Int32Array;
}

const all = new WeakMap<World, Spots>();

function spotsOf(world: World, cs: CombatState): Spots {
  let s = all.get(world);
  const n = cs.seek.length;
  if (s === undefined) {
    s = { rel: new Float64Array(n).fill(Number.NaN), claim: new Uint8Array(n), nbuf: new Int32Array(64) };
    all.set(world, s);
  } else if (s.rel.length < n) {
    const rel = new Float64Array(n).fill(Number.NaN);
    rel.set(s.rel);
    s.rel = rel;
    const claim = new Uint8Array(n);
    claim.set(s.claim);
    s.claim = claim;
  }
  return s;
}

/** The place of soldier `id` (angle off his enemy's facing), NaN when he stands face to face or has none. */
export function placeOf(world: World, id: number): number {
  const s = all.get(world);
  return s !== undefined && id < s.rel.length ? s.rel[id]! : Number.NaN;
}

/** How far apart a man of `asq` and his enemy of `esq` stand in a duel (m): the longer reach times DUEL_SPACING, at least their bodies. */
export function standOff(asq: Squad, esq: Squad): number {
  return Math.max(DUEL_SPACING * Math.max(MELEE[asq.type.melee].reach, MELEE[esq.type.melee].reach), (asq.type.radius + esq.type.radius) * BODY_SCALE);
}

/** Start of a melee step: forget last tick's flank claims (melee.ts claims them again). */
export function beginPlaces(world: World, cs: CombatState): void {
  spotsOf(world, cs).claim.fill(0);
}

/** A man still walking to enemy `t` this tick (melee.ts): his flank there is taken. */
export function claimPlace(world: World, cs: CombatState, so: Soldier, t: number): void {
  const s = spotsOf(world, cs);
  const rel = s.rel[so.id]!;
  if (rel === FLANK_ANGLE) s.claim[t]! |= 2;
  else if (rel === -FLANK_ANGLE) s.claim[t]! |= 1;
}

const isRider = (sq: Squad): boolean => sq.type.mount === 'horse' || sq.type.mount === 'chariot';

/**
 * True when no living friend of `a` (owner `own`) stands within PLACE_FREE of (x, z). Enemies do not
 * block a place: the side whose men are looked at first would take every spot along the line (the flank
 * of one duel is beside the flank of the next) and win the fight by the order alone.
 */
function freeAt(cs: CombatState, nbuf: Int32Array, x: number, z: number, a: Soldier, own: number): boolean {
  const n = cs.hash.query(x, z, PLACE_FREE, nbuf);
  for (let k = 0; k < n; k++) {
    const j = nbuf[k]!;
    const o = cs.items[j]!;
    if (o === a || !o.alive || cs.itemSquad[j]!.owner !== own) continue;
    const dx = o.pos.x - x;
    const dz = o.pos.z - z;
    if (dx * dx + dz * dz < PLACE_FREE * PLACE_FREE) return false;
  }
  return true;
}

/**
 * The place man `a` (of `asq`) would take at enemy `e` (of `esq`), as an angle off e's facing (NaN: face
 * to face), or NO_PLACE when every place there is taken. `slots`: e's attack slots (melee.ts attackSlots).
 * An enemy who fights someone else is helped from a flank (a rider keeps everyone in front: no flank);
 * one many may fight (a swarm) is ringed; a free one is met face to face.
 */
export function placeFor(world: World, cs: CombatState, asq: Squad, a: Soldier, esq: Squad, e: Soldier, slots: number): number {
  const s = spotsOf(world, cs);
  const want = standOff(asq, esq);
  const ex = e.pos.x;
  const ez = e.pos.z;
  const bearing = Math.atan2(a.pos.x - ex, a.pos.z - ez);
  // A rider wheels his horse and keeps everyone in front, and horses keep the men round them apart: at a
  // rider, or as a rider, no place is held (movement.ts picks the flank by the way he stands, as before
  // round 16).
  if (isRider(esq) || isRider(asq)) return Number.NaN;
  if (slots > MAX_ATTACKERS) {
    // Round him: he goes when a spot near the way he comes in is free, and walks straight in (the
    // separation spreads the ring; spots held round a man who turns all the time slow the kill).
    for (let k = 0; k < RING.length; k++) {
      const ang = bearing + RING[k]!;
      if (freeAt(cs, s.nbuf, ex + Math.sin(ang) * want, ez + Math.cos(ang) * want, a, asq.owner)) return Number.NaN;
    }
    return NO_PLACE;
  }
  if (e.foe !== -1 && e.foe !== a.id) {
    // He fights another man: one of his flanks, the near one first, if nobody stands or walks there.
    let d = bearing - e.facing;
    d -= 2 * Math.PI * Math.floor((d + Math.PI) / (2 * Math.PI));
    const first = d < 0 ? -1 : 1;
    const claim = s.claim[e.id]!;
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? first : -first;
      const rel = side * FLANK_ANGLE;
      if ((claim & (side > 0 ? 2 : 1)) !== 0 && s.rel[a.id] !== rel) continue;
      const ang = e.facing + rel;
      if (freeAt(cs, s.nbuf, ex + Math.sin(ang) * want, ez + Math.cos(ang) * want, a, asq.owner)) return rel;
    }
    return NO_PLACE;
  }
  // A free enemy (or one who fights this man): face to face, on the line between them.
  return freeAt(cs, s.nbuf, ex + Math.sin(bearing) * want, ez + Math.cos(bearing) * want, a, asq.owner) ? Number.NaN : NO_PLACE;
}

/** Man `a` takes the place `rel` (from placeFor) at the enemy he walks to. */
export function takePlace(world: World, cs: CombatState, a: Soldier, rel: number): void {
  spotsOf(world, cs).rel[a.id] = rel;
}

/**
 * `a` (of `asq`) paired with `b` (of `bsq`) in reach (melee.ts). `walked`: the enemy he was walking to (-1
 * for none). He keeps the place he walked to; otherwise, helping against a man who fights someone else, he
 * takes a free flank (the near one when both are taken). `b` fights back face to face when `backs`.
 */
export function pairPlace(world: World, cs: CombatState, asq: Squad, a: Soldier, bsq: Squad, b: Soldier, walked: number, backs: boolean): void {
  const s = spotsOf(world, cs);
  if (backs) s.rel[b.id] = Number.NaN;
  if (walked === b.id) return;
  if (b.foe === -1 || b.foe === a.id || isRider(bsq)) {
    s.rel[a.id] = Number.NaN;
    return;
  }
  const rel = placeFor(world, cs, asq, a, bsq, b, MAX_ATTACKERS);
  if (rel !== NO_PLACE) {
    s.rel[a.id] = rel;
    return;
  }
  let d = Math.atan2(a.pos.x - b.pos.x, a.pos.z - b.pos.z) - b.facing;
  d -= 2 * Math.PI * Math.floor((d + Math.PI) / (2 * Math.PI));
  s.rel[a.id] = d < 0 ? -FLANK_ANGLE : FLANK_ANGLE;
}
