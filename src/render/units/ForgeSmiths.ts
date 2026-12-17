// Forge smiths (play-test round 10b, render/forgeWork.ts): the two free figures of each finished Forge,
// drawn with the soldiers' pipeline like the townsfolk (rigid-part visuals, one instanced draw per
// visual, bones solved on the CPU with the same Animator) in batches of their own, keyed by the
// Forge's nation look and role (visuals/smiths.ts). While the Forge researches, the smith plays the
// hammer clip on his work beat at the anvil (kneeling at a low anvil in Japan and Egypt, standing at a
// stump elsewhere) and the helper pumps the bellows with the hoe's two-handed stroke on his own beat;
// with nothing queued they turn to each other and talk. They stand still on the yard pad, so a proxy
// Soldier standing at each spot drives the Animator. Only Forges near the camera and in the frustum
// are drawn, enemy ones only where the viewer sees them; at full strategic zoom they hide with the
// soldiers. UnitRenderer owns one of these and calls it every frame. No allocations per frame once a
// Forge has been seen (its state is made the first time and dropped when it has not been seen for a while).

import * as THREE from 'three';
import type { NationId } from '../../data/nations';
import type { VisualId } from '../../data/units';
import { hostile } from '../../sim/cities/sides';
import type { Building, Soldier } from '../../sim/types';
import type { World } from '../../sim/World';
import type { SquadVisibility } from '../fog/visibility';
import { BuildingLooks, type Look } from '../buildings/looks';
import { standLevel } from '../buildings/placement';
import { FORGE_SPOTS, FORGE_STAND_Y, forgeBusy, forgeKey, forgePoint, forgeYardRise } from '../forgeWork';
import { Animator, FootLock, type Root } from './anim/Animator';
import { carryFor, type Carry } from './anim/carry';
import { Work } from './anim/clipsWork';
import { combatSetFor, type CombatSet } from './anim/combatSet';
import { SoldierAnim } from './anim/SoldierAnim';
import { updateWork } from './anim/WorkLayer';
import { buildVisual, encodeTone } from './build';
import { VisualBatch } from './VisualBatch';
import { smithVisual } from './visuals/smiths';
import { folkVisual } from './visuals/townsfolk';

/** Pose level of detail (m) and intervals (s), as UnitRenderer's. */
const LOD_NEAR = 70;
const LOD_MID = 150;
const LOD_FAR = 300;
const LOCK_DIST = 60;
const LOD_INTERVAL: readonly number[] = [1 / 30, 1 / 15, 1 / 6];
/** Forges farther than this from the camera (m, scaled by the LOD scale) show no smiths. */
export const SMITH_RANGE = 220;
/** Culling sphere of a Forge's yard (m). */
const YARD_RADIUS = 6.5;
const SHADOW_MARGIN = 2;
/** Turn rate of a smith toward his work or his mate (1/s). */
const TURN_RATE = 4;
/** Frames a Forge may go unseen before its state is dropped. */
const PRUNE_EVERY = 240;
const START_CAPACITY = 8;
/** Soldier anim ids of the smiths start here (they only seed per-figure variation). */
const ID_BASE = 1_000_000;

/** The batches and clip sets of one nation's smiths. */
interface SmithBatches {
  smith: VisualBatch;
  helper: VisualBatch;
  /** The tool clips with the nation's hammer variant and the talk clip; the helper's with the talk clip. */
  smithSet: CombatSet;
  helperSet: CombatSet;
}

/** Render state of one Forge's pair. */
interface ForgeAnim {
  owner: number;
  nation: NationId;
  sb: SmithBatches;
  smith: SoldierAnim;
  helper: SoldierAnim;
  /** What the animator reads: a body standing still at each spot. */
  ps: Soldier;
  ph: Soldier;
  /** World places (x, z) and the pad's height, and the facings (rad) at work and toward each other. */
  sx: number;
  sz: number;
  hx: number;
  hz: number;
  rise: number;
  y: number;
  workS: number;
  workH: number;
  talkS: number;
  talkH: number;
  /** Facings now (they turn smoothly). */
  faceS: number;
  faceH: number;
  frame: number;
}

