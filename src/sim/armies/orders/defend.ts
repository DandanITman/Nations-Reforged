// Defend City (docs/TECH.md section 24.2, GDD 10.3). The army's archers,
// crossbows and gunners man the walls (walls.ts). In peace the city looks alive: the foot hold posts
// spread round the walls (or just past the last building of an open city), the inner streets and the
// square, and each walks a short beat between 2 or 3 points by its post at a walk, pausing and facing
// out, at its own times; riders ride a wider loop; the wall men move along the wall walk now and then;
// guards dig in at their posts, never along their beats. An enemy within the alarm range ends the
// patrol: the squads run to their fight posts (the gates on the threatened side first) and fight what
// gets inside. Enemies outside the walls (a siege staging or camped there) are weighed for a sally:
// the melee and riders, plus the wall archers and towers that reach the spot, against the enemy there
// (siege engines and groups standing alone first). It keeps one foot squad at the gate, forms up just
// inside the gate, charges out, and falls back inside when the fight turns or goes beyond the archers'
// cover. Too weak: it holds the walls and waits. The decision shows in the army's label, and the why in
// defendNote (the army chip's tooltip).

import { wrapAngle } from '../../../core/math';
import { hash01 } from '../../../core/rng';
import { RANGED } from '../../../data/weapons';
import { allied, hostile } from '../../cities/sides';
import { onWall, wallCity, wallRangeMult } from '../../combat/wallMen';
import { layGuardWorks, ownWorksNear } from '../../fieldworks/dig';
import { cityInside, insideAt, type Inside } from '../../forts/inside';
import type { ArmyOrder, Squad } from '../../types';
import { setPace } from '../../units/group';
import type { World } from '../../World';
import { letGo } from '../chase';
import { cityInfo, safeRadius, towersCovering, type CityInfo } from '../cityinfo';
import { dist, roleOf, stickyFacing, type Ctx } from '../ctx';
import { arrived, moveTo } from '../drive';
import { addTarget, beginFight, fight, targetCount } from '../engage';
import { boxSlots, slotX, slotZ } from '../layout';
import { marchTo } from '../march';
import { armiesOf, clearMarch, memoryOf, recOf, type Brain, type Contact } from '../state';
import { aliveOf, strengthOf } from '../strength';
import { addClose, CLOSE, holdFight, keepTargets, stanceFor, stances } from './common';
import { marchOpts, meetInLine } from './field';
import { keepWallMen, sendToWalls, shiftWallMen } from './walls';

// ---- Numbers ----

/** Guard posts stand this far inside the walls (m), and at least this far out from the centre. */
const POST_IN = 8;
const POST_MIN = 16;
/** Without walls: posts stand this far beyond the city's last building (m), at least POST_OPEN out, within this share of its territory. */
const POST_OUT = 4;
const POST_OPEN = 24;
const POST_TERRITORY = 0.85;
/** Ranged squads stand this far behind their post's front squad (m), extra ones this far apart. */
const POST_BACK = 7;
const POST_SIDE = 11;
/** Walls this far either side of a post's direction (rad) set how far out it stands. */
const POST_CONE = (25 * Math.PI) / 180;
/** In peace this share of the foot (when more than 2) hold the outer posts; the rest the inner streets... */
const OUTER_SHARE = 0.6;
/** ...on a ring at this share of the outer one (at least INNER_MIN m out); with this many inner posts one is the square. */
const INNER_SHARE = 0.5;
const INNER_MIN = 10;
const INNER_SQUARE = 3;
/** A beat runs about this far along the post's ring (m), at most this share of the even spacing of all foot posts. */
const BEAT_LEN = 14;
const BEAT_GAP = 0.45;
/** A beat's third point stands this far in from the ring (m); a square beat walks this far out (m). */
const BEAT_IN = 4;
const BEAT_SQUARE = 10;
/** Pause at the post, and at the other beat points: base and random extra (s). */
const PAUSE_POST = 18;
const PAUSE_POST_RAND = 22;
const PAUSE_BEAT = 6;
const PAUSE_BEAT_RAND = 8;
/** A squad counts as at its beat point within this distance of where its move ended (m; drive.ts leaves one this close alone). */
const AT_POINT = 7;
/** Riders ride a loop of this many points: inside the walls at this share of the post ring, or this far past an open city's edge (m). */
const LOOP_N = 6;
const LOOP_IN = 0.72;
const LOOP_OUT = 14;
const PAUSE_LOOP = 4;
const PAUSE_LOOP_RAND = 5;
/** Guards stand at their post this long before they think of digging in (s), then a random wait more. */
const DIG_SETTLE = 10;
const DIG_WAIT = 35;
/** After a look (dug in or not), a guard looks again this long later (s), plus up to DIG_AGAIN_RAND. */
const DIG_AGAIN = 90;
const DIG_AGAIN_RAND = 90;
/** A post with own works this close (m) counts as dug in already. */
const DUG_NEAR = 5;
/** Enemy military within this far beyond the city's reach, or this far beyond its towers' safe radius, raises the alarm (m). */
const ALARM_PAD = 50;
const ALARM_SAFE = 60;
/** The alarm holds this long after the last enemy was seen (s). */
const CALM_AFTER = 30;
/** An open city's inside: this far past its post ring (m). */
const OPEN_IN = 10;
/** Sally reach beyond the walls: the cover of the wall archers and towers (at least SALLY_BARE m), plus this slack (m). */
const SALLY_BARE = 30;
const COVER_SLACK = 15;
/** Enemies within GROUP_R of a target are its group; those within JOIN_R count this share (they come to help). */
const GROUP_R = 30;
const JOIN_R = 80;
const JOIN_SHARE = 0.5;
/** Support in the strength sum: a wall squad that reaches the spot, per strength point; a tower or Town Hall that does. */
const ARCHER_SUPPORT = 0.6;
const TOWER_SUPPORT = 6;
/** The sally goes when ours >= theirs x the doctrine's engage ratio x SALLY_SHARE (at least SALLY_MIN)... */
const SALLY_SHARE = 0.9;
const SALLY_MIN = 0.8;
/** ...and falls back below FALL_SHARE of that. */
const FALL_SHARE = 0.6;
/** Target preference (m off its distance): a siege engine, a group standing alone (at most LONE_SHARE of all outside). */
const PREFER_ENGINE = 80;
const PREFER_LONE = 40;
const LONE_SHARE = 0.4;
/** The sally forms this far inside its gate (m); a target this close to that point is struck at once (m). */
const FORM_IN = 12;
const QUICK_R = 50;
/** Forming lasts at most this long (s); squads within this of their place count as formed (m). */
const FORM_MAX = 15;
const FORM_NEAR = 8;
const FORM_FIT = 14;
/** The reserve stands this far to the side of the form point (m). */
const RESERVE_SIDE = 9;
/** A sally lasts at most this long (s); falling back at most BACK_MAX; then no new sally for SALLY_REST. */
const SALLY_MAX = 90;
const BACK_MAX = 30;
const SALLY_REST = 30;

