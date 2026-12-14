// Upper-body carry poses per weapon kind (docs/TECH.md section 11). The carry pose is the base for
// the arms; the locomotion layer is added on top, scaled down for arms that hold a weapon or shield.

import type { WeaponKind } from '../../../data/units';
import { Bone, POSE_SIZE } from '../rig';

const DEG = Math.PI / 180;

interface ArmSpec {
  /** Upper arm and forearm rotation in degrees (x, y, z). */
  upper: readonly [number, number, number];
  fore: readonly [number, number, number];
  /** How much of the locomotion swing reaches the upper arm and the forearm. */
  swingUpper: number;
  swingFore: number;
  /** Share of the torso's forward lean the upper arm takes back, so held items stay upright. */
  counter: number;
}

export interface Carry {
  /** Arm channels: absolute base angles. Other channels: additive offsets. Radians and meters. */
  readonly base: Float32Array;
  /** Per channel scale applied to the locomotion layer before it is added. */
  readonly scale: Float32Array;
  /** Torso lean taken back by the left and right upper arms (0 free arm, 1 fully upright). */
  readonly counterL: number;
  readonly counterR: number;
}

const RELAXED_L: ArmSpec = { upper: [2, 0, 6], fore: [-10, 0, 0], swingUpper: 1, swingFore: 1, counter: 0 };
const RELAXED_R: ArmSpec = { upper: [2, 0, -6], fore: [-10, 0, 0], swingUpper: 1, swingFore: 1, counter: 0 };

/** Shield arm forward: forearm across the front of the body, shield face forward. */
const SHIELD_L: ArmSpec = { upper: [-24, -32, 12], fore: [-84, 0, 0], swingUpper: 0.12, swingFore: 0, counter: 1 };

/** Spear upright at the right side, fist beside and a little in front of the hip. */
const SPEAR_R: ArmSpec = { upper: [10, -10, -10], fore: [-68, 0, 0], swingUpper: 0.2, swingFore: 0, counter: 1 };

/** Polearm shouldered: fist low in front of the right chest, shaft resting on the shoulder. */
const POLEARM_R: ArmSpec = { upper: [14, 0, -10], fore: [-114, 0, 0], swingUpper: 0.12, swingFore: 0, counter: 1 };

/** Sword at the right side, blade up and forward. */
const SWORD_R: ArmSpec = { upper: [-6, 0, -9], fore: [-46, 0, 0], swingUpper: 0.45, swingFore: 0.15, counter: 0.8 };

/**
 * Bow held at the ready in the left hand, forearm near level and the bow upright in the fist. The
 * fist is rigid, so the bow keeps this angle to the forearm: square to it, the bow stays upright
 * when the arm comes up level to draw.
 */
const BOW_L: ArmSpec = { upper: [-8, 0, 10], fore: [-74, 0, 0], swingUpper: 0.3, swingFore: 0.1, counter: 0.9 };

/**
 * Gun carried upright in front of the right hip, forearm level. Gun visuals author the piece
 * upright (+y, muzzle up) through gripR. The fist is rigid, so the piece stays square to the
 * forearm: brought to the cheek, the forearm stands up under it and the barrel points ahead.
 */
const GUN_R: ArmSpec = { upper: [8, -6, -10], fore: [-102, 0, 0], swingUpper: 0.18, swingFore: 0, counter: 1 };

/**
 * Lance upright at rest in front of the right hip, forearm level (the butt by the stirrup when
 * mounted). Lance visuals author the shaft upright (+y) through gripR. Square to the forearm, it
 * couches level when the arm hangs (see the combat clips).
 */
const LANCE_R: ArmSpec = { upper: [6, -8, -10], fore: [-94, 0, 0], swingUpper: 0.15, swingFore: 0, counter: 1 };

/** Gun crew rammer shouldered like a polearm (rammer visuals author it toward SHOULDER_R). */
const RAMMER_R: ArmSpec = { upper: [14, 0, -10], fore: [-114, 0, 0], swingUpper: 0.12, swingFore: 0, counter: 1 };

/**
 * Work tool (hoe, axe, pick or hammer) held at the right side, fist beside the hip, the head up by
 * the shoulder. Tool visuals author every tool's shaft along TOOL_AXIS from gripR, so all tools of a
 * visual share one hand axis and the work clips hold any of them.
 */
const TOOL_R: ArmSpec = { upper: [8, -8, -10], fore: [-66, 0, 0], swingUpper: 0.25, swingFore: 0.05, counter: 1 };

