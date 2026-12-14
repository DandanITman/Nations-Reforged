// A deleted building coming down (play-test round 11, sim/demolish): the pose of its model and the dust it
// throws up, as plain functions of the time since the delete, so the BuildingRenderer stays a thin caller
// and tests can check the shape. Over the collapse (sim/demolish COLLAPSE_TIME, 5 s) the building
//   - shakes: a jitter that swells over the first moment, then dies away as it sinks,
//   - sinks: down into its footprint, leaning a little to one side,
//   - crumbles: the clip height falls from its roof to the ground (the main material hides what is above),
//   - throws dust: puffs round the footprint, a big cloud as the walls go and a last one as it settles.
// At the end the model is below the ground and clipped away, so it can leave the world with no pop.

import { smoothstep } from '../../core/math';

/** Where the model stands this frame, relative to its normal placement. */
export interface CollapsePose {
  /** Shake offsets (m). */
  dx: number;
  dz: number;
  /** Sink (m, negative is down). */
  dy: number;
  /** Lean as rise per meter along local x and z (the batch's ground shear). */
  gx: number;
  gz: number;
  /** Height scale (the walls squash as they fall). */
  sy: number;
  /** Clip height in model space: nothing above it is drawn. */
  clip: number;
  /** Strategic block height share (1 standing, 0 gone). */
  block: number;
}

/** Peak shake amplitude (m) and its frequency (rad/s). */
const SHAKE_AMP = 0.14;
const SHAKE_FREQ = 38;
/** Share of the model height it sinks by the end, and the most it leans (rise per meter). */
const SINK_SHARE = 0.6;
const LEAN_MAX = 0.08;
/** Share of the collapse spent shaking before it starts to go. */
const SHAKE_LEAD = 0.18;

/** The pose `t` seconds into a collapse of `duration`, for a model `height` m tall; `seed` picks its lean. */
export function collapsePose(t: number, duration: number, height: number, seed: number, out: CollapsePose): CollapsePose {
  const u = Math.min(1, Math.max(0, t / Math.max(1e-6, duration)));
  // Swells over the lead, then fades while it comes down.
  const amp = SHAKE_AMP * (u < SHAKE_LEAD ? u / SHAKE_LEAD : Math.max(0, 1 - (u - SHAKE_LEAD) / (1 - SHAKE_LEAD)));
  out.dx = amp * Math.sin(t * SHAKE_FREQ + seed * 1.7);
  out.dz = amp * Math.sin(t * SHAKE_FREQ * 1.13 + seed * 2.9);
  const go = smoothstep(SHAKE_LEAD, 1, u);
  out.dy = -height * SINK_SHARE * go;
  const lean = LEAN_MAX * smoothstep(SHAKE_LEAD, 0.8, u);
  const a = seed * 2.399963;
  out.gx = Math.cos(a) * lean;
  out.gz = Math.sin(a) * lean;
  out.sy = 1 - 0.3 * go;
  // The roof goes first; the last of the walls are gone just before the end.
  out.clip = Math.max(0, height * (1 - smoothstep(SHAKE_LEAD * 0.6, 0.95, u)));
  out.block = 1 - go;
  return out;
}

/** One dust burst of a collapse: when (s), how many puffs, their size (m), the footprint share they ring, and how high up they start (share of the standing height). */
export interface CollapseDust {
  t: number;
  n: number;
  size: number;
  ring: number;
  rise: number;
}

/** The dust of a 5 s collapse: a puff as it starts to shake, steady puffs as it goes, the big cloud, a last settle. */
export const COLLAPSE_DUST: readonly CollapseDust[] = [
  { t: 0, n: 8, size: 0.7, ring: 1, rise: 0 },
  { t: 0.6, n: 6, size: 0.9, ring: 1, rise: 0.4 },
  { t: 1.1, n: 22, size: 1.6, ring: 0.9, rise: 0.3 },
  { t: 1.6, n: 10, size: 1.3, ring: 0.8, rise: 0.5 },
  { t: 2.2, n: 12, size: 1.4, ring: 0.7, rise: 0.4 },
  { t: 2.8, n: 18, size: 1.7, ring: 0.8, rise: 0.25 },
  { t: 3.4, n: 10, size: 1.3, ring: 0.6, rise: 0.2 },
  { t: 4.0, n: 14, size: 1.5, ring: 0.9, rise: 0.05 },
  { t: 4.6, n: 8, size: 1.1, ring: 1, rise: 0 },
];

/**
 * Call `burst` for each dust entry the collapse passed between `from` (exclusive; -1 before the first frame)
 * and `to` (inclusive) seconds, scaled from a 5 s collapse to `duration`.
 */
export function collapseDustBetween(from: number, to: number, duration: number, burst: (d: CollapseDust) => void): void {
  const k = duration / 5;
  for (const d of COLLAPSE_DUST) {
    const at = d.t * k;
    if (at > from && at <= to) burst(d);
  }
}