// ---- State ----

type Mode = 'calm' | 'hold' | 'form' | 'out' | 'back';

/** One Defend City army's alarm and sally (per brain; rebuilt on a new order). */
interface Defence {
  serial: number;
  mode: Mode;
  since: number;
  /** Last time an enemy was seen within the alarm range (NaN: never). */
  threatAt: number;
  restUntil: number;
  /** Sallies in a row whose enemy got away before a blow: each doubles the rest before the next (to 8 times). */
  misses: number;
  /** The sally's target contact, its last spot, and whether it is a siege engine. */
  target: number;
  tx: number;
  tz: number;
  siege: boolean;
  formX: number;
  formZ: number;
  /** Squad ids that sally, and the one left at the gate (-1: none). */
  group: number[];
  reserve: number;
  /** Why it holds without a sally ('strong': too strong, 'reach': out of reach, 'few': too few to send, 'rest': just back), and the why in words (defendNote). */
  why: '' | 'strong' | 'reach' | 'few' | 'rest';
  note: string;
}

const defs = new WeakMap<Brain, Defence>();

function defOf(b: Brain): Defence {
  let d = defs.get(b);
  if (d === undefined || d.serial !== b.serial) {
    d = {
      serial: b.serial,
      mode: 'calm',
      since: 0,
      threatAt: Number.NaN,
      restUntil: -Infinity,
      misses: 0,
      target: -1,
      tx: 0,
      tz: 0,
      siege: false,
      formX: 0,
      formZ: 0,
      group: [],
      reserve: -1,
      why: '',
      note: '',
    };
    defs.set(b, d);
  }
  return d;
}

/** A foot squad's beat round its post, or a rider's loop (per squad; rebuilt for a new post or order). */
interface Beat {
  army: number;
  serial: number;
  /** The post (foot) or the loop's centre ring point 0 (riders). */
  px: number;
  pz: number;
  /** Ring angle and radius of the post (radius 0: the square), and whether it is an outer post (its radius follows the walls). */
  a: number;
  r: number;
  outer: boolean;
  /** Angle step between beat points (rad), the side it walks first (+1 or -1), and the number of points. */
  step: number;
  side: number;
  n: number;
  loop: boolean;
  /** Beat point it walks to or stands at, and until when it stands there (NaN: walking). */
  k: number;
  until: number;
  /** The dig clock has started at this post. */
  clock: boolean;
}

const beats = new WeakMap<Squad, Beat>();

/** Why the army of id `army` defends its city the way it does (the army chip's tooltip), or ''. */
export function defendNote(world: World, army: number): string {
  const a = world.getArmy(army);
  if (a === undefined || a.order.kind !== 'defendCity') return '';
  const b = armiesOf(world).brains.get(army);
  return b !== undefined ? (defs.get(b)?.note ?? '') : '';
}

/** Deterministic 0..1 from a squad id, a salt and a sim time (no RNG draw). */
const roll = (id: number, salt: number, t: number): number => hash01((Math.imul(id + 1, salt) ^ Math.round(t * 20)) | 0);

// ---- Scratch ----

/** Stations of each squad (indexed like c.squads): position and facing. */
const stX: number[] = [];
const stZ: number[] = [];
const stF: number[] = [];
/** Squads already given a post this think, and the post each holds (-1: none). */
const taken: boolean[] = [];
const postOf: number[] = [];
/** Posts: angle, distance from the centre (0: the square), ring size, outer ring or not, and position. */
const postA: number[] = [];
const postR: number[] = [];
const postN: number[] = [];
const postOuter: boolean[] = [];
const postX: number[] = [];
const postZ: number[] = [];
/** Scratch angle lists: the gap search, a ring's post angles, the outer and inner posts together. */
const angs: number[] = [];
const ringA: number[] = [];
const bothA: number[] = [];
/** Foot squads (front: melee and spears, back: ranged) and riders, by index in c.squads. */
const front: number[] = [];
const back: number[] = [];
const riders: number[] = [];
const foot: number[] = [];
/** Sub-lists of the army (a part handled on its own) and their indices in c.squads. */
const part: Squad[] = [];
const partIdx: number[] = [];
const groupIdx: number[] = [];
const restIdx: number[] = [];
const gX: number[] = [];
const gZ: number[] = [];
const pt = { x: 0, z: 0, f: 0 };

/** What the army knows of the city and the enemy this think. */
const zone = {
  cx: 0,
  cz: 0,
  inside: null as Inside | null,
  /** The city has wall pieces (a closed ring or not). */
  walled: false,
  /** Radius of the inside without a closed ring (m), the post ring (m), the alarm and sally reach (m). */
  inR: 0,
  R: 0,
  alarmR: 0,
  sallyR: 0,
  /** Visible enemies inside (any) and their military strength; visible military outside within sallyR, all within alarmR. */
  insideN: 0,
  insideS: 0,
  outside: [] as Contact[],
  outsideS: 0,
  alarm: false,
  /** Strength-weighted direction of the enemies within the alarm range (NaN: none). */
  threatA: Number.NaN,
};

/** True when (x, z) is inside the city: within its closed wall ring, else within inR of the centre. */
const isIn = (x: number, z: number): boolean => (zone.inside !== null ? insideAt(zone.inside, x, z) : dist(x, z, zone.cx, zone.cz) <= zone.inR);

// ---- The order ----

