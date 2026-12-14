// Attack Area for squads outside armies (play-test round 11, sim/armies/groups.ts): the squads march to
// the circle, fight back on the way, attack every enemy squad and building in it, then hold; no army is
// made; a direct order takes a squad out; the order is recorded and replays to the same world. And the
// squad bar's split of a mixed selection (input/combatOrders.ts attackAreaCommands).

import { describe, expect, it } from 'vitest';
import { attackAreaRadius } from '../../src/data/armies';
import type { PlayerInfo } from '../../src/data/players';
import { areaParty, attackAreaCommands } from '../../src/input/combatOrders';
import { worldHash, hashDiff } from '../../src/save/hash';
import { areaGroupOf, areaGroups } from '../../src/sim/armies';
import type { Army, SimEvent, Squad } from '../../src/sim/types';
import { World, type CommandRecord } from '../../src/sim/World';
import { addBuilding } from './fortsHelpers';
import { flatMap } from './helpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
];

function world(seed = 1, size = 480): World {
  const map = flatMap(size);
  map.regions = [
    { id: 0, name: 'West Field', x: 80, z: size / 2 },
    { id: 1, name: 'Red Ford', x: size - 100, z: size / 2 },
  ];
  return new World(map, { players: PLAYERS, seed });
}

function run(w: World, seconds: number, each?: () => boolean | void): void {
  const n = Math.round(seconds * 20);
  for (let t = 0; t < n; t++) {
    w.step();
    if (each?.() === true) return;
  }
}

function spawn(w: World, owner: number, types: string[], x: number, z: number): Squad[] {
  return types.map((t, i) => w.spawnSquad(owner, t, { x: x - Math.floor(i / 3) * 14, z: z + ((i % 3) - 1) * 14 }, Math.PI / 2));
}

const alive = (sq: Squad): number => sq.soldiers.filter((s) => s.alive).length;
const d = (sq: Squad, x: number, z: number): number => Math.hypot(sq.anchor.x - x, sq.anchor.z - z);
const ids = (list: Squad[]): number[] => list.map((s) => s.id);

