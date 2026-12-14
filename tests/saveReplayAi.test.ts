// Saves of matches with AI players (docs/TECH.md sections 17 and 25): the AI acts only through commands,
// so a replay without it (World.replaying) ends at the same world. After a load the AI thinks again with
// fresh plans; a save of the loaded match replays true as well.

import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../src/data/maps';
import { PLAYER_COLORS } from '../src/data/players';
import type { GameOptions } from '../src/game/Game';
import { createMatch } from '../src/game/match';
import { makeSave, type SaveGame } from '../src/save';
import { checkReplay, checkSnapshot } from '../src/save/check';
import { hashDiff, worldHash } from '../src/save/hash';
import { Replay } from '../src/save/replay';
import { SIM_DT, type World } from '../src/sim/World';

const OPTIONS: GameOptions = {
  seed: 9001,
  debug: false,
  mode: 'skirmish',
  rules: { ...DEFAULT_RULES, map: 'nileValley', size: 'small', resources: 'high' },
  players: [
    { id: 0, name: 'Ann', nation: 'japan', color: PLAYER_COLORS[0]!, isHuman: false, difficulty: 'hard' },
    { id: 1, name: 'Bea', nation: 'england', color: PLAYER_COLORS[1]!, isHuman: false, difficulty: 'normal' },
  ],
};

const run = (world: World, seconds: number): void => {
  const end = world.tick + Math.round(seconds / SIM_DT);
  while (world.tick < end) world.step(SIM_DT);
};

function load(save: SaveGame): World {
  const match = createMatch(save.options);
  const replay = new Replay(match.world, save, match.setupQueued);
  replay.runAll();
  expect(replay.mismatches).toBe(0);
  replay.finish();
  return match.world;
}

function check(seconds: number): void {
  const a = createMatch(OPTIONS).world;
  run(a, seconds);
  // The AIs gave orders: they are the record.
  expect(a.recorder!.length).toBeGreaterThan(0);
  const save = makeSave({ options: OPTIONS, world: a, humanPlayer: 0 }, 'ai');
  const b = load(save);
  expect(hashDiff(worldHash(a), worldHash(b))).toEqual([]);

  // The loaded match goes on with fresh AI plans; its own save replays to it.
  run(b, seconds / 2);
  const result = checkReplay(checkSnapshot(b, OPTIONS));
  expect(result.diff).toEqual([]);
  expect(result.ok).toBe(true);
}

describe('saves with AI players', () => {
  it('replay to the same world without the AI thinking (short)', () => {
    check(60);
  });

  it.skipIf(!process.env.SOAK)('replay to the same world without the AI thinking (long)', { timeout: 600_000 }, () => {
    check(15 * 60);
  });
});
