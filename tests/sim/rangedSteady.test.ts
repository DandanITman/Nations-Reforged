// Play-test round 12 (docs/feedback12-notes.md, ranged): archers and gunmen given Attack Area or an
// attack order walk into range, stop, face and keep shooting. They do not shuffle to and fro while the
// target stands (a dead band and a settle time, constants RANGED_*), they do not run from a fight their
// own melee holds (skirmish), volley lines never back off, gunmen fire paired volleys, and the melee of an Attack Area army goes in and fights.

import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import { RANGED } from '../../src/data/weapons';
import { RANGED_SLIP, VOLLEY_RANK_GAP } from '../../src/sim/combat/constants';
import { nearestSoldier } from '../../src/sim/combat/scan';
import { squadCombatOf } from '../../src/sim/combat/state';
import type { Army, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatWorld, run, type Logged } from './combatHelpers';
import { flatMap } from './helpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'england', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'japan', color: 0xd63a2f, isHuman: true },
];

const shotsOf = (log: Logged[], id: number, from = -Infinity, to = Infinity): number =>
  log.filter((l) => l.e.kind === 'shot' && l.e.squad === id && l.time >= from && l.time < to).length;
const firstShot = (log: Logged[], id: number): number => log.find((l) => l.e.kind === 'shot' && l.e.squad === id)?.time ?? -1;
const rangeOf = (sq: Squad): number => RANGED[sq.type.ranged!].range;

/** Gap (m) from the squad's centre to the nearest living man of the nearest of `foes`. */
function gapTo(sq: Squad, foes: Squad[]): number {
  const sc = squadCombatOf(sq);
  let best = Infinity;
  for (const f of foes) {
    const n = nearestSoldier(f, sc.cx, sc.cz);
    if (n !== null) best = Math.min(best, Math.hypot(n.pos.x - sc.cx, n.pos.z - sc.cz));
  }
  return best;
}

/** Three enemy blocks that neither move nor fight back, side by side at (x, z). */
function standingBlocks(w: World, x: number, z: number, type = 'jp_samurai'): Squad[] {
  const out: Squad[] = [];
  for (let i = 0; i < 3; i++) {
    const sq = w.spawnSquad(1, type, { x, z: z - 14 + i * 14 }, -Math.PI / 2);
    sq.stance = 'holdFire';
    out.push(sq);
  }
  return out;
}

function makeArmy(w: World, squads: Squad[]): Army {
  w.issue({ kind: 'createArmy', player: 0, squadIds: squads.map((s) => s.id) });
  w.step();
  return w.armies[w.armies.length - 1]!;
}

