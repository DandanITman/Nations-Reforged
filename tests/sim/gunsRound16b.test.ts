// Play-test round 16b, guns ("gunmen in gunpowder age are too weak", docs/feedback16-notes.md "guns"):
// the rules that changed. Gun squads fire past friends who are not right at their muzzles, a loaded man
// who missed his rank's volley fires with the next one, a charge on foot that comes within 15 m gets a
// closing volley from every loaded man (enough hits stop the charge), guns volley at a tower on the
// brain's word and suppress it, and the weapon numbers (deadly up close, fair at full range, paired
// rank volleys with a long reload). The balance itself is measured in scenarioGuns.test.ts.

import { describe, expect, it } from 'vitest';
import { RANGED_COUNTER } from '../../src/data/counters';
import type { PlayerInfo } from '../../src/data/players';
import { getUnitType } from '../../src/data/units';
import { RANGED } from '../../src/data/weapons';
import { slotOf } from '../../src/sim/abilities';
import { planFarmSlots } from '../../src/sim/cities';
import { CANISTER_DAMAGE } from '../../src/sim/combat/constants';
import { CLOSE_VOLLEY, LOF_NEAR, PAST_FRIENDS, cancelAim, lineClear, muzzleClear, volleyStops } from '../../src/sim/combat/ranged';
import { towerSuppression, volleyAt } from '../../src/sim/combat/siegeCover';
import { combatStateOf, squadCombatOf } from '../../src/sim/combat/state';
import { applyFortCommand } from '../../src/sim/forts';
import type { Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatWorld, ofKind, run, type Logged } from './combatHelpers';
import { addBuilding, addCity, flat, makeWorld, rich } from './fortsHelpers';
import { flatMap } from './helpers';

// Both sides are the player's: no AI moves the squads.
const HUMANS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'england', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'japan', color: 0xd63a2f, isHuman: true },
];
const world = (seed: number): World => new World(flatMap(300), { players: HUMANS, seed });
const GUNS = ['jp_teppo_ashigaru', 'eg_tufekci', 'en_musketeer', 'ro_handgunner'] as const;
const shotsOf = (log: Logged[], sq: Squad): Logged[] => log.filter((l) => l.e.kind === 'shot' && l.e.squad === sq.id);
const gapTo = (a: Squad, b: Squad): number => {
  const ac = squadCombatOf(a);
  const bc = squadCombatOf(b);
  return Math.hypot(ac.cx - bc.cx, ac.cz - bc.cz) - ac.radius - bc.radius;
};

describe('gun numbers (round 16b)', () => {
  it('reduces artillery hits while retaining wall damage and fortified musket fire', () => {
    expect(RANGED.cannon).toMatchObject({ damage: 200, structure: 625 });
    expect(RANGED.bombard).toMatchObject({ damage: 215, structure: 1250 });
    expect(CANISTER_DAMAGE).toBe(42);
    expect(RANGED.tower_gun.damage).toBe(130);
  });

  it('gun lines reload slowly after a harder double volley', () => {
    for (const w of [RANGED.musket, RANGED.matchlock]) {
      // About 4 to 5 shots a minute, short of every bow of the age.
      expect(w.reloadMin).toBeGreaterThanOrEqual(12);
      expect(w.reloadMax).toBeLessThanOrEqual(13.5);
      expect(w.range).toBe(39);
      expect(w.range).toBeLessThan(RANGED.yumi.range);
      expect(w.damage).toBe(115);
      expect(w.pierce).toBe(0.9);
      expect(w.falloff).toBe(0.60);
    }
    expect(RANGED.musket.accuracy).toBe(0.93);
    expect(RANGED.matchlock.accuracy).toBe(0.9);
    // A pike block is a big mark; horse rides gunners down.
    expect(RANGED_COUNTER.gun).toEqual({ cav: 0.35, foot: 1.15, spear: 1.2, archer: 1.04 });
    expect(RANGED_COUNTER.archer.gun).toBe(0.95);
  });

  it('every gun squad of the age costs 120 and wears light armour', () => {
    for (const id of GUNS) {
      const t = getUnitType(id);
      expect(t.cost).toEqual({ food: 70, metal: 40, wealth: 10 });
      expect(t.armor).toBe('light');
      expect(t.age).toBe(4);
    }
  });
});

