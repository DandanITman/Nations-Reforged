// Field works, last round (docs/TECH.md section 30): soldiers digging play action 'work' (and 'none'
// after), every hit on a work pushes `fieldworkHit`, and siege engines and field guns can be ordered to
// shoot an enemy field work (orderAttackFieldwork).

import { describe, expect, it } from 'vitest';
import { FIELDWORKS, type FieldworkKind } from '../../src/data/fieldworks';
import { RANGED } from '../../src/data/weapons';
import { canAttackWorks, fieldworkTarget, orderAttackFieldwork } from '../../src/sim/combat';
import { nearestOnFootprint } from '../../src/sim/combat/structureHits';
import { damageFieldwork, fieldworkTop, isDigging } from '../../src/sim/fieldworks';
import { blockWork } from '../../src/sim/fieldworks/footprint';
import type { Fieldwork, Squad } from '../../src/sim/types';
import { orderMove } from '../../src/sim/units/orders';
import type { World } from '../../src/sim/World';
import { flatWorld, ofKind, run } from './combatHelpers';

function addWork(world: World, kind: FieldworkKind, owner: number, x: number, z: number, rot: number): Fieldwork {
  const def = FIELDWORKS[kind];
  const f: Fieldwork = {
    id: world.newFieldworkId(),
    kind,
    owner,
    x,
    z,
    rot,
    w: def.w,
    d: def.d,
    state: 'done',
    progress: def.buildTime,
    integrity: def.integrity,
    maxIntegrity: def.integrity,
  };
  world.addFieldwork(f);
  blockWork(world, f);
  return f;
}

const working = (sq: Squad): number => sq.soldiers.filter((s) => s.alive && s.action === 'work').length;

describe('digging soldiers', () => {
  it('play the work clip while they build and drop it when the works are done', () => {
    const world = flatWorld(31);
    world.player(0).age = 2;
    world.player(0).resources.timber = 200;
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    world.issue({ kind: 'digIn', squadIds: [sq.id], facing: null });
    run(world, 1);
    expect(isDigging(world, sq)).toBe(true);
    expect(working(sq)).toBeGreaterThan(0);
    // Only men within reach of a site work; each started his clip at a real time.
    for (const so of sq.soldiers) if (so.action === 'work') expect(so.actionStart).toBeLessThanOrEqual(world.time);
    const works = world.fieldworks.filter((f) => f.owner === 0);
    expect(works.length).toBeGreaterThan(0);
    run(world, 60, () => works.every((f) => f.state === 'done'));
    expect(works.every((f) => f.state === 'done')).toBe(true);
    run(world, 0.2);
    expect(working(sq)).toBe(0);
    expect(sq.soldiers.filter((s) => s.alive).every((s) => s.action === 'none')).toBe(true);
  });

  it('do not dig on the march: a squad walked on (not a direct order) drops the clip while it walks', () => {
    const world = flatWorld(38);
    world.player(0).age = 2;
    world.player(0).resources.timber = 200;
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    world.issue({ kind: 'digIn', squadIds: [sq.id], facing: null });
    run(world, 1);
    expect(working(sq)).toBeGreaterThan(0);
    // An army walks it back past its sites (still within its job's reach): no direct order, no manualAt.
    orderMove(world.map.nav, [sq], { kind: 'move', squadIds: [sq.id], target: { x: 100, z: 85 }, facing: null, frontage: null });
    expect(sq.path.length).toBeGreaterThan(0);
    const works = world.fieldworks.filter((f) => f.owner === 0);
    let walked = 0;
    for (let t = 0; t < 40 && sq.path.length > 0; t++) {
      const before = works.map((f) => f.progress);
      run(world, 0.05);
      if (sq.path.length === 0) break;
      // A tick that ends on the march built nothing and showed no work clip.
      walked++;
      expect(working(sq)).toBe(0);
      expect(isDigging(world, sq)).toBe(false);
      expect(works.map((f) => f.progress)).toEqual(before);
    }
    expect(walked).toBeGreaterThan(0);
  });

  it('drop the work clip at once when given another order', () => {
    const world = flatWorld(32);
    world.player(0).age = 2;
    world.player(0).resources.timber = 200;
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    world.issue({ kind: 'digIn', squadIds: [sq.id], facing: null });
    run(world, 1);
    expect(working(sq)).toBeGreaterThan(0);
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 100, z: 160 }, facing: null, frontage: null });
    run(world, 0.1);
    expect(working(sq)).toBe(0);
  });
});

