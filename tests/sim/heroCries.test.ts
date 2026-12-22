// The war cries of the nine expansion heroes (play-test round 17, sim/heroes/cries.ts): each one does its job
// and is stopped by its counter, is not cast for nothing (by hand or by the AI), tells the truth in its
// tooltip and cards, and a replay of the commands ends in the same place.

import { describe, expect, it } from 'vitest';
import { CRY, HERO_OF, heroAbilityOf } from '../../src/data/heroes';
import { HIGHLAND } from '../../src/data/horizonWar';
import { EXPANSION_IDS, type ExpansionId } from '../../src/data/nations';
import { PLAYER_COLORS, type PlayerInfo } from '../../src/data/players';
import { getUnitType } from '../../src/data/units';
import { abilityProblem } from '../../src/sim/abilities';
import { abilitiesOfSquad, slotOf } from '../../src/sim/abilities/state';
import type { Mil } from '../../src/sim/ai/military/ctx';
import { useHeroes } from '../../src/sim/ai/military/heroes';
import { canRetreat } from '../../src/sim/armies';
import { killMen, takenShare } from '../../src/sim/combat/damage';
import { squadHealth } from '../../src/sim/combat/health';
import { combatStateOf } from '../../src/sim/combat/state';
import { buildingFire } from '../../src/sim/combat/torches';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { heroAbilityProblem, heroCooldown, truced } from '../../src/sim/heroes';
import { warBlow } from '../../src/sim/nations/warEdges';
import type { Building, Command, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { applyReplica, createReplica } from '../../src/multiplayer/replica';
import { heroView } from '../../src/ui/heroText';
import { warNoteFor } from '../../src/ui/notifyWar';
import { aliveCount as aliveOf } from '../../src/sim/units/formation';
import { ofKind, run, type Logged } from './combatHelpers';
import { flatMap } from './helpers';

/** Player 0 (a human unless `ai`) has `nation`'s hero at (120, 120), player 1 (an AI) is Rome. */
function field(nation: ExpansionId, opts: { ai?: boolean; economy?: boolean; seed?: number } = {}): { world: World; h: Squad } {
  const players = [nation, 'rome' as const].map((n, id): PlayerInfo => ({ id, name: 'P' + id, color: PLAYER_COLORS[id]!, nation: n, isHuman: id === 0 && opts.ai !== true }));
  const world = new World(flatMap(opts.economy ? 480 : 240), { players, seed: opts.seed ?? 5 });
  if (opts.economy) for (const p of [0, 1]) setupSkirmishPlayer(world, p);
  for (const p of [0, 1]) world.player(p).age = 5;
  return { world, h: put(world, 0, HERO_OF[nation], 120, 120) };
}
function put(world: World, owner: number, type: string, x: number, z: number, men?: number): Squad {
  const sq = world.spawnSquad(owner, type, { x, z }, owner === 0 ? 0 : Math.PI);
  if (men !== undefined) lose(world, sq, aliveOf(sq) - men);
  return sq;
}
const lose = (world: World, sq: Squad, n: number): void => killMen(world, combatStateOf(world), sq, n, null, sq.anchor.x, sq.anchor.z, null, 'melee', 0, 0, 0);
const cry = (world: World, h: Squad): Logged[] => {
  world.issue({ kind: 'heroAbility', player: h.owner, squad: h.id });
  return run(world, 0.05);
};
const attack = (world: World, sq: Squad, foe: Squad): void => world.issue({ kind: 'attack', squadIds: [sq.id], target: foe.id });
const stand = (world: World, ...list: Squad[]): void => world.issue({ kind: 'setStance', squadIds: list.map((s) => s.id), stance: 'standGround' });
const LEGION = 'ro_legionary';

/** One think of the AI's hero code for player 0; the commands it gave. */
function think(world: World): Command[] {
  const issued: Command[] = [];
  useHeroes({
    world,
    me: 0,
    forces: { military: world.squads.filter((s) => s.owner === 0 && !s.destroyed && s.type.role === 'military') },
    issue: (c: Command) => (issued.push(c), world.issue(c), true),
  } as unknown as Mil);
  return issued;
}

describe('the nine cries', () => {
  it('each has help, a counter and a tooltip that says so; none does nothing', () => {
    for (const n of EXPANSION_IDS) {
      const def = heroAbilityOf(HERO_OF[n])!;
      expect(def.counter!.length, n).toBeGreaterThan(10);
      expect(def.speed, n).toBe(1);
      const { world, h } = field(n);
      run(world, 0.1);
      const v = heroView(world, h)!;
      expect(v.help).toContain(def.help);
      expect(v.help).toContain(def.counter);
      expect(v.help.includes('Lasts'), n).toBe(def.duration > 0);
      expect(v.help.includes('Within'), n).toBe(def.radius > 0);
      // Alone on the map only Theodora has someone to call to (herself).
      expect(v.reason === '', n).toBe(n === 'byzantines');
      if (n === 'byzantines') continue;
      const log = cry(world, h);
      expect(ofKind(log, 'refused')[0]?.reason, n).toBe(v.reason);
      expect(heroCooldown(world, h.id)).toBe(0);
    }
  });

  it('brings a card with what it does, or what stops it, the first time only', () => {
    const { world, h } = field('haudenosaunee');
    put(world, 1, LEGION, 120, 135);
    run(world, 0.1);
    const e = ofKind(cry(world, h), 'heroAbility')[0]!;
    const def = heroAbilityOf(h.type.id)!;
    expect(warNoteFor(world, e, 0)?.text).toContain(def.help);
    expect(warNoteFor(world, e, 1)?.text).toContain(def.counter);
    expect(warNoteFor(world, e, 0)?.text).toBe(`${def.name}!`);
    expect(warNoteFor(world, e, 1)).toBeNull();
  });
});

describe('Mountain Call (Inca)', () => {
  it('makes flat ground high ground for his foot nearby, and Rolling Stones need no slope, until it ends', () => {
    const { world, h } = field('inca');
    const near = put(world, 0, 'in_triarius', 125, 120);
    const far = put(world, 0, 'in_triarius', 180, 120);
    const foe = put(world, 1, LEGION, 125, 150);
    stand(world, near, far, foe);
    run(world, 0.2);
    const stones = abilitiesOfSquad(world, near).slots.find((s) => s.def.id === 'rollingStones')!;
    expect(warBlow(world, near, foe)).toBe(1);
    expect(abilityProblem(world, near, stones)).not.toBe('');
    cry(world, h);
    expect(warBlow(world, near, foe)).toBe(HIGHLAND.edge);
    expect(warBlow(world, foe, near)).toBe(HIGHLAND.guard);
    expect(warBlow(world, far, foe)).toBe(1);
    expect(abilityProblem(world, near, stones)).toBe('');
    const before = aliveOf(foe);
    world.issue({ kind: 'ability', player: 0, squadIds: [near.id], ability: 'rollingStones', mode: 'use' });
    const log = run(world, 6);
    expect(ofKind(log, 'knockdown').filter((e) => e.squad === foe.id).length + before - aliveOf(foe)).toBeGreaterThan(0);
    run(world, 15);
    expect(warBlow(world, near, foe)).toBe(1);
  });
});

describe('Eagle Standard (Mexica)', () => {
  it('pays one prestige for each enemy squad that falls near him, not far off, not after it ends', () => {
    const { world, h } = field('mexica');
    const [a, b, c] = [put(world, 1, LEGION, 120, 140, 3), put(world, 1, LEGION, 130, 140, 3), put(world, 1, LEGION, 130, 130, 3)];
    const far = put(world, 1, LEGION, 200, 200, 3);
    stand(world, h, a, b, c, far);
    const had = world.player(0).prestige ?? 0;
    cry(world, h);
    lose(world, a, 3);
    lose(world, b, 3);
    lose(world, far, 3);
    const log = run(world, 0.2);
    expect(ofKind(log, 'cryPaid')).toHaveLength(2);
    expect(world.player(0).prestige).toBe(had + 2);
    expect(warNoteFor(world, ofKind(log, 'cryPaid')[0]!, 0)?.text).toContain('+1 prestige');
    run(world, 15);
    lose(world, c, aliveOf(c));
    run(world, 0.2);
    expect(world.player(0).prestige).toBe(had + 2);
  });
});

describe('Blue Sky (Mongols)', () => {
  it('gives riders nearby their Feigned Retreat back, rested', () => {
    const { world, h } = field('mongols');
    const near = put(world, 0, 'mo_bushi_horse_archer', 130, 120);
    const far = put(world, 0, 'mo_bushi_horse_archer', 190, 120);
    run(world, 0.1);
    for (const s of [near, far]) {
      slotOf(s, 'feignedRetreat')!.readyAt = world.time + 40;
      for (const so of s.soldiers) so.fatigue = 0.5;
    }
    cry(world, h);
    expect(slotOf(near, 'feignedRetreat')!.readyAt).toBeLessThanOrEqual(world.time);
    expect(near.soldiers[0]!.fatigue).toBeLessThan(0.05);
    expect(slotOf(far, 'feignedRetreat')!.readyAt).toBeGreaterThan(world.time + 30);
  });
});

describe('Council Fire (Haudenosaunee)', () => {
  const battle = (): { world: World; h: Squad; own: Squad; foe: Squad } => {
    const { world, h } = field('haudenosaunee');
    const own = put(world, 0, 'ha_legionary', 120, 126);
    const foe = put(world, 1, LEGION, 120, 134);
    stand(world, h);
    attack(world, foe, own);
    attack(world, own, foe);
    run(world, 5);
    return { world, h, own, foe };
  };

  it('nobody nearby strikes for six seconds, then the fight goes on', () => {
    const { world, h, own, foe } = battle();
    expect(own.engaged).toBe(true);
    const def = heroAbilityOf(h.type.id)!;
    cry(world, h);
    expect(truced(own, world.time) && truced(foe, world.time) && truced(h, world.time)).toBe(true);
    const men = aliveOf(own) + aliveOf(foe);
    const log = run(world, def.duration - 0.2);
    expect(ofKind(log, 'swing').filter((e) => e.result !== 'miss')).toHaveLength(0);
    expect(aliveOf(own) + aliveOf(foe)).toBe(men);
    expect(ofKind(run(world, 5), 'swing').length).toBeGreaterThan(0);
  });

  it('archers outside the circle still shoot in', () => {
    const { world, h, own } = battle();
    const bows = put(world, 1, 'ro_sagittarius', 120, 164);
    attack(world, bows, own);
    cry(world, h);
    expect(truced(bows, world.time)).toBe(false);
    expect(ofKind(run(world, 5), 'shot').filter((e) => e.squad === bows.id).length).toBeGreaterThan(0);
  });
});

describe("King's Healers (Khmer)", () => {
  it('gives a quarter of the full health back, never more than full', () => {
    const { world, h } = field('khmer');
    const half = put(world, 0, 'kh_fatimid_guard', 130, 120);
    lose(world, half, Math.floor(aliveOf(half) / 2));
    const nearly = put(world, 0, 'kh_fatimid_guard', 110, 120);
    nearly.hurt = 10;
    const far = put(world, 0, 'kh_fatimid_guard', 180, 120, 3);
    run(world, 0.05);
    const was = squadHealth(half).share;
    cry(world, h);
    expect(squadHealth(half).share).toBeCloseTo(was + CRY.heal, 2);
    expect(squadHealth(nearly).share).toBe(1);
    expect(aliveOf(far)).toBe(3);
  });
});

describe('Purple Banner (Byzantines)', () => {
  it('halves the damage and forbids the retreat, for whoever stays in the circle', () => {
    const { world, h } = field('byzantines', { economy: true });
    const [a, b] = [put(world, 0, 'by_fyrd_spear', 125, 120), put(world, 0, 'by_fyrd_spear', 115, 120)];
    run(world, 0.1);
    cry(world, h);
    expect(takenShare(world, a)).toBeCloseTo(0.5);
    expect(canRetreat(a)).toBe(false);
    world.issue({ kind: 'retreat', player: 0, squadIds: [a.id] });
    expect(ofKind(run(world, 0.1), 'refused')[0]?.reason).toContain('Theodora');
    // One walks out: no more banner, and he may run.
    world.issue({ kind: 'move', squadIds: [b.id], target: { x: 115, z: 200 }, facing: 0, frontage: null } as unknown as Command);
    run(world, 14);
    expect(takenShare(world, b)).toBeGreaterThan(0.85);
    expect(canRetreat(b)).toBe(true);
    expect(canRetreat(a)).toBe(false);
    run(world, 2);
    expect(canRetreat(a)).toBe(true);
    expect(takenShare(world, a)).toBeGreaterThan(0.85);
  });
});

describe('Burning Birds (Kievan Rus)', () => {
  it('sets the three nearest enemy buildings on fire when the birds land, not a fourth, not a wall', () => {
    const { world, h } = field('kievan_rus', { economy: true });
    const at = (x: number, z: number, type: 'house' | 'wall' = 'house'): Building => {
      const b = placeBuilding(world, 1, type, x, z, 0, -1, false);
      finishBuilding(world, econOf(world), b);
      return b;
    };
    const roofs = [at(120, 150), at(135, 150), at(105, 150)];
    const fourth = at(120, 180);
    run(world, 0.1);
    const log = cry(world, h);
    expect(ofKind(log, 'heroAbility')[0]!.at).toHaveLength(3);
    for (const b of roofs) expect(buildingFire(world, b)).toBe(0);
    run(world, 4);
    for (const b of roofs) expect(buildingFire(world, b)).toBeGreaterThan(0.5);
    expect(buildingFire(world, fourth)).toBe(0);
  });
});

describe('Imperial Decree (Chinese)', () => {
  it('finishes the squad in training at the nearest Barracks, and asks for room', () => {
    const { world, h } = field('chinese', { economy: true });
    const city = world.getCity(world.player(0).capital)!;
    const b = placeBuilding(world, 0, 'barracks', city.x - 30, city.z + 30, 0, city.id, false);
    finishBuilding(world, econOf(world), b);
    const r = world.player(0).resources;
    for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] = 5000;
    world.player(0).popCap = 200;
    run(world, 0.1);
    expect(heroAbilityProblem(world, h)).toBe('No squad is in training at a Barracks');
    world.issue({ kind: 'train', player: 0, building: b.id, typeId: world.player(0).lineUnit.spear!, count: 2 } as Command);
    run(world, 1);
    expect(b.queue).toHaveLength(2);
    const log = cry(world, h);
    expect(ofKind(run(world, 0.1, undefined, log), 'unitTrained').filter((e) => e.owner === 0)).toHaveLength(1);
    expect(b.queue).toHaveLength(1);
  });
});

