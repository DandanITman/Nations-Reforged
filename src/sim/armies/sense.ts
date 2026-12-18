// What an army knows (GDD 10.5, docs/TECH.md section 24.2): enemy squads its owner sees now through
// world.vision, plus where it last saw the ones that went into fog. Never anything hidden: a
// remembered squad is forgotten after MEMORY_TIME, when it dies, or when its last-seen spot is in
// sight again without it.

import { hostile } from '../cities/sides';
import { squadCombatOf } from '../combat/state';
import { onWall } from '../combat/wallMen';
import type { Squad } from '../types';
import type { World } from '../World';
import { MEMORY_TIME, memoryOf, type ArmiesState, type Contact } from './state';
import { aliveOf, strengthOf } from './strength';

/** Contacts are scanned again when the owner's vision changed, or after this many ticks at most. */
const RESCAN_TICKS = 5;

/**
 * Enemy squads player `p` sees now or remembers. Scanned again when the owner's vision grid changed
 * (it is rebuilt every VISION_PERIOD) or RESCAN_TICKS passed, so armies of a player thinking on
 * nearby ticks share one scan.
 */
export function contactsOf(world: World, st: ArmiesState, p: number): readonly Contact[] {
  const mem = memoryOf(st, p);
  const version = world.vision.version(p);
  if (mem.tick >= 0 && world.tick - mem.tick < RESCAN_TICKS && version === mem.version) return mem.list;
  mem.tick = world.tick;
  mem.version = version;
  const seen = mem.seen;
  const all = mem.all;
  for (let i = 0; i < all.length; i++) all[i]!.visible = false;
  const vision = world.vision;
  const now = world.time;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const e = squads[q]!;
    if (e.destroyed || e.garrison >= 0 || !hostile(world, p, e.owner)) continue;
    if (!vision.squadVisible(p, e)) continue;
    const alive = aliveOf(e);
    if (alive === 0) continue;
    let c = seen.get(e.id);
    if (c === undefined) {
      c = blank(e);
      seen.set(e.id, c);
      all.push(c);
    }
    fill(c, e, alive, now);
  }
  const list = mem.list;
  list.length = 0;
  let w = 0;
  for (let i = 0; i < all.length; i++) {
    const c = all[i]!;
    if (!c.visible) {
      const sq = world.getSquad(c.id);
      if (sq === undefined || sq.destroyed || now - c.t > MEMORY_TIME || !hostile(world, p, sq.owner) || vision.visible(p, c.x, c.z)) {
        seen.delete(c.id);
        continue;
      }
    }
    all[w++] = c;
    list.push(c);
  }
  all.length = w;
  return list;
}

function blank(e: Squad): Contact {
  return {
    id: e.id,
    sq: e,
    x: 0,
    z: 0,
    t: 0,
    alive: 0,
    strength: 0,
    visible: false,
    military: false,
    cavalry: false,
    ranged: false,
    siege: false,
    caravan: false,
  };
}

function fill(c: Contact, e: Squad, alive: number, now: number): void {
  const type = e.type;
  c.sq = e;
  c.x = e.anchor.x;
  c.z = e.anchor.z;
  // Play-test round 13 (conquer): men on a wall stand on its walk, not at the anchor (the foot point
  // inside the wall): an army measures its shots to where they are.
  if (onWall(e)) {
    const sc = squadCombatOf(e);
    if (sc.alive > 0) {
      c.x = sc.cx;
      c.z = sc.cz;
    }
  }
  c.t = now;
  c.alive = alive;
  c.strength = strengthOf(e, alive);
  c.visible = true;
  c.military = type.role === 'military' || type.role === 'guard';
  c.cavalry = type.mount !== 'none' && type.mount !== 'cart' && type.role === 'military';
  c.ranged = type.ranged !== null && type.gun === null;
  c.siege = type.gun !== null;
  c.caravan = type.role === 'caravan';
}

/** Military strength of the contacts within `r` of (x, z) (visible ones only when `visibleOnly`). */
export function strengthNear(list: readonly Contact[], x: number, z: number, r: number, visibleOnly = false): number {
  const r2 = r * r;
  let s = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i]!;
    if (!c.military || (visibleOnly && !c.visible)) continue;
    const dx = c.x - x;
    const dz = c.z - z;
    if (dx * dx + dz * dz <= r2) s += c.strength;
  }
  return s;
}

/** The nearest visible contact to (x, z) within `r` (military only when `military`), or null. */
export function nearestContact(list: readonly Contact[], x: number, z: number, r: number, military: boolean): Contact | null {
  let best: Contact | null = null;
  let bestD = r * r;
  for (let i = 0; i < list.length; i++) {
    const c = list[i]!;
    if (!c.visible || (military && !c.military)) continue;
    const dx = c.x - x;
    const dz = c.z - z;
    const d = dx * dx + dz * dz;
    if (d <= bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}
