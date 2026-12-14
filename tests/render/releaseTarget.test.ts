// A frame that stops inside three's shadow pass leaves the shadow map bound. The next frame must draw
// to the screen again, or the GPU drops every draw with "Feedback loop formed between Framebuffer and
// active Texture" (play-test round 10).
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GameRenderer, releaseTarget } from '../../src/render/Renderer';

/** Stand-in for three's WebGLRenderer: the shadow pass binds `shadowMap`, then binds the old target back. */
function fakeRenderer(throwInShadowPass: { left: number }) {
  const shadowMap = { isShadowMap: true };
  let target: unknown = null;
  const drawnInto: unknown[] = [];
  return {
    shadowMap,
    drawnInto,
    getRenderTarget: () => target,
    setRenderTarget: (t: unknown) => {
      target = t;
    },
    getPixelRatio: () => 1,
    setPixelRatio: () => undefined,
    render(): void {
      const before = target;
      target = shadowMap;
      if (throwInShadowPass.left > 0) {
        throwInShadowPass.left--;
        throw new Error('frame stopped in the shadow pass');
      }
      target = before;
      drawnInto.push(target);
    },
  };
}

function gameRenderer(fake: ReturnType<typeof fakeRenderer>): GameRenderer {
  const g = Object.create(GameRenderer.prototype) as GameRenderer;
  Object.assign(g, { renderer: fake, scene: new THREE.Scene(), pixelRatioCap: 2, updateView: () => undefined });
  return g;
}

describe('render target after a frame stops halfway', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('releaseTarget binds the screen only when something else is bound', () => {
    const fake = fakeRenderer({ left: 0 });
    expect(releaseTarget(fake as never)).toBe(false);
    fake.setRenderTarget(fake.shadowMap);
    expect(releaseTarget(fake as never)).toBe(true);
    expect(fake.getRenderTarget()).toBeNull();
  });

  it('the frame after a stopped shadow pass draws to the screen', () => {
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    const fake = fakeRenderer({ left: 1 });
    const g = gameRenderer(fake);
    const camera = new THREE.PerspectiveCamera();
    expect(() => g.render(camera)).toThrow('shadow pass');
    // three left the shadow map bound, as in the play test.
    expect(fake.getRenderTarget()).toBe(fake.shadowMap);
    g.render(camera);
    g.render(camera);
    expect(fake.drawnInto).toEqual([null, null]);
    expect(fake.getRenderTarget()).toBeNull();
  });
});
