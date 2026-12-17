import { describe, expect, it, vi } from 'vitest';
import { ARMY, attackAreaRadius } from '../../src/data/armies';
import type { Objective, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';

// The objectives module may still be a stub: give objectiveAt a plain site test (8 m) for these tests.
vi.mock('../../src/sim/objectives', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/sim/objectives')>();
  return {
    ...real,
    objectiveAt: (world: World, x: number, z: number, pad = 0): Objective | null => {
      for (const o of world.objectives) if (Math.hypot(o.x - x, o.z - z) <= 8 + pad) return o;
      return null;
    },
  };
});

const {
  addLinePoint,
  areaRadiusFor,
  canDisarm,
  cityAtPoint,
  cityAtPointFor,
  cityTargetProblem,
  dragFacing,
  enemyTrapAt,
  holdRadius,
  HOLD_MAX,
  HOLD_MIN,
  idleMilitaryIds,
  isIdleMilitary,
  lineLength,
  makeOrder,
  militaryIds,
  nextCity,
  objectivePoint,
  relicAt,
  relicInTemple,
  simplifyLine,
  TARGET_MODE,
  targetHint,
} = await import('../../src/input/armyTargets');
const { farmBuilders } = await import('../../src/input/PlacementMode');
const { army, building, city, objective, relic, trap, world } = await import('../ui/armyFixtures');

describe('army order targets', () => {
  it('size the Attack Area circle by the army: 30 m, 1 m more per squad beyond 2, at most 40 m', () => {
    expect(attackAreaRadius(0)).toBe(30);
    expect(attackAreaRadius(2)).toBe(30);
    expect(attackAreaRadius(7)).toBe(35);
    expect(attackAreaRadius(30)).toBe(40);
    const w = world();
    const mk = (n: number, x: number): Squad[] => Array.from({ length: n }, (_, i) => w.spawnSquad(0, 'jp_yari_ashigaru', { x, z: 20 + i * 12 }, 0));
    const small = army(w, 0, mk(3, 40));
    const big = army(w, 0, mk(8, 120), '2nd Army');
    expect(areaRadiusFor(w, 0, small.id)).toBe(31);
    expect(areaRadiusFor(w, 0, big.id)).toBe(36);
    // Send All: the widest army's circle.
    expect(areaRadiusFor(w, 0, -1)).toBe(36);
    expect(areaRadiusFor(w, 1, -1)).toBe(30);
  });

  it('build each order from its kind of pick, and refuse a pick of the wrong kind', () => {
    expect(makeOrder('attackRegion', false, { mode: 'area', x: 5, z: 6, r: 33 })).toEqual({ kind: 'attackRegion', x: 5, z: 6, r: 33 });
    expect(makeOrder('raid', false, { mode: 'region', region: 5 })).toEqual({ kind: 'raid', region: 5 });
    expect(makeOrder('conquer', false, { mode: 'city', city: 3 })).toEqual({ kind: 'conquer', city: 3 });
    expect(makeOrder('defendCity', false, { mode: 'city', city: 1 })).toEqual({ kind: 'defendCity', city: 1 });
    expect(makeOrder('chainConquest', false, { mode: 'cities', cities: [4, 2] })).toEqual({ kind: 'chainConquest', cities: [4, 2] });
    expect(makeOrder('holdArea', false, { mode: 'circle', x: 1, z: 2, r: 30 })).toEqual({ kind: 'holdArea', x: 1, z: 2, r: 30 });
    expect(makeOrder('digIn', false, { mode: 'facing', x: 1, z: 2, facing: 0.5 })).toEqual({ kind: 'digIn', x: 1, z: 2, facing: 0.5 });
    expect(makeOrder('escort', false, { mode: 'squad', squad: 9 })).toEqual({ kind: 'escort', squad: 9 });
    expect(makeOrder('retreat', false, { mode: 'none' })).toEqual({ kind: 'retreat' });
    expect(makeOrder('autoScout', false, { mode: 'none' })).toEqual({ kind: 'autoScout' });
    expect(makeOrder('none', false, { mode: 'none' })).toEqual({ kind: 'none' });
    const pts = [
      { x: 0, z: 0 },
      { x: 30, z: 0 },
    ];
    const line = makeOrder('frontLine', true, { mode: 'line', points: pts });
    expect(line).toEqual({ kind: 'frontLine', points: pts, push: true });
    // The order owns its points.
    if (line?.kind === 'frontLine') expect(line.points[0]).not.toBe(pts[0]);
    expect(makeOrder('patrol', false, { mode: 'route', points: pts })).toEqual({ kind: 'patrol', points: pts });
    expect(makeOrder('patrol', false, { mode: 'route', points: [pts[0]!] })).toBeNull();
    expect(makeOrder('conquer', false, { mode: 'region', region: 2 })).toBeNull();
    expect(makeOrder('attackRegion', false, { mode: 'region', region: 2 })).toBeNull();
    expect(makeOrder('attackRegion', false, { mode: 'area', x: Number.NaN, z: 6, r: 33 })).toBeNull();
    expect(makeOrder('chainConquest', false, { mode: 'cities', cities: [] })).toBeNull();
  });

  it('give every order a pick mode and a hint', () => {
    expect(TARGET_MODE.attackRegion).toBe('area');
    expect(targetHint('attackRegion')).toBe('Click the ground to attack everything in the circle');
    expect(TARGET_MODE.captureObjective).toBe('point');
    expect(TARGET_MODE.frontLine).toBe('line');
    expect(TARGET_MODE.patrol).toBe('route');
    expect(targetHint('defendCity')).toBe('Click one of your cities');
    expect(targetHint('siege')).toBe('Click an enemy city');
    expect(targetHint('chainConquest', 2)).toMatch(/^2 picked/);
    expect(targetHint('retreat')).toBe('');
  });
});

