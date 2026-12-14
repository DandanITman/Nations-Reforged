// Leafy bushes of play-test round 14 (src/render/world/bushes.ts): a low round shrub of leaf cards from the
// trees' foliage atlas, within a triangle budget, drawn as one instanced mesh of the ground cover with its
// own cut-out leaf material that casts shadows, coloured by the map's biome (the Desert's dry scrub too).

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { groundUniformsFor } from '../../src/render/fog/groundShader';
import { bushGeometry, makeBushDepthMaterial, makeBushMaterial } from '../../src/render/world/bushes';
import { BARK_U, BARK_V } from '../../src/render/world/foliage';
import { GroundCover } from '../../src/render/world/groundCover';
import { biomeOf, COVER, lin, type RGB } from '../../src/render/world/palette';
import type { MapKind } from '../../src/data/maps';
import { flatMap } from '../sim/helpers';

/** Most triangles one bush may have (the old faceted bush had 60): bushes are numerous. */
const BUSH_TRIANGLES = 96;

function cover(kind: MapKind): GroundCover {
  const map = flatMap(200);
  map.seed = 1337;
  map.kind = kind;
  return new GroundCover(map, null, { value: 0 }, groundUniformsFor(new THREE.Scene()));
}

function camera(x: number, z: number, dist: number): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(50, 1, 0.5, 2000);
  cam.position.set(x, dist * 0.8, z + dist * 0.6);
  cam.lookAt(x, 0, z);
  cam.updateMatrixWorld();
  return cam;
}

const meshes = (c: GroundCover): THREE.InstancedMesh[] => c.group.children as THREE.InstancedMesh[];

