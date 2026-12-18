// Castle upgrades (play-test round 5, data/castle.ts, sim/forts/upgrades.ts): a wall turned into a gate
// in place (and back), its refusals, mounted engines on towers shooting units and siege engines first,
// hoardings and iron bands raising integrity, and the AI arming its towers.

import { describe, expect, it } from 'vitest';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { HOARD_INTEGRITY, IRON_BURN, IRON_INTEGRITY, MOUNT_COST, MOUNTS, PIECE_UPGRADES } from '../../src/data/castle';
import { Rng } from '../../src/core/rng';
import { newBlackboard } from '../../src/sim/ai/blackboard';
import { EconCtx } from '../../src/sim/ai/economy/ctx';
import { Defense } from '../../src/sim/ai/economy/defense';
import { planFarmSlots } from '../../src/sim/cities';
import { burnShare } from '../../src/sim/combat/torches';
import { applyFortCommand, mountOf, pieceUpgrades, stepForts, upgradeOffers, upgradeProblem } from '../../src/sim/forts';
import { worldHash } from '../../src/save/hash';
import { razeBuilding } from '../../src/sim/structures';
import type { Building, City, SimEvent } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { flatWorld, ofKind as ofKindLog, run } from './combatHelpers';
import { addBuilding, addCity, flat, fortTicks, makeWorld, ofKind, rich } from './fortsHelpers';

const PIECES = new Set(['wall', 'gate', 'tower']);
const piecesOf = (w: World, city: number): Building[] => w.buildings.filter((b) => b.city === city && PIECES.has(b.type));

function town(w: World, owner: number, x: number, z: number): City {
  const c = addCity(w, owner, x, z, 0, false);
  addBuilding(w, 'barracks', owner, c.id, x + 18, z - 4);
  addBuilding(w, 'market', owner, c.id, x - 16, z - 6);
  addBuilding(w, 'library', owner, c.id, x + 2, z - 20);
  c.farmSlots = planFarmSlots(w, c);
  return c;
}

/** A Tight-walled city of player 0 with every piece finished, in the Medieval age, rich. */
function walled(): { w: World; c: City } {
  const w = makeWorld(flat(400));
  const c = town(w, 0, 150, 200);
  rich(w, 0);
  applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
  for (const b of piecesOf(w, c.id)) {
    b.state = 'done';
    b.integrity = b.maxIntegrity;
  }
  fortTicks(w, 1, stepForts);
  w.player(0).age = 3;
  return { w, c };
}

/** Owner `mover`'s path from a to b ends within 3 m of b and is at most `max` long. */
function reaches(w: World, mover: number, a: { x: number; z: number }, b: { x: number; z: number }, max = Infinity): boolean {
  const nav = w.map.nav;
  nav.mover = mover;
  const path = nav.findPath(a, b);
  nav.mover = -1;
  if (path === null || path.length === 0) return false;
  const end = path[path.length - 1]!;
  let len = 0;
  let px = a.x;
  let pz = a.z;
  for (const p of path) {
    len += Math.hypot(p.x - px, p.z - pz);
    px = p.x;
    pz = p.z;
  }
  return Math.hypot(end.x - b.x, end.z - b.z) < 3 && len <= max;
}

/** The two spots just off a piece's faces. */
function faces(b: Building, out = 4): [{ x: number; z: number }, { x: number; z: number }] {
  const fx = Math.sin(b.rot);
  const fz = Math.cos(b.rot);
  const k = b.d * 0.5 + out;
  return [
    { x: b.x + fx * k, z: b.z + fz * k },
    { x: b.x - fx * k, z: b.z - fz * k },
  ];
}

