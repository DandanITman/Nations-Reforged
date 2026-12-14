// The AI and its signature building (play-test round 10b, sim/ai/economy/builds.ts, sim/ai/military/signature.ts):
// it builds its nation's one in the Medieval age, and casts the power when it pays off.

import { describe, expect, it } from 'vitest';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { hash32, Rng } from '../../src/core/rng';
import { DEFAULT_RULES, MAP_SIDE } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { SIGNATURES } from '../../src/data/signatures';
import { UNIT_TYPES } from '../../src/data/units';
import { setupSkirmish } from '../../src/game/skirmish';
import { newBlackboard, type AiBlackboard } from '../../src/sim/ai/blackboard';
import { AiEconomy } from '../../src/sim/ai/economy';
import type { Mil } from '../../src/sim/ai/military/ctx';
import { useSignature } from '../../src/sim/ai/military/signature';
import { generateMap } from '../../src/sim/map/generate';
import type { Command } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { run } from './combatHelpers';
import { addBuilding, addCity, rich } from './fortsHelpers';
import { flatMap } from './helpers';

/** Player 0 an AI economy of `nation` (marked human, driven here) from the Medieval age, rich. */
function aiWorld(nation: NationId, seed: number): { world: World; think: (seconds: number, until: () => boolean) => void } {
  const players: PlayerInfo[] = [
    { id: 0, name: 'AI', nation, color: 0x2f6fdb, isHuman: true, difficulty: 'normal' },
    { id: 1, name: 'Rival', nation: nation === 'japan' ? 'england' : 'japan', color: 0xd63a2f, isHuman: true },
    { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
  ];
  const map = generateMap(seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind: 'goldenBasin', players: 2 });
  const world = new World(map, { players, seed, rules: { ...DEFAULT_RULES, map: 'goldenBasin', size: 'small', startAge: 3 } });
  setupSkirmish(world);
  const ps = world.player(0);
  for (const r of ['food', 'timber', 'stone', 'metal', 'wealth', 'knowledge'] as const) ps.resources[r] = 5000;
  const def = DIFFICULTY.normal;
  const eco = new AiEconomy(world, 0, PERSONALITY[nation], def, new Rng(hash32(seed ^ 0x9e3779b1)), newBlackboard());
  let timer = 0;
  return {
    world,
    think(seconds, until) {
      const n = Math.round(seconds / SIM_DT);
      for (let i = 0; i < n; i++) {
        world.step();
        timer -= SIM_DT;
        if (timer <= 0) {
          timer += def.think;
          eco.think(def.think);
        }
        if (until()) return;
      }
    },
  };
}

/** A bare military context for useSignature: commands go straight to the world. */
function milOf(world: World, nation: NationId, board: AiBlackboard = newBlackboard()): { m: Mil; sent: Command[] } {
  const sent: Command[] = [];
  const m = {
    world,
    me: 0,
    nation,
    board,
    issue: (cmd: Command): boolean => {
      sent.push(cmd);
      world.issue(cmd);
      return true;
    },
  } as unknown as Mil;
  return { m, sent };
}

/** Player 0 (`nation`, AI) with a finished signature building in its city, rich, in the Medieval age. */
function withSig(nation: NationId): { world: World; sig: ReturnType<typeof addBuilding> } {
  const players: PlayerInfo[] = [
    { id: 0, name: 'AI', nation, color: 0x2f6fdb, isHuman: true },
    { id: 1, name: 'Foe', nation: nation === 'japan' ? 'egypt' : 'japan', color: 0xd63a2f, isHuman: true },
  ];
  const world = new World(flatMap(400), { players, seed: 3 });
  rich(world, 0);
  world.player(0).age = 3;
  const city = addCity(world, 0, 100, 100);
  const sig = addBuilding(world, SIGNATURES[nation].id, 0, city.id, 100, 130);
  run(world, 1.1);
  return { world, sig };
}

describe('AI signature building', () => {
  it('a rich England AI in the Medieval age places its Royal Keep', () => {
    const { world, think } = aiWorld('england', 7);
    const keep = (): boolean => world.buildings.some((b) => b.owner === 0 && b.type === 'royal_keep');
    think(420, keep);
    expect(keep()).toBe(true);
    // Never another nation's signature building.
    expect(world.buildings.some((b) => b.owner === 0 && (b.type === 'castra' || b.type === 'relay_station' || b.type === 'royal_stables'))).toBe(false);
  });
});

describe('AI signature power', () => {
  it('Egypt casts the Nile Inundation as soon as it is ready, and not again on the cooldown', () => {
    const { world } = withSig('egypt');
    const { m, sent } = milOf(world, 'egypt');
    useSignature(m);
    run(world, 0.2);
    useSignature(m);
    expect(sent.filter((c) => c.kind === 'signaturePower')).toHaveLength(1);
  });

  it('England lights the beacons only when an enemy hits it near a tower or fort', () => {
    const { world, sig } = withSig('england');
    const { m, sent } = milOf(world, 'england');
    useSignature(m);
    expect(sent).toHaveLength(0);
    world.attackSpots.push({ owner: 0, region: -1, x: sig.x + 30, z: sig.z, first: world.time, last: world.time });
    useSignature(m);
    expect(sent.map((c) => c.kind)).toEqual(['signaturePower']);
  });

  it('Rome musters at peace only when the bank is deep, and at war at once', () => {
    const legion = UNIT_TYPES.find((u) => u.nation === 'rome' && u.line === 'shock' && u.role === 'military')!.id;
    const ready = (food: number, phase: AiBlackboard['phase']): number => {
      const { world } = withSig('rome');
      world.player(0).lineUnit.shock = legion;
      world.player(0).popCap = 250;
      world.player(0).resources.food = food;
      world.player(0).resources.wealth = food;
      const board = newBlackboard();
      board.phase = phase;
      const { m, sent } = milOf(world, 'rome', board);
      useSignature(m);
      return sent.length;
    };
    expect(ready(100000, 'boom')).toBe(1);
    expect(ready(300, 'boom')).toBe(0);
    expect(ready(300, 'defend')).toBe(1);
  });

  it('Japan relays only while a war army marches', () => {
    const { world } = withSig('japan');
    const board = newBlackboard();
    const { m, sent } = milOf(world, 'japan', board);
    const ids = [0, 1, 2].map((i) => world.spawnSquad(0, 'jp_yari_ashigaru', { x: 150 + i * 8, z: 100 }, 0).id);
    world.issue({ kind: 'createArmy', player: 0, squadIds: ids });
    world.issue({ kind: 'move', squadIds: ids, target: { x: 300, z: 300 }, facing: null, frontage: null });
    run(world, 0.5);
    useSignature(m);
    expect(sent).toHaveLength(0);
    board.phase = 'attack';
    useSignature(m);
    expect(sent.map((c) => c.kind)).toEqual(['signaturePower']);
  });
});
