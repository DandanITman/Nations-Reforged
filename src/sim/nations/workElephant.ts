// The Khmer start's old work elephant (data/starts.ts). It hauls logs from the first second: it walks to a
// tree, pulls a log out of it, carries it on its tusks to the nearest own woodcutter's lodge (the hall while
// there is none) and lays it on the pile there. Each log pays WORK_ELEPHANT.log timber and comes out of a real
// tree (economy/trees.ts), so the only way to make it earn more is a shorter walk: a lodge next to the trees.
// Its owner may send it to another lodge or wood, where it then stays. Squad.haul holds the errand; a replay
// of the commands makes it again.

import { angleDiff, localToWorld } from '../../core/math';
import { inDanger } from '../cities/sides';
import { chopTree, pickWithin, standingNear, TREE, TREE_STANDING, treesOf } from '../economy/trees';
import { countJobs, doorOf, nearestFor, walkTo } from '../economy/work';
import { leadOf } from '../units/formation';
import type { Building, Haul, Squad } from '../types';
import type { World } from '../World';
import { earn } from './easternIncome';

export const WORK_ELEPHANT = {
  /** Timber of one log. */
  log: 30,
  /** Seconds to pull a log out of a tree and lift it (the log is free of the tree after `pull`), to lay it down, to turn away. */
  lift: 5.6,
  pull: 1.5,
  lay: 2.2,
  rest: 1.3,
  /** It stands this far from the trunk it works at, clear of the crowns, and from the middle of its pile (m). */
  stand: 5.6,
  crown: 4.4,
  pile: 2.9,
  /** An order that ends this near a lodge or a wood sends it to work there (m). */
  reach: 22,
  /** Lodges and trees are looked for this far off (m). */
  seek: 110,
  /** Seconds it stands where its owner left it before it goes back to work by itself. */
  patience: 30,
  /** It turns home from enemies this near its way (m), and goes out again when none is within `calm` for `wait` seconds. */
  danger: 26,
  calm: 36,
  wait: 4,
  /** Failed walks in a row before it stands a while. */
  tries: 4,
};

/** Steps between two looks at its errand (4 a second). */
const EVERY = 5;
const spot = { x: 0, z: 0 };
const place = { x: 0, z: 0 };
/** Sides of a tree it tries, from due south toward the side it comes from (rad): seen from the side first. */
const SIDES = [1.2, 0.7, -1.2, 0.2, -0.6];

const newHaul = (): Haul => ({
  phase: 'seek', at: 0, load: 0, tree: -1, skip: -1, fails: 0, drop: -1, post: -1, wood: null, stamp: -1, piles: [],
});

export function stepWorkElephants(world: World): void {
  if (world.tick % EVERY !== 0) return;
  for (const sq of world.squads) if (sq.hauls === true && !sq.destroyed) work(world, sq, (sq.haul ??= newHaul()));
}

function enter(world: World, h: Haul, phase: Haul['phase']): void {
  h.phase = phase;
  h.at = world.time;
}

const finished = (world: World, sq: Squad, id: number, type: Building['type']): Building | undefined => {
  const b = world.getBuilding(id);
  return b !== undefined && b.owner === sq.owner && b.type === type && b.state === 'done' ? b : undefined;
};

/** The nearest finished own building of `type` within `r` of (x, z); one with people at work counts as 40 m nearer. */
function nearestOwn(world: World, sq: Squad, type: Building['type'], x: number, z: number, r: number): Building | undefined {
  let best: Building | undefined;
  let bestD = Infinity;
  for (const b of world.buildings) {
    if (b.owner !== sq.owner || b.type !== type || b.state !== 'done') continue;
    const d = Math.hypot(b.x - x, b.z - z);
    if (d > r) continue;
    const score = type === 'woodcutter' && countJobs(world, b, 'gather') > 0 ? d - 40 : d;
    if (score < bestD) {
      best = b;
      bestD = score;
    }
  }
  return best;
}

/** Where its logs go: the lodge it was sent to, else the nearest lodge, else the hall. */
function dropFor(world: World, sq: Squad, h: Haul): Building | undefined {
  const post = finished(world, sq, h.post, 'woodcutter');
  if (post !== undefined) return post;
  h.post = -1;
  const { x, z } = h.wood ?? sq.anchor;
  return nearestOwn(world, sq, 'woodcutter', x, z, WORK_ELEPHANT.seek) ?? nearestOwn(world, sq, 'town_hall', x, z, Infinity);
}

/** The tree of its next log: near the drop place, or in the wood it was sent to while trees stand there. */
function nextTree(world: World, sq: Squad, h: Haul, drop: Building): number {
  const ts = treesOf(world);
  const { x, z } = sq.anchor;
  if (h.wood !== null) {
    const at = { ...h.wood, owner: sq.owner };
    const edge = pickWithin(ts, at, x, z, h.skip, TREE.reach, (k) => clearSide(world, sq, k));
    const i = edge >= 0 ? edge : pickWithin(ts, at, x, z, h.skip, TREE.reach);
    if (i >= 0) return i;
    h.wood = null;
  }
  // A tree at the edge of its wood first: there is room for it, and people see it work.
  const edge = (i: number) => clearSide(world, sq, i);
  for (const r of [TREE.reach, TREE.far, 80, WORK_ELEPHANT.seek]) {
    const i = pickWithin(ts, drop, x, z, h.skip, r, edge);
    if (i >= 0) return i;
  }
  return pickWithin(ts, drop, x, z, h.skip, WORK_ELEPHANT.seek);
}