/**
 * Walking staff (or a book, a wand, a goad) in the right fist before the chest, forearm raised. Staff
 * visuals author the shaft upright (+y) through gripR, the butt by the right foot.
 */
const STAFF_R: ArmSpec = { upper: [-6, -10, -10], fore: [-80, 0, 0], swingUpper: 0.2, swingFore: 0.05, counter: 1 };

/** A rider's free left hand on the reins, low in front of the belly. */
const REINS_L: ArmSpec = { upper: [-20, 0, 6], fore: [-64, 0, 0], swingUpper: 0.1, swingFore: 0.05, counter: 0.6 };

/**
 * Sling hanging from the right fist, the arm loose at the side and the forearm near straight, so
 * cords authored hanging down from gripR run along the forearm (the whirl swings them round with it).
 */
const SLING_R: ArmSpec = { upper: [4, -4, -8], fore: [-10, 0, 0], swingUpper: 0.7, swingFore: 0.4, counter: 0.2 };

/** A fire pot carried in the right fist before the hip, forearm raised so the pot sits upright. */
const THROW_R: ArmSpec = { upper: [6, -6, -10], fore: [-58, 0, 0], swingUpper: 0.25, swingFore: 0.05, counter: 0.8 };

/** Siege engine crews: empty hands, elbows a little bent. */
const CREW_L: ArmSpec = { upper: [2, 0, 7], fore: [-18, 0, 0], swingUpper: 1, swingFore: 1, counter: 0 };
const CREW_R: ArmSpec = { upper: [2, 0, -7], fore: [-18, 0, 0], swingUpper: 1, swingFore: 1, counter: 0 };

function arms(weapon: WeaponKind, shield: boolean): [ArmSpec, ArmSpec] {
  switch (weapon) {
    case 'spear':
      return [shield ? SHIELD_L : RELAXED_L, SPEAR_R];
    case 'polearm':
      return [shield ? SHIELD_L : RELAXED_L, POLEARM_R];
    case 'sword':
      return [shield ? SHIELD_L : RELAXED_L, SWORD_R];
    case 'tool':
      return [shield ? SHIELD_L : RELAXED_L, TOOL_R];
    case 'staff':
      return [shield ? SHIELD_L : RELAXED_L, STAFF_R];
    case 'bow':
      return [BOW_L, RELAXED_R];
    case 'gun':
      return [shield ? SHIELD_L : RELAXED_L, GUN_R];
    case 'lance':
      return [shield ? SHIELD_L : RELAXED_L, LANCE_R];
    case 'rammer':
      return [RELAXED_L, RAMMER_R];
    case 'sling':
      return [shield ? SHIELD_L : RELAXED_L, SLING_R];
    case 'throw':
      return [shield ? SHIELD_L : RELAXED_L, THROW_R];
    // Guard animals never use humanoid clips (render/units/beast draws them).
    case 'bite':
    case 'crew':
      return [CREW_L, CREW_R];
  }
}

function setArm(c: Carry, upper: number, fore: number, a: ArmSpec): void {
  for (let i = 0; i < 3; i++) {
    c.base[upper * 3 + i] = a.upper[i]! * DEG;
    c.base[fore * 3 + i] = a.fore[i]! * DEG;
    c.scale[upper * 3 + i] = a.swingUpper;
    c.scale[fore * 3 + i] = a.swingFore;
  }
}

const cache = new Map<string, Carry>();

/**
 * The carry pose for a weapon kind, with or without a shield in the left hand. Cached. Held items
 * are authored in this pose (build.ts), so it fixes where every hand holds its item. `mounted`
 * puts a free left hand on the reins; the held items stay where they are authored.
 */
export function carryFor(weapon: WeaponKind, shield: boolean, mounted = false): Carry {
  const id = `${weapon}:${shield ? 1 : 0}:${mounted ? 1 : 0}`;
  let c = cache.get(id);
  if (c) return c;
  const pair = arms(weapon, shield);
  const l = mounted && pair[0] === RELAXED_L ? REINS_L : pair[0];
  const r = pair[1];
  c = { base: new Float32Array(POSE_SIZE), scale: new Float32Array(POSE_SIZE).fill(1), counterL: l.counter, counterR: r.counter };
  setArm(c, Bone.UpperArmL, Bone.ForearmL, l);
  setArm(c, Bone.UpperArmR, Bone.ForearmR, r);
  // A heavy shoulder load turns the chest a touch toward the weapon side.
  if (weapon === 'polearm') c.base[Bone.Torso * 3 + 1] = -3 * DEG;
  cache.set(id, c);
  return c;
}
