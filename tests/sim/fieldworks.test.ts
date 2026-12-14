// Field defenses (docs/TECH.md section 24.4): Dig In by age with costs, engineers, nav footprints,
// cover in the hit roll, anti-cavalry works, siege fire on works, and disarming traps.

import { describe, expect, it } from 'vitest';
import { FIELDWORKS, type FieldworkKind } from '../../src/data/fieldworks';
import { RANGED } from '../../src/data/weapons';
import { hitChanceLabel } from '../../src/sim/combat';
import { isHurt } from '../../src/sim/combat/health';
import { launchFrom } from '../../src/sim/combat/projectiles';
import { combatStateOf } from '../../src/sim/combat/state';
import { coverAt, damageFieldwork, holdsCells, isDigging } from '../../src/sim/fieldworks';
import { blockWork, workCells } from '../../src/sim/fieldworks/footprint';
import { DISARM_TIME, HELP_RADIUS, SITE_ABANDON, WALL_COVER } from '../../src/sim/fieldworks/tuning';
import { structureDefaults } from '../../src/sim/structures';
import { orderMove } from '../../src/sim/units/orders';
import type { Building, Fieldwork, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { flatWorld, ofKind, run, type Logged } from './combatHelpers';
import { angleGap } from './helpers';

/** Put a field work into the world (finished works block their cells like Dig In does). */
function addWork(world: World, kind: FieldworkKind, owner: number, x: number, z: number, rot: number, state: Fieldwork['state'] = 'done'): Fieldwork {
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
    state,
    progress: state === 'done' ? def.buildTime : 0,
    integrity: def.integrity,
    maxIntegrity: def.integrity,
  };
  world.addFieldwork(f);
  if (state === 'done') blockWork(world, f);
  return f;
}

const worksOf = (world: World, owner: number, kind?: FieldworkKind): Fieldwork[] =>
  world.fieldworks.filter((f) => f.owner === owner && (kind === undefined || f.kind === kind));

/** Local forward distance of (x, z) from the squad's anchor along its facing. */
const ahead = (sq: Squad, x: number, z: number): number =>
  (x - sq.anchor.x) * Math.sin(sq.facing) + (z - sq.anchor.z) * Math.cos(sq.facing);

