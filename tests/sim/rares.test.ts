// Rare resources (docs/TECH.md section 31, GDD 6.3): merchants on rare sites earn wealth through the
// wealth cap; up to MERCHANTS_PER_RARE merchants of any players share a site and split its growing output;
// enemy land pays RARE_ENEMY_LAND_SHARE and the job stays when the ground turns enemy; the workRare
// refusals (only a full site), idle merchants taking a site with room they stand by, the bonuses (once
// per kind, for every owner at work), a holder table of the old one-slot layout, and determinism.

import { describe, expect, it } from 'vitest';
import {
  MERCHANTS_PER_RARE,
  RARE_ENEMY_LAND_SHARE,
  RARE_RADIUS,
  RARE_WEALTH,
  RARES,
  rareMerchantWealth,
  rareSiteWealth,
  type RareKind,
} from '../../src/data/rares';
import { CAP_BASE, CAP_PER_CITY_LEVEL } from '../../src/data/resources';
import { getUnitType, UNIT_TYPES } from '../../src/data/units';
import {
  civilPhase,
  civilTypeId,
  rareBonusOf,
  rareSiteInfo,
  rareSitesOf,
  setupSkirmishPlayer,
  SITE_FULL,
  stepEconomy,
  trainTime,
} from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { rebuildTerritory, spawnFor } from '../../src/sim/economy/players';
import { econOf } from '../../src/sim/economy/state';
import { WORK_R } from '../../src/sim/economy/tuning';
import type { RareSite } from '../../src/sim/map/types';
import type { City, SimEvent, Squad } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { angleGap, flatMap, PLAYERS } from './helpers';

// ---- Fixtures ----

/** Sites on a 480 m map: player 0's capital stands at (120, 360), player 1's at (360, 120). */
const SITES: [RareKind, number, number][] = [
  ['spices', 80, 380], // 0: player 0's land
  ['wine', 240, 240], // 1: nobody's land (map centre)
  ['horses', 390, 90], // 2: player 1's land
  ['spices', 130, 405], // 3: player 0's land, a second spices site
  ['salt', 75, 350], // 4
  ['gems', 165, 380], // 5
  ['wine', 100, 315], // 6
  ['horses', 150, 330], // 7
  ['silk', 60, 360], // 8
];

