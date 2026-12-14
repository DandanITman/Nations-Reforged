import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getUnitType } from '../../src/data/units';
import { Selection } from '../../src/input/Selection';
import { Markers } from '../../src/render/Markers';
import { structureDefaults } from '../../src/sim/structures';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { glyphOf } from '../../src/ui/badge';
import { flatMap, PLAYERS } from '../sim/helpers';

function setup() {
  const world = new World(flatMap(200), { players: PLAYERS, seed: 5 });
  const scene = new THREE.Scene();
  const markers = new Markers(scene, world);
  markers.setHumanPlayer(0);
  const selection = new Selection();
  const shown = (name: string): number => {
    const m = scene.getObjectByName(name) as THREE.InstancedMesh;
    return m.visible ? m.count : 0;
  };
  const step = (n = 1): void => {
    for (let i = 0; i < n; i++) markers.update(selection, 1, 1 / 60, 0);
  };
  const gate: Building = {
    id: world.newBuildingId(),
    type: 'gate',
    owner: 1,
    city: -1,
    x: 100,
    z: 140,
    rot: 0.4,
    state: 'done',
    progress: 0,
    integrity: 900,
    maxIntegrity: 900,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults('gate'),
  };
  world.addBuilding(gate);
  return { world, markers, selection, shown, step, gate };
}

describe('structure attack markers', () => {
  it('outline the structure the selected squads attack and draw lines to its near edge', () => {
    const { world, selection, shown, step, gate } = setup();
    const sq = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 80 }, 0);
    selection.select([sq.id]);
    step();
    expect(shown('marker-attack-outline')).toBe(0);
    sq.order = { kind: 'attackBuilding', target: gate.id };
    step();
    const dashes = shown('marker-attack-outline');
    expect(dashes).toBeGreaterThan(8);
    expect(shown('marker-target-dash')).toBeGreaterThan(5);
    // A razed target drops the outline and the line.
    gate.state = 'razed';
    step();
    expect(shown('marker-attack-outline')).toBe(0);
    expect(shown('marker-target-dash')).toBe(0);
  });

  it('pulse an outline when the order is given, then fade it out', () => {
    const { markers, shown, step, gate } = setup();
    markers.showAttackBuilding(gate.id);
    step();
    expect(shown('marker-attack-building')).toBeGreaterThan(8);
    step(120);
    expect(shown('marker-attack-building')).toBe(0);
  });

  it('ring the selected trap at its radius', () => {
    const { world, selection, shown, step } = setup();
    world.addTrap({ id: world.newTrapId(), type: 'spike_pit', owner: 0, x: 60, z: 60, host: -1, state: 'armed', charges: 2, timer: 0, seenBy: 1 });
    step();
    expect(shown('marker-trap-ring')).toBe(0);
    selection.selectTrap(world.traps[0]!.id);
    step();
    expect(shown('marker-trap-ring')).toBe(24);
    selection.clear();
    step();
    expect(shown('marker-trap-ring')).toBe(0);
  });
});

describe('strategic badges', () => {
  it('give siege engines, chariots, slings and fire pots their own glyphs', () => {
    expect(glyphOf(getUnitType('jp_ram'))).toBe('ram');
    expect(glyphOf(getUnitType('eg_ladder_crew'))).toBe('ladder');
    expect(glyphOf(getUnitType('en_trebuchet'))).toBe('catapult');
    expect(glyphOf(getUnitType('en_warwolf'))).toBe('catapult');
    expect(glyphOf(getUnitType('jp_oyumi'))).toBe('bolt');
    expect(glyphOf(getUnitType('en_bombard'))).toBe('artillery');
    expect(glyphOf(getUnitType('eg_war_chariot'))).toBe('chariot');
    expect(glyphOf(getUnitType('en_briton_slinger'))).toBe('sling');
    expect(glyphOf(getUnitType('eg_naffatun'))).toBe('firepot');
    expect(glyphOf(getUnitType('jp_hoko_spear'))).toBe('spear');
    expect(glyphOf(getUnitType('en_saker'))).toBe('artillery');
  });
});