export function orderDefendCity(c: Ctx, o: Extract<ArmyOrder, { kind: 'defendCity' }>): void {
  const world = c.world;
  const city = world.getCity(o.city);
  if (city === undefined || city.ruined || !allied(world, c.owner, city.owner)) {
    c.army.label = city !== undefined ? `${city.name} lost` : 'City lost';
    c.army.path.length = 0;
    return;
  }
  const info = cityInfo(world, c.owner, city);
  const reach = Math.max(city.radius, info.wallR + 30);
  const d = defOf(c.b);
  // Squads posted on the city's walls hold their posts (walls.ts).
  const onWalls = keepWallMen(c, city);
  beginFight();
  const close = addClose(c);
  addDefenders(c, info, reach);
  // An army that meets the enemy in the open on its way
  // to the city (a relief army) meets him in line.
  if (dist(c.cx, c.cz, info.cx, info.cz) > reach + 20 && meetInLine(c, close > 0)) return;
  if (dist(c.cx, c.cz, info.cx, info.cz) > reach + 20 && targetCount() === 0) {
    stances(c, 'march');
    const ms = marchTo(c, info.sqX, info.sqZ, marchOpts(c, info.sqX, info.sqZ));
    c.army.label = ms === 'wait' ? 'Planning route' : ms === 'gather' ? 'Gathering' : `Marching to ${city.name}`;
    d.note = '';
    return;
  }
  if (c.b.march !== 'arrived') {
    clearMarch(c.b);
    c.b.march = 'arrived';
  }
  // Archers, crossbows and gunners man the walls (they leave c.squads).
  sendToWalls(c, city, info);
  const f = stickyFacing(c, Math.atan2(c.cx - info.cx, c.cz - info.cz));
  setZone(c, info, reach);
  if (zone.alarm) d.threatAt = c.time;
  const alarmed = zone.alarm || (d.threatAt === d.threatAt && c.time - d.threatAt < CALM_AFTER);
  const name = city.name;
  if (!alarmed) {
    // Peace: patrol.
    d.mode = 'calm';
    guardPosts(c, info, f, true);
    patrol(c, info);
    shiftWallMen(c, city);
    c.army.label = onWalls > 0 ? `Manning the walls of ${name}` : `Patrolling ${name}`;
    d.note = 'No enemy near: patrolling the city';
    c.army.path.length = 0;
    return;
  }
  if (d.mode === 'calm') setMode(d, 'hold', c.time);
  endPatrol(c);
  guardPosts(c, info, f, false);
  const walls = zone.walled ? `the walls of ${name}` : name;
  switch (d.mode) {
    case 'hold': {
      if (zone.insideN === 0 && c.time >= d.restUntil && decideSally(c, info, d, onWalls, f)) {
        const now = d.mode as Mode;
        c.army.label = now === 'form' ? `Forming a sally at ${name}` : now === 'out' ? sallyLabel(d, name) : `Falling back into ${name}`;
        break;
      }
      const sent = holdPart(c, null, f);
      if (zone.insideN > 0) {
        d.why = '';
        d.note = 'Enemies inside the city: fighting them there';
      } else if (c.time < d.restUntil) {
        d.why = 'rest';
        d.note = 'Back from a sally: regrouping before the next';
      }
      c.army.label =
        zone.insideN > 0 || sent > 0
          ? `Defending ${name}`
          : d.why === 'strong'
            ? `Holding ${walls} (too strong to sally)`
            : d.why === 'reach'
              ? `Holding ${walls} (enemy out of reach)`
              : d.why === 'rest'
                ? `Holding ${walls} (regrouping)`
                : onWalls > 0
                  ? `Manning the walls of ${name}`
                  : `Holding ${walls}`;
      break;
    }
    case 'form':
      if (!formSally(c, d, f)) c.army.label = `Holding ${walls}`;
      else c.army.label = d.mode === 'form' ? `Forming a sally at ${name}` : sallyLabel(d, name);
      break;
    case 'out':
      c.army.label = sallyOut(c, info, d, f) ? sallyLabel(d, name) : `Falling back into ${name}`;
      break;
    case 'back':
      fallBack(c, d, f);
      c.army.label = d.mode === 'back' ? `Falling back into ${name}` : `Holding ${walls}`;
      break;
    default:
      break;
  }
  c.army.path.length = 0;
}

const sallyLabel = (d: Defence, name: string): string => (d.siege ? 'Sallying at the siege engines' : `Sallying out of ${name}`);

function setMode(d: Defence, mode: Mode, time: number): void {
  d.mode = mode;
  d.since = time;
}

/** Visible enemy squads defending the city (inside its walls, or near the Town Hall) into the fight; their strength. */
function addDefenders(c: Ctx, o: CityInfo, r: number): number {
  let s = 0;
  // Enemies outside a closed ring wait for the sally decision (they are not fought from inside).
  const inside = cityInside(c.world, o.city);
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || dist(e.x, e.z, o.cx, o.cz) > r) continue;
    if (inside !== null && !insideAt(inside, e.x, e.z)) continue;
    addTarget(e);
    if (e.military) s += e.strength;
  }
  return s;
}

// ---- What the army knows ----

/** Fill `zone`: the inside, the post ring, the alarm and sally reach, and the enemies seen in them. */
function setZone(c: Ctx, o: CityInfo, reach: number): void {
  zone.cx = o.cx;
  zone.cz = o.cz;
  zone.inside = cityInside(c.world, o.city);
  zone.walled = o.wallR > 0;
  zone.R = o.wallR > 0 ? Math.max(POST_MIN, o.wallR - POST_IN) : builtRadius(c, o);
  zone.inR = o.wallR > 0 ? o.wallR : zone.R + OPEN_IN;
  zone.alarmR = Math.max(reach + ALARM_PAD, safeRadius(o) + ALARM_SAFE);
  // How far the city's shooters reach past its walls: the wall men's longest shot, its towers.
  let cover = o.towerRange;
  for (let i = 0; i < c.members.length; i++) {
    const sq = c.members[i]!;
    if (!onWall(sq) || wallCity(sq) !== o.city.id || sq.type.ranged === null) continue;
    cover = Math.max(cover, RANGED[sq.type.ranged].range * wallRangeMult(sq));
  }
  zone.sallyR = Math.max(zone.inR + Math.max(cover, SALLY_BARE) + COVER_SLACK, o.hallRange + COVER_SLACK);
  zone.insideN = 0;
  zone.insideS = 0;
  zone.outside.length = 0;
  zone.outsideS = 0;
  zone.alarm = false;
  let ax = 0;
  let az = 0;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible) continue;
    const dc = dist(e.x, e.z, o.cx, o.cz);
    if (dc > zone.alarmR) continue;
    const inside = isIn(e.x, e.z);
    if (inside) {
      zone.insideN++;
      if (e.military) zone.insideS += e.strength;
    }
    if (!e.military) continue;
    zone.alarm = true;
    const a = Math.atan2(e.x - o.cx, e.z - o.cz);
    ax += (Math.sin(a) * e.strength) / Math.max(1, dc);
    az += (Math.cos(a) * e.strength) / Math.max(1, dc);
    if (!inside && dc <= zone.sallyR && !letGo(e)) {
      zone.outside.push(e);
      zone.outsideS += e.strength;
    }
  }
  if (zone.insideN > 0) zone.alarm = true;
  zone.threatA = ax !== 0 || az !== 0 ? Math.atan2(ax, az) : Number.NaN;
}

/** Enemy strength at a sally target (x, z): its group, and a share of those near enough to come and help. */
function enemyAt(x: number, z: number): number {
  let s = 0;
  for (let k = 0; k < zone.outside.length; k++) {
    const e = zone.outside[k]!;
    const dd = dist(e.x, e.z, x, z);
    if (dd <= GROUP_R) s += e.strength;
    else if (dd <= JOIN_R) s += e.strength * JOIN_SHARE;
  }
  return s;
}

