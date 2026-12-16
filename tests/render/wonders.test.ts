// Wonder models (docs/TECH.md 26.6): every WonderDef of eras 1 to 3 and every Great Wonder builds finite,
// grand geometry inside its own footprint (the WonderDef size), shows the owner's colour, rises as a
// site with scaffolding and a crane, leaves rubble when razed, and keys its own model whoever owns it.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import { NATIONS } from '../../src/data/nations';
import { WONDERS } from '../../src/data/wonders';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { structureDefaults } from '../../src/sim/structures';
import type { Building, BuildingState } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';
import { BUILDING_PICK_HEIGHT } from '../../src/input/buildingPick';
import { Layer, TWO_SIDED } from '../../src/render/buildings/kit/Mesher';
import { hasWonderModel } from '../../src/render/buildings/kit/wonders';
import { buildModel, buildRubbleModel, buildSiteModel, KEY_COUNT, ModelCache, MODEL_KEYS, NATION_IDS, variantKey, wonderIndex, wonderOf, type BuildingModel } from '../../src/render/buildings/models';

const EPS = 1e-3;

function checkGeometry(m: BuildingModel, w: number, d: number): void {
  const g = m.geometry;
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const info = g.getAttribute('bInfo');
  expect(pos.count).toBeGreaterThan(0);
  expect(pos.count % 3).toBe(0);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new Error(`non-finite vertex ${i}`);
    if (Math.abs(x) > w / 2 + EPS || Math.abs(z) > d / 2 + EPS) throw new Error(`vertex ${i} outside footprint: ${x.toFixed(3)}, ${z.toFixed(3)}`);
    if (!Number.isFinite(nor.getX(i) + nor.getY(i) + nor.getZ(i))) throw new Error(`bad normal ${i}`);
    const layer = Math.round(info.getY(i));
    const flag = info.getY(i) - layer;
    if (layer !== Layer.Core && layer !== Layer.Prop && layer !== Layer.Site) throw new Error(`bad layer ${layer}`);
    if (flag !== 0 && flag !== TWO_SIDED) throw new Error(`bad two-sided flag ${flag}`);
  }
}

function playerVerts(m: BuildingModel): number {
  const info = m.geometry.getAttribute('bInfo');
  let n = 0;
  for (let i = 0; i < info.count; i++) if (info.getX(i) === 1) n++;
  return n;
}

describe('wonder models', () => {
  it('every wonder of the data has an authored model', () => {
    expect(WONDERS.length).toBe(4 * Object.keys(NATIONS).length);
    for (const def of WONDERS) expect(hasWonderModel(def.id), def.id).toBe(true);
  });

  for (const def of WONDERS) {
    it(`${def.name} (${def.nation}) builds inside its ${def.w} x ${def.d} footprint`, () => {
      const v = wonderIndex(def.id);
      // The owner's nation and era do not change the wonder's own model.
      for (const nation of NATION_IDS) {
        expect(variantKey('wonder', nation, 2, v)).toBe(variantKey('wonder', def.nation, 1, v));
      }
      const m = buildModel('wonder', def.nation, 1, v);
      expect(m.w).toBe(def.w);
      expect(m.d).toBe(def.d);
      checkGeometry(m, def.w, def.d);
      expect(m.fit, `${def.id} fit`).toBeGreaterThan(0.97);
      // Grand: taller than a Town Hall's banner line, yet inside the pick box; low poly.
      expect(m.height, def.id).toBeGreaterThan(6);
      expect(m.height, def.id).toBeLessThan(BUILDING_PICK_HEIGHT.wonder);
      expect(m.triangles, def.id).toBeGreaterThan(400);
      expect(m.triangles, def.id).toBeLessThan(16000);
      // Player-colour banners.
      expect(playerVerts(m) / 3, def.id).toBeGreaterThan(4);
      // The Great Wonders are the biggest of their nation.
      if (def.era === 0) {
        for (const other of WONDERS.filter((x) => x.nation === def.nation && x.era !== 0)) {
          const o = buildModel('wonder', other.nation, 1, wonderIndex(other.id));
          expect(m.radius, `${def.id} vs ${other.id}`).toBeGreaterThan(o.radius * 0.95);
          o.geometry.dispose();
        }
      }
      m.geometry.dispose();
    });
  }

  it('sites rise with scaffolding and a crane; razed wonders leave lower rubble', () => {
    for (const def of WONDERS) {
      const v = wonderIndex(def.id);
      const site = buildSiteModel('wonder', def.nation, 1, v);
      checkGeometry(site, def.w, def.d);
      const info = site.geometry.getAttribute('bInfo');
      let extra = 0;
      for (let i = 0; i < info.count; i++) if (info.getY(i) === Layer.Site) extra++;
      expect(extra / 3, def.id).toBeGreaterThan(300);
      const whole = buildModel('wonder', def.nation, 1, v);
      const ruin = buildRubbleModel('wonder', def.nation, 1, v);
      checkGeometry(ruin, def.w, def.d);
      expect(ruin.height, def.id).toBeLessThan(whole.height);
      for (const m of [site, whole, ruin]) m.geometry.dispose();
    }
  });

  it('a wonder without a variant shows its nation wonder of the era', () => {
    expect(wonderOf('japan', 1, -1).id).toBe('great_shrine');
    expect(wonderOf('egypt', 2, -1).id).toBe('karnak');
    expect(wonderOf('england', 3, -1).id).toBe('crystal_palace');
    expect(wonderOf('egypt', 4, -1).id).toBe('great_pyramid');
    expect(wonderOf('japan', 1, wonderIndex('westminster')).id).toBe('westminster');
    expect(wonderIndex('nope')).toBe(-1);
    expect(wonderIndex(null)).toBe(-1);
  });

  it('variant keys sit after the plain keys and the cache keeps one model per wonder', () => {
    const cache = new ModelCache();
    const seen = new Set<number>();
    for (const def of WONDERS) {
      const k = variantKey('wonder', def.nation, 1, wonderIndex(def.id));
      expect(k).toBeGreaterThanOrEqual(MODEL_KEYS);
      expect(k).toBeLessThan(KEY_COUNT);
      seen.add(k);
    }
    expect(seen.size).toBe(WONDERS.length);
    const v = wonderIndex('lighthouse');
    const a = cache.model('wonder', 'japan', 1, v);
    expect(cache.model('wonder', 'england', 3, v)).toBe(a);
    expect(a.nation).toBe('egypt');
    expect(cache.built).toBe(1);
    cache.dispose();
  });
});

