import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { addBuilding, flat, makeWorld } from '../sim/fortsHelpers';

describe('drawbridge rendering', () => {
  it('batches a dozen crossings into one frame, one deck and one chain draw', () => {
    const w = makeWorld(flat());
    for (let i = 0; i < 12; i++) {
      const b = addBuilding(w, 'drawbridge', 1, -1, 120 + 15 * i, 200);
      b.drawbridge = { gate: i, lift: i / 12, raised: true };
    }
    const view = new BuildingRenderer(new Scene(), w);
    const cam = new PerspectiveCamera(60, 1, 0.5, 500);
    cam.position.set(200, 200, 210);
    cam.lookAt(200, 5, 200);
    view.sync(1, 1 / 60, cam, 0);
    expect(view.drawnModels).toBe(12);
    expect(view.drawCalls).toBe(3);
    view.dispose();
  });

  it('remembers the last visible position while the enemy raises the deck in fog', () => {
    const w = makeWorld(flat());
    const b = addBuilding(w, 'drawbridge', 1, 1, 200, 200);
    b.drawbridge = { gate: 1, lift: 0, raised: false };
    let seen = false, visible = false, version = 1;
    Object.assign(w.vision, { visible: () => visible, buildingSeen: () => seen, version: () => version });
    const scene = new Scene();
    const view = new BuildingRenderer(scene, w);
    view.setViewer(0);
    const cam = new PerspectiveCamera(60, 1, 0.5, 500);
    cam.position.set(200, 60, 220);
    cam.lookAt(200, 5, 200);
    const sync = () => { version++; view.sync(1, 1 / 60, cam, 0); };
    sync();
    expect(view.drawnModels).toBe(0);
    visible = seen = true;
    sync();
    const deck = scene.getObjectByName('drawbridge:deck') as InstancedMesh;
    const before = new Matrix4(), after = new Matrix4();
    deck.getMatrixAt(0, before);
    visible = false;
    b.drawbridge.lift = 1;
    b.drawbridge.raised = true;
    sync();
    deck.getMatrixAt(0, after);
    expect(after.equals(before)).toBe(true);
    visible = true;
    sync();
    deck.getMatrixAt(0, after);
    expect(after.equals(before)).toBe(false);
    view.dispose();
  });

  it('pivots at the gate, winds its chains and leaves the channel wet through destruction and rebuilding', () => {
    const w = makeWorld(flat());
    const b = addBuilding(w, 'drawbridge', 1, 1, 200, 200, 0.75);
    b.drawbridge = { gate: 1, lift: 0, raised: false };
    const scene = new Scene();
    const view = new BuildingRenderer(scene, w);
    const cam = new PerspectiveCamera(60, 1, 0.5, 500);
    cam.position.set(200, 60, 220);
    cam.lookAt(200, 5, 200);
    const sync = (zoom = 0) => view.sync(1, 1 / 60, cam, zoom);
    sync();
    const deck = scene.getObjectByName('drawbridge:deck') as InstancedMesh;
    const links = scene.getObjectByName('drawbridge:links') as InstancedMesh;
    const moat = scene.getObjectByName('castle-ditches') as Mesh;
    const water = moat.geometry;
    expect(water.getAttribute('position').count).toBeGreaterThan(0);
    const count = links.count;
    const m = new Matrix4();
    deck.getMatrixAt(0, m);
    const pivot = new Vector3().applyMatrix4(m);
    const tip = new Vector3(0, 0, 5.7).applyMatrix4(m);
    expect(tip.y).toBeCloseTo(pivot.y);
    expect(pivot.x).toBeLessThan(b.x);
    expect(tip.x).toBeGreaterThan(b.x);
    b.drawbridge.raised = true;
    for (const lift of [0.5, 1]) {
      b.drawbridge.lift = lift;
      sync();
      deck.getMatrixAt(0, m);
      expect(new Vector3().applyMatrix4(m).distanceTo(pivot)).toBeLessThan(1e-5);
      expect(new Vector3(0, 0, 5.7).applyMatrix4(m).y - tip.y).toBeCloseTo(5.7 * Math.sin(lift * 82 * Math.PI / 180));
      expect(links.count).toBeLessThan(count);
      expect(links.count).toBeGreaterThan(0);
    }
    for (const state of ['razed', 'site'] as const) {
      b.state = state;
      sync();
      expect(deck.visible || links.visible).toBe(false);
      expect(moat.geometry).toBe(water);
    }
    b.state = 'done';
    b.drawbridge.lift = 0;
    sync();
    expect(deck.visible && links.visible).toBe(true);
    sync(1);
    expect(deck.visible || links.visible).toBe(false);
    let disposed = 0;
    for (const mesh of [deck, links]) mesh.geometry.addEventListener('dispose', () => disposed++);
    view.dispose();
    expect(disposed).toBe(2);
  });
});
