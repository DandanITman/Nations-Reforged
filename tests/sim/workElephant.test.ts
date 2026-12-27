// The Khmer start's old work elephant (sim/nations/workElephant.ts): it hauls logs by itself, heeds its owner,
// keeps away from enemies, and a replay gives the same day again.

import { describe, expect, it } from 'vitest';
import { PLAYER_COLORS } from '../../src/data/players';
import { createMatch } from '../../src/game/match';
import { applyReplica, createReplica } from '../../src/multiplayer/replica';
import { worldHash } from '../../src/save/hash';
import { checkPlacementOffFields } from '../../src/sim/cities';
import { placeBuilding } from '../../src/sim/economy/construction';
import { foundCity } from '../../src/sim/economy/growth';
import { econOf } from '../../src/sim/economy/state';
import { projectProblem, projectsFor } from '../../src/sim/nations/projects';
import { standingNear, treesOf } from '../../src/sim/economy/trees';
import { WORK_ELEPHANT } from '../../src/sim/nations/workElephant';
import { razeBuilding } from '../../src/sim/structures';
import type { Haul, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';

/** Humans only: nobody acts unless the test says so. */
const start = (): World => createMatch({
  seed: 5, mode: 'skirmish', debug: false,
  players: (['khmer', 'rome'] as const).map((nation, id) => ({ id, name: 'P' + id, nation, color: PLAYER_COLORS[id]!, isHuman: true })),
}).world;
const elephantOf = (w: World): Squad => w.squads.find((s) => s.hauls)!;
const hallOf = (w: World) => w.getBuilding(w.getCity(w.player(0).capital)!.townHall)!;
const run = (w: World, seconds: number) => { for (let i = 0; i < seconds * 20; i++) w.step(); };
const until = (w: World, done: () => boolean, seconds = 90) => {
  for (let i = 0; i < seconds * 20 && !done(); i++) w.step();
  expect(done()).toBe(true);
};
const reaches = (w: World, phase: Haul['phase'], seconds?: number) => until(w, () => elephantOf(w).haul?.phase === phase, seconds);
const move = (w: World, target: { x: number; z: number }) => w.issue({ kind: 'move', squadIds: [elephantOf(w).id], target, facing: null, frontage: null });

/** A finished woodcutter's lodge in the thickest wood in reach of the hall. */
function lodge(w: World, from = 30, notNear?: { x: number; z: number }) {
  const hall = hallOf(w);
  const spots = Array.from({ length: 72 }, (_, i) => ({ x: hall.x + Math.sin(i / 4) * (from + i / 2), z: hall.z + Math.cos(i / 4) * (from + i / 2) }));
  const woods = (p: { x: number; z: number }) => (checkPlacementOffFields(w, 0, 'woodcutter', p.x, p.z, 0).ok && !(notNear && Math.hypot(p.x - notNear.x, p.z - notNear.z) < 45) ? standingNear(w, p.x, p.z, 25) : 0);
  const at = spots.reduce((a, b) => (woods(b) > woods(a) ? b : a));
  return placeBuilding(w, 0, 'woodcutter', at.x, at.z, 0, hall.city, true);
}

describe('the old work elephant', () => {
  it('takes a log out of a real tree, carries it to the hall and is paid there', () => {
    const w = start();
    const before = w.player(0).resources.timber;
    reaches(w, 'lift');
    const h = elephantOf(w).haul!;
    const ts = treesOf(w);
    const held = ts.wood[h.tree]!;
    const { tree } = h;
    until(w, () => h.load > 0, 5);
    expect(ts.wood[tree]).toBeCloseTo(held - WORK_ELEPHANT.log);
    // Nothing is paid for a log on its way.
    reaches(w, 'lay');
    expect(w.player(0).resources.timber).toBe(before);
    const seq = w.events.lastSeq;
    reaches(w, 'rest', 5);
    expect(w.player(0).resources.timber).toBe(before + WORK_ELEPHANT.log);
    const paid: unknown[] = [];
    w.events.forEachSince(seq, (e) => { if (e.kind === 'delivered') paid.push([e.owner, e.res, e.amount]); });
    expect(paid).toEqual([[0, 'timber', WORK_ELEPHANT.log]]);
    expect(h.piles).toMatchObject([{ drop: hallOf(w).id, logs: 1 }]);
    // And off again.
    reaches(w, 'toTree', 5);
  });

  it('works for a woodcutter in reach, and for the hall again when that is lost', () => {
    const w = start();
    const b = lodge(w);
    run(w, 1);
    const h = () => elephantOf(w).haul!;
    until(w, () => h().piles.some((p) => p.drop === b.id && p.logs > 0), 120);
    razeBuilding(w, b);
    until(w, () => h().piles.some((p) => p.drop === hallOf(w).id && p.logs > 0), 150);
  });

  it('goes where its owner sends it, stands there a while and goes back to work', () => {
    const w = start();
    reaches(w, 'toTree');
    const sq = elephantOf(w);
    const hall = hallOf(w);
    // Open ground, no wood and no lodge near.
    let at = { x: hall.x, z: hall.z };
    for (let a = 0; a < 6.3 && standingNear(w, at.x, at.z, 20) + (at.x === hall.x ? 1 : 0) > 0; a += 0.3) at = { x: hall.x + Math.sin(a) * 26, z: hall.z + Math.cos(a) * 26 };
    move(w, at);
    run(w, 1);
    expect(sq.haul!.phase).toBe('told');
    until(w, () => !sq.moving, 60);
    expect(Math.hypot(sq.anchor.x - at.x, sq.anchor.z - at.z)).toBeLessThan(5);
    run(w, WORK_ELEPHANT.patience - 5);
    expect(sq.haul!.phase).toBe('told');
    expect(sq.moving).toBe(false);
    run(w, 7);
    expect(sq.haul!.phase).not.toBe('told');
    w.issue({ kind: 'stop', squadIds: [sq.id] });
    run(w, 3);
    expect(sq.moving).toBe(false);
    expect(sq.haul!.phase).toBe('told');
  });

  it('stays with the lodge it is sent to', () => {
    const w = start();
    const far = lodge(w, 60);
    lodge(w, 30, far);
    move(w, { x: far.x, z: far.z });
    run(w, 1);
    expect(elephantOf(w).haul!.post).toBe(far.id);
    until(w, () => elephantOf(w).haul!.piles.some((p) => p.drop === far.id && p.logs > 1), 220);
  });

  it('goes home when enemies come and works again when they are gone', () => {
    const w = start();
    reaches(w, 'toTree');
    run(w, 6);
    const sq = elephantOf(w);
    const foe = w.spawnSquad(1, 'ro_hastatus', { x: sq.anchor.x + 20, z: sq.anchor.z }, 0);
    run(w, 3);
    expect(sq.haul!.phase).toBe('fled');
    foe.destroyed = true;
    for (const s of foe.soldiers) s.alive = false;
    run(w, 8);
    expect(sq.haul!.phase).not.toBe('fled');
  });

  it('carries grain from a farm it is sent to, and logs again when sent to a lodge', () => {
    const w = start();
    const hall = hallOf(w);
    const slot = w.getCity(hall.city)!.farmSlots.find((s) => s.building === -1)!;
    const farm = placeBuilding(w, 0, 'farm', slot.x, slot.z, slot.rot, hall.city, true);
    const b = lodge(w);
    const before = w.player(0).resources.food;
    w.issue({ kind: 'work', player: 0, squadIds: [elephantOf(w).id], building: farm.id });
    until(w, () => elephantOf(w).haul?.piles.some((p) => p.grain && p.logs > 0) === true, 120);
    expect(w.player(0).resources.food).toBeGreaterThanOrEqual(before + WORK_ELEPHANT.sheaf);
    w.issue({ kind: 'work', player: 0, squadIds: [elephantOf(w).id], building: b.id });
    until(w, () => elephantOf(w).haul!.piles.some((p) => p.drop === b.id && !p.grain && p.logs > 0), 150);
  });

  it('takes the field it is told to walk onto', () => {
    const w = start();
    const hall = hallOf(w);
    const slot = w.getCity(hall.city)!.farmSlots.find((s) => s.building === -1)!;
    const farm = placeBuilding(w, 0, 'farm', slot.x, slot.z, slot.rot, hall.city, true);
    move(w, { x: farm.x, z: farm.z });
    until(w, () => elephantOf(w).haul?.grain === true && elephantOf(w).haul!.load > 0, 120);
  });

  it('comes with every Khmer city, and the Town Hall raises another when it is lost', () => {
    const w = start();
    run(w, 1);
    const own = () => w.squads.filter((s) => s.hauls && !s.destroyed);
    expect(own().map((s) => s.home)).toEqual([w.player(0).capital]);
    const hall = hallOf(w);
    const spots = Array.from({ length: 400 }, (_, i) => ({ x: hall.x + Math.sin(i / 7) * (90 + i / 4), z: hall.z + Math.cos(i / 7) * (90 + i / 4) }));
    const at = spots.find((p) => checkPlacementOffFields(w, 0, 'town_hall', p.x, p.z, 0).ok)!;
    const second = foundCity(w, econOf(w), placeBuilding(w, 0, 'town_hall', at.x, at.z, 0, -1, true));
    // Nothing to buy in the moment before the free one comes.
    Object.assign(w.player(0).resources, { food: 500, timber: 500 });
    const newHall = w.getBuilding(second.townHall)!;
    expect(projectProblem(w, newHall, projectsFor(w, newHall)[0]!)).toBe('This city has its work elephant');
    run(w, 1);
    expect(own().map((s) => s.home)).toEqual([w.player(0).capital, second.id]);
    // One per city: none to buy while it lives.
    const project = projectsFor(w, hall)[0]!;
    Object.assign(w.player(0).resources, { food: 500, timber: 500 });
    expect(projectProblem(w, hall, project)).toBe('This city has its work elephant');
    const lost = own()[0]!;
    lost.destroyed = true;
    for (const s of lost.soldiers) s.alive = false;
    run(w, 2);
    expect(own()).toHaveLength(1);
    w.issue({ kind: 'districtProject', player: 0, building: hall.id, project: project.id });
    until(w, () => own().length === 2, project.buildTime! + 5);
  });

  it('gives the same day for the same orders (saves replay them)', () => {
    const day = () => {
      const w = start();
      run(w, 40);
      const { x, z } = hallOf(w);
      move(w, { x: x + 24, z: z + 10 });
      run(w, 80);
      return { hash: worldHash(w).all, haul: elephantOf(w).haul };
    };
    const a = day();
    expect(a.haul!.piles.length).toBeGreaterThan(0);
    expect(day()).toEqual(a);
  });

  it('shows an online guest the log in the trunk', () => {
    const host = start();
    const guest = start();
    const seat = createReplica(host, 0);
    until(host, () => (elephantOf(host).haul?.load ?? 0) > 0);
    applyReplica(guest, seat.capture(true), 0);
    expect(elephantOf(guest).haul).toEqual(elephantOf(host).haul);
  });
});
