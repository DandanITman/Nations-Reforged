// Siege scenarios on flat test ground (TECH 23.2): rams, trebuchets, infantry at walls, the old
// wall cannon rule, structures that shoot, the rush guard, ladders, gates on paths, and determinism.

import { describe, expect, it } from 'vitest';
import { CAPTURE, OLD_WALL_CANNON_MULT, type TowerWeapon, type WallMaterial } from '../../src/data/forts';
import { UNIT_TYPES } from '../../src/data/units';
import { MELEE, RANGED } from '../../src/data/weapons';
import { planFarmSlots } from '../../src/sim/cities';
import { setFootprint } from '../../src/sim/cities/footprint';
import { footMask } from '../../src/sim/cities/geometry';
import { SEARCH_BUDGET } from '../../src/sim/combat/constants';
import { killSoldier } from '../../src/sim/combat/damage';
import { ladderExit } from '../../src/sim/combat/ladders';
import { stonesOnly } from '../../src/sim/combat/siege';
import { combatStateOf } from '../../src/sim/combat/state';
import { SAP_STEP } from '../../src/sim/combat/torches';
import { structureShots, structureWeapon } from '../../src/sim/combat/structureFire';
import { structureDamage, structureFactor } from '../../src/sim/combat/structureHits';
import { applyFortCommand } from '../../src/sim/forts';
import { fortsOf } from '../../src/sim/forts/state';
import { NODE_LIMIT } from '../../src/sim/nav/NavGrid';
import { cityDefaults, setGate, structureDefaults } from '../../src/sim/structures';
import type { Building, City, Squad } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { flatWorld, ofKind, run, type Logged } from './combatHelpers';
import { addBuilding, addCity, flat, makeWorld, rich } from './fortsHelpers';

interface PieceOpts {
  material?: WallMaterial;
  era?: number;
  integrity?: number;
  height?: number;
  weapon?: TowerWeapon | null;
  rot?: number;
  w?: number;
  d?: number;
}

/** A finished wall piece (wall, gate or tower) of `owner`, blocking its cells (gates: closed to others). */
function piece(world: World, owner: number, type: 'wall' | 'gate' | 'tower', x: number, z: number, o: PieceOpts = {}): Building {
  const integrity = o.integrity ?? 1000;
  const era = o.era ?? 2;
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner,
    city: -1,
    x,
    z,
    rot: o.rot ?? 0,
    state: 'done',
    progress: 0,
    integrity,
    maxIntegrity: integrity,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era,
    ...structureDefaults(type),
  };
  b.w = o.w ?? (type === 'wall' ? 10 : type === 'gate' ? 6 : 5);
  b.d = o.d ?? (type === 'wall' ? 3 : type === 'gate' ? 4 : 5);
  b.fort = {
    ring: 1,
    layout: 'tight',
    era,
    material: o.material ?? 'stone',
    buildTime: 100,
    paid: {},
    weapon: type === 'tower' ? (o.weapon ?? 'arrows') : null,
    height: o.height ?? (type === 'tower' ? 8 : 5),
  };
  world.addBuilding(b);
  setFootprint(world, b, true);
  if (type === 'gate') setGate(world, b, true);
  return b;
}

/** A finished Town Hall of `owner` with its city. */
function townHall(world: World, owner: number, x: number, z: number, capital: boolean, level = 1): Building {
  const b: Building = {
    id: world.newBuildingId(),
    type: 'town_hall',
    owner,
    city: -1,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: 240,
    integrity: 3000,
    maxIntegrity: 3000,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults('town_hall'),
  };
  world.addBuilding(b);
  setFootprint(world, b, true);
  const city: City = {
    id: world.newCityId(),
    owner,
    name: 'Test',
    x,
    z,
    level,
    capital,
    radius: 0,
    townHall: b.id,
    region: -1,
    farmSlots: [],
    founded: 0,
    ...cityDefaults(),
  };
  world.addCity(city);
  b.city = city.id;
  return b;
}

/** Nav cell indices under a building's footprint. */
function cellsOf(world: World, b: Building): number[] {
  const m = footMask(world.map.nav, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot);
  return Array.from(m.foot.slice(0, m.footCount));
}

/** True when every cell is walkable for `mover`. */
function openFor(world: World, cells: number[], mover: number): boolean {
  const nav = world.map.nav;
  nav.mover = mover;
  const ok = cells.every((i) => nav.cellWalkable(i % nav.cols, Math.floor(i / nav.cols)));
  nav.mover = -1;
  return ok;
}

const alive = (sq: Squad): number => sq.soldiers.filter((s) => s.alive).length;

const hitsOn = (log: Logged[], b: Building) => ofKind(log, 'structureHit').filter((e) => e.building === b.id);

describe('siege damage rules', () => {
  it('material factors: rams break gates at full rate and walls at half, melee only hurts wood and gates', () => {
    const world = flatWorld(1);
    const stone = piece(world, 1, 'wall', 60, 60, { material: 'stone' });
    const wood = piece(world, 1, 'wall', 60, 90, { material: 'wood' });
    const gate = piece(world, 1, 'gate', 60, 120, { material: 'stone' });
    const th = townHall(world, 1, 150, 150, false);
    expect(structureFactor(gate, 'ram')).toBe(1);
    expect(structureFactor(stone, 'ram')).toBe(0.5);
    expect(structureFactor(wood, 'ram')).toBeGreaterThan(structureFactor(stone, 'ram'));
    expect(structureFactor(stone, 'melee')).toBe(0);
    expect(structureFactor(th, 'melee')).toBe(0);
    expect(structureFactor(wood, 'melee')).toBe(1);
    expect(structureFactor(gate, 'melee')).toBe(0.25);
    // Wood is weak to fire, stone shrugs fire and bolts off; Town Halls count as stone.
    expect(structureFactor(wood, 'firepot')).toBeGreaterThan(1);
    expect(structureFactor(stone, 'firepot')).toBeLessThan(0.5);
    expect(structureFactor(stone, 'bolt')).toBeLessThan(structureFactor(wood, 'bolt'));
    expect(structureFactor(th, 'stone')).toBe(structureFactor(stone, 'stone'));
    // Arrows and bullets never hurt walls.
    expect(structureDamage(world, stone, RANGED.longbow.structure, 'arrow', 0)).toBe(0);
  });

  it('old wall cannon multiplier: round shot does x2 to era 1 and 2 pieces once the attacker is in the Gunpowder age', () => {
    const world = flatWorld(2);
    const old = piece(world, 1, 'wall', 60, 60, { era: 2 });
    const older = piece(world, 1, 'wall', 60, 90, { era: 1, material: 'stone' });
    const modern = piece(world, 1, 'wall', 60, 120, { era: 3, material: 'stone' });
    const th = townHall(world, 1, 150, 150, false);
    const base = RANGED.bombard.structure;
    world.player(0).age = 3;
    expect(structureDamage(world, old, base, 'roundshot', 0)).toBe(base);
    world.player(0).age = 4;
    expect(structureDamage(world, old, base, 'roundshot', 0)).toBe(base * OLD_WALL_CANNON_MULT);
    expect(structureDamage(world, older, base, 'roundshot', 0)).toBe(base * OLD_WALL_CANNON_MULT);
    expect(structureDamage(world, modern, base, 'roundshot', 0)).toBe(base);
    // Only round shot, and only wall pieces.
    expect(structureDamage(world, old, RANGED.trebuchet.structure, 'stone', 0)).toBe(RANGED.trebuchet.structure);
    expect(structureDamage(world, th, base, 'roundshot', 0)).toBe(base);
  });

  it('a bombard of a Gunpowder age player strikes an old wall for double damage', () => {
    const world = flatWorld(3);
    world.player(0).age = 4;
    const wall = piece(world, 1, 'wall', 120, 160, { era: 2, integrity: 5000 });
    const bombard = world.spawnSquad(0, 'en_bombard', { x: 120, z: 60 }, 0);
    world.issue({ kind: 'attackBuilding', squadIds: [bombard.id], target: wall.id });
    const log = run(world, 180, (l) => hitsOn(l, wall).length > 0);
    const hits = hitsOn(log, wall);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.cause).toBe('roundshot');
    expect(hits[0]!.damage).toBe(RANGED.bombard.structure * OLD_WALL_CANNON_MULT);
    expect(ofKind(log, 'shot').some((s) => s.squad === bombard.id && s.weapon === 'bombard')).toBe(true);
  });
});

