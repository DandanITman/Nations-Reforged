// Castle ditch and moat (docs/TECH.md section 33.x, play-test round 3): Dig ditch plans a trench about
// 6 m outside a city's wall ring with a causeway before each gate and refuses with a reason; finished
// pieces slow foot (who still cross) and close to cavalry and rams (who go round by a causeway); foot fill
// a piece open while torches do nothing to it and engines and riders are not sent; a ditch near water
// floods into a moat from the Medieval age that stops foot too; and the AI digs one round its walls.

import { describe, expect, it, vi } from 'vitest';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { Rng } from '../../src/core/rng';
import { DITCH } from '../../src/data/forts';
import { newBlackboard } from '../../src/sim/ai/blackboard';
import { AiEconomy } from '../../src/sim/ai/economy';
import { planFarmSlots } from '../../src/sim/cities';
import { buildingFire } from '../../src/sim/combat/torches';
import { applyFortCommand, cityInside, ditchFlooded, ditchOffer, insideAt, moatOffer, planDitch } from '../../src/sim/forts';
import type { MapData } from '../../src/sim/map/types';
import type { Building, City, SimEvent, Squad } from '../../src/sim/types';
import { SIM_DT, type World } from '../../src/sim/World';
import { addBuilding, addCity, flat, makeWorld, ofKind, rich, shapedMap } from './fortsHelpers';

// Towers and Town Halls do not shoot here: crews and soldiers walk the ditch unhurt.
vi.mock('../../src/sim/combat/structureFire', async (orig) => ({ ...(await orig<object>()), stepStructureFire: () => undefined }));

const PIECES = new Set(['wall', 'gate', 'tower']);
const CX = 200;
const CZ = 200;

/** Player 1's city at (200, 200) inside a finished Tight ring (player 0's city far away). */
function walled(map: MapData = flat(400)): { world: World; city: City; pieces: Building[] } {
  const world = makeWorld(map);
  addCity(world, 0, 60, 330);
  const city = addCity(world, 1, CX, CZ, 0, false);
  addBuilding(world, 'barracks', 1, city.id, CX + 18, CZ - 4);
  addBuilding(world, 'market', 1, city.id, CX - 16, CZ - 6);
  city.farmSlots = planFarmSlots(world, city);
  city.level = 5;
  rich(world, 1);
  applyFortCommand(world, { kind: 'fortify', player: 1, city: city.id, layout: 'tight' });
  const pieces = world.buildings.filter((b) => b.city === city.id && PIECES.has(b.type));
  expect(pieces.length).toBeGreaterThan(0);
  for (const b of pieces) {
    b.state = 'done';
    b.progress = b.fort!.buildTime;
    b.integrity = b.maxIntegrity;
  }
  world.step();
  return { world, city, pieces };
}

const ditches = (world: World, city: City): Building[] => world.buildings.filter((b) => b.type === 'ditch' && b.city === city.id);

/** Dig the city's ditch and finish every piece at once. */
function dug(world: World, city: City): Building[] {
  applyFortCommand(world, { kind: 'digDitch', player: 1, city: city.id });
  const list = ditches(world, city);
  expect(list.length).toBeGreaterThan(0);
  for (const b of list) {
    b.state = 'done';
    b.progress = b.fort!.buildTime;
    b.integrity = b.maxIntegrity;
  }
  world.step();
  return list;
}

/** Distance from (x, z) to a building's footprint rect. */
function rectDist(b: Building, x: number, z: number): number {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const dx = x - b.x;
  const dz = z - b.z;
  const ox = Math.max(0, Math.abs(dx * c - dz * s) - b.w / 2);
  const oz = Math.max(0, Math.abs(dx * s + dz * c) - b.d / 2);
  return Math.hypot(ox, oz);
}

/** The west wall piece nearest the ring's middle row, and points 22 m out (beyond the ditch) and 3 m out (inside it). */
function westSide(pieces: Building[]): { wall: Building; far: { x: number; z: number }; near: { x: number; z: number } } {
  const walls = pieces.filter((b) => b.type === 'wall' && Math.sin(b.rot) < -0.9);
  walls.sort((a, b) => Math.abs(a.z - CZ) - Math.abs(b.z - CZ) || a.id - b.id);
  const wall = walls[0]!;
  const nx = Math.sin(wall.rot);
  const nz = Math.cos(wall.rot);
  const at = (out: number): { x: number; z: number } => ({ x: wall.x + nx * (wall.d / 2 + out), z: wall.z + nz * (wall.d / 2 + out) });
  return { wall, far: at(22), near: at(3) };
}

