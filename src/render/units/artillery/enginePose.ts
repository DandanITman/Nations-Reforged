// Siege engine posing (docs/TECH.md sections 15.8 and 23.4): the bone matrices of every engine kind
// from its render state and the animation curves, and a broken wreck pose for each. Matrices are
// model space (the instance root adds position and facing). Allocation free.

import { clamp } from '../../../core/math';
import { apply, compose, copy34, M34, mul, type P3 } from '../mount/mat34';
import {
  armAngle,
  armLoaded,
  boltDraw,
  boltLoaded,
  boltSlider,
  easeBack,
  ladderAngle,
  SLING_FLOOR,
  slingAngle,
  weightSwing,
  windShare,
} from './engineAnim';
import type { GunModel } from './gunModels';
import type { PieceState } from './pieceState';
import { recoilJump, recoilKick, recoilRock } from './recoil';
import { EB, ENGINE_BONES, type ArmRig, type BoltRig, type RamRig } from './rig';

/** Trail height when limbered (m), shared with the field guns. */
export const LIMBER_HEIGHT = 0.75;
/** Seconds a standing ladder takes to topple back onto its cart when its crew is gone. */
export const LADDER_TOPPLE = 1.6;

const TAU = Math.PI * 2;

/** Scale a matrix's local x (column 0) or y (column 1) axis. */
function scaleCol(m: Float64Array, col: number, s: number): void {
  m[col] = m[col]! * s;
  m[4 + col] = m[4 + col]! * s;
  m[8 + col] = m[8 + col]! * s;
}

/** Collapse a matrix's linear part: every vertex lands on its translation (the part is not there). */
function collapse(m: Float64Array): void {
  m[0] = m[1] = m[2] = 0;
  m[4] = m[5] = m[6] = 0;
  m[8] = m[9] = m[10] = 0;
}

/**
 * Sling angle kept with the pouch at or above the trough floor: it then lies along the ground,
 * forward along the trough unless it clearly points back.
 */
export function groundSling(sg: number, tipY: number, len: number): number {
  if (tipY + len * Math.sin(sg) >= SLING_FLOOR) return sg;
  const a = Math.asin(clamp((SLING_FLOOR - tipY) / len, -1, 1));
  return Math.cos(sg) > -0.3 ? a : Math.PI - a;
}

export class EnginePoser {
  private readonly G = new Float64Array(M34);
  private readonly F = new Float64Array(M34);
  private readonly M = new Float64Array(M34);
  private readonly L = new Float64Array(M34);
  private readonly v: P3 = { x: 0, y: 0, z: 0 };
  /** Frame lift this pose (the recoil hop), shared with the wheels. */
  private hop = 0;

  /** Bones of a working engine at render time `time` into `out` (ENGINE_BONES matrices). */
  pose(st: PieceState, m: GunModel, time: number, out: Float32Array): void {
    const rig = m.rig;
    if (rig === null) return;
    const e = st.motion(time);
    compose(this.G, 0, -Math.atan(st.gz), 0, Math.atan(st.gx), 0, 0, 0);
    let kick = 0;
    let rock = 0;
    let jump = 0;
    if (rig.kind === 'bombard') {
      kick = recoilKick(e) * rig.kick;
      rock = recoilRock(e) * rig.kick;
      jump = recoilJump(e) * 0.6;
    }
    this.frame(st, m, kick, rock, out);
    this.wheels(st, m, kick, out);
    switch (rig.kind) {
      case 'bolt':
        this.bolt(st, m, rig, e, out);
        break;
      case 'arm':
        this.arm(st, m, rig, e, time, out);
        break;
      case 'bombard':
        this.main(m, -(st.elev + jump), out);
        break;
      case 'ram':
        this.ram(st, m, rig, out);
        break;
      case 'ladder':
        this.main(m, Math.PI - ladderAngle(st.raise, st.lean), out);
        break;
    }
  }