describe('rams', () => {
  it.each([0, Math.PI / 4])('keeps an oblique approach to a gate at rotation %s moving forward between projecting towers', (rot) => {
    const world = flatWorld(42);
    world.vision.revealAll = true;
    const gate = piece(world, 1, 'gate', 120.8, 119.7, { rot, integrity: 1400 });
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    for (const side of [-7.5, 7.5]) {
      piece(world, 1, 'tower', gate.x + side * c - 1.2 * s, gate.z - side * s - 1.2 * c, { rot, w: 7, d: 7, weapon: null });
    }
    const heading = rot - Math.PI / 3;
    const ram = world.spawnSquad(0, 'en_ram', { x: gate.x - 68 * Math.sin(heading), z: gate.z - 68 * Math.cos(heading) }, heading);
    world.issue({ kind: 'attackBuilding', squadIds: [ram.id], target: gate.id });
    let x = ram.anchor.x;
    let z = ram.anchor.z;
    let vx = 0;
    let vz = 0;
    let reversed = false;
    run(world, 90, () => {
      const dx = ram.anchor.x - x;
      const dz = ram.anchor.z - z;
      if (dx * vx + dz * vz < -1e-6) reversed = true;
      if (dx || dz) {
        vx = dx;
        vz = dz;
      }
      x = ram.anchor.x;
      z = ram.anchor.z;
      return gate.state === 'razed';
    });
    expect(reversed).toBe(false);
    expect(gate.state).toBe('razed');
    expect(Math.abs((x - gate.x) * c - (z - gate.z) * s)).toBeLessThan(1.5);
  });

  it('two rams at one gate work side by side, not inside each other', () => {
    const world = flatWorld(4);
    const gate = piece(world, 1, 'gate', 120, 130, { integrity: 1e5 });
    piece(world, 1, 'wall', 111.5, 130, { w: 10 });
    piece(world, 1, 'wall', 128.5, 130, { w: 10 });
    const rams = [112, 128].map((x) => world.spawnSquad(0, 'en_ram', { x, z: 95 }, 0));
    world.issue({ kind: 'attackBuilding', squadIds: rams.map((r) => r.id), target: gate.id });
    run(world, 60);
    const [a, b] = rams.map((r) => r.gun!.pos);
    expect(Math.hypot(a!.x - b!.x, a!.z - b!.z)).toBeGreaterThan(2.3);
    for (const r of rams) expect(r.gun!.firedAt).toBeGreaterThan(0);
  });

  it('a ram rolls to an enemy gate, batters it at full rate and razes it, then holds', () => {
    const world = flatWorld(4);
    const gate = piece(world, 1, 'gate', 120, 130, { integrity: 700 });
    piece(world, 1, 'wall', 111.5, 130, { w: 10 });
    piece(world, 1, 'wall', 128.5, 130, { w: 10 });
    const ram = world.spawnSquad(0, 'en_ram', { x: 121, z: 100 }, 0);
    // Shut to the attacker before the ram breaks it.
    const nav0 = world.map.nav;
    nav0.mover = 0;
    expect(nav0.isWalkable(120, 130)).toBe(false);
    nav0.mover = 1;
    expect(nav0.isWalkable(120, 130)).toBe(true);
    nav0.mover = -1;
    world.issue({ kind: 'attackBuilding', squadIds: [ram.id], target: gate.id });
    run(world, 0.1);
    expect(ram.targetBuilding).toBe(gate.id);
    expect(ram.order.kind).toBe('attackBuilding');
    const log = run(world, 150, (l) => ofKind(l, 'buildingRazed').length > 0);
    expect(gate.state).toBe('razed');
    const hits = hitsOn(log, gate);
    // Play-test round 13 (conquer): 350 a blow, so two blows break the 700 gate.
    expect(hits.length).toBeGreaterThanOrEqual(Math.ceil(700 / MELEE.ram.structure));
    for (const h of hits) {
      expect(h.cause).toBe('ram');
      expect(h.damage).toBe(MELEE.ram.structure);
    }
    expect(ram.gun!.firedAt).toBeGreaterThan(0);
    expect(ofKind(log, 'buildingRazed')[0]!.building).toBe(gate.id);
    // The order ends with the target: the ram holds where it is.
    run(world, 0.1);
    expect(ram.order.kind).toBe('hold');
    expect(ram.targetBuilding).toBe(-1);
    const at = { x: ram.anchor.x, z: ram.anchor.z };
    run(world, 5);
    expect(Math.hypot(ram.anchor.x - at.x, ram.anchor.z - at.z)).toBeLessThan(0.5);
    // A razed gate is open to everyone: the attacker plans a path through it.
    const nav = world.map.nav;
    nav.mover = 0;
    const through = nav.findPath({ x: 120, z: 110 }, { x: 120, z: 150 })!;
    nav.mover = -1;
    expect(through[through.length - 1]!.z).toBeGreaterThan(148);
    expect(through.length).toBeLessThanOrEqual(2);
  });

  it('ram crews never fight soldiers, and arrows mostly glance off their roof', () => {
    const world = flatWorld(5);
    const ram = world.spawnSquad(0, 'en_ram', { x: 120, z: 100 }, 0);
    const spears = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 120, z: 106 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [spears.id], stance: 'standGround' });
    // The attack order is refused: rams only batter structures.
    world.issue({ kind: 'attack', squadIds: [ram.id], target: spears.id });
    let log = run(world, 20);
    expect(ram.order.kind).toBe('hold');
    expect(ram.target).toBe(-1);
    const crew = new Set(ram.soldiers.map((s) => s.id));
    expect(ofKind(log, 'swing').some((s) => crew.has(s.attacker))).toBe(false);
    // Archers shoot at it: most arrows that would strike glance off the roof.
    const w2 = flatWorld(31);
    const ram2 = w2.spawnSquad(0, 'en_ram', { x: 120, z: 100 }, 0);
    const archers = w2.spawnSquad(1, 'jp_bushi_archer', { x: 120, z: 150 }, Math.PI);
    w2.issue({ kind: 'attack', squadIds: [archers.id], target: ram2.id });
    log = run(w2, 90);
    const crew2 = new Set(ram2.soldiers.map((s) => s.id));
    const struck = ofKind(log, 'impact').filter((i) => crew2.has(i.target));
    expect(struck.length).toBeGreaterThan(8);
    // Round 13: the roof's share reads as a block ('shield') or armour on the hit look.
    const glance = struck.filter((i) => i.result === 'armor' || i.result === 'shield').length;
    expect(glance / struck.length).toBeGreaterThan(0.6);
  });
});

