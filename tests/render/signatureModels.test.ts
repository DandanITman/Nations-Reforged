// Signature buildings (play-test round 10b): the Royal Keep, Castra Praetoria, Hayauma Relay Station
// and Pi-Ramesses Royal Stables models (render/buildings/kit/signatures.ts, signaturesEast.ts) for
// every nation look and era, and their power effects (render/effects/SignatureEffects.ts): beacon
// fires, the legion's muster, relay riders and the Nile's glow, hidden under fog of war.

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Rng } from '../../src/core/rng';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import type { PlayerInfo } from '../../src/data/players';
import { SIGNATURE, SIGNATURES } from '../../src/data/signatures';
import { BUILDING_PICK_HEIGHT } from '../../src/input/buildingPick';
import { buildModel, NATION_IDS } from '../../src/render/buildings/models';
import { FogFilter } from '../../src/render/effects/fog';
import { SignatureEffects } from '../../src/render/effects/SignatureEffects';
import { createArmy } from '../../src/sim/armies';
import { placeBuilding } from '../../src/sim/economy/construction';
import { applySignatureCommand, stepSignatures } from '../../src/sim/signature';
import type { Army, Building, City } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap } from '../sim/helpers';

const SIGNATURE_TYPES: BuildingTypeId[] = ['royal_keep', 'castra', 'relay_station', 'royal_stables'];
/** Triangle budget of one signature model. */
const TRI_LIMIT = 6000;

describe('signature building models', () => {
  for (const type of SIGNATURE_TYPES) {
    it(`${type}: fits its footprint, stays under ${TRI_LIMIT} triangles, every nation look and era`, () => {
      const def = BUILDINGS[type];
      const counts = new Set<number>();
      for (const nation of NATION_IDS) {
        for (let era = 1; era <= 4; era++) {
          const m = buildModel(type, nation, era);
          expect(m.triangles, `${nation} ${era}`).toBeGreaterThan(500);
          expect(m.triangles, `${nation} ${era}`).toBeLessThan(TRI_LIMIT);
          expect(m.fit, `${nation} ${era}`).toBe(1);
          expect(m.w).toBe(def.w);
          expect(m.d).toBe(def.d);
          expect(m.height).toBeGreaterThan(3);
          expect(m.height).toBeLessThanOrEqual(BUILDING_PICK_HEIGHT[type]);
          const pos = m.geometry.getAttribute('position');
          for (let i = 0; i < pos.count; i++) {
            if (Math.abs(pos.getX(i)) > def.w / 2 + 1e-3 || Math.abs(pos.getZ(i)) > def.d / 2 + 1e-3) throw new Error(`${type} ${nation} ${era}: vertex ${i} outside`);
            if (!Number.isFinite(pos.getY(i))) throw new Error(`${type} ${nation} ${era}: bad vertex ${i}`);
          }
          if (nation === NATION_IDS[0]) counts.add(m.triangles);
          m.geometry.dispose();
        }
      }
      // The eras look different.
      expect(counts.size).toBeGreaterThan(1);
    });
  }

  it('a signature model wears its own nation look whatever nation is asked', () => {
    for (const type of SIGNATURE_TYPES) {
      const a = buildModel(type, NATION_IDS[0]!, 3);
      for (const nation of NATION_IDS) {
        const b = buildModel(type, nation, 3);
        expect(b.triangles, `${type} ${nation}`).toBe(a.triangles);
        b.geometry.dispose();
      }
      a.geometry.dispose();
    }
  });
});

// ---- Effects ----

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'England', nation: 'england', color: 0xd63a2f, isHuman: true },
  { id: 1, name: 'Japan', nation: 'japan', color: 0x2f6fdb, isHuman: false },
  { id: 2, name: 'Rome', nation: 'rome', color: 0x9b3fc4, isHuman: false },
  { id: 3, name: 'Egypt', nation: 'egypt', color: 0xe0b030, isHuman: false },
];

function makeWorld(): World {
  const map = flatMap(600);
  // A lake west of (150, 450) for the Nile.
  for (let iz = 0; iz < map.hd; iz++) {
    for (let ix = 0; ix < map.hw; ix++) {
      const x = ix * map.heightRes;
      const z = iz * map.heightRes;
      if ((x - 100) ** 2 + (z - 450) ** 2 < 40 * 40) map.heights[iz * map.hw + ix] = -2;
    }
  }
  return new World(map, { players: PLAYERS, seed: 4 });
}

function built(world: World, owner: number, type: BuildingTypeId, x: number, z: number): Building {
  return placeBuilding(world, owner, type, x, z, 0, -1, true);
}

function cast(world: World, b: Building): void {
  stepSignatures(world, 0);
  applySignatureCommand(world, { kind: 'signaturePower', player: b.owner, building: b.id });
}

/** Blind player 0 outside its own buildings' spots (the stand-in vision sees nothing of the others). */
function blind(world: World): void {
  Object.assign(world.vision, { visible: (p: number) => p !== 0 });
}

function run(fx: SignatureEffects, world: World, seconds: number, fx0: number, fz0: number, strategicT = 0): void {
  for (let t = 0; t < seconds; t += 0.1) {
    world.time += 0.1;
    fx.update(0.1, fx0, fz0, strategicT);
  }
}

