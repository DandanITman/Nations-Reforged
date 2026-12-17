import { viewerOf } from '../../game/viewer';
// Field defenses (docs/TECH.md section 24.7): stakes, shield walls, palisades, pavises, gabions and the
// later kinds, drawn as rows of low poly pieces (pieces.ts) with one instanced draw per piece model in
// use, so 120 works cost a handful of draws. Each work keeps its pieces' matrices and only poses them
// again when what the viewer sees of it changes:
//   - build progress: parts rise out of the ground one after another along the line,
//   - damage: below half integrity parts lean and some fall over or slump, leaving gaps,
//   - razed: the parts lie scattered with splinters and clods, then sink away after WRECK_HOLD,
//   - fog of war: other players' works show once seen, as last seen (TECH 24.5),
//   - strategic zoom: pennants fade first, then the works (dithered), then they are hidden.
// Instances are rewritten only when a work changed, a work entered or left the camera's view or the
// fade crossed zero.

import * as THREE from 'three';
import { FIELDWORKS } from '../../data/fieldworks';
import type { NationId } from '../../data/nations';
import { NEUTRAL_COLOR } from '../../data/players';
import { allied } from '../../sim/cities/sides';
import { heightAt } from '../../sim/map/heightfield';
import type { Fieldwork, SimEvent } from '../../sim/types';
import type { World } from '../../sim/World';
import { ModelBatch, NO_CLIP } from '../buildings/Batch';
import { footprintVisible } from '../buildings/fog';
import { createBuildingMaterials, createUniforms, type BuildingMaterials, type BuildingUniforms } from '../buildings/material';
import { rng } from '../forts/kit/geom';
import { layoutFieldwork, Role, type PieceSpec } from './layout';
import { buildPiece, type PieceModel } from './pieces';

/** How far the strategic map tint goes (same as the terrain and buildings). */
const STRATEGIC_TINT_MAX = 0.75;
/** Strategic zoom fades: pennants over the first range, the works over the second (dithered). */
const PROP_FADE0 = 0.15;
const PROP_FADE1 = 0.4;
const CORE_FADE0 = 0.25;
const CORE_FADE1 = 0.55;
/** Displayed build progress eases toward the sim's at this rate (1/s). */
const PROGRESS_EASE = 6;
/** Share of the build each part takes to rise out of the ground. */
const RISE = 0.3;
/** Below this share of integrity parts lean, and more and more of them fall. */
const DAMAGE_AT = 0.5;
/** At no integrity left this share of the parts has fallen (the gaps). */
const GAP_MAX = 0.45;
/** Razed works lie as scattered bits this long (sim s), then sink WRECK_DEPTH (m) over WRECK_SINK (sim s). */
export const WRECK_HOLD = 45;
const WRECK_SINK = 5;
const WRECK_DEPTH = 0.8;
/** Share of the parts left lying on a razed work (the rest broke up). */
const WRECK_KEEP = 0.65;
/** Lean of a fallen part, just short of flat (rad). */
const LIE = 1.47;
/** Culling sphere margin for tall, leaning and scattered parts (m). */
const CULL_MARGIN = 2.8;

/** What a part shows: hidden (not built, broken up), standing, leaning or fallen. */
export const PieceState = { Hidden: 0, Standing: 1, Leaning: 2, Fallen: 3 } as const;
export type PieceState = (typeof PieceState)[keyof typeof PieceState];

interface Piece {
  readonly spec: PieceSpec;
  readonly model: PieceModel;
  readonly batch: ModelBatch;
  /** World base point and the ground height there. */
  readonly wx: number;
  readonly wz: number;
  readonly gy: number;
  /** Ground slope under a Ground piece: lean and roll that lay it on the terrain. */
  readonly slopeP: number;
  readonly slopeR: number;
  /** Damage order (0 to 1, lowest falls first), tilt directions and the fall direction (+1 forward, -1 back). */
  readonly rank: number;
  readonly tiltP: number;
  readonly tiltR: number;
  readonly fallDir: number;
  /** Razed: scatter offset in the work's frame, extra turn, and whether the part is left lying. */
  readonly ox: number;
  readonly oz: number;
  readonly oyaw: number;
  readonly keep: boolean;
  /** Instance matrix (column major), rewritten when the work is posed. */
  readonly m: Float32Array;
  state: PieceState;
}

