// Signature buildings (play-test round 10b, data/signatures.ts, sim/signature): the data, the one per
// player and own nation rule, who counts as holding one, each nation's passive and active power, the
// cooldown and refusals, the same run twice, and the AI casting its power.

import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import type { NationId } from '../../src/data/nations';
import type { PlayerInfo } from '../../src/data/players';
import { SIGNATURE, SIGNATURES, SIGNATURE_TYPES, signatureOfType } from '../../src/data/signatures';
import { UNIT_TYPES, type UnitTypeDef } from '../../src/data/units';
import { worldHash } from '../../src/save/hash';
import { checkPlacement, nationBuildingProblem } from '../../src/sim/cities';
import { structureShots } from '../../src/sim/combat/structureFire';
import { econOf } from '../../src/sim/economy/state';
import { effectiveType, refreshCaps } from '../../src/sim/economy/players';
import { enqueue, trainTime, unitCost } from '../../src/sim/economy/training';
import { shelterCapacity } from '../../src/sim/fieldworks/shelter';
import {
  beaconLightAt,
  beaconLit,
  castraSkill,
  castraSpare,
  farmNearWater,
  hasSignature,
  inundationFoodMul,
  isRelayFast,
  keepRepairMul,
  powerCooldown,
  powerProblem,
} from '../../src/sim/signature';
import { isStructure } from '../../src/sim/structures';
import type { Building, City } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { ofKind, run } from './combatHelpers';
import { addBuilding, addCity, rich } from './fortsHelpers';
import { flatMap } from './helpers';

/** A two player world: player 0 of `nation`, player 1 its enemy. */
function worldOf(nation: NationId, seed = 7, foe: NationId = nation === 'japan' ? 'egypt' : 'japan', size = 400): World {
  const players: PlayerInfo[] = [
    { id: 0, name: 'Me', nation, color: 0x2f6fdb, isHuman: true },
    { id: 1, name: 'Foe', nation: foe, color: 0xd63a2f, isHuman: false },
  ];
  return new World(flatMap(size), { players, seed });
}

/** Player 0 in the Medieval age, rich, with a city at (100, 100) and its signature building finished there. */
function withSignature(nation: NationId, seed = 7, foe?: NationId): { world: World; city: City; sig: Building } {
  const world = worldOf(nation, seed, foe);
  rich(world, 0);
  world.player(0).age = 3;
  const city = addCity(world, 0, 100, 100);
  const sig = addBuilding(world, SIGNATURES[nation].id, 0, city.id, 100, 130);
  run(world, 1.1);
  return { world, city, sig };
}

const unitOf = (nation: NationId, pred: (u: UnitTypeDef) => boolean): UnitTypeDef => UNIT_TYPES.find((u) => u.nation === nation && pred(u))!;

describe('signature data', () => {
  it('gives each nation one signature building of its own, from the Medieval age', () => {
    for (const nation of ['england', 'rome', 'japan', 'egypt'] as const) {
      const sig = SIGNATURES[nation];
      expect(BUILDINGS[sig.id].nation).toBe(nation);
      expect(BUILDINGS[sig.id].minAge).toBe(3);
      expect(signatureOfType(sig.id)).toBe(sig);
      expect(sig.power.cooldown).toBeGreaterThan(0);
    }
    expect(SIGNATURE_TYPES).toHaveLength(4);
    expect(signatureOfType('barracks')).toBeUndefined();
  });
});

describe('one per player, own nation only', () => {
  it('refuses another nation, a second one, and the early ages', () => {
    const world = worldOf('england');
    rich(world, 0);
    const city = addCity(world, 0, 100, 100);
    expect(nationBuildingProblem(world, 0, 'castra')).toBe('Not your nation');
    expect(nationBuildingProblem(world, 0, 'royal_keep')).toBe('');
    expect(nationBuildingProblem(world, 0, 'barracks')).toBe('');
    world.player(0).age = 2;
    expect(checkPlacement(world, 0, 'royal_keep', 100, 135, 0).reason).toBe('Needs the Medieval Age');
    world.player(0).age = 3;
    addBuilding(world, 'royal_keep', 0, city.id, 100, 135, 0, 'site');
    expect(nationBuildingProblem(world, 0, 'royal_keep')).toBe('Already built');
    expect(checkPlacement(world, 0, 'royal_keep', 70, 100, 0).ok).toBe(false);
  });

  it('counts only a finished building of the owner\'s own nation', () => {
    const { world, sig } = withSignature('england');
    expect(hasSignature(world, 0)).toBe(true);
    // A captured keep gives its new (Japanese) owner nothing.
    sig.owner = 1;
    run(world, 1.1);
    expect(hasSignature(world, 0)).toBe(false);
    expect(hasSignature(world, 1)).toBe(false);
    expect(powerProblem(world, 1, sig)).toBe('Only England can call on it');
  });
});

