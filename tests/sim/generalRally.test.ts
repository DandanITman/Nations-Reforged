// The general's pre-battle rally and generals that never charge (docs/TECH.md section 33.x): the ride
// along the front with squads cheering as he passes, the point, the advance after it, cancelling on
// enemy contact, no rally without a general, the general behind a Bold storm, and a general in a
// hand-ordered attack following his group instead of charging.

import { describe, expect, it } from 'vitest';
import { RALLY } from '../../src/data/armies';
import type { PlayerInfo } from '../../src/data/players';
import type { Army, ArmyOrder, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addCity, flat, makeWorld } from './fortsHelpers';
import { flatMap } from './helpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
];

function field(seed = 1, size = 480): World {
  const map = flatMap(size);
  map.regions = [
    { id: 0, name: 'West Field', x: 80, z: size / 2 },
    { id: 1, name: 'Red Ford', x: size - 100, z: size / 2 },
  ];
  const w = new World(map, { players: PLAYERS, seed });
  w.vision.revealAll = true;
  return w;
}

function run(w: World, seconds: number, each?: () => boolean | void): void {
  const n = Math.round(seconds * 20);
  for (let t = 0; t < n; t++) {
    w.step();
    if (each?.() === true) return;
  }
}

function makeArmy(w: World, squads: Squad[], player = 0): Army {
  w.issue({ kind: 'createArmy', player, squadIds: squads.map((s) => s.id) });
  w.step();
  return w.armies[w.armies.length - 1]!;
}

function order(w: World, a: Army, o: ArmyOrder): void {
  w.issue({ kind: 'armyOrder', player: a.owner, army: a.id, order: o });
  w.step();
}

/** Squads in a loose block around (x, z) facing +x. */
function spawn(w: World, owner: number, types: string[], x: number, z: number): Squad[] {
  return types.map((t, i) => w.spawnSquad(owner, t, { x: x - Math.floor(i / 3) * 14, z: z + ((i % 3) - 1) * 16 }, Math.PI / 2));
}

const FIGHTERS = ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai', 'jp_bushi_archer'];
const isGeneral = (q: Squad): boolean => q.type.special === 'general';
const cheering = (q: Squad): boolean => q.soldiers.some((s) => s.alive && s.action === 'cheer');