interface Work {
  readonly id: number;
  /** The sim's object while it is in the world; null once it left (a wreck or a last-seen ghost). */
  f: Fieldwork | null;
  readonly kind: Fieldwork['kind'];
  owner: number;
  readonly x: number;
  readonly z: number;
  readonly rot: number;
  /** Footprint size (the sight test samples its rim, like buildings). */
  readonly w: number;
  readonly d: number;
  readonly cy: number;
  readonly radius: number;
  readonly pieces: Piece[];
  r: number;
  g: number;
  b: number;
  /** What the viewer last saw: state, build share (0 to 1) and integrity share. */
  state: Fieldwork['state'];
  target: number;
  health: number;
  /** Build share drawn (eases toward target). */
  shown: number;
  /** The viewer has seen it (or it is theirs or an ally's). */
  seen: boolean;
  /** Drawn for the viewer this frame. */
  drawable: boolean;
  /** Its culling sphere is in the camera's view (as of the last cull). */
  inView: boolean;
  /** The viewer's eyes are on the spot, as of vision version `sightVer` (checked again when it moves). */
  inSight: boolean;
  sightVer: number;
  /** The viewer watched it last frame: a work coming (back) into sight shows what it is now at once. */
  watched: boolean;
  /** Sim seconds since it was razed in sight, or -1 (a paused game keeps the wreck). */
  wreck: number;
  /** A fieldworkRazed event named it. */
  razedEvent: boolean;
  dirty: boolean;
  pass: number;
}

/** Test and debug view of one work. */
export interface FieldworkInfo {
  pieces: number;
  standing: number;
  leaning: number;
  fallen: number;
  hidden: number;
  shownProgress: number;
  wreck: number;
  drawable: boolean;
}

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Share of a work built (1 once done; a razed site keeps what was built, so its wreck holds only that). */
function progressOf(f: Fieldwork): number {
  return f.state === 'done' ? 1 : clamp01(f.progress / Math.max(1e-6, FIELDWORKS[f.kind].buildTime));
}

/**
 * Integrity share as drawn: whole above DAMAGE_AT (nothing shows), else in steps of 2 percent so a long
 * fight does not pose the work every tick. A site's integrity may grow with its progress, so its damage
 * counts against what is built so far.
 */
function healthOf(f: Fieldwork, built: number): number {
  const h = clamp01(f.integrity / Math.max(1e-6, f.maxIntegrity * (f.state === 'site' ? Math.max(0.05, built) : 1)));
  return h >= DAMAGE_AT ? 1 : Math.round(h * 50) / 50;
}

/**
 * Instance matrix: scale (sx, sy, sz), then roll about z, lean about x, turn about y, then move to
 * (x, y, z). Column major into `m`.
 */
export function compose(m: Float32Array, x: number, y: number, z: number, yaw: number, pitch: number, roll: number, sx: number, sy: number, sz: number): void {
  const ca = Math.cos(yaw);
  const sa = Math.sin(yaw);
  const cb = Math.cos(pitch);
  const sb = Math.sin(pitch);
  const cc = Math.cos(roll);
  const sc = Math.sin(roll);
  m[0] = (ca * cc + sa * sb * sc) * sx;
  m[1] = cb * sc * sx;
  m[2] = (-sa * cc + ca * sb * sc) * sx;
  m[3] = 0;
  m[4] = (-ca * sc + sa * sb * cc) * sy;
  m[5] = cb * cc * sy;
  m[6] = (sa * sc + ca * sb * cc) * sy;
  m[7] = 0;
  m[8] = sa * cb * sz;
  m[9] = -sb * sz;
  m[10] = ca * cb * sz;
  m[11] = 0;
  m[12] = x;
  m[13] = y;
  m[14] = z;
  m[15] = 1;
}

