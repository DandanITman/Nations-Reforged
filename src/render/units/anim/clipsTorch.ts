// Torch throw (play-test round 2, docs/TECH.md section 33.x): a soldier at an enemy building throws a
// burning torch at it overhand with his free arm, so his weapon stays in the weapon hand: the left arm
// (an archer's right: his bow is in the left). A shield bearer throws with the shield arm (a simple
// choice: the shield rides up with the throw). Riders play the same clip: in the saddle applyCombat
// drops the leg offsets and turns the hips at the waist, so only the arm and the chest move. One shot,
// TORCH.clip long; the torch leaves the hand TORCH.release in (the sim's 'torchThrown' then).

import type { WeaponKind } from '../../../data/units';
import { TORCH } from '../../../data/weapons';
import { ARM_L, ARM_R, Ease, makeClip, type ActClip, type ActSpec } from './act';
import type { ArmGoal, V3 } from './armIk';
import { LUNGE, spec, STANCE, type SetCtx } from './clipKit';

const { Smooth, Out, In, Snap } = Ease;

/** Sim time into the throw clip at which the torch leaves the hand. */
export const TORCH_RELEASE = TORCH.release;

/** The throw is made with the right arm (archers: the bow fills the left hand); otherwise the left. */
export const torchRightHanded = (kind: WeaponKind): boolean => kind === 'bow';

/** Families that never throw torches (gun and engine crews): no clip. */
const NO_TORCH: ReadonlySet<WeaponKind> = new Set<WeaponKind>(['crew', 'rammer']);

/**
 * The torch throw for a clip set, or null for crews. Authored for the left arm and mirrored for the right.
 * `right` forces the arm: Rome's pila (round 10b) are thrown overhand with the right arm (CombatSet.hurl).
 */
export function torchClip(ctx: SetCtx, right = torchRightHanded(ctx.kind)): ActClip | null {
  if (NO_TORCH.has(ctx.kind)) return null;
  const sx = right ? -1 : 1;
  const goal = (fist: V3, elbow: V3): ArmGoal => ({ fist: [fist[0] * sx, fist[1], fist[2]], elbow: [elbow[0] * sx, elbow[1], elbow[2]] });
  const key = (body: ActSpec, torso: V3, head: V3, fist: V3, elbow: V3): ActSpec => {
    const a = goal(fist, elbow);
    const turn: ActSpec = { torso: [torso[0], torso[1] * sx, torso[2] * sx], head: [head[0], head[1] * sx, head[2] * sx] };
    return spec(body, turn, right ? { armR: a } : { armL: a });
  };
  // The torch low at the side, taken up behind the head (the chest turned away), snapped over the
  // shoulder with the weight onto the front knee, the arm following through down across the body.
  const low = key(STANCE, [4, 0, 0], [0, 0, 0], [0.22, 1.0, 0.14], [0.5, -1, 0]);
  const cock = key(STANCE, [-8, 28, 0], [-4, -24, 0], [0.24, 1.62, -0.26], [1, -0.1, -0.3]);
  const release = key(LUNGE, [10, -10, 0], [-6, 8, 0], [0.13, 1.78, 0.34], [1, -0.3, 0]);
  const follow = key(LUNGE, [22, -20, 0], [-10, 12, 0], [-0.04, 1.08, 0.42], [0.6, -1, 0]);
  const settle = key(STANCE, [8, -4, 0], [-2, 2, 0], [0.16, 1.02, 0.22], [0.5, -1, 0]);
  return makeClip(
    right ? 'torch.throwR' : 'torch.throw',
    ctx,
    [
      [0, Smooth, low],
      [0.2, In, cock],
      [TORCH_RELEASE, Snap, release],
      [0.52, Out, follow],
      [TORCH.clip, Smooth, settle],
    ],
    { fadeIn: 0.1, fadeOut: 0.25, minPlay: TORCH_RELEASE + 0.05, mask: right ? ARM_R : ARM_L },
  );
}
