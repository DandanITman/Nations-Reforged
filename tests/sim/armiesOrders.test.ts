// Army orders in the field (docs/TECH.md section 24.2): Attack Area, Defend Region, Hold Area, Raid,
// Auto Scout, Front Line, Patrol, Escort and Dig In, on flat test ground under real fog of war.

import { describe, expect, it } from 'vitest';
import { ARMY, attackAreaRadius } from '../../src/data/armies';
import type { PlayerInfo } from '../../src/data/players';
import { TORCH } from '../../src/data/weapons';
import { buildingFire } from '../../src/sim/combat/torches';
import type { Army, ArmyOrder, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addBuilding, addCity } from './fortsHelpers';
import { flatMap } from './helpers';

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
];

function world(seed = 1, size = 480): World {
  const map = flatMap(size);
  map.regions = [
    { id: 0, name: 'West Field', x: 80, z: size / 2 },
    { id: 1, name: 'Red Ford', x: size - 100, z: size / 2 },
  ];
  return new World(map, { players: PLAYERS, seed });
}

function run(w: World, seconds: number, each?: () => boolean | void): void {
  const n = Math.round(seconds * 20);
  for (let t = 0; t < n; t++) {
    w.step();
    if (each?.() === true) return;
  }
}

function spawn(w: World, owner: number, types: string[], x: number, z: number, f: number): Squad[] {
  return types.map((t, i) => w.spawnSquad(owner, t, { x: x + (i % 3) * 12 * Math.cos(f), z: z - (i % 3) * 12 * Math.sin(f) - Math.floor(i / 3) * 14 * Math.cos(f) }, f));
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

const alive = (sq: Squad): number => sq.soldiers.filter((s) => s.alive).length;
const d = (sq: Squad, x: number, z: number): number => Math.hypot(sq.anchor.x - x, sq.anchor.z - z);

describe('Attack Area', () => {
  it('marches to the point, fights every enemy squad in the circle, then holds there', () => {
    const w = world(3);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_bushi_archer', 'jp_taisho'], 60, 240, Math.PI / 2);
    const foe = w.spawnSquad(1, 'en_billman', { x: 380, z: 240 }, -Math.PI / 2);
    const worker = w.spawnSquad(1, 'en_citizen', { x: 370, z: 262 }, -Math.PI / 2);
    worker.stance = 'holdFire';
    const a = makeArmy(w, s);
    order(w, a, { kind: 'attackRegion', x: 380, z: 240, r: 35 });
    let attacked = false;
    let hitWorker = false;
    let label = '';
    run(w, 420, () => {
      if (s.some((q) => q.order.kind === 'attack' && q.order.target === foe.id)) attacked = true;
      if (s.some((q) => q.order.kind === 'attack' && q.order.target === worker.id)) hitWorker = true;
      if (a.label.startsWith('Marching')) label = a.label;
      return (foe.destroyed || alive(foe) === 0) && (worker.destroyed || alive(worker) === 0);
    });
    expect(label).toBe('Marching to the area');
    expect(attacked).toBe(true);
    expect(hitWorker).toBe(true);
    expect(foe.destroyed || alive(foe) === 0).toBe(true);
    run(w, 40);
    expect(a.label).toBe('Area clear, holding');
    for (const q of s) if (!q.destroyed) expect(d(q, 380, 240)).toBeLessThan(35 + 25);
  });

  it('burns the enemy buildings in the circle and leaves the ones outside alone', () => {
    const w = world(5);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai'], 300, 240, Math.PI / 2);
    const inside = addBuilding(w, 'house', 1, -1, 372, 246);
    const outside = addBuilding(w, 'house', 1, -1, 372, 330);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'attackRegion', x: 380, z: 240, r: 30 });
    let sentIn = false;
    let sentOut = false;
    let burning = '';
    run(w, 240, () => {
      if (s.some((q) => q.order.kind === 'attackBuilding' && q.order.target === inside.id)) sentIn = true;
      if (s.some((q) => q.order.kind === 'attackBuilding' && q.order.target === outside.id)) sentOut = true;
      if (a.label === 'Burning the area') burning = a.label;
      return inside.state === 'razed';
    });
    expect(sentIn).toBe(true);
    expect(burning).toBe('Burning the area');
    expect(inside.state).toBe('razed');
    expect(sentOut).toBe(false);
    expect(outside.state).toBe('done');
    run(w, 30);
    expect(a.label).toBe('Area clear, holding');
  });

  it('fights back when attacked on the way', () => {
    const w = world(4);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_samurai'], 60, 240, Math.PI / 2);
    // An enemy squad stands by the route, well short of the circle.
    const foe = w.spawnSquad(1, 'en_billman', { x: 170, z: 246 }, -Math.PI / 2);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'attackRegion', x: 400, z: 240, r: 30 });
    let fought = false;
    run(w, 120, () => {
      if (a.label === 'Fighting on the way') fought = true;
      return fought;
    });
    expect(fought).toBe(true);
    expect(s.some((q) => q.order.kind === 'attack' && q.order.target === foe.id)).toBe(true);
  });

  it('turns an old region order (a save made before round 11) into a circle at the region centre', () => {
    const w = world(4);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_samurai', 'jp_bushi_archer'], 60, 240, Math.PI / 2);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'attackRegion', region: 1 } as unknown as ArmyOrder);
    expect(a.order).toEqual({ kind: 'attackRegion', x: 380, z: 240, r: attackAreaRadius(3) });
    // Send All with an old order too.
    w.issue({ kind: 'sendAllArmies', player: 0, order: { kind: 'attackRegion', region: 0 } as unknown as ArmyOrder });
    w.step();
    expect(a.order).toEqual({ kind: 'attackRegion', x: 80, z: 240, r: attackAreaRadius(3) });
    // An unknown region is refused: the army keeps its order.
    w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: { kind: 'attackRegion', region: 9 } as unknown as ArmyOrder });
    w.step();
    expect(a.order).toEqual({ kind: 'attackRegion', x: 80, z: 240, r: attackAreaRadius(3) });
  });
});

