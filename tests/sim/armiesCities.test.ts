// Army city orders (docs/TECH.md section 24.2): Conquer City takes an undefended walled non-capital
// city (breach, towers, square, garrison, heal), Chain Conquest takes two cities in turn, Siege rings a
// city and holds its water point, Defend City guards its gates and square.

import { describe, expect, it } from 'vitest';
import { CAPTURE, WATER } from '../../src/data/forts';
import { placeBuilding } from '../../src/sim/economy/construction';
import { setFootprint } from '../../src/sim/cities/footprint';
import { onWall } from '../../src/sim/combat/wallMen';
import { setGate, structureDefaults } from '../../src/sim/structures';
import type { Army, ArmyOrder, Building, City, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addCity, flat, FORT_PLAYERS, makeWorld, shapedMap } from './fortsHelpers';

/** A finished wooden wall piece of `city`. */
function piece(w: World, city: City, type: 'wall' | 'gate' | 'tower', x: number, z: number, rot: number, len: number): Building {
  const b: Building = {
    id: w.newBuildingId(),
    type,
    owner: city.owner,
    city: city.id,
    x,
    z,
    rot,
    state: 'done',
    progress: 0,
    integrity: 300,
    maxIntegrity: 300,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
  };
  b.w = type === 'tower' ? 5 : len;
  b.d = type === 'tower' ? 5 : type === 'gate' ? 4 : 3;
  b.fort = { ring: 1, layout: 'tight', era: 1, material: 'wood', buildTime: 60, paid: {}, weapon: type === 'tower' ? 'arrows' : null, height: type === 'tower' ? 7 : 4 };
  w.addBuilding(b);
  setFootprint(w, b, true);
  if (type === 'gate') setGate(w, b, true);
  return b;
}

/** A square wooden ring of half-size 30 m around the city: gates mid-west and mid-east, `towers` corner towers. */
function ring(w: World, city: City, towers: number): void {
  const h = 30;
  for (const side of [0, 1, 2, 3]) {
    const along = side < 2;
    const sgn = side % 2 === 0 ? -1 : 1;
    const rot = along ? 0 : Math.PI / 2;
    const at = (t: number): [number, number] => (along ? [city.x + t, city.z + sgn * h] : [city.x + sgn * h, city.z + t]);
    for (const t of [-25, -15, 15, 25]) piece(w, city, 'wall', ...at(t), rot, 10);
    if (!along) {
      piece(w, city, 'gate', ...at(0), rot, 10);
      piece(w, city, 'wall', ...at(-7.5), rot, 5);
      piece(w, city, 'wall', ...at(7.5), rot, 5);
    } else {
      piece(w, city, 'wall', ...at(-5), rot, 10);
      piece(w, city, 'wall', ...at(5), rot, 10);
    }
  }
  const corners: [number, number][] = [
    [h, -h],
    [-h, h],
    [h, h],
    [-h, -h],
  ];
  for (let i = 0; i < towers; i++) piece(w, city, 'tower', city.x + corners[i]![0], city.z + corners[i]![1], 0, 5);
}

function run(w: World, seconds: number, log: SimEvent[] = [], until?: () => boolean): SimEvent[] {
  let seq = w.events.lastSeq;
  const n = Math.round(seconds * 20);
  for (let t = 0; t < n; t++) {
    w.step();
    seq = w.events.forEachSince(seq, (e) => log.push(e));
    if (until?.()) break;
  }
  return log;
}

