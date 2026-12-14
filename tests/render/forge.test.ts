// The Forge (play-test round 10b, docs/IDEAS_round10.md section 6): its model per nation and era
// (render/buildings/kit/forge.ts), the pure work helpers (render/forgeWork.ts), the anvil's clink in
// the work scan, the busier chimney, the two smith figures (units/ForgeSmiths.ts, visuals/smiths.ts)
// and the yard's sparks, steam, hearth light and the weapon glints of a finished tier
// (effects/ForgeEffects.ts).

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { localToWorld } from '../../src/core/math';
import type { NationId } from '../../src/data/nations';
import { PAD_Y } from '../../src/render/buildings/kit/parts';
import { buildModel, modelSize } from '../../src/render/buildings/models';
import { FORGE_BUSY_PERIOD, SMOKE_PERIOD } from '../../src/render/effects/chimneys';
import { ForgeEffects } from '../../src/render/effects/ForgeEffects';
import { Puffs } from '../../src/render/effects/Puffs';
import { Sparks } from '../../src/render/effects/Sparks';
import { WorkScan, type WorkKind } from '../../src/render/effects/workSites';
import {
  bellowsPushes,
  FORGE_ANVIL_X,
  FORGE_ANVIL_Z,
  FORGE_SPOTS,
  FORGE_STAND_Y,
  forgeBusy,
  forgeKey,
  forgePoint,
  forgeStrikes,
  quenchOn,
  QUENCH_EVERY,
  smithBeat,
} from '../../src/render/forgeWork';
import { buildVisual } from '../../src/render/units/build';
import { UnitRenderer } from '../../src/render/units/UnitRenderer';
import { smithVisual } from '../../src/render/units/visuals/smiths';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { structureDefaults } from '../../src/sim/structures';
import type { Building } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

const NATIONS: readonly NationId[] = ['japan', 'egypt', 'england', 'rome'];
const RESEARCH = { id: 'bronze_edges', progress: 0, time: 30, paid: {} };

/** A finished Forge of player 0 at (x, z), researching when `busy`. */
function forgeAt(world: World, x: number, z: number, busy: boolean, rot = 0): Building {
  const b: Building = { id: world.newBuildingId(), type: 'forge', owner: 0, city: 1, x, z, rot, state: 'done', progress: 50, integrity: 1200, maxIntegrity: 1200, resource: null, workers: [], queue: [], repeat: null, rally: null, research: busy ? { ...RESEARCH } : null, era: 2, ...structureDefaults('forge') };
  world.addBuilding(b);
  return b;
}

describe('forge models', () => {
  it('every nation and era builds inside its footprint, with vents, within the budget of the big civic models', () => {
    let budget = 0;
    for (const type of ['library', 'temple', 'barracks'] as const) {
      for (const n of NATIONS) for (let era = 1; era <= 4; era++) budget = Math.max(budget, buildModel(type, n, era).triangles);
    }
    for (const n of NATIONS) {
      for (let era = 1; era <= 4; era++) {
        const label = `forge ${n} ${era}`;
        const m = buildModel('forge', n, era);
        const size = modelSize('forge', n, era);
        expect(size, label).toEqual({ w: 9, d: 8 });
        // Authored inside 9 by 8: the safety fit does not scale it.
        expect(m.fit, label).toBe(1);
        expect(m.vents.length, label).toBeGreaterThan(0);
        expect(m.triangles, label).toBeGreaterThan(300);
        expect(m.triangles, label).toBeLessThanOrEqual(budget);
        m.geometry.computeBoundingBox();
        const bb = m.geometry.boundingBox!;
        expect(bb.max.x - bb.min.x, label).toBeLessThanOrEqual(9.001);
        expect(bb.max.z - bb.min.z, label).toBeLessThanOrEqual(8.001);
        expect(m.height, label).toBeLessThan(6.5);
      }
    }
  });

  it('the work spots sit in the yard, inside the footprint, the smiths on the pad', () => {
    expect(FORGE_STAND_Y).toBe(PAD_Y);
    for (const n of NATIONS) {
      const sp = FORGE_SPOTS[n];
      for (const p of [sp.anvil, sp.hearth, sp.quench]) {
        expect(Math.abs(p[0]), n).toBeLessThan(4.5);
        expect(Math.abs(p[2]), n).toBeLessThan(4);
        expect(p[1], n).toBeGreaterThan(0);
      }
      for (const p of [sp.smith, sp.helper]) {
        expect(Math.abs(p[0]), n).toBeLessThan(4.5);
        expect(Math.abs(p[1]), n).toBeLessThan(4);
      }
    }
    // Japan and Egypt work kneeling at a low anvil, England and Rome stand at a high one.
    expect(FORGE_SPOTS.japan.kneel && FORGE_SPOTS.egypt.kneel).toBe(true);
    expect(FORGE_SPOTS.england.kneel || FORGE_SPOTS.rome.kneel).toBe(false);
    expect(FORGE_SPOTS.japan.anvil[1]).toBeLessThan(FORGE_SPOTS.england.anvil[1]);
  });
});

