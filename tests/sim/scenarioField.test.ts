// Play-test round 13, scenario field check (docs/feedback13-notes.md "scenario field"): headless
// battles that measure what the play-test asked for. (1) Gunmen in an army with melee, against enemy
// archers and melee on open ground: volleys a minute, no walking to and fro, who wins. (2) Equal price
// fights: melee against melee, archers against light foot, spears against horse, guns against bows,
// cannon kills per hit. (3) Squads of one army sent to one point do not pile into one blob.
// Set SCENARIO_OUT to a file path to write the numbers there.

import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import { getUnitType } from '../../src/data/units';
import type { Army, Squad } from '../../src/sim/types';
import { boxGap } from '../../src/sim/units/avoid';
import { World } from '../../src/sim/World';
import { aliveOf, flatWorld, run, type Logged } from './combatHelpers';
import { flatMap } from './helpers';

const OUT = process.env.SCENARIO_OUT;
const say = (line: string): void => {
  if (OUT !== undefined && OUT !== '') appendFileSync(OUT, `${line}\n`);
};

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'england', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'japan', color: 0xd63a2f, isHuman: true },
];

const alive = (sq: Squad): number => sq.soldiers.filter((s) => s.alive).length;

const priceOf = (typeId: string): number => {
  const c = getUnitType(typeId).cost as Record<string, number>;
  let v = 0;
  for (const k in c) v += c[k]!;
  return v;
};

/** Value left in a list of squads: living men x price per man. */
const valueLeft = (list: Squad[]): number => list.reduce((n, sq) => n + (alive(sq) * priceOf(sq.type.id)) / sq.type.squadSize, 0);

function makeArmy(w: World, player: number, squads: Squad[]): Army {
  w.issue({ kind: 'createArmy', player, squadIds: squads.map((s) => s.id) });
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

/** Turns of more than 120 degrees in the anchor's walk, sampled every 0.5 s (steps under 0.3 m skipped). */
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
    if (this.sq.destroyed) return;
    const mx = this.sq.anchor.x - this.lx;
    const mz = this.sq.anchor.z - this.lz;
    const m = Math.hypot(mx, mz);
    if (m < 0.3) return;
    this.lx = this.sq.anchor.x;
    this.lz = this.sq.anchor.z;
    const ux = mx / m;
    const uz = mz / m;
    if ((this.dx !== 0 || this.dz !== 0) && ux * this.dx + uz * this.dz < -0.5) this.count++;
    this.dx = ux;
    this.dz = uz;
  }
}

interface GunFight {
  /** Volleys per gun squad in the minute after the first shot. */
  perMin: number[];
  /** Anchor reversals per gun squad over the whole fight. */
  rev: number[];
  win: boolean;
  /** Seconds from the first shot to the end (or the cap). */
  dur: number;
  ownLeft: number;
  foeLeft: number;
}

/**
 * 2 musketeer and 2 billman squads as an army on Attack Area against 2 bow and 2 melee squads (Japan),
 * on open ground. `foeArmy`: the foes are an army too, sent at our start (else they stand and answer).
 */
