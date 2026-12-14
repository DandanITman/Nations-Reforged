// Auto Scout for single scouts (docs/TECH.md section 32, scouts): off until the player switches it on;
// then the scout explores on its own, runs from enemy soldiers, keeps out of a seen Town Hall's reach,
// explores ruins it finds (giving up quietly on ones it cannot reach), checks old ground once all is
// explored, and stops on any direct order. Same seed and commands give the same world.

import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../../src/data/maps';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { worldHash } from '../../src/save/hash';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import type { MapSite } from '../../src/sim/map/types';
import { setupObjectives } from '../../src/sim/objectives';
import type { Command, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { jobLabel } from '../../src/ui/squadStatus';
import { addCity } from './fortsHelpers';
import { flatMap, PLAYERS } from './helpers';

function world(size = 480, seed = 3): World {
  return new World(flatMap(size), { players: PLAYERS, seed });
}

function run(w: World, seconds: number, each?: () => void): SimEvent[] {
  const log: SimEvent[] = [];
  let seq = w.events.lastSeq;
  for (let t = 0; t < Math.round(seconds * 20); t++) {
    w.step();
    seq = w.events.forEachSince(seq, (e) => {
      log.push(e);
    });
    each?.();
  }
  return log;
}

function exploredCells(w: World, p: number): number {
  const g = w.vision.exploredGrid(p)!;
  let n = 0;
  for (let i = 0; i < g.length; i++) if (g[i] !== 0) n++;
  return n;
}

const on = (w: World, sq: Squad, v = true): void => {
  w.issue({ kind: 'setAutoScout', squadIds: [sq.id], on: v });
  w.step();
};

const refusals = (log: SimEvent[], owner: number): string[] =>
  log.filter((e): e is Extract<SimEvent, { kind: 'refused' }> => e.kind === 'refused' && e.owner === owner).map((e) => e.reason);

const d = (sq: Squad, x: number, z: number): number => Math.hypot(sq.anchor.x - x, sq.anchor.z - z);

describe('Auto Scout', () => {
  it('is off for a new scout and does nothing until switched on', () => {
    const w = world();
    const scout = w.spawnSquad(0, 'jp_scout', { x: 40, z: 40 }, 0);
    expect(scout.autoScout).toBe(false);
    run(w, 5);
    expect(d(scout, 40, 40)).toBeLessThan(2);
  });

  it('explores on its own once on', () => {
    const w = world();
    const scout = w.spawnSquad(0, 'jp_scout', { x: 40, z: 40 }, 0);
    on(w, scout);
    expect(scout.autoScout).toBe(true);
    run(w, 1);
    const first = exploredCells(w, 0);
    let far = 0;
    run(w, 120, () => {
      far = Math.max(far, d(scout, 40, 40));
    });
    expect(exploredCells(w, 0)).toBeGreaterThan(first * 3);
    expect(far).toBeGreaterThan(150);
    expect(scout.autoScout).toBe(true);
  });

  it('keeps away from enemy soldiers', () => {
    const w = world();
    const scout = w.spawnSquad(0, 'jp_scout', { x: 40, z: 40 }, 0);
    const foes = [w.spawnSquad(1, 'en_billman', { x: 240, z: 240 }, 0), w.spawnSquad(1, 'en_billman', { x: 255, z: 240 }, 0)];
    w.issue({ kind: 'setStance', squadIds: foes.map((f) => f.id), stance: 'holdFire' });
    on(w, scout);
    let closest = Infinity;
    run(w, 150, () => {
      for (const f of foes) closest = Math.min(closest, d(scout, f.anchor.x, f.anchor.z));
    });
    expect(closest).toBeGreaterThan(22);
    expect(scout.destroyed).toBe(false);
    expect(scout.soldiers.every((s) => s.alive)).toBe(true);
  });

  it('rides along a cliff when fleeing straight away from a threat is blocked', () => {
    const w = world(240);
    const nav = w.map.nav;
    for (let z = 0; z < nav.rows; z++) for (let x = 50; x < nav.cols; x++) nav.setCell(x, z, 0);
    const scout = w.spawnSquad(0, 'jp_scout', { x: 90, z: 120 }, 0);
    const foe = w.spawnSquad(1, 'en_billman', { x: 50, z: 120 }, 0);
    w.issue({ kind: 'setStance', squadIds: [foe.id], stance: 'holdFire' });
    run(w, 1.5); // Let the scout see the threat before choosing its first goal.
    on(w, scout);
    let closest = Infinity;
    run(w, 6, () => {
      closest = Math.min(closest, d(scout, foe.anchor.x, foe.anchor.z));
      expect(scout.soldiers[0]!.pos.x).toBeLessThan(100);
    });
    expect(closest).toBeGreaterThanOrEqual(40);
    expect(Math.abs(scout.soldiers[0]!.pos.z - 120)).toBeGreaterThan(20);
    expect(scout.autoScout).toBe(true);
  });

  it.each(['ridge', 'ditch'])('heads for connected fog instead of an uncrossable %s', (barrier) => {
    const w = world(480);
    const nav = w.map.nav;
    if (barrier === 'ridge') {
      for (let z = 0; z < nav.rows; z++) nav.setCell(64, z, 0);
    } else {
      nav.setDitch(Array.from({ length: nav.rows }, (_, z) => nav.index(64, z)), true, 0.5);
    }
    const scout = w.spawnSquad(0, 'jp_scout', { x: 120, z: 220 }, Math.PI / 2);
    run(w, 1.5);
    on(w, scout);
    expect(scout.order.kind).toBe('move');
    const target = scout.path[scout.path.length - 1]!;
    expect(target.x).toBeLessThan(128);
    expect(w.vision.explored(0, target.x, target.z)).toBe(false);
    expect(nav.heavy).toBe(false);
    expect(nav.mover).toBe(-1);
  });

  it('can leave a starting cell that just became blocked', () => {
    const w = world();
    const scout = w.spawnSquad(0, 'jp_scout', { x: 121, z: 221 }, 0);
    run(w, 1);
    const nav = w.map.nav;
    nav.addObstacle([nav.cellAt(scout.anchor.x, scout.anchor.z)]);
    on(w, scout);
    run(w, 8);
    expect(d(scout, 121, 221)).toBeGreaterThan(10);
    expect(nav.isWalkable(scout.anchor.x, scout.anchor.z)).toBe(true);
  });

  it('keeps making progress around a long cliff even while riding away from the goal', () => {
    const w = world(400);
    const nav = w.map.nav;
    for (let z = 0; z < 150; z++) nav.setCell(100, z, 0);
    const scout = w.spawnSquad(0, 'jp_scout', { x: 155, z: 100 }, Math.PI / 2);
    w.vision.reveal(0, 45, 100, 188, 3);
    run(w, 1.5);
    on(w, scout);
    const target = scout.path[scout.path.length - 1]!;
    expect(target.x).toBeGreaterThan(202);
    run(w, 33);
    expect(scout.path[scout.path.length - 1]).toEqual(target);
    run(w, 77);
    expect(w.vision.explored(0, target.x, target.z)).toBe(true);
  });

  it("keeps out of a seen Town Hall's reach", () => {
    const w = world();
    const city = addCity(w, 1, 330, 240);
    const hall = w.getBuilding(city.townHall)!;
    const scout = w.spawnSquad(0, 'jp_scout', { x: 40, z: 40 }, 0);
    on(w, scout);
    let seenAt = -1;
    let closest = Infinity;
    run(w, 150, () => {
      if (seenAt < 0 && w.vision.buildingSeen(0, hall)) seenAt = w.time;
      if (seenAt >= 0 && w.time > seenAt + 5) closest = Math.min(closest, d(scout, hall.x, hall.z));
    });
    expect(seenAt).toBeGreaterThan(0);
    expect(closest).toBeGreaterThan(75);
    expect(scout.soldiers.every((s) => s.alive)).toBe(true);
  });

  it('stance and formation keep it on; move, stop and exploreRuin turn it off', () => {
    const w = world();
    const scout = w.spawnSquad(0, 'jp_scout', { x: 40, z: 40 }, 0);
    on(w, scout);
    w.issue({ kind: 'setStance', squadIds: [scout.id], stance: 'defensive' });
    w.issue({ kind: 'setFormation', squadIds: [scout.id], formation: 'loose' });
    run(w, 1);
    expect(scout.autoScout).toBe(true);
    const orders: Command[] = [
      { kind: 'move', squadIds: [scout.id], target: { x: 100, z: 100 }, facing: null, frontage: null },
      { kind: 'stop', squadIds: [scout.id] },
      { kind: 'exploreRuin', squadIds: [scout.id], objective: 999 },
    ];
    for (const cmd of orders) {
      on(w, scout);
      run(w, 2);
      expect(scout.autoScout).toBe(true);
      w.issue(cmd);
      w.step();
      expect(scout.autoScout).toBe(false);
    }
  });

  it('is only for scouts', () => {
    const w = world();
    const spear = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    const scout = w.spawnSquad(0, 'jp_scout', { x: 40, z: 40 }, 0);
    w.issue({ kind: 'setAutoScout', squadIds: [spear.id], on: true });
    const log = run(w, 0.1);
    expect(refusals(log, 0)).toEqual(['Only scouts can auto scout']);
    expect(spear.autoScout).toBe(false);
    w.issue({ kind: 'setAutoScout', squadIds: [scout.id, spear.id], on: true });
    const log2 = run(w, 0.1);
    expect(refusals(log2, 0)).toEqual([]);
    expect(scout.autoScout).toBe(true);
    expect(spear.autoScout).toBe(false);
  });

  it("the scout's card says Scouting while it is on", () => {
    const w = world();
    const scout = w.spawnSquad(0, 'jp_scout', { x: 40, z: 40 }, 0);
    expect(jobLabel(w, scout)).toBe('Idle');
    on(w, scout);
    expect(jobLabel(w, scout)).toBe('Scouting');
  });

  it('turning it off halts the scout where it stands', () => {
    const w = world();
    const scout = w.spawnSquad(0, 'jp_scout', { x: 40, z: 40 }, 0);
    on(w, scout);
    run(w, 10);
    expect(scout.order.kind).toBe('move');
    on(w, scout, false);
    w.step();
    expect(scout.autoScout).toBe(false);
    expect(scout.order.kind).toBe('hold');
    run(w, 1);
    const x = scout.anchor.x;
    const z = scout.anchor.z;
    run(w, 3);
    expect(d(scout, x, z)).toBeLessThan(2);
  });

  it('checks ground not seen for a while once all is explored', () => {
    const w = world(200);
    const scout = w.spawnSquad(0, 'jp_scout', { x: 40, z: 40 }, 0);
    on(w, scout);
    run(w, 90);
    const g = w.vision.exploredGrid(0)!;
    expect(exploredCells(w, 0)).toBeGreaterThan(g.length * 0.95);
    let travel = 0;
    let px = scout.anchor.x;
    let pz = scout.anchor.z;
    run(w, 150, () => {
      travel += d(scout, px, pz);
      px = scout.anchor.x;
      pz = scout.anchor.z;
    });
    expect(travel).toBeGreaterThan(100);
    expect(scout.autoScout).toBe(true);
  });

  it('a trained scout and a starting scout start with it off', () => {
    const w = world(640);
    setupSkirmishPlayer(w, 0);
    const start = w.squads.find((s) => s.owner === 0 && s.type.role === 'scout')!;
    expect(start.autoScout).toBe(false);
    w.player(0).resources.food = 500;
    const th = w.buildings.find((b) => b.owner === 0 && b.type === 'town_hall')!;
    w.issue({ kind: 'train', player: 0, building: th.id, typeId: 'jp_scout', count: 1 });
    run(w, 30);
    const scouts = w.squads.filter((s) => s.owner === 0 && s.type.role === 'scout');
    expect(scouts.length).toBe(2);
    expect(scouts.every((s) => !s.autoScout)).toBe(true);
  });

  it('same seed and commands give the same world', () => {
    const make = (): World => {
      const w = world(480, 9);
      addCity(w, 1, 330, 240);
      const a = w.spawnSquad(0, 'jp_scout', { x: 40, z: 40 }, 0);
      const b = w.spawnSquad(0, 'jp_scout', { x: 60, z: 420 }, 1);
      w.spawnSquad(1, 'en_billman', { x: 240, z: 240 }, 0);
      w.issue({ kind: 'setAutoScout', squadIds: [a.id, b.id], on: true });
      run(w, 90);
      return w;
    };
    expect(worldHash(make())).toEqual(worldHash(make()));
  });
});

const WITH_NEUTRAL: PlayerInfo[] = [...PLAYERS, { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true }];

/** A quiet world with the given objective sites (as in objectivesTasks.test.ts). */
function taskWorld(sites: MapSite[]): World {
  const map = flatMap(640);
  map.sites = sites;
  const w = new World(map, { players: WITH_NEUTRAL, seed: 11, rules: { ...DEFAULT_RULES } });
  for (const p of w.players) setupSkirmishPlayer(w, p.id);
  setupObjectives(w);
  for (const ps of w.playerStates) ps.governor = 'off';
  return w;
}

/** Block a ring of nav cells between radius r0 and r1 round (x, z): an island nobody can walk onto. */
function moat(w: World, x: number, z: number, r0: number, r1: number): void {
  const nav = w.map.nav;
  for (let cz = 0; cz < nav.rows; cz++) {
    for (let cx = 0; cx < nav.cols; cx++) {
      const r = Math.hypot((cx + 0.5) * nav.cell - x, (cz + 0.5) * nav.cell - z);
      if (r >= r0 && r <= r1) nav.setCell(cx, cz, 0);
    }
  }
}

describe('Auto Scout and ruins', () => {
  const ruins: MapSite = { kind: 'ruins', x: 320, z: 380, rot: 0, nation: '' };

  it('explores ruins it finds', () => {
    const w = taskWorld([ruins]);
    const scout = w.spawnSquad(0, 'jp_scout', { x: 200, z: 380 }, Math.PI / 2);
    on(w, scout);
    const log = run(w, 120);
    expect(log.some((e) => e.kind === 'ruinExplored' && e.owner === 0)).toBe(true);
  });

  it('gives up quietly on ruins it cannot reach', () => {
    const w = taskWorld([ruins]);
    const o = w.objectives.find((q) => q.kind === 'ruins')!;
    moat(w, 320, 380, 12, 20);
    const scout = w.spawnSquad(0, 'jp_scout', { x: 200, z: 380 }, Math.PI / 2);
    on(w, scout);
    const log = run(w, 120);
    expect(refusals(log, 0)).toEqual([]);
    expect(o.used).toBe(false);
    expect(scout.autoScout).toBe(true);
  });
});
