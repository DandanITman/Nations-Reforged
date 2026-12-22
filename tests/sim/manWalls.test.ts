// Man the walls (docs/TECH.md section 33.x, play-test round 3): Defend City puts archers on the city's
// wall pieces and keeps melee at the gates and square; the manual manWall order, the right click and their
// refusals; the range grown by the wall's height; health for men on the wall; a razed piece drops its men; a new
// order (by hand or a changed army order) takes them down; enemies outside cannot reach them in melee.

import { describe, expect, it } from 'vitest';
import { WALL_MEN } from '../../src/data/armies';
import { hpPerMan } from '../../src/data/counters';
import { manWallOrder } from '../../src/input/combatOrders';
import { RANGED } from '../../src/data/weapons';
import { planFarmSlots } from '../../src/sim/cities';
import { pointInRect } from '../../src/sim/cities/geometry';
import { killSoldier, takeHp } from '../../src/sim/combat/damage';
import { healSquad, isHurt, squadHealth } from '../../src/sim/combat/health';
import { combatStateOf, squadCombatOf } from '../../src/sim/combat/state';
import { onWall, wallLift, wallPhase, wallRangeMult, wallRefusal, wallWalk } from '../../src/sim/combat/wallMen';
import { coverAt, squadCover } from '../../src/sim/fieldworks/cover';
import { applyFortCommand } from '../../src/sim/forts';
import { cityInside, insideAt } from '../../src/sim/forts/inside';
import { razeBuilding } from '../../src/sim/structures';
import type { Army, ArmyOrder, Building, City, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { ofKind, run } from './combatHelpers';
import { addBuilding, addCity, flat, makeWorld, rich } from './fortsHelpers';

interface Walled {
  world: World;
  city: City;
  hall: Building;
  walls: Building[];
  pieces: Building[];
}

/** Player 0's city at (200, 220) inside a finished Tight ring whose towers and Town Hall do not shoot. */
function walled(seed: number): Walled {
  const world = makeWorld(flat(400), seed);
  world.vision.revealAll = true;
  const city = addCity(world, 0, 200, 220, 0, false);
  addBuilding(world, 'barracks', 0, city.id, 218, 216);
  addBuilding(world, 'market', 0, city.id, 184, 214);
  addBuilding(world, 'library', 0, city.id, 202, 200);
  city.farmSlots = planFarmSlots(world, city);
  rich(world, 0);
  world.player(0).age = 2;
  applyFortCommand(world, { kind: 'fortify', player: 0, city: city.id, layout: 'tight' });
  const pieces = world.buildings.filter((b) => b.city === city.id && (b.type === 'wall' || b.type === 'gate' || b.type === 'tower'));
  for (const b of pieces) {
    b.state = b.type === 'tower' ? 'site' : 'done';
    b.integrity = b.maxIntegrity;
  }
  const hall = world.getBuilding(city.townHall)!;
  hall.state = 'site';
  run(world, 0.2);
  const walls = pieces.filter((b) => b.type === 'wall').sort((a, b) => a.id - b.id);
  return { world, city, hall, walls, pieces };
}

/** A walkable point inside the ring, `out` meters in from wall piece `b` toward the Town Hall. */
function insideNear(s: Walled, b: Building, out: number): { x: number; z: number } {
  const dx = s.hall.x - b.x;
  const dz = s.hall.z - b.z;
  const l = Math.hypot(dx, dz);
  const p = { x: b.x + (dx / l) * (b.d * 0.5 + out), z: b.z + (dz / l) * (b.d * 0.5 + out) };
  const q = { x: 0, z: 0 };
  expect(s.world.map.nav.nearestWalkableInto(p.x, p.z, 10, q)).toBe(true);
  return q;
}

/** A walkable point in the square, `out` meters in front of the Town Hall's door. */
function square(s: Walled, out: number): { x: number; z: number } {
  const h = s.hall;
  const q = { x: 0, z: 0 };
  expect(s.world.map.nav.nearestWalkableInto(h.x + Math.sin(h.rot) * (h.d * 0.5 + out), h.z + Math.cos(h.rot) * (h.d * 0.5 + out), 10, q)).toBe(true);
  return q;
}

/** A point `d` meters outside wall piece `b`'s centre, away from the Town Hall. */
function outsideOf(s: Walled, b: Building, d: number): { x: number; z: number } {
  const dx = b.x - s.hall.x;
  const dz = b.z - s.hall.z;
  const l = Math.hypot(dx, dz);
  return { x: b.x + (dx / l) * d, z: b.z + (dz / l) * d };
}

/** True when (x, z) lies on a wall piece: its footprint, or the palisade's fighting step just behind it. */
const onPiece = (b: Building, x: number, z: number): boolean => pointInRect(x, z, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot, 0.7);
const onAnyWall = (walls: readonly Building[], x: number, z: number): boolean => walls.some((b) => onPiece(b, x, z));
const alive = (sq: Squad) => sq.soldiers.filter((so) => so.alive);

/** Step until `ok` holds (at most `seconds`). */
function until(world: World, seconds: number, ok: () => boolean): boolean {
  const n = Math.round(seconds * 20);
  for (let t = 0; t < n; t++) {
    if (ok()) return true;
    world.step();
  }
  return ok();
}

/** Archers of player 0 standing inside the ring by piece `b`, ordered onto it by hand and up on the wall. */
function postArchers(s: Walled, b: Building): Squad {
  const p = insideNear(s, b, 6);
  const sq = s.world.spawnSquad(0, 'jp_bushi_archer', p, Math.atan2(b.x - s.hall.x, b.z - s.hall.z));
  s.world.issue({ kind: 'manWall', squadIds: [sq.id], building: b.id });
  expect(until(s.world, 40, () => onWall(sq))).toBe(true);
  return sq;
}

function makeArmy(w: World, squads: Squad[]): Army {
  w.issue({ kind: 'createArmy', player: 0, squadIds: squads.map((q) => q.id) });
  w.step();
  return w.armies[w.armies.length - 1]!;
}

function order(w: World, a: Army, o: ArmyOrder): void {
  w.issue({ kind: 'armyOrder', player: a.owner, army: a.id, order: o });
  w.step();
}

describe('Defend City mans the walls', () => {
  it('archers climb onto the wall pieces, melee keeps the gates and square, and the army says so', () => {
    const s = walled(3);
    const { world, city, walls } = s;
    const front = square(s, 8);
    const archers = [0, 1].map((i) => world.spawnSquad(0, 'jp_bushi_archer', { x: front.x - 8 + i * 16, z: front.z }, 0));
    const melee = [0, 1].map((i) => world.spawnSquad(0, 'jp_yari_ashigaru', { x: front.x - 8 + i * 16, z: front.z + 12 }, 0));
    const a = makeArmy(world, [...archers, ...melee]);
    order(world, a, { kind: 'defendCity', city: city.id });
    expect(until(world, 90, () => archers.every(onWall))).toBe(true);
    run(world, 2);
    for (const sq of archers) {
      expect(wallPhase(sq)).toBe('up');
      expect(wallLift(sq)).toBeGreaterThan(1);
      // Every man stands on a finished wall piece (towers and gates are not stood on).
      for (const so of alive(sq)) expect(onAnyWall(walls, so.pos.x, so.pos.z)).toBe(true);
    }
    for (const sq of melee) expect(wallPhase(sq)).toBeNull();
    // Melee walks its patrol beat at a walk: a man may brush a wall end for a moment, never stays on one.
    let onWallSamples = 0;
    for (let k = 0; k < 10; k++) {
      run(world, 0.5);
      for (const sq of melee) if (alive(sq).some((so) => onAnyWall(walls, so.pos.x, so.pos.z))) onWallSamples++;
    }
    expect(onWallSamples).toBeLessThanOrEqual(1);
    // Spread round the ring: the two squads hold different stretches of wall.
    const centre = (sq: Squad) => {
      const l = alive(sq);
      return { x: l.reduce((t, so) => t + so.pos.x, 0) / l.length, z: l.reduce((t, so) => t + so.pos.z, 0) / l.length };
    };
    const c0 = centre(archers[0]!);
    const c1 = centre(archers[1]!);
    expect(Math.hypot(c0.x - c1.x, c0.z - c1.z)).toBeGreaterThan(15);
    expect(a.label).toBe(`Manning the walls of ${city.name}`);
  });

  it('sends the archers to the side where enemies are seen', () => {
    const s = walled(4);
    const { world, city } = s;
    // An enemy east of the city, standing its ground.
    const foe = world.spawnSquad(1, 'en_billman', { x: 330, z: 220 }, -Math.PI / 2);
    world.issue({ kind: 'setStance', squadIds: [foe.id], stance: 'standGround' });
    const front = square(s, 8);
    const archers = world.spawnSquad(0, 'jp_bushi_archer', front, 0);
    const a = makeArmy(world, [archers]);
    order(world, a, { kind: 'defendCity', city: city.id });
    expect(until(world, 90, () => onWall(archers))).toBe(true);
    const l = alive(archers);
    const cx = l.reduce((t, so) => t + so.pos.x, 0) / l.length;
    expect(cx).toBeGreaterThan(s.hall.x + 15);
  });

  it('a changed army order takes the archers down to the ground', () => {
    const s = walled(5);
    const { world, city, walls } = s;
    const front = square(s, 8);
    const archers = world.spawnSquad(0, 'jp_bushi_archer', front, 0);
    const a = makeArmy(world, [archers]);
    order(world, a, { kind: 'defendCity', city: city.id });
    expect(until(world, 90, () => onWall(archers))).toBe(true);
    order(world, a, { kind: 'holdArea', x: front.x, z: front.z, r: 30 });
    run(world, 0.5);
    expect(wallPhase(archers)).toBeNull();
    expect(wallLift(archers)).toBe(0);
    for (const so of alive(archers)) expect(onAnyWall(walls, so.pos.x, so.pos.z)).toBe(false);
  });
});

describe('the manWall order', () => {
  it('a ranged foot squad mans an own finished wall piece by hand, spilling onto the next pieces', () => {
    const s = walled(6);
    const b = s.walls[0]!;
    const sq = postArchers(s, b);
    const men = alive(sq);
    // Its own piece holds a line along its top; the rest stand on neighbouring wall pieces.
    expect(men.filter((so) => onPiece(b, so.pos.x, so.pos.z)).length).toBeGreaterThan(3);
    for (const so of men) expect(onAnyWall(s.walls, so.pos.x, so.pos.z)).toBe(true);
    // Up on the wall walk (round 6), below the top of the stakes.
    expect(wallLift(sq)).toBeCloseTo(wallWalk(s.world, b).y, 5);
    expect(wallLift(sq)).toBeLessThan(b.fort!.height);
    // It holds there: it does not walk off on its own.
    run(s.world, 5);
    expect(onWall(sq)).toBe(true);
  });

  it('refuses melee squads, enemies, towers and unfinished pieces with a short reason', () => {
    const s = walled(7);
    const { world, walls, pieces } = s;
    const b = walls[0]!;
    const p = insideNear(s, b, 8);
    const archers = world.spawnSquad(0, 'jp_bushi_archer', p, 0);
    const yari = world.spawnSquad(0, 'jp_yari_ashigaru', { x: p.x, z: p.z + 3 }, 0);
    const enemy = world.spawnSquad(1, 'en_longbowman', { x: 60, z: 60 }, 0);
    expect(wallRefusal(world, archers, b.id)).toBeNull();
    expect(wallRefusal(world, yari, b.id)).toMatch(/archers/);
    expect(wallRefusal(world, enemy, b.id)).toMatch(/not your wall/);
    const tower = pieces.find((q) => q.type === 'tower')!;
    expect(wallRefusal(world, archers, tower.id)).toMatch(/Only wall pieces/);
    b.state = 'site';
    expect(wallRefusal(world, archers, b.id)).toMatch(/not finished/);
    b.state = 'done';
    // The sim ignores a refused order: the spearmen stay on the ground.
    world.issue({ kind: 'manWall', squadIds: [yari.id], building: b.id });
    run(world, 5);
    expect(wallPhase(yari)).toBeNull();
  });

  it('a right click on an own wall piece orders the selected archers up, or says why not', () => {
    const s = walled(15);
    const { world, walls, pieces } = s;
    const b = walls[0]!;
    const p = insideNear(s, b, 8);
    const archers = world.spawnSquad(0, 'jp_bushi_archer', p, 0);
    const yari = world.spawnSquad(0, 'jp_yari_ashigaru', { x: p.x, z: p.z + 3 }, 0);
    const citizen = world.spawnSquad(0, 'jp_citizen', { x: p.x + 3, z: p.z }, 0);
    const both = manWallOrder(world, [archers, yari, citizen], b);
    expect(both.cmd).toEqual({ kind: 'manWall', squadIds: [archers.id], building: b.id });
    expect(both.refusal).toBeNull();
    expect(both.rest).toEqual([yari, citizen]);
    expect(manWallOrder(world, [yari], b).refusal).toMatch(/archers/);
    // A gate is left to moves: no order, no refusal.
    const gate = pieces.find((q) => q.type === 'gate')!;
    const atGate = manWallOrder(world, [archers], gate);
    expect(atGate.cmd).toBeNull();
    expect(atGate.refusal).toBeNull();
    b.state = 'site';
    const site = manWallOrder(world, [archers], b);
    expect(site.cmd).toBeNull();
    expect(site.refusal).toMatch(/not finished/);
  });

  it('a new order by hand takes the squad down at once', () => {
    const s = walled(8);
    const b = s.walls[0]!;
    const sq = postArchers(s, b);
    const goal = square(s, 8);
    s.world.issue({ kind: 'move', squadIds: [sq.id], target: goal, facing: null, frontage: null });
    run(s.world, 0.2);
    expect(wallPhase(sq)).toBeNull();
    expect(wallLift(sq)).toBe(0);
    for (const so of alive(sq)) expect(onAnyWall(s.walls, so.pos.x, so.pos.z)).toBe(false);
    run(s.world, 20);
    expect(Math.hypot(sq.anchor.x - goal.x, sq.anchor.z - goal.z)).toBeLessThan(4);
  });
});

describe('fighting from the wall', () => {
  it('an archer on the wall hits a target beyond its ground range', () => {
    const s = walled(9);
    const { world } = s;
    const b = s.walls[0]!;
    const sq = postArchers(s, b);
    const mult = wallRangeMult(sq);
    expect(mult).toBeCloseTo(1 + Math.min(WALL_MEN.rangeMax, WALL_MEN.rangePerMeter * b.fort!.height), 6);
    expect(mult).toBeGreaterThan(1);
    const range = RANGED.yumi.range;
    // The target's radius, from a probe squad of the same type far away.
    const probe = world.spawnSquad(1, 'jp_scout', { x: 30, z: 370 }, 0);
    world.step();
    const r = squadCombatOf(probe).radius;
    // Its nearest edge stands halfway between the ground range and the wall range of the nearest man.
    const men = alive(sq);
    const cx = men.reduce((t, so) => t + so.pos.x, 0) / men.length;
    const cz = men.reduce((t, so) => t + so.pos.z, 0) / men.length;
    const ox = cx - s.hall.x;
    const oz = cz - s.hall.z;
    const ol = Math.hypot(ox, oz);
    const along = (d: number) => ({ x: cx + (ox / ol) * d, z: cz + (oz / ol) * d });
    const nearest = (p: { x: number; z: number }) => Math.min(...men.map((so) => Math.hypot(so.pos.x - p.x, so.pos.z - p.z)));
    let d = range * (1 + (mult - 1) * 0.5) + r;
    d += d - nearest(along(d));
    const at = along(d);
    const target = world.spawnSquad(1, 'jp_scout', at, Math.atan2(-ox, -oz));
    world.issue({ kind: 'setStance', squadIds: [target.id, probe.id], stance: 'standGround' });
    world.step();
    const tc = squadCombatOf(target);
    let gap = Infinity;
    for (const so of alive(sq)) gap = Math.min(gap, Math.hypot(so.pos.x - tc.cx, so.pos.z - tc.cz) - tc.radius);
    // Beyond every man's ground range, within the grown one.
    expect(gap).toBeGreaterThan(range);
    expect(gap).toBeLessThan(range * mult);
    const log = run(world, 25);
    const shots = ofKind(log, 'shot').filter((e) => e.squad === sq.id);
    expect(shots.length).toBeGreaterThan(0);
    // Launched from the wall walk.
    expect(Math.min(...shots.map((e) => e.y - world.surfaceY(e.x, e.z)))).toBeGreaterThan(wallWalk(world, b).y);
    const hits = ofKind(log, 'impact').filter((e) => e.target >= 0 && target.soldiers.some((so) => so.id === e.target));
    expect(hits.length).toBeGreaterThan(0);
  });

  it('keeps its men in place when some die, and walks them along when new men join: nobody jumps', () => {
    const s = walled(8);
    const { world } = s;
    const sq = postArchers(s, s.walls[0]!);
    run(world, 3);
    const steps = (seconds: number): number => {
      let most = 0;
      const was = new Map(sq.soldiers.map((so) => [so.id, { ...so.pos }]));
      until(world, seconds, () => {
        for (const so of sq.soldiers) {
          const p = was.get(so.id);
          if (p && so.alive && onAnyWall(s.walls, p.x, p.z)) most = Math.max(most, Math.hypot(so.pos.x - p.x, so.pos.z - p.z));
          was.set(so.id, { ...so.pos });
        }
        return false;
      });
      return most;
    };
    const n = sq.soldiers.length;
    for (const i of [0, 3]) killSoldier(world, combatStateOf(world), sq.soldiers[i]!, sq, null, 'arrow', 0, 0, 0);
    expect(steps(8)).toBeLessThan(0.05);
    // The city fills its ranks again: a new man comes up at his place, the others walk along.
    let most = 0;
    for (let i = 0; i < 40 && alive(sq).length < n; i++) most = Math.max(most, steps(1));
    expect(alive(sq)).toHaveLength(n);
    expect(Math.max(most, steps(8))).toBeLessThan(0.5);
    expect(onWall(sq)).toBe(true);
  });

  it('gives 10% extra HP while posted, exposes both sides and preserves the injury when leaving', () => {
    const s = walled(10);
    const { world } = s;
    const sq = postArchers(s, s.walls[0]!);
    const so = alive(sq)[0]!;
    expect(coverAt(world, so, s.hall.x, s.hall.z)).toBe(0);
    const out = outsideOf(s, s.walls[0]!, 60);
    expect(coverAt(world, so, out.x, out.z)).toBe(0);
    expect(squadCover(world, sq, s.hall.x, s.hall.z)).toBe(0);
    const hp = hpPerMan(sq.type);
    const base = sq.type.squadSize * hp;
    expect(squadHealth(sq).max).toBeCloseTo(1.1 * base);
    expect(takeHp(world, sq, hp, true)).toBe(0);
    expect(squadHealth(sq).hp).toBeCloseTo(1.1 * base - hp);
    expect(healSquad(sq, 5)).toBeCloseTo(5);
    expect(squadHealth(sq).hp).toBeCloseTo(1.1 * base - hp + 5);
    const share = squadHealth(sq).share;
    world.issue({ kind: 'stop', squadIds: [sq.id] });
    world.step();
    expect(onWall(sq)).toBe(false);
    expect(squadHealth(sq).max).toBe(base);
    expect(squadHealth(sq).share).toBeCloseTo(share);
  });

  it('enemies on the ground outside cannot fight the men on the wall', () => {
    const s = walled(11);
    const { world } = s;
    const b = s.walls[0]!;
    const sq = postArchers(s, b);
    const at = outsideOf(s, b, b.d * 0.5 + 3);
    const foe = world.spawnSquad(1, 'en_billman', at, Math.atan2(s.hall.x - at.x, s.hall.z - at.z));
    world.issue({ kind: 'attack', squadIds: [foe.id], target: sq.id });
    const log = run(world, 15, () => {
      for (const so of sq.soldiers) if (so.alive && so.foe !== -1) throw new Error('a man on the wall is in a duel');
      return false;
    });
    expect(onWall(sq)).toBe(true);
    const ids = new Set(sq.soldiers.map((so) => so.id));
    expect(ofKind(log, 'death').filter((e) => ids.has(e.soldier) && e.cause === 'melee')).toHaveLength(0);
  });
});

describe('a razed piece', () => {
  it('drops its men to the ground at the foot, some hurt, and the squad fights on from the ground', () => {
    let on = 0;
    let lost = 0;
    let pool = 0;
    let hurtRuns = 0;
    for (const seed of [12, 13, 14]) {
      const s = walled(seed);
      const { world, city } = s;
      const b = s.walls[0]!;
      const sq = postArchers(s, b);
      const mine = alive(sq).filter((so) => onPiece(b, so.pos.x, so.pos.z));
      const h = hpPerMan(sq.type);
      const hpOf = () => alive(sq).length * h - sq.hurt;
      const before = hpOf();
      razeBuilding(world, b);
      world.step();
      expect(wallPhase(sq)).toBeNull();
      expect(wallLift(sq)).toBe(0);
      const inside = cityInside(world, city);
      for (const so of alive(sq)) {
        expect(onAnyWall(s.walls.filter((q) => q.state !== 'razed'), so.pos.x, so.pos.z)).toBe(false);
        expect(world.map.nav.isWalkable(so.pos.x, so.pos.z)).toBe(true);
        if (inside !== null && !onPiece(b, so.pos.x, so.pos.z)) expect(insideAt(inside, so.pos.x, so.pos.z)).toBe(true);
      }
      on += mine.length;
      pool += mine.length * h;
      lost += before - hpOf();
      // Round 13c (siege2): some hurt means the pool took the fall (a hurt man, or a man dead), not Soldier.wounds.
      if (before - hpOf() > 0) hurtRuns++;
      expect(isHurt(sq) || alive(sq).length < sq.soldiers.length).toBe(before - hpOf() > 0);
      expect(sq.order.kind).toBe('hold');
    }
    // Round 13b (siegetune): the fall is squad pool damage (fallKill + half fallWound of a man's base HP
    // for each man who fell, no rng), about 15 percent of the fallen men's HP.
    expect(on).toBeGreaterThan(10);
    expect(lost).toBeGreaterThan(0);
    expect(hurtRuns).toBeGreaterThan(0);
    expect(lost / pool).toBeLessThan(0.6);
  });
});
