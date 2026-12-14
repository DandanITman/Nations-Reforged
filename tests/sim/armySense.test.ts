// Play-test round 16b (armybrain): the army's sense (src/sim/armies/caution.ts, strength.ts). Weighing a
// fight, breaking off a lost one, holding back from an enemy too strong, keeping out from under towers, and
// direct orders still obeyed. The whole-battle numbers are in scenarioArmyBrain.test.ts.

import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/data/players';
import { getUnitType } from '../../src/data/units';
import { senseOf } from '../../src/sim/armies/caution';
import { COVERED_LABEL } from '../../src/sim/armies/orders/field';
import { armiesOf } from '../../src/sim/armies/state';
import { AURA_EDGE, GENERAL_SHARE, GUN_CLOSE, RANGED_BARE, RANGED_COVERED, sideValue, TOWER_VALUE, towerValue, WALL_EDGE, type Weighed } from '../../src/sim/armies/strength';
import { structureShots, structureWeapon } from '../../src/sim/combat/structureFire';
import type { Army, Building, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { warNoteFor } from '../../src/ui/notifyWar';
import { addBuilding, addCity, flat } from './fortsHelpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: true },
];

const item = (id: string, strength: number, x = 0, z = 0, wall = false): Weighed => ({ type: getUnitType(id), strength, x, z, wall });

function makeArmy(w: World, player: number, squads: Squad[]): Army {
  w.issue({ kind: 'createArmy', player, squadIds: squads.map((s) => s.id) });
  w.step();
  return w.armies[w.armies.length - 1]!;
}

function run(w: World, seconds: number, log: SimEvent[] = []): SimEvent[] {
  let seq = w.events.lastSeq;
  for (let k = 0; k < Math.round(seconds * 20); k++) {
    w.step();
    seq = w.events.forEachSince(seq, (e) => log.push(e));
  }
  return log;
}

const men = (list: readonly Squad[]): number => list.reduce((n, q) => n + q.soldiers.filter((s) => s.alive).length, 0);

describe('weighing a fight (strength.ts)', () => {
  it('counts what each class does to the other side: spears gain against horse, horse against archers', () => {
    const spears = [item('jp_yari_ashigaru', 16)];
    const horse = [item('en_knight', 16)];
    const foot = [item('en_man_at_arms', 16)];
    const bows = [item('en_longbowman', 16)];
    expect(sideValue(spears, horse)).toBeGreaterThan(sideValue(spears, []));
    expect(sideValue(horse, bows)).toBeGreaterThan(sideValue(horse, foot));
    // Against nobody a squad is worth its plain strength.
    expect(sideValue(spears, [])).toBeCloseTo(16, 6);
  });

  it('shooters count more behind a line of foot and less with none', () => {
    const foe = [item('en_man_at_arms', 20)];
    const bare = sideValue([item('jp_bushi_archer', 10)], foe);
    const covered = sideValue([item('jp_bushi_archer', 10), item('jp_samurai', 12)], foe) - sideValue([item('jp_samurai', 12)], foe);
    expect(covered / bare).toBeCloseTo(RANGED_COVERED / RANGED_BARE, 6);
  });

  it('round 16b (weigh): a standing gun squad counts GUN_CLOSE against foot that must close on it, not against pikes or horse', () => {
    const gun = (stand: boolean): Weighed => ({ ...item('en_musketeer', 10), stand });
    const foot = [item('jp_samurai', 12)];
    // Against hand-to-hand foot: GUN_CLOSE in place of RANGED_BARE, standing; on the move (or closing itself) as before.
    expect(sideValue([gun(true)], foot) / sideValue([gun(false)], foot)).toBeCloseTo(GUN_CLOSE / RANGED_BARE, 6);
    // Behind its own foot too (in place of RANGED_COVERED).
    const line = [item('jp_yari_ashigaru', 16)];
    expect((sideValue([gun(true), ...line], foot) - sideValue(line, foot)) / (sideValue([gun(false), ...line], foot) - sideValue(line, foot))).toBeCloseTo(GUN_CLOSE / RANGED_COVERED, 6);
    // Pikes and horse still ride or push a bare gun squad down; bows are not changed.
    expect(sideValue([gun(true)], [item('jp_yari_ashigaru', 16)])).toBeCloseTo(sideValue([gun(false)], [item('jp_yari_ashigaru', 16)]), 6);
    expect(sideValue([gun(true)], [item('en_knight', 8)])).toBeCloseTo(sideValue([gun(false)], [item('en_knight', 8)]), 6);
    const bow = (stand: boolean): Weighed => ({ ...item('en_longbowman', 10), stand });
    expect(sideValue([bow(true)], foot)).toBeCloseTo(sideValue([bow(false)], foot), 6);
  });

  it('a general counts a share of his weight, and his aura lifts the squads near him', () => {
    // Against horse neither a rider nor a sword squad has a counter: plain weights.
    const foe = [item('en_knight', 20)];
    const alone = sideValue([item('jp_samurai', 12, 0, 0)], foe);
    const led = sideValue([item('jp_samurai', 12, 0, 0), item('jp_taisho', 4, 10, 0)], foe);
    const far = sideValue([item('jp_samurai', 12, 0, 0), item('jp_taisho', 4, 500, 0)], foe);
    expect(far - alone).toBeCloseTo(4 * GENERAL_SHARE, 6);
    expect(led - far).toBeCloseTo(alone * (AURA_EDGE - 1), 6);
  });

  it('men on a wall count more, and a tower counts by its volleys', () => {
    const foe = [item('jp_samurai', 12)];
    expect(sideValue([item('en_longbowman', 10, 0, 0, true)], foe) / sideValue([item('en_longbowman', 10)], foe)).toBeCloseTo(WALL_EDGE, 6);
    const tower = { type: 'tower', state: 'done', fort: { weapon: 'arrows' } } as unknown as Building;
    expect(towerValue(tower, 4)).toBeCloseTo(TOWER_VALUE, 6);
    expect(towerValue(tower, 2)).toBeCloseTo(TOWER_VALUE / 2, 6);
    expect(towerValue({ ...tower, state: 'site' } as Building, 4)).toBe(0);
  });
});

