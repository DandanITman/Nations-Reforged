// Fog of war on buildings (docs/TECH.md 24.5 and 24.7): with a viewer set, enemy buildings show only
// once seen, stay as last seen while out of sight (even razed or gone in the sim), follow the sim again
// when seen; own and allied buildings always show; an enemy's age-up ring is not shown. A stand-in
// vision drives what player 0 sees. Runs three.js without a GPU.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import type { PlayerInfo } from '../../src/data/players';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { footprintVisible } from '../../src/render/buildings/fog';
import { setFootprint } from '../../src/sim/cities/footprint';
import { structureDefaults } from '../../src/sim/structures';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addCity } from '../sim/fortsHelpers';
import { flatMap } from '../sim/helpers';

const SIZE = 600;

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
  { id: 2, name: 'C', nation: 'egypt', color: 0xe0b81f, isHuman: false, team: 7 },
  { id: 3, name: 'D', nation: 'japan', color: 0x2e9e4f, isHuman: false, team: 7 },
];

interface Fog {
  /** What player 0 sees now. */
  sees: (x: number, z: number) => boolean;
  /** Call after changing `sees` (a vision rebuild). */
  bump(): void;
}

/** A stand-in vision: player `watched` sees where `sees` says; everyone else sees everything. */
function installFog(world: World, watched = 0): Fog {
  const seen = new Set<number>();
  let version = 1;
  const fog: Fog = {
    sees: () => false,
    bump: () => {
      version++;
    },
  };
  const at = (p: number, x: number, z: number): boolean => p !== watched || fog.sees(x, z);
  Object.assign(world.vision, {
    visible: at,
    explored: at,
    squadVisible: () => true,
    buildingSeen: (p: number, b: Building): boolean => {
      if (p !== watched || b.owner === watched) return true;
      if (fog.sees(b.x, b.z)) seen.add(b.id);
      return seen.has(b.id);
    },
    version: () => version,
  });
  return fog;
}

