// Torches and building fires on screen and in sound (play-test round 2, docs/TECH.md section 33.x):
// the fire helpers, torches in flight, burn ticks and torch landings as structure hits, building fires
// driven by the sim's fire, fog of war for thrown torches, and the torch and crackle sounds.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { structureHitCues } from '../src/audio/siegeCues';
import { SOUND_INDEX, SOUND_LIST, soundSeed, type SoundId } from '../src/audio/sounds';
import { Rng } from '../src/core/rng';
import type { PlayerInfo } from '../src/data/players';
import { BUILDINGS, type BuildingTypeId } from '../src/data/buildings';
import { arcY, burnLevel, fireLook, fireSize, fireSpots, torchHeadDir, torchVy } from '../src/render/effects/burning';
import { Debris } from '../src/render/effects/Debris';
import { BuildingFires } from '../src/render/effects/Fires';
import { FogFilter } from '../src/render/effects/fog';
import { writeSpinMatrix } from '../src/render/effects/math';
import { Puffs } from '../src/render/effects/Puffs';
import { Recipes } from '../src/render/effects/recipes';
import { RoundShot } from '../src/render/effects/RoundShot';
import { SiegeEffects } from '../src/render/effects/SiegeEffects';
import { Sparks } from '../src/render/effects/Sparks';
import { TORCH_CAP, TorchFlights } from '../src/render/effects/TorchFlights';
import { GRAVITY } from '../src/sim/combat/constants';
import { addFire } from '../src/sim/combat/torches';
import type { NewEvent } from '../src/sim/events';
import { structureDefaults } from '../src/sim/structures';
import type { Building, SimEvent, Squad } from '../src/sim/types';
import { World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

/** A finished building of `type` (no fort: a normal building burns as wood, a Town Hall as stone). */
function building(world: World, type: BuildingTypeId, x: number, z: number, owner = 0, share = 1): Building {
  const def = BUILDINGS[type];
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner,
    city: -1,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: def.buildTime,
    integrity: def.integrity * share,
    maxIntegrity: def.integrity,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
  };
  world.addBuilding(b);
  return b;
}

/** Siege effects with the combat pools they lean on (as in effects-siege.test.ts). */
function harness(world: World) {
  const scene = new THREE.Scene();
  const rng = new Rng(5);
  const sparks = new Sparks(256);
  const cSmoke = new Puffs(2000, rng);
  const cGlow = new Puffs(400, rng);
  const cDebris = new Debris(scene, 640, rng);
  const combat = new Recipes(world, cSmoke, cGlow, sparks, cDebris, rng);
  const balls = new RoundShot(scene, world);
  const siege = new SiegeEffects(scene, world, rng, combat, sparks, balls);
  let seq = world.events.lastSeq;
  let time = 0;
  return {
    siege,
    combat: (): number => cSmoke.count + cGlow.count + cDebris.count + sparks.count,
    events(list: NewEvent[], tick = 1): void {
      for (const e of list) world.events.push(e, tick);
      siege.beginFrame(time, 200, 60, 140);
      seq = world.events.forEachSince(seq, (e: SimEvent) => siege.handle(e));
      siege.flush();
    },
    step(dt: number, frames = 1): void {
      for (let f = 0; f < frames; f++) {
        time += dt;
        siege.beginFrame(time, 200, 60, 140);
        siege.update(dt, 1, 200, 200, 0);
      }
    },
  };
}

