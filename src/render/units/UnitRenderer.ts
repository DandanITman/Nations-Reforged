// Instanced rigid-part soldiers with procedural animation (docs/TECH.md sections 11 and 15.8).
// One instanced draw per visual: bones are solved on the CPU and read by the vertex shader from a
// float texture. Per-soldier render state (gait phase, smoothing, combat layers, cached pose) lives
// here, keyed by soldier id; the sim is only read.
//
// Combat: clips follow each soldier's sim action; kills and wounds from world.events freeze both
// fighters for a few frames (hit-stop) at the moment the blow lands; deaths and knockdowns become
// Verlet ragdolls near the camera (canned falls farther away); knocked down soldiers get back up;
// corpses stay on the field; riders sit on the horses drawn by MountRenderer.
//
// Civil units (TECH section 22.4): citizens carry the tool of their job and play its work clip at
// their building (hoe, axe, pick, mallet, a spade at earthworks; scholars read), turned to face it;
// supply and caravan drivers sit on the carts drawn by CartRenderer, and a dead driver leaves his cart
// as a wreck. Soldiers digging in (TECH section 30: the sim's 'work' action, or a dig job) play the work
// clip of their field work, turned to face it: engineers with the right tool (a spade for trenches
// and earthworks, a mallet for stakes, palisades and gabions, an axe for abatis), other soldiers with
// their own weapon. Every blow falls on the worker's shared work beat (render/workBeat.ts), which the
// work effects and sounds use too.
//
// Milestone 4 (TECH section 23.4): each unit type gets its own clip set (pikes, axes, siege crews by
// their engine); chariot fighters stand on the cars drawn by ChariotRenderer with standing clips, and
// a dead fighter falls out of a wreck; light cavalry rides in light tack; thrown items (fire pots,
// sling stones) show only while in hand.
//
// Play-test round 3: men climbing or standing on a wall are drawn at the wall-top height the sim
// keeps per squad (sim/combat/wallMen.ts wallLift), read once per squad each frame. Round 6: they stand
// on the drawn wall walk of their piece, on its stand line (render/forts/wallWalks.ts), with their
// feet planted on it (not on the ground under the wall); enemies crossing a laddered piece walk on its
// top; a man killed up there falls off the inner side.
//
// Play-test round 16 (siegelook): the men of a squad that saps an enemy wall piece, gate or tower step in to
// its foot, face it and strike it with their field clip on the sapper's beat (between their torch throws),
// and the foot of an army that makes ladders hammer (effects/siegeWork.ts: the same rule as the chips,
// dust and sounds).

import * as THREE from 'three';
import { angleDiff, clamp, smoothstep } from '../../core/math';
import { hash01 } from '../../core/rng';
import { KIRIKOMI } from '../../data/japan';
import { HORIZON, EXPANSION_IDS, type NationId } from '../../data/nations';
import type { UnitTypeDef, VisualId } from '../../data/units';
import { siegeStateOf } from '../../sim/combat/siegeState';
import { scholarActivity } from '../../sim/economy/scholars';
import { wallLift } from '../../sim/combat/wallMen';
import { surfaceAt } from '../../sim/map/heightfield';
import type { Building, SimEvent, Soldier, Squad } from '../../sim/types';
import { allied } from '../../sim/cities/sides';
import { SIM_DT, type World } from '../../sim/World';
import { fieldSurface } from '../buildings/looks';
import { DigCrew, fieldStrokeOf, workDir } from '../effects/fieldSites';
import { dropSapSteps, LADDER_BEAT, provideSapSteps, SAP_BEAT, SapCrew, SiegeJob, sapStep, type SapStepFn } from '../effects/siegeWork';
import { drawnOnWall, drawnOverLadder, type WalkPoint } from '../forts/wallWalks';
import { aimedWork, atWork, freeToWork, jobWork, strikeDir } from '../effects/workSites';
import { squadVisibility, type SquadVisibility } from '../fog/visibility';
import { workKey } from '../workBeat';
import { Animator, FootLock, HIP_HEIGHT, type Root } from './anim/Animator';
import { poseBody, rebase } from './anim/bodyPose';
import { carryFor } from './anim/carry';
import { heldItem, landSwing, stallCombat, startReaction, strikeTime, updateCombat } from './anim/CombatLayer';
import { Work, workOfBeat } from './anim/clipsWork';
import type { CombatSet } from './anim/combatSet';
import { ClipBaker } from './anim/clipBaker';
import { typeSet } from './anim/typeSet';
import { Down, React, SoldierAnim } from './anim/SoldierAnim';
import { updateWork } from './anim/WorkLayer';
import { BeastRenderer } from './beast/BeastRenderer';
import { BladeTrails } from './BladeTrails';
import { TownsfolkRenderer } from './Townsfolk';
import { ForgeSmithsRenderer } from './ForgeSmiths';
import { IdleChat, resting } from './idleChat';
import { buildVisual, encodeTone, type BuiltVisual } from './build';
import { CartRenderer, type CartKind } from './cart/CartRenderer';
import { wagonKind } from './cart/cartModel';
import { movingService } from '../../sim/nations/wagonCargo';
import { ChariotRenderer, type Stand } from './chariot/ChariotRenderer';
import { packOf, SEAT_HIP } from './cart/cartRig';
import { Corpses } from './Corpses';
import { MountRenderer, type Seat } from './mount/MountRenderer';
import { ELEPHANT_SEAT, MAHOUT_AHEAD, MAHOUT_SEAT } from './mount/elephant';
import type { HaulLook } from './mount/elephantHaul';
import { deathPush, RagdollPool } from './ragdoll/Ragdoll';
import { BONES_SIZE, GRIP } from './rig';
import { VisualBatch } from './VisualBatch';
import { VISUALS } from './visuals';
import { AXE_LEN, HOE_LEN, PICK_LEN } from './visuals/civilGear';
import { ToolGroup } from './visuals/types';

/**
 * Pose level of detail by camera distance (m): near soldiers re-pose every frame, then at 30 Hz,
 * past LOD_MID at 15 Hz and past LOD_FAR at 6 Hz. Root motion stays smooth every frame for all.
 * Within LOD_MID feet follow the real ground (hips tilt on side slopes, each leg reaches its own
 * ground); within LOCK_DIST planted feet are also locked in place.
 */
const LOD_NEAR = 70;
const LOD_MID = 150;
const LOD_FAR = 300;
const LOCK_DIST = 60;
/** Pose update intervals (s) for the 30 Hz, 15 Hz and 6 Hz bands. */
const LOD_INTERVAL: readonly number[] = [1 / 30, 1 / 15, 1 / 6];
/** Extra culling radius (m) so soldiers just off screen still cast their shadows into view. */
const SHADOW_MARGIN = 2;
/** Riders: extra culling radius and lift (m) for the horse under them. */
const MOUNT_RADIUS = 1.7;
const MOUNT_LIFT = 0.4;
/** Heroes are drawn this much taller than other soldiers, so they stand out in a crowd. */
const HERO_SIZE = 1.08;
/** Frames between sweeps that drop state for soldiers no longer in the world. */
const PRUNE_EVERY = 120;
/** Starting capacity per visual (one texture row). */
const START_CAPACITY = 60;

