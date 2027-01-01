// Fort pieces (docs/TECH.md 23.4): the walls, gates and towers of every Fortify ring and border wall,
// owned and called by the BuildingRenderer. Each piece is drawn from its own size (Building.w, d, rot
// and fort.height) in its owner's nation and its style's era (fort.era): instanced per model (kind,
// nation, era, length bucket, variant), so 200 pieces cost a few dozen draw calls. Walls follow the
// ground, face out of their ring, reach into towers and stop inside gates; bends get a joint. Damage
// shows cracks below 70 percent and breaches below 40; razed pieces leave rubble on a foundation;
// sites rise with scaffolding; an upgrade ripples out from the ring centre with a scaffolding pop.
// New piece models build within a time budget per frame. While a piece's wanted model waits, it keeps
// its last model only when that is still a true look of it (same nation, standing or razed alike); a
// piece with nothing true to show draws nothing until its model is ready (never a rubble stand-in).
// Traps and the Fortify and trap ghosts live here too. Fog of war (viewer): enemy pieces draw only once
// the viewer has seen them, and out of sight they stay as last seen (even after they are gone).
// Play-test round 5: a piece whose type changes (a wall made a gate) is drawn anew, and mounted engines
// (castle upgrades) stand on the decks of towers and forts (MountMarkers).

import * as THREE from 'three';
import { clamp } from '../../core/math';
import { BUILDINGS } from '../../data/buildings';
import { eraOfAge } from '../../data/ages';
import { getTrap } from '../../data/traps';
import type { NationId } from '../../data/nations';
import type { FortPlan } from '../../sim/forts';
import { mountOf } from '../../sim/forts/upgradeState';
import type { Building, BuildingState } from '../../sim/types';
import type { World } from '../../sim/World';
import { heightAt } from '../../sim/map/heightfield';
import { ModelBatch, NO_CLIP } from '../buildings/Batch';
import { fireClipOf } from '../effects/burning';
import type { StrategicBlocks } from '../buildings/Blocks';
import type { Dust } from '../buildings/Dust';
import { footprintVisible, HostileTable } from '../buildings/fog';
import { PAD_Y } from '../buildings/kit/parts';
import type { BuildingMaterials } from '../buildings/material';
import { clampEra } from '../buildings/models';
import { FortGhost } from './FortGhost';
import type { Damage } from './kit/geom';
import { trapMount, type TrapMount } from './kit/traps';
import { analyze, drawDepth, newPlacement, newShape, placePiece, type JointShape, type PieceType, type Placement, type Shape } from './layout';
import { lookOf } from './look';
import { bucketOf, GATE_OVER, nominal, PieceModelCache, pieceKey, towerBucket, Variant, type Nominal, type PieceKind, type PieceModel } from './models';
import { MountMarkers } from './MountMarkers';
import { TrapMarkers, type Anchor } from './TrapMarkers';
import { dropWallWalks, provideWallWalks, type WalkPoint } from './wallWalks';
import { structureTop } from '../../sim/combat/structureHits';

/** Building types drawn by the fort renderer. */
export const isPieceType = (t: string): t is PieceType => t === 'wall' || t === 'gate' || t === 'tower';

/** Pop when a piece finishes or changes era (s) and how much it swells. */
const POP_TIME = 0.5;
const POP_DONE = 0.04;
const POP_ERA = 0.1;
/** Scaffolding stays up this long after an upgrade swap (s). */
const MORPH_SCAFFOLD = 1.6;
/** An upgrade ripples out from the ring centre at this speed (m/s), over at most this long (s). */
const MORPH_SPEED = 45;
const MORPH_MAX = 2.5;
const PROGRESS_EASE = 6;
/**
 * Time for new piece models per frame after the first drawn frame (ms): builds stop once this much is
 * spent (at least one per frame); the rest wait a frame (see `drawPiece` for what they show meanwhile).
 */
const BUILD_MS = 2.5;
/** Damage levels by integrity share. */
const CRACKED = 0.7;
const BROKEN = 0.4;
/** Strategic wall lines: height of walls, gates and towers (m), thickness range. */
const LINE_WALL = 2.2;
const LINE_GATE = 2.8;
const LINE_TOWER = 3.4;

export interface FortDeps {
  world: World;
  parent: THREE.Object3D;
  materials: BuildingMaterials;
  blocks: StrategicBlocks;
  dust: Dust;
  /** Kit nation of an owner; with the piece, the owner's own nation or the flavour of a neutral city-state's walls. */
  nationOf: (owner: number, b?: Building) => NationId;
  /** Owner colour (linear), in a shared temporary. */
  colorOf: (owner: number) => THREE.Color;
}

