// Map sites and milestone 7 buildings (docs/TECH.md 26.6): the signal tower, the dam (whole and
// breached) and the landmark of every holder age build inside their footprint; the renderer draws
// wonders by Building.variant at the WonderDef build time, evolves the landmark with its holder's age,
// paints neutral buildings grey in their city-state's flavour, keeps map sites in their own flavour
// and seats the dam on the banks. Runs three.js without a GPU.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { getWonder } from '../../src/data/wonders';
import { BUILDING_PICK_HEIGHT } from '../../src/input/buildingPick';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { Layer } from '../../src/render/buildings/kit/Mesher';
import { DAM_CREST, SIGNAL_FIRE_Y } from '../../src/render/buildings/kit/sites';
import { buildModel, buildRubbleModel, buildSiteModel, LANDMARK_AGES, NATION_IDS, wonderIndex, type BuildingModel } from '../../src/render/buildings/models';
import { damLevel } from '../../src/render/buildings/placement';
import { structureDefaults } from '../../src/sim/structures';
import type { Building, BuildingState } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap } from '../sim/helpers';

const SIZE = 600;
const EPS = 1e-3;

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
  { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
];

function makeWorld(): World {
  return new World(flatMap(SIZE), { players: PLAYERS, seed: 4 });
}

function add(world: World, type: BuildingTypeId, owner: number, x: number, z: number, state: BuildingState = 'done', variant: string | null = null): Building {
  const def = BUILDINGS[type];
  const w = variant !== null ? getWonder(variant) : undefined;
  const time = w?.buildTime ?? def.buildTime;
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner,
    city: -1,
    x,
    z,
    rot: 0,
    state,
    progress: state === 'site' ? time * 0.5 : time,
    integrity: w?.integrity ?? def.integrity,
    maxIntegrity: w?.integrity ?? def.integrity,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
  };
  b.variant = variant;
  if (w) {
    b.w = w.w;
    b.d = w.d;
  }
  world.addBuilding(b);
  return b;
}

function overview(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
  cam.position.set(SIZE / 2, 700, SIZE / 2 + 1);
  cam.lookAt(SIZE / 2, 0, SIZE / 2);
  cam.updateMatrixWorld();
  return cam;
}

function inside(m: BuildingModel, w: number, d: number): void {
  const pos = m.geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (!Number.isFinite(x + y + z)) throw new Error(`non-finite vertex ${i}`);
    if (Math.abs(x) > w / 2 + EPS || Math.abs(z) > d / 2 + EPS) throw new Error(`vertex ${i} outside: ${x.toFixed(2)}, ${z.toFixed(2)}`);
  }
}

function paintFaces(m: BuildingModel): number {
  const info = m.geometry.getAttribute('bInfo');
  let n = 0;
  for (let i = 0; i < info.count; i++) if (info.getX(i) === 1) n++;
  return n / 3;
}

/** The first visible instanced mesh whose name starts with `prefix`. */
function meshOf(scene: THREE.Scene, prefix: string): THREE.InstancedMesh | null {
  let out: THREE.InstancedMesh | null = null;
  scene.traverse((o) => {
    if (out === null && o.name.startsWith(prefix) && (o as THREE.InstancedMesh).visible) out = o as THREE.InstancedMesh;
  });
  return out;
}

