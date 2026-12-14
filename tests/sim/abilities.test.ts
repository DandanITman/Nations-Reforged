// Squad abilities (play-test round 10b, docs/IDEAS_round10.md sections 3 to 5): the registry, the
// `ability` command with its cooldowns and refusals, auto-cast (off for humans, on for the AI), each
// shared line ability's effect, and a save replay of the commands.

import { describe, expect, it } from 'vitest';
import { abilityDef as getAbility, abilitiesOf, CHARGE_BOOST, HOLD_VOLLEY, INCENDIARY, PLANT_STAKES, SCATTER, SET_SPEARS, WHEEL_AWAY, type AbilityId, type AbilityMode } from '../../src/data/abilities';
import { FIELDWORKS } from '../../src/data/fieldworks';
import { getUnitType } from '../../src/data/units';
import { worldHash } from '../../src/save/hash';
import { abilitiesOfSquad, abilityViews, slotOf } from '../../src/sim/abilities';
import { chargeBoost, incendiaryReload, scatterHit, spearsSet, spearsSkillCut, wheeling } from '../../src/sim/abilities/hooks';
import { setFootprint } from '../../src/sim/cities/footprint';
import { buildingFire } from '../../src/sim/combat/torches';
import { structureDefaults } from '../../src/sim/structures';
import type { Building, Squad } from '../../src/sim/types';
import type { CommandRecord, World } from '../../src/sim/World';
import { flatWorld, ofKind, run } from './combatHelpers';

const use = (world: World, sq: Squad, ability: AbilityId, mode: AbilityMode = 'use'): void =>
  world.issue({ kind: 'ability', player: sq.owner, squadIds: [sq.id], ability, mode });

const braced = (sq: Squad): number => sq.soldiers.filter((s) => s.alive && s.action === 'brace').length;

/** A finished wooden building of `owner` with `integrity`. */
function house(world: World, owner: number, x: number, z: number, integrity: number): Building {
  const b: Building = {
    id: world.newBuildingId(),
    type: 'house',
    owner,
    city: -1,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: 0,
    integrity,
    maxIntegrity: integrity,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults('house'),
  };
  world.addBuilding(b);
  setFootprint(world, b, true);
  return b;
}

describe('the ability registry', () => {
  it('gives each line its ability and civil units none', () => {
    const ids = (t: string): string[] => abilitiesOf(getUnitType(t)!).map((d) => d.id);
    expect(ids('jp_yari_ashigaru')).toEqual(['setSpears']);
    // Japan's Kirikomi (round 16, builder samurai) beside it on the sword line.
    expect(ids('jp_sohei')).toEqual(['charge', 'kirikomi']);
    // England's Longbow Palings (round 10b, builder england-rome) is a nation ability beside it.
    expect(ids('en_longbowman')).toEqual(['plantStakes', 'palings']);
    expect(ids('jp_yumi_archer')).toEqual(['plantStakes']);
    // Japan's Umadome Fences (round 10b, builder japan-egypt) beside it.
    expect(ids('jp_teppo_ashigaru')).toEqual(['holdVolley', 'umadome']);
    expect(ids('jp_kofun_rider')).toEqual(['scatter']);
    expect(ids('en_knight')).toEqual(['wheelAway']);
    expect(ids('en_trebuchet')).toEqual(['incendiary']);
    expect(ids('jp_citizen')).toEqual([]);
  });

  it('switches auto-cast off for humans and on for the AI, and the command switches it', () => {
    const world = flatWorld(1);
    const mine = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 80, z: 80 }, 0);
    const ai = world.spawnSquad(1, 'en_billman', { x: 160, z: 160 }, 0);
    expect(slotOf(mine, 'setSpears')).toBeNull();
    expect(abilitiesOfSquad(world, mine).slots[0]!.auto).toBe(false);
    expect(abilitiesOfSquad(world, ai).slots[0]!.auto).toBe(true);
    use(world, mine, 'setSpears', 'auto');
    // Another player's command does nothing.
    world.issue({ kind: 'ability', player: 0, squadIds: [ai.id], ability: 'setSpears', mode: 'manual' });
    run(world, 0.1);
    expect(slotOf(mine, 'setSpears')!.auto).toBe(true);
    expect(slotOf(ai, 'setSpears')!.auto).toBe(true);
  });
});

