// Fog of war for effects and sounds, field work strokes, army effects and objective effects, plus the
// frame cost with battles, sieges and armies running (docs/TECH.md sections 24.7 and 26.6).

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { BUILDINGS, type BuildingTypeId } from '../src/data/buildings';
import { FIELDWORKS, type FieldworkKind } from '../src/data/fieldworks';
import type { PlayerInfo } from '../src/data/players';
import { ArmyEffects } from '../src/render/effects/ArmyEffects';
import { Debris } from '../src/render/effects/Debris';
import { DigCrew, FIELD_PERIOD, fieldStrokeOf, type FieldStrokeFn, FieldworkScan, worksMaterialOf } from '../src/render/effects/fieldSites';
import { BEAT_SKIP, beatIndex, beatSkipped, beatTime, workKey } from '../src/render/workBeat';
import { FogFilter } from '../src/render/effects/fog';
import { SIGNAL_FIRE_Y } from '../src/render/buildings/kit/sites';
import { standLevel } from '../src/render/buildings/placement';
import { builtShare, burns, structureTop } from '../src/render/effects/materials';
import { floodEdges, ObjectiveEffects } from '../src/render/effects/ObjectiveEffects';
import { Puffs } from '../src/render/effects/Puffs';
import { Recipes } from '../src/render/effects/recipes';
import { RoundShot } from '../src/render/effects/RoundShot';
import { SiegeEffects } from '../src/render/effects/SiegeEffects';
import { Sparks } from '../src/render/effects/Sparks';
import { structureDefaults } from '../src/sim/structures';
import type { Building, Fieldwork, MapEvent, Objective, Projectile, SimEvent, Squad } from '../src/sim/types';
import { World } from '../src/sim/World';
import type { NewEvent } from '../src/sim/events';
import { flatMap, PLAYERS } from './sim/helpers';

/** Players 0 and 1 are enemies; player 2 is player 0's ally; 3 is the neutral side. */
const FOUR: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true, team: 1 },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false, team: 2 },
  { id: 2, name: 'C', nation: 'egypt', color: 0xe0b81f, isHuman: false, team: 1 },
  { id: 3, name: 'Neutral', nation: 'england', color: 0x8a8a7a, isHuman: false, neutral: true },
];

/** A world whose viewer (player 0) sees only x < 100. */
function foggy(players = FOUR, size = 400): World {
  const world = new World(flatMap(size), { players, seed: 4 });
  world.vision.visible = (_p: number, x: number): boolean => x < 100;
  world.vision.squadVisible = (_p: number, sq: Squad): boolean => sq.anchor.x < 100;
  return world;
}

const ev = (e: Record<string, unknown>, tick = 0): SimEvent => ({ seq: 1, tick, ...e }) as SimEvent;

function proj(id: number, owner: number, x: number, z: number, px = x, pz = z): Projectile {
  return { id, kind: 'arrow', owner, shooter: -1, building: -1, x, y: 5, z, px, py: 5, pz, vx: 30, vy: 0, vz: 0 };
}

