// Walkability grid and pathfinding (docs/TECH.md section 8).
// A* on the 8-connected grid with an octile heuristic, then string pulling with lineWalkable.
// When landmarks are prepared (ALT), the heuristic also takes the landmark lower bound, which
// stays admissible and cuts expansions sharply around barriers such as the river.
// Search buffers are typed arrays allocated once per grid and reused by every search.
// Castle ditches (docs/TECH.md section 33.x, play-test round 3): ditch cells are slow and cost extra for
// foot movers, and closed to heavy movers (mounted, wheeled, crewed: the `heavy` flag).

import type { Vec2 } from '../../core/math';
import { MinHeap } from './MinHeap';
import { Regions, type PassRule } from './regions';

/** Most nodes one search may expand before it gives up and returns the best partial path. */
export const NODE_LIMIT = 60000;

const SQRT2 = Math.SQRT2;
/** Neighbour offsets: 4 straight moves first, then 4 diagonals. */
const NDX = [1, -1, 0, 0, 1, 1, -1, -1];
const NDZ = [0, 0, 1, -1, 1, -1, 1, -1];
/** Seconds-per-meter factor for each stored speed byte (1 / speed factor). */
const INV_SPEED = new Float64Array(256);
for (let i = 1; i < 256; i++) INV_SPEED[i] = 255 / i;
/** A line that passes this close to a cell corner (in cells) checks both side cells. */
const CORNER_EPS = 1e-3;
/** Most landmarks prepareLandmarks keeps. */
const MAX_LANDMARKS = 16;
/** Landmarks one search uses: those with the largest bound between its start and goal. */
const ACTIVE_LANDMARKS = 6;
/** A blocked goal looks this far (m) back toward the mover for open ground before it takes the nearest. */
const NEAR_SIDE = 40;

export class NavGrid {
  readonly cols: number;
  readonly rows: number;
  /** Cell size in meters (2). */
  readonly cell: number;
  /** Per cell: 0 = blocked, otherwise speed factor * 255 (1..255). */
  readonly speed: Uint8Array;

  // Search state, created on first use.
  private g: Float64Array | null = null;
  private parent: Int32Array | null = null;
  /** Per node: 2 * searchId when open, 2 * searchId + 1 when closed. */
  private state: Uint32Array | null = null;
  private cells: Int32Array | null = null;
  private heap: MinHeap | null = null;
  private searchId = 0;
  private readonly offsets: Int32Array;
  private readonly tmp: Vec2 = { x: 0, z: 0 };
  private readonly one = new Int32Array(1);
  // Landmark distances, interleaved: lm[node * lmCount + l]. Infinity where unreachable.
  private lm: Float32Array | null = null;
  private lmCount = 0;
  // Active landmarks of the current search: index, distance to the goal, start to goal bound.
  private readonly lmActive = new Int32Array(ACTIVE_LANDMARKS);
  private readonly lmGoal = new Float64Array(ACTIVE_LANDMARKS);
  private readonly lmBound = new Float64Array(ACTIVE_LANDMARKS);
  /** Nodes expanded by the last findPath call (for stats and tests). */
  lastExpanded = 0;
  /**
   * Heuristic weight. 1 is plain A* (optimal grid paths). 1.1 bounds the grid path at 10% over
   * optimal (under 1% after smoothing in practice) and roughly halves the nodes expanded.
   */
  heuristicWeight = 1.1;
  /**
   * Bumped every time dynamic obstacles (building footprints) block or free cells. Code that caches
   * paths or detours can compare it with the version it planned against and re-plan when it moved.
   */
  version = 0;
  // Dynamic obstacles, created on first use: how many obstacles cover each cell, and the cell's
  // terrain speed from before the first one, restored when the last one leaves.
  private obstacles: Uint8Array | null = null;
  private terrain: Uint8Array | null = null;
  /**
   * Gates (TECH 23.3), created on first use: per cell 0 for no gate, else the gate owner's id + 1.
   * A gate cell is open to its owner and closed to every other mover.
   */
  private gates: Uint8Array | null = null;
  /**
   * Whose squads are moving right now, for gates: -1 (the default) treats every gate as open. Code that
   * plans or steers a player's squads sets this to that player first and puts it back to -1 after.
   */
  mover = -1;
  /**
   * Castle ditches (play-test round 3, sim/forts/ditch.ts), created on first use: per cell how many dry
   * ditch pieces cover it, and the cell's speed byte from before the first one (restored when the last
   * one goes). A ditch cell is slow for foot and closed to heavy movers.
   */
  private ditch: Uint8Array | null = null;
  private ditchBase: Uint8Array | null = null;
  private ditchCells = 0;
  /**
   * True while the squad being planned or steered is mounted, wheeled or crewing a piece (cavalry,
   * carts, rams, ladders, siege towers, guns): ditch cells are closed to it. Set it with `mover` and
   * put it back to false after (like `mover`, it is not saved).
   */
  heavy = false;
  /** Extra path cost (m) for each ditch cell a foot mover steps into, so paths prefer the causeways. */
  ditchCost = 0;
  /**
   * Connected regions per kind of mover (regions.ts), made on first use and kept in step with every
   * edit here. Key: (gate owner + 1, or 0 when gates do not apply) * 2 + 1 for a heavy mover among ditches.
   * Code that writes `speed` directly must bump `version` (the regions then rebuild).
   */
  private readonly regions = new Map<number, Regions>();
  private readonly rule: PassRule = { speed: new Uint8Array(0), gates: null, mine: 0, ditch: null };