describe('Set Spears', () => {
  it('braces the first two ranks, stops the squad moving and lifts on a move order', () => {
    const world = flatWorld(2);
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 120 }, 0);
    use(world, sq, 'setSpears');
    run(world, 1);
    expect(slotOf(sq, 'setSpears')!.on).toBe(true);
    expect(spearsSet(sq)).toBe(false);
    run(world, SET_SPEARS.setTime);
    expect(spearsSet(sq)).toBe(true);
    const ranks = Math.min(sq.soldiers.length, sq.files * SET_SPEARS.ranks);
    expect(braced(sq)).toBe(ranks);
    for (const so of sq.soldiers) if (so.action === 'brace') expect(so.slot).toBeLessThan(sq.files * SET_SPEARS.ranks);
    // Worse against foot only.
    const foot = world.spawnSquad(1, 'en_billman', { x: 200, z: 200 }, 0);
    const horse = world.spawnSquad(1, 'en_knight', { x: 40, z: 200 }, 0);
    expect(spearsSkillCut(sq, foot)).toBeCloseTo(SET_SPEARS.skillCut, 9);
    expect(spearsSkillCut(sq, horse)).toBe(0);
    // A move order lifts the spears; the men stand up.
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 120, z: 160 }, facing: null, frontage: null });
    run(world, 1);
    expect(slotOf(sq, 'setSpears')!.on).toBe(false);
    expect(braced(sq)).toBe(0);
    expect(sq.anchor.z).toBeGreaterThan(121);
  });

  it('meets a cavalry charge braced', () => {
    const world = flatWorld(3);
    const spears = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 120 }, Math.PI);
    use(world, spears, 'setSpears');
    run(world, SET_SPEARS.setTime + 0.5);
    const knights = world.spawnSquad(1, 'en_knight', { x: 120, z: 40 }, 0);
    world.issue({ kind: 'attack', squadIds: [knights.id], target: spears.id });
    const log = run(world, 40, (l) => l.some((x) => x.e.kind === 'chargeImpact'));
    const impact = ofKind(log, 'chargeImpact')[0]!;
    expect(impact).toBeDefined();
    expect(impact.braced).toBe(true);
  });
});

describe('Charge!', () => {
  /** Shock foot charging archers that stand (seed); returns the world, the squads and the log to the impact. */
  const charge = (seed: number, boost: boolean) => {
    const world = flatWorld(seed);
    const shock = world.spawnSquad(0, 'jp_sohei', { x: 120, z: 60 }, 0);
    const bows = world.spawnSquad(1, 'en_longbowman', { x: 120, z: 110 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [bows.id], stance: 'holdFire' });
    // The AI's archers would plant stakes on their own: not in this test.
    use(world, bows, 'plantStakes', 'manual');
    if (boost) use(world, shock, 'charge');
    world.issue({ kind: 'attack', squadIds: [shock.id], target: bows.id });
    return { world, shock, bows };
  };

  it('runs faster into the charge, then is spent and cools down', () => {
    const { world, shock, bows } = charge(3, true);
    run(world, 0.1);
    expect(chargeBoost(shock)).toBe(CHARGE_BOOST.speed);
    let top = 0;
    const log = run(world, 30, (l) => {
      for (const so of shock.soldiers) top = Math.max(top, so.speed);
      return l.some((x) => x.e.kind === 'chargeImpact');
    });
    expect(ofKind(log, 'chargeImpact')).toHaveLength(1);
    expect(top).toBeGreaterThan(shock.type.chargeSpeed + CHARGE_BOOST.speed * 0.5);
    run(world, 2, undefined, log);
    expect(bows.soldiers.some((s) => s.alive)).toBe(true);
    // Spent with the charge; a second use waits for the cooldown.
    expect(slotOf(shock, 'charge')!.on).toBe(false);
    expect(chargeBoost(shock)).toBe(0);
    const again = run(world, 0.1, undefined, (use(world, shock, 'charge'), []));
    expect(ofKind(again, 'refused')[0]?.reason).toMatch(/^Ready in \d+ s$/);
  });

  it('knocks more men flat (or kills them) at the impact than a plain charge', () => {
    let boosted = 0;
    let plain = 0;
    for (let seed = 1; seed <= 6; seed++) {
      for (const boost of [true, false]) {
        const { world, bows } = charge(seed, boost);
        const log = run(world, 30, (l) => l.some((x) => x.e.kind === 'chargeImpact'));
        run(world, 1, undefined, log);
        const n = log.filter((l) => (l.e.kind === 'knockdown' || (l.e.kind === 'death' && l.e.cause === 'charge')) && l.e.squad === bows.id).length;
        if (boost) boosted += n;
        else plain += n;
      }
    }
    expect(boosted).toBeGreaterThan(plain * 1.5);
  });
});

