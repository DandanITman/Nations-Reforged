// Broken Town Hall (play-test round 2, docs/TECH.md section 33.x): a city's Town Hall that falls to
// CAPTURE.hallBreakShare of its integrity is broken. Damage holds it at that floor (it never razes from
// damage), it cannot be repaired for CAPTURE.hallRepairLock seconds, and a capture countdown may run for
// the enemy that broke it (sim/capture/countdown.ts). This file is the part damageBuilding, the
// economy and the UI call; it imports no other sim module but the capture state, so structures.ts can
// use it without an import cycle.

import { CAPTURE } from '../../data/forts';
import type { Building, City } from '../types';
import type { World } from '../World';
import { capOf, captureOf, type CityCap } from './state';

/** Integrity a broken Town Hall holds at: CAPTURE.hallBreakShare of its maximum. */
export const hallFloor = (b: Building): number => CAPTURE.hallBreakShare * b.maxIntegrity;

/**
 * True when `p` may run a broken Town Hall countdown on the city of `cap`: a real player (not the neutral
 * side), not out of the match, and an enemy of the city's owner.
 */
export function canTakeHall(world: World, cap: CityCap, p: number): boolean {
  if (!(p >= 0 && p < cap.allied.length) || cap.allied[p] === 1) return false;
  const ps = world.playerStates[p];
  return ps !== undefined && !ps.defeated && world.players[p]?.neutral !== true;
}

/**
 * After a hit took integrity off Town Hall `b` (damageBuilding; `before` is its integrity before the hit,
 * `by` the hit's owner or -1): a finished Town Hall of a standing city never goes below its floor, and
 * the hit that takes it to the floor breaks it (`hallBroken`). Sites and halls of no city are left alone.
 */
export function holdHall(world: World, b: Building, before: number, by: number): void {
  if (b.type !== 'town_hall' || b.state !== 'done' || !(b.maxIntegrity > 0)) return;
  const city = world.getCity(b.city);
  if (city === undefined || city.ruined || city.townHall !== b.id) return;
  const floor = hallFloor(b);
  if (b.integrity > floor) return;
  // Never below the floor, and a hall already below it (an old save) is not raised by a hit.
  b.integrity = Math.max(b.integrity, Math.min(before, floor));
  const cap = capOf(world, captureOf(world), city);
  if (cap.hallAt === cap.hallAt && cap.hallOwner === city.owner) return;
  resetHall(cap);
  cap.hallAt = world.time;
  cap.hallOwner = city.owner;
  cap.hallHitBy = canTakeHall(world, cap, by) ? by : -1;
  world.events.push({ kind: 'hallBroken', city: city.id, owner: city.owner, by, x: b.x, z: b.z }, world.tick);
}

/** Forget a city's broken Town Hall state (no events). */
export function resetHall(cap: CityCap): void {
  cap.hallAt = Number.NaN;
  cap.hallOwner = -1;
  cap.hallHitBy = -1;
  cap.hallBy = -1;
  cap.hallLeft = Number.NaN;
  cap.hallAway = 0;
  cap.hallPaused = false;
  cap.bellUntil = -1;
}

/** A city changed hands or fell: its Town Hall is whole again as far as capture goes (no events). */
export function clearHall(world: World, city: City): void {
  const cap = captureOf(world).cities.get(city.id);
  if (cap !== undefined) resetHall(cap);
}

/**
 * Seconds left of the repair lock on `b` (0 when it can be repaired): a broken Town Hall cannot be
 * repaired for CAPTURE.hallRepairLock seconds from the moment it broke.
 */
export function hallRepairLock(world: World, b: Building): number {
  if (b.type !== 'town_hall') return 0;
  const cap = captureOf(world).cities.get(b.city);
  if (cap === undefined || cap.hallAt !== cap.hallAt) return 0;
  return Math.max(0, cap.hallAt + CAPTURE.hallRepairLock - world.time);
}

/** A city's broken Town Hall state for the UI and the army brain. */
export interface HallInfo {
  /** True while the Town Hall is broken. */
  broken: boolean;
  /** Seconds left of the repair lock (0 when over). */
  lock: number;
  /** The player of the running countdown, or -1. */
  by: number;
  /** Seconds left of the countdown (NaN when none runs). */
  left: number;
  /** Defenders in the square hold the countdown. */
  contested: boolean;
  /** The capturer has nobody within CAPTURE.hallReach: the countdown waits (and is cancelled after the grace). */
  waiting: boolean;
  /** Seconds the full countdown has (60 after Rome's Last Bell). */
  total: number;
  /** A Last Bell (lastBell.ts) stops the countdown now. */
  stopped: boolean;
}

/** Fill `out` with the city's broken Town Hall state; false (and `out` cleared) when it is not broken. */
export function hallInfo(world: World, city: City, out: HallInfo): boolean {
  const cap = captureOf(world).cities.get(city.id);
  if (cap === undefined || cap.hallAt !== cap.hallAt || city.ruined) {
    out.broken = false;
    out.lock = 0;
    out.by = -1;
    out.left = Number.NaN;
    out.contested = false;
    out.waiting = out.stopped = false;
    out.total = CAPTURE.hallCountdown;
    return false;
  }
  const running = cap.hallBy >= 0;
  out.broken = true;
  out.lock = Math.max(0, cap.hallAt + CAPTURE.hallRepairLock - world.time);
  out.by = cap.hallBy;
  out.left = running ? Math.max(0, cap.hallLeft) : Number.NaN;
  out.contested = running && cap.hallPaused;
  out.waiting = running && cap.hallAway > 0;
  out.total = cap.hallTotal;
  out.stopped = running && world.time < cap.bellUntil && cap.bellClock === 0;
  return true;
}

/** A fresh HallInfo to reuse with hallInfo. */
export const newHallInfo = (): HallInfo => ({ broken: false, lock: 0, by: -1, left: Number.NaN, contested: false, waiting: false, total: CAPTURE.hallCountdown, stopped: false });

/** Seconds as a clock, rounded up: "2:40". */
export function lockClock(seconds: number): string {
  const t = Math.max(0, Math.ceil(seconds - 1e-9));
  const s = t % 60;
  return `${Math.floor(t / 60)}:${s < 10 ? '0' : ''}${s}`;
}

/** Why `b` cannot be repaired now ('' when it can): "Town Hall is broken: no repair for 2:40". */
export function repairLockReason(world: World, b: Building): string {
  const lock = hallRepairLock(world, b);
  return lock > 0 ? `Town Hall is broken: no repair for ${lockClock(lock)}` : '';
}
