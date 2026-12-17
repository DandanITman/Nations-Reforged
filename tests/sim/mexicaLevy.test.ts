import { describe, expect, it } from 'vitest';
import { getUnitType } from '../../src/data/units';
import { allowedOrder } from '../../src/multiplayer/orders';
import { applyReplica, createReplica } from '../../src/multiplayer/replica';
import { worldHash } from '../../src/save/hash';
import { Replay } from '../../src/save/replay';
import { boostAll, refreshPlayer } from '../../src/sim/economy/players';
import { civilTypeId } from '../../src/sim/economy/skirmish';
import { econOf } from '../../src/sim/economy/state';
import { enqueue } from '../../src/sim/economy/training';
import { assignJob, workOf } from '../../src/sim/economy/work';
import { levyPreview } from '../../src/sim/nations/levy';
import { vanish } from '../../src/sim/objectives/util';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addBuilding, addCity, flat, FORT_PLAYERS, rich } from './fortsHelpers';

function setup() {
  const w = new World(flat(), { seed: 9, players: [
    { ...FORT_PLAYERS[0]!, nation: 'mexica' }, { ...FORT_PLAYERS[1]!, isHuman: true },
  ] });
  const ps = w.player(0);
  ps.age = 4;
  ps.governor = w.player(1).governor = 'off';
  const home = addCity(w, 0, 100, 100, 0, false), away = addCity(w, 0, 300, 300, 0, false);
  const enemy = addCity(w, 1, 100, 300, 0, false);
  const hall = w.getBuilding(home.townHall)!, other = w.getBuilding(away.townHall)!;
  const farm = addBuilding(w, 'farm', 0, home.id, 120, 100);
  const remote = addBuilding(w, 'farm', 0, away.id, 320, 300);
  const type = civilTypeId('mexica', 'citizen');
  function staff(b: Building) {
    const citizen = w.spawnSquad(b.owner, civilTypeId(w.players[b.owner]!.nation, 'citizen'), b, 0);
    assignJob(w, econOf(w), citizen, b, 'gather');
    return citizen;
  }
  const order = (eligible: number, building = hall.id) => ({ kind: 'mexicaLevy', player: 0, building, eligible } as const);
  refreshPlayer(w, 0);
  rich(w, 0);
  return { w, hall, other, ps, farm, remote, enemy, type, staff, order };
}