describe('siege engines', () => {
  it('a trebuchet moves into range, sets up, razes a stone wall piece and its stones splash nearby soldiers', () => {
    let razed = 0;
    let splashed = 0;
    let farHit = false;
    for (const seed of [6, 7, 8]) {
      const world = flatWorld(seed, 340);
      const wall = piece(world, 1, 'wall', 170, 290, { integrity: 600, w: 10, d: 3 });
      const front = world.spawnSquad(1, 'en_billman', { x: 170, z: 286 }, 0);
      const back = world.spawnSquad(1, 'en_billman', { x: 170, z: 297 }, Math.PI);
      const far = world.spawnSquad(1, 'en_billman', { x: 100, z: 290 }, Math.PI);
      for (const s of [front, back, far]) world.issue({ kind: 'setStance', squadIds: [s.id], stance: 'standGround' });
      // Out of range at first (238 m to the wall face).
      const treb = world.spawnSquad(0, 'en_trebuchet', { x: 170, z: 50 }, 0);
      world.issue({ kind: 'setStance', squadIds: [treb.id], stance: 'standGround' });
      world.issue({ kind: 'attackBuilding', squadIds: [treb.id], target: wall.id });
      let stopped = -1;
      const log = run(world, 500, (l) => {
        if (stopped < 0 && !treb.gun!.deployed && treb.path.length === 0) stopped = world.time;
        return ofKind(l, 'buildingRazed').length > 0;
      });
      if (wall.state === 'razed') razed++;
      const hits = hitsOn(log, wall);
      expect(hits.length).toBeGreaterThan(0);
      for (const h of hits) expect(h.cause).toBe('stone');
      const shots = ofKind(log, 'shot').filter((s) => s.squad === treb.id);
      expect(shots.length).toBeGreaterThan(0);
      for (const s of shots) expect(s.weapon).toBe('trebuchet');
      // It stopped inside its range, and the first shot came only after the setup time.
      expect(290 - 1.5 - treb.anchor.z).toBeLessThan(RANGED.trebuchet.range);
      expect(stopped).toBeGreaterThan(0);
      const firstShot = log.find((l) => l.e.kind === 'shot')!.time;
      expect(firstShot - stopped).toBeGreaterThanOrEqual(RANGED.trebuchet.setup - 0.1);
      const stoneHits = [...ofKind(log, 'death'), ...ofKind(log, 'wound')].filter((e) => e.cause === 'stone');
      splashed += stoneHits.length;
      if (stoneHits.some((e) => e.squad === far.id)) farHit = true;
      // The trebuchet never shot at the squads.
      expect(treb.target).toBe(-1);
    }
    expect(razed).toBe(3);
    expect(splashed).toBeGreaterThan(0);
    expect(farHit).toBe(false);
  });

  it('idle aggressive stone engines pick an enemy structure in range by themselves, never squads', () => {
    const world = flatWorld(9);
    const wall = piece(world, 1, 'wall', 120, 105, { integrity: 5000 });
    const enemy = world.spawnSquad(1, 'en_billman', { x: 140, z: 80 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [enemy.id], stance: 'standGround' });
    const thrower = world.spawnSquad(0, 'jp_ishihajiki', { x: 120, z: 40 }, 0);
    const log = run(world, 60);
    expect(thrower.targetBuilding).toBe(wall.id);
    expect(thrower.target).toBe(-1);
    expect(hitsOn(log, wall).length).toBeGreaterThan(0);
    // A stand ground stance drops the pick.
    world.issue({ kind: 'setStance', squadIds: [thrower.id], stance: 'standGround' });
    run(world, 1);
    expect(thrower.targetBuilding).toBe(-1);
  });

  it('bolt throwers shoot squads by themselves and can put a bolt through two men', () => {
    let through = 0;
    for (const seed of [10, 11, 12, 13]) {
      const world = flatWorld(seed);
      const bolt = world.spawnSquad(0, 'jp_oyumi', { x: 120, z: 40 }, 0);
      // A deep column, end on to the bolt thrower.
      const col = world.spawnSquad(1, 'en_billman', { x: 120, z: 95 }, Math.PI);
      world.issue({ kind: 'setStance', squadIds: [col.id], stance: 'standGround' });
      world.issue({ kind: 'move', squadIds: [col.id], target: { x: 120, z: 95 }, facing: Math.PI, frontage: 1 });
      const log = run(world, 200);
      const impacts = ofKind(log, 'impact').filter((i) => i.projectileKind === 'bolt' && i.target !== -1);
      expect(ofKind(log, 'shot').filter((s) => s.squad === bolt.id).length).toBeGreaterThan(3);
      const per = new Map<number, number>();
      for (const i of impacts) per.set(i.projectile, (per.get(i.projectile) ?? 0) + 1);
      for (const n of per.values()) expect(n).toBeLessThanOrEqual(2);
      through += [...per.values()].filter((n) => n === 2).length;
      expect([...ofKind(log, 'death'), ...ofKind(log, 'wound')].some((e) => e.cause === 'bolt')).toBe(true);
    }
    expect(through).toBeGreaterThan(0);
  });
});