function gunFight(seed: number, foeMelee: string, foeArmy: boolean): GunFight {
  const w = new World(flatMap(480), { players: PLAYERS, seed });
  const guns = [w.spawnSquad(0, 'en_musketeer', { x: 160, z: 226 }, Math.PI / 2), w.spawnSquad(0, 'en_musketeer', { x: 160, z: 254 }, Math.PI / 2)];
  const melee = [w.spawnSquad(0, 'en_billman', { x: 172, z: 230 }, Math.PI / 2), w.spawnSquad(0, 'en_billman', { x: 172, z: 250 }, Math.PI / 2)];
  const foes = [
    w.spawnSquad(1, 'jp_bushi_archer', { x: 310, z: 226 }, -Math.PI / 2),
    w.spawnSquad(1, 'jp_bushi_archer', { x: 310, z: 254 }, -Math.PI / 2),
    w.spawnSquad(1, foeMelee, { x: 298, z: 222 }, -Math.PI / 2),
    w.spawnSquad(1, foeMelee, { x: 298, z: 258 }, -Math.PI / 2),
  ];
  const a = makeArmy(w, 0, [...guns, ...melee]);
  w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'attackRegion', x: 304, z: 240, r: 40 } });
  let foe: Army | null = null;
  if (foeArmy) {
    foe = makeArmy(w, 1, foes);
    w.issue({ kind: 'armyOrder', player: 1, army: foe.id, order: { kind: 'attackRegion', x: 166, z: 240, r: 40 } });
  }
  // Play-test round 16b (armybrain, armies/caution.ts): an army that is clearly losing breaks off and falls
  // back instead of dying to the last man, and one too weak to go in holds back. A foe army that does so has
  // lost the fight: it ends there, and the volleys are counted per minute of the fight (it used to run a full
  // minute at least, the foe's melee walking into the guns until none was left).
  const gaveUp = (): boolean => foe !== null && /^(Fell back|Falling back|Enemy too strong)/.test(foe.label);
  // The same for the gunmen's own army: when it breaks off, the fight is over (and lost).
  const brokeOff = (): boolean => /^(Fell back|Falling back)/.test(a.label);
  const log: Logged[] = [];
  const rev = guns.map((q) => new Reversals(q));
  for (let t = 0; t < 240 && !log.some((l) => l.e.kind === 'shot'); t++) {
    run(w, 0.5, undefined, log);
    rev.forEach((r) => r.sample());
  }
  const t0 = w.time;
  let dur = 0;
  for (let t = 0; t < 480; t++) {
    run(w, 0.5, undefined, log);
    rev.forEach((r) => r.sample());
    dur = w.time - t0;
    if (foes.every((f) => f.destroyed) || [...guns, ...melee].every((f) => f.destroyed) || gaveUp() || brokeOff()) break;
  }
  const span = gaveUp() || brokeOff() ? Math.max(15, Math.min(60, dur)) : 60;
  const perMin = guns.map((q) => Math.round((volleys(log, q.id).filter((s) => s >= t0 && s < t0 + span).length * 60) / span));
  const own = [...guns, ...melee];
  return {
    perMin,
    rev: rev.map((r) => r.count),
    win: foes.every((f) => f.destroyed) || valueLeft(own) > valueLeft(foes) * 2 || (gaveUp() && !brokeOff() && valueLeft(own) > valueLeft(foes)),
    dur,
    ownLeft: Math.round(valueLeft(own)),
    foeLeft: Math.round(valueLeft(foes)),
  };
}

/** One squad against one, both ordered at each other, `gap` m apart. Seconds from first swing or shot to a squad destroyed. */
function duel(seed: number, a: string, b: string, gap: number, bStance: 'standGround' | null = null): { t: number; aWon: boolean } {
  const w = flatWorld(seed, 300);
  const A = w.spawnSquad(0, a, { x: 150, z: 120 }, 0);
  const B = w.spawnSquad(1, b, { x: 150, z: 120 + gap }, Math.PI);
  if (bStance !== null) B.stance = bStance;
  w.issue({ kind: 'attack', squadIds: [A.id], target: B.id });
  if (bStance === null) w.issue({ kind: 'attack', squadIds: [B.id], target: A.id });
  const log = run(w, 300, (l) => l.some((x) => x.e.kind === 'squadDestroyed'));
  const first = log.find((l) => l.e.kind === 'swing' || l.e.kind === 'shot')?.time ?? 0;
  const end = log.find((l) => l.e.kind === 'squadDestroyed')?.time ?? w.time;
  return { t: end - first, aWon: !A.destroyed && B.destroyed };
}