describe('Attack Area for squads outside armies', () => {
  it('clears every enemy squad and building in the circle, then holds, and makes no army', () => {
    const w = world(3);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_bushi_archer'], 200, 240);
    const foe = w.spawnSquad(1, 'en_billman', { x: 380, z: 240 }, -Math.PI / 2);
    const worker = w.spawnSquad(1, 'en_citizen', { x: 372, z: 258 }, -Math.PI / 2);
    worker.stance = 'holdFire';
    const house = addBuilding(w, 'house', 1, -1, 392, 228);
    const outside = addBuilding(w, 'house', 1, -1, 380, 330);
    w.issue({ kind: 'attackArea', player: 0, squadIds: ids(s), x: 380, z: 240, r: 35 });
    w.step();
    expect(w.armies).toHaveLength(0);
    for (const q of s) expect(q.army).toBe(-1);
    const g = areaGroupOf(w, s[0]!.id)!;
    expect(g).not.toBeNull();
    expect(g.squads).toEqual(ids(s));
    expect(g.order).toEqual({ kind: 'attackRegion', x: 380, z: 240, r: 35 });
    let hitFoe = false;
    let hitWorker = false;
    let burnt = false;
    let sentOut = false;
    run(w, 400, () => {
      if (s.some((q) => q.order.kind === 'attack' && q.order.target === foe.id)) hitFoe = true;
      if (s.some((q) => q.order.kind === 'attack' && q.order.target === worker.id)) hitWorker = true;
      if (s.some((q) => q.order.kind === 'attackBuilding' && q.order.target === house.id)) burnt = true;
      if (s.some((q) => q.order.kind === 'attackBuilding' && q.order.target === outside.id)) sentOut = true;
      return (foe.destroyed || alive(foe) === 0) && (worker.destroyed || alive(worker) === 0) && house.state === 'razed';
    });
    expect(hitFoe).toBe(true);
    expect(hitWorker).toBe(true);
    expect(burnt).toBe(true);
    expect(house.state).toBe('razed');
    expect(sentOut).toBe(false);
    expect(outside.state).toBe('done');
    run(w, 40);
    expect(g.label).toBe('Area clear, holding');
    for (const q of s) if (!q.destroyed) expect(d(q, 380, 240)).toBeLessThan(35 + 25);
    expect(w.armies).toHaveLength(0);
  });

  it('fights back when hit on the way', () => {
    const w = world(4);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_samurai'], 60, 240);
    const foe = w.spawnSquad(1, 'en_billman', { x: 170, z: 246 }, -Math.PI / 2);
    w.issue({ kind: 'attackArea', player: 0, squadIds: ids(s), x: 400, z: 240, r: 30 });
    let fought = false;
    run(w, 120, () => {
      fought = areaGroupOf(w, s[0]!.id)?.label === 'Fighting on the way';
      return fought;
    });
    expect(fought).toBe(true);
    expect(s.some((q) => q.order.kind === 'attack' && q.order.target === foe.id)).toBe(true);
  });

  it('a direct order takes a squad out; the group ends with its last squad; a new order replaces the old group', () => {
    const w = world(5);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_samurai', 'jp_bushi_archer'], 100, 240);
    w.issue({ kind: 'attackArea', player: 0, squadIds: ids(s), x: 380, z: 240, r: 35 });
    run(w, 2);
    w.issue({ kind: 'move', squadIds: [s[0]!.id], target: { x: 60, z: 60 }, facing: null, frontage: null });
    run(w, 1);
    expect(areaGroupOf(w, s[0]!.id)).toBeNull();
    expect(areaGroupOf(w, s[1]!.id)!.squads).toEqual([s[1]!.id, s[2]!.id]);
    // The squad keeps the player's move: the group never orders it again.
    expect(s[0]!.order.kind).toBe('move');
    // A new Attack Area for one of them: it leaves the old group for a new one.
    w.issue({ kind: 'attackArea', player: 0, squadIds: [s[1]!.id], x: 300, z: 100, r: 30 });
    run(w, 1);
    expect(areaGroups(w)).toHaveLength(2);
    expect(areaGroupOf(w, s[1]!.id)!.order).toEqual({ kind: 'attackRegion', x: 300, z: 100, r: 30 });
    w.issue({ kind: 'stop', squadIds: [s[2]!.id] });
    w.issue({ kind: 'createArmy', player: 0, squadIds: [s[1]!.id] });
    run(w, 1);
    expect(areaGroups(w)).toHaveLength(0);
    expect(w.armies).toHaveLength(1);
  });

  it('refuses squads in armies, enemy squads and civil squads', () => {
    const w = world(6);
    const log: SimEvent[] = [];
    const mine = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru'], 100, 240);
    const cit = w.spawnSquad(0, 'jp_citizen', { x: 90, z: 200 }, 0);
    const foe = w.spawnSquad(1, 'en_billman', { x: 300, z: 240 }, 0);
    w.issue({ kind: 'createArmy', player: 0, squadIds: [mine[0]!.id] });
    w.step();
    const seq = w.events.lastSeq;
    w.issue({ kind: 'attackArea', player: 0, squadIds: [mine[0]!.id, cit.id, foe.id], x: 200, z: 240, r: 30 });
    w.step();
    w.events.forEachSince(seq, (e) => log.push(e));
    expect(log.filter((e) => e.kind === 'refused').map((e) => (e as Extract<SimEvent, { kind: 'refused' }>).reason)).toEqual(['Select military squads outside armies']);
    expect(areaGroups(w)).toHaveLength(0);
    // The free one goes; a bad radius takes the default for the squad count.
    w.issue({ kind: 'attackArea', player: 0, squadIds: [mine[0]!.id, mine[1]!.id], x: 200, z: 240, r: Number.NaN });
    w.step();
    expect(areaGroups(w)).toHaveLength(1);
    expect(areaGroups(w)[0]!.squads).toEqual([mine[1]!.id]);
    expect(areaGroups(w)[0]!.order).toEqual({ kind: 'attackRegion', x: 200, z: 240, r: attackAreaRadius(1) });
  });

  it('is recorded and replays to the same world', () => {
    const play = (record: CommandRecord[] | null): { w: World; rec: CommandRecord[] } => {
      const w = world(9);
      w.recorder = [];
      const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_samurai', 'jp_bushi_archer'], 200, 240);
      spawn(w, 1, ['en_billman', 'en_longbowman'], 380, 240);
      addBuilding(w, 'house', 1, -1, 392, 228);
      for (let t = 0; t < 20 * 160; t++) {
        if (record === null) {
          if (t === 5) w.issue({ kind: 'attackArea', player: 0, squadIds: ids(s), x: 380, z: 240, r: 34 });
          if (t === 20 * 60) w.issue({ kind: 'move', squadIds: [s[2]!.id], target: { x: 300, z: 300 }, facing: null, frontage: null });
        } else for (const r of record) if (r.tick === w.tick) w.issue(r.cmd);
        w.step();
      }
      return { w, rec: w.recorder.slice() };
    };
    const a = play(null);
    expect(a.rec.some((r) => r.cmd.kind === 'attackArea')).toBe(true);
    const b = play(a.rec);
    expect(hashDiff(worldHash(a.w), worldHash(b.w))).toEqual([]);
    expect(b.rec).toEqual(a.rec);
  });
});

