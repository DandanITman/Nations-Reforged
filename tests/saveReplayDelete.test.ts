// Delete survives save and load (play-test round 11, sim/demolish): a match that deletes a site, a finished
// building and squads is saved part way through a collapse and a dismissal, loaded by replay, and both go
// on to the same world.

import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../src/data/maps';
import { PLAYER_COLORS, type PlayerInfo } from '../src/data/players';
import type { GameOptions } from '../src/game/Game';
import { createMatch } from '../src/game/match';
import { makeSave, type SaveGame } from '../src/save';
import { hashDiff, worldHash } from '../src/save/hash';
import { Replay } from '../src/save/replay';
import { checkPlacement } from '../src/sim/cities';
import { collapseOf } from '../src/sim/demolish';
import type { Command } from '../src/sim/types';
import { SIM_DT, World } from '../src/sim/World';

const LOBBY: PlayerInfo[] = [
  { id: 0, name: 'Ann', nation: 'japan', color: PLAYER_COLORS[0]!, isHuman: true },
  { id: 1, name: 'Bea', nation: 'egypt', color: PLAYER_COLORS[1]!, isHuman: true },
];

const OPTIONS: GameOptions = {
  seed: 777,
  debug: false,
  mode: 'skirmish',
  rules: { ...DEFAULT_RULES, map: 'goldenBasin', size: 'small' },
  players: LOBBY,
};

const hallOf = (world: World, owner: number) => world.buildings.find((b) => b.owner === owner && b.type === 'town_hall')!;

function siteNear(world: World, owner: number, r: number, from = 0): { x: number; z: number } | null {
  const th = hallOf(world, owner);
  for (let i = 0; i < 48; i++) {
    const a = from + (i / 48) * Math.PI * 2;
    const x = th.x + Math.cos(a) * r;
    const z = th.z + Math.sin(a) * r;
    if (checkPlacement(world, owner, 'barracks', x, z, 0).ok) return { x, z };
  }
  return null;
}

/** The scripted orders of tick `t`; the house is deleted the first tick it stands finished. */
function script(world: World, t: number): Command[] {
  const out: Command[] = [];
  const own = (type: string) => world.buildings.filter((b) => b.owner === 0 && b.type === type);
  switch (t) {
    case 5: {
      const a = siteNear(world, 0, 28);
      const h = siteNear(world, 0, 22, Math.PI);
      const crew = world.squads.filter((s) => s.owner === 0 && s.type.role === 'citizen').map((s) => s.id);
      if (a) out.push({ kind: 'build', player: 0, squadIds: [], building: 'barracks', x: a.x, z: a.z, rot: 0 });
      if (h) out.push({ kind: 'build', player: 0, squadIds: crew, building: 'house', x: h.x, z: h.z, rot: 0 });
      break;
    }
    case 40:
      // A site: Cancel's refund.
      for (const b of own('barracks')) out.push({ kind: 'deleteBuilding', player: 0, building: b.id });
      break;
    case 60:
      out.push({ kind: 'deleteSquads', player: 1, squadIds: world.squads.filter((s) => s.owner === 1 && s.type.role === 'citizen').slice(0, 2).map((s) => s.id) });
      break;
  }
  for (const b of own('house')) if (b.state === 'done') out.push({ kind: 'deleteBuilding', player: 0, building: b.id });
  return out;
}

function play(world: World, end: number): void {
  while (world.tick < end) {
    for (const cmd of script(world, world.tick)) world.issue(cmd);
    world.step(SIM_DT);
  }
}

function load(save: SaveGame): World {
  const match = createMatch(save.options);
  const replay = new Replay(match.world, save, match.setupQueued);
  replay.runAll();
  replay.finish();
  return match.world;
}

describe('delete in save and replay', () => {
  it('replays deletes, a collapse and a dismissal part way through, to the same world', () => {
    const a = createMatch(OPTIONS).world;
    const folk = a.squads.filter((s) => s.owner === 1 && s.type.role === 'citizen').length;
    const timber = () => a.player(0).resources.timber;
    play(a, 41);
    expect(a.recorder!.slice().some((r) => r.cmd.kind === 'deleteBuilding')).toBe(true);
    play(a, 70);
    expect(timber()).toBeGreaterThan(0);
    // Run on until the house went up and was deleted, then a moment into its collapse.
    while (a.tick < 2400 && !a.buildings.some((b) => b.type === 'house' && collapseOf(a, b.id) !== undefined)) play(a, a.tick + 1);
    const house = a.buildings.find((b) => b.owner === 0 && b.type === 'house')!;
    expect(collapseOf(a, house.id)).toBeDefined();
    play(a, a.tick + 20);
    expect(house.state).toBe('razed');
    // The barracks site is long gone; the citizens of player 1 are dead.
    expect(a.buildings.some((b) => b.owner === 0 && b.type === 'barracks')).toBe(false);
    // Player 1's two citizens fell (squads may have been trained meanwhile: none, both sides idle).
    expect(a.squads.filter((s) => s.owner === 1 && s.type.role === 'citizen').length).toBe(folk - 2);
    const at = a.tick;
    const save = makeSave({ options: OPTIONS, world: a, humanPlayer: 0 }, 'Mid collapse');
    const b = load(save);
    expect(b.tick).toBe(at);
    expect(hashDiff(worldHash(a), worldHash(b))).toEqual([]);
    expect(collapseOf(b, house.id)?.end).toBe(collapseOf(a, house.id)!.end);

    // Both go on past the collapse: the house is gone on both.
    play(a, at + Math.ceil(6 / SIM_DT));
    play(b, at + Math.ceil(6 / SIM_DT));
    expect(a.getBuilding(house.id)).toBeUndefined();
    expect(b.getBuilding(house.id)).toBeUndefined();
    expect(hashDiff(worldHash(a), worldHash(b))).toEqual([]);
  });
});

describe('delete with AI players', () => {
  const AI_OPTIONS: GameOptions = {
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

  it('an AI whose buildings and squads are deleted plays on as after a loss, and the match replays true', () => {
    const a = createMatch(AI_OPTIONS).world;
    run(a, 90);
    // Everything of player 0 that can go (not its Town Halls), and half its squads.
    const gone = a.buildings.filter((b) => b.owner === 0 && b.type !== 'town_hall' && (b.state === 'done' || b.state === 'site'));
    expect(gone.length).toBeGreaterThan(0);
    for (const b of gone) a.issue({ kind: 'deleteBuilding', player: 0, building: b.id });
    const own = a.squads.filter((s) => s.owner === 0);
    a.issue({ kind: 'deleteSquads', player: 0, squadIds: own.slice(0, Math.ceil(own.length / 2)).map((s) => s.id) });
    run(a, 8);
    for (const b of gone) expect(a.getBuilding(b.id)).toBeUndefined();
    // The AI goes on: it keeps giving orders and placing sites after the loss.
    const before = a.recorder!.length;
    run(a, 40);
    expect(a.recorder!.length).toBeGreaterThan(before);
    expect(a.buildings.some((b) => b.owner === 0 && b.type !== 'town_hall')).toBe(true);

    const save = makeSave({ options: AI_OPTIONS, world: a, humanPlayer: 0 }, 'AI delete');
    const b = load(save);
    expect(hashDiff(worldHash(a), worldHash(b))).toEqual([]);
  });
});
