// Play-test round 16, battleline ("npcs kind of crowd together instead of making it look like a battlefield
// fight"): headless field battles of mixed squads (melee, spears, archers, cavalry) on open ground, under
// army orders and as plain squads on an attack move. Every few seconds of the fight it measures the crowd:
// nearest same-side neighbour, the share of men closer than 0.7 m to a friend, the melee mass's width
// against its depth, how many squads share one enemy squad while others are free, squads standing idle
// near the fight and squad blocks lying on top of each other. Numbers: docs/feedback16-notes.md
// "battleline". Set SCENARIO_OUT to a file path to write them there.
// Pass 2 measures (with targets from the pass 2 numbers): a Conquer City army meeting a field army
// outside the walls, a hand group of plain squads on one attack move or one attack order, cavalry
// contacts (from which side they hit, charges, time in melee), the re-form after the fight (men back on
// their slots, the army in a line again) and reserve use (idle squads standing clear behind the fight,
// or clumped, and squads that step in where they are needed). The line at contact: width across and
// depth along the A to B axis of side A's squad centres at the first swing.

import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import { armiesOf } from '../../src/sim/armies/state';
import { planFarmSlots } from '../../src/sim/cities';
import { combatStateOf, squadCombatOf, type CombatState } from '../../src/sim/combat/state';
import { applyFortCommand } from '../../src/sim/forts';
import type { Army, Squad } from '../../src/sim/types';
import { boxGap } from '../../src/sim/units/avoid';
import { motionOf } from '../../src/sim/units/motion';
import { World } from '../../src/sim/World';
import { run, type Logged } from './combatHelpers';
import { addBuilding, addCity, flat, rich } from './fortsHelpers';
import { angleGap, flatMap } from './helpers';

const OUT = process.env.SCENARIO_OUT;
const say = (line: string): void => {
  if (OUT !== undefined && OUT !== '') appendFileSync(OUT, `${line}\n`);
};

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'england', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'japan', color: 0xd63a2f, isHuman: true },
];

