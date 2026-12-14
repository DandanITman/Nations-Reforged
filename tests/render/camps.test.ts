// Siege camp looks (play-test round 5): the camp model per nation and era (kit/camp.ts) and its site,
// and the ground rings (render/camps/CampView.ts): the progress ring while it goes up, the rest radius
// once it stands, both gone when it is struck.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import { BUILDING_PICK_HEIGHT } from '../../src/input/buildingPick';
import { buildModel, buildSiteModel, NATION_IDS } from '../../src/render/buildings/models';
import { CampView } from '../../src/render/camps/CampView';
import { castSkill } from '../../src/sim/generals';
import { flatWorld, run } from '../sim/combatHelpers';

describe('siege camp model', () => {
  it('fits its footprint, stays under its pick box, smokes from the fire pit and wears player colour', () => {
    for (const nation of NATION_IDS) {
      for (let era = 1; era <= 4; era++) {
        const label = `${nation} ${era}`;
        const m = buildModel('siege_camp', nation, era);
        expect(m.fit, label).toBe(1);
        expect(m.height, label).toBeLessThanOrEqual(BUILDING_PICK_HEIGHT.siege_camp);
        expect(m.height, label).toBeGreaterThan(3);
        // One vent, low over the fire in the middle.
        expect(m.vents.length, label).toBe(3);
        expect(Math.hypot(m.vents[0]!, m.vents[2]!), label).toBeLessThan(0.1);
        expect(m.vents[1]!, label).toBeLessThan(2);
        // Some faces take the owner's colour (bInfo paint = 1).
        const info = m.geometry.getAttribute('bInfo') as THREE.BufferAttribute;
        let painted = 0;
        for (let i = 0; i < info.count; i++) if (info.getX(i) > 0.5) painted++;
        expect(painted, label).toBeGreaterThan(30);
        const site = buildSiteModel('siege_camp', nation, era);
        expect(site.triangles, label).toBeGreaterThan(m.triangles);
      }
    }
  });
});

describe('siege camp rings', () => {
  it('a progress ring while it goes up, the rest ring once it stands, none once struck', () => {
    const world = flatWorld(31);
    const r = world.player(0).resources;
    r.food = 500;
    r.timber = 500;
    const g = world.spawnSquad(0, 'jp_taisho', { x: 100, z: 100 }, 0);
    const scene = new THREE.Scene();
    const view = new CampView(scene, world);
    view.viewer = 0;
    run(world, 0.1);
    view.sync(0);
    expect(view.count).toBe(0);
    expect(castSkill(world, g, 'siegeCamp')).toBe(true);
    run(world, 5);
    view.sync(0);
    expect(view.count).toBe(1);
    const progress = scene.getObjectByName('camp-progress-ring') as THREE.Mesh;
    const rest = scene.getObjectByName('camp-rest-ring') as THREE.Mesh;
    expect(progress.visible).toBe(true);
    expect(rest.visible).toBe(false);
    // About a third of the way round after 5 s of 15.
    const share = progress.geometry.drawRange.count / progress.geometry.getIndex()!.count;
    expect(share).toBeGreaterThan(0.25);
    expect(share).toBeLessThan(0.45);
    // An enemy viewer far off sees neither.
    view.viewer = 1;
    view.sync(0);
    expect(progress.visible).toBe(false);
    view.viewer = 0;
    run(world, BUILDINGS.siege_camp.buildTime);
    view.sync(0);
    expect(progress.visible).toBe(false);
    expect(rest.visible).toBe(true);
    // Faded out in strategic zoom.
    view.sync(1);
    expect(rest.visible).toBe(false);
    view.sync(0);
    expect(castSkill(world, g, 'siegeCamp')).toBe(true);
    run(world, 0.1);
    view.sync(0);
    expect(view.count).toBe(0);
    expect(scene.getObjectByName('camp-rest-ring')).toBeUndefined();
    view.dispose();
  });
});