/** Points every 0.5 m along a path from `from`. */
function samples(from: { x: number; z: number }, path: readonly { x: number; z: number }[]): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  let a = from;
  for (const b of path) {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5));
    for (let k = 0; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
    a = b;
  }
  return out;
}

const pathLength = (from: { x: number; z: number }, path: readonly { x: number; z: number }[]): number => {
  let l = 0;
  let a = from;
  for (const b of path) {
    l += Math.hypot(b.x - a.x, b.z - a.z);
    a = b;
  }
  return l;
};

function ditchAt(world: World, x: number, z: number): boolean {
  const nav = world.map.nav;
  return nav.hasDitch(nav.index(nav.cellX(x), nav.cellZ(z)));
}

/** A path for player 0 as foot (heavy false) or as a heavy mover. */
function pathFor(world: World, heavy: boolean, from: { x: number; z: number }, to: { x: number; z: number }): { x: number; z: number }[] {
  const nav = world.map.nav;
  nav.mover = 0;
  nav.heavy = heavy;
  const p = nav.findPath(from, to);
  nav.mover = -1;
  nav.heavy = false;
  expect(p).not.toBeNull();
  return p!;
}

function run(world: World, seconds: number, each?: () => void): SimEvent[] {
  const log: SimEvent[] = [];
  let seq = world.events.lastSeq;
  for (let t = 0; t < Math.round(seconds / SIM_DT); t++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => log.push(e));
    each?.();
  }
  return log;
}

describe('planning a ditch', () => {
  it('rings the walls about 6 m out, outside the ring, with an 8 m causeway before each gate', () => {
    const { world, city, pieces } = walled();
    const plan = planDitch(world, city);
    expect(plan.problem).toBeNull();
    expect(plan.pieces.length).toBeGreaterThan(8);
    const nav = world.map.nav;
    const inside = cityInside(world, city)!;
    const gates = pieces.filter((b) => b.type === 'gate');
    expect(gates.length).toBeGreaterThan(0);
    for (const d of plan.pieces) {
      expect(d.w).toBeLessThanOrEqual(DITCH.maxPiece + nav.cell + 1e-6);
      for (const i of d.cells) {
        const x = ((i % nav.cols) + 0.5) * nav.cell;
        const z = (Math.floor(i / nav.cols) + 0.5) * nav.cell;
        const near = Math.min(...pieces.map((b) => rectDist(b, x, z)));
        expect(near).toBeGreaterThan(DITCH.gap);
        expect(near).toBeLessThanOrEqual(DITCH.gap + DITCH.width);
        expect(insideAt(inside, x, z)).toBe(false);
        // No dug cell in front of a gate: the causeway.
        for (const g of gates) {
          const u = (x - g.x) * Math.cos(g.rot) - (z - g.z) * Math.sin(g.rot);
          const v = (x - g.x) * Math.sin(g.rot) + (z - g.z) * Math.cos(g.rot);
          expect(Math.abs(u) < DITCH.causeway / 2 && v > 0 && v < 14).toBe(false);
        }
      }
    }
    // Price: Wealth per meter; build time per meter.
    expect(plan.cost.wealth).toBe(Math.round(plan.length * DITCH.costPerMeter.wealth!));
    expect(plan.buildTime).toBeCloseTo(plan.length * DITCH.buildPerMeter, 6);
    expect(plan.length).toBeGreaterThan(150);
  });

  it('digDitch pays and places the pieces as sites; the offer then goes away', () => {
    const { world, city } = walled();
    const offer = ditchOffer(world, city.id)!;
    expect(offer.problem).toBeNull();
    const before = world.player(1).resources.wealth;
    const log = run(world, 0);
    void log;
    applyFortCommand(world, { kind: 'digDitch', player: 1, city: city.id });
    const list = ditches(world, city);
    expect(list.length).toBe(offer.pieces);
    expect(list.every((b) => b.state === 'site' && b.fort !== null && b.fort.buildTime > 0)).toBe(true);
    expect(before - world.player(1).resources.wealth).toBeCloseTo(offer.cost.wealth!, 6);
    expect(ditchOffer(world, city.id)).toBeNull();
    // A site does nothing to the nav grid.
    const nav = world.map.nav;
    expect(nav.hasDitches).toBe(false);
  });

  it('refuses with a reason: no walls, a ditch already, no wealth, ground that cannot be dug', () => {
    const reasons = (world: World): string[] => ofKind(run(world, SIM_DT), 'refused').filter((e) => e.owner === 1).map((e) => e.reason);
    // No walls.
    const bare = makeWorld(flat(400));
    addCity(bare, 0, 60, 330);
    const c0 = addCity(bare, 1, CX, CZ);
    rich(bare, 1);
    expect(planDitch(bare, c0).problem).toBe('Needs walls first');
    expect(ditchOffer(bare, c0.id)).toBeNull();
    bare.issue({ kind: 'digDitch', player: 1, city: c0.id });
    expect(reasons(bare)).toEqual(['Needs walls first']);
    // A ditch already.
    const a = walled();
    a.world.issue({ kind: 'digDitch', player: 1, city: a.city.id });
    a.world.issue({ kind: 'digDitch', player: 1, city: a.city.id });
    expect(reasons(a.world)).toEqual(['The city has a ditch']);
    // No wealth.
    const b = walled();
    b.world.player(1).resources.wealth = 10;
    expect(ditchOffer(b.world, b.city.id)!.problem).toBe('Not enough Wealth');
    b.world.issue({ kind: 'digDitch', player: 1, city: b.city.id });
    expect(reasons(b.world)).toEqual(['Not enough Wealth']);
    expect(ditches(b.world, b.city)).toHaveLength(0);
    // Water all round the walls.
    const c = walled();
    const map = c.world.map;
    const inside = cityInside(c.world, c.city)!;
    for (let iz = 0; iz < map.hd; iz++) {
      for (let ix = 0; ix < map.hw; ix++) {
        const x = ix * map.heightRes;
        const z = iz * map.heightRes;
        if (insideAt(inside, x, z) || Math.min(...c.pieces.map((p) => rectDist(p, x, z))) < 3) continue;
        map.heights[iz * map.hw + ix] = 0;
      }
    }
    expect(planDitch(c.world, c.city).problem).toBe('The ground here cannot be dug');
  });
});