describe('picking math', () => {
  it('sizes a Hold Area circle from a drag, the default for a click', () => {
    expect(holdRadius(100, 100, 101, 100)).toBe(ARMY.holdRadius);
    expect(holdRadius(100, 100, 100, 160)).toBeCloseTo(60);
    expect(holdRadius(100, 100, 105, 100)).toBe(HOLD_MIN);
    expect(holdRadius(0, 0, 500, 0)).toBe(HOLD_MAX);
  });

  it('faces along a drag (forward = sin f, cos f), the camera without one', () => {
    expect(dragFacing(0, 0, 10, 0, 9)).toBeCloseTo(Math.PI / 2);
    expect(dragFacing(0, 0, 0, 10, 9)).toBeCloseTo(0);
    expect(dragFacing(0, 0, 0, -10, 9)).toBeCloseTo(Math.PI);
    expect(dragFacing(0, 0, 1, 1, 0.7)).toBe(0.7);
  });

  it('samples a drawn line and simplifies it', () => {
    const pts: { x: number; z: number }[] = [];
    expect(addLinePoint(pts, 0, 0)).toBe(true);
    expect(addLinePoint(pts, 2, 0)).toBe(false);
    expect(addLinePoint(pts, 8, 0)).toBe(true);
    expect(lineLength(pts)).toBeCloseTo(8);
    // A straight line drawn in many steps keeps its two ends.
    const straight = Array.from({ length: 40 }, (_, i) => ({ x: i * 5, z: 0.4 * Math.sin(i) }));
    const s = simplifyLine(straight);
    expect(s.length).toBe(2);
    expect(s[0]).toEqual({ x: 0, z: straight[0]!.z });
    // A corner stays.
    const corner = [
      { x: 0, z: 0 },
      { x: 20, z: 0 },
      { x: 40, z: 0 },
      { x: 40, z: 20 },
      { x: 40, z: 40 },
    ];
    expect(simplifyLine(corner)).toEqual([
      { x: 0, z: 0 },
      { x: 40, z: 0 },
      { x: 40, z: 40 },
    ]);
    // A long wiggle is capped.
    const wiggle = Array.from({ length: 200 }, (_, i) => ({ x: i * 3, z: (i % 2) * 20 }));
    expect(simplifyLine(wiggle, 3, 10).length).toBeLessThanOrEqual(10);
  });

  it('picks cities by Town Hall reach and checks what each order may target', () => {
    const w = world();
    const home = city(w, 0, 'Edo', 60, 60, true);
    const foe = city(w, 1, 'York', 240, 240, true);
    expect(cityAtPoint(w, 70, 62)?.id).toBe(home.id);
    expect(cityAtPoint(w, 236, 250)?.id).toBe(foe.id);
    expect(cityAtPoint(w, 150, 150)).toBeNull();
    expect(cityTargetProblem(w, 0, 'conquer', foe)).toBe('');
    expect(cityTargetProblem(w, 0, 'conquer', home)).toBe('Pick an enemy city');
    expect(cityTargetProblem(w, 0, 'defendCity', home)).toBe('');
    expect(cityTargetProblem(w, 0, 'defendCity', foe)).toBe('Pick one of your cities');
    w.vision.buildingSeen = () => false;
    expect(cityTargetProblem(w, 0, 'siege', foe)).toBe('Scout that city first');
    // An unseen enemy city is found only on ground the viewer has explored; own cities always.
    expect(cityAtPointFor(w, 0, 236, 250)?.id).toBe(foe.id);
    w.vision.explored = () => false;
    expect(cityAtPointFor(w, 0, 236, 250)).toBeNull();
    expect(cityAtPointFor(w, 0, 70, 62)?.id).toBe(home.id);
    w.vision.buildingSeen = () => true;
    expect(cityAtPointFor(w, 0, 236, 250)?.id).toBe(foe.id);
    foe.ruined = true;
    expect(cityTargetProblem(w, 0, 'siege', foe)).toBe('That city is in ruins');
  });

  it('snaps Capture Objective to an objective near the click', () => {
    const w = world();
    const o = objective(w, 'signalTower', 150, 150);
    expect(objectivePoint(w, 160, 152)).toEqual({ x: 150, z: 150, objective: o.id });
    expect(objectivePoint(w, 40, 40)).toEqual({ x: 40, z: 40, objective: -1 });
  });

  it('finds relics on the ground, relics in temples and seen enemy traps', () => {
    const w = world();
    const r = relic(w, 100, 100);
    relic(w, 102, 100, { carrier: 5 });
    expect(relicAt(w, 0, 101, 101)?.id).toBe(r.id);
    expect(relicAt(w, 0, 110, 100)).toBeNull();
    const temple = building(w, 'temple', 1, -1, 200, 200);
    const housed = relic(w, 200, 200, { temple: temple.id, owner: 1 });
    expect(relicInTemple(w, temple.id)?.id).toBe(housed.id);
    const seen = trap(w, 1, 50, 50, 1 << 0);
    trap(w, 1, 60, 50);
    trap(w, 0, 70, 50);
    expect(enemyTrapAt(w, 0, 51, 50)?.id).toBe(seen.id);
    expect(enemyTrapAt(w, 0, 60, 50)).toBeNull();
    expect(enemyTrapAt(w, 0, 70, 50)).toBeNull();
  });

  it('cycles idle military squads outside armies and own cities capital first', () => {
    const w = world();
    const a = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 50, z: 50 }, 0);
    const b = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 50 }, 0);
    const c = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 70, z: 50 }, 0);
    w.spawnSquad(0, 'jp_citizen', { x: 80, z: 50 }, 0);
    w.spawnSquad(1, 'en_man_at_arms', { x: 90, z: 50 }, 0);
    const engineer = w.spawnSquad(0, 'jp_kanahori', { x: 90, z: 90 }, 0);
    const scout = w.spawnSquad(0, 'jp_scout', { x: 90, z: 100 }, 0);
    const supply = w.spawnSquad(0, 'jp_supply', { x: 90, z: 110 }, 0);
    const priest = w.spawnSquad(0, 'jp_priest', { x: 90, z: 120 }, 0);
    army(w, 0, [b]);
    c.moving = true;
    expect(isIdleMilitary(a)).toBe(true);
    expect(idleMilitaryIds(w, 0, [])).toEqual([a.id, engineer.id, supply.id, priest.id]);
    expect(militaryIds(w, 0, [])).toEqual([a.id, b.id, c.id, engineer.id, supply.id, priest.id]);
    expect(canDisarm(engineer)).toBe(true);
    expect(canDisarm(scout)).toBe(true);
    expect(canDisarm(a)).toBe(false);
    const town = city(w, 0, 'Sakai', 200, 60);
    const capital = city(w, 0, 'Edo', 60, 200, true);
    city(w, 1, 'York', 240, 240, true);
    expect(nextCity(w, 0, -1)).toBe(capital.id);
    expect(nextCity(w, 0, capital.id)).toBe(town.id);
    expect(nextCity(w, 0, town.id)).toBe(capital.id);
    expect(nextCity(w, 1 + 5, -1)).toBe(-1);
  });
});

describe('farm placement runs', () => {
  it('give the first field every citizen and later fields the ones past the earlier worker places', () => {
    const ids = [1, 2, 3, 4, 5, 6];
    expect(farmBuilders(ids, 0)).toEqual(ids);
    expect(farmBuilders(ids, 1, 2)).toEqual([3, 4, 5, 6]);
    expect(farmBuilders(ids, 2, 2)).toEqual([5, 6]);
    expect(farmBuilders(ids, 3, 2)).toEqual([]);
  });
});