describe('wall into gate', () => {
  it('turns a wall into a gate in place: open to its owner, shut to the enemy, paid and timed', () => {
    const { w, c } = walled();
    const wall = piecesOf(w, c.id).find((b) => b.type === 'wall' && upgradeProblem(w, 0, b, 'toGate') === null);
    expect(wall, 'some wall can take a gate').toBeDefined();
    const b = wall!;
    const { x, z, rot, w: len } = b;
    const [a, o] = faces(b);
    // Before: the wall blocks the short way through for everyone.
    expect(reaches(w, 0, a, o, 20)).toBe(false);
    const before = { ...w.player(0).resources };
    const seq = w.events.lastSeq;
    applyFortCommand(w, { kind: 'upgradePiece', player: 0, building: b.id, upgrade: 'toGate' });
    // Japan's era 1 gate is timber (halved in round 10): 60% of it.
    expect(before.timber - w.player(0).resources.timber).toBeCloseTo(5, 6);
    // Still a wall while it is built.
    const half = fortTicks(w, Math.round((PIECE_UPGRADES.toGate.time * 0.5) / 0.05), stepForts);
    expect(b.type).toBe('wall');
    expect(ofKind(half, 'pieceUpgraded').some((e) => e.done)).toBe(false);
    const log = fortTicks(w, Math.round((PIECE_UPGRADES.toGate.time * 0.5) / 0.05) + 2, stepForts);
    expect(b.type).toBe('gate');
    expect(ofKind(log, 'pieceUpgraded').filter((e) => e.done && e.building === b.id)).toHaveLength(1);
    expect(w.events.lastSeq).toBeGreaterThan(seq);
    // Same place, line and length; deeper like a gatehouse.
    expect([b.x, b.z, b.rot, b.w]).toEqual([x, z, rot, len]);
    expect(b.d).toBeGreaterThanOrEqual(4);
    const nav = w.map.nav;
    const i = nav.index(nav.cellX(b.x), nav.cellZ(b.z));
    expect(nav.hasObstacle(i)).toBe(false);
    expect(nav.gateOwner(i)).toBe(0);
    // The owner walks straight through; the enemy still cannot get in or out.
    expect(reaches(w, 0, a, o, 20)).toBe(true);
    expect(reaches(w, 0, o, a, 20)).toBe(true);
    const th = w.getBuilding(c.townHall)!;
    const door = { x: th.x, z: th.z + th.d * 0.5 + 2.5 };
    expect(reaches(w, 1, { x: 360, z: 40 }, door)).toBe(false);
    // Razed, the new gate opens to all like any gate.
    razeBuilding(w, b);
    fortTicks(w, 1, stepForts);
    expect(reaches(w, 1, { x: 360, z: 40 }, door)).toBe(true);
  });

  it('walls a gate up again, but never the ring\'s last gate', () => {
    const { w, c } = walled();
    const gates = (): Building[] => piecesOf(w, c.id).filter((b) => b.type === 'gate');
    // Make sure the ring has 2 gates: turn a wall into a second one.
    if (gates().length < 2) {
      const wall = piecesOf(w, c.id).find((b) => b.type === 'wall' && upgradeProblem(w, 0, b, 'toGate') === null)!;
      applyFortCommand(w, { kind: 'upgradePiece', player: 0, building: wall.id, upgrade: 'toGate' });
      fortTicks(w, Math.round(PIECE_UPGRADES.toGate.time / 0.05) + 2, stepForts);
    }
    const all = gates();
    expect(all.length).toBeGreaterThanOrEqual(2);
    for (const g of all.slice(0, -1)) {
      expect(upgradeProblem(w, 0, g, 'toWall')).toBeNull();
      applyFortCommand(w, { kind: 'upgradePiece', player: 0, building: g.id, upgrade: 'toWall' });
    }
    fortTicks(w, Math.round(PIECE_UPGRADES.toWall.time / 0.05) + 2, stepForts);
    const left = gates();
    expect(left).toHaveLength(1);
    expect(upgradeProblem(w, 0, left[0]!, 'toWall')).toBe('The ring needs a gate');
    // A walled-up gate blocks its cells again.
    const nav = w.map.nav;
    const old = all[0]!;
    expect(old.type).toBe('wall');
    expect(nav.hasObstacle(nav.index(nav.cellX(old.x), nav.cellZ(old.z)))).toBe(true);
    expect(nav.gateOwner(nav.index(nav.cellX(old.x), nav.cellZ(old.z)))).toBe(-1);
  });

  it('refuses short walls, corners, walls by a gate, sites, enemies near, other owners and the poor', () => {
    const { w, c } = walled();
    const walls = piecesOf(w, c.id).filter((b) => b.type === 'wall');
    const gate = piecesOf(w, c.id).find((b) => b.type === 'gate')!;
    const problems = new Set(walls.map((b) => upgradeProblem(w, 0, b, 'toGate')));
    // The walls flanking the gate stand too close to it.
    const nearGate = walls.find((b) => Math.hypot(b.x - gate.x, b.z - gate.z) < 15);
    if (nearGate) expect(upgradeProblem(w, 0, nearGate, 'toGate')).toMatch(/Too short for a gate|Too close to another gate/);
    expect(problems.has(null)).toBe(true);
    const ok = walls.find((b) => upgradeProblem(w, 0, b, 'toGate') === null)!;
    // A wall bent away at its end is a corner.
    const hw = ok.w * 0.5;
    const ex = ok.x + hw * Math.cos(ok.rot);
    const ez = ok.z - hw * Math.sin(ok.rot);
    const bend = ok.rot + 0.8;
    const n = addBuilding(w, 'wall', 0, c.id, ex + 3 * Math.cos(bend), ez - 3 * Math.sin(bend), bend);
    n.w = 6;
    n.d = ok.d;
    n.fort = { ...ok.fort!, paid: {} };
    expect(upgradeProblem(w, 0, ok, 'toGate')).toBe('Too close to a corner');
    n.fort = { ...n.fort, ring: -99 };
    expect(upgradeProblem(w, 0, ok, 'toGate')).toBeNull();
    // Short walls.
    const savedW = ok.w;
    ok.w = 4;
    expect(upgradeProblem(w, 0, ok, 'toGate')).toBe('Too short for a gate');
    ok.w = savedW;
    // Enemies near.
    const enemy = w.spawnSquad(1, 'en_billman', { x: ok.x + 20, z: ok.z }, 0);
    expect(upgradeProblem(w, 0, ok, 'toGate')).toBe('Enemies are near');
    const seq = w.events.lastSeq;
    applyFortCommand(w, { kind: 'upgradePiece', player: 0, building: ok.id, upgrade: 'toGate' });
    const refusals: string[] = [];
    w.events.forEachSince(seq, (e: SimEvent) => {
      if (e.kind === 'refused') refusals.push(e.reason);
    });
    expect(refusals).toEqual(['Enemies are near']);
    enemy.destroyed = true;
    expect(upgradeProblem(w, 0, ok, 'toGate')).toBeNull();
    // Not theirs, a site, the poor.
    expect(upgradeProblem(w, 1, ok, 'toGate')).toBe('Not yours');
    ok.state = 'site';
    expect(upgradeProblem(w, 0, ok, 'toGate')).toBe('Not built yet');
    ok.state = 'done';
    for (const k of Object.keys(w.player(0).resources) as (keyof World['playerStates'][number]['resources'])[]) w.player(0).resources[k] = 0;
    expect(upgradeProblem(w, 0, ok, 'toGate')).toMatch(/^Not enough/);
  });
});