/** Deaths and knockdowns within this distance (m) of the camera ragdoll; farther ones play a canned fall. */
const RAGDOLL_DIST = 120;
/** Deaths to round shot, siege stones and canister ragdoll this far (m): they are thrown, and read from the battle view (play-test round 12). */
const RAGDOLL_HEAVY_DIST = 300;
/** Ragdolls simulating at once; more deaths at once play canned falls. */
const RAGDOLL_CAP = 64;
/** Hit-stop in render frames (GDD section 3: 2 to 4): a kill, a wound, a knockdown, any other death. */
const STOP_KILL = 4;
const STOP_RUSH = 1;
const STOP_WOUND = 3;
const STOP_KNOCK = 2;
const STOP_DEATH = 2;
/** Round 18 (combat): the chargers who hit home, those this near (m) the first contact. */
const STOP_CHARGE = 3;
const CHARGE_STOP_DIST = 3;
/** A man killed on a wall is thrown inward at this speed (m/s); a canned fall lies this far inside the wall (m). */
const WALL_FALL_SPEED = 3.5;
const WALL_FALL_CLEAR = 0.6;
/** A blow scheduled further ahead than this (s) lands at once. */
const STRIKE_LATE = 0.6;
/** Pending blows waiting for their strike moment. */
const STRIKE_CAP = 256;
/** Knockdown: get-up clip length (s) and the shortest time on the ground (s). */
const GETUP_TIME = 1.25;
const MIN_DOWN = 1.1;
/** Knockdown length (s) when the sim action does not say (TECH section 15.4). */
const KNOCK_TIME = 2.5;
/** Seconds over which a ragdoll's pose blends into the get-up clip. */
const RISE_BLEND = 0.35;
/** A pose older than this (frames) is redone before a ragdoll starts from it. */
const STALE_FRAMES = 20;
/** Smoothing rate (1/s) of the ground speed handed to the horses. */
const VEL_RATE = 8;
/** Seats used to pose a rider or a cart driver who was not drawn lately. */
const DEFAULT_SEAT: Seat = { y: 1.35, pitch: 0, roll: 0, phase: 0, gallop: 0 };
const GUARD_SEAT: Seat = { ...DEFAULT_SEAT, y: ELEPHANT_SEAT };
const NECK_SEAT: Seat = { ...DEFAULT_SEAT, y: MAHOUT_SEAT };
const CART_SEAT: Seat = { y: SEAT_HIP, pitch: 0, roll: 0, phase: 0, gallop: 0 };
/**
 * Chariots: a fighter in a duel keeps his car's heading until his foe is more than CAR_HOLD (rad) off
 * it (he thrusts or shoots over the side); then the car turns to put the foe CAR_SIDE (rad) off its
 * nose. A car turns on the spot at most CAR_TURN (rad/s).
 */
const CAR_HOLD = 1.9;
const CAR_SIDE = 1.35;
const CAR_TURN = 2.2;
/** Scratch: the direction a worker faces his work. */
const WORK_DIR = { x: 0, z: 0 };
/** Scratch: where the scholar a scholar talks with stands. */
const TALK_AT = { x: 0, z: 0 };
/** Round 16 (siegelook): seconds a sapper takes to step in to the foot of his wall piece, and to step back. */
const WALL_IN_TIME = 1.4;
const WALL_OUT_TIME = 0.8;

/** Pending blow kinds. */
const Blow = { Kill: 1, Wound: 2, Block: 3, Glance: 4 } as const;

/** A held item's tip in forearm bone space (ragdolls lay it on the ground). */
type Tip = readonly [number, number, number];
/** Fist to tip (m) of each citizen tool by ToolGroup; the mallet is too short to need a tip. */
const TOOL_REACH: readonly number[] = [0, HOE_LEN + 0.04, AXE_LEN + 0.08, PICK_LEN + 0.06, 0];
/** Items shorter than this (m) get no ragdoll tip (as VisualBatch). */
const LONG_TOOL = 0.6;

export interface UnitRenderStats {
  /** Living soldiers seen this frame. */
  soldiers: number;
  /** Instances drawn (after frustum culling), corpses included. */
  visible: number;
  /** Full pose updates this frame (the rest reuse a cached LOD pose). */
  posed: number;
  /** Instanced draws in the main pass. Each also draws once per shadow-casting light. */
  drawCalls: number;
  /** Visual batches built so far. */
  batches: number;
  /** Triangles drawn in the main pass. */
  triangles: number;
  /** Corpses on the field and ragdolls simulating. */
  corpses: number;
  ragdolls: number;
  /** Smoothed CPU time of sync() in ms. */
  cpuMs: number;
}

/**
 * The general's horse paws the ground twice while he points his sword (TECH 33.x): weight 0 to 1 at
 * `t` seconds into the point.
 */
function pawOf(t: number): number {
  return Math.max(pawBump(t, 0.55, 1.05), pawBump(t, 1.15, 1.65));
}

/** A half sine from time a to time b, 0 outside. */
const pawBump = (t: number, a: number, b: number): number => (t > a && t < b ? Math.sin((Math.PI * (t - a)) / (b - a)) : 0);

