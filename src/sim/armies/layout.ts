// Where each squad of an army stands (docs/TECH.md section 24.2): the march box (the army formation
// of a group move: melee in front, siege engines, guns, the general and carts behind them, ranged at
// the back, cavalry on the flanks) and the battle line (foot in front, archers behind, engines and the general at the back, cavalry
// on the wings). Slots are written into reused arrays indexed like the squad list. A battle line with
// Roman testudo foot in front closes its front gaps and stands the general close behind the front
// centre (data/rome.ts TESTUDO_COVER), so one general covers every block (the testudo needs him near).
// Priests (play-test round 10) never stand in the front line: they join the engines and the general, or
// stand in a row behind when those make the front.
// Pike and shot (play-test round 13): gun squads (volley foot) stand in the front line, between the
// melee blocks, so nothing of their own stands in their line of fire; bows and slings, which shoot
// over friends, stay in the second line. When enemy melee comes close a gun squad steps back behind
// its melee (combat/targeting.ts screenStep).
// Reserves (play-test round 16 pass 2): lineSlots takes the most foot squads the front needs (`frontMax`);
// foot past that stands in the second line, between the archers: worn squads (a third of their men or
// fewer) first, then the squads that stand farthest back.

import { formsTestudo, TESTUDO_COVER } from '../../data/rome';
import { RANGED } from '../../data/weapons';
import type { Squad } from '../types';
import type { Vec2 } from '../../core/math';
import { formationOffsets, frontageOf } from '../units/formation';
import { roleOf } from './ctx';

/** Battle line: gap between squads, depth of the second and third lines behind the front (m). */
const LINE_GAP = 3;
const LINE_SECOND = 13;
const LINE_THIRD = 26;
/** Cavalry wings stand a little back from the front line (m). */
const WING_BACK = 4;

/** Slot of squad i: world position and facing. */
export const slotX: number[] = [];
export const slotZ: number[] = [];

const front: number[] = [];
const middle: number[] = [];
const rear: number[] = [];
const cav: number[] = [];
const priests: number[] = [];
const shot: number[] = [];
const melee: number[] = [];
const lx: number[] = [];
const lz: number[] = [];

function split(squads: readonly Squad[]): void {
  front.length = 0;
  middle.length = 0;
  rear.length = 0;
  cav.length = 0;
  priests.length = 0;
  shot.length = 0;
  for (let i = 0; i < squads.length; i++) {
    if (squads[i]!.type.role === 'priest') {
      priests.push(i);
      continue;
    }
    switch (roleOf(squads[i]!)) {
      case 'melee':
      case 'spear':
        front.push(i);
        break;
      case 'ranged':
        if (RANGED[squads[i]!.type.ranged!].volley) shot.push(i);
        else rear.push(i);
        break;
      case 'cavalry':
        cav.push(i);
        break;
      default:
        middle.push(i);
    }
  }
}

/**
 * Gun squads join the melee in the front list, spread evenly between the melee blocks (two guns and two
 * melee: gun, melee, gun, melee), so every gun squad has a melee block beside it.
 */
function pikeAndShot(): void {
  if (shot.length === 0) return;
  melee.length = 0;
  for (let k = 0; k < front.length; k++) melee.push(front[k]!);
  front.length = 0;
  let a = 0;
  let b = 0;
  while (a < shot.length || b < melee.length) {
    if (b >= melee.length || (a < shot.length && (a + 0.5) * melee.length <= (b + 0.5) * shot.length)) front.push(shot[a++]!);
    else front.push(melee[b++]!);
  }
}

function toWorld(n: number, cx: number, cz: number, f: number): void {
  const c = Math.cos(f);
  const s = Math.sin(f);
  slotX.length = n;
  slotZ.length = n;
  for (let i = 0; i < n; i++) {
    slotX[i] = cx + lx[i]! * c + lz[i]! * s;
    slotZ[i] = cz - lx[i]! * s + lz[i]! * c;
  }
}

/** Foot held back from the front (reserves), and the second line with them in it. */
const spare: number[] = [];
const secondRow: number[] = [];
/** A squad down to this share of its men (or fewer) is worn: it goes to the reserve first. */
const WORN = 1 / 3;