describe('England: Royal Keep and Beacon Fires', () => {
  it('shoots like a strong fort and shelters 30 citizens', () => {
    const { world, sig } = withSignature('england');
    expect(isStructure(sig)).toBe(true);
    expect(shelterCapacity(world, sig)).toBe(SIGNATURE.keep.shelter);
    expect(structureShots(world, sig)).toBeGreaterThanOrEqual(8);
    const foe = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 100, z: 160 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [foe.id], stance: 'holdFire' });
    const log = run(world, 15);
    expect(ofKind(log, 'structureShot').filter((s) => s.building === sig.id).length).toBeGreaterThan(8);
  });

  it('makes the towers and forts of its city tougher and repairs them twice as fast', () => {
    const world = worldOf('england');
    rich(world, 0);
    world.player(0).age = 3;
    const city = addCity(world, 0, 100, 100);
    const other = addCity(world, 0, 300, 300);
    const tower = addBuilding(world, 'tower', 0, city.id, 80, 80);
    const far = addBuilding(world, 'tower', 0, other.id, 280, 280);
    run(world, 1.1);
    const before = tower.maxIntegrity;
    const farBefore = far.maxIntegrity;
    addBuilding(world, 'royal_keep', 0, city.id, 100, 130);
    run(world, 2.2);
    expect(tower.maxIntegrity).toBeCloseTo(before * SIGNATURE.keep.integrity, 3);
    expect(far.maxIntegrity).toBe(farBefore);
    expect(keepRepairMul(world, tower)).toBe(SIGNATURE.keep.repair);
    expect(keepRepairMul(world, far)).toBe(1);
  });

  it('Beacon Fires: lit towers shoot about 1.5 times as fast, with fire arrows, in a chain from the keep', () => {
    // The near tower's shots in 25 s at a squad holding its fire, with or without the beacons.
    const count = (cast: boolean): { n: number; fire: boolean } => {
      const { world, city, sig } = withSignature('england', 11);
      const near = addBuilding(world, 'tower', 0, city.id, 100, 150);
      run(world, 0.1);
      const foe = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 100, z: 172 }, Math.PI);
      world.issue({ kind: 'setStance', squadIds: [foe.id], stance: 'holdFire' });
      if (cast) world.issue({ kind: 'signaturePower', player: 0, building: sig.id });
      let fire = false;
      const log = run(world, 25, () => {
        for (const p of world.projectiles) if (p.fire) fire = true;
        return false;
      });
      return { n: ofKind(log, 'structureShot').filter((s) => s.building === near.id).length, fire };
    };
    const plain = count(false);
    const lit = count(true);
    expect(plain.fire).toBe(false);
    expect(lit.fire).toBe(true);
    expect(lit.n).toBeGreaterThan(plain.n * 1.25);

    // The tower 20 m from the keep catches before the one 70 m away.
    const { world, city, sig } = withSignature('england', 12);
    const near = addBuilding(world, 'tower', 0, city.id, 100, 150);
    const far = addBuilding(world, 'tower', 0, city.id, 100, 60);
    run(world, 0.1);
    world.issue({ kind: 'signaturePower', player: 0, building: sig.id });
    run(world, 0.1);
    expect(beaconLit(world, 0)).toBe(true);
    expect(beaconLightAt(world, near)).toBeLessThan(beaconLightAt(world, far));
    expect(beaconLightAt(world, far)).toBeLessThan(world.time + 1);
  });

  it('casts once per cooldown and the beacons go out after 30 s', () => {
    const { world, sig } = withSignature('england');
    world.issue({ kind: 'signaturePower', player: 0, building: sig.id });
    const log = run(world, 0.5);
    expect(ofKind(log, 'signaturePower')).toHaveLength(1);
    expect(powerCooldown(world, 0)).toBeGreaterThan(SIGNATURES.england.power.cooldown - 1);
    world.issue({ kind: 'signaturePower', player: 0, building: sig.id });
    const again = run(world, 0.2);
    expect(ofKind(again, 'refused').some((r) => r.reason.startsWith('Ready in'))).toBe(true);
    run(world, 31);
    expect(beaconLit(world, 0)).toBe(false);
    expect(powerProblem(world, 1, sig)).toBe('Not your building');
  });
});

