// Green or red placement ghost with a shared grid facing. Q and E turn by 15 degrees.
// Footprint searches can adjust the position but never rotate the player's building.
// Farms snap to open slots when nearby. They place one at a time
// like every building (GDD 6.2); with Shift held, more fields follow and the selected citizens spread over
// them: each new field takes the citizens the earlier fields of the run do not need. Wonders (milestone 7) place
// like a building with their WonderDef's size, cost and rules; the build order names the wonder.

import { BUILDINGS, type BuildingTypeId } from '../data/buildings';
import { getWonder, type WonderDef } from '../data/wonders';
import type { BuildingRenderer } from '../render/buildings/BuildingRenderer';
import type { RTSCamera } from '../render/camera/RTSCamera';
import { checkPlacement, SNAP_REACH, snapPlacement } from '../sim/cities';
import { SQUARE_BUILD_HINT } from '../sim/cities/placement';
import type { Command, FarmSlot, Squad } from '../sim/types';
import type { World } from '../sim/World';
import { WorkerBadge } from '../ui/WorkerBadge';
import { WallSurveyMode } from './WallSurveyMode';
import { CursorNote } from '../ui/CursorNote';
import type { PausedProduction } from '../ui/pausedProduction';
import { needsAgeText, shortfallText } from '../ui/econText';
import { wonderBlockReason } from './wonders';
import {
  buildCost,
  cityCount,
  GRID_FACING,
  PLACE_GRID,
  nearHallSite,
  rotateSteps,
  snapFarm,
  snapToGrid,
} from './placement';
import type { Selection } from './Selection';

export interface PlacementDeps {
  production: PausedProduction;
  world: World;
  player: number;
  buildings: BuildingRenderer;
  camera: RTSCamera;
  selection: Selection;
  issue: (cmd: Command) => void;
  /** Parent for the reason note under the cursor. */
  overlay: HTMLElement;
}

/** Validity is re-checked at least this often while the ghost rests (s): resources and sites change. */
const RECHECK = 0.25;
/**
 * Play-test round 16 (tight cities): a refused ghost looks for a spot that works within SNAP_REACH m (sim/cities
 * snapPlacement) at most this often (s) while the cursor moves; meanwhile the last spot found is kept while
 * it still works and the cursor stays near it.
 */
const SNAP_EVERY = 0.1;
/** A spot just placed counts as taken for this long (s), until the sim has applied the order. */
const PENDING_TIME = 0.6;
const MAX_PENDING = 8;

interface Pending {
  type: BuildingTypeId;
  x: number;
  z: number;
  t: number;
}

/** Radius of the circle inside a footprint (a conservative overlap test); a wonder's from its WonderDef. */
const innerRadius = (type: BuildingTypeId, wonder: WonderDef | null = null): number =>
  wonder !== null ? Math.min(wonder.w, wonder.d) * 0.5 : Math.min(BUILDINGS[type].w, BUILDINGS[type].d) * 0.5;

/**
 * The 'build' command for one placement. `queue` (Shift, TECH 32) asks citizens busy building to come
 * when they are done; farms never queue (each field gets its own share of the builders).
 */
export function buildCommand(
  player: number,
  squadIds: number[],
  type: BuildingTypeId,
  x: number,
  z: number,
  rot: number,
  variant: string | null,
  queue: boolean,
): Extract<Command, { kind: 'build' }> {
  const cmd: Extract<Command, { kind: 'build' }> = { kind: 'build', player, squadIds, building: type, x, z, rot };
  if (variant !== null) cmd.variant = variant;
  if (queue && type !== 'farm') cmd.queue = true;
  return cmd;
}

/**
 * The citizens a farm placed `nth` (0 first) in a run takes from `ids`: the first field takes them all, each
 * later one the citizens past the worker places of the fields before it (none when they run out: the
 * Economy Governor sends builders to sites). Plain data for tests.
 */
export function farmBuilders(ids: readonly number[], nth: number, perFarm = BUILDINGS.farm.workers): number[] {
  if (nth <= 0) return ids.slice();
  return ids.slice(Math.max(1, perFarm) * nth);
}

