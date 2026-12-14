import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ShadowCadence } from '../../src/render/Renderer';
import { buildVisual } from '../../src/render/units/build';
import { VISUALS } from '../../src/render/units/visuals';
import { VisualBatch } from '../../src/render/units/VisualBatch';
import { RigidBatch } from '../../src/render/units/mount/rigidBatch';
import { StrategicBlocks } from '../../src/render/buildings/Blocks';
import { carryFor } from '../../src/render/units/anim/carry';
import { BONES_SIZE } from '../../src/render/units/rig';

describe('army render distance', () => {
  it('crossfades units, mounts and map blocks without invalidating their shader programs', () => {
    const scene = new THREE.Scene();
    const def = VISUALS.jp_samurai;
    const infantry = new VisualBatch(scene, 'jp_samurai', buildVisual(def), carryFor(def.weapon, def.shield), 1);
    const mount = new RigidBatch(scene, 'mount', new THREE.BoxGeometry(), 2, 1);
    const blocks = new StrategicBlocks(scene);
    blocks.add(0, 0, 0, 1, 0, 8, 4, 6, 1, 0, 0);
    const materials = [infantry, mount, blocks].map(b => b.mesh.material as THREE.Material);
    const versions = materials.map(m => m.version);
    for (const opacity of [1, 0.6, 0.2, 1, 0.5, 1]) {
      infantry.setOpacity(opacity);
      mount.setOpacity(opacity);
      blocks.end(opacity);
      for (const m of materials) {
        expect(m.opacity).toBe(opacity);
        expect(m.transparent).toBe(opacity < 1);
        expect(m.blending).toBe(opacity < 1 ? THREE.NormalBlending : THREE.NoBlending);
        expect(m.depthWrite).toBe(true);
      }
      expect(infantry.mesh.castShadow).toBe(opacity > 0.35);
      expect(mount.mesh.castShadow).toBe(infantry.mesh.castShadow);
      expect(materials.map(m => m.version)).toEqual(versions);
    }
    for (const batch of [infantry, mount, blocks]) batch.dispose();
  });

  it('retains the skeleton, team paint and tools of every visual and shares only matching face vertices', () => {
    let reduced = 0;
    let total = 0;
    let unique = 0;
    for (const [id, def] of Object.entries(VISUALS)) {
      const { geometry, detail } = buildVisual(def);
      const rw = geometry.getAttribute('rwPart');
      const ids = new Set<number>();
      const coarse = new Set<number>();
      let colour = false;
      let farPaint = false;
      const refs = new Set<number>();
      for (let i = 0; i < detail.indices.length; i++) {
        const ix = detail.indices[i]!;
        if (ix >= rw.count) throw new Error('bad index ' + id);
        refs.add(ix);
        ids.add(rw.getX(ix));
        if (rw.getY(ix) === 1) colour = true;
        if (i < detail.far) {
          coarse.add(rw.getX(ix));
          if (rw.getY(ix) === 1) farPaint = true;
        }
      }
      expect([...coarse].sort(), id).toEqual([...ids].sort());
      expect(farPaint, id).toBe(colour);
      expect(detail.far, id).toBeGreaterThan(0);
      expect(detail.far, id).toBeLessThanOrEqual(detail.mid);
      expect(detail.indices.length, id).toBe(rw.count);
      reduced += detail.far;
      unique += refs.size;
      total += rw.count;
      geometry.dispose();
    }
    console.log('Army detail, far / full, unique indices', reduced, total, unique);
    expect(reduced).toBeLessThan(total * 0.85);
    expect(unique).toBeLessThan(total * 0.95);
  });

  it('uses the nearest soldier and restores close detail without an extra draw or a material change', () => {
    const def = VISUALS.jp_samurai;
    const built = buildVisual(def);
    const batch = new VisualBatch(new THREE.Scene(), 'jp_samurai', built, carryFor(def.weapon, def.shield), 10);
    const bones = new Float32Array(BONES_SIZE);
    const write = (...distances: number[]) => {
      batch.count = 0;
      for (const d of distances) batch.write(batch.count++, bones, 0, 0, d, 1, 0, 1, 1, 1, 1, 0, d * d);
      batch.commit();
      return batch.mesh.geometry.drawRange.count;
    };
    const full = built.triangles * 3;
    expect(write(180, 20)).toBe(full);
    expect(write(20, 180)).toBe(full);
    expect(write(180, 120)).toBeLessThan(full);
    expect(write(100)).toBe(built.detail.far);
    expect(write(76)).toBe(built.detail.mid);
    expect(write(35)).toBe(full);
    expect(batch.mesh.count).toBe(1);
    batch.dispose();
  });
});

describe('shadow refresh', () => {
  it('reuses distant shadows between frames and refreshes on a jump, zoom, map reset or close view', () => {
    const s = new ShadowCadence();
    const target = new THREE.Vector3();
    const step = (dist = 140, half = 180, enabled = true, missing = false) => s.refresh(1 / 60, dist, half, target, enabled, missing);
    expect([step(), step(), step(), step()]).toEqual([true, false, false, true]);
    target.x += 80;
    expect(step()).toBe(true);
    expect(step(140, 220)).toBe(true);
    expect(step(140, 220, false)).toBe(false);
    expect(step(140, 220)).toBe(true);
    expect(step(140, 220, true, true)).toBe(true);
    expect([step(30), step(30)]).toEqual([true, true]);
  });
});
