// Play-test round 13 (docs/feedback13-notes.md, engage): gunmen in an army walk into range, stop and
// fire volley after volley, with no walking to and fro; a lone gun squad ordered at a far target walks
// in and fires.

import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import type { Army, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatWorld, run, type Logged } from './combatHelpers';
import { flatMap } from './helpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'england', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'japan', color: 0xd63a2f, isHuman: true },
];

function makeArmy(w: World, squads: Squad[]): Army {
  w.issue({ kind: 'createArmy', player: 0, squadIds: squads.map((s) => s.id) });
  w.step();
  return w.armies[w.armies.length - 1]!;
}

/** Volleys of a squad in the log: runs of shots less than 0.5 s apart. */
function volleys(log: Logged[], id: number): number[] {
  const starts: number[] = [];
  let last = -Infinity;
  for (const l of log) {
    if (l.e.kind !== 'shot' || l.e.squad !== id) continue;
    if (l.time - last >= 0.5) starts.push(l.time);
    last = l.time;
  }
  return starts;
}

/**
 * Tracks how often an anchor turns back on itself: the walk direction is sampled every 0.5 s (steps
 * under 0.3 m do not count), and a turn of more than 120 degrees from the last walk counts once.
 */
class Reversals {
  private lx: number;
  private lz: number;
  private dx = 0;
  private dz = 0;
  count = 0;
  constructor(private readonly sq: Squad) {
    this.lx = sq.anchor.x;
    this.lz = sq.anchor.z;
  }
  sample(): void {
    const mx = this.sq.anchor.x - this.lx;
    const mz = this.sq.anchor.z - this.lz;
    const m = Math.hypot(mx, mz);
    if (m < 0.3) return;
    this.lx = this.sq.anchor.x;
    this.lz = this.sq.anchor.z;
    const ux = mx / m;
    const uz = mz / m;
    if (this.dx !== 0 || this.dz !== 0) {
      if (ux * this.dx + uz * this.dz < -0.5) this.count++;
    }
    this.dx = ux;
    this.dz = uz;
  }
}

describe('gunmen in an army (play-test round 13)', () => {
  for (const seed of [5, 6, 8]) {
    it(`2 gun and 2 melee squads against 2 archer squads and a spear squad: each gun squad fires volley after volley, no to and fro (seed ${seed})`, () => {
      const w = new World(flatMap(480), { players: PLAYERS, seed });
      const guns = [w.spawnSquad(0, 'en_musketeer', { x: 160, z: 226 }, Math.PI / 2), w.spawnSquad(0, 'en_musketeer', { x: 160, z: 254 }, Math.PI / 2)];
      const melee = [w.spawnSquad(0, 'en_billman', { x: 172, z: 230 }, Math.PI / 2), w.spawnSquad(0, 'en_billman', { x: 172, z: 250 }, Math.PI / 2)];
      const foes = [
        w.spawnSquad(1, 'jp_bushi_archer', { x: 300, z: 222 }, -Math.PI / 2),
        w.spawnSquad(1, 'jp_bushi_archer', { x: 300, z: 240 }, -Math.PI / 2),
        w.spawnSquad(1, 'jp_yari_ashigaru', { x: 290, z: 258 }, -Math.PI / 2),
      ];
      const a = makeArmy(w, [...guns, ...melee]);
      w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'attackRegion', x: 300, z: 240, r: 40 } });
      const log: Logged[] = [];
      // Walk in first: the fight starts when the first shot is fired by either side.
      run(w, 60, (l) => l.some((e) => e.e.kind === 'shot'), log);
      const t0 = w.time;
      const rev = guns.map((q) => new Reversals(q));
      for (let t = 0; t < 120; t++) {
        run(w, 0.5, undefined, log);
        rev.forEach((r) => r.sample());
      }
      for (let i = 0; i < guns.length; i++) {
        const q = guns[i]!;
        // Several volleys in the minute after the first shot (count both ranks of each pair).
        expect(volleys(log, q.id).filter((s) => s >= t0).length).toBeGreaterThanOrEqual(5);
        expect(rev[i]!.count).toBeLessThanOrEqual(2);
      }
      // And the army wins the fight it was sent to.
      const start = foes.reduce((n, f) => n + f.soldiers.length, 0);
      const left = foes.reduce((n, f) => n + f.soldiers.filter((s) => s.alive).length, 0);
      expect(left).toBeLessThan(start / 2);
    });
  }

  it('a lone gun squad ordered to attack a far target walks in and fires', () => {
    const w = flatWorld(7, 300);
    const sq = w.spawnSquad(0, 'en_musketeer', { x: 150, z: 40 }, 0);
    const tgt = w.spawnSquad(1, 'jp_samurai', { x: 150, z: 200 }, Math.PI, 40);
    tgt.stance = 'holdFire';
    w.issue({ kind: 'attack', squadIds: [sq.id], target: tgt.id });
    const log = run(w, 90);
    const v = volleys(log, sq.id);
    expect(v.length).toBeGreaterThanOrEqual(4);
  });
});
