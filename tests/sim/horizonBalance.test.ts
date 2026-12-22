// A paired sample for each new nation. HORIZON_BALANCE=1 runs the longer matchups in docs/HORIZON_BALANCE.md.
import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, type MapKind } from '../../src/data/maps';
import { EXPANSION_IDS, HORIZON, type ExpansionId, type NationId } from '../../src/data/nations';
import { PLAYER_COLORS, type PlayerInfo } from '../../src/data/players';
import { isSimpleRoster, unitForAge } from '../../src/data/roster';
import { getUnitType, type UnitLine } from '../../src/data/units';
import { createMatch } from '../../src/game/match';
import { costValue } from '../../src/sim/ai/economy/budget';
import { poolHp } from '../../src/sim/combat/health';
import { aliveCount } from '../../src/sim/units/formation';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap } from './helpers';

const full = process.env.HORIZON_BALANCE === '1';
const seeds = full ? [11, 23, 37, 53, 67, 79, 101, 131] : [11];
const sides = [0, 1];
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

function players(nation: NationId, side: number, ai: boolean, opponent: NationId = 'rome'): PlayerInfo[] {
  return sides.map((id) => ({
    id, name: 'P' + id, color: PLAYER_COLORS[id]!, nation: id === side ? nation : opponent,
    isHuman: false, ...(ai ? { difficulty: 'normal' as const } : {}),
  }));
}

function line(nation: NationId, role: UnitLine, age = 3): string {
  const id = unitForAge(nation, role, age)!;
  expect(getUnitType(id).nation).toBe(nation);
  return id;
}

type Trial = 'line' | 'peer' | 'solo';

/** The second test matches the elite's role and gives both sides the corresponding support line. */
function matchup(nation: ExpansionId, trial: Trial) {
  // Simple rosters automatically replace one of these lines with their elite in Age III.
  // Compare the last regular pair, then test the Age III unit in both elite trials.
  const age = isSimpleRoster(nation) ? 2 : 3;
  const regular = (n: NationId) => [line(n, 'shock', age), line(n, 'archers', age)];
  if (trial === 'line') return { ours: regular(nation), theirs: regular('rome') };
  const id = HORIZON[nation].code + '_elite';
  const type = getUnitType(id);
  expect(type.nation).toBe(nation);
  expect(type.age).toBe(3);
  const peer = type.mount === 'horse' ? (type.ranged ? 'jp_bushi_horse_archer' : 'en_knight')
    : type.ranged ? 'eg_kushite_archer' : 'ro_praetorian';
  if (trial === 'solo') return { ours: [id], theirs: [peer] };
  const support = type.ranged || type.mount === 'horse' ? 'shock' : 'archers';
  return {
    ours: [line(nation, support), id], theirs: [line(getUnitType(peer).nation, support), peer],
  };
}

function battle(ours: string[], theirs: string[], side: number, seed: number, age = 3) {
  const nation = getUnitType(ours[0]!).nation;
  const world = new World(flatMap(240), { seed, players: players(nation, side, false, getUnitType(theirs[0]!).nation) });
  const armies = sides.map((p) => {
    world.player(p).age = age;
    const types = p === side ? ours : theirs;
    const spent = types.reduce((v, t) => v + costValue(getUnitType(t).cost), 0);
    const sign = p === 0 ? 1 : -1;
    const squads = types.map((t, i) => {
      const x = 120 + (i - (types.length - 1) / 2) * 15;
      const z = 120 - sign * (getUnitType(t).line === 'archers' ? 39 : 28);
      const sq = world.spawnSquad(p, t, { x, z }, p === 0 ? 0 : Math.PI);
      world.issue({ kind: 'attackMove', squadIds: [sq.id], target: { x, z: 120 + sign * 48 }, facing: null, frontage: null });
      return sq;
    });
    const hp = () => squads.reduce((n, s) => n + poolHp(s), 0);
    const men = () => squads.reduce((n, s) => n + aliveCount(s), 0);
    return { spent, squads, hp, men, start: hp() };
  });
  for (let t = 0; t < 45 / SIM_DT; t++) {
    world.step();
    if (armies.some((a) => a.squads.every((s) => s.destroyed))) break;
  }
  const a = armies[side]!, b = armies[1 - side]!;
  expect(a.hp() + b.hp()).toBeLessThan(a.start + b.start);
  return { spent: [a.spent, b.spent], ours: a.men(), theirs: b.men(), lead: a.hp() / a.start - b.hp() / b.start };
}