describe('Dig In', () => {
  it('builds the age set along each front: stakes for spears, a shield wall for the rest, and pays', () => {
    const world = flatWorld(1);
    const ps = world.player(0);
    ps.age = 2;
    ps.resources.timber = 100;
    const spear = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 70, z: 100 }, 0);
    const shock = world.spawnSquad(0, 'jp_sohei', { x: 150, z: 100 }, 0);
    world.issue({ kind: 'digIn', squadIds: [spear.id, shock.id], facing: null });
    const log = run(world, 0.05);
    expect(ofKind(log, 'refused')).toHaveLength(0);
    const stakes = worksOf(world, 0, 'stakes');
    const wall = worksOf(world, 0, 'shieldWall');
    expect(stakes).toHaveLength(3);
    expect(wall).toHaveLength(3);
    expect(world.fieldworks).toHaveLength(6);
    // Paid per piece: stakes cost timber, the shield wall nothing.
    expect(ps.resources.timber).toBeCloseTo(100 - 3 * FIELDWORKS.stakes.cost.timber!, 6);
    for (const f of stakes) {
      expect(f.state).toBe('site');
      expect(f.rot).toBeCloseTo(spear.facing, 6);
      expect(ahead(spear, f.x, f.z)).toBeGreaterThan(2);
      expect(Math.abs(f.x - spear.anchor.x)).toBeLessThan(6);
    }
    for (const f of wall) {
      expect(ahead(shock, f.x, f.z)).toBeGreaterThan(0);
      expect(ahead(shock, f.x, f.z)).toBeLessThan(1);
    }
    const done = run(world, 20);
    expect(ofKind(done, 'fieldworkDone')).toHaveLength(6);
    expect(world.fieldworks.every((f) => f.state === 'done' && f.integrity === f.maxIntegrity)).toBe(true);
  });

  it('turns the line to the ordered facing and digs the Medieval set; a palisade blocks when done', () => {
    const world = flatWorld(2);
    const ps = world.player(0);
    ps.age = 3;
    ps.resources.timber = 1000;
    const archers = world.spawnSquad(0, 'jp_bushi_archer', { x: 80, z: 120 }, 0);
    const guard = world.spawnSquad(0, 'eg_fatimid_guard', { x: 150, z: 120 }, 0);
    world.issue({ kind: 'digIn', squadIds: [archers.id, guard.id], facing: Math.PI });
    run(world, 0.05);
    const pal = worksOf(world, 0, 'palisade');
    expect(pal).toHaveLength(3);
    expect(worksOf(world, 0, 'pavise')).toHaveLength(3);
    for (const f of pal) {
      expect(f.rot).toBeCloseTo(Math.PI, 6);
      expect(f.z).toBeLessThan(archers.anchor.z - 1);
      expect(holdsCells(world, f.id)).toBe(false);
    }
    run(world, 30);
    expect(angleGap(archers.facing, Math.PI)).toBeLessThan(0.01);
    const nav = world.map.nav;
    for (const f of pal) {
      expect(f.state).toBe('done');
      expect(holdsCells(world, f.id)).toBe(true);
      expect(nav.hasObstacle(nav.index(nav.cellX(f.x), nav.cellZ(f.z)))).toBe(true);
    }
    // No soldier was left standing on a blocked cell.
    for (const so of archers.soldiers) expect(nav.isWalkable(so.pos.x, so.pos.z)).toBe(true);
  });

  it('stops paying when the money runs out and says why', () => {
    const world = flatWorld(3);
    const ps = world.player(0);
    ps.age = 1;
    ps.resources.timber = 15;
    const spear = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    world.issue({ kind: 'digIn', squadIds: [spear.id], facing: null });
    const log = run(world, 0.05);
    expect(worksOf(world, 0)).toHaveLength(1);
    expect(ps.resources.timber).toBeCloseTo(5, 6);
    expect(ofKind(log, 'refused')).toEqual([expect.objectContaining({ owner: 0, reason: expect.stringMatching(/^Not enough/) })]);
  });

  it('refuses horse and squads of an age without field works', () => {
    const world = flatWorld(4);
    world.player(0).age = 3;
    const knights = world.spawnSquad(0, 'jp_mounted_samurai', { x: 100, z: 100 }, 0);
    world.issue({ kind: 'digIn', squadIds: [knights.id], facing: null });
    expect(ofKind(run(world, 0.05), 'refused')[0]?.reason).toBe('Only foot soldiers dig in');
    world.player(0).age = 0;
    const spear = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 150, z: 100 }, 0);
    world.issue({ kind: 'digIn', squadIds: [spear.id], facing: null });
    expect(ofKind(run(world, 0.05), 'refused')[0]?.reason).toBe('No field works in this age');
    expect(world.fieldworks).toHaveLength(0);
  });

  it('engineers build three times as fast per man', () => {
    const world = flatWorld(5);
    const ps = world.player(0);
    ps.age = 3;
    ps.resources.timber = 1000;
    const eng = world.spawnSquad(0, 'eg_engineer', { x: 70, z: 100 }, 0);
    const men = world.spawnSquad(0, 'jp_sohei', { x: 150, z: 100 }, 0);
    world.issue({ kind: 'digIn', squadIds: [eng.id, men.id], facing: null });
    run(world, 0.05);
    const ofSquad = (sq: Squad): Fieldwork[] => world.fieldworks.filter((f) => Math.abs(f.x - sq.anchor.x) < 10);
    expect(ofSquad(eng).every((f) => f.kind === 'pavise')).toBe(true);
    expect(ofSquad(men).every((f) => f.kind === 'pavise')).toBe(true);
    run(world, 1);
    const sum = (sq: Squad): number => ofSquad(sq).reduce((s, f) => s + f.progress, 0);
    const perEngineer = sum(eng) / eng.soldiers.length;
    const perMan = sum(men) / men.soldiers.length;
    expect(perEngineer / perMan).toBeGreaterThan(2.9);
    expect(perEngineer / perMan).toBeLessThan(3.1);
    run(world, 3);
    expect(world.fieldworks.filter((f) => f.state === 'done')).toHaveLength(6);
  });

  it('a direct order ends the job; a site nobody works on is cleared away', () => {
    const world = flatWorld(6);
    world.player(0).age = 2;
    world.player(0).resources.timber = 1000;
    const shock = world.spawnSquad(0, 'jp_sohei', { x: 100, z: 100 }, 0);
    world.issue({ kind: 'digIn', squadIds: [shock.id], facing: null });
    run(world, 0.1);
    world.issue({ kind: 'move', squadIds: [shock.id], target: { x: 100, z: 40 }, facing: null, frontage: null });
    run(world, 1);
    const p = world.fieldworks.map((f) => f.progress);
    run(world, 2);
    expect(world.fieldworks.map((f) => f.progress)).toEqual(p);
    expect(world.fieldworks.every((f) => f.state === 'site')).toBe(true);
    run(world, SITE_ABANDON + 2);
    expect(world.fieldworks).toHaveLength(0);
  });
});

