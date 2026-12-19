// Siege effects: materials, rolling physics, trap looks, fires, projectiles and the siege event
// handling, plus the frame cost with a siege running (docs/TECH.md section 23.4).

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Rng } from '../src/core/rng';
import { BUILDINGS, type BuildingTypeId } from '../src/data/buildings';
import type { WallMaterial } from '../src/data/forts';
import { TRAPS } from '../src/data/traps';
import { BillboardLayer } from '../src/render/effects/BillboardLayer';
import { Debris } from '../src/render/effects/Debris';
import { BuildingFires, Emitters, MAX_BURNING, sourceEnvelope } from '../src/render/effects/Fires';
import { burns, exitDistance, faceToward, fireLevel, footprintGap, MATERIAL_LOOK, materialOf, onFace, structureTop, type Face } from '../src/render/effects/materials';
import { writeQuatMatrix, writeYawRollMatrix } from '../src/render/effects/math';
import { Puffs } from '../src/render/effects/Puffs';
import { Recipes } from '../src/render/effects/recipes';
import { FADE_TIME, LIE_TIME, ROLL_BOULDER, ROLL_LOG, ROLL_TIME, RollingBodies } from '../src/render/effects/rolling';
import { RoundShot } from '../src/render/effects/RoundShot';
import { SiegeEffects } from '../src/render/effects/SiegeEffects';
import { FAKE_POT } from '../src/render/effects/SiegeProjectiles';
import { Sparks } from '../src/render/effects/Sparks';
import { TRAP_LOOK, trapLookOf } from '../src/render/effects/trapLooks';
import { STONE_RADIUS, stoneRadiusOf } from '../src/render/effects/weapons';
import { cityDefaults, damageBuilding, structureDefaults } from '../src/sim/structures';
import type { Building, City, Projectile, SimEvent, Squad, Trap } from '../src/sim/types';
import { World } from '../src/sim/World';
import type { NewEvent } from '../src/sim/events';
import { flatMap, PLAYERS } from './sim/helpers';

const MATERIALS: WallMaterial[] = ['wood', 'earth', 'mudbrick', 'stone', 'brick', 'concrete', 'sand', 'hesco'];

interface Opts {
  material?: WallMaterial;
  era?: number;
  w?: number;
  d?: number;
  height?: number;
  share?: number;
  owner?: number;
  rot?: number;
  city?: number;
}

/** A finished structure (wall pieces get fort info in `material`). */
function structure(world: World, type: BuildingTypeId, x: number, z: number, o: Opts = {}): Building {
  const def = BUILDINGS[type];
  const piece = def.kind === 'piece';
  const max = piece ? 1000 : def.integrity;
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner: o.owner ?? 0,
    city: o.city ?? -1,
    x,
    z,
    rot: o.rot ?? 0,
    state: 'done',
    progress: def.buildTime,
    integrity: max * (o.share ?? 1),
    maxIntegrity: max,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: o.era ?? 1,
    ...structureDefaults(type),
  };
  if (o.w !== undefined) b.w = o.w;
  if (o.d !== undefined) b.d = o.d;
  if (piece) {
    b.fort = { ring: 1, layout: 'tight', era: o.era ?? 1, material: o.material ?? 'stone', buildTime: 100, paid: {}, weapon: type === 'tower' ? 'arrows' : null, height: o.height ?? 6 };
  }
  world.addBuilding(b);
  return b;
}

function city(world: World, x: number, z: number, townHall: number, owner = 0): City {
  const c: City = {
    id: world.newCityId(),
    owner,
    name: 'Test',
    x,
    z,
    level: 1,
    capital: true,
    radius: 80,
    townHall,
    region: -1,
    farmSlots: [],
    founded: 0,
    ...cityDefaults(),
  };
  world.addCity(c);
  return c;
}

/** Siege effects with the combat pools they lean on (no atlas or layers needed). */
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
  const camera = new THREE.Vector3(200, 60, 140);
  return {
    siege,
    cGlow,
    /** Puffs and bits the siege put into the shared combat pools (cannon blasts, sparks, splashes). */
    combat(): number {
      return cSmoke.count + cGlow.count + cDebris.count + sparks.count;
    },
    /** Push events, then hand the new ones to the siege effects the way Effects does. */
    events(list: NewEvent[], tick = 1): void {
      for (const e of list) world.events.push(e, tick);
      siege.beginFrame(time, camera.x, camera.y, camera.z);
      seq = world.events.forEachSince(seq, (e: SimEvent) => siege.handle(e));
      siege.flush();
    },
    step(dt: number, frames = 1): void {
      for (let f = 0; f < frames; f++) {
        time += dt;
        siege.beginFrame(time, camera.x, camera.y, camera.z);
        siege.flush();
        siege.update(dt, 1, 200, 200, 0);
      }
    },
    get time(): number {
      return time;
    },
  };
}

const puffCount = (s: SiegeEffects): number => s.smoke.count + s.glow.count;

/** Read the actual quads sent to the additive layer, including overlapping field effects. */
function towerGlow(h: ReturnType<typeof harness>, layer: BillboardLayer): number {
  layer.begin();
  h.siege.writeGlow(layer, 0, 1);
  h.cGlow.write(layer, 0);
  layer.end();
  const colors = layer.mesh.geometry.getAttribute('iColor');
  const positions = layer.mesh.geometry.getAttribute('iPosSize');
  let alpha = 0;
  for (let i = 0; i < layer.count; i++) {
    expect(positions.getW(i)).toBeLessThan(2.6);
    expect(colors.getX(i)).toBeGreaterThan(3 * colors.getY(i));
    expect(colors.getZ(i)).toBeLessThan(0.1);
    alpha += colors.getW(i);
  }
  return alpha;
}