  /** Frame bone: trail engines tip about the axle like a field gun; others slide back and rock. */
  private frame(st: PieceState, m: GunModel, kick: number, rock: number, out: Float32Array): void {
    const L = this.L;
    if (m.trail) {
      const trailUp = Math.atan2(LIMBER_HEIGHT, -m.trailZ) * st.limb;
      this.hop = -m.trailZ * Math.sin(rock) * (1 - st.limb);
      compose(L, 0, trailUp - rock, 0, 0, 0, m.wheelR + this.hop, -kick);
    } else {
      this.hop = -m.trailZ * Math.sin(rock);
      compose(L, 0, -rock, 0, 0, 0, this.hop, -kick);
    }
    mul(this.F, 0, this.G, 0, L, 0);
    // Every bone starts on the frame, so a bone a model does not use still holds a valid matrix.
    for (let b = 0; b < ENGINE_BONES; b++) copy34(out, b * M34, this.F, 0);
  }

  /** Wheels roll with the distance moved (and back with the recoil). Sledges have none. */
  private wheels(st: PieceState, m: GunModel, kick: number, out: Float32Array): void {
    const r = m.wheelR;
    if (r <= 0) return;
    const L = this.L;
    const spin = -kick / r;
    if (m.trail) {
      compose(L, 0, st.wheelL + spin, 0, 0, m.halfTrack, r + this.hop, -kick);
      mul(out, EB.WheelL * M34, this.G, 0, L, 0);
      compose(L, 0, st.wheelR + spin, 0, 0, -m.halfTrack, r + this.hop, -kick);
      mul(out, EB.WheelR * M34, this.G, 0, L, 0);
    } else {
      compose(L, 0, st.wheelL + spin, 0, 0, m.halfTrack, r, m.axleZ);
      mul(out, EB.WheelL * M34, this.F, 0, L, 0);
      compose(L, 0, st.wheelR + spin, 0, 0, -m.halfTrack, r, m.axleZ);
      mul(out, EB.WheelR * M34, this.F, 0, L, 0);
    }
    const a2 = m.axle2;
    if (a2 === null) return;
    const k = r / a2.r;
    const spin2 = -kick / a2.r;
    compose(L, 0, st.wheelL * k + spin2, 0, 0, a2.half, a2.r, a2.z);
    mul(out, EB.WheelL2 * M34, this.F, 0, L, 0);
    compose(L, 0, st.wheelR * k + spin2, 0, 0, -a2.half, a2.r, a2.z);
    mul(out, EB.WheelR2 * M34, this.F, 0, L, 0);
  }

  /** Main bone turned `ex` about x on its pivot (the trunnion); leaves it in M. */
  private main(m: GunModel, ex: number, out: Float32Array): void {
    const fj = m.joints[EB.Frame]!;
    const pv = m.trunnion;
    compose(this.L, 0, ex, 0, 0, pv[0] - fj[0], pv[1] - fj[1], pv[2] - fj[2]);
    mul(this.M, 0, this.F, 0, this.L, 0);
    copy34(out, EB.Main * M34, this.M, 0);
  }

  /** Child of the main bone at `at` (model rest coordinates) turned (ex, ey, ez). Leaves it in L. */
  private local(m: GunModel, ex: number, ey: number, ez: number, x: number, y: number, z: number): void {
    const pv = m.trunnion;
    compose(this.L, 0, ex, ey, ez, x - pv[0], y - pv[1], z - pv[2]);
  }