describe('field works and siege fire', () => {
  it('razing a blocking work frees its cells and reports it', () => {
    const world = flatWorld(7);
    const f = addWork(world, 'gabion', 0, 100, 100, 0.3);
    const nav = world.map.nav;
    const cells = Array.from(workCells(world, f));
    expect(cells.length).toBeGreaterThanOrEqual(2);
    expect(holdsCells(world, f.id)).toBe(true);
    for (const c of cells) expect(nav.hasObstacle(c)).toBe(true);
    expect(damageFieldwork(world, f, 10)).toBe(false);
    expect(f.integrity).toBe(FIELDWORKS.gabion.integrity - 10);
    let seq = world.events.lastSeq;
    expect(damageFieldwork(world, f, 1e6)).toBe(true);
    const razed: string[] = [];
    seq = world.events.forEachSince(seq, (e) => razed.push(e.kind));
    // The hit is reported (TECH 30), then the fall.
    expect(razed).toEqual(['fieldworkHit', 'fieldworkRazed']);
    expect(f.state).toBe('razed');
    expect(holdsCells(world, f.id)).toBe(false);
    for (const c of cells) expect(nav.hasObstacle(c)).toBe(false);
    // The debris clears away after a while.
    run(world, 20);
    expect(world.getFieldwork(f.id)).toBeUndefined();
  });

  it('a bolt flying at men behind an enemy pavise strikes the pavise', () => {
    const world = flatWorld(8);
    const f = addWork(world, 'pavise', 0, 100, 100, 0);
    const cs = combatStateOf(world);
    const w = RANGED.great_crossbow;
    const sy = world.groundY(100, 160) + 1.3;
    const ty = world.groundY(100, 98) + 1.2;
    launchFrom(world, cs, 'bolt', w, 1, -1, null, -1, 100, sy, 160, 100, ty, 98, 62 / w.speed, null, null, 'miss');
    const log = run(world, 2);
    expect(f.integrity).toBeCloseTo(FIELDWORKS.pavise.integrity - w.structure, 6);
    const impact = ofKind(log, 'impact')[0]!;
    expect(impact.z).toBeGreaterThan(99.5);
    expect(impact.z).toBeLessThan(100.5);
    // Own works do not stop own shots.
    const g = addWork(world, 'pavise', 1, 150, 100, 0);
    launchFrom(world, cs, 'bolt', w, 1, -1, null, -1, 150, sy, 160, 150, ty, 98, 62 / w.speed, null, null, 'miss');
    run(world, 2);
    expect(g.integrity).toBe(FIELDWORKS.pavise.integrity);
  });
});