describe('Plant Stakes', () => {
  it('pays and plants two lines of stakes in 10 s, pulled up when the squad moves 30 m away', () => {
    const world = flatWorld(5);
    const ps = world.player(0);
    ps.age = 2;
    ps.resources.timber = 100;
    const bows = world.spawnSquad(0, 'jp_bushi_archer', { x: 120, z: 80 }, 0);
    use(world, bows, 'plantStakes');
    run(world, 0.1);
    const stakes = world.fieldworks.filter((f) => f.owner === 0 && f.kind === 'stakes');
    expect(stakes).toHaveLength(PLANT_STAKES.pieces);
    expect(ps.resources.timber).toBeCloseTo(100 - PLANT_STAKES.pieces * FIELDWORKS.stakes.cost.timber!, 6);
    for (const f of stakes) expect(f.state).toBe('site');
    run(world, PLANT_STAKES.time + 0.5);
    for (const f of stakes) expect(f.state).toBe('done');
    expect(slotOf(bows, 'plantStakes')!.on).toBe(false);
    world.issue({ kind: 'move', squadIds: [bows.id], target: { x: 120, z: 80 - PLANT_STAKES.leash - 10 }, facing: null, frontage: null });
    run(world, 30);
    expect(world.fieldworks.filter((f) => f.owner === 0 && f.kind === 'stakes')).toHaveLength(0);
    expect(slotOf(bows, 'plantStakes')!.works).toHaveLength(0);
  });
});