describe('forge work helpers', () => {
  it('beat keys are negative and distinct per Forge and figure', () => {
    const keys = new Set<number>();
    for (let b = 0; b < 50; b++) {
      for (const slot of [0, 1] as const) {
        const k = forgeKey(b, slot);
        expect(k).toBeLessThan(0);
        keys.add(k);
      }
    }
    expect(keys.size).toBe(100);
  });

  it('quenches every 6th blow, before the first beat too', () => {
    expect(QUENCH_EVERY).toBe(6);
    const on = [-12, -6, 0, 6, 12, 18];
    for (let n = -13; n <= 19; n++) expect(quenchOn(n), `${n}`).toBe(on.includes(n));
  });

  it('strikes and pushes only while a finished Forge researches, about once a beat', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 3 });
    const idle = forgeAt(world, 100, 100, false);
    const busy = forgeAt(world, 150, 100, true);
    const site = forgeAt(world, 200, 100, true);
    site.state = 'site';
    expect(forgeBusy(idle)).toBe(false);
    expect(forgeBusy(busy)).toBe(true);
    expect(forgeBusy(site)).toBe(false);
    let strikes = 0;
    let pushes = 0;
    for (let t = 0; t < 60; t += 0.05) {
      expect(forgeStrikes(idle, t, t + 0.05)).toBe(false);
      expect(forgeStrikes(site, t, t + 0.05)).toBe(false);
      expect(bellowsPushes(idle, t, t + 0.05)).toBe(false);
      if (forgeStrikes(busy, t, t + 0.05)) strikes++;
      if (bellowsPushes(busy, t, t + 0.05)) pushes++;
    }
    // A hammer beat of 0.72 s and a hoe beat of 1.4 s over a minute, a few beats skipped.
    expect(strikes).toBeGreaterThan(40);
    expect(strikes).toBeLessThanOrEqual(84);
    expect(pushes).toBeGreaterThan(20);
    expect(pushes).toBeLessThanOrEqual(43);
    expect(smithBeat(busy, 30)).toBeGreaterThan(smithBeat(busy, 10));
  });

  it('places local points on the map by the facing of the Forge', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 3 });
    const b = forgeAt(world, 100, 100, false, Math.PI / 2);
    const out = { x: 0, z: 0 };
    // Facing +x: local +z (the front) points along world +x, local +x along world -z.
    forgePoint(b, 0, 2, out);
    expect(out.x).toBeCloseTo(102, 6);
    expect(out.z).toBeCloseTo(100, 6);
    forgePoint(b, 2, 0, out);
    expect(out.x).toBeCloseTo(100, 6);
    expect(out.z).toBeCloseTo(98, 6);
    // A Forge drawn smaller than its type scales the spots with it.
    b.rot = 0;
    b.w = 4.5;
    forgePoint(b, 2, 0, out);
    expect(out.x).toBeCloseTo(101, 6);
  });
});

describe('the anvil and the chimney', () => {
  it('the work scan rings the anvil (a pick stroke) only while the Forge researches', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 3 });
    const b = forgeAt(world, 100, 100, false);
    const scan = new WorkScan(world);
    const kinds: WorkKind[] = [];
    let n = 0;
    for (let t = 0; t < 20; t += 0.05) n += scan.scan(t, t + 0.05, 100, 100, 50, (kind) => kinds.push(kind));
    expect(n).toBe(0);
    b.research = { ...RESEARCH };
    let lastX = 0;
    for (let t = 20; t < 40; t += 0.05) {
      n += scan.scan(t, t + 0.05, 100, 100, 50, (kind, x) => {
        kinds.push(kind);
        lastX = x;
      });
    }
    expect(n).toBeGreaterThan(10);
    expect(kinds.every((k) => k === 'pick')).toBe(true);
    expect(lastX).toBeCloseTo(100 + FORGE_ANVIL_X, 6);
    expect(FORGE_ANVIL_Z).toBeGreaterThan(0);
    // Out of range: silent.
    expect(scan.scan(40, 60, 250, 250, 50, () => undefined)).toBe(0);
  });

  it('smokes faster while researching', () => {
    expect(SMOKE_PERIOD.forge).toBeDefined();
    expect(FORGE_BUSY_PERIOD).toBeLessThan(SMOKE_PERIOD.forge!);
  });
});

describe('smith visuals', () => {
  it('every nation builds a smith with his hammer and an empty handed helper', () => {
    for (const n of NATIONS) {
      const smith = buildVisual(smithVisual(n, false));
      const helper = buildVisual(smithVisual(n, true));
      expect(smith.heldR, n).not.toBeNull();
      expect(helper.heldR, n).toBeNull();
      for (const v of [smith, helper]) {
        expect(v.triangles, n).toBeGreaterThan(100);
        expect(v.triangles, n).toBeLessThan(1500);
      }
    }
  });
});

