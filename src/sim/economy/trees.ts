// Trees as a timber source (play-test round 5). Each map tree holds some timber. Woodcutters chop at
// a standing tree near their camp until it is empty; then it falls and leaves a stump, whose nav cell
// opens. A stump with nothing built or standing on it grows back quickly, so a map never runs out of
// trees (user, 2026-10-24): a sapling after TREE.regrow seconds (its cell blocks again) that reaches full size after TREE.grow seconds and can
// then be cut again. Kept beside the World in a WeakMap like the economy state. Deterministic: the
// timings are hashes of the map seed, the tree index and its regrowth count (no RNG draws), so a
// replay of the command record rebuilds it. A bucket grid finds the trees near a camp without a scan
// of every tree, and only stumps and saplings are visited once a second.

import { hash01 } from '../../core/rng';
import { pointInRect } from '../cities/geometry';
import { repathAround } from '../cities/footprint';
import { heightAt, terrainAt } from '../map/heightfield';
import { TerrainKind, type MapData, type TreeInstance } from '../map/types';
import type { Building } from '../types';
import type { World } from '../World';

export const TREE_STANDING = 0;
export const TREE_STUMP = 1;
export const TREE_SAPLING = 2;

export const TREE = {
  /** Timber in a tree: the smallest tree (scale 0.7) holds woodMin, the largest (1.4) woodMax. */
  woodMin: 60,
  woodMax: 100,
  /** Seconds from felling until a sapling appears. */
  regrowMin: 30,
  regrowMax: 50,
  /** Seconds a sapling takes to reach full size. */
  growMin: 40,
  growMax: 70,
  /** A camp's woodcutters chop trees within `reach` m of its centre, else out to `far` m. */
  reach: 28,
  far: 48,
  /** Woodcutters on one tree at most, and the extra metres a tree counts per woodcutter already on it. */
  perTree: 2,
  sharePenalty: 10,
  /** Seconds a woodcutter waits before he looks again when no tree is in reach. */
  retry: 5,
  /** Seconds a woodcutter of a governed player waits at a bare camp before the governor takes him. */
  giveUp: 20,
  /** Seconds before a blocked regrowth (a building or a unit on the stump) tries again. */
  regrowRetry: 5,
  /** Woodcutters stand this far from the trunk (m). */
  stand: 1.2,
  /** Trunks this close to a footprint stop it regrowing (the placement rule's TREE_CLEARANCE). */
  clearance: 1.5,
};

/** Bucket size of the tree grid (m). */
const BUCKET = 8;
/** Entries kept in the change log render reads (render redraws everything when it falls behind). */
export const TREE_LOG = 1024;

export interface TreeState {
  groves?: Building[];
  map: MapData;
  /** Trees covered (map.trees.length when last checked). */
  n: number;
  /** Only the trees planted during play need to be sent to joining players. */
  plantedFrom?: number;
  /** Timber left in each standing tree. */
  wood: Float32Array;
  stage: Uint8Array;
  /** world.time of the last stage change (felled, sapling) and of the next one (sapling, grown). */
  at: Float64Array;
  due: Float64Array;
  /** Woodcutters working each tree. */
  users: Uint8Array;
  /** Times each tree has grown back (varies its timings). */
  cycle: Uint16Array;
  /** 1 when felling this tree opened its nav cell (it blocks again as a sapling). */
  opened: Uint8Array;
  /** Stumps and saplings, the only trees the once a second step visits. */
  pending: number[];
  cols: number;
  rows: number;
  /** Bucket grid: tree indices of bucket k are items[start[k] .. start[k + 1]). */
  start: Int32Array;
  items: Int32Array;
  /** Bumped on every stage change; log[(version - 1) % TREE_LOG] is the tree that changed. */
  version: number;
  log: Int32Array;
  /** Camps (building ids) whose last tree search found nothing in reach. */
  bare: Set<number>;
}

const states = new WeakMap<World, TreeState>();

