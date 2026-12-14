// Squad health bars in the 3D view and under strategic badges (play-test round 13): one instanced draw,
// a pooled slot per shown squad, the show rule, colours by share and the badge offset.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Selection } from '../../src/input/Selection';
import { badgeOffset, barLift } from '../../src/render/HealthBars';
import { squadVisibility } from '../../src/render/fog/visibility';
import { Markers } from '../../src/render/Markers';
import { squadHealth } from '../../src/sim/combat/health';
import { World } from '../../src/sim/World';
import { healthColor } from '../../src/ui/healthBar';
import { flatMap, PLAYERS } from '../sim/helpers';

function setup() {
  const world = new World(flatMap(200), { players: PLAYERS, seed: 9 });
  const own = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 80 }, 0);
  const enemy = world.spawnSquad(1, 'en_billman', { x: 100, z: 120 }, Math.PI);
  const scene = new THREE.Scene();
  const markers = new Markers(scene, world);
  markers.setHumanPlayer(0);
  const selection = new Selection();
  const bars = markers.healthBars;
  const mesh = scene.getObjectByName('squad-health-bars') as THREE.Mesh;
  const drawn = (): number => (mesh.visible ? bars.slotsUsed : 0);
  const step = (st = 0): void => markers.update(selection, 1, 1 / 60, st);
  return { world, own, enemy, markers, selection, bars, mesh, drawn, step };
}

const linear = (hex: number): [number, number, number] => {
  const c = new THREE.Color().setHex(hex);
  return [c.r, c.g, c.b];
};

describe('squad health bars', () => {
  it('hide at full health when idle and unselected', () => {
    const { mesh, drawn, step } = setup();
    step();
    expect(drawn()).toBe(0);
    expect(mesh.visible).toBe(false);
  });

  it('show only for selected squads, not for fighting or hurt ones', () => {
    const { own, enemy, selection, bars, drawn, step } = setup();
    own.engaged = true;
    for (let i = 0; i < enemy.soldiers.length / 2; i++) enemy.soldiers[i]!.alive = false;
    step();
    expect(drawn()).toBe(0);

    selection.select([own.id]);
    step();
    expect(drawn()).toBe(1);
    expect(bars.barOf(own.id)).not.toBeNull();

    selection.select([enemy.id]);
    step();
    expect(bars.barOf(own.id)).toBeNull();
    expect(bars.barOf(enemy.id)).not.toBeNull();

    selection.clear();
    step();
    expect(drawn()).toBe(0);
  });

  it('show a hurt squad with its share and colour, updated when it changes', () => {
    const { enemy, selection, bars, step } = setup();
    selection.select([enemy.id]);
    for (let i = 0; i < enemy.soldiers.length / 2; i++) enemy.soldiers[i]!.alive = false;
    step();
    const h = squadHealth(enemy);
    let bar = bars.barOf(enemy.id)!;
    expect(bar.share).toBeCloseTo(h.share, 5);
    expect(bar.color[0]).toBeCloseTo(linear(healthColor(h.share))[0], 5);
    expect(bar.color[1]).toBeCloseTo(linear(healthColor(h.share))[1], 5);

    // More losses: share and colour follow.
    for (let i = 0; i < enemy.soldiers.length - 1; i++) enemy.soldiers[i]!.alive = false;
    step();
    const h2 = squadHealth(enemy);
    bar = bars.barOf(enemy.id)!;
    expect(bar.share).toBeCloseTo(h2.share, 5);
    expect(bar.color[0]).toBeCloseTo(linear(healthColor(h2.share))[0], 5);

    // Dead: no bar.
    for (const so of enemy.soldiers) so.alive = false;
    step();
    expect(bars.barOf(enemy.id)).toBeNull();
  });

  it('reuse freed slots and draw every bar in one mesh', () => {
    const { world, selection, bars, mesh, step } = setup();
    const many = [];
    for (let i = 0; i < 80; i++) many.push(world.spawnSquad(0, 'jp_yari_ashigaru', { x: 20 + (i % 10) * 16, z: 20 + Math.floor(i / 10) * 16 }, 0));
    selection.select(many.map((s) => s.id));
    step();
    expect(bars.slotsUsed).toBe(80);
    const geo = mesh.geometry as THREE.InstancedBufferGeometry;
    expect(geo.instanceCount).toBe(80);
    selection.select([many[79]!.id]);
    step();
    expect(bars.slotsUsed).toBe(1);
    selection.select([many[3]!.id, many[4]!.id]);
    step();
    expect(bars.slotsUsed).toBe(2);
    expect(geo.instanceCount).toBeLessThanOrEqual(80);
  });

  it('hide the bars of enemy squads the viewer cannot see and of sheltered squads', () => {
    const { own, enemy, world, selection, bars, step } = setup();
    selection.select([own.id, enemy.id]);
    // The viewer sees nothing of player 1 (the vision module has run no update).
    const vis = world.vision as unknown as { squadVisible: (p: number, sq: unknown) => boolean };
    vis.squadVisible = () => false;
    enemy.engaged = true;
    own.engaged = true;
    squadVisibility(world).viewer = 0;
    step();
    expect(bars.barOf(enemy.id)).toBeNull();
    expect(bars.barOf(own.id)).not.toBeNull();
    own.garrison = 1;
    world.tick++;
    step();
    expect(bars.barOf(own.id)).toBeNull();
  });

  it('sit under the badge in strategic zoom: lower for a selected badge, over riders higher at close range', () => {
    const { own } = setup();
    expect(badgeOffset(own, true)).toBeGreaterThan(badgeOffset(own, false));
    expect(badgeOffset(own, false)).toBeGreaterThan(13);
    const cav = { ...own, type: { ...own.type, mount: 'horse' as const } };
    expect(barLift(cav)).toBeGreaterThan(barLift(own));
  });
});