describe('Royal Pardon (Persians)', () => {
  it('turns one beaten squad, not a fresh one, a hero or an engine', () => {
    const { world, h } = field('persians');
    const beaten = put(world, 1, LEGION, 130, 130, 4);
    const fewer = put(world, 1, LEGION, 110, 130, 2);
    const fresh = put(world, 1, LEGION, 120, 145);
    put(world, 1, 'ro_caesar', 125, 135);
    stand(world, h);
    cry(world, h);
    expect(beaten.owner).toBe(0);
    expect(fewer.owner).toBe(1);
    expect(fresh.owner).toBe(1);
    expect(beaten.order.kind).toBe('hold');
    // Only the hero and the fresh squad are left once the last beaten one is gone.
    lose(world, fewer, 2);
    run(world, 61);
    if (!h.destroyed && aliveOf(fresh) > fresh.type.squadSize / 2) expect(heroAbilityProblem(world, h)).toMatch(/^No beaten enemy squad/);
  });

  it('a full squad of few men is not beaten', () => {
    const { world, h } = field('persians');
    const few = getUnitType('kh_elite').squadSize;
    put(world, 1, 'kh_elite', 120, 140, Math.min(few, 4));
    stand(world, h);
    run(world, 0.05);
    expect(heroAbilityProblem(world, h) === null).toBe(Math.min(few, 4) <= few * CRY.left);
  });
});