/** The city's support at (x, z): wall squads whose shots reach it, and towers and the Town Hall that cover it. */
function supportAt(c: Ctx, o: CityInfo, x: number, z: number): number {
  let s = 0;
  for (let i = 0; i < c.members.length; i++) {
    const sq = c.members[i]!;
    if (!onWall(sq) || wallCity(sq) !== o.city.id || sq.type.ranged === null) continue;
    const range = RANGED[sq.type.ranged].range * wallRangeMult(sq);
    if (dist(sq.anchor.x, sq.anchor.z, x, z) <= range) s += strengthOf(sq, aliveOf(sq)) * ARCHER_SUPPORT;
  }
  s += towersCovering(o, x, z) * TOWER_SUPPORT;
  if (o.hallRange > 0 && dist(o.cx, o.cz, x, z) <= o.hallRange) s += TOWER_SUPPORT;
  return s;
}

/** Strength of the squads of c.squads at `idx`. */
function strengthOfIdx(c: Ctx, idx: readonly number[]): number {
  let s = 0;
  for (let k = 0; k < idx.length; k++) {
    const sq = c.squads[idx[k]!]!;
    s += strengthOf(sq, aliveOf(sq));
  }
  return s;
}

// ---- Posts ----

/**
 * Stations of a Defend City army (stX, stZ, stF; posts in postOf): every squad first in the box in the
 * square (facing `f`). In peace (`calm`) the foot spread out on posts facing out: the outer ring (one
 * inside each gate first, then the widest gaps) and, with more than 2 foot squads, the inner streets
 * (between the outer posts) and the square; melee and spears take the outer posts first. At the alarm
 * they take their fight posts: one inside each gate (the ones facing the threat first), the others in
 * the widest gaps; melee and spears hold the posts, ranged stand behind them (or hold them when there
 * is no melee).
 */
function guardPosts(c: Ctx, o: CityInfo, f: number, calm: boolean): void {
  const n = c.squads.length;
  boxSlots(c.squads, o.sqX, o.sqZ, f, 18);
  stX.length = n;
  stZ.length = n;
  stF.length = n;
  taken.length = n;
  postOf.length = n;
  front.length = 0;
  back.length = 0;
  riders.length = 0;
  for (let i = 0; i < n; i++) {
    stX[i] = slotX[i]!;
    stZ[i] = slotZ[i]!;
    stF[i] = f;
    taken[i] = false;
    postOf[i] = -1;
    const role = roleOf(c.squads[i]!);
    if (role === 'melee' || role === 'spear') front.push(i);
    else if (role === 'ranged') back.push(i);
    else if (role === 'cavalry') riders.push(i);
  }
  postA.length = 0;
  postR.length = 0;
  postN.length = 0;
  postOuter.length = 0;
  postX.length = 0;
  postZ.length = 0;
  postsCalm = calm;
  if (calm) calmPosts(c, o);
  else fightPosts(c, o);
}

/** Add `count` angles to `list` (sorted copy in angs): the gates first (facing `threat` first when known), then the widest gaps. */
function fillAngles(c: Ctx, o: CityInfo, list: number[], count: number, gates: boolean, threat: number): void {
  if (gates && o.gates.length > 0) {
    angs.length = 0;
    for (let g = 0; g < o.gates.length; g++) angs.push(Math.atan2(o.gates[g]!.x - o.cx, o.gates[g]!.z - o.cz));
    if (threat === threat) angs.sort((x, y) => Math.abs(wrapAngle(x - threat)) - Math.abs(wrapAngle(y - threat)) || x - y);
    for (let g = 0; g < angs.length && list.length < count; g++) list.push(angs[g]!);
  }
  if (list.length === 0 && count > 0) list.push(threat === threat ? threat : enemySide(c, o));
  gapsTo(list, count);
}

/** Grow `list` by the middle of its widest gap until it holds `count` angles. */
function gapsTo(list: number[], count: number): void {
  while (list.length < count) {
    angs.length = 0;
    for (let k = 0; k < list.length; k++) angs.push(list[k]!);
    angs.sort((x, y) => x - y);
    let gap = -1;
    let at = 0;
    for (let k = 0; k < angs.length; k++) {
      const a0 = angs[k]!;
      const a1 = k + 1 < angs.length ? angs[k + 1]! : angs[0]! + Math.PI * 2;
      if (a1 - a0 > gap + 1e-9) {
        gap = a1 - a0;
        at = a0 + gap * 0.5;
      }
    }
    list.push(wrapAngle(at));
  }
}

/** Add a post at angle `a`, `r` from the centre (r 0: the square point), on a ring of `ringN` posts. */
function addPost(o: CityInfo, a: number, r: number, ringN: number, outer: boolean): number {
  const k = postX.length;
  postA.push(a);
  postR.push(r);
  postN.push(ringN);
  postOuter.push(outer);
  postX.push(r > 0 ? o.cx + Math.sin(a) * r : o.sqX);
  postZ.push(r > 0 ? o.cz + Math.cos(a) * r : o.sqZ);
  return k;
}

/** Give post `k` to the nearest free squad of `pick`; returns its index or -1. */
function holdPost(c: Ctx, pick: readonly number[], k: number): number {
  const i = nearestOf(c, pick, postX[k]!, postZ[k]!);
  if (i < 0) return -1;
  taken[i] = true;
  postOf[i] = k;
  stX[i] = postX[k]!;
  stZ[i] = postZ[k]!;
  // Facing out (the square post: away from the hall).
  stF[i] = postR[k]! > 0 ? postA[k]! : Math.atan2(postX[k]! - zone.cx, postZ[k]! - zone.cz);
  return i;
}

/** Peace: every foot squad on its own post, outer ring and inner streets (see guardPosts). */
function calmPosts(c: Ctx, o: CityInfo): void {
  foot.length = 0;
  for (let k = 0; k < front.length; k++) foot.push(front[k]!);
  for (let k = 0; k < back.length; k++) foot.push(back[k]!);
  const nf = foot.length;
  if (nf === 0) return;
  const outerN = nf <= 2 ? nf : Math.ceil(nf * OUTER_SHARE);
  const innerN = nf - outerN;
  const ring = ringA;
  ring.length = 0;
  fillAngles(c, o, ring, outerN, true, Number.NaN);
  for (let k = 0; k < outerN; k++) addPost(o, ring[k]!, postRadius(o, ring[k]!, zone.R), nf, true);
  // Inner posts between the outer ones (the square first, with enough of them).
  let outerR = 0;
  for (let k = 0; k < outerN; k++) outerR += postR[k]! / outerN;
  const inner = Math.max(INNER_MIN, outerR * INNER_SHARE);
  const sq = innerN >= INNER_SQUARE ? 1 : 0;
  if (sq > 0) addPost(o, 0, 0, nf, false);
  const both = bothA;
  both.length = 0;
  for (let k = 0; k < ring.length; k++) both.push(ring[k]!);
  gapsTo(both, outerN + innerN - sq);
  for (let k = outerN; k < both.length; k++) addPost(o, both[k]!, inner, nf, false);
  // Melee and spears take the outer posts first; the rest go to whoever is left.
  for (let k = 0; k < outerN; k++) if (holdPost(c, front, k) < 0) holdPost(c, back, k);
  for (let k = outerN; k < postX.length; k++) holdPost(c, foot, k);
}

