// Low poly meshes for siege projectiles and rolling traps (docs/TECH.md section 23.4): a clay fire pot,
// a rough boulder, a log with pale cut ends and a sling stone. Unit sized; instances scale them.
// Flat shaded with vertex colours, so one material draws each set.

import * as THREE from 'three';
import { idHash } from './math';

/** Paint every vertex of a non-indexed geometry, per triangle, from `paint(normal, centre)`. */
function paintFaces(
  geo: THREE.BufferGeometry,
  paint: (nx: number, ny: number, nz: number, cx: number, cy: number, cz: number, face: number, out: THREE.Color) => void,
): THREE.BufferGeometry {
  const g = geo.index !== null ? geo.toNonIndexed() : geo;
  const pos = g.getAttribute('position');
  const n = pos.count;
  const col = new Float32Array(n * 3);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const color = new THREE.Color();
  for (let f = 0; f + 2 < n; f += 3) {
    a.fromBufferAttribute(pos, f);
    b.fromBufferAttribute(pos, f + 1);
    c.fromBufferAttribute(pos, f + 2);
    e1.subVectors(b, a);
    e2.subVectors(c, a);
    e1.cross(e2).normalize();
    paint(e1.x, e1.y, e1.z, (a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3, f / 3, color);
    for (let k = 0; k < 3; k++) {
      col[(f + k) * 3] = color.r;
      col[(f + k) * 3 + 1] = color.g;
      col[(f + k) * 3 + 2] = color.b;
    }
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** A round clay pot about 1 unit tall with a rag-stopped neck. Its centre is at the origin. */
export function potGeometry(): THREE.BufferGeometry {
  const profile = [
    new THREE.Vector2(0.001, -0.5),
    new THREE.Vector2(0.3, -0.46),
    new THREE.Vector2(0.48, -0.24),
    new THREE.Vector2(0.5, 0.02),
    new THREE.Vector2(0.38, 0.28),
    new THREE.Vector2(0.2, 0.38),
    new THREE.Vector2(0.24, 0.46),
    new THREE.Vector2(0.001, 0.5),
  ];
  const lathe = new THREE.LatheGeometry(profile, 7);
  const g = paintFaces(lathe, (_nx, _ny, _nz, _cx, cy, _cz, face, out) => {
    if (cy > 0.33) out.setRGB(0.05, 0.035, 0.02);
    else out.setRGB(0.48 + 0.06 * idHash(face, 1), 0.17, 0.07);
  });
  if (g !== lathe) lathe.dispose();
  return g;
}

/** A rough boulder of radius about 1: a jittered icosahedron, grey with a hint of brown. */
export function rockGeometry(): THREE.BufferGeometry {
  const ico = new THREE.IcosahedronGeometry(1, 1);
  const pos = ico.getAttribute('position');
  // Jitter by position so shared corners move together and the faces stay closed.
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = Math.round(x * 97) * 7919 + Math.round(y * 89) * 104729 + Math.round(z * 83);
    const k = 0.82 + 0.3 * idHash(key, 3);
    pos.setXYZ(i, x * k, y * k * 0.9, z * k);
  }
  const g = paintFaces(ico, (_nx, ny, _nz, _cx, _cy, _cz, face, out) => {
    const v = 0.27 + 0.09 * idHash(face, 5) + 0.04 * ny;
    out.setRGB(v * 1.04, v, v * 0.92);
  });
  // A polyhedron is already non-indexed: then paintFaces painted it in place and it is the result.
  if (g !== ico) ico.dispose();
  return g;
}

/** A log 1 unit long along local x, radius 1: brown bark and pale cut ends. */
export function logGeometry(): THREE.BufferGeometry {
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 7, 1).rotateZ(Math.PI / 2);
  const g = paintFaces(cyl, (nx, _ny, _nz, _cx, _cy, _cz, face, out) => {
    if (Math.abs(nx) > 0.9) out.setRGB(0.55, 0.38, 0.18);
    else {
      const v = 0.9 + 0.2 * idHash(face, 7);
      out.setRGB(0.12 * v, 0.07 * v, 0.035 * v);
    }
  });
  if (g !== cyl) cyl.dispose();
  return g;
}

/** A small round stone of radius 1 (sling shot). */
export function slingStoneGeometry(): THREE.BufferGeometry {
  return new THREE.IcosahedronGeometry(1, 0);
}

/** Flat shaded vertex-coloured material for pots, rocks and logs. */
export function siegeMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.88, metalness: 0 });
}

/** Dark sling stone material. */
export function slingMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: 0x3b3833, flatShading: true, roughness: 0.8, metalness: 0 });
}