describe('structure materials', () => {
  it('every wall material breaks in its own way, with colours in range', () => {
    for (const m of MATERIALS) {
      const look = MATERIAL_LOOK[m];
      for (const v of [look.cr, look.cg, look.cb, look.dr, look.dg, look.db]) {
        expect(v).toBeGreaterThan(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      expect(look.chunk).toBeGreaterThan(0);
    }
    expect(MATERIAL_LOOK.stone.sparks).toBe(true);
    expect(MATERIAL_LOOK.concrete.sparks).toBe(true);
    expect(MATERIAL_LOOK.wood.sparks).toBe(false);
    expect(MATERIAL_LOOK.wood.splinters).toBe(true);
    expect(MATERIAL_LOOK.earth.spray).toBe(true);
    expect(MATERIAL_LOOK.sand.spray).toBe(true);
    expect(MATERIAL_LOOK.mudbrick.dust).toBeGreaterThan(MATERIAL_LOOK.stone.dust);
    expect(MATERIAL_LOOK.wood.dust).toBeLessThan(MATERIAL_LOOK.stone.dust);
    // Brick is red, mudbrick tan, stone grey.
    expect(MATERIAL_LOOK.brick.cr).toBeGreaterThan(MATERIAL_LOOK.brick.cg * 2);
    expect(MATERIAL_LOOK.mudbrick.cr).toBeGreaterThan(MATERIAL_LOOK.mudbrick.cb * 2);
    expect(Math.abs(MATERIAL_LOOK.stone.cr - MATERIAL_LOOK.stone.cb)).toBeLessThan(0.06);
  });

  it('pieces show their style; Town Halls and forts count as stone', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    expect(materialOf(structure(world, 'wall', 50, 50, { material: 'mudbrick' }))).toBe('mudbrick');
    expect(materialOf(structure(world, 'gate', 60, 50, { material: 'wood' }))).toBe('wood');
    expect(materialOf(structure(world, 'town_hall', 80, 80))).toBe('stone');
    expect(materialOf(structure(world, 'watch_fort', 120, 80))).toBe('stone');
  });

  it('structure tops come from the wall style, else a height per type', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    expect(structureTop(structure(world, 'tower', 50, 50, { height: 11 }))).toBe(11);
    expect(structureTop(structure(world, 'town_hall', 80, 80))).toBeGreaterThan(6);
    expect(structureTop(structure(world, 'watch_fort', 120, 80))).toBeGreaterThan(structureTop(structure(world, 'supply_fort', 140, 80)));
    // A site stands lower as it rises (a piece by its own build time).
    const site = structure(world, 'tower', 160, 50, { height: 10 });
    site.state = 'site';
    site.progress = 50;
    expect(structureTop(site)).toBeCloseTo(5);
    site.progress = 0;
    expect(structureTop(site)).toBeGreaterThan(0);
    expect(structureTop(site)).toBeLessThan(3);
  });

  it('footprint distance, and the way out of a footprint along a direction', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    // A bank 10 long (local x) and 4 thick, turned a quarter: it runs along world z, its faces at x 98 and 102.
    const bank = structure(world, 'wall', 100, 100, { w: 10, d: 4, rot: Math.PI / 2 });
    expect(footprintGap(bank, 100, 100)).toBe(0);
    expect(footprintGap(bank, 105, 100)).toBeCloseTo(3);
    expect(footprintGap(bank, 105, 109)).toBeCloseTo(5);
    // A stone that came down on its top 1.5 m in from the west face walks back west 1.5 m to get out.
    expect(exitDistance(bank, 99.5, 101, -1, 0)).toBeCloseTo(1.5);
    expect(exitDistance(bank, 99.5, 101, 1, 0)).toBeCloseTo(2.5);
    // Along the bank, out of its end.
    expect(exitDistance(bank, 100, 103, 0, 1)).toBeCloseTo(2);
    // From outside there is nothing to walk.
    expect(exitDistance(bank, 97, 101, -1, 0)).toBe(0);
  });

  it('a projectile that ended above the ground struck a face', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    const gy = world.groundY(100, 100);
    expect(onFace(world, 100, gy, 100)).toBe(false);
    expect(onFace(world, 100, gy + 0.1, 100)).toBe(false);
    expect(onFace(world, 100, gy + 2.5, 100)).toBe(true);
  });

  it('timber burns below half integrity, harder as it falls; stone and razed pieces never do', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    const palisade = structure(world, 'wall', 50, 50, { material: 'wood', share: 0.8 });
    expect(burns(palisade)).toBe(true);
    expect(fireLevel(palisade)).toBe(0);
    palisade.integrity = palisade.maxIntegrity * 0.4;
    const low = fireLevel(palisade);
    expect(low).toBeGreaterThan(0);
    palisade.integrity = palisade.maxIntegrity * 0.05;
    expect(fireLevel(palisade)).toBeGreaterThan(low);
    expect(fireLevel(palisade)).toBeLessThanOrEqual(1);
    // A site still going up is low on integrity but not on fire, until something hits it. It counts its
    // integrity against an unhit site at its progress (10 percent of the maximum, rising to full).
    palisade.state = 'site';
    palisade.progress = 60; // of the piece's 100 worker-seconds: unhit it would stand at 64 percent
    expect(fireLevel(palisade)).toBe(0);
    palisade.hitAt = 12;
    expect(fireLevel(palisade)).toBeGreaterThan(0);
    // A scratch on a site going up is no fire.
    palisade.integrity = palisade.maxIntegrity * 0.64 - 5;
    expect(fireLevel(palisade)).toBe(0);
    // A razed piece reopened for Rebuild starts at 10 percent and keeps its old hitAt: not burning.
    palisade.progress = 0;
    palisade.integrity = palisade.maxIntegrity * 0.1;
    expect(fireLevel(palisade)).toBe(0);
    palisade.state = 'razed';
    expect(fireLevel(palisade)).toBe(0);
    const stone = structure(world, 'wall', 70, 50, { material: 'stone', share: 0.1 });
    expect(burns(stone)).toBe(false);
    expect(fireLevel(stone)).toBe(0);
    // Era 1 Town Halls are timber; later ones are not.
    expect(burns(structure(world, 'town_hall', 100, 100, { era: 1 }))).toBe(true);
    expect(burns(structure(world, 'town_hall', 150, 100, { era: 2 }))).toBe(false);
  });

  it('faceToward finds the face a point looks at, with its normal, length and depth', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    const f: Face = { px: 0, pz: 0, nx: 0, nz: 0, half: 0, depth: 0, tx: 0, tz: 0 };
    // A wall 10 long (local x) and 2 thick, turned a quarter: it runs along world z.
    const w = structure(world, 'wall', 100, 100, { w: 10, d: 2, rot: Math.PI / 2 });
    // Forward (local +z) is (sin f, cos f) = (1, 0): a point east of the wall sees its front.
    faceToward(w, 104, 101, f);
    expect(f.nx).toBeCloseTo(1);
    expect(f.nz).toBeCloseTo(0);
    // The nearest point on that face: on its plane, level with the spot.
    expect(f.px).toBeCloseTo(101);
    expect(f.pz).toBeCloseTo(101);
    expect(f.half).toBeCloseTo(5);
    expect(f.depth).toBeCloseTo(1);
    expect(Math.abs(f.tx * f.nx + f.tz * f.nz)).toBeLessThan(1e-6);
    // A point past its end (north, -z) sees the end face.
    faceToward(w, 100.2, 93, f);
    expect(f.nz).toBeCloseTo(-1);
    expect(f.pz).toBeCloseTo(95);
    expect(f.px).toBeCloseTo(100.2);
    expect(f.depth).toBeCloseTo(5);
    expect(f.half).toBeCloseTo(1);
    // Far off to the side, the point is clamped to the end of the face.
    faceToward(w, 130, 120, f);
    expect(f.px).toBeCloseTo(101);
    expect(f.pz).toBeCloseTo(105);
  });
});

