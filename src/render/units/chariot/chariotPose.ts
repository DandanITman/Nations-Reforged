// Chariot posing (docs/TECH.md section 23.4). Per chariot per frame: the wheels roll with the distance
// the axle's ends travel (turning on the spot turns them against each other), the car pitches to the
// ground between its axle and its team and rolls across its track, and rattles a little at speed.
// The two horses stand yoked ahead of the car; each is posed by the shared horse poser at its own
// ground point from the distance that point travels, so they walk, trot, canter and gallop with the
// chariot's speed and step round when the chariot turns on the spot (the team pivots about the axle).
// The driver leans into the gallop and pulls on the reins when the chariot slows. The fighter's stand
// point and the floor's tilt are handed back for the soldier drawn on the car. A wrecked chariot tips
// over, sheds a wheel, throws its driver and its horses fall. Allocation free in steady state.

import { angleDiff, clamp, smoothstep } from '../../../core/math';
import { hash01 } from '../../../core/rng';
import { surfaceAt } from '../../../sim/map/heightfield';
import type { MapData } from '../../../sim/map/types';
import { HorsePoser, HorseState } from '../mount/horsePose';
import { compose, M34, mul } from '../mount/mat34';
import type { ChariotModel } from './chariotModel';
import { CHARIOT_BONES, CHB, DRIVER_HIP, DRIVER_NECK, DRIVER_SHOULDER, DRIVER_SHOULDER_X } from './chariotRig';

/** Smoothing rates (1/s) of speed, the move share, the turn rate, the ground slope and the driver. */
const SPEED_RATE = 5;
const MOVE_RATE = 4;
const TURN_RATE = 6;
const SLOPE_RATE = 8;
const DRIVER_RATE = 4;
/** Ground speed (m/s) above which the chariot counts as moving. */
const MOVE_FROM = 0.05;
/** Moves longer than this (m) between frames are teleports: the chariot starts fresh. */
const TELEPORT = 6;
const SLOPE_MAX = 0.6;
/** Car rattle at speed: height (m) and pitch (rad), per wheel turn. */
const RATTLE_Y = 0.012;
const RATTLE_PITCH = 0.012;
/** Horses turn their heads into a turn: lead per rad/s of turn, and its cap (rad). */
const HORSE_LEAD = 0.12;
const HORSE_LEAD_MAX = 0.3;
/** Driver: forward lean at full speed, lean into turns, rein pull per m/s^2 of slowing (rad). */
const DRIVER_LEAN = 0.2;
const DRIVER_TURN = 0.06;
const DRIVER_PULL = 0.05;
const DRIVER_PULL_MAX = 0.3;
/** Speed (m/s) counted as full speed for the lean and the fighter's brace. */
const FULL_SPEED = 9;
/** Wreck: fall time (s), car roll and drop, driver fall time. */
const FALL_TIME = 0.8;
const CAR_ROLL = 1.05;
const DRIVER_FALL = 0.9;

/** Where the fighter stands on the car this frame (world), the floor's up direction and its motion. */
export interface Stand {
  x: number;
  y: number;
  z: number;
  /** Floor normal (world, unit). */
  nx: number;
  ny: number;
  nz: number;
  /** Car bounce (m, up positive) and its speed share 0 to 1 (the fighter braces and leans with it). */
  bob: number;
  speed: number;
  /** The car's heading (rad). */
  facing: number;
}

/** Render state of one chariot, keyed by its fighter's soldier id. The sim never sees it. */
export class ChariotState {
  readonly id: number;
  /** Model (nation) index. */
  model = -1;
  readonly bones = new Float32Array(CHARIOT_BONES * M34);
  /** Paint texels: player rgb and variation, then unused coat and points (the car has none). */
  readonly paint = new Float32Array(12);
  readonly horses: readonly [HorseState, HorseState];
  /** Each horse's ground point last frame (x, z) and the distance it has walked (m). */
  readonly hx = new Float64Array(2);
  readonly hz = new Float64Array(2);
  readonly hStride = new Float64Array(2);
  /** Horses' world roots of the last pose: x, y, z, facing per horse. */
  readonly hRoot = new Float64Array(8);
  frame = -1;
  seen = false;
  x = 0;
  y = 0;
  z = 0;
  facing = 0;
  wheelL = 0;
  wheelR = 0;
  /** Smoothed ground slope under the car: rise per meter sideways (+x) and forward (+z). */
  gx = 0;
  gz = 0;
  speed = 0;
  move = 0;
  turn = 0;
  clock = 0;
  /** Driver: lean and rein pull (rad), smoothed. */
  lean = 0;
  pull = 0;
  readonly stand: Stand = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, bob: 0, speed: 0, facing: 0 };
  /** Wreck: since when (s), the side it tips to (+1 its left), done falling. */
  wreck = false;
  age = 0;
  settled = false;
  readonly side: number;
  readonly seed: number;

  constructor(id: number) {
    this.id = id;
    this.seed = hash01(id * 17 + 3);
    this.side = hash01(id * 17 + 5) < 0.5 ? 1 : -1;
    this.paint[3] = hash01(id * 17 + 7);
    this.horses = [new HorseState(id * 2 + 1), new HorseState(id * 2 + 2)];
  }
}