describe('fire helpers', () => {
  it('a sim fire shows from a small flame up to full; none shows nothing', () => {
    expect(fireLook(0)).toBe(0);
    expect(fireLook(-1)).toBe(0);
    expect(fireLook(0.1)).toBeGreaterThan(0.2);
    expect(fireLook(0.1)).toBeLessThan(0.35);
    expect(fireLook(0.5)).toBeGreaterThan(fireLook(0.1));
    expect(fireLook(1)).toBe(1);
    expect(fireLook(3)).toBe(1);
  });

  it('flame spots follow the footprint and the fire; flame size follows the footprint', () => {
    expect(fireSpots(10, 1, 3)).toBe(1);
    expect(fireSpots(200, 0.25, 3)).toBe(1);
    expect(fireSpots(200, 0.5, 3)).toBe(2);
    expect(fireSpots(200, 1, 3)).toBe(3);
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    const hut = building(world, 'woodcutter', 50, 50);
    const hall = building(world, 'town_hall', 100, 100);
    expect(fireSize(hut)).toBeGreaterThanOrEqual(0.7);
    expect(fireSize(hall)).toBeGreaterThan(fireSize(hut));
    expect(fireSize(hall)).toBeLessThanOrEqual(1.6);
  });

  it('a torch arc lands where and when the sim says', () => {
    const y0 = 11.45;
    const y1 = 12.3;
    const t = 1.3;
    const vy = torchVy(y0, y1, t);
    expect(arcY(y0, vy, 0)).toBeCloseTo(y0, 9);
    expect(arcY(y0, vy, t)).toBeCloseTo(y1, 9);
    // The top of the arc at vy / g.
    const top = vy / GRAVITY;
    expect(arcY(y0, vy, top)).toBeGreaterThan(arcY(y0, vy, top - 0.05));
    expect(arcY(y0, vy, top)).toBeGreaterThan(arcY(y0, vy, top + 0.05));
  });

  it("the torch head turns with the spin matrix's local up", () => {
    const m = new Float32Array(16);
    const out = { x: 0, y: 0, z: 0 };
    for (const [ax, az, a] of [
      [1, 0, 0.7],
      [0.6, -0.8, 2.1],
      [0, 1, -1.3],
    ] as const) {
      writeSpinMatrix(m, 0, ax, 0, az, a, 1, 1, 1, 0, 0, 0);
      torchHeadDir(ax, az, a, out);
      expect(out.x).toBeCloseTo(m[4]!, 6);
      expect(out.y).toBeCloseTo(m[5]!, 6);
      expect(out.z).toBeCloseTo(m[6]!, 6);
    }
  });

  it('a real fire follows the sim even on timber, and a brief damage flare cannot burn forever', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    const hall = building(world, 'town_hall', 100, 100, 0);
    expect(burnLevel(world, hall)).toBe(0);
    addFire(world, hall, 0.5, 1);
    expect(burnLevel(world, hall)).toBeCloseTo(fireLook(0.5), 6);
    const house = building(world, 'woodcutter', 50, 50, 0, 0.1);
    const timber = burnLevel(world, house);
    expect(timber).toBeGreaterThan(0.5);
    for (let i = 0; i < 110; i++) world.step();
    expect(burnLevel(world, house)).toBe(0);
    addFire(world, house, 0.1, 1);
    expect(burnLevel(world, house)).toBeCloseTo(fireLook(0.1), 6);
    hall.state = 'razed';
    expect(burnLevel(world, hall)).toBe(0);
  });
});

describe('torches in flight', () => {
  it('fly their time, trail smoke and embers, and land in a small ember puff', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 4 });
    const scene = new THREE.Scene();
    const rng = new Rng(2);
    const smoke = new Puffs(500, rng);
    const glow = new Puffs(500, rng);
    const torches = new TorchFlights(scene, world, smoke, glow, rng);
    const gy = world.groundY(200, 200);
    torches.launch(200, gy + 1.45, 200, 206, gy + 2, 200, 0.9);
    expect(torches.count).toBe(1);
    for (let f = 0; f < 10; f++) torches.update(0.05, true);
    expect(torches.count).toBe(1);
    expect(smoke.count).toBeGreaterThan(3);
    torches.write(true, 200, 60, 140);
    const trail = glow.count;
    for (let f = 0; f < 10; f++) torches.update(0.05, true);
    expect(torches.count).toBe(0);
    // The landing: a flash, a flame, a core and a few embers.
    expect(glow.count).toBeGreaterThanOrEqual(trail + 5);
    torches.write(true, 200, 60, 140);
    torches.dispose();
  });

  it('a full pool replaces the torch nearest landing; a zero flight time is ignored', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 4 });
    const rng = new Rng(2);
    const torches = new TorchFlights(new THREE.Scene(), world, new Puffs(64, rng), new Puffs(64, rng), rng);
    torches.launch(10, 1, 10, 12, 1, 10, 0);
    expect(torches.count).toBe(0);
    for (let i = 0; i < TORCH_CAP + 20; i++) torches.launch(10, 1, 10 + i, 14, 1, 10 + i, 1 + i * 0.01);
    expect(torches.count).toBe(TORCH_CAP);
    torches.update(5, false);
    expect(torches.count).toBe(0);
    torches.dispose();
  });

  it("SiegeEffects flies a thrown torch from its event, and nothing in strategic zoom's emit", () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 4 });
    const h = harness(world);
    const gy = world.groundY(200, 200);
    h.events([{ kind: 'torchThrown', soldier: 1, squad: 1, building: 1, x: 200, y: gy + 1.45, z: 200, tx: 205, ty: gy + 2, tz: 201, t: 0.8 }]);
    expect(h.siege.torches.count).toBe(1);
    h.step(0.1, 3);
    expect(h.siege.smoke.count).toBeGreaterThan(0);
    h.step(0.1, 6);
    expect(h.siege.torches.count).toBe(0);
  });
});