describe('trap looks and siege stones', () => {
  it('every trap has a look', () => {
    for (const t of TRAPS) expect(TRAP_LOOK[t.id], t.id).toBeDefined();
    expect(trapLookOf('no_such_trap')).toBe('small');
    expect(trapLookOf('rolling_logs')).toBe('logs');
    expect(trapLookOf('rock_drop')).toBe('rocks');
    expect(trapLookOf('hot_oil')).toBe('oil');
    expect(trapLookOf('fougasse')).toBe('blast');
  });

  it('stones grow with the engine that throws them', () => {
    expect(stoneRadiusOf('stone_thrower')).toBeLessThan(stoneRadiusOf('trebuchet'));
    expect(stoneRadiusOf('warwolf')).toBeGreaterThan(stoneRadiusOf('trebuchet'));
    expect(stoneRadiusOf('unknown')).toBe(STONE_RADIUS);
  });
});

describe('rolling bodies', () => {
  const flat = (): number => 5;
  /** A slope falling toward +x: 0.3 m per m. */
  const slope = (x: number): number => 40 - 0.3 * x;

  it('a boulder on a slope rolls downhill and speeds up, never sinking into the ground', () => {
    const b = new RollingBodies(4);
    b.spawn(ROLL_BOULDER, 20, slope(20) + 0.45, 0, 0, 0, 0, 0.45, 0, 0.3);
    let lastX = b.x[0]!;
    let speed1 = 0;
    for (let k = 0; k < 120; k++) {
      b.step(1 / 60, slope);
      expect(b.y[0]!).toBeGreaterThanOrEqual(slope(b.x[0]!) + 0.45 - 0.05);
      expect(b.x[0]!).toBeGreaterThanOrEqual(lastX - 1e-6);
      lastX = b.x[0]!;
      if (k === 30) speed1 = Math.hypot(b.vx[0]!, b.vz[0]!);
    }
    // (5/7) g tan(slope) cos^2(slope) less rolling resistance: about 1.5 m/s^2 along the ground.
    expect(b.x[0]!).toBeGreaterThan(22.5);
    expect(Math.hypot(b.vx[0]!, b.vz[0]!)).toBeGreaterThan(speed1);
    expect(Math.abs(b.z[0]!)).toBeLessThan(0.01);
  });

  it('a log rolls across its axis and its roll angle turns with the distance', () => {
    const b = new RollingBodies(2);
    b.spawn(ROLL_LOG, 20, slope(20) + 0.25, 0, 1, 0, 0, 0.25, 2.5, 0.7);
    for (let k = 0; k < 60; k++) b.step(1 / 60, slope);
    // Heading +x: the axis lies along z, and it has rolled about it.
    expect(Math.abs(Math.sin(b.yaw[0]!))).toBeGreaterThan(0.99);
    expect(b.w[0]!).toBeGreaterThan(0);
  });

  it('on flat ground a body slows, settles, lies a while and fades away', () => {
    const b = new RollingBodies(2);
    b.spawn(ROLL_LOG, 50, 5.25, 50, 3, 0, 0, 0.25, 2.5, 0.1);
    let settledAt = -1;
    for (let k = 0; k < 60 * ROLL_TIME && settledAt < 0; k++) {
      b.step(1 / 60, flat);
      if (b.isSettled(0)) settledAt = (k + 1) / 60;
    }
    expect(settledAt).toBeGreaterThan(0.5);
    expect(settledAt).toBeLessThan(ROLL_TIME);
    expect(b.x[0]!).toBeGreaterThan(51);
    // It lies still at full size, then fades and is gone.
    const x = b.x[0]!;
    b.step(LIE_TIME * 0.9, flat);
    expect(b.x[0]).toBe(x);
    expect(b.scale(0)).toBe(1);
    b.step(LIE_TIME * 0.1 + FADE_TIME * 0.5, flat);
    expect(b.scale(0)).toBeGreaterThan(0);
    expect(b.scale(0)).toBeLessThan(1);
    b.step(FADE_TIME, flat);
    expect(b.count).toBe(0);
  });

  it('a body dropped from a tower bounces before it settles', () => {
    const b = new RollingBodies(2);
    b.spawn(ROLL_BOULDER, 50, 12, 50, 0, 0, 0, 0.45, 0, 0.5);
    let bounced = false;
    let hardest = 0;
    for (let k = 0; k < 240; k++) {
      b.step(1 / 60, flat);
      hardest = Math.max(hardest, b.hit[0] ?? 0);
      if (b.vy[0]! > 0.5) bounced = true;
      expect(b.y[0]!).toBeGreaterThanOrEqual(5.45 - 1e-3);
    }
    expect(bounced).toBe(true);
    expect(hardest).toBeGreaterThan(8);
  });

  it('never sinks on bumpy ground, and a full pool reuses its oldest slot', () => {
    const bumpy = (x: number, z: number): number => 10 + Math.sin(x * 0.7) * 0.8 + Math.cos(z * 0.5) * 0.6 - 0.15 * x;
    const b = new RollingBodies(3);
    for (let i = 0; i < 5; i++) b.spawn(ROLL_BOULDER, 10 + i, 14, 10, 2, 0, 1, 0.4, 0, i / 5);
    expect(b.count).toBe(3);
    for (let k = 0; k < 300; k++) {
      b.step(1 / 30, bumpy);
      for (let i = 0; i < b.count; i++) expect(b.y[i]!).toBeGreaterThanOrEqual(bumpy(b.x[i]!, b.z[i]!) + b.r[i]! - 0.08);
    }
  });
});