export class UnitRenderer {
  /** Scale on the LOD distances (graphics quality, TECH 28.1). */
  private lodScale = 1;
  private readonly scene: THREE.Scene;
  private readonly world: World;
  private readonly batches = new Map<VisualId, VisualBatch>();
  private readonly batchList: VisualBatch[] = [];
  /** Animation state by soldier id (ids are small and dense). */
  private readonly states: (SoldierAnim | undefined)[] = [];
  private readonly animator = new Animator();
  private readonly mount: MountRenderer;
  private readonly carts: CartRenderer;
  private readonly chariots: ChariotRenderer;
  /** Guard animals and their kennels (play-test round 5): not rigid-part soldiers. */
  private readonly beasts: BeastRenderer;
  private readonly trails: BladeTrails;
  /** The families of the Houses (play-test round 10): ambient townsfolk, not squads. */
  private readonly chat = new IdleChat();
  private readonly folk: TownsfolkRenderer;
  /** The Forges' smiths (play-test round 10b): two free figures per Forge, not squads. */
  private readonly smiths: ForgeSmithsRenderer;
  /** Clip sets by unit type id (a type can refine its visual's family: pikes, axes, engine crews). */
  private readonly sets = new Map<string, CombatSet>();
  /** Bakes the clip sets of types that may show up soon, off the main thread (play-test round 10, perf). */
  private readonly baker = new ClipBaker();
  private readonly hasSet = (id: string): boolean => this.sets.has(id);
  /** Built visuals by id: their held items size the clip sets. */
  private readonly builts = new Map<VisualId, BuiltVisual>();
  /** The stand a chariot fighter is posed on when his chariot was not drawn lately. */
  private readonly standTmp: Stand = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, bob: 0, speed: 0, facing: 0 };
  private readonly ragdolls = new RagdollPool(RAGDOLL_CAP);
  private readonly corpses = new Corpses(this.ragdolls);
  /** Who of a squad digs at which field work (looked at once per squad per frame). */
  private readonly crew: DigCrew;
  /** Round 16 (siegelook): who of a squad saps a wall piece or makes ladders (looked at once per squad per frame). */
  private readonly sap: SapCrew;
  /** Where a sapper is drawn stepped in from his place, for the selection rings (effects/siegeWork.ts sapStepsOf). */
  private readonly sapStepOf: SapStepFn = (id, out) => {
    const a = this.states[id];
    if (a === undefined || !(a.wallIn > 0)) return false;
    const u = smoothstep(0, 1, a.wallIn);
    out.x = a.wallX * u;
    out.z = a.wallZ * u;
    return true;
  };
  /** Ragdoll tips (forearm space) of the citizens' long tools by tool group, per clip set. */
  private readonly toolTips = new Map<CombatSet, readonly (Tip | null)[]>();
  private readonly root: Root = { x: 0, y: 0, z: 0, cos: 1, sin: 0, scale: 1 };
  /** Scratch: where a man on a wall stands drawn (wallWalks.ts). */
  private readonly walkPoint: WalkPoint = { x: 0, y: 0, z: 0, inX: 0, inZ: 0, off: 0 };
  private readonly frustum = new THREE.Frustum();
  private readonly projScreen = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly color = new THREE.Color();
  /** Player colour of a fallen rider, for his horse. */
  private readonly fallColor = new THREE.Color();
  private readonly scratch = new Float32Array(BONES_SIZE);
  /** Player colour hex currently converted into `color` (-1 = none yet). */
  private colorHex = -1;
  private readonly statsData: UnitRenderStats = {
    soldiers: 0,
    visible: 0,
    posed: 0,
    drawCalls: 0,
    batches: 0,
    triangles: 0,
    corpses: 0,
    ragdolls: 0,
    cpuMs: 0,
  };
  private frame = 0;
  private clock = 0;
  /** Interpolated sim time of this frame (s). */
  private now = 0;
  private camX = 0;
  private camY = 0;
  private camZ = 0;
  /** Newest sim event handled. */
  private lastSeq: number;
  /** Pending blows (struct of arrays): strike time, attacker, target, kind. */
  private readonly blowAt = new Float64Array(STRIKE_CAP);
  private readonly blowBy = new Int32Array(STRIKE_CAP);
  private readonly blowTo = new Int32Array(STRIKE_CAP);
  private readonly blowKind = new Uint8Array(STRIKE_CAP);
  private blows = 0;
  private readonly onEvent = (e: SimEvent): void => this.handle(e);
  /** Fog of war: enemy squads out of the viewer's sight and sheltered squads are not drawn (TECH 24.7). */
  private readonly visibility: SquadVisibility;

  constructor(scene: THREE.Scene, world: World) {
    this.scene = scene;
    this.world = world;
    this.visibility = squadVisibility(world);
    this.crew = new DigCrew(world);
    this.sap = new SapCrew(world);
    provideSapSteps(world, this.sapStepOf);
    this.corpses.setScene(scene);
    this.mount = new MountRenderer(scene, world.map);
    this.carts = new CartRenderer(scene, world.map);
    this.chariots = new ChariotRenderer(scene, world.map);
    this.beasts = new BeastRenderer(scene, world, this.visibility);
    this.trails = new BladeTrails(scene);
    this.folk = new TownsfolkRenderer(scene, world, this.visibility);
    this.smiths = new ForgeSmithsRenderer(scene, world, this.visibility);
    this.lastSeq = world.events.lastSeq;
    // Build the visuals already on the field up front, so the first frames do not stall.
    for (const sq of world.squads) if (sq.type.mount !== 'beast') this.batchFor(sq.type);
  }

  /** Debug counters, updated every sync. */
  get stats(): Readonly<UnitRenderStats> {
    return this.statsData;
  }

  /** Cart counters (living carts, wrecks, draws), updated every sync. */
  get cartStats(): CartRenderer['stats'] {
    return this.carts.stats;
  }

  /** Chariot counters (living chariots, wrecks, draws), updated every sync. */
  get chariotStats(): ChariotRenderer['stats'] {
    return this.chariots.stats;
  }

  /**
   * Update all soldier instances for this frame.
   * alpha: interpolation between prev and current sim state (0..1).
   * dt: render frame seconds. strategicT: 0 close, 1 strategic (soldiers fade out).
   */
  /** Scale the LOD distances (graphics quality: lower quality animates distant soldiers more cheaply). */
  setLodScale(k: number): void {
    this.lodScale = Math.max(0.3, Math.min(2, k));
  }

  sync(alpha: number, dt: number, camera: THREE.Camera, strategicT: number): void {
    const t0 = performance.now();
    this.frame++;
    // A repeated or out of order frame time must not run the LOD clock or the animation backward.
    const step = dt > 0 ? dt : 0;
    this.clock += step;
    const world = this.world;
    const now = world.time - (1 - alpha) * SIM_DT;
    this.now = now;
    this.animator.beginFrame(step, now);
    this.mount.begin(step, strategicT);
    this.carts.begin(step, strategicT);
    this.chariots.begin(step, strategicT);
    this.beasts.begin(step, strategicT, now);
    this.trails.begin();
    this.chat.update(world);
    const ce = camera.matrixWorld.elements;
    this.camX = ce[12]!;
    this.camY = ce[13]!;
    this.camZ = ce[14]!;

    // Combat news since last frame, blows landing now, ragdolls and corpses.
    this.lastSeq = world.events.forEachSince(this.lastSeq, this.onEvent);
    this.landBlows();
    this.ragdolls.step(step, now, world.map);
    this.corpses.update(now);
    this.baker.foresee(world, step, this.hasSet);

    const stats = this.statsData;
    stats.soldiers = 0;
    stats.visible = 0;
    stats.posed = 0;
    stats.drawCalls = 0;
    stats.triangles = 0;
    stats.corpses = this.corpses.count;
    stats.ragdolls = this.ragdolls.active.length;

    const squads = world.squads;
    const batches = this.batchList;

    if (strategicT >= 1) {
      for (let i = 0; i < batches.length; i++) batches[i]!.hide();
      this.mount.commit();
      this.carts.commit();
      this.chariots.commit();
      this.beasts.commit();
      this.folk.hide();
      this.smiths.hide();
      this.finish(t0);
      return;
    }

    camera.updateMatrixWorld();
    this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen, camera.coordinateSystem, camera.reversedDepth);
    const camX = this.camX;
    const camY = this.camY;
    const camZ = this.camZ;

    // Tally living soldiers and corpses per visual and make room before writing.
    for (let i = 0; i < batches.length; i++) batches[i]!.count = 0;
    for (let s = 0; s < squads.length; s++) {
      const sq = squads[s]!;
      if (sq.type.mount === 'beast') continue;
      const b = this.batchFor(sq.type);
      const list = sq.soldiers;
      for (let i = 0; i < list.length; i++) if (list[i]!.alive) b.count++;
    }
    this.corpses.tally();
    const opacity = 1 - clamp(strategicT, 0, 1);
    for (let i = 0; i < batches.length; i++) {
      const b = batches[i]!;
      b.ensure(b.count);
      b.count = 0;
      b.setOpacity(opacity);
    }

    const map = world.map;
    const players = world.players;
    const tick = world.tick;
    const animator = this.animator;
    const root = this.root;
    const sphere = this.sphere;
    const frustum = this.frustum;
    const lockSq = LOCK_DIST * LOCK_DIST;
    const k = this.lodScale;
    const nearSq = LOD_NEAR * LOD_NEAR * k * k;
    const midSq = LOD_MID * LOD_MID * k * k;
    const farSq = LOD_FAR * LOD_FAR * k * k;
    const kVel = 1 - Math.exp(-step * VEL_RATE);
    const laddered = siegeStateOf(world).ladders.length > 0;
    const wp = this.walkPoint;

    for (let s = 0; s < squads.length; s++) {
      const sq = squads[s]!;
      const type = sq.type;
      if (type.mount === 'beast') {
        // Guard animals (play-test round 5) are drawn by BeastRenderer, not as rigid-part soldiers.
        const hex = players[sq.owner]?.color ?? 0x888888;
        if (hex !== this.colorHex) {
          this.colorHex = hex;
          this.color.setHex(hex);
        }
        this.beasts.squad(sq, alpha, this.color, frustum, !this.visibility.shown(sq));
        continue;
      }
      const b = this.batchFor(type);
      const set = this.setFor(type, b);
      // The old work elephant of the Khmer start is a caravan squad without a cart.
      const elephant = type.id === 'kh_elite' || sq.hauls === true;
      const haul = sq.haul !== undefined && !sq.destroyed ? this.haulLook(sq) : null;
      const onCart = type.mount === 'cart' && !elephant;
      // A llama's driver and a bearer walk (cartRig.ts).
      const pack = onCart ? packOf(type) : undefined;
      const mounted = type.mount === 'horse' || (onCart && pack === undefined) || elephant;
      const chariot = type.mount === 'chariot';
      const light = type.role === 'scout' || type.line === 'lightCav';
      const cartKind: CartKind = pack ?? (type.role === 'caravan' ? wagonKind(movingService(sq)) : 'supply');
      const working = set.work !== null;
      // Citizens with nothing to do talk, stretch and look round (round 18).
      const idle = working && resting(sq);
      const workplace = working && sq.job !== null && 'building' in sq.job ? world.getBuilding(sq.job.building) : undefined;
      // Field work: whether any of the squad digs now (only sets with work clips can show it).
      const digging = working && this.crew.begin(sq);
      // Siege work (round 16): the squad saps an enemy wall piece, or its army makes ladders.
      const sieging = working && !digging && this.sap.begin(sq);
      const thrown = set.itemGroup > 0;
      // Hidden squads keep animating (like soldiers off screen) but are culled.
      const hidden = !this.visibility.shown(sq);
      const owner = players[sq.owner];
      const hex = owner ? owner.color : 0x888888;
      if (hex !== this.colorHex) {
        this.colorHex = hex;
        this.color.setHex(hex);
      }
      const pr = this.color.r;
      const pg = this.color.g;
      const pb = this.color.b;
      const list = sq.soldiers;
      // Men on a wall stand on its top (0 on the ground).
      const lift = wallLift(sq, alpha);

      for (let i = 0; i < list.length; i++) {
        const so = list[i]!;
        if (!so.alive) continue;
        stats.soldiers++;
        let a = this.states[so.id];
        if (a === undefined) {
          a = new SoldierAnim(so.id, type.special === 'hero' ? HERO_SIZE : 1);
          this.states[so.id] = a;
        }
        if (a.batch !== b || a.set !== set) {
          a.batch = b;
          a.set = set;
          a.mounted = mounted;
          a.cart = onCart;
          a.chariot = chariot;
          a.light = light;
          a.elephant = elephant;
          a.haul = sq.hauls === true;
          // A citizen starts out with one of his tools; his first job picks the right one. Other sets
          // show only their own thrown item (a line upgrade must not keep the old set's group).
          if (set.kind === 'tool') {
            if (a.tool === 0) a.tool = ToolGroup.Hoe + (so.id % 4);
          } else {
            a.tool = set.itemGroup;
            a.thrown = false;
          }
        }
        a.frame = this.frame;
        a.so = so;
        a.pr = pr;
        a.pg = pg;
        a.pb = pb;
        animator.advance(a, so, alpha, tick);
        a.vel += (so.speed - a.vel) * kVel;
        // Hit-stop: the clips' clocks and the pose hold for a few frames. A new sim action (the
        // victim's flinch) still starts its clip, which waits for the freeze to end.
        const frozen = a.freeze > 0;
        if (frozen) {
          a.freeze--;
          updateCombat(a, so, sq, now, 0);
          stallCombat(a, step);
          if (!a.posed && a.act === 'swing') landSwing(a, so, now);
        } else updateCombat(a, so, sq, now, step);
        if (thrown) a.tool = heldItem(a, so, now);

        let sx = so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha;
        let sz = so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha;
        // A sapper is drawn stepped in to the foot of his wall piece (round 16; `siege` below moves the step).
        if (a.wallIn > 0) {
          const u = smoothstep(0, 1, a.wallIn);
          sx += a.wallX * u;
          sz += a.wallZ * u;
        }
        let sy: number;
        // Raised off the ground: on a wall's walk, crossing a laddered piece, or working a field.
        let raised = false;
        let climb = 0;
        let facing = so.prevFacing + a.dFacing * alpha;
        if (lift > 0 && drawnOnWall(world, sq, i, sx, sz, alpha, wp)) {
          sx = wp.x;
          sz = wp.z;
          sy = wp.y;
          raised = true;
        } else if (laddered && !mounted && !chariot && sq.gun === null) {
          sy = drawnOverLadder(world, sx, sz, wp, sq, so.slot);
          sx = wp.x;
          sz = wp.z;
          climb = wp.climb ?? 0;
          if (climb > 0) facing += angleDiff(facing, Math.atan2(wp.inX, wp.inZ)) * climb;
          raised = sy > surfaceAt(map, sx, sz) + 0.05;
        } else sy = surfaceAt(map, sx, sz);
        if (!raised && workplace?.type === 'farm' && workplace.state !== 'razed') {
          const y = fieldSurface(world, workplace, sx, sz);
          if (y !== undefined && y > sy) {
            sy = y;
            raised = true;
          }
        }
        a.beatKey = workKey(sq.id, so.slot);
        if (digging) facing += this.dig(a, so, sx, sz, facing, frozen ? 0 : step);
        else if (sieging || a.wallIn > 0) facing += this.siege(a, so, sq, sieging, facing, frozen ? 0 : step);
        else if (idle) facing += this.rest(a, so, sq, sx, sz, facing, frozen ? 0 : step);
        else if (working && (sq.job !== null || a.work > 0 || a.workTurn !== 0)) facing += this.work(a, so, sq, workplace, sx, sz, facing, frozen ? 0 : step);
        // A thrower digging in works with his hands: no fire pot in them.
        if (thrown && a.work > 0.05) a.tool = 0;
        if (a.down !== Down.None) this.updateDown(a, sx, sz, facing);

        // Where the body is drawn from.
        let x = sx;
        let y = sy;
        let z = sz;
        let cos = Math.cos(facing);
        let sin = Math.sin(facing);
        const k = a.scale;
        let grow = 0;
        let rise = b.centerY * k;
        let ahead = 0;
        if (a.down === Down.Rag) {
          const r = a.rag!;
          x = r.ax;
          y = r.ay;
          z = r.az;
          cos = 1;
          sin = 0;
          rise = 0.3;
        } else if (a.down === Down.GetUp) {
          const g = a.getUp!;
          const t = now - a.getUpStart;
          const u = smoothstep(0.3, 1, t / g.dur);
          x = a.gx + (sx - a.gx) * u;
          z = a.gz + (sz - a.gz) * u;
          y = raised ? sy : surfaceAt(map, x, z);
          const f = a.gFacing + angleDiff(a.gFacing, facing) * u;
          cos = Math.cos(f);
          sin = Math.sin(f);
        } else if (onCart) {
          // The cart reaches well ahead of its driver: cull it round its own middle.
          const m = this.carts.model(type.nation, cartKind);
          ahead = m.centerZ;
          grow = Math.max(0, m.radius - b.radius * k);
        } else if (chariot) {
          // So does a chariot's team, along the car's heading.
          const m = this.chariots.model(type.nation);
          ahead = m.centerZ;
          grow = Math.max(0, m.radius - b.radius * k);
        } else if (mounted) {
          grow = elephant ? 3 : MOUNT_RADIUS;
          rise += elephant ? 1.55 : MOUNT_LIFT;
        }
        const carFacing = chariot ? this.carHeading(a, so, facing, frozen ? 0 : step) : facing;
        // A sliding ragdoll can end up meters from its anchor: cull it around its pelvis.
        if (a.down === Down.Rag) sphere.center.set(x + a.bones[3]! * k, y + rise, z + a.bones[11]! * k);
        else if (chariot) sphere.center.set(x + Math.sin(carFacing) * ahead, y + rise, z + Math.cos(carFacing) * ahead);
        else sphere.center.set(x + sin * ahead, y + rise, z + cos * ahead);
        sphere.radius = b.radius * k + SHADOW_MARGIN + grow;
        if (hidden || !frustum.intersectsSphere(sphere)) continue;

        if (pack !== undefined && a.down === Down.None) this.carts.add(so.id, sx, sy, sz, facing, a.vel, a.stride, this.color, type.nation, pack);
        let seat: Seat | null = null;
        let stand: Stand | null = null;
        if (mounted && a.down === Down.None) {
          seat = onCart
            ? this.carts.add(so.id, sx, sy, sz, facing, a.vel, a.stride, this.color, type.nation, cartKind)
            : this.mount.add(so.id, sx, sy, sz, facing, a.vel, a.stride, this.color, type.nation, light, so.action === 'point' ? pawOf(this.now - so.actionStart) : 0, elephant, haul);
          y = sy + seat.y - HIP_HEIGHT * k;
          if (haul !== null) {
            // The mahout sits on the neck.
            x += sin * MAHOUT_AHEAD;
            z += cos * MAHOUT_AHEAD;
          }
          // The Last Bell (round 17): a loose elephant has nobody on its back.
          if (sq.riderless) continue;
        } else if (chariot && a.down === Down.None) {
          // The fighter stands at the car's stand point, facing his own way (over the side in a duel).
          stand = this.chariots.add(so.id, sx, sy, sz, carFacing, a.vel, this.color, type.nation);
          x = stand.x;
          y = stand.y;
          z = stand.z;
        }
        root.x = x;
        root.y = y;
        root.z = z;
        root.cos = cos;
        root.sin = sin;
        root.scale = k;

        // Level of detail: farther soldiers re-pose on a staggered, slower schedule.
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
        if (frozen && a.posed) repose = false;
        if (repose) {
          switch (a.down) {
            case Down.Rag:
              break;
            case Down.Fall:
              animator.evaluateBody(a, set.knock, now - a.downAt, 0);
              break;
            case Down.GetUp: {
              const t = now - a.getUpStart;
              animator.evaluateBody(a, a.getUp!, t, a.fromValid ? 1 - smoothstep(0, RISE_BLEND, t) : 0);
              break;
            }
            default:
              if (seat !== null) animator.evaluateRider(a, set.carry, seat, onCart || (elephant && haul === null));
              else if (stand !== null) animator.evaluateStanding(a, set.carry, stand, cos, sin);
              else {
                let lock: FootLock = d2 < lockSq ? FootLock.Hold : d2 < nearSq ? FootLock.Release : FootLock.Off;
                // A kneel moves the feet far from where they stood: let them follow the pose.
                if (lock === FootLock.Hold && (a.duck > 0 || (a.work > 0.02 && a.workClip !== null && a.workClip.legsReplace))) lock = FootLock.Release;
                // Terrain IK would pull feet back through a raised walk or field.
                if (raised) lock = FootLock.Off;
                animator.evaluate(a, b.carry, root, d2 < midSq && !raised ? map : null, lock, climb);
              }
          }
          stats.posed++;
        }

        a.rx = x;
        a.ry = y;
        a.rz = z;
        a.rc = cos;
        a.rs = sin;
        if (a.act === 'swing' && a.down === Down.None && d2 < midSq && (set.kind === 'sword' || set.kind === 'polearm')) {
          this.trails.add(a, now);
        }
        b.write(b.count++, a.bones, x, y, z, cos, sin, k, pr, pg, pb, encodeTone(a.tone, a.tool), d2);
      }
    }

    this.corpses.write(frustum, now, opacity, camX, camY, camZ);
    const arcs = this.trails.commit(opacity);
    if (arcs > 0) {
      stats.drawCalls++;
      stats.triangles += arcs;
    }

    for (let i = 0; i < batches.length; i++) {
      const b = batches[i]!;
      b.commit(this.lodScale);
      if (b.count > 0) {
        stats.drawCalls++;
        stats.visible += b.count;
        stats.triangles += b.triangles * b.count;
      }
    }
    this.mount.commit(this.frustum);
    this.carts.commit(this.frustum);
    this.chariots.commit(this.frustum);
    this.beasts.commit(this.frustum);
    const folk = this.folk;
    folk.sync(alpha, step, now, this.frustum, camX, camY, camZ, opacity, this.lodScale);
    stats.drawCalls += folk.drawCalls;
    stats.visible += folk.visible;
    stats.triangles += folk.triangles;
    const smiths = this.smiths;
    smiths.sync(alpha, step, now, this.frustum, camX, camY, camZ, opacity, this.lodScale);
    stats.drawCalls += smiths.drawCalls;
    stats.visible += smiths.visible;
    stats.triangles += smiths.triangles;

    if (this.frame % PRUNE_EVERY === 0) this.prune();
    this.finish(t0);
  }

  /** Remove every unit mesh from the scene and free GPU resources. */
  dispose(): void {
    dropSapSteps(this.world, this.sapStepOf);
    this.corpses.clear();
    for (const b of this.batchList) b.dispose();
    this.batchList.length = 0;
    this.batches.clear();
    for (const a of this.states) if (a?.rag) this.ragdolls.release(a.rag);
    this.states.length = 0;
    this.mount.dispose();
    this.carts.dispose();
    this.chariots.dispose();
    this.beasts.dispose();
    this.trails.dispose();
    this.folk.dispose();
    this.smiths.dispose();
    this.baker.dispose();
  }

  private batchFor(type: UnitTypeDef): VisualBatch {
    const id = type.visual;
    let b = this.batches.get(id);
    if (!b) {
      const def = VISUALS[id];
      const built = buildVisual(def);
      b = new VisualBatch(this.scene, id, built, carryFor(def.weapon, def.shield), START_CAPACITY);
      this.builts.set(id, built);
      this.batches.set(id, b);
      this.batchList.push(b);
      this.statsData.batches = this.batchList.length;
      b.combat = this.setFor(type, b);
    }
    return b;
  }

  /**
   * The clip set of a unit type: its visual's family, refined by its melee weapon and engine. Riders
   * and cart drivers get the seated sets; chariot fighters stand, so theirs are the foot sets.
   */
  private setFor(type: UnitTypeDef, b: VisualBatch): CombatSet {
    let s = this.sets.get(type.id);
    if (s === undefined) {
      // Baked ahead by the worker when it could foresee the type (clipBaker.ts), else baked now.
      s = this.baker.take(type.id) ?? typeSet(type, this.builts.get(b.visual)!);
      this.sets.set(type.id, s);
    }
    return s;
  }

  /**
   * A chariot's heading this frame. Out of a duel it follows the fighter's facing (the team pivots
   * the car); in a duel it holds while the fighter turns over the side, until the foe is far off.
   */
  private carHeading(a: SoldierAnim, so: Soldier, facing: number, dt: number): number {
    if (!a.carValid) {
      a.carFacing = facing;
      a.carValid = true;
      return facing;
    }
    let want = facing;
    if (so.foe >= 0) {
      const off = angleDiff(a.carFacing, facing);
      want = off > CAR_HOLD ? facing - CAR_SIDE : off < -CAR_HOLD ? facing + CAR_SIDE : a.carFacing;
    }
    const turn = angleDiff(a.carFacing, want);
    const max = CAR_TURN * dt;
    a.carFacing += turn > max ? max : turn < -max ? -max : turn;
    return a.carFacing;
  }

  // ---------------------------------------------------------------- sim events

  private handle(e: SimEvent): void {
    switch (e.kind) {
      case 'swing':
        if (e.result === 'kill') this.blow(e.attacker, e.target, Blow.Kill);
        else if (e.result === 'wound') {
          this.blow(e.attacker, e.target, Blow.Wound);
          const t = this.states[e.target];
          if (t !== undefined) t.woundTick = e.tick;
        } else if (e.result === 'parry' || e.result === 'shield') this.blow(e.attacker, e.target, Blow.Block);
        else if (e.result === 'armor') this.blow(e.attacker, e.target, Blow.Glance);
        else if (e.result === 'miss') {
          const t = this.states[e.target];
          if (t?.so?.alive && t.so.foe === e.attacker && t.so.action === 'none' && t.react === React.None && t.down === Down.None) {
            startReaction(t, React.Evade, this.now, this.states[e.attacker]?.so?.pos);
          }
        }
        break;
      case 'impact': {
        if (e.target < 0) break;
        const a = this.states[e.target];
        if (a === undefined) break;
        if (e.result === 'wound') {
          a.woundTick = e.tick;
          a.freeze = Math.max(a.freeze, STOP_WOUND);
          if (a.so?.action !== 'hit') startReaction(a, React.Flinch, this.now, e);
        } else if (e.result === 'shield' || e.result === 'armor') startReaction(a, React.Jolt, this.now, e);
        break;
      }
      case 'wound': {
        // Wounds without a blow or an impact event of their own (canister, round shot) still stop.
        const a = this.states[e.soldier];
        if (a === undefined || a.woundTick === e.tick) break;
        a.woundTick = e.tick;
        a.freeze = Math.max(a.freeze, STOP_WOUND);
        if (a.so?.action !== 'hit') startReaction(a, React.Flinch, this.now);
        break;
      }
      case 'death':
        // Round shot, stones and canister throw the body harder than the sim's 0 to 1 force (round 8).
        this.die(e.soldier, e.dirX, e.dirZ, deathPush(e.cause, e.force),
          e.kirikomi || e.maul || e.cause === 'roundshot' || e.cause === 'stone' || e.cause === 'canister' ? RAGDOLL_HEAVY_DIST : RAGDOLL_DIST,
          e.kirikomi || e.maul);
        break;
      case 'chargeImpact':
        for (const so of this.world.getSquad(e.squad)?.soldiers ?? []) {
          const a = this.states[so.id];
          if (a !== undefined && so.alive && Math.hypot(so.pos.x - e.x, so.pos.z - e.z) <= CHARGE_STOP_DIST) a.freeze = Math.max(a.freeze, STOP_CHARGE);
        }
        break;
      case 'knockdown':
        this.knockDown(e.soldier, e.dirX, e.dirZ, e.force);
        break;
      default:
        break;
    }
  }

  /** Queue a melee blow to land when the attacker's swing strikes. */
  private blow(attacker: number, target: number, kind: number): void {
    const now = this.now;
    const atk = this.states[attacker];
    let at = now;
    if (atk !== undefined && atk.set !== null && atk.so !== null) {
      // The sim reports the blow as it lands: a swing still winding up snaps to its strike. Should
      // a sim report it at the swing's start instead, the blow waits for the strike key.
      landSwing(atk, atk.so, now);
      const s = strikeTime(atk.set, atk.so);
      if (s > now && s < now + STRIKE_LATE) at = s;
    }
    if (kind === Blow.Kill) {
      const tgt = this.states[target];
      if (tgt !== undefined) tgt.strikeAt = at;
      // The death may have come first: hold its fall until the blow lands.
      const c = this.corpses.recent(target);
      if (c !== null && c.died >= now - 1e-6) {
        if (c.rag !== null) {
          c.rag.wakeAt = at;
          c.rag.hold = c.cut ? STOP_RUSH : STOP_KILL;
        } else if (c.fall !== null) c.fallAt = at;
      }
    }
    if (this.blows >= STRIKE_CAP) return;
    const i = this.blows++;
    this.blowAt[i] = at;
    this.blowBy[i] = attacker;
    this.blowTo[i] = target;
    this.blowKind[i] = kind;
  }

  /** Blows whose strike moment has come: hit-stop and reactions. */
  private landBlows(): void {
    const now = this.now;
    let i = 0;
    while (i < this.blows) {
      if (this.blowAt[i]! > now) {
        i++;
        continue;
      }
      const atk = this.states[this.blowBy[i]!];
      const tgt = this.states[this.blowTo[i]!];
      const rush = atk?.act === 'swing' && atk.set?.rush && atk.so?.actionDur === KIRIKOMI.swingDur;
      // Hit-stop must hold the strike, not the previous frame's wind-up. Invalidate the
      // attacker's cached pose just once so even a distant staggered update shows contact.
      if (atk?.act === 'swing' && (this.blowKind[i] === Blow.Kill || this.blowKind[i] === Blow.Wound)) atk.posed = false;
      switch (this.blowKind[i]) {
        case Blow.Kill:
          if (atk !== undefined) atk.freeze = Math.max(atk.freeze, rush ? STOP_RUSH : STOP_KILL);
          break;
        case Blow.Wound:
          if (atk !== undefined) atk.freeze = Math.max(atk.freeze, rush ? STOP_RUSH : STOP_WOUND);
          if (tgt !== undefined) {
            tgt.freeze = Math.max(tgt.freeze, STOP_WOUND);
            if (tgt.so?.action !== 'hit') startReaction(tgt, React.Flinch, now, atk?.so?.pos);
          }
          break;
        case Blow.Block:
          if (tgt !== undefined) startReaction(tgt, React.Jolt, now, atk?.so?.pos);
          if (atk !== undefined) startReaction(atk, React.Jolt, now, tgt?.so?.pos);
          break;
        case Blow.Glance:
          if (tgt !== undefined) startReaction(tgt, React.Jolt, now, atk?.so?.pos);
          break;
      }
      const last = --this.blows;
      this.blowAt[i] = this.blowAt[last]!;
      this.blowBy[i] = this.blowBy[last]!;
      this.blowTo[i] = this.blowTo[last]!;
      this.blowKind[i] = this.blowKind[last]!;
    }
  }

  /** Make sure `a.bones` and the drawn root are this soldier's pose now (he may have been off screen). */
  private ensurePose(a: SoldierAnim, so: Soldier): void {
    if (a.posed && this.animator.frameNo - a.poseFrame <= STALE_FRAMES) return;
    const map = this.world.map;
    const root = this.root;
    root.x = so.pos.x;
    root.z = so.pos.z;
    const sq = this.world.squadOfSoldier(so.id);
    root.y = surfaceAt(map, root.x, root.z);
    const wp = this.walkPoint;
    if (sq !== undefined && wallLift(sq) > 0 && drawnOnWall(this.world, sq, sq.soldiers.indexOf(so), so.pos.x, so.pos.z, 1, wp)) {
      root.x = wp.x;
      root.y = wp.y;
      root.z = wp.z;
    }
    root.cos = Math.cos(so.facing);
    root.sin = Math.sin(so.facing);
    root.scale = a.scale;
    if (a.mounted) {
      const seat = a.cart ? CART_SEAT : a.haul ? NECK_SEAT : a.elephant ? GUARD_SEAT : DEFAULT_SEAT;
      root.y += seat.y - HIP_HEIGHT * a.scale;
      this.animator.evaluateRider(a, a.set!.carry, seat, a.cart || (a.elephant && !a.haul));
    } else if (a.chariot) {
      // On his car at its stand point, as the chariot stands now.
      const d = this.chariots.model(nationOf(a.batch!.visual)).dims;
      const f = a.carValid ? a.carFacing : so.facing;
      const st = this.standTmp;
      st.x = so.pos.x + Math.cos(f) * d.stand[0] + Math.sin(f) * d.stand[1];
      st.z = so.pos.z + Math.cos(f) * d.stand[1] - Math.sin(f) * d.stand[0];
      st.y = root.y + d.floorY;
      st.facing = f;
      root.x = st.x;
      root.y = st.y;
      root.z = st.z;
      this.animator.evaluateStanding(a, a.set!.carry, st, root.cos, root.sin);
    } else this.animator.evaluate(a, a.batch!.carry, root, null, FootLock.Off);
    a.rx = root.x;
    a.ry = root.y;
    a.rz = root.z;
    a.rc = root.cos;
    a.rs = root.sin;
  }

  private near(x: number, y: number, z: number, reach = RAGDOLL_DIST): boolean {
    const dx = x - this.camX;
    const dy = y - this.camY;
    const dz = z - this.camZ;
    return dx * dx + dy * dy + dz * dz < reach * reach;
  }

  /**
   * A soldier died: his horse falls (a driver's cart stays as a wreck), his body becomes a ragdoll
   * (or a canned fall) and a corpse.
   */
  private die(id: number, dirX: number, dirZ: number, force: number, reach = RAGDOLL_DIST, split = false): void {
    const a = this.states[id];
    if (a === undefined) return;
    const so = a.so;
    // Fog of war (TECH 24.7): an enemy that falls out of the viewer's sight leaves no body, horse or wreck.
    if (so !== null && !this.visibility.seenAt(this.world.squadOfSoldier(id), so.pos.x, so.pos.z)) {
      if (a.rag !== null) this.ragdolls.release(a.rag);
      a.rag = null;
      a.down = Down.None;
      a.strikeAt = -1;
      return;
    }
    const b = a.batch;
    if ((a.mounted || a.chariot || a.cart) && so !== null && b !== null) {
      // fallAt also fells a horse that was culled or hidden lately (its pose would be stale); a
      // driver's cart is left where it stands as a wreck, and so is a fighter's chariot.
      const map = this.world.map;
      this.fallColor.setRGB(a.pr, a.pg, a.pb);
      const nation = nationOf(b.visual);
      const gy = surfaceAt(map, so.pos.x, so.pos.z);
      if (a.chariot) this.chariots.wreckAt(id, so.pos.x, gy, so.pos.z, a.carValid ? a.carFacing : so.facing, this.fallColor, nation, dirX, dirZ, force);
      else if (a.cart) this.carts.wreckAt(id, so.pos.x, gy, so.pos.z, so.facing, this.fallColor, nation, b.visual.endsWith('_caravan') ? packOf({ role: 'caravan', nation }) ?? 'caravan' : 'supply');
      else this.mount.fallAt(id, so.pos.x, gy, so.pos.z, so.facing, this.fallColor, nation, dirX, dirZ, force, a.light, a.elephant, a.haul);
    }
    const set = a.set;
    if (so === null || b === null || set === null) return;
    const now = this.now;
    // A blow still on its way lands first; then the body goes.
    const wake = a.strikeAt > now && a.strikeAt < now + STRIKE_LATE ? a.strikeAt : now;
    const stop = split ? STOP_RUSH : a.strikeAt >= now - 0.05 ? STOP_KILL : STOP_DEATH;
    a.strikeAt = -1;
    const c = this.corpses.add(id, b, now);
    c.k = a.scale;
    c.r = a.pr;
    c.g = a.pg;
    c.b = a.pb;
    c.tone = encodeTone(a.tone, a.tool);
    // A chariot fighter is thrown out over his own side of the car (its right).
    const heading = a.chariot && a.carValid ? a.carFacing : so.facing;
    const fwdX = Math.sin(heading);
    const fwdZ = Math.cos(heading);
    const side = a.chariot ? 1 : hash01(id * 31 + 3) < 0.5 ? -1 : 1;
    if (split) c.cut = side;
    const thrown = a.mounted || a.chariot;
    const map = this.world.map;

    // Already down: the same body keeps falling.
    if (a.down === Down.Rag && a.rag !== null) {
      const rag = a.rag;
      a.rag = null;
      a.down = Down.None;
      rag.push(dirX, dirZ, force * 0.6, fwdX, fwdZ, side, false, split);
      rag.wakeAt = wake;
      rag.hold = stop;
      c.rag = rag;
      c.x = rag.ax;
      c.y = rag.ay;
      c.z = rag.az;
      c.cos = 1;
      c.sin = 0;
      rag.write(c.bones);
      return;
    }
    a.down = Down.None;

    this.ensurePose(a, so);
    // A man killed on a wall falls off its inner side.
    const wsq = this.world.squadOfSoldier(id);
    const wp = this.walkPoint;
    const offWall = wsq !== undefined && wallLift(wsq) > 0 && drawnOnWall(this.world, wsq, wsq.soldiers.indexOf(so), so.pos.x, so.pos.z, 1, wp) && wp.off > 0;
    const rag = this.near(a.rx, a.ry, a.rz, reach) ? this.ragdolls.acquire() : null;
    if (rag !== null) {
      rag.init(a.bones, a.rx, a.ry, a.rz, a.rc, a.rs, a.scale, this.tipR(a, b), b.tipL, map);
      rag.carry((so.pos.x - so.prevPos.x) / SIM_DT, 0, (so.pos.z - so.prevPos.z) / SIM_DT);
      if (offWall) rag.carry(wp.inX * WALL_FALL_SPEED, 0, wp.inZ * WALL_FALL_SPEED);
      rag.push(dirX, dirZ, force, fwdX, fwdZ, side, thrown, split);
      rag.wakeAt = wake;
      rag.hold = stop;
      c.rag = rag;
      c.x = rag.ax;
      c.y = rag.ay;
      c.z = rag.az;
      c.cos = 1;
      c.sin = 0;
      rag.write(c.bones);
      return;
    }

    // Far away (or too many at once): a canned fall along the push.
    const l = Math.hypot(dirX, dirZ);
    const ux = l > 1e-6 ? dirX / l : -fwdX;
    const uz = l > 1e-6 ? dirZ / l : -fwdZ;
    const along = ux * fwdX + uz * fwdZ;
    let facing = so.facing;
    let clip = set.crumple;
    if (along < -0.35) clip = set.fallBack;
    else if (along > 0.35) clip = set.fallFwd;
    // The crumple drops onto the body's left (+x): turn it so that side faces the push.
    else facing = Math.atan2(-uz, ux);
    c.x = so.pos.x;
    c.z = so.pos.z;
    if (offWall) {
      c.x = wp.x + wp.inX * (wp.off + WALL_FALL_CLEAR);
      c.z = wp.z + wp.inZ * (wp.off + WALL_FALL_CLEAR);
    }
    c.y = surfaceAt(map, c.x, c.z);
    c.cos = Math.cos(facing);
    c.sin = Math.sin(facing);
    c.fall = clip;
    c.fallAt = wake;
    c.drop = thrown || offWall ? Math.max(0, a.ry - c.y) : 0;
    poseBody(clip, 0, c.bones);
  }

  /** A soldier was knocked flat by a charge: ragdoll (or canned fall) now, a get-up later. */
  private knockDown(id: number, dirX: number, dirZ: number, force: number): void {
    const a = this.states[id];
    if (a === undefined || a.so === null || a.batch === null || a.set === null) return;
    // Riders are rocked in the saddle by their knockdown action clip, chariot fighters on their car.
    if (a.mounted || a.chariot) {
      a.freeze = Math.max(a.freeze, STOP_KNOCK);
      return;
    }
    const so = a.so;
    const now = this.now;
    const dur = so.action === 'knockdown' ? so.actionStart + Math.max(MIN_DOWN, so.actionDur - GETUP_TIME) : now + KNOCK_TIME - GETUP_TIME;
    a.getUpAt = dur;
    const fwdX = Math.sin(so.facing);
    const fwdZ = Math.cos(so.facing);
    const side = hash01(id * 37 + 5) < 0.5 ? -1 : 1;
    if (a.down === Down.Rag && a.rag !== null) {
      a.rag.push(dirX, dirZ, force, fwdX, fwdZ, side, false);
      return;
    }
    this.ensurePose(a, so);
    a.cur.clear();
    a.prev.clear();
    a.react = React.None;
    a.freeze = 0;
    a.downAt = now;
    const rag = this.near(a.rx, a.ry, a.rz) ? this.ragdolls.acquire() : null;
    if (rag !== null) {
      rag.init(a.bones, a.rx, a.ry, a.rz, a.rc, a.rs, a.scale, this.tipR(a, a.batch), a.batch.tipL, this.world.map);
      rag.carry((so.pos.x - so.prevPos.x) / SIM_DT, 0, (so.pos.z - so.prevPos.z) / SIM_DT);
      rag.push(dirX, dirZ, force, fwdX, fwdZ, side, false);
      rag.wakeAt = now;
      rag.hold = STOP_KNOCK;
      rag.write(a.bones);
      a.rag = rag;
      a.down = Down.Rag;
    } else {
      a.down = Down.Fall;
      a.posed = false;
    }
  }

  /** Knockdown upkeep for a living soldier: ragdoll pose, then the get-up, then back to normal. */
  private updateDown(a: SoldierAnim, sx: number, sz: number, facing: number): void {
    const now = this.now;
    if (a.down === Down.Rag) {
      const rag = a.rag!;
      if (now >= rag.wakeAt) rag.write(a.bones);
      a.posed = true;
      if (now >= a.getUpAt) this.rise(a, sx, sz, facing);
    } else if (a.down === Down.Fall) {
      if (now >= a.getUpAt) this.rise(a, sx, sz, facing);
    } else if (a.down === Down.GetUp && now - a.getUpStart >= a.getUp!.dur) {
      a.down = Down.None;
      a.getUp = null;
      a.fromValid = false;
      a.lockFrame = -1;
      a.floorFrame = -1;
      // Re-pose now: the bones still hold the get-up's last frame.
      a.posed = false;
    }
  }

  /** Start getting up from where the body lies (ragdoll) or from the canned fall's end. */
  private rise(a: SoldierAnim, sx: number, sz: number, facing: number): void {
    const set = a.set!;
    const rag = a.rag;
    if (rag !== null) {
      const up = rag.chestUp();
      a.getUp = up ? set.getUpBack : set.getUpFront;
      // On the back he sits up toward his feet; face down he pushes up toward his head.
      const dx = rag.pelvisX - rag.neckX;
      const dz = rag.pelvisZ - rag.neckZ;
      const f = up ? Math.atan2(dx, dz) : Math.atan2(-dx, -dz);
      a.gx = rag.pelvisX;
      a.gz = rag.pelvisZ;
      a.gFacing = f;
      rag.write(this.scratch);
      const gy = surfaceAt(this.world.map, a.gx, a.gz);
      rebase(this.scratch, rag.ax, rag.ay, rag.az, a.gx, gy, a.gz, Math.cos(f), Math.sin(f), a.scale, a.from);
      a.fromValid = true;
      this.ragdolls.release(rag);
      a.rag = null;
    } else {
      // The canned fall ends on the back with the pelvis this far behind the feet.
      const back = -0.82 * a.scale;
      a.getUp = set.getUpBack;
      a.gFacing = facing;
      a.gx = sx + Math.sin(facing) * back;
      a.gz = sz + Math.cos(facing) * back;
      a.fromValid = false;
    }
    a.getUpStart = this.now;
    a.down = Down.GetUp;
    a.posed = false;
  }

  /**
   * Work of a civil soldier this frame: the clip of his job once he stands at his building, and the
   * tool it needs in his hand. Returns the facing turn (rad) that faces him to his work.
   */
  private work(a: SoldierAnim, so: Soldier, sq: Squad, bld: Building | undefined, sx: number, sz: number, facing: number, dt: number): number {
    const job = sq.job;
    let kind: Work = Work.None;
    let turn = 0;
    // Scholars round their city (play-test round 6): they talk, turned to each other, or read at a stop.
    const act = sq.type.role === 'scholar' ? scholarActivity(this.world, sq, TALK_AT) : -1;
    if (act >= 0) {
      if (act > 0 && a.down === Down.None && freeToWork(sq, so)) {
        kind = act === 2 ? Work.Talk : Work.Read;
        if (act === 2 && Math.abs(TALK_AT.x - sx) + Math.abs(TALK_AT.z - sz) > 0.05) turn = angleDiff(facing, Math.atan2(TALK_AT.x - sx, TALK_AT.z - sz));
      }
      updateWork(a, kind, turn, dt);
      return a.workTurn;
    }
    if (job !== null && bld !== undefined && bld.state !== 'razed') {
      const w = jobWork(job, bld, this.world);
      const k = w === null ? Work.None : w === 'read' ? Work.Read : workOfBeat(w);
      // A citizen takes the tool for the job as he sets out for it.
      if (a.set!.kind === 'tool') {
        const tool = toolFor(k);
        if (tool !== ToolGroup.None) a.tool = tool;
      }
      // The same rule as the work effects and sounds (workSites), so every blow seen is heard.
      // Woodcutters chop their tree and miners their deposit (play-test round 5), else the building.
      const aim = k !== Work.None ? aimedWork(this.world, sq, sx, sz, facing, WORK_DIR) : 0;
      if (k !== Work.None && a.down === Down.None && freeToWork(sq, so) && (aim > 0 || (aim < 0 && atWork(bld, sx, sz)))) {
        kind = k;
        // Face the nearest point of the footprint, not its middle: a long wall piece is worked along
        // its length (the same direction the work effects strike along).
        if (aim < 0) strikeDir(bld, sx, sz, facing, WORK_DIR);
        turn = angleDiff(facing, Math.atan2(WORK_DIR.x, WORK_DIR.z));
      }
    }
    updateWork(a, kind, turn, dt);
    return a.workTurn;
  }

  /** What the Khmer work elephant does now, and its piles of logs. */
  private haulLook(sq: Squad): HaulLook {
    const { viewer } = this.visibility;
    const look = { haul: sq.haul!, now: this.now, own: viewer < 0 || allied(this.world, viewer, sq.owner) };
    this.mount.haulPiles(look);
    return look;
  }

  /** An idle citizen: he talks to the one beside him or passes the time on his own. Returns the facing turn (rad). */
  private rest(a: SoldierAnim, so: Soldier, sq: Squad, sx: number, sz: number, facing: number, dt: number): number {
    let kind: Work = Work.None;
    let turn = 0;
    if (a.down === Down.None && freeToWork(sq, so)) {
      const p = this.chat.talksTo(sq, this.now);
      kind = p !== undefined ? Work.Talk : Work.Rest;
      if (p !== undefined) turn = angleDiff(facing, Math.atan2(p.anchor.x - sx, p.anchor.z - sz));
    }
    updateWork(a, kind, turn, dt);
    return a.workTurn;
  }

  /**
   * Field work of a soldier of a digging squad (after `crew.begin`): the work clip of the work he is
   * at, turned to face it, with the right tool in an engineer's hand. Returns the facing turn (rad).
   */
  private dig(a: SoldierAnim, so: Soldier, sx: number, sz: number, facing: number, dt: number): number {
    const crew = this.crew;
    const f = crew.workOf(so);
    let kind: Work = Work.None;
    let turn = 0;
    if ((f !== null || crew.acting(so)) && a.down === Down.None) {
      kind = workOfBeat(f !== null ? fieldStrokeOf(f.kind) : 'hammer');
      if (a.set!.kind === 'tool') a.tool = toolFor(kind);
      if (f !== null) {
        workDir(f, sx, sz, facing, WORK_DIR);
        turn = angleDiff(facing, Math.atan2(WORK_DIR.x, WORK_DIR.z));
      }
    }
    updateWork(a, kind, turn, dt);
    return a.workTurn;
  }

  /**
   * Siege work of a soldier (round 16, after `sap.begin`; `on` false once his squad's work ended): a man
   * within reach of the wall piece his squad saps steps in to its foot and strikes it on the sapper's beat
   * (he stays there through a torch throw); the others hammer while their army makes ladders. Returns the
   * facing turn (rad). The same rule as the work effects and sounds (effects/siegeWork.ts SiegeWorkScan).
   */
  private siege(a: SoldierAnim, so: Soldier, sq: Squad, on: boolean, facing: number, dt: number): number {
    const crew = this.sap;
    let kind: Work = Work.None;
    let turn = 0;
    let stepIn = false;
    if (on && a.down === Down.None) {
      // The sim's place, not the drawn one: his step in must not move him out of his own reach.
      const job = crew.jobOf(so, so.pos.x, so.pos.z);
      const free = freeToWork(sq, so);
      if (job === SiegeJob.Sap && (free || (so.action === 'torch' && so.foe < 0 && !sq.engaged))) {
        stepIn = true;
        const reach = sapStep(crew.dist);
        a.wallX = crew.dx * reach;
        a.wallZ = crew.dz * reach;
        if (free) {
          kind = workOfBeat(SAP_BEAT);
          turn = angleDiff(facing, Math.atan2(crew.dx, crew.dz));
        }
      } else if (job === SiegeJob.Ladder && free) kind = workOfBeat(LADDER_BEAT);
    }
    if (dt > 0) a.wallIn = stepIn ? Math.min(1, a.wallIn + dt / WALL_IN_TIME) : Math.max(0, a.wallIn - dt / WALL_OUT_TIME);
    updateWork(a, kind, turn, dt);
    return a.workTurn;
  }

  /**
   * Ragdoll tip of the right hand item. A citizen's tools are swappable, so his visual has none:
   * the tool in his hand gives it (all run along the set's tool axis from the fist).
   */
  private tipR(a: SoldierAnim, b: VisualBatch): Tip | null {
    const set = a.set;
    if (set === null || set.kind !== 'tool' || set.axisR === null || a.tool <= 0) return b.tipR;
    let tips = this.toolTips.get(set);
    if (tips === undefined) {
      const ax = set.axisR;
      tips = TOOL_REACH.map((r): Tip | null => (r > LONG_TOOL ? [GRIP[0] + ax[0] * r, GRIP[1] + ax[1] * r, GRIP[2] + ax[2] * r] : null));
      this.toolTips.set(set, tips);
    }
    return tips[a.tool] ?? null;
  }

  /** Drop animation state of soldiers not seen for a while (dead or removed). */
  private prune(): void {
    const cutoff = this.frame - PRUNE_EVERY;
    const states = this.states;
    for (let i = 0; i < states.length; i++) {
      const a = states[i];
      if (a === undefined || a.frame >= cutoff) continue;
      if (a.rag !== null) this.ragdolls.release(a.rag);
      states[i] = undefined;
    }
  }

  private finish(t0: number): void {
    const ms = performance.now() - t0;
    this.statsData.cpuMs += (ms - this.statsData.cpuMs) * 0.1;
  }
}

/** The tool a citizen holds for a work kind. */
function toolFor(kind: Work): number {
  switch (kind) {
    case Work.Hoe:
      return ToolGroup.Hoe;
    case Work.Chop:
      return ToolGroup.Axe;
    case Work.Pick:
      return ToolGroup.Pick;
    case Work.Hammer:
      return ToolGroup.Hammer;
    default:
      return ToolGroup.None;
  }
}

/** The nation of a visual, from its id prefix. */
const visualNations = new Map<string, NationId>(EXPANSION_IDS.map(n => [HORIZON[n].code, n]));
function nationOf(visual: VisualId): NationId {
  const nation = visualNations.get(visual.slice(0, 2));
  if (nation) return nation;
  return visual.startsWith('jp_') ? 'japan' : visual.startsWith('eg_') ? 'egypt' : visual.startsWith('ro_') ? 'rome' : 'england';
}
