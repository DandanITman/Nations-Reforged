// The pilgrims of the Khmer Temple Mountain (render/buildings/Pilgrims.ts): seen in a capital, on the paving and the
// steps, more of them with every courtyard, and gone while there is danger.

import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLAYER_COLORS } from '../../src/data/players';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { Townspeople } from '../../src/render/buildings/townspeople';
import { setFootprint } from '../../src/sim/cities/footprint';
import { GRANARY } from '../../src/sim/nations/western';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addBuilding, addCity, flat } from '../sim/fortsHelpers';

interface Seen { x: number; y: number; z: number; role: string; seed: number }

function setup(courts: 0 | 1 | 2 = 0) {
  const world = new World(flat(400), {
    seed: 3, players: (['khmer', 'rome'] as const).map((nation, id) => ({ id, name: 'P' + id, nation, color: PLAYER_COLORS[id]!, isHuman: true })),
  });
  const city = addCity(world, 0, 200, 165, 0, false);
  const temple = addBuilding(world, 'temple', 0, city.id, 200, 200, 0);
  temple.service = 'kh_temple';
  const put = (type: 'barracks' | 'stable', x: number, z: number, rot: number, service: string): Building => {
    const b = addBuilding(world, type, 0, city.id, x, z, rot);
    b.annexOf = temple.id;
    b.service = service;
    return b;
  };
  if (courts > 0) put('barracks', 200 + 4.5 + 2.65 + 4.5, 200, -Math.PI / 2, 'kh_guard');
  if (courts > 1) put('stable', 200 - 4.5 - 2.65 - 4.5, 200, Math.PI / 2, 'kh_elephant');
  const scene = new THREE.Scene();
  const renderer = new BuildingRenderer(scene, world);
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 400);
  cam.position.set(200, 45, 240);
  cam.lookAt(200, 0, 198);
  const add = vi.spyOn(Townspeople.prototype, 'add');
  const ground = world.groundY(200, 200);
  for (const b of world.buildings) setFootprint(world, b, true);
  let now = 100;
  /** One frame `dt` seconds on. Heights are over the ground. */
  const draw = (dt = 0.5): Seen[] => {
    add.mockClear();
    now += dt;
    renderer.sync(1 + (now - world.time) * 20, dt, cam, 0);
    return add.mock.calls.map(([x, y, z, , , , seed, role]) => ({ x, y: y - ground, z, seed, role }));
  };
  // Ways are planned one a frame.
  for (let i = 0; i < 8; i++) draw();
  return { world, city, temple, renderer, draw, time: () => now };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('pilgrims of the Temple Mountain', () => {
  it('come from the town to a temple without courtyards, climb it and pray', () => {
    const { renderer, city, draw } = setup();
    expect(city.capital).toBe(true);
    let top = 0;
    let far = 0;
    let prayed = false;
    for (let i = 0; i < 300; i++) for (const p of draw()) {
      top = Math.max(top, p.y);
      far = Math.max(far, 200 - p.z);
      prayed ||= p.role === 'pray' && Math.abs(p.y - 2.92) < 0.05;
    }
    expect(top).toBeCloseTo(2.94, 1);
    expect(prayed).toBe(true);
    // Out of the Town Hall's door, 35 m behind the temple.
    expect(far).toBeGreaterThan(20);
    renderer.dispose();
  });

  it('walk through the causeway to a courtyard, on its paving, and nobody jumps', () => {
    const { renderer, draw } = setup(1);
    let inside = 0;
    const last = new Map<number, Seen>();
    for (let i = 0; i < 900; i++) {
      const seen = draw(0.1);
      for (const p of seen) {
        const before = last.get(p.seed);
        if (before) expect(Math.hypot(p.x - before.x, p.y - before.y, p.z - before.z)).toBeLessThan(0.3);
        // On the walk between the two pads.
        if (p.x < 204.6 || p.x > 207 || Math.abs(p.z - 200) > 2) continue;
        inside++;
        expect(p.y).toBeCloseTo(0.122, 1);
        expect(Math.abs(p.z - 200)).toBeLessThan(1.1);
      }
      last.clear();
      for (const p of seen) last.set(p.seed, p);
    }
    expect(inside).toBeGreaterThan(50);
    renderer.dispose();
  });

  it('are more with more courtyards', () => {
    const mean = (courts: 0 | 1 | 2) => {
      const t = setup(courts);
      let n = 0;
      for (let i = 0; i < 200; i++) n += t.draw().length;
      t.renderer.dispose();
      return n / 200;
    };
    const none = mean(0), one = mean(1), two = mean(2);
    expect(none).toBeGreaterThan(1);
    expect(one).toBeGreaterThan(none + 1);
    expect(two).toBeGreaterThan(one + 1);
    expect(two).toBeLessThan(20);
  });

  it('fetch rice from a farm at work to the granary, there as its food counts', () => {
    const { world, city, temple, renderer, draw, time } = setup();
    const farm = addBuilding(world, 'farm', 0, city.id, 225, 215);
    const sacks = (n = 200) => {
      const out: { t: number; x: number; z: number }[] = [];
      for (let i = 0; i < n; i++) for (const p of draw(0.2)) if (p.role === 'sack') out.push({ t: time(), x: p.x, z: p.z });
      return out;
    };
    farm.workers = [999];
    expect(sacks()).toHaveLength(0);
    temple.additions = ['kh_grain'];
    farm.workers = [];
    expect(sacks()).toHaveLength(0);
    farm.workers = [999];
    const seen = sacks(400);
    expect(Math.max(...seen.map((p) => p.x))).toBeGreaterThan(215);
    // The last step of each load is at the granary's door, as the sim shows the food.
    const door = seen.filter((p) => Math.hypot(p.x - 200 - GRANARY.x, p.z - 200 - GRANARY.z) < 0.4);
    expect(door.length).toBeGreaterThan(2);
    for (const p of door) {
      const late = (p.t + temple.id * 7) % GRANARY.every;
      expect(Math.min(late, GRANARY.every - late)).toBeLessThan(1);
    }
    farm.state = 'razed';
    draw(4);
    expect(sacks()).toHaveLength(0);
    renderer.dispose();
  });

  it('stay away while the bell rings, the temple burns or enemies are near', () => {
    const { world, city, temple, renderer, draw, time } = setup(1);
    expect(draw().length).toBeGreaterThan(0);
    city.bell = true;
    expect(draw()).toHaveLength(0);
    city.bell = false;
    expect(draw().length).toBeGreaterThan(0);
    temple.hitAt = time();
    expect(draw(1)).toHaveLength(0);
    expect(draw(9).length).toBeGreaterThan(0);
    world.spawnSquad(1, 'ro_hastatus', { x: 225, z: 215 }, 0);
    expect(draw(5)).toHaveLength(0);
    renderer.dispose();
  });
});
