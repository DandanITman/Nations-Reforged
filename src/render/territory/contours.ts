// Territory border lines (docs/TECH.md 22.4): a soft ownership field per owner from the territory grid,
// marching squares at the half level, segments chained into polylines and smoothed (Chaikin), so the
// 8 m cell staircase becomes a soft curve. Pure functions, no three.js.

/** A polyline in world (x, z) pairs. Closed loops do not repeat the first point. */
export interface Polyline {
  pts: number[];
  closed: boolean;
}

/**
 * Soft field of one owner sampled at cell centres: 1 inside, 0 outside, blurred with a 3 by 3 tent.
 * Grid edges repeat their values, so lines end at the map edge instead of running along it.
 */
export function ownerField(owner: Int8Array, cols: number, rows: number, p: number, out: Float32Array, tmp: Float32Array): void {
  // Horizontal pass.
  for (let j = 0; j < rows; j++) {
    const r = j * cols;
    for (let i = 0; i < cols; i++) {
      const a = owner[r + Math.max(0, i - 1)] === p ? 1 : 0;
      const b = owner[r + i] === p ? 1 : 0;
      const c = owner[r + Math.min(cols - 1, i + 1)] === p ? 1 : 0;
      tmp[r + i] = (a + 2 * b + c) * 0.25;
    }
  }
  // Vertical pass.
  for (let j = 0; j < rows; j++) {
    const up = Math.max(0, j - 1) * cols;
    const r = j * cols;
    const dn = Math.min(rows - 1, j + 1) * cols;
    for (let i = 0; i < cols; i++) out[r + i] = (tmp[up + i]! + 2 * tmp[r + i]! + tmp[dn + i]!) * 0.25;
  }
}

