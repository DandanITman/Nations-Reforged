// Play-test round 12 (armyjoin): "I had an army built, set to conquer a city, and 3 units stayed in base".
// Squads of an army on an attack order that stand away from its main body (left at home, joined late)
// were halted with the body whenever it fought on the march (common.ts fightBack) and then left idle by
// the order. Now they are never halted with the body and sprint to it when idle (armies/catchup.ts).

import { describe, expect, it } from 'vitest';
import { armiesOf } from '../../src/sim/armies/state';
import type { Army, ArmyOrder, City, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { addCity, flat, makeWorld } from './fortsHelpers';

function run(w: World, seconds: number, each?: () => boolean | void): boolean {
  const n = Math.round(seconds * 20);
  for (let t = 0; t < n; t++) {
    w.step();
    if (each?.() === true) return true;
  }
  return false;
}

const d = (q: Squad, x: number, z: number): number => Math.hypot(q.anchor.x - x, q.anchor.z - z);
/** Distance from `q` to the nearest living squad of `list`. */
const gap = (q: Squad, list: readonly Squad[]): number => Math.min(...list.filter((s) => !s.destroyed).map((s) => d(s, q.anchor.x, q.anchor.z)));

const MAIN = ['jp_taisho', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai', 'jp_bushi_archer', 'jp_bushi_archer', 'jp_yari_ashigaru'];
const HOME = ['jp_yari_ashigaru', 'jp_samurai', 'jp_bushi_archer'];

/**
 * An open enemy city (no walls) 170 m east of the army's main body and a band of defenders standing
 * their ground in between, close enough that the army fights them on the march; three more squads of
 * the army stand at home, some 300 m back. The owner sees everything.
 */
function scene(seed = 2): { w: World; city: City; main: Squad[]; home: Squad[]; foes: Squad[]; a: Army } {
  const w = makeWorld(flat(700), seed);
  w.vision.revealAll = true;
  addCity(w, 1, 660, 660);
  addCity(w, 0, 60, 60);
  const city = addCity(w, 1, 500, 360, 0, false);
  city.patriotAge = w.player(1).age;
  const main = MAIN.map((t, i) => w.spawnSquad(0, t, { x: 330 - Math.floor(i / 4) * 14, z: 360 + ((i % 4) - 1.5) * 14 }, Math.PI / 2));
  const home = HOME.map((t, i) => w.spawnSquad(0, t, { x: 70 + i * 14, z: 110 }, 0));
  const foes = [0, 1, 2, 3, 4].map((i) => w.spawnSquad(1, 'en_billman', { x: 385, z: 330 + i * 15 }, -Math.PI / 2));
  for (const f of foes) f.stance = 'standGround';
  w.issue({ kind: 'createArmy', player: 0, squadIds: [...main, ...home].map((q) => q.id) });
  w.step();
  return { w, city, main, home, foes, a: w.armies[w.armies.length - 1]! };
}

interface Watch {
  /** Longest stretch each home squad stood idle while far from every main squad (s). */
  idle: number[];
  /** Seconds until every home squad was within JOINED of a main squad (Infinity: never). */
  joined: number;
  /** The army fought on the way (its label said so). */
  fought: boolean;
}

/** Squads within this of a squad of the main body are with the army (m). */
const JOINED = 60;
/** A squad farther than this from every main squad is away from the army (m). */
const AWAY = 80;

function watch(w: World, a: Army, main: Squad[], home: Squad[], seconds: number): Watch {
  const idle = home.map(() => 0);
  const stretch = home.map(() => 0);
  const t0 = w.time;
  let joined = Infinity;
  let fought = false;
  run(w, seconds, () => {
    if (a.label.startsWith('Fighting')) fought = true;
    for (let i = 0; i < home.length; i++) {
      const q = home[i]!;
      const still = !q.destroyed && q.order.kind === 'hold' && !q.engaged && q.path.length === 0;
      if (still && gap(q, main) > AWAY) stretch[i]! += 0.05;
      else stretch[i] = 0;
      idle[i] = Math.max(idle[i]!, stretch[i]!);
    }
    if (joined === Infinity && home.every((q) => q.destroyed || gap(q, main) < JOINED)) joined = w.time - t0;
  });
  return { idle, joined, fought };
}

describe('army squads left at home join the attack', () => {
  it('Conquer City: squads at home do not wait there while the army fights on the march; they run to it', () => {
    const { w, city, main, home, a } = scene();
    const start = home.map((q) => ({ x: q.anchor.x, z: q.anchor.z }));
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: city.id } });
    const res = watch(w, a, main, home, 150);
    expect(res.fought).toBe(true);
    // Each home squad left home...
    for (let i = 0; i < home.length; i++) expect(d(home[i]!, start[i]!.x, start[i]!.z)).toBeGreaterThan(150);
    // ...never stood idle away from the army for more than a few seconds (one think and a little)...
    for (const s of res.idle) expect(s).toBeLessThan(4);
    // ...and reached the army well within the time (300 m at a sprint: about 70 s).
    expect(res.joined).toBeLessThan(120);
  });

  it('Attack Area: the same', () => {
    const { w, main, home, a } = scene(3);
    const order: ArmyOrder = { kind: 'attackRegion', x: 470, z: 360, r: 60 };
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order });
    const res = watch(w, a, main, home, 150);
    expect(res.fought).toBe(true);
    for (const s of res.idle) expect(s).toBeLessThan(4);
    expect(res.joined).toBeLessThan(120);
  });

  it('a squad that joins while the army fights comes to it at a sprint', () => {
    const { w, city, main, home, a } = scene(4);
    // Only the main body is in the army at first.
    w.issue({ kind: 'armyRemove', player: 0, squadIds: home.map((q) => q.id) });
    w.step();
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: city.id } });
    expect(run(w, 60, () => a.label.startsWith('Fighting'))).toBe(true);
    const late = home[0]!;
    w.issue({ kind: 'armyAdd', player: 0, army: a.id, squadIds: [late.id] });
    w.step();
    expect(late.army).toBe(a.id);
    const res = watch(w, a, main, [late], 120);
    expect(res.idle[0]!).toBeLessThan(4);
    // The army does not wait for it: by now it stands in the town and takes it (round 17), so the way is longer.
    expect(res.joined).toBeLessThan(120);
  });

  it('a squad the player ordered away from the army stays where he sent it', () => {
    const { w, city, main, home, a } = scene(5);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'conquer', city: city.id } });
    w.step();
    const kept = home[0]!;
    w.issue({ kind: 'move', squadIds: [kept.id], target: { x: 90, z: 140 }, facing: null, frontage: null });
    // The main body pushes on while they come: they reach it within 120 s, as above.
    run(w, 120);
    expect(kept.army).toBe(a.id);
    expect(d(kept, 90, 140)).toBeLessThan(15);
    // The other two came on.
    for (const q of home.slice(1)) expect(gap(q, main)).toBeLessThan(JOINED);
    expect(armiesOf(w).brains.get(a.id)).toBeDefined();
  });
});
