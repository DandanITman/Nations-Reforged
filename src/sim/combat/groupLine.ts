// Play-test round 16 (battleline: "npcs kind of crowd together instead of making it look like a
// battlefield fight"): a hand-picked group of plain squads (not in an army) meets an enemy force in the open
// as a battle line, like an army does (armies/deploy.ts). An attack move or an attack order that covers
// LINE_MIN or more line squads (foot, archers, riders) of one owner, LINE_HAND of them hand to hand,
// registers a line group. While it marches the group looks for visible enemy military squads near its
// centre; once enough are seen, still LINE_ROOM off, it halts and forms its line (armies/layout.ts
// lineSlots: foot side by side in front, archers behind, riders on the wings) facing them LINE_AHEAD ahead
// of its centre, holds it until most squads stand in it or LINE_MAX s pass, then walks on in line (slots
// LINE_STEP ahead of its centre, so the fast squads wait for the slow). Once an enemy is within
// LINE_ENGAGE (or a squad is in a melee) the squads go back to their own orders: an attack move fights the
// enemy block nearest each squad with its sweep (scan.ts nearestFoe, share.ts spreads them), an attack
// order goes at the player's target (targeting.ts spreadPoint and lapPoint spread them over it). Shooters
// go back to their orders as soon as an enemy (the target) is in their range, so they shoot from the
// second line while the foot walk on. Slot walks are plain moves: the attack move's sweep waits in the
// group (sweepScan's MELEE_ACQUIRE reach would break the line long before it meets the enemy) and goes
// back on the order when the squad is let go. LINE_ENGAGE is short (the lines meet as lines): with fog,
// squads see about 45 to 55 m, so the line forms late and has no time to stand before a nearer release.
// A new player order (manualAt), an army, a retreat, the bell or death takes a squad out; fewer than
// LINE_MIN left ends the group. Runtime only: saves replay the commands, which build the same groups.

import type { Vec2 } from '../../core/math';
import { roleOf } from '../armies/ctx';
import { lineSlots, slotX, slotZ } from '../armies/layout';
import { strengthOf } from '../armies/strength';
import { isHeavy } from '../nav/heavy';
import type { Squad, SquadOrder, Sweep } from '../types';
import { motionOf } from '../units/motion';
import type { World } from '../World';
// orderAttack and releaseCombat live in index.ts, which imports this file (called during the combat step only, like sweep.ts).
import { orderAttack, releaseCombat } from './index';
import { len, nearestFoe } from './scan';
import { aimOf, countShares, moveShare } from './share';
import { foe } from './sides';
import { siegeOf } from './siegeState';
import { squadCombatOf, type CombatState } from './state';
import { resumeSweep, sweepScan } from './sweep';
// targeting.ts imports sweep.ts, which imports this file: called during the combat step only.
import { rangedGap, shotRange } from './targeting';

/** A group needs this many line squads, LINE_HAND of them hand to hand (melee, spears, riders). */
const LINE_MIN = 3;
const LINE_HAND = 3;
/** Visible enemy military squads within this of the group centre are met in line (m; deploy.ts DEPLOY_R)... */
const LINE_R = 100;
/** ...when at least this many, or this share of the group's strength... */
const LINE_SQUADS = 3;
const LINE_STRENGTH = 0.3;
/** ...and still at least this far from the nearest group squad when first seen (room to form, m). */
const LINE_ROOM = 40;
/** The front line's centre stands this far ahead of the group centre toward the enemy (m). */
const LINE_AHEAD = 8;
/** Forming takes at most this long (s), and ends once this share of the squads stand within LINE_NEAR m of their slots. */
const LINE_MAX = 10;
const LINE_SHARE = 0.8;
const LINE_NEAR = 4;
/** The advancing line's slots stand this far ahead of the group centre (m). */
const LINE_STEP = 10;
/** The line goes in once an enemy squad's centre is this close to one of its squads (m; the fronts nearly touch)... */
const LINE_ENGAGE = 12;
/** ...or at once while forming when one is this close, or a squad is in a melee (m). */
const LINE_CLOSE = 10;
/** With no enemy seen this long (s), or after walking on in line this long (a river between), the squads go back to their orders. */
const LINE_LOST = 10;
const LINE_WALK = 30;
/** Going in, a hand-to-hand squad of an attack move takes the nearest enemy block within this (m; above MELEE_ACQUIRE, so the whole line goes in). */
const GO_REACH = 60;
/** The groups think every this many ticks (0.5 s). */
const THINK_TICKS = 10;
/** A squad already walking to a slot (or standing in it) this close to its new slot is left alone (m). */
const SAME_SLOT = 2.5;
/** A slot on blocked ground moves to walkable ground within this (m). */
const SNAP = 12;
/** Path searches the line groups may run per think (a straight walk costs none). */
const PATH_BUDGET = 8;
/** Squads in one row whose widths differ by less than this may trade slots (m; deploy.ts). */
const SAME_WIDTH = 0.5;

