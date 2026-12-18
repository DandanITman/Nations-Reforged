// Townsfolk (play-test round 10, sim/economy/townsfolk.ts): the families of the Houses, drawn with the
// soldiers' pipeline (rigid-part visuals, one instanced draw per visual, bones solved on the CPU with
// the same Animator, gait and foot planting) but in batches of their own, keyed by nation and kind
// (visuals/townsfolk.ts). Arms hang free (a relaxed carry); chatting adults play the scholars' talk
// clip. Kids are drawn at TOWNSFOLK.kidScale and animated as if their steps were that much longer, so
// their feet hold the ground. Those inside a house are not drawn, nor enemy folk out of the viewer's
// sight. A death plays a canned fall and leaves a body like a soldier's. UnitRenderer owns one of
// these and calls it every frame; at full strategic zoom they hide with the soldiers.

import * as THREE from 'three';
import { hash01 } from '../../core/rng';
import type { NationId } from '../../data/nations';
import { TOWNSFOLK } from '../../data/townsfolk';
import { getUnitType, type VisualId } from '../../data/units';
import { civilTypeId } from '../../sim/economy/skirmish';
import { hostile } from '../../sim/cities/sides';
import { FM_TALK, FOLK_MERCHANT, folkOut, folkTalkTo, townsfolkOf, type Folk } from '../../sim/economy/townsfolk';
import { surfaceAt } from '../../sim/map/heightfield';
import type { Soldier } from '../../sim/types';
import type { World } from '../../sim/World';
import type { SquadVisibility } from '../fog/visibility';
import { Animator, FootLock, type Root } from './anim/Animator';
import { poseBody } from './anim/bodyPose';
import { carryFor, type Carry } from './anim/carry';
import { Work } from './anim/clipsWork';
import { combatSetFor, type CombatSet } from './anim/combatSet';
import { SoldierAnim } from './anim/SoldierAnim';
import { updateWork } from './anim/WorkLayer';
import { buildVisual, encodeTone } from './build';
import { Corpses } from './Corpses';
import { RagdollPool } from './ragdoll/Ragdoll';
import { Bone } from './rig';
import { VisualBatch } from './VisualBatch';
import { folkVisual } from './visuals/townsfolk';
import { VISUALS } from './visuals';

/** Pose level of detail (m) and intervals (s), as UnitRenderer's. */
const LOD_NEAR = 70;
const LOD_MID = 150;
const LOD_FAR = 300;
const LOCK_DIST = 60;
const LOD_INTERVAL: readonly number[] = [1 / 30, 1 / 15, 1 / 6];
const SHADOW_MARGIN = 2;
/** Frames between sweeps that drop the state of folk no longer in the world. */
const PRUNE_EVERY = 120;
const START_CAPACITY = 60;
/** A woman is drawn a little smaller than a man. */
const WOMAN_SIZE = 0.95;

interface FolkBatch {
  batch: VisualBatch;
  /** The staff clip set: its talk clip and canned falls. */
  set: CombatSet;
}

/** Render state of one townsperson. */
interface FolkAnim {
  a: SoldierAnim;
  fb: FolkBatch;
  /** What the animator reads: the sim body, with a kid's speed and stride scaled up to its size. */
  proxy: Soldier;
  /** Alive when last seen (a change to dead makes a body). */
  alive: boolean;
  /** Drawn last frame (only a death in view leaves a body). */
  drawn: boolean;
  frame: number;
}

export class TownsfolkRenderer {
  private readonly scene: THREE.Scene;
  private readonly world: World;
  private readonly visibility: SquadVisibility;
  private readonly batches = new Map<string, FolkBatch>();
  private readonly batchList: VisualBatch[] = [];
  private readonly states = new Map<number, FolkAnim>();
  private readonly withVisitors: Folk[] = [];
  private readonly animator = new Animator();
  private readonly corpses = new Corpses(new RagdollPool(0));
  private readonly carry: Carry = relaxedCarry();
  private readonly root: Root = { x: 0, y: 0, z: 0, cos: 1, sin: 0, scale: 1 };
  private readonly sphere = new THREE.Sphere();
  private readonly color = new THREE.Color();
  private readonly talkAt = { x: 0, z: 0 };
  private frame = 0;
  private clock = 0;
  /** Drawn this frame, and draws (for the unit stats). */
  visible = 0;
  drawCalls = 0;
  triangles = 0;

  constructor(scene: THREE.Scene, world: World, visibility: SquadVisibility) {
    this.scene = scene;
    this.world = world;
    this.visibility = visibility;
    this.corpses.setScene(scene);
  }

  /** Strategic zoom: nothing drawn. */
  hide(): void {
    for (let i = 0; i < this.batchList.length; i++) this.batchList[i]!.hide();
    this.corpses.hide();
    this.visible = 0;
    this.drawCalls = 0;
    this.triangles = 0;
  }