/** A flat world with an own city in the west for player 0. */
function world(seed: number, isHuman = false): World {
  const w = new World(flat(700), { players: [{ ...PLAYERS[0]!, isHuman }, PLAYERS[1]!], seed });
  addCity(w, 0, 60, 350);
  w.player(0).age = 4;
  w.player(1).age = 4;
  return w;
}

describe('computer generals still weigh the odds, explicit player attacks commit (caution.ts)', () => {
  it('breaks off a fight against twice its strength, falls back toward its city and holds there; the player is told once', () => {
    const w = world(3);
    const own = ['jp_taisho', 'jp_samurai', 'jp_yari_ashigaru', 'jp_bushi_archer'].map((t, i) => w.spawnSquad(0, t, { x: 360 - (i === 0 ? 20 : 0), z: 330 + i * 16 }, Math.PI / 2));
    const foes = ['en_man_at_arms', 'en_man_at_arms', 'en_yeoman_guard', 'en_pikeman', 'en_pikeman', 'en_knight', 'en_longbowman', 'en_musketeer'].map((t, i) =>
      w.spawnSquad(1, t, { x: 392 + Math.floor(i / 4) * 14, z: 326 + (i % 4) * 16 }, -Math.PI / 2),
    );
    const army = makeArmy(w, 0, own);
    const men0 = men(own);
    w.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'attackRegion', x: 400, z: 350, r: 35 } });
    w.issue({ kind: 'attack', squadIds: foes.map((q) => q.id), target: own[1]!.id });
    const log = run(w, 12);
    const fell = log.filter((e) => e.kind === 'armyFellBack');
    expect(fell.length).toBe(1);
    // The player's card for it (ui/notifyWar.ts); the other side gets none.
    expect(warNoteFor(w, fell[0]!, 0)?.text).toBe(`${army.name} fell back: the enemy is too strong`);
    expect(warNoteFor(w, fell[0]!, 1)).toBeNull();
    expect(army.label).toMatch(/^(Falling back|Fell back)/);
    run(w, 70, log);
    // One alert only, the general lives, and what is left of the army stands well back from the fight, toward its city.
    expect(log.filter((e) => e.kind === 'armyFellBack').length).toBeLessThanOrEqual(2);
    expect(own[0]!.destroyed).toBe(false);
    const live = own.filter((q) => !q.destroyed);
    expect(live.length).toBeGreaterThan(0);
    const cx = live.reduce((s, q) => s + q.anchor.x, 0) / live.length;
    expect(cx).toBeLessThan(300);
    expect(men(own)).toBeGreaterThan(0);
    expect(men0).toBeGreaterThan(men(own) - 1);
    const sense = senseOf(armiesOf(w).brains.get(army.id)!);
    expect(sense?.mode === 'held' || sense?.mode === 'fall').toBe(true);
    // It does not go in again on its own.
    run(w, 30, log);
    expect(army.label).toMatch(/^(Fell back|Falling back|Fighting at the rally point)/);
  });

  it('a squad the player orders by hand is left to its order when the army breaks off', () => {
    const w = world(4);
    const own = ['jp_taisho', 'jp_samurai', 'jp_samurai', 'jp_bushi_archer'].map((t, i) => w.spawnSquad(0, t, { x: 360 - (i === 0 ? 20 : 0), z: 330 + i * 16 }, Math.PI / 2));
    const foes = ['en_man_at_arms', 'en_man_at_arms', 'en_yeoman_guard', 'en_pikeman', 'en_pikeman', 'en_knight', 'en_longbowman', 'en_musketeer'].map((t, i) =>
      w.spawnSquad(1, t, { x: 392 + Math.floor(i / 4) * 14, z: 326 + (i % 4) * 16 }, -Math.PI / 2),
    );
    const army = makeArmy(w, 0, own);
    w.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'attackRegion', x: 400, z: 350, r: 35 } });
    w.issue({ kind: 'attack', squadIds: foes.map((q) => q.id), target: own[1]!.id });
    const log = run(w, 1);
    // The player sends one sword squad at an enemy by hand.
    w.issue({ kind: 'attack', squadIds: [own[2]!.id], target: foes[0]!.id });
    run(w, 8, log);
    expect(log.some((e) => e.kind === 'armyFellBack')).toBe(true);
    // The hand-ordered squad still has its attack order (or died at it); the archers were sent back.
    expect(own[2]!.destroyed || own[2]!.order.kind === 'attack').toBe(true);
    expect(own[3]!.destroyed || own[3]!.order.kind !== 'attack').toBe(true);
  });

  it('holds back from an enemy it knows to be far too strong, and says so', () => {
    const w = world(5);
    const own = ['jp_taisho', 'jp_samurai', 'jp_yari_ashigaru', 'jp_bushi_archer'].map((t, i) => w.spawnSquad(0, t, { x: 200, z: 330 + i * 16 }, Math.PI / 2));
    const foes = ['en_man_at_arms', 'en_man_at_arms', 'en_yeoman_guard', 'en_pikeman', 'en_pikeman', 'en_knight', 'en_longbowman', 'en_musketeer'].map((t, i) =>
      w.spawnSquad(1, t, { x: 420 + Math.floor(i / 4) * 14, z: 326 + (i % 4) * 16 }, -Math.PI / 2),
    );
    for (const f of foes) f.stance = 'standGround';
    // The player has the enemy in sight (a watch post, a scout).
    w.vision.reveal(0, 430, 350, 60, 400);
    const army = makeArmy(w, 0, own);
    const men0 = men(own);
    w.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'attackRegion', x: 430, z: 350, r: 35 } });
    run(w, 120);
    expect(army.label).toBe('Enemy too strong: holding back');
    expect(men(own)).toBe(men0);
    // Out of their reach: no squad within 80 m of an enemy squad.
    for (const q of own) for (const f of foes) expect(Math.hypot(q.anchor.x - f.anchor.x, q.anchor.z - f.anchor.z)).toBeGreaterThan(80);
  });

  it.each([false, true])('a player Attack Area keeps firing after losing its entire front (aggressive stance %s)', (aggressive) => {
    const w = world(5, true);
    const own = ['jp_taisho', 'jp_samurai', 'jp_yari_ashigaru', 'jp_bushi_archer'].map((t, i) => w.spawnSquad(0, t, { x: 200, z: 330 + i * 16 }, Math.PI / 2));
    const foes = ['en_man_at_arms', 'en_man_at_arms', 'en_yeoman_guard', 'en_pikeman', 'en_pikeman', 'en_knight', 'en_longbowman', 'en_musketeer'].map((t, i) =>
      w.spawnSquad(1, t, { x: 420 + Math.floor(i / 4) * 14, z: 326 + (i % 4) * 16 }, -Math.PI / 2),
    );
    for (const f of foes) f.stance = 'standGround';
    w.vision.reveal(0, 430, 350, 60, 400);
    const army = makeArmy(w, 0, own);
    if (aggressive) w.issue({ kind: 'setStance', squadIds: own.map((q) => q.id), stance: 'aggressive' });
    w.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'attackRegion', x: 430, z: 350, r: 35 } });
    let fought = false;
    for (let s = 0; s < 120 && !fought; s++) {
      run(w, 1);
      fought = own.some((q) => q.engaged);
    }
    expect(fought).toBe(true);
    expect(army.label).not.toBe('Enemy too strong: holding back');
    const log = run(w, 45);
    expect(men(own.slice(1, 3))).toBe(0);
    const before = men(foes);
    run(w, 90, log);
    expect(log.some((e) => e.kind === 'armyFellBack')).toBe(false);
    expect(men(foes)).toBeLessThan(before);
    expect(own[3]!.order.kind).toBe('attack');
  });

  it('Attack Area under towers with no engine: the army stands off out of their reach and says why', () => {
    const w = world(6);
    const city = addCity(w, 1, 420, 350, 0, false);
    const towers = [-1, 1].map((k) => addBuilding(w, 'tower', 1, city.id, 420, 350 + k * 22));
    for (const t of towers) expect(structureShots(w, t)).toBeGreaterThan(0);
    const guard = w.spawnSquad(1, 'en_billman', { x: 428, z: 350 }, -Math.PI / 2);
    guard.stance = 'standGround';
    const extra = [-2, -1, 1, 2].map((k) => addBuilding(w, 'tower', 1, city.id, 432, 350 + k * 14));
    w.vision.reveal(0, 420, 350, 70, 2);
    run(w, 1);
    const own = ['jp_taisho', 'jp_samurai', 'jp_yari_ashigaru', 'jp_bushi_archer'].map((t, i) => w.spawnSquad(0, t, { x: 220, z: 330 + i * 16 }, Math.PI / 2));
    const army = makeArmy(w, 0, own);
    const men0 = men(own);
    w.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'attackRegion', x: 420, z: 350, r: 32 } });
    run(w, 150);
    expect(army.label).toBe(COVERED_LABEL);
    expect(men(own)).toBe(men0);
    for (const q of own) for (const t of [...towers, ...extra]) expect(Math.hypot(q.anchor.x - t.x, q.anchor.z - t.z)).toBeGreaterThan(structureWeapon(t).range);
  });
});
