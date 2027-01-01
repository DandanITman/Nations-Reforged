import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../src/data/maps';
import { createMatch } from '../src/game/match';
import { setupSkirmish } from '../src/game/skirmish';
import { applyReplica, createReplica, replicaAlpha } from '../src/multiplayer/replica';
import { burnLevel } from '../src/render/effects/burning';
import { worldHash } from '../src/save/hash';
import { setMantlets, hasMantlets, dropMantlets } from '../src/sim/combat/siegeCover';
import { siegeOf, siegeStateOf } from '../src/sim/combat/siegeState';
import { addFire, buildingFire, douseFire } from '../src/sim/combat/torches';
import { civOf, econOf } from '../src/sim/economy/state';
import { heroBuffOf, standsHigh } from '../src/sim/heroes/buffs';
import { fellTree, plantTrees, TREE_SAPLING, TREE_STANDING, TREE_STUMP, treesOf } from '../src/sim/economy/trees';
import { addSmoke, smokeClouds } from '../src/sim/nations/smoke';
import { CURRENT_MAP_GENERATION } from '../src/sim/map/types';
import { World } from '../src/sim/World';
import { addBuilding } from './sim/fortsHelpers';
import { flatMap, PLAYERS } from './sim/helpers';

const players = PLAYERS.map(p => ({ ...p, isHuman: true }));
function small(team = false) {
  const world = new World(flatMap(400), { seed: 1337, players: players.map(p => team ? { ...p, team: 1 } : p) });
  setupSkirmish(world);
  return world;
}
function advance(world: World, n: number): void {
  for (let t = 0; t < n; t++) world.step();
}