  /**
   * Draw every townsperson out in the world for this frame. `now`: interpolated sim time; `step`:
   * render frame seconds; (camX, camY, camZ): the camera; `opacity`: the strategic zoom fade.
   */
  sync(alpha: number, step: number, now: number, frustum: THREE.Frustum, camX: number, camY: number, camZ: number, opacity: number, lodScale: number): void {
    this.frame++;
    this.clock += step;
    this.visible = 0;
    this.drawCalls = 0;
    this.triangles = 0;
    let list = townsfolkOf(this.world);
    this.withVisitors.length = 0;
    for (const ps of this.world.playerStates) {
      if (!ps.merchantVisit) continue;
      if (this.withVisitors.length === 0 && list) this.withVisitors.push(...list);
      this.withVisitors.push(ps.merchantVisit.buyer);
      list = this.withVisitors;
    }
    this.corpses.update(now);
    if ((list === undefined || list.length === 0) && this.corpses.count === 0) {
      for (let i = 0; i < this.batchList.length; i++) this.batchList[i]!.hide();
      return;
    }
    const world = this.world;
    const map = world.map;
    const animator = this.animator;
    animator.beginFrame(step, now);
    const batches = this.batchList;
    for (let i = 0; i < batches.length; i++) batches[i]!.count = 0;
    if (list !== undefined) for (let i = 0; i < list.length; i++) if (folkOut(list[i]!)) this.stateFor(list[i]!).fb.batch.count++;
    this.corpses.tally();
    for (let i = 0; i < batches.length; i++) {
      const b = batches[i]!;
      b.ensure(b.count);
      b.count = 0;
      b.setOpacity(opacity);
    }

    const viewer = this.visibility.viewer;
    const players = world.players;
    const tick = world.tick;
    const root = this.root;
    const sphere = this.sphere;
    const nearSq = LOD_NEAR * LOD_NEAR * lodScale * lodScale;
    const midSq = LOD_MID * LOD_MID * lodScale * lodScale;
    const farSq = LOD_FAR * LOD_FAR * lodScale * lodScale;
    const lockSq = LOCK_DIST * LOCK_DIST;
    let ownerHex = -1;
    let pr = 0.5;
    let pg = 0.5;
    let pb = 0.5;
    const n = list !== undefined ? list.length : 0;
    for (let i = 0; i < n; i++) {
      const f = list![i]!;
      const st = this.stateFor(f);
      const so = f.so;
      st.frame = this.frame;
      const wasAlive = st.alive;
      st.alive = so.alive;
      if (wasAlive && !so.alive) {
        if (st.drawn) this.fall(st, now);
        st.drawn = false;
        continue;
      }
      if (!folkOut(f)) {
        st.drawn = false;
        continue;
      }
      const a = st.a;
      const k = a.scale;
      const size = f.kid ? TOWNSFOLK.kidScale : 1;
      const p = st.proxy;
      p.pos.x = so.pos.x;
      p.pos.z = so.pos.z;
      p.prevPos.x = so.prevPos.x;
      p.prevPos.z = so.prevPos.z;
      p.facing = so.facing;
      p.prevFacing = so.prevFacing;
      p.speed = so.speed / size;
      p.stride = so.stride / size;
      animator.advance(a, p, alpha, tick);
      // Chatting adults talk (turned to each other by the sim).
      const talk = f.mode === FM_TALK && folkTalkTo(world, f, this.talkAt);
      updateWork(a, talk ? Work.Talk : Work.None, 0, step);

      const x = so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha;
      const z = so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha;
      const y = surfaceAt(map, x, z);
      const facing = so.prevFacing + a.dFacing * alpha;
      const b = st.fb.batch;
      sphere.center.set(x, y + b.centerY * k, z);
      sphere.radius = b.radius * k + SHADOW_MARGIN;
      // Enemy folk show only where the viewer sees.
      const seen = viewer < 0 || !hostile(world, viewer, f.owner) || world.vision.visible(viewer, x, z);
      st.drawn = seen;
      if (!seen || !frustum.intersectsSphere(sphere)) continue;

      const cos = Math.cos(facing);
      const sin = Math.sin(facing);
      root.x = x;
      root.y = y;
      root.z = z;
      root.cos = cos;
      root.sin = sin;
      root.scale = k;
      const dx = x - camX;
      const dy = y - camY;
      const dz = z - camZ;
      const d2 = dx * dx + dy * dy + dz * dz;
      let repose = !a.posed || d2 < nearSq;
      if (!repose) {
        const band = d2 < midSq ? 0 : d2 < farSq ? 1 : 2;
        const slot = Math.floor((this.clock + a.lodOffset) / LOD_INTERVAL[band]!) * 4 + band;
        if (slot !== a.lodSlot) {
          a.lodSlot = slot;
          repose = true;
        }
      }
      if (repose) {
        const lock: FootLock = d2 < lockSq ? FootLock.Hold : d2 < nearSq ? FootLock.Release : FootLock.Off;
        animator.evaluate(a, this.carry, root, d2 < midSq ? map : null, lock);
      }
      a.rx = x;
      a.ry = y;
      a.rz = z;
      a.rc = cos;
      a.rs = sin;
      const hex = players[f.owner]?.color ?? 0x888888;
      if (hex !== ownerHex) {
        // As UnitRenderer: the player colour through THREE.Color (linear, as the unit shader takes it).
        ownerHex = hex;
        this.color.setHex(hex);
        pr = this.color.r;
        pg = this.color.g;
        pb = this.color.b;
      }
      a.pr = pr;
      a.pg = pg;
      a.pb = pb;
      b.write(b.count++, a.bones, x, y, z, cos, sin, k, pr, pg, pb, encodeTone(a.tone, 0), d2);
    }

    this.corpses.write(frustum, now, opacity, camX, camY, camZ);
    for (let i = 0; i < batches.length; i++) {
      const b = batches[i]!;
      b.commit(lodScale);
      if (b.count > 0) {
        this.drawCalls++;
        this.visible += b.count;
        this.triangles += b.triangles * b.count;
      }
    }
    if (this.frame % PRUNE_EVERY === 0) this.prune();
  }