interface PieceState {
  b: Building;
  id: number;
  type: PieceType;
  owner: number;
  nation: NationId;
  /** Era shown; the sim's target; seconds until the upgrade swap (-1: none pending). */
  era: number;
  morph: number;
  state: BuildingState;
  damage: Damage;
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  h: number;
  ring: number;
  shape: Shape;
  bucket: number;
  /** Instance matrix for a model of the nominal size nl x nd x nh (its era and bucket). */
  mat: Float32Array;
  nl: number;
  nd: number;
  nh: number;
  place: Placement;
  matDirty: boolean;
  /** Bumped when the shown era or height changes (joints next to it refresh). */
  stamp: number;
  /** Model drawn now (kept while a newly wanted one waits for the build budget). */
  model: PieceModel | null;
  progress: number;
  pop: number;
  popAmp: number;
  scaffold: number;
  seen: number;
  /** Fog for the viewer (FOG_LIVE, FOG_MEMORY or FOG_UNSEEN), the vision version it is for, and gone. */
  fog: number;
  fogV: number;
  gone: boolean;
}

/** Fog states of a piece: drawn from the sim, drawn as last seen, not drawn. */
const FOG_LIVE = 0;
const FOG_MEMORY = 1;
const FOG_UNSEEN = 2;

interface JointState {
  a: PieceState;
  b: PieceState;
  /** Where the layout put it: centre, facing, thickness. */
  x: number;
  z: number;
  rot: number;
  t: number;
  /** Stamps of a and b when it was last placed (-1: never). */
  sa: number;
  sb: number;
  nation: NationId;
  era: number;
  mat: Float32Array;
  nl: number;
  nd: number;
  nh: number;
  place: Placement;
  model: PieceModel | null;
}

export class FortRenderer {
  readonly cache = new PieceModelCache();
  /** Who the scene is drawn for: other players' unseen traps are hidden. -1 shows everything. */
  viewer = -1;
  private readonly group = new THREE.Group();
  private readonly world: World;
  private readonly deps: FortDeps;
  private readonly batches = new Map<number, ModelBatch>();
  private readonly batchList: ModelBatch[] = [];
  private readonly byId = new Map<number, PieceState>();
  private readonly list: PieceState[] = [];
  private readonly shapes: Shape[] = [];
  private readonly jointShapes: JointShape[] = [];
  private readonly joints: JointState[] = [];
  private readonly jointPool: JointState[] = [];
  private readonly traps: TrapMarkers;
  private readonly mounts: MountMarkers;
  private readonly deckFn = (b: Building, out: Anchor): boolean => this.deck(b, out);
  private readonly ghost: FortGhost;
  private readonly nom: Nominal = { len: 0, dep: 0, hgt: 0 };
  /** Matrix of a piece drawn with a model of another nominal size (one still waiting to be built). */
  private readonly refitMat = new Float32Array(16);
  private readonly sphere = new THREE.Sphere();
  private readonly anchorFn = (host: number, mount: TrapMount, out: Anchor): boolean => this.anchor(host, mount, out);
  private readonly hostile: HostileTable;
  /** Viewer the fog answers are for, and the viewer's vision version this frame. */
  private fogViewer = -1;
  private visionV = 0;
  private readonly ghostAnchor: Anchor = { x: 0, y: 0, z: 0, rot: 0 };
  private layoutDirty = false;
  private removed = false;
  private builds = 0;
  private buildFrom = 0;
  /** Pieces waiting for an upgrade ripple this frame (their next models are built ahead). */
  private morphing = 0;
  private frames = 0;
  /** False until a frame has drawn models: the first such frame (the load) builds without a budget. */
  private shown = false;
  private pass = 0;
  /** Pieces and joints drawn as models this frame (tests and debug). */
  drawnPieces = 0;
  /** Time for new piece models per frame (ms) once the first frame has drawn (see BUILD_MS). */
  buildMs = BUILD_MS;

  constructor(deps: FortDeps) {
    this.deps = deps;
    this.world = deps.world;
    this.group.name = 'forts';
    deps.parent.add(this.group);
    this.hostile = new HostileTable(deps.world);
    this.traps = new TrapMarkers(this.group, deps.materials);
    this.mounts = new MountMarkers(this.group, deps.materials);
    this.ghost = new FortGhost(this.group, this.cache, this.traps.cache, deps.world.map);
    provideWallWalks(deps.world, this.walkAt);
  }