describe('Defend Region', () => {
  it('drives off an enemy that enters the region, then comes back to its centre', () => {
    const w = world(6);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai'], 370, 250, -Math.PI / 2);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'defendRegion', region: 1 });
    run(w, 25);
    expect(a.label).toBe('Holding Red Ford');
    // A rider comes close in the region (in sight), then runs off west out of it.
    const foe = w.spawnSquad(1, 'en_saxon_rider', { x: 335, z: 250 }, Math.PI / 2);
    foe.stance = 'holdFire';
    let chased = false;
    run(w, 6, () => {
      if (s.some((q) => q.order.kind === 'attack' && q.order.target === foe.id)) chased = true;
    });
    expect(chased).toBe(true);
    w.issue({ kind: 'move', squadIds: [foe.id], target: { x: 30, z: 250 }, facing: null, frontage: null });
    let farthest = 0;
    run(w, 90, () => {
      farthest = Math.max(farthest, ...s.map((q) => d(q, 380, 240)));
    });
    expect(farthest).toBeGreaterThan(20);
    for (const q of s) expect(d(q, 380, 240)).toBeLessThan(45);
    expect(a.label).toBe('Holding Red Ford');
  });
});

describe('Hold Area', () => {
  it('fights inside its circle only and comes back after a chase', () => {
    const w = world(7);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_samurai', 'jp_bushi_archer'], 230, 260, Math.PI / 2);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'holdArea', x: 240, z: 240, r: 40 });
    run(w, 25);
    for (const q of s) expect(d(q, 240, 240)).toBeLessThan(40);
    // An archer squad stands inside the circle, then walks away east.
    const foe = w.spawnSquad(1, 'en_longbowman', { x: 268, z: 236 }, -Math.PI / 2);
    foe.stance = 'holdFire';
    let attacked = false;
    run(w, 4, () => {
      if (s.some((q) => q.order.kind === 'attack')) attacked = true;
    });
    expect(attacked).toBe(true);
    w.issue({ kind: 'move', squadIds: [foe.id], target: { x: 440, z: 236 }, facing: null, frontage: null });
    let farthest = 0;
    run(w, 70, () => {
      farthest = Math.max(farthest, ...s.map((q) => d(q, 240, 240)));
    });
    expect(farthest).toBeLessThan(40 + 22);
    for (const q of s) expect(d(q, 240, 240)).toBeLessThan(42);
    expect(a.label).toBe('Holding');
  });
});

