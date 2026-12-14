// Fog of war (docs/TECH.md section 24.7): what enemies leave behind in the fog. A soldier who falls out of
// the viewer's sight leaves no body, and a gun lost out of sight leaves no wreck, so the dark never tells
// where fights were. What falls in sight stays, as before. Also: the first lit fog grid shows at once.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FogField } from '../../src/render/fog/fogField';
import { squadVisibility } from '../../src/render/fog/visibility';
import { GunRenderer } from '../../src/render/units/artillery/GunRenderer';
import { UnitRenderer } from '../../src/render/units/UnitRenderer';
import type { Soldier, Squad } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

/** Two players in front of a camera, with a vision that answers from test state. */
function setup() {
  const world = new World(flatMap(240), { players: PLAYERS, seed: 4 });
  const own = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 110, z: 110 }, 0);
  const enemy = world.spawnSquad(1, 'en_billman', { x: 130, z: 130 }, Math.PI);
  const gun = world.spawnSquad(1, 'en_saker', { x: 120, z: 140 }, Math.PI);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
  camera.position.set(120, 60, 60);
  camera.lookAt(120, 5, 125);
  camera.updateMatrixWorld();
  const state = { hidden: new Set<number>(), placeSeen: false };
  const v = world.vision;
  v.version = () => 1;
  v.squadVisible = (_p: number, sq: Squad) => !state.hidden.has(sq.id);
  v.visible = () => state.placeSeen;
  squadVisibility(world).viewer = 0;
  const tick = (): void => {
    world.tick++;
    world.time += SIM_DT;
  };
  const kill = (sq: Squad, so: Soldier): void => {
    so.alive = false;
    so.diedAt = world.time;
    world.events.push({ kind: 'death', soldier: so.id, squad: sq.id, cause: 'arrow', dirX: 1, dirZ: 0, force: 0.4 }, world.tick);
  };
  return { world, own, enemy, gun, camera, state, tick, kill };
}

describe('remains in the fog', () => {
  it('an enemy who falls out of sight leaves no body; one in sight, or on ground in sight, does', () => {
    const { world, own, enemy, camera, state, tick, kill } = setup();
    const units = new UnitRenderer(new THREE.Scene(), world);
    units.sync(1, 1 / 60, camera, 0);
    expect(units.stats.corpses).toBe(0);

    // Out of sight, on ground out of sight: nothing is left to draw.
    state.hidden.add(enemy.id);
    tick();
    kill(enemy, enemy.soldiers[0]!);
    units.sync(1, 1 / 60, camera, 0);
    expect(units.stats.corpses).toBe(0);

    // The squad is out of sight but the place is seen (he was the last one in view): a body.
    state.placeSeen = true;
    tick();
    kill(enemy, enemy.soldiers[1]!);
    units.sync(1, 1 / 60, camera, 0);
    expect(units.stats.corpses).toBe(1);

    // In sight: a body.
    state.placeSeen = false;
    state.hidden.delete(enemy.id);
    tick();
    kill(enemy, enemy.soldiers[2]!);
    units.sync(1, 1 / 60, camera, 0);
    expect(units.stats.corpses).toBe(2);

    // Own soldiers always leave one, whatever the vision says.
    state.hidden.add(own.id);
    tick();
    kill(own, own.soldiers[0]!);
    units.sync(1, 1 / 60, camera, 0);
    expect(units.stats.corpses).toBe(3);
    units.dispose();
  });

  it('a gun lost out of sight leaves no wreck; one lost in sight does', () => {
    const { world, gun, camera, state, tick } = setup();
    const second = world.spawnSquad(1, 'en_saker', { x: 128, z: 140 }, Math.PI);
    const guns = new GunRenderer(new THREE.Scene(), world);
    guns.sync(1, 1 / 60, camera, 0);
    expect(guns.stats.drawn).toBe(2);

    // The first piece goes out of sight, then both crews are lost.
    state.hidden.add(gun.id);
    tick();
    guns.sync(1, 1 / 60, camera, 0);
    expect(guns.stats.drawn).toBe(1);
    world.squads.splice(world.squads.indexOf(gun), 1);
    world.squads.splice(world.squads.indexOf(second), 1);
    tick();
    guns.sync(1, 1 / 60, camera, 0);
    expect(guns.stats.wrecks).toBe(2);
    // Only the wreck of the piece lost in sight is drawn.
    expect(guns.stats.drawn).toBe(1);
    guns.dispose();
  });
});

describe('fog field start', () => {
  it('shows the first lit grid at once after the all-dark one the vision starts with', () => {
    const f = new FogField(20, 20);
    const dark = new Uint16Array(400);
    f.set(dark, new Uint8Array(400));
    const vis = new Uint16Array(400).fill(1);
    const exp = new Uint8Array(400).fill(1);
    f.set(vis, exp);
    expect(f.settled).toBe(true);
    expect(f.visibleAt(10, 10)).toBe(1);
    // Later changes still ease in.
    f.set(dark, exp);
    expect(f.settled).toBe(false);
    expect(f.visibleAt(10, 10)).toBe(1);
  });
});