function building(world: World, type: BuildingTypeId, owner: number, x: number, z: number): Building {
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
    integrity: Math.max(1, def.integrity),
    maxIntegrity: Math.max(1, def.integrity),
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

function fieldwork(world: World, kind: FieldworkKind, owner: number, x: number, z: number, state: Fieldwork['state'] = 'site'): Fieldwork {
  const def = FIELDWORKS[kind];
  const f: Fieldwork = { id: world.newFieldworkId(), kind, owner, x, z, rot: 0.4, w: def.w, d: def.d, state, progress: 0, integrity: 10, maxIntegrity: def.integrity };
  world.addFieldwork(f);
  return f;
}

function objective(world: World, kind: Objective['kind'], owner: number, x: number, z: number, b = -1): Objective {
  const o: Objective = {
    id: world.newObjectiveId(),
    kind,
    x,
    z,
    region: -1,
    owner,
    building: b,
    city: -1,
    capture: 0,
    capturer: -1,
    sight: 0,
    used: false,
    timer: 0,
    unit: '',
    reward: null,
    questBy: -1,
    questLeft: 0,
  };
  world.addObjective(o);
  return o;
}

describe('fog filter', () => {
  it('own and allied sides are friendly; enemies and the neutral side are not', () => {
    const fog = new FogFilter(foggy(), 0);
    expect(fog.friendly(0)).toBe(true);
    expect(fog.friendly(2)).toBe(true);
    expect(fog.friendly(1)).toBe(false);
    expect(fog.friendly(3)).toBe(false);
    expect(fog.friendly(-1)).toBe(false);
    expect(fog.friendly(99)).toBe(false);
  });

  it('draws friendly projectiles everywhere, enemy ones where seen or when their shooter was seen', () => {
    const world = foggy();
    const fog = new FogFilter(world, 0);
    const own = proj(1, 0, 300, 50);
    const hidden = proj(2, 1, 300, 50);
    const inView = proj(3, 1, 60, 50, 150, 50);
    const outOfView = proj(4, 1, 160, 50, 60, 50);
    fog.update([own, hidden, inView, outOfView]);
    expect(Array.from(fog.mask.subarray(0, 4))).toEqual([1, 0, 1, 1]);
    // The arrow that came out of the fog: hidden again once it flies back into it (its shooter was not seen).
    inView.x = 150;
    fog.update([own, hidden, inView, outOfView]);
    expect(fog.mask[2]).toBe(0);
    // The arrow whose shooter was seen stays drawn all the way.
    outOfView.x = 250;
    fog.update([own, hidden, inView, outOfView]);
    expect(fog.mask[3]).toBe(1);
  });

  it('hides shots, impacts and blows of hidden enemies; keeps everything the viewer causes or suffers', () => {
    const world = foggy();
    const fog = new FogFilter(world, 0);
    const mine = world.spawnSquad(0, 'en_man_at_arms', { x: 300, z: 100 }, 0);
    const theirs = world.spawnSquad(1, 'en_man_at_arms', { x: 320, z: 100 }, 0);
    const near = world.spawnSquad(1, 'en_man_at_arms', { x: 50, z: 100 }, 0);
    // An enemy shot in the fog, an enemy shot in view, the viewer's own shot in the fog.
    expect(fog.seen(ev({ kind: 'shot', shooter: theirs.soldiers[0]!.id, squad: theirs.id, projectile: 10, weapon: 'musket', x: 320, y: 1, z: 100 }))).toBe(false);
    expect(fog.seen(ev({ kind: 'shot', shooter: near.soldiers[0]!.id, squad: near.id, projectile: 11, weapon: 'musket', x: 50, y: 1, z: 100 }))).toBe(true);
    expect(fog.seen(ev({ kind: 'shot', shooter: mine.soldiers[0]!.id, squad: mine.id, projectile: 12, weapon: 'musket', x: 300, y: 1, z: 100 }))).toBe(true);
    // Impacts: hidden shooter and impact: hidden. Seen shooter, impact in the fog: heard and shown.
    expect(fog.seen(ev({ kind: 'impact', projectile: 10, projectileKind: 'bullet', target: -1, result: 'miss', x: 330, y: 0, z: 100 }))).toBe(false);
    expect(fog.seen(ev({ kind: 'impact', projectile: 11, projectileKind: 'bullet', target: -1, result: 'miss', x: 330, y: 0, z: 100 }))).toBe(true);
    // A hidden enemy's bullet striking the viewer's own man is felt.
    expect(fog.seen(ev({ kind: 'impact', projectile: 10, projectileKind: 'bullet', target: mine.soldiers[1]!.id, result: 'wound', x: 300, y: 1, z: 100 }))).toBe(true);
    // Melee: the viewer's own soldiers in a duel always; enemies brawling in the fog never.
    expect(fog.seen(ev({ kind: 'swing', attacker: theirs.soldiers[0]!.id, target: mine.soldiers[0]!.id, result: 'parry' }))).toBe(true);
    expect(fog.seen(ev({ kind: 'swing', attacker: theirs.soldiers[0]!.id, target: theirs.soldiers[1]!.id, result: 'parry' }))).toBe(false);
    expect(fog.seen(ev({ kind: 'squadDestroyed', squad: theirs.id, owner: 1, x: 320, z: 100 }))).toBe(false);
    expect(fog.seen(ev({ kind: 'rankUp', squad: near.id, rank: 1 }))).toBe(true);
    // Notices and map-wide events always pass (their cues pick who hears them).
    expect(fog.seen(ev({ kind: 'victory', player: 1 }))).toBe(true);
    expect(fog.seen(ev({ kind: 'damBroken', objective: 1, by: 1, x: 300, z: 300 }))).toBe(true);
    expect(fog.seen(ev({ kind: 'eventAnnounced', event: 1, eventKind: 'raiders', target: 1, startAt: 30, x: 300, z: 300 }))).toBe(true);
  });

  it('raiders arriving and a gold rush starting show for their target, and for others only where seen', () => {
    const fog = new FogFilter(foggy(), 0);
    const started = (target: number, x: number, eventKind = 'raiders'): SimEvent => ev({ kind: 'eventStarted', event: 2, eventKind, target, x, z: 300 });
    expect(fog.seen(started(0, 300))).toBe(true);
    expect(fog.seen(started(2, 300))).toBe(true);
    expect(fog.seen(started(1, 300))).toBe(false);
    expect(fog.seen(started(1, 50))).toBe(true);
    expect(fog.seen(started(1, 300, 'goldRush'))).toBe(false);
  });

  it('a structure hit belongs to the seen stone that struck it this tick', () => {
    const world = foggy();
    const fog = new FogFilter(world, 0);
    const wall = building(world, 'watch_fort', 1, 300, 200);
    const engine = world.spawnSquad(0, 'en_man_at_arms', { x: 60, z: 200 }, 0);
    fog.seen(ev({ kind: 'shot', shooter: engine.soldiers[0]!.id, squad: engine.id, projectile: 40, weapon: 'trebuchet', x: 60, y: 2, z: 200 }));
    fog.seen(ev({ kind: 'shot', shooter: -1, squad: -1, projectile: 41, weapon: 'trebuchet', x: 380, y: 2, z: 200 }));
    expect(fog.seen(ev({ kind: 'impact', projectile: 40, projectileKind: 'stone', target: -1, result: 'miss', x: 297, y: 4, z: 200 }, 7))).toBe(true);
    expect(fog.seen(ev({ kind: 'structureHit', building: wall.id, owner: 1, cause: 'stone', damage: 100, x: 297, y: 4, z: 200 }, 7))).toBe(true);
    // A stone of a hidden enemy engine striking a hidden enemy wall the next tick: unseen.
    expect(fog.seen(ev({ kind: 'impact', projectile: 41, projectileKind: 'stone', target: -1, result: 'miss', x: 303, y: 4, z: 230 }, 9))).toBe(false);
    expect(fog.seen(ev({ kind: 'structureHit', building: wall.id, owner: 1, cause: 'stone', damage: 100, x: 303, y: 4, z: 230 }, 9))).toBe(false);
  });

  it('enemy squads are shown once per frame per squad; buildings by their centre', () => {
    const world = foggy();
    let asked = 0;
    world.vision.squadVisible = (_p: number, sq: Squad): boolean => {
      asked++;
      return sq.anchor.x < 100;
    };
    const fog = new FogFilter(world, 0);
    const far = world.spawnSquad(1, 'en_man_at_arms', { x: 300, z: 100 }, 0);
    fog.update([]);
    expect(fog.squad(far)).toBe(false);
    expect(fog.squad(far)).toBe(false);
    expect(asked).toBe(1);
    fog.update([]);
    fog.squad(far);
    expect(asked).toBe(2);
    expect(fog.building(building(world, 'watch_fort', 1, 50, 50))).toBe(true);
    expect(fog.building(building(world, 'watch_fort', 1, 250, 50))).toBe(false);
    expect(fog.building(building(world, 'watch_fort', 0, 250, 50))).toBe(true);
  });
});

/** A squad of `owner` at (x, z) facing `facing`, every man at work (the sim's 'work' action). */
function diggers(world: World, owner: number, x: number, z: number, facing: number, type = 'jp_yari_ashigaru'): Squad {
  const sq = world.spawnSquad(owner, type, { x, z }, facing);
  for (const so of sq.soldiers) {
    so.action = 'work';
    so.speed = 0;
  }
  return sq;
}

/** Run a field scan over `seconds` of sim time in 20 Hz ticks seen at `fps` frames a second. */
function runFieldScan(scan: FieldworkScan, seconds: number, fps: number, cx: number, cz: number, range: number, cb: FieldStrokeFn = () => undefined, max?: number): number {
  let sim = 0;
  let wall = 0;
  let last = 0;
  let n = 0;
  while (sim < seconds) {
    wall += 1 / fps;
    while (sim + 0.05 <= wall + 1e-9) sim += 0.05;
    n += scan.scan(last, sim, cx, cz, range, cb, max);
    last = sim;
  }
  return n;
}

describe('field work sites', () => {
  it('every field work has a stroke and a material: spades at trenches and earthworks, mallets at stakes, palisades and gabions', () => {
    for (const k of Object.keys(FIELDWORKS) as FieldworkKind[]) {
      expect(FIELD_PERIOD[fieldStrokeOf(k)], k).toBeGreaterThan(0);
      expect(['wood', 'earth', 'metal']).toContain(worksMaterialOf(k));
    }
    expect(fieldStrokeOf('trench')).toBe('hoe');
    expect(fieldStrokeOf('sandbags')).toBe('hoe');
    expect(fieldStrokeOf('stakes')).toBe('hammer');
    expect(fieldStrokeOf('palisade')).toBe('hammer');
    expect(fieldStrokeOf('gabion')).toBe('hammer');
    expect(fieldStrokeOf('abatis')).toBe('chop');
    expect(worksMaterialOf('sandbags')).toBe('earth');
    expect(worksMaterialOf('wire')).toBe('metal');
  });

  it('each man at work strikes on his own beat, in front of him toward his work, whatever the frame rate', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 2 });
    const f = fieldwork(world, 'trench', 0, 100, 100);
    const sq = diggers(world, 0, 100, 104, Math.PI);
    const men = sq.soldiers.length;
    const scan = new FieldworkScan(world);
    const at60 = runFieldScan(scan, 30, 60, 100, 100, 80, (stroke, x, z, w) => {
      expect(stroke).toBe('hoe');
      expect(w).toBe(f);
      // Just in front of one of the men.
      let best = Infinity;
      for (const so of sq.soldiers) best = Math.min(best, Math.hypot(x - so.pos.x, z - so.pos.z));
      expect(best).toBeCloseTo(0.65, 2);
    });
    // About one blow a beat each, less the skipped ones.
    const expected = (men * 30 * (1 - BEAT_SKIP)) / FIELD_PERIOD.hoe;
    expect(at60).toBeGreaterThan(expected * 0.75);
    expect(at60).toBeLessThan(expected * 1.25);
    expect(runFieldScan(scan, 30, 144, 100, 100, 80)).toBe(at60);
    expect(runFieldScan(scan, 30, 24, 100, 100, 80)).toBe(at60);
  });

  it('a blow falls exactly when the work clip strikes it', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 2 });
    fieldwork(world, 'stakes', 0, 100, 100);
    const sq = diggers(world, 0, 100, 103, Math.PI);
    const so = sq.soldiers[0]!;
    const key = workKey(sq.id, so.slot);
    const scan = new FieldworkScan(world);
    let t = 0;
    let blows = 0;
    for (let k = 0; k < 600; k++) {
      const t0 = t;
      t += 0.05;
      scan.scan(t0, t, 100, 100, 80, (_s, x, z) => {
        if (Math.hypot(x - so.pos.x, z - so.pos.z) > 0.7) return;
        // The beat that fell in (t0, t] is the one the clip struck on.
        const n = beatIndex('hammer', key, t);
        const at = beatTime('hammer', key, n);
        expect(at).toBeGreaterThan(t0);
        expect(at).toBeLessThanOrEqual(t + 1e-9);
        expect(beatSkipped(key, n)).toBe(false);
        blows++;
      });
    }
    expect(blows).toBeGreaterThan(20);
  });

  it('no strokes from idle men, enemies of no concern, far squads, finished works, or past the cap', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 2 });
    fieldwork(world, 'stakes', 0, 100, 100);
    fieldwork(world, 'stakes', 0, 280, 280);
    fieldwork(world, 'stakes', 0, 160, 100, 'done');
    const idle = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 104 }, Math.PI);
    const far = diggers(world, 0, 280, 284, Math.PI);
    const done = diggers(world, 0, 160, 104, Math.PI);
    const scan = new FieldworkScan(world);
    const hits = new Set<number>();
    runFieldScan(scan, 20, 30, 100, 100, 80, (_s, x, z) => {
      for (const sq of [idle, far, done]) for (const so of sq.soldiers) if (Math.hypot(x - so.pos.x, z - so.pos.z) < 0.7) hits.add(sq.id);
    });
    // The idle squad has no dig job and no 'work' action; the far one is out of range; a finished work needs no hands.
    expect(hits.size).toBe(0);
    const busy = diggers(world, 0, 100, 104, Math.PI);
    let most = 0;
    let t = 0;
    for (let k = 0; k < 200; k++) {
      const t0 = t;
      t += 0.05;
      most = Math.max(most, scan.scan(t0, t, 100, 100, 80, () => undefined, 2));
    }
    expect(busy.soldiers.length).toBeGreaterThan(2);
    expect(most).toBe(2);
  });

  it('DigCrew: the work action says who works; a dig job stands in when nobody carries it', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 2 });
    const f = fieldwork(world, 'palisade', 0, 100, 100);
    const sq = world.spawnSquad(0, 'en_billman', { x: 100, z: 103 }, Math.PI);
    const crew = new DigCrew(world);
    expect(crew.begin(sq)).toBe(false);
    sq.soldiers[0]!.action = 'work';
    expect(crew.begin(sq)).toBe(true);
    expect(crew.workOf(sq.soldiers[0]!)).toBe(f);
    // With the action in use, the others (action 'none') are not at work.
    expect(crew.workOf(sq.soldiers[1]!)).toBeNull();
    // Horse and guns never dig.
    const horse = world.spawnSquad(0, 'jp_mounted_samurai', { x: 100, z: 106 }, Math.PI);
    horse.soldiers[0]!.action = 'work';
    expect(crew.begin(horse)).toBe(false);
  });
});