/** True when the squad has WORN of its men left, or fewer. */
function worn(sq: Squad): boolean {
  let n = 0;
  for (let i = 0; i < sq.soldiers.length; i++) if (sq.soldiers[i]!.alive) n++;
  return n <= sq.soldiers.length * WORN;
}

/**
 * Foot past `frontMax` leaves the front list for `spare` (kept in squad order): the worn squads first,
 * then those that stand farthest back along facing f, so a squad already behind stays behind.
 */
function holdBack(squads: readonly Squad[], f: number, frontMax: number): void {
  spare.length = 0;
  let extra = front.length - Math.max(1, Math.floor(frontMax));
  if (!(extra > 0)) return;
  const fx = Math.sin(f);
  const fz = Math.cos(f);
  for (; extra > 0; extra--) {
    let best = 0;
    let bestS = Infinity;
    for (let k = 0; k < front.length; k++) {
      const sq = squads[front[k]!]!;
      const s = sq.anchor.x * fx + sq.anchor.z * fz - (worn(sq) ? 1e6 : 0);
      if (s < bestS) {
        bestS = s;
        best = k;
      }
    }
    const i = front[best]!;
    front.splice(best, 1);
    let at = spare.length;
    while (at > 0 && spare[at - 1]! > i) at--;
    spare.splice(at, 0, i);
  }
}

const files: number[] = [];
const anchorOf = (sq: Squad): Vec2 => sq.anchor;

/**
 * March box around (cx, cz) facing f, squeezed to fit within `fit` meters of the centre: the army
 * formation of a group move (units/formation.ts formationOffsets: melee in front, then the engines,
 * guns, the general and carts, ranged behind them, cavalry on the wings), centred on the point.
 * Returns its radius (the farthest slot from the centre), which is how close the squads must be to
 * count as gathered.
 */
export function boxSlots(squads: readonly Squad[], cx: number, cz: number, f: number, fit = Infinity): number {
  const n = squads.length;
  const depth = formationOffsets(squads, f, anchorOf, null, null, lx, lz, files, true);
  for (let i = 0; i < n; i++) lz[i] = lz[i]! + depth / 2;
  let rad = 0;
  for (let i = 0; i < n; i++) rad = Math.max(rad, Math.hypot(lx[i]!, lz[i]!));
  if (rad > fit && rad > 0) {
    const k = fit / rad;
    for (let i = 0; i < n; i++) {
      lx[i] = lx[i]! * k;
      lz[i] = lz[i]! * k;
    }
    rad = fit;
  }
  toWorld(n, cx, cz, f);
  return rad;
}

/** Frontage of a squad in its current layout (m). */
function widthOf(sq: Squad): number {
  return frontageOf(sq.files, sq.formation, sq.type.spacing) + 1;
}

/** Lay `list` side by side centred on lateral 0 at depth z; returns the line's width. */
function lineRow(squads: readonly Squad[], list: readonly number[], z: number, gap = LINE_GAP): number {
  let w = 0;
  for (let k = 0; k < list.length; k++) w += widthOf(squads[list[k]!]!) + (k > 0 ? gap : 0);
  let off = -w / 2;
  for (let k = 0; k < list.length; k++) {
    const i = list[k]!;
    const wi = widthOf(squads[i]!);
    lx[i] = off + wi / 2;
    lz[i] = z;
    off += wi + gap;
  }
  return w;
}

/** Below a full sapping party and two gun guards, the whole front is the gun screen. */
const SCREEN_FOOT = 6;

/** Deploy out of the march box in lateral order, keeping compact gun escorts together. */
export function approachSlots(squads: readonly Squad[], cx: number, cz: number, f: number, army = squads): number {
  let foot = 0;
  for (const sq of squads) {
    const role = roleOf(sq);
    if (role === 'melee' || role === 'spear') foot++;
  }
  const escort = foot < SCREEN_FOOT && army.some((sq) => sq.type.gun !== null && sq.type.ranged !== null);
  // Cannons need a central guard and a clear firing lane. A high-arc
  // engine can shoot over its escort without reshuffling the spear line.
  const deploy = escort ? (army.some((sq) => sq.type.ranged === 'cannon') ? 'screen' : undefined) : 'spread';
  return lineSlots(squads, cx, cz, f, Infinity, deploy);
}

