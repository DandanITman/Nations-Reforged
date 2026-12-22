// Formation layouts and group move planning (docs/TECH.md section 9).

import type { Vec2 } from '../../core/math';
import { TESTUDO, testudoFiles } from '../../data/rome';
import type { UnitTypeDef } from '../../data/units';
import type { NavGrid } from '../nav/NavGrid';
import type { FormationKind, Soldier, Squad } from '../types';
import { squareInto } from './square';

/** Distance between files (side by side) and ranks (front to back) in meters. */
export const SPACING: Record<FormationKind, { file: number; rank: number }> = {
  tight: { file: 1.1, rank: 1.3 },
  loose: { file: 2.2, rank: 2.4 },
};

/** Gap in meters between neighbouring squads in a group move. */
export const GROUP_GAP = 3;

/**
 * Keep a formation slot on the same side of a barrier as its leader. The ground
 * just beyond a wall can be open but a long walk away via the gate. Shorten
 * only obstructed offsets, using the pathfinder's corner and gate rules.
 */
export function foldSlot(nav: NavGrid, ax: number, az: number, tx: number, tz: number, out: Vec2): boolean {
  if (nav.lineWalkableXZ(ax, az, tx, tz) || !nav.isWalkable(ax, az)) return false;
  const dx = tx - ax;
  const dz = tz - az;
  const length = Math.hypot(dx, dz);
  let clear = 0;
  let blocked = 1;
  while ((blocked - clear) * length > nav.cell * 0.25) {
    const mid = (clear + blocked) * 0.5;
    if (nav.lineWalkableXZ(ax, az, ax + dx * mid, az + dz * mid)) clear = mid;
    else blocked = mid;
  }
  out.x = ax + dx * clear;
  out.z = az + dz * clear;
  return true;
}

/**
 * Local slot offsets for `count` soldiers in `files` columns.
 * lx is to the right, lz is forward. The front rank sits at lz = 0, later ranks at negative lz.
 * Each rank is centred on lx = 0 (a short last rank is centred too).
 * Slots run rank by rank from the front, left to right inside a rank.
 */
export function formationLayout(count: number, files: number, formation: FormationKind, spacing = 1): Vec2[] {
  const sp = SPACING[formation];
  const fileGap = sp.file * spacing;
  const rankGap = sp.rank * spacing;
  const f = Math.max(1, Math.floor(files));
  const out: Vec2[] = [];
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / f);
    const inRank = Math.min(f, count - r * f);
    const k = i - r * f;
    out.push({ x: (k - (inRank - 1) / 2) * fileGap, z: -r * rankGap });
  }
  return out;
}

/**
 * formationLayout without allocation: writes `count` offsets into `ox` and `oz` (lx right, lz
 * forward). Artillery squads (`type.gun`) get the crew layout around the gun instead. `testudo`
 * (Rome, play-test round 8): the closer gaps of a locked shield block (data/rome.ts TESTUDO). `square`
 * (England's Hollow Square, round 10b): the hollow square (units/square.ts) in tight order gaps, each
 * slot's face and row written into it.
 */
export function layoutInto(
  type: UnitTypeDef,
  count: number,
  files: number,
  formation: FormationKind,
  ox: Float32Array,
  oz: Float32Array,
  testudo = false,
  square: Uint8Array | null = null,
): void {
  if (type.gun !== null) {
    for (let i = 0; i < count; i++) (type.gun === 'ram' ? ramSlot : crewSlot)(i, ox, oz);
    return;
  }
  if (square !== null) {
    squareInto(count, SPACING.tight.file * type.spacing, SPACING.tight.rank * type.spacing, ox, oz, square);
    return;
  }
  const sp = testudo ? TESTUDO : SPACING[formation];
  const fileGap = sp.file * type.spacing;
  const rankGap = sp.rank * type.spacing;
  // A testudo closes into a near square (data/rome.ts testudoFiles).
  const f = testudo ? testudoFiles(files, count) : Math.max(1, Math.floor(files));
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / f);
    const inRank = Math.min(f, count - r * f);
    const k = i - r * f;
    ox[i] = (k - (inRank - 1) / 2) * fileGap;
    oz[i] = -r * rankGap;
  }
}