/** `na` squads of `a` against `nb` of `b` (each ordered at the other), `gap` m apart, `seconds` long. Value left per side. */
function priceDuel(seed: number, a: string, na: number, b: string, nb: number, seconds: number, gap: number, bBrace = false): [number, number] {
  const w = flatWorld(seed, 400);
  const A: Squad[] = [];
  const B: Squad[] = [];
  for (let i = 0; i < na; i++) A.push(w.spawnSquad(0, a, { x: 200 + (i - (na - 1) / 2) * 22, z: 150 }, 0));
  for (let i = 0; i < nb; i++) B.push(w.spawnSquad(1, b, { x: 200 + (i - (nb - 1) / 2) * 22, z: 150 + gap }, Math.PI));
  if (bBrace) w.issue({ kind: 'setStance', squadIds: B.map((s) => s.id), stance: 'standGround' });
  for (let i = 0; i < na; i++) w.issue({ kind: 'attack', squadIds: [A[i]!.id], target: B[Math.floor((i * nb) / na)]!.id });
  if (!bBrace) for (let i = 0; i < nb; i++) w.issue({ kind: 'attack', squadIds: [B[i]!.id], target: A[Math.floor((i * na) / nb)]!.id });
  for (let t = 0; t < seconds; t++) {
    run(w, 1);
    if (A.every((s) => s.destroyed) || B.every((s) => s.destroyed)) break;
    // Survivors pick the next foe, as the brain would.
    for (const s of A) {
      if (s.destroyed || s.order.kind === 'attack') continue;
      const next = B.find((x) => !x.destroyed);
      if (next !== undefined) w.issue({ kind: 'attack', squadIds: [s.id], target: next.id });
    }
  }
  return [valueLeft(A), valueLeft(B)];
}

/** A cannon squad shooting at a standing block 65 m off for 160 s: balls fired, men killed by balls, kills per ball that killed. */
function cannonRun(seed: number): { balls: number; kills: number; hits: number } {
  const w = flatWorld(seed, 300);
  const gun = w.spawnSquad(0, 'en_saker', { x: 150, z: 60 }, 0);
  const tgt = w.spawnSquad(1, 'en_billman', { x: 150, z: 125 }, Math.PI);
  tgt.stance = 'holdFire';
  w.issue({ kind: 'setStance', squadIds: [tgt.id], stance: 'standGround' });
  w.issue({ kind: 'attack', squadIds: [gun.id], target: tgt.id });
  const log = run(w, 160);
  const shots = log.filter((l) => l.e.kind === 'shot' && l.e.squad === gun.id).map((l) => l.time);
  const deaths = log.filter((l) => l.e.kind === 'death' && l.e.squad === tgt.id && l.e.cause === 'roundshot').map((l) => l.time);
  // Each death goes to the latest ball fired before it.
  const per = new Map<number, number>();
  for (const d of deaths) {
    let k = -1;
    for (let i = 0; i < shots.length; i++) if (shots[i]! <= d) k = i;
    per.set(k, (per.get(k) ?? 0) + 1);
  }
  return { balls: shots.length, kills: deaths.length, hits: per.size };
}

/** Box round the squad's living men along its facing. */
function box(sq: Squad): [number, number, number, number, number, number] {
  const c = Math.cos(sq.facing);
  const s = Math.sin(sq.facing);
  let mx = 0;
  let mz = 0;
  let n = 0;
  for (const so of sq.soldiers) {
    if (!so.alive) continue;
    mx += so.pos.x;
    mz += so.pos.z;
    n++;
  }
  mx /= n;
  mz /= n;
  let hw = 0;
  let hd = 0;
  for (const so of sq.soldiers) {
    if (!so.alive) continue;
    const dx = so.pos.x - mx;
    const dz = so.pos.z - mz;
    hw = Math.max(hw, Math.abs(dx * c - dz * s));
    hd = Math.max(hd, Math.abs(dx * s + dz * c));
  }
  return [mx, mz, c, s, hw, hd];
}

/** Worst box overlap (m) and closest anchors over all pairs. */
function crowd(squads: Squad[]): { overlap: number; minGap: number } {
  let overlap = 0;
  let minGap = Infinity;
  for (let i = 0; i < squads.length; i++) {
    for (let j = i + 1; j < squads.length; j++) {
      overlap = Math.max(overlap, -boxGap(...box(squads[i]!), ...box(squads[j]!)));
      minGap = Math.min(minGap, Math.hypot(squads[i]!.anchor.x - squads[j]!.anchor.x, squads[i]!.anchor.z - squads[j]!.anchor.z));
    }
  }
  return { overlap: Math.max(0, overlap), minGap };
}

type Gather = 'move' | 'holdArea' | 'attackRegion';