export class ChariotPoser {
  /** Inputs of step(): x, y, z (ground point under the axle), facing, speed (m/s), dt (s). */
  readonly input = new Float64Array(6);
  readonly horses = new HorsePoser();

  private readonly G = new Float64Array(M34);
  private readonly L = new Float64Array(M34);
  private readonly C = new Float64Array(M34);
  private readonly D = new Float64Array(M34);

  /** Advance and pose one living chariot of `model` (see input). */
  step(st: ChariotState, model: ChariotModel, map: MapData | null): void {
    const v = this.input;
    const x = v[0]!;
    const y = v[1]!;
    const z = v[2]!;
    const facing = v[3]!;
    const speed = v[4]!;
    const dt = v[5]! > 0 ? v[5]! : 0;
    const d = model.dims;
    const sf = Math.sin(facing);
    const cf = Math.cos(facing);
    const dx = x - st.x;
    const dz = z - st.z;
    const fresh = !st.seen || dx * dx + dz * dz > TELEPORT * TELEPORT;
    let turnRate = 0;
    if (fresh) {
      st.seen = true;
      st.speed = speed;
      st.move = speed > MOVE_FROM ? 1 : 0;
      st.turn = 0;
      this.slope(st, model, map, x, y, z, sf, cf, 1);
    } else {
      const along = dx * sf + dz * cf;
      const dTurn = angleDiff(st.facing, facing);
      turnRate = dt > 0 ? dTurn / dt : 0;
      st.wheelL += (along - dTurn * d.track) / d.wheelR;
      st.wheelR += (along + dTurn * d.track) / d.wheelR;
      this.slope(st, model, map, x, y, z, sf, cf, 1 - Math.exp(-dt * SLOPE_RATE));
    }
    const prevSpeed = st.speed;
    st.speed += (speed - st.speed) * (1 - Math.exp(-dt * SPEED_RATE));
    st.move += ((speed > MOVE_FROM ? 1 : 0) - st.move) * (1 - Math.exp(-dt * MOVE_RATE));
    st.turn += (clamp(turnRate, -4, 4) - st.turn) * (1 - Math.exp(-dt * TURN_RATE));
    st.x = x;
    st.y = y;
    st.z = z;
    st.facing = facing;
    st.clock += dt;

    // Driver: lean into speed and turns, pull the reins as the chariot slows.
    const accel = dt > 0 ? (st.speed - prevSpeed) / dt : 0;
    const kd = 1 - Math.exp(-dt * DRIVER_RATE);
    st.lean += (DRIVER_LEAN * clamp(st.speed / FULL_SPEED, 0, 1) - st.lean) * kd;
    st.pull += (clamp(-accel * DRIVER_PULL, 0, DRIVER_PULL_MAX) - st.pull) * kd;

    this.poseCar(st, model);
    this.poseHorses(st, model, map, fresh, dt);
  }

  /** Learn the ground slope: pitch between the axle and the team, roll across the track. */
  private slope(st: ChariotState, model: ChariotModel, map: MapData | null, x: number, y: number, z: number, sf: number, cf: number, k: number): void {
    if (map === null) return;
    const d = model.dims;
    const ahead = d.horseZ;
    const front = surfaceAt(map, x + sf * ahead, z + cf * ahead);
    const gz = clamp((front - y) / ahead, -SLOPE_MAX, SLOPE_MAX);
    const left = surfaceAt(map, x + cf * d.track, z - sf * d.track);
    const right = surfaceAt(map, x - cf * d.track, z + sf * d.track);
    const gx = clamp((left - right) / (2 * d.track), -SLOPE_MAX, SLOPE_MAX);
    st.gz += (gz - st.gz) * k;
    st.gx += (gx - st.gx) * k;
  }