/** At the alarm: posts round the walls, gates facing the threat first, ranged behind (see guardPosts). */
function fightPosts(c: Ctx, o: CityInfo): void {
  const holders = front.length > 0 ? front : back;
  const p = holders.length;
  if (p === 0) return;
  const ring = ringA;
  ring.length = 0;
  fillAngles(c, o, ring, p, true, zone.threatA);
  for (let k = 0; k < p; k++) {
    addPost(o, ring[k]!, postRadius(o, ring[k]!, zone.R), p, true);
    holdPost(c, holders, k);
  }
  if (holders !== front) return;
  // Ranged squads behind the posts, round by round; later rounds stand to the sides.
  for (let j = 0; j < back.length; j++) {
    const k = j % p;
    const round = (j / p) | 0;
    const a = postA[k]!;
    const side = round === 0 ? 0 : (round & 1 ? 1 : -1) * Math.ceil(round / 2) * POST_SIDE;
    const r = Math.max(POST_MIN * 0.5, postR[k]! - POST_BACK);
    const x = o.cx + Math.sin(a) * r + Math.cos(a) * side;
    const z = o.cz + Math.cos(a) * r - Math.sin(a) * side;
    const i = nearestOf(c, back, x, z);
    if (i < 0) break;
    taken[i] = true;
    stX[i] = x;
    stZ[i] = z;
    stF[i] = a;
  }
}

/**
 * Distance of the post at angle `a`: POST_IN inside the nearest wall piece in its direction (a square
 * or odd ring is closer on some sides than wallR), else `fallback`.
 */
function postRadius(o: CityInfo, a: number, fallback: number): number {
  if (o.pieces.length === 0) return fallback;
  let near = Infinity;
  for (let i = 0; i < o.pieces.length; i++) {
    const b = o.pieces[i]!;
    if (Math.abs(wrapAngle(Math.atan2(b.x - o.cx, b.z - o.cz) - a)) > POST_CONE) continue;
    near = Math.min(near, Math.hypot(b.x - o.cx, b.z - o.cz) - Math.min(b.w, b.d) * 0.5);
  }
  // A tight ring: a little over halfway out rather than up against the wall.
  return near === Infinity ? fallback : Math.min(fallback, Math.max(near - POST_IN, Math.min(POST_MIN, near * 0.55)));
}

/** The posts being laid out are the peace ones (nearestOf keeps squads on their patrol posts). */
let postsCalm = false;

/**
 * Of the squads `pick` (indices in c.squads) not yet taken: the one already holding (x, z) (in peace its
 * patrol post, at the alarm the one sent there), else the nearest. -1 when none.
 */