describe('ArmyEffects', () => {
  const setup = (world: World) => {
    const rng = new Rng(3);
    const bits = new Debris(new THREE.Scene(), 256, rng);
    return { fx: new ArmyEffects(world, rng, bits, new FogFilter(world, 0)), bits };
  };

  it('rally, inspire and forced march casts show at the general; works break into bits; disarming sparks', () => {
    const world = foggy();
    const { fx, bits } = setup(world);
    const general = world.spawnSquad(0, 'en_man_at_arms', { x: 50, z: 50 }, 0);
    fx.handle(ev({ kind: 'skillUsed', squad: general.id, owner: 0, skill: 'rally', x: 50, z: 50 }));
    const afterRally = fx.glow.count;
    expect(afterRally).toBeGreaterThanOrEqual(20);
    fx.handle(ev({ kind: 'skillUsed', squad: general.id, owner: 0, skill: 'inspire', x: 50, z: 50 }));
    // Two rings of light, a glow and motes.
    expect(fx.glow.count - afterRally).toBeGreaterThanOrEqual(80);
    const dust = fx.smoke.count;
    fx.handle(ev({ kind: 'skillUsed', squad: general.id, owner: 0, skill: 'forcedMarch', x: 50, z: 50 }));
    expect(fx.smoke.count).toBeGreaterThan(dust);
    const works = fieldwork(world, 'palisade', 1, 60, 60, 'razed');
    fx.handle(ev({ kind: 'fieldworkRazed', fieldwork: works.id, owner: 1, x: 60, z: 60 }));
    expect(bits.count).toBeGreaterThanOrEqual(4);
    fx.handle(ev({ kind: 'fieldworkRazed', fieldwork: 999, owner: 1, x: 60, z: 60 }));
    const g = fx.glow.count;
    fx.handle(ev({ kind: 'trapDisarmed', trap: 1, owner: 1, by: 0, x: 40, z: 40 }));
    expect(fx.glow.count).toBeGreaterThan(g);
  });

  it("Inspire's rings keep to the slope as they run out", () => {
    const map = flatMap(200);
    // A steady ramp up along x: 0.3 m per m.
    for (let iz = 0; iz < map.hd; iz++) for (let ix = 0; ix < map.hw; ix++) map.heights[iz * map.hw + ix] = 5 + ix * map.heightRes * 0.3;
    const world = new World(map, { players: FOUR, seed: 4 });
    const { fx } = setup(world);
    fx.handle(ev({ kind: 'skillUsed', squad: -1, owner: 0, skill: 'inspire', x: 100, z: 100 }));
    const pts: number[][] = [];
    const layer = { push: (x: number, y: number, z: number) => pts.push([x, y, z]) } as unknown as Parameters<ArmyEffects['writeGlow']>[0];
    let rim = 0;
    for (let k = 0; k < 12; k++) {
      fx.update(0.1, 100, 100, 0);
      pts.length = 0;
      fx.writeGlow(layer, 0);
      for (const [x, y, z] of pts) {
        // Ring dots out past the motes: just over the ground under them, uphill and downhill alike.
        if (Math.hypot(x! - 100, z! - 100) < 25) continue;
        rim++;
        expect(Math.abs(y! - (world.surfaceY(x!, z!) + 0.7))).toBeLessThan(1);
      }
    }
    expect(rim).toBeGreaterThan(40);
  });

  it('the rally flourish takes the player colour', () => {
    const world = foggy();
    const { fx } = setup(world);
    // Draw the glow into a stub layer and look at the colours.
    const colours: number[][] = [];
    const layer = { push: (...a: number[]) => colours.push(a.slice(6, 9)) } as unknown as Parameters<ArmyEffects['writeGlow']>[0];
    fx.handle(ev({ kind: 'skillUsed', squad: -1, owner: 1, skill: 'rally', x: 50, z: 50 }));
    fx.update(0.2, 50, 50, 0);
    fx.writeGlow(layer, 0);
    // Player 1 is red: some twinkles are clearly red.
    expect(colours.some(([r, g, b]) => r! > g! * 1.4 && r! > b! * 1.4)).toBe(true);
  });

  it('a forced march raises dust under moving squads near the view, not under squads the viewer cannot see', () => {
    const world = foggy();
    const { fx } = setup(world);
    const marching = world.spawnSquad(0, 'en_man_at_arms', { x: 60, z: 60 }, 0);
    const hidden = world.spawnSquad(1, 'en_man_at_arms', { x: 200, z: 60 }, 0);
    const resting = world.spawnSquad(0, 'en_man_at_arms', { x: 70, z: 120 }, 0);
    for (const sq of [marching, hidden]) {
      sq.speedMult = 1.2;
      sq.moving = true;
      for (const so of sq.soldiers) so.speed = 2;
    }
    resting.speedMult = 1.2;
    for (let k = 0; k < 60; k++) fx.update(1 / 60, 60, 60, 0);
    const own = fx.smoke.count;
    expect(own).toBeGreaterThanOrEqual(5);
    // Only the visible one: the hidden squad near the view adds nothing.
    marching.speedMult = 1;
    fx.smoke.clear();
    for (let k = 0; k < 60; k++) fx.update(1 / 60, 150, 60, 0);
    expect(fx.smoke.count).toBe(0);
    // Strategic zoom: nothing.
    marching.speedMult = 1.2;
    for (let k = 0; k < 60; k++) fx.update(1 / 60, 60, 60, 0.8);
    expect(fx.smoke.count).toBe(0);
  });

  it('men at field work throw dirt and bits on their beat; hidden enemy diggers do not', () => {
    const world = foggy();
    const { fx, bits } = setup(world);
    fieldwork(world, 'trench', 0, 60, 60);
    fieldwork(world, 'trench', 1, 160, 60);
    const own = diggers(world, 0, 60, 64, Math.PI);
    diggers(world, 1, 160, 64, Math.PI);
    const run = (frames: number): void => {
      for (let k = 0; k < frames; k++) {
        world.time += 0.05;
        fx.update(0.05, 110, 60, 0);
      }
    };
    run(300);
    expect(bits.count).toBeGreaterThan(0);
    expect(fx.smoke.count).toBeGreaterThan(0);
    // The own crew stops; only the hidden enemy crew works: its dirt never shows (the last own puffs die away).
    for (const so of own.soldiers) so.action = 'none';
    run(300);
    expect(fx.smoke.count).toBe(0);
  });

  it('works struck by shot throw splinters, dirt or sparks by what they are made of, light hits thinned and capped', () => {
    const world = foggy();
    const { fx, bits } = setup(world);
    const wood = fieldwork(world, 'palisade', 0, 40, 40);
    const earth = fieldwork(world, 'gabion', 0, 60, 40);
    const metal = fieldwork(world, 'wire', 0, 80, 40);
    const hit = (f: Fieldwork, cause: string, damage = 120): SimEvent => ev({ kind: 'fieldworkHit', fieldwork: f.id, owner: f.owner, cause, damage, x: f.x, y: 5.8, z: f.z });
    fx.handle(hit(wood, 'stone'));
    const woodBits = bits.count;
    expect(woodBits).toBeGreaterThanOrEqual(4);
    expect(fx.smoke.count).toBeGreaterThan(0);
    fx.handle(hit(earth, 'roundshot'));
    expect(bits.count).toBeGreaterThan(woodBits);
    const glow = fx.glow.count;
    fx.handle(hit(metal, 'bolt', 20));
    // Steel rings with a flash.
    expect(fx.glow.count).toBeGreaterThan(glow);
    fx.update(0.016, 60, 40, 0);
    // A hail of arrows on a palisade: a few chips, never more than the cap a frame.
    const before = bits.count;
    for (let k = 0; k < 200; k++) fx.handle(hit(wood, 'arrow', 0));
    expect(bits.count - before).toBeGreaterThan(0);
    expect(bits.count - before).toBeLessThanOrEqual(12);
  });

  it('the fog shows hits on own works, on works in sight, and right after a seen shot; not hidden enemy works', () => {
    const world = foggy();
    const fog = new FogFilter(world, 0);
    const at = (owner: number, x: number): SimEvent => ev({ kind: 'fieldworkHit', fieldwork: 1, owner, cause: 'stone', damage: 50, x, y: 6, z: 50 });
    expect(fog.seen(at(0, 250))).toBe(true);
    expect(fog.seen(at(1, 50))).toBe(true);
    expect(fog.seen(at(1, 250))).toBe(false);
  });
});

