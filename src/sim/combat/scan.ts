// Per-tick combat snapshot: living soldiers in a spatial hash, each squad's centroid, radius,
// living count and speed factor, and the gap to the nearest enemy squad (teams: sides.ts). Squads
// sheltered in a Town Hall (the town bell, TECH 24.4) are left out: they count as having nobody
// alive, so nothing targets, strikes, shoots or splashes them. No allocation after warm-up.

import type { Soldier, Squad } from '../types';
import type { World } from '../World';
import { ACQUIRE_KEEP, ATTACKED_MEMORY, MAN_RADIUS } from './constants';
import { foe, refreshSides } from './sides';
import { shareCost } from './share';
import { hiddenFrom } from '../heroes/buffs';
import { lastStand } from '../nations/japan';
import { trotPace } from '../nations/onTheMove';
import { squadCombatOf, type CombatState, type SquadCombat } from './state';

/** Length of (x, z). Unlike the Math.hypot builtin, V8 inlines this, so hot loops do not box numbers. */
export const len = (x: number, z: number): number => Math.sqrt(x * x + z * z);

export function prepare(world: World, cs: CombatState): void {
  const squads = world.squads;
  const hash = cs.hash;
  const items = cs.items;
  const itemSquad = cs.itemSquad;
  const scs = cs.scs;
  scs.length = squads.length;
  hash.clear();
  refreshSides(world, cs);
  let maxR = MAN_RADIUS;

  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    const sc = squadCombatOf(sq);
    scs[q] = sc;
    const soldiers = sq.soldiers;
    if (sq.garrison >= 0) {
      shelter(cs, sq);
      sc.alive = 0;
      sc.cx = sq.anchor.x;
      sc.cz = sq.anchor.z;
      sc.radius = 0;
      sc.speedScale = 1;
      continue;
    }
    let n = 0;
    let sx = 0;
    let sz = 0;
    let speed = 0;
    for (let i = 0; i < soldiers.length; i++) {
      const so = soldiers[i]!;
      if (!so.alive) continue;
      const k = hash.insert(so.pos.x, so.pos.z);
      items[k] = so;
      itemSquad[k] = sq;
      n++;
      sx += so.pos.x;
      sz += so.pos.z;
      speed += 1 - 0.3 * so.fatigue;
    }
    sc.alive = n;
    if (n === 0) {
      sc.cx = sq.anchor.x;
      sc.cz = sq.anchor.z;
      sc.radius = 0;
      sc.speedScale = 1;
      continue;
    }
    const cx = sx / n;
    const cz = sz / n;
    let r2 = 0;
    for (let i = 0; i < soldiers.length; i++) {
      const so = soldiers[i]!;
      if (!so.alive) continue;
      const dx = so.pos.x - cx;
      const dz = so.pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 > r2) r2 = d2;
    }
    sc.cx = cx;
    sc.cz = cz;
    sc.radius = Math.sqrt(r2) + sq.type.radius;
    // Round 10b Japan: a Bushido last stand does not slow with fatigue (sim/nations/japan.ts), and
    // Yabusame riders keep to a trot with a target in reach (sim/nations/onTheMove.ts).
    sc.speedScale = (lastStand(world, sq) ? 1 : speed / n) * trotPace(world, sq);
    if (sq.type.radius > maxR) maxR = sq.type.radius;
  }
  cs.maxRadius = maxR;

  // Gap to the nearest enemy squad, edge to edge: a plain pair loop over the living squads in list
  // order, on flat scratch arrays (late games have hundreds of squads, citizens included). Each squad
  // keeps the first (lowest index) of equal gaps, and each pair's gap is worked out once.
  let n = 0;
  if (pairQ.length < squads.length) growPairs(squads.length);
  for (let q = 0; q < squads.length; q++) {
    const sc = scs[q]!;
    sc.enemyGap = Infinity;
    sc.nearestEnemy = -1;
    if (sc.alive === 0) continue;
    const sq = squads[q]!;
    pairQ[n] = q;
    pairId[n] = sq.id;
    pairOwner[n] = sq.owner;
    pairX[n] = sc.cx;
    pairZ[n] = sc.cz;
    pairR[n] = sc.radius;
    pairGap[n] = Infinity;
    pairNear[n] = -1;
    n++;
  }
  const np = cs.np;
  const foes = cs.foes;
  for (let a = 0; a < n; a++) {
    const oa = pairOwner[a]!;
    if (oa < 0) continue;
    const ax = pairX[a]!;
    const az = pairZ[a]!;
    const ar = pairR[a]!;
    const ida = pairId[a]!;
    let gapA = pairGap[a]!;
    let nearA = pairNear[a]!;
    for (let b = a + 1; b < n; b++) {
      // foe(cs, oa, ob), inlined.
      const ob = pairOwner[b]!;
      if (ob === oa || ob < 0 || (oa < np && ob < np && foes[oa * np + ob] !== 1)) continue;
      // Too far to beat either one's nearest so far: no square root.
      const dx = ax - pairX[b]!;
      const dz = az - pairZ[b]!;
      const r = ar + pairR[b]!;
      const lim = Math.max(gapA, pairGap[b]!) + r + 1e-6;
      const d2 = dx * dx + dz * dz;
      if (d2 > lim * lim) continue;
      const gap = Math.max(0, Math.sqrt(d2) - ar - pairR[b]!);
      if (gap < gapA) {
        gapA = gap;
        nearA = pairId[b]!;
      }
      if (gap < pairGap[b]!) {
        pairGap[b] = gap;
        pairNear[b] = ida;
      }
    }
    pairGap[a] = gapA;
    pairNear[a] = nearA;
  }
  for (let k = 0; k < n; k++) {
    const sc = scs[pairQ[k]!]!;
    sc.enemyGap = pairGap[k]!;
    sc.nearestEnemy = pairNear[k]!;
  }
}