describe('Rome: Castra Praetoria and Legion Muster', () => {
  it('trains foot 30 percent faster there, and gives Roman infantry skill and a shrug-off at home', () => {
    const { world, sig } = withSignature('rome');
    const foot = unitOf('rome', (u) => u.line === 'shock' && u.role === 'military');
    const horse = unitOf('rome', (u) => u.line === 'lightCav');
    expect(castraSkill(world, 0, foot)).toBe(SIGNATURE.castra.skill);
    expect(castraSkill(world, 0, horse)).toBe(0);
    const base = UNIT_TYPES.find((u) => u.id === foot.id)!;
    expect(effectiveType(world, 0, foot.id).skill).toBeCloseTo(Math.min(1, base.skill + SIGNATURE.castra.skill), 6);
    enqueue(world, econOf(world), sig, foot);
    expect(sig.queue[0]!.time).toBeCloseTo(trainTime(world, 0, foot) * SIGNATURE.castra.train, 6);
    const home = world.spawnSquad(0, foot.id, { x: 110, z: 100 }, 0);
    const away = world.spawnSquad(0, foot.id, { x: 330, z: 330 }, 0);
    expect(castraSpare(world, home)).toBe(SIGNATURE.castra.homeSpare);
    expect(castraSpare(world, away)).toBe(0);
  });

  it('Legion Muster: two rank 2 legion squads march out, paid for', () => {
    const { world, sig } = withSignature('rome');
    const legion = unitOf('rome', (u) => u.line === 'shock' && u.role === 'military' && u.age <= 3);
    world.player(0).lineUnit.shock = legion.id;
    world.player(0).popCap = 200;
    const food = world.player(0).resources.food;
    world.issue({ kind: 'signaturePower', player: 0, building: sig.id });
    const log = run(world, 0.2);
    const trained = ofKind(log, 'unitTrained').filter((e) => e.building === sig.id);
    expect(trained).toHaveLength(SIGNATURE.castra.squads);
    for (const t of trained) {
      const sq = world.getSquad(t.squad)!;
      expect(sq.type.id).toBe(legion.id);
      expect(sq.rank).toBe(SIGNATURE.castra.rank);
    }
    expect(food - world.player(0).resources.food).toBe(SIGNATURES.rome.power.cost.food);
    expect(ofKind(log, 'signaturePower')[0]!.power).toBe('legionMuster');
  });

  it('refuses a muster without the price or room', () => {
    const { world, sig } = withSignature('rome');
    world.player(0).lineUnit.shock = unitOf('rome', (u) => u.line === 'shock' && u.role === 'military').id;
    world.player(0).resources.wealth = 10;
    expect(powerProblem(world, 0, sig)).toBe('Not enough wealth');
    world.player(0).resources.wealth = 10000;
    world.player(0).popCap = world.player(0).pop;
    expect(powerProblem(world, 0, sig)).toBe('Population cap reached. Build houses');
  });
});

describe('Japan: Relay Station and Swift Relay', () => {
  it('soldiers run 10 percent faster at home only; citizens everywhere', () => {
    const { world } = withSignature('japan');
    const home = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 100 }, 0);
    const away = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 330, z: 330 }, 0);
    const citizen = unitOf('japan', (u) => u.role === 'citizen');
    const civ = world.spawnSquad(0, citizen.id, { x: 330, z: 300 }, 0);
    const base = UNIT_TYPES.find((u) => u.id === 'jp_yari_ashigaru')!;
    run(world, 1);
    expect(isRelayFast(home)).toBe(true);
    expect(home.type.runSpeed).toBeCloseTo(base.runSpeed * SIGNATURE.relay.speed, 6);
    expect(isRelayFast(away)).toBe(false);
    expect(away.type.runSpeed).toBeCloseTo(base.runSpeed, 6);
    expect(isRelayFast(civ)).toBe(true);
  });

  it('Swift Relay: every army force marches 25 s, with no fatigue after, and the ground round it shows', () => {
    const { world, sig } = withSignature('japan');
    const a = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 300, z: 300 }, 0);
    const b = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 310, z: 300 }, 0);
    world.issue({ kind: 'createArmy', player: 0, squadIds: [a.id, b.id] });
    run(world, 0.2);
    expect(world.vision.visible(0, 300, 400)).toBe(false);
    world.issue({ kind: 'signaturePower', player: 0, building: sig.id });
    run(world, 2.2);
    expect(a.speedMult).toBe(SIGNATURE.relay.marchSpeed);
    expect(b.speedMult).toBe(SIGNATURE.relay.marchSpeed);
    expect(world.vision.visible(0, 305, 390)).toBe(true);
    run(world, SIGNATURES.japan.power.duration);
    expect(a.speedMult).toBe(1);
    expect(a.soldiers.every((s) => s.fatigue < 0.05)).toBe(true);
  });
});