describe('ranged squads under Attack Area', () => {
  for (const type of ['en_longbowman', 'en_musketeer', 'jp_teppo_ashigaru', 'eg_composite_archer']) {
    it(`${type}: walks into range, fires within 45 s, then stands still and keeps shooting`, () => {
      const w = new World(flatMap(480), { players: PLAYERS, seed: 12 });
      const own = [w.spawnSquad(0, type, { x: 200, z: 232 }, Math.PI / 2), w.spawnSquad(0, type, { x: 200, z: 250 }, Math.PI / 2)];
      const foes = standingBlocks(w, 300, 240);
      const a = makeArmy(w, own);
      w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'attackRegion', x: 300, z: 240, r: 35 } });
      const log: Logged[] = [];
      const start = w.time;
      run(w, 45, (l) => own.every((q) => firstShot(l, q.id) >= 0), log);
      for (const q of own) {
        expect(firstShot(log, q.id)).toBeGreaterThanOrEqual(0);
        expect(firstShot(log, q.id) - start).toBeLessThanOrEqual(45);
      }
      // Settle (the walk in ends a few seconds after the first shots), then two complete reload cycles of standing fire.
      run(w, 6, undefined, log);
      const t0 = w.time;
      const at = own.map((q) => ({ x: q.anchor.x, z: q.anchor.z }));
      // Play-test round 13: guns kill a block within the 20 s now, and the next block may stand just out of
      // range (one range measure, man to man). A squad may walk in once for each new target; while its
      // target stands it stays put.
      const tgt = own.map((q) => q.target);
      const switched = own.map(() => false);
      const switches = own.map(() => 0);
      const walks = own.map(() => 0);
      const wasWalking = own.map(() => false);
      let drift = 0;
      let closest = Infinity;
      let farthest = 0;
      const watch = RANGED[own[0]!.type.ranged!].volley ? 28 : 20;
      for (let t = 0; t < watch * 20; t++) {
        run(w, 0.05, undefined, log);
        own.forEach((q, i) => {
          if (q.target !== tgt[i] && q.target >= 0) {
            tgt[i] = q.target;
            switched[i] = true;
            switches[i]!++;
          }
          if (!switched[i]) drift = Math.max(drift, Math.hypot(q.anchor.x - at[i]!.x, q.anchor.z - at[i]!.z));
          const walking = q.path.length > 0;
          if (walking && !wasWalking[i]) walks[i]!++;
          wasWalking[i] = walking;
          const g = gapTo(q, foes);
          closest = Math.min(closest, g);
          farthest = Math.max(farthest, g);
        });
      }
      // The anchors stay put while the target stands: no walking, no shuffling.
      expect(drift).toBeLessThan(2);
      own.forEach((_, i) => expect(walks[i]).toBeLessThanOrEqual(switches[i]!));
      // In range, and not walked up into the enemy's faces.
      expect(farthest).toBeLessThanOrEqual(rangeOf(own[0]!) * RANGED_SLIP + 1);
      expect(closest).toBeGreaterThan(rangeOf(own[0]!) * 0.6);
      // Steady fire: check that both ranks keep contributing after the first pair.
      for (const q of own) expect(shotsOf(log, q.id, t0, w.time)).toBeGreaterThanOrEqual(1.5 * q.soldiers.length);
    });
  }

  it('the melee of an Attack Area army goes in and fights', () => {
    const w = new World(flatMap(480), { players: PLAYERS, seed: 13 });
    const own = [
      w.spawnSquad(0, 'en_billman', { x: 200, z: 228 }, Math.PI / 2),
      w.spawnSquad(0, 'en_billman', { x: 200, z: 252 }, Math.PI / 2),
      w.spawnSquad(0, 'en_longbowman', { x: 188, z: 240 }, Math.PI / 2),
    ];
    standingBlocks(w, 300, 240, 'jp_yari_ashigaru');
    const a = makeArmy(w, own);
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'attackRegion', x: 300, z: 240, r: 35 } });
    const engaged = new Set<number>();
    run(w, 70, () => {
      for (const q of own) if (q.engaged && q.type.ranged === null) engaged.add(q.id);
      return engaged.size === 2;
    });
    expect(engaged.size).toBe(2);
  });

  it('in a fight with enemy melee that charges, archers and gunmen never walk back and forth', () => {
    for (const seed of [3, 4]) {
      const w = new World(flatMap(480), { players: PLAYERS, seed });
      const types = ['en_musketeer', 'en_musketeer', 'en_longbowman', 'en_longbowman', 'en_billman'];
      const own = types.map((t, i) => w.spawnSquad(0, t, { x: 160 - Math.floor(i / 3) * 14, z: 228 + (i % 3) * 12 }, Math.PI / 2));
      const foes = ['jp_yari_ashigaru', 'jp_bushi_archer', 'jp_yari_ashigaru'].map((t, i) => w.spawnSquad(1, t, { x: 300, z: 228 + i * 12 }, -Math.PI / 2));
      foes[1]!.stance = 'standGround';
      const a = makeArmy(w, own);
      w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'attackRegion', x: 300, z: 240, r: 40 } });
      const ranged = own.filter((q) => q.type.ranged !== null);
      const fired = new Set<number>();
      const backs = new Map<number, number>();
      const walks = new Map<number, number>();
      const was = new Map<number, boolean>();
      const log: Logged[] = [];
      run(
        w,
        110,
        () => {
          for (const q of ranged) {
            if (log.some((l) => l.e.kind === 'shot' && l.e.squad === q.id)) fired.add(q.id);
            if (!fired.has(q.id) || q.order.kind !== 'attack') {
              was.set(q.id, false);
              continue;
            }
            const sc = squadCombatOf(q);
            const t = w.getSquad(q.target);
            const walking = q.path.length > 0;
            if (walking && !was.get(q.id)) {
              walks.set(q.id, (walks.get(q.id) ?? 0) + 1);
              const wp = q.path[0]!;
              const tc = t !== undefined ? squadCombatOf(t) : null;
              const away = sc.fleeRun || (tc !== null && (wp.x - q.anchor.x) * (tc.cx - q.anchor.x) + (wp.z - q.anchor.z) * (tc.cz - q.anchor.z) < 0);
              if (away) backs.set(q.id, (backs.get(q.id) ?? 0) + 1);
            }
            was.set(q.id, walking);
          }
          return foes.every((f) => f.destroyed || squadCombatOf(f).alive === 0);
        },
        log,
      );
      for (const q of ranged) {
        expect(fired.has(q.id)).toBe(true);
        // At most one step back: archers a skirmish step from a charge at them, gunmen (play-test round 13,
        // was never) one step behind their own melee when enemy melee comes close (targeting.ts screenStep).
        expect(backs.get(q.id) ?? 0).toBeLessThanOrEqual(1);
        // Once shooting, a squad walks again only to follow a new target: a couple of times at most.
        expect(walks.get(q.id) ?? 0).toBeLessThanOrEqual(3);
      }
    }
  });
});

