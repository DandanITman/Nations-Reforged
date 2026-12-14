// Siege gear at the walls (play-test round 16, siegelook): the things the sim's siege rules had no model for.
//   - Mantlets: a row of big standing shields in front of every squad the sim covers with mantlets
//     (sim/combat/siegeCover.ts mantletFacing), facing the city. About one per 3 men, at most MANTLET_CAP
//     a squad, spread over its front. They follow the squad as it advances (each eases to its place),
//     stand while it works or shoots, are stood up when the cover starts and fall back and sink when it
//     ends (the squad went in through the breach, lost the order or died). A ladder crew gets one at each
//     flank, clear of its ladder.
//   - Improvised ladders: a foot squad's free ladder (sim/combat/ladders.ts: a Ladder whose squad has no
//     carriage; the gun renderer draws the bought ones) rises from the ground and leans on its wall piece,
//     up to three side by side; it falls when the sim drops it. The men crossing are lifted over the wall
//     top by the unit renderer (forts/wallWalks.ts drawnOverLadder).
//   - Suppression: arrows stick in a suppressed tower's outer face, more of them the more it is suppressed
//     (siegeCover.ts towerSuppression); they go as it fades. Dust and splinters come from ArmyEffects.
// One instanced draw per model in use (siegeGear.ts), with the buildings material. Enemy squads the viewer
// cannot see show no gear, and towers out of sight no arrows (fog/visibility.ts, world.vision). No
// allocations in steady frames: a squad's record is made once and reused.

import * as THREE from 'three';
import { angleDiff, clamp } from '../../core/math';
import { allied } from '../../sim/cities/sides';
import { mantletFacing, towerSuppression } from '../../sim/combat/siegeCover';
import { liveTarget, siegeStateOf, type Ladder } from '../../sim/combat/siegeState';
import { footprintDistance, structureTop } from '../../sim/combat/structureHits';
import { surfaceAt } from '../../sim/map/heightfield';
import type { Building, SimEvent, Squad } from '../../sim/types';
import type { World } from '../../sim/World';
import { ModelBatch, NO_CLIP } from '../buildings/Batch';
import { createBuildingMaterials, createUniforms, type BuildingMaterials, type BuildingUniforms } from '../buildings/material';
import { squadVisibility, type SquadVisibility } from '../fog/visibility';
import { lookOf, type TowerKind } from '../forts/look';
import { hash01 } from '../workBeat';
import { compose } from './FieldworkRenderer';
import { buildSiegeGear, LADDER_BASE, MANTLET_LEAN, mantletKey, type SiegeGearKey, type SiegeGearModel } from './siegeGear';

/** One mantlet per this many men, at most MANTLET_CAP a squad (a ladder crew: FLANK_COUNT). */
export const MEN_PER_MANTLET = 3;
export const MANTLET_CAP = 8;
const FLANK_COUNT = 2;
/** Least and most distance (m) between the middles of two neighbours (a board is 1.6 m wide). */
const PITCH_MIN = 1.75;
const PITCH_MAX = 2.6;
/** The row stands this far (m) in front of the squad's first men, and at least WALL_CLEAR off its target's footprint. */
export const MANTLET_AHEAD = 1.0;
const WALL_CLEAR = 0.8;
/** A ladder crew's two mantlets stand this far (m) outside its outermost men. */
const FLANK_OUT = 1.3;
/** A squad must call for another number of mantlets this long (s) before its row changes. */
const COUNT_HOLD = 1;
/** Rates (1/s): a mantlet eases to its place, the row's facing turns. */
const FOLLOW_RATE = 7;
const TURN_RATE = 4;
/** Seconds to stand a mantlet up, and to let it fall back and sink away. */
const STAND_TIME = 0.7;
const FALL_TIME = 1.8;
/** Share of the fall spent tipping over (the rest sinks), the pitch it lies at (rad, on its back) and how deep it sinks (m). */
const TIP_SHARE = 0.55;
const LIE_PITCH = -(Math.PI / 2 - MANTLET_LEAN);
const SINK = 0.45;
/** A squad farther than this (m) from where its row stands gets a new row at once (a teleport, a load). */
const SNAP = 12;
/** Strategic zoom: gear fades over this range (as field works do) and is hidden past it. */
const FADE0 = 0.25;
const FADE1 = 0.55;
const STRATEGIC_TINT_MAX = 0.75;