describe('fieldworkHit', () => {
  it('reports every hit with its cause, damage and point; the default point is the middle of the work', () => {
    const world = flatWorld(33);
    const f = addWork(world, 'gabion', 1, 100, 100, 0);
    let seq = world.events.lastSeq;
    damageFieldwork(world, f, 25, 'stone', 101, 2, 99);
    const hits: unknown[] = [];
    seq = world.events.forEachSince(seq, (e) => {
      if (e.kind === 'fieldworkHit') hits.push(e);
    });
    expect(hits).toEqual([expect.objectContaining({ kind: 'fieldworkHit', fieldwork: f.id, owner: 1, cause: 'stone', damage: 25, x: 101, y: 2, z: 99 })]);
    damageFieldwork(world, f, 5);
    const more: { cause: string; x: number; y: number; z: number }[] = [];
    world.events.forEachSince(seq, (e) => {
      if (e.kind === 'fieldworkHit') more.push(e);
    });
    expect(more).toHaveLength(1);
    expect(more[0]).toMatchObject({ cause: 'melee', x: 100, z: 100 });
    expect(more[0]!.y).toBeCloseTo(world.groundY(100, 100) + fieldworkTop(f) * 0.5, 6);
    // A razed work takes no more hits.
    damageFieldwork(world, f, 1e6);
    const n = world.events.lastSeq;
    damageFieldwork(world, f, 5);
    expect(world.events.lastSeq).toBe(n);
  });

  it('charging horse that runs into stakes reports the hit on them', () => {
    const world = flatWorld(14);
    const archers = world.spawnSquad(0, 'jp_bushi_archer', { x: 100, z: 120 }, Math.PI);
    archers.stance = 'holdFire';
    const works: Fieldwork[] = [];
    for (const dx of [-4, 0, 4]) works.push(addWork(world, 'stakes', 0, 100 + dx, 117.4, Math.PI));
    const knights = world.spawnSquad(1, 'en_knight', { x: 100, z: 84 }, 0);
    world.issue({ kind: 'attack', squadIds: [knights.id], target: archers.id });
    const log = run(world, 15, (l) => l.some((e) => e.e.kind === 'chargeImpact'));
    const hits = ofKind(log, 'fieldworkHit');
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) {
      expect(works.some((f) => f.id === h.fieldwork)).toBe(true);
      expect(h.cause).toBe('melee');
      expect(h.owner).toBe(0);
      expect(h.damage).toBeGreaterThan(0);
    }
  });
});