const SIZE = 600;

function addBuilding(world: World, type: BuildingTypeId, owner: number, x: number, z: number, state: BuildingState, era: number, variant: string | null = null): Building {
  const def = BUILDINGS[type];
  const w = variant !== null ? WONDERS.find((d) => d.id === variant) : undefined;
  const time = w?.buildTime ?? def.buildTime;
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner,
    city: 1,
    x,
    z,
    rot: 0.3,
    state,
    progress: state === 'site' ? time * 0.4 : time,
    integrity: w?.integrity ?? def.integrity,
    maxIntegrity: w?.integrity ?? def.integrity,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era,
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

/** 150 city buildings and forts for two players and 6 wonders (one a site). */
function populate(world: World): void {
  const types = (Object.keys(BUILDINGS) as BuildingTypeId[]).filter((t) => BUILDINGS[t].kind === 'normal' || BUILDINGS[t].kind === 'fort');
  let i = 0;
  for (let gz = 0; gz < 10; gz++) {
    for (let gx = 0; gx < 15; gx++) {
      const type = types[i % types.length]!;
      const state: BuildingState = i % 13 === 5 ? 'site' : i % 29 === 7 ? 'razed' : 'done';
      if (type === 'farm') {
        const b = addBuilding(world, type, i % 2, 40 + gx * 35, 60 + gz * 50, state, 1 + (i % 2));
        b.workers.push(1);
      } else addBuilding(world, type, i % 2, 40 + gx * 35, 60 + gz * 50, state, 1 + (i % 2));
      i++;
    }
  }
  const ids = ['great_shrine', 'white_heron', 'great_pyramid', 'karnak', 'westminster', 'crystal_palace'];
  ids.forEach((id, k) => addBuilding(world, 'wonder', k % 2, 80 + k * 90, 575, k === 3 ? 'site' : 'done', 2, id));
}

function overview(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
  cam.position.set(SIZE / 2, 700, SIZE / 2 + 1);
  cam.lookAt(SIZE / 2, 0, SIZE / 2);
  cam.updateMatrixWorld();
  return cam;
}

describe('wonders in the building renderer', () => {
  it('draws 150 buildings and 6 wonders in a few dozen draw calls', () => {
    const world = new World(flatMap(SIZE), { players: PLAYERS, seed: 3 });
    populate(world);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    r.sync(0, 1 / 60, overview(), 0);
    expect(r.drawnModels).toBeGreaterThanOrEqual(156);
    expect(r.drawCalls).toBeLessThan(80);
    r.dispose();
  });

  it.skipIf(!process.env.PERF)('syncs 150 buildings and 6 wonders in under 1 ms', () => {
    const world = new World(flatMap(SIZE), { players: PLAYERS, seed: 3 });
    populate(world);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    r.setViewer(0);
    const cam = overview();
    r.setSelected(world.buildings.slice(0, 6).map((b) => b.id));
    for (let k = 0; k < 120; k++) r.sync(0, 1 / 60, cam, 0.1);
    const n = 600;
    const t0 = performance.now();
    for (let k = 0; k < n; k++) r.sync(0, 1 / 60, cam, 0.1);
    const ms = (performance.now() - t0) / n;
    expect(ms).toBeLessThan(1);
  });
});