function nearestOf(c: Ctx, pick: readonly number[], x: number, z: number): number {
  let best = -1;
  let bestD = Infinity;
  for (let k = 0; k < pick.length; k++) {
    const i = pick[k]!;
    if (taken[i]) continue;
    const sq = c.squads[i]!;
    if (postsCalm) {
      // Not the move goal: a beat walks away from the post and back.
      const bt = beats.get(sq);
      if (bt !== undefined && !bt.loop && bt.army === c.army.id && dist(bt.px, bt.pz, x, z) < 3) return i;
    } else {
      const rec = recOf(c.st, sq);
      if (rec.kind === 'move' && dist(rec.gx, rec.gz, x, z) < 3) return i;
    }
    const d = dist(sq.anchor.x, sq.anchor.z, x, z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Radius of an open city's guard ring: just beyond its last building (farms aside), inside its territory. */
function builtRadius(c: Ctx, o: CityInfo): number {
  const city = o.city;
  let r = 0;
  const list = c.world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.city !== city.id || b.state === 'razed' || b.type === 'farm') continue;
    r = Math.max(r, Math.hypot(b.x - o.cx, b.z - o.cz) + Math.max(b.w, b.d) * 0.5);
  }
  return Math.max(POST_MIN, Math.min(Math.max(POST_OPEN, r + POST_OUT), city.radius * POST_TERRITORY));
}

/** Angle from the city centre toward the nearest hostile city (where attacks come from), else north. */
function enemySide(c: Ctx, o: CityInfo): number {
  let best = Infinity;
  let a = 0;
  const cities = c.world.cities;
  for (let k = 0; k < cities.length; k++) {
    const other = cities[k]!;
    if (other.ruined || !hostile(c.world, c.owner, other.owner)) continue;
    const d = dist(other.x, other.z, o.cx, o.cz);
    if (d < best && d > 3) {
      best = d;
      a = Math.atan2(other.x - o.cx, other.z - o.cz);
    }
  }
  return a;
}

// ---- Patrol ----

/** The squad's beat for post `k` (or its riders' loop, j of `nj`), made afresh for a new post or order. */
function beatFor(c: Ctx, o: CityInfo, sq: Squad, k: number, j: number, nj: number): Beat {
  let bt = beats.get(sq);
  const loop = k < 0;
  const px = loop ? Number.NaN : postX[k]!;
  const pz = loop ? Number.NaN : postZ[k]!;
  if (bt !== undefined && bt.army === c.army.id && bt.serial === c.b.serial && bt.loop === loop && (loop || dist(bt.px, bt.pz, px, pz) < 3)) {
    if (!loop) {
      bt.px = px;
      bt.pz = pz;
    }
    return bt;
  }
  const h = hash01(Math.imul(sq.id + 7, 0x2545f491) | 0);
  if (bt === undefined) {
    bt = { army: 0, serial: 0, px: 0, pz: 0, a: 0, r: 0, outer: false, step: 0, side: 1, n: 1, loop: false, k: 0, until: Number.NaN, clock: false };
    beats.set(sq, bt);
  }
  bt.army = c.army.id;
  bt.serial = c.b.serial;
  bt.loop = loop;
  bt.side = h < 0.5 ? 1 : -1;
  bt.until = Number.NaN;
  bt.clock = false;
  if (loop) {
    // Riders: a loop round the city, each squad starting at its own point, every other one the other way.
    const R = zone.walled ? Math.max(POST_MIN, zone.R * LOOP_IN) : zone.R + LOOP_OUT;
    bt.r = R;
    bt.a = enemySide(c, o) + (j / Math.max(1, nj)) * Math.PI * 2;
    bt.step = (Math.PI * 2) / LOOP_N;
    bt.side = j % 2 === 0 ? 1 : -1;
    bt.n = LOOP_N;
    bt.outer = false;
    bt.px = zone.cx + Math.sin(bt.a) * R;
    bt.pz = zone.cz + Math.cos(bt.a) * R;
    bt.k = 0;
    return bt;
  }
  bt.px = px;
  bt.pz = pz;
  bt.a = postA[k]!;
  bt.r = postR[k]!;
  bt.outer = postOuter[k]!;
  bt.n = h < 0.35 || h > 0.85 ? 2 : 3;
  const ringR = Math.max(INNER_MIN, bt.r);
  bt.step = Math.min(BEAT_LEN / ringR, ((Math.PI * 2) / Math.max(2, postN[k]!)) * BEAT_GAP);
  bt.k = 0;
  return bt;
}

/** Point `k` of beat `bt` into pt (position and the facing out at it). */
function beatPoint(o: CityInfo, bt: Beat, k: number): void {
  if (bt.loop) {
    const a = bt.a + bt.side * k * bt.step;
    pt.x = zone.cx + Math.sin(a) * bt.r;
    pt.z = zone.cz + Math.cos(a) * bt.r;
    pt.f = a;
    return;
  }
  if (k === 0) {
    pt.x = bt.px;
    pt.z = bt.pz;
    pt.f = bt.r > 0 ? bt.a : Math.atan2(bt.px - zone.cx, bt.pz - zone.cz);
    return;
  }
  if (bt.r <= 0) {
    // The square: a few steps out to either side of the hall's front and back.
    const a = Math.atan2(bt.px - zone.cx, bt.pz - zone.cz) + bt.side * (k === 1 ? Math.PI / 2 : -Math.PI / 2);
    pt.x = bt.px + Math.sin(a) * BEAT_SQUARE;
    pt.z = bt.pz + Math.cos(a) * BEAT_SQUARE;
    pt.f = a;
    return;
  }
  const a = bt.a + bt.side * (k === 1 ? bt.step : -bt.step * 0.8);
  let r = bt.outer ? postRadius(o, a, zone.R) : bt.r;
  if (k === 2) r = Math.max(INNER_MIN, r - BEAT_IN);
  pt.x = zone.cx + Math.sin(a) * r;
  pt.z = zone.cz + Math.cos(a) * r;
  pt.f = a;
}

/**
 * Peace: each foot squad walks its beat at a walk (2 or 3 points by its post, a long pause at the
 * post and short ones at the others, facing out), riders ride their loop, the rest wait in the square.
 * Guards dig in at their posts now and then (not at the square post, not along the beats).
 */
function patrol(c: Ctx, o: CityInfo): void {
  const world = c.world;
  let j = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    stanceFor(sq, 'hold');
    const k = postOf[i]!;
    const rider = k < 0 && roleOf(sq) === 'cavalry';
    if (k < 0 && !rider) {
      moveTo(world, c.st, sq, stX[i]!, stZ[i]!, stF[i]!);
      continue;
    }
    const bt = beatFor(c, o, sq, k, rider ? j++ : 0, riders.length);
    beatPoint(o, bt, bt.k);
    const rec = recOf(c.st, sq);
    if (bt.until !== bt.until) {
      const there = rec.kind === 'move' && dist(rec.gx, rec.gz, pt.x, pt.z) < 0.5 && arrived(c.st, sq, AT_POINT);
      if (there) {
        const r = roll(sq.id, 0x1b873593, c.time);
        bt.until =
          c.time +
          (bt.loop ? PAUSE_LOOP + PAUSE_LOOP_RAND * r : bt.k === 0 ? PAUSE_POST + PAUSE_POST_RAND * r : PAUSE_BEAT + PAUSE_BEAT_RAND * r);
      } else {
        walkTo(c, sq, pt.x, pt.z, pt.f);
        continue;
      }
    }
    if (c.time >= bt.until) {
      bt.k = (bt.k + 1) % bt.n;
      bt.until = Number.NaN;
      beatPoint(o, bt, bt.k);
      walkTo(c, sq, pt.x, pt.z, pt.f);
      continue;
    }
    // Standing at the post: dig in now and then (the square post and the riders never do).
    if (bt.loop || bt.k !== 0 || bt.r <= 0) continue;
    if (sq.engaged || sq.retreating || sq.garrison >= 0 || sq.path.length > 0 || sq.order.kind !== 'hold') continue;
    if (!bt.clock) {
      bt.clock = true;
      rec.digAt = c.time + DIG_SETTLE + DIG_WAIT * roll(sq.id, 0x2f6b4c1d, c.time);
    }
    if (c.time < rec.digAt) continue;
    rec.digAt = c.time + DIG_AGAIN + DIG_AGAIN_RAND * roll(sq.id, 0x51ed270b, c.time);
    if (ownWorksNear(world, sq.owner, sq.anchor.x, sq.anchor.z, DUG_NEAR)) continue;
    layGuardWorks(world, sq, bt.a);
  }
}

/** A patrol step: walk (not run) to (x, z), facing `f` at the end. */
function walkTo(c: Ctx, sq: Squad, x: number, z: number, f: number): void {
  if (moveTo(c.world, c.st, sq, x, z, f) && sq.order.kind === 'move') setPace(sq, sq.type.walkSpeed * sq.speedMult);
}

/** The alarm: the patrol stops (no walking pace left, every beat starts again at its post later). */
function endPatrol(c: Ctx): void {
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    setPace(sq, Number.NaN);
    const bt = beats.get(sq);
    if (bt !== undefined) {
      bt.k = 0;
      bt.until = Number.NaN;
    }
  }
}

// ---- Holding and the sally ----

/** Fill `part` with the squads of c.squads at `idx` and slotX / slotZ with their stations (or every squad when idx is null). */
function partOf(c: Ctx, idx: readonly number[] | null): void {
  part.length = 0;
  partIdx.length = 0;
  const n = idx === null ? c.squads.length : idx.length;
  slotX.length = n;
  slotZ.length = n;
  for (let k = 0; k < n; k++) {
    const i = idx === null ? k : idx[k]!;
    part.push(c.squads[i]!);
    partIdx.push(i);
    slotX[k] = stX[i]!;
    slotZ[k] = stZ[i]!;
  }
}

/** Facings of `part` (holdFight's per-squad facings). */
const partF: number[] = [];

/**
 * Hold the city with the squads at `idx` (all when null): fight the enemies inside the city and those
 * on top of a squad on its own side of the walls; the others go to their stations. Returns how many
 * were sent to fight.
 */
