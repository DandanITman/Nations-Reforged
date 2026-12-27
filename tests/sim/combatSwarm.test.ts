// Play-test round 15 (swarm): "I had a full army against 1 unit and it took FOREVER to kill it." Three
// squads of 11 spearmen next to a lone enemy (or a remnant of 3) kill him in a few seconds: an enemy squad
// of SWARM_MEN men or fewer on its own has SWARM_ATTACKERS attack slots per man, and men of a squad that holds its place
// (Stand Ground, Set Spears) step out to him on SWARM_LEASH. Even squad fights keep their pacing.

import { describe, expect, it } from 'vitest';
import { SET_SPEARS } from '../../src/data/abilities';
import type { PlayerInfo } from '../../src/data/players';
import { MAX_ATTACKERS, SWARM_ATTACKERS } from '../../src/sim/combat/constants';
import { killSoldier } from '../../src/sim/combat/damage';
import { holdSpears } from '../../src/sim/abilities/hooks';
import { attackSlots } from '../../src/sim/combat/melee';
import { combatStateOf, isBracing } from '../../src/sim/combat/state';
import type { Squad } from '../../src/sim/types';
import { motionOf } from '../../src/sim/units/motion';
import { World } from '../../src/sim/World';
import { fight } from './combatHelpers';
import { flatMap } from './helpers';

const PL: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'england', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
];

/** Kill men of `q` (no killer) until `keep` live. */
function trim(w: World, q: Squad, keep: number): void {
  const cs = combatStateOf(w);
  let n = q.soldiers.filter((s) => s.alive).length - keep;
  for (const so of q.soldiers) if (so.alive && n-- > 0) killSoldier(w, cs, so, q, null, 'arrow', 0, 0, 0);
}

interface Swarm {
  /** Seconds from the enemy's spawn to his squad's end (-1: alive after 120 s). */
  total: number;
  /** Seconds from the first swing to his squad's end. */
  contact: number;
  /** Most of our men striking one enemy at once. */
  most: number;
  lost: number;
  /** With `home`: farthest any of our men stands from his spot before the fight, 20 s after the kill (m). */
  stray: number;
  /** With `home`: set front-rank men (Set Spears) not braced 20 s after the kill. */
  unbraced: number;
}

/**
 * Three squads of 11 Fyrd Spearmen (Classical, large shields) stand in a block; an enemy squad of `men`
 * `type` turns up `where` it. `how`: idle, an attack order on him, Stand Ground or Set Spears. `home`:
 * also run 20 s after the kill and measure how far our men stand from their spots before the fight.
 */
function swarm(seed: number, type: string, men: number, where: 'front' | 'rear' | 'side', how: 'idle' | 'attack' | 'standGround' | 'spears', home = false): Swarm {
  const w = new World(flatMap(240), { players: PL, seed });
  const own = [0, 1, 2].map((i) => w.spawnSquad(0, 'en_fyrd_spear', { x: 100 + (i - 1) * 9, z: 100 }, 0));
  for (const q of own) trim(w, q, 11);
  const ids = own.map((s) => s.id);
  if (how === 'standGround') w.issue({ kind: 'setStance', squadIds: ids, stance: 'standGround' });
  if (how === 'spears') w.issue({ kind: 'ability', player: 0, squadIds: ids, ability: 'setSpears', mode: 'on' });
  for (let i = 0; i < 20 * 5; i++) w.step();
  const spot = new Map<number, { x: number; z: number }>();
  for (const q of own) for (const so of q.soldiers) if (so.alive) spot.set(so.id, { x: so.pos.x, z: so.pos.z });
  const pos = where === 'front' ? { x: 101, z: 104 } : where === 'rear' ? { x: 101, z: 94 } : { x: 115, z: 100 };
  const e = w.spawnSquad(1, type, pos, where === 'rear' ? 0 : Math.PI);
  trim(w, e, men);
  w.step();
  if (how === 'attack') w.issue({ kind: 'attack', squadIds: ids, target: e.id });
  const cs = combatStateOf(w);
  const t0 = w.time;
  let first = -1;
  let most = 0;
  let seq = w.events.lastSeq;
  for (let t = 0; t < 20 * 120 && !e.destroyed; t++) {
    w.step();
    seq = w.events.forEachSince(seq, (ev) => {
      if (ev.kind === 'swing' && first < 0) first = w.time;
    });
    for (const so of e.soldiers) if (so.alive) most = Math.max(most, cs.foeCount[so.id]!);
  }
  const lost = own.reduce((n, q) => n + 11 - q.soldiers.filter((s) => s.alive).length, 0);
  const total = e.destroyed ? w.time - t0 : -1;
  const contact = e.destroyed ? w.time - first : -1;
  let stray = 0;
  let unbraced = 0;
  if (home && e.destroyed) {
    for (let t = 0; t < 20 * 20; t++) w.step();
    for (const q of own) {
      for (const so of q.soldiers) {
        const p = spot.get(so.id);
        if (!so.alive || p === undefined) continue;
        stray = Math.max(stray, Math.hypot(so.pos.x - p.x, so.pos.z - p.z));
        if (how === 'spears' && so.slot < q.files * SET_SPEARS.ranks && !isBracing(so, w.time)) unbraced++;
      }
    }
  }
  return { total, contact, most, lost, stray, unbraced };
}