describe('torch and fire hits on buildings', () => {
  it('burn ticks show nothing and shake nothing; a torch landing throws embers, no chips or dust', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 4 });
    const house = building(world, 'woodcutter', 200, 200, 0);
    const h = harness(world);
    const ticks: NewEvent[] = [];
    for (let i = 0; i < 20; i++) ticks.push({ kind: 'structureHit', building: house.id, owner: 1, cause: 'fire', damage: 2, x: 200, y: 2, z: 200 });
    h.events(ticks);
    expect(h.siege.smoke.count + h.siege.glow.count + h.siege.debris.count + h.combat()).toBe(0);
    expect(h.siege.shake).toBe(0);
    h.events([{ kind: 'structureHit', building: house.id, owner: 1, cause: 'torch', damage: 3, x: 200, y: 2, z: 203 }]);
    expect(h.siege.glow.count).toBeGreaterThan(3);
    expect(h.siege.debris.count).toBe(0);
    expect(h.siege.smoke.count).toBe(0);
    expect(h.siege.shake).toBe(0);
  });

  it('torch landings on one building are rate limited like small hits', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 4 });
    const house = building(world, 'woodcutter', 200, 200, 0);
    const h = harness(world);
    h.events([{ kind: 'structureHit', building: house.id, owner: 1, cause: 'torch', damage: 3, x: 200, y: 2, z: 203 }]);
    const one = h.siege.glow.count;
    const many: NewEvent[] = [];
    for (let i = 0; i < 10; i++) many.push({ kind: 'structureHit', building: house.id, owner: 1, cause: 'torch', damage: 3, x: 200, y: 2, z: 203 });
    h.events(many);
    expect(h.siege.glow.count).toBe(one);
  });

  it("any building with the sim's fire burns, sized by the fire; out when the fire is gone", () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 2 });
    const rng = new Rng(3);
    const smoke = new Puffs(4000, rng);
    const glow = new Puffs(4000, rng);
    const fires = new BuildingFires(world, smoke, glow, rng);
    // A stone Town Hall never burns by the timber rule; the sim's fire sets it alight.
    const hall = building(world, 'town_hall', 120, 200, 0);
    fires.update(0.6, 100, 200, true);
    expect(fires.count).toBe(0);
    addFire(world, hall, 0.1, 1);
    fires.update(0.6, 100, 200, true);
    expect(fires.count).toBe(1);
    for (let k = 0; k < 20; k++) fires.update(0.1, 100, 200, true);
    const small = glow.count;
    const smallTongues = fires.tonguesAt(0);
    expect(small).toBeGreaterThan(0);
    expect(smallTongues).toBeGreaterThan(0);
    expect(fires.column.count).toBeGreaterThan(0);
    // A full fire shows more flame tongues (round 12: the flames are FlameLayer tongues) and throws far more sparks.
    addFire(world, hall, 1, 1);
    const glow2 = new Puffs(8000, rng);
    const fires2 = new BuildingFires(world, new Puffs(4000, rng), glow2, rng);
    fires2.update(0.6, 100, 200, true);
    for (let k = 0; k < 20; k++) fires2.update(0.1, 100, 200, true);
    expect(fires2.tonguesAt(0)).toBeGreaterThan(smallTongues);
    expect(glow2.count).toBeGreaterThan(small * 2);
    hall.state = 'razed';
    fires.update(0.6, 100, 200, true);
    expect(fires.count).toBe(0);
  });
});

