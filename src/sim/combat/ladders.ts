// Siege ladders (docs/TECH.md section 23.2): a ladder crew in contact with an enemy wall piece raises
// its ladder in LADDER_RAISE seconds. While it stands, the piece's nav cells are open to the ladder
// owner's squads (they climb over) and closed to everyone else; it falls when the crew dies, retreats
// or moves, or when the piece is razed, and the piece blocks again.
//
// Opening a piece lifts its footprint (setFootprint) and one obstacle reference from each other
// blocked cell of the piece (the ring's seal along the wall's axis, kept by sim/forts), except cells
// that belong to a neighbouring structure or gate. The last ladder to fall puts back exactly what it
// lifted. A razed piece is open anyway, so nothing is put back then.
// Round 16 (siege pass 2): a foot squad may hold an improvised ladder (no carriage): it stands while the squad
// keeps at the piece within IMPROVISED_SHIFT of where it stood.

import { BUILDINGS } from '../../data/buildings';
import { GUN_MUZZLE } from '../../data/units';
import { setFootprint } from '../cities/footprint';
import { hostile } from '../cities/sides';
import { footMask, pointInRect } from '../cities/geometry';
import type { Building, Gun, Squad } from '../types';
import type { World } from '../World';
import { LADDER_SHIFT } from './constants';
import { siegeOf, siegeStateOf, type Ladder, type Opening } from './siegeState';

/** The ladder's foot stands this far ahead of its carriage (GUN_MUZZLE). */
const AHEAD = GUN_MUZZLE.ladder.ahead;
/** The axis cells of a piece are sampled this often (m), leaving this much free at each end (m). */
const AXIS_STEP = 0.1;
const AXIS_END = 1;

/**
 * Round 16 (siege pass 2): an improvised ladder (raised by a foot squad of an army with no engines, armies/orders
 * assault.ts) falls when the squad's anchor moves more than this from where it stood (m).
 */
const IMPROVISED_SHIFT = 6;

/** Where a ladder's foot is (ahead of the carriage), written into `out`. */
export function ladderFoot(g: Gun, out: { x: number; z: number }): void {
  out.x = g.pos.x + Math.sin(g.facing) * AHEAD;
  out.z = g.pos.z + Math.cos(g.facing) * AHEAD;
}

/** True when a ladder of another player already stands against `b` (one owner per piece). */
export function ladderBlocked(world: World, b: Building, owner: number): boolean {
  const o = siegeStateOf(world).openings.get(b.id);
  return o !== undefined && o.owner !== owner;
}

/** The cells of a wall piece: its footprint cells and the cells along its long axis (ends left out). */
function pieceCells(world: World, b: Building): number[] {
  const nav = world.map.nav;
  const m = footMask(nav, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot);
  const set = new Set<number>(m.foot.subarray(0, m.footCount));
  // The axis runs along local x (the wall's length).
  const half = Math.max(0, b.w * 0.5 - AXIS_END);
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  for (let t = -half; t <= half + 1e-9; t += AXIS_STEP) {
    const cx = nav.cellX(b.x + t * c);
    const cz = nav.cellZ(b.z - t * s);
    if (nav.inBounds(cx, cz)) set.add(nav.index(cx, cz));
  }
  return Array.from(set).sort((p, q) => p - q);
}

/**
 * True when cell `i`'s centre lies inside another standing solid building or gate than `b` (its
 * obstacle reference is not the piece's to lift).
 */
function ownedByOther(world: World, b: Building, i: number): boolean {
  const nav = world.map.nav;
  const cx = i % nav.cols;
  const x = (cx + 0.5) * nav.cell;
  const z = ((i - cx) / nav.cols + 0.5) * nav.cell;
  const list = world.buildings;
  for (let k = 0; k < list.length; k++) {
    const o = list[k]!;
    if (o === b || o.state === 'razed' || (!BUILDINGS[o.type].solid && o.type !== 'gate')) continue;
    if (pointInRect(x, z, o.x, o.z, o.w * 0.5, o.d * 0.5, o.rot, 0.05)) return true;
  }
  return false;
}

/** Open wall piece `b` to `owner`: its cells walkable for that player only. */
function openPiece(world: World, b: Building, owner: number): Opening {
  const nav = world.map.nav;
  const cells = pieceCells(world, b);
  setFootprint(world, b, false);
  const gate: number[] = [];
  const freed: number[] = [];
  for (const i of cells) {
    if (nav.gateOwner(i) !== -1 || ownedByOther(world, b, i)) continue;
    gate.push(i);
    if (nav.hasObstacle(i)) freed.push(i);
  }
  const freedCells = Int32Array.from(freed);
  const gateCells = Int32Array.from(gate);
  if (freedCells.length > 0) nav.removeObstacle(freedCells);
  nav.setGate(gateCells, owner);
  // Use the foot-only rule of a dry ditch without making routes detour around the
  // ladder. The men slow on the rungs in movement.ts. A real breach clears both rules.
  nav.setDitch(gateCells, true, 1);
  return { building: b, owner, count: 0, gateCells, freed: freedCells };
}