interface Member {
  sq: Squad;
  /** The attack move's sweep (null for an attack order). */
  sweep: Sweep | null;
  /** The last order the group knows as its own: the command's, then each slot walk. */
  order: SquadOrder;
  /** The slot the last walk went to. */
  gx: number;
  gz: number;
  /** True once the group walked the squad to a slot (a plain hold after it is the walk's end). */
  moved: boolean;
}

interface LineGroup {
  owner: number;
  /** World time of the command (each member's manualAt). */
  at: number;
  /** The attack order's target squad, -1 for an attack move. */
  target: number;
  members: Member[];
  phase: 'march' | 'form' | 'advance';
  /** The forming line's centre and facing. */
  x: number;
  z: number;
  f: number;
  formAt: number;
  /** When the formed line began to walk on. */
  walkAt: number;
  /** When and where (strength-weighted centre) the enemy was last seen. */
  seenAt: number;
  ex: number;
  ez: number;
}

const groups = new WeakMap<World, LineGroup[]>();

const isHand = (role: string): boolean => role === 'melee' || role === 'spear' || role === 'cavalry';
const inLine = (role: string): boolean => isHand(role) || role === 'ranged';

/** Line groups of the world (tests). */
export const lineGroupCount = (world: World): number => groups.get(world)?.length ?? 0;

/** Hook of the 'attackMove' command (sweep.ts orderAttackMove): the squads now marching with a sweep. */
export function lineAttackMove(world: World, squads: readonly Squad[]): void {
  register(world, squads, -1);
}

/** Hook of a plain attack order (index.ts orderAttack): the squads now attacking `target`. */
export function lineAttack(world: World, squads: readonly Squad[], target: number): void {
  register(world, squads, target);
}

function register(world: World, squads: readonly Squad[], target: number): void {
  if (squads.length < LINE_MIN) return;
  const members: Member[] = [];
  let owner = -1;
  let hands = 0;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.destroyed || sq.army >= 0 || sq.garrison >= 0 || sq.retreating) continue;
    if (owner === -1) owner = sq.owner;
    if (sq.owner !== owner) continue;
    const role = roleOf(sq);
    if (!inLine(role)) continue;
    const o = sq.order;
    if (target < 0 ? o.kind !== 'move' || o.sweep === undefined : o.kind !== 'attack' || o.target !== target || o.sweep !== undefined) continue;
    if (isHand(role)) hands++;
    members.push({ sq, sweep: o.sweep ?? null, order: o, gx: Number.NaN, gz: Number.NaN, moved: false });
  }
  if (members.length < LINE_MIN || hands < LINE_HAND) return;
  let list = groups.get(world);
  if (list === undefined) {
    list = [];
    groups.set(world, list);
  }
  // A squad belongs to one group: the new command takes it out of an older one.
  for (let k = 0; k < list.length; k++) {
    const old = list[k]!.members;
    let w = 0;
    for (let i = 0; i < old.length; i++) if (!members.some((m) => m.sq === old[i]!.sq)) old[w++] = old[i]!;
    old.length = w;
  }
  list.push({ owner, at: world.time, target, members, phase: 'march', x: 0, z: 0, f: 0, formAt: 0, walkAt: 0, seenAt: 0, ex: 0, ez: 0 });
}

/** True while the squad still belongs to its group: alive, out of an army, and on the group's order. */
function stays(g: LineGroup, m: Member): boolean {
  const sq = m.sq;
  if (sq.destroyed || sq.retreating || sq.garrison >= 0 || sq.army >= 0 || sq.manualAt !== g.at) return false;
  const o = sq.order;
  if (o === m.order) return true;
  // On the attack move: marching with its sweep, or in one of its fights.
  if (m.sweep !== null && o.sweep === m.sweep) return true;
  // Standing where a slot walk ended (movement ends a move with a plain hold).
  return m.moved && o.kind === 'hold' && o.sweep === undefined;
}