/** Improvised ladders: seconds to rise and to fall, how far above the wall top they reach (m), their foot's distance as a share of the wall height. */
const LADDER_RISE = 2.4;
const LADDER_FALL = 1.4;
const LADDER_OVER = 0.3;
const LADDER_FOOT = 0.27;
/** Up to this many ladders stand side by side on one piece, this far apart (m), this far in from its ends (m). */
export const LADDERS_PER_PIECE = 3;
const LADDER_GAP = 2.3;
const LADDER_END = 0.7;

/** A fully suppressed tower shows this many arrows; below ARROW_MIN suppression none. */
export const TOWER_ARROWS = 12;
const ARROW_MIN = 0.03;
/** Arrows show only on a tower that arrows (not just bullets or sling stones) struck within this long (s; the suppression's own life). */
const ARROW_MEMORY = 12;
/** An arrow that ended this high (m) over the ground, within this distance (m) of a tower's footprint, struck its face. */
const ARROW_FACE = 0.3;
const ARROW_NEAR = 0.6;
/** A round tower's arrows stick within this arc (rad) of its outer side; a square one's mostly in its outer face (this share), the rest in the two beside it. */
const ARROW_ARC = 1.3;
const ARROW_FRONT = 0.6;
/** How far (m) the tip sits inside the face, and how steeply the arrows came down (rad). */
const ARROW_IN = 0.1;
const ARROW_DROP = 0.3;

/**
 * Where arrows stick in a tower of each form (forts/kit/towers.ts): square faces or a round drum, their
 * distance from its middle (`half` of its side plus `add` m) and the band of its height they strike
 * (shares `low` to `high`): the upper storey the defenders shoot from.
 */
interface Stick {
  square: boolean;
  half: number;
  add: number;
  low: number;
  high: number;
}
const STICK: Readonly<Record<TowerKind, Stick>> = {
  woodYagura: { square: true, half: 0.28, add: 0.45, low: 0.61, high: 0.72 },
  timberTower: { square: true, half: 0.37, add: 0, low: 0.5, high: 0.78 },
  roundMud: { square: false, half: 0.435, add: 0, low: 0.5, high: 0.8 },
  roundStone: { square: false, half: 0.435, add: 0, low: 0.5, high: 0.8 },
  yagura: { square: true, half: 0.34, add: 0, low: 0.35, high: 0.54 },
  keep: { square: true, half: 0.43, add: 0, low: 0.5, high: 0.82 },
  romanTower: { square: true, half: 0.42, add: 0, low: 0.5, high: 0.8 },
  bastion: { square: false, half: 0.36, add: 0, low: 0.3, high: 0.55 },
  pillbox: { square: false, half: 0.37, add: 0, low: 0.35, high: 0.7 },
};

const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** The mantlet row of one squad. */
interface Row {
  squad: number;
  /** Frame the squad was last covered and shown. */
  frame: number;
  /** Mantlets wanted now (0 once the cover ended), and for how long (s) the squad has called for another number. */
  want: number;
  changeFor: number;
  /** The row's facing (rad, toward the city). */
  yaw: number;
  /** Per mantlet: where it stands (world x, z), how far up it is (0 lying and sunk, 1 standing), its own small turn. */
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly up: Float32Array;
  /** Slots that ever stood (their x, z are valid). */
  placed: number;
  /** The row's middle and culling radius. */
  cx: number;
  cz: number;
  radius: number;
  batch: ModelBatch;
  r: number;
  g: number;
  b: number;
}

