// The broken Town Hall countdown (play-test round 2, docs/TECH.md section 33.x): once a city's Town Hall
// is broken (sim/capture/hall.ts), a CAPTURE.hallCountdown second countdown runs for one enemy player,
// no general or army needed. It starts for the owner of the hit that broke it (else the enemy with the
// most military within CAPTURE.hallReach of the hall), runs while that player has any military soldier
// within reach, pauses while defenders stand in the city square and the capturer has nobody there, and
// is cancelled after CAPTURE.hallLeaveGrace seconds with nobody within reach. Another enemy can start
// one only after a cancel. At 0 the city flips (a capital too: its owner is out, play-test round 12). A shielded city
// starts none. When the repair lock is over and the hall is repaired above its floor, it is whole again.

import { CAPTURE } from '../../data/forts';
import { squadCombatOf, type SquadCombat } from '../combat/state';
import type { Building, City } from '../types';
import type { World } from '../World';
import { flipCity } from './flip';
import { canTakeHall, hallFloor, resetHall } from './hall';
import { countIn, countInside, SQUAD_REACH } from './square';
import type { CityCap } from './state';

const REACH = CAPTURE.hallReach;
const REACH2 = (CAPTURE.hallReach + SQUAD_REACH) ** 2;
const SQUARE_R = CAPTURE.squareRadius;
const SQUARE_REACH2 = (CAPTURE.squareRadius + SQUAD_REACH) ** 2;

/** Military soldiers of each player in the city square this pass (scratch, index = player id). */
let inSq = new Int32Array(8);

/**
 * Count the enemy military (any kind, not routed) of every player who may take the hall: within
 * CAPTURE.hallReach of the hall into `cap.near`, and in the city square (inside the walls when it has
 * them) into `inSq`.
 */
function countNear(world: World, cap: CityCap, th: Building): void {
  const near = cap.near;
  const n = near.length;
  if (inSq.length < n) inSq = new Int32Array(n);
  near.fill(0);
  inSq.fill(0);
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || sq.type.role !== 'military' || sq.retreating) continue;
    const p = sq.owner;
    if (p >= n || !canTakeHall(world, cap, p)) continue;
    let dx = sq.anchor.x - th.x;
    let dz = sq.anchor.z - th.z;
    if (dx * dx + dz * dz >= REACH2) continue;
    const sc: SquadCombat = squadCombatOf(sq);
    near[p] = near[p]! + countIn(sq, sc, th.x, th.z, REACH);
    dx = sq.anchor.x - cap.sx;
    dz = sq.anchor.z - cap.sz;
    if (dx * dx + dz * dz >= SQUARE_REACH2) continue;
    const clip = cap.clip;
    inSq[p] = inSq[p]! + (clip === null ? countIn(sq, sc, cap.sx, cap.sz, SQUARE_R) : countInside(sq, sc, cap.sx, cap.sz, SQUARE_R, clip));
  }
}

/** The player with the most military within reach, or -1 for nobody. */
function mostNear(cap: CityCap): number {
  let best = -1;
  let most = 0;
  const near = cap.near;
  for (let p = 0; p < near.length; p++) {
    if (near[p]! > most) {
      most = near[p]!;
      best = p;
    }
  }
  return best;
}

/** Start the countdown for `p` (`hallCountdown` on). */
function start(world: World, city: City, cap: CityCap, p: number, th: Building): void {
  cap.hallBy = p;
  cap.hallLeft = cap.hallTotal = CAPTURE.hallCountdown;
  cap.hallAway = 0;
  cap.hallPaused = false;
  const ev = { kind: 'hallCountdown' as const, city: city.id, owner: city.owner, by: p, on: true, endsAt: world.time + cap.hallLeft, x: th.x, z: th.z };
  world.events.push(ev, world.tick);
}

/** Cancel a running countdown (`hallCountdown` off); the hall stays broken. */
function cancel(world: World, city: City, cap: CityCap, x: number, z: number): void {
  if (cap.hallBy < 0) return;
  const by = cap.hallBy;
  cap.hallBy = -1;
  cap.hallLeft = Number.NaN;
  cap.hallAway = 0;
  cap.hallPaused = false;
  world.events.push({ kind: 'hallCountdown', city: city.id, owner: city.owner, by, on: false, endsAt: Number.NaN, x, z }, world.tick);
}

/**
 * One capture pass (4 Hz, `dt` the time gathered since) of a city's broken Town Hall. Returns true when
 * the city fell (flipped). Runs after the capture bar, so a city falls once per pass.
 */
export function stepHall(world: World, city: City, cap: CityCap, dt: number): boolean {
  if (cap.hallAt !== cap.hallAt) return false;
  const th = world.getBuilding(city.townHall);
  if (th === undefined || th.state !== 'done' || cap.hallOwner !== city.owner) {
    // Gone, or the city changed hands some other way: nothing is left to count down.
    cancel(world, city, cap, city.x, city.z);
    resetHall(cap);
    return false;
  }
  // Repaired above the floor once the lock is over: whole again.
  if (world.time >= cap.hallAt + CAPTURE.hallRepairLock && th.integrity > hallFloor(th) + 1e-6) {
    cancel(world, city, cap, th.x, th.z);
    resetHall(cap);
    return false;
  }
  countNear(world, cap, th);
  let p = cap.hallBy;
  if (p >= 0 && !canTakeHall(world, cap, p)) {
    // The capturer is out of the match or now an ally.
    cancel(world, city, cap, th.x, th.z);
    p = -1;
  }
  if (p < 0) {
    if (world.time < city.shieldUntil) return false;
    p = cap.hallHitBy;
    cap.hallHitBy = -1;
    if (!canTakeHall(world, cap, p)) p = mostNear(cap);
    if (p < 0) return false;
    start(world, city, cap, p, th);
  }
  if (cap.near[p] === 0) {
    cap.hallAway += dt;
    cap.hallPaused = false;
    if (cap.hallAway >= CAPTURE.hallLeaveGrace - 1e-9) cancel(world, city, cap, th.x, th.z);
    return false;
  }
  cap.hallAway = 0;
  cap.hallPaused = cap.defenders > 0 && inSq[p] === 0;
  if (cap.hallPaused) return false;
  cap.hallLeft -= world.time < cap.bellUntil ? dt * cap.bellClock : dt;
  if (cap.hallLeft > 1e-9) return false;
  resetHall(cap);
  flipCity(world, city, p);
  cap.holdT = 0;
  return true;
}
