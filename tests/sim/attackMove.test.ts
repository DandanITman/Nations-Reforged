// Attack move (docs/TECH.md section 32, play-test round 1): military squads march to a goal and fight
// every enemy they meet on the way (sim/combat/sweep.ts). The sweep rides on the squad's order and
// ends with any other order or on arrival.

import { describe, expect, it } from 'vitest';
import { FIELDWORKS } from '../../src/data/fieldworks';
import { SWEEP_CHASE, SWEEP_SKIP } from '../../src/sim/combat/constants';
import { killSoldier } from '../../src/sim/combat/damage';
import { combatStateOf, squadCombatOf } from '../../src/sim/combat/state';
import { sweepLeft, sweepScan } from '../../src/sim/combat/sweep';
import { setFootprint } from '../../src/sim/cities/footprint';
import { damageFieldwork } from '../../src/sim/fieldworks';
import { blockWork } from '../../src/sim/fieldworks/footprint';
import { damageBuilding, structureDefaults } from '../../src/sim/structures';
import type { Building, Fieldwork, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { worldHash } from '../../src/save/hash';
import { flatWorld, ofKind, run } from './combatHelpers';

/** Issue an attack move and apply it (commands apply at the start of the next tick). */
function attackMove(world: World, squads: Squad[], x: number, z: number): void {
  world.issue({ kind: 'attackMove', squadIds: squads.map((s) => s.id), target: { x, z }, facing: null, frontage: null });
  world.step();
}

/** Kill every soldier of `sq` (no killer). */
function wipe(world: World, sq: Squad): void {
  const cs = combatStateOf(world);
  for (const so of sq.soldiers) killSoldier(world, cs, so, sq, null, 'melee', sq.anchor.x, sq.anchor.z, 0.2);
}

/** A finished stone wall piece of `owner` blocking its cells. */
function wall(world: World, owner: number, x: number, z: number): Building {
  const b: Building = {
    id: world.newBuildingId(),
    type: 'wall',
    owner,
    city: -1,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: 0,
    integrity: 5000,
    maxIntegrity: 5000,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 2,
    ...structureDefaults('wall'),
  };
  b.w = 10;
  b.d = 3;
  b.fort = { ring: 1, layout: 'tight', era: 2, material: 'stone', buildTime: 100, paid: {}, weapon: null, height: 5 };
  world.addBuilding(b);
  setFootprint(world, b, true);
  return b;
}

function stakes(world: World, owner: number, x: number, z: number): Fieldwork {
  const def = FIELDWORKS.stakes;
  const f: Fieldwork = {
    id: world.newFieldworkId(),
    kind: 'stakes',
    owner,
    x,
    z,
    rot: 0,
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

/** Step until `pred` holds (or `seconds` pass). Returns true when it held. */
function until(world: World, seconds: number, pred: () => boolean): boolean {
  let hit = false;
  run(world, seconds, () => (hit = pred()));
  return hit;
}

describe('attack move', () => {
  it('with no enemies it ends where a plain move ends, as a hold without a sweep', () => {
    const a = flatWorld(11);
    const b = flatWorld(11);
    const sa = a.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 40 }, 0);
    const sb = b.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 40 }, 0);
    attackMove(a, [sa], 140, 180);
    b.issue({ kind: 'move', squadIds: [sb.id], target: { x: 140, z: 180 }, facing: null, frontage: null });
    b.step();
    expect(sa.order.kind).toBe('move');
    expect(sa.order.sweep).toBeDefined();
    run(a, 90);
    run(b, 90);
    expect(sa.order).toEqual({ kind: 'hold' });
    expect(sa.anchor.x).toBeCloseTo(sb.anchor.x, 6);
    expect(sa.anchor.z).toBeCloseTo(sb.anchor.z, 6);
  });

  it('melee turns on an enemy near the path, then marches on when it is gone', () => {
    const world = flatWorld(12);
    const own = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 30 }, 0);
    const foe = world.spawnSquad(1, 'en_billman', { x: 90, z: 120 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [foe.id], stance: 'standGround' });
    attackMove(world, [own], 60, 210);
    expect(until(world, 60, () => own.order.kind === 'attack')).toBe(true);
    const o = own.order;
    expect(o.kind === 'attack' && o.target).toBe(foe.id);
    expect(o.sweep).toBeDefined();
    wipe(world, foe);
    run(world, 1);
    expect(own.order.kind).toBe('move');
    expect(own.order.sweep).toBeDefined();
    expect(until(world, 120, () => own.order.kind === 'hold')).toBe(true);
    expect(own.order.sweep).toBeUndefined();
    expect(Math.hypot(own.anchor.x - 60, own.anchor.z - 210)).toBeLessThan(4);
  });

  it('ranged squads stop in range and shoot; a target that runs past the leash is dropped', () => {
    const world = flatWorld(13);
    const archers = world.spawnSquad(0, 'jp_bushi_archer', { x: 60, z: 30 }, 0);
    const foe = world.spawnSquad(1, 'en_billman', { x: 92, z: 110 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [foe.id], stance: 'holdFire' });
    attackMove(world, [archers], 60, 210);
    const log = run(world, 40, (l) => l.some((e) => e.e.kind === 'shot' && e.e.squad === archers.id));
    expect(ofKind(log, 'shot').some((s) => s.squad === archers.id)).toBe(true);
    expect(archers.order.kind).toBe('attack');
    // The enemy marches far off: the sweep lets it go and the archers march on.
    world.issue({ kind: 'move', squadIds: [foe.id], target: { x: 225, z: 225 }, facing: null, frontage: null });
    expect(until(world, 90, () => archers.order.kind === 'move')).toBe(true);
    expect(archers.order.sweep).toBeDefined();
  });

  it('under Hold Fire it is only a move', () => {
    const world = flatWorld(14);
    const own = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 30 }, 0);
    world.spawnSquad(1, 'en_billman', { x: 80, z: 120 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [own.id], stance: 'holdFire' });
    attackMove(world, [own], 60, 210);
    let attacked = false;
    run(world, 60, () => {
      if (own.order.kind === 'attack') attacked = true;
      return false;
    });
    expect(attacked).toBe(false);
  });

  it('a plain move, stop or attack order ends the sweep', () => {
    const world = flatWorld(15);
    const a = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 40, z: 30 }, 0);
    const b = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 30 }, 0);
    const c = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 160, z: 30 }, 0);
    const foe = world.spawnSquad(1, 'en_billman', { x: 160, z: 140 }, Math.PI);
    attackMove(world, [a, b, c], 100, 200);
    run(world, 1);
    world.issue({ kind: 'move', squadIds: [a.id], target: { x: 40, z: 60 }, facing: null, frontage: null });
    world.issue({ kind: 'stop', squadIds: [b.id] });
    world.issue({ kind: 'attack', squadIds: [c.id], target: foe.id });
    run(world, 0.1);
    for (const sq of [a, b, c]) expect(sq.order.sweep).toBeUndefined();
    expect(until(world, 60, () => c.engaged)).toBe(true);
    wipe(world, foe);
    run(world, 1);
    expect(c.order).toEqual({ kind: 'hold' });
  });

  it('a bombard takes an enemy wall in range, and marches on when it falls', () => {
    const world = flatWorld(16);
    world.player(0).age = 4;
    const w = wall(world, 1, 100, 120);
    const bombard = world.spawnSquad(0, 'en_bombard', { x: 40, z: 40 }, 0);
    attackMove(world, [bombard], 40, 220);
    expect(until(world, 60, () => bombard.order.kind === 'attackBuilding')).toBe(true);
    const o = bombard.order;
    expect(o.kind === 'attackBuilding' && o.target).toBe(w.id);
    expect(o.sweep).toBeDefined();
    damageBuilding(world, w, 1e6, 'roundshot', w.x, 1, w.z);
    run(world, 0.5);
    expect(bombard.order.kind).toBe('move');
    expect(bombard.order.sweep).toBeDefined();
    expect(bombard.targetBuilding).toBe(-1);
  });

  it('a trebuchet takes structures only, never squads', () => {
    const world = flatWorld(17);
    const treb = world.spawnSquad(0, 'en_trebuchet', { x: 40, z: 30 }, 0);
    const bills = world.spawnSquad(1, 'en_billman', { x: 60, z: 90 }, Math.PI);
    // They stand (round 18): billmen who ran in cut down the last of the crew just before the wall went up.
    world.issue({ kind: 'setStance', squadIds: [bills.id], stance: 'standGround' });
    attackMove(world, [treb], 40, 200);
    let attacked = false;
    run(world, 30, () => {
      if (treb.order.kind === 'attack') attacked = true;
      return false;
    });
    expect(attacked).toBe(false);
    const w = wall(world, 1, 90, treb.anchor.z + 30);
    expect(until(world, 5, () => treb.order.kind === 'attackBuilding')).toBe(true);
    expect(treb.targetBuilding).toBe(w.id);
  });

  it('an engine shoots an enemy field work in range (hold with the sweep), then marches on', () => {
    const world = flatWorld(18);
    const f = stakes(world, 1, 100, 100);
    const gun = world.spawnSquad(0, 'en_saker', { x: 40, z: 40 }, 0);
    attackMove(world, [gun], 40, 220);
    expect(until(world, 30, () => gun.order.kind === 'hold')).toBe(true);
    expect(gun.order.sweep).toBeDefined();
    damageFieldwork(world, f, 1e6, 'roundshot');
    expect(f.state).toBe('razed');
    run(world, 0.5);
    expect(gun.order.kind).toBe('move');
    expect(gun.order.sweep).toBeDefined();
  });

  it('rams only march, and civil squads in the command are left alone', () => {
    const world = flatWorld(19);
    const ram = world.spawnSquad(0, 'en_ram', { x: 60, z: 30 }, 0);
    const civ = world.spawnSquad(0, 'en_citizen', { x: 100, z: 30 }, 0);
    world.spawnSquad(1, 'en_billman', { x: 75, z: 100 }, Math.PI);
    wall(world, 1, 90, 120);
    attackMove(world, [ram, civ], 60, 200);
    expect(ram.order.kind).toBe('move');
    expect(ram.order.sweep).toBeDefined();
    expect(civ.order.kind).toBe('hold');
    let fought = false;
    run(world, 30, () => {
      if (ram.order.kind !== 'move') fought = true;
      return fought;
    });
    expect(fought).toBe(false);
  });

  it('drops a target it cannot reach and ignores it for SWEEP_SKIP seconds', () => {
    const world = flatWorld(20);
    const own = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 30 }, 0);
    const foe = world.spawnSquad(1, 'en_billman', { x: 70, z: 55 }, Math.PI);
    attackMove(world, [own], 60, 210);
    run(world, 0.1);
    expect(own.order.kind).toBe('attack');
    const sw = own.order.sweep!;
    const sc = squadCombatOf(own);
    // As if the last search found no way to the target and the squad stands at the end of its path.
    sc.lostVersion = 7;
    own.path = [];
    own.engaged = false;
    expect(sweepLeft(world, own, sc, foe, sw)).toBe(true);
    expect(sw.skip).toBe(foe.id);
    expect(sw.skipUntil).toBeCloseTo(world.time + SWEEP_SKIP, 6);
    // The next scan leaves it out.
    own.order = { kind: 'move', target: { x: 60, z: 210 }, facing: 0, frontage: null, sweep: sw };
    expect(sweepScan(world, combatStateOf(world), own, sc, sw)).toBe(false);
    sw.skipUntil = world.time - 1;
    expect(sweepScan(world, combatStateOf(world), own, sc, sw)).toBe(true);
  });

  it('keeps an army off a sweeping squad', () => {
    const world = flatWorld(21, 320);
    const own = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 40, z: 30 }, 0);
    world.issue({ kind: 'createArmy', player: 0, squadIds: [own.id] });
    run(world, 0.1);
    expect(own.army).toBeGreaterThanOrEqual(0);
    attackMove(world, [own], 280, 290);
    run(world, 30);
    expect(own.order.kind).toBe('move');
    expect(own.order.sweep).toBeDefined();
    expect(world.time - own.manualAt).toBeLessThan(0.1);
  });

  it('engages the nearest of two enemies, switches when it dies, and lets a runner go at the leash', () => {
    const world = flatWorld(23);
    const own = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 30 }, 0);
    const near = world.spawnSquad(1, 'en_billman', { x: 66, z: 58 }, Math.PI);
    const far = world.spawnSquad(1, 'en_saxon_rider', { x: 36, z: 62 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [near.id, far.id], stance: 'standGround' });
    attackMove(world, [own], 60, 210);
    run(world, 0.1);
    const o = own.order;
    expect(o.kind === 'attack' && o.target).toBe(near.id);
    expect(o.sweep).toBeDefined();
    // The nearest dies: the squad takes the other one.
    wipe(world, near);
    run(world, 1);
    const o2 = own.order;
    expect(o2.kind === 'attack' && o2.target).toBe(far.id);
    expect(o2.sweep).toBeDefined();
    const sw = o2.sweep!;
    const fromX = sw.fromX;
    const fromZ = sw.fromZ;
    // The riders flee far to the side: the squad chases at most SWEEP_CHASE from where it left, then marches on.
    world.issue({ kind: 'move', squadIds: [far.id], target: { x: 225, z: 20 }, facing: null, frontage: null });
    let maxOff = 0;
    const gaveUp = until(world, 60, () => {
      maxOff = Math.max(maxOff, Math.hypot(own.anchor.x - fromX, own.anchor.z - fromZ));
      return own.order.kind === 'move';
    });
    expect(gaveUp).toBe(true);
    expect(maxOff).toBeLessThan(SWEEP_CHASE + 3);
    expect(own.order.sweep).toBeDefined();
    expect(own.order.sweep!.skip).toBe(far.id);
    // It reaches the goal and holds.
    expect(until(world, 120, () => own.order.kind === 'hold')).toBe(true);
    expect(Math.hypot(own.anchor.x - 60, own.anchor.z - 210)).toBeLessThan(4);
  });

  it('turns on a nearer enemy that shows up during a chase', () => {
    const world = flatWorld(24);
    const own = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 30 }, 0);
    const first = world.spawnSquad(1, 'en_billman', { x: 92, z: 52 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [first.id], stance: 'standGround' });
    attackMove(world, [own], 60, 210);
    run(world, 0.1);
    expect(own.order.kind === 'attack' && own.order.target).toBe(first.id);
    const second = world.spawnSquad(1, 'en_billman', { x: own.anchor.x - 6, z: own.anchor.z + 14 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [second.id], stance: 'standGround' });
    expect(until(world, 1.5, () => own.order.kind === 'attack' && own.order.target === second.id)).toBe(true);
    expect(own.order.sweep).toBeDefined();
  });

  it('a plain attack order still follows its target past the sweep leash', () => {
    const world = flatWorld(25);
    const own = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 30 }, 0);
    const foe = world.spawnSquad(1, 'en_saxon_rider', { x: 60, z: 60 }, Math.PI);
    world.issue({ kind: 'attack', squadIds: [own.id], target: foe.id });
    world.step();
    world.issue({ kind: 'move', squadIds: [foe.id], target: { x: 225, z: 200 }, facing: null, frontage: null });
    run(world, 40);
    expect(own.order.kind === 'attack' && own.order.target).toBe(foe.id);
    expect(Math.hypot(own.anchor.x - 60, own.anchor.z - 30)).toBeGreaterThan(SWEEP_CHASE + 10);
  });

  it('is deterministic', () => {
    const make = (): World => {
      const w = flatWorld(22);
      const a = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 30 }, 0);
      const b = w.spawnSquad(0, 'jp_bushi_archer', { x: 90, z: 30 }, 0);
      w.spawnSquad(1, 'en_billman', { x: 90, z: 130 }, Math.PI);
      w.spawnSquad(1, 'en_billman', { x: 150, z: 160 }, Math.PI);
      attackMove(w, [a, b], 80, 210);
      return w;
    };
    const a = make();
    const b = make();
    run(a, 60);
    run(b, 60);
    expect(worldHash(a).all).toBe(worldHash(b).all);
  });
});
