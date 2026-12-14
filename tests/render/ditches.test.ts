// Castle ditch looks (TECH 33.x, play-test rounds 3 and 4): a piece is a trench draped on the ground (spoil
// bank proud of it, a dark floor, round ends), a site is shallow and grows its bank with progress, a moat
// carries a water strip, a filled piece is a low patch of earth; a city's pieces chain into one smooth
// trench (closed round the ring, broken at a causeway) that does not follow the nav grid's steps;
// DitchView merges every piece into one mesh and rebuilds it only when a piece's look changes, and hides
// enemy ditches the viewer has not seen. Runs three.js without a GPU.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildDitchGeometry, chainsOf, DitchView, type DitchLook } from '../../src/render/forts/ditches';
import { surfaceAt } from '../../src/sim/map/heightfield';
import { structureDefaults } from '../../src/sim/structures';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

const piece = (over: Partial<DitchLook> = {}): DitchLook => ({ x: 100, z: 100, rot: 0.4, w: 9, d: 4, dig: 1, water: 0, filled: false, ...over });

/** Largest lift above the ground and the colours of a geometry's vertices. */
function lifts(g: THREE.BufferGeometry): { max: number; min: number } {
  const map = flatMap(300);
  const p = g.getAttribute('position');
  let max = -Infinity;
  let min = Infinity;
  for (let v = 0; v < p.count; v++) {
    const l = p.getY(v) - surfaceAt(map, p.getX(v), p.getZ(v));
    max = Math.max(max, l);
    min = Math.min(min, l);
  }
  return { max, min };
}

/** Largest distance of a vertex from the piece's centre, along and across it. */
function reach(g: THREE.BufferGeometry, look: DitchLook): { along: number; across: number } {
  const p = g.getAttribute('position');
  const c = Math.cos(look.rot);
  const s = Math.sin(look.rot);
  let along = 0;
  let across = 0;
  for (let v = 0; v < p.count; v++) {
    const dx = p.getX(v) - look.x;
    const dz = p.getZ(v) - look.z;
    along = Math.max(along, Math.abs(dx * c - dz * s));
    across = Math.max(across, Math.abs(dx * s + dz * c));
  }
  return { along, across };
}

describe('ditch mesh', () => {
  it('drapes a trench on the ground: a low outer bank above it, the floor just on it, round ends, within the piece and its banks', () => {
    const map = flatMap(300);
    const look = piece();
    const g = buildDitchGeometry(map, [look]);
    const r = reach(g, look);
    // The round end caps reach a little past the piece's ends (the bank's foot), never far.
    expect(r.along).toBeGreaterThan(look.w / 2);
    expect(r.along).toBeLessThan(look.w / 2 + 2.5);
    expect(r.across).toBeLessThan(look.d / 2 + 2);
    expect(r.across).toBeGreaterThan(look.d / 2);
    const l = lifts(g);
    expect(l.min).toBeGreaterThan(0);
    expect(l.max).toBeGreaterThan(0.15);
    expect(g.getAttribute('normal')).toBeDefined();
    expect(g.getAttribute('color').itemSize).toBe(4);
    expect(g.getIndex()!.count % 3).toBe(0);
    // Floor darker than the lip; the edges fade out into the ground.
    const col = g.getAttribute('color');
    expect(col.getX(5)).toBeLessThan(col.getX(1));
    expect(col.getW(0)).toBe(0);
    expect(col.getW(5)).toBe(1);
  });

  it('a fresh site is shallow, a moat adds water, a filled piece is low loose earth', () => {
    const map = flatMap(300);
    const dug = buildDitchGeometry(map, [piece()]);
    const site = buildDitchGeometry(map, [piece({ dig: 0.1 })]);
    expect(lifts(site).max).toBeLessThan(lifts(dug).max);
    const moat = buildDitchGeometry(map, [piece({ water: 1 })]);
    expect(moat.getAttribute('position').count).toBeGreaterThan(dug.getAttribute('position').count);
    // The water strip: blue more than red.
    const col = moat.getAttribute('color');
    const last = col.count - 3;
    expect(col.getZ(last)).toBeGreaterThan(col.getX(last));
    const filled = buildDitchGeometry(map, [piece({ filled: true, water: 1 })]);
    expect(filled.getAttribute('position').count).toBe(dug.getAttribute('position').count);
    expect(lifts(filled).max).toBeLessThan(0.2);
    expect(buildDitchGeometry(map, []).getAttribute('position').count).toBe(0);
  });
});

/**
 * A square ring of 16 pieces round (150, 150), 20 m out, each side's pieces stepped in and out by 0.8 m
 * like nav cells, all of one city (group 3).
 */
function ring(): DitchLook[] {
  const out: DitchLook[] = [];
  for (const rot of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const nx = Math.sin(rot);
    const nz = Math.cos(rot);
    const tx = Math.cos(rot);
    const tz = -Math.sin(rot);
    [-15, -5, 5, 15].forEach((u, i) => {
      const v = 20 + (i % 2 === 0 ? 0.8 : -0.8);
      out.push(piece({ x: 150 + nx * v + tx * u, z: 150 + nz * v + tz * u, rot, w: 10, group: 3 }));
    });
  }
  return out;
}