describe('cover', () => {
  it('a pavise covers men right behind it from the front, not from behind or far behind', () => {
    const world = flatWorld(9);
    addWork(world, 'pavise', 1, 100, 100, 0);
    const sq = world.spawnSquad(1, 'en_man_at_arms', { x: 100, z: 99 }, 0);
    const so = sq.soldiers.find((s) => s.slot === 2)!;
    so.pos.x = 100.5;
    so.pos.z = 99;
    expect(coverAt(world, so, 100, 150)).toBe(FIELDWORKS.pavise.cover);
    expect(coverAt(world, so, 90, 140)).toBe(FIELDWORKS.pavise.cover);
    expect(coverAt(world, so, 100, 50)).toBe(0);
    expect(coverAt(world, so, 200, 99)).toBe(0);
    so.pos.z = 96;
    expect(coverAt(world, so, 100, 150)).toBe(0);
    // A site gives no cover yet.
    const site = addWork(world, 'gabion', 1, 150, 100, 0, 'site');
    so.pos.x = 150;
    so.pos.z = 98.8;
    expect(coverAt(world, so, 150, 150)).toBe(0);
    site.state = 'done';
    expect(coverAt(world, so, 150, 150)).toBe(FIELDWORKS.gabion.cover);
  });

  it('own wall pieces and towers cover men on or behind them', () => {
    const world = flatWorld(10);
    const wall: Building = {
      id: world.newBuildingId(),
      type: 'wall',
      owner: 0,
      city: -1,
      x: 100,
      z: 100,
      rot: 0,
      state: 'done',
      progress: 0,
      integrity: 500,
      maxIntegrity: 500,
      resource: null,
      workers: [],
      queue: [],
      repeat: null,
      rally: null,
      research: null,
      era: 1,
      ...structureDefaults('wall'),
      w: 8,
      d: 2,
    };
    world.addBuilding(wall);
    const own = world.spawnSquad(0, 'jp_bushi_archer', { x: 100, z: 98 }, 0);
    const foeSq = world.spawnSquad(1, 'en_longbowman', { x: 100, z: 98 }, 0);
    const a = own.soldiers[0]!;
    const b = foeSq.soldiers[0]!;
    a.pos.x = b.pos.x = 100;
    a.pos.z = b.pos.z = 98.5;
    expect(coverAt(world, a, 100, 150)).toBe(WALL_COVER);
    expect(coverAt(world, b, 100, 150)).toBe(0);
    // On the wall: covered from either side.
    a.pos.z = 100;
    expect(coverAt(world, a, 100, 40)).toBe(WALL_COVER);
  });

  it('turns hits into misses from the front but not from behind', () => {
    /** Hits on the target (non-miss impacts) by archers shooting from (x, z) for 50 s. */
    const hits = (withCover: boolean, fromZ: number, seed: number): number => {
      const world = flatWorld(seed);
      const target = world.spawnSquad(1, 'en_man_at_arms', { x: 120, z: 120 }, 0);
      target.stance = 'standGround';
      if (withCover) for (const dx of [-3, 0, 3]) addWork(world, 'pavise', 1, 120 + dx, 120.4, 0);
      const archers = world.spawnSquad(0, 'jp_bushi_archer', { x: 120, z: fromZ }, fromZ > 120 ? Math.PI : 0);
      archers.stance = 'standGround';
      world.issue({ kind: 'attack', squadIds: [archers.id], target: target.id });
      const log: Logged[] = run(world, 50);
      return ofKind(log, 'impact').filter((e) => e.projectileKind === 'arrow' && e.target !== -1).length;
    };
    const openFront = hits(false, 170, 11);
    const coveredFront = hits(true, 170, 11);
    expect(openFront).toBeGreaterThan(20);
    expect(coveredFront).toBeLessThan(openFront * 0.75);
    const openBack = hits(false, 70, 12);
    const coveredBack = hits(true, 70, 12);
    expect(coveredBack).toBeGreaterThan(openBack * 0.8);
  });

  it('the hit chance label counts cover', () => {
    const world = flatWorld(13);
    const target = world.spawnSquad(1, 'en_huscarl', { x: 120, z: 120 }, 0);
    const archers = world.spawnSquad(0, 'en_longbowman', { x: 120, z: 135 }, Math.PI);
    run(world, 0.05);
    const open = hitChanceLabel(world, archers, target);
    for (const dx of [-4, 0, 4]) addWork(world, 'gabion', 1, 120 + dx, 120.8, 0);
    const covered = hitChanceLabel(world, archers, target);
    const rank = { Low: 0, Medium: 1, High: 2 };
    expect(open).not.toBeNull();
    expect(rank[covered!]).toBeLessThan(rank[open!]);
  });
});

