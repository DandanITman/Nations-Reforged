import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import { checkPlacement } from '../../src/sim/cities';
import { SQUARE_CIVIC, SQUARE_OUTSIDE } from '../../src/sim/cities/placement';
import { squareSite } from '../../src/sim/cities/squareBuild';
import { applyEconomyCommand } from '../../src/sim/economy';
import { finishBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { applyFortCommand, stepForts } from '../../src/sim/forts';
import { SIM_DT } from '../../src/sim/World';
import { addBuilding, addCity, flat, makeWorld, rich } from './fortsHelpers';

function setup(rot = 0) {
  const world = makeWorld(flat());
  const city = addCity(world, 1, 200, 200, rot);
  rich(world, 1, 5000);
  applyFortCommand(world, { kind: 'fortify', player: 1, city: city.id, layout: 'squareFort' });
  world.player(1).age = 3;
  const order = (building: BuildingTypeId) => ({
    kind: 'build' as const, building, autoCity: city.id, player: 1, squadIds: [], x: 1, z: 1, rot: 0,
  });
  return { world, city, order };
}

describe('Square Fort Town Hall construction', () => {
  it.each([0, Math.PI / 6])('places civic sites inside and other sites beyond the moat at %s radians', (rot) => {
    const { world, city, order } = setup(rot);
    for (const b of world.buildings) if (b.fort) finishBuilding(world, econOf(world), b);
    stepForts(world, SIM_DT);
    const gate = world.buildings.find(b => b.type === 'gate')!;
    for (const type of [...SQUARE_CIVIC, ...SQUARE_OUTSIDE]) {
      const s = squareSite(world, 1, city.id, type);
      expect(typeof s, type + ' ' + JSON.stringify(s)).toBe('object');
      applyEconomyCommand(world, order(type));
      const b = world.buildings.find(b => b.type === type)!;
      expect(b, type).toMatchObject({ city: city.id, state: 'site' });
      const dx = b.x - city.x, dz = b.z - city.z;
      const c = Math.cos(gate.rot), t = Math.sin(gate.rot);
      const edge = Math.max(Math.abs(dx * c - dz * t), Math.abs(dx * t + dz * c));
      if (SQUARE_CIVIC.includes(type)) expect(edge).toBeLessThan(20);
      else expect(edge).toBeGreaterThan(30);
    }
  });

  it('requires a valid owned hall, ignores arbitrary coordinates, uses local crews and prevents duplicates', () => {
    const { world, city, order } = setup();
    const ps = world.player(1);
    for (let i = 0; i < 3; i++) world.spawnSquad(1, 'en_citizen', { x: 191 + i, z: 210 }, 0);
    const before = { ...ps.resources };
    const manual = { ...order('market'), x: 240, z: 240, autoCity: undefined };
    expect(checkPlacement(world, 1, 'market', 240, 240, 0).reason).toContain('Town Hall');
    applyEconomyCommand(world, manual);
    applyEconomyCommand(world, { ...order('market'), autoCity: -1 });
    applyEconomyCommand(world, { ...order('market'), player: 0 });
    applyEconomyCommand(world, order('watch_fort'));
    applyEconomyCommand(world, { ...manual, building: 'drawbridge' });
    expect(world.buildings.some(b => b.type === 'drawbridge' && b.x === manual.x)).toBe(false);
    expect(ps.resources).toEqual(before);
    expect(world.buildings.some(b => b.type === 'market')).toBe(false);
    applyEconomyCommand(world, order('market'));
    applyEconomyCommand(world, order('market'));
    const markets = world.buildings.filter(b => b.type === 'market');
    expect(markets).toHaveLength(1);
    expect(markets[0]!.workers).toHaveLength(3);
    expect(ps.resources.timber).toBe(before.timber - BUILDINGS.market.cost.timber!);
    expect(markets[0]!.city).toBe(city.id);
  });

  it('keeps manually placed buildings out of the courtyard even when turned', () => {
    const { world, city } = setup(Math.PI / 6);
    for (const type of ['woodcutter', 'watch_fort', 'royal_keep'] as const) {
      expect(checkPlacement(world, 1, type, city.x + 10, city.z, 0).reason).toContain('beyond');
    }
    expect(checkPlacement(world, 1, 'woodcutter', city.x + 57, city.z, 0).reason).not.toContain('beyond');
  });

  it('declines a full courtyard without payment and allows manual construction in another city', () => {
    const { world, city, order } = setup();
    for (const dx of [-12, 0, 12]) for (const dz of [-12, 0, 12]) {
      if (dx || dz) addBuilding(world, 'barracks', 1, city.id, city.x + dx, city.z + dz);
    }
    const before = { ...world.player(1).resources };
    expect(squareSite(world, 1, city.id, 'market')).toMatch(/No room inside/);
    applyEconomyCommand(world, order('market'));
    expect(world.player(1).resources).toEqual(before);
    const second = addCity(world, 1, 60, 60);
    applyEconomyCommand(world, { ...order('market'), autoCity: undefined, x: second.x + 22, z: second.z });
    expect(world.buildings.find(b => b.type === 'market')?.city).toBe(second.id);
  });

  it('places the Town Hall farm shortcut beyond the future moat before towers are finished', () => {
    const { world, city } = setup();
    applyEconomyCommand(world, { kind: 'autoFarms', player: 1, city: city.id });
    const farm = world.buildings.find(b => b.type === 'farm')!;
    expect(Math.max(Math.abs(farm.x - city.x), Math.abs(farm.z - city.z))).toBeGreaterThan(30);
    expect(city.farmSlots.some(slot => slot.building === farm.id)).toBe(true);
  });
});