/** Six squads of one army (3 spear, 2 bow, 1 gun) sent to one point by `how`. Crowding after 90 s. */
function gather(seed: number, how: Gather): { overlap: number; minGap: number; far: number } {
  const w = new World(flatMap(400), { players: PLAYERS, seed });
  const types = ['en_billman', 'en_billman', 'en_fyrd_spear', 'en_longbowman', 'en_longbowman', 'en_musketeer'];
  const squads = types.map((t, i) => w.spawnSquad(0, t, { x: 80 + (i % 3) * 16, z: 80 + Math.floor(i / 3) * 14 }, 0));
  const army = makeArmy(w, 0, squads);
  const tx = 220;
  const tz = 230;
  if (how === 'move') w.issue({ kind: 'move', squadIds: squads.map((s) => s.id), target: { x: tx, z: tz }, facing: null, frontage: null });
  else if (how === 'holdArea') w.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'holdArea', x: tx, z: tz, r: 30 } });
  else w.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'attackRegion', x: tx, z: tz, r: 30 } });
  run(w, 90);
  let far = 0;
  for (const s of squads) far = Math.max(far, Math.hypot(s.anchor.x - tx, s.anchor.z - tz));
  return { ...crowd(squads), far };
}

const r1 = (n: number): number => Math.round(n * 10) / 10;

