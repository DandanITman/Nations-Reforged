// Trade road looks (TECH 33, trade roads): the ribbon drapes the ground along the path, grows from a faint
// 2 m trail to a solid 4 m road with darker ruts, has soft side edges, and RoadView rebuilds a road's mesh
// only when its sim version changes, fades a removed route's road and drops it once gone. The minimap
// draws only the explored parts. Runs three.js without a GPU.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ROAD } from '../../src/data/roads';
import { buildRoadGeometry, RoadView } from '../../src/render/territory/roads';
import { newRoad, retireRoad, roadLength, roadSetOff, roadTrip, stepRoads, type TradeRoad } from '../../src/sim/economy/roads';
import { econOf } from '../../src/sim/economy/state';
import { surfaceAt } from '../../src/sim/map/heightfield';
import type { MapData } from '../../src/sim/map/types';
import { World } from '../../src/sim/World';
import { drawRoadLines } from '../../src/ui/minimapRoads';
import { flatMap, PLAYERS } from '../sim/helpers';

function hillMap(): MapData {
  const map = flatMap(400);
  for (let i = 0; i < map.heights.length; i++) {
    const x = (i % map.hw) * map.heightRes;
    const z = Math.floor(i / map.hw) * map.heightRes;
    map.heights[i] = 6 + Math.sin(x * 0.05) * 1.5 + Math.cos(z * 0.04) * 1.2;
  }
  return map;
}

const PATH = [
  { x: 100, z: 100 },
  { x: 160, z: 120 },
  { x: 200, z: 200 },
];

/** Largest distance of any vertex from the path's polyline (the half width at corners included). */
function maxReach(g: THREE.BufferGeometry): number {
  const p = g.getAttribute('position');
  let best = 0;
  for (let v = 0; v < p.count; v++) {
    const x = p.getX(v);
    const z = p.getZ(v);
    let d = Infinity;
    for (let i = 0; i + 1 < PATH.length; i++) {
      const a = PATH[i]!;
      const b = PATH[i + 1]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
      d = Math.min(d, Math.hypot(x - a.x - dx * t, z - a.z - dz * t));
    }
    best = Math.max(best, d);
  }
  return best;
}

function roadWorld(): { world: World; road: TradeRoad } {
  const world = new World(hillMap(), { players: PLAYERS, seed: 3 });
  const road = newRoad(5, 0, 0, 1);
  road.points = PATH;
  econOf(world).roads.push(road);
  return { world, road };
}