/** True when the group may walk the squad: not in a fight of its own (a melee, a structure, an attack move's fight). */
function free(g: LineGroup, m: Member): boolean {
  const sq = m.sq;
  if (sq.engaged || sq.targetBuilding !== -1 || siegeOf(sq).work !== -1) return false;
  const o = sq.order;
  if (o.kind === 'move') return true;
  if (o.kind === 'hold') return o.sweep === undefined;
  return o.kind === 'attack' && g.target >= 0 && o === m.order;
}

/** Step the line groups (combat step, before targets are picked). */
export function stepGroupLines(world: World, cs: CombatState): void {
  const list = groups.get(world);
  if (list === undefined || list.length === 0 || world.tick % THINK_TICKS !== 0) return;
  pathLeft = PATH_BUDGET;
  let w = 0;
  for (let k = 0; k < list.length; k++) {
    const g = list[k]!;
    if (think(world, cs, g)) list[w++] = g;
  }
  list.length = w;
}

let pathLeft = 0;
const lineSq: Squad[] = [];
const foeAt = { x: 0, z: 0, s: 0, gap: Infinity };
const dir = { x: 0, z: 0 };

/** One think of a group. False when the group ends. */
function think(world: World, cs: CombatState, g: LineGroup): boolean {
  const ms = g.members;
  let w = 0;
  for (let i = 0; i < ms.length; i++) if (stays(g, ms[i]!)) ms[w++] = ms[i]!;
  ms.length = w;
  if (ms.length < LINE_MIN) {
    if (g.phase !== 'march') releaseAll(world, cs, g);
    return false;
  }
  const time = world.time;
  // Centre and strength of the group; the centre of the squads it may walk once the line stands.
  let cx = 0;
  let cz = 0;
  let strength = 0;
  let hands = 0;
  let engaged = false;
  for (let i = 0; i < ms.length; i++) {
    const sq = ms[i]!.sq;
    cx += sq.anchor.x;
    cz += sq.anchor.z;
    strength += strengthOf(sq, squadCombatOf(sq).alive);
    if (isHand(roleOf(sq))) hands++;
    if (sq.engaged) engaged = true;
  }
  cx /= ms.length;
  cz /= ms.length;
  const n = enemyNear(world, cs, g, cx, cz);
  const close = engaged || foeAt.gap < LINE_CLOSE;
  if (g.phase === 'march') {
    if (n === 0 || (n < LINE_SQUADS && foeAt.s < strength * LINE_STRENGTH) || hands < LINE_HAND) return true;
    // An enemy already on top of the group when it meets him: no time to form; fight as ordered.
    if (close || foeAt.gap < LINE_ROOM) return false;
    if (!facing(world, g, cx, cz)) return true;
    g.phase = 'form';
    g.x = cx + dir.x * LINE_AHEAD;
    g.z = cz + dir.z * LINE_AHEAD;
    g.f = Math.atan2(dir.x, dir.z);
    g.formAt = time;
    g.seenAt = time;
  } else if (n === 0) {
    // Out of sight (a line that halted can lose sight of him): form and walk on toward where he was seen;
    // nothing seen for LINE_LOST once there (or for LINE_WALK in all): go on as ordered.
    if (time - g.seenAt > LINE_WALK || (time - g.seenAt > LINE_LOST && len(cx - g.ex, cz - g.ez) < LINE_ROOM)) {
      releaseAll(world, cs, g);
      return false;
    }
    foeAt.x = g.ex;
    foeAt.z = g.ez;
  } else g.seenAt = time;
  g.ex = foeAt.x;
  g.ez = foeAt.z;
  if (close) {
    releaseAll(world, cs, g);
    return false;
  }
  loose(world, cs, g);
  if (g.phase === 'form') {
    slots(g, g.x, g.z, g.f);
    let placed = 0;
    let count = 0;
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i]!;
      if (!free(g, m)) continue;
      count++;
      if (len(m.sq.anchor.x - slotX[i]!, m.sq.anchor.z - slotZ[i]!) < LINE_NEAR) placed++;
    }
    if (placed >= count * LINE_SHARE || time - g.formAt > LINE_MAX) {
      g.phase = 'advance';
      g.walkAt = time;
    } else {
      walk(world, g, g.f);
      return true;
    }
  }
  // Formed: go in once the enemy is near, else walk on in line toward him.
  if (foeAt.gap < LINE_ENGAGE || time - g.walkAt > LINE_WALK) {
    releaseAll(world, cs, g);
    return false;
  }
  let fx = 0;
  let fz = 0;
  let k = 0;
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i]!;
    if (!free(g, m)) continue;
    fx += m.sq.anchor.x;
    fz += m.sq.anchor.z;
    k++;
  }
  if (k === 0 || !facing(world, g, fx / k, fz / k)) {
    releaseAll(world, cs, g);
    return false;
  }
  g.f = Math.atan2(dir.x, dir.z);
  slots(g, fx / k + dir.x * LINE_STEP, fz / k + dir.z * LINE_STEP, g.f);
  walk(world, g, g.f);
  return true;
}

