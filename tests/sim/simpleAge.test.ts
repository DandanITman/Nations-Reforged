import { describe, expect, it } from 'vitest';
import { AGES, LAST_AGE } from '../../src/data/ages';
import { DEFAULT_RULES } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { RESOURCES } from '../../src/data/resources';
import { unitForAge } from '../../src/data/roster';
import { getUnitType } from '../../src/data/units';
import { setupSkirmish } from '../../src/game/skirmish';
import { killSoldier } from '../../src/sim/combat/damage';
import { squadHealth, woundSquad } from '../../src/sim/combat/health';
import { combatStateOf, squadCombatOf } from '../../src/sim/combat/state';
import { lineResearchId, lineUpgradeFor } from '../../src/sim/economy/lines';
import { ageUp, researchOffer } from '../../src/sim/economy/research';
import { aliveCount } from '../../src/sim/units/formation';
import { World } from '../../src/sim/World';
import { addBuilding, flat, FORT_PLAYERS } from './fortsHelpers';

const lines = ['shock', 'spear', 'archers', 'siege'] as const;

function match(nation: NationId, startAge = 1) {
  const players = [{ ...FORT_PLAYERS[0]!, nation }, { ...FORT_PLAYERS[1]!, isHuman: true }];
  const w = new World(flat(), { players, seed: 43, rules: { ...DEFAULT_RULES, startAge } });
  setupSkirmish(w);
  w.player(0).governor = 'off';
  return w;
}

describe.each(['inca', 'haudenosaunee'] as const)('%s automatic line progression', nation => {
  it('advances trained and queued squads for free, including the age-three elite and siege crew', () => {
    const w = match(nation);
    const ps = w.player(0);
    const post = addBuilding(w, 'barracks', 0, ps.capital, 127, 300);
    const outside = w.spawnSquad(0, 'ro_hastatus', {x: 190, z: 80}, .7);
    const foe = w.spawnSquad(1, 'en_briton_spear', {x: 300, z: 80}, .5);
    const squads = new Map<string, typeof outside>();
    for (let age = 2; age <= LAST_AGE; age++) {
      for (const line of lines) {
        const id = ps.lineUnit[line];
        if (!id || squads.has(line)) continue;
        const sq = w.spawnSquad(0, id, { x: 80 + 25 * squads.size, z: 130 }, .7);
        killSoldier(w, combatStateOf(w), sq.soldiers[0]!, sq, null, 'melee', 0, 0, 0);
        woundSquad(sq, 2);
        sq.kills = 14;
        sq.rank = 2;
        sq.queue.push({ kind: 'attack', target: foe.id });
        squads.set(line, sq);
        post.queue.push({ typeId: id, progress: 8, time: 25, paid: { food: 60 } });
        if (line === 'archers') post.repeat = id;
      }
      const before = [...squads.values()].map(sq => ({
        health: squadHealth(sq).share, anchor: { ...sq.anchor },
        positions: new Map(sq.soldiers.map(s => [s.id, { ...s.pos }])),
      }));
      const stock = { ...ps.resources };
      const losses = ps.stats.lost;
      ageUp(w, 0, null);
      expect(ps.age).toBe(age);
      for (const r of RESOURCES) expect(ps.resources[r]).toBe(stock[r] + (AGES[age - 1]!.bonus[r] ?? 0));
      expect(ps.stats.lost).toBe(losses);
      expect(post.research).toBeNull();
      for (const [i, line] of lines.entries()) {
        const next = unitForAge(nation, line, age)!;
        expect(ps.lineUnit[line]).toBe(next);
        expect(lineUpgradeFor(w, 0, line)).toBeNull();
        expect(researchOffer(w, 0, lineResearchId(line))).toBeNull();
        const sq = squads.get(line);
        if (!sq) continue; // Siege starts in the second age.
        const old = before[i]!;
        expect(sq.type.id).toBe(next);
        expect(sq.anchor).toEqual(old.anchor);
        expect(sq.facing).toBe(.7);
        expect(sq.kills).toBe(14);
        expect(sq.rank).toBe(2);
        expect(sq.queue).toEqual([{ kind: 'attack', target: foe.id }]);
        for (const s of sq.soldiers) if (old.positions.has(s.id)) expect(s.pos).toEqual(old.positions.get(s.id));
        expect(squadHealth(sq).share).toBeCloseTo(old.health, 9);
        expect(aliveCount(sq)).toBe(Math.ceil(old.health * getUnitType(next).squadSize));
        expect(squadCombatOf(sq).alive).toBe(aliveCount(sq));
        expect(post.queue[i]).toEqual({ typeId: next, progress: 8, time: 25, paid: { food: 60 } });
      }
      expect(post.repeat).toBe(ps.lineUnit.archers);
      if (age === 3) {
        expect(nation === 'inca' ? ps.lineUnit.shock : ps.lineUnit.archers).toBe(nation === 'inca' ? 'in_elite' : 'ha_elite');
        expect(squads.get('siege')!.type.gun).toBe('ishihajiki');
      }
    }
    expect(outside.type.id).toBe('ro_hastatus');
    expect(foe.type.id).toBe('en_briton_spear');
    w.step();
  });

  it('starts at the requested tier and resizes fresh squads without creating casualties', () => {
    for (let age = 2; age <= LAST_AGE; age++) {
      const w = match(nation, age);
      const ps = w.player(0);
      expect(Object.keys(ps.lineUnit).sort()).toEqual([...lines].sort());
      for (const line of lines) expect(ps.lineUnit[line]).toBe(unitForAge(nation, line, age));
      if (age !== 2) continue;
      const squads = lines.map((line, i) => w.spawnSquad(0, ps.lineUnit[line]!, {x: 90 + 25 * i, z: 200}, 0));
      ageUp(w, 0, null);
      for (const sq of squads) {
        expect(aliveCount(sq)).toBe(sq.type.squadSize);
        expect(squadHealth(sq).share).toBe(1);
      }
      expect(ps.stats.lost).toBe(0);
    }
  });
});

it('keeps ordinary upgrade research for other nations', () => {
  for (const nation of ['rome', 'mongols'] as const) {
    const w = match(nation);
    const first = w.player(0).lineUnit.shock!;
    const sq = w.spawnSquad(0, first, { x: 100, z: 200 }, 0);
    ageUp(w, 0, null);
    expect(w.player(0).lineUnit.shock).toBe(first);
    expect(sq.type.id).toBe(first);
    expect(lineUpgradeFor(w, 0, 'shock')?.typeId).toBe(unitForAge(nation, 'shock', 2));
  }
});