/** One improvised ladder set (a squad's free ladder on its wall piece). */
interface Raised {
  squad: number;
  frame: number;
  /** 0 lying on the ground, 1 leaning on the wall. */
  raise: number;
  count: number;
  /** Per ladder: its foot (world x, z). */
  readonly x: Float32Array;
  readonly z: Float32Array;
  /** Facing (rad, toward the wall), the lean above level (rad) and the length (m). */
  yaw: number;
  lean: number;
  length: number;
  r: number;
  g: number;
  b: number;
}

/** Test and debug view of a squad's mantlets. */
export interface MantletInfo {
  /** Mantlets wanted now, and those drawn (standing, rising or falling). */
  want: number;
  drawn: number;
  /** Facing of the row (rad). */
  yaw: number;
  /** World x, z of each drawn mantlet, and how far up it is. */
  x: number[];
  z: number[];
  up: number[];
}

export class SiegeGearRenderer {
  private readonly world: World;
  private readonly group = new THREE.Group();
  private readonly uniforms: BuildingUniforms = createUniforms();
  private readonly materials: BuildingMaterials;
  private readonly models = new Map<SiegeGearKey, SiegeGearModel>();
  private readonly batches = new Map<SiegeGearKey, ModelBatch>();
  private readonly batchList: ModelBatch[] = [];
  private readonly rows = new Map<number, Row>();
  private readonly rowList: Row[] = [];
  private readonly rowPool: Row[] = [];
  private readonly raised = new Map<number, Raised>();
  private readonly raisedList: Raised[] = [];
  private readonly visibility: SquadVisibility;
  private readonly color = new THREE.Color();
  private readonly frustum = new THREE.Frustum();
  private readonly projScreen = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly m = new Float32Array(16);
  private readonly face = { x: 0, z: 0 };
  /** Per tower id: sim time arrows last struck it (bullets and sling stones suppress a tower but leave no arrows). */
  private readonly arrowAt = new Map<number, number>();
  private readonly onEvent = (e: SimEvent): void => {
    if (e.kind === 'buildingRazed') this.arrowAt.delete(e.building);
    // An arrow that ended up on a face (above the ground), not in a man: on a tower's, it is remembered.
    else if (e.kind === 'impact' && e.projectileKind === 'arrow' && e.target < 0) this.arrowStruck(e.x, e.y, e.z);
  };
  private lastSeq: number;
  private frame = 0;
  private time = 0;
  /** Mantlets, improvised ladders and stuck arrows drawn in the last sync, and rows made so far (tests). */
  drawnMantlets = 0;
  drawnLadders = 0;
  drawnArrows = 0;
  created = 0;

  constructor(scene: THREE.Scene, world: World) {
    this.world = world;
    this.visibility = squadVisibility(world);
    this.group.name = 'siegeGear';
    scene.add(this.group);
    this.materials = createBuildingMaterials(this.uniforms);
    this.lastSeq = world.events.lastSeq;
  }

  /** Visible instanced draws (each also draws once per shadow-casting light). */
  get drawCalls(): number {
    let n = 0;
    for (const b of this.batchList) if (b.mesh.visible) n++;
    return n;
  }

  /** Test and debug view of squad `id`'s mantlets (undefined when it has none). */
  info(id: number): MantletInfo | undefined {
    const row = this.rows.get(id);
    if (row === undefined) return undefined;
    const out: MantletInfo = { want: row.want, drawn: 0, yaw: row.yaw, x: [], z: [], up: [] };
    for (let i = 0; i < row.placed; i++) {
      if (!(row.up[i]! > 0)) continue;
      out.drawn++;
      out.x.push(row.x[i]!);
      out.z.push(row.z[i]!);
      out.up.push(row.up[i]!);
    }
    return out;
  }