describe('rolling body matrices', () => {
  const m = new Float32Array(16);
  it('yaw and roll match three.js', () => {
    writeYawRollMatrix(m, 0, 0.7, 1.1, 2, 0.3, 0.4, 1, 2, 3);
    const e = new THREE.Euler(1.1, 0.7, 0, 'YXZ');
    const ref = new THREE.Matrix4().compose(new THREE.Vector3(1, 2, 3), new THREE.Quaternion().setFromEuler(e), new THREE.Vector3(2, 0.3, 0.4));
    for (let i = 0; i < 16; i++) expect(m[i]).toBeCloseTo(ref.elements[i]!, 5);
  });

  it('quaternions match three.js', () => {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 2, -1).normalize(), 0.9);
    writeQuatMatrix(m, 0, q.x, q.y, q.z, q.w, 0.5, -4, 1, 9);
    const ref = new THREE.Matrix4().compose(new THREE.Vector3(-4, 1, 9), q, new THREE.Vector3(0.5, 0.5, 0.5));
    for (let i = 0; i < 16; i++) expect(m[i]).toBeCloseTo(ref.elements[i]!, 5);
  });
});

describe('lasting sources', () => {
  it('the envelope rises, holds and fades to nothing; it waits while delayed', () => {
    expect(sourceEnvelope(-1, 5)).toBe(0);
    expect(sourceEnvelope(0.15, 5)).toBeCloseTo(0.5);
    expect(sourceEnvelope(2, 5)).toBe(1);
    expect(sourceEnvelope(4.25, 5)).toBeCloseTo(0.5);
    expect(sourceEnvelope(5, 5)).toBe(0);
  });

  it('fires burn out, beacons wait for their turn, and the pool is capped', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 2 });
    const rng = new Rng(3);
    const smoke = new Puffs(4000, rng);
    const glow = new Puffs(4000, rng);
    const em = new Emitters(world, smoke, glow, rng);
    em.fire(200, 200, 2, 3, 1);
    em.beacon(210, 20, 200, 2, 1.5);
    expect(em.count).toBe(2);
    em.update(0.5, 200, 200, true);
    const flames = glow.count;
    expect(flames).toBeGreaterThan(0);
    // Far from the focus nothing is emitted, but sources still age.
    glow.clear();
    em.update(0.5, 2000, 2000, true);
    expect(glow.count).toBe(0);
    for (let k = 0; k < 40; k++) em.update(0.1, 200, 200, true);
    expect(em.count).toBe(0);
    for (let k = 0; k < 100; k++) em.fire(200 + k, 200, 1, 10, 1);
    expect(em.count).toBeLessThanOrEqual(64);
  });

  it('only damaged timber burns, the nearest few to the view', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 2 });
    const rng = new Rng(3);
    const smoke = new Puffs(4000, rng);
    const glow = new Puffs(4000, rng);
    const fires = new BuildingFires(world, smoke, glow, rng);
    const walls: Building[] = [];
    for (let i = 0; i < 20; i++) walls.push(structure(world, 'wall', 100 + i * 10, 200, { material: 'wood', share: 0.3, w: 10, d: 1, height: 3 }));
    for (let i = 0; i < 5; i++) structure(world, 'wall', 100 + i * 10, 220, { material: 'stone', share: 0.1, w: 10, d: 2 });
    fires.update(0.6, 100, 200, true);
    expect(fires.count).toBe(MAX_BURNING);
    for (let k = 0; k < 10; k++) fires.update(0.1, 100, 200, true);
    expect(glow.count).toBeGreaterThan(0);
    expect(fires.column.count).toBeGreaterThan(0);
    for (const w of walls) w.integrity = w.maxIntegrity;
    fires.update(0.6, 100, 200, true);
    expect(fires.count).toBe(0);
  });
});

