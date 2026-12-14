// Fort piece models under the build budget (docs/TECH.md sections 23.6 and 30): models build within a
// time budget per frame; a piece whose model is not built yet draws nothing (never a rubble stand-in),
// and keeps its old model only while that is still a true look of it.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { Variant } from '../../src/render/forts/models';
import { addPiece, makeWorld, SIZE } from './fortsFixtures';

function overview(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
  cam.position.set(SIZE / 2, 700, SIZE / 2 + 1);
  cam.lookAt(SIZE / 2, 0, SIZE / 2);
  cam.updateMatrixWorld();
  return cam;
}

describe('fort piece models under the build budget', () => {
  it('a rebuilt foundation waiting for its site model draws nothing, not its rubble', () => {
    const world = makeWorld();
    const wall = addPiece(world, 'wall', 0, 150, 150, 0, 8, 2.5, { era: 2, nation: 'japan' });
    const tower = addPiece(world, 'tower', 0, 400, 400, 0, 6, 6, { era: 2, nation: 'japan' });
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    const forts = r.fortRenderer;
    // The load frame builds without a budget; then both fall to rubble (their ruins build in time).
    r.sync(0, 1 / 60, cam, 0);
    wall.state = 'razed';
    tower.state = 'razed';
    for (let k = 0; k < 6; k++) r.sync(0, 1 / 60, cam, 0);
    expect(forts.pieceInfo(wall.id)!.model!.variant).toBe(Variant.Ruin);
    expect(forts.pieceInfo(tower.id)!.model!.variant).toBe(Variant.Ruin);
    // One model a frame from now on: both are rebuilt at once.
    forts.buildMs = 0;
    for (const b of [wall, tower]) {
      b.state = 'site';
      b.progress = 0;
    }
    r.sync(0, 1 / 60, cam, 0);
    const shown = [wall, tower].map((b) => forts.pieceInfo(b.id)!.model);
    // One got its site model; the other waits with nothing drawn (its rubble is no stand-in for a site).
    expect(shown.filter((m) => m !== null && m.variant === Variant.Site)).toHaveLength(1);
    expect(shown.filter((m) => m === null)).toHaveLength(1);
    expect(shown.some((m) => m !== null && m.variant === Variant.Ruin)).toBe(false);
    expect(forts.drawnPieces).toBe(1);
    // The next frame builds the other.
    r.sync(0, 1 / 60, cam, 0);
    for (const b of [wall, tower]) expect(forts.pieceInfo(b.id)!.model!.variant).toBe(Variant.Site);
    expect(forts.drawnPieces).toBe(2);
    r.dispose();
  });

  it('a piece razed before its rubble is built draws nothing, not the standing wall; damage keeps the old look meanwhile', () => {
    const world = makeWorld();
    const a = addPiece(world, 'wall', 1, 150, 150, 0, 8, 2.5, { era: 2, nation: 'england' });
    const b = addPiece(world, 'tower', 1, 400, 400, 0, 6, 6, { era: 2, nation: 'england' });
    const c = addPiece(world, 'wall', 1, 250, 450, 0, 8, 2.5, { era: 2, nation: 'england' });
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    const forts = r.fortRenderer;
    r.sync(0, 1 / 60, cam, 0);
    forts.buildMs = 0;
    a.state = 'razed';
    b.state = 'razed';
    r.sync(0, 1 / 60, cam, 0);
    const razed = [a, b].map((p) => forts.pieceInfo(p.id)!.model);
    expect(razed.filter((m) => m === null)).toHaveLength(1);
    expect(razed.some((m) => m !== null && m.variant !== Variant.Ruin)).toBe(false);
    // Cracking (a standing look for a standing wall) keeps the whole model while the cracked one waits.
    r.sync(0, 1 / 60, cam, 0);
    c.integrity = c.maxIntegrity * 0.6;
    a.state = 'site';
    a.progress = 0;
    r.sync(0, 1 / 60, cam, 0);
    const cracked = forts.pieceInfo(c.id)!.model!;
    expect([Variant.Whole, Variant.Cracked]).toContain(cracked.variant);
    r.dispose();
  });
});
