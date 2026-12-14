// The dam (docs/TECH.md section 26.2): razing it floods the valley DAM.floodDelay seconds later. The
// flood zone's vertices sink below the water, the nav cells there turn into deep (blocked) or shallow
// (slow) water, soldiers are pushed out, farms there are lost with their slots, territory updates.

import { describe, expect, it } from 'vitest';
import { DAM } from '../../src/data/objectives';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { heightAt } from '../../src/sim/map/heightfield';
import { TerrainKind } from '../../src/sim/map/types';
import { damFlooded, setupObjectives } from '../../src/sim/objectives';
import { razeBuilding } from '../../src/sim/structures';
import type { SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

const NEUTRAL = 2;
const WITH_NEUTRAL: PlayerInfo[] = [...PLAYERS, { id: NEUTRAL, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true }];

function run(world: World, seconds: number, log: SimEvent[] = []): SimEvent[] {
  let seq = world.events.lastSeq;
  const ticks = Math.round(seconds * 20);
  for (let t = 0; t < ticks; t++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => log.push(e));
  }
  return log;
}

const ofKind = <K extends SimEvent['kind']>(log: SimEvent[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  log.filter((e) => e.kind === kind) as Extract<SimEvent, { kind: K }>[];

/** A world whose flood zone (a square of `half` m round player 0's first farm slot) sinks `depth` m below the water. */
function damWorld(depth: number, half = 14) {
  const map = flatMap(640);
  const world = new World(map, { players: WITH_NEUTRAL, seed: 6 });
  for (const p of world.players) setupSkirmishPlayer(world, p.id);
  for (const ps of world.playerStates) ps.governor = 'off';
  const city = world.getCity(world.player(0).capital)!;
  const slot = city.farmSlots[0]!;
  const vertices: number[] = [];
  const res = map.heightRes;
  for (let iz = Math.round((slot.z - half) / res); iz <= Math.round((slot.z + half) / res); iz++) {
    for (let ix = Math.round((slot.x - half) / res); ix <= Math.round((slot.x + half) / res); ix++) vertices.push(iz * map.hw + ix);
  }
  const damX = slot.x + 60;
  const damZ = slot.z - 60;
  map.flood = { damX, damZ, damRot: 0, vertices, depth };
  map.sites = [{ kind: 'dam', x: damX, z: damZ, rot: 0, nation: '' }];
  setupObjectives(world);
  const farm = placeBuilding(world, 0, 'farm', slot.x, slot.z, slot.rot, city.id, false);
  finishBuilding(world, econOf(world), farm);
  slot.building = farm.id;
  const dam = world.objectives.find((o) => o.kind === 'dam')!;
  return { world, map, city, slot, farm, dam, vertices };
}

describe('the dam', () => {
  it('stands as a neutral site building across the flood zone', () => {
    const { world, dam } = damWorld(1.2);
    const b = world.getBuilding(dam.building)!;
    expect(b.type).toBe('dam');
    expect(b.owner).toBe(NEUTRAL);
    expect(b.state).toBe('done');
    expect(dam.owner).toBe(NEUTRAL);
    expect(damFlooded(world)).toBe(false);
  });

  it('razed, it floods the valley after its delay: deep water blocks, farms go, soldiers step out', () => {
    const { world, map, city, slot, farm, dam, vertices } = damWorld(1.2);
    const sx = slot.x;
    const sz = slot.z;
    const nav = map.nav;
    expect(nav.isWalkable(sx, sz)).toBe(true);
    // A squad of player 1 stands in the valley; one of player 0 at the dam.
    const wet = world.spawnSquad(1, 'en_briton_spear', { x: sx, z: sz }, 0);
    wet.stance = 'standGround';
    world.spawnSquad(0, 'jp_yari_ashigaru', { x: dam.x, z: dam.z + 12 }, 0).stance = 'holdFire';
    const v0 = world.territory.version;
    razeBuilding(world, world.getBuilding(dam.building)!);
    const log = run(world, DAM.floodDelay - 1);
    expect(ofKind(log, 'damBroken')).toEqual([]);
    expect(heightAt(map, sx, sz)).toBeGreaterThan(map.waterLevel);
    run(world, 1.5, log);
    expect(ofKind(log, 'damBroken')).toEqual([expect.objectContaining({ objective: dam.id, by: 0 })]);
    expect(damFlooded(world)).toBe(true);
    // The floor sank and is deep water now.
    for (const v of vertices) {
      expect(map.heights[v]).toBeCloseTo(map.waterLevel - 1.2, 6);
      expect(map.kinds[v]).toBe(TerrainKind.Deep);
    }
    expect(heightAt(map, sx, sz)).toBeLessThan(map.waterLevel);
    expect(nav.isWalkable(sx, sz)).toBe(false);
    // The farm is gone and its slot with it; no slot is left under water.
    expect(world.getBuilding(farm.id)).toBeUndefined();
    expect(city.farmSlots.some((s) => heightAt(map, s.x, s.z) < map.waterLevel)).toBe(false);
    expect(city.farmSlots.length).toBeGreaterThan(0);
    // Soldiers stand on walkable ground again.
    nav.mover = 1;
    for (const so of wet.soldiers) if (so.alive) expect(nav.isWalkable(so.pos.x, so.pos.z)).toBe(true);
    nav.mover = -1;
    expect(world.territory.version).toBeGreaterThan(v0);
    expect(dam.used).toBe(true);
    // It floods once.
    expect(ofKind(run(world, 2), 'damBroken')).toEqual([]);
  });

  it('razes only what the water reaches, and relics on the valley floor wash ashore', () => {
    const { world, map, city, slot, dam } = damWorld(1.2);
    // A temple on the valley floor falls; a barracks on a bank whose corner already dipped into the
    // water (outside the flood zone) is not the flood's doing and stands.
    const temple = placeBuilding(world, 0, 'temple', slot.x + 3, slot.z + 3, 0, city.id, true);
    const bx = slot.x + 40;
    const bz = slot.z;
    const barracks = placeBuilding(world, 0, 'barracks', bx, bz, 0, city.id, true);
    const res = map.heightRes;
    map.heights[Math.round((bz + barracks.d / 2) / res) * map.hw + Math.round((bx + barracks.w / 2) / res)] = -30;
    expect(heightAt(map, bx + barracks.w / 2, bz + barracks.d / 2)).toBeLessThan(map.waterLevel);
    const relic = { id: world.newRelicId(), type: 'sun_disk', x: slot.x, z: slot.z, carrier: -1, temple: -1, owner: -1 };
    world.addRelic(relic);
    razeBuilding(world, world.getBuilding(dam.building)!);
    run(world, DAM.floodDelay + 0.5);
    expect(damFlooded(world)).toBe(true);
    expect(world.getBuilding(temple.id)!.state).toBe('razed');
    expect(world.getBuilding(barracks.id)!.state).toBe('done');
    // The relic lies on ground a priest can walk to.
    expect(map.nav.isWalkable(relic.x, relic.z)).toBe(true);
    expect(Math.hypot(relic.x - slot.x, relic.z - slot.z)).toBeGreaterThan(1);
  });

  it('a shallow flood leaves wadeable water', () => {
    const { world, map, slot, dam } = damWorld(0.3, 20);
    razeBuilding(world, world.getBuilding(dam.building)!);
    run(world, DAM.floodDelay + 0.5);
    const nav = map.nav;
    const i = nav.index(nav.cellX(slot.x), nav.cellZ(slot.z));
    expect(nav.speed[i]).toBe(128);
    expect(nav.isWalkable(slot.x, slot.z)).toBe(true);
    expect(map.kinds[Math.round(slot.z / map.heightRes) * map.hw + Math.round(slot.x / map.heightRes)]).toBe(TerrainKind.Shallow);
  });
});