describe('map site models', () => {
  it('signal tower: a stone tower with its brazier on top, in every flavour', () => {
    const def = BUILDINGS.signal_tower;
    for (const nation of NATION_IDS) {
      const m = buildModel('signal_tower', nation, 2);
      inside(m, def.w, def.d);
      expect(m.fit).toBeGreaterThan(0.97);
      expect(m.height).toBeGreaterThan(SIGNAL_FIRE_Y);
      expect(m.height).toBeLessThan(BUILDING_PICK_HEIGHT.signal_tower);
      expect(paintFaces(m)).toBeGreaterThan(4);
      // Ages do not change the tower.
      expect(buildModel('signal_tower', nation, 4).key).toBe(m.key);
    }
    expect(SIGNAL_FIRE_Y).toBeGreaterThan(10);
  });

  it('dam: spans its 40 m footprint with sluices; breached, its ends stand and the middle is down', () => {
    const def = BUILDINGS.dam;
    for (const nation of NATION_IDS) {
      const whole = buildModel('dam', nation, 2);
      inside(whole, def.w, def.d);
      expect(whole.fit).toBeGreaterThan(0.97);
      expect(whole.height).toBeLessThan(BUILDING_PICK_HEIGHT.dam);
      expect(paintFaces(whole)).toBeGreaterThan(4);
      const ruin = buildRubbleModel('dam', nation, 2);
      inside(ruin, def.w, def.d);
      expect(ruin.height).toBeLessThan(whole.height);
      // Highest point near each end reaches the crest; nothing in the middle span does.
      const pos = ruin.geometry.getAttribute('position');
      let end = -Infinity;
      let mid = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        const x = Math.abs(pos.getX(i));
        const y = pos.getY(i);
        if (x > 12 && x < 17) end = Math.max(end, y);
        if (x < 6) mid = Math.max(mid, y);
      }
      expect(end).toBeGreaterThanOrEqual(DAM_CREST - 0.01);
      expect(mid).toBeLessThan(DAM_CREST - 2);
      for (const m of [whole, ruin]) m.geometry.dispose();
    }
  });

  it('landmark: a distinct model for each holder age 1 to 5, in every flavour', () => {
    const def = BUILDINGS.landmark;
    for (const nation of NATION_IDS) {
      const keys = new Set<number>();
      const tris = new Set<number>();
      for (let age = 1; age <= LANDMARK_AGES; age++) {
        const m = buildModel('landmark', nation, 1, age);
        inside(m, def.w, def.d);
        expect(m.fit, `${nation} ${age}`).toBeGreaterThan(0.97);
        expect(m.height, `${nation} ${age}`).toBeGreaterThan(3);
        expect(m.height, `${nation} ${age}`).toBeLessThan(BUILDING_PICK_HEIGHT.landmark);
        expect(paintFaces(m), `${nation} ${age}`).toBeGreaterThan(2);
        expect(m.variant).toBe(age);
        keys.add(m.key);
        tris.add(m.triangles);
        m.geometry.dispose();
      }
      expect(keys.size).toBe(LANDMARK_AGES);
      expect(tris.size).toBe(LANDMARK_AGES);
    }
    // The stone circle grows with each age.
    expect(buildModel('landmark', 'england', 1, 3).height).toBeGreaterThan(buildModel('landmark', 'england', 1, 1).height);
  });

  it('sites of map buildings build with scaffolding', () => {
    for (const [type, variant] of [
      ['signal_tower', -1],
      ['landmark', 3],
      ['dam', -1],
    ] as const) {
      const site = buildSiteModel(type, 'egypt', 2, variant);
      inside(site, BUILDINGS[type].w, BUILDINGS[type].d);
      const info = site.geometry.getAttribute('bInfo');
      let extra = 0;
      for (let i = 0; i < info.count; i++) if (info.getY(i) === Layer.Site) extra++;
      expect(extra / 3, type).toBeGreaterThan(50);
    }
  });
});