  constructor(cols: number, rows: number, cell: number) {
    this.cols = cols;
    this.rows = rows;
    this.cell = cell;
    this.speed = new Uint8Array(cols * rows).fill(255);
    this.offsets = new Int32Array(8);
    for (let k = 0; k < 8; k++) this.offsets[k] = NDZ[k]! * cols + NDX[k]!;
  }

  cellX(x: number): number {
    return Math.floor(x / this.cell);
  }
  cellZ(z: number): number {
    return Math.floor(z / this.cell);
  }
  inBounds(cx: number, cz: number): boolean {
    return cx >= 0 && cz >= 0 && cx < this.cols && cz < this.rows;
  }
  index(cx: number, cz: number): number {
    return cz * this.cols + cx;
  }
  /** Set a cell's speed factor (0 blocks it). */
  setCell(cx: number, cz: number, factor: number): void {
    if (!this.inBounds(cx, cz)) return;
    this.speed[this.index(cx, cz)] = factor <= 0 ? 0 : Math.max(1, Math.min(255, Math.round(factor * 255)));
    for (const r of this.regions.values()) r.stale = true;
  }

  /**
   * Block cells for a dynamic obstacle such as a building footprint (indices from `index`). Obstacles
   * nest: a cell opens again only when every obstacle on it is removed, and then gets back the terrain
   * speed it had before. Bumps `version` once. Landmark bounds stay admissible, because the grid with
   * obstacles is always a subset of the grid the landmarks were measured on.
   */
  addObstacle(cells: ArrayLike<number>, count = cells.length): void {
    if (count <= 0) return;
    const n = this.cols * this.rows;
    if (this.obstacles === null || this.terrain === null) {
      this.obstacles = new Uint8Array(n);
      this.terrain = new Uint8Array(n);
    }
    const obs = this.obstacles;
    const terrain = this.terrain;
    const speed = this.speed;
    for (let k = 0; k < count; k++) {
      const i = cells[k]!;
      if (i < 0 || i >= n) continue;
      const c = obs[i]!;
      if (c === 0) {
        terrain[i] = speed[i]!;
        speed[i] = 0;
      }
      if (c < 255) obs[i] = c + 1;
    }
    this.edited(cells, count);
  }

  /** Undo one addObstacle on these cells. Bumps `version` once. */
  removeObstacle(cells: ArrayLike<number>, count = cells.length): void {
    const obs = this.obstacles;
    const terrain = this.terrain;
    if (obs === null || terrain === null || count <= 0) return;
    const n = obs.length;
    for (let k = 0; k < count; k++) {
      const i = cells[k]!;
      if (i < 0 || i >= n || obs[i] === 0) continue;
      const c = obs[i]! - 1;
      obs[i] = c;
      if (c === 0) this.speed[i] = terrain[i]!;
    }
    this.edited(cells, count);
  }

  /**
   * Mark cells as a gate of `owner` (closed to everyone else), or clear them with owner -1. Bumps
   * `version`. Landmark bounds stay admissible: a gate only ever closes cells.
   */
  setGate(cells: ArrayLike<number>, owner: number, count = cells.length): void {
    if (count <= 0) return;
    const n = this.cols * this.rows;
    if (this.gates === null) {
      if (owner < 0) return;
      this.gates = new Uint8Array(n);
    }
    const v = owner < 0 ? 0 : Math.min(255, owner + 1);
    for (let k = 0; k < count; k++) {
      const i = cells[k]!;
      if (i >= 0 && i < n) this.gates[i] = v;
    }
    this.edited(cells, count);
  }

  /** Owner of the gate on cell index `i`, or -1. */
  gateOwner(i: number): number {
    const g = this.gates;
    return g === null || i < 0 || i >= g.length ? -1 : g[i]! - 1;
  }

  /**
   * Dig (on) or fill (off) one dry ditch piece's cells: the first piece on a cell slows it to `slow` of
   * its speed (an obstacle on it keeps the slowed speed for when it leaves) and closes it to heavy
   * movers; the last one to go gives the cell its speed back. Pieces nest like obstacles. Bumps
   * `version` once. Landmark bounds stay admissible: a ditch only slows or closes cells.
   */
  setDitch(cells: ArrayLike<number>, on: boolean, slow: number, count = cells.length): void {
    if (count <= 0) return;
    const n = this.cols * this.rows;
    if (this.ditch === null || this.ditchBase === null) {
      if (!on) return;
      this.ditch = new Uint8Array(n);
      this.ditchBase = new Uint8Array(n);
    }
    const dz = this.ditch;
    const base = this.ditchBase;
    const obs = this.obstacles;
    const terrain = this.terrain;
    const speed = this.speed;
    for (let k = 0; k < count; k++) {
      const i = cells[k]!;
      if (i < 0 || i >= n) continue;
      const c = dz[i]!;
      const covered = obs !== null && terrain !== null && obs[i]! > 0;
      if (on) {
        if (c === 0) {
          const cur = covered ? terrain[i]! : speed[i]!;
          base[i] = cur;
          const v = cur === 0 ? 0 : Math.max(1, Math.round(cur * slow));
          if (covered) terrain[i] = v;
          else speed[i] = v;
          this.ditchCells++;
        }
        if (c < 255) dz[i] = c + 1;
      } else if (c > 0) {
        dz[i] = c - 1;
        if (c === 1) {
          if (covered) terrain[i] = base[i]!;
          else speed[i] = base[i]!;
          this.ditchCells--;
        }
      }
    }
    this.edited(cells, count);
  }