/**
 * Visible enemy military squads within LINE_R of (cx, cz): their strength-weighted centre, strength and
 * nearest gap (centre to a group squad's anchor) into foeAt, and how many.
 */
function enemyNear(world: World, cs: CombatState, g: LineGroup, cx: number, cz: number): number {
  const squads = world.squads;
  const scs = cs.scs;
  const ms = g.members;
  let n = 0;
  let x = 0;
  let z = 0;
  let s = 0;
  let gap = Infinity;
  for (let q = 0; q < squads.length; q++) {
    const ec = scs[q];
    if (ec === undefined || ec.alive === 0) continue;
    const e = squads[q]!;
    if (e.destroyed || e.garrison >= 0 || e.type.role !== 'military' || e.type.special === 'general' || !foe(cs, g.owner, e.owner)) continue;
    if (len(ec.cx - cx, ec.cz - cz) > LINE_R || !world.vision.squadVisible(g.owner, e)) continue;
    const ws = Math.max(1, strengthOf(e, ec.alive));
    x += ec.cx * ws;
    z += ec.cz * ws;
    s += ws;
    n++;
    for (let i = 0; i < ms.length; i++) {
      const a = ms[i]!.sq.anchor;
      gap = Math.min(gap, len(ec.cx - a.x, ec.cz - a.z));
    }
  }
  if (n > 0) {
    foeAt.x = x / s;
    foeAt.z = z / s;
  }
  foeAt.s = s;
  foeAt.gap = gap;
  return n;
}

/** The way from (cx, cz) to the enemy (an attack order: to its target) into `dir`. False with none. */
function facing(world: World, g: LineGroup, cx: number, cz: number): boolean {
  let tx = foeAt.x;
  let tz = foeAt.z;
  if (g.target >= 0) {
    const t = world.getSquad(g.target);
    if (t === undefined || t.destroyed) return false;
    const tc = squadCombatOf(t);
    tx = tc.cx;
    tz = tc.cz;
  }
  const l = len(tx - cx, tz - cz);
  if (l < 1e-6) return false;
  dir.x = (tx - cx) / l;
  dir.z = (tz - cz) / l;
  return true;
}

/**
 * The line's slots (layout.ts lineSlots) for the group's squads, indexed like its members, with squads of
 * one row, role and width trading slots where that shortens their walks (deploy.ts deploySlots).
 */
function slots(g: LineGroup, x: number, z: number, f: number): void {
  const ms = g.members;
  lineSq.length = ms.length;
  for (let i = 0; i < ms.length; i++) lineSq[i] = ms[i]!.sq;
  lineSlots(lineSq, x, z, f);
  const fx = Math.sin(f);
  const fz = Math.cos(f);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < lineSq.length; i++) {
      for (let j = i + 1; j < lineSq.length; j++) {
        const a = lineSq[i]!;
        const b = lineSq[j]!;
        if (Math.abs((slotX[i]! - slotX[j]!) * fx + (slotZ[i]! - slotZ[j]!) * fz) > 1) continue;
        if (Math.abs(a.files * a.type.spacing - b.files * b.type.spacing) > SAME_WIDTH || roleOf(a) !== roleOf(b)) continue;
        const now = len(a.anchor.x - slotX[i]!, a.anchor.z - slotZ[i]!) + len(b.anchor.x - slotX[j]!, b.anchor.z - slotZ[j]!);
        const swapped = len(a.anchor.x - slotX[j]!, a.anchor.z - slotZ[j]!) + len(b.anchor.x - slotX[i]!, b.anchor.z - slotZ[i]!);
        if (swapped >= now - 0.5) continue;
        const tx = slotX[i]!;
        const tz = slotZ[i]!;
        slotX[i] = slotX[j]!;
        slotZ[i] = slotZ[j]!;
        slotX[j] = tx;
        slotZ[j] = tz;
      }
    }
  }
  lineSq.length = 0;
}

const one: Squad[] = [];
const goal: Vec2 = { x: 0, z: 0 };