describe('ditch trench', () => {
  it("chains a city's pieces into one closed trench, broken where a causeway leaves a gap", () => {
    const looks = ring();
    const whole = chainsOf(looks);
    expect(whole.length).toBe(1);
    expect(whole[0]!.closed).toBe(true);
    expect(whole[0]!.segs.length).toBe(16);
    const gap = chainsOf(looks.filter((_, i) => i !== 6));
    expect(gap.length).toBe(1);
    expect(gap[0]!.closed).toBe(false);
    // Touching pieces of different cities are two trenches, each with its own ends.
    const map = flatMap(300);
    const one = buildDitchGeometry(map, [piece({ group: 1 })]).getAttribute('position').count;
    const next = piece({ group: 2, x: 100 + 9 * Math.cos(0.4), z: 100 - 9 * Math.sin(0.4) });
    expect(buildDitchGeometry(map, [piece({ group: 1 }), next]).getAttribute('position').count).toBe(2 * one);
    expect(buildDitchGeometry(map, [piece({ group: 1 }), { ...next, group: 1 }]).getAttribute('position').count).toBeLessThan(2 * one);
  });

  it('runs a smooth centre line: no grid steps, corners rounded, close to every piece', () => {
    const map = flatMap(300);
    const looks = ring();
    const g = buildDitchGeometry(map, looks);
    const p = g.getAttribute('position');
    // A closed ring: rows of 12 columns, no caps; the middle of columns 5 and 6 is the centre line.
    expect(p.count % 12).toBe(0);
    const rows = p.count / 12;
    const cx: number[] = [];
    const cz: number[] = [];
    for (let r = 0; r < rows; r++) {
      cx.push((p.getX(r * 12 + 5) + p.getX(r * 12 + 6)) / 2);
      cz.push((p.getZ(r * 12 + 5) + p.getZ(r * 12 + 6)) / 2);
    }
    let maxTurn = 0;
    for (let r = 0; r < rows; r++) {
      const a = (r + rows - 1) % rows;
      const b = (r + 1) % rows;
      const d0 = Math.atan2(cz[r]! - cz[a]!, cx[r]! - cx[a]!);
      const d1 = Math.atan2(cz[b]! - cz[r]!, cx[b]! - cx[r]!);
      maxTurn = Math.max(maxTurn, Math.abs(Math.atan2(Math.sin(d1 - d0), Math.cos(d1 - d0))));
    }
    // The 0.8 m steps and the square's corners turn at most a few degrees per metre.
    expect(maxTurn).toBeLessThan((12 * Math.PI) / 180);
    for (const look of looks) {
      let best = Infinity;
      for (let r = 0; r < rows; r++) best = Math.min(best, Math.hypot(cx[r]! - look.x, cz[r]! - look.z));
      expect(best).toBeLessThan(1.5);
    }
    // Sides on straight stretches sit on the mean line (20 m out), not on the steps.
    let straight = 0;
    for (let r = 0; r < rows; r++) {
      const dx = Math.abs(cx[r]! - 150);
      const dz = Math.abs(cz[r]! - 150);
      if (Math.min(dx, dz) > 8) continue;
      expect(Math.abs(Math.max(dx, dz) - 20)).toBeLessThan(0.3);
      straight++;
    }
    expect(straight).toBeGreaterThan(40);
  });
});

function ditchOf(world: World, owner: number, x: number): Building {
  const b: Building = {
    id: world.newBuildingId(),
    type: 'ditch',
    owner,
    city: -1,
    x,
    z: 100,
    rot: 0,
    state: 'site',
    progress: 0,
    integrity: 30,
    maxIntegrity: 300,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults('ditch'),
  };
  b.fort = { ring: 1, layout: 'tight', era: 1, material: 'earth', buildTime: 15, paid: {}, weapon: null, height: 0 };
  world.addBuilding(b);
  return b;
}

describe('DitchView', () => {
  it('merges the pieces into one mesh, rebuilds only on a change of look, and hides unseen enemy ditches', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 2 });
    const scene = new THREE.Scene();
    const view = new DitchView(scene, scene, world);
    view.sync();
    expect(view.count).toBe(0);
    const a = ditchOf(world, 0, 80);
    ditchOf(world, 1, 140);
    view.sync();
    expect(view.count).toBe(2);
    expect(view.builds).toBe(2);
    view.sync();
    expect(view.builds).toBe(2);
    // A little progress (under a tenth) does not rebuild; a finished piece does.
    a.progress = 0.5;
    view.sync();
    expect(view.builds).toBe(2);
    a.state = 'done';
    a.progress = 15;
    view.sync();
    expect(view.builds).toBe(3);
    // Player 0's eyes: the enemy ditch never seen is not drawn.
    Object.assign(world.vision, { buildingSeen: () => false });
    view.viewer = 0;
    view.sync();
    expect(view.count).toBe(1);
    view.dispose();
  });
});
