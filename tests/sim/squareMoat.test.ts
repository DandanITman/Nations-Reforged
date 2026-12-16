import { describe, expect, it } from 'vitest';
import { DITCH, SQUARE_FORT } from '../../src/data/forts';
import { applyRebuild } from '../../src/sim/capture/rebuild';
import { applyEconomyCommand } from '../../src/sim/economy';
import { finishBuilding } from '../../src/sim/economy/construction';
import { transferBuilding } from '../../src/sim/economy/ownership';
import { econOf } from '../../src/sim/economy/state';
import { applyFortCommand, ditchFlooded, ditchOffer, hasDitch, moatLevel, moatOffer, stepForts } from '../../src/sim/forts';
import { freeDitch } from '../../src/sim/forts/ditch';
import { damageBuilding, isStructure, isTarget } from '../../src/sim/structures';
import { SIM_DT } from '../../src/sim/World';
import { addCity, flat, makeWorld, rich, shapedMap } from './fortsHelpers';

function square(rot = 0, map = flat()) {
  const world = makeWorld(map);
  const city = addCity(world, 1, 200, 200, rot);
  rich(world, 1, 0);
  Object.assign(world.player(1).resources, SQUARE_FORT.cost);
  applyFortCommand(world, { kind: 'fortify', player: 1, city: city.id, layout: 'squareFort' });
  const towers = world.buildings.filter((b) => b.type === 'tower');
  expect(towers).toHaveLength(4);
  return { world, city, towers };
}

describe('English Square Fort moat', () => {
  it.each([0, Math.PI / 6])('fills for free on the first tower, leaving the gates open (rotation %s)', (rot) => {
    const { world, city, towers } = square(rot);
    expect(world.player(1).age).toBeLessThan(DITCH.moatAge);
    const stock = { ...world.player(1).resources };
    expect(ditchOffer(world, city.id)).toBeNull();
    stepForts(world, SIM_DT);
    expect(hasDitch(world, city.id)).toBe(false);

    finishBuilding(world, econOf(world), towers[2]!);
    stepForts(world, SIM_DT);
    const moat = world.buildings.filter((b) => b.type === 'ditch');
    expect(moat.length).toBeGreaterThan(0);
    expect(moatLevel(world, city.id)).toBe(1);
    expect(moat.every((b) => b.state === 'done' && ditchFlooded(world, b))).toBe(true);
    expect(world.player(1).resources).toEqual(stock);
    const nav = world.map.nav;
    const wet = nav.speed.filter((_, i) => nav.hasDitch(i));
    expect(wet.length).toBeGreaterThan(0);
    expect(wet.every((speed) => speed === 0)).toBe(true);

    const gates = world.buildings.filter((b) => b.type === 'gate');
    expect(gates.length).toBeGreaterThan(0);
    const decks = world.buildings.filter((b) => b.type === 'drawbridge');
    expect(decks).toHaveLength(gates.length);
    nav.mover = city.owner;
    nav.heavy = true;
    for (const g of gates) {
      const deck = decks.find((b) => b.drawbridge?.gate === g.id)!;
      const centre = g.d / 2 + DITCH.gap + DITCH.width / 2;
      expect(deck.x).toBeCloseTo(g.x + Math.sin(g.rot) * centre);
      expect(deck.z).toBeCloseTo(g.z + Math.cos(g.rot) * centre);
      expect(deck.rot).toBe(g.rot);
      expect(deck.drawbridge!.lift).toBe(0);
      const out = g.d / 2 + DITCH.gap + DITCH.width + 4;
      expect(nav.lineWalkableXZ(g.x, g.z, g.x + out * Math.sin(g.rot), g.z + out * Math.cos(g.rot))).toBe(true);
    }
    for (const t of towers) if (t.state === 'site') finishBuilding(world, econOf(world), t);
    stepForts(world, SIM_DT);
    expect(world.buildings.filter((b) => b.type === 'ditch')).toHaveLength(moat.length);
  });

  it('does not charge for a dig order while pending or offer a second flood near water', () => {
    const { world, city, towers } = square(0, shapedMap(400, (x) => x > 250 ? 0 : 5));
    rich(world, 1);
    const stock = { ...world.player(1).resources };
    applyFortCommand(world, { kind: 'digDitch', player: 1, city: city.id });
    expect(hasDitch(world, city.id)).toBe(false);
    finishBuilding(world, econOf(world), towers[0]!);
    stepForts(world, SIM_DT);
    expect(moatLevel(world, city.id)).toBe(1);
    expect(moatOffer(world, city.id)).toBeNull();
    expect(world.player(1).resources).toEqual(stock);
  });

  it('releases the ordinary ditch order when all towers are cancelled', () => {
    const { world, city, towers } = square();
    for (const b of towers) applyEconomyCommand(world, { kind: 'cancelSite', player: 1, building: b.id });
    stepForts(world, SIM_DT);
    expect(moatLevel(world, city.id)).toBe(0);
    expect(hasDitch(world, city.id)).toBe(false);
    expect(ditchOffer(world, city.id)).not.toBeNull();
    expect(freeDitch(world, city)).toBeGreaterThan(0);
    stepForts(world, SIM_DT);
    expect(moatLevel(world, city.id)).toBe(0);
  });
});