/** Eight squads a side: 3 melee, 2 spears, 2 archers, 1 cavalry. A 16 squad side doubles it. */
const SIDE_A = ['en_man_at_arms', 'en_man_at_arms', 'en_man_at_arms', 'en_billman', 'en_billman', 'en_longbowman', 'en_longbowman', 'en_knight'];
const SIDE_B = ['jp_sohei', 'jp_sohei', 'jp_sohei', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_bushi_archer', 'jp_bushi_archer', 'jp_mounted_samurai'];

/**
 * 'handMove' and 'handAttack' (pass 2): side A as plain squads (no army) on one attack move, or one attack
 * order at the enemy squad nearest A's centre; side B an army on Hold Area.
 */
export type How = 'armies' | 'holdArea' | 'attackMove' | 'handMove' | 'handAttack';

export interface Sample {
  /** Median and 10th percentile nearest same-side neighbour (m) over living men. */
  nnMed: number;
  nnP10: number;
  /** Share of living men with a friend closer than 0.7 m. */
  close: number;
  /** Width and depth (m) of the men in duels, across and along the line between the two sides. */
  width: number;
  depth: number;
  /** Most squads of one side on one enemy squad, and enemy squads nobody targets at that time. */
  share: number;
  /** Most melee squads of one side on one enemy squad. */
  meleeShare: number;
  free: number;
  /** Melee squads with no man fighting or walking to a fight while an enemy stands within 40 m. */
  idle: number;
  /** The idle squads split (both sides): standing clear 8 to 20 m behind a friend in the fight, or the rest. */
  reserve: number;
  clumped: number;
  /** Side A melee squads not fighting with an enemy within 40 m: reserve, clumped (standing), moving. */
  aReserve: number;
  aClumped: number;
  aMoving: number;
  /** Pairs of same-side squad blocks overlapping by more than 1 m. */
  overlaps: number;
  /** Men in duels. */
  duels: number;
}

/** Side A's military squad centres at the first swing, across and along the A to B axis (m). */
export interface LineAtContact {
  width: number;
  depth: number;
  /** width / max(1, depth): over 1 a line, under 1 a column. */
  ratio: number;
  squads: number;
}

/** One cavalry contact: the rider squad first in melee (a duel or a charge impact) after being out of it. */
export interface CavContact {
  side: 'A' | 'B';
  squad: number;
  /** The first contact of this squad in the run. */
  first: boolean;
  /** Angle (deg) between the enemy block's facing and the bearing from it to the riders: 0 front, 180 rear. */
  angle: number;
  enemy: string;
  /** The enemy shoots or is a siege engine or gun. */
  soft: boolean;
  /** The enemy is a spear squad hit from the front (under 60 deg) while it was not already in melee. */
  intoSpears: boolean;
  /** A charge impact into braced men came with this contact. */
  braced: boolean;
}

/** Per cavalry squad: ticks of the fight (from the first swing) in melee, charging, moving and standing; charges and impacts. */
export interface CavRun {
  side: 'A' | 'B';
  squad: number;
  type: string;
  melee: number;
  charge: number;
  move: number;
  still: number;
  charges: number;
  impacts: number;
  bracedImpacts: number;
}

/** After the fight: how fast the winner's squads stand in their slots again, and the army in a line. */
export interface ReformRun {
  winner: 'A' | 'B';
  /** Seconds from the end of the sampled fight until it was over (loser gone, broken or 50 m away), -1 when not within 60 s. */
  endWait: number;
  /** Seconds from the fight's end until 90 percent of the squads had a mean slot error under 0.6 m (-1: not within 40 s). */
  settled: number;
  /** Armies: seconds until the squad centres stood in a line (width / depth over 1.5) again (-1: not within 40 s or no army). */
  lined: number;
  army: boolean;
  squads: number;
  /** Mean slot error (m) over the squads at the start and at the end of the re-form window. */
  err0: number;
  err1: number;
  /** Squads that lost men, and of those how many stand in fewer files than at the start. */
  lostMen: number;
  fewerFiles: number;
}

export interface BattleStats {
  samples: Sample[];
  /** Means over the samples. */
  nnMed: number;
  nnP10: number;
  close: number;
  width: number;
  depth: number;
  shareMax: number;
  shareMean: number;
  meleeShareMax: number;
  meleeShareMean: number;
  freeWhileShared: number;
  idle: number;
  overlaps: number;
  /** Seconds from the first swing until one side lost 70 percent of its men (or the cap). */
  dur: number;
  aLeft: number;
  bLeft: number;
  /** Pass 2: means of the idle split and side A's not fighting melee squads. */
  reserve: number;
  clumped: number;
  aReserve: number;
  aClumped: number;
  aMoving: number;
  /** Side A melee squads that went from not fighting (enemy within 40 m) to busy: all, and where needed. */
  stepAll: number;
  stepIns: number;
  /**
   * Round 16b (relief), side A's foot at the end of the sampled fight: squads down to a third of their men
   * or fewer and still alive, how many of those rest out of the fight (not busy, not in a melee), and
   * squads killed to the last man.
   */
  aWorn: number;
  aResting: number;
  aDead: number;
  /** Sim seconds from the start to the first swing (-1: none). */
  swingAt: number;
  contact: LineAtContact | null;
  cav: CavRun[];
  contacts: CavContact[];
  reform: ReformRun | null;
}

/** With BL_BREAK set: who stands under 0.7 m from whom (squad type and state: duel, seek, engaged, free). */
const BREAK = new Map<string, number>();
const breakdown = (): string => [...BREAK.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${v} ${k}`).join('\n');
const pct = (xs: number[], p: number): number => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]!;
};

const melee = (sq: Squad): boolean => sq.type.ranged === null && sq.type.role === 'military' && sq.type.special !== 'general';

/** Box of the squad's living men along its facing: the 90th percentile half extents (one stray man does not count). */
function box(sq: Squad): [number, number, number, number, number, number] {
  const c = Math.cos(sq.facing);
  const s = Math.sin(sq.facing);
  const men = sq.soldiers.filter((x) => x.alive);
  const mx = men.reduce((n, x) => n + x.pos.x, 0) / men.length;
  const mz = men.reduce((n, x) => n + x.pos.z, 0) / men.length;
  const ws = men.map((x) => Math.abs((x.pos.x - mx) * c - (x.pos.z - mz) * s));
  const ds = men.map((x) => Math.abs((x.pos.x - mx) * s + (x.pos.z - mz) * c));
  return [mx, mz, c, s, pct(ws, 0.9) + 0.3, pct(ds, 0.9) + 0.3];
}

const live = (sq: Squad): boolean => !sq.destroyed && sq.soldiers.some((x) => x.alive);
const military = (sq: Squad): boolean => sq.type.role === 'military' && sq.type.special !== 'general';
const isCav = (sq: Squad): boolean => military(sq) && (sq.type.mount === 'horse' || sq.type.mount === 'chariot');

/** A man of the squad duels, walks to a foe, or is struck at. */
export function busy(cs: CombatState, sq: Squad): boolean {
  return sq.soldiers.some((so) => so.alive && (so.foe !== -1 || cs.foeCount[so.id]! > 0 || cs.seek[so.id] !== -1));
}

/** Edge to edge gap of two squad blocks (m), from the combat state's centres and radii. */
export function gapOf(a: Squad, b: Squad): number {
  const p = squadCombatOf(a);
  const q = squadCombatOf(b);
  return Math.hypot(p.cx - q.cx, p.cz - q.cz) - p.radius - q.radius;
}

/** Mean position of the living men of a list of squads (null when none live). */
export function centreOf(list: Squad[]): { x: number; z: number } | null {
  let x = 0;
  let z = 0;
  let n = 0;
  for (const sq of list) if (!sq.destroyed) for (const so of sq.soldiers) if (so.alive) {
    x += so.pos.x;
    z += so.pos.z;
    n++;
  }
  return n > 0 ? { x: x / n, z: z / n } : null;
}

/** Unit vector from side `own`'s centre to side `foes`'s centre (north when either is gone). */
export function axisOf(own: Squad[], foes: Squad[]): { ux: number; uz: number } {
  const a = centreOf(own);
  const b = centreOf(foes);
  if (a === null || b === null) return { ux: 0, uz: 1 };
  const l = Math.hypot(b.x - a.x, b.z - a.z);
  return l < 1e-3 ? { ux: 0, uz: 1 } : { ux: (b.x - a.x) / l, uz: (b.z - a.z) / l };
}

/**
 * A squad not in the fight: 'moving' on a path, 'reserve' standing with its block at least 3 m clear of
 * every friendly block and 8 to 20 m behind the nearest friendly block in the fight (along the axis to
 * the enemy), else 'clumped'.
 */
export function idleKind(cs: CombatState, own: Squad[], foes: Squad[], sq: Squad): 'reserve' | 'clumped' | 'moving' {
  if (sq.path.length > 0) return 'moving';
  const mine = own.filter(live);
  const b = box(sq);
  for (const o of mine) if (o !== sq && boxGap(...b, ...box(o)) < 3) return 'clumped';
  const { ux, uz } = axisOf(own, foes);
  let best = Infinity;
  let behind = Number.NaN;
  for (const o of mine) {
    if (o === sq || !busy(cs, o)) continue;
    const c = centreOf([o])!;
    const d = Math.hypot(c.x - b[0], c.z - b[1]);
    if (d < best) {
      best = d;
      behind = (c.x - b[0]) * ux + (c.z - b[1]) * uz;
    }
  }
  return behind >= 8 && behind <= 20 ? 'reserve' : 'clumped';
}

/** Side A's military squad centres across and along the A to B axis. */
export function lineAtContact(A: Squad[], B: Squad[]): LineAtContact {
  const { ux, uz } = axisOf(A, B);
  const across: number[] = [];
  const along: number[] = [];
  for (const sq of A) {
    if (!live(sq) || !military(sq)) continue;
    const c = centreOf([sq])!;
    across.push(c.x * uz - c.z * ux);
    along.push(c.x * ux + c.z * uz);
  }
  const ext = (xs: number[]): number => (xs.length > 0 ? Math.max(...xs) - Math.min(...xs) : 0);
  const width = ext(across);
  const depth = ext(along);
  return { width, depth, ratio: width / Math.max(1, depth), squads: across.length };
}

/** Mean distance (m) of the squad's living men from their slots in its current layout (motion.ts ox, oz). */
export function slotError(sq: Squad): number {
  const m = motionOf(sq);
  const c = Math.cos(sq.facing);
  const s = Math.sin(sq.facing);
  let sum = 0;
  let n = 0;
  for (const so of sq.soldiers) {
    if (!so.alive || so.slot < 0 || so.slot >= m.layoutCount) continue;
    const lx = m.ox[so.slot]!;
    const lz = m.oz[so.slot]!;
    sum += Math.hypot(so.pos.x - (sq.anchor.x + lx * c + lz * s), so.pos.z - (sq.anchor.z - lx * s + lz * c));
    n++;
  }
  return n > 0 ? sum / n : 0;
}

/** Squad centres across and along the squads' mean facing: width / max(1, depth). */
export function lineRatio(list: Squad[]): number {
  if (list.length < 2) return 0;
  const f = Math.atan2(list.reduce((n, sq) => n + Math.sin(sq.facing), 0), list.reduce((n, sq) => n + Math.cos(sq.facing), 0));
  const fx = Math.sin(f);
  const fz = Math.cos(f);
  const across: number[] = [];
  const along: number[] = [];
  for (const sq of list) {
    const c = centreOf([sq])!;
    across.push(c.x * fz - c.z * fx);
    along.push(c.x * fx + c.z * fz);
  }
  return (Math.max(...across) - Math.min(...across)) / Math.max(1, Math.max(...along) - Math.min(...along));
}

const rider = (sq: Squad): boolean => sq.type.mount === 'horse' || sq.type.mount === 'chariot';

function sample(w: World, A: Squad[], B: Squad[], axis: { ux: number; uz: number }): Sample {
  const cs = combatStateOf(w);
  const sides = [A, B];
  const nn: number[] = [];
  let close = 0;
  let men = 0;
  for (const side of sides) {
    const pts: { x: number; z: number }[] = [];
    const tags: string[] = [];
    for (const sq of side) if (!sq.destroyed) for (const so of sq.soldiers) if (so.alive) {
      pts.push(so.pos);
      tags.push(`${sq.type.id.slice(3)}:${so.foe !== -1 ? 'duel' : cs.seek[so.id]! !== -1 ? 'seek' : sq.engaged ? 'eng' : 'free'}`);
    }
    for (let i = 0; i < pts.length; i++) {
      let best = Infinity;
      let bj = -1;
      for (let j = 0; j < pts.length; j++) {
        if (j === i) continue;
        const d = Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.z - pts[j]!.z);
        if (d < best) {
          best = d;
          bj = j;
        }
      }
      if (best === Infinity) continue;
      nn.push(best);
      men++;
      if (best < 0.7) {
        close++;
        const k = `${tags[i]} / ${tags[bj]}`;
        BREAK.set(k, (BREAK.get(k) ?? 0) + 1);
      }
    }
  }
  // The melee mass: men of foot melee squads in a duel with foot. Pass 2: riders and the men they fight are
  // left out (a ride round the line's end into the archers behind is the cavalry's job, not a crowd).
  const duel: { x: number; z: number; side: number }[] = [];
  for (let s = 0; s < 2; s++) {
    for (const sq of sides[s]!) {
      if (sq.destroyed || !melee(sq) || rider(sq)) continue;
      for (const so of sq.soldiers) {
        if (!so.alive || so.foe === -1) continue;
        const fs = w.squadOfSoldier(so.foe);
        if (fs !== undefined && rider(fs)) continue;
        duel.push({ x: so.pos.x, z: so.pos.z, side: s });
      }
    }
  }
  let width = 0;
  let depth = 0;
  // The axis between the two sides, as it was at the first swing (round 16b: it was taken from the living
  // men at each sample, and turned round once the riders stood behind the enemy line and the foot had
  // thinned out, which swapped width and depth).
  if (duel.length >= 2) {
    const ux = axis.ux;
    const uz = axis.uz;
    const along = duel.map((d) => d.x * ux + d.z * uz);
    const across = duel.map((d) => d.x * uz - d.z * ux);
    width = pct(across, 0.9) - pct(across, 0.1);
    depth = pct(along, 0.9) - pct(along, 0.1);
  }
  // Squads per target. A remnant of 3 men or fewer is left out: ringing it is the round 15 swarm rule.
  let share = 0;
  let meleeShare = 0;
  let free = 0;
  const riderId = (id: number): boolean => {
    const t = w.getSquad(id);
    return t !== undefined && rider(t);
  };
  const remnant = (id: number): boolean => {
    const t = w.getSquad(id);
    return t === undefined || t.soldiers.filter((so) => so.alive).length <= 3;
  };
  for (let s = 0; s < 2; s++) {
    const own = sides[s]!;
    const foes = sides[1 - s]!;
    const per = new Map<number, number>();
    for (const sq of own) if (!sq.destroyed && sq.target !== -1 && !remnant(sq.target)) per.set(sq.target, (per.get(sq.target) ?? 0) + 1);
    for (const v of per.values()) share = Math.max(share, v);
    // Pass 2: a rider block that charged into the line touches several blocks at once; it is left out here.
    const perM = new Map<number, number>();
    for (const sq of own) if (!sq.destroyed && melee(sq) && sq.target !== -1 && !remnant(sq.target) && !riderId(sq.target)) perM.set(sq.target, (perM.get(sq.target) ?? 0) + 1);
    for (const v of perM.values()) meleeShare = Math.max(meleeShare, v);
    for (const f of foes) if (!f.destroyed && f.type.role === 'military' && (per.get(f.id) ?? 0) === 0) free++;
  }
  // Idle melee squads near the fight (pass 2: split into reserve and clumped; side A's not fighting squads, moving too).
  let idle = 0;
  let reserve = 0;
  let clumped = 0;
  let aReserve = 0;
  let aClumped = 0;
  let aMoving = 0;
  for (let s = 0; s < 2; s++) {
    const foes = sides[1 - s]!.filter((f) => !f.destroyed);
    for (const sq of sides[s]!) {
      if (sq.destroyed || !melee(sq)) continue;
      const sc = cs.scs[w.squads.indexOf(sq)];
      if (sc === undefined) continue;
      const near = foes.some((f) => {
        const fc = cs.scs[w.squads.indexOf(f)];
        return fc !== undefined && Math.hypot(fc.cx - sc.cx, fc.cz - sc.cz) - fc.radius - sc.radius < 40;
      });
      if (!near) continue;
      const busy = sq.soldiers.some((so) => so.alive && (so.foe !== -1 || cs.foeCount[so.id]! > 0 || cs.seek[so.id] !== -1));
      if (!busy && !sq.engaged && sq.path.length === 0) {
        idle++;
        if (idleKind(cs, sides[s]!, sides[1 - s]!, sq) === 'reserve') reserve++;
        else clumped++;
      }
      if (s === 0 && !busy) {
        const k = idleKind(cs, A, B, sq);
        if (k === 'reserve') aReserve++;
        else if (k === 'clumped') aClumped++;
        else aMoving++;
      }
    }
  }
  // Overlapping blocks of one side.
  let overlaps = 0;
  for (const side of sides) {
    const live = side.filter((sq) => !sq.destroyed && sq.soldiers.some((x) => x.alive));
    const boxes = live.map(box);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (-boxGap(...boxes[i]!, ...boxes[j]!) > 1) overlaps++;
  }
  return {
    nnMed: pct(nn, 0.5),
    nnP10: pct(nn, 0.1),
    close: men > 0 ? close / men : 0,
    width,
    depth,
    share,
    meleeShare,
    free,
    idle,
    reserve,
    clumped,
    aReserve,
    aClumped,
    aMoving,
    overlaps,
    duels: duel.length,
  };
}

const aliveMen = (list: Squad[]): number => list.reduce((n, sq) => n + sq.soldiers.filter((s) => s.alive).length, 0);

function makeArmy(w: World, player: number, squads: Squad[]): Army {
  w.issue({ kind: 'createArmy', player, squadIds: squads.map((s) => s.id) });
  w.step();
  return w.armies[w.armies.length - 1]!;
}

/** Spawn a side as a loose gathered block of `cols` columns round (x, z), facing f. */
function spawnSide(w: World, player: number, types: string[], x: number, z: number, f: number): Squad[] {
  const cols = 4;
  const rows = Math.ceil(types.length / cols);
  return types.map((t, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    const dx = (c - (cols - 1) / 2) * 18;
    const dz = (r - (rows - 1) / 2) * 16 * (f === 0 ? -1 : 1);
    return w.spawnSquad(player, t, { x: x + dx, z: z + dz }, f);
  });
}

/** Spawn a side as a block of 4 columns 18 m apart and rows 16 m apart round (x, z), front row ahead along facing f. */
function spawnBlock(w: World, player: number, types: string[], x: number, z: number, f: number): Squad[] {
  const cols = 4;
  const rows = Math.ceil(types.length / cols);
  const rx = Math.cos(f);
  const rz = -Math.sin(f);
  const fx = Math.sin(f);
  const fz = Math.cos(f);
  return types.map((t, i) => {
    const across = ((i % cols) - (cols - 1) / 2) * 18;
    const ahead = ((rows - 1) / 2 - Math.floor(i / cols)) * 16;
    return w.spawnSquad(player, t, { x: x + rx * across + fx * ahead, z: z + rz * across + fz * ahead }, f);
  });
}

/**
 * Per tick bookkeeping over a fight (read only): the first swing and the line at contact, cavalry
 * contacts, charges and time shares, and side A's step-ins.
 */
class Tracker {
  seen = 0;
  swingAt = -1;
  contact: LineAtContact | null = null;
  /** Counting time shares; off after the sampled fight. */
  frozen = false;
  cav: (CavRun & { sq: Squad; was: boolean; wasCharging: boolean; contacts: number })[] = [];
  contacts: CavContact[] = [];
  stepAll = 0;
  stepIns = 0;
  private readonly start = new Map<number, number>();
  private readonly bySoldier = new Map<number, Squad>();
  private prevMelee = new Map<number, boolean>();
  private readonly prevIdle = new Map<number, boolean>();
  private readonly prevNeed = new Map<number, boolean>();

  constructor(
    private readonly w: World,
    private readonly A: Squad[],
    private readonly B: Squad[],
    private readonly onSwing?: () => void,
  ) {
    for (const sq of [...A, ...B]) {
      this.start.set(sq.id, sq.soldiers.length);
      for (const so of sq.soldiers) this.bySoldier.set(so.id, sq);
      if (isCav(sq)) {
        this.cav.push({ side: A.includes(sq) ? 'A' : 'B', squad: sq.id, type: sq.type.id, melee: 0, charge: 0, move: 0, still: 0, charges: 0, impacts: 0, bracedImpacts: 0, sq, was: false, wasCharging: false, contacts: 0 });
      }
    }
  }

  private squadOfSoldier(id: number): Squad | undefined {
    const k = this.bySoldier.get(id);
    if (k !== undefined) return k;
    return this.w.squads.find((sq) => sq.soldiers.some((so) => so.id === id));
  }

  /** After each tick; true once the first swing came. */
  tick(log: Logged[]): boolean {
    const w = this.w;
    const impacts = new Map<number, { target: number; braced: boolean }>();
    for (; this.seen < log.length; this.seen++) {
      const e = log[this.seen]!.e;
      if (e.kind === 'swing' && this.swingAt < 0) {
        this.swingAt = w.time;
        this.contact = lineAtContact(this.A, this.B);
        this.onSwing?.();
      }
      if (e.kind === 'chargeImpact') impacts.set(e.squad, { target: e.target, braced: e.braced });
    }
    const melee = new Map<number, boolean>();
    for (const sq of [...this.A, ...this.B]) melee.set(sq.id, !sq.destroyed && sq.soldiers.some((so) => so.alive && so.foe !== -1));
    const window = this.swingAt >= 0 && !this.frozen;
    for (const c of this.cav) {
      const sq = c.sq;
      if (sq.destroyed) continue;
      const sc = squadCombatOf(sq);
      const imp = impacts.get(sq.id);
      if (imp !== undefined) {
        c.impacts++;
        if (imp.braced) c.bracedImpacts++;
      }
      if (sq.charging && !c.wasCharging) c.charges++;
      c.wasCharging = sq.charging;
      const inMelee = melee.get(sq.id)! || imp !== undefined || (sc.impacted && w.time - sc.impactAt < 2);
      if (inMelee && !c.was) {
        let enemy: Squad | undefined;
        if (imp !== undefined && imp.target >= 0) enemy = w.getSquad(imp.target);
        if (enemy === undefined) {
          const so = sq.soldiers.find((x) => x.alive && x.foe !== -1);
          if (so !== undefined) enemy = this.squadOfSoldier(so.foe);
        }
        const rc = centreOf([sq]);
        const ec = enemy === undefined ? null : centreOf([enemy]);
        if (enemy !== undefined && rc !== null && ec !== null) {
          const angle = (angleGap(enemy.facing, Math.atan2(rc.x - ec.x, rc.z - ec.z)) * 180) / Math.PI;
          const t = enemy.type;
          this.contacts.push({
            side: c.side,
            squad: sq.id,
            first: c.contacts === 0,
            angle,
            enemy: t.id,
            soft: t.ranged !== null || t.gun !== null || t.line === 'siege' || t.line === 'artillery',
            intoSpears: t.line === 'spear' && angle < 60 && !(this.prevMelee.get(enemy.id) ?? false),
            braced: imp !== undefined && imp.braced,
          });
          c.contacts++;
        }
      }
      c.was = inMelee;
      if (window) {
        if (inMelee) c.melee++;
        else if (sq.charging) c.charge++;
        else if (sq.path.length > 0) c.move++;
        else c.still++;
      }
    }
    if (this.swingAt >= 0) this.steps();
    this.prevMelee = melee;
    return this.swingAt >= 0;
  }

  /** Side A melee squads going from not fighting with an enemy within 40 m to busy, and whether they were needed there. */
  private steps(): void {
    const cs = combatStateOf(this.w);
    const busyNow = new Map<number, boolean>();
    for (const sq of this.A) if (live(sq)) busyNow.set(sq.id, busy(cs, sq));
    const foes = this.B.filter((f) => live(f) && military(f));
    for (const sq of this.A) {
      if (!live(sq) || !melee(sq)) continue;
      const b = busyNow.get(sq.id)!;
      if (b && this.prevIdle.get(sq.id) === true) {
        this.stepAll++;
        if (this.prevNeed.get(sq.id) === true) this.stepIns++;
      }
      const idle = !b && foes.some((f) => gapOf(f, sq) < 40);
      this.prevIdle.set(sq.id, idle);
      if (!idle) {
        this.prevNeed.set(sq.id, false);
        continue;
      }
      // Needed: a friend in the fight within 30 m down to a third of its men, or an enemy within 40 m nobody of A takes on.
      const thin = this.A.some((f) => f !== sq && live(f) && military(f) && busyNow.get(f.id) === true && gapOf(f, sq) < 30 && f.soldiers.filter((x) => x.alive).length <= this.start.get(f.id)! / 3);
      const loose = foes.some((e) => gapOf(e, sq) < 40 && !this.A.some((a) => live(a) && a.target === e.id));
      this.prevNeed.set(sq.id, thin || loose);
    }
  }
}

/** The end of the fight: the loser is gone, retreating, or no living loser squad is within 50 m of a winner squad. */
function fightOver(W: Squad[], L: Squad[]): boolean {
  const foes = L.filter((sq) => live(sq) && military(sq) && !sq.retreating);
  if (foes.length === 0) return true;
  const mine = W.filter(live);
  return !foes.some((f) => mine.some((m) => gapOf(f, m) < 50));
}

/** After the sampled fight: wait (up to 60 s) for its end, then up to 40 s of re-forming by the winner. */
function reformAfter(w: World, A: Squad[], B: Squad[], aLeft: number, bLeft: number): ReformRun {
  const aWins = aLeft >= bLeft;
  const W = aWins ? A : B;
  const L = aWins ? B : A;
  const files0 = new Map(W.map((sq) => [sq.id, sq.files] as const));
  const men0 = new Map(W.map((sq) => [sq.id, sq.soldiers.length] as const));
  const t0 = w.time;
  let over = fightOver(W, L);
  for (let i = 0; i < 120 && !over; i++) {
    run(w, 0.5);
    over = fightOver(W, L);
  }
  const squads = W.filter((sq) => live(sq) && military(sq) && sq.type.gun === null);
  const army = squads.some((sq) => sq.army !== -1);
  const r: ReformRun = { winner: aWins ? 'A' : 'B', endWait: over ? w.time - t0 : -1, settled: -1, lined: -1, army, squads: squads.length, err0: 0, err1: 0, lostMen: 0, fewerFiles: 0 };
  if (!over) return r;
  const t1 = w.time;
  const meanErr = (list: Squad[]): number => (list.length > 0 ? list.reduce((n, sq) => n + slotError(sq), 0) / list.length : 0);
  r.err0 = meanErr(squads);
  for (let i = 0; i <= 80; i++) {
    const now = squads.filter(live);
    if (r.settled < 0 && now.length > 0 && now.filter((sq) => slotError(sq) < 0.6).length >= 0.9 * now.length) r.settled = w.time - t1;
    if (army && r.lined < 0 && lineRatio(now) > 1.5) r.lined = w.time - t1;
    if (i === 80) break;
    run(w, 0.5);
  }
  const end = squads.filter(live);
  r.err1 = meanErr(end);
  for (const sq of end) {
    if (sq.soldiers.filter((x) => x.alive).length >= men0.get(sq.id)!) continue;
    r.lostMen++;
    if (sq.files < files0.get(sq.id)!) r.fewerFiles++;
  }
  return r;
}

/**
 * Run a fight: up to `swingCap` s to the first swing, then a sample every 2 s for up to 90 s or until a
 * side lost 70 percent of its men; with `reform`, on after that to the fight's end and the re-form.
 */
export function measureFight(w: World, A: Squad[], B: Squad[], opts: { swingCap?: number; reform?: boolean; onSwing?: () => void } = {}): BattleStats {
  const log: Logged[] = [];
  const tr = new Tracker(w, A, B, opts.onSwing);
  const tStart = w.time;
  run(w, opts.swingCap ?? 150, (l) => tr.tick(l), log);
  const t0 = w.time;
  const a0 = aliveMen(A);
  const b0 = aliveMen(B);
  // The fight's axis: from A's foot and shooters to B's at the first swing (the riders stand on the wings).
  const axis = axisOf(A.filter((sq) => !rider(sq)), B.filter((sq) => !rider(sq)));
  const samples: Sample[] = [];
  let dur = 0;
  for (let t = 0; t < 45; t++) {
    run(w, 2, (l) => {
      tr.tick(l);
      return false;
    }, log);
    dur = w.time - t0;
    if (aliveMen(A) < a0 * 0.3 || aliveMen(B) < b0 * 0.3) break;
    samples.push(sample(w, A, B, axis));
  }
  tr.frozen = true;
  const mean = (f: (s: Sample) => number): number => (samples.length > 0 ? samples.reduce((n, s) => n + f(s), 0) / samples.length : 0);
  const fought = samples.filter((s) => s.duels >= 6);
  const meanF = (f: (s: Sample) => number): number => (fought.length > 0 ? fought.reduce((n, s) => n + f(s), 0) / fought.length : 0);
  const aLeft = aliveMen(A) / a0;
  const bLeft = aliveMen(B) / b0;
  const cs = combatStateOf(w);
  const foot = A.filter((sq) => melee(sq) && !rider(sq));
  const wornOut = foot.filter((sq) => live(sq) && sq.soldiers.filter((x) => x.alive).length <= sq.soldiers.length / 3);
  return {
    aWorn: wornOut.length,
    aResting: wornOut.filter((sq) => !sq.engaged && !busy(cs, sq)).length,
    aDead: foot.filter((sq) => !live(sq)).length,
    samples,
    nnMed: mean((s) => s.nnMed),
    nnP10: mean((s) => s.nnP10),
    close: mean((s) => s.close),
    width: meanF((s) => s.width),
    depth: meanF((s) => s.depth),
    shareMax: samples.reduce((n, s) => Math.max(n, s.share), 0),
    shareMean: mean((s) => s.share),
    meleeShareMax: samples.reduce((n, s) => Math.max(n, s.meleeShare), 0),
    meleeShareMean: mean((s) => s.meleeShare),
    freeWhileShared: mean((s) => (s.share >= 3 ? s.free : 0)),
    idle: mean((s) => s.idle),
    overlaps: mean((s) => s.overlaps),
    dur,
    aLeft,
    bLeft,
    reserve: mean((s) => s.reserve),
    clumped: mean((s) => s.clumped),
    aReserve: mean((s) => s.aReserve),
    aClumped: mean((s) => s.aClumped),
    aMoving: mean((s) => s.aMoving),
    stepAll: tr.stepAll,
    stepIns: tr.stepIns,
    swingAt: tr.swingAt < 0 ? -1 : tr.swingAt - tStart,
    contact: tr.contact,
    cav: tr.cav.map(({ side, squad, type, melee, charge, move, still, charges, impacts, bracedImpacts }) => ({ side, squad, type, melee, charge, move, still, charges, impacts, bracedImpacts })),
    contacts: tr.contacts,
    reform: opts.reform === true ? reformAfter(w, A, B, aLeft, bLeft) : null,
  };
}

/**
 * `size` squads a side (8 or 16), England at z 170 facing north, Japan at z 310 facing south, on open
 * ground. `how`: both are armies on Attack Area at the other's start (they meet in the field); England
 * attacks Japan holding the area; or plain squads on an attack move at each other; or (pass 2) England's
 * plain squads on one attack move or one attack order at Japan's army holding the area. `sides` replaces
 * the squad types (then `size` is ignored); `reform` measures the re-form after the fight.
 */
export function battle(seed: number, size: 8 | 16, how: How, opts: { reform?: boolean; sides?: [string[], string[]] } = {}): BattleStats {
  const w = new World(flatMap(480), { players: PLAYERS, seed });
  const ta = opts.sides?.[0] ?? (size === 8 ? SIDE_A : [...SIDE_A, ...SIDE_A]);
  const tb = opts.sides?.[1] ?? (size === 8 ? SIDE_B : [...SIDE_B, ...SIDE_B]);
  const A = spawnSide(w, 0, ta, 240, 170, 0);
  const B = spawnSide(w, 1, tb, 240, 310, Math.PI);
  if (how === 'attackMove') {
    w.issue({ kind: 'attackMove', squadIds: A.map((s) => s.id), target: { x: 240, z: 330 }, facing: null, frontage: null });
    w.issue({ kind: 'attackMove', squadIds: B.map((s) => s.id), target: { x: 240, z: 150 }, facing: null, frontage: null });
  } else if (how === 'handMove' || how === 'handAttack') {
    const b = makeArmy(w, 1, B);
    w.issue({ kind: 'armyOrder', player: 1, army: b.id, order: { kind: 'holdArea', x: 240, z: 310, r: 40 } });
    if (how === 'handMove') w.issue({ kind: 'attackMove', squadIds: A.map((s) => s.id), target: { x: 240, z: 330 }, facing: null, frontage: null });
    else {
      const c = centreOf(A)!;
      const near = [...B].sort((p, q) => Math.hypot(p.anchor.x - c.x, p.anchor.z - c.z) - Math.hypot(q.anchor.x - c.x, q.anchor.z - c.z) || p.id - q.id)[0]!;
      w.issue({ kind: 'attack', squadIds: A.map((s) => s.id), target: near.id });
    }
  } else {
    const a = makeArmy(w, 0, A);
    const b = makeArmy(w, 1, B);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'attackRegion', x: 240, z: 310, r: 40 } });
    if (how === 'armies') w.issue({ kind: 'armyOrder', player: 1, army: b.id, order: { kind: 'attackRegion', x: 240, z: 170, r: 40 } });
    else w.issue({ kind: 'armyOrder', player: 1, army: b.id, order: { kind: 'holdArea', x: 240, z: 310, r: 40 } });
  }
  return measureFight(w, A, B, { reform: opts.reform });
}

const PIECES = new Set(['wall', 'gate', 'tower']);
/** The rider squads of the two sides (cavalry flank reach: a rider duel is no charge into the enemy's front). */
const RIDERS = new Set(['en_knight', 'jp_mounted_samurai']);

/**
 * Conquer field fight: Japan's town at (440, 300) inside a finished tight ring (age 4, as in
 * scenarioConquer), Japan's army of eight on Hold Area 80 m outside the west wall, England's army of
 * eight and a general 150 m west of it ordered to Conquer the town. Measures the field fight (sampled
 * as `battle`; the general is outside A's lists), plus England's army phase and label at the first swing.
 */
export function conquerField(seed: number, opts: { reform?: boolean } = {}): BattleStats & { pieces: number; phase: string; label: string; holdX: number; ordered: string } {
  const w = new World(flat(600), { players: PLAYERS, seed });
  w.vision.revealAll = true;
  addCity(w, 0, 60, 60);
  addCity(w, 1, 560, 560);
  const city = addCity(w, 1, 440, 300, 0, false);
  addBuilding(w, 'barracks', 1, city.id, 458, 296);
  addBuilding(w, 'market', 1, city.id, 424, 294);
  city.farmSlots = planFarmSlots(w, city);
  city.level = 5;
  city.patriotAge = 4;
  w.player(0).age = 4;
  w.player(1).age = 4;
  rich(w, 1);
  applyFortCommand(w, { kind: 'fortify', player: 1, city: city.id, layout: 'tight' });
  applyFortCommand(w, { kind: 'upgradeWalls', player: 1, city: city.id });
  const pieces = w.buildings.filter((b) => b.city === city.id && PIECES.has(b.type));
  for (const b of pieces) {
    b.state = 'done';
    b.integrity = b.maxIntegrity;
  }
  w.step();
  const westX = pieces.length > 0 ? Math.min(...pieces.map((p) => p.x)) : city.x - 30;
  const holdX = westX - 80;
  const B = spawnBlock(w, 1, SIDE_B, holdX, 300, -Math.PI / 2);
  const A = spawnBlock(w, 0, SIDE_A, holdX - 150, 300, Math.PI / 2);
  // Conquer City needs a general: he rides 30 m behind the block (not counted in the line at contact).
  const general = w.spawnSquad(0, 'en_general', { x: holdX - 180, z: 300 }, Math.PI / 2);
  const a = makeArmy(w, 0, [...A, general]);
  const b = makeArmy(w, 1, B);
  w.issue({ kind: 'armyOrder', player: 1, army: b.id, order: { kind: 'holdArea', x: holdX, z: 300, r: 40 } });
  w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: city.id } });
  w.step();
  const ordered = a.order.kind;
  // England's army phase and label when the first swing comes.
  let phase = '(no swing)';
  let label = '';
  const s = measureFight(w, A, B, {
    swingCap: 300,
    reform: opts.reform,
    onSwing: () => {
      phase = armiesOf(w).brains.get(a.id)?.phase ?? '(none)';
      label = a.label;
    },
  });
  return { ...s, pieces: pieces.length, phase, label, holdX, ordered };
}

const r2 = (n: number): number => Math.round(n * 100) / 100;
const r0 = (n: number): number => Math.round(n);

export function line(label: string, s: BattleStats): string {
  return (
    `${label}: nn med ${r2(s.nnMed)} p10 ${r2(s.nnP10)} m, under 0.7 m ${Math.round(s.close * 100)}%, ` +
    `mass ${r2(s.width)} wide x ${r2(s.depth)} deep (${r2(s.width / Math.max(0.1, s.depth))}), ` +
    `share max ${s.shareMax} mean ${r2(s.shareMean)} melee ${s.meleeShareMax}/${r2(s.meleeShareMean)} free while 3+ ${r2(s.freeWhileShared)}, idle ${r2(s.idle)} (reserve ${r2(s.reserve)} clumped ${r2(s.clumped)}), ` +
    `overlaps ${r2(s.overlaps)}, ${s.samples.length} samples, dur ${Math.round(s.dur)} s, left A ${r2(s.aLeft)} B ${r2(s.bLeft)}`
  );
}

/** The line at contact, for a run's line. */
export function contactLine(s: BattleStats): string {
  const c = s.contact;
  if (c === null) return 'no contact';
  return `line at contact ${r2(c.width)} wide x ${r2(c.depth)} deep (${r2(c.ratio)}) over ${c.squads} squads, first swing at ${r0(s.swingAt)} s`;
}

/** Cavalry: contacts by angle and enemy kind, frontal charges into spears, time shares and charges per squad. */
export function cavLine(label: string, s: BattleStats): string {
  const all = s.contacts;
  const good = (c: CavContact): boolean => c.angle > 60 || c.soft;
  const first = all.filter((c) => c.first);
  const share = (xs: CavContact[], f: (c: CavContact) => boolean): string => (xs.length > 0 ? `${Math.round((xs.filter(f).length / xs.length) * 100)}%` : 'n/a');
  const per = s.cav.map((c) => {
    const n = Math.max(1, c.melee + c.charge + c.move + c.still);
    const pc = (k: number): number => Math.round((k / n) * 100);
    const fc = first.find((x) => x.squad === c.squad);
    return (
      `${c.side} ${c.type.slice(3)}#${c.squad} melee ${pc(c.melee)}% charging ${pc(c.charge)}% moving ${pc(c.move)}% still ${pc(c.still)}%, ` +
      `charges ${c.charges} impacts ${c.impacts} braced ${c.bracedImpacts}, first contact ${fc === undefined ? 'none' : `${r0(fc.angle)} deg on ${fc.enemy.slice(3)}`}`
    );
  });
  return (
    `${label} cavalry: ${all.length} contacts (first ${first.length}), flank or rear (over 60 deg) ${all.filter((c) => c.angle > 60).length}, on shooters or siege ${all.filter((c) => c.soft).length}, ` +
    `good share all ${share(all, good)} first ${share(first, good)}, frontal into fresh spears ${all.filter((c) => c.intoSpears).length} (braced impacts ${all.filter((c) => c.braced).length}), ` +
    `angles [${all.map((c) => `${c.side}${r0(c.angle)}`).join(' ')}] | ${per.join(' | ')}`
  );
}

