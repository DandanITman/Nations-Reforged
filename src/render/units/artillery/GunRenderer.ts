// Crewed pieces (docs/TECH.md sections 11, 15.5 to 15.8 and 23.4): field guns and siege engines.
// Draws squad.gun for every crew squad, one instanced draw per piece model (rams per crew nation).
// Each piece is interpolated between sim ticks, sits on the ground and pitches and rolls with it,
// and rolls its wheels by the distance moved. A gun raises its trail while limbered, lays its barrel
// and kicks back when it fires. A siege engine stows while moving and plays its own cycle from the
// sim fields: trebuchet arms swing (timed so the stone leaves as the sim launches it) and are wound
// back over the reload, bolt throwers snap and wind their strings, bombards kick hard, rams strike
// the structure they batter once per blow and ladders rise while the crew raises them, leaning on
// the wall top. A piece whose crew is gone stays as a broken wreck for 60 s, then sinks away.

import * as THREE from 'three';
import { clamp } from '../../../core/math';
import { RANGED } from '../../../data/weapons';
import { rectDistance } from '../../../sim/cities/geometry';
import { surfaceAt } from '../../../sim/map/heightfield';
import type { Building, Gun, Squad } from '../../../sim/types';
import { LADDER_RAISE } from '../../../sim/combat/constants';
import type { World } from '../../../sim/World';
import { SIM_DT } from '../../../sim/World';
import { squadVisibility, type SquadVisibility } from '../../fog/visibility';
import { compose, copy34, M34, mul } from '../mount/mat34';
import { RigidBatch } from '../mount/rigidBatch';
import { armAngle, easeBack, RAM_STRIKE, ramSwing } from './engineAnim';
import { EnginePoser, LIMBER_HEIGHT } from './enginePose';
import { buildPiece, GB, PIECE_KEYS, pieceKey, type GunModel, type PieceKey } from './gunModels';
import { PieceState } from './pieceState';
import { recoilKick, recoilJump, recoilRock } from './recoil';
import { ENGINE_BONES, type EngineRig, type LadderRig, type RamRig } from './rig';

const MODEL_INDEX = Object.fromEntries(PIECE_KEYS.map((k, i) => [k, i])) as Record<PieceKey, number>;

/** Seconds a wreck stays, then sinks over SINK_TIME until its top (pennant staff included) is SINK_MARGIN (m) under. */
const WRECK_KEEP = 60;
const SINK_TIME = 3;
const SINK_MARGIN = 0.2;
/** Share of the trail's tilt the barrel takes back while limbered. */
const LIMBER_LEVEL = 0.7;
/** Setup seconds over which a gun lowers its trail, and an engine readies itself. */
const LOWER_TIME = 3;
const ENGINE_READY_TIME = 5;
/** Trail raise and lower speed (share per second), barrel laying speed (rad/s). */
const LIMBER_RATE = 0.9;
const LAY_RATE = 0.5;
/** Barrel elevation limits (rad) and the resting elevation without a target. */
const ELEV_MIN = -0.1;
const ELEV_MAX = 0.3;
const ELEV_REST = 0.02;
/** Target height aimed at above its ground (m), and the share of a wall's height aimed at. */
const AIM_HEIGHT = 1;
const AIM_WALL = 0.6;
const GRAVITY = 9.81;
/** Moves longer than this between frames are teleports (no wheel spin). */
const TELEPORT = 5;
/** Ground samples for the piece's pitch (along) and roll (across), half spacing (m). */
const SLOPE_Z = 1;
const SLOPE_X = 0.6;
/** A sim shot this close (s) to the time the crew's clips foretold is the foreseen shot. */
const DUE_SLACK = 0.25;
/** Ram: readiness rate (share per second), how long after a blow it stays drawn back, sway while rolling. */
const RAM_READY_RATE = 0.7;
const RAM_HOT = 8;
const RAM_SWAY = 0.06;
/**
 * Ladder: it follows the sim's raise (the crew's work clip, see ladderRaising); it rises no faster
 * than over LADDER_RISE and falls over LADDER_FALL. Lean limits and rate (rad, rad/s), and how far
 * above the wall top it crosses the wall face (m).
 */
