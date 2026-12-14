// Soak (docs/TECH.md section 22): five and a half minutes of a busy skirmish economy on the
// generated map, driven only by commands: the governor, Auto Farms, buildings, repeat training, an
// age-up, a second city and a caravan. Checks every second that the books stay straight.

import { describe, expect, it } from 'vitest';
import { localToWorld } from '../../src/core/math';
import type { BuildingTypeId } from '../../src/data/buildings';
import { RESOURCES } from '../../src/data/resources';
import { SANDBOX_PLAYERS } from '../../src/game/sandbox';
import { setupSkirmish } from '../../src/game/skirmish';
import { checkPlacement } from '../../src/sim/cities';
import { civilTypeId } from '../../src/sim/economy';
import { generateMap } from '../../src/sim/map/generate';
import type { SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';

/** The nearest spot to (x, z) where `type` may be placed, or null. */
function spotFor(world: World, p: number, type: BuildingTypeId, x: number, z: number, rot: number, maxR = 50): { x: number; z: number } | null {
  for (let r = 0; r <= maxR; r += 2) {
    const n = r === 0 ? 1 : Math.ceil((2 * Math.PI * r) / 2);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (checkPlacement(world, p, type, px, pz, rot).ok) return { x: px, z: pz };
    }
  }
  return null;
}

/** Bookkeeping that must hold at any time. */
function checkBooks(world: World): void {
  for (const p of world.players) {
    const ps = world.player(p.id);
    for (const r of RESOURCES) {
      expect(Number.isFinite(ps.resources[r])).toBe(true);
      expect(ps.resources[r]).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(ps.rates[r])).toBe(true);
      expect(ps.rates[r]).toBeLessThanOrEqual(ps.caps[r] * 1.35);
    }
    expect(ps.pop).toBeLessThanOrEqual(ps.popCap);
  }
  for (const b of world.buildings) {
    expect(new Set(b.workers).size).toBe(b.workers.length);
    expect(Number.isFinite(b.integrity)).toBe(true);
    expect(b.progress).toBeLessThanOrEqual(1e9);
    for (const id of b.workers) {
      const sq = world.getSquad(id);
      if (sq !== undefined && !sq.destroyed) expect(sq.owner).toBe(b.owner);
    }
  }
  for (const sq of world.squads) {
    for (const so of sq.soldiers) expect(Number.isFinite(so.pos.x) && Number.isFinite(so.pos.z)).toBe(true);
    const job = sq.job;
    if (job === null || job.kind === 'trade' || job.kind === 'rare') continue;
    const b = world.getBuilding(job.building);
    if (b !== undefined) expect(b.workers).toContain(sq.id);
  }
  for (const r of world.routes) {
    if (r.caravan === -1) continue;
    expect(world.getSquad(r.caravan)?.job).toEqual({ kind: 'trade', route: r.id });
  }
}

describe('economy soak', () => {
  it('a busy skirmish economy keeps its books straight', () => {
    const world = new World(generateMap(7), { players: SANDBOX_PLAYERS, seed: 7 });
    setupSkirmish(world);
    const markets: number[] = [];
    for (const p of world.players) {
      const ps = world.player(p.id);
      for (const r of RESOURCES) ps.resources[r] = 5000;
      ps.governor = 'boom';
      const city = world.getCity(ps.capital)!;
      const th = world.getBuilding(city.townHall)!;
      world.issue({ kind: 'autoFarms', player: p.id, city: city.id });
      for (const [type, lx, lz] of [
        ['market', 26, 0],
        ['library', -26, 0],
        ['barracks', 0, -30],
        ['temple', 30, -26],
      ] as const) {
        const c = localToWorld(th, th.rot, lx, lz);
        const s = spotFor(world, p.id, type, c.x, c.z, th.rot);
        if (s !== null) world.issue({ kind: 'build', player: p.id, squadIds: [], building: type, x: s.x, z: s.z, rot: th.rot });
      }
      world.issue({ kind: 'setRepeat', player: p.id, building: th.id, typeId: civilTypeId(p.nation, 'citizen') });
      // A second city toward the map centre, built by five of the start citizens.
      const crew = world.squads.filter((s) => s.owner === p.id && s.type.role === 'citizen').slice(0, 5).map((s) => s.id);
      const far = localToWorld(th, th.rot, 0, 165);
      const hall = spotFor(world, p.id, 'town_hall', far.x, far.z, th.rot, 40);
      expect(hall).not.toBeNull();
      world.issue({ kind: 'build', player: p.id, squadIds: crew, building: 'town_hall', x: hall!.x, z: hall!.z, rot: th.rot });
    }

    const log: SimEvent[] = [];
    let seq = world.events.lastSeq;
    const aged = new Set<number>();
    for (let sec = 0; sec < 330; sec++) {
      for (let t = 0; t < 20; t++) world.step();
      seq = world.events.forEachSince(seq, (e) => log.push(e));
      checkBooks(world);
      for (const p of world.players) {
        // A minute in, the capital's Town Hall researches the next age (play-test round 10: no Library needed).
        const hall = world.getBuilding(world.getCity(world.player(p.id).capital)?.townHall ?? -1);
        if (!aged.has(p.id) && sec >= 60 && hall !== undefined && hall.state === 'done') {
          aged.add(p.id);
          world.issue({ kind: 'research', player: p.id, building: hall.id, tech: 'age' });
        }
        // Once the route exists, the market trains a caravan for it.
        const market = world.buildings.find((b) => b.owner === p.id && b.type === 'market' && b.state === 'done');
        if (market !== undefined && !markets.includes(market.id) && world.routes.some((r) => r.owner === p.id)) {
          markets.push(market.id);
          world.issue({ kind: 'train', player: p.id, building: market.id, typeId: civilTypeId(p.nation, 'caravan'), count: 1 });
        }
      }
    }

    const count = (kind: SimEvent['kind'], owner: number): number => log.filter((e) => e.kind === kind && 'owner' in e && e.owner === owner).length;
    for (const p of world.players) {
      const ps = world.player(p.id);
      expect(ps.stats.gathered.food).toBeGreaterThan(0);
      expect(ps.stats.trained).toBeGreaterThan(0);
      expect(ps.stats.buildings).toBeGreaterThan(4);
      expect(ps.age).toBe(2);
      expect(world.cities.filter((c) => c.owner === p.id)).toHaveLength(2);
      expect(count('cityFounded', p.id)).toBe(1);
      expect(count('tradeArrived', p.id)).toBeGreaterThan(0);
      expect(ps.stats.gathered.wealth).toBeGreaterThan(0);
    }
  }, 120000);
});
