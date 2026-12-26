// "+30" with an icon over the place where goods were handed in ('delivered' events): own goods only, goods for one
// place add up, and the labels go away again.

import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RTSCamera } from '../../src/render/camera/RTSCamera';
import { world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
const { GainPops, MAX_POPS } = await import('../../src/ui/GainPops');

function setup() {
  const w = world();
  const camera = new THREE.PerspectiveCamera(50, 1600 / 900, 1, 2000);
  camera.position.set(150, 90, 220);
  camera.lookAt(150, 0, 150);
  camera.updateMatrixWorld();
  const rts = { camera, strategicT: 0 };
  const root = new FakeEl('div');
  const pops = new GainPops(asHtml(root), { world: w, camera: rts as unknown as RTSCamera, humanPlayer: 0 });
  const bring = (owner: number, amount: number, x = 150, z = 150): void =>
    w.events.push({ kind: 'delivered', owner, res: 'timber', amount, x, z }, w.tick);
  const texts = (): (string | null)[] => root.find('rw-gain').filter((e) => !e.hidden).map((e) => e.children[1]!.textContent);
  return { w, rts, pops, bring, texts };
}

beforeEach(() => {
  vi.stubGlobal('window', { innerWidth: 1600, innerHeight: 900 });
});

describe('goods brought in', () => {
  it('shows what came in, and only to its owner', () => {
    const t = setup();
    t.bring(0, 30);
    t.bring(1, 99);
    t.pops.update(0.1);
    expect(t.texts()).toEqual(['+30']);
    t.pops.update(2);
    expect(t.pops.shown).toBe(0);
    expect(t.texts()).toEqual([]);
  });

  it('adds goods for one place up, and keeps places apart', () => {
    const t = setup();
    t.bring(0, 10);
    t.bring(0, 5, 151);
    t.bring(0, 7, 170);
    t.pops.update(0.1);
    expect(t.texts().sort()).toEqual(['+15', '+7']);
  });

  it('never shows more than its cap, and nothing on the war map', () => {
    const t = setup();
    for (let i = 0; i < MAX_POPS + 5; i++) t.bring(0, 1 + i, 100 + i * 5);
    t.pops.update(0.1);
    expect(t.pops.shown).toBe(MAX_POPS);
    t.rts.strategicT = 1;
    t.pops.update(0.1);
    expect(t.texts()).toEqual([]);
  });
});
