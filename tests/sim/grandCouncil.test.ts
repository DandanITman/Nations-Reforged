import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import type { NationId } from '../../src/data/nations';
import { COUNCIL } from '../../src/data/signatures';
import { getUnitType } from '../../src/data/units';
import { newBlackboard } from '../../src/sim/ai/blackboard';
import { EconCtx } from '../../src/sim/ai/economy/ctx';
import { Builder } from '../../src/sim/ai/economy/spots';
import { checkPlacement } from '../../src/sim/cities';
import { structureShots } from '../../src/sim/combat/structureFire';
import { placeBuilding } from '../../src/sim/economy/construction';
import { transferBuilding } from '../../src/sim/economy/ownership';
import { refreshPlayer } from '../../src/sim/economy/players';
import { econOf } from '../../src/sim/economy/state';
import { fellTree, plantTrees, stepTrees, treesOf } from '../../src/sim/economy/trees';
import { forestPlan, FOREST_GROWTH } from '../../src/sim/nations/woodland';
import { stepSignatures } from '../../src/sim/signature';
import { isStructure, razeBuilding } from '../../src/sim/structures';
import { World } from '../../src/sim/World';
import { ofKind, run } from './combatHelpers';
import { addBuilding, addCity, flat, FORT_PLAYERS } from './fortsHelpers';

const spot = { x: 101, z: 131 };
function setup(nation: NationId = 'haudenosaunee') {
  const w = new World(flat(), { seed: 3, players: [{ ...FORT_PLAYERS[0]!, nation }, FORT_PLAYERS[1]!] });
  const city = addCity(w, 0, 100, 100, 0, false);
  const ps = w.player(0);
  ps.age = 3;
  refreshPlayer(w, 0);
  const check = () => checkPlacement(w, 0, 'castra', spot.x, spot.z, 0);
  const plant = () => {
    const plan = forestPlan(w, 0, spot);
    if (typeof plan === 'string') throw new Error(plan);
    plantTrees(w, plan, FOREST_GROWTH);
  };
  const mature = () => {
    w.time += FOREST_GROWTH;
    stepTrees(w);
  };
  return { w, ps, city, check, plant, mature };
}

describe('Grand Council', () => {
  it('only counts standing trees outside the building footprint and accepts a newly planted grove', () => {
    const { w, check, plant, mature } = setup();
    expect(check().reason).toContain('0/8 mature trees');
    plant();
    expect(check().ok).toBe(false);
    mature();
    expect(check().ok).toBe(true);
    const trees = treesOf(w);
    for (let i = 7; i < trees.n; i++) fellTree(w, trees, i);
    w.map.trees.push({ ...spot, kind: 1, scale: 1, rot: 0 });
    expect(check().reason).toContain('7/8 mature trees');
  });

  it.each(['rome', 'mexica', 'inca'] as const)('does not change the %s signature that shares the building type', nation => {
    const { w, city, check } = setup(nation);
    expect(check().ok).toBe(true);
    const b = addBuilding(w, 'castra', 0, city.id, spot.x, spot.z);
    expect(isStructure(b)).toBe(false);
    expect(structureShots(w, b)).toBe(0);
    expect(b.council).toBeUndefined();
  });

  it('lets the AI find a clearing and see new forests after a search on bare ground', () => {
    const { w, city, plant, mature } = setup();
    const ctx = new EconCtx(w, 0, PERSONALITY.haudenosaunee, DIFFICULTY.expert, new Rng(5), newBlackboard());
    ctx.begin(1);
    const builder = new Builder();
    const cv = ctx.view.cityOf(city.id)!;
    builder.begin(ctx);
    expect(builder.forest(ctx, cv)).toBeNull();
    plant();
    mature();
    w.time += 60;
    for (const type of ['woodcutter', 'castra'] as const) {
      let chosen = null;
      for (let i = 0; i < 30 && !chosen; i++) {
        builder.begin(ctx);
        chosen = type === 'woodcutter' ? builder.forest(ctx, cv) : builder.ring(ctx, cv, type, null);
      }
      expect(chosen).not.toBeNull();
      expect(builder.confirm(ctx, type, chosen!, null)).toBe(true);
    }
  });

  it('defends itself with tower bows, loses firepower when damaged and stops on capture', () => {
    const { w, city, plant, mature } = setup();
    plant();
    mature();
    const b = placeBuilding(w, 0, 'castra', spot.x, spot.z, 0, city.id, true);
    expect(isStructure(b)).toBe(true);
    expect(structureShots(w, b)).toBe(4);
    const foe = w.spawnSquad(1, 'en_fyrd_spear', { x: 101, z: 161 }, Math.PI);
    w.issue({ kind: 'setStance', squadIds: [foe.id], stance: 'holdFire' });
    expect(ofKind(run(w, 7), 'structureShot').filter(e => e.building === b.id).length).toBeGreaterThan(2);
    b.integrity = b.maxIntegrity / 2;
    expect(structureShots(w, b)).toBe(2);
    transferBuilding(w, b, 1);
    expect(structureShots(w, b)).toBe(0);
    expect(b.council).toBeUndefined();
  });

  it('reserves paid queues, respects population, uses the rally and only replaces lost free squads', () => {
    const { w, city, ps, plant, mature } = setup();
    plant();
    mature();
    const b = placeBuilding(w, 0, 'castra', spot.x, spot.z, 0, city.id, true);
    b.rally = { x: 101, z: 190 };
    const guards = b.council!.wardens;
    const step = (seconds: number) => {
      w.time += seconds;
      stepSignatures(w, seconds);
    };
    const pop = getUnitType('ha_elite').pop;
    const pe = econOf(w).players[0]!;
    const before = { ...ps.resources };
    step(1);
    step(COUNCIL.interval - 1);
    expect(guards).toHaveLength(0);
    ps.popCap = 0;
    step(1);
    expect(guards).toHaveLength(0);
    ps.popCap = pop;
    pe.queuedPop = 1;
    step(1);
    expect(guards).toHaveLength(0);
    pe.queuedPop = 0;
    step(1);
    const first = w.getSquad(guards[0]!)!;
    expect(first.type.id).toBe('ha_elite');
    expect(first.order).toMatchObject({ kind: 'move', target: { z: 190 } });
    expect(ps.pop).toBe(pop);
    expect(ps.resources).toEqual(before);
    ps.popCap = 100;
    step(COUNCIL.interval);
    step(COUNCIL.interval);
    expect(guards).toHaveLength(2);
    expect(ps.stats.trained).toBe(2);
    first.destroyed = true;
    step(1);
    expect(guards).toHaveLength(1);
    const trees = treesOf(w);
    for (let i = 3; i < trees.n; i++) fellTree(w, trees, i);
    step(COUNCIL.interval);
    expect(guards).toHaveLength(1);
    w.map.trees.push({ x: 117, z: 134, kind: 1, scale: 1, rot: 0 });
    step(1);
    expect(guards).toHaveLength(2);
    expect(ps.stats.trained).toBe(3);
    razeBuilding(w, b);
    step(COUNCIL.interval);
    expect(ps.stats.trained).toBe(3);
  });
});