describe('BuildingRenderer: wonders, landmarks, neutral buildings and sites', () => {
  it('draws a wonder by its variant at its own size and build time, whoever owns it', () => {
    const world = makeWorld();
    const scene = new THREE.Scene();
    const site = add(world, 'wonder', 0, 300, 300, 'site', 'great_pyramid');
    const r = new BuildingRenderer(scene, world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    const m = r.displayedModel(site.id)!;
    expect(m.variant).toBe(wonderIndex('great_pyramid'));
    expect(m.nation).toBe('egypt');
    expect(m.w).toBe(26);
    // Half its worker-seconds done: the clip stands at half the model's height.
    const mesh = meshOf(scene, 'sites:wonder')!;
    expect(mesh).not.toBeNull();
    const clip = (mesh.geometry.getAttribute('iData') as THREE.BufferAttribute).getW(0);
    expect(clip).toBeCloseTo(0.12 + (m.height - 0.12) * 0.5, 1);
    // Stretched only by its own footprint over the WonderDef size (1 here).
    expect(Math.hypot(mesh.instanceMatrix.array[0]!, mesh.instanceMatrix.array[2]!)).toBeCloseTo(1);
    // Finished: the main model; an age-up does not change it.
    site.state = 'done';
    site.progress = getWonder('great_pyramid')!.buildTime;
    for (let k = 0; k < 5; k++) r.sync(0, 1 / 30, cam, 0);
    expect(meshOf(scene, 'buildings:wonder')).not.toBeNull();
    site.era = 3;
    r.sync(0, 1 / 60, cam, 0);
    expect(r.displayedModel(site.id)).toBe(m);
    // A wonder without a variant shows its owner's wonder of the era.
    const plain = add(world, 'wonder', 1, 150, 150);
    r.sync(0, 1 / 60, cam, 0);
    expect(r.displayedModel(plain.id)!.variant).toBe(wonderIndex('stonehenge'));
    r.dispose();
  });

  it('evolves the landmark with its holder: stone circle for the neutral side, then the holder age', () => {
    const world = makeWorld();
    const lm = add(world, 'landmark', 2, 300, 300);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.displayedModel(lm.id)!.variant).toBe(1);
    world.playerStates[0]!.age = 3;
    lm.owner = 0;
    r.sync(0, 1 / 60, cam, 0);
    expect(r.displayedModel(lm.id)!.variant).toBe(3);
    expect(r.displayedModel(lm.id)!.nation).toBe('japan');
    world.playerStates[0]!.age = 5;
    r.sync(0, 1 / 60, cam, 0);
    expect(r.displayedModel(lm.id)!.variant).toBe(5);
    r.dispose();
  });

  it('paints neutral buildings grey in their city-state flavour; map sites keep their own flavour', () => {
    const world = makeWorld();
    world.map.sites.push({ kind: 'cityState', x: 200, z: 200, rot: 0, nation: 'egypt' });
    const scene = new THREE.Scene();
    const hall = add(world, 'town_hall', 2, 210, 205);
    const tower = add(world, 'signal_tower', 2, 230, 180);
    const r = new BuildingRenderer(scene, world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.displayedModel(hall.id)!.nation).toBe('egypt');
    const mesh = meshOf(scene, 'buildings:town_hall')!;
    const data = mesh.geometry.getAttribute('iData') as THREE.BufferAttribute;
    const grey = new THREE.Color().setHex(NEUTRAL_COLOR);
    expect(data.getX(0)).toBeCloseTo(grey.r, 4);
    expect(data.getY(0)).toBeCloseTo(grey.g, 4);
    expect(data.getZ(0)).toBeCloseTo(grey.b, 4);
    const before = r.displayedModel(tower.id)!;
    expect(before.nation).toBe('egypt');
    expect(before.era).toBe(2);
    // Taken by a player: the tower keeps its look and flies their colour.
    tower.owner = 1;
    world.playerStates[1]!.age = 5;
    r.sync(0, 1 / 60, cam, 0);
    expect(r.displayedModel(tower.id)).toBe(before);
    r.dispose();
  });

  it('seats the dam with its crest on the banks, above the water', () => {
    const world = makeWorld();
    const map = world.map;
    // A river valley along z through x = 300: banks at 5 m, the bed at -2 m.
    for (let iz = 0; iz < map.hd; iz++) {
      for (let ix = 0; ix < map.hw; ix++) {
        const x = ix * map.heightRes;
        map.heights[iz * map.hw + ix] = Math.abs(x - 300) < 12 ? -2 : 5;
      }
    }
    const y = damLevel(map, 300, 300, 0, 40);
    expect(y).toBeGreaterThan(3.5);
    expect(y).toBeGreaterThan(map.waterLevel + 1);
    const dam = add(world, 'dam', 2, 300, 300);
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    r.sync(0, 1 / 60, overview(), 0);
    const mesh = meshOf(scene, 'buildings:dam')!;
    expect(mesh.instanceMatrix.array[13]).toBeCloseTo(y, 4);
    dam.state = 'razed';
    r.sync(0, 1 / 60, overview(), 0);
    expect(meshOf(scene, 'ruins:dam')).not.toBeNull();
    r.dispose();
  });

  it('shows a wonder placement ghost of the asked variant', () => {
    const world = makeWorld();
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    expect(() => r.setGhost('wonder', 0, 300, 300, 0, true, 'white_heron')).not.toThrow();
    expect(() => r.setGhost('wonder', 1, 300, 300, 0, false)).not.toThrow();
    expect(() => r.setGhost('landmark', 0, 300, 300, 0, true)).not.toThrow();
    expect(scene.getObjectByName('building-ghost')!.visible).toBe(true);
    r.setGhost(null, 0, 0, 0, 0, false);
    expect(scene.getObjectByName('building-ghost')!.visible).toBe(false);
    r.dispose();
  });
});