describe('infantry at walls', () => {
  it('infantry burn a stone wall slowly with torches and a wooden palisade down fast', () => {
    const world = flatWorld(14);
    const stone = piece(world, 1, 'wall', 80, 140, { material: 'stone', integrity: 400 });
    const wood = piece(world, 1, 'wall', 160, 140, { material: 'wood', integrity: 400, era: 1 });
    const a = world.spawnSquad(0, 'en_huscarl', { x: 80, z: 110 }, 0);
    const b = world.spawnSquad(0, 'en_huscarl', { x: 160, z: 110 }, 0);
    world.issue({ kind: 'attackBuilding', squadIds: [a.id], target: stone.id });
    world.issue({ kind: 'attackBuilding', squadIds: [b.id], target: wood.id });
    const log = run(world, 120, (l) => ofKind(l, 'buildingRazed').length > 0);
    // Play-test round 2 (TECH 33, torches): torches and fire wear stone down slowly. Round 16 (siege pass 2):
    // the men also sap the foot of a wall piece (torches.ts SAP, cause 'melee', in steps of SAP_STEP); no
    // sword blows on it otherwise.
    expect(stone.integrity).toBeLessThan(400);
    expect(stone.state).not.toBe('razed');
    for (const h of hitsOn(log, stone)) if (h.cause === 'melee') expect(h.damage).toBeGreaterThanOrEqual(SAP_STEP);
    expect(wood.state).toBe('razed');
    const hits = hitsOn(log, wood);
    expect(hits.length).toBeGreaterThan(10);
    expect(hits.some((h) => h.cause === 'torch' || h.cause === 'fire')).toBe(true);
    // Wood loses far more than stone in the same time.
    expect(400 - stone.integrity).toBeLessThan(200);
    // The squad at the stone wall went there and stands within torch range of it.
    let nearest = Infinity;
    for (const so of a.soldiers) nearest = Math.min(nearest, Math.abs(so.pos.z - 140));
    expect(nearest).toBeLessThan(8);
    expect(a.order.kind).toBe('attackBuilding');
    // Soldiers swung at the palisade (the swing clip) without a duel partner.
    const swung = b.soldiers.some((s) => s.actionStart > 0);
    expect(swung).toBe(true);
  });

  it('ranged squads shoot defenders near the structure, else hold; field guns batter it with round shot', () => {
    const world = flatWorld(33);
    const wall = piece(world, 1, 'wall', 120, 160, { integrity: 9000 });
    // Defenders just behind the wall (play-test round 8: archers stand off at 0.77 of their 44 m).
    const near = world.spawnSquad(1, 'en_billman', { x: 120, z: 165 }, Math.PI);
    const away = world.spawnSquad(1, 'en_billman', { x: 40, z: 110 }, Math.PI);
    for (const s of [near, away]) world.issue({ kind: 'setStance', squadIds: [s.id], stance: 'holdFire' });
    const archers = world.spawnSquad(0, 'en_longbowman', { x: 120, z: 40 }, 0);
    const gun = world.spawnSquad(0, 'en_saker', { x: 150, z: 90 }, 0);
    world.issue({ kind: 'attackBuilding', squadIds: [archers.id, gun.id], target: wall.id });
    const log = run(world, 60);
    // The archers walked into range of the wall and shot the defenders by it, not the squad away from it.
    expect(archers.anchor.z).toBeGreaterThan(80);
    expect(archers.target).toBe(near.id);
    const mine = new Set(archers.soldiers.map((s) => s.id));
    const struck = ofKind(log, 'impact').filter((i) => i.target !== -1 && ofKind(log, 'shot').some((s) => s.projectile === i.projectile && mine.has(s.shooter)));
    expect(struck.length).toBeGreaterThan(0);
    for (const i of struck) expect(world.squadOfSoldier(i.target)!.id).toBe(near.id);
    // The saker set up and struck the wall with round shot.
    const hits = hitsOn(log, wall);
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(h.cause).toBe('roundshot');
    // With the defenders gone the archers close in and throw torches at the wall (play-test round 2, TECH 33).
    for (const so of near.soldiers) killSoldier(world, combatStateOf(world), so, near, null, 'melee', so.pos.x, so.pos.z, 0.3);
    run(world, 2);
    const before = Math.abs(archers.anchor.z - wall.z);
    run(world, 20);
    expect(archers.target).toBe(-1);
    expect(archers.order.kind).toBe('attackBuilding');
    expect(Math.abs(archers.anchor.z - wall.z)).toBeLessThan(before);
  });

  it('a move order takes the squad off its structure', () => {
    const world = flatWorld(15);
    const wood = piece(world, 1, 'wall', 120, 140, { material: 'wood' });
    const sq = world.spawnSquad(0, 'en_huscarl', { x: 120, z: 110 }, 0);
    world.issue({ kind: 'attackBuilding', squadIds: [sq.id], target: wood.id });
    run(world, 2);
    expect(sq.targetBuilding).toBe(wood.id);
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: 60, z: 60 }, facing: null, frontage: null });
    run(world, 0.1);
    expect(sq.targetBuilding).toBe(-1);
    expect(sq.order.kind).toBe('move');
    // A squad attack order does too.
    const enemy = world.spawnSquad(1, 'en_billman', { x: 40, z: 40 }, 0);
    world.issue({ kind: 'attackBuilding', squadIds: [sq.id], target: wood.id });
    run(world, 0.1);
    expect(sq.targetBuilding).toBe(wood.id);
    world.issue({ kind: 'attack', squadIds: [sq.id], target: enemy.id });
    run(world, 0.1);
    expect(sq.targetBuilding).toBe(-1);
    expect(sq.order.kind).toBe('attack');
  });

  it('fire pot throwers burn a wooden palisade, and slingers kill with sling stones', () => {
    const world = flatWorld(16);
    const wood = piece(world, 1, 'wall', 120, 140, { material: 'wood', integrity: 300, era: 1 });
    const naff = world.spawnSquad(0, 'eg_naffatun', { x: 120, z: 100 }, 0);
    world.issue({ kind: 'attackBuilding', squadIds: [naff.id], target: wood.id });
    const log = run(world, 120, (l) => ofKind(l, 'buildingRazed').length > 0);
    expect(wood.state).toBe('razed');
    const hits = hitsOn(log, wood);
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(h.cause).toBe('firepot');

    const w2 = flatWorld(17);
    const slingers = w2.spawnSquad(0, 'en_briton_slinger', { x: 120, z: 60 }, 0);
    const target = w2.spawnSquad(1, 'jp_hoko_spear', { x: 120, z: 105 }, Math.PI);
    w2.issue({ kind: 'setStance', squadIds: [target.id], stance: 'standGround' });
    w2.issue({ kind: 'attack', squadIds: [slingers.id], target: target.id });
    const l2 = run(w2, 60);
    expect(ofKind(l2, 'shot').some((s) => s.weapon === 'sling')).toBe(true);
    expect([...ofKind(l2, 'death'), ...ofKind(l2, 'wound')].some((e) => e.cause === 'sling')).toBe(true);
    expect(alive(target)).toBeLessThan(16);
  });
});