  /**
   * Where wall piece `b`'s walk is drawn at (x, z) (play-test round 6, wallWalks.ts): on the model's stand
   * line (`snap`) or across the piece where (x, z) is, at the model's deck height, the length clamped to
   * the piece. False while the piece has no standing wall model.
   */
  readonly walkAt = (b: Building, x: number, z: number, snap: boolean, out: WalkPoint): boolean => {
    const s = this.byId.get(b.id);
    if (s === undefined || s.type !== 'wall' || s.state === 'razed') return false;
    if (s.matDirty) this.updateMatrix(s);
    const m = s.model;
    if (m === null || m.kind !== 'wall' || m.variant === Variant.Ruin) return false;
    const M = this.fit(s.mat, s.nl, s.nd, s.nh, m);
    // Model space from world (x, z): solve the length and depth axes (the height axis is straight up).
    const ax = M[0]!;
    const az = M[2]!;
    const cx = M[8]!;
    const cz = M[10]!;
    const det = ax * cz - cx * az;
    if (Math.abs(det) < 1e-9) return false;
    const px = x - M[12]!;
    const pz = z - M[14]!;
    const half = m.len / 2;
    const u = clamp((px * cz - cx * pz) / det, -half, half);
    const w = snap ? m.walk : clamp((ax * pz - az * px) / det, -m.dep / 2, m.dep / 2);
    const v = m.deck;
    out.x = M[12]! + ax * u + M[4]! * v + cx * w;
    out.y = M[13]! + M[1]! * u + M[5]! * v + M[9]! * w;
    out.z = M[14]! + az * u + M[6]! * v + cz * w;
    // Inward is model -z.
    const l = Math.hypot(cx, cz);
    out.inX = -cx / l;
    out.inZ = -cz / l;
    out.off = (w + m.dep / 2) * l;
    return true;
  };