/**
 * Gun crew slots around a gun standing at the squad anchor (TECH 15.5): 2 at each wheel, behind
 * it (+lz is the muzzle direction). A larger crew lines up in rows further back.
 */
const CREW_X = [-1.35, 1.35, -0.95, 0.95];
const CREW_Z = [-0.55, -0.55, -1.75, -1.75];

function crewSlot(i: number, ox: Float32Array, oz: Float32Array): void {
  if (i < CREW_X.length) {
    ox[i] = CREW_X[i]!;
    oz[i] = CREW_Z[i]!;
    return;
  }
  const j = i - CREW_X.length;
  ox[i] = (j % 4) * 1.1 - 1.65;
  oz[i] = -3 - Math.floor(j / 4) * 1.2;
}

/** Ram crew slots: 3 a side along the frame under the roof, gripping it (render heaves them on each blow). */
const RAM_X = [-0.65, 0.65, -0.65, 0.65, -0.65, 0.65];
const RAM_Z = [0.7, 0.7, -0.4, -0.4, -1.5, -1.5];

function ramSlot(i: number, ox: Float32Array, oz: Float32Array): void {
  if (i < RAM_X.length) {
    ox[i] = RAM_X[i]!;
    oz[i] = RAM_Z[i]!;
    return;
  }
  crewSlot(i, ox, oz);
}

/** Slot offsets for a squad of `type` (allocates; for spawning and tests). */
export function squadLayout(type: UnitTypeDef, count: number, files: number, formation: FormationKind): Vec2[] {
  const ox = new Float32Array(count);
  const oz = new Float32Array(count);
  layoutInto(type, count, files, formation, ox, oz);
  const out: Vec2[] = [];
  for (let i = 0; i < count; i++) out.push({ x: ox[i]!, z: oz[i]! });
  return out;
}

/** Width of the front rank in meters for a squad laid out with `files` columns. */
export function frontageOf(files: number, formation: FormationKind, spacing = 1): number {
  return Math.max(0, files - 1) * SPACING[formation].file * spacing;
}

/** Number of ranks for `count` soldiers in `files` columns. */
export function rankCount(count: number, files: number): number {
  return Math.max(1, Math.ceil(count / Math.max(1, files)));
}

/** First living soldier of a squad, or undefined. */
export function leadOf(sq: Squad): Soldier | undefined {
  const s = sq.soldiers;
  for (let i = 0; i < s.length; i++) if (s[i]!.alive) return s[i];
  return undefined;
}

/** Living soldiers in a squad. */
export function aliveCount(squad: Squad): number {
  let n = 0;
  for (const s of squad.soldiers) if (s.alive) n++;
  return n;
}

/** Files for a squad given a frontage width in meters: clamp(round(width / file gap) + 1, 2, soldiers). */
export function filesForWidth(width: number, count: number, formation: FormationKind, spacing = 1): number {
  const f = Math.round(Math.max(0, width) / (SPACING[formation].file * spacing)) + 1;
  const hi = Math.max(1, count);
  return Math.min(hi, Math.max(Math.min(2, hi), f));
}

export interface GroupSlot {
  squadId: number;
  /** Where this squad's anchor (centre of its front rank) should end up. */
  target: Vec2;
  facing: number;
  files: number;
  /** The same spot in the group's frame (lx right, lz forward of the group target). */
  lx: number;
  lz: number;
}

/**
 * Plan a group move. Two or more military squads take the army formation (planFormation); any
 * other group lines up side by side (planLine). Same arguments as planLine.
 */
export function planGroupMove(
  squads: readonly Squad[],
  target: Vec2,
  facing: number | null,
  frontage: number | null,
  from?: ReadonlyMap<number, Vec2>,
): GroupSlot[] {
  return usesFormation(squads)
    ? planFormation(squads, target, facing, frontage, from)
    : planLine(squads, target, facing, frontage, from);
}

/** True when a group move of these squads marches in the army formation: 2 or more military squads. */
export function usesFormation(squads: readonly Squad[]): boolean {
  let n = 0;
  for (let i = 0; i < squads.length; i++) if (squads[i]!.type.role === 'military' && ++n >= 2) return true;
  return false;
}