  dispose(): void {
    this.corpses.clear();
    for (const b of this.batchList) b.dispose();
    this.batchList.length = 0;
    this.batches.clear();
    this.states.clear();
  }

  private stateFor(f: Folk): FolkAnim {
    let st = this.states.get(f.id);
    if (st === undefined) {
      const size = f.kid ? TOWNSFOLK.kidScale : f.kind === 1 ? WOMAN_SIZE : 1;
      const so = f.so;
      st = {
        a: new SoldierAnim(f.id, size),
        fb: this.batchFor(f.nation, f.kind),
        proxy: { ...so, pos: { x: so.pos.x, z: so.pos.z }, prevPos: { x: so.prevPos.x, z: so.prevPos.z } },
        alive: so.alive,
        drawn: false,
        frame: this.frame,
      };
      st.a.batch = st.fb.batch;
      st.a.set = st.fb.set;
      this.states.set(f.id, st);
    }
    return st;
  }

  private batchFor(nation: NationId, kind: number): FolkBatch {
    const key = `${nation}:${kind}`;
    let fb = this.batches.get(key);
    if (fb === undefined) {
      const def = kind === FOLK_MERCHANT
        ? VISUALS[getUnitType(civilTypeId(nation, 'merchant')).visual]
        : folkVisual(nation, kind);
      const built = buildVisual(def);
      // Not a unit visual: the id only names the mesh.
      const batch = new VisualBatch(this.scene, `folk_${key}` as VisualId, built, this.carry, START_CAPACITY);
      fb = { batch, set: combatSetFor(def.weapon, def.shield, false, built) };
      this.batches.set(key, fb);
      this.batchList.push(batch);
    }
    return fb;
  }

  /** A death in view: a canned fall where they stood, then a body like a soldier's. */
  private fall(st: FolkAnim, now: number): void {
    const a = st.a;
    if (!a.posed) return;
    const set = st.fb.set;
    const c = this.corpses.add(-a.id, st.fb.batch, now);
    const r = hash01(a.id * 41 + 7);
    const clip = r < 0.4 ? set.crumple : r < 0.7 ? set.fallBack : set.fallFwd;
    c.x = a.rx;
    c.y = a.ry;
    c.z = a.rz;
    c.cos = a.rc;
    c.sin = a.rs;
    c.k = a.scale;
    c.r = a.pr;
    c.g = a.pg;
    c.b = a.pb;
    c.tone = encodeTone(a.tone, 0);
    c.fall = clip;
    c.fallAt = now;
    poseBody(clip, 0, c.bones);
  }

  private prune(): void {
    const cutoff = this.frame - PRUNE_EVERY;
    for (const [id, st] of this.states) if (st.frame < cutoff) this.states.delete(id);
  }
}

/** Both arms hanging free (townsfolk carry nothing): the staff carry with the right arm relaxed as a bowman's. */
function relaxedCarry(): Carry {
  const left = carryFor('staff', false);
  const right = carryFor('bow', false);
  const base = new Float32Array(left.base);
  const scale = new Float32Array(left.scale);
  for (const bone of [Bone.UpperArmR, Bone.ForearmR]) {
    for (let i = 0; i < 3; i++) {
      base[bone * 3 + i] = right.base[bone * 3 + i]!;
      scale[bone * 3 + i] = right.scale[bone * 3 + i]!;
    }
  }
  return { base, scale, counterL: left.counterL, counterR: right.counterR };
}