describe('Egypt: Royal Stables and Nile Inundation', () => {
  it('chariots train 40 percent faster and cost 15 percent less; every cap is 5 percent higher', () => {
    const world = worldOf('egypt');
    rich(world, 0);
    world.player(0).age = 3;
    const city = addCity(world, 0, 100, 100);
    run(world, 1.1);
    const chariot = UNIT_TYPES.find((u) => u.id === 'eg_war_chariot')!;
    const foot = unitOf('egypt', (u) => u.line === 'spear');
    const t0 = trainTime(world, 0, chariot);
    const f0 = trainTime(world, 0, foot);
    const cap0 = world.player(0).caps.food;
    addBuilding(world, 'royal_stables', 0, city.id, 100, 130);
    run(world, 1.1);
    expect(trainTime(world, 0, chariot)).toBeCloseTo(t0 * SIGNATURE.stables.chariotTrain, 6);
    expect(trainTime(world, 0, foot)).toBeCloseTo(f0, 6);
    expect(unitCost(world, 0, chariot).food ?? 0).toBe(Math.round((chariot.cost.food ?? 0) * SIGNATURE.stables.chariotCost));
    expect(unitCost(world, 0, foot)).toBe(foot.cost);
    expect(world.player(0).caps.food).toBeCloseTo(cap0 * SIGNATURE.stables.caps, 6);
  });

  it('Nile Inundation: a gift by city level, a doubled food cap for 60 s and double food on farms by water', () => {
    const { world, city, sig } = withSignature('egypt');
    city.level = 3;
    // A lake by one farm (heights under the water level), none by the other.
    const map = world.map;
    for (let iz = 0; iz < map.hd; iz++) {
      for (let ix = 0; ix < map.hw; ix++) {
        const x = ix * map.heightRes;
        const z = iz * map.heightRes;
        if (Math.hypot(x - 40, z - 100) < 12) map.heights[iz * map.hw + ix] = -1;
      }
    }
    const wet = addBuilding(world, 'farm', 0, city.id, 62, 100);
    const dry = addBuilding(world, 'farm', 0, city.id, 140, 100);
    expect(farmNearWater(world, wet)).toBe(true);
    expect(farmNearWater(world, dry)).toBe(false);
    refreshCaps(world, 0);
    const cap = world.player(0).caps.food;
    const food = world.player(0).resources.food;
    world.issue({ kind: 'signaturePower', player: 0, building: sig.id });
    run(world, 0.1);
    expect(world.player(0).resources.food - food).toBeGreaterThanOrEqual((SIGNATURE.stables.giftPerLevel.food ?? 0) * 3 - 1);
    expect(world.player(0).caps.food).toBeCloseTo(cap * SIGNATURE.stables.foodCap, 6);
    expect(world.player(0).caps.food).toBeCloseTo(world.player(0).caps.timber * SIGNATURE.stables.foodCap, 6);
    expect(inundationFoodMul(world, 0, wet)).toBe(SIGNATURE.stables.farmFood);
    expect(inundationFoodMul(world, 0, dry)).toBe(1);
    run(world, SIGNATURES.egypt.power.duration);
    expect(inundationFoodMul(world, 0, wet)).toBe(1);
    // The food cap is back in line with the others (the city level may have raised them all since).
    expect(world.player(0).caps.food).toBeCloseTo(world.player(0).caps.timber, 6);
  });
});

describe('replays', () => {
  it('the same commands give the same world', () => {
    const play = (): string => {
      const { world, sig } = withSignature('england', 21);
      addBuilding(world, 'tower', 0, sig.city, 100, 150);
      const foe = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 100, z: 172 }, Math.PI);
      world.issue({ kind: 'setStance', squadIds: [foe.id], stance: 'holdFire' });
      world.issue({ kind: 'signaturePower', player: 0, building: sig.id });
      run(world, 20);
      return String(worldHash(world));
    };
    expect(play()).toBe(play());
  });
});