describe('crossing a ditch', () => {
  it('foot cross it slowly; cavalry and rams cannot and path round by a causeway', () => {
    const { world, city, pieces } = walled();
    dug(world, city);
    const nav = world.map.nav;
    const { far, near } = westSide(pieces);
    // A dry ditch slows its cells to footSpeed.
    let cell = -1;
    for (const b of ditches(world, city)) if (nav.hasDitch(nav.index(nav.cellX(b.x), nav.cellZ(b.z)))) cell = b.id;
    const one = world.getBuilding(cell)!;
    expect(nav.speedFactorAt(one.x, one.z)).toBeCloseTo(DITCH.footSpeed, 2);
    // Foot: straight across (the causeway is far): the path steps into ditch cells.
    const foot = pathFor(world, false, far, near);
    const direct = Math.hypot(far.x - near.x, far.z - near.z);
    expect(pathLength(far, foot)).toBeLessThan(direct + 6);
    expect(samples(far, foot).some((p) => ditchAt(world, p.x, p.z))).toBe(true);
    // Heavy: round by a causeway, never on a ditch cell.
    const heavy = pathFor(world, true, far, near);
    const end = heavy[heavy.length - 1]!;
    expect(Math.hypot(end.x - near.x, end.z - near.z)).toBeLessThan(2);
    expect(samples(far, heavy).some((p) => ditchAt(world, p.x, p.z))).toBe(false);
    expect(pathLength(far, heavy)).toBeGreaterThan(direct + 20);
    const gates = pieces.filter((b) => b.type === 'gate');
    const byCauseway = samples(far, heavy).some((p) => gates.some((g) => Math.hypot(p.x - g.x, p.z - g.z) < 14));
    expect(byCauseway).toBe(true);
  });

  it('a spear squad walks across slowly; a cavalry squad goes round and never treads in it', () => {
    const { world, city, pieces } = walled();
    dug(world, city);
    const { far, near } = westSide(pieces);
    const spears = world.spawnSquad(0, 'jp_yari_ashigaru', { x: far.x, z: far.z }, -Math.PI / 2);
    let slowest = Infinity;
    let inDitch = 0;
    world.issue({ kind: 'move', squadIds: [spears.id], target: near, facing: null, frontage: null });
    run(world, 30, () => {
      for (const so of spears.soldiers) {
        if (!so.alive || !ditchAt(world, so.pos.x, so.pos.z) || so.speed < 0.5) continue;
        inDitch++;
        slowest = Math.min(slowest, so.speed);
      }
    });
    expect(inDitch).toBeGreaterThan(0);
    // Running men in the ditch go at about footSpeed of their run speed.
    expect(slowest).toBeLessThan(spears.type.runSpeed * (DITCH.footSpeed + 0.1));
    expect(Math.hypot(spears.anchor.x - near.x, spears.anchor.z - near.z)).toBeLessThan(4);

    const w2 = walled();
    dug(w2.world, w2.city);
    const side = westSide(w2.pieces);
    const riders = w2.world.spawnSquad(0, 'jp_mounted_samurai', { x: side.far.x, z: side.far.z }, -Math.PI / 2);
    w2.world.issue({ kind: 'move', squadIds: [riders.id], target: side.near, facing: null, frontage: null });
    let trod = 0;
    run(w2.world, 60, () => {
      if (ditchAt(w2.world, riders.anchor.x, riders.anchor.z)) trod++;
      for (const so of riders.soldiers) if (so.alive && ditchAt(w2.world, so.pos.x, so.pos.z)) trod++;
    });
    expect(trod).toBe(0);
    expect(Math.hypot(riders.anchor.x - side.near.x, riders.anchor.z - side.near.z)).toBeLessThan(6);

    // A path planned as foot (an army route, say) across the ditch: movement plans it again round.
    const w3 = walled();
    dug(w3.world, w3.city);
    const s3 = westSide(w3.pieces);
    const late = w3.world.spawnSquad(0, 'jp_mounted_samurai', { x: s3.far.x, z: s3.far.z }, -Math.PI / 2);
    late.path = pathFor(w3.world, false, s3.far, s3.near);
    late.order = { kind: 'move', target: { ...s3.near }, facing: 0, frontage: null };
    late.moving = true;
    let crossed = 0;
    run(w3.world, 60, () => {
      if (ditchAt(w3.world, late.anchor.x, late.anchor.z)) crossed++;
    });
    expect(crossed).toBe(0);
    expect(Math.hypot(late.anchor.x - s3.near.x, late.anchor.z - s3.near.z)).toBeLessThan(6);
  });

  it('a ram sent at the west wall rolls round by a causeway and batters it', () => {
    const { world, city, pieces } = walled();
    dug(world, city);
    const { wall, far } = westSide(pieces);
    const ram = world.spawnSquad(0, 'en_ram', { x: far.x, z: far.z }, Math.PI / 2);
    world.issue({ kind: 'attackBuilding', squadIds: [ram.id], target: wall.id });
    let trod = 0;
    const log = run(world, 90, () => {
      if (ditchAt(world, ram.gun!.pos.x, ram.gun!.pos.z)) trod++;
    });
    expect(trod).toBe(0);
    const blows = ofKind(log, 'structureHit').filter((e) => e.cause === 'ram' && e.building === wall.id);
    expect(blows.length).toBeGreaterThan(0);
  });
});

