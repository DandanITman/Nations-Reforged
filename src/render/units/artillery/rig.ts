// Bones and rigs of crewed pieces (docs/TECH.md sections 15.8 and 23.4). Field guns use the first
// four bones. Siege engines add bones for their moving parts: a second axle, the counterweight, the
// sling and the stone or bolt it holds, bow limbs, strings or ropes, the slider (claw) and the winch.
// A rig holds the numbers the renderer needs to pose an engine; models fill it in when they build.

import type { V3 } from '../visuals/shapes';

/** Bone ids shared by every piece. Guns use Frame (carriage), Main (barrel) and the front wheels. */
export const EB = {
  /** Carriage, frame, bed or cart. */
  Frame: 0,
  /** Barrel, stock, throwing arm, ram log or ladder. */
  Main: 1,
  WheelL: 2,
  WheelR: 3,
  /** Second axle. */
  WheelL2: 4,
  WheelR2: 5,
  /** Counterweight, hinged on the short arm. */
  Weight: 6,
  /** Sling cords and pouch, hinged on the long arm tip. */
  Sling: 7,
  /** Loaded stone or bolt: collapsed to a point while it is not there. */
  Shot: 8,
  LimbL: 9,
  LimbR: 10,
  /** Bowstring halves; pull ropes on a traction trebuchet; the hangers of a ram log. */
  CordL: 11,
  CordR: 12,
  /** Claw that draws the string back along the stock. */
  Slider: 13,
  /** Windlass, capstan or treadwheels. */
  Winch: 14,
} as const;

/** Bones of a field gun and of a siege engine. */
export const GUN_BONES = 4;
export const ENGINE_BONES = 15;

/** A second axle behind or ahead of the first: z, wheel radius and half the track. */
export interface Axle {
  z: number;
  r: number;
  half: number;
}

/** Bolt thrower (great crossbow, ballista): bow limbs or torsion arms, a string, a slider and a winch. */
export interface BoltRig {
  kind: 'bolt';
  /** Stock pivot (it elevates about x here). */
  pivot: V3;
  /** Limb or arm root (left side; the right side mirrors in x) and its tip in the relaxed pose. */
  root: V3;
  tip: V3;
  /** Limb turn (rad) at full draw: the tips swing back. */
  bend: number;
  /** String height, nock z relaxed (the tips' z) and at full draw. */
  stringY: number;
  nockZ: number;
  drawZ: number;
  /** Windlass axle and the turns it makes over a full draw. */
  winch: V3;
  turns: number;
}

/** Trebuchet: a beam on an axle, a sling on the long end, a counterweight or pull ropes on the short end. */
export interface ArmRig {
  kind: 'arm';
  /** Traction (pull ropes) or counterweight. */
  traction: boolean;
  pivot: V3;
  long: number;
  short: number;
  sling: number;
  /** Arm angles (rad about x; the long arm points along (z, y) = (-cos a, sin a)): cocked and the top of the swing. */
  cocked: number;
  top: number;
  /** Seconds from the shot to the top of the swing, and the share of it when the stone leaves. */
  swing: number;
  releaseU: number;
  /** Sling angle relative to the arm (rad): folded when cocked, at the release, at the end of the swing. */
  rel0: number;
  relRelease: number;
  relEnd: number;
  /** Counterweight hinge to its centre (m), or 0. */
  drop: number;
  /** Where the pull ropes end (the pullers' hands), traction only. */
  fan: V3;
  /** Rest length of the pull ropes (m). */
  ropeLen: number;
  /** Windlass or treadwheel axle and turns over a full wind, or null. */
  winch: V3 | null;
  turns: number;
}

/** Bombard: a big barrel on a bed; recoil scales the gun recoil. */
export interface BombardRig {
  kind: 'bombard';
  kick: number;
}

/** Ram: a log hung from the ridge on two ropes, swinging like a pendulum. */
export interface RamRig {
  kind: 'ram';
  /** Rope tops (z) and their height. */
  hangZ: readonly [number, number];
  hangY: number;
  /** Rope length to the log's axis. */
  hangLen: number;
  /** Log joint (its centre at rest), and the z of its head's tip at rest. */
  log: V3;
  head: number;
  /** Swing angles (rad, + forward): drawn back, at the strike without a known target, and the most it swings. */
  back: number;
  strike: number;
  maxStrike: number;
}

/** Wheeled ladder: lies on its cart, rises about its foot until it leans on the wall. */
export interface LadderRig {
  kind: 'ladder';
  hinge: V3;
  length: number;
  /** Lean (rad above horizontal) without a known wall, and the horizontal reach to the wall face. */
  lean: number;
  reach: number;
}

export type EngineRig = BoltRig | ArmRig | BombardRig | RamRig | LadderRig;

/** What an engine builder returns besides its parts. */
export interface EngineMeta {
  /** Front wheels: radius, half the track and the axle's z. A sledge has wheelR 0. */
  wheelR: number;
  halfTrack: number;
  axleZ: number;
  axle2: Axle | null;
  /** The frame tips about the front axle to lift its trail while limbered (like a field gun). */
  trail: boolean;
  /** Trail end z (on the ground) for trail engines; the rear end otherwise. */
  trailZ: number;
  /** Elevation pivot of the main part, and the release point in the rest pose. */
  trunnion: V3;
  muzzle: V3;
  rig: EngineRig;
  /** Joint of every bone (ENGINE_BONES entries). */
  joints: V3[];
  /** Points the moving parts reach outside the rest pose (culling). */
  reach: V3[];
}