describe('the squad bar Attack Area', () => {
  it('sends free squads as a group and each army by its order, one circle for all', () => {
    const w = world(7);
    const free = spawn(w, 0, ['jp_yari_ashigaru', 'jp_samurai'], 100, 100);
    const inA = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_bushi_archer'], 100, 300);
    const inB = spawn(w, 0, ['jp_samurai'], 200, 300);
    const cit = w.spawnSquad(0, 'jp_citizen', { x: 120, z: 120 }, 0);
    w.issue({ kind: 'createArmy', player: 0, squadIds: ids(inA) });
    w.step();
    w.issue({ kind: 'createArmy', player: 0, squadIds: ids(inB) });
    w.step();
    const [a, b] = w.armies as [Army, Army];
    // Part of army A, all of army B, the free squads and a citizen.
    const sel = [free[0]!, free[1]!, inA[0]!, inB[0]!, cit];
    const p = areaParty(w, 0, sel);
    expect(ids(p.free)).toEqual(ids(free));
    expect(p.armies.map((x) => x.id)).toEqual([a.id, b.id]);
    const r = attackAreaRadius(2 + 3 + 1);
    const { cmds, refusal } = attackAreaCommands(w, 0, sel, 250, 250);
    expect(refusal).toBeNull();
    expect(cmds).toEqual([
      { kind: 'attackArea', player: 0, squadIds: ids(free), x: 250, z: 250, r },
      { kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'attackRegion', x: 250, z: 250, r } },
      { kind: 'armyOrder', player: 0, army: b.id, order: { kind: 'attackRegion', x: 250, z: 250, r } },
    ]);
    for (const c of cmds) w.issue(c);
    w.step();
    expect(a.order).toEqual({ kind: 'attackRegion', x: 250, z: 250, r });
    expect(b.order).toEqual({ kind: 'attackRegion', x: 250, z: 250, r });
    expect(areaGroupOf(w, free[0]!.id)!.squads).toEqual(ids(free));
    expect(w.armies).toHaveLength(2);
    // Only civil squads: refused.
    expect(attackAreaCommands(w, 0, [cit], 250, 250)).toEqual({ cmds: [], refusal: 'Select military squads first' });
  });
});