function add(world: World, type: BuildingTypeId, owner: number, x: number, z: number): Building {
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
    integrity: def.integrity,
    maxIntegrity: def.integrity,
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

function overview(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
  cam.position.set(SIZE / 2, 700, SIZE / 2 + 1);
  cam.lookAt(SIZE / 2, 0, SIZE / 2);
  cam.updateMatrixWorld();
  return cam;
}

function visibleMesh(scene: THREE.Scene, prefix: string): boolean {
  let found = false;
  scene.traverse((o) => {
    if (o.name.startsWith(prefix) && (o as THREE.InstancedMesh).visible) found = true;
  });
  return found;
}

describe('building fog of war', () => {
  it('joins short Khmer galleries when nav cells at the ends overlap the building pads', () => {
    const world = new World(flatMap(SIZE), {seed:3,players:[{...PLAYERS[0]!,nation:'khmer'}]});
    const scene = new THREE.Scene(), r = new BuildingRenderer(scene,world);
    const temple = add(world,'temple',0,300,300.7);
    const court = add(world,'stable',0,300,312.35);
    court.rot = Math.PI;
    court.annexOf = temple.id;
    temple.service = 'kh_temple';
    court.service = 'kh_elephant';
    for (const b of [temple,court]) setFootprint(world,b,true);
    expect(world.map.nav.isWalkable(300,305.8)).toBe(false);
    const cam = overview();
    cam.position.set(300,55,324);
    cam.lookAt(300,5,300);
    r.sync(1,.1,cam,0);
    expect((scene.getObjectByName('khmer-causeways') as THREE.InstancedMesh).count).toBe(2);
    r.dispose();
  });

  it('links living Khmer courts over visible ground and withdraws their pilgrims on loss', () => {
    const world = new World(flatMap(SIZE), { seed: 3, players: [PLAYERS[0]!, {...PLAYERS[1]!,nation:'khmer'}] });
    const fog=installFog(world);
    const scene=new THREE.Scene(), r=new BuildingRenderer(scene,world);
    r.setViewer(0);
    const cam=overview();
    cam.position.set(300,55,324);
    cam.lookAt(300,5,300);
    const court=add(world,'house',1,314,300);
    const temple=add(world,'temple',1,300,300);
    court.annexOf=temple.id;
    court.service='kh_housing';
    temple.service='kh_temple';
    const draw=()=>{
      fog.bump();
      r.sync(1,.1,cam,0);
      return (scene.getObjectByName('khmer-causeways') as THREE.InstancedMesh | undefined)?.count ?? 0;
    };
    expect(draw()).toBe(0);
    fog.sees=()=>true;
    const tiles=draw(), people=r.visibleResidents;
    expect(tiles).toBeGreaterThan(3);
    expect(people).toBeGreaterThanOrEqual(2);
    expect(r.drawnModels).toBe(2);
    fog.sees=x=>x<306 || x>310;
    expect(draw()).toBe(0);
    expect(r.visibleResidents).toBe(people-2);
    fog.sees=x=>x<308;
    expect(draw()).toBe(0);
    expect(r.fogOf(court.id)).toBe('memory');
    fog.sees=()=>true;
    expect(draw()).toBe(tiles);
    const capital=addCity(world,1,320,320,0,false);
    temple.city=court.city=capital.id;
    expect(draw()).toBe(tiles);
    // Round 18: pilgrims walk in a capital too, where nearly every temple stands.
    expect(r.visibleResidents).toBe(people);
    temple.state='razed';
    expect(draw()).toBe(0);
    temple.state='done';
    court.owner=0;
    expect(draw()).toBe(0);
    r.dispose();
  });

  it('hides unseen enemies, keeps them as last seen, follows the sim when seen again', () => {
    const world = makeWorld();
    const fog = installFog(world);
    const own = add(world, 'market', 0, 150, 300);
    const enemy = add(world, 'barracks', 1, 450, 300);
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    const cam = overview();
    r.setViewer(0);
    fog.sees = (x) => x < 300;
    fog.bump();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.fogOf(own.id)).toBe('live');
    expect(r.fogOf(enemy.id)).toBe('unseen');
    expect(r.drawnModels).toBe(1);
    // A scout sees the barracks.
    fog.sees = () => true;
    fog.bump();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.fogOf(enemy.id)).toBe('live');
    expect(r.drawnModels).toBe(2);
    // Out of sight it stays standing, even when the sim razes it.
    fog.sees = (x) => x < 300;
    fog.bump();
    enemy.state = 'razed';
    r.sync(0, 1 / 60, cam, 0);
    expect(r.fogOf(enemy.id)).toBe('memory');
    expect(r.drawnModels).toBe(2);
    expect(visibleMesh(scene, 'ruins:barracks')).toBe(false);
    // Gone from the world while out of sight: still remembered.
    world.removeBuilding(enemy.id);
    for (let k = 0; k < 3; k++) r.sync(0, 1 / 60, cam, 0);
    expect(r.fogOf(enemy.id)).toBe('memory');
    expect(r.drawnModels).toBe(2);
    // Looking again: the place is empty.
    fog.sees = () => true;
    fog.bump();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.fogOf(enemy.id)).toBeNull();
    expect(r.drawnModels).toBe(1);
    r.dispose();
  });

  it('a seen building follows the sim while in sight (razed shows rubble)', () => {
    const world = makeWorld();
    const fog = installFog(world);
    const enemy = add(world, 'temple', 1, 450, 300);
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    r.setViewer(0);
    fog.sees = () => true;
    fog.bump();
    r.sync(0, 1 / 60, overview(), 0);
    enemy.state = 'razed';
    r.sync(0, 1 / 60, overview(), 0);
    expect(visibleMesh(scene, 'ruins:temple')).toBe(true);
    r.dispose();
  });

  it('own and allied buildings always show; no viewer shows everything', () => {
    const world = makeWorld();
    // Player 2 sees nothing of the map; players 2 and 3 are one team.
    installFog(world, 2);
    const own = add(world, 'barracks', 2, 100, 100);
    const ally = add(world, 'barracks', 3, 500, 500);
    const enemy = add(world, 'barracks', 1, 300, 500);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnModels).toBe(3);
    r.setViewer(2);
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnModels).toBe(2);
    expect(r.fogOf(own.id)).toBe('live');
    expect(r.fogOf(ally.id)).toBe('live');
    expect(r.fogOf(enemy.id)).toBe('unseen');
    r.setViewer(-1);
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnModels).toBe(3);
    r.dispose();
  });

  it("does not show an enemy's age-up ring", () => {
    const world = makeWorld();
    const fog = installFog(world);
    fog.sees = () => true;
    const enemy = add(world, 'town_hall', 1, 300, 300);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    r.setViewer(0);
    r.sync(0, 1 / 60, overview(), 0);
    enemy.era = 2;
    world.events.push({ kind: 'ageUp', owner: 1, age: 3, x: 300, z: 300 }, world.tick);
    r.sync(0, 1 / 60, overview(), 0);
    expect(r.waveRunning).toBe(false);
    expect(r.displayedEra(enemy.id)).toBe(2);
    world.events.push({ kind: 'ageUp', owner: 0, age: 3, x: 300, z: 300 }, world.tick);
    r.sync(0, 1 / 60, overview(), 0);
    expect(r.waveRunning).toBe(true);
    r.dispose();
  });

  it('footprint visibility samples the rim of long footprints', () => {
    const world = makeWorld();
    const fog = installFog(world);
    // Only a spot near the dam's east end is in sight.
    fog.sees = (x, z) => Math.hypot(x - 318, z - 300) < 5;
    expect(footprintVisible(world.vision, 0, 300, 300, 0, 40, 8)).toBe(true);
    fog.sees = (x, z) => Math.hypot(x - 330, z - 300) < 5;
    expect(footprintVisible(world.vision, 0, 300, 300, 0, 40, 8)).toBe(false);
  });
});

function makeWorld(): World {
  return new World(flatMap(SIZE), { players: PLAYERS, seed: 9 });
}