function holdPart(c: Ctx, idx: readonly number[] | null, f: number): number {
  partOf(c, idx);
  partF.length = part.length;
  for (let k = 0; k < part.length; k++) partF[k] = stF[partIdx[k]!]!;
  const all = c.squads;
  c.squads = part;
  try {
    beginFight();
    let close = 0;
    let inside = 0;
    for (let k = 0; k < c.contacts.length; k++) {
      const e = c.contacts[k]!;
      if (!e.visible) continue;
      const ein = isIn(e.x, e.z);
      if (ein && dist(e.x, e.z, zone.cx, zone.cz) <= zone.alarmR) {
        addTarget(e);
        if (e.military) inside += e.strength;
        continue;
      }
      // Self-defence: an enemy on top of a squad on its side of the walls.
      for (let i = 0; i < part.length; i++) {
        const sq = part[i]!;
        if (dist(sq.anchor.x, sq.anchor.z, e.x, e.z) >= CLOSE || isIn(sq.anchor.x, sq.anchor.z) !== ein) continue;
        addTarget(e);
        if (e.military) close += e.strength;
        break;
      }
    }
    keepTargets(c, zone.cx, zone.cz, zone.inR);
    return holdFight(c, zone.cx, zone.cz, zone.inR + 15, f, 0, close, close + inside, partF);
  } finally {
    c.squads = all;
  }
}

/**
 * Weigh a sally (see the file head): the best target outside within the sally reach that the melee and
 * riders (one foot squad kept back) with the city's support can beat. Starts it (form, or out at once
 * when the target is by the gate) and returns true; else says why not in d.note.
 */
function decideSally(c: Ctx, o: CityInfo, d: Defence, onWalls: number, f: number): boolean {
  d.why = '';
  if (zone.outside.length === 0) {
    d.why = 'reach';
    d.note = 'No sally: the enemy is out of reach of the walls (holding)';
    return false;
  }
  // Who can go: melee, spears and riders; one foot squad stays at the gate.
  groupIdx.length = 0;
  let footN = 0;
  let keepers = onWalls > 0 ? 1 : 0;
  for (let i = 0; i < c.squads.length; i++) {
    const role = roleOf(c.squads[i]!);
    if (role === 'melee' || role === 'spear') footN++;
    if (role === 'melee' || role === 'spear' || role === 'cavalry') groupIdx.push(i);
    else if (role === 'ranged') keepers++;
  }
  let reserve = -1;
  if (footN >= 2 || (keepers === 0 && groupIdx.length >= 2)) {
    // The weakest foot squad (else rider) keeps the gate.
    let bestS = Infinity;
    for (let k = 0; k < groupIdx.length; k++) {
      const sq = c.squads[groupIdx[k]!]!;
      const isFoot = roleOf(sq) !== 'cavalry';
      if (footN > 0 && !isFoot) continue;
      const s = strengthOf(sq, aliveOf(sq));
      if (s < bestS || (s === bestS && reserve >= 0 && sq.id < c.squads[reserve]!.id)) {
        bestS = s;
        reserve = groupIdx[k]!;
      }
    }
  } else if (keepers === 0) {
    d.why = 'few';
    d.note = 'No sally: too few to leave anyone in the city';
    return false;
  }
  if (reserve >= 0) groupIdx.splice(groupIdx.indexOf(reserve), 1);
  if (groupIdx.length === 0) {
    d.why = 'few';
    d.note = 'No sally: no melee or riders to send';
    return false;
  }
  const ours = strengthOfIdx(c, groupIdx);
  const ratio = Math.max(SALLY_MIN, c.doc.engageRatio * SALLY_SHARE);
  let best: Contact | null = null;
  let bestScore = Infinity;
  let bestOurs = 0;
  let bestTheirs = 0;
  let worstTheirs = Infinity;
  let worstOurs = 0;
  for (let k = 0; k < zone.outside.length; k++) {
    const e = zone.outside[k]!;
    const theirs = enemyAt(e.x, e.z);
    const with_ = ours + supportAt(c, o, e.x, e.z);
    if (with_ < theirs * ratio) {
      if (theirs < worstTheirs) {
        worstTheirs = theirs;
        worstOurs = with_;
      }
      continue;
    }
    const lone = theirs <= zone.outsideS * LONE_SHARE;
    const score = dist(e.x, e.z, o.cx, o.cz) - (e.siege ? PREFER_ENGINE : 0) - (lone ? PREFER_LONE : 0);
    if (score < bestScore) {
      bestScore = score;
      best = e;
      bestOurs = with_;
      bestTheirs = theirs;
    }
  }
  if (best === null) {
    d.why = 'strong';
    d.note = `No sally: enemy too strong (ours ${Math.round(worstOurs)} with the walls, theirs ${Math.round(worstTheirs)} at the nearest group)`;
    return false;
  }
  d.target = best.id;
  d.tx = best.x;
  d.tz = best.z;
  d.siege = best.siege;
  d.group.length = 0;
  for (let k = 0; k < groupIdx.length; k++) d.group.push(c.squads[groupIdx[k]!]!.id);
  d.reserve = reserve >= 0 ? c.squads[reserve]!.id : -1;
  d.note = `Sally${best.siege ? ' at the siege engines' : ''}: ours ${Math.round(bestOurs)} with the walls, theirs ${Math.round(bestTheirs)}`;
  formPoint(o, d);
  if (dist(d.formX, d.formZ, d.tx, d.tz) <= QUICK_R) {
    setMode(d, 'out', c.time);
    sallyOut(c, o, d, f);
  } else {
    setMode(d, 'form', c.time);
    formSally(c, d, f);
  }
  return true;
}

/** The sally's form point: FORM_IN inside the gate nearest the target, else on the post ring toward it. */
function formPoint(o: CityInfo, d: Defence): void {
  let best = -1;
  let bestD = Infinity;
  for (let g = 0; g < o.gates.length; g++) {
    const b = o.gates[g]!;
    const dd = dist(b.x, b.z, d.tx, d.tz);
    if (dd < bestD) {
      bestD = dd;
      best = g;
    }
  }
  if (best >= 0) {
    const b = o.gates[best]!;
    const l = Math.max(1, dist(b.x, b.z, o.cx, o.cz));
    d.formX = b.x + ((o.cx - b.x) / l) * FORM_IN;
    d.formZ = b.z + ((o.cz - b.z) / l) * FORM_IN;
    return;
  }
  const a = Math.atan2(d.tx - o.cx, d.tz - o.cz);
  d.formX = o.cx + Math.sin(a) * zone.R;
  d.formZ = o.cz + Math.cos(a) * zone.R;
}

/** Indices in c.squads of the sally group (into groupIdx) and of the others (into restIdx). */
function splitGroup(c: Ctx, d: Defence): void {
  groupIdx.length = 0;
  restIdx.length = 0;
  for (let i = 0; i < c.squads.length; i++) {
    if (d.group.includes(c.squads[i]!.id)) groupIdx.push(i);
    else restIdx.push(i);
  }
}

