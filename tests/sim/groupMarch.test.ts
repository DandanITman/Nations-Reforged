// Army formations for group moves (play-test round 4, units/formation.ts planFormation and
// units/group.ts): 2 or more military squads march as one box, melee in front, ranged behind, the
// rear behind them and cavalry on the wings, at the pace of the slowest squad. The box breaks per
// squad when it engages.

import { describe, expect, it } from 'vitest';
import { hashDiff, worldHash } from '../../src/save/hash';
import { boxSlots, slotX, slotZ } from '../../src/sim/armies/layout';
import type { Squad } from '../../src/sim/types';
import { formationRole, planFormation, planGroupMove, planLine, usesFormation } from '../../src/sim/units/formation';
import { groupOf, groupSlotOf } from '../../src/sim/units/group';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

const mk = (seed = 3, size = 300): World => new World(flatMap(size), { players: PLAYERS, seed });

/** Two foot, two archers and two horse spread over 100 m, facing +z. */
const army = (world: World): Record<'spear' | 'sword' | 'bow1' | 'bow2' | 'horse1' | 'horse2', Squad> => ({
  spear: world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 60 }, 0),
  sword: world.spawnSquad(0, 'jp_sohei', { x: 150, z: 60 }, 0),
  bow1: world.spawnSquad(0, 'jp_bushi_archer', { x: 110, z: 40 }, 0),
  bow2: world.spawnSquad(0, 'jp_bushi_archer', { x: 160, z: 40 }, 0),
  horse1: world.spawnSquad(0, 'jp_mounted_samurai', { x: 90, z: 50 }, 0),
  horse2: world.spawnSquad(0, 'jp_mounted_samurai', { x: 190, z: 50 }, 0),
});

const ids = (squads: Squad[]): number[] => squads.map((s) => s.id);

function move(world: World, squads: Squad[], x: number, z: number, facing: number | null = null, frontage: number | null = null): void {
  world.issue({ kind: 'move', squadIds: ids(squads), target: { x, z }, facing, frontage });
}

function run(world: World, seconds: number, until?: () => boolean): boolean {
  const ticks = Math.round(seconds / SIM_DT);
  for (let t = 0; t < ticks; t++) {
    world.step(SIM_DT);
    if (until?.()) return true;
  }
  return false;
}

