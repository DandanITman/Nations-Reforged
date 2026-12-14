// Match history (docs/TECH.md section 28.4): a sample every HISTORY_PERIOD seconds of each player's
// soldiers, gather rate, territory, age and cities, one more when the match is decided, then none.

import { describe, expect, it } from 'vitest';
import { NEUTRAL_COLOR, type PlayerInfo } from '../src/data/players';
import { setupSkirmish } from '../src/game/skirmish';
import { defeat } from '../src/sim/capture';
import { HISTORY_PERIOD, sampleHistory } from '../src/sim/history';
import { SIM_DT, World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

const WITH_NEUTRAL: PlayerInfo[] = [...PLAYERS, { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true }];

function skirmish(): World {
  const world = new World(flatMap(320), { players: WITH_NEUTRAL, seed: 5 });
  setupSkirmish(world);
  return world;
}

const ticks = (seconds: number): number => Math.round(seconds / SIM_DT);

describe('history', () => {
  it('samples on the first tick and every HISTORY_PERIOD seconds after', () => {
    const world = skirmish();
    for (let i = 0; i < ticks(2 * HISTORY_PERIOD) + 1; i++) world.step(SIM_DT);
    expect(world.history.map((h) => Math.round(h.time))).toEqual([0, HISTORY_PERIOD, 2 * HISTORY_PERIOD]);
  });

  it('records each player by id, with the neutral side as zeros', () => {
    const world = skirmish();
    world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 200 }, 0);
    world.step(SIM_DT);
    const s = world.history[0]!;
    expect(s.players).toHaveLength(3);
    const [a, b, n] = s.players;
    // Military squads count; the starting citizens and scout do not.
    const spear = world.squads.find((q) => q.type.id === 'jp_yari_ashigaru')!;
    expect(a!.soldiers).toBe(spear.soldiers.filter((x) => x.alive).length);
    expect(b!.soldiers).toBe(0);
    expect(a!.cities).toBe(1);
    expect(b!.cities).toBe(1);
    expect(a!.age).toBe(1);
    expect(a!.territory).toBeGreaterThan(0);
    expect(b!.territory).toBeGreaterThan(0);
    let owned = 0;
    for (const o of world.territory.owner) if (o === 0) owned++;
    expect(a!.territory).toBe(owned);
    expect(n).toEqual({ soldiers: 0, gatherRate: 0, territory: 0, age: 0, cities: 0 });
  });

  it('is deterministic', () => {
    const run = (): string => {
      const w = skirmish();
      for (let i = 0; i < ticks(25); i++) w.step(SIM_DT);
      return JSON.stringify(w.history);
    };
    expect(run()).toBe(run());
  });

  it('takes one sample when the match is decided, then stops', () => {
    const world = skirmish();
    for (let i = 0; i < ticks(3); i++) world.step(SIM_DT);
    expect(world.history).toHaveLength(1);
    defeat(world, 1, 0);
    expect(world.outcome).not.toBeNull();
    world.step(SIM_DT);
    expect(world.history).toHaveLength(2);
    for (let i = 0; i < ticks(2 * HISTORY_PERIOD); i++) world.step(SIM_DT);
    expect(world.history).toHaveLength(2);
  });

  it('gives a sample of now on demand', () => {
    const world = skirmish();
    const s = sampleHistory(world);
    expect(s.time).toBe(0);
    expect(s.players[0]!.cities).toBe(1);
    expect(world.history).toHaveLength(0);
  });
});