describe('structures that shoot', () => {
  it('a tower and a Town Hall shoot enemies in range and not friends', () => {
    const world = flatWorld(18);
    const tower = piece(world, 1, 'tower', 120, 120, { weapon: 'arrows', height: 9 });
    const hall = townHall(world, 1, 40, 200, false);
    const friend = world.spawnSquad(1, 'en_billman', { x: 120, z: 95 }, 0);
    const enemy = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 160 }, Math.PI);
    const nearHall = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 40, z: 162 }, 0);
    const outOfRange = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 220, z: 30 }, 0);
    for (const s of [friend, enemy, nearHall, outOfRange]) world.issue({ kind: 'setStance', squadIds: [s.id], stance: 'holdFire' });
    let sawBuilding = false;
    const log: Logged[] = [];
    for (let t = 0; t < 40 * 20; t++) {
      run(world, 0.05, undefined, log);
      if (world.projectiles.some((p) => p.building === tower.id && p.shooter === -1)) sawBuilding = true;
    }
    const shots = ofKind(log, 'structureShot');
    expect(shots.some((s) => s.building === tower.id)).toBe(true);
    expect(shots.some((s) => s.building === hall.id)).toBe(true);
    expect(sawBuilding).toBe(true);
    // No 'shot' event for structure arrows (those are for squads).
    expect(ofKind(log, 'shot')).toHaveLength(0);
    const fromStructures = new Set(shots.map((s) => s.projectile));
    const struck = ofKind(log, 'impact').filter((i) => fromStructures.has(i.projectile) && i.target !== -1);
    expect(struck.length).toBeGreaterThan(0);
    const sqOf = (id: number) => world.squadOfSoldier(id)!.id;
    for (const i of struck) expect([enemy.id, nearHall.id]).toContain(sqOf(i.target));
    expect(struck.some((i) => sqOf(i.target) === enemy.id)).toBe(true);
    expect(struck.some((i) => sqOf(i.target) === nearHall.id)).toBe(true);
    expect(alive(friend)).toBe(friend.soldiers.length);
    expect(alive(outOfRange)).toBe(outOfRange.soldiers.length);
    // Never more than one shot per tick from one structure (a Town Hall burst too).
    const perTick = new Map<string, number>();
    for (const s of shots) perTick.set(`${s.building}:${s.tick}`, (perTick.get(`${s.building}:${s.tick}`) ?? 0) + 1);
    expect(Math.max(...perTick.values())).toBe(1);
    // Kills by structures credit no squad.
    expect(friend.kills).toBe(0);
  });

  it('an empty Town Hall shoots 1 arrow a volley at any level; the rush guard triples a capital Town Hall arrows', () => {
    const counts: number[] = [];
    for (const capital of [false, true]) {
      const world = flatWorld(19);
      const hall = townHall(world, 1, 120, 120, capital);
      expect(structureShots(world, hall)).toBe(capital ? 3 : 1);
      const target = world.spawnSquad(0, 'eg_fatimid_spear', { x: 120, z: 160 }, Math.PI);
      world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'holdFire' });
      const log = run(world, 24);
      counts.push(ofKind(log, 'structureShot').filter((s) => s.building === hall.id).length);
      // After the rush guard the capital shoots like any Town Hall; levels add no arrows (citizens do).
      world.time = CAPTURE.rushGuard + 1;
      expect(structureShots(world, hall)).toBe(1);
      world.getCity(hall.city)!.level = 3;
      expect(structureShots(world, hall)).toBe(1);
    }
    const ratio = counts[1]! / counts[0]!;
    expect(counts[0]).toBeGreaterThan(4);
    expect(ratio).toBeGreaterThan(2.4);
    expect(ratio).toBeLessThan(3.6);
  });

  it('sites and concealed forts do not shoot', () => {
    const world = flatWorld(20);
    const tower = piece(world, 1, 'tower', 120, 120);
    tower.state = 'site';
    const hall = townHall(world, 1, 60, 60, false);
    hall.concealed = true;
    world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 160 }, Math.PI);
    world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 100 }, Math.PI);
    const log = run(world, 20);
    expect(ofKind(log, 'structureShot')).toHaveLength(0);
  });

  it('only towers shoot by default on a wall line, and batteries cannot reach the besiegers behind the front', () => {
    const world = flatWorld(21);
    const tower = piece(world, 1, 'tower', 120, 30, { weapon: 'cannon', height: 8 });
    const wall = piece(world, 1, 'wall', 110, 30);
    const gate = piece(world, 1, 'gate', 130, 30);
    expect(structureShots(world, wall)).toBe(0);
    expect(structureShots(world, gate)).toBe(0);
    expect(structureWeapon(tower).range).toBe(44);
    expect(structureWeapon(tower).range).toBeLessThan(RANGED.bombard.range);
    const target = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 100 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'holdFire' });
    expect(ofKind(run(world, 22), 'structureShot')).toHaveLength(0);
    const front = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 56 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [front.id], stance: 'holdFire' });
    const log = run(world, 30);
    const shots = ofKind(log, 'structureShot');
    expect(shots).toHaveLength(2);
    for (const s of shots) {
      expect(s.building).toBe(tower.id);
      expect(s.weapon).toBe('cannon');
    }
    expect(ofKind(log, 'canister')).toHaveLength(0);
    expect(ofKind(log, 'bounce')).toHaveLength(0);
    const ids = new Set(shots.map((s) => s.projectile));
    expect(ofKind(log, 'impact').some((i) => ids.has(i.projectile) && i.projectileKind === 'roundshot')).toBe(true);
    expect(alive(target)).toBe(target.soldiers.length);
  });
});