export class FieldworkRenderer {
  private readonly world: World;
  private readonly group = new THREE.Group();
  private readonly uniforms: BuildingUniforms = createUniforms();
  private readonly materials: BuildingMaterials;
  private readonly models = new Map<string, PieceModel>();
  private readonly batchByKey = new Map<string, ModelBatch>();
  private readonly batches: ModelBatch[] = [];
  private readonly byId = new Map<number, Work>();
  private readonly list: Work[] = [];
  private readonly ownerNation: NationId[] = [];
  private readonly ownerColor: number[] = [];
  private readonly color = new THREE.Color();
  private readonly frustum = new THREE.Frustum();
  private readonly projScreen = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  /** Camera matrices of the last rebuild (moved cameras rebuild the instance lists). */
  private readonly lastView = new Float64Array(32);
  private readonly onEvent = (e: SimEvent): void => {
    if (e.kind !== 'fieldworkRazed') return;
    const w = this.byId.get(e.fieldwork);
    if (w !== undefined) w.razedEvent = true;
  };
  private viewer: number;
  /** The viewer's vision version this frame (sight checks are redone only when it moves). */
  private visionVer = 0;
  private lastSeq: number;
  /** Sim time at the last sync and the sim seconds since (wrecks age in sim time). */
  private simTime: number;
  private simDt = 0;
  private pass = 0;
  private time = 0;
  private lastShow = false;
  private listChanged = true;
  /** Works and parts drawn at the last rebuild, and records and batches created so far (tests). */
  drawnWorks = 0;
  drawnPieces = 0;
  created = 0;
  /** Works posed in the last sync (only changed works are), and instance list rebuilds so far. */
  posed = 0;
  rebuilt = 0;

  constructor(scene: THREE.Scene, world: World) {
    this.world = world;
    this.group.name = 'fieldworks';
    scene.add(this.group);
    this.materials = createBuildingMaterials(this.uniforms);
    for (const p of world.players) {
      this.ownerNation[p.id] = p.nation;
      this.ownerColor[p.id] = p.color;
    }
    this.viewer = viewerOf(world, -1);
    this.lastSeq = world.events.lastSeq;
    this.simTime = world.time;
  }

  /** Whose eyes the works are drawn for: other players' works show once seen (-1 sees everything). */
  setViewer(player: number): void {
    this.viewer = player;
    for (const w of this.list) {
      w.seen = false;
      w.watched = false;
      w.sightVer = -1;
    }
    this.listChanged = true;
  }

  sync(alpha: number, dt: number, camera: THREE.Camera, strategicT: number): void {
    void alpha;
    this.time += dt;
    const now = this.world.time;
    this.simDt = now > this.simTime ? now - this.simTime : 0;
    this.simTime = now;
    const st = clamp01(strategicT);
    const u = this.uniforms;
    u.uTime.value = this.time;
    u.uPropFade.value = 1 - smoothstep(PROP_FADE0, PROP_FADE1, st);
    u.uCoreFade.value = 1 - smoothstep(CORE_FADE0, CORE_FADE1, st);
    u.uStrategic.value = st * STRATEGIC_TINT_MAX;
    const show = u.uCoreFade.value > 0;

    this.lastSeq = this.world.events.forEachSince(this.lastSeq, this.onEvent);
    this.visionVer = this.viewer >= 0 ? this.world.vision.version(this.viewer) : 0;
    const pass = ++this.pass;
    const works = this.world.fieldworks;
    for (let i = 0; i < works.length; i++) {
      const f = works[i]!;
      let w = this.byId.get(f.id);
      if (w === undefined || w.f !== f) w = this.create(f, w);
      w.pass = pass;
      this.observe(w, f, dt);
    }
    const list = this.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const w = list[i]!;
      if (w.pass === pass) continue;
      if (this.depart(w, dt)) continue;
      this.byId.delete(w.id);
      list[i] = list[list.length - 1]!;
      list.pop();
      this.listChanged = true;
    }