describe('Mexica Final Levy', () => {
  it('pairs workers at their fields, pools single farmers across cities and leaves the odd worker in place', () => {
    const { w, hall, other, ps, farm, remote, enemy, type, staff, order } = setup();
    const third = addBuilding(w, 'farm', 0, hall.city, 100, 120);
    const spare = addBuilding(w, 'farm', 0, other.city, 300, 320);
    const first = staff(farm), second = staff(remote), thirdWorker = staff(farm), fourth = staff(third);
    const odd = staff(spare);
    const idle = w.spawnSquad(0, type, hall, 0);
    const miner = staff(addBuilding(w, 'mine', 0, hall.city, 80, 100));
    const sheltered = staff(addBuilding(w, 'farm', 0, other.city, 280, 300));
    sheltered.garrison = other.id;
    const foreign = staff(addBuilding(w, 'farm', 1, enemy.id, 120, 300));
    first.jobQueue.push(spare.id);
    const preview = levyPreview(w, other);
    expect(preview).toMatchObject({ eligible: 5, farmers: 4, squads: 2, soldiers: 24, unitName: 'Royal Eagle Warriors', used: false, reason: '' });
    w.issue(order(5, other.id));
    w.step();
    expect(ps.stats).toMatchObject({ trained: 2, lost: 0 });
    for (const s of [first, second, thirdWorker, fourth]) {
      expect(w.getSquad(s.id)).toBeUndefined();
      expect(s.job).toBeNull();
      expect(s.jobQueue).toEqual([]);
    }
    for (const b of [farm, remote, third]) {
      expect(b.workers).toEqual([]);
      expect(workOf(econOf(w), b).holder.every(id => id === -1)).toBe(true);
    }
    for (const s of [idle, miner, sheltered, foreign, odd]) expect(w.getSquad(s.id)).toBe(s);
    expect(spare.workers).toEqual([odd.id]);
    const troops = w.squads.filter(s => s.levyPop);
    expect(troops.map(s => s.anchor)).toEqual([farm, remote].map(({ x, z }) => ({ x, z })));
    for (const s of troops) {
      expect(s.type).toMatchObject({ id: preview.typeId, line: 'shock', nation: 'mexica', age: 4 });
      expect(s.soldiers).toHaveLength(s.type.squadSize);
    }
    staff(farm);
    expect(levyPreview(w, hall).used).toBe(true);
    w.issue(order(2));
    w.step();
    expect(w.squads.filter(s => s.levyPop)).toHaveLength(2);
    expect(farm.workers).toHaveLength(1);
  });

  it('works at the population cap, retains paid queues and only frees the two slots when the squad dies', () => {
    const { w, hall, ps, farm, type, staff, order } = setup();
    staff(farm);
    staff(farm);
    while (w.squads.length < ps.popCap) w.spawnSquad(0, type, { x: 180, z: 150 }, 0);
    w.step();
    expect(ps.pop).toBe(ps.popCap);
    enqueue(w, econOf(w), hall, getUnitType(type));
    const queued = hall.queue[0]!;
    queued.progress = queued.time;
    const stock = { ...ps.resources };
    w.issue(order(2));
    w.step();
    const levy = w.squads.find(s => s.levyPop)!;
    expect(levy.levyPop).toBe(2);
    boostAll(w, 0);
    w.step();
    expect(ps.pop).toBe(ps.popCap);
    expect(hall.queue).toEqual([queued]);
    expect(ps.resources).toEqual(stock);
    vanish(levy);
    w.step();
    expect(hall.queue).toHaveLength(0);
    expect(ps.pop).toBe(ps.popCap - 1);
  });

  it('refuses unavailable halls, rivals, early use and stale counts even if only the unpaired count changed', () => {
    const { w, hall, ps, farm, remote, enemy, staff, order } = setup();
    staff(farm);
    staff(farm);
    ps.age = 3;
    expect(levyPreview(w, hall).reason).toContain('Gunpowder');
    w.issue(order(2));
    w.step();
    ps.age = 8;
    hall.state = 'site';
    w.issue(order(2));
    w.issue(order(2, farm.id));
    w.issue(order(2, enemy.townHall));
    w.step();
    hall.state = 'done';
    staff(remote);
    expect(levyPreview(w, w.getBuilding(enemy.townHall)!).reason).toContain('Mexica');
    w.issue(order(2));
    w.step();
    expect(ps.levyUsed).toBeFalsy();
    expect(levyPreview(w, hall)).toMatchObject({ eligible: 3, squads: 1, reason: '' });
  });

  it('validates network orders, replicates the cost and spent flag and reconstructs both on replay', () => {
    function start() {
      const t = setup();
      t.staff(t.farm);
      t.staff(t.remote);
      t.w.recorder = [];
      return t;
    }
    const { w, order, hall } = start();
    const cmd = order(2);
    expect(allowedOrder(w, 0, cmd)).toBe(true);
    expect(allowedOrder(w, 1, cmd)).toBe(false);
    for (const n of [1, 2.5, NaN, Infinity]) expect(allowedOrder(w, 0, order(n))).toBe(false);
    const guest = setup().w;
    const encoder = createReplica(w, 0);
    applyReplica(guest, encoder.capture(true), 0);
    expect(levyPreview(guest, guest.getBuilding(hall.id)!)).toEqual(levyPreview(w, hall));
    w.issue(cmd);
    w.step();
    applyReplica(guest, encoder.capture(false), 0);
    expect(guest.player(0).levyUsed).toBe(true);
    expect(guest.squads.map(s => s.levyPop)).toEqual([2]);
    const loaded = start().w;
    const replay = new Replay(loaded, { tick: w.tick, log: w.recorder! });
    replay.runAll();
    replay.finish();
    expect(worldHash(loaded)).toEqual(worldHash(w));
    expect(loaded.player(0).levyUsed).toBe(true);
    expect(loaded.squads[0]!.levyPop).toBe(2);
    delete loaded.player(0).levyUsed;
    expect(worldHash(loaded)).not.toEqual(worldHash(w));
    loaded.player(0).levyUsed = true;
    delete loaded.squads[0]!.levyPop;
    expect(worldHash(loaded)).not.toEqual(worldHash(w));
  });
});