  /** How far squad `id`'s improvised ladder is up (0 to 1), or -1 when it has none. */
  ladderRaise(id: number): number {
    return this.raised.get(id)?.raise ?? -1;
  }

  sync(alpha: number, dt: number, camera: THREE.Camera, strategicT: number): void {
    this.frame++;
    const step = dt > 0 ? dt : 0;
    this.time += step;
    const st = clamp(strategicT, 0, 1);
    const u = this.uniforms;
    u.uTime.value = this.time;
    const fade = 1 - smooth((st - FADE0) / (FADE1 - FADE0));
    u.uPropFade.value = fade;
    u.uCoreFade.value = fade;
    u.uStrategic.value = st * STRATEGIC_TINT_MAX;

    this.lastSeq = this.world.events.forEachSince(this.lastSeq, this.onEvent);
    this.followSquads(clamp(alpha, 0, 1), step);
    this.followLadders(step);

    const batches = this.batchList;
    for (let i = 0; i < batches.length; i++) batches[i]!.count = 0;
    this.drawnMantlets = 0;
    this.drawnLadders = 0;
    this.drawnArrows = 0;
    if (fade > 0) {
      camera.updateMatrixWorld();
      this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.projScreen, camera.coordinateSystem, camera.reversedDepth);
      this.writeMantlets();
      this.writeLadders();
      this.writeArrows();
    }
    for (let i = 0; i < batches.length; i++) batches[i]!.commit();
  }

  dispose(): void {
    for (const b of this.batchList) b.dispose();
    this.batchList.length = 0;
    this.batches.clear();
    for (const m of this.models.values()) m.geometry.dispose();
    this.models.clear();
    this.materials.main.dispose();
    this.materials.site.dispose();
    this.materials.depth.dispose();
    this.group.parent?.remove(this.group);
    this.rows.clear();
    this.rowList.length = 0;
    this.rowPool.length = 0;
    this.raised.clear();
    this.raisedList.length = 0;
  }

  // ---- Mantlets ----

  /** Move every covered squad's row with it; rows whose cover ended fall; rows of squads gone out of sight go at once. */
  private followSquads(alpha: number, dt: number): void {
    const world = this.world;
    const squads = world.squads;
    const face = this.face;
    for (let s = 0; s < squads.length; s++) {
      const sq = squads[s]!;
      if (sq.destroyed || sq.garrison >= 0 || !mantletFacing(world, sq, face)) continue;
      // Fog of war: an enemy squad out of sight shows no gear (its row goes below, with no fall to watch).
      if (!this.visibility.shown(sq)) continue;
      this.place(sq, face.x, face.z, alpha, dt);
    }
    const list = this.rowList;
    const kStand = dt / STAND_TIME;
    const kFall = dt / FALL_TIME;
    for (let i = list.length - 1; i >= 0; i--) {
      const row = list[i]!;
      const live = row.frame === this.frame;
      if (!live) {
        row.want = 0;
        const sq = world.getSquad(row.squad);
        // Hidden now (not dead, not uncovered in sight): no fall for the viewer to read.
        if (sq !== undefined && !sq.destroyed && !this.visibility.shown(sq)) for (let k = 0; k < row.placed; k++) row.up[k] = 0;
      }
      let any = false;
      for (let k = 0; k < row.placed; k++) {
        const on = k < row.want;
        const v = row.up[k]!;
        const next = on ? Math.min(1, v + kStand) : Math.max(0, v - kFall);
        row.up[k] = next;
        if (next > 0) any = true;
      }
      if (any || live) continue;
      this.rows.delete(row.squad);
      list[i] = list[list.length - 1]!;
      list.pop();
      this.rowPool.push(row);
    }
  }

  /** Squad `sq` is covered, facing (fx, fz): find where its row stands this frame and ease the mantlets there. */
  private place(sq: Squad, fx: number, fz: number, alpha: number, dt: number): void {
    const men = sq.soldiers;
    let n = 0;
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < men.length; i++) {
      const so = men[i]!;
      if (!so.alive) continue;
      cx += so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha;
      cz += so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha;
      n++;
    }
    if (n === 0) return;
    cx /= n;
    cz /= n;
    let row = this.rows.get(sq.id);
    const fresh = row === undefined;
    if (row === undefined) row = this.makeRow(sq);
    row.frame = this.frame;
    const want = Math.atan2(fx - cx, fz - cz);
    if (fresh || !(dt > 0)) {
      if (fresh) row.yaw = want;
    } else row.yaw += angleDiff(row.yaw, want) * (1 - Math.exp(-dt * TURN_RATE));
    const dx = Math.sin(row.yaw);
    const dz = Math.cos(row.yaw);
    // The squad's front (its first men along the way to the city) and its width across it.
    let front = -Infinity;
    let left = Infinity;
    let right = -Infinity;
    for (let i = 0; i < men.length; i++) {
      const so = men[i]!;
      if (!so.alive) continue;
      const ox = so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha - cx;
      const oz = so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha - cz;
      const f = ox * dx + oz * dz;
      const l = ox * dz - oz * dx;
      if (f > front) front = f;
      if (l < left) left = l;
      if (l > right) right = l;
    }
    const mid = (left + right) * 0.5;
    const half = (right - left) * 0.5;
    const crew = sq.gun !== null;
    let count: number;
    let pitch: number;
    if (crew) {
      // A ladder crew: one at each flank, the ladder between them.
      count = FLANK_COUNT;
      pitch = 2 * (half + FLANK_OUT);
    } else {
      count = clamp(Math.min(Math.ceil(n / MEN_PER_MANTLET), Math.round((2 * half + 1) / PITCH_MIN)), 1, MANTLET_CAP);
      pitch = clamp((2 * half + 0.8) / count, PITCH_MIN, PITCH_MAX);
    }
    // Not into the wall the squad works at: the row keeps WALL_CLEAR off its footprint.
    let ahead = front + MANTLET_AHEAD;
    const b = sq.targetBuilding >= 0 ? liveTarget(this.world, sq) : null;
    if (b !== null) {
      const d = footprintDistance(b, cx + dx * ahead + dz * mid, cz + dz * ahead - dx * mid);
      if (d < WALL_CLEAR) ahead = Math.max(front * 0.5, ahead - (WALL_CLEAR - d));
    }
    // A squad that shuffles on the edge between two counts keeps the row it has: a new count must hold for COUNT_HOLD.
    if (fresh || count === row.want || row.want === 0) row.changeFor = 0;
    else {
      row.changeFor += dt;
      if (row.changeFor < COUNT_HOLD) count = row.want;
      else row.changeFor = 0;
    }
    row.want = count;
    row.cx = cx + dx * ahead + dz * mid;
    row.cz = cz + dz * ahead - dx * mid;
    row.radius = 0.5 * pitch * count + 3;
    const k = dt > 0 ? 1 - Math.exp(-dt * FOLLOW_RATE) : 0;
    for (let i = 0; i < count; i++) {
      const l = mid + (i - (count - 1) * 0.5) * pitch;
      const tx = cx + dx * ahead + dz * l;
      const tz = cz + dz * ahead - dx * l;
      if (i >= row.placed || !(row.up[i]! > 0)) {
        // Stood up where it is wanted.
        row.x[i] = tx;
        row.z[i] = tz;
        if (i >= row.placed) {
          row.up[i] = 0;
          row.placed = i + 1;
        }
        continue;
      }
      const ex = tx - row.x[i]!;
      const ez = tz - row.z[i]!;
      if (ex * ex + ez * ez > SNAP * SNAP) {
        row.x[i] = tx;
        row.z[i] = tz;
      } else {
        row.x[i] = row.x[i]! + ex * k;
        row.z[i] = row.z[i]! + ez * k;
      }
    }
  }

  private makeRow(sq: Squad): Row {
    const world = this.world;
    let row = this.rowPool.pop();
    const key = mantletKey(world.player(sq.owner).age);
    const batch = this.batch(key);
    if (row === undefined) {
      row = { squad: sq.id, frame: 0, want: 0, changeFor: 0, yaw: 0, x: new Float32Array(MANTLET_CAP), z: new Float32Array(MANTLET_CAP), up: new Float32Array(MANTLET_CAP), placed: 0, cx: 0, cz: 0, radius: 4, batch, r: 1, g: 1, b: 1 };
      this.created++;
    }
    row.squad = sq.id;
    row.want = 0;
    row.changeFor = 0;
    row.placed = 0;
    row.up.fill(0);
    row.batch = batch;
    const c = this.color.setHex(world.players[sq.owner]?.color ?? 0x888888);
    row.r = c.r;
    row.g = c.g;
    row.b = c.b;
    this.rows.set(sq.id, row);
    this.rowList.push(row);
    return row;
  }

  private writeMantlets(): void {
    const map = this.world.map;
    const list = this.rowList;
    const m = this.m;
    for (let i = 0; i < list.length; i++) {
      const row = list[i]!;
      if (row.placed === 0) continue;
      this.sphere.center.set(row.cx, surfaceAt(map, row.cx, row.cz) + 1, row.cz);
      this.sphere.radius = row.radius;
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      for (let k = 0; k < row.placed; k++) {
        const up = row.up[k]!;
        if (!(up > 0)) continue;
        const x = row.x[k]!;
        const z = row.z[k]!;
        // Down from standing: it tips back onto its props, then sinks away. Each stands a little askew.
        const down = 1 - up;
        const tip = smooth(down / TIP_SHARE);
        const sink = down > TIP_SHARE ? ((down - TIP_SHARE) / (1 - TIP_SHARE)) * SINK : 0;
        const h = hash01(row.squad, k);
        const yaw = row.yaw + (h - 0.5) * 0.22;
        const roll = (hash01(row.squad, k + 31) - 0.5) * 0.06 * (1 - tip);
        compose(m, x, surfaceAt(map, x, z) - sink, z, yaw, LIE_PITCH * tip, roll, 1, 1, 1);
        row.batch.addMatrix(m, 1, row.r, row.g, row.b, NO_CLIP);
        this.drawnMantlets++;
      }
    }
  }

  // ---- Improvised ladders ----

  private followLadders(dt: number): void {
    const world = this.world;
    const ladders = siegeStateOf(world).ladders;
    for (let i = 0; i < ladders.length; i++) {
      const l = ladders[i]!;
      // A crew's ladder rides its carriage: the gun renderer draws it.
      if (l.squad.gun !== null || l.building.state === 'razed' || !this.visibility.shown(l.squad)) continue;
      let r = this.raised.get(l.squad.id);
      if (r === undefined) {
        r = { squad: l.squad.id, frame: 0, raise: 0, count: 0, x: new Float32Array(LADDERS_PER_PIECE), z: new Float32Array(LADDERS_PER_PIECE), yaw: 0, lean: 1, length: LADDER_BASE, r: 1, g: 1, b: 1 };
        this.raised.set(l.squad.id, r);
        this.raisedList.push(r);
        this.batch('ladder');
      }
      r.frame = this.frame;
      this.lean(r, l);
    }
    const list = this.raisedList;
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i]!;
      const up = r.frame === this.frame;
      r.raise = up ? Math.min(1, r.raise + dt / LADDER_RISE) : Math.max(0, r.raise - dt / LADDER_FALL);
      if (up || r.raise > 0) continue;
      this.raised.delete(r.squad);
      list[i] = list[list.length - 1]!;
      list.pop();
    }
  }

  /** Where ladder `l`'s set stands against its piece: the feet out from the face the squad came to, the tops over the wall. */
  private lean(r: Raised, l: Ladder): void {
    const b = l.building;
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const dx = l.fx - b.x;
    const dz = l.fz - b.z;
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    const side = lz >= 0 ? 1 : -1;
    const top = structureTop(b);
    const out = top * LADDER_FOOT;
    const rise = top + LADDER_OVER;
    const hw = Math.max(0, b.w * 0.5 - LADDER_END);
    const count = Math.max(1, Math.min(LADDERS_PER_PIECE, 1 + Math.floor((2 * hw) / LADDER_GAP)));
    const mid = clamp(lx, -hw + (count - 1) * 0.5 * LADDER_GAP, hw - (count - 1) * 0.5 * LADDER_GAP);
    const fz = side * (b.d * 0.5 + out);
    for (let i = 0; i < count; i++) {
      const x = (count === 1 ? clamp(lx, -hw, hw) : mid) + (i - (count - 1) * 0.5) * LADDER_GAP;
      r.x[i] = b.x + x * c + fz * s;
      r.z[i] = b.z - x * s + fz * c;
    }
    r.count = count;
    r.yaw = Math.atan2(-side * s, -side * c);
    r.lean = Math.atan2(rise, out);
    r.length = Math.hypot(rise, out) + 0.2;
    const col = this.color.setHex(this.world.players[l.owner]?.color ?? 0x888888);
    r.r = col.r;
    r.g = col.g;
    r.b = col.b;
  }

  private writeLadders(): void {
    const list = this.raisedList;
    if (list.length === 0) return;
    const map = this.world.map;
    const batch = this.batch('ladder');
    const m = this.m;
    for (let i = 0; i < list.length; i++) {
      const r = list[i]!;
      if (r.count === 0) continue;
      this.sphere.center.set(r.x[0]!, surfaceAt(map, r.x[0]!, r.z[0]!) + 2, r.z[0]!);
      this.sphere.radius = r.length + LADDERS_PER_PIECE * LADDER_GAP;
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      // It swings up about its foot from lying on the ground behind it, over the top, onto the wall.
      const e = smooth(r.raise);
      for (let k = 0; k < r.count; k++) {
        // The ones beside the first rise a moment later.
        const ek = k === 0 ? e : smooth(clamp(r.raise * 1.25 - 0.25 * (k / r.count) - 0.08, 0, 1));
        const angle = Math.PI + (r.lean - Math.PI) * ek;
        const x = r.x[k]!;
        const z = r.z[k]!;
        compose(m, x, surfaceAt(map, x, z) + 0.07, z, r.yaw, -angle, 0, 1, 1, r.length / LADDER_BASE);
        batch.addMatrix(m, 1, r.r, r.g, r.b, NO_CLIP);
        this.drawnLadders++;
      }
    }
  }

  // ---- Suppressed towers ----

  private writeArrows(): void {
    const world = this.world;
    const list = world.buildings;
    const viewer = this.visibility.viewer;
    let batch: ModelBatch | null = null;
    const m = this.m;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.type !== 'tower' || b.state === 'razed') continue;
      const s = towerSuppression(world, b);
      if (!(s > ARROW_MIN)) continue;
      // Bullets suppress it too, but leave no arrows.
      const struck = this.arrowAt.get(b.id);
      if (struck === undefined || world.time - struck > ARROW_MEMORY) continue;
      if (viewer >= 0 && !allied(world, viewer, b.owner) && !world.vision.visible(viewer, b.x, b.z)) continue;
      const top = structureTop(b);
      const gy = surfaceAt(world.map, b.x, b.z);
      this.sphere.center.set(b.x, gy + top * 0.6, b.z);
      this.sphere.radius = Math.max(b.w, b.d) + 2;
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      if (batch === null) batch = this.batch('arrow');
      const n = Math.max(1, Math.round(s * TOWER_ARROWS));
      const out = this.outward(b);
      const known = out === out;
      const nation = world.players[b.owner]?.nation ?? 'england';
      const st = STICK[lookOf(nation, b.fort !== null ? b.fort.era : 1).tower];
      const half = Math.min(b.w, b.d) * st.half + st.add;
      // A square tower's outer face: the one of its four that looks most out of the city.
      const front = known ? Math.round((out - b.rot) / (Math.PI / 2)) : 0;
      for (let k = 0; k < n; k++) {
        // Its place is fixed by the tower and its number: more suppression adds arrows, less takes the last away.
        const h1 = hash01(b.id, k * 4 + 1);
        const y = gy + top * (st.low + (st.high - st.low) * hash01(b.id, k * 4 + 2));
        let a: number;
        let px: number;
        let pz: number;
        if (st.square) {
          // A tower of no city is struck from all round.
          const pick = hash01(b.id, k * 4 + 5);
          const face = known ? front + (pick < ARROW_FRONT ? 0 : pick < (1 + ARROW_FRONT) / 2 ? 1 : -1) : Math.floor(pick * 4);
          a = b.rot + face * (Math.PI / 2);
          const u = (h1 - 0.5) * 2 * half * 0.82;
          px = b.x + Math.sin(a) * (half - ARROW_IN) + Math.cos(a) * u;
          pz = b.z + Math.cos(a) * (half - ARROW_IN) - Math.sin(a) * u;
        } else {
          a = (known ? out : 0) + (h1 - 0.5) * 2 * (known ? ARROW_ARC : Math.PI);
          px = b.x + Math.sin(a) * (half - ARROW_IN);
          pz = b.z + Math.cos(a) * (half - ARROW_IN);
        }
        // The tip in the face, the shaft pointing back out and up the way it came.
        const yaw = a + Math.PI + (hash01(b.id, k * 4 + 3) - 0.5) * 0.5;
        compose(m, px, y, pz, yaw, ARROW_DROP + (hash01(b.id, k * 4 + 4) - 0.5) * 0.3, 0, 1, 1, 1);
        batch.addMatrix(m, 1, 1, 1, 1, NO_CLIP);
        this.drawnArrows++;
      }
    }
  }

  /** An arrow ended at (x, y, z): when that is on the face of a standing tower, note the time. */
  private arrowStruck(x: number, y: number, z: number): void {
    const world = this.world;
    if (!(y > world.groundY(x, z) + ARROW_FACE)) return;
    const list = world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.type !== 'tower' || b.state === 'razed') continue;
      const dx = b.x - x;
      const dz = b.z - z;
      const reach = Math.max(b.w, b.d) + ARROW_NEAR;
      if (dx * dx + dz * dz > reach * reach || footprintDistance(b, x, z) > ARROW_NEAR) continue;
      this.arrowAt.set(b.id, world.time);
      return;
    }
  }

  /** The direction (rad) tower `b` looks out of its city: away from the city's middle (NaN when it has no city). */
  private outward(b: Building): number {
    const city = b.city >= 0 ? this.world.getCity(b.city) : undefined;
    if (city === undefined) return Number.NaN;
    const dx = b.x - city.x;
    const dz = b.z - city.z;
    return dx * dx + dz * dz > 1 ? Math.atan2(dx, dz) : Number.NaN;
  }

  private batch(key: SiegeGearKey): ModelBatch {
    let b = this.batches.get(key);
    if (b === undefined) {
      let model = this.models.get(key);
      if (model === undefined) {
        model = buildSiegeGear(key);
        this.models.set(key, model);
      }
      b = new ModelBatch(this.group, model.geometry, this.materials.main, this.materials.depth, `siegeGear:${key}`, key === 'arrow' ? 32 : 16);
      this.batches.set(key, b);
      this.batchList.push(b);
      this.created++;
    }
    return b;
  }
}