/** The reserve (if any) keeps the gate: its station by the form point. */
function placeReserve(c: Ctx, d: Defence): void {
  if (d.reserve < 0) return;
  for (let i = 0; i < c.squads.length; i++) {
    if (c.squads[i]!.id !== d.reserve) continue;
    const a = Math.atan2(d.tx - d.formX, d.tz - d.formZ);
    stX[i] = d.formX + Math.cos(a) * RESERVE_SIDE;
    stZ[i] = d.formZ - Math.sin(a) * RESERVE_SIDE;
    stF[i] = a;
  }
}

/** Form: the group in a box just inside the gate, facing the target; the rest hold. False when the group is gone. */
function formSally(c: Ctx, d: Defence, f: number): boolean {
  splitGroup(c, d);
  if (groupIdx.length === 0 || zone.insideN > 0) {
    endSally(c, d, 0);
    holdPart(c, null, f);
    return false;
  }
  const face = Math.atan2(d.tx - d.formX, d.tz - d.formZ);
  partOf(c, groupIdx);
  boxSlots(part, d.formX, d.formZ, face, FORM_FIT);
  gX.length = part.length;
  gZ.length = part.length;
  for (let k = 0; k < part.length; k++) {
    gX[k] = slotX[k]!;
    gZ[k] = slotZ[k]!;
  }
  let formed = true;
  for (let k = 0; k < part.length; k++) {
    const sq = part[k]!;
    stanceFor(sq, 'hold');
    moveTo(c.world, c.st, sq, gX[k]!, gZ[k]!, face);
    if (sq.order.kind === 'move' || dist(sq.anchor.x, sq.anchor.z, gX[k]!, gZ[k]!) > FORM_NEAR) formed = false;
  }
  placeReserve(c, d);
  holdPart(c, restIdx, f);
  if (formed || c.time - d.since >= FORM_MAX) setMode(d, 'out', c.time);
  return true;
}

/** Out: the group charges the target's group; the rest hold. False when it turned to fall back. */
function sallyOut(c: Ctx, o: CityInfo, d: Defence, f: number): boolean {
  splitGroup(c, d);
  if (groupIdx.length === 0) {
    endSally(c, d, 0);
    holdPart(c, null, f);
    return false;
  }
  // Follow the target; when it is gone, the nearest enemy left by its spot.
  const seen = memoryOf(c.st, c.owner).seen.get(d.target);
  if (seen !== undefined && seen.visible && !letGo(seen) && !isIn(seen.x, seen.z)) {
    d.tx = seen.x;
    d.tz = seen.z;
  } else {
    let next: Contact | null = null;
    let nd = GROUP_R + 25;
    for (let k = 0; k < zone.outside.length; k++) {
      const e = zone.outside[k]!;
      const dd = dist(e.x, e.z, d.tx, d.tz);
      if (dd < nd) {
        nd = dd;
        next = e;
      }
    }
    if (next === null) {
      d.misses = Math.min(3, d.misses + 1);
      return fallBackNow(c, d, f, 'Sally done: the enemy there is gone');
    }
    d.target = next.id;
    d.tx = next.x;
    d.tz = next.z;
    d.siege = next.siege;
  }
  const ours = strengthOfIdx(c, groupIdx) + supportAt(c, o, d.tx, d.tz);
  const theirs = enemyAt(d.tx, d.tz);
  const ratio = Math.max(SALLY_MIN, c.doc.engageRatio * SALLY_SHARE) * FALL_SHARE;
  let gx = 0;
  let gz = 0;
  for (let k = 0; k < groupIdx.length; k++) {
    const sq = c.squads[groupIdx[k]!]!;
    gx += sq.anchor.x / groupIdx.length;
    gz += sq.anchor.z / groupIdx.length;
    if (sq.engaged) d.misses = 0;
  }
  if (zone.insideN > 0) return fallBackNow(c, d, f, 'Sally called back: enemies inside the city');
  if (ours < theirs * ratio) return fallBackNow(c, d, f, `Sally falling back: losing (ours ${Math.round(ours)}, theirs ${Math.round(theirs)})`);
  if (dist(gx, gz, o.cx, o.cz) > zone.sallyR + COVER_SLACK) return fallBackNow(c, d, f, 'Sally falling back: beyond the cover of the walls');
  if (c.time - d.since > SALLY_MAX) return fallBackNow(c, d, f, 'Sally falling back: out long enough');
  // The charge: the group's enemies by the target, and any on top of a squad of the group outside.
  partOf(c, groupIdx);
  const all = c.squads;
  c.squads = part;
  try {
    beginFight();
    for (let k = 0; k < zone.outside.length; k++) {
      const e = zone.outside[k]!;
      if (dist(e.x, e.z, d.tx, d.tz) <= GROUP_R + 15) addTarget(e);
    }
    for (let k = 0; k < c.contacts.length; k++) {
      const e = c.contacts[k]!;
      if (!e.visible || isIn(e.x, e.z)) continue;
      for (let i = 0; i < part.length; i++) {
        if (dist(part[i]!.anchor.x, part[i]!.anchor.z, e.x, e.z) < CLOSE) {
          addTarget(e);
          break;
        }
      }
    }
    fight(c, o.cx, o.cz, zone.sallyR + 25);
    // Squads with nothing picked run at the target's spot.
    for (let k = 0; k < part.length; k++) {
      const sq = part[k]!;
      if (sq.order.kind === 'attack') continue;
      stanceFor(sq, 'hold');
      moveTo(c.world, c.st, sq, d.tx, d.tz, Math.atan2(d.tx - sq.anchor.x, d.tz - sq.anchor.z));
    }
  } finally {
    c.squads = all;
  }
  placeReserve(c, d);
  holdPart(c, restIdx, f);
  return true;
}

/** Turn the sally back inside now (note why); always false. */
function fallBackNow(c: Ctx, d: Defence, f: number, why: string): boolean {
  d.note = why;
  setMode(d, 'back', c.time);
  fallBack(c, d, f);
  return false;
}

/** Back: the group runs to its fight posts inside (out of the melee); then hold, and rest a while. */
function fallBack(c: Ctx, d: Defence, f: number): void {
  splitGroup(c, d);
  let home = true;
  for (let k = 0; k < groupIdx.length; k++) {
    const i = groupIdx[k]!;
    const sq = c.squads[i]!;
    stanceFor(sq, 'hold');
    moveTo(c.world, c.st, sq, stX[i]!, stZ[i]!, stF[i]!, true);
    if (!isIn(sq.anchor.x, sq.anchor.z)) home = false;
  }
  holdPart(c, restIdx, f);
  if (home || c.time - d.since >= BACK_MAX) endSally(c, d, SALLY_REST * 2 ** d.misses);
}

/** The sally is over: hold, and no new one for `rest` seconds. */
function endSally(c: Ctx, d: Defence, rest: number): void {
  setMode(d, 'hold', c.time);
  d.group.length = 0;
  d.reserve = -1;
  d.target = -1;
  d.restUntil = c.time + rest;
}