/** Re-form after the fight. */
export function reformLine(label: string, s: BattleStats): string {
  const r = s.reform;
  if (r === null) return `${label} re-form: not measured`;
  const t = (x: number): string => (x < 0 ? 'not within 40 s' : `${r2(x)} s`);
  return (
    `${label} re-form: winner ${r.winner}, fight over after ${r.endWait < 0 ? 'not within 60 s' : `${r2(r.endWait)} s`}, ${r.squads} squads, ` +
    `slot error ${r2(r.err0)} -> ${r2(r.err1)} m, 90% under 0.6 m ${t(r.settled)}, ` +
    `line again ${r.army ? t(r.lined) : 'n/a (no army)'}, lost men ${r.lostMen} of which fewer files ${r.fewerFiles}`
  );
}

/** Reserve use of side A. */
export function reserveLine(label: string, s: BattleStats): string {
  return (
    `${label} reserve: A not fighting near the enemy: reserve ${r2(s.aReserve)} clumped ${r2(s.aClumped)} moving ${r2(s.aMoving)} (means), step-ins ${s.stepIns} needed of ${s.stepAll} all, ` +
    `relief: A foot squads worn (a third or fewer) and alive ${s.aWorn}, of those resting ${s.aResting}, killed to the last man ${s.aDead}`
  );
}