/** Group facing: the given one, else from the centroid (cx, cz) to the target, else the mean facing. */
function groupFacing(squads: readonly Squad[], target: Vec2, facing: number | null, cx: number, cz: number): number {
  if (facing !== null) return facing;
  if (Math.hypot(target.x - cx, target.z - cz) > 0.5) return Math.atan2(target.x - cx, target.z - cz);
  // Target on top of the group: keep the average facing.
  let sx = 0;
  let sz = 0;
  for (const s of squads) {
    sx += Math.sin(s.facing);
    sz += Math.cos(s.facing);
  }
  return sx * sx + sz * sz > 1e-9 ? Math.atan2(sx, sz) : squads[0]!.facing;
}

/**
 * Lay squads side by side along a line through `target`, perpendicular to the facing.
 * facing null: face from the centroid of the squads' anchors toward the target.
 * frontage null: each squad keeps its files and default width. Given: the total width
 * (gaps included) is split across squads in proportion to soldier count.
 * Squads are ordered left to right by where they stand now, so their paths do not cross.
 * `from` (Shift queue, units/queue.ts): plan from these points by squad id instead of the anchors.
 */
export function planLine(
  squads: readonly Squad[],
  target: Vec2,
  facing: number | null,
  frontage: number | null,
  from?: ReadonlyMap<number, Vec2>,
): GroupSlot[] {
  const n = squads.length;
  if (n === 0) return [];
  const at = (s: Squad): Vec2 => from?.get(s.id) ?? s.anchor;

  let cx = 0;
  let cz = 0;
  for (const s of squads) {
    const p = at(s);
    cx += p.x;
    cz += p.z;
  }
  cx /= n;
  cz /= n;

  const f = groupFacing(squads, target, facing, cx, cz);
  const rx = Math.cos(f);
  const rz = -Math.sin(f);

  // Left to right by current position along the line's right axis.
  const ordered = squads
    .map((s) => ({ s, p: (at(s).x - cx) * rx + (at(s).z - cz) * rz }))
    .sort((a, b) => a.p - b.p || a.s.id - b.s.id)
    .map((e) => e.s);

  const counts = ordered.map((s) => Math.max(1, aliveCount(s)));
  const total = counts.reduce((a, b) => a + b, 0);
  const avail = frontage !== null ? Math.max(0, frontage - GROUP_GAP * (n - 1)) : 0;
  const files = ordered.map((s, i) =>
    frontage === null ? s.files : filesForWidth((avail * counts[i]!) / total, counts[i]!, s.formation, s.type.spacing),
  );
  const widths = ordered.map((s, i) => frontageOf(files[i]!, s.formation, s.type.spacing));
  const lineWidth = widths.reduce((a, b) => a + b, 0) + GROUP_GAP * (n - 1);

  const out: GroupSlot[] = [];
  let off = -lineWidth / 2;
  for (let i = 0; i < n; i++) {
    const w = widths[i]!;
    const c = off + w / 2;
    out.push({
      squadId: ordered[i]!.id,
      target: { x: target.x + rx * c, z: target.z + rz * c },
      facing: f,
      files: files[i]!,
      lx: c,
      lz: 0,
    });
    off += w + GROUP_GAP;
  }
  return out;
}

// ---- Army formation (play-test round 4, Age of Empires and Rise of Nations style) ----

/** Where a squad stands in the army formation. */
export type FormationRole = 'front' | 'ranged' | 'rear' | 'cavalry';

/**
 * Melee and spears in front, ranged behind them, siege engines, guns, the general, engineers and
 * civil units at the rear, horse and chariots on the wings.
 */
export function formationRole(sq: Squad): FormationRole {
  const t = sq.type;
  if (t.special === 'general' || t.special === 'engineer' || t.gun !== null || t.role !== 'military') return 'rear';
  if (t.mount === 'horse' || t.mount === 'chariot') return 'cavalry';
  return t.ranged !== null ? 'ranged' : 'front';
}

/** Gap between rows of one line, and between the lines (front, ranged, rear), in meters. */
export const ROW_GAP = 3;
export const LINE_GAP = 5;
/** Cavalry wings stand this far back from the front line (m), up to WING_COLS squads side by side. */
const WING_BACK = 3;
const WING_COLS = 2;
/** Without a frontage a line wraps after max(ROW_MIN, ceil(sqrt(2 x squads in the longest line))) squads. */
const ROW_MIN = 4;

