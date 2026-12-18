// Combat scenarios on flat test ground (TECH 15): melee, archers, charges and bracing, cannon,
// fights to the end (there is no morale), events, squad removal and determinism.

import { describe, expect, it } from 'vitest';
import { RANGED, MELEE } from '../../src/data/weapons';
import { hitChanceLabel } from '../../src/sim/combat';
import { HIT } from '../../src/sim/combat/tables';
import { aimRoundShot } from '../../src/sim/combat/artillery';
import { killSoldier } from '../../src/sim/combat/damage';
import { volleyCadence } from '../../src/sim/combat/ranged';
import { combatStateOf } from '../../src/sim/combat/state';
import type { Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { aliveOf, firstTime, flatWorld, ofKind, run, type Logged } from './combatHelpers';

/** Distance from (x, z) to the nearest living soldier of `sq`. */
function nearestDist(sq: Squad, x: number, z: number): number {
  let best = Infinity;
  for (const so of sq.soldiers) if (so.alive) best = Math.min(best, Math.hypot(so.pos.x - x, so.pos.z - z));
  return best;
}

function centroid(sq: Squad): { x: number; z: number } {
  let x = 0;
  let z = 0;
  let n = 0;
  for (const so of sq.soldiers) {
    if (!so.alive) continue;
    x += so.pos.x;
    z += so.pos.z;
    n++;
  }
  return { x: x / n, z: z / n };
}

/** Two 12-man infantry squads 32 m apart; A attacks B. */
function infantryFight(seed: number): { world: World; a: Squad; b: Squad } {
  const world = flatWorld(seed);
  const a = world.spawnSquad(0, 'en_man_at_arms', { x: 120, z: 80 }, 0);
  const b = world.spawnSquad(1, 'eg_fatimid_guard', { x: 120, z: 112 }, Math.PI);
  world.issue({ kind: 'attack', squadIds: [a.id], target: b.id });
  return { world, a, b };
}

describe('melee', () => {
  // Play-test round 10 (gang-up: free men close on an enemy, up to 3 on one, the extra men from his
  // flank): was 60 to 200 s.
  it('a 12 vs 12 infantry melee ends when one squad is destroyed, 15 to 150 s after the first blow', () => {
    for (const seed of [1, 3, 4]) {
      const { world, a, b } = infantryFight(seed);
      const log = run(world, 400, (l) => l.some((x) => x.e.kind === 'squadDestroyed'));
      const firstSwing = firstTime(log, 'swing');
      const end = firstTime(log, 'squadDestroyed');
      expect(firstSwing).toBeGreaterThan(0);
      expect(end).toBeGreaterThan(0);
      const melee = end - firstSwing;
      expect(melee).toBeGreaterThan(15);
      expect(melee).toBeLessThan(150);
      // One side is wiped out; the winner still stands. Nobody runs on its own.
      expect(a.destroyed && b.destroyed).toBe(false);
      expect(a.destroyed || b.destroyed).toBe(true);
      expect(a.retreating || b.retreating).toBe(false);
      // Every swing event names two living-or-just-killed soldiers of opposing squads.
      for (const s of ofKind(log, 'swing')) {
        expect(world.squadOfSoldier(s.attacker)!.owner).not.toBe(world.squadOfSoldier(s.target)!.owner);
      }
    }
  });

  it('duellists hold their spacing facing each other', () => {
    const { world, a, b } = infantryFight(2);
    run(world, 30);
    let pairs = 0;
    let fighting = 0;
    for (const so of a.soldiers) {
      if (!so.alive || so.foe === -1) continue;
      fighting++;
      const foe = world.soldier(so.foe)!;
      if (foe.foe !== so.id) continue;
      pairs++;
      const d = Math.hypot(foe.pos.x - so.pos.x, foe.pos.z - so.pos.z);
      const want = 0.8 * Math.max(MELEE[a.type.melee].reach, MELEE[b.type.melee].reach);
      expect(Math.abs(d - want)).toBeLessThan(0.6);
      const face = Math.atan2(foe.pos.x - so.pos.x, foe.pos.z - so.pos.z);
      let diff = Math.abs(face - so.facing) % (Math.PI * 2);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      expect(diff).toBeLessThan(0.35);
    }
    expect(pairs).toBeGreaterThan(0);
    expect(fighting).toBeGreaterThan(2);
    expect(a.engaged).toBe(true);
    expect(b.engaged).toBe(true);
  });

  it('dead soldiers stay where they fell', () => {
    const { world, a, b } = infantryFight(5);
    const fallen = new Map<number, { x: number; z: number }>();
    for (let t = 0; t < 20 * 120; t++) {
      world.step();
      for (const sq of [a, b]) {
        for (const so of sq.soldiers) {
          if (so.alive) continue;
          const at = fallen.get(so.id);
          if (at === undefined) fallen.set(so.id, { x: so.pos.x, z: so.pos.z });
          else {
            expect(so.pos.x).toBe(at.x);
            expect(so.pos.z).toBe(at.z);
            expect(so.diedAt).toBeGreaterThan(0);
            expect(so.foe).toBe(-1);
          }
        }
      }
    }
    expect(fallen.size).toBeGreaterThan(3);
  });
});

describe('archers', () => {
  it('kill something at 34 m and never shoot beyond range', () => {
    const world = flatWorld(7);
    const archers = world.spawnSquad(0, 'jp_bushi_archer', { x: 120, z: 60 }, 0);
    const target = world.spawnSquad(1, 'en_billman', { x: 120, z: 95.3 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'standGround' });
    const range = RANGED.yumi.range;
    let shots = 0;
    let seq = 0;
    for (let t = 0; t < 20 * 60; t++) {
      world.step();
      seq = world.events.forEachSince(seq, (e) => {
        if (e.kind !== 'shot') return;
        shots++;
        const s = world.soldier(e.shooter)!;
        expect(world.squadOfSoldier(s.id)).toBe(archers);
        expect(nearestDist(target, s.pos.x, s.pos.z)).toBeLessThanOrEqual(range + 1e-6);
        expect(e.weapon).toBe('yumi');
      });
    }
    expect(shots).toBeGreaterThan(40);
    expect(aliveOf(world, target.id)).toBeLessThan(16);
    // Arrows that hit ended on their target soldier; misses on the ground.
    // Round 13: the pool may finish the target inside the minute; then the archers stand.
    expect(target.destroyed || archers.soldiers.some((s) => s.action === 'aim' || s.action === 'reload' || s.action === 'fire')).toBe(true);
  });

  it('do not shoot at a squad out of range', () => {
    const world = flatWorld(8);
    world.spawnSquad(0, 'jp_bushi_archer', { x: 120, z: 40 }, 0);
    const target = world.spawnSquad(1, 'en_billman', { x: 120, z: 40 + 80 + 1.3 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'standGround' });
    const log = run(world, 30);
    expect(ofKind(log, 'shot')).toHaveLength(0);
    expect(world.projectiles).toHaveLength(0);
  });

  it('under an attack order move to 85 percent of range, then stop and shoot', () => {
    const world = flatWorld(9);
    const archers = world.spawnSquad(0, 'jp_bushi_archer', { x: 120, z: 20 }, 0);
    const target = world.spawnSquad(1, 'en_billman', { x: 120, z: 160 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [archers.id], target: target.id });
    const log = run(world, 120, (l) => l.some((x) => x.e.kind === 'shot'));
    const shot = ofKind(log, 'shot')[0];
    expect(shot).toBeDefined();
    const c = centroid(archers);
    const tc = centroid(target);
    const gap = Math.hypot(c.x - tc.x, c.z - tc.z);
    expect(gap).toBeLessThan(RANGED.yumi.range + 2);
    run(world, 30, () => archers.path.length === 0);
    expect(archers.path).toHaveLength(0);
    const stopGap = Math.hypot(centroid(archers).x - tc.x, centroid(archers).z - tc.z);
    expect(stopGap).toBeGreaterThan(0.85 * RANGED.yumi.range - 6);
    expect(stopGap).toBeLessThan(0.85 * RANGED.yumi.range + 6);
  });

  it('label hit chances from the shot formula', () => {
    const world = flatWorld(10);
    const archers = world.spawnSquad(0, 'jp_bushi_archer', { x: 120, z: 40 }, 0);
    const near = world.spawnSquad(1, 'en_billman', { x: 120, z: 60 }, Math.PI);
    const far = world.spawnSquad(1, 'en_billman', { x: 60, z: 40 + 66 }, Math.PI);
    const horse = world.spawnSquad(1, 'jp_mounted_samurai', { x: 128, z: 48 }, Math.PI);
    const melee = world.spawnSquad(0, 'jp_sohei', { x: 160, z: 20 }, 0);
    expect(hitChanceLabel(world, archers, near)).toBe('Medium');
    expect(hitChanceLabel(world, archers, horse)).toBe('High');
    expect(hitChanceLabel(world, melee, near)).toBeNull();
    const out = world.spawnSquad(1, 'en_billman', { x: 120, z: 200 }, Math.PI);
    expect(hitChanceLabel(world, archers, out)).toBeNull();
    const label = hitChanceLabel(world, archers, far);
    expect(label === 'Low' || label === null).toBe(true);
  });
});

describe('volleys', () => {
  it('fire by rank: the front rank together, the next rank later', () => {
    const world = flatWorld(11);
    const guns = world.spawnSquad(0, 'en_musketeer', { x: 120, z: 80 }, 0);
    const target = world.spawnSquad(1, 'en_billman', { x: 120, z: 110 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [guns.id], target: target.id });
    const slotAtShot = new Map<number, number>();
    const log: Logged[] = [];
    let seq = 0;
    for (let t = 0; t < 20 * 40; t++) {
      world.step();
      seq = world.events.forEachSince(seq, (e) => {
        log.push({ e, time: world.time });
        if (e.kind === 'shot') slotAtShot.set(e.shooter, world.soldier(e.shooter)!.slot);
      });
    }
    const shots = log.filter((l) => l.e.kind === 'shot');
    expect(shots.length).toBeGreaterThanOrEqual(12);
    const slotOf = (s: Logged): number => slotAtShot.get((s.e as { shooter: number }).shooter)!;
    // Play-test round 9: the whole front rank fires within VOLLEY_JITTER of its first shot.
    const t0 = shots[0]!.time;
    const first = shots.filter((s) => s.time - t0 < 0.3);
    expect(first.length).toBe(guns.files);
    for (const s of first) expect(slotOf(s)).toBeLessThan(guns.files);
    // The rear rank fires over the front before the next reload cycle.
    const later = shots.filter((s) => s.time - t0 >= 0.3);
    const t1 = later[0]!.time;
    const cadence = volleyCadence(RANGED.musket, 2);
    expect(t1 - t0).toBeGreaterThan(cadence - 0.5);
    expect(t1 - t0).toBeLessThan(cadence + 1);
    const second = later.filter((s) => s.time - t1 < 0.3);
    expect(second.length).toBe(guns.files);
    for (const s of second) expect(slotOf(s)).toBeGreaterThanOrEqual(guns.files);
    // Then the front rank again once it has reloaded.
    const third = later.filter((s) => s.time - t1 >= 0.3);
    expect(third[0]!.time - t0).toBeGreaterThan(RANGED.musket.reloadMin - 0.5);
    expect(third[0]!.time - t0).toBeLessThan(RANGED.musket.reloadMax + 2);
    for (const s of third.slice(0, 3)) expect(slotOf(s)).toBeLessThan(guns.files);
  });

  it("Japan's gunners hold their files through both shots", () => {
    const world = flatWorld(12);
    const guns = world.spawnSquad(0, 'jp_teppo_ashigaru', { x: 120, z: 80 }, 0);
    const target = world.spawnSquad(1, 'en_billman', { x: 120, z: 110 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [guns.id], target: target.id });
    const original = guns.soldiers.map((s) => s.slot);
    const log = run(world, 3.5);
    const shooters = ofKind(log, 'shot').map((s) => s.shooter);
    expect(new Set(shooters).size).toBe(guns.soldiers.length);
    expect(guns.soldiers.map((s) => s.slot)).toEqual(original);
  });
});

describe('charges', () => {
  it('braced spears stop a cavalry charge and cost the cavalry', () => {
    const world = flatWorld(13);
    const knights = world.spawnSquad(0, 'en_knight', { x: 120, z: 40 }, 0);
    const spears = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 120, z: 120 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [spears.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [knights.id], target: spears.id });
    let braced = false;
    let topSpeed = 0;
    const log = run(world, 40, (l) => {
      for (const so of knights.soldiers) topSpeed = Math.max(topSpeed, so.speed);
      if (spears.soldiers.some((s) => s.action === 'brace')) braced = true;
      return l.some((x) => x.e.kind === 'chargeImpact');
    });
    const impact = ofKind(log, 'chargeImpact')[0]!;
    expect(impact).toBeDefined();
    expect(braced).toBe(true);
    expect(impact.braced).toBe(true);
    expect(impact.squad).toBe(knights.id);
    expect(impact.target).toBe(spears.id);
    expect(impact.force).toBeGreaterThan(3);
    // The burst: close to chargeSpeed in the last meters.
    expect(topSpeed).toBeGreaterThan(knights.type.runSpeed + 2);
    expect(knights.charging).toBe(false);
    const hurt = log.filter(
      (l) => (l.e.kind === 'death' || l.e.kind === 'knockdown') && l.e.squad === knights.id,
    ).length;
    expect(hurt).toBeGreaterThan(0);
    // Riders that fell lie still for the knockdown.
    const down = knights.soldiers.filter((s) => s.alive && s.action === 'knockdown');
    for (const so of down) expect(so.speed).toBe(0);
  });

  it('unbraced infantry hit by cavalry get knocked down', () => {
    const world = flatWorld(14);
    const knights = world.spawnSquad(0, 'en_knight', { x: 120, z: 40 }, 0);
    const bows = world.spawnSquad(1, 'en_longbowman', { x: 120, z: 120 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [bows.id], stance: 'holdFire' });
    world.issue({ kind: 'attack', squadIds: [knights.id], target: bows.id });
    const log = run(world, 40, (l) => l.some((x) => x.e.kind === 'chargeImpact'));
    const impact = ofKind(log, 'chargeImpact')[0]!;
    expect(impact.braced).toBe(false);
    run(world, 1, undefined, log);
    const knocked = ofKind(log, 'knockdown').filter((k) => k.squad === bows.id);
    expect(knocked.length).toBeGreaterThan(0);
    for (const k of knocked) expect(Math.hypot(k.dirX, k.dirZ)).toBeCloseTo(1);
    // Knocked-down men cannot fight until they are up.
    const down = bows.soldiers.filter((s) => s.alive && s.action === 'knockdown');
    for (const so of down) expect(so.foe).toBe(-1);
  });
});