describe('army formation layout', () => {
  it('puts melee in front, ranged behind, the rear behind them and cavalry on the wings', () => {
    const world = mk();
    const s = army(world);
    const gun = world.spawnSquad(0, 'en_saker', { x: 140, z: 30 }, 0);
    const all = [...Object.values(s), gun];
    const plan = planFormation(all, { x: 140, z: 200 }, 0, null);
    const at = (sq: Squad): { lx: number; lz: number } => plan.find((p) => p.squadId === sq.id)!;
    // Facing 0 looks along +z: lz is forward.
    for (const front of [s.spear, s.sword]) {
      for (const bow of [s.bow1, s.bow2]) expect(at(front).lz).toBeGreaterThan(at(bow).lz + 4);
    }
    for (const bow of [s.bow1, s.bow2]) expect(at(bow).lz).toBeGreaterThan(at(gun).lz + 4);
    let foot = 0;
    for (const sq of [s.spear, s.sword, s.bow1, s.bow2, gun]) foot = Math.max(foot, Math.abs(at(sq).lx));
    expect(at(s.horse1).lx).toBeLessThan(-foot);
    expect(at(s.horse2).lx).toBeGreaterThan(foot);
    // Each horse keeps its side: the one that stood at lower x takes the wing at lower lx.
    expect(at(s.horse1).lx).toBeLessThan(at(s.horse2).lx);
    // A click centres the box on the target.
    const zs = plan.map((p) => p.target.z);
    expect((Math.max(...zs) + Math.min(...zs)) / 2).toBeGreaterThan(190);
    expect((Math.max(...zs) + Math.min(...zs)) / 2).toBeLessThan(210);
    expect(formationRole(gun)).toBe('rear');
    expect(formationRole(s.horse1)).toBe('cavalry');
  });

  it('a drag line is the front: the foot spans it, wings outside, each line behind as wide', () => {
    const world = mk();
    const s = army(world);
    const plan = planFormation(Object.values(s), { x: 140, z: 200 }, 0, 60);
    const at = (sq: Squad) => plan.find((p) => p.squadId === sq.id)!;
    expect(at(s.spear).target.z).toBeCloseTo(200);
    expect(at(s.sword).target.z).toBeCloseTo(200);
    // Stretched files: more than the 8 and 6 they start with.
    expect(at(s.spear).files).toBeGreaterThan(8);
    expect(at(s.bow1).files).toBeGreaterThan(6);
    const span = Math.abs(at(s.horse2).lx - at(s.horse1).lx);
    expect(span).toBeLessThan(70);
    expect(span).toBeGreaterThan(30);
  });

  it('wraps a big army into rows, so it is a box and not one long line', () => {
    const world = mk();
    const squads: Squad[] = [];
    for (let i = 0; i < 12; i++) squads.push(world.spawnSquad(0, 'jp_sohei', { x: 40 + i * 18, z: 60 }, 0));
    const plan = planFormation(squads, { x: 150, z: 200 }, 0, null);
    const rows = new Set(plan.map((p) => Math.round(p.lz)));
    expect(rows.size).toBeGreaterThanOrEqual(2);
    const xs = plan.map((p) => p.lx);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(100);
  });

  it('archers alone make the front; a lone military squad or civil units line up side by side', () => {
    const world = mk();
    const a = world.spawnSquad(0, 'jp_bushi_archer', { x: 100, z: 60 }, 0);
    const b = world.spawnSquad(0, 'jp_bushi_archer', { x: 130, z: 60 }, 0);
    const plan = planFormation([a, b], { x: 115, z: 150 }, 0, null);
    expect(plan[0]!.lz).toBeCloseTo(plan[1]!.lz);
    expect(usesFormation([a, b])).toBe(true);
    const c = world.spawnSquad(0, 'jp_citizen', { x: 160, z: 60 }, 0);
    expect(usesFormation([a, c])).toBe(false);
    expect(planGroupMove([a, c], { x: 115, z: 150 }, 0, null)).toEqual(planLine([a, c], { x: 115, z: 150 }, 0, null));
  });

  it('the army march box uses the same shape around its centre', () => {
    const world = mk();
    const s = army(world);
    const list = Object.values(s);
    boxSlots(list, 140, 150, 0);
    const z = (sq: Squad): number => slotZ[list.indexOf(sq)]!;
    const x = (sq: Squad): number => slotX[list.indexOf(sq)]!;
    expect(z(s.spear)).toBeGreaterThan(z(s.bow1));
    expect(z(s.sword)).toBeGreaterThan(z(s.bow2));
    expect(x(s.horse1)).toBeLessThan(Math.min(x(s.spear), x(s.bow1)));
    expect(x(s.horse2)).toBeGreaterThan(Math.max(x(s.sword), x(s.bow2)));
    const zs = list.map(z);
    expect(Math.abs((Math.max(...zs) + Math.min(...zs)) / 2 - 150)).toBeLessThan(6);
  });
});

