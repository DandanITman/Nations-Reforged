// The signature war moves of the nine expansion nations (play-test round 17, data/horizonWar.ts): each one
// does its job, its counter works, and the AI casts it.

import { describe, expect, it } from 'vitest';
import { ABILITIES, type AbilityId } from '../../src/data/abilities';
import { AMBUSH, FEINT, GREEK_FIRE, HIGHLAND, STAMPEDE, UNDYING, WALLS, WAR_MOVES, WHISTLE } from '../../src/data/horizonWar';
import { EXPANSION_IDS } from '../../src/data/nations';
import { PLAYER_COLORS, type PlayerInfo } from '../../src/data/players';
import { getUnitType } from '../../src/data/units';
import { abilityProblem } from '../../src/sim/abilities';
import { chargeBoost, feintKill, outOfOrder, shyForce, wallsUp } from '../../src/sim/abilities/hooks';
import { abilitiesOfSquad, slotOf } from '../../src/sim/abilities/state';
import { isBurning } from '../../src/sim/combat/burning';
import { killMen } from '../../src/sim/combat/damage';
import { poolHp } from '../../src/sim/combat/health';
import { mantletCover } from '../../src/sim/combat/siegeCover';
import { combatStateOf, isDown } from '../../src/sim/combat/state';
import { hiddenFrom } from '../../src/sim/heroes';
import { trotPace } from '../../src/sim/nations/onTheMove';
import { hillPace, warAim, warBlow, warSkill } from '../../src/sim/nations/warEdges';
import { lured, shaken, shy } from '../../src/sim/nations/warState';
import type { MapData } from '../../src/sim/map/types';
import type { Fieldwork, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { warNoteFor } from '../../src/ui/notifyWar';
import { aliveOf, ofKind, run, type Logged } from './combatHelpers';
import { flatMap } from './helpers';

/** Player 0 plays `a`'s nation (a human unless `ai`), player 1 is an AI with `b`'s. */
function field(a: string, b: string, opts: { ai?: boolean; gap?: number; map?: MapData; seed?: number } = {}): { world: World; sq: Squad; foe: Squad } {
  const players = [a, b].map((t, id): PlayerInfo => ({ id, name: 'P' + id, color: PLAYER_COLORS[id]!, nation: getUnitType(t).nation, isHuman: id === 0 && opts.ai !== true }));
  const world = new World(opts.map ?? flatMap(240), { players, seed: opts.seed ?? 5 });
  for (const p of [0, 1]) world.player(p).age = 5;
  const gap = opts.gap ?? 30;
  const sq = world.spawnSquad(0, a, { x: 120, z: 120 }, 0);
  const foe = world.spawnSquad(1, b, { x: 120, z: 120 + gap }, Math.PI);
  return { world, sq, foe };
}
const use = (world: World, sq: Squad, ability: AbilityId, mode: 'use' | 'on' | 'auto' = 'use'): void => world.issue({ kind: 'ability', player: sq.owner, squadIds: [sq.id], ability, mode });
const attack = (world: World, sq: Squad, foe: Squad): void => world.issue({ kind: 'attack', squadIds: [sq.id], target: foe.id });
const isOn = (sq: Squad, id: AbilityId): boolean => slotOf(sq, id)?.on === true;
const moves = (log: Logged[], owner = 0) => ofKind(log, 'warMove' as SimEvent['kind'] & 'warMove').filter((e) => e.owner === owner);
const share = (sq: Squad): number => poolHp(sq) / 100;
const lose = (world: World, sq: Squad, by: Squad, n: number): void => killMen(world, combatStateOf(world), sq, n, null, sq.anchor.x, sq.anchor.z, by, 'melee', 0, 0, 0);
/** A slope along z: high at low z, `rise` m per m. */
function slopeMap(rise: number): MapData {
  const m = flatMap(240);
  for (let j = 0; j < m.hd; j++) for (let i = 0; i < m.hw; i++) m.heights[j * m.hw + i] = 5 + (m.depth - j * m.heightRes) * rise;
  return m;
}
function woods(x: number, z: number): MapData {
  const m = flatMap(240);
  for (let i = 0; i < 8; i++) m.trees.push({ x: x + Math.cos(i * 0.8) * 6, z: z + Math.sin(i * 0.8) * 6, scale: 1, rot: 0, kind: 0 } as unknown as MapData['trees'][number]);
  return m;
}

describe('war moves of the expansion nations', () => {
  it('gives each nation one move with a counter, and its ability to its own units only', () => {
    expect(Object.keys(WAR_MOVES).sort()).toEqual([...EXPANSION_IDS].sort());
    for (const m of Object.values(WAR_MOVES)) expect(m.counter.length).toBeGreaterThan(10);
    const rows = ABILITIES.filter((d) => d.nations?.some((n) => (EXPANSION_IDS as readonly string[]).includes(n)));
    expect(rows.map((d) => d.nations![0]).sort()).toEqual(['byzantines', 'chinese', 'inca', 'khmer', 'kievan_rus', 'mexica', 'mongols']);
    const { world, sq, foe } = field('mx_legionary', 'ro_legionary');
    const whistle = (w: World, s: Squad) => abilitiesOfSquad(w, s).slots.find((x) => x.def.id === 'deathWhistle');
    expect(whistle(world, foe)).toBeUndefined();
    // Off for a human until asked, on for the AI.
    expect(whistle(world, sq)?.auto).toBe(false);
    const ai = field('mx_legionary', 'ro_legionary', { ai: true });
    expect(whistle(ai.world, ai.sq)?.auto).toBe(true);
  });
});

describe('Feigned Retreat (Mongols)', () => {
  it('puts whoever chases out of order, and nobody who stands still', () => {
    for (const chase of [true, false]) {
      const { world, sq, foe } = field('mo_kofun_rider', 'ro_legionary', { gap: 14 });
      if (chase) attack(world, foe, sq);
      else world.issue({ kind: 'setStance', squadIds: [foe.id], stance: 'standGround' });
      run(world, 0.2);
      use(world, sq, 'feignedRetreat');
      const from = { ...sq.anchor };
      const log = run(world, FEINT.giveUp + 2, () => slotOf(sq, 'feignedRetreat')!.n === 1);
      expect(moves(log)).toHaveLength(1);
      expect(Math.hypot(sq.anchor.x - from.x, sq.anchor.z - from.z)).toBeGreaterThan(25);
      expect(lured(foe, world.time)).toBe(chase);
      expect(outOfOrder(foe, world.time)).toBe(chase);
      // Then they come back at him, faster, and kill more of men out of order.
      expect(sq.order.kind).toBe('attack');
      expect(chargeBoost(sq)).toBe(FEINT.speed);
      expect(feintKill(sq, foe, world.time)).toBe(chase ? FEINT.killLured : FEINT.kill);
    }
  });

  it('horse archers shoot backwards on the way out', () => {
    const { world, sq } = field('mo_bushi_horse_archer', 'ro_legionary', { gap: 20 });
    run(world, 0.2);
    use(world, sq, 'feignedRetreat');
    const log = run(world, 6, () => slotOf(sq, 'feignedRetreat')!.n === 1);
    expect(ofKind(log, 'shot').filter((e) => e.squad === sq.id).length).toBeGreaterThan(3);
  });
});

describe('Death Whistle (Mexica)', () => {
  it('shakes near squads, not far ones, and not the same squad twice in a row', () => {
    const { world, sq, foe } = field('mx_legionary', 'ro_sagittarius', { gap: 22 });
    const far = world.spawnSquad(1, 'ro_legionary', { x: 120, z: 175 }, Math.PI);
    const mate = world.spawnSquad(0, 'mx_legionary', { x: 135, z: 120 }, 0);
    run(world, 0.2);
    foe.suppression = 0;
    use(world, sq, 'deathWhistle');
    run(world, 0.1);
    expect(shaken(foe, world.time)).toBe(true);
    expect(foe.suppression).toBeGreaterThan(0.4);
    expect(warSkill(foe, world.time)).toBe(-WHISTLE.skill);
    expect(shaken(far, world.time)).toBe(false);
    expect(chargeBoost(sq)).toBe(WHISTLE.speed);
    expect(abilityProblem(world, mate, slotOf(mate, 'deathWhistle')!)).not.toBe('');
  });
});

describe('Stampede (Khmer)', () => {
  it('runs through a line of swords and out the far side, and is tired after it', () => {
    const { world, sq, foe } = field('kh_burji_mamluk', 'ro_legionary', { gap: 32 });
    run(world, 0.2);
    use(world, sq, 'stampede');
    let past = -Infinity;
    let down = 0;
    run(world, 12, () => {
      past = Math.max(past, sq.anchor.z - foe.anchor.z);
      down = Math.max(down, foe.soldiers.filter((s) => s.alive && isDown(s, world.time)).length);
      return !isOn(sq, 'stampede') && world.time > 1;
    });
    expect(past).toBeGreaterThan(5);
    expect(down).toBeGreaterThanOrEqual(3);
    expect(Math.max(...sq.soldiers.map((s) => s.fatigue))).toBeGreaterThan(STAMPEDE.fatigue * 0.8);
  });

  it('stops on set spears', () => {
    const { world, sq, foe } = field('kh_burji_mamluk', 'en_billman', { gap: 32 });
    run(world, 2);
    use(world, sq, 'stampede');
    let past = -Infinity;
    run(world, 12, () => {
      past = Math.max(past, sq.anchor.z - foe.anchor.z);
      return !isOn(sq, 'stampede') && world.time > 3;
    });
    expect(past).toBeLessThan(3);
  });

  it('makes enemy horses shy: slower, with a softer charge', () => {
    const { world, sq, foe } = field('kh_burji_mamluk', 'en_knight', { gap: 18 });
    run(world, 0.2);
    use(world, sq, 'stampede');
    run(world, 0.1);
    expect(shy(foe, world.time)).toBe(true);
    expect(shyForce(foe, world.time)).toBe(STAMPEDE.shyForce);
    expect(trotPace(world, foe)).toBe(STAMPEDE.shyPace);
  });
});

describe('Greek Fire (Byzantines)', () => {
  it('sets men in front alight, and does not reach far ones', () => {
    const { world, sq, foe } = field('by_fyrd_spear', 'ro_legionary', { gap: 9 });
    const behind = world.spawnSquad(1, 'ro_legionary', { x: 120, z: 106 }, 0);
    world.issue({ kind: 'setStance', squadIds: [foe.id, behind.id], stance: 'standGround' });
    run(world, 0.1);
    use(world, sq, 'greekFire');
    let lit = 0;
    let wrong = 0;
    const burning = (s: Squad): number => s.soldiers.filter((m) => isBurning(world, m.id)).length;
    run(world, 1.5, () => {
      lit = Math.max(lit, burning(foe));
      wrong = Math.max(wrong, burning(behind));
      return false;
    });
    expect(lit).toBeGreaterThanOrEqual(1);
    expect(wrong).toBe(0);
    const far = field('by_fyrd_spear', 'ro_legionary', { gap: GREEK_FIRE.range + 14 });
    run(far.world, 0.1);
    expect(abilityProblem(far.world, far.sq, slotOf(far.sq, 'greekFire')!)).toContain('Nothing to burn');
  });

  it('burns field works', () => {
    const { world, sq } = field('by_fyrd_spear', 'ro_legionary', { gap: 90 });
    const f: Fieldwork = { id: world.newFieldworkId(), kind: 'palisade', owner: 1, x: 120, z: 127, rot: 0, w: 4, d: 0.6, state: 'done', progress: 1, integrity: 300, maxIntegrity: 300 };
    world.addFieldwork(f);
    const before = f.integrity;
    run(world, 0.1);
    use(world, sq, 'greekFire');
    run(world, 2.6);
    expect(f.integrity).toBeLessThan(before - 60);
  });
});

describe('Ambush (Haudenosaunee)', () => {
  const setup = (trees: boolean) => {
    const f = field('ha_legionary', 'ro_legionary', { gap: 40, map: trees ? woods(120, 120) : flatMap(240) });
    f.world.issue({ kind: 'setStance', squadIds: [f.sq.id, f.foe.id], stance: 'standGround' });
    return f;
  };

  it('hides foot who stand among trees, until an enemy is close', () => {
    const { world, sq, foe } = setup(true);
    run(world, AMBUSH.still + 1);
    expect(hiddenFrom(sq, 1)).toBe(true);
    // The scout.
    foe.anchor.z = 120 + AMBUSH.spot - 2;
    for (const s of foe.soldiers) s.pos.z -= 28;
    run(world, 0.6);
    expect(hiddenFrom(sq, 1)).toBe(false);
  });

  it('hides nobody in the open or on the move', () => {
    const open = setup(false);
    run(open.world, AMBUSH.still + 1);
    expect(hiddenFrom(open.sq, 1)).toBe(false);
    const { world, sq } = setup(true);
    run(world, AMBUSH.still + 1);
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 90, z: 120 }, facing: null, frontage: null });
    run(world, 1);
    expect(hiddenFrom(sq, 1)).toBe(false);
  });

  it('hits hard for the first seconds, and is seen from then on', () => {
    const { world, sq, foe } = setup(true);
    run(world, AMBUSH.still + 1);
    expect(warBlow(world, sq, foe)).toBe(AMBUSH.blow);
    expect(warAim(world, sq, foe)).toBe(AMBUSH.aim);
    run(world, AMBUSH.window + 0.2);
    expect(hiddenFrom(sq, 1)).toBe(false);
    expect(warBlow(world, sq, foe)).toBe(1);
  });
});