/** The tree state of a world, created on first use and grown when trees were added to the map. */
export function treesOf(world: World): TreeState {
  let ts = states.get(world);
  if (ts === undefined) {
    ts = {
      map: world.map,
      n: 0,
      wood: new Float32Array(0),
      stage: new Uint8Array(0),
      at: new Float64Array(0),
      due: new Float64Array(0),
      users: new Uint8Array(0),
      cycle: new Uint16Array(0),
      opened: new Uint8Array(0),
      pending: [],
      cols: 1,
      rows: 1,
      start: new Int32Array(2),
      items: new Int32Array(0),
      version: 0,
      log: new Int32Array(TREE_LOG),
      bare: new Set(),
    };
    states.set(world, ts);
  }
  if (ts.n !== world.map.trees.length) grow(ts);
  return ts;
}

/** The tree state if the sim made one (render and UI read it without creating it). */
export const peekTrees = (world: World): TreeState | undefined => states.get(world);

function grow(ts: TreeState): void {
  const trees = ts.map.trees;
  const n = trees.length;
  const old = ts.n;
  const wood = new Float32Array(n);
  const stage = new Uint8Array(n);
  const at = new Float64Array(n);
  const due = new Float64Array(n);
  const users = new Uint8Array(n);
  const cycle = new Uint16Array(n);
  const opened = new Uint8Array(n);
  const keep = Math.min(old, n);
  wood.set(ts.wood.subarray(0, keep));
  stage.set(ts.stage.subarray(0, keep));
  at.set(ts.at.subarray(0, keep));
  due.set(ts.due.subarray(0, keep));
  users.set(ts.users.subarray(0, keep));
  cycle.set(ts.cycle.subarray(0, keep));
  opened.set(ts.opened.subarray(0, keep));
  for (let i = keep; i < n; i++) wood[i] = fullWood(ts.map, i);
  ts.wood = wood;
  ts.stage = stage;
  ts.at = at;
  ts.due = due;
  ts.users = users;
  ts.cycle = cycle;
  ts.opened = opened;
  ts.n = n;
  if (n < old) ts.pending = ts.pending.filter((i) => i < n);
  // Rebuild once per batch of new trees, preserving existing workers and regrowth.
  const cols = Math.max(1, Math.ceil(ts.map.width / BUCKET));
  const rows = Math.max(1, Math.ceil(ts.map.depth / BUCKET));
  const start = new Int32Array(cols * rows + 1);
  const key = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const t = trees[i]!;
    const k = bucketOf(t.x, cols) + bucketOf(t.z, rows) * cols;
    key[i] = k;
    start[k + 1]!++;
  }
  for (let k = 0; k < cols * rows; k++) start[k + 1]! += start[k]!;
  const fill = start.slice(0, cols * rows);
  const items = new Int32Array(n);
  for (let i = 0; i < n; i++) items[fill[key[i]!]!++] = i;
  ts.cols = cols;
  ts.rows = rows;
  ts.start = start;
  ts.items = items;
}

const bucketOf = (v: number, size: number): number => Math.min(size - 1, Math.max(0, Math.floor(v / BUCKET)));

/** Timber in tree `i` when full grown: more in bigger trees. */
function fullWood(map: MapData, i: number): number {
  const s = map.trees[i]!.scale;
  const k = Math.min(1, Math.max(0, (s - 0.7) / 0.7));
  return TREE.woodMin + (TREE.woodMax - TREE.woodMin) * k;
}

/** Deterministic 0..1 per tree, regrowth and purpose. */
function roll(ts: TreeState, i: number, salt: number): number {
  return hash01((Math.imul(ts.map.seed | 0, 0x2c1b3c6d) ^ Math.imul(i + 1, 0x297a2d39) ^ Math.imul(ts.cycle[i]! + 1, 0x68e31da4) ^ salt) | 0);
}

function noteChange(ts: TreeState, i: number): void {
  ts.log[ts.version % TREE_LOG] = i;
  ts.version++;
}