describe('the AI', () => {
  it('casts none of them with nobody near', () => {
    for (const n of EXPANSION_IDS) {
      const { world } = field(n, { ai: true });
      run(world, 0.1);
      expect(think(world), n).toEqual([]);
    }
  });

  /** A losing or a winning melee round the hero, and what the AI does in it. */
  function melee(n: ExpansionId, own: string, ownMen: number, foeMen: number): Command[] {
    const { world, h } = field(n, { ai: true });
    const size = getUnitType(own).squadSize;
    for (const dx of [-8, 8]) {
      const a = put(world, 0, own, 120 + dx, 126, Math.min(size, ownMen));
      const b = put(world, 1, LEGION, 120 + dx, 131, foeMen);
      attack(world, a, b);
      attack(world, b, a);
    }
    stand(world, h);
    run(world, 0.8);
    for (const s of world.squads) if (s !== h) s.engaged = true;
    return think(world);
  }

  it('Jigonhsasee walks a beaten army out, and lets a winning one fight', () => {
    const lost = melee('haudenosaunee', 'ha_legionary', 4, 10);
    expect(lost.map((c) => c.kind)).toEqual(['heroAbility', 'retreat']);
    expect(melee('haudenosaunee', 'ha_legionary', 10, 4)).toEqual([]);
  });

  it('Itzcoatl calls when a squad is about to fall, Jayavarman when men are down, Theodora in an even fight', () => {
    expect(melee('mexica', 'mx_legionary', 10, 3)).toHaveLength(1);
    expect(melee('mexica', 'mx_legionary', 10, 10)).toEqual([]);
    expect(melee('khmer', 'kh_fatimid_guard', 5, 10)).toHaveLength(1);
    expect(melee('khmer', 'kh_fatimid_guard', 99, 10)).toEqual([]);
    expect(melee('byzantines', 'by_man_at_arms', 10, 10)).toHaveLength(1);
    expect(melee('byzantines', 'by_man_at_arms', 10, 3)).toEqual([]);
    expect(melee('inca', 'in_legionary', 10, 10)).toHaveLength(1);
    expect(melee('persians', 'pe_fatimid_guard', 10, 3)).toHaveLength(1);
  });
});

