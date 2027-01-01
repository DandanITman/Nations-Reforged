// Play-test round 15: builders repairing a burning building put the fire out and bring it back to full
// integrity. The fire's own burn ticks no longer hold off repairs (only real hits do: a torch briefly,
// a siege or soldier hit for REPAIR_AFTER_HIT), each builder beats the fire down at TORCH.douse, and
// builders stay on a whole building while it still burns. Farmers can also help after a raid.

import { describe, expect, it } from 'vitest';
import { localToWorld } from '../../src/core/math';
import { TORCH } from '../../src/data/weapons';
import { burnLevel } from '../../src/render/effects/burning';
import { fireLevel } from '../../src/render/effects/materials';
import { hashDiff, worldHash } from '../../src/save/hash';
import { CommandRecorder } from '../../src/save/recorder';
import { Replay } from '../../src/save/replay';
import { countIssued } from '../../src/save/tap';
import { addFire, buildingFire } from '../../src/sim/combat/torches';
import { civilPhase, setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { REPAIR_AFTER_HIT, REPAIR_AFTER_TORCH } from '../../src/sim/economy/tuning';
import { damageBuilding, repairedSinceHit, repairHoldLeft } from '../../src/sim/structures';
import type { Building, City, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

function econWorld(seed = 1, size = 480): World {
  const map = flatMap(size);
  map.regions.push(
    { id: 0, name: 'Westmarch', x: size * 0.25, z: size * 0.75 },
    { id: 1, name: 'Eastreach', x: size * 0.75, z: size * 0.25 },
  );
  const world = new World(map, { players: PLAYERS, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  return world;
}

const capitalOf = (world: World, p: number): City => world.getCity(world.player(p).capital)!;
const citizens = (world: World, p: number): Squad[] => world.squads.filter((s) => s.owner === p && s.type.role === 'citizen');

/** Step `seconds`; stop early (true) once `until` holds. */
function run(world: World, seconds: number, until?: () => boolean): boolean {
  const ticks = Math.round(seconds * 20);
  for (let t = 0; t < ticks; t++) {
    world.step();
    if (until?.()) return true;
  }
  return false;
}

/**
 * Player 0's capital with a finished barracks at half integrity, just torched by player 1 and burning
 * at full fire. `governor`: false turns player 0's governor off, so only ordered builders repair.
 */
function burningBarracks(seed: number, governor: boolean): { world: World; b: Building; setupQueued: number } {
  const world = econWorld(seed);
  // Record from here on, like a match (a save's record and its setup count; see src/save/replay.ts).
  world.recorder = new CommandRecorder();
  const setupQueued = countIssued(world, () => {
    if (!governor) world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
  });
  const city = capitalOf(world, 0);
  const th = world.getBuilding(city.townHall)!;
  const p = localToWorld(th, th.rot, 0, 32);
  const b = placeBuilding(world, 0, 'barracks', p.x, p.z, th.rot, city.id, false);
  finishBuilding(world, econOf(world), b);
  b.integrity = b.maxIntegrity * 0.5;
  damageBuilding(world, b, TORCH.damage, 'torch', b.x, 2, b.z, 1);
  addFire(world, b, 1, 1);
  return { world, b, setupQueued };
}

describe('repair holds', () => {
  it('a siege hit holds repairs REPAIR_AFTER_HIT, a torch REPAIR_AFTER_TORCH, the burn itself nothing', () => {
    const { world, b } = burningBarracks(1, false);
    expect(repairHoldLeft(world, b)).toBeCloseTo(REPAIR_AFTER_TORCH, 6);
    run(world, REPAIR_AFTER_TORCH + 1);
    // Burn ticks hit it all along (hitAt moves) but hold nothing.
    expect(world.time - b.hitAt).toBeLessThan(1);
    expect(repairHoldLeft(world, b)).toBe(0);
    damageBuilding(world, b, 5, 'stone', b.x, 2, b.z, 1);
    expect(repairHoldLeft(world, b)).toBeCloseTo(REPAIR_AFTER_HIT, 6);
    // A torch after a siege hit does not shorten the siege hold.
    damageBuilding(world, b, 1, 'torch', b.x, 2, b.z, 1);
    expect(repairHoldLeft(world, b)).toBeCloseTo(REPAIR_AFTER_HIT, 6);
  });
});

describe('repairing a burning building', () => {
  it('one builder quickly puts a full fire out, then repairs to full and leaves', () => {
    const { world, b } = burningBarracks(2, false);
    const [crew] = citizens(world, 0);
    world.issue({ kind: 'work', player: 0, squadIds: [crew!.id], building: b.id });
    // He walks there (a few seconds) and starts work.
    const out = run(world, 40, () => buildingFire(world, b) === 0);
    expect(out).toBe(true);
    const fireOut = world.time;
    expect(fireOut).toBeLessThan(15);
    expect(burnLevel(world, b)).toBe(0);
    expect(b.state).toBe('done');
    const low = b.integrity;
    // 750 integrity at REPAIR_RATE 10 per worker-second: about 75 s of work.
    const whole = run(world, 120, () => b.integrity >= b.maxIntegrity);
    expect(whole).toBe(true);
    expect(b.integrity).toBe(b.maxIntegrity);
    expect(b.integrity).toBeGreaterThan(low);
    expect(buildingFire(world, b)).toBe(0);
    run(world, 2);
    expect(crew!.job).toBeNull();
    // eslint-disable-next-line no-console
    console.log(`repair fire: one builder, fire out at ${fireOut.toFixed(1)} s, lowest integrity ${low.toFixed(0)} of ${b.maxIntegrity}, whole at ${world.time.toFixed(1)} s`);
  });

  it('one builder puts a fresh full fire out in two seconds of work, even on repair hold', () => {
    const times: number[] = [];
    for (const n of [1, 3]) {
      const { world, b } = burningBarracks(3, false);
      const crew = citizens(world, 0).slice(0, n);
      world.issue({ kind: 'work', player: 0, squadIds: crew.map((s) => s.id), building: b.id });
      // Time only the fire response, once everyone has arrived at their spot.
      expect(run(world, 30, () => crew.every((s) => civilPhase(world, s) === 'working'))).toBe(true);
      damageBuilding(world, b, 1, 'torch', b.x, 2, b.z, 1);
      addFire(world, b, 1, 1);
      const start = world.time;
      const fireAtStart = buildingFire(world, b);
      expect(run(world, 30, () => buildingFire(world, b) === 0)).toBe(true);
      times.push(world.time - start);
      expect(repairHoldLeft(world, b)).toBeGreaterThan(0);
      expect(burnLevel(world, b)).toBe(0);
      // eslint-disable-next-line no-console
      console.log(`repair fire: ${n} builder(s) from fire ${fireAtStart.toFixed(2)}: out in ${(world.time - start).toFixed(1)} s`);
    }
    expect(times[0]).toBeGreaterThan(1.7);
    expect(times[0]).toBeLessThan(2.1);
    expect(times[1]).toBeLessThan(0.8);
  });

  it('integrity rises while builders work on it, and it ends whole and not burning', () => {
    const { world, b } = burningBarracks(4, false);
    const crew = citizens(world, 0).slice(0, 3);
    world.issue({ kind: 'work', player: 0, squadIds: crew.map((s) => s.id), building: b.id });
    run(world, 15);
    // Within 15 s of the order (walk included) it is out and already climbing.
    expect(buildingFire(world, b)).toBe(0);
    const mid = b.integrity;
    // Still under half: the battered-timber rule would show flames, but repair has put them out.
    expect(mid).toBeLessThan(b.maxIntegrity * 0.5);
    expect(fireLevel(b)).toBeGreaterThan(0);
    expect(burnLevel(world, b)).toBe(0);
    run(world, 5);
    expect(b.integrity).toBeGreaterThan(mid + 50);
    expect(run(world, 60, () => b.integrity >= b.maxIntegrity)).toBe(true);
    expect(buildingFire(world, b)).toBe(0);
    expect(burnLevel(world, b)).toBe(0);
  });

  it('a new hit on a battered timber building shows its flames again until it is repaired', () => {
    const { world, b } = burningBarracks(7, false);
    const crew = citizens(world, 0).slice(0, 3);
    world.issue({ kind: 'work', player: 0, squadIds: crew.map((s) => s.id), building: b.id });
    run(world, 15);
    expect(burnLevel(world, b)).toBe(0);
    // A siege stone: repairs are held REPAIR_AFTER_HIT, so the flames stay while the crew waits.
    damageBuilding(world, b, 5, 'stone', b.x, 2, b.z, 1);
    run(world, 2);
    expect(b.integrity).toBeLessThan(b.maxIntegrity * 0.5);
    expect(burnLevel(world, b)).toBeGreaterThan(0);
  });

  it('the governor (AI and human) sends builders that put it out and repair it', () => {
    const { world, b } = burningBarracks(5, true);
    expect(run(world, 40, () => buildingFire(world, b) === 0)).toBe(true);
    expect(world.time).toBeLessThan(30);
    expect(run(world, 120, () => b.integrity >= b.maxIntegrity)).toBe(true);
  });

  it('an unattended full blaze burns the barracks down, while a smaller one dies out', () => {
    const { world, b } = burningBarracks(6, false);
    const small = placeBuilding(world, 0, 'house', b.x + 24, b.z, 0, b.city, false);
    finishBuilding(world, econOf(world), small);
    addFire(world, small, 0.5, 1);
    run(world, 20);
    expect(buildingFire(world, b)).toBe(1);
    expect(b.integrity).toBeGreaterThan(0);
    expect(buildingFire(world, small)).toBe(0);
    expect(small.integrity).toBeLessThan(small.maxIntegrity);
    const left = small.integrity;
    run(world, 10);
    expect(b.state).toBe('razed');
    expect(buildingFire(world, b)).toBe(0);
    expect(burnLevel(world, b)).toBe(0);
    expect(small.integrity).toBe(left);
  });

  it('a farmer waits out fresh torches, puts the field out and goes back to harvesting', () => {
    const world = econWorld(9);
    world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
    const city = capitalOf(world, 0);
    const slot = city.farmSlots[0]!;
    const farm = placeBuilding(world, 0, 'farm', slot.x, slot.z, slot.rot, city.id, false);
    finishBuilding(world, econOf(world), farm);
    const worker = citizens(world, 0)[0]!;
    world.issue({ kind: 'work', player: 0, squadIds: [worker.id], building: farm.id });
    expect(run(world, 30, () => civilPhase(world, worker) === 'working')).toBe(true);
    expect(worker.job?.kind).toBe('gather');
    for (let i = 0; i < 4; i++) {
      addFire(world, farm, 1, 1);
      run(world, 1);
      expect(buildingFire(world, farm)).toBeGreaterThan(0.94);
    }
    expect(run(world, 5, () => buildingFire(world, farm) === 0)).toBe(true);
    expect(farm.integrity).toBeLessThan(farm.maxIntegrity);
    expect(worker.job?.kind).toBe('gather');
    const harvest = world.player(0).stats.gathered.food;
    run(world, 3);
    expect(world.player(0).stats.gathered.food).toBeGreaterThan(harvest);
  });
});

describe('save and load mid-fire', () => {
  // The repair holds and repair times are WeakMaps per world, outside the hash: a save replays its
  // commands from the start, so they must come back the same. Fire is outside the hash too, so it and
  // the holds are compared by hand.
  it('a save made while builders fight the fire replays to the same fire, holds and integrity, and plays on the same', () => {
    const a = burningBarracks(8, false);
    const crew = citizens(a.world, 0).slice(0, 2);
    run(a.world, 1);
    a.world.issue({ kind: 'work', player: 0, squadIds: crew.map((s) => s.id), building: a.b.id });
    // Save mid-fire while the builders are working and the fire still burns.
    expect(run(a.world, 30, () => crew.some((s) => civilPhase(a.world, s) === 'working'))).toBe(true);
    run(a.world, 0.2);
    expect(buildingFire(a.world, a.b)).toBeGreaterThan(0);
    const save = { tick: a.world.tick, log: a.world.recorder!.slice() };
    expect(save.log.some((r) => r.cmd.kind === 'work')).toBe(true);

    const b = burningBarracks(8, false);
    const replay = new Replay(b.world, save, b.setupQueued);
    replay.runAll();
    replay.finish();
    expect(replay.mismatches).toBe(0);
    const bb = b.world.getBuilding(a.b.id)!;
    const same = (): void => {
      expect(hashDiff(worldHash(a.world), worldHash(b.world))).toEqual([]);
      expect(buildingFire(b.world, bb)).toBe(buildingFire(a.world, a.b));
      expect(repairHoldLeft(b.world, bb)).toBe(repairHoldLeft(a.world, a.b));
      expect(repairedSinceHit(b.world, bb)).toBe(repairedSinceHit(a.world, a.b));
      expect(bb.integrity).toBe(a.b.integrity);
      expect(burnLevel(b.world, bb)).toBe(burnLevel(a.world, a.b));
    };
    same();
    // A siege hit after the load sets the same long hold in both.
    damageBuilding(a.world, a.b, 5, 'stone', a.b.x, 2, a.b.z, 1);
    damageBuilding(b.world, bb, 5, 'stone', bb.x, 2, bb.z, 1);
    same();
    for (let i = 0; i < 6; i++) {
      run(a.world, 20);
      run(b.world, 20);
      same();
    }
    expect(buildingFire(a.world, a.b)).toBe(0);
  });
});