describe('ObjectiveEffects', () => {
  const setup = (world: World) => {
    const rng = new Rng(4);
    const bits = new Debris(new THREE.Scene(), 256, rng);
    return { fx: new ObjectiveEffects(world, rng, bits, new FogFilter(world, 0)), bits };
  };

  it('finds the edge of a flood zone: flooded vertices next to dry ones', () => {
    // A 5 by 5 block in a 9 by 9 grid: its outline of 16 is the edge.
    const verts: number[] = [];
    for (let z = 2; z < 7; z++) for (let x = 2; x < 7; x++) verts.push(z * 9 + x);
    const edges = Array.from(floodEdges(9, 9, verts));
    expect(edges).toHaveLength(16);
    expect(edges).not.toContain(4 * 9 + 4);
    expect(edges).toContain(2 * 9 + 2);
    // Vertices off the grid are ignored.
    expect(floodEdges(9, 9, [-3, 500])).toHaveLength(0);
    // A river already under water along x = 7: the block's side on it is no edge (no foam on open water).
    const heights = new Float32Array(81).fill(5);
    for (let z = 0; z < 9; z++) heights[z * 9 + 7] = -1;
    const wet = Array.from(floodEdges(9, 9, verts, heights, 0));
    expect(wet).toHaveLength(13);
    for (let z = 3; z <= 5; z++) expect(wet).not.toContain(z * 9 + 6);
    expect(wet).toContain(2 * 9 + 6);
  });

  it('a beacon burns on the tower brazier, where the building renderer stands the model, also on a peak', () => {
    const map = flatMap(200);
    // A cone-shaped hill with its top under the tower.
    for (let iz = 0; iz < map.hd; iz++) {
      for (let ix = 0; ix < map.hw; ix++) {
        const d = Math.hypot(ix * map.heightRes - 100, iz * map.heightRes - 100);
        map.heights[iz * map.hw + ix] = Math.max(5, 25 - 0.5 * d);
      }
    }
    const world = new World(map, { players: FOUR, seed: 4 });
    const { fx } = setup(world);
    const t = building(world, 'signal_tower', 0, 100, 100);
    objective(world, 'signalTower', 0, 100, 100, t.id);
    for (let k = 0; k < 30; k++) fx.update(1 / 60, 100, 100, 0);
    const coals = standLevel(map, t) + SIGNAL_FIRE_Y;
    // The model stands on the hilltop: the highest ground under its footprint.
    expect(coals).toBeCloseTo(world.surfaceY(100, 100) + SIGNAL_FIRE_Y, 3);
    const ys: number[] = [];
    const layer = { push: (_x: number, y: number) => ys.push(y) } as unknown as Parameters<ObjectiveEffects['writeGlow']>[0];
    fx.writeGlow(layer, 0);
    expect(ys.length).toBeGreaterThan(5);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(coals);
    expect(Math.min(...ys)).toBeLessThan(coals + 0.5);
  });

  it('burns beacons on signal towers a player holds, not on free or neutral ones; a faint flare in strategic zoom', () => {
    const world = foggy();
    const { fx } = setup(world);
    const t0 = building(world, 'signal_tower', 0, 50, 50);
    const t1 = building(world, 'signal_tower', 3, 60, 80);
    objective(world, 'signalTower', 0, 50, 50, t0.id);
    objective(world, 'signalTower', 3, 60, 80, t1.id);
    objective(world, 'signalTower', -1, 70, 90);
    for (let k = 0; k < 60; k++) fx.update(1 / 60, 50, 50, 0);
    const near = fx.glow.count;
    expect(near).toBeGreaterThan(10);
    expect(fx.smoke.count).toBeGreaterThan(0);
    // All the fire is at the held tower's top.
    const top = world.surfaceY(50, 50) + structureTop(t0);
    const ys: number[] = [];
    const layer = { push: (_x: number, y: number) => ys.push(y) } as unknown as Parameters<ObjectiveEffects['writeGlow']>[0];
    fx.writeGlow(layer, 0);
    expect(Math.min(...ys)).toBeGreaterThan(top - 1);
    // Strategic zoom: only the flare, far away too.
    fx.glow.clear();
    fx.smoke.clear();
    for (let k = 0; k < 60; k++) fx.update(1 / 60, 390, 390, 0.9);
    expect(fx.glow.count).toBeGreaterThan(0);
    expect(fx.smoke.count).toBe(0);
  });

  it('no beacon shows on an enemy tower the viewer cannot see', () => {
    const world = foggy();
    const { fx } = setup(world);
    const t = building(world, 'signal_tower', 1, 250, 50);
    objective(world, 'signalTower', 1, 250, 50, t.id);
    for (let k = 0; k < 60; k++) fx.update(1 / 60, 250, 50, 0);
    expect(fx.glow.count + fx.smoke.count).toBe(0);
  });

  it('ruins, relics, coins and wonders burst; the gold rush keeps chinking while it runs', () => {
    const world = foggy();
    const { fx, bits } = setup(world);
    fx.handle(ev({ kind: 'ruinExplored', objective: 1, owner: 0, reward: 'tech', x: 40, z: 40 }));
    expect(fx.glow.count).toBeGreaterThanOrEqual(20);
    fx.glow.clear();
    fx.handle(ev({ kind: 'relicTaken', relic: 1, owner: 0, from: -1, x: 40, z: 40 }));
    const taken = fx.glow.count;
    const temple = building(world, 'temple', 0, 60, 60);
    fx.handle(ev({ kind: 'relicHoused', relic: 1, owner: 0, building: temple.id }));
    expect(fx.glow.count - taken).toBeGreaterThan(taken);
    const camp = objective(world, 'mercenaryCamp', -1, 30, 70);
    fx.handle(ev({ kind: 'bribed', objective: camp.id, owner: 0 }));
    expect(bits.count).toBeGreaterThanOrEqual(10);
    const wonder = building(world, 'wonder', 0, 70, 120);
    const g = fx.glow.count;
    fx.handle(ev({ kind: 'wonderDone', building: wonder.id, owner: 0, wonder: 'great_shrine' }));
    expect(fx.glow.count - g).toBeGreaterThanOrEqual(100);
    // A rival's wonder in the fog: nothing.
    const hidden = building(world, 'wonder', 1, 300, 120);
    const g2 = fx.glow.count;
    fx.handle(ev({ kind: 'wonderDone', building: hidden.id, owner: 1, wonder: 'great_shrine' }));
    expect(fx.glow.count).toBe(g2);
    // The gold rush.
    bits.update(10);
    const rush: MapEvent = { id: 5, kind: 'goldRush', target: 0, x: 50, z: 150, announceAt: 0, startAt: 0, state: 'active' };
    world.mapEvents.push(rush);
    for (let k = 0; k < 120; k++) fx.update(1 / 60, 50, 150, 0);
    expect(bits.count).toBeGreaterThanOrEqual(3);
    rush.state = 'over';
    bits.update(10);
    for (let k = 0; k < 120; k++) fx.update(1 / 60, 50, 150, 0);
    expect(bits.count).toBe(0);
  });

  it('the dam bursts, sprays from the breach, then foam runs along the flood edge where the viewer sees it', () => {
    const map = flatMap(400);
    const hw = map.hw;
    const verts: number[] = [];
    // A valley from x 20 to 180, z 100 to 200 (vertices every 4 m).
    for (let iz = 25; iz <= 50; iz++) for (let ix = 5; ix <= 45; ix++) verts.push(iz * hw + ix);
    map.flood = { damX: 100, damZ: 90, damRot: 0, vertices: verts, depth: 2 };
    const world = new World(map, { players: FOUR, seed: 4 });
    world.vision.visible = (_p: number, x: number): boolean => x < 100;
    const { fx } = setup(world);
    expect(fx.edgeCount).toBeGreaterThan(100);
    fx.handle(ev({ kind: 'damBroken', objective: 1, by: 1, x: 90, z: 90 }));
    expect(fx.smoke.count).toBeGreaterThanOrEqual(40);
    expect(fx.flooding).toBe(true);
    // Through the flood: foam appears, only on the side the viewer sees.
    const xs: number[] = [];
    const layer = { push: (x: number) => xs.push(x) } as unknown as Parameters<ObjectiveEffects['writeSmoke']>[0];
    for (let k = 0; k < 200; k++) {
      world.time += 0.05;
      fx.update(0.05, 100, 150, 0);
    }
    fx.smoke.clear();
    for (let k = 0; k < 20; k++) {
      world.time += 0.05;
      fx.update(0.05, 100, 150, 0);
    }
    fx.writeSmoke(layer, 0);
    expect(xs.length).toBeGreaterThan(20);
    expect(Math.max(...xs)).toBeLessThan(104);
    // Long after: calm.
    world.time += 60;
    expect(fx.flooding).toBe(false);
  });
});

