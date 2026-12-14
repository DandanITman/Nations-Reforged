// Play-test round 16b (weigh): "sometimes i click attack zone and i feel like they walk to their deaths" and
// "gunmen in gunpowder age are too weak". Builder guard found that the army's weighing (src/sim/armies/
// strength.ts) rated gun squads with no foot in front of them at 0.7 of their worth, so an army of foot on Attack
// Area was "sure" of a fight against standing gunners and walked into their closing volleys (combat/ranged.ts).
// A foot army (a general and sword squads) on Attack Area at an area held by standing gun squads, in the open:
//  (g1) 4 sword squads against 4 gun squads of the same price; (g2) 8 sword squads against the same 4 (twice
//  the price; WEIGH_N=<n> sets the number for a measuring run); (b1) 4 sword squads against 4 bow squads of the
//  same price (bows are not changed: the comparison).
// Per run: the army's weighing before it closes (its squads closing, the holders standing), whether it closed (a
// melee), the outcome, the men lost on both sides and the army's label at the end.
// WEIGH_OUT=<file> writes one line per run, WEIGH_SEEDS=1,2,... picks the seeds, WEIGH_CASES=g1,b1 the cases,
// WEIGH_TRACE=1 adds the label, the sense and the gap every 2 s.

import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import { senseOf } from '../../src/sim/armies/caution';
import { armiesOf } from '../../src/sim/armies/state';
import { sideValue, squadStrength, type Weighed } from '../../src/sim/armies/strength';
import type { Army, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addCity, flat } from './fortsHelpers';

const OUT = process.env.WEIGH_OUT;
const say = (line: string): void => {
  if (OUT !== undefined && OUT !== '') appendFileSync(OUT, `${line}\n`);
};
const TRACE = process.env.WEIGH_TRACE === '1';
const SEEDS = (process.env.WEIGH_SEEDS ?? '1,2,3').split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n > 0);

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: true },
];

type CaseId = 'g1' | 'g2' | 'b1';
const ALL: CaseId[] = ['g1', 'g2', 'b1'];
const CASES = (process.env.WEIGH_CASES ?? '').split(',').filter((x): x is CaseId => (ALL as string[]).includes(x));

const SETS: Record<CaseId, { own: string[]; foe: string[] }> = {
  g1: { own: ['jp_taisho', 'jp_samurai', 'jp_samurai', 'jp_samurai', 'jp_samurai'], foe: ['en_musketeer', 'en_musketeer', 'en_musketeer', 'en_musketeer'] },
  g2: { own: ['jp_taisho', ...Array.from({ length: Number(process.env.WEIGH_N ?? 8) }, () => 'jp_samurai')], foe: ['en_musketeer', 'en_musketeer', 'en_musketeer', 'en_musketeer'] },
  b1: { own: ['jp_taisho', 'jp_samurai', 'jp_samurai', 'jp_samurai', 'jp_samurai'], foe: ['en_longbowman', 'en_longbowman', 'en_longbowman', 'en_longbowman'] },
};

const MAP = 800;
const Z = 400;
const START_X = 250;
const GOAL_X = 470;
/** The run's length (s). */
const MAX = 200;

const alive = (q: Squad): number => q.soldiers.filter((s) => s.alive).length;
const men = (list: readonly Squad[]): number => list.reduce((n, q) => n + alive(q), 0);

export interface WeighRun {
  id: CaseId;
  seed: number;
  /** The army's weighing of the fight before it closes (strength.ts sideValue: its own squads on the move, the holders standing). */
  weighed: number;
  closed: boolean;
  outcome: 'won' | 'wiped' | 'held' | 'fellBack' | 'fighting';
  lost: number;
  foeLost: number;
  label: string;
}

function makeArmy(w: World, player: number, squads: Squad[]): Army {
  w.issue({ kind: 'createArmy', player, squadIds: squads.map((s) => s.id) });
  w.step();
  return w.armies[w.armies.length - 1]!;
}