const ofKind = <K extends SimEvent['kind']>(log: SimEvent[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  log.filter((e) => e.kind === kind) as Extract<SimEvent, { kind: K }>[];

function army(w: World, types: string[], x: number, z: number): { a: Army; s: Squad[] } {
  const s = types.map((t, i) => w.spawnSquad(0, t, { x: x + (i % 4) * 14, z: z + Math.floor(i / 4) * 14 }, Math.PI / 2));
  w.issue({ kind: 'createArmy', player: 0, squadIds: s.map((q) => q.id) });
  w.step();
  const a = w.armies[w.armies.length - 1]!;
  return { a, s };
}

function order(w: World, a: Army, o: ArmyOrder): void {
  w.issue({ kind: 'armyOrder', player: 0, army: a.id, order: o });
  w.step();
}

const SIEGE_ARMY = ['jp_taisho', 'jp_ram', 'jp_ram', 'jp_ishihajiki', 'jp_ishihajiki', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai'];

describe('Conquer City', () => {
  it('a general with siege takes an undefended walled non-capital city, leaves a garrison and heals', () => {
    const w = makeWorld(flat(480), 2);
    addCity(w, 1, 420, 420);
    addCity(w, 0, 40, 40);
    const city = addCity(w, 1, 260, 240, 0, false);
    expect(city.capital).toBe(false);
    ring(w, city, 2);
    // The ring is closed to player 0.
    const nav = w.map.nav;
    nav.mover = 0;
    const p = nav.findPathLimited({ x: 150, z: 150 }, { x: 260, z: 252 }, 20000)!;
    nav.mover = -1;
    expect(Math.hypot(p[p.length - 1]!.x - 260, p[p.length - 1]!.z - 252)).toBeGreaterThan(10);

    const { a, s } = army(w, SIEGE_ARMY, 60, 80);
    order(w, a, { kind: 'conquer', city: city.id });
    const labels = new Set<string>();
    const log = run(w, 900, [], () => {
      labels.add(a.label.replace(/\d+%/, 'N%'));
      return a.label === `Holding ${city.name}`;
    });
    expect(ofKind(log, 'cityCaptured')).toEqual([expect.objectContaining({ city: city.id, from: 1, to: 0 })]);
    expect(city.owner).toBe(0);
    // The breach: the stone engines at a wall or (play-test round 8: shorter engine ranges) the rams at a gate first.
    expect(labels.has('Breaking wall') || labels.has('Breaking gate')).toBe(true);
    for (const l of ['Capturing N%', 'Healing', `Holding ${city.name}`]) expect(labels).toContain(l);
    expect(ofKind(log, 'buildingRazed').length).toBeGreaterThan(0);
    // One infantry squad stays behind as the garrison.
    const garrison = s.filter((q) => !q.destroyed && q.army === -1);
    expect(garrison).toHaveLength(1);
    expect(garrison[0]!.type.line === 'spear' || garrison[0]!.type.line === 'shock').toBe(true);
    expect(Math.hypot(garrison[0]!.anchor.x - 260, garrison[0]!.anchor.z - 240)).toBeLessThan(40);
    expect(a.squads).not.toContain(garrison[0]!.id);
  });

  it('a capital: infantry and engines breach the Town Hall together, stop at its floor and capture it', () => {
    const w = makeWorld(flat(480), 6);
    const capital = addCity(w, 1, 300, 300, 0, false);
    const other = addCity(w, 1, 430, 80, 0, false);
    addCity(w, 0, 40, 40);
    expect(capital.capital).toBe(true);
    const hall = w.getBuilding(capital.townHall)!;
    const floor = CAPTURE.hallBreakShare * hall.maxIntegrity;
    const { a, s } = army(w, ['jp_taisho', 'jp_ozutsu', 'jp_ozutsu', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai'], 60, 80);
    order(w, a, { kind: 'conquer', city: capital.id });
    const labels = new Set<string>();
    let low = Infinity;
    let joinedBreach = false;
    const log = run(w, 1500, [], () => {
      labels.add(a.label.replace(/\d+/g, 'N'));
      if (a.label === 'Breaching the hall') {
        joinedBreach ||= s.some((sq) => sq.type.line === 'spear' && sq.order.kind === 'attackBuilding' && sq.targetBuilding === hall.id);
      }
      low = Math.min(low, hall.integrity);
      return capital.owner === 0;
    });
    expect(labels).toContain('Breaching the hall');
    // A working engine used to send the whole infantry line back to the staging point.
    expect(joinedBreach).toBe(true);
    expect(ofKind(log, 'structureHit').some((e) => e.building === hall.id && e.cause === 'torch')).toBe(true);
    expect([...labels].some((l) => l === 'Capturing N%' || l.startsWith('Taking '))).toBe(true);
    // Burnt to the floor and not below: the hall stands and changes hands with the city.
    expect(low).toBeGreaterThan(floor - 1e-6);
    expect(hall.state).toBe('done');
    expect(hall.integrity).toBeCloseTo(floor, 6);
    expect(capital.owner).toBe(0);
    expect(capital.ruined).toBe(false);
    expect(capital.capital).toBe(false);
    expect(hall.owner).toBe(0);
    expect(ofKind(log, 'cityDestroyed')).toHaveLength(0);
    expect(ofKind(log, 'cityCaptured')).toEqual([expect.objectContaining({ city: capital.id, from: 1, to: 0, capital: true })]);
    expect(w.player(1).defeated).toBe(true);
    expect(other.owner).toBe(1);
    // Player 2 (no city here) is still in: no winner yet.
    expect(w.outcome).toBeNull();
  });

  it('Chain Conquest takes two open cities in turn', () => {
    const w = makeWorld(flat(480), 3);
    addCity(w, 1, 430, 430);
    addCity(w, 0, 40, 40);
    const c1 = addCity(w, 1, 200, 140, 0, false);
    const c2 = addCity(w, 1, 300, 300, 0, false);
    // No patriots this age (they would rise in the second city when the first falls).
    c1.patriotAge = w.player(1).age;
    c2.patriotAge = w.player(1).age;
    const { a } = army(w, ['jp_taisho', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai', 'jp_yari_ashigaru'], 60, 60);
    order(w, a, { kind: 'chainConquest', cities: [c1.id, c2.id] });
    const labels: string[] = [];
    const log = run(w, 900, [], () => {
      if (labels[labels.length - 1] !== a.label) labels.push(a.label);
      return c2.owner === 0 && a.label !== 'Healing';
    });
    const caps = ofKind(log, 'cityCaptured').map((e) => e.city);
    expect(caps).toEqual([c1.id, c2.id]);
    expect(labels.some((l) => l.endsWith('(1 of 2)'))).toBe(true);
    expect(labels.some((l) => l.endsWith('(2 of 2)'))).toBe(true);
  });
});

describe('Siege', () => {
  it('cuts water while pressing the breach, captures the town and holds it on one player order', () => {
    const w = makeWorld(shapedMap(480, (x, z) => (Math.hypot(x - 182, z - 240) < 14 ? 0 : 5)), 4);
    addCity(w, 1, 420, 420);
    addCity(w, 0, 40, 40);
    const city = addCity(w, 1, 260, 240, 0, false);
    ring(w, city, 2);
    const { a } = army(w, SIEGE_ARMY, 60, 80);
    order(w, a, { kind: 'siege', city: city.id });
    const log = run(w, 600, [], () => a.label === `Holding ${city.name}`);
    expect(ofKind(log, 'waterCut').some((e) => e.city === city.id && e.cut)).toBe(true);
    expect(ofKind(log, 'buildingRazed').length).toBeGreaterThan(0);
    expect(ofKind(log, 'armyFellBack')).toHaveLength(0);
    expect(city.owner).toBe(0);
    expect(a.label).toBe(`Holding ${city.name}`);
  });

  it('a computer commander without engines rings the city out of tower reach and holds the water point and roads', () => {
    // A pond 70 m west of the city: its bank is the city's water point.
    const map = shapedMap(480, (x, z) => (Math.hypot(x - 182, z - 240) < 14 ? 0 : 5));
    const w = new World(map, { seed: 4, players: FORT_PLAYERS.map((p) => ({ ...p, isHuman: false })) });
    addCity(w, 1, 420, 420);
    addCity(w, 0, 40, 40);
    const city = addCity(w, 1, 260, 240, 0, false);
    ring(w, city, 2);
    const fighters = ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai', 'jp_bushi_archer', 'jp_bushi_archer'];
    const { a, s } = army(w, ['jp_taisho', ...fighters], 60, 80);
    order(w, a, { kind: 'siege', city: city.id });
    const log = run(w, 420, [], () => city.waterCut);
    run(w, 75, log);
    expect(city.water).not.toBeNull();
    const water = city.water!;
    expect(Math.hypot(water.x - 260, water.z - 240)).toBeLessThan(WATER.reach);
    expect(a.label.startsWith(`Besieging ${city.name}`)).toBe(true);
    const ring8 = new Set<number>();
    let atWater = 0;
    for (const q of s) {
      if (q.destroyed) continue;
      const role = q.type.special === 'general' || q.type.gun !== null ? 'camp' : 'ring';
      const dx = q.anchor.x - 260;
      const dz = q.anchor.z - 240;
      if (Math.hypot(q.anchor.x - water.x, q.anchor.z - water.z) < WATER.holdRadius) {
        atWater++;
        continue;
      }
      if (role === 'ring') {
        const d = Math.hypot(dx, dz);
        // Out of the towers' reach (play-test round 8: tower bows 48 m, so the ring stands a little nearer).
        expect(d).toBeGreaterThan(90);
        expect(d).toBeLessThan(150);
        ring8.add(Math.floor(((Math.atan2(dx, dz) + Math.PI) / (Math.PI * 2)) * 8) % 8);
      }
    }
    expect(ring8.size).toBeGreaterThanOrEqual(4);
    // Squads face the gates (west and east) among the others.
    const near = (gx: number, gz: number): boolean => s.some((q) => !q.destroyed && Math.hypot(q.anchor.x - gx, q.anchor.z - gz) < 30);
    expect(near(260 - 123, 240) || near(260 - 123, 240 + 10)).toBe(true);
    expect(near(260 + 123, 240) || near(260 + 123, 240 - 10)).toBe(true);
    expect(city.waterCut).toBe(true);
    expect(a.label).toBe(`Besieging ${city.name}, water cut`);
    expect(ofKind(log, 'waterCut').some((e) => e.city === city.id && e.cut)).toBe(true);
    // A squad holds the water point. Holders under tower fire fight to the death (there is no
    // morale), and the brain sends the next one: give it a moment to arrive. The water stays cut.
    const holding = (): boolean => s.some((q) => !q.destroyed && Math.hypot(q.anchor.x - water.x, q.anchor.z - water.z) < WATER.holdRadius);
    if (atWater === 0) run(w, 40, log, holding);
    expect(holding()).toBe(true);
    expect(city.waterCut).toBe(true);
  });
});

describe('Defend City', () => {
  it('posts squads at the gates and spread inside the walls, archers on the walls, sallies at a raider by the gate', () => {
    const w = makeWorld(flat(480), 5);
    const home = addCity(w, 0, 240, 240, 0, false);
    ring(w, home, 0);
    const { a, s } = army(w, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai', 'jp_bushi_archer'], 120, 120);
    order(w, a, { kind: 'defendCity', city: home.id });
    run(w, 150);
    // The archers man the walls (play-test round 3); the rest guard the gates and posts inside the walls,
    // walking short beats by them (play-test round 8): each gate post is visited.
    expect(a.label).toBe(`Manning the walls of ${home.name}`);
    expect(onWall(s[4]!)).toBe(true);
    const gateW = { x: 210, z: 240 };
    const gateE = { x: 270, z: 240 };
    const nearGate = (g: { x: number; z: number }): boolean => s.some((q) => Math.hypot(q.anchor.x - g.x, q.anchor.z - g.z) < 14);
    let seenW = false;
    let seenE = false;
    run(w, 60, [], () => {
      seenW ||= nearGate(gateW);
      seenE ||= nearGate(gateE);
      for (const q of s.slice(0, 4)) expect(Math.hypot(q.anchor.x - 240, q.anchor.z - 240)).toBeLessThan(32);
      return seenW && seenE;
    });
    expect(seenW).toBe(true);
    expect(seenE).toBe(true);
    // An enemy raider walks up to the west gate: the army sallies at it at once (it stands by the gate).
    w.vision.revealAll = true;
    const foe = w.spawnSquad(1, 'en_briton_warband', { x: 175, z: 240 }, Math.PI / 2);
    foe.stance = 'holdFire';
    let attacked = false;
    run(w, 6, [], () => {
      attacked = s.some((q) => q.order.kind === 'attack' && q.order.target === foe.id);
      return attacked;
    });
    expect(attacked).toBe(true);
    expect(a.label).toBe(`Sallying out of ${home.name}`);
    // One foot squad stays inside as the reserve; the archers stay on the walls.
    expect(s.slice(0, 4).some((q) => Math.hypot(q.anchor.x - 240, q.anchor.z - 240) < 32 && !(q.order.kind === 'attack' && q.order.target === foe.id))).toBe(true);
    expect(onWall(s[4]!)).toBe(true);
  });
});

describe('Defend City: open city', () => {
  it('spreads the foot around the city facing out, digs in on its own for free, and a building clears its works', () => {
    const w = makeWorld(flat(480), 6);
    addCity(w, 1, 420, 240);
    const home = addCity(w, 0, 200, 240, 0, false);
    const { a, s } = army(w, ['jp_yari_ashigaru', 'jp_yari_ashigaru', 'jp_samurai', 'jp_samurai', 'jp_bushi_archer', 'jp_bushi_archer'], 120, 120);
    const timber = w.playerStates[0]!.resources.timber;
    order(w, a, { kind: 'defendCity', city: home.id });
    run(w, 260);
    expect(a.label).toBe(`Patrolling ${home.name}`);
    // The four melee and spear squads hold posts on four sides of the hall (the archers the inner streets).
    const sides = new Set<number>();
    for (const q of s.slice(0, 4)) {
      const dx = q.anchor.x - 200;
      const dz = q.anchor.z - 240;
      expect(Math.hypot(dx, dz)).toBeGreaterThan(12);
      sides.add(Math.round(((Math.atan2(dx, dz) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 2)) % 4);
    }
    expect(sides.size).toBe(4);
    // They dug in: entrenchments, stakes and pavises, finished at once and free.
    const kinds = new Set(w.fieldworks.filter((f) => f.owner === 0 && f.state === 'done').map((f) => f.kind));
    expect(kinds.has('trench')).toBe(true);
    expect(kinds.has('stakes')).toBe(true);
    expect(kinds.has('pavise')).toBe(true);
    expect(w.fieldworks.every((f) => f.state !== 'site')).toBe(true);
    expect(timber).toBeGreaterThan(0);
    expect(w.playerStates[0]!.resources.timber).toBe(timber);
    // A building placed over a work clears it away.
    const f = w.fieldworks.find((x) => x.owner === 0 && x.kind === 'trench')!;
    placeBuilding(w, 0, 'house', f.x, f.z, 0, home.id, false);
    expect(w.getFieldwork(f.id)).toBeUndefined();
  });
});
