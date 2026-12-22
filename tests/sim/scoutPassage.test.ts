// Scouts and the Free City on the only way through (play-test round 17): a scout that runs from it must not ride up
// and back for good. The computer's scout (ai/military/scouting.ts) finds the enemy, the player's Auto Scout
// (scouts/brain.ts) goes on exploring and keeps out of the range of the towers.

import { expect, it } from 'vitest';
import { MAP_SIDE, type MapKind } from '../../src/data/maps';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { setupSkirmish } from '../../src/game/skirmish';
import { aiOf } from '../../src/sim/ai';
import { generateMap } from '../../src/sim/map/generate';
import { setupObjectives } from '../../src/sim/objectives';
import { SIM_DT, World } from '../../src/sim/World';

function match(kind: MapKind, seed: number, ai: boolean): World {
  const players: PlayerInfo[] = [
    { id: 0, name: 'You', nation: 'persians', color: 5, isHuman: true, difficulty: 'hard' },
    { id: 1, name: 'Foe', nation: 'inca', color: 6, isHuman: !ai, difficulty: 'hard' },
    { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
  ];
  const w = new World(generateMap(seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind, players: 2 }), { players, seed });
  setupSkirmish(w);
  setupObjectives(w);
  return w;
}
const steps = (minutes: number): number => Math.round((minutes * 60) / SIM_DT);

it('the computer finds an enemy capital behind Free Cities within five minutes', () => {
  for (const [kind, seed] of [['twinRivers', 33], ['nileValley', 51]] as const) {
    const w = match(kind, seed, true);
    let found = Infinity;
    for (let i = 0; i < steps(5) && found === Infinity; i++) {
      w.step();
      if (i % 20 === 0 && aiOf(w, 1)!.military.seen.cities.some((c) => c.owner === 0)) found = w.time;
    }
    expect(found, `${kind} ${seed}`).toBeLessThan(300);
  }
}, 60000);

it('Auto Scout gets through a pass between Free Cities alive and never stands still for long', () => {
  const w = match('mountainPasses', 51, false);
  const sq = w.squads.find((q) => q.owner === 0 && q.type.role === 'scout')!;
  w.issue({ kind: 'setAutoScout', squadIds: [sq.id], on: true });
  let stood = 0;
  let worst = 0;
  let x = sq.anchor.x;
  let z = sq.anchor.z;
  for (let i = 0; i < steps(6); i++) {
    w.step();
    if (i % 200 !== 199) continue;
    stood = Math.hypot(sq.anchor.x - x, sq.anchor.z - z) < 25 ? stood + 10 : 0;
    worst = Math.max(worst, stood);
    x = sq.anchor.x;
    z = sq.anchor.z;
  }
  let seen = 0;
  let all = 0;
  for (let gx = 10; gx < w.map.width; gx += 20) {
    for (let gz = 10; gz < w.map.depth; gz += 20) {
      all++;
      if (w.vision.explored(0, gx, gz)) seen++;
    }
  }
  expect(sq.destroyed).toBe(false);
  expect(worst).toBeLessThanOrEqual(60);
  expect(seen / all).toBeGreaterThan(0.45);
}, 60000);