export class PlacementMode {
  private readonly deps: PlacementDeps;
  private readonly note: CursorNote;
  private readonly workers: WorkerBadge;
  private type: BuildingTypeId | null = null;
  /** The wonder placed with a 'wonder', else null. */
  private wonder: WonderDef | null = null;
  private wall: WallSurveyMode | null = null;
  /** Farms placed since placement began (they share out the citizens). */
  private farmRun = 0;
  private facing = GRID_FACING;
  private x = 0;
  private z = 0;
  private rot = 0;
  private hasPoint = false;
  private valid = false;
  private reason = '';
  private sinceCheck = 0;
  private clock = 0;
  private checkedX = Number.NaN;
  private checkedZ = Number.NaN;
  private checkedRot = Number.NaN;
  /** True when the last refusal came from the ground (checkPlacement): moving the ghost may help. */
  private siteRefusal = false;
  /** The spot the ghost snapped to (valid when snapped), and when the last search ran. */
  private snapped = false;
  private snapX = 0;
  private snapZ = 0;
  private snapRot = 0;
  private snapAt = -Infinity;
  /** Ghost last sent to the renderer. */
  private ghostShown = false;
  private ghostType: BuildingTypeId | null = null;
  private ghostVariant: string | null = null;
  private ghostX = Number.NaN;
  private ghostZ = Number.NaN;
  private ghostRot = Number.NaN;
  private ghostValid = false;
  private readonly pending: Pending[] = [];
  private readonly citizenScratch: number[] = [];
  private readonly visitCitizen = (id: number): void => {
    const sq = this.deps.world.getSquad(id);
    if (sq && sq.owner === this.deps.player && sq.type.role === 'citizen' && hasAlive(sq)) this.citizenScratch.push(id);
  };
  /** Farm slots just placed on are skipped while snapping. */
  private readonly skipSlot = (s: FarmSlot): boolean => this.pendingAt('farm', s.x, s.z);

  constructor(deps: PlacementDeps) {
    this.deps = deps;
    this.note = new CursorNote(deps.overlay, 'hint');
    this.workers = new WorkerBadge(deps.overlay, deps.world, deps.camera);
  }

  get active(): boolean {
    return this.type !== null;
  }

  /** Type being placed, or null. */
  get current(): BuildingTypeId | null {
    return this.type;
  }

  /** The wonder id being placed, or null. */
  get variant(): string | null {
    return this.wonder ? this.wonder.id : null;
  }

  /** Start placing `type` (`variant`: the wonder id of a 'wonder'). */
  begin(type: BuildingTypeId, variant: string | null = null): void {
    if (this.type === null) {
      this.facing = GRID_FACING;
      this.farmRun = 0;
    }
    this.snapped = false;
    this.snapAt = -Infinity;
    this.type = type;
    this.wonder = type === 'wonder' ? (getWonder(variant ?? '') ?? null) : null;
    this.wall?.end();
    this.wall = null;
    if (this.wonder?.bonus === 'greatWall') {
      this.hideGhost();
      this.wall = new WallSurveyMode(this.deps, this.note);
    }
    this.hasPoint = false;
    this.checkedX = Number.NaN;
    this.deps.camera.lockKeyRotate(true);
  }

  end(): void {
    if (this.type === null) return;
    this.type = null;
    this.wonder = null;
    this.wall?.end();
    this.wall = null;
    this.farmRun = 0;
    this.facing = GRID_FACING;
    this.hasPoint = false;
    // By the next placement the sim has applied every order sent.
    this.pending.length = 0;
    this.hideGhost();
    this.note.hide();
    this.deps.camera.lockKeyRotate(false);
  }

  /** Q (+1) and E (-1): turn the ghost 15 degrees. */
  rotate(steps: number): void {
    if (this.type === null) return;
    if (this.wall) return this.wall.rotate(steps);
    this.facing = rotateSteps(this.facing, steps);
    this.snapped = false;
    this.snapAt = -Infinity;
    this.checkedX = Number.NaN;
  }

  undoWall(): boolean {
    if (!this.wall) return false;
    this.wall.undo();
    return true;
  }