/** Close an opened piece again (unless it was razed or removed meanwhile). */
function closePiece(world: World, o: Opening): void {
  const nav = world.map.nav;
  const b = o.building;
  nav.setDitch(o.gateCells, false, 1);
  nav.setGate(o.gateCells, -1);
  if (b.state === 'razed' || world.getBuilding(b.id) !== b) return;
  if (o.freed.length > 0) nav.addObstacle(o.freed);
  setFootprint(world, b, true);
}

/** Raise `sq`'s ladder against wall piece `b`: open the piece to its owner. */
export function raiseLadder(world: World, sq: Squad, b: Building): void {
  const ss = siegeStateOf(world);
  const st = siegeOf(sq);
  if (st.ladder !== null || ladderBlocked(world, b, sq.owner)) return;
  let o = ss.openings.get(b.id);
  if (o === undefined) {
    o = openPiece(world, b, sq.owner);
    ss.openings.set(b.id, o);
  }
  o.count++;
  const g = sq.gun;
  const ladder: Ladder = {
    squad: sq,
    building: b,
    owner: sq.owner,
    opening: o,
    fx: g !== null ? g.pos.x : sq.anchor.x,
    fz: g !== null ? g.pos.z : sq.anchor.z,
  };
  ss.ladders.push(ladder);
  st.ladder = ladder;
}

/** Take a ladder down: the last one off a piece makes it block again. */
export function dropLadder(world: World, ladder: Ladder): void {
  const ss = siegeStateOf(world);
  const i = ss.ladders.indexOf(ladder);
  if (i < 0) return;
  ss.ladders.splice(i, 1);
  const st = siegeOf(ladder.squad);
  if (st.ladder === ladder) st.ladder = null;
  st.raise = 0;
  const g = ladder.squad.gun;
  if (g !== null) g.deployed = false;
  const o = ladder.opening;
  o.count--;
  if (o.count > 0) return;
  ss.openings.delete(o.building.id);
  closePiece(world, o);
}

/** Drop the squad's ladder, if one stands. */
export function dropLadderOf(world: World, sq: Squad): void {
  const l = siegeOf(sq).ladder;
  if (l !== null) dropLadder(world, l);
  else siegeOf(sq).raise = 0;
}

/** Right-clicking a landed ladder sends foot squads just past its far face. Keep a
 * narrow frontage until the whole squad is clear. The regular move order does the rest. */
export function ladderExit(world: World, wall: Building, owner: number): { x: number; z: number; facing: number } | null {
  if (wall.type !== 'wall' || wall.state === 'razed') return null;
  const l = siegeStateOf(world).ladders.find((a) => a.building === wall && a.owner === owner);
  if (!l) return null;
  const c = Math.cos(wall.rot);
  const s = Math.sin(wall.rot);
  const dx = l.fx - wall.x;
  const dz = l.fz - wall.z;
  const sign = dx * s + dz * c >= 0 ? -1 : 1;
  const half = Math.max(0, wall.w * 0.5 - 1);
  const along = Math.max(-half, Math.min(half, dx * c - dz * s));
  const depth = sign * (wall.d * 0.5 + 8);
  return {
    x: wall.x + c * along + s * depth,
    z: wall.z - s * along + c * depth,
    facing: Math.atan2(sign * s, sign * c),
  };
}

/**
 * Every standing ladder falls when its crew is gone, retreats or moved, when the squad attacks something
 * else, or when its piece is razed, removed or no longer an enemy's. Runs each combat tick, also for
 * squads that already left world.squads.
 */
export function checkLadders(world: World): void {
  const list = siegeStateOf(world).ladders;
  for (let i = list.length - 1; i >= 0; i--) {
    const l = list[i];
    if (l === undefined) continue;
    const sq = l.squad;
    const b = l.building;
    const g = sq.gun;
    let stands =
      !sq.destroyed &&
      !sq.retreating &&
      sq.targetBuilding === b.id &&
      b.state !== 'razed' &&
      hostile(world, b.owner, sq.owner) &&
      world.getBuilding(b.id) === b &&
      world.getSquad(sq.id) === sq;
    if (stands) {
      // Round 16 (siege pass 2): a foot squad's improvised ladder (no carriage) stands while the squad keeps near it.
      const dx = (g !== null ? g.pos.x : sq.anchor.x) - l.fx;
      const dz = (g !== null ? g.pos.z : sq.anchor.z) - l.fz;
      const shift = g !== null ? LADDER_SHIFT : IMPROVISED_SHIFT;
      stands = dx * dx + dz * dz <= shift * shift;
    }
    if (stands) {
      let crew = 0;
      for (let k = 0; k < sq.soldiers.length; k++) if (sq.soldiers[k]!.alive) crew++;
      stands = crew > 0;
    }
    if (!stands) dropLadder(world, l);
  }
}