describe('firing past friends (round 16b)', () => {
  it('only a friend within 6 m of the muzzle stops a ball; one further down the line costs aim', () => {
    const w = world(3);
    const guns = w.spawnSquad(0, 'en_musketeer', { x: 150, z: 100 }, 0);
    const far = w.spawnSquad(0, 'en_pikeman', { x: 150, z: 112 }, 0);
    w.issue({ kind: 'setStance', squadIds: [guns.id, far.id], stance: 'holdFire' });
    run(w, 0.2);
    const cs = combatStateOf(w);
    const so = guns.soldiers.find((s) => s.slot === 2)!;
    // The pikes stand 9 m and more ahead of the front rank: the old rule held the shot, the new one does not.
    expect(lineClear(w, cs, guns, so.pos.x, so.pos.z, so.pos.x, 140)).toBe(false);
    expect(muzzleClear(w, cs, guns, so.pos.x, so.pos.z, so.pos.x, 140)).toBe(true);
    // A friend 3 m ahead of the muzzle stops it.
    const near = w.spawnSquad(0, 'en_pikeman', { x: 150, z: 104.5 }, 0);
    w.issue({ kind: 'setStance', squadIds: [near.id], stance: 'holdFire' });
    run(w, 0.2);
    expect(muzzleClear(w, cs, guns, so.pos.x, so.pos.z, so.pos.x, 140)).toBe(false);
    expect(LOF_NEAR).toBe(6);
    expect(PAST_FRIENDS).toBeLessThan(1);
    expect(PAST_FRIENDS).toBeGreaterThanOrEqual(0.5);
  });

  for (const type of GUNS) {
    it(`${type} behind its own pikes keeps volleying at the enemy in front of them`, () => {
      const w = world(5);
      const guns = w.spawnSquad(0, type, { x: 150, z: 100 }, 0);
      const pikes = w.spawnSquad(0, 'en_pikeman', { x: 150, z: 110 }, 0);
      const foe = w.spawnSquad(1, 'jp_yari_ashigaru', { x: 150, z: 132 }, Math.PI);
      w.issue({ kind: 'setStance', squadIds: [pikes.id, foe.id], stance: 'holdFire' });
      w.issue({ kind: 'setStance', squadIds: [guns.id], stance: 'standGround' });
      w.issue({ kind: 'attack', squadIds: [guns.id], target: foe.id });
      const log = run(w, 20);
      // Two ranks, two volleys each in 20 s: about 24 shots (before round 16b: 0 to 6, the line was "blocked").
      expect(shotsOf(log, guns).length).toBeGreaterThanOrEqual(18);
      // And they did not walk off to find a clear line.
      expect(Math.hypot(guns.anchor.x - 150, guns.anchor.z - 100)).toBeLessThan(1);
      // No friendly fire: the pikes are unhurt.
      expect(pikes.soldiers.every((s) => s.alive)).toBe(true);
      expect(foe.soldiers.filter((s) => !s.alive).length).toBeGreaterThanOrEqual(3);
    });
  }
});