describe('materials for milestone 7 structures', () => {
  it('signal towers stand tall, and map sites and wonders never burn', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    const tower = building(world, 'signal_tower', 0, 50, 50);
    const dam = building(world, 'dam', 0, 100, 100);
    const wonder = building(world, 'wonder', 0, 150, 150);
    expect(structureTop(tower)).toBeGreaterThan(8);
    expect(burns(tower)).toBe(false);
    expect(burns(dam)).toBe(false);
    expect(burns(wonder)).toBe(false);
  });

  it('a wonder site rises by its own build time (the WonderDef), not the type entry', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    const w = building(world, 'wonder', 0, 150, 150);
    w.variant = 'great_shrine';
    const full = structureTop(w);
    w.state = 'site';
    w.progress = 900;
    expect(builtShare(w)).toBeCloseTo(0.5);
    expect(structureTop(w)).toBeCloseTo(full * 0.5);
    w.progress = 0;
    expect(structureTop(w)).toBeLessThan(full * 0.2);
    w.progress = 1800;
    expect(structureTop(w)).toBeCloseTo(full);
  });
});

describe('SiegeEffects with the fog of war', () => {
  it('an enemy signal lights only the towers the viewer can see', () => {
    const world = foggy();
    const scene = new THREE.Scene();
    const rng = new Rng(5);
    const sparks = new Sparks(256);
    const combat = new Recipes(world, new Puffs(400, rng), new Puffs(100, rng), sparks, new Debris(scene, 64, rng), rng);
    const siege = new SiegeEffects(scene, world, rng, combat, sparks, new RoundShot(scene, world), new FogFilter(world, 0));
    const seen = building(world, 'watch_fort', 1, 80, 100);
    building(world, 'watch_fort', 1, 140, 100);
    let seq = world.events.lastSeq;
    const push = (e: NewEvent): void => {
      world.events.push(e, 1);
      siege.beginFrame(0, 0, 60, 0);
      seq = world.events.forEachSince(seq, (x: SimEvent) => siege.handle(x));
    };
    push({ kind: 'signal', owner: 1, chain: seen.id, x: 60, z: 100 });
    expect(siege.emitters.count).toBe(1);
  });
});

