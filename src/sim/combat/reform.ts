// Play-test round 16 pass 2 (battleline: re-form after the fight). A squad whose fight is over (no target,
// holding, not in a melee, for REFORM_CALM s) re-forms: its men walk back into their ranks (they do: idle
// men go to their slots, movement.ts), the block turns to face the nearest enemy within REFORM_FACE m when
// it lies more than REFORM_TURN off its facing (and back to the facing it stood in once that enemy is
// gone), and foot that lost men close their files: the block keeps the ranks it had at full strength
// instead of a full front rank and a few men behind it (the layout packs the living men front first,
// units/motion.ts syncLayout). Only the facing and the files change: the anchor never moves, so a squad
// stays on its post, its wall or its Stand Ground spot. An army dresses its battle line on top of this
// (armies/deploy.ts).
// Runtime only: the calm times follow from the sim (saves replay commands, which give the same times).

import { squareOn } from '../abilities/hooks';
import type { Squad } from '../types';
import type { World } from '../World';
import { len } from './scan';
import { foe } from './sides';
import type { CombatState, SquadCombat } from './state';

/** A squad counts as out of its fight after this long with no target, holding and out of a melee (s). */
const REFORM_CALM = 3;
/** It faces the nearest enemy squad whose block edge is within this (m)... */
const REFORM_FACE = 40;
/** ...when it lies more than this off its facing (rad). */
const REFORM_TURN = (30 * Math.PI) / 180;
/** The enemy to face is looked for this often (ticks). */
const LOOK_EVERY = 10;

interface Calm {
  /** Since when the squad is out of its fight, and when it was last seen so (s). */
  since: number;
  seen: number;
  /** The facing it turns to (NaN: none). */
  face: number;
  /** The facing it stood in when its fight ended (it turns back to it once the threat is gone). */
  home: number;
  /** True while it faces a threat (off its home facing). */
  turned: boolean;
}

/** The files a squad had before it closed them, and the files this module gave it last. */
interface Files {
  full: number;
  own: number;
}

const files = new WeakMap<Squad, Files>();

const calms = new WeakMap<World, Map<number, Calm>>();

function calmsOf(world: World): Map<number, Calm> {
  let m = calms.get(world);
  if (m === undefined) {
    m = new Map();
    calms.set(world, m);
  }
  return m;
}

/** True for a squad this re-forms: a block of the field (no engine crew, wall men, hollow square or testudo). */
const blockSquad = (sq: Squad): boolean =>
  sq.type.role === 'military' && sq.gun === null && sq.type.special !== 'general' && !sq.testudo && !squareOn(sq);

/**
 * One tick of squad `sq` (index q) in updateIntents, before its target is looked at: a squad out of its
 * fight faces the nearest threat (sc.wantFacing, read by movement.ts) and closes its files.
 */
export function reformStep(world: World, cs: CombatState, q: number, sq: Squad, sc: SquadCombat): void {
  const m = calmsOf(world);
  const out = sq.target === -1 && sq.order.kind === 'hold' && !sq.engaged && sq.path.length === 0 && blockSquad(sq);
  if (!out) {
    if (m.size > 0) m.delete(sq.id);
    return;
  }
  const time = world.time;
  let c = m.get(sq.id);
  if (c === undefined || time - c.seen > 0.25) {
    c = { since: time, seen: time, face: Number.NaN, home: sq.facing, turned: false };
    m.set(sq.id, c);
  }
  c.seen = time;
  if (time - c.since < REFORM_CALM) return;
  // Stand Ground and a braced block keep the place and the facing the player gave them, to the man.
  if (sq.stance === 'standGround' || sc.braceHold) return;
  const look = (world.tick + sq.id) % LOOK_EVERY === 0;
  if (look) closeFiles(sq, sc);
  // Hold Fire keeps its facing too.
  if (sq.stance === 'holdFire') return;
  if (look) {
    // A turn under way follows the threat; a new one starts only when it lies well off the facing. With
    // the threat gone the block turns back to the facing it stood in.
    const f = threatFacing(world, cs, q, sq, sc);
    if (f !== f) {
      if (c.turned) c.face = c.home;
      c.turned = false;
    } else if (c.face === c.face || Math.abs(off(f, sq.facing)) > REFORM_TURN) {
      c.face = f;
      c.turned = true;
    }
  }
  if (c.face !== c.face) return;
  if (Math.abs(off(c.face, sq.facing)) < 0.05) c.face = Number.NaN;
  else sc.wantFacing = c.face;
}

/** Signed angle from b to a, in (-pi, pi]. */
function off(a: number, b: number): number {
  const d = a - b;
  return d - 2 * Math.PI * Math.floor((d + Math.PI) / (2 * Math.PI));
}

/**
 * Foot that lost men take fewer files, so the block keeps the ranks it had at full strength (a single
 * rank the player drew stays a single rank, only shorter); men that came back (healing in a city) open
 * the files again. A squad at full strength is never touched, and files another order set are the new
 * full ones.
 */
function closeFiles(sq: Squad, sc: SquadCombat): void {
  if (sq.type.ranged !== null || sq.type.mount !== 'none') return;
  const total = sq.soldiers.length;
  let f = files.get(sq);
  if (f === undefined || f.own !== sq.files) {
    if (sc.alive >= total) return;
    f = { full: sq.files, own: sq.files };
    files.set(sq, f);
  }
  const ranks = Math.max(1, Math.ceil(total / f.full));
  const want = Math.min(f.full, Math.max(1, Math.ceil(sc.alive / ranks)));
  if (want === sq.files) return;
  sq.files = want;
  f.own = want;
}

/** Facing toward the nearest enemy squad within REFORM_FACE (NaN: none). */
function threatFacing(world: World, cs: CombatState, q: number, sq: Squad, sc: SquadCombat): number {
  const squads = world.squads;
  let best = REFORM_FACE;
  let fx = Number.NaN;
  for (let k = 0; k < squads.length; k++) {
    if (k === q) continue;
    const ec = cs.scs[k];
    if (ec === undefined || ec.alive === 0) continue;
    const gap = len(ec.cx - sc.cx, ec.cz - sc.cz) - ec.radius - sc.radius;
    if (gap >= best) continue;
    const e = squads[k]!;
    if (e.destroyed || e.garrison >= 0 || e.type.role !== 'military' || !foe(cs, e.owner, sq.owner)) continue;
    best = gap;
    fx = Math.atan2(ec.cx - sc.cx, ec.cz - sc.cz);
  }
  return fx;
}