describe('signature power effects', () => {
  it('Beacon Fires burn on the keep and catch on a fort down the chain', () => {
    const world = makeWorld();
    const keep = built(world, 0, 'royal_keep', 200, 200);
    built(world, 0, 'watch_fort', 300, 200);
    cast(world, keep);
    const fx = new SignatureEffects(null, world, new Rng(1), new FogFilter(world, 0));
    run(fx, world, 0.5, 200, 200);
    expect(fx.glow.count).toBeGreaterThan(0);
    run(fx, world, 6, 300, 200);
    expect(fx.glow.count).toBeGreaterThan(10);
    expect(fx.smoke.count).toBeGreaterThan(0);
    // Out when the power ends.
    run(fx, world, 40, 200, 200);
    expect(fx.glow.count).toBe(0);
  });

  it("hides an enemy's beacons under fog", () => {
    const world = makeWorld();
    blind(world);
    const keep = built(world, 0, 'royal_keep', 200, 200);
    cast(world, keep);
    const fx = new SignatureEffects(null, world, new Rng(1), new FogFilter(world, 1));
    run(fx, world, 3, 200, 200);
    expect(fx.glow.count).toBeGreaterThan(0);
    const blindFx = new SignatureEffects(null, world, new Rng(1), new FogFilter(world, 2));
    Object.assign(world.vision, { visible: () => false });
    run(blindFx, world, 3, 200, 200);
    expect(blindFx.glow.count).toBe(0);
  });

  it('Legion Muster flashes at the castra gate and glints the eagle', () => {
    const world = makeWorld();
    const castra = built(world, 2, 'castra', 300, 300);
    const fx = new SignatureEffects(null, world, new Rng(1), new FogFilter(world, 2));
    fx.handle({ kind: 'signaturePower', owner: 2, building: castra.id, power: 'legionMuster', x: castra.x, z: castra.z, until: world.time, seq: 1, tick: 0 });
    expect(fx.glow.count).toBeGreaterThan(20);
    expect(fx.smoke.count).toBeGreaterThan(5);
    Object.assign(world.vision, { visible: () => false });
    const hidden = new SignatureEffects(null, world, new Rng(1), new FogFilter(world, 0));
    hidden.handle({ kind: 'signaturePower', owner: 2, building: castra.id, power: 'legionMuster', x: castra.x, z: castra.z, until: world.time, seq: 1, tick: 0 });
    expect(hidden.glow.count + hidden.smoke.count).toBe(0);
  });

  it('Swift Relay sends riders toward each army and lights fires behind them', () => {
    const world = makeWorld();
    const station = built(world, 1, 'relay_station', 450, 150);
    const sq = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 450, z: 450 }, 0);
    const army: Army = {
      id: world.newArmyId(),
      owner: 1,
      name: 'Army',
      squads: [sq.id],
      general: -1,
      doctrine: 'bold',
      order: { kind: 'none' } as Army['order'],
      label: '',
      path: [],
      reinforce: false,
      autoSkills: { rally: false, inspire: false, forcedMarch: false },
      strength0: 0,
    };
    world.addArmy(army);
    sq.army = army.id;
    cast(world, station);
    const scene = new THREE.Scene();
    const fx = new SignatureEffects(scene, world, new Rng(1), new FogFilter(world, 1));
    run(fx, world, 1, 450, 300);
    expect(fx.riderCount).toBe(1);
    run(fx, world, 4, 450, 300);
    expect(fx.riderCount).toBe(2);
    // Route fires: about 300 m, so 6 fires; the first rider has passed some by now (24 m/s).
    expect(fx.glow.count).toBeGreaterThan(10);
    // Strategic zoom hides the riders.
    run(fx, world, 0.2, 450, 300, 0.8);
    expect(fx.riderCount).toBe(0);
    // Gone after the power.
    run(fx, world, 30, 450, 300);
    expect(fx.riderCount).toBe(0);
    fx.dispose();
  });

  it('Fresh Remounts signals the Mongol army and Yam Station without a courier crossing the map', () => {
    const world = new World(flatMap(600), {
      players: [{ ...PLAYERS[0]!, nation: 'mongols' }], seed: 4,
    });
    const station = built(world, 0, 'relay_station', 250, 100);
    const squad = world.spawnSquad(0, 'mo_elite', { x: 250, z: 400 }, 0);
    createArmy(world, 0, [squad.id]);
    const fx = new SignatureEffects(new THREE.Scene(), world, new Rng(1), new FogFilter(world, 0));
    const glow = vi.spyOn(fx.glow, 'emit');
    cast(world, station);
    world.events.forEachSince(0, e => {
      if (e.kind === 'signaturePower') fx.handle(e);
    });
    expect(squad.speedMult).toBe(SIGNATURE.relay.marchSpeed);
    for (let frame = 0; frame < SIGNATURES.mongols.power.duration * 10; frame++) {
      world.time = frame / 10;
      fx.update(0.1, 250, 250, 0);
      expect(fx.riderCount).toBe(0);
    }
    const positions = glow.mock.calls.map(([, , , z]) => z);
    glow.mockRestore();
    expect(positions.some(z => Math.abs(z - station.z) < 10)).toBe(true);
    expect(positions.some(z => Math.abs(z - squad.anchor.z) < 10)).toBe(true);
    expect(positions.some(z => z > station.z + 10 && z < squad.anchor.z - 10)).toBe(false);
    fx.dispose();
  });

  it('Nile Inundation lights the water near a city and farms near water', () => {
    const world = makeWorld();
    const stables = built(world, 3, 'royal_stables', 300, 500);
    const city = { id: world.newCityId(), owner: 3, x: 150, z: 450, radius: 60, level: 1, ruined: false } as unknown as City;
    world.addCity(city);
    built(world, 3, 'farm', 150, 450);
    cast(world, stables);
    const fx = new SignatureEffects(null, world, new Rng(1), new FogFilter(world, 3));
    run(fx, world, 2, 150, 450);
    expect(fx.glow.count).toBeGreaterThan(15);
    // Every glow sits on or over the water or the farm, near the city.
    run(fx, world, 70, 150, 450);
    expect(fx.glow.count).toBe(0);
  });
});