/** Append a whole planting in one batch. Each new trunk blocks a previously open cell. */
export function plantTrees(world: World, trees: TreeInstance[], seconds: number): void {
  if (!trees.length) return;
  const { nav } = world.map;
  const start = world.map.trees.length;
  world.map.trees.push(...trees);
  const ts = treesOf(world);
  ts.plantedFrom ??= start;
  let x0=Infinity, x1=-Infinity, z0=Infinity, z1=-Infinity;
  for (let i = start; i < ts.n; i++) {
    const t = world.map.trees[i]!;
    ts.stage[i] = TREE_SAPLING;
    ts.wood[i] = 0;
    ts.at[i] = world.time;
    ts.due[i] = world.time + seconds;
    ts.pending.push(i);
    nav.setTerrainSpeed(nav.index(nav.cellX(t.x), nav.cellZ(t.z)), 0);
    x0=Math.min(x0,t.x); x1=Math.max(x1,t.x);
    z0=Math.min(z0,t.z); z1=Math.max(z1,t.z);
    noteChange(ts, i);
  }
  // Repair existing orders across the new barrier once, after its last cell closes.
  repathAround(world,x0-nav.cell,z0-nav.cell,x1+nav.cell,z1+nav.cell);
}

/** True when tree `i` stands full grown (it can be cut). */
export function treeStanding(world: World, i: number): boolean {
  const ts = states.get(world);
  return ts === undefined || i >= ts.n ? i >= 0 && i < world.map.trees.length : ts.stage[i] === TREE_STANDING;
}

/** True when tree `i` is a stump (placement ignores stumps). */
export function treeFelled(world: World, i: number): boolean {
  const ts = states.get(world);
  return ts !== undefined && i < ts.n && ts.stage[i] === TREE_STUMP;
}

/**
 * The tree camp `b`'s woodcutter at (x, z) should chop next: a standing tree with room within
 * TREE.reach of the camp (else TREE.far), scored by its distance to the camp, a third of its distance
 * to the woodcutter and TREE.sharePenalty per woodcutter already on it. `skip` is left out. -1 when
 * none is in reach.
 */
export function pickTree(ts: TreeState, b: Building, x: number, z: number, skip: number): number {
  const best = pickWithin(ts, b, x, z, skip, TREE.reach);
  return best >= 0 ? best : pickWithin(ts, b, x, z, skip, TREE.far);
}

/** pickTree's choice within `r` of any place `b`; `fits` may refuse a tree. */
export function pickWithin(ts: TreeState, b: Pick<Building, 'owner' | 'x' | 'z'>, x: number, z: number, skip: number, r: number, fits?: (i: number) => boolean): number {
  const trees = ts.map.trees;
  const r2 = r * r;
  const bx0 = bucketOf(b.x - r, ts.cols);
  const bx1 = bucketOf(b.x + r, ts.cols);
  const bz0 = bucketOf(b.z - r, ts.rows);
  const bz1 = bucketOf(b.z + r, ts.rows);
  let best = -1;
  let bestScore = Infinity;
  for (let bz = bz0; bz <= bz1; bz++) {
    for (let bx = bx0; bx <= bx1; bx++) {
      const k = bx + bz * ts.cols;
      for (let j = ts.start[k]!; j < ts.start[k + 1]!; j++) {
        const i = ts.items[j]!;
        if (i === skip || ts.stage[i] !== TREE_STANDING || ts.users[i]! >= TREE.perTree) continue;
        const t = trees[i]!;
        const dx = t.x - b.x;
        const dz = t.z - b.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > r2) continue;
        // Cut planted thickets from the edge in. Interior trees have nowhere to stand.
        if (t.planter !== undefined) {
          const nav = ts.map.nav;
          if (!nav.isWalkable(t.x + nav.cell, t.z) && !nav.isWalkable(t.x - nav.cell, t.z) &&
              !nav.isWalkable(t.x, t.z + nav.cell) && !nav.isWalkable(t.x, t.z - nav.cell)) continue;
        }
        if (ts.groves?.some(g => g.owner === b.owner && (t.x-g.x)**2 + (t.z-g.z)**2 <= 625)) continue;
        const score = Math.sqrt(d2) + Math.hypot(t.x - x, t.z - z) / 3 + ts.users[i]! * TREE.sharePenalty;
        // Ties go to the lower index (the bucket order is fixed, so this is deterministic anyway).
        if ((score < bestScore || (score === bestScore && i < best)) && (fits === undefined || fits(i))) {
          bestScore = score;
          best = i;
        }
      }
    }
  }
  return best;
}