describe('Rocket Swarm (Chinese)', () => {
  /** Men lost and suppression of a Roman squad under one swarm. */
  function under(formation: 'tight' | 'loose'): { hp: number; pressed: number; shots: number } {
    let hp = 0;
    let pressed = 0;
    let shots = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const { world, sq, foe } = field('cn_yumi_archer', 'ro_sagittarius', { gap: 38, seed });
      world.issue({ kind: 'setStance', squadIds: [foe.id, sq.id], stance: 'holdFire' });
      world.issue({ kind: 'setFormation', squadIds: [foe.id], formation });
      run(world, 4);
      const before = share(foe);
      use(world, sq, 'rocketSwarm');
      const log = run(world, 1.7);
      pressed = Math.max(pressed, foe.suppression);
      run(world, 2.5);
      hp += before - share(foe);
      shots += ofKind(log, 'shot').filter((e) => e.squad === sq.id).length;
    }
    return { hp, pressed, shots };
  }

  it('hurts a packed block more than loose order, and holds both down', () => {
    const tight = under('tight');
    const loose = under('loose');
    expect(tight.shots).toBeGreaterThan(8 * getUnitType('cn_yumi_archer').squadSize);
    expect(tight.pressed).toBeGreaterThan(0.3);
    expect(tight.hp).toBeGreaterThan(loose.hp);
  });
});