describe('multiplayer host snapshots', () => {
  it('can join a host without the grove or building fire tables', () => {
    const host = small(), guest = small();
    const encoder = createReplica(host, 1);
    for (const full of [true, false]) {
      advance(host, 4);
      const frame = JSON.parse(encoder.capture(full));
      delete frame.rows.plantings;
      delete frame.rows.fires;
      applyReplica(guest, JSON.stringify(frame), 1);
      expect(guest.tick).toBe(host.tick);
      expect(guest.map.trees.length).toBe(host.map.trees.length);
    }
  });

  it('shows actual fire and dousing on a guest without updating fires behind fog', () => {
    const host = small(), guest = small();
    const encoder = createReplica(host, 1);
    const enemy = addBuilding(host, 'house', 0, -1, 51, 59);
    const own = host.buildings.find(b => b.owner === 1)!;
    advance(host, 4);
    addFire(host, enemy, 0.9, 1);
    addFire(host, own, 0.25, 0);
    const first = encoder.capture(true);
    expect(JSON.parse(first).rows.fires).toEqual([[own.id, 0.25]]);
    applyReplica(guest, first, 1);
    expect(buildingFire(guest, guest.getBuilding(own.id)!)).toBe(0.25);
    host.vision.reveal(1, enemy.x, enemy.z, 25, 1);
    advance(host, 6);
    applyReplica(guest, encoder.capture(false), 1);
    const seen = guest.getBuilding(enemy.id)!;
    expect(buildingFire(guest, seen)).toBe(0.9);
    expect(burnLevel(guest, seen)).toBe(burnLevel(host, enemy));
    enemy.integrity = enemy.maxIntegrity * 0.25;
    enemy.hitAt = host.time;
    douseFire(host, enemy, 2);
    advance(host, 1);
    applyReplica(guest, encoder.capture(false), 1);
    expect(burnLevel(guest, seen)).toBe(0);
    addFire(host, enemy, 1, 1);
    advance(host, 2);
    applyReplica(guest, encoder.capture(true), 1);
    expect(buildingFire(guest, seen)).toBe(1);
    advance(host, 30);
    expect(host.vision.buildingInSight(1, enemy)).toBe(false);
    expect(buildingFire(host, enemy)).toBe(1);
    const hidden = encoder.capture(false);
    expect(JSON.parse(hidden).rows.fires.some(([id]: number[]) => id === enemy.id)).toBe(false);
    applyReplica(guest, hidden, 1);
    expect(guest.getBuilding(enemy.id)).toBe(seen);
    expect(buildingFire(guest, seen)).toBe(0);
  });

  it('appends groves in discovery order and keeps tree jobs, stages and nav cells in sync', () => {
    const host = small(), guest = small();
    const encoder = createReplica(host, 1);
    advance(host, 4);
    applyReplica(guest, encoder.capture(true), 1);
    const first = host.map.trees.length;
    const hidden = { x: 51, z: 59, scale: 1.23456789, rot: 0, kind: 1, planter: 0 } as const;
    const own = { ...hidden, x: 343, z: 347, scale: 1, planter: 1 };
    expect(host.vision.visible(1, hidden.x, hidden.z)).toBe(false);
    expect(host.vision.visible(1, own.x, own.z)).toBe(false);
    plantTrees(host, [hidden], 35);
    plantTrees(host, [own], 1);
    advance(host, 1);
    encoder.capture(false); // Lost update.
    advance(host, 1);
    const worker = host.squads.find(s => s.owner === 1 && s.type.role === 'citizen')!;
    worker.job = { kind: 'gather', building: host.buildings.find(b => b.owner === 1)!.id };
    civOf(econOf(host), worker).tree = first + 1;
    const update = encoder.capture(false);
    expect(update).not.toContain('1.23456789');
    applyReplica(guest, update, 1);
    const ts = treesOf(guest);
    expect(guest.map.trees.slice(first)).toEqual([own]);
    expect(civOf(econOf(guest), guest.getSquad(worker.id)!).tree).toBe(first);
    expect(ts.stage[first]).toBe(TREE_SAPLING);
    expect(ts.due[first]).toBe(treesOf(host).due[first + 1]);
    expect(guest.map.nav.isWalkable(own.x, own.z)).toBe(false);
    expect(guest.map.nav.isWalkable(hidden.x, hidden.z)).toBe(true);

    advance(host, 40);
    host.vision.reveal(1, hidden.x, hidden.z, 25, 1);
    advance(host, 6);
    applyReplica(guest, encoder.capture(false), 1);
    expect(guest.map.trees.slice(first)).toEqual([own, hidden]);
    expect(ts.stage[first]).toBe(TREE_STANDING);
    expect(ts.stage[first + 1]).toBe(TREE_SAPLING);
    expect(guest.map.nav.isWalkable(hidden.x, hidden.z)).toBe(false);
    fellTree(host, treesOf(host), first + 1);
    advance(host, 1);
    applyReplica(guest, encoder.capture(false), 1);
    expect(ts.stage[first]).toBe(TREE_STUMP);
    expect(guest.map.nav.isWalkable(own.x, own.z)).toBe(true);

    advance(host, 30);
    expect(host.vision.visible(1, hidden.x, hidden.z)).toBe(false);
    const reconnect = createReplica(host, 1).capture(true);
    applyReplica(guest, reconnect, 1);
    expect(guest.map.trees.slice(first)).toEqual([own, hidden]);
    const fresh = small();
    applyReplica(fresh, reconnect, 1);
    expect(fresh.map.trees.slice(first)).toEqual([own, hidden]);
    expect(treesOf(fresh).stage.slice(first)).toEqual(ts.stage.slice(first));
    expect(fresh.map.nav.isWalkable(own.x, own.z)).toBe(true);
    expect(fresh.map.nav.isWalkable(hidden.x, hidden.z)).toBe(false);
  });

  it('tells a guest that his own squad needs no slope for Rolling Stones, and nothing about an enemy squad', () => {
    const host = small(), guest = small();
    const encoder = createReplica(host, 1);
    advance(host, 4);
    const own = host.squads.find(s => s.owner === 1)!;
    for (const sq of host.squads) heroBuffOf(sq).highUntil = host.time + 10;
    applyReplica(guest, encoder.capture(true), 1);
    expect(standsHigh(guest.getSquad(own.id)!, guest.time)).toBe(true);
    expect(standsHigh(guest.getSquad(own.id)!, guest.time + 11)).toBe(false);
    for (const sq of guest.squads) if (sq.owner === 0) expect(standsHigh(sq, guest.time)).toBe(false);
  });

  it('keeps siege animations on their host targets and clears them when the order ends', () => {
    const host = small(), guest = small();
    const encoder = createReplica(host, 1);
    advance(host, 4);
    const squad = host.squads.find(s => s.owner === 1)!;
    const building = host.buildings.find(b => b.owner === 1)!;
    const point = { x: building.x, z: building.z };
    addSmoke(host, 1, point.x, point.z);
    setMantlets(host, squad, point.x, point.z);
    const opening = { building, owner: 1, count: 1, gateCells: new Int32Array(), freed: new Int32Array() };
    siegeOf(squad).ladder = { squad, building, owner: 1, opening, fx: point.x, fz: point.z };
    applyReplica(guest, encoder.capture(true), 1);
    const remote = guest.getSquad(squad.id)!;
    expect(hasMantlets(guest, remote)).toBe(true);
    expect(smokeClouds(guest)).toHaveLength(1);
    expect(siegeOf(remote).ladder?.building).toBe(guest.getBuilding(building.id));
    expect(siegeStateOf(guest).ladders[0]?.squad).toBe(remote);
    dropMantlets(host, squad);
    siegeOf(squad).ladder = null;
    advance(host, 1);
    applyReplica(guest, encoder.capture(false), 1);
    expect(hasMantlets(guest, remote)).toBe(false);
    expect(siegeOf(remote).ladder).toBeNull();
    expect(siegeStateOf(guest).ladders).toHaveLength(0);
  });

  it('does not affect host AI or command replay in a 2v2 co-op game', () => {
    const game = () => createMatch({
      mode: 'skirmish', seed: 4242, debug: false, mapGeneration: CURRENT_MAP_GENERATION,
      rules: { ...DEFAULT_RULES, size: 'small', map: 'goldenBasin' },
      players: [
        ...players.map(p => ({ ...p, team: 1 })),
        ...players.map(p => ({ ...p, team: 2, id: p.id + 2, isHuman: false, difficulty: 'normal' as const })),
      ],
    }).world;
    const host = game(), control = game(), guest = game();
    const encoder = createReplica(host, 1);
    for (let i = 0; i < 12; i++) {
      advance(host, 20);
      applyReplica(guest, encoder.capture(i % 4 === 0), 1);
    }
    advance(control, host.tick);
    expect(worldHash(host)).toEqual(worldHash(control));
    expect(host.recorder).toEqual(control.recorder);
    expect(guest.player(1)).toEqual(host.player(1));
    expect(guest.squads.map(s => s.id)).toEqual(host.squads.filter(s => host.vision.squadVisible(1, s)).map(s => s.id));
  }, 15000);

  it('installs a fog-filtered view, keeps object identities and never sends enemy commands or economy', () => {
    const host = small(), guest = small();
    host.player(0).resources.food = 578123;
    host.player(1).resources.food = 1201;
    const hostScout = host.squads.find(s => s.owner === 0 && s.type.role === 'scout')!;
    const hall = host.buildings.find(b => b.owner === 0)!;
    const own = guest.squads.find(s => s.owner === 1)!;
    const ownHall = guest.buildings.find(b => b.owner === 1)!;
    const encoder = createReplica(host, 1);
    advance(host, 4);
    const first = encoder.capture(true);
    expect(first).not.toContain('578123');
    applyReplica(guest, first, 1);
    expect(guest.getSquad(own.id)).toBe(own);
    expect(guest.soldier(own.soldiers[0].id)).toBe(own.soldiers[0]);
    expect(guest.getBuilding(ownHall.id)).toBe(ownHall);
    expect(guest.getSquad(hostScout.id)).toBeUndefined();
    expect(guest.getBuilding(hall.id)).toBeUndefined();
    expect(guest.player(1).resources).toEqual(host.player(1).resources);
    expect(guest.vision.exploredGrid(1)).toEqual(host.vision.exploredGrid(1));
    host.vision.reveal(1, hall.x, hall.z, 70, 0.8);
    advance(host, 8);
    hostScout.path.push({ x: 10.3216789, z: 10 });
    hall.research = { id: 'secret', progress: 0, time: 1, paid: {} };
    hall.project = { id: 'sow', progress: 1, time: 30 };
    hall.council = { wardens: [121], due: 75 };
    hall.plantReadyAt = 21;
    const reveal = encoder.capture(false);
    expect(reveal).not.toContain('10.3216789');
    expect(reveal).not.toContain('secret');
    applyReplica(guest, reveal, 1);
    expect(guest.getSquad(hostScout.id)?.path).toEqual([]);
    expect(guest.getBuilding(hall.id)?.research).toBeNull();
    expect(guest.getBuilding(hall.id)?.project).toBeUndefined();
    expect(guest.getBuilding(hall.id)?.council).toBeUndefined();
    expect(guest.getBuilding(hall.id)?.plantReadyAt).toBeUndefined();
    hall.research = null;
    advance(host, 40);
    hall.integrity -= 12;
    applyReplica(guest, encoder.capture(true), 1);
    expect(guest.getSquad(hostScout.id)).toBeUndefined();
    expect(guest.soldier(hostScout.soldiers[0].id)).toBeUndefined();
    expect(guest.getBuilding(hall.id)?.integrity).not.toEqual(hall.integrity);
    expect(guest.vision.buildingSeen(1, guest.getBuilding(hall.id)!)).toBe(true);
  });

  it('recovers through dropped and reordered frames, including returning to baseline values', () => {
    const host = small(), guest = small();
    const encoder = createReplica(host, 1);
    advance(host, 1);
    const first = encoder.capture(true);
    applyReplica(guest, first, 1);
    const focus = host.player(1).governor;
    host.player(1).governor = 'off';
    advance(host, 2);
    const late = encoder.capture(false);
    advance(host, 2);
    const now = encoder.capture(false);
    expect(now.length).toBeLessThan(first.length);
    applyReplica(guest, now, 1);
    expect(guest.player(1).governor).toEqual('off');
    host.player(1).governor = focus;
    advance(host, 2);
    applyReplica(guest, encoder.capture(false), 1);
    applyReplica(guest, late, 1);
    applyReplica(guest, first, 1);
    expect(guest.player(1).governor).toEqual(focus);
    expect(guest.tick).toBe(host.tick);
    advance(host, 2);
    encoder.capture(true);
    advance(host, 2);
    applyReplica(guest, encoder.capture(false), 1);
    expect(guest.tick).toBeLessThan(host.tick);
    applyReplica(guest, encoder.capture(true), 1);
    expect(guest.tick).toBe(host.tick);
    expect(replicaAlpha(guest)).toBeGreaterThanOrEqual(0);
    expect(replicaAlpha(guest)).toBeLessThanOrEqual(1);
  });

  it('supports allies, production, repeated events, entity removal and terminal state', () => {
    const host = small(true), guest = small(true);
    const encoder = createReplica(host, 1);
    advance(host, 3);
    const hall = host.buildings.find(b => b.owner === 1)!;
    const ally = host.squads.find(s => s.owner === 0)!;
    const original = guest.getBuilding(hall.id);
    applyReplica(guest, encoder.capture(true), 1);
    expect(guest.vision.squadVisible(1, guest.getSquad(ally.id)!)).toBe(true);
    host.events.push({ kind: 'refused', owner: 1, reason: 'Connection test' }, host.tick);
    host.events.push({ kind: 'refused', owner: 0, reason: 'Do not share' }, host.tick);
    host.issue({ kind: 'train', player: 1, building: hall.id, typeId: 'en_citizen', count: 1 });
    advance(host, 2);
    applyReplica(guest, encoder.capture(false), 1);
    expect(guest.getBuilding(hall.id)).toBe(original);
    expect(guest.getBuilding(hall.id)?.queue).toEqual(hall.queue);
    expect(hall.queue.length).toBeGreaterThan(0);
    host.removeBuilding(hall.id);
    const frame = encoder.capture(true);
    expect(frame).not.toContain('Do not share');
    applyReplica(guest, frame, 1);
    expect(guest.getBuilding(hall.id)).toBeUndefined();
    let count = 0;
    guest.events.forEachSince(0, e => { if (e.kind === 'refused' && e.reason === 'Connection test') count++; });
    expect(count).toBe(1);
    host.outcome = { winner: 1, time: host.time };
    applyReplica(guest, encoder.capture(true), 1);
    expect(guest.outcome).toEqual(host.outcome);
  });

  it('follows the host scout on Golden Basin 1337 with no local pathfinding or simulation', () => {
    const game = () => createMatch({
      mode: 'skirmish', seed: 1337, debug: false, players, mapGeneration: CURRENT_MAP_GENERATION,
      rules: { ...DEFAULT_RULES, size: 'small', map: 'goldenBasin' },
    }).world;
    const host = game(), guest = game();
    const encoder = createReplica(host, 1);
    const scout = host.squads.find(s => s.owner === 1 && s.type.role === 'scout')!;
    const pos = { ...scout.anchor };
    host.issue({ kind: 'move', squadIds: [scout.id], target: { x: 260, z: 260 }, facing: null, frontage: null });
    for (let i = 0; i < 15; i++) {
      advance(host, 4);
      const update = encoder.capture(i % 10 === 0);
      if (i % 4 === 1) continue;
      applyReplica(guest, update, 1);
      expect(guest.getSquad(scout.id)?.anchor).toEqual(scout.anchor);
      expect(guest.soldier(scout.soldiers[0].id)?.pos.x).toBeCloseTo(scout.soldiers[0].pos.x, 1);
    }
    expect(guest.tick).toBe(host.tick);
    expect(guest.getSquad(scout.id)?.anchor).not.toEqual(pos);
  });
});