describe('scenario field (play-test round 13)', () => {
  it('(1) gunmen in an army with melee against bows and melee: volleys every minute, no to and fro, the army wins', () => {
    const rows: GunFight[] = [];
    for (const foeArmy of [false, true]) {
      for (const foeMelee of ['jp_yari_ashigaru', 'jp_sohei']) {
        for (const seed of [5, 6, 7, 8]) {
          const f = gunFight(seed, foeMelee, foeArmy);
          rows.push(f);
          say(`guns seed ${seed} vs ${foeMelee}${foeArmy ? ' (army attacking)' : ''}: volleys/min ${f.perMin.join(',')} rev ${f.rev.join(',')} win ${f.win} dur ${r1(f.dur)} left ${f.ownLeft} v ${f.foeLeft}`);
        }
      }
    }
    for (const f of rows) {
      // Before the fix: 0 to 9 volleys a minute (0 in 13 of 32 gun squads), the army lost 15 of 16 fights.
      for (const v of f.perMin) expect(v).toBeGreaterThanOrEqual(5);
      // Walking to and fro: at most two turns back a fight (was up to 5).
      for (const r of f.rev) expect(r).toBeLessThanOrEqual(2);
    }
    expect(rows.filter((f) => f.win).length).toBeGreaterThanOrEqual(rows.length * 0.8);
  });

  it('(2a) equal price melee lasts about 30 to 45 s', () => {
    const times: number[] = [];
    for (const [a, b] of [
      ['jp_yari_ashigaru', 'jp_yari_ashigaru'],
      ['en_man_at_arms', 'eg_fatimid_guard'],
      ['jp_sohei', 'en_huscarl'],
      ['en_fyrd_spear', 'eg_tower_shield'],
    ] as const) {
      for (const seed of [1, 2, 3]) {
        const d = duel(seed, a, b, 30);
        times.push(d.t);
        say(`melee ${a} v ${b} seed ${seed}: ${r1(d.t)} s`);
      }
    }
    const mean = times.reduce((s, x) => s + x, 0) / times.length;
    say(`melee mean ${r1(mean)} s, min ${r1(Math.min(...times))}, max ${r1(Math.max(...times))}`);
    expect(mean).toBeGreaterThan(28);
    expect(mean).toBeLessThan(47);
  });

  it('(2b) one archer squad shoots down light foot in about 20 to 25 s (a 16 man spear block takes longer)', () => {
    const times: number[] = [];
    for (const [a, b] of [
      ['eg_composite_archer', 'jp_sohei'],
      ['en_longbowman', 'jp_sohei'],
    ] as const) {
      for (const seed of [1, 2, 3]) {
        const d = duel(seed, a, b, 28, 'standGround');
        times.push(d.t);
        say(`archers ${a} v ${b} seed ${seed}: ${r1(d.t)} s`);
      }
    }
    const mean = times.reduce((s, x) => s + x, 0) / times.length;
    say(`archer v light foot mean ${r1(mean)} s, min ${r1(Math.min(...times))}, max ${r1(Math.max(...times))}`);
    expect(mean).toBeGreaterThan(17);
    expect(mean).toBeLessThan(28);
    // A yari block has 16 men (1600 HP, a third more than 12 Sohei): reported, not part of the target.
    for (const seed of [1, 2, 3]) say(`archers jp_bushi_archer v jp_yari_ashigaru seed ${seed}: ${r1(duel(seed, 'jp_bushi_archer', 'jp_yari_ashigaru', 28, 'standGround').t)} s`);
  });

  it('(2c) spears beat equal price horse about 2 to 1', () => {
    let spentA = 0;
    let spentB = 0;
    for (const seed of [1, 2, 3, 4]) {
      // 2 spear squads (180) braced against 1 knight squad (200) charging in.
      const [k, s] = priceDuel(seed, 'en_knight', 1, 'jp_yari_ashigaru', 2, 180, 40, true);
      spentA += 200 - k;
      spentB += 180 - s;
      say(`spears v knights seed ${seed}: knights left ${Math.round(k)}/200, spears left ${Math.round(s)}/180`);
    }
    const ratio = spentA / Math.max(1, spentB);
    say(`spears v horse: value killed per value lost ${r1(ratio)}`);
    expect(ratio).toBeGreaterThan(1.4);
    expect(ratio).toBeLessThan(3);
  });

  it('(2d) guns and bows at equal price: a close fight, neither side wins every time (round 16b)', () => {
    // Play-test round 16b (guns): guns beat bows of the same price about 6 times in 10, not every time
    // (tests/sim/scenarioGuns.test.ts has the many-seed measure). Was: guns left more than bows over 4 fights.
    let guns = 0;
    let bows = 0;
    let wins = 0;
    let fights = 0;
    for (const [g, b] of [
      ['en_musketeer', 'en_longbowman'],
      ['jp_teppo_ashigaru', 'jp_bushi_archer'],
      ['eg_tufekci', 'eg_fatimid_archer'],
      ['ro_handgunner', 'ro_toxotes'],
    ] as const) {
      for (const seed of [31, 32, 33]) {
        const [x, y] = priceDuel(seed, g, 5, b, 6, 180, 50);
        guns += x;
        bows += y;
        if (x > y) wins++;
        fights++;
        say(`guns ${g} v bows ${b} seed ${seed}: guns left ${Math.round(x)}/600, bows left ${Math.round(y)}/600`);
      }
    }
    say(`guns v bows: guns won ${wins} of ${fights}, guns left ${Math.round(guns)} v bows left ${Math.round(bows)}`);
    expect(wins).toBeGreaterThanOrEqual(fights * 0.25);
    expect(wins).toBeLessThanOrEqual(fights * 0.95);
  });

  it('(2e) a cannon ball that hits a block kills about 2 to 4 men', () => {
    let kills = 0;
    let hits = 0;
    let balls = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const c = cannonRun(seed);
      say(`cannon seed ${seed}: balls ${c.balls}, killing balls ${c.hits}, kills ${c.kills}`);
      kills += c.kills;
      hits += c.hits;
      balls += c.balls;
    }
    say(`cannon: ${r1(kills / Math.max(1, hits))} kills per killing ball, ${r1(kills / Math.max(1, balls))} per ball`);
    expect(hits).toBeGreaterThan(0);
    expect(kills / hits).toBeGreaterThanOrEqual(1.5);
    expect(kills / hits).toBeLessThanOrEqual(4.5);
  });

  it('(3) squads of one army sent to one point stand apart, not in one blob', () => {
    for (const how of ['move', 'holdArea', 'attackRegion'] as const) {
      for (const seed of [1, 2]) {
        const c = gather(seed, how);
        say(`gather ${how} seed ${seed}: worst overlap ${r1(c.overlap)} m, closest anchors ${r1(c.minGap)} m, farthest from point ${r1(c.far)} m`);
        expect(c.overlap).toBeLessThan(1);
        expect(c.minGap).toBeGreaterThan(4);
        expect(c.far).toBeLessThan(50);
      }
    }
  });
});
