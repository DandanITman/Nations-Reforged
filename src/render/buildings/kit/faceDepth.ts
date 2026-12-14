// Windows, timbers, roof trim and scaffolding are assembled from many separate solids.
// Where two faces occupy the same plane, put the later detail in front. Do this once
// in model space, before rounding the vertices to floats or sharing quad corners.

/** Is triangle b entirely outside one edge of a? Touching along an edge is fine. */
function separated(p: readonly number[], a: number, b: number, u: number, v: number): boolean {
  for (let k = 0; k < 9; k += 3) {
    const i = a + k;
    const j = a + (k + 3) % 9;
    const h = a + (k + 6) % 9;
    const x = p[i + u]!, y = p[i + v]!;
    const dx = p[j + u]! - x, dy = p[j + v]! - y;
    const side = dx * (p[h + v]! - y) - dy * (p[h + u]! - x);
    const d0 = dx * (p[b + v]! - y) - dy * (p[b + u]! - x);
    const d1 = dx * (p[b + 3 + v]! - y) - dy * (p[b + 3 + u]! - x);
    const d2 = dx * (p[b + 6 + v]! - y) - dy * (p[b + 6 + u]! - x);
    if (side > 0 ? Math.max(d0, d1, d2) <= 1e-9 : Math.min(d0, d1, d2) >= -1e-9) return true;
  }
  return false;
}

/** One constant depth priority per triangle. This never changes the silhouettes or opens seams. */
export function faceDepth(p: readonly number[]): Uint8Array {
  const depth = new Uint8Array(p.length / 3);
  const planes = new Map<string, number[]>();
  for (let i = 0; i < p.length; i += 9) {
    const ax = p[i + 3]! - p[i]!, ay = p[i + 4]! - p[i + 1]!, az = p[i + 5]! - p[i + 2]!;
    const bx = p[i + 6]! - p[i]!, by = p[i + 7]! - p[i + 1]!, bz = p[i + 8]! - p[i + 2]!;
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    // Drop the dominant axis for the overlap test. Canonicalise the plane for either
    // winding because construction sites also draw the inside faces of walls.
    const largest = Math.max(Math.abs(nx), Math.abs(ny), Math.abs(nz));
    if (!largest) continue;
    // At a 45-degree mitre, roundoff must not flip the reference axis (and the
    // sign of the plane) from one end of the same beam to the other.
    const limit = largest * (1 - 1e-9);
    const axis = Math.abs(nx) >= limit ? 0 : Math.abs(ny) >= limit ? 1 : 2;
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    const scale = 1e5 / (axis === 0 ? nx : axis === 1 ? ny : nz);
    const distance = nx * p[i]! + ny * p[i + 1]! + nz * p[i + 2]!;
    const key = `${Math.round(nx * scale)},${Math.round(ny * scale)},${Math.round(nz * scale)},${Math.round(distance * scale)}`;
    const group = planes.get(key);
    if (!group) {
      planes.set(key, [i]);
      continue;
    }
    let layer = 0;
    for (const j of group) {
      if (depth[j / 3]! < layer || separated(p, i, j, u, v) || separated(p, j, i, u, v)) continue;
      layer = depth[j / 3]! + 1;
    }
    depth.fill(layer, i / 3, i / 3 + 3);
    group.push(i);
  }
  return depth;
}