const LADDER_RISE = LADDER_RAISE;
const LADDER_FALL = 2.5;
const LEAN_MIN = (45 * Math.PI) / 180;
const LEAN_MAX = (76 * Math.PI) / 180;
const LEAN_RATE = 0.3;
const LADDER_OVER = 0.3;

export interface GunRenderStats {
  guns: number;
  wrecks: number;
  drawn: number;
  drawCalls: number;
}

export class GunRenderer {
  private readonly world: World;
  private readonly models: GunModel[] = [];
  private readonly batches: RigidBatch[] = [];
  /** Bone floats of the piece being posed, and one view of it per model (its bone count). */
  private readonly bones = new Float32Array(ENGINE_BONES * M34);
  private readonly views: Float32Array[] = [];
  /** Highest point of each model in any pose a wreck can take (sink depth). */
  private readonly tops: number[] = [];
  /** Distance of each model's culling centre from its root: how far a tilt can move the centre. */
  private readonly cullArm: number[] = [];
  private readonly states = new Map<number, PieceState>();
  private readonly list: PieceState[] = [];
  private readonly poser = new EnginePoser();
  private readonly color = new THREE.Color();
  private readonly frustum = new THREE.Frustum();
  private readonly projScreen = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly G = new Float64Array(M34);
  private readonly C = new Float64Array(M34);
  private readonly L = new Float64Array(M34);
  private readonly rootV = new Float64Array(6);
  /** Aim point found by aimAt (x, ground plus aim height, z). */
  private aimX = 0;
  private aimY = 0;
  private aimZ = 0;
  private frame = 0;
  private readonly statsData: GunRenderStats = { guns: 0, wrecks: 0, drawn: 0, drawCalls: 0 };
  /** Fog of war: enemy pieces out of the viewer's sight are not drawn (TECH 24.7). */
  private readonly visibility: SquadVisibility;
  /** Squad ids of pieces hidden from the viewer when last alive (their wrecks stay hidden too). */
  private readonly unseen = new Set<number>();

  constructor(scene: THREE.Scene, world: World) {
    this.world = world;
    this.visibility = squadVisibility(world);
    for (const key of PIECE_KEYS) {
      const m = buildPiece(key);
      this.models.push(m);
      this.views.push(this.bones.subarray(0, m.bones * M34));
      const rig = m.rig;
      let top = m.built.max[1];
      if (rig !== null && rig.kind === 'arm') top = Math.max(top, rig.pivot[1] + rig.short * Math.sin(-rig.cocked) + 0.6);
      this.tops.push(top);
      this.cullArm.push(Math.hypot(m.cull[0], m.cull[1], m.cull[2]));
      this.batches.push(new RigidBatch(scene, `guns:${key}`, m.built.geometry, m.bones, m.rig === null ? 8 : 4));
    }
  }

  /** Debug counters, updated every sync. */
  get stats(): Readonly<GunRenderStats> {
    return this.statsData;
  }

