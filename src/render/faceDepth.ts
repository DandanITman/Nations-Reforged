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

// At normal camera height a 24-bit depth buffer can merge faces millimetres
// apart. In particular, the opposite diagonals of a ger's timber lattice and
// the bands on a stepped pyramid need more than exact plane equality.
const CLEARANCE = .003;
const QUANTIZE = 100000;
// Group nearly parallel faces too. Tilted shingles, split beams, and the
// irregular cuts of smashed ramparts need not have identical normals.
const DIRECTIONS = 256;
const WIDTH = 2 * DIRECTIONS + 1;

/** One constant depth priority per triangle. This never changes the silhouettes or opens seams. */
export function faceDepth(p: readonly number[], parts?: readonly number[]): Uint8Array {
  const depth = new Uint8Array(p.length / 3);
  const parallel = new Map<number, number[]>();
  const offsets = new Int32Array(p.length / 9);
  const signs = new Int8Array(p.length / 9);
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
    const component = axis === 0 ? nx : axis === 1 ? ny : nz;
    const scale = DIRECTIONS / component;
    const distance = nx * p[i]! + ny * p[i + 1]! + nz * p[i + 2]!;
    const du = Math.round((u === 1 ? ny : u === 2 ? nz : nx) * scale);
    const dv = Math.round((v === 1 ? ny : v === 2 ? nz : nx) * scale);
    // Each independently moving bone and each swappable tool has its own
    // coordinates. Never bias a face because it overlaps a different pose.
    const bone = parts?.[i] ?? 0;
    const key = (((bone * WIDTH + du + DIRECTIONS) * WIDTH) + dv + DIRECTIONS) * 3 + axis;
    const group = parallel.get(key);
    if (group) group.push(i);
    else parallel.set(key, [i]);
    signs[i / 9] = component > 0 ? 1 : -1;
    offsets[i / 9] = Math.round(distance * Math.sign(component) * QUANTIZE / Math.sqrt(nx*nx + ny*ny + nz*nz));
  }
  // Sort back to front for each winding so a thin inset stays behind its
  // frame. On the same plane use authoring order, including reversed faces
  // on two-sided sites. Only inspect the narrow band around each triangle.
  const order = (a: number, b: number) =>
    offsets[a / 9]! - offsets[b / 9]! || signs[a / 9]! - signs[b / 9]! || (a-b)*signs[a / 9]!;
  for (const [key, group] of parallel) {
    if (group.length < 2) continue;
    const axis = key % 3, u = (axis + 1) % 3, v = (axis + 2) % 3;
    const first = signs[group[0]! / 9]!;
    group.sort(order);
    for (let pass = 0; pass < 2; pass++) {
      const sign = pass ? -first : first;
      for (let k = sign > 0 ? 0 : group.length - 1; k >= 0 && k < group.length; k += sign) {
        const i = group[k]!;
        if (signs[i / 9] !== sign) continue;
        const offset = offsets[i / 9]!;
        let layer = 0;
        for (let j = k - sign; j >= 0 && j < group.length; j -= sign) {
          const h = group[j]!;
          if (Math.abs(offset - offsets[h / 9]!) > CLEARANCE * QUANTIZE) break;
          if (!pass && signs[h / 9] !== sign) continue;
          if (depth[h / 3]! < layer || separated(p, i, h, u, v) || separated(p, h, i, u, v)) continue;
          layer = depth[h / 3]! + 1;
        }
        // The other winding was already visited. A co-located back face
        // may be on either side of this one in the sorted array.
        if (pass) for (let j = k + sign; j >= 0 && j < group.length; j += sign) {
          const h = group[j]!;
          if (Math.abs(offset - offsets[h / 9]!) > CLEARANCE * QUANTIZE) break;
          if (signs[h / 9] === sign || depth[h / 3]! < layer || separated(p, i, h, u, v) || separated(p, h, i, u, v)) continue;
          layer = depth[h / 3]! + 1;
        }
        if (layer) depth.fill(layer, i / 3, i / 3 + 3);
      }
    }
  }
  return depth;
}

/**
 * Separate each layer by at least eight steps of a 24-bit depth buffer. The
 * second term covers rasterisation of sloping faces on a subpixel grid. With
 * perspective the rounding error in view space grows with distance.
 * Only z changes. Both passes of a placement ghost need the same adjustment.
 * Other models using these materials have no bDepth attribute (zero).
 */
export function patchFaceDepth(shader: { vertexShader: string }): void {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float bDepth;');
  shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', /* glsl */ `
#include <project_vertex>
gl_Position.z -= bDepth * max( gl_Position.w / 1048576.0, -0.00015 * projectionMatrix[3].z );
`);
}