  /** Car, wheels and driver of a living chariot, and the fighter's stand. */
  private poseCar(st: ChariotState, model: ChariotModel): void {
    const d = model.dims;
    const out = st.bones;
    const G = this.G;
    const L = this.L;
    const C = this.C;
    const ex = -Math.atan(st.gz);
    const ez = Math.atan(st.gx);
    compose(G, 0, ex, 0, ez, 0, 0, 0);
    const shake = clamp(st.speed / 3, 0, 1);
    const wv = (st.wheelL + st.wheelR) * 0.5;
    const bob = RATTLE_Y * shake * Math.sin(wv * 3 + st.seed * 6);
    compose(L, 0, RATTLE_PITCH * shake * Math.sin(wv * 2.3 + st.seed * 9), 0, 0, 0, d.wheelR + bob, 0);
    mul(C, 0, G, 0, L, 0);
    this.copyTo(out, CHB.Car, C);
    compose(L, 0, st.wheelL, 0, 0, d.track, d.wheelR, 0);
    mul(out, CHB.WheelL * M34, G, 0, L, 0);
    compose(L, 0, st.wheelR, 0, 0, -d.track, d.wheelR, 0);
    mul(out, CHB.WheelR * M34, G, 0, L, 0);
    this.driver(st, model, C, -st.turn * DRIVER_TURN);

    // The fighter's stand point on the floor (world) and the floor's up direction.
    const sx = d.stand[0];
    const sy = d.floorY - d.wheelR;
    const sz = d.stand[1];
    const px = C[0]! * sx + C[1]! * sy + C[2]! * sz + C[3]!;
    const py = C[4]! * sx + C[5]! * sy + C[6]! * sz + C[7]!;
    const pz = C[8]! * sx + C[9]! * sy + C[10]! * sz + C[11]!;
    const cf = Math.cos(st.facing);
    const sf = Math.sin(st.facing);
    const s = st.stand;
    s.x = st.x + cf * px + sf * pz;
    s.y = st.y + py;
    s.z = st.z + cf * pz - sf * px;
    s.nx = cf * C[1]! + sf * C[9]!;
    s.ny = C[5]!;
    s.nz = cf * C[9]! - sf * C[1]!;
    s.bob = bob;
    s.speed = clamp(st.speed / FULL_SPEED, 0, 1);
    s.facing = st.facing;
  }

  /** Driver bones under the car matrix C: lean, a roll into turns, reins pulled or given. */
  private driver(st: ChariotState, model: ChariotModel, C: Float64Array, roll: number): void {
    const d = model.dims;
    const out = st.bones;
    const L = this.L;
    const D = this.D;
    const dx = d.driver[0];
    const dz = d.driver[1];
    const hip = d.floorY + DRIVER_HIP;
    compose(L, 0, st.lean, 0, roll, dx, hip - d.wheelR, dz);
    mul(D, 0, C, 0, L, 0);
    this.copyTo(out, CHB.Driver, D);
    const look = 0.25 * Math.sin(st.clock * 0.37 + st.seed * 11) * (1 - st.move * 0.7);
    compose(L, 0, -st.lean * 0.7, look, 0, 0, DRIVER_NECK - DRIVER_HIP, 0);
    mul(out, CHB.Head * M34, D, 0, L, 0);
    // Arms: give rein at speed (forward), pull back when slowing; a small bob with the horses.
    const give = -0.12 * clamp(st.speed / FULL_SPEED, 0, 1) + st.pull + 0.03 * st.move * Math.sin(st.clock * 9 + st.seed);
    compose(L, 0, give - st.lean, 0, 0, DRIVER_SHOULDER_X, DRIVER_SHOULDER - DRIVER_HIP, 0);
    mul(out, CHB.ArmL * M34, D, 0, L, 0);
    compose(L, 0, give - st.lean, 0, 0, -DRIVER_SHOULDER_X, DRIVER_SHOULDER - DRIVER_HIP, 0);
    mul(out, CHB.ArmR * M34, D, 0, L, 0);
  }

  /** The two horses at their yoked places ahead of the axle, posed by the horse poser. */
  private poseHorses(st: ChariotState, model: ChariotModel, map: MapData | null, fresh: boolean, dt: number): void {
    const d = model.dims;
    const cf = Math.cos(st.facing);
    const sf = Math.sin(st.facing);
    const lead = clamp(st.turn * HORSE_LEAD, -HORSE_LEAD_MAX, HORSE_LEAD_MAX);
    const hp = this.horses;
    for (let i = 0; i < 2; i++) {
      const lx = i === 0 ? d.horseX : -d.horseX;
      const lz = d.horseZ;
      const hx = st.x + cf * lx + sf * lz;
      const hz = st.z + cf * lz - sf * lx;
      const hy = map !== null ? surfaceAt(map, hx, hz) : st.y + st.gz * lz;
      let moved = 0;
      if (!fresh) {
        const mx = hx - st.hx[i]!;
        const mz = hz - st.hz[i]!;
        moved = Math.sqrt(mx * mx + mz * mz);
        if (moved > TELEPORT) moved = 0;
      }
      st.hStride[i] = st.hStride[i]! + moved;
      st.hx[i] = hx;
      st.hz[i] = hz;
      const hf = st.facing + lead;
      const speed = dt > 0 ? moved / dt : 0;
      hp.update(st.horses[i]!, hx, hy, hz, hf, speed, st.hStride[i]!, dt, map);
      const r = st.hRoot;
      r[i * 4] = hx;
      r[i * 4 + 1] = hy;
      r[i * 4 + 2] = hz;
      r[i * 4 + 3] = hf;
    }
  }