describe('trade road mesh', () => {
  it('drapes a ribbon on the ground along the path, wider and more solid as it wears', () => {
    const map = hillMap();
    const trail = buildRoadGeometry(map, PATH, 0)!;
    const full = buildRoadGeometry(map, PATH, 1)!;
    expect(trail).not.toBeNull();
    const pos = trail.getAttribute('position');
    // Rows at most ROAD.maxSeg apart: the path is about 152 m long, 11 columns per row.
    expect(pos.count % 11).toBe(0);
    expect(pos.count / 11).toBeGreaterThanOrEqual(Math.ceil(152 / ROAD.maxSeg));
    for (let v = 0; v < pos.count; v++) expect(pos.getY(v)).toBeCloseTo(surfaceAt(map, pos.getX(v), pos.getZ(v)), 5);
    // Width: about 2 m for a trail, 4 m for a full road (corners reach a little further).
    expect(maxReach(trail)).toBeGreaterThan(ROAD.trailWidth / 2 - 0.01);
    expect(maxReach(trail)).toBeLessThan(ROAD.trailWidth);
    expect(maxReach(full)).toBeGreaterThan(ROAD.fullWidth / 2 - 0.01);
    expect(maxReach(full)).toBeLessThan(ROAD.fullWidth);
    // Soft edges (alpha 0 at both sides), a fainter trail, darker ruts on a full road.
    const ct = trail.getAttribute('color');
    const cf = full.getAttribute('color');
    expect(ct.itemSize).toBe(4);
    const row = 11 * 10;
    expect(ct.getW(row)).toBe(0);
    expect(ct.getW(row + 10)).toBe(0);
    expect(ct.getW(row + 5)).toBeCloseTo(ROAD.trailAlpha, 5);
    expect(cf.getW(row + 5)).toBeCloseTo(ROAD.fullAlpha, 5);
    expect(cf.getX(row + 3)).toBeLessThan(cf.getX(row + 5));
    expect(ct.getX(row + 3)).toBeCloseTo(ct.getX(row + 5), 5);
    // Soft ends at the doors.
    expect(ct.getW(5)).toBe(0);
    // The ribbon faces up (its front faces are the ones drawn from the camera above).
    const nor = trail.getAttribute('normal');
    for (let v = 0; v < nor.count; v++) expect(nor.getY(v)).toBeGreaterThan(0.5);
    expect(trail.getAttribute('aSide').itemSize).toBe(2);
    // Meters along the road, for laying: 0 at the start, the full length at the end.
    const arc = trail.getAttribute('aArc');
    expect(arc.getX(0)).toBe(0);
    expect(arc.getX(arc.count - 1)).toBeCloseTo(roadLength({ ...newRoad(0, 0, 0, 0), points: PATH }), 3);
    expect(buildRoadGeometry(map, [PATH[0]!], 1)).toBeNull();
  });

  it('RoadView builds a mesh once a caravan starts, rebuilds on wear steps only, fades and drops removed roads', () => {
    const { world, road } = roadWorld();
    const scene = new THREE.Scene();
    const view = new RoadView(scene, scene, world);
    view.update(0);
    expect(view.count).toBe(0);
    roadSetOff(road, PATH);
    view.update(0);
    expect(view.count).toBe(1);
    expect(view.builds).toBe(1);
    const mesh = view.meshOf(road)!;
    const mat = mesh.material as THREE.MeshLambertMaterial;
    // Laying: the shader shows the laid lengths from each end until the first trip is done.
    const laid = (): THREE.Vector3 => {
      const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '#include <begin_vertex>', fragmentShader: '#include <color_fragment>' };
      mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
      return shader.uniforms.uLaid!.value as THREE.Vector3;
    };
    expect(laid().x).toBe(0);
    road.laidA = 30;
    view.update(0);
    expect(laid().x).toBe(30);
    expect(laid().z).toBeCloseTo(roadLength(road), 5);
    expect(view.builds).toBe(1);
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.polygonOffset).toBe(true);
    expect(mat.vertexColors).toBe(true);
    expect(mesh.receiveShadow).toBe(true);
    view.update(0.5);
    view.update(1);
    expect(view.builds).toBe(1);
    roadTrip(road, PATH);
    view.update(0);
    expect(view.builds).toBe(2);
    expect(laid().x).toBeGreaterThan(1000);

    const st = econOf(world);
    retireRoad(st, road);
    stepRoads(st, ROAD.fadeS / 4);
    view.update(0);
    expect(view.builds).toBe(2);
    expect(mat.opacity).toBeCloseTo(0.75, 5);
    stepRoads(st, ROAD.fadeS);
    view.update(0);
    expect(view.count).toBe(0);
    expect(mesh.parent).toBeNull();
    view.dispose();
  });
});

describe('minimap road lines', () => {
  it('draws only the laid segments the viewer has explored', () => {
    const { world, road } = roadWorld();
    roadSetOff(road, PATH);
    Object.assign(world.vision, { explored: (_p: number, x: number) => x < 180 });
    const calls: string[] = [];
    const ctx = {
      save: () => {},
      restore: () => {},
      setTransform: () => {},
      beginPath: () => {},
      stroke: () => calls.push('stroke'),
      moveTo: () => calls.push('move'),
      lineTo: () => calls.push('line'),
    } as unknown as CanvasRenderingContext2D;
    // Nothing is laid yet when the caravan sets off.
    expect(drawRoadLines(ctx, world, 0, (v) => v, 1)).toBe(0);
    road.laidA = roadLength(road);
    expect(drawRoadLines(ctx, world, 0, (v) => v, 1)).toBe(1);
    expect(calls).toEqual(['stroke', 'move', 'line', 'stroke']);
    expect(drawRoadLines(ctx, world, -1, (v) => v, 1)).toBe(2);
  });
});
