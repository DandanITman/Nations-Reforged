// Play-test round 16, battleline: a hand-picked group of plain squads (no army) sent with an attack move or
// an attack order meets an enemy force as a battle line (combat/groupLine.ts), not as a march box or a
// stream. Measured at the first swing: the own squad centres across the way to the enemy against along it
// (all squads, and the hand-to-hand ones: archers stand 13 m behind by design, riders flank). Before (no line
// group), seeds 1 and 2: attack move all 0.98 and 0.99, hand 1.93 and 1.95; attack order all 0.47 and 0.46,
// hand 0.46 and 0.46 (a stream at the target). After: attack move all 1.86, hand 2.63 and 2.68; attack
// order all 1.55 and 1.58, hand 2.81 and 2.80. Set SCENARIO_OUT to a file path to write the numbers there.

import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import { lineGroupCount } from '../../src/sim/combat/groupLine';
import type { Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { run } from './combatHelpers';
import { flatMap } from './helpers';

const OUT = process.env.SCENARIO_OUT;
const say = (line: string): void => {
  if (OUT !== undefined && OUT !== '') appendFileSync(OUT, `${line}\n`);
};

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'england', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'japan', color: 0xd63a2f, isHuman: true },
];

/** 3 melee, 2 spears, 2 archers, 1 cavalry a side. */
const SIDE_A = ['en_man_at_arms', 'en_man_at_arms', 'en_man_at_arms', 'en_billman', 'en_billman', 'en_longbowman', 'en_longbowman', 'en_knight'];
const SIDE_B = ['jp_sohei', 'jp_sohei', 'jp_sohei', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_bushi_archer', 'jp_bushi_archer', 'jp_mounted_samurai'];

/** A loose block of 4 columns round (x, z), facing f (scenarioBattleline.test.ts spawnSide). */
function spawnSide(w: World, player: number, types: string[], x: number, z: number, f: number): Squad[] {
  const cols = 4;
  const rows = Math.ceil(types.length / cols);
  return types.map((t, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    const dx = (c - (cols - 1) / 2) * 18;
    const dz = (r - (rows - 1) / 2) * 16 * (f === 0 ? -1 : 1);
    return w.spawnSquad(player, t, { x: x + dx, z: z + dz }, f);
  });
}

const centreOf = (sq: Squad): { x: number; z: number } => {
  const men = sq.soldiers.filter((s) => s.alive);
  return { x: men.reduce((n, s) => n + s.pos.x, 0) / men.length, z: men.reduce((n, s) => n + s.pos.z, 0) / men.length };
};

/** True for a hand-to-hand squad (foot or riders, no ranged weapon). */
const hand = (sq: Squad): boolean => sq.type.ranged === null;

/** Own squad centres (those `which` keeps) across the way to the enemy (width) and along it (depth), max to min. */
function spread(A: Squad[], B: Squad[], which: (sq: Squad) => boolean = () => true): { width: number; depth: number } {
  const a = A.filter((s) => !s.destroyed && which(s)).map(centreOf);
  const b = B.filter((s) => !s.destroyed).map(centreOf);
  const ax = a.reduce((n, p) => n + p.x, 0) / a.length;
  const az = a.reduce((n, p) => n + p.z, 0) / a.length;
  const bx = b.reduce((n, p) => n + p.x, 0) / b.length;
  const bz = b.reduce((n, p) => n + p.z, 0) / b.length;
  const l = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / l;
  const uz = (bz - az) / l;
  const across = a.map((p) => p.x * uz - p.z * ux);
  const along = a.map((p) => p.x * ux + p.z * uz);
  return { width: Math.max(...across) - Math.min(...across), depth: Math.max(...along) - Math.min(...along) };
}

/** England's 8 plain squads at z 170, Japan's army of 8 holding at z 300 (130 m off). */
function setup(seed: number): { w: World; A: Squad[]; B: Squad[] } {
  const w = new World(flatMap(480), { players: PLAYERS, seed });
  const A = spawnSide(w, 0, SIDE_A, 240, 170, 0);
  const B = spawnSide(w, 1, SIDE_B, 240, 300, Math.PI);
  w.issue({ kind: 'createArmy', player: 1, squadIds: B.map((s) => s.id) });
  w.step();
  const army = w.armies[w.armies.length - 1]!;
  w.issue({ kind: 'armyOrder', player: 1, army: army.id, order: { kind: 'holdArea', x: 240, z: 300, r: 40 } });
  w.step();
  return { w, A, B };
}

const swung = (w: World, s: number): void => {
  run(w, s, (l) => l.some((x) => x.e.kind === 'swing'));
};

describe('line groups (play-test round 16, battleline): plain squads meet the enemy as a line', () => {
  for (const seed of [1, 2]) {
    it(`an attack move of 8 squads meets an army in line (seed ${seed})`, () => {
      const { w, A, B } = setup(seed);
      w.issue({ kind: 'attackMove', squadIds: A.map((s) => s.id), target: { x: 240, z: 330 }, facing: null, frontage: null });
      w.step();
      expect(lineGroupCount(w)).toBe(1);
      swung(w, 150);
      const s = spread(A, B);
      const h = spread(A, B, hand);
      say(`groupLine attackMove seed ${seed}: hand ${h.width.toFixed(1)} x ${h.depth.toFixed(1)} (${(h.width / h.depth).toFixed(2)}), all ${s.width.toFixed(1)} wide x ${s.depth.toFixed(1)} deep (${(s.width / s.depth).toFixed(2)}) at t ${w.time.toFixed(1)}`);
      expect(s.width / Math.max(0.1, s.depth)).toBeGreaterThan(1.5);
    }, 60_000);

    it(`an attack order of 8 squads at the nearest enemy squad meets it in line (seed ${seed})`, () => {
      const { w, A, B } = setup(seed);
      const near = [...B].sort((p, q) => p.anchor.z - q.anchor.z || p.id - q.id)[0]!;
      w.issue({ kind: 'attack', squadIds: A.map((s) => s.id), target: near.id });
      w.step();
      expect(lineGroupCount(w)).toBe(1);
      swung(w, 150);
      const s = spread(A, B);
      const h = spread(A, B, hand);
      say(`groupLine attack seed ${seed}: hand ${h.width.toFixed(1)} x ${h.depth.toFixed(1)} (${(h.width / h.depth).toFixed(2)}), all ${s.width.toFixed(1)} wide x ${s.depth.toFixed(1)} deep (${(s.width / s.depth).toFixed(2)}) at t ${w.time.toFixed(1)}`);
      expect(s.width / Math.max(0.1, s.depth)).toBeGreaterThan(1.4);
      expect(h.width / Math.max(0.1, h.depth)).toBeGreaterThan(2);
      // The player's target stands: whoever attacks still goes at it.
      if (!near.destroyed) for (const sq of A) if (!sq.destroyed && sq.order.kind === 'attack' && sq.order.sweep === undefined) expect(sq.order.target).toBe(near.id);
    }, 60_000);
  }

  it('an attack move of 2 squads makes no line group', () => {
    const { w, A } = setup(1);
    w.issue({ kind: 'attackMove', squadIds: [A[0]!.id, A[1]!.id], target: { x: 240, z: 330 }, facing: null, frontage: null });
    w.step();
    expect(lineGroupCount(w)).toBe(0);
    expect(A[0]!.order.kind).toBe('move');
    expect(A[0]!.order.sweep).toBeDefined();
  });
});