describe('fog of war for torches', () => {
  const FOUR: PlayerInfo[] = [
    { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true, team: 1 },
    { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false, team: 2 },
  ];
  const ev = (e: Record<string, unknown>): SimEvent => ({ seq: 1, tick: 0, ...e }) as SimEvent;

  it('hides enemy torches thrown and landing in the fog; shows own torches and those seen at either end', () => {
    const world = new World(flatMap(400), { players: FOUR, seed: 4 });
    world.vision.visible = (_p: number, x: number): boolean => x < 100;
    world.vision.squadVisible = (_p: number, sq: Squad): boolean => sq.anchor.x < 100;
    const fog = new FogFilter(world, 0);
    const mine = world.spawnSquad(0, 'en_man_at_arms', { x: 300, z: 100 }, 0);
    const theirs = world.spawnSquad(1, 'en_man_at_arms', { x: 320, z: 100 }, 0);
    const torch = (squad: number, x: number, tx: number): SimEvent =>
      ev({ kind: 'torchThrown', soldier: 1, squad, building: 1, x, y: 1.4, z: 100, tx, ty: 2, tz: 100, t: 0.9 });
    expect(fog.seen(torch(theirs.id, 320, 326))).toBe(false);
    expect(fog.seen(torch(mine.id, 300, 306))).toBe(true);
    expect(fog.seen(torch(theirs.id, 104, 96))).toBe(true);
    expect(fog.seen(torch(theirs.id, 96, 104))).toBe(true);
  });
});

describe('torch and fire sounds', () => {
  it('burn ticks make no hit sound; a torch landing a soft thud', () => {
    expect(structureHitCues('fire', 'wood', false)).toHaveLength(0);
    expect(structureHitCues('fire', 'stone', true)).toHaveLength(0);
    const t = structureHitCues('torch', 'stone', false);
    expect(t).toHaveLength(1);
    expect(t[0]!.sound).toBe('thud');
    expect(t[0]!.weight).toBeLessThan(1);
  });

  it('the new sounds sit at the end of the list, so the other seeds stay put', () => {
    // Play-test round 5 appended the guard animals' bark and growl after them, round 9 the musket volley.
    const n = SOUND_LIST.length;
    expect(SOUND_INDEX.torchWhoosh).toBe(n - 5);
    expect(SOUND_INDEX.crackle).toBe(n - 4);
    expect(SOUND_INDEX.bark).toBe(n - 3);
    expect(SOUND_INDEX.growl).toBe(n - 2);
    expect(SOUND_INDEX.musketVolley).toBe(n - 1);
    expect(SOUND_LIST[SOUND_INDEX.crackle]!.priority).toBeLessThan(1);
    expect(SOUND_LIST[SOUND_INDEX.torchWhoosh]!.gain).toBeLessThan(0.3);
  });

  it('the torch whoosh is short and soft at its edges; the crackle runs its whole length', () => {
    const render = (id: SoundId): { a: Float32Array; sr: number } => {
      const i = SOUND_INDEX[id];
      const def = SOUND_LIST[i]!;
      const sr = def.rate > 0 ? def.rate : 44100;
      return { a: def.render(sr, soundSeed(i, 0)), sr };
    };
    const rms = (a: Float32Array, lo: number, hi: number): number => {
      let s = 0;
      for (let i = lo; i < hi; i++) s += a[i]! * a[i]!;
      return Math.sqrt(s / Math.max(1, hi - lo));
    };
    const w = render('torchWhoosh');
    expect(w.a.length / w.sr).toBeLessThan(0.6);
    for (const v of w.a) expect(Number.isFinite(v)).toBe(true);
    const mid = rms(w.a, Math.floor(w.a.length * 0.3), Math.floor(w.a.length * 0.6));
    expect(mid).toBeGreaterThan(0.05);
    expect(rms(w.a, 0, Math.floor(w.sr * 0.01))).toBeLessThan(mid * 0.5);
    const c = render('crackle');
    expect(c.a.length / c.sr).toBeGreaterThan(1.2);
    for (const v of c.a) expect(Number.isFinite(v)).toBe(true);
    const n = c.a.length;
    // Even loudness through the middle: it plays again and again into one running crackle.
    const a = rms(c.a, Math.floor(n * 0.2), Math.floor(n * 0.45));
    const b = rms(c.a, Math.floor(n * 0.55), Math.floor(n * 0.8));
    expect(a).toBeGreaterThan(0.03);
    expect(b / a).toBeGreaterThan(0.4);
    expect(b / a).toBeLessThan(2.5);
  });
});