/** A woodcutter takes or lets go of tree `i`. */
export function takeTree(ts: TreeState, i: number): void {
  if (i >= 0 && i < ts.n && ts.users[i]! < 255) ts.users[i]!++;
}
export function dropTree(ts: TreeState, i: number): void {
  if (i >= 0 && i < ts.n && ts.users[i]! > 0) ts.users[i]!--;
}

/**
 * Chop `amount` of timber from standing tree `i`. Returns what it gave (all of it unless the tree ran
 * out); an empty tree is felled.
 */
export function chopTree(world: World, ts: TreeState, i: number, amount: number): number {
  if (i < 0 || i >= ts.n || ts.stage[i] !== TREE_STANDING || !(amount > 0)) return 0;
  const left = ts.wood[i]!;
  if (amount < left) {
    ts.wood[i] = left - amount;
    return amount;
  }
  fellTree(world, ts, i);
  return left;
}

/** Fell tree `i`: a stump that regrows later; its nav cell opens unless something else blocks it. */
export function fellTree(world: World, ts: TreeState, i: number): void {
  if (ts.stage[i] !== TREE_STANDING) return;
  ts.stage[i] = TREE_STUMP;
  ts.wood[i] = 0;
  ts.at[i] = world.time;
  ts.due[i] = world.time + TREE.regrowMin + (TREE.regrowMax - TREE.regrowMin) * roll(ts, i, 0x51);
  ts.pending.push(i);
  noteChange(ts, i);
  const nav = world.map.nav;
  const t = world.map.trees[i]!;
  const cx = nav.cellX(t.x);
  const cz = nav.cellZ(t.z);
  if (!nav.inBounds(cx, cz)) return;
  const idx = nav.index(cx, cz);
  if (nav.terrainSpeed(idx) !== 0 || trunkInCell(ts, i, cx, cz) || rockInCell(world.map, cx, cz)) return;
  const byte = cellByte(world.map, cx, cz);
  if (byte === 0) return;
  nav.setTerrainSpeed(idx, byte);
  ts.opened[i] = 1;
}

/** Once a second: stumps whose time came grow saplings, saplings whose time came stand full grown. */
export function stepTrees(world: World): void {
  if (world.tick % 20 !== 0) return;
  const ts = states.get(world);
  if (ts === undefined || ts.pending.length === 0) return;
  if (ts.n !== world.map.trees.length) grow(ts);
  const time = world.time;
  const pending = ts.pending;
  for (let k = 0; k < pending.length; k++) {
    const i = pending[k]!;
    if (time < ts.due[i]!) continue;
    if (ts.stage[i] === TREE_STUMP) {
      const why = regrowProblem(world, ts, i);
      if (why === 'never') {
        // Under water for good: it stays a stump.
        pending[k] = pending[pending.length - 1]!;
        pending.pop();
        k--;
        continue;
      }
      if (why !== '') {
        ts.due[i] = time + TREE.regrowRetry;
        continue;
      }
      ts.stage[i] = TREE_SAPLING;
      ts.at[i] = time;
      ts.due[i] = time + TREE.growMin + (TREE.growMax - TREE.growMin) * roll(ts, i, 0x9e);
      if (ts.opened[i] === 1) {
        const t = world.map.trees[i]!;
        const nav = world.map.nav;
        nav.setTerrainSpeed(nav.index(nav.cellX(t.x), nav.cellZ(t.z)), 0);
        ts.opened[i] = 0;
      }
      noteChange(ts, i);
    } else {
      ts.stage[i] = TREE_STANDING;
      ts.at[i] = time;
      ts.cycle[i] = Math.min(65535, ts.cycle[i]! + 1);
      ts.wood[i] = fullWood(world.map, i);
      pending[k] = pending[pending.length - 1]!;
      pending.pop();
      k--;
      noteChange(ts, i);
    }
  }
}