describe('Effects with the fog of war', () => {
  it('draws nothing for hidden enemies and everything for the viewer', async () => {
    const g = globalThis as { document?: unknown };
    const had = 'document' in g;
    const saved = g.document;
    g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
    try {
      const { Effects } = await import('../src/render/effects/Effects');
      const world = foggy();
      const effects = new Effects(new THREE.Scene(), world);
      const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 4000);
      camera.position.set(150, 80, 0);
      camera.lookAt(150, 5, 100);
      camera.updateMatrixWorld();
      const enemy = world.spawnSquad(1, 'en_man_at_arms', { x: 300, z: 100 }, 0);
      const mine = world.spawnSquad(0, 'en_man_at_arms', { x: 250, z: 100 }, 0);
      world.events.push({ kind: 'shot', shooter: enemy.soldiers[0]!.id, squad: enemy.id, projectile: 70, weapon: 'musket', x: 300, y: 1.4, z: 100 }, 1);
      world.events.push({ kind: 'chargeImpact', squad: enemy.id, target: enemy.id, x: 300, z: 100, force: 6, braced: false }, 1);
      effects.update(1, 1 / 60, camera, 0);
      expect(effects.liveParticles).toBe(0);
      world.events.push({ kind: 'shot', shooter: mine.soldiers[0]!.id, squad: mine.id, projectile: 71, weapon: 'musket', x: 250, y: 1.4, z: 100 }, 2);
      effects.update(1, 1 / 60, camera, 0);
      expect(effects.liveParticles).toBeGreaterThan(0);
      effects.dispose();
    } finally {
      if (had) g.document = saved;
      else delete g.document;
    }
  });
});