const open = (world: World, sq: Squad, x: number, z: number): boolean => {
  const { nav } = world.map;
  const mover = nav.mover;
  nav.mover = sq.owner;
  const ok = nav.isWalkable(x, z);
  nav.mover = mover;
  return ok;
};

/** The pile at `b`: beside its walls, clear of the door, on ground the elephant can stand before. */
function pileAt(world: World, sq: Squad, h: Haul, b: Building): Haul['piles'][number] {
  const known = h.piles.find((p) => p.drop === b.id);
  const standAt = (p: { x: number; z: number; rot: number }) => localToWorld(p, p.rot, 0, WORK_ELEPHANT.pile);
  if (known !== undefined) {
    const s = standAt(known);
    if (open(world, sq, s.x, s.z)) return known;
    h.piles.splice(h.piles.indexOf(known), 1);
  }
  let at: { x: number; z: number; rot: number } | undefined;
  for (const [side, ahead] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
    const p = { ...localToWorld(b, b.rot, side * (b.w / 2 + 2.4), ahead * (b.d / 2 - 1.6)), rot: ahead > 0 ? b.rot : b.rot + Math.PI };
    const s = standAt(p);
    if (!open(world, sq, p.x, p.z) || !open(world, sq, s.x, s.z)) continue;
    // One the trees do not hide from the south, if there is one.
    const seen = standingNear(world, p.x, p.z + 4, WORK_ELEPHANT.crown) === 0;
    if (seen || at === undefined) at = p;
    if (seen) break;
  }
  if (at === undefined) {
    doorOf(world, b, 5, spot);
    at = { x: spot.x, z: spot.z, rot: b.rot };
  }
  const pile = { drop: b.id, x: at.x, z: at.z, rot: at.rot, logs: 0 };
  h.piles.push(pile);
  // It remembers the last places only.
  if (h.piles.length > 3) h.piles.shift();
  return pile;
}

/** Walk to (x, z) and stand facing (fx, fz). */
function go(world: World, sq: Squad, x: number, z: number, fx: number, fz: number): boolean {
  if (!nearestFor(world, sq.owner, x, z, 4, spot)) return false;
  return Math.hypot(sq.anchor.x - spot.x, sq.anchor.z - spot.z) < 0.5
    || walkTo(world, sq, spot.x, spot.z, Math.atan2(fx - spot.x, fz - spot.z));
}

/**
 * Where it stands to work at tree `i`, into `place`: in the open, and never behind the crowns for the
 * camera's usual view from the south. False when crowns cover every such side.
 */
function clearSide(world: World, sq: Squad, i: number): boolean {
  const t = world.map.trees[i]!;
  const { stand, crown } = WORK_ELEPHANT;
  const own = sq.anchor.x < t.x ? -1 : 1;
  for (const turn of SIDES) {
    place.x = t.x + Math.sin(own * turn) * stand;
    place.z = t.z + Math.cos(own * turn) * stand;
    if (open(world, sq, place.x, place.z) && standingNear(world, place.x, place.z, crown) === 0
      && standingNear(world, place.x, place.z + 5, crown) === 0) return true;
  }
  place.x = t.x + Math.sin(own * SIDES[0]!) * stand;
  place.z = t.z + Math.cos(own * SIDES[0]!) * stand;
  return false;
}

function toTree(world: World, sq: Squad, i: number): boolean {
  const t = world.map.trees[i]!;
  clearSide(world, sq, i);
  return go(world, sq, place.x, place.z, t.x, t.z);
}

function toDrop(world: World, sq: Squad, h: Haul, b: Building): boolean {
  const p = pileAt(world, sq, h, b);
  const s = localToWorld(p, p.rot, 0, WORK_ELEPHANT.pile);
  return go(world, sq, s.x, s.z, p.x, p.z);
}

/** Start the way to the drop place with a log, to a tree without one. */
function setOut(world: World, sq: Squad, h: Haul): void {
  const { tries } = WORK_ELEPHANT;
  if (h.fails >= tries && world.time - h.at < 10) return;
  const drop = dropFor(world, sq, h);
  enter(world, h, 'seek');
  if (drop === undefined) return;
  h.drop = drop.id;
  if (h.load > 0) {
    if (toDrop(world, sq, h, drop)) enter(world, h, 'toDrop');
    else h.fails++;
    return;
  }
  h.tree = nextTree(world, sq, h, drop);
  h.skip = -1;
  if (h.tree >= 0 && toTree(world, sq, h.tree)) enter(world, h, 'toTree');
  else {
    h.skip = h.tree;
    h.fails++;
  }
}