describe('SiegeEffects', () => {
  it('a stone on open ground sprays earth and leaves a boulder; one that hit a wall drops at its foot', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 4 });
    const gy = world.groundY(200, 200);
    const open = harness(world);
    open.siege.pend('stone', 11, 200, gy, 200, 1, 0, 30);
    open.events([]);
    expect(open.siege.debris.count).toBeGreaterThan(10);
    expect(open.siege.shots.spentCount(open.time)).toBe(1);

    // One that ended on a wall's face (its 'structureHit' shows the blow) drops at the foot.
    const wall = structure(world, 'wall', 300, 300, { material: 'stone', w: 10, d: 2 });
    const walled = harness(world);
    walled.events([{ kind: 'structureHit', building: wall.id, owner: 0, cause: 'stone', damage: 220, x: 300, y: gy + 3, z: 301 }], 7);
    const before = walled.siege.debris.count;
    expect(before).toBeGreaterThan(0);
    walled.siege.pend('stone', 12, 300.5, gy + 3, 301, 0, -1, 30);
    walled.siege.flush();
    expect(walled.siege.debris.count).toBe(before);
    expect(walled.siege.shots.spentCount(0)).toBe(1);
  });

  it('a splash that reports several impacts shows its burst once', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 4 });
    const h = harness(world);
    const gy = world.groundY(200, 200);
    h.siege.pend('firepot', 21, 200, gy, 200, 1, 0, 10);
    h.siege.pend('firepot', 21, 200.5, gy, 200, 1, 0, 10);
    h.siege.pend('firepot', 21, 199.5, gy, 200, 1, 0, 10);
    h.events([]);
    expect(h.siege.emitters.count).toBe(1);
  });

  it('blows on one structure are rate limited; heavy hits per frame are capped', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 4 });
    const gate = structure(world, 'gate', 200, 200, { material: 'wood', w: 6, d: 4 });
    const h = harness(world);
    const blows: NewEvent[] = [];
    for (let i = 0; i < 30; i++) blows.push({ kind: 'structureHit', building: gate.id, owner: 0, cause: 'melee', damage: 3, x: 200, y: 1, z: 202 });
    h.events(blows);
    expect(h.siege.smoke.count).toBe(1);

    const tower = structure(world, 'tower', 100, 100, { material: 'stone', w: 7, d: 7, height: 11 });
    const capped = harness(world);
    const hits = (n: number, from: number): NewEvent[] => {
      const out: NewEvent[] = [];
      for (let i = 0; i < n; i++) out.push({ kind: 'structureHit', building: tower.id, owner: 0, cause: 'stone', damage: 200, x: 100 + ((from + i) % 7) - 3, y: 5, z: 103.5 });
      return out;
    };
    // One frame: several ticks of hits.
    const first: NewEvent[] = hits(36, 0);
    for (let i = 0; i < first.length; i++) world.events.push(first[i]!, 100 + i);
    capped.siege.beginFrame(0, 0, 50, 0);
    let seq = 0;
    seq = world.events.forEachSince(seq, (e) => capped.siege.handle(e));
    const full = puffCount(capped.siege);
    const more = hits(40, 36);
    for (let i = 0; i < more.length; i++) world.events.push(more[i]!, 200 + i);
    world.events.forEachSince(seq, (e) => capped.siege.handle(e));
    expect(puffCount(capped.siege)).toBe(full);
  });

  it.each(['gate', 'wall'] as const)('shows a torch hit on the outside of a rotated %s even during melee', (type) => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 4 });
    const piece = structure(world, type, 200, 200, { material: 'stone', w: 8, d: 4, rot: Math.PI / 2 });
    const h = harness(world);
    const before = world.rng.state;
    const launch = vi.spyOn(h.siege.torches, 'launch');
    h.events([{ kind: 'torchThrown', soldier: 1, squad: 1, building: piece.id, x: 208, y: 2, z: 200, tx: 201.5, ty: 3, tz: 200, t: 0.8 }]);
    expect(launch).toHaveBeenCalledWith(208, 2, 200, 202.25, 3, 200, 0.8);
    const hit = { kind: 'structureHit', building: piece.id, owner: 0, damage: 1, x: 201.5, y: 3, z: 200 } as const;
    h.events([{ ...hit, cause: 'melee' }, { ...hit, cause: 'torch' }]);
    const count = h.siege.glow.count;
    expect(count).toBeGreaterThan(7);
    h.events([{ ...hit, cause: 'torch' }]);
    expect(h.siege.glow.count).toBe(count);
    expect(world.rng.state).toBe(before);
    expect(piece.integrity).toBe(piece.maxIntegrity);
    launch.mockRestore();
  });

  it.each(['torch', 'fire'] as const)('briefly lights the rubble when %s destroys a masonry building', (cause) => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 4 });
    const b = structure(world, 'barracks', 200, 200, { era: 2 });
    const h = harness(world);
    expect(damageBuilding(world, b, b.integrity, cause, 200, 2, 202, 1)).toBe(true);
    h.events([]);
    expect(h.siege.emitters.count).toBe(1);
    expect(h.siege.smoke.count).toBeGreaterThan(0);
    h.step(0.1, 55);
    expect(h.siege.emitters.count).toBe(0);
    expect(b.state).toBe('razed');
  });

  it('a collapse throws dust and rubble; timber goes up in flames, stone does not', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 4 });
    const stone = structure(world, 'tower', 150, 150, { material: 'stone', w: 7, d: 7, height: 11 });
    const wood = structure(world, 'wall', 250, 150, { material: 'wood', w: 10, d: 1, height: 3 });
    const h = harness(world);
    h.events([{ kind: 'buildingRazed', building: stone.id, owner: 0, x: stone.x, z: stone.z }]);
    expect(h.siege.debris.count).toBeGreaterThanOrEqual(12);
    expect(h.siege.smoke.count).toBeGreaterThan(15);
    expect(h.siege.emitters.count).toBe(0);
    h.events([{ kind: 'buildingRazed', building: wood.id, owner: 0, x: wood.x, z: wood.z }]);
    expect(h.siege.emitters.count).toBe(1);
  });

  it('a signal lights a beacon on every linked watch fort and tower, and no others', () => {
    const world = new World(flatMap(800), { players: PLAYERS, seed: 4 });
    structure(world, 'watch_fort', 100, 100);
    structure(world, 'watch_fort', 220, 100);
    structure(world, 'tower', 340, 110, { material: 'stone', w: 7, d: 7 });
    structure(world, 'watch_fort', 700, 700);
    structure(world, 'watch_fort', 150, 150, { owner: 1 });
    const h = harness(world);
    h.events([{ kind: 'signal', owner: 0, chain: 1, x: 105, z: 100 }]);
    expect(h.siege.emitters.count).toBe(3);
  });

  it("a signal lights the event's own chain, even when another chain stands nearer the enemy", () => {
    const world = new World(flatMap(800), { players: PLAYERS, seed: 4 });
    // Chain A: two watch forts in the west. Chain B: three towers 200 m east, out of link range.
    const a = structure(world, 'watch_fort', 100, 300);
    structure(world, 'watch_fort', 100, 420);
    for (let i = 0; i < 3; i++) structure(world, 'tower', 400, 300 + i * 60, { material: 'stone', w: 7, d: 7 });
    const h = harness(world);
    // Chain A saw an enemy that stands nearer chain B's towers.
    h.events([{ kind: 'signal', owner: 0, chain: a.id, x: 280, z: 300 }]);
    expect(h.siege.emitters.count).toBe(2);
    // Its root gone (razed since), the chain nearest the sighting lights up.
    a.state = 'razed';
    const later = harness(world);
    later.events([{ kind: 'signal', owner: 0, chain: a.id, x: 380, z: 300 }]);
    expect(later.siege.emitters.count).toBe(3);
  });

  it('a lit beacon still glows faintly in strategic zoom, where other sources emit nothing', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 2 });
    const rng = new Rng(3);
    const smoke = new Puffs(4000, rng);
    const glow = new Puffs(4000, rng);
    const em = new Emitters(world, smoke, glow, rng);
    em.fire(200, 200, 2, 6, 1);
    em.update(0.5, 200, 200, false);
    expect(glow.count + smoke.count).toBe(0);
    em.beacon(210, 20, 200, 4, 0);
    // A stale view focus far away does not matter when zoomed out.
    em.update(0.5, 3000, 3000, false);
    expect(glow.count).toBeGreaterThan(0);
    expect(smoke.count).toBe(0);
  });

  it('keeps the watch signal small and amber through a slow frame and the full pulse cycle', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 2 });
    const t = structure(world, 'tower', 200, 200);
    const h = harness(world);
    const layer = new BillboardLayer(new THREE.Scene(), new THREE.Texture(), 64, true, 1);
    h.events([{ kind: 'signal', owner: 0, chain: t.id, x: t.x, z: t.z }]);
    h.step(0.75);
    expect(h.siege.glow.count).toBe(1);
    expect(h.siege.smoke.count).toBeGreaterThan(0);
    let peak = 0;
    for (let frame = 0; frame < 300; frame++) {
      h.step(1 / 60);
      peak = Math.max(peak, towerGlow(h, layer));
    }
    expect(peak).toBeGreaterThan(0.1);
    expect(peak).toBeLessThan(0.4);
    expect(layer.count).toBe(0);
  });

  it('shows a tower bow release without a muzzle flash or lingering powder smoke', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 2 });
    const t = structure(world, 'tower', 200, 200);
    const h = harness(world);
    h.siege.onStructureShot({ kind: 'structureShot', tick: 1, seq: 1, building: t.id, projectile: 1, weapon: 'tower_bow', x: t.x, y: 14, z: t.z }, 0, 1);
    expect(h.siege.glow.count + h.cGlow.count).toBe(0);
    expect(h.siege.smoke.count).toBe(1);
    h.step(0.3);
    expect(h.siege.smoke.count).toBe(0);
  });

  it.each(['tower_gun', 'cannon'])('shows just one brief amber flash for a tower firing %s', (weapon) => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 2 });
    const t = structure(world, 'tower', 200, 200);
    const h = harness(world);
    const layer = new BillboardLayer(new THREE.Scene(), new THREE.Texture(), 64, true, 1);
    h.siege.onStructureShot({ kind: 'structureShot', tick: 1, seq: 1, building: t.id, projectile: 1, weapon, x: t.x, y: 14, z: t.z }, 0, 1);
    expect(towerGlow(h, layer)).toBeLessThan(0.65);
    expect(layer.count).toBe(1);
    expect(h.siege.smoke.count).toBeGreaterThan(0);
    h.step(0.2);
    expect(towerGlow(h, layer)).toBe(0);
  });

  it.each(['great_crossbow', 'stone_thrower'])('shows the %s release at tower height without a flash', (weapon) => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 2 });
    const t = structure(world, 'tower', 200, 200);
    const h = harness(world);
    h.siege.onStructureShot({ kind: 'structureShot', tick: 1, seq: 1, building: t.id, projectile: 1, weapon, x: t.x, y: 14, z: t.z }, 0, 1);
    h.step(0.1);
    expect(h.siege.glow.count + h.cGlow.count).toBe(0);
    const layer = new BillboardLayer(new THREE.Scene(), new THREE.Texture(), 64, false, 1);
    h.siege.writeSmoke(layer, 0);
    expect(layer.count).toBeGreaterThan(weapon === 'great_crossbow' ? 1 : 3);
    const positions = layer.mesh.geometry.getAttribute('iPosSize');
    for (let i = 0; i < layer.count; i++) expect(positions.getY(i)).toBeCloseTo(14, 0);
  });

  it('every trap fires without trouble and shows something', () => {
    for (const def of TRAPS) {
      const world = new World(flatMap(400), { players: PLAYERS, seed: 6 });
      const th = structure(world, 'town_hall', 200, 160);
      const c = city(world, 200, 160, th.id);
      let host = -1;
      let x = 200;
      let z = 230;
      if (def.trigger !== 'step') {
        const b = structure(world, def.trigger === 'gate' ? 'gate' : 'tower', 200, 220, { material: 'stone', w: 7, d: 5, height: 8, city: c.id });
        host = b.id;
        x = 200;
        z = 225;
      }
      const trap: Trap = { id: world.newTrapId(), type: def.id, owner: 0, x, z, host, state: 'armed', charges: def.charges, timer: 0, seenBy: 1 };
      world.addTrap(trap);
      const h = harness(world);
      h.events([{ kind: 'trapFired', trap: trap.id, owner: 0, trapType: def.id, x, z }]);
      let seen = 0;
      for (let k = 0; k < 40; k++) {
        const s = h.siege;
        seen = Math.max(seen, puffCount(s) + s.debris.count + s.rollers.count + s.shots.fakeFlights + s.emitters.count + h.combat());
        h.step(1 / 20);
      }
      expect(seen, def.id).toBeGreaterThan(0);
    }
  });

  it('rolling logs leave the tower top and roll down the slope away from the wall', () => {
    const map = flatMap(400);
    // The ground falls toward +z: the tower stands on the slope with its outer face downhill.
    for (let iz = 0; iz < map.hd; iz++) for (let ix = 0; ix < map.hw; ix++) map.heights[iz * map.hw + ix] = 60 - 0.25 * iz * map.heightRes;
    const world = new World(map, { players: PLAYERS, seed: 6 });
    const tower = structure(world, 'tower', 200, 200, { material: 'wood', w: 5, d: 5, height: 6 });
    const trap: Trap = { id: world.newTrapId(), type: 'rolling_logs', owner: 0, x: 200, z: 206, host: tower.id, state: 'armed', charges: 2, timer: 0, seenBy: 1 };
    world.addTrap(trap);
    const h = harness(world);
    h.events([{ kind: 'trapFired', trap: trap.id, owner: 0, trapType: 'rolling_logs', x: 200, z: 206 }]);
    const bodies = h.siege.rollers.bodies;
    expect(bodies.count).toBeGreaterThanOrEqual(2);
    expect(bodies.y[0]!).toBeGreaterThan(world.groundY(bodies.x[0]!, bodies.z[0]!) + 3);
    h.step(1 / 30, 90);
    // Off the outer face (z 203) and well down the slope.
    for (let i = 0; i < bodies.count; i++) expect(bodies.z[i]!).toBeGreaterThan(210);
  });

  it('render-only pots from a trap fly, land and burst into fire', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 6 });
    const h = harness(world);
    h.siege.shots.launch(FAKE_POT, 200, 12, 200, 205, world.groundY(205, 205), 205, 1, 0);
    expect(h.siege.shots.fakeFlights).toBe(1);
    h.step(1 / 30, 40);
    expect(h.siege.shots.fakeFlights).toBe(0);
    expect(h.siege.emitters.count).toBe(1);
  });

  it('a destroyed capital bursts in smoke and embers and its buildings burn', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 6 });
    const th = structure(world, 'town_hall', 200, 200);
    const c = city(world, 200, 200, th.id);
    th.city = c.id;
    for (let i = 0; i < 3; i++) structure(world, 'library', 180 + i * 15, 225, { city: c.id });
    const h = harness(world);
    h.events([{ kind: 'cityDestroyed', city: c.id, owner: 0, by: 1, x: 200, z: 200 }]);
    expect(h.siege.emitters.count).toBe(4);
    expect(h.siege.glow.count).toBeGreaterThan(20);
    const taken = harness(world);
    taken.events([{ kind: 'cityCaptured', city: c.id, from: 0, to: 1, x: 200, z: 200 }]);
    expect(taken.siege.smoke.count).toBeGreaterThan(5);
    expect(taken.siege.emitters.count).toBe(0);
  });

  it('a revealed castle raises dust where its screening trees fall', () => {
    const map = flatMap(400);
    for (let i = 0; i < 8; i++) map.trees.push({ x: 200 + Math.cos(i) * 14, z: 200 + Math.sin(i) * 14, scale: 1, kind: 1, rot: 0 });
    const world = new World(map, { players: PLAYERS, seed: 6 });
    const fort = structure(world, 'siege_fort', 200, 200);
    const h = harness(world);
    h.events([{ kind: 'castleRevealed', building: fort.id, owner: 0, city: 1 }]);
    expect(h.siege.smoke.count).toBeGreaterThanOrEqual(24);
    expect(h.siege.debris.count).toBeGreaterThanOrEqual(24);
  });
});

