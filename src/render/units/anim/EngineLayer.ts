// Engine work layer of siege crews (docs/TECH.md section 23.4): the poses a crew takes from its
// engine's state rather than from a sim action. Men at a rolling engine push it (ram crews grip its
// frame); ram crews heave in time with each blow (squad.gun.firedAt); ladder crews brace the ladder
// up while it rises and steady it once it stands. Each man works from his own side of the engine:
// men on its left play the clips mirrored. Sim actions (reload, aim, fire, duels) layer over this.
// Allocation free.

import type { Gun, Soldier, Squad } from '../../../sim/types';
import type { ActClip } from './act';
import type { EngineClips, EngineGroup } from './clipsCrew';
import type { SoldierAnim } from './SoldierAnim';
import { HEAVE_STRIKE } from './clipsCrew';

/** What a crewman does at his engine. */
export const Eng = { None: 0, Push: 1, Grip: 2, Heave: 3, Raise: 4, Hold: 5 } as const;
export type Eng = (typeof Eng)[keyof typeof Eng];

/** A man works his engine within this distance (m) of its centre; trebuchets are bigger. */
const NEAR = 4.5;
const NEAR_BIG = 7;
/** The engine counts as rolling when it moved this far (m, both axes summed) over the last tick. */
const MOVED = 0.004;
/** Seconds after a blow a ram crew keeps heaving (rams strike every 4 to 5 s). */
const RAM_ACTIVE = 8;
/**
 * Seconds a ladder takes to rise: the engine renderer raises it over LADDER_RISE once it stands
 * (deployed), or with the sim's setup countdown; a raise marked by `firedAt` takes RAISE_TIME (TECH 23.2).
 */
const LADDER_RISE = 6;
const RAISE_TIME = 15;
/** Lateral offset (m) a man must cross before he changes sides of the engine (no flicker on the line). */
const SIDE_DEAD = 0.15;

/**
 * A ladder is rising: the sim's crew raises it at its wall (their 'reload' action, or a setup
 * countdown), or it has just stood up (`up` seconds ago) and the engine renderer still lifts it, or
 * the sim marked the raise by `firedAt`.
 */
function rising(g: Gun, so: Soldier, now: number, up: number): boolean {
  if (!g.deployed) return so.action === 'reload' || g.setupLeft > 0;
  if (up < LADDER_RISE) return true;
  return g.firedAt >= 0 && now >= g.firedAt && now - g.firedAt < RAISE_TIME;
}

/**
 * The engine pose a crewman should take now: `moving` the engine rolls, `up` seconds since a
 * ladder stood up.
 */
function want(group: EngineGroup, g: Gun, so: Soldier, sq: Squad, now: number, moving: boolean, up: number): Eng {
  switch (group) {
    case 'ram':
      if (moving) return Eng.Grip;
      if (g.firedAt >= 0 && now >= g.firedAt && now - g.firedAt < RAM_ACTIVE) return Eng.Heave;
      return sq.targetBuilding >= 0 || sq.order.kind === 'attackBuilding' ? Eng.Grip : Eng.None;
    case 'ladder':
      // Push it to the wall, brace it up, then steady it while it stands.
      if (moving) return Eng.Push;
      if (rising(g, so, now, up)) return Eng.Raise;
      return g.deployed ? Eng.Hold : Eng.None;
    default:
      return moving ? Eng.Push : Eng.None;
  }
}

function clipOf(e: EngineClips, kind: Eng): ActClip | null {
  switch (kind) {
    case Eng.Push:
      return e.push;
    case Eng.Grip:
      return e.grip ?? e.push;
    case Eng.Heave:
      return e.heave;
    case Eng.Raise:
      return e.raise;
    case Eng.Hold:
      return e.hold;
    default:
      return null;
  }
}

/**
 * Per-frame engine state of a crewman: his side of the engine, the pose for the engine's state and
 * the cross-fade between poses. `now` is the interpolated sim time. With dt = 0 (hit-stop) the pose
 * is followed but no weight moves.
 */
export function updateEngine(st: SoldierAnim, so: Soldier, sq: Squad, now: number, dt: number): void {
  const set = st.set;
  const crew = set !== null ? set.crew : null;
  const g = sq.gun;
  let kind: Eng = Eng.None;
  if (crew !== null && g !== null) {
    const dx = so.pos.x - g.pos.x;
    const dz = so.pos.z - g.pos.z;
    // Local +x of the engine is (cos f, -sin f): a man on that side has the engine on his right.
    const lx = dx * Math.cos(g.facing) - dz * Math.sin(g.facing);
    if (lx > SIDE_DEAD) st.crewSide = 1;
    else if (lx < -SIDE_DEAD) st.crewSide = -1;
    const moving = Math.abs(g.pos.x - g.prevPos.x) + Math.abs(g.pos.z - g.prevPos.z) > MOVED;
    // When a ladder stood up (an engine first seen standing counts as up long ago).
    if (g.deployed && !st.engWasUp) st.engUp = st.engSeen ? now : -1e9;
    st.engWasUp = g.deployed;
    st.engSeen = true;
    const near = crew.group === 'weight' ? NEAR_BIG : NEAR;
    if (so.foe < 0 && !sq.retreating && dx * dx + dz * dz < near * near) kind = want(crew.group, g, so, sq, now, moving, now - st.engUp);
  }
  const c = st.eng;
  const p = st.engPrev;
  const clip = crew !== null && kind !== Eng.None ? clipOf(crew.sides[st.crewSide > 0 ? 0 : 1].engine, kind) : null;
  if (clip !== c.clip) {
    if (c.clip !== null && c.w > 0.002) {
      p.copy(c);
      p.out = true;
    }
    c.clear();
    if (clip !== null) {
      c.clip = clip;
      c.start = now;
      c.rate = 1;
      c.loops = 1;
    }
  }
  st.engKind = clip !== null ? kind : Eng.None;
  // A heave plays from each blow (hit-stop time lost on the last one does not carry over).
  if (kind === Eng.Heave && g !== null && c.clip !== null && c.start !== g.firedAt) {
    c.start = g.firedAt - HEAVE_STRIKE;
    c.stall = 0;
  }
  if (!(dt > 0)) return;
  if (c.clip !== null) {
    c.w += dt / c.clip.fadeIn;
    if (c.w > 1) c.w = 1;
  }
  if (p.clip !== null) {
    p.w -= dt / p.clip.fadeOut;
    if (p.w <= 0) p.clear();
  }
}