describe('group march', () => {
  it('forms up, then marches as one box at the slowest pace and stands in formation at the end', () => {
    const world = mk();
    const s = army(world);
    const all = Object.values(s);
    move(world, all, 140, 230);
    world.step(SIM_DT);
    const g = groupOf(s.spear)!;
    expect(g).not.toBeNull();
    expect(g.members).toHaveLength(6);
    expect(g.state).toBe('form');
    expect(g.pace).toBeCloseTo(s.spear.type.runSpeed);
    // Formed up and marching within the form-up limit.
    expect(run(world, 12, () => g.state === 'march')).toBe(true);
    run(world, 10);
    // Mid-march: every squad near its slot, the horse at the foot's pace.
    for (const sq of all) {
      const slot = groupSlotOf(sq)!;
      expect(Math.hypot(sq.anchor.x - slot.x, sq.anchor.z - slot.z)).toBeLessThan(3);
    }
    const z0 = s.horse1.anchor.z;
    run(world, 10);
    const pace = (s.horse1.anchor.z - z0) / 10;
    expect(pace).toBeGreaterThan(s.spear.type.runSpeed * 0.8);
    expect(pace).toBeLessThan(s.spear.type.runSpeed * 1.05);
    // Archers behind the foot, horse beside it.
    expect(s.bow1.anchor.z).toBeLessThan(s.spear.anchor.z - 3);
    expect(s.horse1.anchor.x).toBeLessThan(s.bow1.anchor.x);
    expect(s.horse2.anchor.x).toBeGreaterThan(s.bow2.anchor.x);
    // Everyone arrives close together and stands in formation facing the march.
    const done: number[] = [];
    let t = 0;
    run(world, 120, () => {
      t += SIM_DT;
      for (let i = 0; i < all.length; i++) if (done[i] === undefined && !all[i]!.moving) done[i] = t;
      return done.filter((d) => d !== undefined).length === all.length;
    });
    expect(done.filter((d) => d !== undefined)).toHaveLength(all.length);
    expect(Math.max(...done) - Math.min(...done)).toBeLessThan(15);
    for (const sq of all) {
      expect(sq.order.kind).toBe('hold');
      expect(Math.abs(sq.facing)).toBeLessThan(0.1);
    }
    expect(s.spear.anchor.z).toBeGreaterThan(s.bow1.anchor.z + 3);
    expect(groupOf(s.spear)).toBeNull();
  });

  it('goes round an obstacle and every squad arrives on walkable ground', () => {
    const world = mk();
    const nav = world.map.nav;
    // A rock band across the way.
    for (let cz = 65; cz < 75; cz++) for (let cx = 35; cx < 85; cx++) nav.setCell(cx, cz, 0);
    const s = army(world);
    const all = Object.values(s);
    move(world, all, 140, 230);
    expect(run(world, 150, () => all.every((sq) => !sq.moving))).toBe(true);
    for (const sq of all) {
      expect(sq.anchor.z).toBeGreaterThan(215);
      for (const so of sq.soldiers) expect(nav.isWalkable(so.pos.x, so.pos.z)).toBe(true);
    }
  });

  it('nobody walks back to form up: squads in a column wait for the ones behind (round 18)', () => {
    const world = mk();
    // One behind the other along the way, the archers in front: the wrong way round for the box.
    const all = ['jp_bushi_archer', 'jp_mounted_samurai', 'jp_sohei', 'jp_yari_ashigaru'].map((t, i) => world.spawnSquad(0, t, { x: 140, z: 84 - i * 14 }, 0));
    move(world, all, 140, 240);
    const top = all.map((sq) => sq.anchor.z);
    let back = 0;
    expect(run(world, 100, () => {
      all.forEach((sq, i) => {
        back = Math.max(back, top[i]! - sq.anchor.z);
        top[i] = Math.max(top[i]!, sq.anchor.z);
      });
      return all.every((sq) => !sq.moving);
    })).toBe(true);
    expect(back).toBeLessThan(1);
  });

  it('a group sent back the way it came turns about at once, as a squad alone does (round 18)', () => {
    const world = mk();
    const all = [120, 140, 160].map((x) => world.spawnSquad(0, 'jp_yari_ashigaru', { x, z: 200 }, 0));
    run(world, 1);
    const mid = (sq: Squad): number => sq.soldiers.reduce((s, so) => s + so.pos.z, 0) / sq.soldiers.length;
    const from = all.map(mid);
    move(world, all, 140, 80);
    run(world, 1);
    expect(groupOf(all[0]!)).not.toBeNull();
    // Wheeling on the spot first, the middle one was 0.38 m on its way after a second. The outer ones close in to it.
    expect(from[1]! - mid(all[1]!)).toBeGreaterThan(0.7);
  });

  it('a squad past the wall the march has to go round goes on alone; one that is only ahead waits (round 18)', () => {
    const world = mk(3, 400);
    const nav = world.map.nav;
    // A long wall with its open end far to the east: the squads south of it have a long way round.
    for (let cz = 50; cz < 54; cz++) for (let cx = 0; cx < 160; cx++) nav.setCell(cx, cz, 0);
    const south = [0, 1, 2].map((i) => world.spawnSquad(0, 'jp_sohei', { x: 130 + i * 14, z: 85 }, 0));
    const past = world.spawnSquad(0, 'jp_sohei', { x: 144, z: 120 }, 0);
    move(world, [...south, past], 144, 260);
    world.step(SIM_DT);
    expect(groupOf(south[0]!)!.members).toHaveLength(3);
    expect(groupOf(past)).toBeNull();
    let maxX = 0;
    run(world, 60, () => {
      maxX = Math.max(maxX, past.anchor.x);
      return !past.moving;
    });
    expect(past.moving).toBe(false);
    expect(maxX).toBeLessThan(175);

    const open = mk(3, 400);
    const rest = [0, 1, 2].map((i) => open.spawnSquad(0, 'jp_sohei', { x: 130 + i * 14, z: 85 }, 0));
    const ahead = open.spawnSquad(0, 'jp_sohei', { x: 144, z: 120 }, 0);
    move(open, [...rest, ahead], 144, 260);
    open.step(SIM_DT);
    expect(groupOf(ahead)).not.toBeNull();
    expect(groupOf(ahead)!.members).toHaveLength(4);
  });

  it('a squad given another order leaves the box; the rest march on', () => {
    const world = mk();
    const s = army(world);
    const all = Object.values(s);
    move(world, all, 140, 230);
    run(world, 15);
    const g = groupOf(s.spear)!;
    world.issue({ kind: 'stop', squadIds: [s.horse1.id] });
    run(world, 0.2);
    expect(groupOf(s.horse1)).toBeNull();
    expect(g.members).toHaveLength(5);
    expect(groupOf(s.spear)).toBe(g);
    // In melee the squad leaves too, and walks on alone to its own spot.
    s.sword.engaged = true;
    world.step(SIM_DT);
    expect(groupOf(s.sword)).toBeNull();
    expect(s.sword.order.kind).toBe('move');
    expect(s.sword.path.length).toBeGreaterThan(0);
    expect(g.members).toHaveLength(4);
  });

  it('an attack move keeps the box until contact, then each squad fights on its own', () => {
    const world = mk();
    const s = army(world);
    const all = Object.values(s);
    const foe = world.spawnSquad(1, 'en_billman', { x: 140, z: 210 }, Math.PI);
    world.issue({ kind: 'attackMove', squadIds: ids(all), target: { x: 140, z: 250 }, facing: null, frontage: null });
    world.step(SIM_DT);
    const g = groupOf(s.spear)!;
    expect(g.members).toHaveLength(6);
    for (const sq of all) expect(sq.order.kind === 'move' && sq.order.sweep !== undefined).toBe(true);
    const contact = run(world, 90, () => all.some((sq) => sq.order.kind === 'attack'));
    expect(contact).toBe(true);
    // The squad that met the enemy fights and left the box.
    for (const sq of all) {
      if (sq.order.kind === 'attack') {
        expect(sq.order.target).toBe(foe.id);
        expect(groupOf(sq)).toBeNull();
      }
    }
    // Soon the rest engage too.
    expect(run(world, 30, () => all.filter((sq) => sq.order.kind === 'attack').length >= 4)).toBe(true);
  });

  it('a lone squad far from the rest walks alone; the others still march as a box', () => {
    const world = mk();
    const a = world.spawnSquad(0, 'jp_sohei', { x: 100, z: 40 }, 0);
    const b = world.spawnSquad(0, 'jp_sohei', { x: 130, z: 40 }, 0);
    const far = world.spawnSquad(0, 'jp_sohei', { x: 280, z: 280 }, 0);
    move(world, [a, b, far], 120, 160);
    world.step(SIM_DT);
    expect(groupOf(a)).not.toBeNull();
    expect(groupOf(a)!.members).toHaveLength(2);
    expect(groupOf(far)).toBeNull();
    expect(far.order.kind).toBe('move');
  });

  it('an army march keeps its horse with its foot instead of running ahead', () => {
    const world = mk(5, 480);
    const foot = [0, 1, 2].map((i) => world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60 + i * 14, z: 60 }, Math.PI / 4));
    const horse = [0, 1].map((i) => world.spawnSquad(0, 'jp_mounted_samurai', { x: 60 + i * 30, z: 40 }, Math.PI / 4));
    world.issue({ kind: 'createArmy', player: 0, squadIds: ids([...foot, ...horse]) });
    world.step(SIM_DT);
    const a = world.armies[world.armies.length - 1]!;
    world.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'holdArea', x: 380, z: 380, r: 40 } });
    let ahead = 0;
    let t = 0;
    run(world, 200, () => {
      t += SIM_DT;
      const fz = foot.reduce((sum, q) => sum + q.anchor.x + q.anchor.z, 0) / foot.length;
      for (const h of horse) ahead = Math.max(ahead, (h.anchor.x + h.anchor.z - fz) / Math.SQRT2);
      return Math.hypot(foot[0]!.anchor.x - 380, foot[0]!.anchor.z - 380) < 50;
    });
    expect(Math.hypot(foot[0]!.anchor.x - 380, foot[0]!.anchor.z - 380)).toBeLessThan(50);
    // Horse runs twice as fast as foot: without the pace it would be legs ahead.
    expect(ahead).toBeLessThan(20);
  });

  it('is deterministic: two worlds with the same commands hash alike', () => {
    const play = (): World => {
      const world = mk(9);
      const s = army(world);
      const all = Object.values(s);
      move(world, all, 140, 230);
      run(world, 20);
      move(world, all, 60, 150, Math.PI / 2, 50);
      run(world, 20);
      return world;
    };
    expect(hashDiff(worldHash(play()), worldHash(play()))).toEqual([]);
  });
});