  /**
   * Draw every piece and trap for this frame. `frustum` culls; `models` draws the 3D pieces (close
   * view), `lines` adds strategic wall lines (BuildingRenderer's blocks, between its begin and end),
   * `props` shows traps.
   */
  sync(dt: number, frustum: THREE.Frustum, models: boolean, lines: boolean, props: boolean, opacity = 1, now = this.world.time): void {
    this.builds = 0;
    this.morphing = 0;
    this.drawnPieces = 0;
    const batches = this.batchList;
    for (let i = 0; i < batches.length; i++) batches[i]!.count = 0;
    const pass = ++this.pass;
    const buildings = this.world.buildings;
    const viewer = this.viewer;
    if (viewer !== this.fogViewer) {
      this.fogViewer = viewer;
      for (const s of this.list) s.fogV = -1;
    }
    this.visionV = viewer >= 0 ? this.world.vision.version(viewer) : 0;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i]!;
      if (!isPieceType(b.type)) continue;
      let s = this.byId.get(b.id);
      if (s === undefined || s.b !== b || s.type !== b.type) s = this.create(b, s);
      s.seen = pass;
      this.updateFog(s);
      if (s.fog === FOG_LIVE) this.step(s, dt);
      else this.tick(s, dt);
    }
    const list = this.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i]!;
      if (s.seen === pass) continue;
      // Gone, unless the viewer remembers it standing there.
      if (this.remembered(s)) {
        s.seen = pass;
        continue;
      }
      this.byId.delete(s.id);
      list[i] = list[list.length - 1]!;
      list.pop();
      this.layoutDirty = true;
      this.removed = true;
    }
    if (this.layoutDirty) this.relayout();

    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      if (s.matDirty) this.updateMatrix(s);
      if (s.fog === FOG_UNSEEN) continue;
      if (viewer >= 0 && s.b.concealed && this.hostile.fogged(viewer, s.owner)) continue;
      const p = s.place;
      this.sphere.center.set(p.cx, p.sy, p.cz);
      this.sphere.radius = p.r;
      if (!frustum.intersectsSphere(this.sphere)) continue;
      if (models) this.drawPiece(s);
      if (lines) this.drawLine(s);
    }
    if (models) {
      for (let i = 0; i < this.joints.length; i++) {
        const j = this.joints[i]!;
        if (j.a.state !== 'done' && j.b.state !== 'done') continue;
        if (j.a.fog === FOG_UNSEEN || j.b.fog === FOG_UNSEEN) continue;
        if (j.a.stamp !== j.sa || j.b.stamp !== j.sb) this.placeJoint(j);
        const p = j.place;
        this.sphere.center.set(p.cx, p.sy, p.cz);
        this.sphere.radius = p.r;
        if (!frustum.intersectsSphere(this.sphere)) continue;
        const want = this.resolve('joint', j.nation, j.era, 0, Variant.Whole, j.model);
        if (want) j.model = want;
        const model = j.model;
        if (!model) continue;
        const done = j.a.state === 'done' ? j.a : j.b;
        const c = this.deps.colorOf(done.owner);
        this.batch(model).addMatrix(this.fit(j.mat, j.nl, j.nd, j.nh, model), 1, c.r, c.g, c.b, NO_CLIP);
        this.drawnPieces++;
      }
    }
    if (this.morphing > 0 && this.shown) this.prefetch();
    for (let i = 0; i < batches.length; i++) batches[i]!.commit();
    if (models && list.length > 0) this.shown = true;
    this.traps.sync(this.world, viewer, frustum, props, this.deps.nationOf, this.deps.colorOf, this.anchorFn);
    this.mounts.sync(this.world, frustum, models ? opacity : 0, dt, now, this.deps.nationOf, this.deps.colorOf, this.deckFn);
    this.frames++;
  }

  /** Fortify ghost: every planned piece see-through, green when valid, red when not. Null hides it. */
  setGhost(plan: FortPlan | null, valid: boolean): void {
    this.ghost.setPlan(plan, valid, plan ? (this.world.players[plan.owner]?.nation ?? this.deps.nationOf(plan.owner)) : 'japan');
  }

  /**
   * Trap placement ghost for the viewer: the marker with its radius ring. A gate or tower trap over
   * one of the viewer's gates or towers stands on it. Null hides it.
   */
  setTrapGhost(type: string | null, x: number, z: number, valid: boolean): void {
    let anchor: Anchor | null = null;
    const def = type === null ? undefined : getTrap(type);
    if (type !== null && def !== undefined && def.trigger !== 'step') {
      const viewer = this.viewer;
      for (let i = 0; i < this.list.length; i++) {
        const s = this.list[i]!;
        if (s.type !== def.trigger || s.state === 'razed' || (viewer >= 0 && s.owner !== viewer) || !onFootprint(s, x, z)) continue;
        if (this.anchor(s.id, trapMount(type, def.trigger), this.ghostAnchor)) anchor = this.ghostAnchor;
        break;
      }
    }
    this.ghost.setTrap(type, x, z, valid, this.deps.nationOf(this.viewer >= 0 ? this.viewer : 0), anchor);
  }

  /** Footprint of a piece for selection outlines, or undefined. */
  footprint(id: number): { x: number; z: number; rot: number; w: number; d: number; owner: number } | undefined {
    return this.byId.get(id);
  }

  /** True once after a piece left the world (selection outlines refresh). */
  takeRemoved(): boolean {
    const r = this.removed;
    this.removed = false;
    return r;
  }

  /** Visible instanced draws this frame (pieces, joints and traps). */
  get drawCalls(): number {
    let n = this.traps.drawCalls + this.mounts.drawCalls;
    for (const b of this.batchList) if (b.mesh.visible) n++;
    return n;
  }

  /** Trap markers drawn this frame. */
  get drawnTraps(): number {
    return this.traps.drawn;
  }

  /** Mounted engines drawn this frame (tests and debug). */
  get drawnMounts(): number {
    return this.mounts.drawn;
  }

  /** Joints at bends in the current layout. */
  get jointCount(): number {
    return this.joints.length;
  }

  /** The Fortify ghost's drawn pieces and joints, and whether any ghost shows. */
  get ghostInstances(): number {
    return this.ghost.instances;
  }

  get ghostVisible(): boolean {
    return this.ghost.visible;
  }

  /** What the viewer sees of a piece: 'live', 'memory' (as last seen), 'unseen', or null when unknown. */
  fogOf(id: number): 'live' | 'memory' | 'unseen' | null {
    const s = this.byId.get(id);
    if (s === undefined) return null;
    return s.fog === FOG_LIVE ? 'live' : s.fog === FOG_MEMORY ? 'memory' : 'unseen';
  }

  /** Live placement of the visible mesh, including the terrain pitch along a wall. */
  placedPiece(id: number): Readonly<Pick<PieceState, 'model' | 'mat' | 'nl' | 'nd' | 'nh' | 'era' | 'progress'>> | undefined {
    const s = this.byId.get(id);
    if (s === undefined || s.fog !== FOG_LIVE || s.model === null || s.state === 'razed') return undefined;
    if (s.matDirty) this.updateMatrix(s);
    return s;
  }

  /** Displayed era and damage level of a piece (tests and debug). */
  pieceInfo(id: number): { era: number; damage: number; model: PieceModel | null } | undefined {
    const s = this.byId.get(id);
    return s ? { era: s.era, damage: s.damage, model: s.model } : undefined;
  }

  dispose(): void {
    dropWallWalks(this.world, this.walkAt);
    for (const b of this.batchList) b.dispose();
    this.batchList.length = 0;
    this.batches.clear();
    this.traps.dispose();
    this.mounts.dispose();
    this.ghost.dispose();
    this.cache.dispose();
    this.group.removeFromParent();
    this.byId.clear();
    this.list.length = 0;
    this.joints.length = 0;
    this.jointPool.length = 0;
  }

  // ---- State ----

  private targetEra(b: Building): number {
    const e = b.fort?.era ?? b.era;
    if (e >= 1) return clampEra(e);
    return eraOfAge(this.world.playerStates[b.owner]?.age ?? 1);
  }

  private heightOf(b: Building, era: number, nation: NationId): number {
    const h = b.fort?.height ?? 0;
    if (h > 0) return h;
    const l = lookOf(nation, era);
    return b.type === 'tower' ? l.towerH : b.type === 'gate' ? l.gateH : l.wallH;
  }

  private create(b: Building, old: PieceState | undefined): PieceState {
    if (old !== undefined) {
      const i = this.list.indexOf(old);
      if (i >= 0) this.list.splice(i, 1);
      // A wall made a gate (or back) keeps its id: selection outlines refresh.
      if (old.b === b) this.removed = true;
    }
    const nation = this.deps.nationOf(b.owner, b);
    const era = this.targetEra(b);
    const type = b.type as PieceType;
    const s: PieceState = {
      b,
      id: b.id,
      type,
      owner: b.owner,
      nation,
      era,
      morph: -1,
      state: b.state,
      damage: damageOf(b),
      x: b.x,
      z: b.z,
      rot: b.rot,
      w: b.w > 0 ? b.w : BUILDINGS[b.type].w,
      d: b.d > 0 ? b.d : BUILDINGS[b.type].d,
      h: this.heightOf(b, era, nation),
      ring: b.fort?.ring ?? -1,
      shape: newShape(),
      bucket: towerBucket(era, b.fort?.weapon),
      mat: new Float32Array(16),
      nl: 1,
      nd: 1,
      nh: 1,
      place: newPlacement(),
      matDirty: true,
      stamp: 0,
      model: null,
      progress: clamp(b.progress / buildTimeOf(b), 0, 1),
      pop: 0,
      popAmp: 0,
      scaffold: 0,
      seen: 0,
      fog: FOG_LIVE,
      fogV: -1,
      gone: false,
    };
    this.byId.set(b.id, s);
    this.list.push(s);
    this.layoutDirty = true;
    this.updateFog(s);
    if (this.frames > 0 && s.fog === FOG_LIVE) this.deps.dust.burst(b.x, heightAt(this.world.map, b.x, b.z), b.z, b.rot, s.w, s.d, b.state === 'site' ? 6 : 10, 0.8);
    return s;
  }

  private step(s: PieceState, dt: number): void {
    const b = s.b;
    if (b.owner !== s.owner) {
      s.owner = b.owner;
      s.nation = this.deps.nationOf(b.owner, b);
      s.matDirty = true;
      this.layoutDirty = true;
    }
    const w = b.w > 0 ? b.w : s.w;
    const d = b.d > 0 ? b.d : s.d;
    const ring = b.fort?.ring ?? -1;
    if (b.x !== s.x || b.z !== s.z || b.rot !== s.rot || w !== s.w || d !== s.d || ring !== s.ring) {
      s.x = b.x;
      s.z = b.z;
      s.rot = b.rot;
      s.w = w;
      s.d = d;
      s.ring = ring;
      s.fogV = -1;
      this.layoutDirty = true;
    }
    // An upgrade's new height waits for the ripple, like its model (the old style keeps its height).
    const target = this.targetEra(b);
    if (target === s.era) this.setHeight(s, this.heightOf(b, s.era, s.nation));
    const dust = this.deps.dust;
    if (b.state !== s.state) {
      const y = s.place.y;
      if (b.state === 'done' && s.state === 'site') {
        dust.burst(s.x, y, s.z, s.rot, s.w, s.d, 8, 0.9);
        s.pop = POP_TIME;
        s.popAmp = POP_DONE;
      } else if (b.state === 'razed') {
        dust.burst(s.x, y, s.z, s.rot, s.w * 0.9, s.d * 0.9, 20, 1.5);
      }
      // A rebuilt foundation starts low (its old progress was the finished piece's).
      if (b.state === 'site') s.progress = clamp(b.progress / buildTimeOf(b), 0, 1);
      s.state = b.state;
    }
    const dmg = damageOf(b);
    if (dmg > s.damage && s.state === 'done' && this.frames > 0) dust.burst(s.x, s.place.y + s.h * 0.5, s.z, s.rot, s.w * 0.7, s.d * 0.7, 6, 0.9);
    s.damage = dmg;
    if (target !== s.era) {
      if (s.morph < 0) s.morph = this.frames === 0 ? 0 : Math.min(MORPH_MAX, s.shape.dist / MORPH_SPEED);
      s.morph -= dt;
      if (s.morph <= 0) {
        s.era = target;
        s.morph = -1;
        s.matDirty = true;
        s.stamp++;
        this.setHeight(s, this.heightOf(b, target, s.nation));
        if (this.frames > 0 && s.state === 'done') {
          s.pop = POP_TIME;
          s.popAmp = POP_ERA;
          s.scaffold = MORPH_SCAFFOLD;
          dust.burst(s.x, s.place.y, s.z, s.rot, s.w, s.d, 8, 1.0);
        }
      } else this.morphing++;
    } else s.morph = -1;
    if (s.type === 'tower') s.bucket = towerBucket(s.era, b.fort?.weapon, mountOf(this.world, b) !== null);
    this.tick(s, dt);
    const want = clamp(b.progress / buildTimeOf(b), 0, 1);
    s.progress += (want - s.progress) * Math.min(1, dt * PROGRESS_EASE);
  }

  /** Animation timers only (pieces drawn as last seen do not follow the sim). */
  private tick(s: PieceState, dt: number): void {
    if (s.pop > 0) s.pop = Math.max(0, s.pop - dt);
    if (s.scaffold > 0) s.scaffold = Math.max(0, s.scaffold - dt);
  }

  /** Refresh what the viewer sees of a piece (only when the vision version moved). */
  private updateFog(s: PieceState): void {
    const viewer = this.viewer;
    if (viewer < 0 || !this.hostile.fogged(viewer, s.b.owner)) {
      s.fog = FOG_LIVE;
      s.fogV = -1;
      return;
    }
    if (s.fogV === this.visionV) return;
    s.fogV = this.visionV;
    const v = this.world.vision;
    if (!v.buildingSeen(viewer, s.b)) s.fog = FOG_UNSEEN;
    else s.fog = footprintVisible(v, viewer, s.b.x, s.b.z, s.b.rot, s.w, s.d) ? FOG_LIVE : FOG_MEMORY;
  }

  /** A piece gone from the world stays drawn while the viewer has not looked at its place again. */
  private remembered(s: PieceState): boolean {
    const viewer = this.viewer;
    if (viewer < 0 || s.fog === FOG_UNSEEN || !this.hostile.fogged(viewer, s.owner)) return false;
    if (!s.gone || s.fogV !== this.visionV) {
      s.gone = true;
      s.fogV = this.visionV;
      s.fog = footprintVisible(this.world.vision, viewer, s.x, s.z, s.rot, s.w, s.d) ? FOG_LIVE : FOG_MEMORY;
    }
    return s.fog === FOG_MEMORY;
  }

  refreshGround(): void {
    this.layoutDirty = true;
    for (const s of this.list) s.stamp++;
  }

  /** A new height for a piece: its matrix and the joints beside it follow. */
  private setHeight(s: PieceState, h: number): void {
    if (h === s.h) return;
    s.h = h;
    s.matDirty = true;
    s.stamp++;
  }

  /**
   * Facings, wall ends and joints for every piece; marks all matrices for an update. Runs when pieces
   * come, go, move or change hands; an upgrade's era swap only refreshes the piece and its joints.
   */
  private relayout(): void {
    this.layoutDirty = false;
    const shapes = this.shapes;
    shapes.length = 0;
    for (const s of this.list) {
      const sh = s.shape;
      sh.type = s.type;
      sh.x = s.x;
      sh.z = s.z;
      sh.rot = s.rot;
      sh.w = s.w;
      sh.d = s.d;
      sh.h = s.h;
      sh.ring = s.ring;
      shapes.push(sh);
      s.matDirty = true;
    }
    const n = analyze(shapes, this.jointShapes);
    const joints = this.joints;
    joints.length = n;
    for (let i = 0; i < n; i++) {
      const js = this.jointShapes[i]!;
      const a = this.list[js.a]!;
      const b = this.list[js.b]!;
      let j = this.jointPool[i];
      if (j === undefined) {
        j = { a, b, x: 0, z: 0, rot: 0, t: 0, sa: -1, sb: -1, nation: a.nation, era: a.era, mat: new Float32Array(16), nl: 1, nd: 1, nh: 1, place: newPlacement(), model: null };
        this.jointPool[i] = j;
      }
      j.a = a;
      j.b = b;
      j.x = js.x;
      j.z = js.z;
      j.rot = js.rot;
      j.t = js.t;
      this.placeJoint(j);
      joints[i] = j;
    }
  }

  /** Style, height and matrix of a joint from its two walls (the finished one leads). */
  private placeJoint(j: JointState): void {
    const a = j.a;
    const b = j.b;
    const lead = a.state === 'done' || b.state !== 'done' ? a : b;
    j.nation = lead.nation;
    j.era = lead.era;
    // A pooled joint may hold another nation's model: never show that one while the new one waits.
    if (j.model !== null && j.model.nation !== j.nation) j.model = null;
    nominal('joint', lookOf(j.nation, j.era), 0, this.nom);
    j.nl = this.nom.len;
    j.nd = this.nom.dep;
    j.nh = this.nom.hgt;
    const t = drawDepth(j.t, this.nom.dep);
    placePiece(j.mat, 0, this.world.map, j.x, j.z, j.rot, this.nom, t, t, Math.max(a.h, b.h), false, 0, j.place);
    j.sa = a.stamp;
    j.sb = b.stamp;
  }

  private updateMatrix(s: PieceState): void {
    const sh = s.shape;
    const l = lookOf(s.nation, s.era);
    const wall = s.type === 'wall';
    const L = Math.max(0.5, s.w + (wall ? sh.e0 + sh.e1 : 0));
    if (s.type !== 'tower') s.bucket = bucketOf(L, s.type);
    nominal(s.type, l, s.bucket, this.nom);
    s.nl = this.nom.len;
    s.nd = this.nom.dep;
    s.nh = this.nom.hgt;
    const shift = wall ? (sh.e1 - sh.e0) / 2 : 0;
    const x = s.x + Math.cos(sh.drot) * shift;
    const z = s.z - Math.sin(sh.drot) * shift;
    const D = s.type === 'tower' ? s.d : drawDepth(s.d, this.nom.dep);
    placePiece(s.mat, 0, this.world.map, x, z, sh.drot, this.nom, L, D, s.h, s.type !== 'tower', s.type === 'gate' ? GATE_OVER : 0, s.place);
    s.matDirty = false;
  }

  // ---- Drawing ----

  /** The model for a key, building it within this frame's budget; null when it must wait. */
  private resolve(kind: PieceKind, nation: NationId, era: number, bucket: number, variant: Variant, cur: PieceModel | null): PieceModel | null {
    const key = pieceKey(kind, nation, era, bucket, variant);
    if (cur !== null && cur.key === key) return cur;
    const m = this.cache.peek(key);
    if (m) return m;
    if (this.shown) {
      if (this.builds === 0) this.buildFrom = performance.now();
      else if (performance.now() - this.buildFrom >= this.buildMs) return null;
    }
    this.builds++;
    return this.cache.get(kind, nation, era, bucket, variant);
  }

  /**
   * While upgrades ripple out, build the waiting pieces' next models (with scaffolding, and their
   * joints) from what is left of this frame's budget, so most swaps find their model ready.
   */
  private prefetch(): void {
    const list = this.list;
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      if (s.morph <= 0) continue;
      const era = this.targetEra(s.b);
      if (this.resolve(s.type, s.nation, era, s.bucket, s.state === 'razed' ? Variant.Ruin : Variant.Site, null) === null) return;
      if (s.type === 'wall' && this.resolve('joint', s.nation, era, 0, Variant.Whole, null) === null) return;
    }
  }

  /**
   * The instance matrix `mat` (made for a model of nominal size nl x nd x nh) refitted to model m when
   * m was built at another size: a model kept from the old era or length while the new one waits.
   */
  private fit(mat: Float32Array, nl: number, nd: number, nh: number, m: PieceModel): Float32Array {
    if (m.len === nl && m.dep === nd && m.hgt === nh) return mat;
    const o = this.refitMat;
    const kx = nl / m.len;
    const ky = nh / m.hgt;
    const kz = nd / m.dep;
    for (let j = 0; j < 4; j++) {
      o[j] = mat[j]! * kx;
      o[4 + j] = mat[4 + j]! * ky;
      o[8 + j] = mat[8 + j]! * kz;
      o[12 + j] = mat[12 + j]!;
    }
    return o;
  }

  private variantOf(s: PieceState): Variant {
    if (s.state === 'site') return Variant.Site;
    if (s.state === 'razed') return Variant.Ruin;
    if (s.scaffold > 0) return Variant.Site;
    return s.damage === 2 ? Variant.Broken : s.damage === 1 ? Variant.Cracked : Variant.Whole;
  }

  private drawPiece(s: PieceState): void {
    const want = this.resolve(s.type, s.nation, s.era, s.bucket, this.variantOf(s), s.model);
    if (want) s.model = want;
    // Waiting for its model: keep the last one only while it is still a true look of the piece.
    else if (s.model !== null && !standsIn(s, s.model)) s.model = null;
    const model = s.model;
    if (!model) return;
    const c = this.deps.colorOf(s.owner);
    const k = s.pop > 0 ? 1 + s.popAmp * Math.sin(Math.PI * (1 - s.pop / POP_TIME)) : 1;
    const clip = s.state === 'site' ? 0.1 + (model.top - 0.1) * s.progress : fireClipOf(this.deps.world, s.id);
    this.batch(model).addMatrix(this.fit(s.mat, s.nl, s.nd, s.nh, model), k, c.r, c.g, c.b, clip);
    this.drawnPieces++;
  }

  /** Strategic zoom: each piece as a thin wall line (towers a square) in the owner's colour. */
  private drawLine(s: PieceState): void {
    const c = this.deps.colorOf(s.owner);
    let r = c.r * 0.72;
    let g = c.g * 0.72;
    let b = c.b * 0.72;
    const tower = s.type === 'tower';
    const t = tower ? Math.max(s.w, s.d) * 0.9 : clamp(s.d * 0.6, 1.6, 2.6);
    const L = tower ? t : s.w + (s.type === 'wall' ? s.shape.e0 + s.shape.e1 : 0) + t;
    let h = tower ? LINE_TOWER : s.type === 'gate' ? LINE_GATE : LINE_WALL;
    if (s.state === 'site') {
      h *= 0.25 + 0.75 * s.progress;
      r = r * 0.6 + 0.4;
      g = g * 0.6 + 0.4;
      b = b * 0.6 + 0.4;
    } else if (s.state === 'razed') {
      h = 0.4;
      r = 0.25;
      g = 0.24;
      b = 0.22;
    }
    const p = s.place;
    const dr = s.shape.drot;
    this.deps.blocks.add(p.cx, p.y + PAD_Y - 0.3, p.cz, Math.cos(dr), Math.sin(dr), L, t, h + 0.3, r, g, b, tower ? 0 : (p.dy * L) / Math.max(0.5, L - t));
  }

  private batch(model: PieceModel): ModelBatch {
    let b = this.batches.get(model.key);
    if (!b) {
      const site = model.variant === Variant.Site;
      const m = this.deps.materials;
      b = new ModelBatch(this.group, model.geometry, site ? m.site : m.main, m.depth, `forts:${model.geometry.name}`, model.kind === 'wall' ? 16 : 4);
      this.batches.set(model.key, b);
      this.batchList.push(b);
    }
    return b;
  }

  /**
   * Where a mounted engine stands: the middle of a tower's deck, wall platform or fort. False when the
   * viewer should not see it now (unseen or out of sight for a hostile viewer, razed, hidden).
   */
  private deck(b: Building, out: Anchor): boolean {
    if (isPieceType(b.type)) {
      const s = this.byId.get(b.id);
      if (s === undefined || s.state !== 'done' || s.fog !== FOG_LIVE || (b.concealed && this.viewer >= 0 && this.hostile.fogged(this.viewer, b.owner))) return false;
      if (s.matDirty) this.updateMatrix(s);
      const m = s.model;
      // A newly opened deck can still be waiting on the model budget.
      if (!m || m.variant === Variant.Ruin || (s.type === 'tower' && m.bucket !== s.bucket)) return false;
      const k = s.pop > 0 ? 1 + s.popAmp * Math.sin(Math.PI * (1 - s.pop / POP_TIME)) : 1;
      const h = s.type === 'wall' ? s.h : m.deck * s.mat[5]! * s.nh / m.hgt;
      out.x = b.x;
      out.z = b.z;
      out.y = s.place.y + h * k;
      // Wall models extend into their neighbours. Follow the slope back to the actual midpoint.
      if (s.type === 'wall') out.y += s.place.dy * (s.shape.e0 - s.shape.e1) / (2 * Math.max(0.5, s.w + s.shape.e0 + s.shape.e1));
      out.rot = s.shape.drot;
      return true;
    }
    const viewer = this.viewer;
    if (viewer >= 0 && this.hostile.fogged(viewer, b.owner)) {
      if (b.concealed) return false;
      const v = this.world.vision;
      if (!v.buildingSeen(viewer, b) || !footprintVisible(v, viewer, b.x, b.z, b.rot, b.w, b.d)) return false;
    }
    out.x = b.x;
    out.z = b.z;
    out.y = heightAt(this.world.map, b.x, b.z) + structureTop(b);
    out.rot = b.rot;
    return true;
  }

  /** Where a host's traps stand (deck top, or the ground in front for 'front'). */
  private anchor(host: number, mount: TrapMount, out: Anchor): boolean {
    const s = this.byId.get(host);
    if (s === undefined || s.state === 'razed') return false;
    if (s.matDirty) this.updateMatrix(s);
    const dr = s.shape.drot;
    const fx = Math.sin(dr);
    const fz = Math.cos(dr);
    out.rot = dr;
    if (mount === 'front') {
      // In front of the gate as drawn (an upgraded gate may be drawn deeper than its footprint).
      const off = (Math.hypot(s.mat[8]!, s.mat[10]!) * s.nd) / 2 + 1.6;
      out.x = s.place.cx + fx * off;
      out.z = s.place.cz + fz * off;
      out.y = heightAt(this.world.map, out.x, out.z);
      return true;
    }
    // Deck and outer edge in the drawn model's own space (it may be one kept at another size).
    const m = s.model;
    const sy = s.mat[5]! * (m ? s.nh / m.hgt : 1);
    const sz = Math.hypot(s.mat[8]!, s.mat[10]!) * (m ? s.nd / m.dep : 1);
    const deck = m ? m.deck : s.nh * 0.8;
    const outer = m ? m.outer : 0;
    out.x = s.place.cx + fx * outer * sz;
    out.z = s.place.cz + fz * outer * sz;
    out.y = s.place.y + deck * sy;
    return true;
  }
}