describe('ladders', () => {
  it('a raised ladder opens the wall piece to its owner only and closes it when the crew dies', () => {
    const world = flatWorld(22);
    const wall = piece(world, 1, 'wall', 120, 130, { w: 10, d: 3 });
    const cells = cellsOf(world, wall);
    expect(openFor(world, cells, 0)).toBe(false);
    expect(openFor(world, cells, 1)).toBe(false);
    const crew = world.spawnSquad(0, 'eg_ladder_crew', { x: 120, z: 105 }, 0);
    world.issue({ kind: 'attackBuilding', squadIds: [crew.id], target: wall.id });
    run(world, 2);
    expect(crew.gun!.deployed).toBe(false);
    const log = run(world, 90, () => crew.gun!.deployed);
    expect(crew.gun!.deployed).toBe(true);
    const raisedAt = log[log.length - 1]?.time ?? world.time;
    // The crew must run into contact and still needs five seconds to raise the ladder.
    expect(raisedAt).toBeGreaterThan(9);
    expect(raisedAt).toBeLessThan(12);
    // The ladder faces the wall.
    expect(Math.abs(Math.cos(crew.gun!.facing))).toBeGreaterThan(0.9);
    expect(openFor(world, cells, 0)).toBe(true);
    expect(openFor(world, cells, 1)).toBe(false);
    world.map.nav.heavy = true;
    expect(openFor(world, cells, 0)).toBe(false);
    world.map.nav.heavy = false;
    expect(ladderExit(world, wall, 0)!.z).toBeGreaterThan(135);
    expect(ladderExit(world, wall, 1)).toBeNull();
    // Owner 0 can now plan a path over the wall; owner 1 cannot use it.
    const nav = world.map.nav;
    nav.mover = 0;
    const over = nav.findPath({ x: 120, z: 110 }, { x: 120, z: 150 })!;
    nav.mover = -1;
    expect(over[over.length - 1]!.z).toBeGreaterThan(148);
    expect(over.length).toBeLessThanOrEqual(2);
    // Infantry of the ladder owner walk over the wall (their anchor crosses it between its ends).
    const climbers = world.spawnSquad(0, 'eg_khopesh', { x: 112, z: 100 }, 0);
    world.issue({ kind: 'setStance', squadIds: [climbers.id], stance: 'holdFire' });
    world.issue({ kind: 'move', squadIds: [climbers.id], target: { x: 118, z: 160 }, facing: null, frontage: null });
    let crossX = Number.NaN;
    for (let t = 0; t < 60 * 20 && climbers.anchor.z < 155; t++) {
      world.step();
      if (crossX !== crossX && climbers.anchor.z > 130) crossX = climbers.anchor.x;
    }
    expect(climbers.anchor.z).toBeGreaterThan(150);
    expect(crossX).toBeGreaterThan(115);
    expect(crossX).toBeLessThan(125);
    // The crew dies: the ladder falls and the wall blocks everyone again.
    const cs = combatStateOf(world);
    for (const so of crew.soldiers) killSoldier(world, cs, so, crew, null, 'melee', so.pos.x, so.pos.z - 1, 0.3);
    run(world, 0.1);
    expect(openFor(world, cells, 0)).toBe(false);
    expect(openFor(world, cells, 1)).toBe(false);
    expect(nav.gateOwner(cells[0]!)).toBe(-1);
    expect(nav.hasDitches).toBe(false);
    expect(ladderExit(world, wall, 0)).toBeNull();
  });

  it('a ladder falls when its crew is ordered away', () => {
    const world = flatWorld(23);
    const wall = piece(world, 1, 'wall', 120, 130, { w: 10, d: 3 });
    const cells = cellsOf(world, wall);
    const crew = world.spawnSquad(0, 'eg_ladder_crew', { x: 120, z: 105 }, 0);
    world.issue({ kind: 'attackBuilding', squadIds: [crew.id], target: wall.id });
    run(world, 90, () => crew.gun!.deployed);
    expect(openFor(world, cells, 0)).toBe(true);
    world.issue({ kind: 'move', squadIds: [crew.id], target: { x: 60, z: 60 }, facing: null, frontage: null });
    run(world, 0.2);
    expect(crew.gun!.deployed).toBe(false);
    expect(openFor(world, cells, 0)).toBe(false);
  });
});

describe('gates on paths', () => {
  /** A wall right across the map at z = 120 with one gate of player 1 at x = 120. */
  function gatedMap(seed: number): { world: World; gate: Building } {
    const world = flatWorld(seed);
    const nav = world.map.nav;
    const gate = piece(world, 1, 'gate', 120, 121, { w: 6, d: 4 });
    const gateCells = new Set(cellsOf(world, gate));
    for (let cx = 0; cx < nav.cols; cx++) {
      for (const cz of [59, 60]) if (!gateCells.has(nav.index(cx, cz))) nav.setCell(cx, cz, 0);
    }
    return { world, gate };
  }

  it('a squad path through an enemy gate is refused while an own squad passes', () => {
    const { world } = gatedMap(24);
    const mine = world.spawnSquad(1, 'en_billman', { x: 110, z: 90 }, 0);
    const theirs = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 180, z: 90 }, 0);
    // Neither side goes looking for a fight: this is about paths.
    world.issue({ kind: 'setStance', squadIds: [mine.id, theirs.id], stance: 'holdFire' });
    world.issue({ kind: 'move', squadIds: [mine.id], target: { x: 110, z: 160 }, facing: null, frontage: null });
    world.issue({ kind: 'move', squadIds: [theirs.id], target: { x: 180, z: 160 }, facing: null, frontage: null });
    let crossed = false;
    for (let t = 0; t < 90 * 20; t++) {
      world.step();
      for (const so of theirs.soldiers) if (so.alive && so.pos.z > 123) crossed = true;
    }
    expect(crossed).toBe(false);
    expect(mine.anchor.z).toBeGreaterThan(150);
  });

  it('an attack approach does not path through an enemy gate', () => {
    const { world } = gatedMap(25);
    const target = world.spawnSquad(1, 'en_billman', { x: 140, z: 160 }, 0);
    world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'standGround' });
    const attacker = world.spawnSquad(0, 'jp_samurai', { x: 100, z: 80 }, 0);
    world.issue({ kind: 'attack', squadIds: [attacker.id], target: target.id });
    let crossed = false;
    for (let t = 0; t < 60 * 20; t++) {
      world.step();
      for (const so of attacker.soldiers) if (so.alive && so.pos.z > 123) crossed = true;
    }
    expect(crossed).toBe(false);
    expect(ofKind(run(world, 0.05), 'swing')).toHaveLength(0);
  });
});

