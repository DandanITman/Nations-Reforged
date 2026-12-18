import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import { Selection } from '../../src/input/Selection';
import { Markers } from '../../src/render/Markers';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';
import { structureDefaults } from '../../src/sim/structures';
import { setupSkirmish } from '../../src/game/skirmish';
import { flat, FORT_PLAYERS } from '../sim/fortsHelpers';

function building(world: World, type: BuildingTypeId, owner: number): Building {
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner,
    city: -1,
    x: 100,
    z: 100,
    rot: 0,
    state: 'done',
    progress: 0,
    integrity: 1500,
    maxIntegrity: 1500,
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

function setup() {
  const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
  const scene = new THREE.Scene();
  const markers = new Markers(scene, world);
  markers.setHumanPlayer(0);
  const selection = new Selection();
  const flag = (): boolean => scene.getObjectByName('marker-rally-flag')!.visible;
  const line = (): number => {
    const m = scene.getObjectByName('marker-rally-line') as THREE.InstancedMesh;
    return m.visible ? m.count : 0;
  };
  const step = (n = 1): void => {
    for (let i = 0; i < n; i++) markers.update(selection, 1, 1 / 60, 0);
  };
  return { world, markers, selection, flag, line, step };
}

describe('rally flag', () => {
  it('previews the actual camp move on a pending flag and restores ordinary flags on selection change', () => {
    const world = new World(flat(520), { seed:7, players:[
      {...FORT_PLAYERS[0]!,nation:'mongols'}, {...FORT_PLAYERS[1]!,isHuman:true},
    ] });
    setupSkirmish(world);
    const scene = new THREE.Scene();
    const markers = new Markers(scene, world);
    markers.setHumanPlayer(0);
    const selection = new Selection();
    const city = world.getCity(world.player(0).capital)!;
    const hall = world.getBuilding(city.townHall)!;
    const flag = scene.getObjectByName('marker-rally-flag')!;
    const color = (mesh: THREE.Object3D) => (mesh as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.color.getHex();
    const draw = () => {
      markers.update(selection,1,1/60,0);
      expect(flag.visible).toBe(true);
      return color(flag.children[1]!);
    };
    selection.selectBuilding(hall.id);
    markers.showRally(hall.id,hall.x+15,hall.z);
    expect(draw()).toBe(0xff3f37);
    markers.showRally(hall.id,hall.x+100,hall.z);
    expect(draw()).toBe(0x45ff75);
    expect(color(scene.getObjectByName('marker-rally-ring')!)).toBe(0x45ff75);
    expect(hall.rally).toBeNull();
    city.bell = true;
    expect(draw()).toBe(0xff3f37);
    const barracks = building(world,'barracks',0);
    selection.selectBuilding(barracks.id);
    barracks.rally = {x:120,z:140};
    expect(draw()).toBe(world.players[0]!.color);
    expect(color(scene.getObjectByName('marker-rally-ring')!)).toBe(0xf4faff);
  });

  it('shows a new rally point at once, then follows the sim', () => {
    const { world, markers, selection, flag, line, step } = setup();
    const b = building(world, 'barracks', 0);
    selection.selectBuilding(b.id);
    step();
    expect(flag()).toBe(false);

    markers.showRally(b.id, 120, 140);
    step();
    expect(flag()).toBe(true);
    expect(line()).toBeGreaterThan(3);

    // The sim never confirmed it: the pending flag goes away.
    step(60);
    expect(flag()).toBe(false);

    b.rally = { x: 120, z: 140 };
    step();
    expect(flag()).toBe(true);
    selection.clear();
    step();
    expect(flag()).toBe(false);
    expect(line()).toBe(0);
  });

  it('never shows for enemy buildings or buildings that train nothing', () => {
    const { world, selection, flag, step } = setup();
    const enemy = building(world, 'barracks', 1);
    enemy.rally = { x: 130, z: 130 };
    selection.selectBuilding(enemy.id);
    step();
    expect(flag()).toBe(false);
    const farm = building(world, 'farm', 0);
    farm.rally = { x: 130, z: 130 };
    selection.selectBuilding(farm.id);
    step();
    expect(flag()).toBe(false);
  });
});