describe('filling a ditch', () => {
  it('brings foot arriving diagonally close enough to fill the crossing for a ram', () => {
    const { world, city } = walled();
    const bank = dug(world, city).sort((a, b) => a.x + a.z - b.x - b.z)[0]!;
    const crew = world.spawnSquad(0, 'jp_samurai', { x: bank.x - 35, z: bank.z - 35 }, Math.PI / 4);
    world.issue({ kind: 'attackBuilding', squadIds: [crew.id], target: bank.id });
    // Walking up to the bank and digging takes about 29 s here. At
    // torch range too few men could reach, leaving the ram waiting 52 s.
    const log = run(world, 40);
    expect(ofKind(log, 'structureHit').some((hit) => hit.building === bank.id && hit.cause === 'melee')).toBe(true);
    expect(bank.state).toBe('razed');
  });

  it('foot fill a piece until it is razed and open to all; no torches, no fire', () => {
    const { world, city, pieces } = walled();
    const list = dug(world, city);
    const { far } = westSide(pieces);
    list.sort((a, b) => Math.hypot(a.x - far.x, a.z - far.z) - Math.hypot(b.x - far.x, b.z - far.z));
    const piece = list[0]!;
    const nav = world.map.nav;
    const cell = nav.index(nav.cellX(piece.x), nav.cellZ(piece.z));
    expect(nav.hasDitch(cell)).toBe(true);
    const spears = world.spawnSquad(0, 'jp_yari_ashigaru', { x: far.x, z: far.z }, -Math.PI / 2);
    world.issue({ kind: 'attackBuilding', squadIds: [spears.id], target: piece.id });
    let fireSeen = 0;
    const log = run(world, 90, () => {
      fireSeen = Math.max(fireSeen, buildingFire(world, piece));
    });
    expect(ofKind(log, 'torchThrown')).toHaveLength(0);
    expect(fireSeen).toBe(0);
    expect(ofKind(log, 'structureHit').some((e) => e.building === piece.id && e.cause === 'melee')).toBe(true);
    expect(piece.state).toBe('razed');
    expect(nav.hasDitch(cell)).toBe(false);
    // Filled: a heavy mover may cross there now.
    nav.heavy = true;
    expect(nav.isWalkable(piece.x, piece.z)).toBe(true);
    nav.heavy = false;
  });

  it('riders and engines are not sent at a ditch', () => {
    const { world, city, pieces } = walled();
    const list = dug(world, city);
    const { far } = westSide(pieces);
    const riders = world.spawnSquad(0, 'jp_mounted_samurai', { x: far.x, z: far.z + 10 }, 0);
    const ram = world.spawnSquad(0, 'en_ram', { x: far.x, z: far.z - 10 }, 0);
    world.issue({ kind: 'attackBuilding', squadIds: [riders.id, ram.id], target: list[0]!.id });
    run(world, 1);
    expect(riders.targetBuilding).toBe(-1);
    expect(ram.targetBuilding).toBe(-1);
  });
});

