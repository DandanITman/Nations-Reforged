// Men on a wall can be fought (play-test round 6): enemy archers pick them, aim at the wall walk and hit
// them. Enemy foot that come over by ladder fight them on
// the wall top; ground melee outside still cannot reach them. The men stand on the wall walk (wallWalk);
// tests/render/wallWalk.test.ts checks the walk against the drawn wall models.

import { describe, expect, it } from 'vitest';
import { planFarmSlots } from '../../src/sim/cities';
import { onWall, wallLift, wallWalk } from '../../src/sim/combat/wallMen';
import { applyFortCommand } from '../../src/sim/forts';
import type { Building, City, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { ofKind, run } from './combatHelpers';
import { addBuilding, addCity, flat, makeWorld, rich } from './fortsHelpers';

interface Walled {
  world: World;
  city: City;
  hall: Building;
  walls: Building[];
}

/** Player 0's city at (200, 220) inside a finished Tight ring whose towers and Town Hall do not shoot. */
function walled(seed: number, age = 2): Walled {
  const world = makeWorld(flat(400), seed);
  world.vision.revealAll = true;
  const city = addCity(world, 0, 200, 220, 0, false);
  addBuilding(world, 'barracks', 0, city.id, 218, 216);
  addBuilding(world, 'market', 0, city.id, 184, 214);
  addBuilding(world, 'library', 0, city.id, 202, 200);
  city.farmSlots = planFarmSlots(world, city);
  rich(world, 0);
  world.player(0).age = age;
  applyFortCommand(world, { kind: 'fortify', player: 0, city: city.id, layout: 'tight' });
  const pieces = world.buildings.filter((b) => b.city === city.id && (b.type === 'wall' || b.type === 'gate' || b.type === 'tower'));
  for (const b of pieces) {
    b.state = b.type === 'tower' ? 'site' : 'done';
    b.integrity = b.maxIntegrity;
  }
  const hall = world.getBuilding(city.townHall)!;
  hall.state = 'site';
  run(world, 0.2);
  // The longest pieces first, so a squad fits on one.
  const walls = pieces.filter((b) => b.type === 'wall').sort((a, b) => b.w - a.w || a.id - b.id);
  return { world, city, hall, walls };
}

/** Unit vector from the Town Hall out through piece `b`. */
function outward(s: Walled, b: Building): { x: number; z: number } {
  const dx = b.x - s.hall.x;
  const dz = b.z - s.hall.z;
  const l = Math.hypot(dx, dz);
  return { x: dx / l, z: dz / l };
}

function until(world: World, seconds: number, ok: () => boolean): boolean {
  const n = Math.round(seconds * 20);
  for (let t = 0; t < n; t++) {
    if (ok()) return true;
    world.step();
  }
  return ok();
}

/** Archers of player 0 inside the ring by piece `b`, ordered onto it by hand and up on the wall. */
function postArchers(s: Walled, b: Building): Squad {
  const o = outward(s, b);
  const q = { x: 0, z: 0 };
  expect(s.world.map.nav.nearestWalkableInto(b.x - o.x * (b.d * 0.5 + 6), b.z - o.z * (b.d * 0.5 + 6), 10, q)).toBe(true);
  const sq = s.world.spawnSquad(0, 'jp_bushi_archer', q, Math.atan2(o.x, o.z));
  // They hold fire and stand still, so only the enemy acts.
  s.world.issue({ kind: 'setStance', squadIds: [sq.id], stance: 'holdFire' });
  s.world.issue({ kind: 'manWall', squadIds: [sq.id], building: b.id });
  expect(until(s.world, 40, () => onWall(sq))).toBe(true);
  return sq;
}

const ids = (sq: Squad) => new Set(sq.soldiers.map((so) => so.id));

describe('the wall walk', () => {
  it('lifts the men on a wall to the walk height of their piece, not its top', () => {
    const s = walled(21);
    const b = s.walls[0]!;
    const sq = postArchers(s, b);
    const walk = wallWalk(s.world, b);
    expect(wallLift(sq)).toBeCloseTo(walk.y, 5);
    expect(walk.y).toBeLessThan(b.fort!.height);
    expect(walk.y).toBeGreaterThan(1);
  });
});

describe('fighting men on a wall', () => {
  it('enemy archers aim at the walk and can kill the whole squad without breaking the wall', () => {
    const s = walled(22);
    const { world } = s;
    const b = s.walls[0]!;
    const sq = postArchers(s, b);
    const o = outward(s, b);
    const foe = world.spawnSquad(1, 'en_longbowman', { x: b.x + o.x * 45, z: b.z + o.z * 45 }, Math.atan2(-o.x, -o.z));
    world.issue({ kind: 'attack', squadIds: [foe.id], target: sq.id });
    const log = run(world, 120, () => sq.destroyed);
    const mine = ids(sq);
    const shots = ofKind(log, 'shot').filter((e) => e.squad === foe.id);
    expect(shots.length).toBeGreaterThan(5);
    const hits = ofKind(log, 'impact').filter((e) => e.target >= 0 && mine.has(e.target));
    expect(hits.length).toBeGreaterThan(0);
    // Struck up on the walk, not at the foot of the wall.
    const walk = wallWalk(world, b);
    for (const h of hits) expect(h.y - world.surfaceY(h.x, h.z)).toBeGreaterThan(walk.y);
    const dead = ofKind(log, 'death').filter((e) => mine.has(e.soldier));
    expect(dead.length).toBe(mine.size);
    expect(sq.destroyed).toBe(true);
    expect(b.integrity).toBe(b.maxIntegrity);
  });

  it.each(['en_longbowman', 'en_musketeer', 'eg_mamluk_horse_archer'] as const)('%s shoots down wall defenders while ordered to attack a distant city structure', (type) => {
    const s = walled(25);
    const { world } = s;
    const b = s.walls[0]!;
    const sq = postArchers(s, b);
    const o = outward(s, b);
    const foe = world.spawnSquad(1, type, { x: b.x + o.x * 23, z: b.z + o.z * 23 }, Math.atan2(-o.x, -o.z));
    const far = s.walls.reduce((p, q) => Math.hypot(p.x - b.x, p.z - b.z) > Math.hypot(q.x - b.x, q.z - b.z) ? p : q);
    world.issue({ kind: 'attackBuilding', squadIds: [foe.id], target: far.id });
    expect(until(world, 2, () => foe.target === sq.id)).toBe(true);
    const log = run(world, 40, () => sq.soldiers.some((so) => !so.alive));
    expect(foe.targetBuilding).toBe(far.id);
    expect(ofKind(log, 'shot').some((e) => e.squad === foe.id)).toBe(true);
    const mine = ids(sq);
    expect(ofKind(log, 'death').some((e) => mine.has(e.soldier))).toBe(true);
    expect(onWall(sq)).toBe(true);
  });

  it('a ballista can hit an exposed man above the solid part of his own wall', () => {
    const s = walled(27);
    const { world } = s;
    const b = s.walls[0]!;
    const sq = postArchers(s, b);
    const o = outward(s, b);
    const foe = world.spawnSquad(1, 'en_ballista', { x: b.x + o.x * 30, z: b.z + o.z * 30 }, Math.atan2(-o.x, -o.z));
    world.issue({ kind: 'attack', squadIds: [foe.id], target: sq.id });
    const mine = ids(sq);
    const log = run(world, 150, (events) => events.some(({ e }) => e.kind === 'impact' && mine.has(e.target)));
    const hits = ofKind(log, 'impact').filter((e) => mine.has(e.target));
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(h.y - world.surfaceY(h.x, h.z)).toBeGreaterThan(wallWalk(world, b).y);
  });

  it('enemy foot that come over by ladder fight them on the wall top', () => {
    const s = walled(23, 1);
    const { world } = s;
    const b = s.walls[0]!;
    const sq = postArchers(s, b);
    const o = outward(s, b);
    const crew = world.spawnSquad(1, 'eg_ladder_crew', { x: b.x + o.x * 25, z: b.z + o.z * 25 }, Math.atan2(-o.x, -o.z));
    world.issue({ kind: 'attackBuilding', squadIds: [crew.id], target: b.id });
    run(world, 1);
    run(world, 90, () => crew.gun!.deployed);
    expect(crew.gun!.deployed).toBe(true);
    const foot = world.spawnSquad(1, 'en_billman', { x: b.x + o.x * 12, z: b.z + o.z * 12 }, Math.atan2(-o.x, -o.z));
    world.issue({ kind: 'attack', squadIds: [foot.id], target: sq.id });
    let duel = false;
    const log = run(world, 60, () => {
      for (const so of sq.soldiers) if (so.alive && so.foe !== -1 && onWall(sq)) duel = true;
      return duel && !onWall(sq);
    });
    expect(duel).toBe(true);
    const mine = ids(sq);
    expect(ofKind(log, 'death').filter((e) => mine.has(e.soldier) && e.cause === 'melee').length).toBeGreaterThan(0);
  });

  it('ground melee outside without a ladder still cannot reach them', () => {
    const s = walled(24);
    const { world } = s;
    const b = s.walls[0]!;
    const sq = postArchers(s, b);
    const o = outward(s, b);
    const foe = world.spawnSquad(1, 'en_billman', { x: b.x + o.x * (b.d * 0.5 + 3), z: b.z + o.z * (b.d * 0.5 + 3) }, Math.atan2(-o.x, -o.z));
    world.issue({ kind: 'attack', squadIds: [foe.id], target: sq.id });
    const log = run(world, 20, () => {
      for (const so of sq.soldiers) if (so.alive && so.foe !== -1) throw new Error('a man on the wall is in a duel');
      return false;
    });
    const mine = ids(sq);
    expect(ofKind(log, 'death').filter((e) => mine.has(e.soldier) && e.cause === 'melee')).toHaveLength(0);
  });
});