describe('milestone 4 units', () => {
  it('chariots charge like cavalry and are stopped by braced pikes', () => {
    const world = flatWorld(32);
    const pikes = world.spawnSquad(1, 'en_pikeman', { x: 120, z: 120 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [pikes.id], stance: 'standGround' });
    const chariots = world.spawnSquad(0, 'eg_heavy_chariot', { x: 120, z: 70 }, 0);
    world.issue({ kind: 'attack', squadIds: [chariots.id], target: pikes.id });
    const log = run(world, 30, (l) => ofKind(l, 'chargeImpact').length > 0 && l[l.length - 1]!.time > ofKind(l, 'chargeImpact').length);
    const impacts = ofKind(log, 'chargeImpact').filter((e) => e.squad === chariots.id);
    expect(impacts.length).toBeGreaterThan(0);
    expect(impacts[0]!.braced).toBe(true);
    const hurt = [...ofKind(log, 'death'), ...ofKind(log, 'knockdown')].filter((e) => e.squad === chariots.id);
    expect(hurt.length).toBeGreaterThan(0);
  });

  // Split by nation so each roster has its own time budget. Preserve each unit's original seed.
  // Generals never attack alone (play-test round 2, TECH 33): they are left out here.
  const units = UNIT_TYPES.filter((u) => u.role === 'military' && u.age <= 4 && u.special !== 'general');
  it.each([...new Set(units.map(u => u.nation))])('%s: every Ancient to Gunpowder military unit fights with the combat and siege systems', nation => {
    expect(units.length).toBeGreaterThan(60);
    units.forEach((u, idx) => {
      if (u.nation !== nation) return;
      const world = flatWorld(100 + idx);
      const sq = world.spawnSquad(0, u.id, { x: 120, z: 80 }, 0);
      const probe = { swings: 0, shots: 0, hits: 0 };
      let log: Logged[];
      if (u.gun === 'ram' || u.gun === 'ladder' || stonesOnly(sq)) {
        const wall = piece(world, 1, u.gun === 'ram' ? 'gate' : 'wall', 120, u.gun === null || stonesOnly(sq) ? 150 : 100, { integrity: 5000 });
        world.issue({ kind: 'attackBuilding', squadIds: [sq.id], target: wall.id });
        log = run(world, 50);
        probe.hits = hitsOn(log, wall).length;
        if (u.gun === 'ladder') probe.hits += sq.gun!.deployed ? 1 : 0;
      } else {
        const range = u.ranged !== null ? RANGED[u.ranged].range : 40;
        const target = world.spawnSquad(1, 'jp_yari_ashigaru', { x: 120, z: 80 + Math.min(30, range * 0.8) }, Math.PI);
        world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'standGround' });
        world.issue({ kind: 'attack', squadIds: [sq.id], target: target.id });
        log = run(world, 50);
      }
      const mine = new Set(sq.soldiers.map((s) => s.id));
      probe.swings = ofKind(log, 'swing').filter((s) => mine.has(s.attacker)).length;
      probe.shots = ofKind(log, 'shot').filter((s) => s.squad === sq.id).length + ofKind(log, 'canister').filter((s) => s.squad === sq.id).length;
      const charged = ofKind(log, 'chargeImpact').filter((c) => c.squad === sq.id).length;
      const acted = probe.swings + probe.shots + probe.hits + charged;
      if (acted === 0) throw new Error(`${u.id} did not fight`);
      for (const so of sq.soldiers) {
        expect(Number.isFinite(so.pos.x) && Number.isFinite(so.pos.z)).toBe(true);
      }
    });
  }, 30000);
});

describe('siege determinism', () => {
  function scenario(seed: number): string {
    const world = flatWorld(seed);
    const gate = piece(world, 1, 'gate', 120, 130, { integrity: 600 });
    piece(world, 1, 'wall', 112, 130, { w: 10 });
    piece(world, 1, 'wall', 128, 130, { w: 10 });
    piece(world, 1, 'tower', 105, 133, { weapon: 'arrows' });
    townHall(world, 1, 120, 170, true);
    const ram = world.spawnSquad(0, 'en_ram', { x: 121, z: 95 }, 0);
    const archers = world.spawnSquad(0, 'en_longbowman', { x: 100, z: 80 }, 0);
    const treb = world.spawnSquad(0, 'en_trebuchet', { x: 140, z: 30 }, 0);
    const def = world.spawnSquad(1, 'en_billman', { x: 120, z: 140 }, Math.PI);
    world.issue({ kind: 'attackBuilding', squadIds: [ram.id, archers.id, treb.id], target: gate.id });
    world.issue({ kind: 'setStance', squadIds: [def.id], stance: 'standGround' });
    const log = run(world, 120);
    const parts = log.map((l) => {
      const e = l.e as unknown as Record<string, unknown>;
      return `${l.e.kind}:${String(e.building ?? e.soldier ?? e.projectile ?? '')}:${l.e.tick}`;
    });
    return `${parts.join('|')}#${gate.integrity}#${world.squads.map((s) => `${s.anchor.x.toFixed(4)},${s.anchor.z.toFixed(4)}`).join(';')}`;
  }

  it('the same seed gives the same siege', () => {
    const a = scenario(26);
    const b = scenario(26);
    expect(a.length).toBeGreaterThan(100);
    expect(a).toBe(b);
  });
});