/** Width of a squad block with `files` files (m): its front rank, or the crew around a gun. */
export function blockWidth(sq: Squad, files: number): number {
  if (sq.type.gun !== null) return 3.5;
  return frontageOf(files, sq.formation, sq.type.spacing);
}

/** Depth of a squad block from its front rank to its rear rank (m), a little margin included. */
export function blockDepth(sq: Squad, files: number): number {
  if (sq.type.gun !== null) return 4;
  const ranks = rankCount(Math.max(1, aliveCount(sq)), files);
  return (ranks - 1) * SPACING[sq.formation].rank * sq.type.spacing + 2 * sq.type.radius;
}

/**
 * Army formation offsets. Lines from the front: melee and spears, then ranged, then the rear; cavalry
 * on both wings, a little back from the front. An empty line is skipped, so archers alone make the
 * front, and cavalry alone line up as the lines. Without a frontage every line wraps into rows of
 * `perRow` squads (null: by size), so a big army is a deep box rather than one long line. With a
 * frontage the front line spans it (less the wings) and each line behind is one row as wide.
 * Squads keep their places by where they stand now (`at`): the most forward fill the first rows,
 * left to right inside a row, and the wing squads nearest the centre stand next to the block, so
 * paths do not cross. `rearInMiddle` (the army box) puts the rear line between the foot and the
 * ranged line (or, with no ranged, between two halves of the foot), so the general and the engines
 * are covered on every side. Writes per squad index lx
 * (right), lz (forward: the front line at 0, the rest behind) and files; returns the depth of the
 * whole formation (m).
 */