describe('Hold Volley', () => {
  it('holds fire until the enemy is close, then every loaded man fires on the same tick', () => {
    const world = flatWorld(6);
    const guns = world.spawnSquad(0, 'jp_teppo_ashigaru', { x: 120, z: 60 }, 0);
    const foe = world.spawnSquad(1, 'en_billman', { x: 120, z: 150 }, Math.PI);
    use(world, guns, 'holdVolley', 'on');
    world.issue({ kind: 'setStance', squadIds: [guns.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [foe.id], target: guns.id });
    let gapAtFirst = -1;
    const log = run(world, 60, (l) => {
      const shot = l.find((x) => x.e.kind === 'shot' && x.e.squad === guns.id);
      if (shot !== undefined && gapAtFirst < 0) gapAtFirst = Math.hypot(foe.anchor.x - guns.anchor.x, foe.anchor.z - guns.anchor.z);
      return shot !== undefined;
    });
    const first = log.find((x) => x.e.kind === 'shot' && x.e.squad === guns.id)!;
    expect(first).toBeDefined();
    // Within the hold range of the enemy's front (centre distance less its depth), give or take a step.
    expect(gapAtFirst).toBeLessThan(HOLD_VOLLEY.range + 15);
    run(world, 0.05, undefined, log);
    const sameTick = log.filter((x) => x.e.kind === 'shot' && x.e.squad === guns.id && x.time === first.time);
    expect(sameTick.length).toBeGreaterThanOrEqual(Math.min(guns.files, guns.soldiers.length) * 2);
  });
});

describe('Scatter', () => {
  it('opens to loose order, takes fewer hits, and closes up again', () => {
    const world = flatWorld(7);
    const riders = world.spawnSquad(0, 'jp_kofun_rider', { x: 120, z: 120 }, 0);
    world.issue({ kind: 'setFormation', squadIds: [riders.id], formation: 'tight' });
    run(world, 0.1);
    expect(scatterHit(riders)).toBe(1);
    use(world, riders, 'scatter');
    run(world, 0.1);
    expect(riders.formation).toBe('loose');
    expect(scatterHit(riders)).toBe(SCATTER.hitMult);
    run(world, 10.5);
    expect(slotOf(riders, 'scatter')!.on).toBe(false);
    expect(riders.formation).toBe('tight');
    expect(scatterHit(riders)).toBe(1);
  });
});

describe('Wheel Away', () => {
  it('is refused out of a fight, then pulls the riders out of a melee unharmed and sends them back in', () => {
    const world = flatWorld(8);
    const knights = world.spawnSquad(0, 'en_knight', { x: 120, z: 40 }, 0);
    const refused = run(world, 0.1, undefined, (use(world, knights, 'wheelAway'), []));
    expect(ofKind(refused, 'refused')[0]?.reason).toBe('Only after a charge or in a melee');
    const foot = world.spawnSquad(1, 'en_billman', { x: 120, z: 110 }, Math.PI);
    // The AI's bills would set their spears against the riders: not in this test.
    use(world, foot, 'setSpears', 'manual');
    world.issue({ kind: 'setStance', squadIds: [foot.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [knights.id], target: foot.id });
    run(world, 40, (l) => l.some((x) => x.e.kind === 'chargeImpact'));
    run(world, 1);
    const before = knights.anchor.z;
    const t0 = world.time;
    const guard = getAbility('wheelAway').duration;
    use(world, knights, 'wheelAway');
    const log = run(world, 0.2);
    expect(ofKind(log, 'refused')).toHaveLength(0);
    expect(wheeling(knights)).toBe(true);
    run(world, guard + 3, undefined, log);
    expect(wheeling(knights)).toBe(false);
    // No blow lands on them while they wheel away.
    const hurt = log.filter((l) => (l.e.kind === 'death' || l.e.kind === 'wound') && l.e.squad === knights.id && l.time <= t0 + guard);
    expect(hurt).toHaveLength(0);
    expect(knights.anchor.z).toBeLessThan(before - 10);
    run(world, WHEEL_AWAY.giveUp);
    expect(knights.order.kind === 'attack' || knights.engaged).toBe(true);
  });
});

describe('Incendiary Shot', () => {
  it('reloads slower and sets the building it hits on fire', () => {
    const world = flatWorld(9, 300);
    const engine = world.spawnSquad(0, 'jp_ishihajiki', { x: 150, z: 60 }, 0);
    expect(incendiaryReload(engine)).toBe(1);
    use(world, engine, 'incendiary', 'on');
    run(world, 0.1);
    expect(incendiaryReload(engine)).toBe(INCENDIARY.reload);
    const b = house(world, 1, 150, 150, 5000);
    world.issue({ kind: 'attackBuilding', squadIds: [engine.id], target: b.id });
    let burning = false;
    const log = run(world, 120, () => {
      if (world.projectiles.some((p) => p.fire === true && p.kind === 'stone')) burning = true;
      return buildingFire(world, b) > 0;
    });
    expect(burning).toBe(true);
    expect(buildingFire(world, b)).toBeGreaterThan(0);
    expect(ofKind(log, 'refused')).toHaveLength(0);
  });

  it('does half the damage of a plain stone to the building it hits', () => {
    const firstHit = (fire: boolean): number => {
      const world = flatWorld(9, 300);
      const engine = world.spawnSquad(0, 'jp_ishihajiki', { x: 150, z: 60 }, 0);
      if (fire) use(world, engine, 'incendiary', 'on');
      const b = house(world, 1, 150, 150, 5000);
      world.issue({ kind: 'attackBuilding', squadIds: [engine.id], target: b.id });
      const log = run(world, 120, (l) => l.some((x) => x.e.kind === 'structureHit' && x.e.building === b.id && x.e.damage > 0));
      return ofKind(log, 'structureHit').find((h) => h.building === b.id && h.damage > 0)?.damage ?? -1;
    };
    const plain = firstHit(false);
    expect(plain).toBeGreaterThan(0);
    expect(firstHit(true)).toBeCloseTo(plain * INCENDIARY.structure, 6);
  });
});

describe('auto-cast', () => {
  it('sets an AI squad\'s spears when enemy horse comes near in front, and leaves a human squad\'s alone', () => {
    const world = flatWorld(10);
    const ai = world.spawnSquad(1, 'en_billman', { x: 80, z: 120 }, Math.PI);
    const human = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 180, z: 120 }, 0);
    world.spawnSquad(0, 'en_knight', { x: 80, z: 120 - SET_SPEARS.autoNear + 10 }, 0);
    world.spawnSquad(1, 'en_knight', { x: 180, z: 120 + SET_SPEARS.autoNear - 10 }, Math.PI);
    run(world, 1);
    expect(slotOf(ai, 'setSpears')!.on).toBe(true);
    expect(slotOf(human, 'setSpears')!.on).toBe(false);
    const views = abilityViews(world, human);
    expect(views.map((v) => v.def.id)).toEqual(['setSpears']);
    expect(views[0]!.auto).toBe(false);
  });
});

