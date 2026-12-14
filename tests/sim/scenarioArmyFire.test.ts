// Play-test round 16b (armybrain, from builder guns' measure): "gunmen in gunpowder age are too weak". Gun
// and bow squads in an army under Attack Area fired under 1 shot per man per minute while the same squads on
// hand attack orders fired about 5 (guns) or 9 (bows): the army's gathering, line dressing, re-forming and
// break-off kept them walking instead of loading and firing.
// Two mixed armies (2 spear squads, a sword squad, 3 gun squads; or bows for the guns), three ways: Attack
// Area both ways, Attack Area against a holding army, and the reference: the same squads on hand attack
// orders. Per run: shots per man per minute of the ranged squads from the first shot to the end of the fight,
// and where their time went (firing, walking, standing) with the army's label at the time.
// Set ARMYFIRE_OUT to a file path to write one line per run there.

import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import { setArmySense } from '../../src/sim/armies/caution';
import type { Army, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap } from './helpers';

const OUT = process.env.ARMYFIRE_OUT;
const say = (line: string): void => {
  if (OUT !== undefined && OUT !== '') appendFileSync(OUT, `${line}\n`);
};

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: true },
];

type Kind = 'guns' | 'bows';
type Mode = 'both' | 'hold' | 'hand';

const SIDE: Record<Kind, [string[], string[]]> = {
  guns: [
    ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_teppo_ashigaru', 'jp_teppo_ashigaru', 'jp_teppo_ashigaru'],
    ['en_pikeman', 'en_pikeman', 'en_man_at_arms', 'en_musketeer', 'en_musketeer', 'en_musketeer'],
  ],
  bows: [
    ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_bushi_archer', 'jp_bushi_archer', 'jp_bushi_archer'],
    ['en_pikeman', 'en_pikeman', 'en_man_at_arms', 'en_longbowman', 'en_longbowman', 'en_longbowman'],
  ],
};

const alive = (q: Squad): number => (q.destroyed ? 0 : q.soldiers.filter((s) => s.alive).length);
const isRanged = (q: Squad): boolean => q.type.ranged !== null && q.type.gun === null;

function makeArmy(w: World, player: number, squads: Squad[]): Army {
  w.issue({ kind: 'createArmy', player, squadIds: squads.map((s) => s.id) });
  w.step();
  return w.armies[w.armies.length - 1]!;
}

export interface FireRun {
  kind: Kind;
  mode: Mode;
  seed: number;
  /** Shots per man per minute of side A's ranged squads (the side with the Attack Area order), and of both sides'. */
  rateA: number;
  rate: number;
  /** Seconds from the first shot to the end, and whether it ran to the cap. */
  dur: number;
  capped: boolean;
  /** Share of side A's ranged squad-seconds (first shot to end) spent walking, and standing without a shot in the last 14 s. */
  walking: number;
  silent: number;
  /** Seconds of the fight side A's label showed each of these. */
  labels: Record<string, number>;
  menA: number;
  menB: number;
}

const CAP = 240;