describe('Effects frame cost with a siege', () => {
  it.skipIf(!process.env.PERF)('stays within budget with a battle and a siege running', async () => {
    // No DOM in tests: a canvas stub without a 2D context (the atlas is left blank).
    const g = globalThis as { document?: unknown };
    const had = 'document' in g;
    const saved = g.document;
    g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
    try {
      const { Effects } = await import('../src/render/effects/Effects');
      const world = new World(flatMap(400), { players: PLAYERS, seed: 9 });
      const squads: Squad[] = [];
      for (let i = 0; i < 40; i++) {
        squads.push(world.spawnSquad(i % 2, i % 3 === 0 ? 'eg_fatimid_spear' : 'en_man_at_arms', { x: 60 + (i % 8) * 35, z: 80 + Math.floor(i / 8) * 50 }, 0));
      }
      // A walled city under siege: 40 pieces, a dozen palisades burning.
      const pieces: Building[] = [];
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        const wood = i % 3 === 0;
        pieces.push(
          structure(world, i % 5 === 0 ? 'tower' : i % 13 === 0 ? 'gate' : 'wall', 200 + Math.cos(a) * 70, 200 + Math.sin(a) * 70, {
            material: wood ? 'wood' : 'stone',
            share: wood ? 0.3 : 0.8,
            w: 10,
            d: 2,
            rot: a,
          }),
        );
      }
      const effects = new Effects(new THREE.Scene(), world);
      const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 4000);
      camera.position.set(200, 90, 40);
      camera.lookAt(200, 5, 160);
      camera.updateMatrixWorld();
      const rng = new Rng(11);
      let nextId = 1;
      const fly = (kind: Projectile['kind'], speed: number): Projectile => {
        const x = rng.range(50, 350);
        const z = rng.range(50, 300);
        return { id: nextId++, kind, owner: 0, shooter: 1, x, y: 8, z, px: x - speed * 0.05, py: 8.2, pz: z, vx: speed, vy: -2, vz: 0, building: -1 };
      };
      const soldierIds = squads.flatMap((s) => s.soldiers.map((so) => so.id));
      const pick = (): number => soldierIds[Math.floor(rng.next() * soldierIds.length)]!;
      let total = 0;
      let frames = 0;
      for (let f = 0; f < 600; f++) {
        const list = world.projectiles;
        while (list.length > 0 && rng.next() < 0.5) {
          const p = list.shift()!;
          const target = rng.next() < 0.5 ? -1 : pick();
          const result = target < 0 ? 'miss' : rng.next() < 0.5 ? 'shield' : 'armor';
          world.events.push({ kind: 'impact', projectile: p.id, projectileKind: p.kind, target, result, x: p.x, y: 5, z: p.z }, f);
        }
        // Keep about 400 arrows, 40 bullets, 4 balls, 8 stones, 30 sling stones, 10 bolts and 6 pots in flight.
        let arrows = 0;
        let stones = 0;
        let slings = 0;
        let bolts = 0;
        let pots = 0;
        for (const p of list) {
          if (p.kind === 'arrow') arrows++;
          else if (p.kind === 'stone') stones++;
          else if (p.kind === 'sling') slings++;
          else if (p.kind === 'bolt') bolts++;
          else if (p.kind === 'firepot') pots++;
        }
        for (; arrows < 400; arrows++) list.push(fly('arrow', 50));
        for (; stones < 8; stones++) list.push(fly('stone', 50));
        for (; slings < 30; slings++) list.push(fly('sling', 45));
        for (; bolts < 10; bolts++) list.push(fly('bolt', 90));
        for (; pots < 6; pots++) list.push(fly('firepot', 18));
        for (let k = 0; k < 2; k++) list.push(fly('bullet', 300));
        if (f % 20 === 0) list.push(fly('roundshot', 160));
        for (let k = 0; k < 6; k++) {
          const p = fly('bullet', 300);
          world.events.push({ kind: 'shot', shooter: pick(), squad: 1, projectile: p.id, weapon: 'musket', x: p.x, y: 6.45, z: p.z }, f);
        }
        if (f % 30 === 0) world.events.push({ kind: 'shot', shooter: pick(), squad: 1, projectile: -5, weapon: 'cannon', x: 200, y: 6, z: 150 }, f);
        if (f % 20 === 0) world.events.push({ kind: 'shot', shooter: pick(), squad: 1, projectile: nextId - 1, weapon: 'trebuchet', x: 200, y: 10, z: 60 }, f);
        // A heavy siege: 3 stone hits a second, rams, fire pots and blows on the walls, towers shooting
        // back, and a piece falling every 3 s.
        const hit = (cause: 'stone' | 'ram' | 'firepot' | 'melee', damage: number): void => {
          const b = pieces[Math.floor(rng.next() * pieces.length)]!;
          world.events.push({ kind: 'structureHit', building: b.id, owner: 0, cause, damage, x: b.x, y: 3, z: b.z }, f);
        };
        if (f % 20 === 0) hit('stone', 220);
        if (f % 60 === 0) hit('ram', 140);
        if (f % 30 === 15) hit('firepot', 4);
        hit('melee', 3);
        hit('melee', 3);
        if (f % 15 === 0) {
          const b = pieces[Math.floor(rng.next() * pieces.length)]!;
          world.events.push({ kind: 'structureShot', building: b.id, projectile: -1, weapon: f % 45 === 0 ? 'musket' : 'tower_bow', x: b.x, y: 8, z: b.z }, f);
        }
        if (f % 180 === 0) {
          const b = pieces[(f / 180) % pieces.length]!;
          world.events.push({ kind: 'buildingRazed', building: b.id, owner: 0, x: b.x, z: b.z }, f);
        }
        if (f % 120 === 0) world.events.push({ kind: 'trapFired', trap: -1, owner: 0, trapType: f % 240 === 0 ? 'rock_drop' : 'fougasse', x: 200, z: 280 }, f);
        if (f % 60 === 0) world.events.push({ kind: 'chargeImpact', squad: squads[3]!.id, target: squads[4]!.id, x: 210, z: 140, force: 6, braced: false }, f);
        for (let k = 0; k < 6; k++) {
          const result = k % 2 === 0 ? 'shield' : 'armor';
          world.events.push({ kind: 'swing', attacker: pick(), target: pick(), result }, f);
        }
        const t0 = performance.now();
        effects.update(0.5, 1 / 60, camera, 0);
        const ms = performance.now() - t0;
        if (f >= 120) {
          total += ms;
          frames++;
        }
        world.events.trim(f);
      }
      const avg = total / frames;
      console.log(`Effects.update: ${avg.toFixed(3)} ms per frame (battle and siege, CPU only)`);
      expect(avg).toBeLessThan(1.5);
      effects.dispose();
    } finally {
      if (had) g.document = saved;
      else delete g.document;
    }
  });
});
