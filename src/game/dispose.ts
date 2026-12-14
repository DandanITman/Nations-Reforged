// Free the GPU side of a scene: every geometry, material and texture still attached to it. Render
// modules dispose what they own; this sweep catches the rest (modules without a dispose, shared
// materials) before the WebGL context is dropped.

import * as THREE from 'three';

function disposeTextures(material: THREE.Material, seen: Set<object>): void {
  const record = material as unknown as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    const v = record[key];
    if (v instanceof THREE.Texture && !seen.has(v)) {
      seen.add(v);
      v.dispose();
    }
  }
  const uniforms = (material as Partial<THREE.ShaderMaterial>).uniforms;
  if (uniforms !== undefined) {
    for (const key of Object.keys(uniforms)) {
      const v = uniforms[key]?.value as unknown;
      if (v instanceof THREE.Texture && !seen.has(v)) {
        seen.add(v);
        v.dispose();
      }
    }
  }
}

function disposeMaterial(m: THREE.Material, seen: Set<object>): void {
  if (seen.has(m)) return;
  seen.add(m);
  disposeTextures(m, seen);
  m.dispose();
}

/** Dispose everything drawable in `scene`, then empty it. */
export function disposeScene(scene: THREE.Scene): void {
  const seen = new Set<object>();
  scene.traverse((o) => {
    const obj = o as THREE.Object3D & { geometry?: unknown; material?: unknown };
    const g = obj.geometry;
    if (g instanceof THREE.BufferGeometry && !seen.has(g)) {
      seen.add(g);
      g.dispose();
    }
    const mat = obj.material;
    if (Array.isArray(mat)) {
      for (const m of mat) if (m instanceof THREE.Material) disposeMaterial(m, seen);
    } else if (mat instanceof THREE.Material) {
      disposeMaterial(mat, seen);
    }
    if (o instanceof THREE.InstancedMesh) o.dispose();
    const shadow = (o as { shadow?: unknown }).shadow;
    if (shadow instanceof THREE.LightShadow && shadow.map !== null) {
      shadow.map.dispose();
      shadow.map = null;
    }
  });
  const bg = scene.background;
  if (bg instanceof THREE.Texture) bg.dispose();
  scene.clear();
}