/**
 * Battle line at (cx, cz) facing f: the front line's centre is the point. Returns the front width.
 * `frontMax` (round 16 pass 2): at most this many melee and spear squads stand in the front line; the
 * rest stand in the second line as reserves, in its middle, the archers on both sides of them.
 */
export function lineSlots(squads: readonly Squad[], cx: number, cz: number, f: number, frontMax = Infinity, deploy?: 'screen' | 'spread'): number {
  const n = squads.length;
  split(squads);
  if (deploy === 'screen') {
    // Keep spears in front of the battery. Otherwise its nearest guard can
    // start on a wing and have to cross the entire line as the guns advance.
    const spears = front.filter((i) => roleOf(squads[i]!) === 'spear');
    const flanks = front.filter((i) => roleOf(squads[i]!) !== 'spear');
    const left = Math.floor(flanks.length / 2);
    front.splice(0, front.length, ...flanks.slice(0, left), ...spears, ...flanks.slice(left));
  } else if (deploy === 'spread') {
    const rx = Math.cos(f);
    const rz = -Math.sin(f);
    const bySide = (a: number, b: number): number => {
      const u = squads[a]!;
      const v = squads[b]!;
      return (u.anchor.x - v.anchor.x) * rx + (u.anchor.z - v.anchor.z) * rz || u.id - v.id;
    };
    front.sort(bySide);
    rear.sort(bySide);
    shot.sort(bySide);
  }
  lx.length = n;
  lz.length = n;
  holdBack(squads, f, frontMax);
  pikeAndShot();
  // With no foot in front, the archers (or else the engines) make the front line.
  const first = front.length > 0 ? front : rear.length > 0 ? rear : middle;
  const second = first === front ? rear : first === rear ? middle : front;
  const third = first === front ? middle : first === rear ? front : rear;
  // Priests stand with the engines and the general, or in a row behind them when those are the front.
  if (first === middle) lineRow(squads, priests, -LINE_SECOND);
  else for (let k = 0; k < priests.length; k++) middle.push(priests[k]!);
  let testudo = false;
  for (let k = 0; k < first.length; k++) if (formsTestudo(squads[first[k]!]!.type)) testudo = true;
  const width = lineRow(squads, first, 0, testudo ? TESTUDO_COVER.gap : LINE_GAP);
  if (spare.length > 0) {
    // Reserves stand in the middle of the second line, half of that line's squads on each side of them.
    secondRow.length = 0;
    const half = Math.ceil(second.length / 2);
    for (let k = 0; k < half; k++) secondRow.push(second[k]!);
    for (let k = 0; k < spare.length; k++) secondRow.push(spare[k]!);
    for (let k = half; k < second.length; k++) secondRow.push(second[k]!);
    lineRow(squads, secondRow, -LINE_SECOND);
  } else lineRow(squads, second, -LINE_SECOND);
  lineRow(squads, third, -LINE_THIRD);
  // Testudo foot in front: the general stands close behind the front centre, in reach of every block.
  if (testudo) {
    for (let k = 0; k < middle.length; k++) {
      const i = middle[k]!;
      if (roleOf(squads[i]!) !== 'general') continue;
      lx[i] = 0;
      lz[i] = -TESTUDO_COVER.behind;
    }
  }
  let left = -width / 2 - LINE_GAP;
  let right = width / 2 + LINE_GAP;
  for (let k = 0; k < cav.length; k++) {
    const i = cav[k]!;
    const w = widthOf(squads[i]!);
    if (k % 2 === 0) {
      lx[i] = left - w / 2;
      left -= w + LINE_GAP;
    } else {
      lx[i] = right + w / 2;
      right += w + LINE_GAP;
    }
    lz[i] = -WING_BACK;
  }
  toWorld(n, cx, cz, f);
  return right - left;
}