describe('the rally before an attack', () => {
  it('the general rides past every squad, they cheer, he points, then the army advances', () => {
    const w = field(3);
    // The army stands inside a wide Attack Area circle, the enemy 190 m on: seen, far enough for the rally.
    const s = spawn(w, 0, ['jp_taisho', ...FIGHTERS], 230, 240);
    const g = s[0]!;
    const fighters = s.slice(1);
    const foe = w.spawnSquad(1, 'en_billman', { x: 420, z: 240 }, -Math.PI / 2);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'attackRegion', x: 330, z: 240, r: 110 });
    const labels: string[] = [];
    const cheeredBeforePoint = new Set<number>();
    let pointAt = -1;
    let rideStart = -1;
    let firstAttack = -1;
    let maxMult = 1;
    let pointAhead = Number.NaN;
    run(w, 90, () => {
      if (labels[labels.length - 1] !== a.label) labels.push(a.label);
      if (a.label === 'Rallying the troops' && rideStart < 0) rideStart = w.time;
      maxMult = Math.max(maxMult, g.speedMult);
      if (pointAt < 0) for (const q of fighters) if (cheering(q)) cheeredBeforePoint.add(q.id);
      if (pointAt < 0 && g.soldiers[0]!.action === 'point') {
        pointAt = w.time;
        // How far in front of the fighters' centre (toward the foe) the general points.
        const cx = fighters.reduce((v, q) => v + q.anchor.x, 0) / fighters.length;
        pointAhead = g.anchor.x - cx;
      }
      if (firstAttack < 0 && fighters.some((q) => q.order.kind === 'attack' && q.order.target === foe.id)) firstAttack = w.time;
      return firstAttack >= 0 && w.time > firstAttack + 3;
    });
    expect(labels).toContain('Rallying the troops');
    expect(labels).toContain('Forward!');
    expect(labels.indexOf('Rallying the troops')).toBeLessThan(labels.indexOf('Forward!'));
    // He rode at a canter, and his pace is back to normal after.
    expect(maxMult).toBeGreaterThan(1);
    expect(g.speedMult).toBe(1);
    // Every squad cheered as he passed, before the point.
    expect(cheeredBeforePoint.size).toBe(fighters.length);
    // The point came within the rally's time, in front of the army.
    expect(pointAt).toBeGreaterThan(rideStart);
    expect(pointAt - rideStart).toBeLessThan(RALLY.rideMax + RALLY.toPointMax + 0.5);
    expect(pointAhead).toBeGreaterThan(4);
    // Then the army attacked, after the point.
    expect(firstAttack).toBeGreaterThan(pointAt + RALLY.point - 0.2);
    expect(firstAttack - rideStart).toBeLessThan(16);
    // The general never took an attack order himself.
    expect(g.order.kind).not.toBe('attack');
  });

  it('enemies coming close cancel the rally at once; it does not run again for the order', () => {
    const w = field(5);
    const s = spawn(w, 0, ['jp_taisho', ...FIGHTERS], 230, 240);
    const g = s[0]!;
    w.spawnSquad(1, 'en_billman', { x: 420, z: 240 }, -Math.PI / 2);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'attackRegion', x: 330, z: 240, r: 110 });
    run(w, 30, () => a.label === 'Rallying the troops');
    expect(a.label).toBe('Rallying the troops');
    run(w, 1);
    // Raiders ride up to 40 m from the army.
    const near = w.spawnSquad(1, 'en_billman', { x: s[1]!.anchor.x + 40, z: s[1]!.anchor.z + 10 }, -Math.PI / 2);
    let cancelledAt = -1;
    let again = false;
    let attacked = false;
    const t0 = w.time;
    run(w, 20, () => {
      if (cancelledAt < 0 && a.label !== 'Rallying the troops' && a.label !== 'Forward!') cancelledAt = w.time;
      else if (cancelledAt >= 0 && (a.label === 'Rallying the troops' || a.label === 'Forward!')) again = true;
      if (s.some((q) => q.order.kind === 'attack')) attacked = true;
    });
    expect(cancelledAt).toBeGreaterThan(0);
    expect(cancelledAt - t0).toBeLessThan(ARMY_THINK + 0.2);
    expect(again).toBe(false);
    expect(attacked).toBe(true);
    expect(g.speedMult).toBe(1);
    expect(g.order.kind).not.toBe('attack');
    expect(near.destroyed || s.some((q) => q.target === near.id || (q.order.kind === 'attack' && q.order.target === near.id))).toBe(true);
  });

  it('Attack Area: the rally runs on the approach once the enemy in the circle is in sight, then the army attacks', () => {
    const w = field(4);
    const s = spawn(w, 0, ['jp_taisho', ...FIGHTERS], 60, 240);
    const foe = w.spawnSquad(1, 'en_billman', { x: 420, z: 240 }, -Math.PI / 2);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'attackRegion', x: 420, z: 240, r: 35 });
    const labels: string[] = [];
    let rallyD = Number.NaN;
    let attacked = false;
    run(w, 400, () => {
      if (labels[labels.length - 1] !== a.label) labels.push(a.label);
      if (a.label === 'Rallying the troops' && rallyD !== rallyD) rallyD = Math.hypot(s[1]!.anchor.x - 420, s[1]!.anchor.z - 240);
      attacked = s.some((q) => q.order.kind === 'attack' && q.order.target === foe.id);
      return attacked;
    });
    expect(labels[0]).toBe('Marching to the area');
    expect(labels).toContain('Rallying the troops');
    expect(labels).toContain('Forward!');
    expect(rallyD).toBeLessThan(170);
    expect(attacked).toBe(true);
  });

  it('an army without a general skips the rally and attacks', () => {
    const w = field(7);
    const s = spawn(w, 0, FIGHTERS, 230, 240);
    const foe = w.spawnSquad(1, 'en_billman', { x: 420, z: 240 }, -Math.PI / 2);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'attackRegion', x: 330, z: 240, r: 110 });
    const labels = new Set<string>();
    let attacked = false;
    run(w, 30, () => {
      labels.add(a.label);
      attacked = s.some((q) => q.order.kind === 'attack' && q.order.target === foe.id);
      return attacked;
    });
    expect(attacked).toBe(true);
    expect(labels.has('Rallying the troops')).toBe(false);
    expect(labels.has('Forward!')).toBe(false);
    for (const q of s) expect(q.soldiers.some((so) => so.action === 'cheer')).toBe(false);
  });
});

/** ARMY.think, the brain's think period (s): a cancel lands on the next think. */
const ARMY_THINK = 1;