describe('save replay', () => {
  it('replays the ability commands to the same world', () => {
    const setup = (w: World): Squad[] => [
      w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0),
      w.spawnSquad(0, 'jp_sohei', { x: 140, z: 80 }, 0),
      w.spawnSquad(0, 'jp_kofun_rider', { x: 60, z: 80 }, 0),
      w.spawnSquad(1, 'en_longbowman', { x: 140, z: 150 }, Math.PI),
      w.spawnSquad(1, 'en_knight', { x: 60, z: 170 }, Math.PI),
    ];
    const a = flatWorld(11);
    a.player(0).resources.timber = 200;
    a.player(1).resources.timber = 200;
    const [spear, shock, riders, bows, knights] = setup(a);
    a.recorder = [];
    const script = (t: number): void => {
      if (t === 2) use(a, spear!, 'setSpears', 'on');
      if (t === 10) {
        use(a, shock!, 'charge');
        a.issue({ kind: 'attack', squadIds: [shock!.id], target: bows!.id });
      }
      if (t === 30) use(a, riders!, 'scatter');
      if (t === 40) use(a, riders!, 'scatter', 'auto');
      if (t === 60) a.issue({ kind: 'attack', squadIds: [knights!.id], target: spear!.id });
    };
    for (let t = 0; t < 600; t++) {
      script(t);
      a.step();
    }
    const records: CommandRecord[] = a.recorder;
    expect(records.some((r) => r.cmd.kind === 'ability')).toBe(true);

    const b = flatWorld(11);
    b.player(0).resources.timber = 200;
    b.player(1).resources.timber = 200;
    setup(b);
    let i = 0;
    for (let t = 0; t < 600; t++) {
      while (i < records.length && records[i]!.tick === b.tick) b.issue(records[i++]!.cmd);
      b.step();
    }
    expect(worldHash(b).all).toBe(worldHash(a).all);
    expect(slotOf(b.getSquad(spear!.id)!, 'setSpears')!.on).toBe(slotOf(spear!, 'setSpears')!.on);
  });
});