describe('flooding a moat', () => {
  /** Flat ground with a lake east of x = 268 (the ditch's east side lies within reach of it). */
  const lakeMap = (): MapData => shapedMap(400, (x) => (x > 268 ? 0 : 5));

  it('is offered only near water, needs the Medieval age and a finished ditch, then blocks foot too', () => {
    const dry = walled();
    dug(dry.world, dry.city);
    expect(moatOffer(dry.world, dry.city.id)).toBeNull();

    const { world, city, pieces } = walled(lakeMap());
    applyFortCommand(world, { kind: 'digDitch', player: 1, city: city.id });
    const list = ditches(world, city);
    world.player(1).age = 2;
    expect(moatOffer(world, city.id)!.problem).toBe('Needs the Medieval Age');
    world.player(1).age = 3;
    expect(moatOffer(world, city.id)!.problem).toBe('Finish digging the ditch first');
    for (const b of list) {
      b.state = 'done';
      b.progress = b.fort!.buildTime;
      b.integrity = b.maxIntegrity;
    }
    world.step();
    expect(moatOffer(world, city.id)!.problem).toBeNull();
    const stone = world.player(1).resources.stone;
    const base = list.map((b) => b.maxIntegrity);
    world.issue({ kind: 'floodMoat', player: 1, city: city.id });
    const log = run(world, DITCH.floodTime + 1);
    expect(stone - world.player(1).resources.stone).toBe(DITCH.floodCost.stone);
    const flooded = ofKind(log, 'moatFlooded');
    expect(flooded.map((e) => e.done)).toEqual([false, true]);
    expect(list.every((b) => ditchFlooded(world, b))).toBe(true);
    list.forEach((b, k) => expect(b.maxIntegrity).toBe(base[k]! * DITCH.moatMult));
    expect(moatOffer(world, city.id)!.problem).toBe('The ditch is a moat');
    // Foot now go round by a causeway too: no step on a moat cell.
    const nav = world.map.nav;
    const { far, near } = westSide(pieces);
    const foot = pathFor(world, false, far, near);
    expect(samples(far, foot).every((p) => nav.isWalkable(p.x, p.z))).toBe(true);
    expect(pathLength(far, foot)).toBeGreaterThan(Math.hypot(far.x - near.x, far.z - near.z) + 20);
    // Filling it takes three times the work, then it opens.
    list.sort((a, b) => Math.hypot(a.x - far.x, a.z - far.z) - Math.hypot(b.x - far.x, b.z - far.z));
    const piece = list[0]!;
    expect(nav.isWalkable(piece.x, piece.z)).toBe(false);
    const spears: Squad[] = [0, 1].map((k) => world.spawnSquad(0, 'jp_yari_ashigaru', { x: far.x, z: far.z + k * 8 }, -Math.PI / 2));
    world.issue({ kind: 'attackBuilding', squadIds: spears.map((s) => s.id), target: piece.id });
    run(world, 150, () => undefined);
    expect(piece.state).toBe('razed');
    expect(nav.isWalkable(piece.x, piece.z)).toBe(true);
  });
});

describe('the AI', () => {
  it('digs a ditch round its finished ring in the Medieval age', () => {
    const { world, city } = walled();
    world.player(1).age = 3;
    const def = DIFFICULTY.normal;
    const eco = new AiEconomy(world, 1, PERSONALITY.england, def, new Rng(7), newBlackboard());
    let timer = 0;
    const log = run(world, 120, () => {
      timer -= SIM_DT;
      if (timer > 0) return;
      timer += def.think;
      eco.think(def.think);
    });
    expect(ofKind(log, 'ditchPlaced').filter((e) => e.owner === 1 && e.city === city.id)).toHaveLength(1);
    expect(ditches(world, city).length).toBeGreaterThan(0);
  });
});