describe('orderAttackFieldwork', () => {
  it('a field gun shoots an enemy work it was ordered at until it falls, then holds', () => {
    const world = flatWorld(34);
    const stakes = addWork(world, 'stakes', 1, 120, 150, 0);
    const gun = world.spawnSquad(0, 'en_saker', { x: 120, z: 105 }, 0);
    expect(canAttackWorks(gun)).toBe(true);
    orderAttackFieldwork(world, [gun], stakes.id);
    expect(fieldworkTarget(gun)).toBe(stakes.id);
    expect(gun.order.kind).toBe('hold');
    const log = run(world, 400, () => stakes.state === 'razed');
    expect(stakes.state).toBe('razed');
    const hits = ofKind(log, 'fieldworkHit').filter((e) => e.fieldwork === stakes.id);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((e) => e.cause === 'roundshot')).toBe(true);
    expect(ofKind(log, 'fieldworkRazed').some((e) => e.fieldwork === stakes.id)).toBe(true);
    // Stakes give no cover: only the shots aimed at them strike them (no canister at a work).
    expect(ofKind(log, 'canister')).toHaveLength(0);
    run(world, 1);
    expect(fieldworkTarget(gun)).toBe(-1);
    expect(gun.order.kind).toBe('hold');
    expect(gun.target).toBe(-1);
  });

  it('an engine out of range moves up to it first', () => {
    const world = flatWorld(35, 320);
    const palisade = addWork(world, 'palisade', 1, 160, 260, 0);
    const ballista = world.spawnSquad(0, 'en_ballista', { x: 160, z: 100 }, 0);
    const range = RANGED.great_crossbow.range;
    const pt = { x: 0, z: 0, nx: 0, nz: 0 };
    expect(nearestOnFootprint(palisade, ballista.gun!.pos.x, ballista.gun!.pos.z, pt)).toBeGreaterThan(range);
    orderAttackFieldwork(world, [ballista], palisade.id);
    const log = run(world, 200, (l) => l.some((e) => e.e.kind === 'fieldworkHit'));
    expect(nearestOnFootprint(palisade, ballista.gun!.pos.x, ballista.gun!.pos.z, pt)).toBeLessThanOrEqual(range);
    expect(ofKind(log, 'shot').filter((e) => e.squad === ballista.id).length).toBeGreaterThan(0);
    expect(fieldworkTarget(ballista)).toBe(palisade.id);
  });

  it('is only for engines and field guns at a standing enemy work; any new order ends it', () => {
    const world = flatWorld(36);
    const enemy = addWork(world, 'palisade', 1, 120, 150, 0);
    const own = addWork(world, 'palisade', 0, 60, 150, 0);
    const billmen = world.spawnSquad(0, 'en_billman', { x: 120, z: 110 }, 0);
    const ram = world.spawnSquad(0, 'en_ram', { x: 140, z: 110 }, 0);
    const treb = world.spawnSquad(0, 'en_trebuchet', { x: 160, z: 40 }, 0);
    expect(canAttackWorks(billmen)).toBe(false);
    expect(canAttackWorks(ram)).toBe(false);
    expect(canAttackWorks(treb)).toBe(true);
    orderAttackFieldwork(world, [billmen, ram, treb], own.id);
    expect(fieldworkTarget(treb)).toBe(-1);
    orderAttackFieldwork(world, [billmen, ram, treb], enemy.id);
    expect(fieldworkTarget(billmen)).toBe(-1);
    expect(fieldworkTarget(ram)).toBe(-1);
    expect(fieldworkTarget(treb)).toBe(enemy.id);
    run(world, 0.5);
    expect(fieldworkTarget(treb)).toBe(enemy.id);
    world.issue({ kind: 'move', squadIds: [treb.id], target: { x: 180, z: 40 }, facing: null, frontage: null });
    run(world, 0.1);
    expect(fieldworkTarget(treb)).toBe(-1);
    // A razed work cannot be targeted; a missing id neither.
    damageFieldwork(world, enemy, 1e6);
    orderAttackFieldwork(world, [treb], enemy.id);
    orderAttackFieldwork(world, [treb], 9999);
    expect(fieldworkTarget(treb)).toBe(-1);
  });

  it('the same seed gives the same siege of a work', () => {
    const once = (): string => {
      const world = flatWorld(37);
      const work = addWork(world, 'gabion', 1, 120, 160, 0);
      const gun = world.spawnSquad(0, 'en_saker', { x: 120, z: 100 }, 0);
      orderAttackFieldwork(world, [gun], work.id);
      const log = run(world, 120);
      return `${work.integrity}|${ofKind(log, 'fieldworkHit').map((e) => `${e.damage}@${e.x.toFixed(3)},${e.z.toFixed(3)}`).join(';')}`;
    };
    const a = once();
    expect(a.length).toBeGreaterThan(5);
    expect(once()).toBe(a);
  });
});