function opening(nation: ExpansionId, side: number, map: MapKind, seed: number) {
  const { world } = createMatch({
    mode: 'skirmish', seed, debug: false, players: players(nation, side, true),
    rules: { ...DEFAULT_RULES, size: 'small', map, events: false },
  });
  expect(world.player(0).resources).toEqual(world.player(1).resources);
  for (let t = 0; t < 120 / SIM_DT; t++) world.step();
  function read(p: number) {
    const { gathered, trained, buildings } = world.player(p).stats;
    const value = costValue(gathered);
    expect(value).toBeGreaterThan(0);
    expect(trained).toBeGreaterThan(0);
    expect(buildings).toBeGreaterThan(0);
    return { value, trained, buildings, food: gathered.food, timber: gathered.timber };
  }
  return { ours: read(side), theirs: read(1 - side) };
}

describe('Horizon field balance', () => {
  const trials: Trial[] = full ? ['line', 'peer', 'solo'] : ['line', 'peer'];
  for (const trial of trials) {
    it.each(EXPANSION_IDS)(trial + ' matchup, %s', (nation) => {
      const { ours, theirs } = matchup(nation, trial);
      const age = trial === 'line' && isSimpleRoster(nation) ? 2 : 3;
      const runs = seeds.flatMap((seed) => sides.map((p) => battle(ours, theirs, p, seed, age)));
      const [spent, peer] = runs[0]!.spent;
      if (nation === 'chinese') expect(spent).toBeCloseTo(0.8 * peer);
      else if (nation === 'khmer' && trial !== 'line') expect(spent).toBeGreaterThan(2 * peer);
      else expect(ours.map((t) => getUnitType(t).cost)).toEqual(theirs.map((t) => getUnitType(t).cost));
      if (full) {
        const wins = runs.filter((r) => r.lead > 0.05).length;
        const losses = runs.filter((r) => r.lead < -0.05).length;
        console.log('battle', nation, trial, JSON.stringify({
          spent: runs[0]!.spent, wins, losses,
          ours: mean(runs.map((r) => r.ours)), theirs: mean(runs.map((r) => r.theirs)), lead: mean(runs.map((r) => r.lead)),
        }));
        // A higher-priced herd should win against a single ordinary squad.
        if (nation === 'khmer' && trial !== 'line') expect(wins).toBeGreaterThan(losses);
        else expect(Math.max(wins, losses)).toBeLessThan(runs.length);
      }
    }, 120_000);
  }
});

it('the Elephant Guard beats two Knight squads even with sides reversed', () => {
  for (const side of sides) {
    const fight = battle(['kh_elite'], ['en_knight', 'en_knight'], side, 197);
    expect(fight.lead).toBeGreaterThan(0.05);
  }
});

// Extra mirrored field trials for balance work. Keep the expensive cases out of a normal test run.
describe.skipIf(process.env.ARMY_BALANCE !== '1')('Army comparisons', () => {
  const cases: [string[], string[], number][] = [];
  for (const n of ['japan', 'egypt', 'england', 'rome'] as const) {
    cases.push([[line(n, 'shock'), line(n, 'archers')], ['ro_palatinus', 'ro_toxotes'], 3]);
  }
  for (const count of [2, 3, 4]) cases.push([['kh_elite'], Array(count).fill('en_knight'), 3]);
  for (const count of [3, 8]) cases.push([['kh_elite'], Array(count).fill('en_pikeman'), 4]);
  cases.push([['kh_elite'], ['by_elite'], 3]);
  cases.push([Array(5).fill('cn_tachi_warrior'), Array(4).fill('mo_tachi_warrior'), 2]);
  for (const role of ['shock', 'archers', 'spear', 'gunpowder'] as const) {
    const age = role === 'gunpowder' ? 4 : 2;
    cases.push([Array(5).fill(line('chinese', role, age)), Array(4).fill(line('japan', role, age)), age]);
  }
  it.each(cases)('%j against %j', (ours, theirs, age) => {
    const runs = seeds.flatMap(seed => sides.map(p => battle(ours, theirs, p, seed, age)));
    if (getUnitType(ours[0]!).nation === 'chinese') expect(runs[0]!.spent[0]).toBe(runs[0]!.spent[1]);
    console.log('army', ours[0], ours.length, theirs[0], theirs.length, {
      spent: runs[0]!.spent, wins: runs.filter(run => run.lead > .05).length,
      losses: runs.filter(run => run.lead < -.05).length, lead: mean(runs.map(run => run.lead)),
    });
  }, 120_000);
});

describe.skipIf(!full)('Horizon AI openings', () => {
  it.each(EXPANSION_IDS)('mirrored starts against Rome, %s', (nation) => {
    const runs = sides.flatMap((p) => [opening(nation, p, 'openPlains', 5), opening(nation, p, 'twinRivers', 17)]);
    const average = (key: 'ours' | 'theirs') => Object.fromEntries(
      (['value', 'trained', 'buildings', 'food', 'timber'] as const).map((k) => [k, mean(runs.map((r) => r[key][k]))]),
    );
    console.log('opening', nation, JSON.stringify({ ours: average('ours'), theirs: average('theirs') }));
  }, 180_000);
});