describe('charges that cannot hit home', () => {
  it('end after their run-in time so the riders fight on as usual', () => {
    const world = flatWorld(22);
    const nav = world.map.nav;
    // A wall across the field between the knights and their target.
    for (let cx = 0; cx < nav.cols; cx++) nav.setCell(cx, 50, 0);
    const knights = world.spawnSquad(0, 'en_knight', { x: 120, z: 82 }, 0);
    const target = world.spawnSquad(1, 'en_billman', { x: 120, z: 106 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [knights.id], target: target.id });
    run(world, 0.2);
    expect(knights.charging).toBe(true);
    const log = run(world, 12);
    expect(ofKind(log, 'chargeImpact')).toHaveLength(0);
    expect(knights.charging).toBe(false);
    expect(knights.order.kind).toBe('attack');
    for (const so of knights.soldiers) expect(nav.isWalkable(so.pos.x, so.pos.z)).toBe(true);
  });
});

describe('artillery', () => {
  it('a round shot down a column kills more than one man', () => {
    const world = flatWorld(15);
    const gun = world.spawnSquad(0, 'en_saker', { x: 120, z: 40 }, 0);
    const col = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 120, z: 140 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [gun.id], stance: 'holdFire' });
    world.issue({ kind: 'setStance', squadIds: [col.id], stance: 'standGround' });
    // Re-form the spearmen as a column 2 files wide, front facing the gun.
    world.issue({ kind: 'move', squadIds: [col.id], target: { x: 120, z: 140 }, facing: Math.PI, frontage: 1 });
    run(world, 30, () => !col.moving);
    expect(col.files).toBe(2);
    const cs = combatStateOf(world);
    const w = RANGED.cannon;
    const mx = gun.gun!.pos.x;
    const mz = gun.gun!.pos.z + 1.4;
    // Round 13: the hit roll is made at the gun (fireRoundShot); a ball marked as a hit on the column.
    aimRoundShot(world, cs, gun, gun.soldiers[0]!, w, mx, mz, 120, 165, col, HIT);
    const log = run(world, 4);
    const deaths = ofKind(log, 'death').filter((d) => d.cause === 'roundshot');
    expect(deaths.length).toBeGreaterThan(1);
    for (const d of deaths) {
      expect(d.squad).toBe(col.id);
      expect(d.force).toBe(1);
    }
    expect(ofKind(log, 'impact').some((i) => i.projectileKind === 'roundshot')).toBe(true);
    expect(world.projectiles).toHaveLength(0);
  });

  it('fires round shot at range and canister up close; moving limbers the gun, standing sets it up', () => {
    const world = flatWorld(16);
    const gun = world.spawnSquad(0, 'en_saker', { x: 120, z: 30 }, 0);
    const far = world.spawnSquad(1, 'en_billman', { x: 120, z: 30 + 0.8 * RANGED.cannon.range }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [far.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [gun.id], target: far.id });
    let log = run(world, 8);
    const shot = ofKind(log, 'shot')[0];
    expect(shot).toBeDefined();
    expect(shot!.weapon).toBe('cannon');
    expect(gun.gun!.firedAt).toBeGreaterThan(0);
    expect(gun.soldiers.some((s) => s.action === 'reload')).toBe(true);
    expect(ofKind(log, 'bounce').length + ofKind(log, 'impact').length).toBeGreaterThan(0);

    // Move: limbered while moving, then four seconds of setup, overlapping the final turn.
    world.issue({ kind: 'move', squadIds: [gun.id], target: { x: 100, z: 30 }, facing: 0, frontage: null });
    run(world, 1);
    expect(gun.gun!.deployed).toBe(false);
    expect(gun.gun!.pos.x).toBeCloseTo(gun.anchor.x);
    log = run(world, 60, () => gun.path.length === 0 && gun.order.kind === 'hold');
    expect(gun.gun!.deployed).toBe(false);
    expect(gun.gun!.setupLeft).toBeGreaterThan(0);
    expect(gun.gun!.setupLeft).toBeLessThanOrEqual(4);
    run(world, 4.1);
    expect(gun.gun!.deployed).toBe(true);

    // Canister inside 32 m.
    const near = world.spawnSquad(1, 'en_billman', { x: 100, z: 55 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [near.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [gun.id], target: near.id });
    log = run(world, 60, (l) => l.some((x) => x.e.kind === 'canister'));
    const can = ofKind(log, 'canister')[0];
    expect(can).toBeDefined();
    expect(can!.squad).toBe(gun.id);
  });
});