describe('leafy bushes', () => {
  it('builds a low round bush of leaf cards inside the leaf cells, within the triangle budget', () => {
    const g = bushGeometry(42);
    expect(g.index).not.toBeNull();
    expect(g.index!.count / 3).toBeLessThanOrEqual(BUSH_TRIANGLES);
    for (const a of ['position', 'normal', 'color', 'uv']) expect(g.getAttribute(a), a).toBeDefined();
    // The shader sways by height and every vertex takes the instance colour: no tree attributes.
    expect(g.getAttribute('aSway')).toBeUndefined();
    expect(g.getAttribute('aLeaf')).toBeUndefined();
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      expect(u >= 0 && u <= 1 && v >= 0 && v <= 1).toBe(true);
      // Leaves only, never the bark cell.
      expect(u >= BARK_U && v <= BARK_V).toBe(false);
    }
    g.computeBoundingBox();
    const b = g.boundingBox!;
    // Low and round: about 1.6 m wide and under 1.2 m tall at scale 1, rooted at the ground.
    expect(b.max.x - b.min.x).toBeGreaterThan(1.3);
    expect(b.max.x - b.min.x).toBeLessThan(2.2);
    expect(b.max.z - b.min.z).toBeGreaterThan(1.3);
    expect(b.max.y).toBeLessThan(1.2);
    expect(b.min.y).toBeGreaterThan(-0.5);
    // Leaf normals point out of the bush (up on top), and the shading is lighter on top than low down.
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const col = g.getAttribute('color');
    let topL = 0;
    let topN = 0;
    let lowL = 0;
    let lowN = 0;
    for (let i = 0; i < pos.count; i++) {
      expect(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i))).toBeCloseTo(1, 4);
      if (pos.getY(i) > 0.8) {
        expect(nor.getY(i)).toBeGreaterThan(0);
        topL += col.getY(i);
        topN++;
      } else if (pos.getY(i) < 0.25) {
        lowL += col.getY(i);
        lowN++;
      }
    }
    expect(topN).toBeGreaterThan(0);
    expect(lowN).toBeGreaterThan(0);
    expect(topL / topN).toBeGreaterThan(lowL / lowN);
    // Deterministic per seed.
    expect(Array.from(bushGeometry(42).getAttribute('position').array)).toEqual(Array.from(pos.array));
  });

  it('draws the bushes as one cut-out leaf mesh that casts shadows, the rest of the cover as before', () => {
    const c = cover('openPlains');
    c.view(camera(100, 100, 50));
    const list = meshes(c);
    // Still one mesh (one draw call) per cover kind.
    expect(list.map((m) => m.name)).toEqual(['cover-tufts', 'cover-clumps', 'cover-flowers', 'cover-bushes', 'cover-pebbles', 'cover-leaves']);
    const bush = list.find((m) => m.name === 'cover-bushes')!;
    expect(bush.count).toBeGreaterThan(20);
    expect(bush.geometry.index!.count / 3).toBeLessThanOrEqual(BUSH_TRIANGLES);
    const mat = bush.material as THREE.MeshLambertMaterial;
    expect(mat.alphaTest).toBeGreaterThan(0);
    expect(mat.side).toBe(THREE.DoubleSide);
    expect(bush.castShadow).toBe(true);
    expect(bush.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
    // The other kinds share the old vertex colour material and cast no shadow.
    const rest = list.filter((m) => m !== bush);
    for (const m of rest) {
      expect(m.material).toBe(rest[0]!.material);
      expect(m.castShadow).toBe(false);
    }
    expect(mat).not.toBe(rest[0]!.material);
    // Zoomed out: no bushes.
    c.view(camera(100, 100, 220));
    expect(bush.count).toBe(0);
    c.dispose();
  });

  it('colours bushes from the biome: green by default, dry scrub on the Desert', () => {
    const inRange = (kind: MapKind, palette: readonly RGB[]): void => {
      const c = cover(kind);
      c.view(camera(100, 100, 50));
      const bush = meshes(c).find((m) => m.name === 'cover-bushes')!;
      expect(bush.count).toBeGreaterThan(0);
      const col = new THREE.Color();
      for (let i = 0; i < bush.count; i++) {
        bush.getColorAt(i, col);
        // Some palette colour times a brightness of 0.85 to 1.12.
        const ok = palette.some((p) => [col.r / p[0], col.g / p[1], col.b / p[2]].every((k) => k > 0.84 && k < 1.13));
        expect(ok, `${kind} bush ${i}`).toBe(true);
      }
      c.dispose();
    };
    inRange('openPlains', COVER.bush);
    const look = biomeOf('desert').cover;
    if (look !== undefined) inRange('desert', look.bushes.map(lin));
  });

  it('patches every shader chunk it means to (the lambert and depth programs)', () => {
    const u = { uCoverTime: { value: 0 }, uCoverView: { value: new THREE.Vector4(0, 0, 125, 1) } };
    const mat = makeBushMaterial({ value: 0 }, groundUniformsFor(new THREE.Scene()), u, 0.7);
    const lambert = THREE.ShaderLib.lambert;
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: lambert.vertexShader, fragmentShader: lambert.fragmentShader } as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    // Window fade and wind, the leaf texture, crown normals, sun through the leaves, tint and fog.
    expect(shader.vertexShader).toContain('bsK');
    expect(shader.fragmentShader).not.toContain('#include <map_fragment>');
    for (const glsl of ['rowTreeCover', 'normal = normalize(vNormal)', 'trB', 'tintL', 'uFogTex']) expect(shader.fragmentShader, glsl).toContain(glsl);
    for (const k of ['uStrategic', 'uCoverTime', 'uCoverView', 'uTreeTex', 'uFogTex']) expect(shader.uniforms[k], k).toBeDefined();

    const depth = makeBushDepthMaterial(u, 0.7);
    const ds = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.depth.vertexShader, fragmentShader: THREE.ShaderLib.depth.fragmentShader } as THREE.WebGLProgramParametersWithUniforms;
    depth.onBeforeCompile(ds, {} as THREE.WebGLRenderer);
    expect(ds.vertexShader).toContain('bsK');
    expect(ds.fragmentShader).not.toContain('#include <map_fragment>');
    expect(ds.fragmentShader).toContain('rowTreeCover');
  });
});