describe('battleline (play-test round 16): field battles read as lines, not a crowd', () => {
  for (const how of ['armies', 'holdArea', 'attackMove'] as const) {
    for (const size of [8, 16] as const) {
      it(`${size} v ${size} ${how}`, () => {
        const runs: BattleStats[] = [];
        for (const seed of [1, 2]) {
          const s = battle(seed, size, how);
          const label = `${size}v${size} ${how} seed ${seed}`;
          runs.push(s);
          say(`${line(label, s)}, ${contactLine(s)}`);
          if (process.env.BL_BREAK !== undefined) {
            say(breakdown());
            BREAK.clear();
          }
          expect(s.samples.length).toBeGreaterThan(0);
          // Before (round 15): 23 to 37 percent of the men stood under 0.7 m from a friend.
          expect(s.close).toBeLessThan(0.2);
          // Before: up to 5 melee squads on one enemy squad of 4 men or more.
          expect(s.meleeShareMax).toBeLessThanOrEqual(4);
        }
        const avg = (f: (s: BattleStats) => number): number => runs.reduce((t, s) => t + f(s), 0) / runs.length;
        // The melee mass is clearly wider than deep, and squads mostly take their own enemy squad (before:
        // 2.5 to 3.7 melee squads on the most shared enemy squad of 4 men or more, on average over the fight).
        expect(avg((s) => s.width / Math.max(0.1, s.depth))).toBeGreaterThan(1.5);
        expect(avg((s) => s.meleeShareMean)).toBeLessThanOrEqual(3);
        // The round 13 fight pace holds: a 8 v 8 or 16 v 16 fight is decided in about half a minute or more.
        expect(avg((s) => s.dur)).toBeGreaterThan(15);
      }, 240_000);
    }
  }
});

