// Play-test round 12: a line upgrade is researched like a tech. A save taken while the upgrade runs replays
// to the same world (the 'upgradeLine' orders, one naming its building and one naming none as records before
// round 12 do), and both matches finish it the same way.

import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../src/data/maps';
import { PLAYER_COLORS, type PlayerInfo } from '../src/data/players';
import type { GameOptions } from '../src/game/Game';
import { createMatch } from '../src/game/match';
import { makeSave } from '../src/save';
import { hashDiff, worldHash } from '../src/save/hash';
import { Replay } from '../src/save/replay';
import { checkPlacement } from '../src/sim/cities';
import { lineUpgradeFor, researchItems, researchPlanned } from '../src/sim/economy';
import type { Building, Command } from '../src/sim/types';
import { SIM_DT, World } from '../src/sim/World';

const LOBBY: PlayerInfo[] = [
  { id: 0, name: 'Ann', nation: 'japan', color: PLAYER_COLORS[0]!, isHuman: true },
  // Two humans: no AI thinks, so the scripted commands are the whole record.
  { id: 1, name: 'Bea', nation: 'egypt', color: PLAYER_COLORS[1]!, isHuman: true },
];

const OPTIONS: GameOptions = {
  seed: 777,
  debug: false,
  mode: 'skirmish',
  rules: { ...DEFAULT_RULES, map: 'goldenBasin', size: 'small', startAge: 2, resources: 'high' },
  players: LOBBY,
};

const hallOf = (world: World): Building => world.buildings.find((b) => b.owner === 0 && b.type === 'town_hall')!;
const barracksOf = (world: World): Building | undefined => world.buildings.find((b) => b.owner === 0 && b.type === 'barracks');

/** The scripted orders of tick `t`: a barracks, then the spear and shock upgrades once it stands. */
function script(world: World, t: number): Command[] {
  const out: Command[] = [];
  if (t === 5) {
    const th = hallOf(world);
    const crew = world.squads.filter((s) => s.owner === 0 && s.type.role === 'citizen').map((s) => s.id);
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const x = th.x + Math.cos(a) * 28;
      const z = th.z + Math.sin(a) * 28;
      if (!checkPlacement(world, 0, 'barracks', x, z, 0).ok) continue;
      out.push({ kind: 'build', player: 0, squadIds: crew, building: 'barracks', x, z, rot: 0 });
      break;
    }
  }
  const b = barracksOf(world);
  if (b !== undefined && b.state === 'done' && b.research === null && world.player(0).lineUnit.spear !== undefined) {
    if (lineUpgradeFor(world, 0, 'spear') !== null && !researchPlanned(world, 0, 'line:spear')) {
      out.push({ kind: 'upgradeLine', player: 0, line: 'spear', building: b.id });
      // As a record before round 12 has it: no building.
      if (lineUpgradeFor(world, 0, 'shock') !== null) out.push({ kind: 'upgradeLine', player: 0, line: 'shock' });
    }
  }
  return out;
}

function play(world: World, end: number, until?: () => boolean): void {
  while (world.tick < end) {
    for (const cmd of script(world, world.tick)) world.issue(cmd);
    world.step(SIM_DT);
    if (until?.()) return;
  }
}

describe('line upgrade research: save and load', () => {
  it('replays a save taken while the upgrade runs, and both matches finish it alike', () => {
    const a = createMatch(OPTIONS).world;
    const ps = a.player(0);
    const before = { spear: ps.lineUnit.spear, shock: ps.lineUnit.shock };
    const spear = lineUpgradeFor(a, 0, 'spear');
    const shock = lineUpgradeFor(a, 0, 'shock');
    expect(spear).not.toBeNull();
    expect(shock).not.toBeNull();
    play(a, 6000, () => researchPlanned(a, 0, 'line:spear'));
    const b0 = barracksOf(a)!;
    expect(researchItems(b0).map((i) => i.id)).toEqual(['line:spear', 'line:shock']);
    expect(b0.research!.typeId).toBe(spear!.typeId);
    const started = a.tick;
    // Halfway through, save.
    play(a, started + Math.round(spear!.time / 2 / SIM_DT));
    expect(ps.lineUnit.spear).toBe(before.spear);
    const save = makeSave({ options: OPTIONS, world: a, humanPlayer: 0 }, 'Upgrading');
    expect(save.log.some((r) => r.cmd.kind === 'upgradeLine')).toBe(true);

    const match = createMatch(save.options);
    const replay = new Replay(match.world, save, match.setupQueued);
    replay.runAll();
    replay.finish();
    const b = match.world;
    expect(replay.mismatches).toBe(0);
    expect(b.tick).toBe(a.tick);
    expect(hashDiff(worldHash(a), worldHash(b))).toEqual([]);
    expect(researchItems(barracksOf(b)!)).toEqual(researchItems(b0));

    // Both go on past the end of both upgrades and stay the same.
    const end = a.tick + Math.round((spear!.time + shock!.time + 4) / SIM_DT);
    play(a, end);
    play(b, end);
    expect(ps.lineUnit.spear).toBe(spear!.typeId);
    expect(ps.lineUnit.shock).toBe(shock!.typeId);
    expect(b.player(0).lineUnit).toEqual(ps.lineUnit);
    expect(researchItems(barracksOf(b)!)).toEqual([]);
    expect(hashDiff(worldHash(a), worldHash(b))).toEqual([]);
  });
});
