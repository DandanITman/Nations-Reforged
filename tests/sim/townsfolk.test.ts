// Townsfolk (play-test round 10, src/sim/economy/townsfolk.ts): a family per finished House, living in
// their city (strolls, chats, kids at play), not units; running indoors from enemies and the bell and
// out again when it is calm; killed by enemies who reach them and back from the house later; gone with
// the house; the same in two runs of one seed; cheap enough for a few hundred.

import { describe, expect, it } from 'vitest';
import { localToWorld } from '../../src/core/math';
import { TOWNSFOLK } from '../../src/data/townsfolk';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import {
  familyOf,
  folkOut,
  FM_DEAD,
  FM_FOLLOW,
  FM_INSIDE,
  FM_PLAY,
  FM_STAND,
  FM_TALK,
  stepTownsfolk,
  townsfolkOf,
  type Folk,
} from '../../src/sim/economy/townsfolk';
import { razeBuilding } from '../../src/sim/structures';
import type { Building, City } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

/** Two human players (no AI moves anything), each capital with `houses` finished Houses and a market. */
function townWorld(seed = 5, houses = 4): { world: World; city: City; homes: Building[] } {
  const map = flatMap(480);
  map.seed = seed;
  map.regions.push({ id: 0, name: 'W', x: 120, z: 360 }, { id: 1, name: 'E', x: 360, z: 120 });
  const players = PLAYERS.map((p) => ({ ...p, isHuman: true }));
  const world = new World(map, { players, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  const city = world.getCity(world.player(0).capital)!;
  const st = econOf(world);
  const th = world.getBuilding(city.townHall)!;
  const m = localToWorld(th, th.rot, -26, 14);
  finishBuilding(world, st, placeBuilding(world, 0, 'market', m.x, m.z, th.rot, city.id, false));
  const homes: Building[] = [];
  for (let k = 0; k < houses; k++) homes.push(house(world, 0, city));
  return { world, city, homes };
}

/**
 * A finished House of `p` in `city` on open ground round its centre (no placement rules, so tests may
 * build more than a city takes).
 */
function house(world: World, p: number, city: City): Building {
  const nav = world.map.nav;
  const open = (x: number, z: number): boolean => {
    for (let dx = -6; dx <= 6; dx += 2) for (let dz = -6; dz <= 6; dz += 2) if (!nav.isWalkable(x + dx, z + dz)) return false;
    return true;
  };
  for (let r = 18; r <= city.radius * 0.75; r += 9) {
    const n = Math.floor((2 * Math.PI * r) / 10);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = city.x + Math.cos(a) * r;
      const z = city.z + Math.sin(a) * r;
      if (!open(x, z)) continue;
      const b = placeBuilding(world, p, 'house', x, z, 0, city.id, false);
      finishBuilding(world, econOf(world), b);
      return b;
    }
  }
  throw new Error('no spot for a house');
}

function run(world: World, seconds: number, each?: () => void): void {
  const ticks = Math.round(seconds / SIM_DT);
  for (let t = 0; t < ticks; t++) {
    world.step();
    each?.();
  }
}

const folk = (world: World): readonly Folk[] => townsfolkOf(world) ?? [];

describe('townsfolk', () => {
  it('each finished House gets a family: one adult and one or two kids, who are not units', () => {
    const { world, homes } = townWorld();
    const squads = world.squads.length;
    const pop = world.player(0).pop;
    run(world, 2);
    for (const h of homes) {
      const fam = familyOf(world, h.id)!;
      expect(fam).toBeDefined();
      expect(fam[0]!.kid).toBe(false);
      const kids = fam.filter((f) => f.kid).length;
      expect(kids).toBeGreaterThanOrEqual(TOWNSFOLK.kidsMin);
      expect(kids).toBeLessThanOrEqual(TOWNSFOLK.kidsMax);
      expect(fam.length).toBe(1 + kids);
      for (const f of fam) {
        expect(f.owner).toBe(0);
        expect(f.house).toBe(h.id);
        expect(f.parent).toBe(fam[0]!.id);
      }
    }
    // No squads, no population, nothing to select.
    expect(world.squads.length).toBe(squads);
    expect(world.player(0).pop).toBe(pop);
    // The enemy's Town Hall has no house: no folk of player 1.
    expect(folk(world).some((f) => f.owner === 1)).toBe(false);
  });

  it('keeps adults chatting and kids taking occasional trips or following a parent within the city', () => {
    const { world, city, homes } = townWorld(5, 8);
    run(world, 10);
    const out = new Set<number>();
    const far = new Map<number, number>();
    let talks = 0;
    let trips = 0;
    let rests = 0;
    const kidModes = new Set<number>();
    let follows = 0;
    let outside = 0;
    run(world, 240, () => {
      if (world.tick % 10 !== 0) return;
      for (const f of folk(world)) {
        if (!folkOut(f)) continue;
        out.add(f.id);
        const p = f.so.pos;
        if (Math.hypot(p.x - city.x, p.z - city.z) > city.radius) outside++;
        const h = world.getBuilding(f.house)!;
        far.set(f.id, Math.max(far.get(f.id) ?? 0, Math.hypot(p.x - h.x, p.z - h.z)));
        if (f.mode === FM_TALK) talks++;
        if (f.kid) {
          kidModes.add(f.mode);
          if (f.mode === FM_PLAY) trips++;
          if (f.mode === FM_FOLLOW) follows++;
          if (f.mode === FM_STAND) rests++;
        }
      }
    });
    const all = folk(world);
    expect(all.length).toBeGreaterThanOrEqual(homes.length * 2);
    // Everyone came out of the house.
    for (const f of all) expect(out.has(f.id)).toBe(true);
    expect(outside).toBe(0);
    expect(talks).toBeGreaterThan(5);
    expect(kidModes).toEqual(new Set([FM_STAND, FM_PLAY, FM_FOLLOW]));
    expect(rests).toBeGreaterThan(trips + follows);
    // Adults get round the city; kids stay round home and the square.
    const adults = all.filter((f) => !f.kid);
    expect(adults.filter((f) => far.get(f.id)! > 20).length).toBeGreaterThan(adults.length / 2);
  });

  it('run indoors when enemies come near and come out once it is calm', () => {
    const { world } = townWorld();
    run(world, 30);
    const f0 = folk(world).find((f) => folkOut(f))!;
    const p = f0.so.pos;
    const foe = world.spawnSquad(1, 'en_billman', { x: p.x + 20, z: p.z }, 0);
    foe.stance = 'holdFire';
    run(world, 15);
    // Nobody stands outside with the enemy within the danger distance.
    for (const f of folk(world)) {
      if (!folkOut(f)) continue;
      expect(Math.hypot(f.so.pos.x - foe.anchor.x, f.so.pos.z - foe.anchor.z)).toBeGreaterThan(TOWNSFOLK.dangerNear);
    }
    expect(f0.mode).toBe(FM_INSIDE);
    // Hidden at the house: not drawn.
    expect(folkOut(f0)).toBe(false);
    for (const so of foe.soldiers) so.alive = false;
    foe.destroyed = true;
    run(world, TOWNSFOLK.calm - 3);
    expect(f0.mode).toBe(FM_INSIDE);
    run(world, 6);
    expect(folkOut(f0)).toBe(true);
  });

  it('the town bell sends everyone in, and they come out after it stops', () => {
    const { world, city } = townWorld();
    run(world, 30);
    world.issue({ kind: 'ringBell', player: 0, city: city.id, on: true });
    run(world, 25);
    for (const f of folk(world)) expect(f.mode).toBe(FM_INSIDE);
    world.issue({ kind: 'ringBell', player: 0, city: city.id, on: false });
    run(world, TOWNSFOLK.calm + 8);
    for (const f of folk(world)) expect(folkOut(f)).toBe(true);
  });

  it('enemies who reach them kill them; the dead come back from the house later', () => {
    const { world } = townWorld();
    run(world, 30);
    const f0 = folk(world).find((f) => folkOut(f))!;
    // An enemy who keeps up with them (a rider would): one of his men stays at their heels.
    const foe = world.spawnSquad(1, 'en_billman', { x: f0.so.pos.x, z: f0.so.pos.z }, 0);
    foe.stance = 'holdFire';
    let died = false;
    run(world, 8, () => {
      if (f0.mode === FM_DEAD) died = true;
      else {
        const so = foe.soldiers[0]!;
        so.pos.x = f0.so.pos.x + 0.5;
        so.pos.z = f0.so.pos.z;
        foe.anchor.x = so.pos.x;
        foe.anchor.z = so.pos.z;
      }
    });
    expect(died).toBe(true);
    expect(f0.so.alive).toBe(false);
    for (const so of foe.soldiers) so.alive = false;
    foe.destroyed = true;
    run(world, TOWNSFOLK.respawn - 10);
    expect(f0.mode).toBe(FM_DEAD);
    run(world, 30);
    expect(f0.so.alive).toBe(true);
    expect(f0.mode === FM_INSIDE || folkOut(f0)).toBe(true);
  });

  it('a razed house takes its family with it', () => {
    const { world, homes } = townWorld();
    run(world, 20);
    const h = homes[0]!;
    const fam = [...familyOf(world, h.id)!];
    razeBuilding(world, h);
    run(world, 40);
    expect(familyOf(world, h.id)).toBeUndefined();
    const left = new Set(folk(world).map((f) => f.id));
    for (const f of fam) expect(left.has(f.id)).toBe(false);
  });

  it('do the same things in two runs of the same seed', () => {
    const trace = (): string => {
      const { world } = townWorld(9, 5);
      run(world, 90);
      return folk(world)
        .map((f) => `${f.id}:${f.mode}:${f.so.pos.x.toFixed(4)},${f.so.pos.z.toFixed(4)}`)
        .join(' ');
    };
    expect(trace()).toBe(trace());
  });

  it('leave the world rng alone: the match plays the same with or without them', () => {
    const { world } = townWorld(4, 3);
    run(world, 20);
    const a = world.rng.next();
    const { world: other } = townWorld(4, 0);
    run(other, 20);
    expect(other.rng.next()).toBe(a);
  });

  it('a few hundred stay cheap', () => {
    const { world } = townWorld(6, 0);
    // Forty houses' worth of families round the capital (more than one city's limit, on purpose).
    const city = world.getCity(world.player(0).capital)!;
    for (let k = 0; k < 40; k++) house(world, 0, city);
    run(world, 30);
    const n = folk(world).length;
    expect(n).toBeGreaterThanOrEqual(80);
    const t0 = performance.now();
    for (let t = 0; t < 400; t++) stepTownsfolk(world, SIM_DT);
    const per = (performance.now() - t0) / 400;
    // Well under a millisecond a tick for this many (generous for slow test machines).
    expect(per).toBeLessThan(1.5);
  });
});