export function runWeigh(id: CaseId, seed: number): WeighRun {
  // A computer commander can decline an attack at poor odds. The other cases
  // measure a player-directed assault and how the defenders fare against it.
  const w = new World(flat(MAP), { players: [{ ...PLAYERS[0]!, isHuman: id !== 'g1' }, PLAYERS[1]!], seed });
  addCity(w, 0, 60, Z);
  w.player(0).age = 4;
  w.player(1).age = 4;
  const set = SETS[id];
  const own = set.own.map((t, i) => w.spawnSquad(0, t, { x: START_X - Math.floor(i / 4) * 14, z: Z + ((i % 4) - 1.5) * 16 }, Math.PI / 2));
  // The holders stand in one line across the area, facing the army.
  const foes = set.foe.map((t, i) => w.spawnSquad(1, t, { x: GOAL_X + 20, z: Z + (i - (set.foe.length - 1) / 2) * 16 }, -Math.PI / 2));
  const army = makeArmy(w, 0, own);
  w.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'attackRegion', x: GOAL_X, z: Z, r: 38 } });
  const men0 = men(own);
  const foe0 = men(foes);
  const side = (list: Squad[], stand: boolean): Weighed[] => list.map((q) => ({ type: q.type, strength: squadStrength(q), x: q.anchor.x, z: q.anchor.z, wall: false, stand }));
  const weighed = sideValue(side(own, false), side(foes, true)) / sideValue(side(foes, true), side(own, false));
  let closed = false;
  for (let t = 0; t < MAX * 20; t++) {
    w.step();
    if (t % 20 !== 0) continue;
    if (own.some((q) => q.engaged)) closed = true;
    if (TRACE && t % 40 === 0) {
      const br = armiesOf(w).brains.get(army.id);
      const s = br !== undefined ? senseOf(br) : null;
      let gap = Infinity;
      for (const q of own) for (const f of foes) if (alive(q) > 0 && alive(f) > 0) gap = Math.min(gap, Math.hypot(q.anchor.x - f.anchor.x, q.anchor.z - f.anchor.z));
      const a = w.armies.find((x) => x.id === army.id);
      say(`  ${t / 20} s [${a?.label ?? ''}] sense ${s?.mode ?? '-'} ${s?.ratio.toFixed(2) ?? '-'} gap ${gap.toFixed(0)} men ${men(own)} v ${men(foes)}`);
    }
    if (men(own) === 0 || men(foes) === 0) break;
  }
  const label = w.armies.find((a) => a.id === army.id)?.label ?? '';
  const left = men(own);
  const foeLeft = men(foes);
  const outcome = foeLeft === 0 ? 'won' : left === 0 ? 'wiped' : /fell back|falling back/i.test(label) ? 'fellBack' : /too strong|holding back|shooting from range/i.test(label) ? 'held' : 'fighting';
  return { id, seed, weighed, closed, outcome, lost: 1 - left / men0, foeLost: 1 - foeLeft / foe0, label };
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;

describe('round 16b (weigh): a foot army on Attack Area at standing gun squads', () => {
  const want = (id: CaseId): boolean => CASES.length === 0 || CASES.includes(id);
  const all = (id: CaseId): WeighRun[] =>
    SEEDS.map((seed) => {
      const r = runWeigh(id, seed);
      say(`${id} seed ${seed}: weighed ${r.weighed.toFixed(2)}, closed ${r.closed ? 'yes' : 'no'}, ${r.outcome}, lost ${pct(r.lost)} v ${pct(r.foeLost)}, "${r.label}"`);
      return r;
    });

  it.runIf(want('g1'))('(g1) does not walk its foot into gun squads of the same price', () => {
    for (const r of all('g1')) {
      // A methodical army weighs it under COMMIT (0.75): it does not close, and falls back from the first sight
      // of them (out of musket shot) with next to no loss. Before: weighed 2.36, closed, 71 to 88 percent lost.
      expect(r.weighed).toBeLessThan(0.75);
      expect(r.closed).toBe(false);
      expect(r.lost).toBeLessThan(0.2);
    }
  }, 120_000);

  it.runIf(want('g2'))('(g2) goes in when it has the men for it (twice their price), and wins', () => {
    for (const r of all('g2')) {
      expect(r.weighed).toBeGreaterThanOrEqual(0.75);
      expect(r.closed).toBe(true);
      expect(r.outcome).toBe('won');
    }
  }, 120_000);

  it.runIf(want('b1'))('(b1) bows of the same price: reported (the weighing of bows is not changed)', () => {
    for (const r of all('b1')) expect(r.outcome).not.toBe('fighting');
  }, 120_000);
});