  /** True when any dry ditch piece is on the grid. */
  get hasDitches(): boolean {
    return this.ditchCells > 0;
  }

  /** True when a dry ditch piece covers cell index `i`. */
  hasDitch(i: number): boolean {
    const d = this.ditch;
    return d !== null && i >= 0 && i < d.length && d[i]! > 0;
  }

  /** True when cell index `i` is a gate closed to the current `mover`, or a ditch cell and the mover is heavy. */
  private shut(i: number): boolean {
    if (this.heavy && this.ditchCells > 0 && this.ditch![i] !== 0) return true;
    const g = this.gates;
    if (g === null || this.mover < 0) return false;
    const v = g[i]!;
    return v !== 0 && v !== this.mover + 1;
  }

  /** Speed byte of cell index `i` for the current `mover`: 0 when blocked or a gate closed to it. */
  passSpeed(i: number): number {
    return this.shut(i) ? 0 : this.speed[i]!;
  }

  /** True when a dynamic obstacle covers cell index `i`. */
  hasObstacle(i: number): boolean {
    const obs = this.obstacles;
    return obs !== null && i >= 0 && i < obs.length && obs[i]! > 0;
  }

  /** Speed byte of cell index `i` as the terrain made it, ignoring dynamic obstacles (0 when blocked). */
  terrainSpeed(i: number): number {
    if (i < 0 || i >= this.speed.length) return 0;
    const obs = this.obstacles;
    return obs !== null && obs[i]! > 0 ? this.terrain![i]! : this.speed[i]!;
  }

  /** True when cell (cx, cz) is inside the grid and walkable. */
  cellWalkable(cx: number, cz: number): boolean {
    if (cx < 0 || cz < 0 || cx >= this.cols || cz >= this.rows) return false;
    const i = cz * this.cols + cx;
    return this.speed[i]! > 0 && !this.shut(i);
  }

  /** True when cell (cx, cz) is inside the grid with a speed byte of at least `min`. */
  private cellAtLeast(cx: number, cz: number, min: number): boolean {
    if (cx < 0 || cz < 0 || cx >= this.cols || cz >= this.rows) return false;
    const i = cz * this.cols + cx;
    return this.speed[i]! >= min && !this.shut(i);
  }

  isWalkable(x: number, z: number): boolean {
    return this.cellWalkable(Math.floor(x / this.cell), Math.floor(z / this.cell));
  }

  /** 0 when blocked, else 0..1 movement speed multiplier. */
  speedFactorAt(x: number, z: number): number {
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    return this.inBounds(cx, cz) ? this.speed[cz * this.cols + cx]! / 255 : 0;
  }

  /** True when a straight line from a to b crosses only walkable cells. */
  lineWalkable(a: Vec2, b: Vec2): boolean {
    return this.lineWalkableXZ(a.x, a.z, b.x, b.z);
  }

  /**
   * Conservative grid traversal (Amanatides and Woo). Every cell the segment touches must be walkable
   * (and have a speed byte of at least `minSpeed`, 1..255). Where the segment passes through (or
   * within a hair of) a cell corner, both side cells must pass too, so a line never slips between
   * two diagonal blocked cells.
   */
  lineWalkableXZ(ax: number, az: number, bx: number, bz: number, minSpeed = 1): boolean {
    const inv = 1 / this.cell;
    const x0 = ax * inv;
    const z0 = az * inv;
    const x1 = bx * inv;
    const z1 = bz * inv;
    let cx = Math.floor(x0);
    let cz = Math.floor(z0);
    const ex = Math.floor(x1);
    const ez = Math.floor(z1);
    if (!this.cellAtLeast(cx, cz, minSpeed) || !this.cellAtLeast(ex, ez, minSpeed)) return false;
    if (cx === ex && cz === ez) return true;

    const dx = x1 - x0;
    const dz = z1 - z0;
    const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
    const tDeltaX = stepX !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dz) : Infinity;
    let tMaxX = stepX > 0 ? (cx + 1 - x0) * tDeltaX : stepX < 0 ? (x0 - cx) * tDeltaX : Infinity;
    let tMaxZ = stepZ > 0 ? (cz + 1 - z0) * tDeltaZ : stepZ < 0 ? (z0 - cz) * tDeltaZ : Infinity;
    // Corner tolerance in t units: CORNER_EPS cells along the segment.
    const tEps = CORNER_EPS / Math.max(1e-9, Math.hypot(dx, dz));
    let guard = Math.abs(ex - cx) + Math.abs(ez - cz) + 2;

