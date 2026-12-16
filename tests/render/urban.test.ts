import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { World } from '../../src/sim/World';
import { foundCity } from '../../src/sim/economy/growth';
import { placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { TerritoryView } from '../../src/render/territory/TerritoryView';
import { FORT_PLAYERS, flat } from '../sim/fortsHelpers';
import { buildModel, hallVariant, HALL_LEVELS, KEY_COUNT } from '../../src/render/buildings/models';

function start(nation: 'byzantines' | 'kievan_rus') {
  const world = new World(flat(384), { seed: 11, players: [{ ...FORT_PLAYERS[0]!, nation }] });
  foundCity(world, econOf(world), placeBuilding(world, 0, 'town_hall', 190, 190, 0, -1, true), true);
  const scene = new THREE.Scene();
  return { scene, view: new TerritoryView(scene, world) };
}

describe('City building visuals', () => {
  it('looks different at every floor and keeps the palace, plaza and Sich distinct', () => {
    const hall = hallVariant(1, false);
    const models = [
      ...[-1, 1, 2].map(i => buildModel('market', 'byzantines', 2, i)),
      buildModel('town_hall', 'byzantines', 2, hall),
      buildModel('town_hall', 'byzantines', 2, hall + 2 * HALL_LEVELS),
      buildModel('town_hall', 'kievan_rus', 2, hall),
      buildModel('stable', 'kievan_rus', 2),
      buildModel('stable', 'kievan_rus', 2, 1),
    ];
    expect(new Set(models.map(m => m.key)).size).toBe(models.length);
    for (const m of models) {
      expect(m.key).toBeLessThan(KEY_COUNT);
      expect(Number.isFinite(m.height)).toBe(true);
      m.geometry.dispose();
    }
    expect(models[2]!.height).toBeGreaterThan(models[1]!.height);
    expect(models[1]!.height).toBeGreaterThan(models[0]!.height);
    expect(models[4]!.height).toBeGreaterThan(models[3]!.height);
    expect(models[7]!.triangles).toBeGreaterThan(models[6]!.triangles);
  });

  it('shows a green core when placing a house and a larger band for a new plaza', () => {
    const { scene, view } = start('byzantines');
    const district = scene.getObjectByName('district-zone') as THREE.Mesh;
    expect(district.visible).toBe(false);
    view.update(.1, 0, false, 'house');
    expect(district.visible).toBe(true);
    district.geometry.computeBoundingBox();
    const edge = district.geometry.boundingBox!.max.x;
    view.update(.1, 0, true, 'town_hall');
    district.geometry.computeBoundingBox();
    expect(district.geometry.boundingBox!.max.x).toBeGreaterThan(edge);
    view.update(.1, 0, false, 'farm');
    expect(district.visible).toBe(false);
    view.dispose();
  });

  it('lays out four avenues without creating free intercity trade roads', () => {
    const { scene, view } = start('kievan_rus');
    expect(scene.getObjectsByProperty('name', 'cityfort-avenue')).toHaveLength(4);
    expect(view.roadView.count).toBe(0);
    view.dispose();
  });
});
