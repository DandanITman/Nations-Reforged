import { expect, it } from 'vitest';
import * as THREE from 'three';
import { TreeWindow } from '../../src/render/world/treeWindow';

it('updates just the changed packed matrices, preserving pending writes and skipping offscreen growth', () => {
  const window = new TreeWindow();
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 400);
  const source = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 6);
  const matrix = new THREE.Matrix4();
  for (const [i, x] of [200, 0, 100, 23, 210, -6].entries()) {
    source.setMatrixAt(i, matrix.makeTranslation(x, 0, -25));
    source.setColorAt(i, new THREE.Color(i / 8, 0, 0));
  }
  const draw = window.add(source);
  window.view(camera);
  expect(draw.count).toBe(3);
  draw.instanceMatrix.clearUpdateRanges(); // First WebGL upload.
  const colors = draw.instanceColor!.version;
  const update = (i: number, x: number, scale: number) => {
    source.setMatrixAt(i, matrix.makeScale(scale, scale, scale).setPosition(x, 0, -25));
    source.instanceMatrix.addUpdateRange(i * 16, 16);
    source.instanceMatrix.needsUpdate = true;
    window.view(camera);
    expect(source.instanceMatrix.updateRanges).toHaveLength(0);
  };
  update(3, 23, .5);
  update(5, -6, .4);
  const version = draw.instanceMatrix.version;
  update(3, 23, .5); // A fallen tree lying still.
  update(0, 200, .2);
  expect(draw.instanceMatrix.version).toBe(version);
  expect(draw.instanceColor!.version).toBe(colors);
  expect(draw.instanceMatrix.updateRanges).toEqual([{ start: 16, count: 16 }, { start: 32, count: 16 }]);
  draw.getMatrixAt(1, matrix);
  expect(matrix.elements[0]).toBe(.5);

  // Crossing the boundary changes the packed order, including the colours.
  update(2, 12, .3);
  expect(draw.count).toBe(4);
  expect(draw.instanceColor!.getX(1)).toBe(.25);
  expect(draw.instanceColor!.getX(2)).toBe(.375);
  update(2, 100, 1);
  expect(draw.count).toBe(3);
  expect(draw.instanceColor!.getX(1)).toBe(.375);
  camera.position.x = 200;
  camera.updateMatrixWorld();
  window.view(camera);
  draw.getMatrixAt(0, matrix);
  expect(matrix.elements[0]).toBeCloseTo(.2);
  window.clear();
});

it('draws nearby trees and shadow casters, preserves tree ids and follows chopping and camera jumps', () => {
  const window = new TreeWindow();
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 400);
  const source = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4);
  const matrix = new THREE.Matrix4();
  for (const [i, x] of [200, 0, 100, 23].entries()) {
    source.setMatrixAt(i, matrix.makeTranslation(x, 0, -25));
    source.setColorAt(i, new THREE.Color(i / 4, 0, 0));
  }
  const draw = window.add(source);
  window.view(camera);
  expect(draw.count).toBe(2);
  expect(draw.instanceColor!.getX(0)).toBe(0.25);
  const before = draw.instanceMatrix.version;
  camera.position.x = 1;
  camera.updateMatrixWorld();
  window.view(camera);
  expect(draw.instanceMatrix.version).toBe(before);
  // A pan big enough to recull, but with the same trees in the view.
  camera.position.x = 7;
  camera.updateMatrixWorld();
  const colorBefore = draw.instanceColor!.version;
  window.view(camera);
  expect(draw.instanceMatrix.version).toBe(before);
  expect(draw.instanceColor!.version).toBe(colorBefore);
  source.setColorAt(1, new THREE.Color(0.5, 0, 0));
  source.instanceColor!.needsUpdate = true;
  window.view(camera);
  expect(draw.instanceColor!.getX(0)).toBe(0.5);
  expect(draw.instanceMatrix.version).toBe(before);
  source.setMatrixAt(1, matrix.makeTranslation(0, -3, -25));
  source.instanceMatrix.addUpdateRange(16, 16);
  source.instanceMatrix.needsUpdate = true;
  window.view(camera);
  draw.getMatrixAt(0, matrix);
  expect(matrix.elements[13]).toBe(-3);
  expect(source.instanceMatrix.updateRanges).toHaveLength(0);
  // A new visible set of the same size must still replace the packed slots.
  camera.position.x = 60;
  camera.updateMatrixWorld();
  window.view(camera);
  expect(draw.count).toBe(2);
  expect(draw.instanceColor!.getX(1)).toBe(0.75);
  draw.getMatrixAt(0, matrix);
  expect(matrix.elements[12]).toBe(100);
  camera.position.x = 200;
  camera.updateMatrixWorld();
  window.view(camera);
  expect(draw.count).toBe(1);
  draw.getMatrixAt(0, matrix);
  expect(matrix.elements[12]).toBe(200);
  expect(draw.instanceColor!.getX(0)).toBe(0);
  expect(source.count).toBe(4);
  camera.position.x = 400;
  camera.updateMatrixWorld();
  window.view(camera);
  expect(draw.visible).toBe(false);
  window.clear();
});
