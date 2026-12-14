// Play-test round 12: the general's aura ring on the ground (render/armies/generalAuraRing.ts, drawn by
// Markers). Shown for an own army with a general when the army, its general or a squad is selected; at
// the data radius around the general; a hovered skill with another radius swaps it; hidden otherwise.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GENERAL_AURA, GENERAL_SKILLS } from '../../src/data/armies';
import { Selection } from '../../src/input/Selection';
import { Markers } from '../../src/render/Markers';
import { setAuraHover } from '../../src/ui/generalAura';
import { army, world } from '../ui/armyFixtures';

function setup() {
  const w = world();
  const general = w.spawnSquad(0, 'jp_taisho', { x: 120, z: 120 }, 0);
  const spears = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 130, z: 120 }, 0);
  const a = army(w, 0, [general, spears]);
  const scene = new THREE.Scene();
  const markers = new Markers(scene, w);
  markers.setHumanPlayer(0);
  const selection = new Selection();
  const mesh = scene.getObjectByName('marker-general-aura') as THREE.InstancedMesh;
  const frame = (st = 0): void => markers.update(selection, 1, 1 / 60, st);
  /** Distance of dot i from the general's first man. */
  const dist = (i: number): number => {
    const m = mesh.instanceMatrix.array;
    const lead = general.soldiers.find((s) => s.alive)!;
    return Math.hypot(m[i * 16 + 12]! - lead.pos.x, m[i * 16 + 14]! - lead.pos.z);
  };
  return { w, a, general, spears, markers, selection, mesh, frame, dist };
}

describe('general aura ring', () => {
  it('is hidden with nothing selected and shows at the aura radius for a squad of the army', () => {
    const { markers, selection, mesh, frame, spears, dist } = setup();
    frame();
    expect(mesh.visible).toBe(false);
    selection.select([spears.id]);
    frame();
    expect(mesh.visible).toBe(true);
    expect(markers.auraRing.count).toBeGreaterThan(30);
    expect(markers.auraRing.shownRadius).toBe(GENERAL_AURA.radius);
    expect(dist(0)).toBeCloseTo(GENERAL_AURA.radius, 3);
  });

  it('follows the general when he moves', () => {
    const { general, selection, frame, dist } = setup();
    selection.select([general.id]);
    for (const so of general.soldiers) {
      so.pos.x += 40;
      so.prevPos.x += 40;
    }
    frame();
    expect(dist(0)).toBeCloseTo(GENERAL_AURA.radius, 3);
  });

  it('shows a hovered skill radius when it differs from the aura', () => {
    const { markers, selection, frame, general, dist } = setup();
    selection.select([general.id]);
    const skill = (['rally', 'siegeCamp'] as const).find((s) => GENERAL_SKILLS[s].radius !== GENERAL_AURA.radius)!;
    setAuraHover(selection, skill);
    frame();
    expect(markers.auraRing.shownSkill).toBe(true);
    expect(markers.auraRing.shownRadius).toBe(GENERAL_SKILLS[skill].radius);
    expect(dist(0)).toBeCloseTo(GENERAL_SKILLS[skill].radius, 3);
    setAuraHover(selection, 'forcedMarch');
    frame();
    expect(markers.auraRing.shownSkill).toBe(false);
    expect(markers.auraRing.shownRadius).toBe(GENERAL_AURA.radius);
  });

  it('hides for an enemy army, a sheltered general, and in strategic zoom', () => {
    const { w, selection, mesh, frame, general } = setup();
    const foe = w.spawnSquad(1, 'en_billman', { x: 200, z: 200 }, 0);
    const foeGeneral = w.spawnSquad(1, 'en_general', { x: 205, z: 200 }, 0);
    army(w, 1, [foeGeneral, foe], '1st Army');
    selection.select([foe.id]);
    frame();
    expect(mesh.visible).toBe(false);
    selection.select([general.id]);
    frame(0.9);
    expect(mesh.visible).toBe(false);
    general.garrison = 1;
    frame();
    expect(mesh.visible).toBe(false);
  });
});
