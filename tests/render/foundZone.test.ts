// Play-test round 13 (Rise of Nations borders): while the player places a Town Hall, TerritoryView rings
// the ground where a new city may go (own land and FOUND_REACH past it); otherwise the ring is hidden.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FOUND_REACH } from '../../src/data/buildings';
import { TerritoryView } from '../../src/render/territory/TerritoryView';
import { World } from '../../src/sim/World';
import { addCity } from '../sim/fortsHelpers';
import { flatMap, PLAYERS } from '../sim/helpers';

describe('founding zone ring', () => {
  it('shows only while a Town Hall is placed, about FOUND_REACH past the land', () => {
    const world = new World(flatMap(480), { players: PLAYERS, seed: 1 });
    const city = addCity(world, 0, 200, 240, 0, false);
    const scene = new THREE.Scene();
    const view = new TerritoryView(scene, world);
    view.update(0.1, 0, false);
    expect(scene.getObjectByName('territory-found-zone')).toBeUndefined();

    view.update(0.1, 0, true);
    const zone = scene.getObjectByName('territory-found-zone') as THREE.Mesh;
    expect(zone).toBeDefined();
    expect(zone.visible).toBe(true);
    const pos = zone.geometry.getAttribute('position');
    expect(pos.count).toBeGreaterThan(0);
    const d: number[] = [];
    for (let i = 0; i < pos.count; i++) d.push(Math.hypot(pos.getX(i) - city.x, pos.getZ(i) - city.z));
    d.sort((a, b) => a - b);
    const mid = d[d.length >> 1]!;
    expect(mid).toBeGreaterThan(city.radius + FOUND_REACH - 12);
    expect(mid).toBeLessThan(city.radius + FOUND_REACH + 12);

    view.update(0.1, 0, false);
    expect(zone.visible).toBe(false);
    view.dispose();
  });
});