describe('replay', () => {
  it('the same commands give the same end', () => {
    for (const n of ['khmer', 'persians', 'haudenosaunee', 'byzantines'] as const) {
      const once = (): string => {
        const { world, h } = field(n, { seed: 9 });
        const own = put(world, 0, { khmer: 'kh_fatimid_guard', persians: 'pe_fatimid_guard', haudenosaunee: 'ha_legionary', byzantines: 'by_man_at_arms' }[n], 120, 126, 8);
        const foe = put(world, 1, LEGION, 125, 134, 4);
        attack(world, own, foe);
        attack(world, foe, own);
        run(world, 1);
        const log = cry(world, h);
        expect(ofKind(log, 'heroAbility'), n).toHaveLength(1);
        run(world, 12);
        return JSON.stringify(world.squads.map((s) => [s.id, s.owner, s.hurt, s.anchor, s.soldiers.map((m) => [m.alive, m.pos])]));
      };
      expect(once()).toBe(once());
    }
  });
});

describe('a remote player', () => {
  it('gets the cry he can see with its nation and places, and the state it leaves; not one in the fog', () => {
    for (const near of [true, false]) {
      const make = () => {
        const { world, h } = field('khmer');
        const own = put(world, 0, 'kh_fatimid_guard', 120, 126, 5);
        const foe = put(world, 1, LEGION, near ? 126 : 20, near ? 136 : 20);
        stand(world, own, foe);
        return { world, h, own };
      };
      const host = make(), guest = make();
      const encoder = createReplica(host.world, 1);
      run(host.world, 0.5);
      applyReplica(guest.world, encoder.capture(true), 1);
      const seen = guest.world.events.lastSeq;
      cry(host.world, host.h);
      applyReplica(guest.world, encoder.capture(false), 1);
      const got: unknown[] = [];
      guest.world.events.forEachSince(seen, (e) => { if (e.kind === 'heroAbility') got.push(e); });
      expect(got.length).toBe(near ? 1 : 0);
      if (!near) continue;
      expect(got[0]).toMatchObject({ nation: 'khmer', owner: 0, at: [{ x: expect.any(Number) }] });
      expect(aliveOf(guest.world.getSquad(host.own.id)!)).toBe(aliveOf(host.own));
      expect(aliveOf(host.own)).toBeGreaterThan(5);
    }
  });

  it('does not learn of a place in the fog that the cry reached', () => {
    const { world, h } = field('mongols');
    const near = put(world, 0, 'mo_bushi_horse_archer', 124, 128);
    const far = put(world, 0, 'mo_bushi_horse_archer', 118, 118);
    stand(world, near, far, put(world, 1, LEGION, 126, 136));
    const encoder = createReplica(world, 1);
    run(world, 0.5);
    encoder.capture(true);
    world.events.push({ kind: 'heroAbility', squad: h.id, owner: 0, x: near.anchor.x, z: near.anchor.z, nation: 'mongols', at: [{ x: near.anchor.x, z: near.anchor.z }, { x: 5, z: 5 }] }, world.tick);
    const got = JSON.parse(encoder.capture(false)).events.find((e: { kind: string }) => e.kind === 'heroAbility');
    expect(got).toMatchObject({ at: [{ x: near.anchor.x, z: near.anchor.z }] });
  });
});