// Pass 2 measures: numbers only (one line per run through SCENARIO_OUT); light sanity checks.
const sane = (s: BattleStats): void => {
  expect(s.samples.length).toBeGreaterThan(0);
  for (const v of [s.nnMed, s.close, s.idle, s.reserve, s.clumped, s.aReserve, s.aClumped, s.aMoving]) expect(Number.isFinite(v)).toBe(true);
};

describe('battleline pass 2 measures (play-test round 16)', () => {
  it('conquer field fight: a Conquer City army meets a field army outside the walls', () => {
    for (const seed of [1, 2]) {
      const s = conquerField(seed);
      say(`conquer field seed ${seed}: ${line('', s).slice(2)}, ${contactLine(s)}, A phase at swing ${s.phase} "${s.label}", B holds at x ${r0(s.holdX)}`);
      say(reserveLine(`conquer field seed ${seed}`, s));
      expect(s.pieces).toBeGreaterThan(0);
      expect(s.ordered).toBe('conquer');
      sane(s);
      // Before (pass 1): the Conquer army walked into the field army as a column (mass 0.7 to 0.9 wide per deep).
      expect(s.close).toBeLessThan(0.2);
      expect(s.width / Math.max(0.1, s.depth)).toBeGreaterThan(1.5);
    }
  }, 240_000);

  for (const how of ['handMove', 'handAttack'] as const) {
    for (const size of [8, 16] as const) {
      it(`hand group ${size} v ${size} ${how} on an army holding the area`, () => {
        for (const seed of [1, 2]) {
          const s = battle(seed, size, how);
          say(`${line(`hand ${size}v${size} ${how} seed ${seed}`, s)}, ${contactLine(s)}`);
          sane(s);
          // Before: a hand group met the enemy as a column (line at contact 0.4 to 1.1 wide per deep, attack order 0.4).
          expect(s.close).toBeLessThan(0.2);
          expect(s.contact).not.toBeNull();
          expect(s.contact!.ratio).toBeGreaterThan(1.3);
        }
      }, 240_000);
    }
  }

  it('cavalry flank reach (armies 8 v 8 and 16 v 16)', () => {
    for (const size of [8, 16] as const) {
      for (const seed of [1, 2]) {
        const s = battle(seed, size, 'armies');
        say(cavLine(`${size}v${size} armies seed ${seed}`, s));
        sane(s);
        expect(s.cav.length).toBeGreaterThan(0);
        // The riders reach a flank or the rear, and never charge braced spears.
        expect(s.contacts.filter((c) => c.angle > 60).length).toBeGreaterThan(0);
        expect(s.contacts.filter((c) => c.braced).length).toBe(0);
        // Round 16b: the riders do not open the fight against the enemy's front. At least half of the first
        // contacts are a flank, the rear, or shooters (start of 16b: none of them), and with one rider squad
        // a side (8 v 8) all of them.
        // Round 16b (guard): riders that meet the enemy's riders on their wing (a counter-charge within 45 m,
        // cavalry.ts RIDERS_NEAR, by design) are left out of the count: with two rider squads a side (16 v 16)
        // every wing has a rider duel first. What the rule forbids is a first charge into the front of foot.
        const first = s.contacts.filter((c) => c.first && !RIDERS.has(c.enemy));
        const good = first.filter((c) => c.angle > 60 || c.soft).length;
        expect(good).toBeGreaterThanOrEqual(size === 8 ? first.length : first.length / 2);
        if (size === 8) expect(first.length).toBeGreaterThan(0);
        // They pull out and charge again: no rider squad stands in a melee for most of the fight (start of 16b: up to 87 percent).
        // Play-test round 18 (men go on to the next foe at once): over 14 seeds the mean is 0.55 (was 0.54), the most 0.68 (was 0.66).
        if (size === 8) for (const c of s.cav) expect(c.melee / Math.max(1, c.melee + c.charge + c.move + c.still)).toBeLessThan(0.65);
      }
    }
  }, 240_000);

  it('re-form after the fight', () => {
    let ended = 0;
    for (const how of ['armies', 'holdArea', 'attackMove'] as const) {
      for (const size of [8, 16] as const) {
        for (const seed of [1, 2]) {
          const s = battle(seed, size, how, { reform: true });
          say(reformLine(`${size}v${size} ${how} seed ${seed}`, s));
          sane(s);
          expect(s.reform).not.toBeNull();
          const r = s.reform!;
          // A 16 v 16 field fight of two armies grinds on past the 60 s wait (remnants fight to the end).
          if (r.endWait < 0) continue;
          ended++;
          // Before (pass 1): squads stood where the fight left them (no re-form).
          expect(r.settled).toBeGreaterThanOrEqual(0);
          expect(r.settled).toBeLessThanOrEqual(10);
          if (r.army) expect(r.lined).toBeGreaterThanOrEqual(0);
        }
      }
    }
    expect(ended).toBeGreaterThanOrEqual(8);
  }, 240_000);

  it('reserve use: 10 melee and 2 archers attack 4 melee and 2 archers holding the area', () => {
    const a = ['en_man_at_arms', 'en_billman', 'en_man_at_arms', 'en_billman', 'en_man_at_arms', 'en_billman', 'en_man_at_arms', 'en_billman', 'en_man_at_arms', 'en_billman', 'en_longbowman', 'en_longbowman'];
    const b = ['jp_sohei', 'jp_sohei', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_bushi_archer', 'jp_bushi_archer'];
    const SEEDS = 12;
    const sum = { clumped: 0, close: 0, reserve: 0, dead: 0 };
    for (let seed = 1; seed <= SEEDS; seed++) {
      const s = battle(seed, 8, 'holdArea', { sides: [a, b] });
      say(`${line(`reserve 12v6 seed ${seed}`, s)}, ${contactLine(s)}`);
      say(reserveLine(`reserve 12v6 seed ${seed}`, s));
      sane(s);
      // The army goes in: its line once stood 45 m from the enemy for good (round 17, deploy.ts stepLine).
      expect(s.contact, `seed ${seed}`).not.toBeNull();
      sum.clumped += s.aClumped / SEEDS;
      sum.close += s.close / SEEDS;
      sum.reserve += s.aReserve / SEEDS;
      sum.dead += s.aDead / SEEDS;
    }
    // The spare squads do not stand in a blob near the fight (before: clumped 0.2 to 0.3 a sample).
    expect(sum.clumped).toBeLessThan(0.2);
    expect(sum.close).toBeLessThan(0.2);
    // They stand in the reserve row behind the front, and the bigger side does not fight to the last man.
    expect(sum.reserve).toBeGreaterThan(0.5);
    expect(sum.dead).toBeLessThan(1.5);
  }, 240_000);
});