describe('no morale', () => {
  it('heavy losses never make a squad break: it keeps its formation and takes orders', () => {
    const world = flatWorld(17);
    const sq = world.spawnSquad(0, 'en_billman', { x: 120, z: 120 }, 0);
    world.spawnSquad(1, 'en_man_at_arms', { x: 220, z: 20 }, Math.PI);
    const cs = combatStateOf(world);
    for (let i = 0; i < 13; i++) killSoldier(world, cs, sq.soldiers[15 - i]!, sq, null, 'melee', 120, 100, 0.3);
    run(world, 1);
    expect(sq.destroyed).toBe(false);
    expect(sq.retreating).toBe(false);
    expect(sq.formation).toBe('tight');
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 140, z: 140 }, facing: null, frontage: null });
    run(world, 0.1);
    expect(sq.order.kind).toBe('move');
  });
});

describe('events and squads', () => {
  it('events have increasing seq and the tick they happened in', () => {
    const { world } = infantryFight(6);
    let last = 0;
    let lastTick = 0;
    let n = 0;
    let seq = 0;
    for (let t = 0; t < 20 * 90; t++) {
      const tick = world.tick;
      world.step();
      seq = world.events.forEachSince(seq, (e) => {
        expect(e.seq).toBe(last + 1);
        expect(e.tick).toBe(tick);
        expect(e.tick).toBeGreaterThanOrEqual(lastTick);
        last = e.seq;
        lastTick = e.tick;
        n++;
      });
    }
    expect(n).toBeGreaterThan(50);
  });

  it('destroyed squads leave world.squads at the end of the tick', () => {
    const world = flatWorld(20);
    const victim = world.spawnSquad(1, 'en_saker', { x: 120, z: 120 }, 0);
    const hunter = world.spawnSquad(0, 'jp_sohei', { x: 120, z: 90 }, 0);
    world.issue({ kind: 'attack', squadIds: [hunter.id], target: victim.id });
    run(world, 0.1);
    const cs = combatStateOf(world);
    for (const so of victim.soldiers) killSoldier(world, cs, so, victim, hunter, 'melee', 120, 110, 0.3);
    expect(victim.destroyed).toBe(true);
    expect(world.squads).toContain(victim);
    const log = run(world, 0.05);
    void log;
    expect(world.squads).not.toContain(victim);
    expect(world.getSquad(victim.id)).toBeUndefined();
    expect(hunter.kills).toBe(4);
    let seen = 0;
    world.events.forEachSince(0, (e) => {
      if (e.kind === 'squadDestroyed' && e.squad === victim.id) {
        seen++;
        expect(e.owner).toBe(1);
      }
    });
    expect(seen).toBe(1);
    run(world, 1);
    expect(hunter.order.kind).toBe('hold');
    expect(hunter.target).toBe(-1);
  });

  it('kills raise veterancy ranks at 10, 25 and 50', () => {
    const world = flatWorld(21);
    const vet = world.spawnSquad(0, 'jp_sohei', { x: 60, z: 60 }, 0);
    const cs = combatStateOf(world);
    for (let i = 0; i < 4; i++) {
      const v = world.spawnSquad(1, 'en_billman', { x: 160, z: 40 + i * 30 }, 0);
      for (const so of v.soldiers) killSoldier(world, cs, so, v, vet, 'melee', 160, 30, 0.3);
    }
    expect(vet.kills).toBe(64);
    expect(vet.rank).toBe(3);
    const ranks: number[] = [];
    world.events.forEachSince(0, (e) => {
      if (e.kind === 'rankUp') ranks.push(e.rank);
    });
    expect(ranks).toEqual([1, 2, 3]);
  });
});