describe('integrity upgrades', () => {
  it('hoardings and iron bands raise integrity; an iron-bound gate burns slower; razed, they are gone', () => {
    const { w, c } = walled();
    const gate = piecesOf(w, c.id).find((b) => b.type === 'gate')!;
    const max0 = gate.maxIntegrity;
    const burn0 = burnShare(gate);
    expect(upgradeProblem(w, 0, gate, 'ironGate')).toBeNull();
    applyFortCommand(w, { kind: 'upgradePiece', player: 0, building: gate.id, upgrade: 'ironGate' });
    expect(upgradeProblem(w, 0, gate, 'hoardings')).toBe('Busy with an upgrade');
    fortTicks(w, Math.round(PIECE_UPGRADES.ironGate.time / 0.05) + 2, stepForts);
    expect(gate.maxIntegrity).toBe(Math.round(max0 * (1 + IRON_INTEGRITY)));
    expect(gate.integrity).toBeCloseTo(gate.maxIntegrity, 0);
    expect(burnShare(gate)).toBeCloseTo(burn0 * IRON_BURN, 6);
    expect(upgradeProblem(w, 0, gate, 'ironGate')).toBe('Already built');
    applyFortCommand(w, { kind: 'upgradePiece', player: 0, building: gate.id, upgrade: 'hoardings' });
    fortTicks(w, Math.round(PIECE_UPGRADES.hoardings.time / 0.05) + 2, stepForts);
    expect(gate.maxIntegrity).toBeCloseTo(max0 * (1 + IRON_INTEGRITY) * (1 + HOARD_INTEGRITY), -1);
    // Razed: the bands and hoardings are lost and the foundation is back to the style's integrity.
    razeBuilding(w, gate);
    fortTicks(w, 1, stepForts);
    expect(gate.maxIntegrity).toBeCloseTo(max0, -1);
    gate.state = 'done';
    expect(burnShare(gate)).toBeCloseTo(burn0, 6);
  });

  it('upgrade walls keeps the hoardings on top of the new style', () => {
    const { w, c } = walled();
    w.player(0).age = 1;
    const tower = piecesOf(w, c.id).find((b) => b.type === 'tower')!;
    expect(upgradeProblem(w, 0, tower, 'hoardings')).toBe('Needs the Medieval Age');
    w.player(0).age = 3;
    applyFortCommand(w, { kind: 'upgradePiece', player: 0, building: tower.id, upgrade: 'hoardings' });
    fortTicks(w, Math.round(PIECE_UPGRADES.hoardings.time / 0.05) + 2, stepForts);
    expect(tower.fort!.era).toBe(1);
    applyFortCommand(w, { kind: 'upgradeWalls', player: 0, city: c.id });
    expect(tower.fort!.era).toBe(2);
    // Japan era 2 tower: 1400, with hoardings.
    expect(tower.maxIntegrity).toBe(Math.round(1400 * (1 + HOARD_INTEGRITY)));
  });
});