describe('Undying (Persians)', () => {
  it('fills the ranks out of combat for food, and never in a fight', () => {
    const { world, sq, foe } = field(UNDYING.elite, 'ro_legionary', { gap: 90 });
    const full = sq.type.squadSize;
    world.player(0).resources.food = 1000;
    run(world, 0.2);
    lose(world, sq, foe, 5);
    expect(aliveOf(world, sq.id)).toBe(full - 5);
    const log = run(world, UNDYING.immortals.after + UNDYING.immortals.every * 5 + 3);
    expect(aliveOf(world, sq.id)).toBe(full);
    expect(world.player(0).resources.food).toBe(1000 - 5 * UNDYING.immortals.food);
    expect(moves(log)).toHaveLength(1);
    // No food, no men.
    world.player(0).resources.food = 0;
    lose(world, sq, foe, 3);
    run(world, 20);
    expect(aliveOf(world, sq.id)).toBe(full - 3);
    // In a fight: only fewer.
    world.player(0).resources.food = 1000;
    foe.anchor.z = 126;
    for (const s of foe.soldiers) s.pos.z -= 84;
    attack(world, foe, sq);
    run(world, 2);
    let last = aliveOf(world, sq.id);
    run(world, 12, () => {
      const n = aliveOf(world, sq.id);
      if (sq.engaged) expect(n).toBeLessThanOrEqual(last);
      last = n;
      return sq.destroyed || foe.destroyed;
    });
  });
});