    while ((cx !== ex || cz !== ez) && guard-- > 0) {
      const diff = tMaxX - tMaxZ;
      if (diff > -tEps && diff < tEps) {
        // Through a corner: both side cells must be open, then step diagonally.
        if (!this.cellAtLeast(cx + stepX, cz, minSpeed) || !this.cellAtLeast(cx, cz + stepZ, minSpeed)) return false;
        cx += stepX;
        cz += stepZ;
        tMaxX += tDeltaX;
        tMaxZ += tDeltaZ;
      } else if (diff < 0) {
        cx += stepX;
        tMaxX += tDeltaX;
      } else {
        cz += stepZ;
        tMaxZ += tDeltaZ;
      }
      if (!this.cellAtLeast(cx, cz, minSpeed)) return false;
    }
    return true;
  }

  /** Nearest walkable point to p within maxRadius meters, or null. */
  nearestWalkable(p: Vec2, maxRadius = 40): Vec2 | null {
    const out = { x: 0, z: 0 };
    return this.nearestWalkableInto(p.x, p.z, maxRadius, out) ? out : null;
  }

  /**
   * Allocation-free nearestWalkable. Writes the point into `out` and returns true when found.
   * Expanding square rings around p's cell; the answer is the closest point of the closest walkable
   * cell (inset a little so it is safely inside that cell).
   */
  nearestWalkableInto(px: number, pz: number, maxRadius: number, out: Vec2): boolean {
    const cell = this.cell;
    const pcx = Math.floor(px / cell);
    const pcz = Math.floor(pz / cell);
    if (this.cellWalkable(pcx, pcz)) {
      out.x = px;
      out.z = pz;
      return true;
    }
    const cols = this.cols;
    const rows = this.rows;
    if (!(px === px && pz === pz)) return false;
    // Rings grow around p's cell, clamped into the grid when p is outside it.
    const ccx = pcx < 0 ? 0 : pcx >= cols ? cols - 1 : pcx;
    const ccz = pcz < 0 ? 0 : pcz >= rows ? rows - 1 : pcz;
    const inset = cell * 0.02;
    const maxR2 = maxRadius * maxRadius;
    const rings = Math.ceil(maxRadius / cell) + 1;
    let best = Infinity;
    let bx = 0;
    let bz = 0;

    for (let r = 0; r <= rings; r++) {
      // Every grid cell in ring r is at least (r - 1) cells from p along one axis. That holds for
      // a p outside the grid too: the ring centre is the grid cell nearest to p.
      const lower = r > 0 ? (r - 1) * cell : 0;
      if (lower * lower > best || lower * lower > maxR2) break;
      const x0 = ccx - r;
      const x1 = ccx + r;
      const z0 = ccz - r;
      const z1 = ccz + r;
      for (let cz = z0; cz <= z1; cz++) {
        if (cz < 0 || cz >= rows) continue;
        const edgeRow = cz === z0 || cz === z1;
        const stride = edgeRow ? 1 : x1 - x0;
        for (let cx = x0; cx <= x1; cx += stride === 0 ? 1 : stride) {
          if (cx < 0 || cx >= cols || this.speed[cz * cols + cx] === 0 || this.shut(cz * cols + cx)) continue;
          const lx = cx * cell + inset;
          const hx = (cx + 1) * cell - inset;
          const lz = cz * cell + inset;
          const hz = (cz + 1) * cell - inset;
          const qx = px < lx ? lx : px > hx ? hx : px;
          const qz = pz < lz ? lz : pz > hz ? hz : pz;
          const d2 = (qx - px) * (qx - px) + (qz - pz) * (qz - pz);
          if (d2 < best) {
            best = d2;
            bx = qx;
            bz = qz;
          }
        }
      }
    }
    if (best > maxR2) return false;
    out.x = bx;
    out.z = bz;
    return true;
  }

  /**
   * The first walkable point on the segment from (px, pz) toward (tx, tz) within `maxDist` m of
   * (px, pz), written to `out`: just inside the first walkable cell the segment enters. False when the
   * segment meets none that close. Allocation free.
   */
  nearSideInto(px: number, pz: number, tx: number, tz: number, maxDist: number, out: Vec2): boolean {
    const dx = tx - px;
    const dz = tz - pz;
    const len = Math.hypot(dx, dz);
    if (!(len > 1e-9)) return false;
    const reach = Math.min(len, maxDist);
    const cell = this.cell;
    const ux = dx / len;
    const uz = dz / len;
    let cx = Math.floor(px / cell);
    let cz = Math.floor(pz / cell);
    const stepX = ux > 0 ? 1 : ux < 0 ? -1 : 0;
    const stepZ = uz > 0 ? 1 : uz < 0 ? -1 : 0;
    // Distances (m) along the segment to the next vertical and horizontal cell edge, and between edges.
    const tDeltaX = stepX !== 0 ? Math.abs(cell / ux) : Infinity;
    const tDeltaZ = stepZ !== 0 ? Math.abs(cell / uz) : Infinity;
    let tMaxX = stepX > 0 ? ((cx + 1) * cell - px) / ux : stepX < 0 ? (cx * cell - px) / ux : Infinity;
    let tMaxZ = stepZ > 0 ? ((cz + 1) * cell - pz) / uz : stepZ < 0 ? (cz * cell - pz) / uz : Infinity;
    let t = 0;
    let guard = Math.ceil(reach / cell) * 2 + 4;
    while (t <= reach && guard-- > 0) {
      if (this.cellWalkable(cx, cz)) {
        const at = Math.min(len, t + cell * 0.02);
        out.x = px + ux * at;
        out.z = pz + uz * at;
        if (!this.isWalkable(out.x, out.z)) {
          out.x = (cx + 0.5) * cell;
          out.z = (cz + 0.5) * cell;
        }
        return true;
      }
      if (tMaxX < tMaxZ) {
        t = tMaxX;
        tMaxX += tDeltaX;
        cx += stepX;
      } else {
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        cz += stepZ;
      }
    }
    return false;
  }

  /**
   * Smoothed path from `from` to `to` as world waypoints (excluding `from`, ending at the goal
   * or, when its cell is blocked, the first open ground back toward `from` within NEAR_SIDE m, else the
   * nearest walkable point to it). Null if no path exists.
   * When the goal cannot be reached, the path ends at the reachable point closest to it.
   */
  findPath(from: Vec2, to: Vec2): Vec2[] | null {
    return this.findPathLimited(from, to, NODE_LIMIT);
  }

  /** findPath with a custom expansion limit. On hitting it, the path ends at the closest node found. */
  findPathLimited(from: Vec2, to: Vec2, maxNodes: number): Vec2[] | null {
    this.lastExpanded = 0;
    const cols = this.cols;
    const cell = this.cell;
    const tmp = this.tmp;

    // Start: the cell under `from`, or the nearest walkable spot close by.
    let sx = from.x;
    let sz = from.z;
    if (!this.isWalkable(sx, sz)) {
      if (!this.nearestWalkableInto(sx, sz, cell * 4, tmp)) return null;
      sx = tmp.x;
      sz = tmp.z;
    }
    const startIdx = this.index(this.cellX(sx), this.cellZ(sz));
    // A goal that is not a real point (NaN or infinite) means stay where we are.
    if (!Number.isFinite(to.x) || !Number.isFinite(to.z)) return [{ x: sx, z: sz }];

    // Goal: the cell under `to`, or open ground near it (see findPath). A goal outside the map is
    // first pulled onto its edge. Look close by first (cheap), then over the whole grid, so a goal
    // deep inside a blocked area never turns into a search that expands every reachable node.
    const w = cols * cell;
    const d = this.rows * cell;
    let gx = Math.min(Math.max(to.x, 0), w - 1e-6);
    let gz = Math.min(Math.max(to.z, 0), d - 1e-6);
    let goalOpen = true;
    if (!this.isWalkable(gx, gz)) {
      const far = Math.hypot(Math.max(gx, w - gx), Math.max(gz, d - gz));
      // The open ground on the mover's side first (the near foot of a ridge, the near shore), so a goal
      // inside a mountain or a lake never sends the mover round to its far side (play-test round 8).
      if (
        this.nearSideInto(gx, gz, sx, sz, NEAR_SIDE, tmp) ||
        this.nearestWalkableInto(gx, gz, 40, tmp) ||
        (far > 40 && this.nearestWalkableInto(gx, gz, far, tmp))
      ) {
        gx = tmp.x;
        gz = tmp.z;
      } else {
        goalOpen = false;
      }
    }
    const gcx = this.cellX(gx);
    const gcz = this.cellZ(gz);
    const goalIdx = this.index(gcx, gcz);

    if (startIdx === goalIdx) {
      this.lastExpanded = 0;
      return [{ x: gx, z: gz }];
    }

    // A goal the mover cannot reach (behind walls closed to it, inside a lake) is not searched for:
    // that search would expand every reachable cell. The path goes to the reachable cell nearest the
    // goal instead (regions.ts, play-test round 10 perf).
    let target = goalIdx;
    let tcx = gcx;
    let tcz = gcz;
    const reg = this.regionsNow();
    if (!reg.same(startIdx, goalIdx)) {
      target = reg.nearestTo(startIdx, gcx, gcz);
      if (target === startIdx) {
        this.lastExpanded = 0;
        return [{ x: sx, z: sz }];
      }
      tcx = target % cols;
      tcz = (target - tcx) / cols;
    }
    const end = this.search(startIdx, target, tcx, tcz, maxNodes);
    const reached = end === goalIdx;
    if (!reached && end === startIdx) {
      // Already as close as we can get.
      return [{ x: sx, z: sz }];
    }
    let ex: number;
    let ez: number;
    if (reached && goalOpen) {
      ex = gx;
      ez = gz;
    } else {
      // Closest reachable cell: its point nearest to the goal.
      const ecx = end % cols;
      const ecz = (end - ecx) / cols;
      ex = Math.min(Math.max(gx, ecx * cell + cell * 0.02), (ecx + 1) * cell - cell * 0.02);
      ez = Math.min(Math.max(gz, ecz * cell + cell * 0.02), (ecz + 1) * cell - cell * 0.02);
    }
    return this.smooth(startIdx, end, sx, sz, ex, ez);
  }

  /**
   * Precompute landmark distances (ALT) so later searches get a much tighter heuristic.
   * Call after the grid is final. Blocking cells later keeps the heuristic admissible; after
   * opening cells, call again (or clearLandmarks) to keep paths optimal.
   * Default landmarks sit along the map edge, a quarter of a side apart (16 points). Each search
   * uses only the few with the largest bound between its start and goal, so more landmarks cost
   * memory and precompute time but not search time.
   */
  prepareLandmarks(points?: readonly Vec2[]): void {
    const w = this.cols * this.cell;
    const d = this.rows * this.cell;
    const inset = this.cell * 4;
    let pts = points;
    if (pts === undefined) {
      const ring: Vec2[] = [];
      for (let k = 0; k < 4; k++) ring.push({ x: inset + ((w - 2 * inset) * k) / 4, z: inset });
      for (let k = 0; k < 4; k++) ring.push({ x: w - inset, z: inset + ((d - 2 * inset) * k) / 4 });
      for (let k = 0; k < 4; k++) ring.push({ x: w - inset - ((w - 2 * inset) * k) / 4, z: d - inset });
      for (let k = 0; k < 4; k++) ring.push({ x: inset, z: d - inset - ((d - 2 * inset) * k) / 4 });
      pts = ring;
    }
    const sources: number[] = [];
    const p = { x: 0, z: 0 };
    for (const q of pts) {
      if (sources.length >= MAX_LANDMARKS) break;
      if (!this.nearestWalkableInto(q.x, q.z, Math.max(w, d) * 0.25, p)) continue;
      const idx = this.index(this.cellX(p.x), this.cellZ(p.z));
      if (!sources.includes(idx)) sources.push(idx);
    }
    this.lm = null;
    this.lmCount = 0;
    if (sources.length === 0) return;
    const n = this.cols * this.rows;
    const count = sources.length;
    const lm = new Float32Array(n * count);
    for (let l = 0; l < count; l++) {
      this.dijkstra(sources[l]!);
      const g = this.g!;
      const state = this.state!;
      const open = this.searchId * 2;
      for (let i = 0; i < n; i++) lm[i * count + l] = state[i]! >= open ? g[i]! : Infinity;
    }
    this.lm = lm;
    this.lmCount = count;
  }

  /**
   * Set the terrain speed byte of cell index `i` (a felled tree opens its trunk cell, a sapling closes
   * it again: sim/economy/trees.ts). Under a dynamic obstacle the byte waits for the obstacle to leave;
   * under a dry ditch it becomes the ditch's base (an opened cell stays shut until the ditch is filled).
   * An opened cell gets landmark distances from its open neighbours, so landmark searches still pass
   * through it (other cells keep theirs: their bounds may run a step long, which the heuristic weight
   * already allows). Bumps `version`.
   */
  setTerrainSpeed(i: number, byte: number): void {
    const n = this.cols * this.rows;
    if (i < 0 || i >= n) return;
    const v = byte <= 0 ? 0 : Math.min(255, Math.round(byte));
    const covered = this.obstacles !== null && this.obstacles[i]! > 0;
    if (this.ditch !== null && this.ditch[i]! > 0) {
      this.ditchBase![i] = v;
      if (v === 0) {
        if (covered) this.terrain![i] = 0;
        else this.speed[i] = 0;
      }
    } else if (covered) {
      this.terrain![i] = v;
    } else {
      this.speed[i] = v;
    }
    if (v > 0 && this.lm !== null) {
      const lm = this.lm;
      const count = this.lmCount;
      const cols = this.cols;
      const cx = i % cols;
      const cz = (i - cx) / cols;
      const inv = INV_SPEED[v]!;
      for (let l = 0; l < count; l++) {
        let best = Infinity;
        for (let k = 0; k < 8; k++) {
          const nx = cx + NDX[k]!;
          const nz = cz + NDZ[k]!;
          if (nx < 0 || nz < 0 || nx >= cols || nz >= this.rows) continue;
          const ni = nz * cols + nx;
          const sp = this.speed[ni]!;
          if (sp === 0) continue;
          const d = lm[ni * count + l]!;
          if (d === Infinity) continue;
          const len = k >= 4 ? this.cell * SQRT2 * 0.5 : this.cell * 0.5;
          const g = d + len * (inv + INV_SPEED[sp]!);
          if (g < best) best = g;
        }
        lm[i * count + l] = best;
      }
    }
    this.one[0] = i;
    this.edited(this.one, 1);
  }

  /** After an edit of `cells`: bring every region set up to date and bump `version` once. */
  private edited(cells: ArrayLike<number>, count: number): void {
    const n = this.cols * this.rows;
    for (const [key, reg] of this.regions) {
      // Behind already (a version bumped outside these edits): rebuild on the next query.
      if (reg.version !== this.version) {
        reg.stale = true;
        continue;
      }
      const rule = this.ruleFor(key);
      for (let k = 0; k < count; k++) {
        const i = cells[k]!;
        if (i >= 0 && i < n) reg.sync(rule, i);
      }
      reg.version = this.version + 1;
    }
    this.version++;
  }

  /** Pass rule of a region key (see `regions`). */
  private ruleFor(key: number): PassRule {
    const r = this.rule;
    const gate = key >> 1;
    r.speed = this.speed;
    r.gates = gate > 0 ? this.gates : null;
    r.mine = gate;
    r.ditch = (key & 1) === 1 ? this.ditch : null;
    return r;
  }

  /** Up to date regions for the current `mover` and `heavy`. */
  private regionsNow(): Regions {
    const gate = this.gates !== null && this.mover >= 0 ? Math.min(255, this.mover + 1) : 0;
    const key = gate * 2 + (this.heavy && this.ditchCells > 0 ? 1 : 0);
    let reg = this.regions.get(key);
    if (reg === undefined) {
      reg = new Regions(this.cols, this.rows);
      this.regions.set(key, reg);
    }
    if (reg.stale || reg.version !== this.version) {
      reg.rebuild(this.ruleFor(key));
      reg.version = this.version;
    }
    return reg;
  }

  /**
   * Grid index of the cell under (x, z), or -1 off the grid. With `connected`, callers ask whether two
   * points lie in one region (armies/drive.ts remembers goals a region cannot reach, play-test round 13).
   */
  cellAt(x: number, z: number): number {
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    return cx >= 0 && cz >= 0 && cx < this.cols && cz < this.rows ? cz * this.cols + cx : -1;
  }

  /** True when cells `a` and `b` are open and connected for the current `mover` and `heavy` (regions.ts). */
  connected(a: number, b: number): boolean {
    const n = this.cols * this.rows;
    if (a < 0 || b < 0 || a >= n || b >= n) return false;
    return this.regionsNow().same(a, b);
  }

  /**
   * The open cell connected to cell `from` nearest to cell `goal` (regions.ts nearestTo, the cell
   * findPath heads for when the goal is out of reach), for the current `mover` and `heavy`.
   */
  nearestConnected(from: number, goal: number): number {
    const gx = goal % this.cols;
    return this.regionsNow().nearestTo(from, gx, (goal - gx) / this.cols);
  }

  /** Drop landmark data (searches fall back to the octile heuristic). */
  clearLandmarks(): void {
    this.lm = null;
    this.lmCount = 0;
  }

  /** Number of landmarks in use. */
  get landmarkCount(): number {
    return this.lmCount;
  }

  private ensureBuffers(): void {
    const n = this.cols * this.rows;
    if (this.g !== null && this.g.length === n) return;
    this.g = new Float64Array(n);
    this.parent = new Int32Array(n);
    this.state = new Uint32Array(n);
    this.cells = new Int32Array(n);
    this.heap = new MinHeap(4096);
    this.searchId = 0;
  }

  /** Start a new search generation; returns the open tag (the closed tag is open + 1). */
  private nextSearch(): number {
    this.ensureBuffers();
    if (++this.searchId >= 0x7ffffffe) {
      this.state!.fill(0);
      this.searchId = 1;
    }
    return this.searchId * 2;
  }

  /** Full Dijkstra from `src` with the A* step costs. Leaves distances in g and tags in state. */
  private dijkstra(src: number): void {
    const open = this.nextSearch();
    const closed = open + 1;
    const cols = this.cols;
    const rows = this.rows;
    const g = this.g!;
    const state = this.state!;
    const heap = this.heap!;
    const speed = this.speed;
    const offsets = this.offsets;
    const straight = this.cell * 0.5;
    const diag = this.cell * SQRT2 * 0.5;
    heap.clear();
    g[src] = 0;
    state[src] = open;
    heap.push(src, 0);
    while (heap.size > 0) {
      const cur = heap.pop();
      if (state[cur] === closed) continue;
      state[cur] = closed;
      const cz = (cur / cols) | 0;
      const cx = cur - cz * cols;
      const interior = cx > 0 && cz > 0 && cx < cols - 1 && cz < rows - 1;
      const gc = g[cur]!;
      const invCur = INV_SPEED[speed[cur]!]!;
      for (let k = 0; k < 8; k++) {
        if (!interior) {
          const nx = cx + NDX[k]!;
          const nz = cz + NDZ[k]!;
          if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
        }
        const ni = cur + offsets[k]!;
        const sp = speed[ni]!;
        if (sp === 0 || state[ni] === closed) continue;
        let len = straight;
        if (k >= 4) {
          if (speed[cur + NDX[k]!] === 0 || speed[cur + NDZ[k]! * cols] === 0) continue;
          len = diag;
        }
        const ng = gc + len * (invCur + INV_SPEED[sp]!);
        if (state[ni] !== open || ng < g[ni]!) {
          state[ni] = open;
          g[ni] = ng;
          heap.push(ni, ng);
        }
      }
    }
  }

  /**
   * Run A*. Returns the goal index when reached, else the reachable node closest to the goal.
   * Step cost = step length x the mean of both cells' 1 / speed factor (symmetric, so landmark
   * bounds hold in both directions).
   */
  private search(startIdx: number, goalIdx: number, gcx: number, gcz: number, maxNodes: number): number {
    const open = this.nextSearch();
    const closed = open + 1;
    const cols = this.cols;
    const rows = this.rows;
    const g = this.g!;
    const parent = this.parent!;
    const state = this.state!;
    const heap = this.heap!;
    const speed = this.speed;
    const offsets = this.offsets;
    // Gates closed to the current mover (null when none apply).
    const gates = this.mover >= 0 ? this.gates : null;
    const mine = this.mover + 1;
    // Ditch cells: closed to a heavy mover, a penalty for foot (null and 0 when there are none).
    const anyDitch = this.ditchCells > 0 ? this.ditch : null;
    const closedDitch = this.heavy ? anyDitch : null;
    const ditchCost = !this.heavy && anyDitch !== null ? this.ditchCost : 0;
    const cell = this.cell;
    const straight = cell * 0.5;
    const diag = cell * SQRT2 * 0.5;
    const w = this.heuristicWeight;
    const diagExtra = SQRT2 - 2;

    // Active landmarks: the few with the largest start to goal bound, best first. A landmark
    // helps only when start and goal both have finite distances to it.
    const lm = this.lm;
    const count = this.lmCount;
    const lmActive = this.lmActive;
    const lmGoal = this.lmGoal;
    const lmBound = this.lmBound;
    let L = 0;
    if (lm !== null) {
      const want = Math.min(count, ACTIVE_LANDMARKS);
      for (let l = 0; l < count; l++) {
        const a = lm[goalIdx * count + l]!;
        const b = lm[startIdx * count + l]!;
        if (a === Infinity || b === Infinity) continue;
        const bound = a > b ? a - b : b - a;
        let pos: number;
        if (L < want) pos = L++;
        else if (bound > lmBound[want - 1]!) pos = want - 1;
        else continue;
        while (pos > 0 && lmBound[pos - 1]! < bound) {
          lmBound[pos] = lmBound[pos - 1]!;
          lmActive[pos] = lmActive[pos - 1]!;
          lmGoal[pos] = lmGoal[pos - 1]!;
          pos--;
        }
        lmBound[pos] = bound;
        lmActive[pos] = l;
        lmGoal[pos] = a;
      }
    }

    heap.clear();
    g[startIdx] = 0;
    parent[startIdx] = -1;
    state[startIdx] = open;
    heap.push(startIdx, 0);
    let best = startIdx;
    let bestD = Infinity;
    let expanded = 0;

    while (heap.size > 0) {
      const cur = heap.pop();
      if (state[cur] === closed) continue;
      state[cur] = closed;
      if (cur === goalIdx) {
        this.lastExpanded = expanded;
        return cur;
      }
      const cz = (cur / cols) | 0;
      const cx = cur - cz * cols;
      const ddx = cx - gcx;
      const ddz = cz - gcz;
      const d2 = ddx * ddx + ddz * ddz;
      if (d2 < bestD) {
        bestD = d2;
        best = cur;
      }
      if (++expanded > maxNodes) break;
      const interior = cx > 0 && cz > 0 && cx < cols - 1 && cz < rows - 1;
      const gc = g[cur]!;
      const invCur = INV_SPEED[speed[cur]!]!;

      for (let k = 0; k < 8; k++) {
        const nx = cx + NDX[k]!;
        const nz = cz + NDZ[k]!;
        if (!interior && (nx < 0 || nz < 0 || nx >= cols || nz >= rows)) continue;
        const ni = cur + offsets[k]!;
        const sp = speed[ni]!;
        if (sp === 0) continue;
        if (gates !== null && gates[ni] !== 0 && gates[ni] !== mine) continue;
        if (closedDitch !== null && closedDitch[ni] !== 0) continue;
        const st = state[ni]!;
        if (st === closed) continue;
        let len = straight;
        if (k >= 4) {
          // No corner cutting: both straight neighbours must be open.
          if (speed[cur + NDX[k]!] === 0 || speed[cur + NDZ[k]! * cols] === 0) continue;
          if (gates !== null && (this.shut(cur + NDX[k]!) || this.shut(cur + NDZ[k]! * cols))) continue;
          if (closedDitch !== null && (closedDitch[cur + NDX[k]!] !== 0 || closedDitch[cur + NDZ[k]! * cols] !== 0)) continue;
          len = diag;
        }
        let ng = gc + len * (invCur + INV_SPEED[sp]!);
        if (ditchCost > 0 && anyDitch![ni] !== 0) ng += ditchCost;
        if (st !== open || ng < g[ni]!) {
          state[ni] = open;
          g[ni] = ng;
          parent[ni] = cur;
          const hx = nx > gcx ? nx - gcx : gcx - nx;
          const hz = nz > gcz ? nz - gcz : gcz - nz;
          let h = (hx + hz + diagExtra * (hx < hz ? hx : hz)) * cell;
          if (L > 0) {
            const base = ni * count;
            for (let l = 0; l < L; l++) {
              const v = lmGoal[l]! - lm![base + lmActive[l]!]!;
              const a = v < 0 ? -v : v;
              if (a > h) h = a;
            }
          }
          heap.push(ni, ng + h * w);
        }
      }
    }
    this.lastExpanded = expanded;
    return best;
  }

  /**
   * Walk the parent chain from `end` back to `start`, then string-pull it into straight legs.
   * A pulled leg may only cross cells at least as fast as the slowest cell of the stretch it
   * replaces, so smoothing never cuts through a forest or ford that A* chose to go around.
   */
  private smooth(startIdx: number, endIdx: number, sx: number, sz: number, ex: number, ez: number): Vec2[] {
    const parent = this.parent!;
    const cells = this.cells!;
    let count = 0;
    for (let c = endIdx; c !== -1; c = parent[c]!) {
      cells[count++] = c;
      if (c === startIdx || count >= cells.length) break;
    }
    // cells[count - 1] is the start, cells[0] is the end. Point k (0..last) runs start to end.
    const last = count - 1;
    const cols = this.cols;
    const half = this.cell * 0.5;
    const cell = this.cell;
    const px = (k: number): number => (k === 0 ? sx : k === last ? ex : (cells[last - k]! % cols) * cell + half);
    const pz = (k: number): number => {
      if (k === 0) return sz;
      if (k === last) return ez;
      const c = cells[last - k]!;
      return ((c - (c % cols)) / cols) * cell + half;
    };

    const speed = this.speed;
    const sp = (k: number): number => speed[cells[last - k]!]!;

    const out: Vec2[] = [];
    let ax = sx;
    let az = sz;
    let minSp = Math.min(sp(0), sp(1));
    let j = 1;
    while (j < last) {
      const m = Math.min(minSp, sp(j + 1));
      if (this.lineWalkableXZ(ax, az, px(j + 1), pz(j + 1), m)) {
        j++;
        minSp = m;
        continue;
      }
      ax = px(j);
      az = pz(j);
      out.push({ x: ax, z: az });
      minSp = Math.min(sp(j), sp(j + 1));
      j++;
    }
    out.push({ x: ex, z: ez });
    return out;
  }
}