describe('loaded men who missed their volley (round 16b)', () => {
  it('a man whose aim was broken fires with the next rank, not a whole round later', () => {
    const w = world(7);
    const guns = w.spawnSquad(0, 'en_musketeer', { x: 150, z: 100 }, 0);
    // Enough targets to survive both ranks and still be there for the interrupted shot.
    const foe = w.spawnSquad(1, 'jp_yari_ashigaru', { x: 150, z: 130 }, Math.PI, 40);
    w.issue({ kind: 'setStance', squadIds: [foe.id], stance: 'holdFire' });
    w.issue({ kind: 'setStance', squadIds: [guns.id], stance: 'standGround' });
    w.issue({ kind: 'attack', squadIds: [guns.id], target: foe.id });
    // The first round: both ranks fire once.
    const log = run(w, 7);
    expect(shotsOf(log, guns).length).toBe(12);
    // The front rank aims again: break one man's aim (as a flinch from a hit does).
    const cs = combatStateOf(w);
    let man = guns.soldiers[0]!;
    let broke = -1;
    for (let t = 0; t < 200 && broke < 0; t++) {
      w.step();
      const a = guns.soldiers.find((s) => s.alive && s.action === 'aim');
      if (a !== undefined) {
        man = a;
        cancelAim(cs, a);
        broke = w.time;
      }
    }
    expect(broke).toBeGreaterThan(0);
    const after = run(w, 7);
    const his = after.filter((l) => l.e.kind === 'shot' && l.e.shooter === man.id);
    // He fires with the other rank's volley, without sitting out a long reload.
    expect(his.length).toBe(1);
    expect(his[0]!.time - broke).toBeLessThan(3);
  });
});

describe('the closing volley (round 16b)', () => {
  /** Guns hold their fire until `foe` (attacking them from 60 m) is 18 m off, then fire at will. The log from then on. */
  function close(seed: number, gun: string, foe: string): { log: Logged[]; guns: Squad; f: Squad; at: number } {
    const w = world(seed);
    const guns = w.spawnSquad(0, gun, { x: 150, z: 100 }, 0);
    const f = w.spawnSquad(1, foe, { x: 150, z: 165 }, Math.PI);
    w.issue({ kind: 'setStance', squadIds: [guns.id], stance: 'holdFire' });
    w.issue({ kind: 'attack', squadIds: [f.id], target: guns.id });
    for (let t = 0; t < 600 && gapTo(guns, f) > 18; t++) w.step();
    w.issue({ kind: 'setStance', squadIds: [guns.id], stance: 'standGround' });
    const at = w.time;
    return { log: run(w, 6), guns, f, at };
  }

  it('foot that charges home is met at 15 m by every loaded man at once', () => {
    expect(CLOSE_VOLLEY).toBe(15);
    let stopped = 0;
    const seeds = [11, 12, 13, 14, 15, 16];
    for (const seed of seeds) {
      const r = close(seed, 'en_musketeer', 'jp_sohei');
      const shots = shotsOf(r.log, r.guns);
      // All twelve fire, within a second and a half of each other, before the Sohei are on them.
      const first = shots[0]!.time;
      const volley = shots.filter((s) => s.time - first < 1.5);
      expect(volley.length).toBeGreaterThanOrEqual(11);
      expect(first - r.at).toBeLessThan(2.5);
      // At that range most balls hit: half the Sohei or more are down.
      const dead = ofKind(r.log, 'death').filter((d) => d.squad === r.f.id && d.cause === 'bullet').length;
      expect(dead).toBeGreaterThanOrEqual(5);
      // Enough hits stop the charge: no impact on the gunners.
      if (ofKind(r.log, 'chargeImpact').filter((e) => e.squad === r.f.id).length === 0) stopped++;
    }
    expect(stopped).toBeGreaterThanOrEqual(seeds.length - 1);
  });

  it('horse closes too fast for it: only the rank whose turn it is fires, and the charge hits home', () => {
    let impacts = 0;
    const seeds = [11, 12, 13, 14];
    for (const seed of seeds) {
      const r = close(seed, 'en_musketeer', 'en_knight');
      const shots = shotsOf(r.log, r.guns).filter((s) => s.time - r.at < 2.5);
      expect(shots.length).toBeLessThanOrEqual(6);
      if (ofKind(r.log, 'chargeImpact').some((e) => e.squad === r.f.id)) impacts++;
      expect(volleyStops(r.f, r.at + 2.5)).toBe(false);
    }
    expect(impacts).toBe(seeds.length);
  });
});