  private bolt(st: PieceState, m: GunModel, rig: BoltRig, e: number, out: Float32Array): void {
    const L = this.L;
    const M = this.M;
    this.main(m, -st.elev, out);
    const ready = 1 - st.limb;
    const draw = Math.min(boltDraw(e, st.p), ready);
    const slide = Math.min(boltSlider(e, st.p), ready);
    const bend = rig.bend * clamp(draw, -0.15, 1);
    const rx = rig.root[0];
    const ry = rig.root[1];
    const rz = rig.root[2];
    this.local(m, 0, bend, 0, rx, ry, rz);
    mul(out, EB.LimbL * M34, M, 0, L, 0);
    this.local(m, 0, -bend, 0, -rx, ry, rz);
    mul(out, EB.LimbR * M34, M, 0, L, 0);
    // Tips after the bend, and the nock between them.
    const vx = rig.tip[0] - rx;
    const vz = rig.tip[2] - rz;
    const cb = Math.cos(bend);
    const sb = Math.sin(bend);
    const tx = rx + vx * cb + vz * sb;
    const tz = rz - vx * sb + vz * cb;
    const y = rig.stringY;
    const nz = rig.nockZ + (rig.drawZ - rig.nockZ) * draw;
    const len0 = rig.tip[0];
    const dz = nz - tz;
    const len = Math.hypot(tx, dz) / len0;
    // Each half of the string turns about y from its tip and stretches along its length.
    this.local(m, 0, Math.atan2(dz, tx), 0, tx, y, tz);
    scaleCol(L, 0, len);
    mul(out, EB.CordL * M34, M, 0, L, 0);
    this.local(m, 0, Math.atan2(-dz, tx), 0, -tx, y, tz);
    scaleCol(L, 0, len);
    mul(out, EB.CordR * M34, M, 0, L, 0);
    this.local(m, 0, 0, 0, 0, y, rig.nockZ + (rig.drawZ - rig.nockZ) * slide);
    mul(out, EB.Slider * M34, M, 0, L, 0);
    this.local(m, 0, 0, 0, 0, y, nz);
    if (!(boltLoaded(e, st.p) && draw > 0.9)) collapse(L);
    mul(out, EB.Shot * M34, M, 0, L, 0);
    const w = rig.winch;
    this.local(m, slide * rig.turns * TAU, 0, 0, w[0], w[1], w[2]);
    mul(out, EB.Winch * M34, M, 0, L, 0);
  }

  private arm(st: PieceState, m: GunModel, rig: ArmRig, e: number, time: number, out: Float32Array): void {
    const L = this.L;
    const F = this.F;
    const fj = m.joints[EB.Frame]!;
    // A swing begun ahead of the shot belongs to a stone not yet thrown: its reload has not begun.
    const p = st.pre ? 0 : st.p;
    let th = easeBack(st.blendFrom, armAngle(rig, e, p), time - st.blendAt);
    th += (rig.cocked - th) * st.limb;
    this.main(m, th, out);
    const c = Math.cos(th);
    const s = Math.sin(th);
    const pv = rig.pivot;
    const ty = pv[1] + rig.long * s;
    const tz = pv[2] - rig.long * c;
    const hy = pv[1] - rig.short * s;
    const hz = pv[2] + rig.short * c;
    // Sling from the long tip; the stone rides in it until it is thrown.
    const sg = groundSling(slingAngle(rig, e, th), ty, rig.sling);
    compose(L, 0, -sg, 0, 0, -fj[0], ty - fj[1], tz - fj[2]);
    mul(out, EB.Sling * M34, F, 0, L, 0);
    if (!(armLoaded(e, p, st.rel) && st.limb < 0.5)) collapse(L);
    mul(out, EB.Shot * M34, F, 0, L, 0);
    if (rig.drop > 0) {
      compose(L, 0, weightSwing(rig, e) * (1 - st.limb), 0, 0, -fj[0], hy - fj[1], hz - fj[2]);
      mul(out, EB.Weight * M34, F, 0, L, 0);
    }
    if (rig.traction) {
      // Pull ropes from the short end to the pullers' hands: they shorten as the end comes down.
      const ay = rig.fan[1] - hy;
      const az = rig.fan[2] - hz;
      compose(L, 0, Math.atan2(-az, -ay), 0, 0, -fj[0], hy - fj[1], hz - fj[2]);
      scaleCol(L, 1, Math.hypot(ay, az) / rig.ropeLen);
      mul(out, EB.CordL * M34, F, 0, L, 0);
    }
    const w = rig.winch;
    if (w !== null) {
      const a = e >= 0 ? windShare(p) * rig.turns * TAU : 0;
      compose(L, 0, -a, 0, 0, w[0] - fj[0], w[1] - fj[1], w[2] - fj[2]);
      mul(out, EB.Winch * M34, F, 0, L, 0);
    }
  }

