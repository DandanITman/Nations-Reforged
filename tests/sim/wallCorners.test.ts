import { describe, expect, it } from 'vitest';
import { unitForAge } from '../../src/data/roster';
import { applyFortCommand, stepForts } from '../../src/sim/forts';
import { stepCityWalls } from '../../src/sim/forts/urban';
import { SIM_DT, World } from '../../src/sim/World';
import { addBuilding, addCity, rich } from './fortsHelpers';
import { flatMap, PLAYERS } from './helpers';

it('walks around a sealed corner even when the slot is less than a step away', () => {
  const w = new World(flatMap(), { players: PLAYERS, seed: 3 });
  const nav = w.map.nav;
  nav.addObstacle([nav.index(49, 50), nav.index(50, 49)]);
  const sq = w.spawnSquad(0, 'jp_sohei', { x: 100.1, z: 100.1 }, 0, 1);
  const so = sq.soldiers[0]!;
  so.pos = { x: 99.9, z: 99.9 };
  expect(nav.lineWalkable(so.pos, sq.anchor)).toBe(false);
  for (let i = 0; i < 7 / SIM_DT; i++) {
    w.step();
    expect(nav.lineWalkable(so.prevPos, so.pos)).toBe(true);
  }
  expect(Math.hypot(so.pos.x - sq.anchor.x, so.pos.z - sq.anchor.z)).toBeLessThan(0.05);
});

describe.each(['haudenosaunee', 'kievan_rus'] as const)('%s wall corners', nation => {
  it('keeps both squads inside at a sharp turn, then takes the gate when ordered out', () => {
    const w = new World(flatMap(400), { players: [{ ...PLAYERS[0]!, nation }], seed: 3 });
    const c = addCity(w, 0, 200, 200, 0, false);
    addBuilding(w, 'barracks', 0, c.id, 218, 196);
    addBuilding(w, 'market', 0, c.id, 184, 194);
    addBuilding(w, 'library', 0, c.id, 202, 180);
    rich(w, 0);
    w.player(0).age = 4;
    if (nation === 'kievan_rus') {
      c.survey = true;
      stepCityWalls(w);
    } else applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
    for (const b of w.buildings) {
      b.state = 'done';
      b.integrity = b.maxIntegrity;
    }
    stepForts(w, SIM_DT);
    const nav = w.map.nav;
    const squads = [
      w.spawnSquad(0, unitForAge(nation, 'archers', 4)!, { x: 190, z: 201.5 }, 0),
      w.spawnSquad(0, unitForAge(nation, 'spear', 4)!, { x: 215, z: 189 }, 0),
    ];
    function march(x: number, z: number, seconds: number): number {
      w.issue({ kind: 'move', squadIds: squads.map(s => s.id), target: { x, z }, facing: null, frontage: null });
      const throughGate = new Set<number>();
      for (let i = 0; i < seconds / SIM_DT; i++) {
        w.step();
        for (const sq of squads) {
          if (!nav.lineWalkable(sq.prevAnchor, sq.anchor)) throw new Error('Squad cut a corner');
          for (const so of sq.soldiers) {
            if (!nav.lineWalkable(so.prevPos, so.pos)) throw new Error('Soldier cut a corner');
            if (nav.gateOwner(nav.cellAt(so.pos.x, so.pos.z)) === 0) throughGate.add(so.id);
          }
        }
        if (squads.every(s => !s.moving)) break;
      }
      for (const sq of squads) {
        expect(sq.moving).toBe(false);
        for (const so of sq.soldiers) expect(Math.hypot(so.pos.x - x, so.pos.z - z)).toBeLessThan(10);
      }
      return throughGate.size;
    }
    // The raw front slot lies outside the tower. Going out and back took over a minute.
    expect(march(177, 187, 30)).toBe(0);
    expect(march(168, 132, 60)).toBe(squads.reduce((n, sq) => n + sq.soldiers.length, 0));
  });
});