describe('determinism', () => {
  function battle(seed: number): string {
    const world = flatWorld(seed, 300);
    const mine = [
      world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 100 }, 0),
      world.spawnSquad(0, 'jp_sohei', { x: 140, z: 100 }, 0),
      world.spawnSquad(0, 'jp_bushi_archer', { x: 130, z: 85 }, 0),
      world.spawnSquad(0, 'jp_teppo_ashigaru', { x: 110, z: 85 }, 0),
      world.spawnSquad(0, 'jp_mounted_samurai', { x: 160, z: 90 }, 0),
      world.spawnSquad(0, 'jp_kunikuzushi', { x: 130, z: 70 }, 0),
    ];
    const theirs = [
      world.spawnSquad(1, 'en_billman', { x: 120, z: 150 }, Math.PI),
      world.spawnSquad(1, 'en_man_at_arms', { x: 140, z: 150 }, Math.PI),
      world.spawnSquad(1, 'en_longbowman', { x: 130, z: 165 }, Math.PI),
      world.spawnSquad(1, 'en_musketeer', { x: 110, z: 165 }, Math.PI),
      world.spawnSquad(1, 'en_knight', { x: 160, z: 160 }, Math.PI),
    ];
    world.issue({ kind: 'attack', squadIds: [mine[0]!.id, mine[1]!.id], target: theirs[1]!.id });
    world.issue({ kind: 'attack', squadIds: [mine[4]!.id], target: theirs[2]!.id });
    world.issue({ kind: 'attack', squadIds: [theirs[4]!.id], target: mine[2]!.id });
    const log = run(world, 60);
    const state = world.squads.map((s) => [s.id, s.suppression.toFixed(6), s.soldiers.map((so) => `${so.pos.x.toFixed(6)},${so.pos.z.toFixed(6)},${so.alive}`)]);
    return JSON.stringify(log.map((l) => l.e)) + JSON.stringify(state);
  }

  it('the same seed and commands give the same battle', () => {
    const a = battle(31);
    const b = battle(31);
    expect(a.length).toBeGreaterThan(1000);
    expect(a).toBe(b);
    expect(battle(32)).not.toBe(a);
  });
});