  /** Ram: the log swings on its two hangers (a parallelogram), so it stays level. */
  private ram(st: PieceState, m: GunModel, rig: RamRig, out: Float32Array): void {
    const L = this.L;
    const F = this.F;
    const fj = m.joints[EB.Frame]!;
    const b = st.log;
    const lg = rig.log;
    compose(L, 0, 0, 0, 0, lg[0] - fj[0], lg[1] + rig.hangLen * (1 - Math.cos(b)) - fj[1], lg[2] + rig.hangLen * Math.sin(b) - fj[2]);
    mul(out, EB.Main * M34, F, 0, L, 0);
    for (let i = 0; i < 2; i++) {
      compose(L, 0, -b, 0, 0, -fj[0], rig.hangY - fj[1], rig.hangZ[i]! - fj[2]);
      mul(out, (i === 0 ? EB.CordL : EB.CordR) * M34, F, 0, L, 0);
    }
  }

  /** Bones of a wreck: the frame down on one side, the moving parts broken off or fallen. */
  poseWreck(st: PieceState, m: GunModel, out: Float32Array): void {
    const rig = m.rig;
    if (rig === null) return;
    const s = st.side;
    const G = this.G;
    const F = this.F;
    const L = this.L;
    const M = this.M;
    const fj = m.joints[EB.Frame]!;
    compose(G, 0, -Math.atan(st.gz), 0, Math.atan(st.gx), 0, 0, 0);
    const r = m.wheelR;
    if (m.trail) {
      const trailUp = Math.atan2(LIMBER_HEIGHT, -m.trailZ) * st.limb * 0.5;
      compose(L, 0, trailUp, 0, -s * 0.3, s * 0.12, r * 0.72, 0);
    } else {
      // Down on one side: a wide frame tips less, so its low side sinks about the same.
      const halfW = Math.max(-m.built.min[0], m.built.max[0]);
      compose(L, 0, 0, 0.08 * s, -s * Math.min(0.11, 0.25 / halfW), 0.1 * s, -0.05, 0);
    }
    mul(F, 0, G, 0, L, 0);
    for (let b = 0; b < ENGINE_BONES; b++) copy34(out, b * M34, F, 0);

    // Wheels: one lost and lying flat beside the frame, the rest on their axles.
    if (r > 0) {
      const lost = s > 0 ? EB.WheelL : EB.WheelR;
      const kept = s > 0 ? EB.WheelR : EB.WheelL;
      // The kept wheel is on the side away from the fall (-s).
      compose(L, 0, s > 0 ? st.wheelR : st.wheelL, 0, 0, -s * m.halfTrack, m.trail ? 0 : r, m.trail ? 0 : m.axleZ);
      mul(out, kept * M34, F, 0, L, 0);
      compose(L, 0, 0, 0.4 * s, (s * Math.PI) / 2, s * (m.halfTrack + r * 0.8), 0.06, m.axleZ - 0.3);
      mul(out, lost * M34, G, 0, L, 0);
      const a2 = m.axle2;
      if (a2 !== null) {
        compose(L, 0, st.wheelL, 0, 0, a2.half, a2.r, a2.z);
        mul(out, EB.WheelL2 * M34, F, 0, L, 0);
        compose(L, 0, st.wheelR, 0, 0, -a2.half, a2.r, a2.z);
        mul(out, EB.WheelR2 * M34, F, 0, L, 0);
      }
    }

    const pv = m.trunnion;
    switch (rig.kind) {
      case 'bolt': {
        // The stock slips off its pivot nose down; one limb snapped, the string cut.
        compose(L, 0, 0.22, 0.3 * s, 0.45 * s, pv[0] - fj[0] + 0.25 * s, pv[1] - fj[1] - 0.3, pv[2] - fj[2]);
        mul(M, 0, F, 0, L, 0);
        copy34(out, EB.Main * M34, M, 0);
        const rx = rig.root[0];
        const ry = rig.root[1];
        const rz = rig.root[2];
        this.local(m, 0, 0.25, -0.75, rx, ry, rz);
        mul(out, EB.LimbL * M34, M, 0, L, 0);
        this.local(m, 0, -rig.bend, 0, -rx, ry, rz);
        mul(out, EB.LimbR * M34, M, 0, L, 0);
        this.local(m, 0, 0, 0, 0, rig.stringY, rig.nockZ);
        mul(out, EB.Slider * M34, M, 0, L, 0);
        collapse(L);
        mul(out, EB.CordL * M34, M, 0, L, 0);
        mul(out, EB.CordR * M34, M, 0, L, 0);
        mul(out, EB.Shot * M34, M, 0, L, 0);
        this.local(m, 0, 0, 0, rig.winch[0], rig.winch[1], rig.winch[2]);
        mul(out, EB.Winch * M34, M, 0, L, 0);
        break;
      }
      case 'arm': {
        // The arm slumps back onto the trough, skewed off its axle; the weight lies on the ground.
        compose(L, 0, rig.cocked + 0.03, 0.12 * s, 0, pv[0] - fj[0], pv[1] - fj[1], pv[2] - fj[2]);
        mul(M, 0, F, 0, L, 0);
        copy34(out, EB.Main * M34, M, 0);
        apply(M, 0, 0, 0, -rig.long, this.v);
        const sg = Math.asin(clamp((SLING_FLOOR - this.v.y) / rig.sling, -1, 1));
        compose(L, 0, -sg, 0.2 * s, 0, this.v.x, this.v.y, this.v.z);
        copy34(out, EB.Sling * M34, L, 0);
        collapse(L);
        copy34(out, EB.Shot * M34, L, 0);
        copy34(out, EB.CordL * M34, L, 0);
        if (rig.drop > 0) {
          const half = rig.drop * 0.38;
          compose(L, 0, 0.3, 0.35 * s, 0, s * 0.35 * (rig.drop / 1.25), half + rig.drop * Math.cos(0.3), pv[2] + rig.short * 0.5);
          mul(out, EB.Weight * M34, G, 0, L, 0);
        }
        if (rig.winch !== null) {
          const w = rig.winch;
          compose(L, 0, 0, 0, 0, w[0] - fj[0], w[1] - fj[1], w[2] - fj[2]);
          mul(out, EB.Winch * M34, F, 0, L, 0);
        }
        break;
      }
      case 'bombard':
        // The barrel slews off its bed, muzzle down.
        compose(L, 0, 0.14, 0.22 * s, 0.28 * s, pv[0] - fj[0] + 0.22 * s, pv[1] - fj[1] - 0.25, pv[2] - fj[2] - 0.1);
        mul(out, EB.Main * M34, F, 0, L, 0);
        break;
      case 'ram': {
        // The log drops to the ground; the hangers hang snapped and short.
        const lg = rig.log;
        compose(L, 0, 0, 0.16 * s, 0, lg[0] + 0.3 * s, 0.2, lg[2] - 0.5);
        mul(out, EB.Main * M34, G, 0, L, 0);
        for (let i = 0; i < 2; i++) {
          compose(L, 0, 0.2 * s, 0, 0, -fj[0], rig.hangY - fj[1], rig.hangZ[i]! - fj[2]);
          scaleCol(L, 1, 0.45);
          mul(out, (i === 0 ? EB.CordL : EB.CordR) * M34, F, 0, L, 0);
        }
        break;
      }
      case 'ladder': {
        if (st.raise > 0) {
          // It stood at the wall: pushed off, it topples back (faster and faster) onto its broken cart.
          const u = Math.min(1, st.age / LADDER_TOPPLE);
          this.main(m, (Math.PI - ladderAngle(st.raise, st.lean)) * (1 - u * u), out);
          break;
        }
        // It lay on its cart: it slides off flat onto the ground beside it.
        const h = rig.hinge;
        compose(L, 0, 0, 0.32 * s, 0, h[0] + 0.95 * s, 0.06, h[2] - 0.4);
        mul(out, EB.Main * M34, G, 0, L, 0);
        break;
      }
    }
  }
}
