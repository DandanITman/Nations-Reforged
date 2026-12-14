// Priest and scout tasks that cannot reach their target (docs/TECH.md section 30): after 2 path
// searches in a row that find no way nearer, the task gives up with a 'refused' event ("Cannot reach
// it"); a target with a way in is still reached.

import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../../src/data/maps';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import type { MapSite } from '../../src/sim/map/types';
import { setupObjectives, squadTask } from '../../src/sim/objectives';
import { UNREACHABLE } from '../../src/sim/objectives/tasks';
import type { SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

const WITH_NEUTRAL: PlayerInfo[] = [...PLAYERS, { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true }];

/** A quiet world with the given objective sites. */
function taskWorld(sites: MapSite[]): World {
  const map = flatMap(640);
  map.sites = sites;
  const world = new World(map, { players: WITH_NEUTRAL, seed: 11, rules: { ...DEFAULT_RULES } });
  for (const p of world.players) setupSkirmishPlayer(world, p.id);
  setupObjectives(world);
  for (const ps of world.playerStates) ps.governor = 'off';
  return world;
}

/**
 * Block a ring of nav cells between radius r0 and r1 round (x, z): an island nobody can walk onto, or
 * (with `gap`, half an angle in radians) one with a way in on the west.
 */
function moat(world: World, x: number, z: number, r0: number, r1: number, gap = 0): void {
  const nav = world.map.nav;
  for (let cz = 0; cz < nav.rows; cz++) {
    for (let cx = 0; cx < nav.cols; cx++) {
      const px = (cx + 0.5) * nav.cell - x;
      const pz = (cz + 0.5) * nav.cell - z;
      const d = Math.hypot(px, pz);
      if (d < r0 || d > r1) continue;
      if (gap > 0 && Math.abs(Math.atan2(pz, -px)) < gap) continue;
      nav.setCell(cx, cz, 0);
    }
  }
}

function run(world: World, seconds: number, until?: (e: SimEvent) => boolean): SimEvent[] {
  const log: SimEvent[] = [];
  let seq = world.events.lastSeq;
  let done = false;
  for (let t = 0; t < Math.round(seconds * 20) && !done; t++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => {
      log.push(e);
      if (until?.(e)) done = true;
    });
  }
  return log;
}

const refusals = (log: SimEvent[], owner: number): string[] =>
  log.filter((e): e is Extract<SimEvent, { kind: 'refused' }> => e.kind === 'refused' && e.owner === owner).map((e) => e.reason);

const relicSite = (x: number, z: number): MapSite => ({ kind: 'relicSite', x, z, rot: 0, nation: '' });

describe('tasks that cannot reach their target', () => {
  it('a priest gives up on a relic on an island: refused once, the task ends, the relic stays', () => {
    const world = taskWorld([relicSite(300, 400)]);
    const r = world.relics[0]!;
    moat(world, 300, 400, 10, 18);
    const priest = world.spawnSquad(0, 'jp_priest', { x: 240, z: 400 }, 0);
    world.issue({ kind: 'pickRelic', squadIds: [priest.id], relic: r.id });
    run(world, 0.1);
    expect(squadTask(world, priest.id)).toEqual({ kind: 'pick', target: r.id });
    const start = world.time;
    const log = run(world, 120, (e) => e.kind === 'refused');
    expect(refusals(log, 0)).toEqual([UNREACHABLE]);
    expect(squadTask(world, priest.id)).toBeNull();
    expect(r.carrier).toBe(-1);
    // It walked up to the water's edge first (about a minute at a priest's pace), then gave up after
    // two more searches from there.
    expect(Math.hypot(priest.anchor.x - 300, priest.anchor.z - 400)).toBeLessThan(25);
    expect(world.time - start).toBeLessThan(90);
    // Nothing more is said.
    expect(refusals(run(world, 30), 0)).toEqual([]);
  });

  it('a scout gives up on ruins it cannot reach', () => {
    const world = taskWorld([{ kind: 'ruins', x: 320, z: 380, rot: 0, nation: '' }]);
    const o = world.objectives.find((q) => q.kind === 'ruins')!;
    moat(world, 320, 380, 12, 20);
    const scout = world.spawnSquad(0, 'jp_scout', { x: 260, z: 380 }, 0);
    world.issue({ kind: 'exploreRuin', squadIds: [scout.id], objective: o.id });
    const log = run(world, 120, (e) => e.kind === 'refused');
    expect(refusals(log, 0)).toEqual([UNREACHABLE]);
    expect(squadTask(world, scout.id)).toBeNull();
    expect(o.used).toBe(false);
  });

  it('a relic behind water with a way in is still reached', () => {
    const world = taskWorld([relicSite(300, 400)]);
    const r = world.relics[0]!;
    // The way in faces west; the priest starts east, so it must walk round.
    moat(world, 300, 400, 10, 18, 0.5);
    const priest = world.spawnSquad(0, 'jp_priest', { x: 360, z: 400 }, 0);
    world.issue({ kind: 'pickRelic', squadIds: [priest.id], relic: r.id });
    const log = run(world, 120, (e) => e.kind === 'relicTaken');
    expect(refusals(log, 0)).toEqual([]);
    expect(r.carrier).toBe(priest.id);
  });
});