  sync(alpha: number, dt: number, camera: THREE.Camera, strategicT: number): void {
    this.frame++;
    const world = this.world;
    const map = world.map;
    const players = world.players;
    if (!(dt > 0)) dt = 0;
    const time = world.time - SIM_DT * (1 - clamp(alpha, 0, 1));

    // Living pieces: follow their squads.
    const squads = world.squads;
    for (let i = 0; i < squads.length; i++) {
      const sq = squads[i]!;
      const gun = sq.gun;
      const id = sq.type.gun;
      if (gun === null || id === null) continue;
      let st = this.states.get(sq.id);
      if (st === undefined) {
        const model = MODEL_INDEX[pieceKey(id, sq.type.nation)];
        st = new PieceState(sq.id, model, this.models[model]!.rig === null ? ELEV_REST : 0);
        this.states.set(sq.id, st);
        this.list.push(st);
      }
      st.frame = this.frame;
      if (this.visibility.shown(sq)) this.unseen.delete(sq.id);
      else this.unseen.add(sq.id);
      const owner = players[sq.owner];
      this.color.setHex(owner ? owner.color : 0x888888);
      st.paint[0] = this.color.r;
      st.paint[1] = this.color.g;
      st.paint[2] = this.color.b;
      const m = this.models[st.model]!;
      // Field guns kick from the shot itself; engines keep their own shot clock (engine()).
      if (m.rig === null && gun.firedAt !== st.firedAt) {
        st.firedAt = gun.firedAt;
        st.p = gun.firedAt >= 0 ? 0 : 1;
      }

      const x = gun.prevPos.x + (gun.pos.x - gun.prevPos.x) * alpha;
      const z = gun.prevPos.z + (gun.pos.z - gun.prevPos.z) * alpha;
      let df = gun.facing - gun.prevFacing;
      df -= Math.round(df / (Math.PI * 2)) * Math.PI * 2;
      const facing = gun.prevFacing + df * alpha;
      const sf = Math.sin(facing);
      const cf = Math.cos(facing);

      // Wheels roll with the distance moved; turning on the spot turns them against each other.
      const first = !st.seen;
      if (!first && m.wheelR > 0) {
        const dx = x - st.x;
        const dz = z - st.z;
        if (dx * dx + dz * dz < TELEPORT * TELEPORT) {
          const along = dx * sf + dz * cf;
          let turn = facing - st.facing;
          turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
          st.wheelL += (along - turn * m.halfTrack) / m.wheelR;
          st.wheelR += (along + turn * m.halfTrack) / m.wheelR;
        }
      }
      st.seen = true;
      st.x = x;
      st.z = z;
      st.facing = facing;
      st.y = surfaceAt(map, x, z);
      st.gz = clamp((surfaceAt(map, x + sf * SLOPE_Z, z + cf * SLOPE_Z) - surfaceAt(map, x - sf * SLOPE_Z, z - cf * SLOPE_Z)) / (2 * SLOPE_Z), -0.6, 0.6);
      st.gx = clamp((surfaceAt(map, x + cf * SLOPE_X, z - sf * SLOPE_X) - surfaceAt(map, x - cf * SLOPE_X, z + sf * SLOPE_X)) / (2 * SLOPE_X), -0.6, 0.6);

      // Trail: up while limbered, coming down over the last seconds of setup, down when deployed.
      // An engine readies over its last seconds of setup; one with no setup is stowed while it moves.
      // A piece seen for the first time (a new squad, or a load) starts in its current state.
      let want: number;
      if (m.rig === null) want = gun.deployed ? 0 : clamp(gun.setupLeft / LOWER_TIME, 0, 1);
      else want = gun.deployed ? 0 : gun.setupLeft > 0 ? clamp(gun.setupLeft / ENGINE_READY_TIME, 0, 1) : 1;
      const step = LIMBER_RATE * dt;
      st.limb = first ? want : st.limb + clamp(want - st.limb, -step, step);

      if (m.rig === null || m.rig.kind === 'bolt' || m.rig.kind === 'bombard') this.lay(st, m, sq, gun, alpha, dt, first);
      if (m.rig !== null) this.engine(st, m, sq, gun, time, dt, first);
    }

    // Pieces whose squads are gone become wrecks, then sink and go.
    const list = this.list;
    let w = 0;
    let wrecks = 0;
    for (let i = 0; i < list.length; i++) {
      const st = list[i]!;
      if (st.frame !== this.frame) {
        if (!st.wreck) {
          st.wreck = true;
          st.age = 0;
          st.paint[4] = 0.42;
          st.paint[5] = 0.4;
          st.paint[6] = 0.38;
          st.paint[0] *= 0.55;
          st.paint[1] *= 0.55;
          st.paint[2] *= 0.55;
        }
        st.age += dt;
        if (st.age > WRECK_KEEP + SINK_TIME) {
          this.states.delete(st.squad);
          this.unseen.delete(st.squad);
          continue;
        }
        wrecks++;
      }
      list[w++] = st;
    }
    list.length = w;

    const stats = this.statsData;
    stats.guns = list.length - wrecks;
    stats.wrecks = wrecks;
    stats.drawn = 0;
    stats.drawCalls = 0;
    const batches = this.batches;
    for (const b of batches) b.count = 0;
    if (strategicT >= 1) {
      for (const b of batches) b.hide();
      return;
    }
    const opacity = 1 - clamp(strategicT, 0, 1);
    for (const b of batches) b.setOpacity(opacity);

    camera.updateMatrixWorld();
    this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen, camera.coordinateSystem, camera.reversedDepth);
    for (let i = 0; i < list.length; i++) {
      const st = list[i]!;
      const m = this.models[st.model]!;
      const sf = Math.sin(st.facing);
      const cf = Math.cos(st.facing);
      const c = m.cull;
      this.sphere.center.set(st.x + c[2] * sf + c[0] * cf, st.y + c[1], st.z + c[2] * cf - c[0] * sf);
      // The ground pitch and roll (and a wreck's tilt) swing the centre about the root: a tall
      // trebuchet on a slope leans metres off its upright centre.
      const tilt = Math.abs(st.gz) + Math.abs(st.gx) + (st.wreck ? 0.35 : 0);
      this.sphere.radius = m.radius + 1 + this.cullArm[st.model]! * tilt;
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      // Hidden pieces, and wrecks of pieces lost out of sight.
      if (this.unseen.has(st.squad)) continue;
      if (m.rig === null) {
        if (st.wreck) this.poseGunWreck(st, m);
        else this.poseGun(st, m, time);
      } else if (st.wreck) this.poser.poseWreck(st, m, this.bones);
      else this.poser.pose(st, m, time, this.bones);
      const b = batches[st.model]!;
      const k = b.next();
      const r = this.rootV;
      r[0] = st.x;
      r[1] = st.y - (st.wreck && st.age > WRECK_KEEP ? ((st.age - WRECK_KEEP) / SINK_TIME) * (this.tops[st.model]! + SINK_MARGIN) : 0);
      r[2] = st.z;
      r[3] = cf;
      r[4] = sf;
      r[5] = 1;
      b.rootFrom(k, r);
      b.data.set(this.views[st.model]!, b.bonesAt(k));
      b.paintFrom(k, st.paint);
      stats.drawn++;
    }
    for (const b of batches) {
      b.commit();
      if (b.count > 0) stats.drawCalls++;
    }
  }

  dispose(): void {
    for (const b of this.batches) b.dispose();
    this.batches.length = 0;
    this.states.clear();
    this.unseen.clear();
    this.list.length = 0;
  }

  /**
   * Barrel or stock laying: on the target squad or structure while deployed; limbered, a trail
   * piece keeps its barrel nearer level than the tipped carriage so a long barrel clears the ground.
   */
  private lay(st: PieceState, m: GunModel, sq: Squad, gun: Gun, alpha: number, dt: number, first: boolean): void {
    let elev = m.trail ? Math.atan2(LIMBER_HEIGHT, -m.trailZ) * st.limb * LIMBER_LEVEL : 0;
    if (gun.deployed) {
      elev = m.rig === null ? ELEV_REST : 0;
      if (this.aimAt(sq, alpha)) {
        const d = Math.max(1, Math.hypot(this.aimX - st.x, this.aimZ - st.z));
        const dh = this.aimY - (st.y + m.trunnion[1]);
        const v = sq.type.ranged !== null ? RANGED[sq.type.ranged].speed : RANGED.cannon.speed;
        elev = Math.atan2(dh, d) + 0.5 * Math.asin(Math.min(1, (GRAVITY * d) / (v * v)));
      }
      elev = clamp(elev, ELEV_MIN, ELEV_MAX) - Math.atan(st.gz);
    }
    const lay = LAY_RATE * dt;
    st.elev = first ? elev : st.elev + clamp(elev - st.elev, -lay, lay);
  }

  /**
   * Aim point of a squad: like the sim (TECH 23.2), the structure it attacks when its weapon can hurt
   * structures, else its target squad's anchor, else the structure.
   */
  private aimAt(sq: Squad, alpha: number): boolean {
    const world = this.world;
    const b = this.target(sq);
    const walls = sq.type.ranged !== null && RANGED[sq.type.ranged].structure > 0;
    if (b !== null && walls) return this.aimAtBuilding(b);
    const target = sq.target >= 0 ? world.getSquad(sq.target) : undefined;
    if (target !== undefined) {
      this.aimX = target.prevAnchor.x + (target.anchor.x - target.prevAnchor.x) * alpha;
      this.aimZ = target.prevAnchor.z + (target.anchor.z - target.prevAnchor.z) * alpha;
      this.aimY = surfaceAt(world.map, this.aimX, this.aimZ) + AIM_HEIGHT;
      return true;
    }
    return b !== null && this.aimAtBuilding(b);
  }

  private aimAtBuilding(b: Building): boolean {
    this.aimX = b.x;
    this.aimZ = b.z;
    this.aimY = surfaceAt(this.world.map, b.x, b.z) + (b.fort !== null ? b.fort.height * AIM_WALL : 2.5);
    return true;
  }

  /** The structure a squad attacks, while the sim would still attack it (standing, seen, not its own); else null. */
  private target(sq: Squad): Building | null {
    if (sq.targetBuilding < 0) return null;
    const b = this.world.getBuilding(sq.targetBuilding);
    return b !== undefined && b.state !== 'razed' && b.owner !== sq.owner && !b.concealed ? b : null;
  }

  /**
   * Shot clock of an engine. A trebuchet's stone leaves partway into its swing and a ram's blow lands
   * partway into its stroke, while the sim launches the stone when the gunner's aim ends and lands a
   * blow when the crew's work runs out. So the swing or stroke starts that much early, timed from the
   * crew's clips, and the sim's shot (`firedAt`) confirms it: the stone leaves the sling as the sim
   * launches it, and the log strikes as the blow lands. A foreseen shot that never comes eases back.
   */
  private shotClock(st: PieceState, rig: EngineRig, sq: Squad, gun: Gun, time: number): void {
    const lead = rig.kind === 'arm' ? rig.swing * rig.releaseU : rig.kind === 'ram' ? RAM_STRIKE : 0;
    if (gun.firedAt !== st.firedAt) {
      const foreseen = lead > 0 && st.due >= 0 && Math.abs(gun.firedAt - st.due) <= DUE_SLACK;
      st.firedAt = gun.firedAt;
      st.p = gun.firedAt >= 0 ? 0 : 1;
      st.reloadSeen = false;
      if (!st.pre || !foreseen) st.logFrom = st.log;
      st.shot = gun.firedAt >= 0;
      st.at = foreseen ? st.due - lead : gun.firedAt;
      st.rel = foreseen ? lead : 0;
      st.pre = false;
      st.due = -1;
      return;
    }
    if (lead <= 0) return;
    const due = gun.deployed ? this.dueOf(sq, rig.kind === 'ram') : -1;
    if (due > st.firedAt + DUE_SLACK) {
      // The crew is about to loose a shot or land a blow. A motion already under way for another
      // time is dropped.
      if (st.pre && Math.abs(due - st.due) > DUE_SLACK) this.dropMotion(st, rig, time);
      if (!st.pre) st.due = due;
    } else if (st.due >= 0) {
      if (st.pre) this.dropMotion(st, rig, time);
      st.due = -1;
    }
    if (st.due >= 0 && !st.pre && time >= st.due - lead) {
      st.pre = true;
      st.preAt = st.due - lead;
      st.rel = lead;
      st.logFrom = st.log;
    }
  }

  /**
   * Sim time the crew's next shot or blow is due, or -1: the gunner's aim ends with the shot
   * (artillery); a ram crew's work at the ram runs out with the blow (siege).
   */
  private dueOf(sq: Squad, ram: boolean): number {
    const soldiers = sq.soldiers;
    for (let i = 0; i < soldiers.length; i++) {
      const so = soldiers[i]!;
      if (!so.alive || so.foe !== -1) continue;
      if (ram ? so.action === 'reload' : so.action === 'aim') return so.actionStart + so.actionDur;
    }
    return -1;
  }

  /** A foreseen shot did not come: the arm or log eases back from where its motion had got to. */
  private dropMotion(st: PieceState, rig: EngineRig, time: number): void {
    st.blendFrom = rig.kind === 'arm' ? armAngle(rig, time - st.preAt, 0) : st.log;
    st.blendAt = time;
    st.pre = false;
  }

  /** Forward swing (rad) that carries the ram's head from where it hangs to the face of `b`. */
  private ramStrike(st: PieceState, rig: RamRig, b: Building): number {
    const hx = st.x + Math.sin(st.facing) * rig.head;
    const hz = st.z + Math.cos(st.facing) * rig.head;
    const gap = rectDistance(hx, hz, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot);
    return Math.asin(Math.min(Math.sin(rig.maxStrike), gap / rig.hangLen));
  }

  /**
   * Share of the ladder raise done (0 to 1) while the crew raises it. The sim starts the crew's work
   * clip when the raise starts and stretches it to end when the ladder stands (siege.ts stepLadder), so
   * the time worked over the clip's length is the sim's raise share, whatever the sim's raise rate.
   */
  private ladderRaising(sq: Squad): number {
    const now = this.world.time;
    const soldiers = sq.soldiers;
    let done = 0;
    for (let i = 0; i < soldiers.length; i++) {
      const so = soldiers[i]!;
      // A clip already past its end is stale (a man down when the raise stopped), not a raise.
      if (!so.alive || so.foe !== -1 || so.action !== 'reload' || so.actionDur <= 0 || now > so.actionStart + so.actionDur) continue;
      const d = clamp((now - so.actionStart) / so.actionDur, 0, 1);
      if (d > done) done = d;
    }
    return done;
  }

  /**
   * Lean (rad above the cart) that lays the ladder over the top of wall `b`, `height` m high: it
   * crosses the wall face just above the top, or rests on the face when it is too short to reach.
   */
  private ladderLean(st: PieceState, rig: LadderRig, b: Building, height: number): number {
    const sf = Math.sin(st.facing);
    const cf = Math.cos(st.facing);
    const h = rig.hinge;
    const fx = st.x + sf * h[2] + cf * h[0];
    const fz = st.z + cf * h[2] - sf * h[0];
    const d = Math.max(0.3, rectDistance(fx, fz, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot));
    const rise = surfaceAt(this.world.map, b.x, b.z) + height + LADDER_OVER - (st.y + h[1]);
    const lean = d * d + rise * rise <= rig.length * rig.length ? Math.atan2(rise, d) : Math.acos(Math.min(1, d / rig.length));
    return clamp(lean - Math.atan(st.gz), LEAN_MIN, LEAN_MAX);
  }

  /** Engine state carried between frames: shot clock, reload progress, ram readiness and swing, ladder raise. */
  private engine(st: PieceState, m: GunModel, sq: Squad, gun: Gun, time: number, dt: number, first: boolean): void {
    const rig = m.rig!;
    this.shotClock(st, rig, sq, gun, time);
    // Reload progress of the last shot: exact from the crew's reload when the sim keeps it, else
    // estimated from the weapon's reload time and the living crew.
    if (st.firedAt >= 0 && st.p < 1) {
      const el = Math.max(0, this.world.time - st.firedAt);
      let left = 0;
      let crew = 0;
      const soldiers = sq.soldiers;
      for (let i = 0; i < soldiers.length; i++) {
        const so = soldiers[i]!;
        if (!so.alive) continue;
        crew++;
        if (so.reload > left) left = so.reload;
      }
      if (left > 0) st.reloadSeen = true;
      let p: number;
      if (st.reloadSeen) p = left > 0 ? el / (el + left) : 1;
      else {
        const wpn = sq.type.ranged !== null ? RANGED[sq.type.ranged] : null;
        const nominal = wpn !== null ? ((wpn.reloadMin + wpn.reloadMax) / 2) * (sq.type.squadSize / Math.max(1, crew)) : 4;
        p = el / Math.max(0.5, nominal);
      }
      st.p = clamp(Math.max(st.p, p), 0, 1);
    }

    if (rig.kind === 'ram') {
      const hot = st.firedAt >= 0 && time - st.firedAt < RAM_HOT;
      const want = gun.deployed && (sq.targetBuilding >= 0 || sq.order.kind === 'attackBuilding' || hot) ? 1 : 0;
      const step = RAM_READY_RATE * dt;
      st.ready = first ? want : st.ready + clamp(want - st.ready, -step, step);
      // The blow carries the head to the face of the structure it batters (the sim stops the ram a
      // little short of it).
      const b = this.target(sq);
      st.strike = b !== null ? this.ramStrike(st, rig, b) : rig.strike;
      const swing = ramSwing(st.motion(time), st.logFrom, st.strike, rig.back * st.ready);
      st.log = easeBack(st.blendFrom, swing, time - st.blendAt) + RAM_SWAY * Math.sin(st.wheelL * 0.9) * st.limb;
    } else if (rig.kind === 'ladder') {
      // Rises while the crew raises it, stands while deployed (the sim's standing ladder), falls when
      // neither.
      const want = gun.deployed ? 1 : this.ladderRaising(sq);
      const step = dt / (want > st.raise ? LADDER_RISE : LADDER_FALL);
      st.raise = first ? want : st.raise + clamp(want - st.raise, -step, step);
      // Leans on the wall it climbs: over the wall top where the wall face really is.
      const b = this.target(sq);
      const lean = b !== null && b.fort !== null ? this.ladderLean(st, rig, b, b.fort.height) : rig.lean;
      const ls = LEAN_RATE * dt;
      st.lean = first || st.raise <= 0 ? lean : st.lean + clamp(lean - st.lean, -ls, ls);
    }
  }

  /** Bones of a working field gun: ground frame, recoil, limber, barrel laying and the wheels. */
  private poseGun(st: PieceState, m: GunModel, time: number): void {
    const e = st.firedAt >= 0 ? time - st.firedAt : -1;
    const kick = recoilKick(e);
    const rock = recoilRock(e);
    const jump = recoilJump(e);
    const r = m.wheelR;
    const G = this.G;
    const C = this.C;
    const L = this.L;
    const out = this.bones;
    compose(G, 0, -Math.atan(st.gz), 0, Math.atan(st.gx), 0, 0, 0);
    // Trail up: the carriage turns about the axle until the trail end is LIMBER_HEIGHT up.
    const trailUp = Math.atan2(LIMBER_HEIGHT, -m.trailZ) * st.limb;
    // The rock pivots on the trail end on the ground, so the gun hops on its wheels instead of
    // driving the trail into the ground.
    const hop = -m.trailZ * Math.sin(rock) * (1 - st.limb);
    compose(L, 0, trailUp - rock, 0, 0, 0, r + hop, -kick);
    mul(C, 0, G, 0, L, 0);
    copy34(out, GB.Carriage * M34, C, 0);
    compose(L, 0, -(st.elev + jump), 0, 0, m.trunnion[0], m.trunnion[1] - r, m.trunnion[2]);
    mul(out, GB.Barrel * M34, C, 0, L, 0);
    // The wheels roll back and forth with the recoil.
    const spin = -kick / r;
    compose(L, 0, st.wheelL + spin, 0, 0, m.halfTrack, r + hop, -kick);
    mul(out, GB.WheelL * M34, G, 0, L, 0);
    compose(L, 0, st.wheelR + spin, 0, 0, -m.halfTrack, r + hop, -kick);
    mul(out, GB.WheelR * M34, G, 0, L, 0);
  }

  /** Bones of a gun wreck: one wheel off and lying flat, the carriage down on that side, the barrel slumped. */
  private poseGunWreck(st: PieceState, m: GunModel): void {
    const r = m.wheelR;
    const s = st.side;
    const G = this.G;
    const C = this.C;
    const L = this.L;
    const out = this.bones;
    compose(G, 0, -Math.atan(st.gz), 0, Math.atan(st.gx), 0, 0, 0);
    const trailUp = Math.atan2(LIMBER_HEIGHT, -m.trailZ) * st.limb * 0.5;
    compose(L, 0, trailUp, 0, -s * 0.3, s * 0.12, r * 0.72, 0);
    mul(C, 0, G, 0, L, 0);
    copy34(out, GB.Carriage * M34, C, 0);
    compose(L, 0, 0.12, 0, 0, m.trunnion[0], m.trunnion[1] - r, m.trunnion[2]);
    mul(out, GB.Barrel * M34, C, 0, L, 0);
    // The kept wheel stays on the axle; the lost one lies flat beside the carriage.
    const kept = s > 0 ? GB.WheelR : GB.WheelL;
    const lost = s > 0 ? GB.WheelL : GB.WheelR;
    compose(L, 0, s > 0 ? st.wheelR : st.wheelL, 0, 0, -s * m.halfTrack, 0, 0);
    mul(out, kept * M34, C, 0, L, 0);
    compose(L, 0, 0, 0.4 * s, (s * Math.PI) / 2, s * (m.halfTrack + r * 0.8), 0.04, -0.3);
    mul(out, lost * M34, G, 0, L, 0);
  }
}