/** Bilinear sample of a cell-centred field at world (x, z). */
export function sampleField(field: Float32Array, cols: number, rows: number, cell: number, x: number, z: number): number {
  let gx = x / cell - 0.5;
  let gz = z / cell - 0.5;
  if (gx < 0) gx = 0;
  else if (gx > cols - 1) gx = cols - 1;
  if (gz < 0) gz = 0;
  else if (gz > rows - 1) gz = rows - 1;
  const i = Math.min(cols - 2, Math.floor(gx));
  const j = Math.min(rows - 2, Math.floor(gz));
  if (i < 0 || j < 0) return field[0] ?? 0;
  const fx = gx - i;
  const fz = gz - j;
  const a = field[j * cols + i]!;
  const b = field[j * cols + i + 1]!;
  const c = field[(j + 1) * cols + i]!;
  const d = field[(j + 1) * cols + i + 1]!;
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

/** Iso lines of a cell-centred field at `iso`, as polylines in world space. */
export function contours(field: Float32Array, cols: number, rows: number, cell: number, iso: number): Polyline[] {
  // Each segment joins two edge points; an edge point is keyed by its grid edge.
  const segA: number[] = [];
  const segB: number[] = [];
  const point = new Map<number, [number, number]>();
  const f = (i: number, j: number): number => field[j * cols + i]!;
  const hKey = (i: number, j: number): number => (j * cols + i) * 2;
  const vKey = (i: number, j: number): number => (j * cols + i) * 2 + 1;
  const edgePoint = (key: number, i0: number, j0: number, i1: number, j1: number): number => {
    if (!point.has(key)) {
      const v0 = f(i0, j0);
      const v1 = f(i1, j1);
      const t = v1 === v0 ? 0.5 : Math.min(1, Math.max(0, (iso - v0) / (v1 - v0)));
      point.set(key, [(i0 + (i1 - i0) * t + 0.5) * cell, (j0 + (j1 - j0) * t + 0.5) * cell]);
    }
    return key;
  };
  for (let j = 0; j + 1 < rows; j++) {
    for (let i = 0; i + 1 < cols; i++) {
      const a = f(i, j);
      const b = f(i + 1, j);
      const c = f(i + 1, j + 1);
      const d = f(i, j + 1);
      const k = (a > iso ? 1 : 0) | (b > iso ? 2 : 0) | (c > iso ? 4 : 0) | (d > iso ? 8 : 0);
      if (k === 0 || k === 15) continue;
      const B = (): number => edgePoint(hKey(i, j), i, j, i + 1, j);
      const R = (): number => edgePoint(vKey(i + 1, j), i + 1, j, i + 1, j + 1);
      const T = (): number => edgePoint(hKey(i, j + 1), i, j + 1, i + 1, j + 1);
      const L = (): number => edgePoint(vKey(i, j), i, j, i, j + 1);
      const seg = (p: number, q: number): void => {
        segA.push(p);
        segB.push(q);
      };
      const centre = (a + b + c + d) * 0.25 > iso;
      switch (k) {
        case 1:
        case 14:
          seg(L(), B());
          break;
        case 2:
        case 13:
          seg(B(), R());
          break;
        case 3:
        case 12:
          seg(L(), R());
          break;
        case 4:
        case 11:
          seg(R(), T());
          break;
        case 6:
        case 9:
          seg(B(), T());
          break;
        case 7:
        case 8:
          seg(L(), T());
          break;
        case 5:
          if (centre) {
            seg(B(), R());
            seg(L(), T());
          } else {
            seg(L(), B());
            seg(R(), T());
          }
          break;
        case 10:
          if (centre) {
            seg(L(), B());
            seg(R(), T());
          } else {
            seg(B(), R());
            seg(L(), T());
          }
          break;
      }
    }
  }
  // Chain segments through shared edge points.
  const at = new Map<number, number[]>();
  for (let s = 0; s < segA.length; s++) {
    for (const key of [segA[s]!, segB[s]!]) {
      const l = at.get(key);
      if (l) l.push(s);
      else at.set(key, [s]);
    }
  }
  const used = new Uint8Array(segA.length);
  const out: Polyline[] = [];
  const walk = (startSeg: number, startKey: number): Polyline => {
    const keys = [startKey];
    let s = startSeg;
    let key = startKey;
    let closed = false;
    for (;;) {
      used[s] = 1;
      const next = segA[s] === key ? segB[s]! : segA[s]!;
      if (next === startKey) {
        closed = true;
        break;
      }
      keys.push(next);
      key = next;
      const l = at.get(key)!;
      let ns = -1;
      for (const c of l) if (!used[c]) ns = c;
      if (ns < 0) break;
      s = ns;
    }
    const pts: number[] = [];
    for (const k of keys) {
      const p = point.get(k)!;
      pts.push(p[0], p[1]);
    }
    return { pts, closed };
  };
  // Open lines first (they start at a point used by one segment), then loops.
  for (const [key, l] of at) {
    if (l.length !== 1 || used[l[0]!]) continue;
    out.push(walk(l[0]!, key));
  }
  for (let s = 0; s < segA.length; s++) {
    if (used[s]) continue;
    out.push(walk(s, segA[s]!));
  }
  return out;
}

/** Laplacian smoothing (each point moves halfway to its neighbours' mean). Open lines keep their ends. */
export function relax(line: Polyline, passes: number): Polyline {
  const n = line.pts.length / 2;
  if (n < 3) return line;
  let pts = line.pts.slice();
  let next = pts.slice();
  for (let it = 0; it < passes; it++) {
    for (let i = 0; i < n; i++) {
      if (!line.closed && (i === 0 || i === n - 1)) continue;
      const a = (i - 1 + n) % n;
      const b = (i + 1) % n;
      next[i * 2] = pts[i * 2]! * 0.5 + (pts[a * 2]! + pts[b * 2]!) * 0.25;
      next[i * 2 + 1] = pts[i * 2 + 1]! * 0.5 + (pts[a * 2 + 1]! + pts[b * 2 + 1]!) * 0.25;
    }
    [pts, next] = [next, pts];
  }
  return { pts, closed: line.closed };
}

/** Chaikin corner cutting, `iterations` times. Open lines keep their end points. */
export function smooth(line: Polyline, iterations: number): Polyline {
  let pts = line.pts;
  for (let it = 0; it < iterations; it++) {
    const n = pts.length / 2;
    if (n < 3) break;
    const next: number[] = [];
    if (!line.closed) next.push(pts[0]!, pts[1]!);
    const segs = line.closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = i;
      const b = (i + 1) % n;
      const ax = pts[a * 2]!;
      const az = pts[a * 2 + 1]!;
      const bx = pts[b * 2]!;
      const bz = pts[b * 2 + 1]!;
      next.push(ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25, ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75);
    }
    if (!line.closed) next.push(pts[(n - 1) * 2]!, pts[(n - 1) * 2 + 1]!);
    pts = next;
  }
  return { pts, closed: line.closed };
}

/** Split segments longer than `maxLen` so draped lines follow the ground. */
export function densify(line: Polyline, maxLen: number): Polyline {
  const pts = line.pts;
  const n = pts.length / 2;
  const out: number[] = [];
  const segs = line.closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const ax = pts[i * 2]!;
    const az = pts[i * 2 + 1]!;
    const b = (i + 1) % n;
    const bx = pts[b * 2]!;
    const bz = pts[b * 2 + 1]!;
    const k = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / maxLen));
    for (let s = 0; s < k; s++) out.push(ax + ((bx - ax) * s) / k, az + ((bz - az) * s) / k);
  }
  if (!line.closed && n > 0) out.push(pts[(n - 1) * 2]!, pts[(n - 1) * 2 + 1]!);
  return { pts: out, closed: line.closed };
}