/** Every squad the group may walk to its slot (slotX, slotZ as `slots` left them), facing f. */
function walk(world: World, g: LineGroup, f: number): void {
  const ms = g.members;
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i]!;
    if (free(g, m)) toSlot(world, m, slotX[i]!, slotZ[i]!, f);
  }
}

/** Walk the squad to (x, z), facing f, as a plain move (the group keeps an attack move's sweep). */
function toSlot(world: World, m: Member, x: number, z: number, f: number): void {
  const sq = m.sq;
  const o = sq.order;
  const a = sq.anchor;
  if (o === m.order && o.kind === 'move' && len(m.gx - x, m.gz - z) < SAME_SLOT) return;
  if (o.kind === 'hold' && len(a.x - x, a.z - z) < SAME_SLOT) return;
  const nav = world.map.nav;
  nav.mover = sq.owner;
  nav.heavy = isHeavy(sq.type);
  if (!nav.nearestWalkableInto(x, z, SNAP, goal)) {
    goal.x = x;
    goal.z = z;
  }
  let path: Vec2[] | null = null;
  if (nav.lineWalkableXZ(a.x, a.z, goal.x, goal.z)) path = [{ x: goal.x, z: goal.z }];
  else if (pathLeft > 0) {
    pathLeft--;
    path = nav.findPath(a, goal);
  }
  nav.mover = -1;
  nav.heavy = false;
  if (path === null || path.length === 0) return;
  one.length = 0;
  one.push(sq);
  releaseCombat(world, one);
  one.length = 0;
  const end = path[path.length - 1]!;
  sq.path = path;
  const target = { x: end.x, z: end.z };
  sq.order = { kind: 'move', target, facing: f, frontage: null };
  sq.moving = true;
  motionOf(sq).settle = 0;
  m.order = sq.order;
  m.gx = x;
  m.gz = z;
  m.moved = true;
}

/** The line goes in: every squad the group walks goes back to its own order. */
function releaseAll(world: World, cs: CombatState, g: LineGroup): void {
  // Picks below see each other (share.ts), so the blocks spread over the enemy's front.
  countShares(world);
  const ms = g.members;
  for (let i = 0; i < ms.length; i++) if (free(g, ms[i]!)) release(world, cs, g, ms[i]!);
}

/** One squad goes back to its own order (an attack move's sweep, or the attack on the player's target). */
function release(world: World, cs: CombatState, g: LineGroup, m: Member): void {
  const sq = m.sq;
  const before = aimOf(sq);
  one.length = 0;
  one.push(sq);
  if (m.sweep === null) orderAttack(world, one, g.target, undefined, true);
  else goIn(world, cs, sq, m.sweep);
  one.length = 0;
  moveShare(world, sq, before, aimOf(sq));
}

/**
 * Shooters of a line that has an enemy (an attack order: its target) in range go back to their orders
 * before the line goes in: they shoot from the second line instead of waiting there.
 */
function loose(world: World, cs: CombatState, g: LineGroup): void {
  const ms = g.members;
  const t = g.target >= 0 ? world.getSquad(g.target) : undefined;
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i]!;
    const sq = m.sq;
    if (sq.type.ranged === null || sq.stance === 'holdFire' || !free(g, m)) continue;
    const sc = squadCombatOf(sq);
    const range = shotRange(sq, sc);
    let shoot: boolean;
    if (g.target < 0) shoot = nearestFoe(world, cs, sq, sc, range, range) !== -1;
    else shoot = t !== undefined && !t.destroyed && rangedGap(t, sc.cx, sc.cz) <= range;
    if (shoot) release(world, cs, g, m);
  }
}

/** An attack move's squad goes in: the nearest enemy block for hand-to-hand squads, else the sweep's own scan, else on to its goal. */
function goIn(world: World, cs: CombatState, sq: Squad, sw: Sweep): void {
  const sc = squadCombatOf(sq);
  sw.fromX = sq.anchor.x;
  sw.fromZ = sq.anchor.z;
  if (sq.stance !== 'holdFire' && sq.type.ranged === null && isHand(roleOf(sq))) {
    const id = nearestFoe(world, cs, sq, sc, GO_REACH, GO_REACH, sw.skipUntil > world.time ? sw.skip : -1);
    if (id !== -1) {
      orderAttack(world, one, id, sw);
      if (sq.order.kind === 'attack') {
        sc.lostVersion = -1;
        return;
      }
    }
  }
  if (!sweepScan(world, cs, sq, sc, sw)) resumeSweep(world, sq, sc, sw);
}