describe('the general never charges', () => {
  it('stays behind the fighting squads in a Bold storm on a defended city', () => {
    const w = makeWorld(flat(480), 2);
    w.vision.revealAll = true;
    addCity(w, 1, 430, 430);
    addCity(w, 0, 40, 40);
    const city = addCity(w, 1, 260, 240, 0, false);
    city.patriotAge = w.player(1).age;
    const defenders = [w.spawnSquad(1, 'en_billman', { x: 262, z: 236 }, Math.PI), w.spawnSquad(1, 'en_billman', { x: 255, z: 246 }, Math.PI)];
    const types = ['jp_taisho', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai', 'jp_samurai', 'jp_yari_ashigaru'];
    const s = types.map((t, i) => w.spawnSquad(0, t, { x: 70 + (i % 4) * 14, z: 80 + Math.floor(i / 4) * 14 }, Math.PI / 2));
    const g = s[0]!;
    w.issue({ kind: 'createArmy', player: 0, squadIds: s.map((q) => q.id) });
    w.step();
    const a = w.armies[w.armies.length - 1]!;
    w.issue({ kind: 'armySettings', player: 0, army: a.id, doctrine: 'bold', reinforce: null, autoSkills: null });
    order(w, a, { kind: 'conquer', city: city.id });
    expect(a.doctrine).toBe('bold');
    let stormTicks = 0;
    let stormed = false;
    let stormAt = -1;
    let behind = 0;
    let charged = false;
    let attackOrder = false;
    let rallied = false;
    let minFoeGap = Infinity;
    run(w, 600, () => {
      if (a.label === 'Rallying the troops') rallied = true;
      if (a.label.startsWith('Storming')) stormed = true;
      if (g.destroyed) return true;
      if (g.charging) charged = true;
      if (g.order.kind === 'attack' || g.order.kind === 'attackBuilding') attackOrder = true;
      // From 3 s into the storm: the general rides back from his point as the army goes past him.
      if (stormAt < 0 && a.label.startsWith('Storming')) stormAt = w.time;
      if ((a.label.startsWith('Storming') || a.label === 'Clearing the square') && w.time > stormAt + 3) {
        const attackers = s.filter((q) => !q.destroyed && q.order.kind === 'attack');
        if (attackers.length > 0) {
          stormTicks++;
          const dg = Math.hypot(g.anchor.x - city.x, g.anchor.z - city.z);
          const da = Math.min(...attackers.map((q) => Math.hypot(q.anchor.x - city.x, q.anchor.z - city.z)));
          if (dg > da) behind++;
        }
        for (const e of defenders) if (!e.destroyed) minFoeGap = Math.min(minFoeGap, Math.hypot(e.anchor.x - g.anchor.x, e.anchor.z - g.anchor.z));
      }
      return defenders.every((e) => e.destroyed);
    });
    expect(rallied).toBe(true);
    expect(stormed).toBe(true);
    expect(stormTicks).toBeGreaterThan(20);
    expect(charged).toBe(false);
    expect(attackOrder).toBe(false);
    expect(g.destroyed).toBe(false);
    // Behind the nearest attacking squad nearly all the time (a moment in a swirl may differ).
    expect(behind / stormTicks).toBeGreaterThan(0.9);
    expect(minFoeGap).toBeGreaterThan(8);
  });

  it('in a hand-ordered attack the general follows his group from behind; alone he is refused', () => {
    const w = field(9);
    const s = spawn(w, 0, ['jp_taisho', 'jp_samurai', 'jp_samurai', 'jp_yari_ashigaru'], 200, 240);
    const g = s[0]!;
    const foe = w.spawnSquad(1, 'en_billman', { x: 300, z: 240 }, -Math.PI / 2);
    w.issue({ kind: 'attack', squadIds: s.map((q) => q.id), target: foe.id });
    w.step();
    expect(g.order.kind).not.toBe('attack');
    let maxGap = 0;
    let fights = 0;
    run(w, 40, () => {
      if (g.charging || g.order.kind === 'attack') throw new Error('the general charged');
      const others = s.slice(1).filter((q) => !q.destroyed);
      if (others.some((q) => q.engaged)) {
        fights++;
        const cx = others.reduce((v, q) => v + q.anchor.x, 0) / others.length;
        maxGap = Math.max(maxGap, cx - g.anchor.x);
        // Behind his group, never past it toward the enemy.
        expect(g.anchor.x).toBeLessThan(cx);
      }
      return foe.destroyed;
    });
    expect(fights).toBeGreaterThan(0);
    expect(maxGap).toBeGreaterThan(10);

    // Alone: refused, and he does not ride off.
    const foe2 = w.spawnSquad(1, 'en_billman', { x: g.anchor.x + 60, z: g.anchor.z }, -Math.PI / 2);
    let seq = w.events.lastSeq;
    w.issue({ kind: 'attack', squadIds: [g.id], target: foe2.id });
    w.step();
    let refused = false;
    seq = w.events.forEachSince(seq, (e) => {
      if (e.kind === 'refused' && e.reason.startsWith('Generals lead from behind')) refused = true;
    });
    expect(refused).toBe(true);
    expect(g.order.kind).not.toBe('attack');
  });

  it('an attack move takes the general along behind, not into the fight', () => {
    const w = field(11);
    const s = spawn(w, 0, ['jp_taisho', 'jp_samurai', 'jp_samurai', 'jp_yari_ashigaru'], 150, 240);
    const g = s[0]!;
    w.spawnSquad(1, 'en_billman', { x: 300, z: 240 }, -Math.PI / 2);
    w.issue({ kind: 'attackMove', squadIds: s.map((q) => q.id), target: { x: 360, z: 240 }, facing: null, frontage: null });
    w.step();
    expect(g.order.kind === 'move' && g.order.sweep !== undefined).toBe(false);
    run(w, 40, () => {
      if (g.charging || g.order.kind === 'attack') throw new Error('the general charged');
    });
    const others = s.slice(1).filter((q) => !q.destroyed);
    const cx = others.reduce((v, q) => v + q.anchor.x, 0) / Math.max(1, others.length);
    // He came along (not left at the start), and stays behind the group.
    expect(g.anchor.x).toBeGreaterThan(170);
    expect(g.anchor.x).toBeLessThan(cx);
  });
});
