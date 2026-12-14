// Play-test round 9 (docs/feedback9-notes.md, gunpowder): every musket ball shows a flash and thick
// powder smoke, a volley leaves a bank of smoke hanging in front of the line for several seconds, and
// a rank's volley has a loud synthesised crack until a recorded file is added.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FALLBACK } from '../src/audio/samples';
import { SOUND_INDEX, SOUND_LIST, soundSeed } from '../src/audio/sounds';
import { Rng } from '../src/core/rng';
import { Debris } from '../src/render/effects/Debris';
import { Puffs } from '../src/render/effects/Puffs';
import { Recipes } from '../src/render/effects/recipes';
import { Sparks } from '../src/render/effects/Sparks';
import { World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

const FRAME = 1 / 60;

function step(p: Puffs, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / FRAME); i++) p.update(FRAME);
}

describe('musket smoke', () => {
  it('a field shot flashes and leaves smoke that lingers several seconds; a volley leaves a bank along the line', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 3 });
    const rng = new Rng(4);
    const smoke = new Puffs(2000, rng);
    const glow = new Puffs(200, rng);
    const recipes = new Recipes(world, smoke, glow, new Sparks(64), new Debris(new THREE.Scene(), 64, rng), rng);
    // One rank of 6 men 1 m apart along x, firing toward +z.
    for (let k = 0; k < 6; k++) recipes.musketShot(100 + k, 1.45, 100, 0, 1, true);
    // A flash and its glow a ball.
    expect(glow.count).toBe(12);
    expect(smoke.count).toBeGreaterThanOrEqual(6 * 6);
    step(glow, 0.5);
    expect(glow.count).toBe(0);
    // The bank still hangs 6 s on: at least 2 big puffs a ball.
    step(smoke, 6);
    expect(smoke.count).toBeGreaterThanOrEqual(12);
    step(smoke, 6);
    expect(smoke.count).toBe(0);
  });

  it('a tower loophole shot keeps the old small puff (no bank)', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 3 });
    const rng = new Rng(4);
    const smoke = new Puffs(2000, rng);
    const recipes = new Recipes(world, smoke, new Puffs(200, rng), new Sparks(64), new Debris(new THREE.Scene(), 64, rng), rng);
    recipes.musketShot(100, 6, 100, 0, 1);
    expect(smoke.count).toBe(4);
  });

  it('Effects draws every ball of a volley: flash and smoke for each', async () => {
    const g = globalThis as { document?: unknown };
    const had = 'document' in g;
    const saved = g.document;
    g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
    try {
      const { Effects } = await import('../src/render/effects/Effects');
      const world = new World(flatMap(240), { players: PLAYERS, seed: 5 });
      const effects = new Effects(new THREE.Scene(), world);
      const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 4000);
      camera.position.set(120, 60, 40);
      camera.lookAt(120, 0, 100);
      camera.updateMatrixWorld();
      const guns = world.spawnSquad(0, 'en_musketeer', { x: 120, z: 100 }, 0);
      effects.update(1, FRAME, camera, 0);
      const before = effects.liveParticles;
      for (let k = 0; k < 6; k++) {
        const so = guns.soldiers[k]!;
        world.events.push({ kind: 'shot', shooter: so.id, squad: guns.id, projectile: 900 + k, weapon: 'musket', x: so.pos.x, y: 1.45, z: so.pos.z }, 1);
      }
      effects.update(1, FRAME, camera, 0);
      // 2 glow and at least 6 smoke puffs a ball.
      expect(effects.liveParticles - before).toBeGreaterThanOrEqual(6 * 8);
      for (let i = 0; i < 360; i++) effects.update(1, FRAME, camera, 0);
      expect(effects.liveParticles).toBeGreaterThanOrEqual(12);
      effects.dispose();
    } finally {
      if (had) g.document = saved;
      else delete g.document;
    }
  });
});

describe('volley sound', () => {
  it('a gun volley without a recorded file plays the synthesised rank volley: loud, over a second long', () => {
    const i = SOUND_INDEX.musketVolley;
    const def = SOUND_LIST[i]!;
    expect(def.id).toBe('musketVolley');
    expect(def.gain).toBeGreaterThanOrEqual(SOUND_LIST[SOUND_INDEX.crack]!.gain);
    expect(def.ref).toBeGreaterThan(SOUND_LIST[SOUND_INDEX.crack]!.ref);
    expect(FALLBACK.includes(i)).toBe(true);
    for (let v = 0; v < def.variants; v++) {
      const data = def.render(44100, soundSeed(i, v));
      expect(data.length).toBeGreaterThan(44100 * 1.5);
      let peak = 0;
      let early = 0;
      for (let k = 0; k < data.length; k++) {
        const a = Math.abs(data[k]!);
        if (!Number.isFinite(a)) throw new Error('not finite');
        peak = Math.max(peak, a);
        if (k < 44100 * 0.3) early = Math.max(early, a);
      }
      expect(peak).toBeCloseTo(0.9, 2);
      // The cracks come first.
      expect(early).toBeCloseTo(peak, 2);
    }
  });
});
