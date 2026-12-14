// Building a match from GameOptions (docs/TECH.md sections 17 and 28.1): the same options give the same
// world, the neutral side is appended in a skirmish, the battle sandbox keeps its pair, and every match
// records its commands from the first tick.

import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../src/data/maps';
import { PLAYER_COLORS } from '../src/data/players';
import type { GameOptions } from '../src/game/Game';
import { createMatch, withNeutral } from '../src/game/match';
import { SANDBOX_PLAYERS } from '../src/game/sandbox';
import { worldHash } from '../src/save/hash';
import { CommandRecorder } from '../src/save/recorder';
import { SIM_DT } from '../src/sim/World';

const OPTIONS: GameOptions = {
  seed: 31,
  debug: false,
  mode: 'skirmish',
  rules: { ...DEFAULT_RULES, map: 'nileValley', size: 'small' },
  players: [
    { id: 0, name: 'Ann', nation: 'egypt', color: PLAYER_COLORS[0]!, isHuman: true },
    { id: 1, name: 'Bea', nation: 'england', color: PLAYER_COLORS[1]!, isHuman: true },
  ],
};

describe('createMatch', () => {
  it('gives the same world for the same options', () => {
    const a = createMatch(OPTIONS).world;
    const b = createMatch(OPTIONS).world;
    expect(worldHash(a)).toEqual(worldHash(b));
    for (let i = 0; i < 200; i++) {
      a.step(SIM_DT);
      b.step(SIM_DT);
    }
    expect(worldHash(a)).toEqual(worldHash(b));
    const other = createMatch({ ...OPTIONS, seed: 32 }).world;
    expect(worldHash(other).all).not.toBe(worldHash(a).all);
  });

  it('appends the neutral side to a skirmish and records from the first tick', () => {
    const { world, setupQueued } = createMatch(OPTIONS);
    expect(world.players).toHaveLength(3);
    expect(world.players[2]!.neutral).toBe(true);
    expect(world.players[2]!.id).toBe(2);
    expect(world.recorder).toBeInstanceOf(CommandRecorder);
    expect(setupQueued).toBeGreaterThanOrEqual(0);
    expect(world.tick).toBe(0);
    expect(withNeutral([])).toHaveLength(1);
  });

  it('keeps the battle sandbox pair', () => {
    const { world } = createMatch({ seed: 5, debug: false, mode: 'battle' });
    expect(world.players.map((p) => p.name)).toEqual(SANDBOX_PLAYERS.map((p) => p.name));
    expect(world.squads.length).toBeGreaterThan(10);
  });
});

describe('command recorder', () => {
  it('keeps its own copy of every command', () => {
    const rec = new CommandRecorder();
    const cmd = { kind: 'stop' as const, squadIds: [1, 2] };
    rec.push({ tick: 3, cmd });
    cmd.squadIds.push(9);
    expect(rec[0]!.cmd).toEqual({ kind: 'stop', squadIds: [1, 2] });
    // Slices are plain arrays.
    expect(rec.slice()).not.toBeInstanceOf(CommandRecorder);
    expect(Array.isArray(rec.slice())).toBe(true);
  });
});