describe('mounted engines', () => {
  it('a tower with a paid engine but no crew fires the engine alone', () => {
    const { w, c } = walled();
    const tower = piecesOf(w, c.id).filter(b => b.type === 'tower').reduce((a, b) => a.x > b.x ? a : b);
    applyFortCommand(w, { kind: 'upgradePiece', player: 0, building: tower.id, upgrade: 'ballista' });
    fortTicks(w, PIECE_UPGRADES.ballista.time * 20, stepForts);
    expect(tower.fort!.weapon).toBeNull();
    w.spawnSquad(1, 'en_billman', { x: tower.x + 22, z: tower.z }, 0).stance = 'holdFire';
    const shots = ofKindLog(run(w, 3), 'structureShot').filter(e => e.building === tower.id);
    expect(shots.map(e => e.weapon)).toEqual([MOUNTS.ballista.weapon]);
  });

  it('a paid wall upgrade works without a garrison and only covers its own side of the city', () => {
    const { w, c } = walled();
    const pieces = piecesOf(w, c.id);
    const wall = pieces.find((b) => b.type === 'wall')!;
    const tower = pieces.find((b) => b.type === 'tower')!;
    const gate = pieces.find((b) => b.type === 'gate')!;
    expect(mountOf(w, wall)).toBeNull();
    expect(upgradeProblem(w, 0, gate, 'ballista')).toBe('Not for this piece');
    expect(upgradeProblem(w, 0, wall, 'stoneThrower')).toBe('Not for this piece');
    const offer = (b: Building) => upgradeOffers(w, 0, b).find((o) => o.id === 'ballista')!;
    w.player(0).age = 1;
    expect(offer(wall).problem).toMatch(/Classical/);
    w.player(0).age = 2;
    expect(offer(wall)).toEqual(offer(tower));
    const before = w.player(0).resources.metal;
    applyFortCommand(w, { kind: 'upgradePiece', player: 0, building: wall.id, upgrade: 'ballista' });
    expect(before - w.player(0).resources.metal).toBe(MOUNT_COST.ballista.metal);
    fortTicks(w, PIECE_UPGRADES.ballista.time * 20 - 1, stepForts);
    expect(mountOf(w, wall)).toBeNull();
    fortTicks(w, 1, stepForts);
    expect(mountOf(w, wall)).toBe('ballista');
    expect(upgradeProblem(w, 0, wall, 'ballista')).toBe('Already mounted');

    const dx = wall.x - c.x;
    const dz = wall.z - c.z;
    const r = Math.hypot(dx, dz);
    const enemy = (distance: number) => {
      const sq = w.spawnSquad(1, 'en_billman', { x: c.x + dx * distance / r, z: c.z + dz * distance / r }, 0);
      sq.stance = 'holdFire';
      return sq;
    };
    enemy(-14);
    const wallShots = (seconds: number) => ofKindLog(run(w, seconds), 'structureShot').filter((s) => s.building === wall.id);
    expect(wallShots(1)).toHaveLength(0);
    const outside = enemy(r + 45);
    const shots = wallShots(1);
    expect(shots).toHaveLength(1);
    expect(shots[0]).toMatchObject({ weapon: MOUNTS.ballista.weapon, x: wall.x, y: w.groundY(wall.x, wall.z) + wall.fort!.height + 1, z: wall.z });
    expect(pieceUpgrades(w, wall)?.target).toBe(outside.id);
  });

  it('a wall converted into a gate loses its mount but retains its hoardings', () => {
    const { w, c } = walled();
    const wall = piecesOf(w, c.id).find((b) => b.type === 'wall' && upgradeProblem(w, 0, b, 'toGate') === null)!;
    const upgradeWall = (upgrade: 'hoardings' | 'ballista' | 'toGate' | 'toWall') => {
      applyFortCommand(w, { kind: 'upgradePiece', player: 0, building: wall.id, upgrade });
      fortTicks(w, PIECE_UPGRADES[upgrade].time * 20, stepForts);
    };
    upgradeWall('hoardings');
    upgradeWall('ballista');
    expect(mountOf(w, wall)).toBe('ballista');
    expect(upgradeOffers(w, 0, wall).find((o) => o.id === 'toGate')?.help).toContain('removes the mounted engine');
    upgradeWall('toGate');
    expect(wall.type).toBe('gate');
    expect(pieceUpgrades(w, wall)).toMatchObject({ mount: null, target: -1, hoardings: true });
    upgradeWall('toWall');
    expect(wall.type).toBe('wall');
    expect(mountOf(w, wall)).toBeNull();
  });

  /** A finished tower of player 1 (England) at (120, 120), with a mount bought and built. */
  function armed(seed: number, mount: 'ballista' | 'stoneThrower'): { world: World; tower: Building } {
    const world = flatWorld(seed);
    rich(world, 1);
    world.player(1).age = 3;
    const tower = addBuilding(world, 'tower', 1, -1, 120, 120);
    tower.w = 5;
    tower.d = 5;
    tower.maxIntegrity = tower.integrity = 1000;
    tower.fort = { ring: 1, layout: 'tight', era: 1, material: 'stone', buildTime: 100, paid: {}, weapon: 'arrows', height: 8 };
    const offer = upgradeOffers(world, 1, tower).find((o) => o.id === mount)!;
    expect(offer.problem).toBeNull();
    expect(offer.name).toBe(MOUNTS[mount].names.england);
    expect(offer.cost).toEqual(MOUNT_COST[mount]);
    world.issue({ kind: 'upgradePiece', player: 1, building: tower.id, upgrade: mount });
    run(world, PIECE_UPGRADES[mount].time + 0.5);
    expect(mountOf(world, tower)).toBe(mount);
    return { world, tower };
  }

  it('a bolt thrower shoots bolts far past the tower bows, at siege engines before nearer men', () => {
    const { world, tower } = armed(31, 'ballista');
    // Men at 40 m (in bow range), an engine at 59 m (past the bows, in bolt range).
    const men = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 160 }, Math.PI);
    const engine = world.spawnSquad(0, 'jp_oyumi', { x: 179, z: 120 }, -Math.PI / 2);
    for (const s of [men, engine]) world.issue({ kind: 'setStance', squadIds: [s.id], stance: 'holdFire' });
    const log = run(world, 60);
    const shots = ofKindLog(log, 'structureShot').filter((s) => s.building === tower.id);
    const bolts = shots.filter((s) => s.weapon === 'great_crossbow');
    // Slow: about one bolt every MOUNTS.ballista.period seconds; the bows keep shooting too.
    expect(bolts.length).toBeGreaterThanOrEqual(2);
    expect(bolts.length).toBeLessThanOrEqual(Math.ceil(60 / (MOUNTS.ballista.period * 0.85)) + 1);
    expect(shots.some((s) => s.weapon === 'tower_bow')).toBe(true);
    const boltIds = new Set(bolts.map((s) => s.projectile));
    const hits = ofKindLog(log, 'impact').filter((i) => boltIds.has(i.projectile) && i.target !== -1);
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(world.squadOfSoldier(h.target)?.id ?? engine.id).toBe(engine.id);
  });

  it('a stone thrower lobs stones that burst among men, never at men under the walls', () => {
    const { world, tower } = armed(32, 'stoneThrower');
    const close = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 129 }, Math.PI);
    const far = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 182 }, Math.PI);
    for (const s of [close, far]) world.issue({ kind: 'setStance', squadIds: [s.id], stance: 'holdFire' });
    const log = run(world, 60);
    const stones = ofKindLog(log, 'structureShot').filter((s) => s.building === tower.id && s.weapon === 'stone_thrower');
    expect(stones.length).toBeGreaterThanOrEqual(2);
    const ids = new Set(stones.map((s) => s.projectile));
    const lands = ofKindLog(log, 'impact').filter((i) => ids.has(i.projectile));
    expect(lands.length).toBeGreaterThan(0);
    for (const l of lands) expect(Math.hypot(l.x - 120, l.z - 120)).toBeGreaterThan(MOUNTS.stoneThrower.minRange);
  });

  it('runs the same way twice (mounted fire uses the world rng only)', () => {
    const one = (): string => {
      const { world } = armed(34, 'ballista');
      const enemy = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 200 }, Math.PI);
      world.issue({ kind: 'attackMove', squadIds: [enemy.id], target: { x: 120, z: 130 }, facing: null, frontage: null });
      run(world, 30);
      return JSON.stringify(worldHash(world));
    };
    expect(one()).toBe(one());
  });

  it('a razed tower loses its engine', () => {
    const { world, tower } = armed(33, 'ballista');
    razeBuilding(world, tower);
    run(world, 0.1);
    expect(mountOf(world, tower)).toBeNull();
  });
});

describe('AI', () => {
  it('puts a bolt thrower on up to 2 towers of a finished ring when it can pay', () => {
    const { w, c } = walled();
    w.player(0).age = 2;
    const ctx = new EconCtx(w, 0, PERSONALITY.japan, { ...DIFFICULTY.hard, slip: 0 }, new Rng(5), newBlackboard());
    const def = new Defense();
    const issued: string[] = [];
    const issue = w.issue.bind(w);
    w.issue = (cmd): void => {
      if (cmd.kind === 'upgradePiece') issued.push(cmd.upgrade);
      issue(cmd);
    };
    for (let k = 0; k < 4; k++) {
      ctx.begin(1);
      def.mounts(ctx);
      w.time += 31;
      w.step();
      fortTicks(w, Math.round(PIECE_UPGRADES.ballista.time / 0.05) + 2, stepForts);
    }
    expect(issued).toEqual(['ballista', 'ballista']);
    const towers = piecesOf(w, c.id).filter((b) => b.type === 'tower' && mountOf(w, b) === 'ballista');
    expect(towers).toHaveLength(2);
  });
});