const standing = (): Soldier => ({
  id: -1,
  slot: 0,
  alive: true,
  pos: { x: 0, z: 0 },
  prevPos: { x: 0, z: 0 },
  facing: 0,
  prevFacing: 0,
  speed: 0,
  gait: 'idle',
  stride: 0,
  wounds: 0,
  action: 'none',
  actionStart: 0,
  actionDur: 0,
  foe: -1,
  reload: 0,
  fatigue: 0,
  diedAt: -1,
});

/** The signed turn (rad) from angle a to angle b, in (-pi, pi]. */
function turnTo(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

export class ForgeSmithsRenderer {
  private readonly scene: THREE.Scene;
  private readonly world: World;
  private readonly visibility: SquadVisibility;
  private readonly looks: BuildingLooks;
  private readonly look: Look = { nation: 'england', era: 1, variant: -1 };
  private readonly nations = new Map<NationId, SmithBatches>();
  private readonly batchList: VisualBatch[] = [];
  private readonly states = new Map<number, ForgeAnim>();
  /** Forges drawn this frame (reused; grows only when more are in view than ever before). */
  private readonly shown: ForgeAnim[] = [];
  private readonly animator = new Animator();
  private readonly carry: Carry = carryFor('tool', false);
  private readonly root: Root = { x: 0, y: 0, z: 0, cos: 1, sin: 0, scale: 1 };
  private readonly sphere = new THREE.Sphere();
  private readonly color = new THREE.Color();
  private readonly at = { x: 0, z: 0 };
  private frame = 0;
  private clock = 0;
  /** Figures drawn this frame, and draws (for the unit stats). */
  visible = 0;
  drawCalls = 0;
  triangles = 0;

  constructor(scene: THREE.Scene, world: World, visibility: SquadVisibility) {
    this.scene = scene;
    this.world = world;
    this.visibility = visibility;
    this.looks = new BuildingLooks(world);
  }

  /** Strategic zoom: nothing drawn. */
  hide(): void {
    for (let i = 0; i < this.batchList.length; i++) this.batchList[i]!.hide();
    this.visible = 0;
    this.drawCalls = 0;
    this.triangles = 0;
  }

  /**
   * Draw the smiths of every Forge near the camera for this frame. `now`: interpolated sim time;
   * `step`: render frame seconds; (camX, camY, camZ): the camera; `opacity`: the strategic zoom fade.
   */
  sync(alpha: number, step: number, now: number, frustum: THREE.Frustum, camX: number, camY: number, camZ: number, opacity: number, lodScale: number): void {
    this.frame++;
    this.clock += step;
    this.visible = 0;
    this.drawCalls = 0;
    this.triangles = 0;
    const world = this.world;
    const list = world.buildings;
    const batches = this.batchList;
    for (let i = 0; i < batches.length; i++) batches[i]!.count = 0;
    const viewer = this.visibility.viewer;
    const range = SMITH_RANGE * lodScale;
    const range2 = range * range;
    const sphere = this.sphere;
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.type !== 'forge' || b.state !== 'done') continue;
      const dx = b.x - camX;
      const dz = b.z - camZ;
      if (dx * dx + dz * dz > range2) continue;
      // Enemy Forges show their smiths only where the viewer sees.
      if (viewer >= 0 && hostile(world, viewer, b.owner) && !world.vision.visible(viewer, b.x, b.z)) continue;
      const st = this.stateFor(b);
      sphere.center.set(b.x, st.y + 1, b.z);
      sphere.radius = YARD_RADIUS + SHADOW_MARGIN;
      if (!frustum.intersectsSphere(sphere)) continue;
      st.frame = this.frame;
      if (n < this.shown.length) this.shown[n] = st;
      else this.shown.push(st);
      n++;
      st.sb.smith.count++;
      st.sb.helper.count++;
    }
    if (n === 0) {
      for (let i = 0; i < batches.length; i++) batches[i]!.hide();
      if (this.frame % PRUNE_EVERY === 0) this.prune();
      return;
    }
    for (let i = 0; i < batches.length; i++) {
      const bt = batches[i]!;
      bt.ensure(bt.count);
      bt.count = 0;
      bt.setOpacity(opacity);
    }

    const animator = this.animator;
    animator.beginFrame(step, now);
    const tick = world.tick;
    const k = 1 - Math.exp(-step * TURN_RATE);
    const lod = lodScale * lodScale;
    let ownerHex = -1;
    let pr = 0.5;
    let pg = 0.5;
    let pb = 0.5;
    for (let i = 0; i < n; i++) {
      const st = this.shown[i]!;
      const b = world.getBuilding(st.ps.id);
      const busy = b !== undefined && forgeBusy(b);
      const hex = world.players[st.owner]?.color ?? 0x888888;
      if (hex !== ownerHex) {
        // As UnitRenderer: the player colour through THREE.Color (linear, as the unit shader takes it).
        ownerHex = hex;
        this.color.setHex(hex);
        pr = this.color.r;
        pg = this.color.g;
        pb = this.color.b;
      }
      st.faceS += turnTo(st.faceS, busy ? st.workS : st.talkS) * k;
      st.faceH += turnTo(st.faceH, busy ? st.workH : st.talkH) * k;
      this.figure(st.smith, st.ps, st.sb.smith, st.sx, st.y, st.sz, st.faceS, busy ? Work.Hammer : Work.Talk, alpha, tick, step, camX, camY, camZ, lod, pr, pg, pb);
      this.figure(st.helper, st.ph, st.sb.helper, st.hx, st.y, st.hz, st.faceH, busy ? Work.Hoe : Work.Talk, alpha, tick, step, camX, camY, camZ, lod, pr, pg, pb);
    }
    for (let i = 0; i < batches.length; i++) {
      const bt = batches[i]!;
      bt.commit(lodScale);
      if (bt.count > 0) {
        this.drawCalls++;
        this.visible += bt.count;
        this.triangles += bt.triangles * bt.count;
      }
    }
    if (this.frame % PRUNE_EVERY === 0) this.prune();
  }

  dispose(): void {
    for (const b of this.batchList) b.dispose();
    this.batchList.length = 0;
    this.nations.clear();
    this.states.clear();
    this.shown.length = 0;
  }

  /** Pose one figure standing at (x, y, z) facing `face`, playing `kind`, and write it into `batch`. */
  private figure(a: SoldierAnim, p: Soldier, batch: VisualBatch, x: number, y: number, z: number, face: number, kind: Work, alpha: number, tick: number, step: number, camX: number, camY: number, camZ: number, lod: number, pr: number, pg: number, pb: number): void {
    p.facing = face;
    p.prevFacing = face;
    const animator = this.animator;
    animator.advance(a, p, alpha, tick);
    updateWork(a, kind, 0, step);
    const cos = Math.cos(face);
    const sin = Math.sin(face);
    const root = this.root;
    root.x = x;
    root.y = y;
    root.z = z;
    root.cos = cos;
    root.sin = sin;
    root.scale = a.scale;
    const dx = x - camX;
    const dy = y - camY;
    const dz = z - camZ;
    const d2 = dx * dx + dy * dy + dz * dz;
    const nearSq = LOD_NEAR * LOD_NEAR * lod;
    let repose = !a.posed || d2 < nearSq;
    if (!repose) {
      const band = d2 < LOD_MID * LOD_MID * lod ? 0 : d2 < LOD_FAR * LOD_FAR * lod ? 1 : 2;
      const slot = Math.floor((this.clock + a.lodOffset) / LOD_INTERVAL[band]!) * 4 + band;
      if (slot !== a.lodSlot) {
        a.lodSlot = slot;
        repose = true;
      }
    }
    if (repose) {
      // They stand on the flat yard pad: plant on its level, not the ground under it.
      const lock: FootLock = d2 < LOCK_DIST * LOCK_DIST ? FootLock.Hold : d2 < nearSq ? FootLock.Release : FootLock.Off;
      animator.evaluate(a, this.carry, root, null, lock);
    }
    a.rx = x;
    a.ry = y;
    a.rz = z;
    a.rc = cos;
    a.rs = sin;
    a.pr = pr;
    a.pg = pg;
    a.pb = pb;
    batch.write(batch.count++, a.bones, x, y, z, cos, sin, a.scale, pr, pg, pb, encodeTone(a.tone, 0), d2);
  }

  private stateFor(b: Building): ForgeAnim {
    let st = this.states.get(b.id);
    const nation = this.looks.shownLook(b, this.look).nation;
    const rise = forgeYardRise(b, nation);
    if (st !== undefined && st.owner === b.owner && st.nation === nation && st.rise === rise) return st;
    // A new floor lifts the whole yard. Capture can lower it and change the smiths' clothes.
    const sp = FORGE_SPOTS[nation];
    const sb = this.batchesFor(nation);
    const at = this.at;
    const y = standLevel(this.world.map, b) + rise + FORGE_STAND_Y;
    forgePoint(b, sp.smith[0], sp.smith[1], at);
    const sx = at.x;
    const sz = at.z;
    forgePoint(b, sp.helper[0], sp.helper[1], at);
    const hx = at.x;
    const hz = at.z;
    // Facing toward each other in the model (the footprint stretch is small).
    const toH = Math.atan2(sp.helper[0] - sp.smith[0], sp.helper[1] - sp.smith[1]);
    const workS = b.rot + sp.smith[2];
    const workH = b.rot + sp.helper[2];
    if (st === undefined) {
      const smith = new SoldierAnim(ID_BASE + b.id * 2);
      const helper = new SoldierAnim(ID_BASE + b.id * 2 + 1);
      smith.beatKey = forgeKey(b.id, 0);
      helper.beatKey = forgeKey(b.id, 1);
      const ps = standing();
      const ph = standing();
      ps.id = b.id;
      ph.id = b.id;
      st = { owner: b.owner, nation, sb, smith, helper, ps, ph, sx, sz, hx, hz, rise, y, workS, workH, talkS: b.rot + toH, talkH: b.rot + toH + Math.PI, faceS: workS, faceH: workH, frame: this.frame };
      this.states.set(b.id, st);
    } else {
      st.owner = b.owner;
      st.nation = nation;
      st.sb = sb;
      st.rise = rise;
      st.y = y;
    }
    st.smith.batch = sb.smith;
    st.smith.set = sb.smithSet;
    st.helper.batch = sb.helper;
    st.helper.set = sb.helperSet;
    for (const [p, x, z] of [
      [st.ps, sx, sz],
      [st.ph, hx, hz],
    ] as const) {
      p.pos.x = x;
      p.pos.z = z;
      p.prevPos.x = x;
      p.prevPos.z = z;
    }
    return st;
  }

  private batchesFor(nation: NationId): SmithBatches {
    let sb = this.nations.get(nation);
    if (sb !== undefined) return sb;
    const sp = FORGE_SPOTS[nation];
    const smithDef = smithVisual(nation, false);
    const helperDef = smithVisual(nation, true);
    const smithBuilt = buildVisual(smithDef);
    const helperBuilt = buildVisual(helperDef);
    const tool = combatSetFor('tool', false, false, smithBuilt);
    // The talk clip comes from a staff set (the townsfolk's); its arms are absolute, so it plays over the tool carry.
    const staffBuilt = buildVisual(folkVisual(nation, 0));
    const talk = combatSetFor('staff', false, false, staffBuilt).work?.talk ?? null;
    staffBuilt.geometry.dispose();
    const work = tool.work!;
    // Kneeling smiths keep the low hammer variant, standing ones the high one (clipsWork.ts).
    const hammer = work.hammer.length > 1 ? [work.hammer[sp.kneel ? 1 : 0]!] : work.hammer;
    const smithSet: CombatSet = { ...tool, work: { ...work, hammer, talk } };
    const hand = combatSetFor('tool', false, false, helperBuilt);
    const helperSet: CombatSet = { ...hand, work: { ...(hand.work ?? work), talk } };
    // Not unit visuals: the ids only name the meshes.
    const smith = new VisualBatch(this.scene, `smith_${nation}` as VisualId, smithBuilt, this.carry, START_CAPACITY);
    const helper = new VisualBatch(this.scene, `smithHelper_${nation}` as VisualId, helperBuilt, this.carry, START_CAPACITY);
    sb = { smith, helper, smithSet, helperSet };
    this.nations.set(nation, sb);
    this.batchList.push(smith, helper);
    return sb;
  }

  private prune(): void {
    const cutoff = this.frame - PRUNE_EVERY;
    for (const [id, st] of this.states) if (st.frame < cutoff) this.states.delete(id);
  }
}