const SEEDS = [1, 2, 3];
const mean = (xs: number[]): number => xs.reduce((t, x) => t + x, 0) / xs.length;

/** Prints the numbers with FIGHT_LOG set (the notes quote them). */
function report(name: string, runs: Swarm[]): void {
  if (process.env.FIGHT_LOG === undefined) return;
  process.stdout.write(`${name}: total ${runs.map((r) => r.total.toFixed(1)).join(' ')} | contact ${runs.map((r) => r.contact.toFixed(1)).join(' ')} | most ${runs.map((r) => r.most).join(' ')} | stray ${runs.map((r) => r.stray.toFixed(2)).join(' ')} | unbraced ${runs.map((r) => r.unbraced).join(' ')}\n`);
}

describe('a big force kills a lone enemy fast (play-test round 15, swarm)', () => {
  it('33 idle spearmen kill a lone soldier in a few seconds of contact, many men at once', () => {
    for (const type of ['en_huscarl', 'en_man_at_arms']) {
      const runs = SEEDS.map((s) => swarm(s, type, 1, 'front', 'idle'));
      report(`idle ${type} x1`, runs);
      for (const r of runs) {
        expect(r.total).toBeGreaterThan(0);
        expect(r.contact).toBeLessThan(8);
        expect(r.most).toBeGreaterThan(MAX_ATTACKERS);
        expect(r.lost).toBe(0);
      }
      // Was about 6 to 16 s (three men on him while thirty watched).
      expect(mean(runs.map((r) => r.contact))).toBeLessThan(5);
    }
  });

  it('an attack order on a lone man ends him as fast, from any side', () => {
    const runs = [...SEEDS.map((s) => swarm(s, 'en_man_at_arms', 1, 'front', 'attack')), ...SEEDS.map((s) => swarm(s, 'en_huscarl', 1, 'side', 'attack'))];
    report('attack x1', runs);
    for (const r of runs) {
      expect(r.total).toBeGreaterThan(0);
      // Round 18: over 80 runs the mean is 3.6 s (was 3.9), the slowest 8.2 (was 7.5).
      expect(r.contact).toBeLessThan(8.5);
    }
    expect(mean(runs.map((r) => r.contact))).toBeLessThan(5);
  });

  it('a remnant of 3 dies in about 10 s, not 15 to 40', () => {
    const runs = SEEDS.map((s) => swarm(s, 'en_huscarl', 3, 'front', 'idle'));
    report('idle en_huscarl x3', runs);
    for (const r of runs) {
      expect(r.total).toBeGreaterThan(0);
      expect(r.total).toBeLessThan(14);
    }
    expect(mean(runs.map((r) => r.total))).toBeLessThan(10);
  });

  it('Stand Ground and Set Spears squads step out to a lone man behind them (was 30 to 117 s), then go back to their slots', () => {
    for (const how of ['standGround', 'spears'] as const) {
      const runs = SEEDS.map((s) => swarm(s, 'en_huscarl', 1, 'rear', how, true));
      report(`${how} rear x1`, runs);
      for (const r of runs) {
        expect(r.total).toBeGreaterThan(0);
        expect(r.total).toBeLessThan(10);
        // Review (round 15): set men used to kneel again where the kill left them, up to 5 m out of line.
        expect(r.stray).toBeLessThan(1);
        expect(r.unbraced).toBe(0);
      }
    }
  });

  it('a set front that steps out to a lone man at its front closes up and sets its spears again', () => {
    const runs = SEEDS.map((s) => swarm(s, 'en_huscarl', 1, 'front', 'spears', true));
    report('spears front x1', runs);
    for (const r of runs) {
      expect(r.total).toBeGreaterThan(0);
      expect(r.stray).toBeLessThan(1);
      expect(r.unbraced).toBe(0);
    }
  });

  it('a set man who fought from his place braces where he stands; only a man who stepped out walks home first', () => {
    // Round 15 regression: the walk home also held back men who only fought a duel from their place, so a
    // set spear front shaken by a cavalry clash stayed unbraced (scenarioField 2c fell under 1.4).
    const w = new World(flatMap(240), { players: PL, seed: 1 });
    const sq = w.spawnSquad(0, 'en_fyrd_spear', { x: 100, z: 100 }, 0);
    w.issue({ kind: 'ability', player: 0, squadIds: [sq.id], ability: 'setSpears', mode: 'on' });
    for (let i = 0; i < 20 * 4; i++) w.step();
    const cs = combatStateOf(w);
    const m = motionOf(sq);
    const t = w.time;
    const front = sq.soldiers.filter((so) => so.alive && so.slot < Math.max(1, sq.files) * SET_SPEARS.ranks);
    const [duel, out] = [front[0]!, front[1]!];
    expect(holdSpears(sq, t, cs, m)).toBe(true);
    // A duel from his place, then 1 m off his slot: he braces where he stands.
    duel.foe = out.id;
    holdSpears(sq, t, cs, m);
    duel.foe = -1;
    duel.pos.x += 1;
    holdSpears(sq, t, cs, m);
    expect(isBracing(duel, t)).toBe(true);
    // A swarm pick, then a duel, then 1 m off his slot: he walks home before he braces.
    cs.seek[out.id] = 0;
    holdSpears(sq, t, cs, m);
    cs.seek[out.id] = -1;
    out.foe = duel.id;
    holdSpears(sq, t, cs, m);
    out.foe = -1;
    out.pos.x += 1;
    holdSpears(sq, t, cs, m);
    expect(isBracing(out, t)).toBe(false);
    cs.seek[out.id] = -1;
  });

  it('the same seed gives the same fight', () => {
    expect(swarm(7, 'en_huscarl', 3, 'side', 'idle')).toEqual(swarm(7, 'en_huscarl', 3, 'side', 'idle'));
  });
});