function rareWorld(seed = 1): World {
  const map = flatMap(480);
  map.rares = SITES.map(([kind, x, z], id): RareSite => ({ id, kind, x, z }));
  const world = new World(map, { players: PLAYERS, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  return world;
}

function run(world: World, seconds: number, log: SimEvent[] = []): SimEvent[] {
  let seq = world.events.lastSeq;
  const ticks = Math.round(seconds * 20);
  for (let t = 0; t < ticks; t++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => {
      log.push(e);
    });
  }
  return log;
}

/** Step until `done` holds (at most `seconds`); true when it did. */
function runUntil(world: World, done: () => boolean, seconds: number): boolean {
  for (let t = 0; t < seconds * 20; t++) {
    if (done()) return true;
    world.step();
  }
  return done();
}

const refusals = (log: SimEvent[], owner = 0): string[] =>
  log.filter((e): e is Extract<SimEvent, { kind: 'refused' }> => e.kind === 'refused' && e.owner === owner).map((e) => e.reason);

const capitalOf = (world: World, p: number): City => world.getCity(world.player(p).capital)!;
const citizensOf = (world: World, p: number): Squad[] => world.squads.filter((s) => s.owner === p && s.type.role === 'citizen');

/** A merchant of player `p` standing at (x, z). */
const merchant = (world: World, p: number, x: number, z: number): Squad =>
  spawnFor(world, p, civilTypeId(p === 0 ? 'japan' : 'england', 'merchant'), x, z, 0);

/** A merchant by player 0's door, near its citizens. */
function homeMerchant(world: World): Squad {
  const c = citizensOf(world, 0)[0]!.anchor;
  return merchant(world, 0, c.x + 2, c.z + 2);
}

const site = (world: World, i: number): RareSite => world.map.rares[i]!;

/** Hand `player` the territory cells within `r` m of site `i` (no building: nothing shoots there). */
function claim(world: World, player: number, i: number, r = 20): void {
  const s = site(world, i);
  const t = world.territory;
  for (let cz = 0; cz < t.rows; cz++) {
    for (let cx = 0; cx < t.cols; cx++) {
      const dx = (cx + 0.5) * t.cell - s.x;
      const dz = (cz + 0.5) * t.cell - s.z;
      if (dx * dx + dz * dz <= r * r) t.owner[cz * t.cols + cx] = player;
    }
  }
}

/** Wealth `p` gathers over `seconds` from now. */
function gain(world: World, p: number, seconds: number): number {
  const ps = world.player(p);
  const before = ps.stats.gathered.wealth;
  run(world, seconds);
  return ps.stats.gathered.wealth - before;
}
const working = (world: World, sq: Squad) => (): boolean => civilPhase(world, sq) === 'working';

/** Send merchants to sites (one each) and wait until all of them work. */
function staff(world: World, sites: number[]): Squad[] {
  const list = sites.map(() => homeMerchant(world));
  sites.forEach((s, i) => world.issue({ kind: 'workRare', player: 0, squadIds: [list[i]!.id], site: s }));
  expect(runUntil(world, () => list.every((m) => civilPhase(world, m) === 'working'), 150)).toBe(true);
  return list;
}

/** Run until the next once-a-second bonus refresh has passed. */
const settle = (world: World): void => void run(world, 1.1);

// ---- Earning ----

describe('merchants on rare sites', () => {
  it('a merchant earns wealth at the edge of an own site, through the wealth cap', () => {
    const world = rareWorld();
    const ps = world.player(0);
    const m = homeMerchant(world);
    world.issue({ kind: 'workRare', player: 0, squadIds: [m.id], site: 0 });
    run(world, 0.1);
    expect(m.job).toEqual({ kind: 'rare', site: 0 });
    expect(civilPhase(world, m)).toBe('walking');
    expect(rareSiteInfo(world, 0)).toMatchObject({ site: 0, kind: 'spices', land: 0, merchant: m.id, holder: 0, worked: false });
    expect(runUntil(world, working(world, m), 90)).toBe(true);

    // It stands on the site's edge, facing it.
    const s = site(world, 0);
    const lead = m.soldiers[0]!.pos;
    expect(Math.abs(Math.hypot(lead.x - s.x, lead.z - s.z) - RARE_RADIUS)).toBeLessThan(WORK_R + 0.5);
    expect(angleGap(m.facing, Math.atan2(s.x - lead.x, s.z - lead.z))).toBeLessThan(0.35);
    expect(rareSiteInfo(world, 0)!.worked).toBe(true);

    const gathered = ps.stats.gathered.wealth;
    const stock = ps.resources.wealth;
    run(world, 60);
    expect(ps.stats.gathered.wealth - gathered).toBeCloseTo(RARE_WEALTH, 0);
    expect(ps.resources.wealth - stock).toBeCloseTo(RARE_WEALTH, 0);
    // The shown rate sums 60 boxes of a second, the newest one part full: 59 to 60 s of the income (gather.ts).
    expect(ps.rates.wealth).toBeGreaterThan((RARE_WEALTH * 59) / 60 - 1e-6);
    expect(ps.rates.wealth).toBeLessThan(RARE_WEALTH + 1e-6);
    expect(ps.capped.wealth).toBe(false);
    // Own land lists the own sites only.
    expect(rareSitesOf(world, 0).map((i) => i.site)).toEqual([0, 3, 4, 5, 6, 7, 8]);
    expect(rareSitesOf(world, 1).map((i) => i.site)).toEqual([2]);
  });

  it("works a site on no one's land: on its own when it stands by it, and a second merchant shares it", () => {
    const world = rareWorld();
    const s = site(world, 1);
    expect(world.territory.ownerAt(s.x, s.z)).toBe(-1);
    // Standing by it, an idle merchant takes it.
    const by = merchant(world, 0, s.x + RARE_RADIUS + 1.5, s.z);
    run(world, 2.1);
    expect(by.job).toEqual({ kind: 'rare', site: 1 });
    expect(runUntil(world, working(world, by), 30)).toBe(true);
    expect(gain(world, 0, 60)).toBeCloseTo(RARE_WEALTH, 0);
    // Sent from home by order: the site has room, so it is not refused; the two split the site.
    const m = homeMerchant(world);
    const log = run(world, 0.05);
    world.issue({ kind: 'workRare', player: 0, squadIds: [m.id], site: 1 });
    run(world, 0.1, log);
    expect(refusals(log)).toEqual([]);
    expect(m.job).toEqual({ kind: 'rare', site: 1 });
    expect(runUntil(world, working(world, m), 150)).toBe(true);
    expect(by.job).toEqual({ kind: 'rare', site: 1 });
    // Two at work: 72 x 1.25 = 90 a minute for the site, 45 each.
    expect(gain(world, 0, 60)).toBeCloseTo(2 * rareMerchantWealth(2, false), 0);
    expect(rareSiteInfo(world, 1)).toMatchObject({ land: -1, holder: 0, worked: true, merchants: 2, working: 2 });
    // They stand apart on the site's edge.
    const a = by.soldiers[0]!.pos;
    const b = m.soldiers[0]!.pos;
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(2);
  });

  it('two players share a site: each earns its split and holds the kind', () => {
    const world = rareWorld();
    const s = site(world, 1);
    const mine = merchant(world, 0, s.x - RARE_RADIUS - 8, s.z);
    const theirs = merchant(world, 1, s.x + RARE_RADIUS + 8, s.z);
    world.issue({ kind: 'workRare', player: 0, squadIds: [mine.id], site: 1 });
    world.issue({ kind: 'workRare', player: 1, squadIds: [theirs.id], site: 1 });
    expect(runUntil(world, () => civilPhase(world, mine) === 'working' && civilPhase(world, theirs) === 'working', 60)).toBe(true);
    settle(world);
    expect(rareBonusOf(world, 0).kinds).toEqual(['wine']);
    expect(rareBonusOf(world, 1).kinds).toEqual(['wine']);
    const ps1 = world.player(1);
    const before1 = ps1.stats.gathered.wealth;
    expect(gain(world, 0, 60)).toBeCloseTo(rareMerchantWealth(2, false), 0);
    // Player 1's AI may gather wealth elsewhere too: at least its split, about what player 0 earns here.
    expect(ps1.stats.gathered.wealth - before1).toBeGreaterThanOrEqual(rareMerchantWealth(2, false) - 1);
    expect(rareSiteInfo(world, 1)).toMatchObject({ merchants: 2, working: 2 });
    // Nothing stops them fighting there: an order to attack the other merchant is taken.
    world.issue({ kind: 'attack', squadIds: [mine.id], target: theirs.id });
    run(world, 0.1);
    expect(mine.order).toMatchObject({ kind: 'attack', target: theirs.id });
    expect(mine.job).toBeNull();
    expect(theirs.job).toEqual({ kind: 'rare', site: 1 });
  });

  it('a site holds MERCHANTS_PER_RARE merchants: the split, then a full site refuses the rest', () => {
    expect(MERCHANTS_PER_RARE).toBe(4);
    expect([1, 2, 3, 4].map((n) => rareSiteWealth(n))).toEqual([72, 90, 108, 126]);
    expect([1, 2, 3, 4].map((n) => rareMerchantWealth(n, false))).toEqual([72, 45, 36, 31.5]);
    expect(rareMerchantWealth(1, true)).toBe(72 * RARE_ENEMY_LAND_SHARE);
    expect(rareMerchantWealth(0, false)).toBe(0);
    const world = rareWorld();
    const s = site(world, 1);
    const ms = [0, 1, 2, 3, 4].map((i) => merchant(world, 0, s.x - RARE_RADIUS - 8, s.z - 6 + i * 3));
    const log = run(world, 0.05);
    world.issue({ kind: 'workRare', player: 0, squadIds: ms.map((m) => m.id), site: 1 });
    run(world, 0.1, log);
    // The nearest four take it; the fifth is refused.
    expect(ms.filter((m) => m.job !== null)).toHaveLength(4);
    expect(refusals(log)).toEqual([SITE_FULL]);
    expect(SITE_FULL).toBe('Site full (4 merchants)');
    const out = ms.find((m) => m.job === null)!;
    const crew = ms.filter((m) => m !== out);
    expect(runUntil(world, () => crew.every((m) => civilPhase(world, m) === 'working'), 90)).toBe(true);
    expect(gain(world, 0, 60)).toBeCloseTo(rareSiteWealth(4), 0);
    // Four spots on the edge, apart from each other.
    for (let i = 0; i < crew.length; i++) {
      for (let j = i + 1; j < crew.length; j++) {
        const a = crew[i]!.soldiers[0]!.pos;
        const b = crew[j]!.soldiers[0]!.pos;
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(2);
      }
    }
    // Ordered again, and standing by it: the fifth gets no place.
    world.issue({ kind: 'workRare', player: 0, squadIds: [out.id], site: 1 });
    run(world, 3, log);
    expect(out.job).toBeNull();
    expect(refusals(log)).toEqual([SITE_FULL, SITE_FULL]);
    // One leaves: there is room again.
    world.issue({ kind: 'move', squadIds: [crew[0]!.id], target: { x: s.x + 40, z: s.z }, facing: null, frontage: null });
    run(world, 0.1);
    world.issue({ kind: 'workRare', player: 0, squadIds: [out.id], site: 1 });
    run(world, 0.1, log);
    expect(out.job).toEqual({ kind: 'rare', site: 1 });
    expect(refusals(log)).toHaveLength(2);
  });

  it('works enemy land at half pay: by order, or on its own when it stands by the site', () => {
    const world = rareWorld();
    const s = site(world, 1);
    claim(world, 1, 1);
    expect(world.territory.ownerAt(s.x, s.z)).toBe(1);
    const m = merchant(world, 0, s.x + RARE_RADIUS + 1.5, s.z);
    const log = run(world, 0.05);
    run(world, 2.1, log);
    expect(m.job).toEqual({ kind: 'rare', site: 1 });
    expect(refusals(log)).toEqual([]);
    expect(runUntil(world, working(world, m), 30)).toBe(true);
    expect(gain(world, 0, 60)).toBeCloseTo(RARE_WEALTH * RARE_ENEMY_LAND_SHARE, 0);
    // The owner of the land joins: the split, and the half on top for the enemy merchant.
    const host = merchant(world, 1, s.x - RARE_RADIUS - 6, s.z);
    world.issue({ kind: 'workRare', player: 1, squadIds: [host.id], site: 1 });
    expect(runUntil(world, working(world, host), 60)).toBe(true);
    expect(gain(world, 0, 60)).toBeCloseTo(rareMerchantWealth(2, true), 0);
    expect(world.territory.ownerAt(s.x, s.z)).toBe(1);
    settle(world);
    expect(rareBonusOf(world, 0).kinds).toEqual(['wine']);
  });

  it('takes the cap: income above the wealth cap is lost and marks wealth capped', () => {
    const world = rareWorld();
    const ps = world.player(0);
    // Seven own sites (salt and gems raise the wealth cap to 320 x 1.05 x 1.1).
    staff(world, [0, 3, 4, 5, 6, 7, 8]);
    // The allowance holds 20 s of cap and drains slowly: once it ran dry, the rate over the last
    // minute is the cap.
    run(world, 150);
    const cap = (CAP_BASE + CAP_PER_CITY_LEVEL) * 1.05 * 1.1;
    expect(ps.caps.wealth).toBeCloseTo(cap, 6);
    expect(7 * RARE_WEALTH).toBeGreaterThan(cap);
    expect(ps.capped.wealth).toBe(true);
    expect(ps.rates.wealth).toBeGreaterThan(cap * 0.95);
    expect(ps.rates.wealth).toBeLessThan(cap * 1.05);
  });
});

// ---- Orders ----

describe('workRare', () => {
  it('refuses non-merchants only: enemy land and a site worked by another merchant are fine', () => {
    const world = rareWorld();
    const m1 = homeMerchant(world);
    const m2 = homeMerchant(world);
    const enemy = merchant(world, 1, 380, 100);
    const log = run(world, 0.05);
    const order = (squadIds: number[], s: number, player = 0): void => {
      world.issue({ kind: 'workRare', player, squadIds, site: s });
      run(world, 0.05, log);
    };
    order(citizensOf(world, 0).map((s) => s.id), 0);
    order([m1.id], 2);
    expect(refusals(log)).toEqual(['Only merchants trade rare goods']);
    expect(m1.job).toEqual({ kind: 'rare', site: 2 });

    order([m1.id], 0);
    expect(m1.job).toEqual({ kind: 'rare', site: 0 });
    order([m2.id], 0);
    expect(m2.job).toEqual({ kind: 'rare', site: 0 });
    // The holder again, an unknown site and someone else's merchant: nothing happens.
    order([m1.id], 0);
    order([m2.id], 99);
    order([m2.id], -1);
    order([enemy.id], 0);
    order([m2.id], 3, 1);
    expect(refusals(log).length).toBe(1);
    expect(refusals(log, 1)).toEqual([]);
    expect(m1.job).toEqual({ kind: 'rare', site: 0 });
    expect(enemy.job).toBeNull();
    expect(rareSiteInfo(world, 0)).toMatchObject({ merchants: 2, holder: 0 });

    // Two merchants at once to another site: both go; the old site is let go.
    order([m2.id, m1.id], 3);
    expect(m1.job).toEqual({ kind: 'rare', site: 3 });
    expect(m2.job).toEqual({ kind: 'rare', site: 3 });
    expect(rareSiteInfo(world, 3)!.merchants).toBe(2);
    expect(rareSiteInfo(world, 0)).toMatchObject({ merchant: -1, merchants: 0 });
    expect(refusals(log).length).toBe(1);
  });

  it('an idle merchant standing by a site with room takes it; the governor never moves merchants', () => {
    const world = rareWorld();
    const s0 = site(world, 0);
    const s3 = site(world, 3);
    const by = merchant(world, 0, s0.x + RARE_RADIUS + 1.5, s0.z);
    const far = merchant(world, 0, s3.x + RARE_RADIUS + 6, s3.z);
    run(world, 2.1);
    expect(by.job).toEqual({ kind: 'rare', site: 0 });
    expect(far.job).toBeNull();
    expect(runUntil(world, working(world, by), 30)).toBe(true);
    run(world, 10);
    expect(far.job).toBeNull();
    // A worked site with room: another merchant standing by it joins; the holder keeps its place.
    const other = merchant(world, 0, s0.x - RARE_RADIUS - 1.5, s0.z);
    run(world, 3);
    expect(other.job).toEqual({ kind: 'rare', site: 0 });
    expect(by.job).toEqual({ kind: 'rare', site: 0 });
    expect(rareSiteInfo(world, 0)!.merchants).toBe(2);
  });

  it('move and attack orders clear the job and free the site', () => {
    const world = rareWorld();
    const [m] = staff(world, [0]);
    const th = world.getBuilding(capitalOf(world, 0).townHall)!;
    world.issue({ kind: 'move', squadIds: [m!.id], target: { x: th.x + 20, z: th.z - 20 }, facing: null, frontage: null });
    run(world, 0.1);
    expect(m!.job).toBeNull();
    expect(rareSiteInfo(world, 0)!.merchant).toBe(-1);
    settle(world);
    expect(rareBonusOf(world, 0).mask).toBe(0);

    const [m2] = staff(world, [3]);
    const foe = world.squads.find((s) => s.owner === 1)!;
    world.issue({ kind: 'attack', squadIds: [m2!.id], target: foe.id });
    run(world, 0.1);
    expect(m2!.job).toBeNull();
    expect(rareSiteInfo(world, 3)!.merchant).toBe(-1);
  });

  it("keeps working when the land turns no one's, and when it turns enemy (at half pay)", () => {
    const world = rareWorld();
    const ps = world.player(0);
    const [m] = staff(world, [0]);
    settle(world);
    expect(rareBonusOf(world, 0).kinds).toEqual(['spices']);
    // The capital's land shrinks away from the site: open ground, still fine.
    const city = capitalOf(world, 0);
    city.radius = 20;
    rebuildTerritory(world);
    run(world, 0.1);
    expect(m!.job).toEqual({ kind: 'rare', site: 0 });
    expect(rareSiteInfo(world, 0)).toMatchObject({ land: -1, merchant: m!.id, holder: 0 });
    // An enemy border fort claims the open ground around the site.
    const fort = placeBuilding(world, 1, 'border_fort', 55, 405, 0, -1, false);
    finishBuilding(world, econOf(world), fort);
    expect(world.territory.ownerAt(site(world, 0).x, site(world, 0).z)).toBe(1);
    run(world, 0.1);
    expect(m!.job).toEqual({ kind: 'rare', site: 0 });
    expect(rareSiteInfo(world, 0)).toMatchObject({ land: 1, merchant: m!.id, worked: true });
    // It stays (the half pay is measured in 'works enemy land at half pay').
    run(world, 1);
    expect(m!.job).toEqual({ kind: 'rare', site: 0 });
    void ps;
  });
});

// ---- Saves ----

describe('the holder table', () => {
  it('a table of the old one-slot layout is built again from the merchants jobs', () => {
    const world = rareWorld();
    const [a, b] = staff(world, [0, 3]);
    const st = econOf(world);
    expect(st.rareHolder.length).toBe(world.map.rares.length * MERCHANTS_PER_RARE);
    // One slot per site, as before shared sites: site 0 held by a, site 3 by b.
    const old = new Int32Array(world.map.rares.length).fill(-1);
    old[0] = a!.id;
    old[3] = b!.id;
    st.rareHolder = old;
    st.rareVersion++;
    expect(rareSiteInfo(world, 0)).toMatchObject({ merchant: a!.id, merchants: 1, worked: true });
    expect(rareSiteInfo(world, 3)).toMatchObject({ merchant: b!.id, merchants: 1, worked: true });
    expect(rareSiteInfo(world, 1)).toMatchObject({ merchant: -1, merchants: 0 });
    expect(st.rareHolder.length).toBe(world.map.rares.length * MERCHANTS_PER_RARE);
    // Still earning, and a new merchant joins site 0 in a free slot.
    const c = homeMerchant(world);
    world.issue({ kind: 'workRare', player: 0, squadIds: [c.id], site: 0 });
    run(world, 0.1);
    expect(rareSiteInfo(world, 0)!.merchants).toBe(2);
    expect(gain(world, 0, 5)).toBeGreaterThan(0);
  });
});

// ---- Bonuses ----

describe('rare bonuses', () => {
  it('each kind held gives its bonus once: caps, skill, cavalry training, trade and food', () => {
    const world = rareWorld();
    const ps = world.player(0);
    const citizen = citizensOf(world, 0)[0]!;
    const baseSkill = getUnitType(citizen.type.id).skill;
    const cav = UNIT_TYPES.find((u) => u.nation === 'japan' && u.line === 'lightCav')!;
    expect(trainTime(world, 0, cav)).toBe(cav.trainTime);
    const base = CAP_BASE + CAP_PER_CITY_LEVEL;
    expect(ps.caps.food).toBe(base);

    // Both spices sites and one of every other kind.
    const list = staff(world, [0, 3, 4, 5, 6, 7, 8]);
    settle(world);
    const bonus = rareBonusOf(world, 0);
    expect(bonus.kinds).toEqual(['horses', 'spices', 'silk', 'gems', 'wine', 'salt']);
    expect(bonus.foodGather).toBeCloseTo(1 + RARES.spices.value, 12);
    expect(bonus.cavalryTrain).toBeCloseTo(1 - RARES.horses.value, 12);
    expect(bonus.tradeIncome).toBeCloseTo(1 + RARES.silk.value, 12);
    expect(bonus.wealthCap).toBeCloseTo(1 + RARES.gems.value, 12);
    expect(bonus.skill).toBe(RARES.wine.value);
    expect(bonus.allCaps).toBeCloseTo(1 + RARES.salt.value, 12);
    expect(ps.caps.food).toBeCloseTo(base * 1.05, 9);
    expect(ps.caps.wealth).toBeCloseTo(base * 1.05 * 1.1, 9);
    expect(citizen.type.skill).toBeCloseTo(baseSkill + RARES.wine.value, 12);
    expect(trainTime(world, 0, cav)).toBeCloseTo(cav.trainTime * 0.9, 9);
    expect(rareBonusOf(world, 1).mask).toBe(0);
    expect(world.player(1).caps.food).toBe(base);

    // One spices merchant leaves: spices still held. Both leave: gone.
    const leave = (m: Squad): void => {
      world.issue({ kind: 'move', squadIds: [m.id], target: { x: 200, z: 300 }, facing: null, frontage: null });
      run(world, 0.05);
    };
    leave(list[0]!);
    settle(world);
    expect(rareBonusOf(world, 0).foodGather).toBeCloseTo(1.05, 12);
    // list: spices, spices, salt, gems, wine, horses, silk.
    leave(list[1]!);
    leave(list[2]!);
    settle(world);
    expect(rareBonusOf(world, 0).kinds).toEqual(['horses', 'silk', 'gems', 'wine']);
    expect(rareBonusOf(world, 0).foodGather).toBe(1);
    expect(ps.caps.food).toBe(base);
    expect(ps.caps.wealth).toBeCloseTo(base * 1.1, 9);
    leave(list[3]!);
    leave(list[4]!);
    settle(world);
    expect(rareBonusOf(world, 0).kinds).toEqual(['horses', 'silk']);
    expect(citizen.type.skill).toBe(baseSkill);
    expect(ps.caps.wealth).toBe(base);
  });

  it('wine sent off and back sets the skill bonus each time and never stacks it', () => {
    const world = rareWorld();
    const citizen = citizensOf(world, 0)[0]!;
    const base = getUnitType(citizen.type.id).skill;
    const [m] = staff(world, [6]);
    settle(world);
    expect(citizen.type.skill).toBeCloseTo(base + RARES.wine.value, 12);
    const s6 = site(world, 6);
    for (let i = 0; i < 3; i++) {
      // Off the site (far enough that it does not take it again on its own), then back.
      world.issue({ kind: 'move', squadIds: [m!.id], target: { x: s6.x + 20, z: s6.z + 20 }, facing: null, frontage: null });
      run(world, 0.1);
      settle(world);
      expect(rareBonusOf(world, 0).skill).toBe(0);
      expect(citizen.type.skill).toBe(base);
      world.issue({ kind: 'workRare', player: 0, squadIds: [m!.id], site: 6 });
      expect(runUntil(world, working(world, m!), 60)).toBe(true);
      settle(world);
      expect(rareBonusOf(world, 0).skill).toBe(RARES.wine.value);
    }
    expect(citizen.type.skill).toBeCloseTo(base + RARES.wine.value, 12);
  });

  it('spices raise food gathering by 5 percent', () => {
    const food = (spices: boolean): number => {
      const world = rareWorld(3);
      world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
      const city = capitalOf(world, 0);
      const slot = city.farmSlots[0]!;
      const farm = placeBuilding(world, 0, 'farm', slot.x, slot.z, slot.rot, city.id, false);
      slot.building = farm.id;
      finishBuilding(world, econOf(world), farm);
      const crew = citizensOf(world, 0).slice(0, 2);
      world.issue({ kind: 'work', player: 0, squadIds: crew.map((s) => s.id), building: farm.id });
      // The same merchant goes to spices or to salt (salt only raises caps, far above this farm).
      staff(world, [spices ? 0 : 4]);
      run(world, 30);
      const ps = world.player(0);
      const before = ps.stats.gathered.food;
      run(world, 60);
      return ps.stats.gathered.food - before;
    };
    const plain = food(false);
    const spiced = food(true);
    expect(plain).toBeGreaterThan(40);
    expect(spiced / plain).toBeCloseTo(1.05, 2);
  });
});

// ---- Determinism ----

describe('determinism', () => {
  it('a view read between ticks (the UI) is never served stale later in the next tick (the AI)', () => {
    const world = rareWorld();
    const [m] = staff(world, [0]);
    // The UI reads between ticks: the site is worked.
    expect(rareSiteInfo(world, 0)!.worked).toBe(true);
    expect(rareSitesOf(world, 0).find((i) => i.site === 0)!.worked).toBe(true);
    // The next tick (World.tick is still the same): combat engages the merchant, then the economy
    // runs. A reader after it (the AI) must see that the site is no longer worked.
    m!.engaged = true;
    stepEconomy(world, SIM_DT);
    expect(civilPhase(world, m!)).toBe('walking');
    expect(rareSiteInfo(world, 0)!.worked).toBe(false);
    expect(rareSitesOf(world, 0).find((i) => i.site === 0)!.worked).toBe(false);
  });

  it('two runs with the same seed and commands match', () => {
    const play = (): string => {
      const world = rareWorld(7);
      const ms = [0, 3, 6].map(() => homeMerchant(world));
      ms.forEach((m, i) => world.issue({ kind: 'workRare', player: 0, squadIds: [m.id], site: [0, 3, 6][i]! }));
      const s5 = site(world, 5);
      merchant(world, 0, s5.x + 6, s5.z + 1);
      run(world, 70);
      const city = capitalOf(world, 0);
      city.radius = 45;
      rebuildTerritory(world);
      run(world, 30);
      const ps = world.player(0);
      return JSON.stringify({
        res: ps.resources,
        gathered: ps.stats.gathered,
        caps: ps.caps,
        bonus: rareBonusOf(world, 0),
        sites: world.map.rares.map((_, i) => rareSiteInfo(world, i)),
        squads: world.squads.map((s) => [s.id, s.job, s.anchor.x.toFixed(4), s.anchor.z.toFixed(4)]),
      });
    };
    expect(play()).toBe(play());
  });
});

// ---- Budget ----

describe('rares perf', () => {
  it.skipIf(!process.env.PERF)('the economy tick with 40 worked sites and 60 merchants stays well under budget', () => {
    const busy = (seed: number): { world: World; ms: Squad[] } => {
      const map = flatMap(480);
      const sites: RareSite[] = [];
      const kinds: RareKind[] = ['horses', 'spices', 'silk', 'gems', 'wine', 'salt'];
      for (let i = 0; i < 40; i++) {
        const inner = i < 16;
        const a = ((inner ? i : i - 16) / (inner ? 16 : 24)) * Math.PI * 2;
        const r = inner ? 35 : 58;
        sites.push({ id: i, kind: kinds[i % 6]!, x: 120 + Math.sin(a) * r, z: 360 + Math.cos(a) * r });
      }
      map.rares = sites;
      const world = new World(map, { players: PLAYERS, seed });
      setupSkirmishPlayer(world, 0);
      setupSkirmishPlayer(world, 1);
      const ms: Squad[] = [];
      for (let i = 0; i < 60; i++) ms.push(merchant(world, 0, 132 + (i % 10) * 1.5, 350 - Math.floor(i / 10) * 1.5));
      for (let i = 0; i < 40; i++) world.issue({ kind: 'workRare', player: 0, squadIds: [ms[i]!.id], site: i });
      return { world, ms };
    };
    const warm = busy(1).world;
    for (let t = 0; t < 1200; t++) warm.step();
    const { world, ms } = busy(2);
    expect(runUntil(world, () => ms.slice(0, 40).every((m) => civilPhase(world, m) === 'working'), 200)).toBe(true);
    const ticks = 1200;
    let econ = 0;
    let view = 0;
    for (let t = 0; t < ticks; t++) {
      world.step();
      econ += world.timings.economy;
      const t0 = performance.now();
      rareSitesOf(world, 0);
      rareSiteInfo(world, t % 40);
      view += performance.now() - t0;
    }
    console.log(`economy tick ${(econ / ticks).toFixed(3)} ms, rare views ${((view / ticks) * 1000).toFixed(1)} us per frame`);
    expect(econ / ticks).toBeLessThan(0.5);
    expect(view / ticks).toBeLessThan(0.05);
    expect(rareBonusOf(world, 0).kinds.length).toBe(6);
  }, 120000);
});