  /**
   * Per frame. `hit` is the ground point under the cursor, or null when the cursor is off the map or off
   * the canvas. (clientX, clientY) place the reason note.
   */
  update(dt: number, hit: { x: number; z: number } | null, clientX: number, clientY: number): void {
    if (this.type === null) return;
    if (this.wall) return this.wall.update(dt, hit, clientX, clientY);
    this.clock += dt;
    this.sinceCheck += dt;
    if (!hit) {
      this.hasPoint = false;
      this.hideGhost();
      this.note.hide();
      return;
    }
    this.locate(this.type, hit.x, hit.z);
    this.hasPoint = true;
    if (this.x !== this.checkedX || this.z !== this.checkedZ || this.rot !== this.checkedRot || this.sinceCheck >= RECHECK) {
      this.checkedX = this.x;
      this.checkedZ = this.z;
      this.checkedRot = this.rot;
      this.sinceCheck = 0;
      this.reason = this.blockReason(this.type);
      this.valid = this.reason === '';
      this.snapped = !this.valid && this.siteRefusal && this.snap(this.type);
      if (this.snapped) this.valid = true;
    }
    if (this.snapped) {
      this.x = this.snapX;
      this.z = this.snapZ;
      this.rot = this.snapRot;
    }
    this.showGhost(this.type);
    this.workers.show(this.type, this.x, this.z);
    const angle = (Math.round(this.rot * 180 / Math.PI) + 360) % 360;
    this.note.setBad(!this.valid);
    this.note.show(this.valid ? `${angle}°  ·  Q / E rotate` : this.reason, clientX, clientY);
  }

  /**
   * Left click: place here for the selected citizens. True when the order went out. `queue` (Shift,
   * TECH 32): citizens busy building go on to this site when they finish. Farms split their builders
   * per field, so they never queue.
   */
  place(queue = false): boolean {
    if (this.wall) return this.wall.place(queue);
    const type = this.type;
    if (type === null || !this.hasPoint || !this.valid) return false;
    const ids = this.citizens();
    if (ids.length === 0) return false;
    const builders = type === 'farm' ? farmBuilders(ids, this.farmRun) : ids.slice();
    this.deps.issue(buildCommand(this.deps.player, builders, type, this.x, this.z, this.rot, this.wonder?.id ?? null, queue));
    if (type === 'farm') this.farmRun++;
    if (this.pending.length >= MAX_PENDING) this.pending.shift();
    this.pending.push({ type, x: this.x, z: this.z, t: this.clock });
    // Re-check at once: the spot is now taken.
    this.checkedX = Number.NaN;
    return true;
  }

  /**
   * True when placement should go on after a placed building without Shift. Never: farms place one at a
   * time like every building (GDD 6.2); Shift keeps placing.
   */
  keepsPlacing(): boolean {
    // One farm at a time (GDD 6.2): placement ends after each field unless Shift is held.
    return false;
  }


  /** Own selected citizens (alive), in a reused array valid until the next call (no per-frame garbage). */
  citizens(): number[] {
    this.citizenScratch.length = 0;
    this.deps.selection.selected.forEach(this.visitCitizen);
    return this.citizenScratch;
  }

  /** Where the ghost goes for a cursor at (hx, hz), and its facing. */
  private locate(type: BuildingTypeId, hx: number, hz: number): void {
    const { world, player } = this.deps;
    this.rot = this.facing;
    if (type === 'farm') {
      const slot = snapFarm(world, player, hx, hz, this.skipSlot);
      if (slot) {
        this.x = slot.x;
        this.z = slot.z;
        return;
      }
    }
    const map = world.map;
    this.x = Math.min(map.width, Math.max(0, snapToGrid(hx)));
    this.z = Math.min(map.depth, Math.max(0, snapToGrid(hz)));
  }