describe('Raid', () => {
  it('sets a market and a farm alight in turn and leaves both to burn down on their own', () => {
    const w = world(17);
    const raiders = spawn(w, 0, ['jp_kofun_rider'], 300, 240, Math.PI / 2);
    const squad = raiders[0]!;
    const own = addBuilding(w, 'house', 0, -1, 314, 251);
    const market = addBuilding(w, 'market', 1, -1, 334, 240);
    const farm = addBuilding(w, 'farm', 1, -1, 380, 240);
    const unknown = addBuilding(w, 'barracks', 1, -1, 360, 80);
    const a = makeArmy(w, raiders);
    order(w, a, { kind: 'raid', region: 1 });
    run(w, 35, () => buildingFire(w, farm) >= TORCH.sustained);
    expect(buildingFire(w, market)).toBeGreaterThanOrEqual(TORCH.sustained);
    expect(market.integrity).toBeGreaterThan(0.5 * market.maxIntegrity);
    expect(buildingFire(w, farm)).toBeGreaterThanOrEqual(TORCH.sustained);
    expect(d(squad, market.x, market.z)).toBeGreaterThan(30);
    run(w, 3);
    expect(squad.targetBuilding).toBe(-1);
    const before = market.integrity;
    const seq = w.events.lastSeq;
    run(w, 10);
    let thrown = 0;
    w.events.forEachSince(seq, e => { if (e.kind === 'torchThrown') thrown++; });
    expect(thrown).toBe(0);
    expect(market.integrity).toBeLessThan(before);
    run(w, 65);
    expect(market.state).toBe('razed');
    expect(farm.state).toBe('razed');
    expect(own.integrity).toBe(own.maxIntegrity);
    expect(unknown.integrity).toBe(unknown.maxIntegrity);
    expect(w.vision.buildingSeen(0, unknown)).toBe(false);
  });

  it('hits unguarded workers and keeps away from a stronger group', () => {
    const w = world(8);
    w.vision.revealAll = true;
    w.map.regions = [
      { id: 0, name: 'Home', x: 60, z: 240 },
      { id: 1, name: 'Farmland', x: 300, z: 240 },
    ];
    const raiders = spawn(w, 0, ['jp_kofun_rider', 'jp_kofun_rider'], 100, 240, Math.PI / 2);
    // Farm A: workers behind a strong guard. Farm B: workers alone.
    const guard = spawn(w, 1, ['en_briton_spear', 'en_briton_spear', 'en_briton_spear', 'en_briton_spear'], 290, 120, Math.PI);
    const workersA = [w.spawnSquad(1, 'en_citizen', { x: 300, z: 140 }, 0), w.spawnSquad(1, 'en_citizen', { x: 306, z: 140 }, 0)];
    const workersB = [w.spawnSquad(1, 'en_citizen', { x: 300, z: 360 }, 0), w.spawnSquad(1, 'en_citizen', { x: 306, z: 362 }, 0)];
    const a = makeArmy(w, raiders);
    w.issue({ kind: 'armySettings', player: 0, army: a.id, doctrine: 'raider', reinforce: null, autoSkills: null });
    order(w, a, { kind: 'raid', region: 1 });
    let closest = Infinity;
    run(w, 150, () => {
      for (const r of raiders) for (const g of guard) if (!r.destroyed && !g.destroyed) closest = Math.min(closest, d(r, g.anchor.x, g.anchor.z));
      return workersB.every((q) => q.destroyed);
    });
    expect(workersB.every((q) => q.destroyed)).toBe(true);
    expect(workersA.every((q) => !q.destroyed)).toBe(true);
    expect(closest).toBeGreaterThan(50);
  });

  it('runs from a stronger group that comes close', () => {
    const w = world(9);
    w.vision.revealAll = true;
    const raiders = spawn(w, 0, ['jp_kofun_rider'], 240, 240, Math.PI / 2);
    const a = makeArmy(w, raiders);
    order(w, a, { kind: 'raid', region: 1 });
    spawn(w, 1, ['en_knight', 'en_knight'], 290, 240, -Math.PI / 2);
    run(w, 3);
    expect(a.label).toBe('Avoiding a stronger group');
    run(w, 8);
    expect(raiders[0]!.anchor.x).toBeLessThan(225);
  });
});

describe('Auto Scout', () => {
  it('explores unexplored ground and keeps away from enemies', () => {
    const w = world(10);
    const s = spawn(w, 0, ['jp_kofun_rider', 'jp_kofun_rider'], 40, 40, Math.PI / 4);
    const foe = w.spawnSquad(1, 'en_billman', { x: 240, z: 240 }, 0);
    foe.stance = 'holdFire';
    const a = makeArmy(w, s);
    order(w, a, { kind: 'autoScout' });
    run(w, 1);
    const count = (): number => w.vision.exploredGrid(0)!.reduce((t, v) => t + (v !== 0 ? 1 : 0), 0);
    const before = count();
    let closest = Infinity;
    run(w, 150, () => {
      for (const q of s) closest = Math.min(closest, d(q, foe.anchor.x, foe.anchor.z));
    });
    expect(a.label === 'Scouting' || a.label === 'Avoiding enemies').toBe(true);
    expect(count()).toBeGreaterThan(before * 3);
    expect(Math.max(...s.map((q) => d(q, 40, 40)))).toBeGreaterThan(120);
    expect(closest).toBeGreaterThan(ARMY.scoutAvoid * 0.5);
  });
});