/** A new order of its owner: where it ends says where it works from then on. */
function heed(world: World, sq: Squad, h: Haul): void {
  h.stamp = sq.manualAt;
  enter(world, h, 'told');
  if (sq.order.kind !== 'move') return;
  const { x, z } = sq.order.target;
  h.post = nearestOwn(world, sq, 'woodcutter', x, z, WORK_ELEPHANT.reach)?.id ?? -1;
  h.wood = h.post < 0 && pickWithin(treesOf(world), { x, z, owner: sq.owner }, x, z, -1, WORK_ELEPHANT.reach / 2) >= 0 ? { x, z } : null;
}

/** Enemies on its way: home, and wait there. True while it does. */
function flees(world: World, sq: Squad, h: Haul): boolean {
  const { x, z } = sq.anchor;
  const { danger, calm, wait } = WORK_ELEPHANT;
  if (h.phase !== 'fled') {
    const to = sq.order.kind === 'move' ? sq.order.target : sq.anchor;
    if (!inDanger(world, sq.owner, x, z, to.x, to.z, danger)) return false;
    enter(world, h, 'fled');
    const hall = nearestOwn(world, sq, 'town_hall', x, z, Infinity);
    if (hall !== undefined) {
      doorOf(world, hall, 4, place);
      // Already home, or the enemy stands between: it stays where it is.
      if (Math.hypot(place.x - x, place.z - z) > 6) go(world, sq, place.x, place.z, 2 * place.x - hall.x, 2 * place.z - hall.z);
    }
    return true;
  }
  // The place it goes back to must be safe as well as the hall.
  const t = h.load > 0 ? world.getBuilding(h.drop) : world.map.trees[h.tree];
  if (inDanger(world, sq.owner, x, z, t?.x, t?.z, calm)) h.at = world.time;
  if (world.time - h.at < wait) return true;
  enter(world, h, 'seek');
  return false;
}

function work(world: World, sq: Squad, h: Haul): void {
  const now = world.time;
  const { lift, pull, lay, rest, stand, patience, log } = WORK_ELEPHANT;
  if (sq.retreating || sq.garrison >= 0) {
    enter(world, h, 'seek');
    return;
  }
  if (sq.manualAt > h.stamp) heed(world, sq, h);
  if (h.phase === 'told') {
    if (sq.moving || sq.queue.length > 0) h.at = now;
    // At a lodge or a wood it starts at once.
    else if (now - h.at >= (sq.order.kind === 'hold' && (h.post >= 0 || h.wood !== null) && now - h.stamp > 1 ? 1 : patience)) enter(world, h, 'seek');
    return;
  }
  if (world.tick % (4 * EVERY) === 0 && flees(world, sq, h)) return;
  const age = now - h.at;
  // On the way it is there once it stands and has turned to its work.
  const there = !sq.moving && sq.order.kind !== 'move';
  switch (h.phase) {
    case 'seek':
      setOut(world, sq, h);
      break;
    case 'toTree': {
      const ts = treesOf(world);
      const t = world.map.trees[h.tree];
      if (t === undefined || ts.stage[h.tree] !== TREE_STANDING) enter(world, h, 'seek');
      else if (there) {
        const d = Math.hypot(sq.anchor.x - t.x, sq.anchor.z - t.z);
        const f = leadOf(sq)?.facing ?? sq.facing;
        const want = Math.atan2(t.x - sq.anchor.x, t.z - sq.anchor.z);
        if (d > stand + 2.6) {
          // The way ended short of it.
          h.skip = h.tree;
          h.fails++;
          enter(world, h, 'seek');
        } else if (Math.abs(angleDiff(f, want)) < 0.2 || age > 90) enter(world, h, 'lift');
        else sq.facing = want;
      }
      break;
    }
    case 'lift':
      if (h.load === 0 && age >= pull) {
        const got = chopTree(world, treesOf(world), h.tree, log);
        // Somebody else felled it first.
        if (got <= 0) enter(world, h, 'seek');
        else h.load = log;
        h.fails = 0;
      } else if (age >= lift) setOut(world, sq, h);
      break;
    case 'toDrop': {
      const b = world.getBuilding(h.drop);
      if (b === undefined || b.owner !== sq.owner || b.state !== 'done') enter(world, h, 'seek');
      else if (there) {
        const p = pileAt(world, sq, h, b);
        if (Math.hypot(sq.anchor.x - p.x, sq.anchor.z - p.z) < WORK_ELEPHANT.pile + 2.6 || h.fails >= WORK_ELEPHANT.tries) enter(world, h, 'lay');
        else {
          h.fails++;
          enter(world, h, 'seek');
        }
      }
      break;
    }
    case 'lay':
      if (age < lay) break;
      {
        const p = h.piles.find((q) => q.drop === h.drop);
        const got = earn(world, sq.owner, 'timber', h.load);
        if (p !== undefined) p.logs++;
        world.events.push({ kind: 'delivered', owner: sq.owner, res: 'timber', amount: got, x: p?.x ?? sq.anchor.x, z: p?.z ?? sq.anchor.z }, world.tick);
        h.load = 0;
        h.fails = 0;
        enter(world, h, 'rest');
      }
      break;
    case 'rest':
      if (age >= rest) setOut(world, sq, h);
      break;
  }
}