describe('anti-cavalry works', () => {
  /** Knights charge archers standing behind (or without) their stakes. Returns the log and squads. */
  const charge = (stakes: boolean): { log: Logged[]; knights: Squad; archers: Squad; works: Fieldwork[] } => {
    const world = flatWorld(14);
    const archers = world.spawnSquad(0, 'jp_bushi_archer', { x: 100, z: 120 }, Math.PI);
    archers.stance = 'holdFire';
    const works: Fieldwork[] = [];
    if (stakes) for (const dx of [-4, 0, 4]) works.push(addWork(world, 'stakes', 0, 100 + dx, 117.4, Math.PI));
    const knights = world.spawnSquad(1, 'en_knight', { x: 100, z: 84 }, 0);
    world.issue({ kind: 'attack', squadIds: [knights.id], target: archers.id });
    const log = run(world, 15, (l) => l.some((e) => e.e.kind === 'chargeImpact'));
    run(world, 0.5, undefined, log);
    return { log, knights, archers, works };
  };

  it('stakes stop a cavalry charge: no impact on the line, riders hurt, the stakes worn', () => {
    const { log, knights, archers, works } = charge(true);
    const impacts = ofKind(log, 'chargeImpact');
    expect(impacts).toHaveLength(1);
    expect(impacts[0]).toEqual(expect.objectContaining({ squad: knights.id, target: -1, braced: true }));
    expect(knights.charging).toBe(false);
    expect(ofKind(log, 'knockdown').filter((e) => e.squad === archers.id)).toHaveLength(0);
    expect(ofKind(log, 'death').filter((e) => e.squad === archers.id && e.cause === 'charge')).toHaveLength(0);
    expect(works.some((f) => f.integrity < f.maxIntegrity)).toBe(true);
    for (const e of ofKind(log, 'wound').filter((w) => w.squad === knights.id)) expect(e.cause).toBe('charge');
  });

  it('without stakes the same charge hits home', () => {
    const { log, archers } = charge(false);
    const impacts = ofKind(log, 'chargeImpact');
    expect(impacts.length).toBeGreaterThan(0);
    expect(impacts[0]).toEqual(expect.objectContaining({ target: archers.id, braced: false }));
  });
});