describe('Front Line', () => {
  it('push closes on a stronger force beyond the old leash, while Hold keeps its stations', () => {
    for (const push of [false, true]) {
      const w = world(9);
      w.vision.revealAll = true;
      const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_samurai', 'jp_taisho'], 180, 240, Math.PI / 2);
      const foes = spawn(w, 1, Array(5).fill('en_man_at_arms'), 250, 252, -Math.PI / 2);
      for (const f of foes) f.stance = 'standGround';
      const army = makeArmy(w, s);
      order(w, army, { kind: 'frontLine', points: [{ x: 180, z: 200 }, { x: 180, z: 280 }], push });
      let engaged = false;
      run(w, 120, () => {
        if (s.some((q) => q.engaged)) engaged = true;
      });
      expect(engaged).toBe(push);
      if (push) expect(s[0]!.destroyed && s[1]!.destroyed).toBe(true);
      else expect(s.every((q) => q.anchor.x < 190)).toBe(true);
    }
  });

  it('spreads the squads along the line facing out, and push mode advances it', () => {
    const w = world(11);
    addCity(w, 1, 430, 240);
    addCity(w, 0, 40, 240);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai', 'jp_bushi_archer', 'jp_taisho'], 180, 240, Math.PI / 2);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'frontLine', points: [{ x: 240, z: 120 }, { x: 240, z: 360 }], push: false });
    run(w, 110);
    expect(a.label).toBe('Holding the line');
    const line = s.filter((q) => q.type.special !== 'general');
    for (const q of line) {
      expect(Math.abs(q.anchor.x - 240)).toBeLessThan(10);
      expect(Math.sin(q.facing)).toBeGreaterThan(0.8);
    }
    const zs = line.map((q) => q.anchor.z).sort((p, q) => p - q);
    expect(zs[0]!).toBeLessThan(160);
    expect(zs[zs.length - 1]!).toBeGreaterThan(320);
    for (let i = 1; i < zs.length; i++) expect(zs[i]! - zs[i - 1]!).toBeGreaterThan(25);
    // The general stands behind the line.
    expect(s[5]!.anchor.x).toBeLessThan(235);

    order(w, a, { kind: 'frontLine', points: [{ x: 240, z: 120 }, { x: 240, z: 360 }], push: true });
    run(w, 60);
    expect(a.label).toBe('Pushing the line');
    for (const q of line) expect(q.anchor.x).toBeGreaterThan(255);
  });
});

describe('Patrol, Escort and Dig In', () => {
  it('Patrol walks its points in a loop', () => {
    const w = world(12);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_bushi_archer'], 100, 100, 0);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'patrol', points: [{ x: 120, z: 140 }, { x: 220, z: 140 }] });
    const visits: number[] = [];
    run(w, 260, () => {
      const cx = (s[0]!.anchor.x + s[1]!.anchor.x) / 2;
      const cz = (s[0]!.anchor.z + s[1]!.anchor.z) / 2;
      const at = Math.hypot(cx - 120, cz - 140) < 15 ? 0 : Math.hypot(cx - 220, cz - 140) < 15 ? 1 : -1;
      if (at >= 0 && visits[visits.length - 1] !== at) visits.push(at);
    });
    expect(visits.slice(0, 3)).toEqual([0, 1, 0]);
    expect(a.label).toMatch(/^Patrolling \([12] of 2\)$/);
  });

  it('Escort keeps the army around a moving friendly squad', () => {
    const w = world(13);
    const ram = w.spawnSquad(0, 'jp_ram', { x: 100, z: 240 }, Math.PI / 2);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai'], 80, 220, Math.PI / 2);
    const a = makeArmy(w, s);
    order(w, a, { kind: 'escort', squad: ram.id });
    run(w, 15);
    w.issue({ kind: 'move', squadIds: [ram.id], target: { x: 300, z: 240 }, facing: null, frontage: null });
    let worst = 0;
    run(w, 200, () => {
      if (w.time > 30) worst = Math.max(worst, ...s.map((q) => d(q, ram.anchor.x, ram.anchor.z)));
    });
    expect(ram.anchor.x).toBeGreaterThan(280);
    expect(worst).toBeLessThan(ARMY.escortRange + 25);
    for (const q of s) expect(d(q, ram.anchor.x, ram.anchor.z)).toBeLessThan(ARMY.escortRange + 5);
    expect(a.label).toBe(`Escorting ${ram.name}`);
  });

  it('Dig In marches to the place, lines up facing the threat and digs in', () => {
    const w = world(14);
    const s = spawn(w, 0, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_bushi_archer'], 120, 240, Math.PI / 2);
    const a = makeArmy(w, s);
    const log: SimEvent[] = [];
    let seq = w.events.lastSeq;
    order(w, a, { kind: 'digIn', x: 200, z: 240, facing: Math.PI / 2 });
    run(w, 90, () => {
      seq = w.events.forEachSince(seq, (e) => log.push(e));
    });
    const works = w.fieldworks.filter((f) => f.owner === 0);
    expect(works.length).toBeGreaterThan(0);
    for (const f of works) expect(Math.hypot(f.x - 200, f.z - 240)).toBeLessThan(40);
    for (const q of s) expect(d(q, 200, 240)).toBeLessThan(30);
    expect(['Digging in', 'Holding']).toContain(a.label);
  });
});