    let dirty = this.listChanged;
    this.posed = 0;
    for (let i = 0; i < list.length; i++) {
      const w = list[i]!;
      if (!w.dirty) continue;
      this.pose(w);
      w.dirty = false;
      this.posed++;
      dirty = true;
    }
    camera.updateMatrixWorld();
    // Instances are in world space: a moving camera needs new lists only when a work enters or leaves
    // the view (new and changed works cull with it, through listChanged).
    if ((this.viewChanged(camera) || this.listChanged) && this.cull(camera)) dirty = true;
    if (show !== this.lastShow) dirty = true;
    if (!dirty) return;
    this.lastShow = show;
    this.listChanged = false;
    this.rebuild(show);
  }

  /** Visible instanced draws (each also draws once per shadow-casting light). */
  get drawCalls(): number {
    let n = 0;
    for (const b of this.batches) if (b.mesh.visible) n++;
    return n;
  }

  /** Piece models built so far. */
  get modelsBuilt(): number {
    return this.models.size;
  }

  /** Test and debug view of a work (undefined when it is not tracked). */
  info(id: number): FieldworkInfo | undefined {
    const w = this.byId.get(id);
    if (w === undefined) return undefined;
    const out: FieldworkInfo = { pieces: 0, standing: 0, leaning: 0, fallen: 0, hidden: 0, shownProgress: w.shown, wreck: w.wreck, drawable: w.drawable };
    for (const p of w.pieces) {
      if (p.spec.role !== Role.Part) continue;
      out.pieces++;
      if (p.state === PieceState.Standing) out.standing++;
      else if (p.state === PieceState.Leaning) out.leaning++;
      else if (p.state === PieceState.Fallen) out.fallen++;
      else out.hidden++;
    }
    return out;
  }

  dispose(): void {
    for (const b of this.batches) b.dispose();
    this.batches.length = 0;
    this.batchByKey.clear();
    for (const m of this.models.values()) m.geometry.dispose();
    this.models.clear();
    this.materials.main.dispose();
    this.materials.site.dispose();
    this.materials.depth.dispose();
    this.group.parent?.remove(this.group);
    this.byId.clear();
    this.list.length = 0;
  }

  // ---- Works ----

  private create(f: Fieldwork, old: Work | undefined): Work {
    if (old !== undefined) {
      const i = this.list.indexOf(old);
      if (i >= 0) this.list.splice(i, 1);
    }
    const map = this.world.map;
    const nation = this.ownerNation[f.owner] ?? 'england';
    const c = Math.cos(f.rot);
    const s = Math.sin(f.rot);
    const specs = layoutFieldwork(f.kind, nation, f.w, f.d, f.id);
    const r = rng(f.id * 104729 + 7);
    // Damage order: the parts' ranks spread evenly over 0 to 1 in a shuffled order, so the share that
    // leans and falls follows the damage even on a work of a few parts.
    let parts = 0;
    for (const sp of specs) if (sp.role === Role.Part) parts++;
    const order: number[] = [];
    for (let i = 0; i < parts; i++) order.push(i);
    for (let i = parts - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = order[i]!;
      order[i] = order[j]!;
      order[j] = t;
    }
    let part = 0;
    const pieces: Piece[] = [];
    let cy = 0;
    for (const sp of specs) {
      const wx = f.x + c * sp.lx + s * sp.lz;
      const wz = f.z - s * sp.lx + c * sp.lz;
      let gy = heightAt(map, wx, wz);
      let slopeP = 0;
      let slopeR = 0;
      if (sp.role === Role.Ground) {
        // Lay the dug earth on the terrain: a plane through the footprint corners.
        const hx = f.w / 2;
        const hz = f.d / 2;
        const at = (lx: number, lz: number): number => heightAt(map, f.x + c * lx + s * lz, f.z - s * lx + c * lz);
        const a = at(-hx, -hz);
        const b = at(hx, -hz);
        const cc = at(hx, hz);
        const d = at(-hx, hz);
        gy = Math.max((a + b + cc + d) / 4, gy - 0.05);
        slopeR = Math.atan((b + cc - a - d) / (2 * Math.max(0.5, f.w)));
        slopeP = -Math.atan((cc + d - a - b) / (2 * Math.max(0.5, f.d)));
        cy = gy;
      }
      const model = this.model(sp.key);
      pieces.push({
        spec: sp,
        model,
        batch: this.batch(sp.key, model),
        wx,
        wz,
        gy,
        slopeP,
        slopeR,
        rank: sp.role === Role.Part ? (order[part++]! + 0.5) / parts : 1,
        // Most parts are pushed back, away from the enemy.
        tiltP: r() < 0.75 ? -1 : 1,
        tiltR: r() * 2 - 1,
        fallDir: sp.key === 'stake' || sp.key === 'hedgehog' ? (r() < 0.5 ? -1 : 1) : -1,
        ox: (r() - 0.5) * 1.0,
        oz: (r() - 0.5) * 0.9,
        oyaw: (r() - 0.5) * 1.4,
        keep: r() < WRECK_KEEP,
        m: new Float32Array(16),
        state: PieceState.Hidden,
      });
    }
    const target = progressOf(f);
    const w: Work = {
      id: f.id,
      f,
      kind: f.kind,
      owner: f.owner,
      x: f.x,
      z: f.z,
      rot: f.rot,
      w: f.w,
      d: f.d,
      cy: cy + 0.8,
      radius: 0.5 * Math.hypot(f.w, f.d) + CULL_MARGIN,
      pieces,
      r: 1,
      g: 1,
      b: 1,
      state: f.state,
      target,
      health: healthOf(f, target),
      shown: target,
      seen: false,
      drawable: false,
      inView: false,
      inSight: false,
      sightVer: -1,
      watched: false,
      wreck: -1,
      razedEvent: false,
      dirty: true,
      pass: 0,
    };
    this.recolor(w);
    this.byId.set(f.id, w);
    this.list.push(w);
    this.listChanged = true;
    this.created++;
    return w;
  }

  /** Read what the viewer sees of a work in the world; ease its progress and age its wreck. */
  private observe(w: Work, f: Fieldwork, dt: number): void {
    const friendly = this.friendly(f.owner);
    const watching = friendly || this.inSight(w);
    if (watching) {
      if (!w.seen) {
        w.seen = true;
        this.listChanged = true;
      }
      if (f.owner !== w.owner) {
        w.owner = f.owner;
        this.recolor(w);
        this.listChanged = true;
      }
      const frac = progressOf(f);
      const health = healthOf(f, frac);
      if (f.state !== w.state || frac !== w.target || health !== w.health) {
        w.state = f.state;
        w.target = frac;
        w.health = health;
        w.dirty = true;
      }
      // Coming (back) into sight: show the work as it is now, not a replay of its building.
      if (!w.watched && w.wreck < 0 && w.shown !== w.target) {
        w.shown = w.target;
        w.dirty = true;
      }
      if ((w.state === 'razed' || w.razedEvent) && w.wreck < 0) {
        w.wreck = 0;
        w.dirty = true;
      } else if (w.state !== 'razed' && !w.razedEvent && w.wreck >= 0) {
        // Rebuilt where it lay.
        w.wreck = -1;
        w.dirty = true;
      }
    }
    w.watched = watching;
    const alive = this.ease(w, dt);
    const drawable = (friendly || w.seen) && alive;
    if (drawable !== w.drawable) {
      w.drawable = drawable;
      this.listChanged = true;
    }
  }

  /**
   * A work that left the world: razed in sight it lies as a wreck until it sinks away; out of sight the
   * viewer keeps the last seen work until he sees the spot again. False when it is gone for good.
   */
  private depart(w: Work, dt: number): boolean {
    const friendly = this.friendly(w.owner);
    const inSight = friendly || this.inSight(w);
    if (w.f !== null) {
      w.f = null;
      if ((w.razedEvent || w.state === 'razed') && inSight && w.wreck < 0) {
        w.wreck = 0;
        w.state = 'razed';
        w.seen = true;
        w.dirty = true;
        if (!w.drawable) {
          w.drawable = true;
          this.listChanged = true;
        }
      }
    }
    if (w.wreck >= 0) return this.ease(w, dt);
    // Removed in sight (dismantled, or never seen): gone. Out of sight: kept as last seen.
    return w.seen && !inSight;
  }

  /** Ease the drawn progress (real time) and age a wreck (sim time). False when a wreck has sunk away. */
  private ease(w: Work, dt: number): boolean {
    if (w.wreck >= 0) {
      w.wreck += this.simDt;
      if (w.wreck > WRECK_HOLD) w.dirty = true;
      return w.wreck <= WRECK_HOLD + WRECK_SINK;
    }
    if (w.shown !== w.target) {
      if (w.target < w.shown) w.shown = w.target;
      else {
        w.shown += (w.target - w.shown) * Math.min(1, dt * PROGRESS_EASE);
        if (w.target - w.shown < 0.003) w.shown = w.target;
      }
      w.dirty = true;
    }
    return true;
  }

  private friendly(owner: number): boolean {
    return this.viewer < 0 || allied(this.world, owner, this.viewer);
  }

  /**
   * The viewer sees any part of the work's footprint now: its middle or a point on its rim, as for
   * buildings (asked of the vision grid only when its version moved).
   */
  private inSight(w: Work): boolean {
    if (w.sightVer !== this.visionVer) {
      w.inSight = footprintVisible(this.world.vision, this.viewer, w.x, w.z, w.rot, w.w, w.d);
      w.sightVer = this.visionVer;
    }
    return w.inSight;
  }

  private recolor(w: Work): void {
    const c = this.color.setHex(this.ownerColor[w.owner] ?? NEUTRAL_COLOR);
    w.r = c.r;
    w.g = c.g;
    w.b = c.b;
  }

  // ---- Posing ----

  /** Recompute every piece's state and matrix from the work's displayed progress, damage and wreck age. */
  private pose(w: Work): void {
    const p = w.shown;
    const razed = w.wreck >= 0;
    const sink = razed ? clamp01((w.wreck - WRECK_HOLD) / WRECK_SINK) * WRECK_DEPTH : 0;
    const k = w.health < DAMAGE_AT && !razed ? (DAMAGE_AT - w.health) / DAMAGE_AT : 0;
    const rot = w.rot;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    for (const pc of w.pieces) {
      const sp = pc.spec;
      const m = pc.m;
      switch (sp.role) {
        case Role.Ground:
          pc.state = PieceState.Standing;
          compose(m, pc.wx, pc.gy - sink, pc.wz, rot, pc.slopeP, pc.slopeR, sp.sx, sp.sy, sp.sz);
          continue;
        case Role.Flag:
          pc.state = razed ? PieceState.Hidden : PieceState.Standing;
          compose(m, pc.wx, pc.gy, pc.wz, rot + sp.yaw, sp.pitch, sp.roll, sp.sx, sp.sy, sp.sz);
          continue;
        case Role.Bits:
          pc.state = razed ? PieceState.Standing : PieceState.Hidden;
          compose(m, pc.wx, pc.gy - sink, pc.wz, rot + sp.yaw, 0, 0, sp.sx, sp.sy, sp.sz);
          continue;
      }
      const model = pc.model;
      if (razed) {
        if (!pc.keep || sp.order * (1 - RISE) >= p) {
          pc.state = PieceState.Hidden;
          continue;
        }
        // Lying where it fell, scattered a little round its spot.
        pc.state = PieceState.Fallen;
        const x = pc.wx + c * pc.ox + s * pc.oz;
        const z = pc.wz - s * pc.ox + c * pc.oz;
        // Long parts broke: what lies there is the stump end.
        const broken = model.max.y * sp.sy > 1.2 ? 0.55 : 1;
        if (model.fall === 'topple') compose(m, x, pc.gy + model.lie - sink, z, rot + sp.yaw + pc.oyaw, pc.fallDir * LIE, sp.roll, sp.sx, sp.sy * broken, sp.sz);
        else compose(m, x, pc.gy - sink, z, rot + sp.yaw + pc.oyaw * 0.3, 0, pc.tiltR * 0.08, sp.sx * 1.1, sp.sy * 0.28, sp.sz * 1.2);
        continue;
      }
      // Rising out of the ground as the work is built, the parts one after another.
      const t = clamp01((p - Math.max(0, sp.order) * (1 - RISE)) / RISE);
      if (t <= 0) {
        pc.state = PieceState.Hidden;
        continue;
      }
      const e = 1 - (1 - t) * (1 - t);
      const dy = -(1 - e) * (model.max.y * sp.sy + 0.06);
      if (k > 0 && pc.rank < GAP_MAX * k) {
        // A gap: the part has fallen over (or slumped into a heap).
        pc.state = PieceState.Fallen;
        if (model.fall === 'topple') compose(m, pc.wx, pc.gy + model.lie + dy, pc.wz, rot + sp.yaw, pc.fallDir * LIE, sp.roll, sp.sx, sp.sy, sp.sz);
        else compose(m, pc.wx, pc.gy + dy, pc.wz, rot + sp.yaw, 0, pc.tiltR * 0.06, sp.sx * 1.08, sp.sy * 0.3, sp.sz * 1.18);
        continue;
      }
      if (k > 0 && pc.rank < 0.25 + 0.6 * k) {
        // Knocked askew: leaning parts, sagging earth.
        pc.state = PieceState.Leaning;
        if (model.fall === 'topple') compose(m, pc.wx, pc.gy + dy, pc.wz, rot + sp.yaw, sp.pitch + pc.tiltP * (0.12 + 0.3 * k), sp.roll + pc.tiltR * (0.04 + 0.12 * k), sp.sx, sp.sy, sp.sz);
        else compose(m, pc.wx, pc.gy + dy, pc.wz, rot + sp.yaw, sp.pitch + pc.tiltP * 0.05 * k, sp.roll + pc.tiltR * 0.1 * k, sp.sx, sp.sy * (0.85 - 0.25 * k), sp.sz * (1 + 0.1 * k));
        continue;
      }
      pc.state = PieceState.Standing;
      compose(m, pc.wx, pc.gy + dy, pc.wz, rot + sp.yaw, sp.pitch, sp.roll, sp.sx, sp.sy, sp.sz);
    }
  }

  // ---- Drawing ----

  private viewChanged(camera: THREE.Camera): boolean {
    const a = camera.matrixWorld.elements;
    const b = camera.projectionMatrix.elements;
    const v = this.lastView;
    let changed = false;
    for (let i = 0; i < 16; i++) {
      if (v[i] !== a[i]) {
        v[i] = a[i]!;
        changed = true;
      }
      if (v[16 + i] !== b[i]) {
        v[16 + i] = b[i]!;
        changed = true;
      }
    }
    return changed;
  }

  /** Cull every work against the camera's view. True when a drawn work entered or left it. */
  private cull(camera: THREE.Camera): boolean {
    this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen);
    const list = this.list;
    let changed = false;
    for (let i = 0; i < list.length; i++) {
      const w = list[i]!;
      this.sphere.center.set(w.x, w.cy, w.z);
      this.sphere.radius = w.radius;
      const v = this.frustum.intersectsSphere(this.sphere);
      if (v === w.inView) continue;
      w.inView = v;
      if (w.drawable) changed = true;
    }
    return changed;
  }

  private rebuild(show: boolean): void {
    const batches = this.batches;
    for (let i = 0; i < batches.length; i++) batches[i]!.count = 0;
    this.rebuilt++;
    this.drawnWorks = 0;
    this.drawnPieces = 0;
    if (show) {
      const list = this.list;
      for (let i = 0; i < list.length; i++) {
        const w = list[i]!;
        if (!w.drawable || !w.inView) continue;
        this.drawnWorks++;
        const pieces = w.pieces;
        for (let j = 0; j < pieces.length; j++) {
          const pc = pieces[j]!;
          if (pc.state === PieceState.Hidden) continue;
          pc.batch.addMatrix(pc.m, 1, w.r, w.g, w.b, NO_CLIP);
          this.drawnPieces++;
        }
      }
    }
    for (let i = 0; i < batches.length; i++) batches[i]!.commit();
  }

  private model(key: string): PieceModel {
    let m = this.models.get(key);
    if (m === undefined) {
      m = buildPiece(key);
      this.models.set(key, m);
    }
    return m;
  }

  private batch(key: string, model: PieceModel): ModelBatch {
    let b = this.batchByKey.get(key);
    if (b === undefined) {
      b = new ModelBatch(this.group, model.geometry, this.materials.main, this.materials.depth, `fieldworks:${key}`, 16);
      this.batchByKey.set(key, b);
      this.batches.push(b);
      this.created++;
    }
    return b;
  }
}