describe('disarming traps', () => {
  const trapAt = (world: World, owner: number, x: number, z: number, seenBy: number) => {
    const t = { id: world.newTrapId(), type: 'spike_pit', owner, x, z, host: -1, state: 'armed' as const, charges: 2, timer: 0, seenBy };
    world.addTrap(t);
    return t;
  };

  it('engineers remove a seen enemy trap in 8 s and are refused an unseen one', () => {
    const world = flatWorld(15);
    const hidden = trapAt(world, 1, 100, 160, 1 << 1);
    const seen = trapAt(world, 1, 140, 160, (1 << 1) | (1 << 0));
    const eng = world.spawnSquad(0, 'eg_engineer', { x: 140, z: 130 }, 0);
    world.issue({ kind: 'disarmTrap', squadIds: [eng.id], trap: hidden.id });
    const refused = run(world, 0.05);
    expect(ofKind(refused, 'refused')[0]?.reason).toBe('Trap not seen');
    world.issue({ kind: 'disarmTrap', squadIds: [eng.id], trap: seen.id });
    const log = run(world, 40, (l) => l.some((e) => e.e.kind === 'trapDisarmed'));
    const done = ofKind(log, 'trapDisarmed');
    expect(done).toEqual([expect.objectContaining({ trap: seen.id, owner: 1, by: 0, x: 140, z: 160 })]);
    expect(world.getTrap(seen.id)).toBeUndefined();
    expect(world.getTrap(hidden.id)).toBeDefined();
    expect(ofKind(log, 'trapFired')).toHaveLength(0);
    expect(eng.soldiers.every((s) => s.alive)).toBe(true);
    expect(isHurt(eng)).toBe(false);
    // The walk took a while; the work itself DISARM_TIME.
    const at = log.find((l) => l.e.kind === 'trapDisarmed')!.time;
    expect(at).toBeGreaterThan(DISARM_TIME);
  });

  it('scouts disarm three times slower; soldiers cannot; own traps are not disarmed', () => {
    const world = flatWorld(16);
    const t = trapAt(world, 1, 120, 160, 0b11);
    const own = trapAt(world, 0, 60, 60, 0b11);
    const scout = world.spawnSquad(0, 'jp_scout', { x: 120, z: 150 }, 0);
    const spear = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 40 }, 0);
    world.issue({ kind: 'disarmTrap', squadIds: [spear.id], trap: t.id });
    world.issue({ kind: 'disarmTrap', squadIds: [scout.id], trap: own.id });
    const r = run(world, 0.05);
    expect(ofKind(r, 'refused').map((e) => e.reason)).toEqual(['Only engineers and scouts disarm traps', 'Not an enemy trap']);
    world.issue({ kind: 'disarmTrap', squadIds: [scout.id], trap: t.id });
    const log = run(world, 60, (l) => l.some((e) => e.e.kind === 'trapDisarmed'));
    const at = log.find((l) => l.e.kind === 'trapDisarmed')?.time ?? Infinity;
    expect(at).toBeGreaterThan(DISARM_TIME * 3);
    expect(at).toBeLessThan(DISARM_TIME * 3 + 15);
    expect(world.getTrap(t.id)).toBeUndefined();
  });
});

describe('determinism', () => {
  it('two runs of digging, a charge into stakes and archery at cover end in the same state', () => {
    const play = (): string => {
      const world = flatWorld(21);
      world.player(0).age = 4;
      world.player(0).resources.timber = 1000;
      const spear = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 80, z: 120 }, Math.PI);
      const gunners = world.spawnSquad(0, 'jp_teppo_ashigaru', { x: 140, z: 120 }, Math.PI);
      const eng = world.spawnSquad(0, 'eg_engineer', { x: 110, z: 130 }, Math.PI);
      world.issue({ kind: 'digIn', squadIds: [spear.id, gunners.id, eng.id], facing: null });
      run(world, 15);
      const knights = world.spawnSquad(1, 'en_knight', { x: 80, z: 80 }, 0);
      const bows = world.spawnSquad(1, 'en_longbowman', { x: 140, z: 70 }, 0);
      world.issue({ kind: 'attack', squadIds: [knights.id], target: spear.id });
      world.issue({ kind: 'attack', squadIds: [bows.id], target: gunners.id });
      run(world, 30);
      return JSON.stringify({
        works: world.fieldworks.map((f) => [f.id, f.kind, f.state, f.progress, f.integrity, f.x, f.z]),
        squads: world.squads.map((s) => [s.id, s.suppression, s.hurt, s.soldiers.map((so) => [so.alive, so.pos.x, so.pos.z])]),
        rng: world.rng.next(),
      });
    };
    expect(play()).toBe(play());
  });
});