describe('swarm slots', () => {
  it('only a few men on their own take more attackers; not a remnant by its friends, generals or heroes', () => {
    const w = new World(flatMap(400), { players: PL, seed: 1 });
    const full = w.spawnSquad(1, 'en_huscarl', { x: 60, z: 100 }, 0);
    const left = w.spawnSquad(1, 'en_huscarl', { x: 120, z: 100 }, 0);
    const lined = w.spawnSquad(1, 'en_huscarl', { x: 68, z: 100 }, 0);
    const general = w.spawnSquad(1, 'en_general', { x: 180, z: 100 }, 0);
    const hero = w.spawnSquad(1, 'en_lionheart', { x: 240, z: 100 }, 0);
    const pairA = w.spawnSquad(1, 'en_huscarl', { x: 300, z: 100 }, 0);
    const pairB = w.spawnSquad(1, 'en_huscarl', { x: 306, z: 100 }, 0);
    trim(w, left, 3);
    trim(w, lined, 2);
    trim(w, pairA, 2);
    trim(w, pairB, 2);
    w.step();
    const cs = combatStateOf(w);
    const slots = (q: Squad): number => attackSlots(w, cs, q);
    expect(slots(full)).toBe(MAX_ATTACKERS);
    expect(slots(left)).toBe(SWARM_ATTACKERS);
    // Two men next to a full squad of their own: part of its line.
    expect(slots(lined)).toBe(MAX_ATTACKERS);
    // Two remnants side by side: four men, more than SWARM_MEN.
    expect(slots(pairA)).toBe(MAX_ATTACKERS);
    expect(slots(general)).toBe(MAX_ATTACKERS);
    expect(slots(hero)).toBe(MAX_ATTACKERS);
  });
});

describe('even fights keep their pace (play-test round 15)', () => {
  // Before round 15 (6 seeds): men-at-arms 1 v 1 ended in 49.8 s mean (half the losers dead at 12.8 s),
  // Fyrd 1 v 1 in 32.5 s (9.1). The middle of the fight is the same; only the last man or two go faster.
  it('a 12 v 12 fight still lasts well over 30 s and loses half its men at the same pace', () => {
    const runs = [1, 2, 3, 4].map((s) => fight(s, ['en_man_at_arms'], 'en_man_at_arms'));
    for (const r of runs) expect(r.length).toBeGreaterThan(0);
    expect(mean(runs.map((r) => r.length))).toBeGreaterThan(35);
    expect(mean(runs.map((r) => r.half))).toBeGreaterThan(10);
  });

  it('a 16 v 16 spear fight does not end much faster', () => {
    const runs = [1, 2, 3, 4].map((s) => fight(s, ['en_fyrd_spear'], 'en_fyrd_spear'));
    for (const r of runs) expect(r.length).toBeGreaterThan(0);
    expect(mean(runs.map((r) => r.length))).toBeGreaterThan(22);
    expect(mean(runs.map((r) => r.half))).toBeGreaterThan(7);
  });
});