function crossings(rot = 0) {
  const { world, city, towers } = square(rot);
  finishBuilding(world, econOf(world), towers[0]!);
  for (const g of world.buildings) if (g.type === 'gate') finishBuilding(world, econOf(world), g);
  stepForts(world, SIM_DT);
  const bridges = world.buildings.filter((b) => b.type === 'drawbridge');
  const bridge = bridges[0]!;
  const gate = world.getBuilding(bridge.drawbridge!.gate)!;
  const nav = world.map.nav;
  nav.mover = city.owner;
  return { world, city, bridges, bridge, gate, nav };
}

describe('Square Fort drawbridges', () => {
  it.each([0, Math.PI / 6, Math.PI / 4])('blocks the crossing until fully lowered, preserving gate ownership (rotation %s)', (rot) => {
    const { world, bridges, bridge, gate, nav } = crossings(rot);
    const outside = nav.cellAt(120, 120);
    const inside = nav.cellAt(gate.x, gate.z);
    expect(nav.connected(inside, outside)).toBe(true);
    for (const b of bridges) applyFortCommand(world, { kind: 'setDrawbridge', player: 1, building: b.id, raised: true });
    expect(nav.isWalkable(bridge.x, bridge.z)).toBe(false);
    expect(nav.connected(inside, outside)).toBe(false);
    stepForts(world, 1);
    expect(bridge.drawbridge!.lift).toBe(0.5);
    stepForts(world, 1);
    expect(bridge.drawbridge!.lift).toBe(1);
    applyFortCommand(world, { kind: 'setDrawbridge', player: 1, building: bridge.id, raised: false });
    stepForts(world, 2 - SIM_DT);
    expect(nav.isWalkable(bridge.x, bridge.z)).toBe(false);
    stepForts(world, SIM_DT);
    expect(bridge.drawbridge!.lift).toBe(0);
    expect(nav.connected(inside, outside)).toBe(true);
    nav.mover = 0;
    expect(nav.isWalkable(gate.x, gate.z)).toBe(false);
  });

  it('accepts a reversal only from the current owner', () => {
    const { world, bridge, nav } = crossings();
    const order = { kind: 'setDrawbridge' as const, player: 1, building: bridge.id, raised: true };
    world.issue(order);
    world.step();
    expect(bridge.drawbridge!.lift).toBeCloseTo(SIM_DT / 2);
    transferBuilding(world, bridge, 0);
    applyFortCommand(world, { ...order, raised: false });
    expect(bridge.drawbridge!.raised).toBe(true);
    applyFortCommand(world, { ...order, player: 0, raised: false });
    stepForts(world, SIM_DT);
    expect(bridge.drawbridge!.lift).toBe(0);
    expect(nav.isWalkable(bridge.x, bridge.z)).toBe(true);
  });

  it('keeps the crossing closed after destruction until Rebuild finishes', () => {
    const { world, city, bridge, nav } = crossings();
    expect(isStructure(bridge) && isTarget(bridge)).toBe(true);
    expect(damageBuilding(world, bridge, bridge.integrity, 'fire', bridge.x, 5, bridge.z, 0)).toBe(true);
    stepForts(world, SIM_DT);
    expect(nav.isWalkable(bridge.x, bridge.z)).toBe(false);
    rich(world, city.owner);
    applyRebuild(world, city.owner, city.id);
    expect(bridge.state).toBe('site');
    applyEconomyCommand(world, { kind: 'cancelSite', player: city.owner, building: bridge.id });
    stepForts(world, SIM_DT);
    expect(world.getBuilding(bridge.id)).toBe(bridge);
    expect(nav.isWalkable(bridge.x, bridge.z)).toBe(false);
    expect(bridge.state).toBe('razed');
    applyRebuild(world, city.owner, city.id);
    expect(bridge.state).toBe('site');
    finishBuilding(world, econOf(world), bridge);
    stepForts(world, SIM_DT);
    expect(nav.isWalkable(bridge.x, bridge.z)).toBe(true);
  });
});