describe('Walking Walls (Kievan Rus)', () => {
  it('covers the front, not the side, and slows the squad', () => {
    const { world, sq, foe } = field('kr_saxon_archer', 'ro_sagittarius', { gap: 45 });
    run(world, 0.2);
    use(world, sq, 'walkingWalls', 'on');
    run(world, 0.2);
    expect(wallsUp(sq)).toBe(true);
    expect(mantletCover(world, sq, foe.anchor.x, foe.anchor.z, 'arrow')).toBeGreaterThan(0.45);
    expect(mantletCover(world, sq, sq.anchor.x + 45, sq.anchor.z, 'arrow')).toBe(0);
    expect(mantletCover(world, sq, foe.anchor.x, foe.anchor.z, 'roundshot')).toBeLessThan(0.25);
    expect(trotPace(world, sq)).toBe(WALLS.pace);
    use(world, sq, 'walkingWalls', 'on');
    // In a melee the shields are down.
    const sword = world.spawnSquad(1, 'ro_legionary', { x: 120, z: 124 }, Math.PI);
    attack(world, sword, sq);
    run(world, 3, () => sq.engaged && !wallsUp(sq));
    expect(wallsUp(sq)).toBe(false);
    expect(mantletCover(world, sq, foe.anchor.x, foe.anchor.z, 'arrow')).toBe(0);
  });
});