describe('siege at a real Fortify ring', () => {
  /** Player 1's city at (200, 220) inside a finished Tight ring whose towers and Town Hall do not shoot. */
  function ringed(seed: number): { world: World; city: City; pieces: Building[] } {
    const world = makeWorld(flat(400), seed);
    const city = addCity(world, 1, 200, 220, 0, false);
    addBuilding(world, 'barracks', 1, city.id, 218, 216);
    addBuilding(world, 'market', 1, city.id, 184, 214);
    addBuilding(world, 'library', 1, city.id, 202, 200);
    city.farmSlots = planFarmSlots(world, city);
    rich(world, 1);
    world.player(1).age = 2;
    applyFortCommand(world, { kind: 'fortify', player: 1, city: city.id, layout: 'tight' });
    const pieces = world.buildings.filter((b) => b.city === city.id && (b.type === 'wall' || b.type === 'gate' || b.type === 'tower'));
    for (const b of pieces) {
      b.state = b.type === 'tower' ? 'site' : 'done';
      b.integrity = b.maxIntegrity;
    }
    world.getBuilding(city.townHall)!.state = 'site';
    run(world, 0.2);
    return { world, city, pieces };
  }

  /** Every nav cell's obstacle count, gate owner and speed. */
  function navState(world: World): string {
    const nav = world.map.nav;
    const obs = (nav as unknown as { obstacles: Uint8Array | null }).obstacles;
    const out: number[] = [];
    for (let i = 0; i < nav.cols * nav.rows; i++) out.push(obs !== null ? obs[i]! : 0, nav.gateOwner(i), nav.passSpeed(i));
    return out.join(',');
  }

  it('a ladder against a Fortify wall opens it to its owner, and the grid is exactly as before when it falls', () => {
    const { world, pieces } = ringed(41);
    const wall = pieces.filter((b) => b.type === 'wall').sort((a, b) => a.z - b.z)[0]!;
    const before = navState(world);
    const crew = world.spawnSquad(0, 'eg_ladder_crew', { x: wall.x, z: wall.z - 25 }, 0);
    world.issue({ kind: 'attackBuilding', squadIds: [crew.id], target: wall.id });
    run(world, 1);
    run(world, 90, () => crew.gun!.deployed);
    expect(crew.gun!.deployed).toBe(true);
    const nav = world.map.nav;
    // From outside the north wall to just inside it (the Library stands 6 m in).
    const from = { x: wall.x, z: wall.z - 10 };
    const to = { x: wall.x, z: wall.z + 5 };
    nav.mover = 0;
    const over = nav.findPath(from, to)!;
    nav.mover = -1;
    expect(over).toHaveLength(1);
    // The crew dies: the ladder falls and every cell is back as it was.
    const cs = combatStateOf(world);
    for (const so of crew.soldiers) killSoldier(world, cs, so, crew, null, 'melee', so.pos.x, so.pos.z - 1, 0.3);
    run(world, 0.1);
    expect(navState(world) === before).toBe(true);
  });

  it('a wall razed under a standing ladder leaves no nav cell count broken', () => {
    const { world, pieces } = ringed(42);
    const wall = pieces.filter((b) => b.type === 'wall').sort((a, b) => a.z - b.z)[0]!;
    const crew = world.spawnSquad(0, 'eg_ladder_crew', { x: wall.x, z: wall.z - 25 }, 0);
    world.issue({ kind: 'attackBuilding', squadIds: [crew.id], target: wall.id });
    run(world, 1);
    run(world, 90, () => crew.gun!.deployed);
    expect(crew.gun!.deployed).toBe(true);
    const ram = world.spawnSquad(0, 'en_ram', { x: wall.x + 2, z: wall.z - 20 }, 0);
    wall.integrity = 1;
    world.issue({ kind: 'attackBuilding', squadIds: [ram.id], target: wall.id });
    run(world, 60, (l) => ofKind(l, 'buildingRazed').length > 0);
    expect(wall.state).toBe('razed');
    run(world, 0.2);
    expect(crew.gun!.deployed).toBe(false);
    const nav = world.map.nav;
    const obs = (nav as unknown as { obstacles: Uint8Array }).obstacles;
    // No count wrapped below zero, and the razed piece's own cells (not under a neighbouring piece's
    // footprint or seal) are open to everyone.
    expect(obs.every((c) => c < 50)).toBe(true);
    const shared = new Set<number>();
    for (const b of pieces) {
      if (b === wall || b.state === 'razed') continue;
      for (const c of cellsOf(world, b)) shared.add(c);
      for (const c of fortsOf(world).pieces.get(b.id)?.seal ?? []) shared.add(c);
    }
    const cells = cellsOf(world, wall).filter((c) => !shared.has(c));
    expect(cells.length).toBeGreaterThan(0);
    expect(openFor(world, cells, 0)).toBe(true);
    expect(openFor(world, cells, 1)).toBe(true);
  });

  it('an army sent at a walled Town Hall spreads its path searches over ticks and does not search again for nothing', () => {
    const { world, city } = ringed(43);
    const hall = world.getBuilding(city.townHall)!;
    const nav = world.map.nav;
    const plain = nav.findPath.bind(nav);
    let tickNodes = 0;
    let worst = 0;
    let searches = 0;
    nav.findPath = (a, b) => {
      const p = plain(a, b);
      tickNodes += nav.lastExpanded;
      searches++;
      return p;
    };
    const army: Squad[] = [];
    for (let i = 0; i < 8; i++) army.push(world.spawnSquad(0, 'en_billman', { x: 60 + i * 15, z: 60 }, 0));
    // One more squad attacks a defender inside the ring (an approach that cannot get there).
    const spot = { x: 0, z: 0 };
    nav.mover = 1;
    expect(nav.nearestWalkableInto(hall.x, hall.z, 20, spot)).toBe(true);
    nav.mover = 0;
    const way = plain({ x: 320, z: 220 }, spot)!;
    nav.mover = -1;
    const last = way[way.length - 1]!;
    expect(Math.hypot(last.x - spot.x, last.z - spot.z)).toBeGreaterThan(5);
    const inside = world.spawnSquad(1, 'en_billman', spot, 0);
    world.issue({ kind: 'setStance', squadIds: [inside.id], stance: 'holdFire' });
    const chaser = world.spawnSquad(0, 'jp_samurai', { x: 320, z: 220 }, 0);
    world.issue({ kind: 'attackBuilding', squadIds: army.map((s) => s.id), target: hall.id });
    world.issue({ kind: 'attack', squadIds: [chaser.id], target: inside.id });
    for (let t = 0; t < 60 * 20; t++) {
      tickNodes = 0;
      world.step();
      worst = Math.max(worst, tickNodes);
    }
    // At most one search past the budget in a tick.
    expect(worst).toBeLessThanOrEqual(SEARCH_BUDGET + NODE_LIMIT);
    for (const sq of army) expect(sq.order.kind).toBe('attackBuilding');
    // Everyone stands at the closest point it can reach; with the grid unchanged nobody searches again.
    const version = nav.version;
    searches = 0;
    run(world, 20);
    expect(nav.version).toBe(version);
    expect(searches).toBe(0);
    nav.findPath = plain;
  });
});

describe('structure material and fire details', () => {
  it('standalone forts count as stone whatever fort info they carry', () => {
    const world = flatWorld(44);
    const stone = piece(world, 1, 'wall', 60, 60, { material: 'stone' });
    const fort = addBuilding(world, 'border_fort', 1, -1, 150, 150);
    fort.fort = { ring: 0, layout: 'tight', era: 1, material: 'wood', buildTime: 100, paid: {}, weapon: null, height: 9 };
    for (const cause of ['firepot', 'bolt', 'stone', 'roundshot'] as const) {
      expect(structureFactor(fort, cause)).toBe(structureFactor(stone, cause));
    }
    expect(structureFactor(fort, 'ram')).toBe(structureFactor(stone, 'ram'));
    expect(structureFactor(fort, 'melee')).toBe(0);
  });

  it('a tower does not fix its fire on a long line whose men are all out of range', () => {
    const world = flatWorld(45);
    const tower = piece(world, 1, 'tower', 120, 40, { weapon: 'arrows', height: 9 });
    const range = RANGED.tower_bow.range;
    // A wide single rank broadside at the edge of range: its edge is in range, none of its men is.
    const line = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 40 + range + 2 }, Math.PI);
    world.issue({ kind: 'move', squadIds: [line.id], target: { x: 120, z: 40 + range + 2 }, facing: Math.PI, frontage: 40 });
    world.issue({ kind: 'setStance', squadIds: [line.id], stance: 'holdFire' });
    run(world, 6);
    // Then a compact block a little further by its edge, with men in range.
    const block = world.spawnSquad(0, 'en_billman', { x: 120 + (range - 1) * Math.SQRT1_2, z: 40 + (range - 1) * Math.SQRT1_2 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [block.id], stance: 'holdFire' });
    run(world, 0.5);
    const near = (sq: Squad) => Math.min(...sq.soldiers.map((so) => Math.hypot(so.pos.x - tower.x, so.pos.z - tower.z)));
    const sc = (sq: Squad) => combatStateOf(world).scs[world.squads.indexOf(sq)]!;
    const gap = (sq: Squad) => Math.hypot(sc(sq).cx - tower.x, sc(sq).cz - tower.z) - sc(sq).radius;
    // The set-up holds: the line is nearer by its edge, but only the block has men in range.
    expect(near(line)).toBeGreaterThan(range);
    expect(gap(line)).toBeLessThan(gap(block));
    expect(gap(line)).toBeLessThan(range);
    expect(near(block)).toBeLessThan(range);
    const log = run(world, 20);
    const shots = ofKind(log, 'structureShot').filter((s) => s.building === tower.id);
    expect(shots.length).toBeGreaterThan(5);
  });
});