describe('a ranged squad under an attack order', () => {
  /** A squad of `type` with an attack order at a block standing `dist` m in front of it. */
  function duel(type: string, dist: number, seed = 21): { w: World; sq: Squad; tgt: Squad } {
    const w = flatWorld(seed, 300);
    const sq = w.spawnSquad(0, type, { x: 150, z: 80 }, 0);
    // A big block, so it lasts the whole test under fire.
    const tgt = w.spawnSquad(1, 'jp_samurai', { x: 150, z: 80 + dist }, Math.PI, 40);
    tgt.stance = 'holdFire';
    w.issue({ kind: 'attack', squadIds: [sq.id], target: tgt.id });
    return { w, sq, tgt };
  }

  for (const type of ['en_longbowman', 'en_musketeer']) {
    it(`${type}: a target that shifts a few meters does not move it; one that walks off out of range does, once`, () => {
      const { w, sq, tgt } = duel(type, 30);
      run(w, 8);
      expect(sq.path.length).toBe(0);
      const x0 = sq.anchor.x;
      const z0 = sq.anchor.z;
      // Two small steps back: inside the dead band.
      for (const dz of [3, 3]) {
        w.issue({ kind: 'move', squadIds: [tgt.id], target: { x: tgt.anchor.x, z: tgt.anchor.z + dz }, facing: Math.PI, frontage: null });
        run(w, 6);
      }
      expect(Math.hypot(sq.anchor.x - x0, sq.anchor.z - z0)).toBeLessThan(1.5);
      // Now well out of range: one walk in, then it stands and shoots again.
      w.issue({ kind: 'move', squadIds: [tgt.id], target: { x: tgt.anchor.x, z: tgt.anchor.z + 18 }, facing: Math.PI, frontage: null });
      let walks = 0;
      let was = false;
      const log: Logged[] = [];
      for (let t = 0; t < 30 * 20; t++) {
        run(w, 0.05, undefined, log);
        const walking = sq.path.length > 0;
        if (walking && !was) walks++;
        was = walking;
      }
      expect(walks).toBe(1);
      expect(sq.path.length).toBe(0);
      expect(gapTo(sq, [tgt])).toBeLessThanOrEqual(rangeOf(sq));
      expect(shotsOf(log, sq.id, w.time - 12)).toBeGreaterThan(0);
    });
  }

  it('gunmen deliver two quick volleys and then pause to reload', () => {
    const perMan = (type: string): { rate: number; gaps: number[] } => {
      const { w, sq } = duel(type, 26, 31);
      // More blocks to shoot at once the first falls.
      for (const dx of [-16, 16]) w.spawnSquad(1, 'jp_samurai', { x: 150 + dx, z: 106 }, Math.PI).stance = 'holdFire';
      const log = run(w, 70);
      const t0 = firstShot(log, sq.id);
      const shots = log.filter((l) => l.e.kind === 'shot' && l.e.squad === sq.id && l.time >= t0 && l.time < t0 + 60);
      // Volleys: shots less than 1 s apart.
      const starts: number[] = [];
      for (const l of shots) if (starts.length === 0 || l.time - starts[starts.length - 1]! >= 1) starts.push(l.time);
      const gaps = starts.slice(1).map((t, i) => t - starts[i]!);
      return { rate: shots.length / sq.soldiers.length, gaps };
    };
    const gun = perMan('en_musketeer');
    const bow = perMan('en_longbowman');
    // Shots per man per minute (round 9 guns: about 4).
    expect(gun.rate).toBeGreaterThanOrEqual(4);
    expect(bow.rate).toBeGreaterThanOrEqual(6);
    expect(gun.gaps[0]).toBeCloseTo(VOLLEY_RANK_GAP, 0);
    expect(gun.gaps[1]).toBeGreaterThan(10);
    expect(gun.gaps[2]).toBeCloseTo(VOLLEY_RANK_GAP, 0);
  });
});