// Scratch for the enemy gap pair loop, per living squad (grown when squads outnumber it).
let pairQ = new Int32Array(0);
let pairId = new Int32Array(0);
let pairOwner = new Int32Array(0);
let pairX = new Float64Array(0);
let pairZ = new Float64Array(0);
let pairR = new Float64Array(0);
let pairGap = new Float64Array(0);
let pairNear = new Int32Array(0);

function growPairs(n: number): void {
  const cap = Math.max(256, n * 2);
  pairQ = new Int32Array(cap);
  pairId = new Int32Array(cap);
  pairOwner = new Int32Array(cap);
  pairX = new Float64Array(cap);
  pairZ = new Float64Array(cap);
  pairR = new Float64Array(cap);
  pairGap = new Float64Array(cap);
  pairNear = new Int32Array(cap);
}

/** A sheltered squad is out of the fight: no target, no duels, no charge. */
function shelter(cs: CombatState, sq: Squad): void {
  sq.target = -1;
  sq.engaged = false;
  sq.charging = false;
  const soldiers = sq.soldiers;
  for (let i = 0; i < soldiers.length; i++) {
    const so = soldiers[i]!;
    if (so.foe !== -1) {
      so.foe = -1;
      cs.strike[so.id] = 0;
    }
  }
}

/** Nearest living soldier of `sq` to (x, z), or null. */
export function nearestSoldier(sq: Squad, x: number, z: number): Soldier | null {
  let best: Soldier | null = null;
  let bd = Infinity;
  const soldiers = sq.soldiers;
  for (let i = 0; i < soldiers.length; i++) {
    const so = soldiers[i]!;
    if (!so.alive) continue;
    const dx = so.pos.x - x;
    const dz = so.pos.z - z;
    const d = dx * dx + dz * dz;
    if (d < bd) {
      bd = d;
      best = so;
    }
  }
  return best;
}

/**
 * True when a living man of `sq` (its combat snapshot `sc`) stands within `r` of (x, z): the one range
 * measure of ranged fire (play-test round 13), man to man, which the volley gate, the target pick
 * (ranged.ts pickTarget) and the walk in (targeting.ts rangedGap) all use.
 */
export function inReach(sq: Squad, sc: SquadCombat, x: number, z: number, r: number): boolean {
  // The block's circle holds every man: out of it, none is in reach.
  const cx = sc.cx - x;
  const cz = sc.cz - z;
  if (cx * cx + cz * cz > (r + sc.radius) ** 2) return false;
  const r2 = r * r;
  const soldiers = sq.soldiers;
  for (let i = 0; i < soldiers.length; i++) {
    const so = soldiers[i]!;
    if (!so.alive) continue;
    const dx = so.pos.x - x;
    const dz = so.pos.z - z;
    if (dx * dx + dz * dz <= r2) return true;
  }
  return false;
}

/** Squared distance from (px, pz) to the segment (ax, az) to (bx, bz). */
export function segDist2(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 1e-12 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = ax + dx * t - px;
  const ez = az + dz * t - pz;
  return ex * ex + ez * ez;
}

/**
 * The nearest living enemy squad within `reach` (edge gap), preferring one that attacks `sq` within
 * `attackerReach`. The current target is kept a little past both (ACQUIRE_KEEP) and wins small
 * differences. `skip` is a squad id to leave out (an attack move's unreachable target). Stance
 * targeting (targeting.ts) and attack moves (sweep.ts) share it.
 */
export function nearestFoe(world: World, cs: CombatState, sq: Squad, sc: SquadCombat, reach: number, attackerReach: number, skip = -1): number {
  const squads = world.squads;
  const scs = cs.scs;
  let best = -1;
  let bestScore = Infinity;
  // Past this gap nothing is picked, attacker or not: skip the other tests (late games have hundreds of squads).
  const far = Math.max(reach, attackerReach) * ACQUIRE_KEEP;
  for (let q = 0; q < squads.length; q++) {
    const ec = scs[q];
    if (ec === undefined || ec.alive === 0) continue;
    const dx = ec.cx - sc.cx;
    const dz = ec.cz - sc.cz;
    const d2 = dx * dx + dz * dz;
    const limit = far + ec.radius;
    if (d2 > limit * limit) continue;
    const gap = Math.max(0, Math.sqrt(d2) - ec.radius);
    const e = squads[q]!;
    // A hidden squad (Iga Shinobi, sim/heroes) is not picked until it shows, nor a general his guard
    // screens (round 10b, screen.ts).
    if (e.destroyed || !foe(cs, e.owner, sq.owner) || e.id === skip || hiddenFrom(e, sq.owner) || ec.screened) continue;
    // Free Cities let visiting merchants pass (round 18): they come from their gates.
    if (e.guest === true && world.players[sq.owner]?.neutral) continue;
    const keep = e.id === sq.target ? ACQUIRE_KEEP : 1;
    const attacker = e.target === sq.id || (sc.attackedBy === e.id && world.time - sc.attackedAt < ATTACKED_MEMORY);
    if (gap > reach * keep && !(attacker && gap <= attackerReach * keep)) continue;
    // Attackers first, then the nearest; the current target wins small differences. Round 16
    // (battleline, share.ts): a melee squad pays for an enemy squad its friends already go for.
    const score = (attacker ? 0 : 1e6) + gap - (e.id === sq.target ? 3 : 0) + shareCost(world, sq, e);
    if (score < bestScore) {
      bestScore = score;
      best = e.id;
    }
  }
  return best;
}
