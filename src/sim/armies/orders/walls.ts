// Defend City on the walls (docs/TECH.md section 33.x, play-test round 3): the army's archers,
// crossbows and gunners climb onto the city's finished wall pieces (combat/wallMen.ts does the walk,
// the climb and the posts), the sides nearest seen enemies first, else spread evenly round the ring.
// Squads with a post on the city's walls leave the order's stations: they hold their posts while the
// army defends the city. Melee and spear squads keep the gates and the square (defend.ts). In peace
// the wall men move along the wall walk to a free piece nearby now and then (play-test round 8).

import { hash01 } from '../../../core/rng';
import { WALL_MEN } from '../../../data/armies';
import { allied } from '../../cities/sides';
import { releaseCombat } from '../../combat';
import { adoptPost, pieceTaken, shiftPost, standable, startManning, wallCity, wallPhase, wallPiece, wallShooter } from '../../combat/wallMen';
import type { Building, City, Squad } from '../../types';
import type { CityInfo } from '../cityinfo';
import { dist, type Ctx } from '../ctx';
import { stanceFor } from './common';

/** Scratch: the city's free and manned wall pieces, and seen enemies near it. */
const free: Building[] = [];
const manned: Building[] = [];
const threatX: number[] = [];
const threatZ: number[] = [];
const one: Squad[] = [];

/**
 * Take the squads already posted on `city`'s walls out of c.squads (they hold their posts; a hand post
 * becomes the army's). Returns how many members stand up on the walls now.
 */
export function keepWallMen(c: Ctx, city: City): number {
  let w = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (wallCity(sq) === city.id) {
      adoptPost(sq);
      stanceFor(sq, 'hold');
      continue;
    }
    c.squads[w++] = sq;
  }
  c.squads.length = w;
  let up = 0;
  for (let i = 0; i < c.members.length; i++) {
    const sq = c.members[i]!;
    if (wallCity(sq) === city.id && wallPhase(sq) === 'up') up++;
  }
  return up;
}

/** Index in `free` of the piece for a squad at (x, z): nearest a threat, else farthest from the manned pieces, else nearest. */
function pickWall(x: number, z: number): number {
  let best = 0;
  let bestS = Infinity;
  for (let i = 0; i < free.length; i++) {
    const b = free[i]!;
    let s: number;
    if (threatX.length > 0) {
      s = Infinity;
      for (let k = 0; k < threatX.length; k++) s = Math.min(s, dist(b.x, b.z, threatX[k]!, threatZ[k]!));
    } else if (manned.length > 0) {
      let near = Infinity;
      for (let k = 0; k < manned.length; k++) near = Math.min(near, dist(b.x, b.z, manned[k]!.x, manned[k]!.z));
      s = -near;
    } else s = dist(b.x, b.z, x, z);
    if (s < bestS) {
      bestS = s;
      best = i;
    }
  }
  return best;
}

/**
 * The commandable ranged foot squads still in c.squads go up on the city's free finished wall pieces
 * (one order each from the think's budget). Squads that get a post leave c.squads.
 */
export function sendToWalls(c: Ctx, city: City, o: CityInfo): void {
  const world = c.world;
  free.length = 0;
  manned.length = 0;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.city !== city.id || !standable(b) || !allied(world, c.owner, b.owner)) continue;
    if (pieceTaken(world, b)) manned.push(b);
    else free.push(b);
  }
  if (free.length === 0) return;
  threatX.length = 0;
  threatZ.length = 0;
  const reach = o.wallR + WALL_MEN.threat;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || !e.military || dist(e.x, e.z, o.cx, o.cz) > reach) continue;
    threatX.push(e.x);
    threatZ.push(e.z);
  }
  let w = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!wallShooter(sq) || free.length === 0 || c.st.ordersLeft <= 0 || c.st.pathLeft <= 0) {
      c.squads[w++] = sq;
      continue;
    }
    const b = free[pickWall(sq.anchor.x, sq.anchor.z)]!;
    c.st.ordersLeft--;
    one[0] = sq;
    one.length = 1;
    releaseCombat(world, one);
    one.length = 0;
    stanceFor(sq, 'hold');
    const nav = world.map.nav;
    nav.lastExpanded = 0;
    const manning = startManning(world, sq, b, 'army');
    c.st.pathLeft -= 1 + nav.lastExpanded;
    if (!manning) {
      c.squads[w++] = sq;
      continue;
    }
    // Its piece and the pieces its men spill onto are manned now.
    let f = 0;
    for (let k = 0; k < free.length; k++) {
      const p = free[k]!;
      if (pieceTaken(world, p)) manned.push(p);
      else free[f++] = p;
    }
    free.length = f;
  }
  c.squads.length = w;
}

/** In peace a wall squad moves along the wall walk every WALL_SHIFT s plus up to WALL_SHIFT_RAND more... */
const WALL_SHIFT = 40;
const WALL_SHIFT_RAND = 50;
/** ...to the nearest free piece of its ring whose centre is at most this far from its own (m). */
const WALL_SHIFT_REACH = 32;
/** Sim time each wall squad of a Defend City army next moves along the wall. */
const shiftAt = new WeakMap<Squad, number>();

/**
 * In peace: the army's squads up on `city`'s walls move along the wall walk now and then (shiftPost),
 * each at its own times, to the nearest free piece of their ring within WALL_SHIFT_REACH.
 */
export function shiftWallMen(c: Ctx, city: City): void {
  const world = c.world;
  for (let i = 0; i < c.members.length; i++) {
    const sq = c.members[i]!;
    if (wallCity(sq) !== city.id || wallPhase(sq) !== 'up') continue;
    const main = wallPiece(sq);
    if (main === null || main.fort === null) continue;
    const roll = hash01((Math.imul(sq.id + 1, 0x3c6ef372) ^ Math.round(c.time * 4)) | 0);
    const at = shiftAt.get(sq);
    if (at === undefined || at > c.time + WALL_SHIFT + WALL_SHIFT_RAND) {
      shiftAt.set(sq, c.time + WALL_SHIFT * 0.5 + WALL_SHIFT_RAND * roll);
      continue;
    }
    if (c.time < at) continue;
    shiftAt.set(sq, c.time + WALL_SHIFT + WALL_SHIFT_RAND * roll);
    let best: Building | null = null;
    let bestD = WALL_SHIFT_REACH;
    const list = world.buildings;
    for (let k = 0; k < list.length; k++) {
      const b = list[k]!;
      if (b === main || b.city !== city.id || !standable(b) || b.fort!.ring !== main.fort.ring) continue;
      if (!allied(world, c.owner, b.owner) || pieceTaken(world, b, sq)) continue;
      const d = dist(b.x, b.z, main.x, main.z);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (best !== null) shiftPost(world, sq, best);
  }
}