  /**
   * Play-test round 16 (tight cities): the cursor spot is refused by the ground, so look for one that works
   * within SNAP_REACH m (the same facing, sim/cities snapPlacement). Between searches
   * (SNAP_EVERY) the last spot found stays while it works and the cursor is near it. True when snapped.
   */
  private snap(type: BuildingTypeId): boolean {
    const { world, player } = this.deps;
    const variant = this.wonder?.id;
    if (this.snapped && this.clock - this.snapAt < SNAP_EVERY && Math.hypot(this.snapX - this.x, this.snapZ - this.z) <= SNAP_REACH) {
      if (!this.pendingAt(type, this.snapX, this.snapZ) && checkPlacement(world, player, type, this.snapX, this.snapZ, this.snapRot, variant).ok) return true;
    }
    if (this.clock - this.snapAt < SNAP_EVERY) {
      // Too soon to search again: look once more next frame.
      this.checkedX = Number.NaN;
      return false;
    }
    this.snapAt = this.clock;
    const s = snapPlacement(world, player, type, this.x, this.z, this.rot, variant, SNAP_REACH, PLACE_GRID);
    if (s === null || this.pendingAt(type, s.x, s.z)) return false;
    this.snapX = s.x;
    this.snapZ = s.z;
    this.snapRot = s.rot;
    return true;
  }

  /** True when a placement just sent overlaps a `type` footprint at (x, z). */
  private pendingAt(type: BuildingTypeId, x: number, z: number): boolean {
    const r = innerRadius(type, type === 'wonder' ? this.wonder : null);
    for (const p of this.pending) {
      if (this.clock - p.t > PENDING_TIME) continue;
      const reach = r + innerRadius(p.type, p.type === 'wonder' ? this.wonder : null);
      if ((p.x - x) ** 2 + (p.z - z) ** 2 < reach * reach) return true;
    }
    return false;
  }

  /** Why the ghost cannot be placed here ('' when it can): age, price, city limit, the ground (farm slots too, see checkPlacement). */
  private blockReason(type: BuildingTypeId): string {
    const { world, player } = this.deps;
    this.siteRefusal = false;
    const ps = this.deps.production.queues.player(player);
    const def = BUILDINGS[type];
    if (type === 'wonder') {
      const w = this.wonder;
      if (w === null) return 'Pick a wonder in the build menu';
      const why = wonderBlockReason(world, player, w, ps.resources);
      if (why !== '') return why;
      if (this.pendingAt(type, this.x, this.z)) return 'Too close to another building';
      const check = checkPlacement(world, player, type, this.x, this.z, this.rot, w.id);
      this.siteRefusal = !check.ok;
      return check.ok ? '' : check.reason || 'Cannot build here';
    }
    if (ps.age < def.minAge) return needsAgeText(def.minAge);
    if (type === 'town_hall') {
      if (cityCount(world, player) >= ps.cityLimit) return `City limit reached (${ps.cityLimit})`;
      if (nearHallSite(world, this.x, this.z, player)) return 'Too close to another city';
    }
    const short = shortfallText(buildCost(world, player, type), ps.resources);
    if (short !== '') return short;
    if (this.pendingAt(type, this.x, this.z)) return 'Too close to another building';
    const check = checkPlacement(world, player, type, this.x, this.z, this.rot);
    this.siteRefusal = !check.ok && check.reason !== SQUARE_BUILD_HINT;
    return check.ok ? '' : check.reason || 'Cannot build here';
  }

  private showGhost(type: BuildingTypeId): void {
    const variant = this.variant;
    if (
      this.ghostShown &&
      this.ghostType === type &&
      this.ghostVariant === variant &&
      this.ghostX === this.x &&
      this.ghostZ === this.z &&
      this.ghostRot === this.rot &&
      this.ghostValid === this.valid
    ) {
      return;
    }
    this.ghostShown = true;
    this.ghostType = type;
    this.ghostVariant = variant;
    this.ghostX = this.x;
    this.ghostZ = this.z;
    this.ghostRot = this.rot;
    this.ghostValid = this.valid;
    this.setGhost(type, this.x, this.z, this.rot, this.valid, variant);
  }

  private hideGhost(): void {
    this.workers.hide();
    if (!this.ghostShown) return;
    this.ghostShown = false;
    this.ghostVariant = null;
    this.setGhost(null, 0, 0, 0, false, null);
  }

  /** The renderer sizes a wonder ghost from its WonderDef (`variant`). */
  private setGhost(type: BuildingTypeId | null, x: number, z: number, rot: number, valid: boolean, variant: string | null): void {
    this.deps.buildings.setGhost(type, this.deps.player, x, z, rot, valid, variant);
  }
}

function hasAlive(sq: Squad): boolean {
  for (const so of sq.soldiers) if (so.alive) return true;
  return false;
}