/** True when (x, z) lies on a piece's footprint. */
function onFootprint(s: { x: number; z: number; rot: number; w: number; d: number }, x: number, z: number): boolean {
  const c = Math.cos(s.rot);
  const n = Math.sin(s.rot);
  const dx = x - s.x;
  const dz = z - s.z;
  return Math.abs(dx * c - dz * n) <= s.w / 2 + 0.5 && Math.abs(dx * n + dz * c) <= s.d / 2 + 0.5;
}

/**
 * True when model `m` may stand in for piece `s` while its wanted model is built: the same nation, and
 * a ruin only for a razed piece (a rebuilt foundation shows no rubble, a razed wall no standing wall).
 */
function standsIn(s: PieceState, m: PieceModel): boolean {
  return m.nation === s.nation && (m.variant === Variant.Ruin) === (s.state === 'razed');
}

/** Damage level from a building's integrity share. */
function damageOf(b: Building): Damage {
  const f = b.maxIntegrity > 0 ? b.integrity / b.maxIntegrity : 1;
  return f < BROKEN ? 2 : f < CRACKED ? 1 : 0;
}

/** Worker-seconds a piece takes (its Fortify plan's), or its type's. */
function buildTimeOf(b: Building): number {
  const t = b.fort?.buildTime ?? 0;
  return t > 0 ? t : Math.max(1e-6, BUILDINGS[b.type].buildTime || 1);
}
