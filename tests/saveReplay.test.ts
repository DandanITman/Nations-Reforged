// Save and load by replay (docs/TECH.md section 17): a small AI-free skirmish with scripted commands is
// saved, stored as JSON, loaded into a new match and replayed to a world with the same fingerprint; the
// loaded match records on (a save of it replays true as well); orders waiting at the save come back; sim
// queued commands (match setup, sim parts during a tick) are not issued twice; an older save version is
// refused; the replay runs in chunks under its frame budget; the replay check tool agrees.

import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../src/data/maps';
import { PLAYER_COLORS, type PlayerInfo } from '../src/data/players';
import type { GameOptions } from '../src/game/Game';
import { createMatch } from '../src/game/match';
import { setupSkirmish } from '../src/game/skirmish';
import { checkSave, makeSave, readSave, SAVE_VERSION, setSaveStore, writeSave, type SaveGame } from '../src/save';
import { checkReplay, checkSnapshot, checkText } from '../src/save/check';
import { hashDiff, worldHash } from '../src/save/hash';
import { CommandRecorder } from '../src/save/recorder';
import { Replay, REPLAY_BUDGET_MS } from '../src/save/replay';
import { MemorySaveStore } from '../src/save/store';
import { countIssued } from '../src/save/tap';
import { checkPlacement } from '../src/sim/cities';
import { PLANT_FOREST } from '../src/data/districts';
import { TREE_SAPLING, TREE_STANDING, treesOf } from '../src/sim/economy/trees';
import type { Command } from '../src/sim/types';
import { SIM_DT, World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

const LOBBY: PlayerInfo[] = [
  { id: 0, name: 'Ann', nation: 'japan', color: PLAYER_COLORS[0]!, isHuman: true },
  // Two humans: no AI thinks, so the scripted commands are the whole record.
  { id: 1, name: 'Bea', nation: 'egypt', color: PLAYER_COLORS[1]!, isHuman: true },
];

const OPTIONS: GameOptions = {
  seed: 4242,
  debug: false,
  mode: 'skirmish',
  rules: { ...DEFAULT_RULES, map: 'goldenBasin', size: 'small' },
  players: LOBBY,
};

/** Squads of `owner` with role `role`. */
const squadsOf = (world: World, owner: number, role: string): number[] =>
  world.squads.filter((s) => s.owner === owner && s.type.role === role).map((s) => s.id);

const townHall = (world: World, owner: number): number => world.buildings.find((b) => b.owner === owner && b.type === 'town_hall')!.id;

/** A free barracks spot `r` m from `owner`'s Town Hall, scanning from angle `from`, or null (deterministic). */
function siteNear(world: World, owner: number, r: number, from = 0): { x: number; z: number } | null {
  const th = world.getBuilding(townHall(world, owner))!;
  for (let i = 0; i < 48; i++) {
    const a = from + (i / 48) * Math.PI * 2;
    const x = th.x + Math.cos(a) * r;
    const z = th.z + Math.sin(a) * r;
    if (checkPlacement(world, owner, 'barracks', x, z, 0).ok) return { x, z };
  }
  return null;
}

/** The scripted orders of tick `t` (the same on any world that ran the same match). */
function script(world: World, t: number): Command[] {
  const map = world.map;
  const out: Command[] = [];
  switch (t) {
    case 4:
      out.push({ kind: 'move', squadIds: squadsOf(world, 0, 'scout'), target: { x: map.width / 2, z: map.depth / 2 }, facing: null, frontage: null });
      out.push({ kind: 'train', player: 0, building: townHall(world, 0), typeId: 'jp_citizen', count: 2 });
      break;
    case 30:
      out.push({ kind: 'setFormation', squadIds: squadsOf(world, 0, 'citizen'), formation: 'loose' });
      out.push({ kind: 'setGovernor', player: 1, focus: 'boom', weights: null });
      break;
    case 61:
      out.push({ kind: 'move', squadIds: squadsOf(world, 1, 'scout'), target: { x: map.width * 0.4, z: map.depth * 0.6 }, facing: 1.2, frontage: null });
      out.push({ kind: 'autoFarms', player: 0, city: world.player(0).capital });
      break;
    case 100:
      // Auto Scout drives the scout from inside the tick: a replay must rebuild the same rides.
      out.push({ kind: 'setAutoScout', squadIds: squadsOf(world, 1, 'scout'), on: true });
      break;
    case 140:
      out.push({ kind: 'setStance', squadIds: squadsOf(world, 1, 'scout'), stance: 'holdFire' });
      out.push({ kind: 'setRepeat', player: 1, building: townHall(world, 1), typeId: 'eg_citizen' });
      break;
    case 200:
      // Shift queue (TECH 32): queued moves and a queued build replay too.
      out.push({ kind: 'move', squadIds: squadsOf(world, 1, 'citizen'), target: { x: map.width * 0.5, z: map.depth * 0.5 }, facing: null, frontage: null });
      out.push({ kind: 'move', squadIds: squadsOf(world, 1, 'citizen'), target: { x: map.width * 0.55, z: map.depth * 0.45 }, facing: null, frontage: null, queue: true });
      break;
    case 210:
      out.push({ kind: 'move', squadIds: squadsOf(world, 1, 'citizen'), target: { x: map.width * 0.45, z: map.depth * 0.5 }, facing: 0.5, frontage: 12, queue: true });
      break;
    case 5: {
      // A site, then a Shift site the same builders go on to (before the farms take the timber).
      const crew = squadsOf(world, 0, 'citizen').slice(0, 2);
      const a = siteNear(world, 0, 28);
      const b = siteNear(world, 0, 28, Math.PI);
      if (a) out.push({ kind: 'build', player: 0, squadIds: crew, building: 'barracks', x: a.x, z: a.z, rot: 0 });
      if (b) out.push({ kind: 'build', player: 0, squadIds: crew, building: 'barracks', x: b.x, z: b.z, rot: 0, queue: true });
      break;
    }
    case 260:
      out.push({ kind: 'setGovernor', player: 0, focus: 'balanced', weights: null });
      out.push({ kind: 'setStance', squadIds: squadsOf(world, 0, 'scout'), stance: 'defensive' });
      break;
    case 420:
      out.push({ kind: 'move', squadIds: squadsOf(world, 0, 'scout'), target: { x: map.width * 0.3, z: map.depth * 0.3 }, facing: null, frontage: null });
      break;
  }
  return out;
}

/** Run `world` to tick `end`, issuing the script before each tick (as the UI would between frames). */
function play(world: World, end: number): void {
  while (world.tick < end) {
    for (const cmd of script(world, world.tick)) world.issue(cmd);
    world.step(SIM_DT);
  }
}

/** Load `save` the way the game does: a match from its options, then the replay in budgeted chunks. */
function load(save: SaveGame, budgetMs = REPLAY_BUDGET_MS): { world: World; replay: Replay; chunks: number } {
  const match = createMatch(save.options);
  const replay = new Replay(match.world, save, match.setupQueued);
  expect(match.world.replaying).toBe(true);
  let chunks = 0;
  while (!replay.done) {
    expect(replay.run(budgetMs)).toBeGreaterThan(0);
    chunks++;
  }
  replay.finish();
  return { world: match.world, replay, chunks };
}

describe('save and load', () => {
  it('preserves the original truce and raid settings on replay and accepts old saves without them', () => {
    const options = { ...OPTIONS, rules: { ...OPTIONS.rules!, peaceMinutes: 15, raiders: false } };
    const world = createMatch(options).world;
    while (world.tick < 25) world.step();
    const save: SaveGame = JSON.parse(JSON.stringify(makeSave({ world, options, humanPlayer: 0 }, 'Treaty')));
    expect(checkSave(save)).toBe('');
    const replayed = load(save).world;
    expect(replayed.rules).toMatchObject({ peaceMinutes: 15, raiders: false });
    expect(replayed.time).toBe(world.time);
    save.options.rules!.peaceMinutes = -10;
    expect(checkSave(save)).toMatch(/damaged/);
    delete save.options.rules!.peaceMinutes;
    delete save.options.rules!.raiders;
    expect(checkSave(save)).toBe('');
    expect(load(save).world.rules).toMatchObject({ peaceMinutes: 0, raiders: true });
  });

  it('replays targeted forest planting from a save while the grove is growing', () => {
    const options: GameOptions = { ...OPTIONS, players: [{ ...LOBBY[0]!, nation: 'haudenosaunee' }, LOBBY[1]!] };
    const world = createMatch(options).world;
    const hall = world.getBuilding(townHall(world, 0))!;
    const first = world.map.trees.length;
    const target = { x: hall.x + 30, z: hall.z };
    world.issue({ kind: 'districtProject', player: 0, building: hall.id, project: PLANT_FOREST.id, target });
    while (world.tick < 100) world.step();
    expect(world.map.trees.length - first).toBeGreaterThanOrEqual(8);
    expect(treesOf(world).stage[first]).toBe(TREE_SAPLING);
    const save = makeSave({ world, options, humanPlayer: 0 }, 'Growing forest');
    const { world: loaded, replay } = load(JSON.parse(JSON.stringify(save)));
    expect(replay.mismatches).toBe(0);
    expect(worldHash(loaded)).toEqual(worldHash(world));
    expect(loaded.map.trees.slice(first)).toEqual(world.map.trees.slice(first));
    while (world.tick < 750) {
      world.step();
      loaded.step();
    }
    expect(treesOf(loaded).stage[first]).toBe(TREE_STANDING);
    expect(loaded.getBuilding(hall.id)?.plantReadyAt).toBeUndefined();
    expect(worldHash(loaded)).toEqual(worldHash(world));
  });

  it('retains the opening balance of a pre-market save through a second save', async () => {
    setSaveStore(new MemorySaveStore());
    try {
      const world = createMatch(OPTIONS).world;
      expect(world.player(0).resources.wealth).toBe(0);
      const save = makeSave({ options: OPTIONS, world, humanPlayer: 0 }, 'Old start');
      delete save.options.openingWealth;
      const slot = await writeSave(save);
      const loaded = (await readSave(slot.id))!;
      const old = createMatch(loaded.options).world;
      expect(old.player(0).resources.wealth).toBe(100);
      expect(old.player(1).resources.wealth).toBe(100);
      expect(makeSave({ world: old, options: loaded.options, humanPlayer: 0 }, 'Continued').options.openingWealth).toBe(100);
    } finally {
      setSaveStore(null);
    }
  });

  it('replays a stored save to the same world, and the loaded match records on', async () => {
    setSaveStore(new MemorySaveStore());
    try {
      const a = createMatch(OPTIONS).world;
      expect(a.recorder).toBeInstanceOf(CommandRecorder);
      play(a, 300);
      // The Shift orders took: two sites, the second waiting in a job queue (or begun).
      expect(a.buildings.filter((x) => x.owner === 0 && x.type === 'barracks')).toHaveLength(2);
      const recorded = a.recorder!.length;
      // 10 scripted orders before tick 300 (and whatever the setup queued).
      expect(recorded).toBeGreaterThanOrEqual(10);
      const save = makeSave({ options: OPTIONS, world: a, humanPlayer: 0 }, '  My  first save ');
      expect(save.version).toBe(SAVE_VERSION);
      expect(save.name).toBe('My first save');
      expect(save.tick).toBe(300);
      expect(save.summary).toBe('Golden Basin, Ancient Age, 00:15');
      // A deep copy: the match going on never changes the save.
      expect(save.log).toEqual(a.recorder!.slice());
      expect(save.log[0]!.cmd).not.toBe(a.recorder![0]!.cmd);
      expect(save.options).toEqual({ ...OPTIONS, openingWealth: 0 });
      expect(save.options).not.toBe(OPTIONS);
      expect(checkSave(save)).toBe('');

      // Through the store (JSON text) and back.
      const slot = await writeSave(save);
      const stored = (await readSave(slot.id))!;
      expect(stored).toEqual(save);

      const hashA = worldHash(a);
      const { world: b, replay } = load(stored);
      expect(b.tick).toBe(300);
      expect(b.replaying).toBe(false);
      expect(replay.mismatches).toBe(0);
      expect(hashDiff(hashA, worldHash(b))).toEqual([]);
      // The old record is back in the recorder: a later save holds everything.
      expect(b.recorder).toBeInstanceOf(CommandRecorder);
      expect(b.recorder!.slice()).toEqual(a.recorder!.slice());

      // Both go on with the same orders and stay the same.
      play(a, 520);
      play(b, 520);
      expect(a.recorder!.length).toBeGreaterThan(recorded);
      expect(b.recorder!.slice()).toEqual(a.recorder!.slice());
      expect(hashDiff(worldHash(a), worldHash(b))).toEqual([]);

      // A save of the loaded match replays to it as well.
      const again = makeSave({ options: OPTIONS, world: b, humanPlayer: 0 }, 'Second');
      const { world: c } = load(again);
      expect(worldHash(c).all).toBe(worldHash(b).all);
    } finally {
      setSaveStore(null);
    }
  });

  it('keeps orders given after the last tick (an active pause) and gives them again on load', () => {
    const a = createMatch(OPTIONS).world;
    play(a, 80);
    // The player gives an order while the sim is paused, then saves.
    const order: Command = { kind: 'move', squadIds: squadsOf(a, 0, 'scout'), target: { x: 100, z: 120 }, facing: null, frontage: null };
    a.issue(order);
    const save = makeSave({ options: OPTIONS, world: a, humanPlayer: 0, waiting: [order] }, 'Paused');
    expect(save.log[save.log.length - 1]).toEqual({ tick: 80, cmd: order });

    const match = createMatch(save.options);
    const replay = new Replay(match.world, save, match.setupQueued);
    replay.runAll();
    const given: Command[] = [];
    replay.finish((cmd) => {
      given.push(cmd);
      match.world.issue(cmd);
    });
    expect(given).toEqual([order]);
    // Not part of the old record: it is recorded when it applies.
    expect(match.world.recorder!.length).toBe(a.recorder!.length);
    for (let i = 0; i < 40; i++) {
      a.step(SIM_DT);
      match.world.step(SIM_DT);
    }
    expect(hashDiff(worldHash(a), worldHash(match.world))).toEqual([]);
    expect(match.world.recorder!.slice()).toEqual(a.recorder!.slice());
  });

  it('refuses saves from other versions and damaged saves with a clear message', () => {
    const a = createMatch(OPTIONS).world;
    play(a, 10);
    const save = makeSave({ options: OPTIONS, world: a, humanPlayer: 0 }, 'x');
    expect(checkSave({ ...save, version: SAVE_VERSION - 1 })).toMatch(/older version of the game/);
    expect(checkSave({ ...save, version: 0 })).toMatch(/save version 0/);
    expect(checkSave({ ...save, version: SAVE_VERSION + 1 })).toMatch(/newer version/);
    expect(checkSave(null)).toMatch(/damaged/);
    expect(checkSave({ ...save, log: 'nope' })).toMatch(/damaged/);
    expect(checkSave({ ...save, tick: -1 })).toMatch(/damaged/);
    expect(checkSave({ ...save, log: [{ tick: 1 }] })).toMatch(/damaged/);
  });

  it('a match without a record cannot be saved', () => {
    const a = createMatch(OPTIONS).world;
    a.recorder = null;
    expect(() => makeSave({ options: OPTIONS, world: a, humanPlayer: 0 }, 'x')).toThrow(/cannot be saved/);
  });
});

/** A flat test world with a skirmish start; `extra` runs in the setup (its commands apply at tick 0). */
function flatWorld(extra: (w: World) => void): { world: World; setupQueued: number } {
  const world = new World(flatMap(320), { players: PLAYERS.map((p) => ({ ...p, isHuman: true })), seed: 9 });
  world.recorder = new CommandRecorder();
  const setupQueued = countIssued(world, () => {
    setupSkirmish(world);
    extra(world);
  });
  return { world, setupQueued };
}

/** A setup order (player 1 trains no other citizen, so a second copy would show). */
const trainAtStart = (w: World): void => {
  w.issue({ kind: 'train', player: 1, building: townHall(w, 1), typeId: 'en_citizen', count: 1 });
};

/**
 * Commands the sim queues itself during a tick, like an army's brain: always, so a replay queues them
 * again. And an AI's: only outside a replay (its commands come from the record).
 */
function withSimOrders(world: World): void {
  const step = world.step.bind(world);
  world.step = (dt?: number): void => {
    step(dt);
    if (world.tick % 25 === 0) world.issue({ kind: 'train', player: 0, building: townHall(world, 0), typeId: 'jp_citizen', count: 1 });
    if (!world.replaying && world.tick % 40 === 0) {
      world.issue({ kind: 'setStance', squadIds: squadsOf(world, 1, 'scout'), stance: world.tick % 80 === 0 ? 'aggressive' : 'holdFire' });
    }
  };
}

describe('sim queued commands', () => {
  it('are not issued twice: setup orders and orders queued during a tick', () => {
    const a = flatWorld(trainAtStart);
    expect(a.setupQueued).toBe(1);
    withSimOrders(a.world);
    for (let i = 0; i < 300; i++) a.world.step(SIM_DT);
    const save = makeSave({ options: OPTIONS, world: a.world, humanPlayer: 0 }, 'flat');
    // Setup, the sim's own and the "AI" orders are all in the record.
    // 1 at setup, 11 sim orders applied (the 12th waits for tick 301) and 7 "AI" orders.
    expect(save.log.length).toBe(1 + 11 + 7);

    const b = flatWorld(trainAtStart);
    withSimOrders(b.world);
    const replay = new Replay(b.world, save, b.setupQueued);
    replay.runAll();
    replay.finish();
    expect(replay.mismatches).toBe(0);
    expect(hashDiff(worldHash(a.world), worldHash(b.world))).toEqual([]);

    // Without knowing the setup's command, the replay would train twice: the check notices.
    const c = flatWorld(trainAtStart);
    withSimOrders(c.world);
    const blind = new Replay(c.world, save, 0);
    blind.runAll();
    expect(worldHash(c.world).all).not.toBe(worldHash(a.world).all);
  });
});

describe('replay chunks', () => {
  it('stop before the budget would be passed, and always make progress', () => {
    const a = createMatch(OPTIONS).world;
    play(a, 200);
    const save = makeSave({ options: OPTIONS, world: a, humanPlayer: 0 }, 'chunks');

    // A fake clock: every tick costs 1 ms.
    const match = createMatch(save.options);
    const replay = new Replay(match.world, save, match.setupQueued);
    let clock = 0;
    const now = (): number => clock;
    const realStep = match.world.step.bind(match.world);
    match.world.step = (dt?: number): void => {
      realStep(dt);
      clock += 1;
    };
    const sizes: number[] = [];
    let last = 0;
    while (!replay.done) {
      const start = clock;
      const n = replay.run(12, now);
      sizes.push(n);
      expect(clock - start).toBeLessThanOrEqual(12);
      expect(replay.progress).toBeGreaterThan(last);
      last = replay.progress;
    }
    expect(replay.progress).toBe(1);
    expect(sizes.reduce((s, n) => s + n, 0)).toBe(200);
    // At 1 ms a tick, a 12 ms chunk stops after 11 ticks (the next one would reach the budget).
    expect(sizes[0]).toBe(11);
    // A budget smaller than one tick still steps once per chunk.
    const tiny = createMatch(save.options);
    const slow = new Replay(tiny.world, save, tiny.setupQueued);
    expect(slow.run(0)).toBe(1);
    expect(slow.run(0)).toBe(1);
    slow.runAll();
    replay.finish();
    slow.finish();
    expect(worldHash(tiny.world).all).toBe(worldHash(match.world).all);
    expect(worldHash(a).all).toBe(worldHash(match.world).all);
  });

  it.skipIf(!process.env.PERF)('stay under the frame budget on the wall clock', () => {
    const a = createMatch(OPTIONS).world;
    play(a, 1200);
    const save = makeSave({ options: OPTIONS, world: a, humanPlayer: 0 }, 'perf');
    const match = createMatch(save.options);
    const replay = new Replay(match.world, save, match.setupQueued);
    // A chunk cannot split a tick: time each one, so a lone slow tick (a garbage collection, a busy
    // machine) is told apart from a chunk that went on when it should have stopped.
    let lastTick = 0;
    const realStep = match.world.step.bind(match.world);
    match.world.step = (dt?: number): void => {
      const t0 = performance.now();
      realStep(dt);
      lastTick = performance.now() - t0;
    };
    const times: number[] = [];
    while (!replay.done) {
      const t0 = performance.now();
      replay.run(REPLAY_BUDGET_MS);
      const t = performance.now() - t0;
      times.push(t);
      // Every tick but the last started under the budget.
      expect(t - lastTick).toBeLessThan(REPLAY_BUDGET_MS + 1);
    }
    expect(times.length).toBeGreaterThan(1);
    // Most chunks end under the budget with a small margin.
    times.sort((x, y) => x - y);
    expect(times[Math.floor(times.length / 2)]!).toBeLessThan(REPLAY_BUDGET_MS + 2);
  });
});

describe('replay check tool', () => {
  it('agrees on a healthy record and names the parts that differ on a broken one', () => {
    const a = createMatch(OPTIONS).world;
    play(a, 240);
    const snap = checkSnapshot(a, OPTIONS);
    const ok = checkReplay(snap);
    expect(ok.ok).toBe(true);
    expect(ok.diff).toEqual([]);
    expect(ok.mismatches).toBe(0);
    expect(checkText(ok)).toMatch(/^Replay check OK at tick 240/);

    // Drop the scout's first move from the record: the replayed world differs, the soldiers first.
    const broken = { ...snap, log: snap.log.filter((r) => !(r.tick === 4 && r.cmd.kind === 'move')) };
    const bad = checkReplay(broken);
    expect(bad.ok).toBe(false);
    expect(bad.diff).toContain('soldiers');
    expect(bad.diff).toContain('squads');
    expect(checkText(bad)).toMatch(/^Replay check FAILED at tick 240: .*soldiers/);
  });
});