/**
 * Why stump `i` cannot grow back now: '' when it can, 'never' under water, else a reason to try again
 * later (a building or ditch on it, a unit on its cell). Any ground a tree stood on grows it back.
 */
function regrowProblem(world: World, ts: TreeState, i: number): string {
  const map = world.map;
  const t = map.trees[i]!;
  if (heightAt(map, t.x, t.z) < map.waterLevel) return 'never';
  const nav = map.nav;
  const cx = nav.cellX(t.x);
  const cz = nav.cellZ(t.z);
  if (!nav.inBounds(cx, cz)) return 'never';
  const idx = nav.index(cx, cz);
  if (nav.hasObstacle(idx) || nav.hasDitch(idx)) return 'built';
  const list = world.buildings;
  for (let k = 0; k < list.length; k++) {
    const b = list[k]!;
    if (b.state === 'razed') continue;
    if (pointInRect(t.x, t.z, b.x, b.z, b.w / 2, b.d / 2, b.rot, TREE.clearance)) return 'built';
  }
  if (ts.opened[i] === 1 && unitInCell(world, cx, cz)) return 'unit';
  return '';
}

/** A living soldier standing on nav cell (cx, cz) (a sapling must not close a cell over him). */
export function unitInCell(world: World, cx: number, cz: number): boolean {
  const nav = world.map.nav;
  const cell = nav.cell;
  const mx = (cx + 0.5) * cell;
  const mz = (cz + 0.5) * cell;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed) continue;
    const a = sq.anchor;
    if (nav.cellX(a.x) === cx && nav.cellZ(a.z) === cz) return true;
    if (Math.abs(a.x - mx) > 60 || Math.abs(a.z - mz) > 60) continue;
    const s = sq.soldiers;
    for (let j = 0; j < s.length; j++) {
      const so = s[j]!;
      if (so.alive && nav.cellX(so.pos.x) === cx && nav.cellZ(so.pos.z) === cz) return true;
    }
  }
  return false;
}

/** Another trunk (standing or a sapling) on nav cell (cx, cz). */
function trunkInCell(ts: TreeState, i: number, cx: number, cz: number): boolean {
  const nav = ts.map.nav;
  const trees = ts.map.trees;
  const t = trees[i]!;
  const k = bucketOf(t.x, ts.cols) + bucketOf(t.z, ts.rows) * ts.cols;
  // A 2 m cell can straddle buckets: look in the 3 by 3 buckets around.
  const bx = k % ts.cols;
  const bz = (k - bx) / ts.cols;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = bx + dx;
      const z = bz + dz;
      if (x < 0 || z < 0 || x >= ts.cols || z >= ts.rows) continue;
      const kk = x + z * ts.cols;
      for (let j = ts.start[kk]!; j < ts.start[kk + 1]!; j++) {
        const o = ts.items[j]!;
        if (o === i || ts.stage[o] === TREE_STUMP) continue;
        if (nav.cellX(trees[o]!.x) === cx && nav.cellZ(trees[o]!.z) === cz) return true;
      }
    }
  }
  return false;
}