export function formationOffsets(
  squads: readonly Squad[],
  f: number,
  at: (s: Squad) => Vec2,
  frontage: number | null,
  perRow: number | null,
  lx: number[],
  lz: number[],
  files: number[],
  rearInMiddle = false,
): number {
  const n = squads.length;
  lx.length = n;
  lz.length = n;
  files.length = n;
  if (n === 0) return 0;
  const rx = Math.cos(f);
  const rz = -Math.sin(f);
  const fx = Math.sin(f);
  const fz = Math.cos(f);
  const side: number[] = [];
  const fwd: number[] = [];
  const front: number[] = [];
  const ranged: number[] = [];
  const rear: number[] = [];
  let wings: number[] = [];
  for (let i = 0; i < n; i++) {
    const sq = squads[i]!;
    const p = at(sq);
    side.push(p.x * rx + p.z * rz);
    fwd.push(p.x * fx + p.z * fz);
    files[i] = sq.files;
    const role = formationRole(sq);
    (role === 'front' ? front : role === 'ranged' ? ranged : role === 'rear' ? rear : wings).push(i);
  }
  const id = (i: number): number => squads[i]!.id;
  const byFwd = (a: number, b: number): number => fwd[b]! - fwd[a]! || id(a) - id(b);
  const bySide = (a: number, b: number): number => side[a]! - side[b]! || id(a) - id(b);
  let lines: number[][];
  if (!rearInMiddle || rear.length === 0) lines = [front, ranged, rear];
  else if (ranged.length > 0) lines = [front, rear, ranged];
  else {
    // No ranged to cover the rear: the most forward half of the foot leads, the rest guard the back.
    front.sort(byFwd);
    lines = [front.slice(0, Math.ceil(front.length / 2)), rear, front.slice(Math.ceil(front.length / 2))];
  }
  lines = lines.filter((l) => l.length > 0);
  if (lines.length === 0) {
    lines = [wings];
    wings = [];
  }
  // Wings: the left half (by where they stand) on the left, nearest the centre first.
  const left = [...wings].sort(bySide);
  const right = left.splice(Math.ceil(left.length / 2));
  left.reverse();

  let rowLen = Infinity;
  let footWidth = 0;
  if (frontage === null) {
    let longest = 0;
    for (const l of lines) longest = Math.max(longest, l.length);
    rowLen = perRow ?? Math.max(ROW_MIN, Math.ceil(Math.sqrt(2 * longest)));
  } else {
    const wingSpan = (w: readonly number[]): number => {
      let s = 0;
      for (let k = 0; k < Math.min(WING_COLS, w.length); k++) s += blockWidth(squads[w[k]!]!, files[w[k]!]!) + GROUP_GAP;
      return s;
    };
    footWidth = Math.max(4, frontage - wingSpan(left) - wingSpan(right));
  }

  let z = 0;
  let halfW = 0;
  let depth = 0;
  for (let li = 0; li < lines.length; li++) {
    const list = [...lines[li]!].sort(byFwd);
    // The rear (engines, the general, carts) keeps its files; the fighting lines span the frontage.
    const stretch = frontage !== null && lines[li] !== rear;
    for (let r0 = 0; r0 < list.length; r0 += rowLen) {
      const row = list.slice(r0, r0 + rowLen).sort(bySide);
      if (stretch) {
        let total = 0;
        for (const i of row) total += Math.max(1, aliveCount(squads[i]!));
        const avail = Math.max(0, footWidth - GROUP_GAP * (row.length - 1));
        for (const i of row) {
          const sq = squads[i]!;
          const c = Math.max(1, aliveCount(sq));
          files[i] = filesForWidth((avail * c) / total, c, sq.formation, sq.type.spacing);
        }
      }
      let w = -GROUP_GAP;
      let d = 0;
      for (const i of row) {
        w += blockWidth(squads[i]!, files[i]!) + GROUP_GAP;
        d = Math.max(d, blockDepth(squads[i]!, files[i]!));
      }
      let off = -w / 2;
      for (const i of row) {
        const wi = blockWidth(squads[i]!, files[i]!);
        lx[i] = off + wi / 2;
        lz[i] = z;
        off += wi + GROUP_GAP;
      }
      halfW = Math.max(halfW, w / 2);
      depth = Math.max(depth, d - z);
      const last = r0 + rowLen >= list.length;
      z -= d + (last ? LINE_GAP : ROW_GAP);
    }
  }
  for (let k = 0; k < 2; k++) {
    const wing = k === 0 ? left : right;
    const sign = k === 0 ? -1 : 1;
    let wz = -WING_BACK;
    for (let r0 = 0; r0 < wing.length; r0 += WING_COLS) {
      let off = halfW + GROUP_GAP;
      let d = 0;
      for (let j = r0; j < Math.min(wing.length, r0 + WING_COLS); j++) {
        const i = wing[j]!;
        const wi = blockWidth(squads[i]!, files[i]!);
        lx[i] = sign * (off + wi / 2);
        lz[i] = wz;
        off += wi + GROUP_GAP;
        d = Math.max(d, blockDepth(squads[i]!, files[i]!));
      }
      depth = Math.max(depth, d - wz);
      wz -= d + ROW_GAP;
    }
  }
  return depth;
}

/**
 * The army formation for a group move: formationOffsets in the group's frame (facing as planLine).
 * A click centres the formation on the target; a drag line (frontage given) is its front line.
 */
export function planFormation(
  squads: readonly Squad[],
  target: Vec2,
  facing: number | null,
  frontage: number | null,
  from?: ReadonlyMap<number, Vec2>,
): GroupSlot[] {
  const n = squads.length;
  if (n === 0) return [];
  const at = (s: Squad): Vec2 => from?.get(s.id) ?? s.anchor;
  let cx = 0;
  let cz = 0;
  for (const s of squads) {
    const p = at(s);
    cx += p.x;
    cz += p.z;
  }
  const f = groupFacing(squads, target, facing, cx / n, cz / n);
  const lx: number[] = [];
  const lz: number[] = [];
  const files: number[] = [];
  const depth = formationOffsets(squads, f, at, frontage, null, lx, lz, files);
  const shift = frontage === null ? depth / 2 : 0;
  const c = Math.cos(f);
  const s = Math.sin(f);
  const out: GroupSlot[] = [];
  for (let i = 0; i < n; i++) {
    const x = lx[i]!;
    const z = lz[i]! + shift;
    out.push({
      squadId: squads[i]!.id,
      target: { x: target.x + x * c + z * s, z: target.z - x * s + z * c },
      facing: f,
      files: files[i]!,
      lx: x,
      lz: z,
    });
  }
  return out;
}