describe('Dig In again', () => {
  it('a second Dig In on the same spot takes up the unfinished sites', () => {
    const world = flatWorld(22);
    world.player(0).age = 2;
    world.player(0).resources.timber = 1000;
    const shock = world.spawnSquad(0, 'jp_sohei', { x: 100, z: 100 }, 0);
    world.issue({ kind: 'digIn', squadIds: [shock.id], facing: null });
    run(world, 0.1);
    world.issue({ kind: 'stop', squadIds: [shock.id] });
    run(world, 1);
    const p = world.fieldworks.map((f) => f.progress);
    world.issue({ kind: 'digIn', squadIds: [shock.id], facing: null });
    const log = run(world, 1);
    expect(ofKind(log, 'refused')).toHaveLength(0);
    expect(world.fieldworks).toHaveLength(3);
    world.fieldworks.forEach((f, i) => expect(f.progress).toBeGreaterThan(p[i]!));
  });
});

describe('cover behind blocking works', () => {
  it('a dug-in palisade covers the front ranks from the front only', () => {
    const world = flatWorld(23);
    world.player(0).age = 3;
    world.player(0).resources.timber = 1000;
    const archers = world.spawnSquad(0, 'jp_bushi_archer', { x: 100, z: 100 }, 0);
    world.issue({ kind: 'digIn', squadIds: [archers.id], facing: null });
    run(world, 20);
    expect(worksOf(world, 0, 'palisade').every((f) => f.state === 'done')).toBe(true);
    const front = archers.soldiers.filter((s) => s.slot < archers.files);
    for (const so of front) {
      expect(coverAt(world, so, so.pos.x, 160)).toBe(FIELDWORKS.palisade.cover);
      expect(coverAt(world, so, so.pos.x, 40)).toBe(0);
    }
  });
});

describe('engineers in the field', () => {
  it('walk over to a damaged own work out of their reach and repair it', () => {
    const world = flatWorld(24);
    world.player(0).age = 3;
    world.player(0).resources.timber = 1000;
    const hurt = addWork(world, 'pavise', 0, 120, 96, 0);
    hurt.integrity = hurt.maxIntegrity * 0.3;
    const eng = world.spawnSquad(0, 'eg_engineer', { x: 100, z: 100 }, 0);
    world.issue({ kind: 'digIn', squadIds: [eng.id], facing: null });
    run(world, 40, () => hurt.integrity >= hurt.maxIntegrity);
    expect(hurt.integrity).toBe(hurt.maxIntegrity);
    // They came over from about 20 m away.
    expect(Math.hypot(eng.anchor.x - hurt.x, eng.anchor.z - hurt.z)).toBeLessThan(10);
    // Nothing left to do: the job ends.
    run(world, 1);
    expect(isDigging(world, eng)).toBe(false);
  });

  it('a squad taken far from its works lets go of them', () => {
    const world = flatWorld(25);
    world.player(0).age = 2;
    const shock = world.spawnSquad(0, 'jp_sohei', { x: 100, z: 120 }, 0);
    world.issue({ kind: 'digIn', squadIds: [shock.id], facing: null });
    run(world, 0.05);
    expect(isDigging(world, shock)).toBe(true);
    // Marched off by its army (no direct order, so only the distance ends the job).
    const away = HELP_RADIUS + 15;
    shock.anchor.z -= away;
    shock.prevAnchor.z = shock.anchor.z;
    for (const so of shock.soldiers) {
      so.pos.z -= away;
      so.prevPos.z = so.pos.z;
    }
    run(world, 0.05);
    expect(isDigging(world, shock)).toBe(false);
    const p = world.fieldworks.map((f) => f.progress);
    expect(world.fieldworks.every((f) => f.state === 'site')).toBe(true);
    run(world, 2);
    expect(world.fieldworks.map((f) => f.progress)).toEqual(p);
  });
});