  /** Start the wreck of a chariot whose fighter died: the horses fall, the car will tip. */
  wreck(st: ChariotState, dirX: number, dirZ: number, force: number): void {
    st.wreck = true;
    st.age = 0;
    st.settled = false;
    for (let i = 0; i < 2; i++) {
      const h = st.horses[i]!;
      if (h.seen && !h.dead) this.horses.kill(h, dirX, dirZ, force * 0.5);
    }
  }

  /** Bones of a wreck `st.age` seconds after its fighter died; returns true once it lies still. */
  poseWreck(st: ChariotState, model: ChariotModel): boolean {
    const d = model.dims;
    const out = st.bones;
    const G = this.G;
    const L = this.L;
    const C = this.C;
    const D = this.D;
    const u = smoothstep(0, 1, st.age / FALL_TIME);
    const s = st.side;
    compose(G, 0, -Math.atan(st.gz), 0, Math.atan(st.gx), 0, 0, 0);
    // The car rolls onto the side that lost its wheel and drops onto its hub.
    compose(L, 0, 0.1 * u, 0, -s * CAR_ROLL * u, s * 0.2 * u, d.wheelR - (d.wheelR - 0.12) * u, 0.05 * u);
    mul(C, 0, G, 0, L, 0);
    this.copyTo(out, CHB.Car, C);
    const kept = s > 0 ? CHB.WheelR : CHB.WheelL;
    const lost = s > 0 ? CHB.WheelL : CHB.WheelR;
    compose(L, 0, s > 0 ? st.wheelR : st.wheelL, 0, 0, -s * d.track, 0, 0);
    mul(out, kept * M34, C, 0, L, 0);
    compose(L, 0, (s > 0 ? st.wheelL : st.wheelR) * (1 - u), 0.6 * s * u, (s * Math.PI * u) / 2, s * (d.track + 0.6 * u), d.wheelR - (d.wheelR - 0.04) * u, -0.3 * u);
    mul(out, lost * M34, G, 0, L, 0);
    // The driver is thrown out on the same side and lies on the ground.
    const w = smoothstep(0, 1, st.age / DRIVER_FALL);
    const dx = d.driver[0];
    const dz = d.driver[1];
    compose(L, 0, 0.3 * w, 0.4 * s * w, -s * 1.45 * w, dx + s * 0.9 * w, d.floorY + DRIVER_HIP - (d.floorY + DRIVER_HIP - 0.15) * w, dz + 0.2 * w);
    mul(D, 0, G, 0, L, 0);
    this.copyTo(out, CHB.Driver, D);
    compose(L, 0, 0.2 * w, 0, 0, 0, DRIVER_NECK - DRIVER_HIP, 0);
    mul(out, CHB.Head * M34, D, 0, L, 0);
    compose(L, 0, -1.2 * w, 0, 0.5 * w, DRIVER_SHOULDER_X, DRIVER_SHOULDER - DRIVER_HIP, 0);
    mul(out, CHB.ArmL * M34, D, 0, L, 0);
    compose(L, 0, -1.4 * w, 0, -0.4 * w, -DRIVER_SHOULDER_X, DRIVER_SHOULDER - DRIVER_HIP, 0);
    mul(out, CHB.ArmR * M34, D, 0, L, 0);
    // The horses fall where they stood.
    let still = st.age > Math.max(FALL_TIME, DRIVER_FALL);
    for (let i = 0; i < 2; i++) {
      const h = st.horses[i]!;
      h.age = st.age;
      if (!h.dead) continue;
      if (!h.settled) this.horses.poseCorpse(h);
      if (!h.settled) still = false;
    }
    st.settled = still;
    return still;
  }

  private copyTo(out: Float32Array, bone: number, m: Float64Array): void {
    const o = bone * M34;
    for (let i = 0; i < M34; i++) out[o + i] = m[i]!;
  }
}