/** A rock blocks nav cell (cx, cz) (the rule of sim/nav/buildNav.ts). */
export function rockInCell(map: MapData, cx: number, cz: number): boolean {
  const nav = map.nav;
  const cell = nav.cell;
  const mx = (cx + 0.5) * cell;
  const mz = (cz + 0.5) * cell;
  for (const r of map.rocks) {
    if (nav.cellX(r.x) === cx && nav.cellZ(r.z) === cz) return true;
    const dx = mx - r.x;
    const dz = mz - r.z;
    if (dx * dx + dz * dz <= r.radius * r.radius) return true;
  }
  return false;
}

/** Wadeable water depth (the map module's SHALLOW_MAX) and the slope limits of sim/nav/buildNav.ts. */
const SHALLOW_MAX = 0.6;
const TAN25 = Math.tan((25 * Math.PI) / 180);
const TAN35 = Math.tan((35 * Math.PI) / 180);

/** Terrain speed byte of nav cell (cx, cz) without its trunk (the rule of sim/nav/buildNav.ts). */
export function cellByte(map: MapData, cx: number, cz: number): number {
  const cell = map.nav.cell;
  const half = cell * 0.5;
  const x = (cx + 0.5) * cell;
  const z = (cz + 0.5) * cell;
  const water = map.waterLevel;
  const depth = water - heightAt(map, x, z);
  const low = Math.min(
    heightAt(map, x - half, z - half),
    heightAt(map, x + half, z - half),
    heightAt(map, x - half, z + half),
    heightAt(map, x + half, z + half),
  );
  if (depth > SHALLOW_MAX || water - low > SHALLOW_MAX) return 0;
  if (depth > 0) return 128;
  const sx = (heightAt(map, x + half, z) - heightAt(map, x - half, z)) / cell;
  const sz = (heightAt(map, x, z + half) - heightAt(map, x, z - half)) / cell;
  const s2 = sx * sx + sz * sz;
  const kind = terrainAt(map, x, z);
  if (kind === TerrainKind.Cliff || s2 > TAN35 * TAN35) return 0;
  if (kind === TerrainKind.Forest) return 191;
  if (kind === TerrainKind.Rock || s2 > TAN25 * TAN25) return 230;
  return 255;
}

/** Note whether camp `b`'s last tree search found a tree. */
export function markBare(ts: TreeState, b: Building, bare: boolean): void {
  if (bare) ts.bare.add(b.id);
  else ts.bare.delete(b.id);
}

/** True when camp `b`'s woodcutters found no standing tree in reach (UI). */
export function campBare(world: World, b: Building): boolean {
  const ts = states.get(world);
  return ts !== undefined && ts.bare.has(b.id);
}

/**
 * True when camp `b` has a standing tree with room for one more woodcutter in reach (the governor and
 * the AI send workers only to such camps).
 */
export function campHasTree(world: World, b: Building): boolean {
  return pickTree(treesOf(world), b, b.x, b.z, -1) >= 0;
}

/** Count standing trees within `r`, optionally excluding trunks a foundation would clear. */
export function standingNear(world: World, x: number, z: number, r: number, keep?: (tree: TreeInstance) => boolean): number {
  return treeCountNear(world, x, z, r, true, keep);
}

/** Count every reserved trunk position, including stumps, unless only mature trees are wanted. */
export function treeCountNear(world: World, x: number, z: number, r: number, mature = false, keep?: (tree: TreeInstance) => boolean): number {
  const ts = treesOf(world);
  const trees = ts.map.trees;
  let n = 0;
  for (let bz = bucketOf(z - r, ts.rows); bz <= bucketOf(z + r, ts.rows); bz++) {
    for (let bx = bucketOf(x - r, ts.cols); bx <= bucketOf(x + r, ts.cols); bx++) {
      const k = bx + bz * ts.cols;
      for (let j = ts.start[k]!; j < ts.start[k + 1]!; j++) {
        const i = ts.items[j]!;
        const t = trees[i]!;
        if ((!mature || ts.stage[i] === TREE_STANDING) && Math.hypot(t.x - x, t.z - z) <= r && (!keep || keep(t))) n++;
      }
    }
  }
  return n;
}