describe('Hold Volley where it pays (round 16b)', () => {
  it('auto-cast (the AI) holds the volley for horse and gives foot the rolling fire', () => {
    // Player 1 of the shared fixture is an AI: its abilities are on auto-cast.
    const w = flatWorld(9, 300);
    const guns = w.spawnSquad(1, 'en_musketeer', { x: 150, z: 100 }, 0);
    w.issue({ kind: 'setStance', squadIds: [guns.id], stance: 'standGround' });
    run(w, 1.5);
    // Nothing in sight: the hold is on, ready for horse.
    expect(slotOf(guns, 'holdVolley')!.on).toBe(true);
    const foot = w.spawnSquad(0, 'jp_sohei', { x: 150, z: 130 }, Math.PI);
    w.issue({ kind: 'setStance', squadIds: [foot.id], stance: 'holdFire' });
    const log = run(w, 4);
    // Foot in range, 30 m off (past the 25 m of the hold): the hold is off and the first rank has fired.
    expect(slotOf(guns, 'holdVolley')!.on).toBe(false);
    expect(shotsOf(log, guns).length).toBeGreaterThanOrEqual(5);
    // A new fight, against horse: the hold is on again, and no shot until they are close.
    const w2 = flatWorld(9, 300);
    const guns2 = w2.spawnSquad(1, 'en_musketeer', { x: 150, z: 100 }, 0);
    w2.issue({ kind: 'setStance', squadIds: [guns2.id], stance: 'standGround' });
    run(w2, 1.5);
    const horse = w2.spawnSquad(0, 'en_knight', { x: 150, z: 137 }, Math.PI);
    w2.issue({ kind: 'setStance', squadIds: [horse.id], stance: 'holdFire' });
    const log2 = run(w2, 6);
    expect(slotOf(guns2, 'holdVolley')!.on).toBe(true);
    expect(shotsOf(log2, guns2).length).toBe(0);
  });
});

describe('guns at a tower (round 16b)', () => {
  it('a gun squad the brain tells to volley at a tower fires at it by rank and suppresses it', () => {
    const w = makeWorld(flat(400), 5);
    w.vision.revealAll = true;
    const city = addCity(w, 0, 200, 220, 0, false);
    addBuilding(w, 'barracks', 0, city.id, 218, 216);
    city.farmSlots = planFarmSlots(w, city);
    rich(w, 0);
    w.player(0).age = 4;
    applyFortCommand(w, { kind: 'fortify', player: 0, city: city.id, layout: 'tight' });
    const pieces = w.buildings.filter((b) => b.city === city.id && (b.type === 'wall' || b.type === 'gate' || b.type === 'tower'));
    // The pieces stand finished but do not shoot (sites), so only the gunners act.
    for (const b of pieces) {
      b.state = b.type === 'tower' ? 'site' : 'done';
      b.integrity = b.maxIntegrity;
    }
    const hall = w.getBuilding(city.townHall)!;
    hall.state = 'site';
    const tower = pieces.find((b) => b.type === 'tower')!;
    tower.state = 'done';
    // It is the target here, not a shooter: no garrison fire.
    tower.fort = tower.fort === null ? null : { ...tower.fort };
    const dx = tower.x - hall.x;
    const dz = tower.z - hall.z;
    const l = Math.hypot(dx, dz);
    const guns = w.spawnSquad(1, 'en_musketeer', { x: tower.x + (dx / l) * 32, z: tower.z + (dz / l) * 32 }, Math.atan2(-dx, -dz));
    w.issue({ kind: 'setStance', squadIds: [guns.id], stance: 'standGround' });
    let seq = w.events.lastSeq;
    let shots = 0;
    let peak = 0;
    for (let t = 0; t < 240; t++) {
      if (t % 20 === 0 && !guns.destroyed) volleyAt(w, guns, tower);
      w.step();
      seq = w.events.forEachSince(seq, (e) => {
        if (e.kind === 'shot' && e.squad === guns.id) shots++;
      });
      peak = Math.max(peak, towerSuppression(w, tower));
    }
    // Before round 16b a gun squad never shot at a tower, and no arrow or ball ever struck one.
    expect(shots).toBeGreaterThanOrEqual(6);
    expect(peak).toBeGreaterThan(0.1);
    // No damage: a ball cannot hurt a wall.
    expect(tower.integrity).toBe(tower.maxIntegrity);
  });
});