/** Player 0's capital with a finished Forge in front of it, a camera over it and a renderer. */
function smithScene(): { world: World; forge: Building; scn: THREE.Scene; frame: (strategic?: number) => void; run: (s: number) => void } {
  const map = flatMap(480);
  map.regions.push({ id: 0, name: 'W', x: 120, z: 360 }, { id: 1, name: 'E', x: 360, z: 120 });
  const world = new World(map, { players: PLAYERS.map((p) => ({ ...p, isHuman: true })), seed: 3 });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  const city = world.getCity(world.player(0).capital)!;
  const th = world.getBuilding(city.townHall)!;
  const p = localToWorld(th, th.rot, 0, 26);
  const forge = placeBuilding(world, 0, 'forge', p.x, p.z, th.rot, city.id, false);
  finishBuilding(world, econOf(world), forge);
  forge.research = { ...RESEARCH };
  const scn = new THREE.Scene();
  const renderer = new UnitRenderer(scn, world);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
  camera.position.set(forge.x + 20, 30, forge.z + 30);
  camera.lookAt(forge.x, 1, forge.z);
  camera.updateMatrixWorld();
  const frame = (strategic = 0): void => renderer.sync(1, 1 / 60, camera, strategic);
  const run = (s: number): void => {
    for (let t = 0; t < Math.round(s / SIM_DT); t++) {
      world.step();
      frame();
    }
  };
  return { world, forge, scn, frame, run };
}

/** Smith figures drawn this frame, and whether every instance matrix is finite. */
function smiths(scn: THREE.Scene): { n: number; finite: boolean } {
  let n = 0;
  let finite = true;
  scn.traverse((o) => {
    if (!(o instanceof THREE.InstancedMesh) || !o.name.startsWith('units:smith') || !o.visible) return;
    n += o.count;
    const m = o.instanceMatrix.array;
    for (let i = 0; i < o.count * 16; i++) if (!Number.isFinite(m[i]!)) finite = false;
  });
  return { n, finite };
}

describe('forge smiths renderer', () => {
  it('draws two figures at a finished Forge, at work or idle, and none at strategic zoom', () => {
    const { forge, scn, run, frame } = smithScene();
    run(3);
    let s = smiths(scn);
    expect(s.n).toBe(2);
    expect(s.finite).toBe(true);
    // With nothing to research they stand and talk, still there.
    forge.research = null;
    run(2);
    s = smiths(scn);
    expect(s.n).toBe(2);
    expect(s.finite).toBe(true);
    frame(1);
    expect(smiths(scn).n).toBe(0);
    frame(0);
    expect(smiths(scn).n).toBe(2);
  });
});

describe('forge effects', () => {
  function fx(world: World): { fx: ForgeEffects; sparks: Sparks; smoke: Puffs; glow: Puffs } {
    const rng = new Rng(5);
    const sparks = new Sparks(4096);
    const smoke = new Puffs(2048, rng);
    const glow = new Puffs(2048, rng);
    return { fx: new ForgeEffects(world, rng, sparks, smoke, glow, null), sparks, smoke, glow };
  }

  it('an idle Forge only glows; at work its blows throw sparks and its quenches steam', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 3 });
    const b = forgeAt(world, 100, 100, false);
    const e = fx(world);
    for (let t = 0.05; t < 5; t += 0.05) e.fx.update(100, 100, 0, t);
    expect(e.glow.count).toBeGreaterThan(0);
    expect(e.sparks.count).toBe(0);
    expect(e.smoke.count).toBe(0);
    b.research = { ...RESEARCH };
    for (let t = 5; t < 25; t += 0.05) e.fx.update(100, 100, 0, t);
    expect(e.sparks.count).toBeGreaterThan(0);
    expect(e.smoke.count).toBeGreaterThan(0);
  });

  it('shows nothing far from the view or at strategic zoom', () => {
    const world = new World(flatMap(600), { players: PLAYERS, seed: 3 });
    forgeAt(world, 100, 100, true);
    const e = fx(world);
    for (let t = 0.05; t < 10; t += 0.05) e.fx.update(500, 500, 0, t);
    for (let t = 10; t < 20; t += 0.05) e.fx.update(100, 100, 1, t);
    expect(e.sparks.count + e.glow.count + e.smoke.count).toBe(0);
  });

  it('a finished Forge tier makes the squads it touches glint, other research does not', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 3 });
    world.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    const e = fx(world);
    e.fx.researchDone(0, 'wheelbarrow');
    e.fx.update(100, 100, 0, 0);
    expect(e.glow.count + e.sparks.count).toBe(0);
    // Another player's tier: not ours.
    e.fx.researchDone(1, 'bronze_edges');
    e.fx.update(100, 100, 0, 0);
    expect(e.glow.count + e.sparks.count).toBe(0);
    // A ranged tier does not touch spearmen.
    e.fx.researchDone(0, 'fletching');
    e.fx.update(100, 100, 0, 0);
    expect(e.glow.count + e.sparks.count).toBe(0);
    e.fx.researchDone(0, 'bronze_edges');
    e.fx.update(100, 100, 0, 0);
    expect(e.glow.count).toBeGreaterThan(0);
    expect(e.sparks.count).toBeGreaterThan(0);
  });
});