describe('Effects frame cost with armies and objectives', () => {
  it.skipIf(!process.env.PERF)('stays within budget with a battle, a siege, armies and objectives running', async () => {
    const g = globalThis as { document?: unknown };
    const had = 'document' in g;
    const saved = g.document;
    g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
    try {
      const { Effects } = await import('../src/render/effects/Effects');
      const map = flatMap(400);
      const verts: number[] = [];
      for (let iz = 30; iz <= 70; iz++) for (let ix = 10; ix <= 90; ix++) verts.push(iz * map.hw + ix);
      map.flood = { damX: 200, damZ: 110, damRot: 0, vertices: verts, depth: 2 };
      const world = new World(map, { players: FOUR, seed: 9 });
      // Half the map in fog: every check really runs.
      world.vision.visible = (_p: number, x: number): boolean => x < 220;
      const squads: Squad[] = [];
      for (let i = 0; i < 40; i++) {
        const sq = world.spawnSquad(i % 2, i % 3 === 0 ? 'eg_fatimid_spear' : 'en_man_at_arms', { x: 60 + (i % 8) * 35, z: 80 + Math.floor(i / 8) * 50 }, 0);
        // A third of them on a forced march.
        if (i % 3 === 1) {
          sq.speedMult = 1.2;
          sq.moving = true;
          for (const so of sq.soldiers) so.speed = 2.2;
        }
        squads.push(sq);
      }
      const works: Fieldwork[] = [];
      for (let i = 0; i < 120; i++) works.push(fieldwork(world, i % 2 === 0 ? 'trench' : 'palisade', i % 2, 100 + (i % 12) * 12, 120 + Math.floor(i / 12) * 8));
      for (let i = 0; i < 4; i++) {
        const t = building(world, 'signal_tower', i % 2, 120 + i * 40, 160);
        objective(world, 'signalTower', i % 2, t.x, t.z, t.id);
      }
      world.mapEvents.push({ id: 1, kind: 'goldRush', target: 0, x: 200, z: 200, announceAt: 0, startAt: 0, state: 'active' });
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
        return { id: nextId++, kind, owner: rng.next() < 0.5 ? 0 : 1, shooter: 1, x, y: 8, z, px: x - speed * 0.05, py: 8.2, pz: z, vx: speed, vy: -2, vz: 0, building: -1 };
      };
      const soldierIds = squads.flatMap((s) => s.soldiers.map((so) => so.id));
      const pick = (): number => soldierIds[Math.floor(rng.next() * soldierIds.length)]!;
      let total = 0;
      let frames = 0;
      world.events.push({ kind: 'damBroken', objective: 1, by: 1, x: 200, z: 110 }, 0);
      for (let f = 0; f < 600; f++) {
        world.time += 1 / 60;
        world.tick = f;
        for (const w of works) w.progress += 0.05;
        const list = world.projectiles;
        while (list.length > 0 && rng.next() < 0.5) {
          const p = list.shift()!;
          const target = rng.next() < 0.5 ? -1 : pick();
          const result = target < 0 ? 'miss' : rng.next() < 0.5 ? 'shield' : 'armor';
          world.events.push({ kind: 'impact', projectile: p.id, projectileKind: p.kind, target, result, x: p.x, y: 5, z: p.z }, f);
        }
        while (list.length < 400) list.push(fly('arrow', 50));
        for (let k = 0; k < 2; k++) list.push(fly('bullet', 300));
        if (f % 20 === 0) list.push(fly('roundshot', 160));
        for (let k = 0; k < 6; k++) {
          const p = fly('bullet', 300);
          const sq = squads[k * 3]!;
          world.events.push({ kind: 'shot', shooter: pick(), squad: sq.id, projectile: p.id, weapon: 'musket', x: p.x, y: 6.45, z: p.z }, f);
        }
        if (f % 30 === 0) world.events.push({ kind: 'shot', shooter: pick(), squad: squads[1]!.id, projectile: -5, weapon: 'cannon', x: 200, y: 6, z: 150 }, f);
        if (f % 60 === 0) world.events.push({ kind: 'chargeImpact', squad: squads[3]!.id, target: squads[4]!.id, x: 210, z: 140, force: 6, braced: false }, f);
        for (let k = 0; k < 6; k++) {
          const result = k % 2 === 0 ? 'shield' : 'armor';
          world.events.push({ kind: 'swing', attacker: pick(), target: pick(), result }, f);
        }
        if (f % 90 === 0) world.events.push({ kind: 'skillUsed', squad: squads[0]!.id, owner: 0, skill: f % 180 === 0 ? 'rally' : 'inspire', x: 120, z: 120 }, f);
        if (f % 120 === 30) world.events.push({ kind: 'fieldworkRazed', fieldwork: works[f % works.length]!.id, owner: 1, x: 150, z: 150 }, f);
        if (f % 150 === 0) world.events.push({ kind: 'relicTaken', relic: 1, owner: 0, from: -1, x: 140, z: 130 }, f);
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
      console.log(`Effects.update: ${avg.toFixed(3)} ms per frame (battle, armies, field works, beacons, flood; CPU only)`);
      expect(avg).toBeLessThan(1.5);
      effects.dispose();
    } finally {
      if (had) g.document = saved;
      else delete g.document;
    }
  });
});