export function fireRun(kind: Kind, mode: Mode, seed: number): FireRun {
  const w = new World(flatMap(480), { players: PLAYERS, seed });
  const [ta, tb] = SIDE[kind];
  const A = ta.map((t, i) => w.spawnSquad(0, t, { x: 150 - (i >= 3 ? 14 : 0), z: 240 + ((i % 3) - 1) * 18 }, Math.PI / 2));
  const B = tb.map((t, i) => w.spawnSquad(1, t, { x: 330 + (i >= 3 ? 14 : 0), z: 240 + ((i % 3) - 1) * 18 }, -Math.PI / 2));
  let army: Army | null = null;
  let other: Army | null = null;
  if (mode !== 'hand') {
    army = makeArmy(w, 0, A);
    const b = makeArmy(w, 1, B);
    other = b;
    w.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'attackRegion', x: 337, z: 240, r: 40 } });
    w.issue({ kind: 'armyOrder', player: 1, army: b.id, order: mode === 'both' ? { kind: 'attackRegion', x: 143, z: 240, r: 40 } : { kind: 'holdArea', x: 337, z: 240, r: 40 } });
  }
  const side = (q: Squad): Squad[] => (q.owner === 0 ? B : A);
  const retarget = (): void => {
    for (const q of [...A, ...B]) {
      if (q.destroyed || q.order.kind === 'attack') continue;
      let best: Squad | null = null;
      let bestD = Infinity;
      for (const e of side(q)) {
        if (e.destroyed) continue;
        const d = Math.hypot(e.anchor.x - q.anchor.x, e.anchor.z - q.anchor.z);
        if (d < bestD) {
          bestD = d;
          best = e;
        }
      }
      if (best !== null) w.issue({ kind: 'attack', squadIds: [q.id], target: best.id });
    }
  };
  const shots = new Map<number, number>();
  const lastShot = new Map<number, number>();
  let first = -1;
  let manSecA = 0;
  let manSec = 0;
  let walk = 0;
  let silent = 0;
  let sqSec = 0;
  const labels: Record<string, number> = {};
  let seq = w.events.lastSeq;
  const ranged = [...A, ...B].filter(isRanged);
  const ids = new Set(ranged.map((q) => q.id));
  let t = 0;
  let capped = true;
  for (let k = 0; k < (CAP + 150) * 20; k++) {
    if (mode === 'hand' && k % 20 === 0) retarget();
    w.step();
    t = w.time;
    seq = w.events.forEachSince(seq, (e) => {
      if (e.kind !== 'shot' || !ids.has(e.squad)) return;
      if (first < 0) first = t;
      shots.set(e.squad, (shots.get(e.squad) ?? 0) + 1);
      lastShot.set(e.squad, t);
    });
    if (first < 0 || k % 20 !== 19) continue;
    for (const q of ranged) {
      const n = alive(q);
      manSec += n;
      if (q.owner !== 0) continue;
      manSecA += n;
      if (n === 0) continue;
      sqSec++;
      if (q.order.kind === 'move' || q.path.length > 0) walk++;
      else if (t - (lastShot.get(q.id) ?? -Infinity) > 14) silent++;
    }
    if (army !== null) {
      const key = army.label.replace(/[0-9]+/g, 'N');
      labels[key] = (labels[key] ?? 0) + 1;
    }
    const aLeft = A.some((q) => !q.destroyed);
    const bLeft = B.some((q) => !q.destroyed);
    // Decided: a side is dead, or an army broke off the fight (armies/caution.ts) and the other holds the field.
    const brokeOff = (a: Army | null): boolean => a !== null && /^(Fell back|Falling back)/.test(a.label);
    if (!aLeft || !bLeft || brokeOff(army) || brokeOff(other)) {
      capped = false;
      break;
    }
    if (t - first >= CAP) break;
  }
  const sum = (list: Squad[]): number => list.reduce((n, q) => n + (shots.get(q.id) ?? 0), 0);
  return {
    kind,
    mode,
    seed,
    rateA: manSecA > 0 ? (sum(A.filter(isRanged)) / manSecA) * 60 : 0,
    rate: manSec > 0 ? (sum(ranged) / manSec) * 60 : 0,
    dur: first >= 0 ? t - first : 0,
    capped,
    walking: sqSec > 0 ? walk / sqSec : 0,
    silent: sqSec > 0 ? silent / sqSec : 0,
    labels,
    menA: A.reduce((n, q) => n + alive(q), 0),
    menB: B.reduce((n, q) => n + alive(q), 0),
  };
}

const r1 = (x: number): number => Math.round(x * 10) / 10;
const pct = (x: number): string => `${Math.round(x * 100)}%`;

function line(r: FireRun): string {
  const top = Object.entries(r.labels)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([k, v]) => `${k} ${v}`)
    .join(', ');
  return `${r.kind} ${r.mode} seed ${r.seed}: shots/man/min A ${r1(r.rateA)} all ${r1(r.rate)}, ${Math.round(r.dur)} s${r.capped ? ' (cap)' : ''}, A's ranged walking ${pct(r.walking)} silent ${pct(r.silent)}, left ${r.menA} v ${r.menB}${top !== '' ? ` | ${top}` : ''}`;
}

const SEEDS = [5, 6, 7];
// ARMYFIRE_SENSE=0 measures the same runs with the army sense (armies/caution.ts) switched off.
setArmySense(process.env.ARMYFIRE_SENSE !== '0');
const mean = (list: number[]): number => list.reduce((s, x) => s + x, 0) / Math.max(1, list.length);

describe('scenario army fire (play-test round 16b): shooters under an army order fire as on a hand order', () => {
  for (const kind of ['guns', 'bows'] as const) {
    it(`${kind}: Attack Area both ways and against a holding army: at least 80 percent of the hand-order fire rate`, () => {
      const rate: Record<Mode, number[]> = { hand: [], both: [], hold: [] };
      const runs: FireRun[] = [];
      for (const mode of ['hand', 'both', 'hold'] as const) {
        for (const seed of SEEDS) {
          const r = fireRun(kind, mode, seed);
          say(line(r));
          runs.push(r);
          // The reference counts both sides (both are on hand orders); under the orders, the attacker's shooters.
          rate[mode].push(mode === 'hand' ? r.rate : r.rateA);
        }
      }
      const hand = mean(rate.hand);
      say(`${kind}: hand ${r1(hand)}, both ${r1(mean(rate.both))} (${pct(mean(rate.both) / hand)}), hold ${r1(mean(rate.hold))} (${pct(mean(rate.hold) / hand)})`);
      expect(hand).toBeGreaterThan(1);
      expect(mean(rate.both)).toBeGreaterThanOrEqual(hand * 0.8);
      expect(mean(rate.hold)).toBeGreaterThanOrEqual(hand * 0.8);
      // No stand-off: an Attack Area fight ends.
      for (const r of runs) if (r.mode !== 'hand') expect(r.capped).toBe(false);
    }, 240_000);
  }
});
