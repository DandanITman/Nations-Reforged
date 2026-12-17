import { describe, expect, it } from 'vitest';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { RANGED } from '../../src/data/weapons';
import { buildModel } from '../../src/render/buildings/models';
import { publishShownBuildings } from '../../src/render/buildings/looks';
import { buildPieceModel, Variant } from '../../src/render/forts/models';
import { newPlacement, placePiece } from '../../src/render/forts/layout';
import { structureArrowPose, structureArrowRelease, updateStructureArrows, type ArrowPose } from '../../src/render/effects/structureArrows';
import { launchFrom } from '../../src/sim/combat/projectiles';
import { combatStateOf } from '../../src/sim/combat/state';
import { GRAVITY } from '../../src/sim/combat/constants';
import { addBuilding } from '../sim/fortsHelpers';
import { flatWorld } from '../sim/combatHelpers';

const nations = ['japan', 'egypt', 'england', 'rome'] as const;
const pose = (): ArrowPose => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });

describe('fort firing openings', () => {
  it('provides model-authored openings for every nation and era, including sheltered citizens at depots', () => {
    for (const nation of nations) for (const era of [1, 2, 3, 4]) {
      for (const type of ['tower', 'watch_fort', 'border_fort', 'river_fort', 'siege_fort', 'supply_fort', 'royal_keep'] as const) {
        const model = type === 'tower' ? buildPieceModel(type, nation, era, 0, Variant.Whole) : buildModel(type, nation, era);
        try {
          const ports = model.arrowPorts;
          expect(ports.length, `${nation} ${type} ${era}`).toBeGreaterThanOrEqual(20);
          expect(ports.every(Number.isFinite)).toBe(true);
          for (let i = 0; i < ports.length; i += 5) expect(Math.hypot(ports[i + 3]!, ports[i + 4]!)).toBeCloseTo(1);
        } finally { model.geometry.dispose(); }
      }
    }
  });

  it.each([
    ['border_fort', nations],
    ['castra', ['haudenosaunee']],
  ] as const)('uses clear openings on the near side of a rotated %s, with the release effect following the arrow', (type, owners) => {
    const world = flatWorld(33);
    const b = addBuilding(world, type, 0, -1, 100, 100);
    b.rot = Math.PI / 3;
    const cs = combatStateOf(world);
    const material = new MeshBasicMaterial({ side: DoubleSide });
    for (const nation of owners) {
      const model = buildModel(type, nation, 2);
      const mesh = new Mesh(model.geometry, material);
      mesh.rotation.y = b.rot;
      mesh.position.set(b.x, 3, b.z);
      mesh.updateMatrixWorld();
      publishShownBuildings(world, () => ({ model, era: 2, y: 3, gx: 0, gz: 0, progress: 1 }), true);
      for (let i = 0; i < 8; i++) {
        const angle = b.rot + i * Math.PI / 4;
        const tx = b.x + 30 * Math.sin(angle), tz = b.z + 30 * Math.cos(angle);
        const f = launchFrom(world, cs, 'arrow', RANGED.tower_bow, 0, -1, null, b.id, b.x, 11, b.z, tx, 4, tz, 0.55, null, null, 'miss');
        updateStructureArrows(world);
        const origin = structureArrowRelease(world, f.proj.id)!;
        const out = pose();
        expect(structureArrowPose(f.proj, 1, out)).toBe(true);
        const direction = new Vector3(out.vx, out.vy, out.vz).normalize();
        const from = new Vector3(origin.x, origin.y, origin.z);
        expect((origin.x - b.x) * Math.sin(angle) + (origin.z - b.z) * Math.cos(angle)).toBeGreaterThan(3);
        expect(new Raycaster(from, direction, 0, 1.5).intersectObject(mesh), `${nation} angle ${i}`).toHaveLength(0);
        expect(origin.dirX).toBeCloseTo(out.vx / Math.hypot(out.vx, out.vz));
        expect(origin.dirZ).toBeCloseTo(out.vz / Math.hypot(out.vx, out.vz));
      }
      model.geometry.dispose();
    }
    material.dispose();
  });

  it('starts at the facing slit on a rotated, scaled tower and preserves the impact and simulation', () => {
    const world = flatWorld(18);
    const b = addBuilding(world, 'tower', 0, -1, 100, 100);
    const model = buildPieceModel('tower', 'england', 2, 0, Variant.Whole);
    const mat = new Float32Array(16);
    placePiece(mat, 0, world.map, b.x, b.z, Math.PI / 2, { len: model.len, dep: model.dep, hgt: model.hgt }, 8, 5, 14, false, 0, newPlacement());
    publishShownBuildings(world, (id) => id === b.id ? { model, mat, nl: model.len, nd: model.dep, nh: model.hgt, era: 2, progress: 1 } : undefined, true);
    const cs = combatStateOf(world);
    const f = launchFrom(world, cs, 'arrow', RANGED.tower_bow, 0, -1, null, b.id, 100, 18, 100, 138, 1, 100, 1, null, null, 'miss');
    const before = JSON.stringify(f);
    const rngBefore = world.rng.state;
    updateStructureArrows(world);
    const release = structureArrowRelease(world, f.proj.id)!;
    expect(release).toBeDefined();
    expect(release.x).toBeGreaterThan(b.x + 2);
    expect(release.z).toBeCloseTo(b.z);
    expect(release.y).toBeLessThan(18);
    expect(JSON.stringify(f)).toBe(before);
    expect(world.rng.state).toBe(rngBefore);
    const out = pose();
    expect(structureArrowPose(f.proj, 1, out)).toBe(true);
    expect(out.x).toBeCloseTo(release.x);
    expect(out.y).toBeCloseTo(release.y);
    expect(out.z).toBeCloseTo(release.z);
    f.t = 0.5;
    structureArrowPose(f.proj, 1, out);
    expect(out.x).toBeCloseTo((release.x + 138) / 2);
    expect(out.y).toBeCloseTo((release.y + 1) / 2 + GRAVITY / 8);
    f.t = 1;
    structureArrowPose(f.proj, 1, out);
    expect(out.x).toBeCloseTo(138);
    expect(out.y).toBeCloseTo(1);
    expect(out.z).toBeCloseTo(100);
    model.geometry.dispose();
  });

  it('uses the displayed fort model and its raised foundation, and leaves unit arrows unchanged', () => {
    const world = flatWorld(19);
    const b = addBuilding(world, 'watch_fort', 0, -1, 100, 100);
    b.rot = Math.PI;
    const model = buildModel('watch_fort', 'egypt', 1);
    publishShownBuildings(world, (id) => id === b.id ? { model, era: 1, y: 7, gx: 0, gz: 0, progress: 1 } : undefined, true);
    const cs = combatStateOf(world);
    const f = launchFrom(world, cs, 'arrow', RANGED.tower_bow, 0, -1, null, b.id, 100, 18, 100, 100, 1, 62, 1, null, null, 'miss');
    const unit = launchFrom(world, cs, 'arrow', RANGED.tower_bow, 0, 7, null, -1, 100, 2, 100, 100, 1, 62, 1, null, null, 'miss');
    updateStructureArrows(world);
    const origin = structureArrowRelease(world, f.proj.id)!;
    expect(origin.z).toBeLessThan(100);
    expect(origin.x).toBeCloseTo(100);
    expect(origin.y).toBeCloseTo(7 + model.arrowPorts[1]!);
    expect(structureArrowPose(unit.proj, 1, pose())).toBe(false);
    model.geometry.dispose();
  });
});