describe('Rolling Stones and hill feet (Inca)', () => {
  it('sends stones down that hurt men below, and refuses on the flat', () => {
    const { world, sq, foe } = field('in_triarius', 'ro_legionary', { gap: 28, map: slopeMap(0.2) });
    world.issue({ kind: 'setStance', squadIds: [sq.id, foe.id], stance: 'standGround' });
    run(world, 0.2);
    const before = share(foe);
    use(world, sq, 'rollingStones');
    let down = 0;
    const log = run(world, 5, () => {
      down = Math.max(down, foe.soldiers.filter((s) => s.alive && isDown(s, world.time)).length);
      return false;
    });
    expect(moves(log)).toHaveLength(1);
    expect(before - share(foe)).toBeGreaterThan(1);
    expect(down).toBeGreaterThanOrEqual(1);
    const flat = field('in_triarius', 'ro_legionary', { gap: 28 });
    run(flat.world, 0.1);
    expect(abilityProblem(flat.world, flat.sq, slotOf(flat.sq, 'rollingStones')!)).toContain('lower ground');
  });

  it('fights better from above, and climbs without slowing', () => {
    const { world, sq, foe } = field('in_triarius', 'ro_legionary', { gap: 8, map: slopeMap(0.2) });
    run(world, 0.1);
    expect(warBlow(world, sq, foe)).toBe(HIGHLAND.edge);
    expect(warBlow(world, foe, sq)).toBe(HIGHLAND.guard);
    expect(hillPace(sq, 0.9)).toBe(HIGHLAND.slope);
    expect(hillPace(foe, 0.9)).toBe(0.9);
    // Woods and water slow them like anyone.
    expect(hillPace(sq, 0.75)).toBe(0.75);
  });
});

describe('the first-seen card', () => {
  it('tells the owner what the move does and an enemy what stops it, once a match', () => {
    const { world, sq } = field('mx_legionary', 'ro_legionary', { gap: 20 });
    run(world, 0.1);
    use(world, sq, 'deathWhistle');
    const e = moves(run(world, 0.1))[0]!;
    expect(warNoteFor(world, e, 0)?.text).toBe(`Death Whistle! ${WAR_MOVES.mexica.own}`);
    expect(warNoteFor(world, e, 1)?.text).toBe(`Enemy Death Whistle! ${WAR_MOVES.mexica.counter}`);
    expect(warNoteFor(world, e, 0)).toBeNull();
    expect(warNoteFor(world, e, 1)).toBeNull();
  });
});

describe('the AI uses them', () => {
  const cases: [AbilityId, string, string, number, MapData?][] = [
    ['feignedRetreat', 'mo_bushi_horse_archer', 'ro_legionary', 30],
    ['deathWhistle', 'mx_legionary', 'ro_legionary', 40],
    ['stampede', 'kh_burji_mamluk', 'ro_legionary', 50],
    ['greekFire', 'by_fyrd_spear', 'ro_legionary', 30],
    ['rocketSwarm', 'cn_yumi_archer', 'ro_legionary', 45],
    ['walkingWalls', 'kr_saxon_archer', 'ro_sagittarius', 45],
    ['rollingStones', 'in_triarius', 'ro_legionary', 35, slopeMap(0.2)],
  ];
  it.each(cases)('%s', (_id, unit, enemy, gap, map) => {
    const make = (ai: boolean) => field(unit, enemy, { ai, gap, map });
    const play = (w: ReturnType<typeof make>): number => {
      if (w.sq.type.ranged === null) attack(w.world, w.sq, w.foe);
      attack(w.world, w.foe, w.sq);
      return moves(run(w.world, 14)).length;
    };
    expect(play(make(true))).toBeGreaterThanOrEqual(1);
    // A human's squad waits for the order.
    expect(play(make(false))).toBe(0);
  });
});
