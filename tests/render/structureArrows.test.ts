import { describe, expect, it } from 'vitest';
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
  it('provides model-authored openings for every nation and era of tower and watch fort', () => {
    for (const nation of nations) for (const era of [1, 2, 3, 4]) {
      const tower = buildPieceModel('tower', nation, era, 0, Variant.Whole);
      const watch = buildModel('watch_fort', nation, era);
      try {
        expect(tower.arrowPorts.length, `${nation} tower ${era}`).toBeGreaterThanOrEqual(20);
        expect(watch.arrowPorts.length, `${nation} watch fort ${era}`).toBeGreaterThanOrEqual(20);
        for (const ports of [tower.arrowPorts, watch.arrowPorts]) {
          expect(ports.every(Number.isFinite)).toBe(true);
          for (let i = 0; i < ports.length; i += 5) expect(Math.hypot(ports[i + 3]!, ports[i + 4]!)).toBeCloseTo(1);
        }
      } finally { tower.geometry.dispose(); watch.geometry.dispose(); }
    }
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
