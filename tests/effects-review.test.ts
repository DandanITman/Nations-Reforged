// Regression tests for effects fixes: uploads while hidden, finding the dead of destroyed squads,
// and loose arrows with a rough direction.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { Arrows } from '../src/render/effects/Arrows';
import { markRange } from '../src/render/effects/BillboardLayer';
import { Instances } from '../src/render/effects/Instances';
import { SoldierFinder } from '../src/render/effects/soldiers';
import { World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

describe('Instances uploads', () => {
  it('keeps the dirty ranges of hidden commits until three.js uploads them', () => {
    const inst = new Instances(new THREE.Scene(), new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 100, false);
    const im = inst.mesh.instanceMatrix;
    // Written while hidden (strategic zoom): not drawn, so not uploaded.
    inst.commitRange(50, 40, 41);
    inst.hide();
    inst.commitRange(50, 5, 6);
    inst.hide();
    expect(im.updateRanges).toEqual([{ start: 5 * 16, count: 36 * 16 }]);
    // Nothing new this frame: the waiting range is still marked.
    const v = im.version;
    inst.commitRange(50, 0, 0);
    expect(inst.pending).toBe(true);
    expect(im.version).toBeGreaterThan(v);
    expect(im.updateRanges).toEqual([{ start: 5 * 16, count: 36 * 16 }]);
    // Once uploaded, the next commit marks only its own range.
    im.onUploadCallback();
    expect(inst.pending).toBe(false);
    inst.commitRange(50, 7, 8);
    expect(im.updateRanges).toEqual([{ start: 7 * 16, count: 16 }]);
  });

  it('reuses one range object per attribute', () => {
    const attr = new THREE.BufferAttribute(new Float32Array(64), 4);
    markRange(attr, 0, 8);
    const r = attr.updateRanges[0];
    markRange(attr, 4, 12);
    expect(attr.updateRanges.length).toBe(1);
    expect(attr.updateRanges[0]).toBe(r);
    expect(r).toEqual({ start: 4, count: 12 });
  });
});

describe('SoldierFinder with the world', () => {
  it('finds the dead of a squad that already left world.squads', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 2 });
    const sq = world.spawnSquad(0, 'eg_fatimid_spear', { x: 100, z: 100 }, 0);
    const so = sq.soldiers[5]!;
    so.alive = false;
    // A destroyed squad leaves world.squads at the end of its tick; its events come after.
    world.squads.length = 0;
    const f = new SoldierFinder(world);
    expect(f.place(so.id, 1)).toBe(true);
    expect(f.squad).toBe(sq);
    expect(f.index).toBe(5);
    expect(f.x).toBeCloseTo(so.pos.x);
    expect(f.find(world.soldierIdLimit + 5)).toBe(false);
    expect(f.find(-1)).toBe(false);
  });
});

describe('Loose arrows', () => {
  it('a dropped arrow with a rough direction is drawn along a unit axis', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 3 });
    const arrows = new Arrows(new THREE.Scene(), world, new Rng(7));
    arrows.drop(100, 3, 100, 3, 0.5, -4, 0, 1, 0, 0);
    arrows.write([], 1, 0, true);
    const m = (arrows as unknown as { flight: Instances }).flight.matrices;
    expect(Math.hypot(m[8]!, m[9]!, m[10]!)).toBeCloseTo(1, 5);
    expect(Math.hypot(m[0]!, m[1]!, m[2]!)).toBeCloseTo(1, 5);
    arrows.dispose();
  });
});