describe('skirmish (play-test round 12)', () => {
  it('a volley line never backs off from a charge', () => {
    const w = flatWorld(41, 300);
    const guns = w.spawnSquad(0, 'en_musketeer', { x: 150, z: 80 }, 0);
    const foot = w.spawnSquad(1, 'jp_yari_ashigaru', { x: 150, z: 125 }, Math.PI);
    w.issue({ kind: 'setStance', squadIds: [guns.id], stance: 'skirmish' });
    w.issue({ kind: 'attack', squadIds: [guns.id], target: foot.id });
    w.issue({ kind: 'attack', squadIds: [foot.id], target: guns.id });
    let fled = false;
    run(w, 30, () => {
      if (squadCombatOf(guns).fleeRun) fled = true;
      return guns.engaged;
    });
    expect(fled).toBe(false);
  });

  it('archers do not run from a melee their own spears hold', () => {
    const w = flatWorld(42, 300);
    const bows = w.spawnSquad(0, 'en_longbowman', { x: 150, z: 80 }, 0);
    const spears = w.spawnSquad(0, 'en_billman', { x: 150, z: 104 }, 0);
    const foot = w.spawnSquad(1, 'jp_yari_ashigaru', { x: 150, z: 112 }, Math.PI);
    const far = w.spawnSquad(1, 'jp_bushi_archer', { x: 175, z: 112 }, Math.PI);
    far.stance = 'holdFire';
    w.issue({ kind: 'setStance', squadIds: [bows.id], stance: 'skirmish' });
    w.issue({ kind: 'attack', squadIds: [spears.id], target: foot.id });
    w.issue({ kind: 'attack', squadIds: [foot.id], target: spears.id });
    w.issue({ kind: 'attack', squadIds: [bows.id], target: far.id });
    let fled = false;
    const log = run(w, 30, () => {
      if (squadCombatOf(bows).fleeRun) fled = true;
      return false;
    });
    expect(spears.engaged || foot.destroyed).toBe(true);
    expect(fled).toBe(false);
    expect(shotsOf(log, bows.id)).toBeGreaterThan(10);
  });
});
