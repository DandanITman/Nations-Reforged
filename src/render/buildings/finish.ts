import * as THREE from 'three';

/**
 * Bake short-range shadows once, in model space. A small height field of roof,
 * ledge and courtyard faces lets trim under an eave read even without dynamic
 * shadows. Fixed colours only, so cloth, player marks and growth stay intact.
 */
const SIDE = 48;
const heights = new Float32Array(SIDE * SIDE);

export function shadeArchitecture(g: THREE.BufferGeometry): void {
  const p = g.getAttribute('position').array;
  const n = g.getAttribute('normal').array;
  const col = g.getAttribute('color').array;
  const info = g.getAttribute('bInfo').array;
  const bounds = g.boundingBox!;
  const span = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z);
  if (!span) return;
  const k = (SIDE - 4) / span;
  const ox = 2 - bounds.min.x * k;
  const oz = 2 - bounds.min.z * k;
  heights.fill(0);
  for (let i = 0; i < p.length; i += 9) {
    if (n[i + 1]! < 0.2 || info[i + 1]! > 0 || info[i]! !== 0) continue;
    const ax = p[i]! * k + ox, az = p[i + 2]! * k + oz;
    const bx = p[i + 3]! * k + ox, bz = p[i + 5]! * k + oz;
    const cx = p[i + 6]! * k + ox, cz = p[i + 8]! * k + oz;
    const ux = bx - ax, uz = bz - az, vx = cx - ax, vz = cz - az;
    const det = ux * vz - uz * vx;
    if (Math.abs(det) < 0.4) continue;
    const y = p[i + 1]!, dy1 = p[i + 4]! - y, dy2 = p[i + 7]! - y;
    const x1 = Math.max(ax, bx, cx), z1 = Math.max(az, bz, cz);
    for (let z = Math.ceil(Math.min(az, bz, cz)); z <= z1; z++) {
      for (let x = Math.ceil(Math.min(ax, bx, cx)); x <= x1; x++) {
        const u = ((x - ax) * vz - (z - az) * vx) / det;
        const v = ((z - az) * ux - (x - ax) * uz) / det;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const j = z * SIDE + x;
        heights[j] = Math.max(heights[j]!, y + u * dy1 + v * dy2);
      }
    }
  }
  for (let i = 0; i < p.length; i += 3) {
    if (info[i] !== 0 || info[i + 1]! > 1) continue;
    const y = p[i + 1]!;
    const j = Math.round(p[i]! * k + ox) + SIDE * Math.round(p[i + 2]! * k + oz);
    // Ignore the roof's own pitch. A deeper step hides more of the sky.
    const h = y + 0.19 + 0.4 / k;
    const shade = Math.min(1, Math.max(0, heights[j - 1]! - h)) +
      Math.min(1, Math.max(0, heights[j + 1]! - h)) +
      Math.min(1, Math.max(0, heights[j - SIDE]! - h)) +
      Math.min(1, Math.max(0, heights[j + SIDE]! - h));
    const lift = Math.max(0, Math.min(y * 0.65, 1));
    const light = (0.82 + 0.22 * lift + 0.06 * n[i + 1]!) * (1 - 0.09 * shade);
    col[i] = col[i]! * light;
    col[i + 1] = col[i + 1]! * light;
    col[i + 2] = col[i + 2]! * (light + 0.014 * shade);
  }
}

/**
 * Mesher emits adjacent triangles for a quad, in either winding. At the
 * first instanced upload, reuse the two seam vertices if their attributes
 * agree exactly. Bent panels and hard edges keep their separate normals.
 * Raw, unbatched models stay in triangle order for tools and placement.
 */
export function indexBuildingFaces(g: THREE.BufferGeometry): void {
  if (g.index || !g.name.startsWith('building:')) return;
  const attrs = ['position', 'normal', 'color', 'bInfo'];
  const depth = g.getAttribute('bDepth')?.array as Uint8Array | undefined;
  const data = attrs.map(key => g.getAttribute(key).array as Float32Array);
  const vertices = data[0]!.length / 3;
  const indices = vertices < 65536 ? new Uint16Array(vertices) : new Uint32Array(vertices);
  const same = (a: number, b: number): boolean => {
    if (depth && depth[a / 3] !== depth[b / 3]) return false;
    for (let k = 0; k < data.length; k++) {
      const arr = data[k]!;
      if (arr[a] !== arr[b] || arr[a + 1] !== arr[b + 1] || arr[a + 2] !== arr[b + 2]) return false;
    }
    return true;
  };
  let count = 0;
  for (let i = 0; i < vertices; i += 3) {
    // The last triangle may already reference a shared vertex.
    const a = i > 0 ? indices[i - 3]! : -1;
    let diagonal = -1;
    if (a >= 0 && same(3 * i, 3 * a)) {
      if (same(3 * (i + 1), 3 * indices[i - 1]!)) diagonal = 1;
      else if (same(3 * (i + 2), 3 * indices[i - 2]!)) diagonal = 2;
    }
    for (let j = 0; j < 3; j++) {
      if (diagonal >= 0 && (j === 0 || j === diagonal)) {
        indices[i + j] = j === 0 ? a : indices[i - j]!;
        continue;
      }
      const to = count * 3, from = (i + j) * 3;
      indices[i + j] = count++;
      if (to === from) continue;
      if (depth) depth[to / 3] = depth[i + j]!;
      for (let k = 0; k < data.length; k++) {
        const arr = data[k]!;
        arr[to] = arr[from]!;
        arr[to + 1] = arr[from + 1]!;
        arr[to + 2] = arr[from + 2]!;
      }
    }
  }
  if (count === vertices) return;
  // The same geometry may already have been drawn by a placement ghost.
  g.dispose();
  for (let k = 0; k < attrs.length; k++)
    g.setAttribute(attrs[k]!, new THREE.BufferAttribute(data[k]!.slice(0, 3 * count), 3));
  if (depth) g.setAttribute('bDepth', new THREE.BufferAttribute(depth.slice(0, count), 1));
  g.setIndex(new THREE.BufferAttribute(indices, 1));
}
