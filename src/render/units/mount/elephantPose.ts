import { ELEPHANT_JOINTS as joints, ELEPHANT_SEAT } from './elephant';
import type { HorseState } from './horseState';
import { compose, M34, mul, rotX } from './mat34';

export const ELEPHANT_STRIDE = 2.72;
const phases = [0, 0.5, 0.25, 0.75];
const scratch = new Float64Array(M34);

function child(st: HorseState, b: number, parent: number, rx: number, ry: number, rz: number): void {
  const j = joints[b]!, p = joints[parent]!;
  compose(scratch, 0, rx, ry, rz, j[0] - p[0], j[1] - p[1], j[2] - p[2]);
  mul(st.bones, b * M34, st.bones, parent * M34, scratch, 0);
}

// Keep the two column-like segments joined as the animal shifts its weight.
function segment(st: HorseState, b: number, x: number, y: number, z: number, dy: number, dz: number): void {
  const o = b * M34, out = st.bones;
  rotX(out, o, -Math.atan2(dz, dy), x, y, z);
  const length = Math.sqrt(dy * dy + dz * dz) / (joints[b]![1] - joints[b + 1]![1]);
  out[o + 5] = out[o + 5]! * length;
  out[o + 9] = out[o + 9]! * length;
}

export function poseElephant(st: HorseState): void {
  const t = st.phase * 2 * Math.PI, m = st.move;
  const sway = m * Math.sin(t), bob = m * Math.cos(2 * t);
  const breath = (1 - m) * Math.sin(st.clock * 1.56 + st.seedA * 6);
  const heave = 0.035 * bob + 0.013 * breath;
  st.pitch = -Math.atan(st.gz) + bob * 0.018;
  st.roll = Math.atan(st.gx) + 0.04 * sway - 0.015 * st.turn;
  st.gallop = 0;
  st.seatY = ELEPHANT_SEAT + heave;
  compose(st.bones, 0, st.pitch, 0, st.roll, 0.045 * sway, joints[0]![1] + heave, 0);
  child(st, 1, 0, 0.045 * bob + 0.04 * breath, 0.045 * sway + st.turn * 0.036 + st.look * (1 - m), 0);
  const flap = 0.19 * Math.sin(st.clock * 3.3 + st.seedB * 6) + 0.11 * bob;
  child(st, 2, 1, 0, flap, 0);
  child(st, 3, 1, 0, -flap, 0);
  const swing = Math.sin(st.clock * 1.7 + st.seedB * 6);
  child(st, 4, 1, 0.115 * sway + 0.09 * swing, 0, 0.087 * swing);
  child(st, 5, 4, -0.19 * bob + 0.19 * Math.cos(st.clock * 1.7 + st.seedB * 6), 0, 0.105 * sway);
  child(st, 6, 0, 0.12 * m, 0, 0.28 * swing + st.swish * 0.28);

  // Four beats. A planted foot travels back one metre per metre the animal advances.
  const stance = 0.56;
  for (let leg = 0; leg < 4; leg++) {
    const b = 7 + leg * 3;
    const [x, y, z] = joints[b]!;
    const u = (st.phase + phases[leg]!) % 1;
    const phase = Math.max(0, (u - stance) / (1 - stance)) * Math.PI;
    const lift = Math.sin(phase) ** 2 * m;
    const travel = ELEPHANT_STRIDE * m * (u <= stance ? stance / 2 - u : -stance / 2 * Math.cos(phase));
    const hip = y + heave + x * st.gx + z * st.gz;
    const foot = joints[b + 2]![1] + 0.28 * lift + x * st.gx + (z + travel) * st.gz;
    const knee = hip - (hip - foot) * 0.57;
    const bend = 0.57 * travel + (leg < 2 ? -0.16 : 0.16) * lift;
    segment(st, b, x, hip, z, hip - knee, bend);
    segment(st, b + 1, x, knee, z + bend, knee - foot, travel - bend);
    compose(st.bones, (b + 2) * M34, -Math.atan(st.gz) - 0.14 * lift, 0, Math.atan(st.gx), x, foot, z + travel);
  }
}

/** Settle on the broad flank, rotating the last live pose around the centre of the barrel. */
export function poseFallenElephant(st: HorseState): boolean {
  const u = Math.min(st.age / (st.fallT * 1.35), 1);
  const fall = u * u * (3 - 2 * u);
  st.slide = Math.min(2, st.v0 * 0.36) * u * (2 - u);
  const h = joints[0]![1];
  compose(scratch, 0, 0, 0, -st.side * fall * Math.PI / 2, st.side * 0.56 * fall, h - 1.11 * fall, 0);
  scratch[3] = scratch[3]! - h * scratch[1]!;
  scratch[7] = scratch[7]! - h * scratch[5]!;
  for (let o = 0; o < st.bones.length; o += M34) mul(st.bones, o, scratch, 0, st.last!, o);
  st.settled = u === 1;
  return st.settled;
}
