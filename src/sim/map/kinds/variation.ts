// Rotate the whole validated battlefield, including navigation and flood vertices. Quarter turns
// retain exact grid cells and clearances; rotating only the picture would break the played map.

import type { MapGenInfo } from '../info';
import type { MapData } from '../types';
import { NavGrid } from '../../nav/NavGrid';

interface Point { x: number; z: number }

/** Apply a seeded orientation after generation. All distances and starting resource parity survive. */
export function orientMap(map: MapData, info: MapGenInfo, turns: number): void {
  for (let turn = 0; turn < turns; turn++) {
    const width = map.width;
    const hw = map.hw;
    const hd = map.hd;
    const seen = new Set<object>();
    const point = (p: Point): void => {
      if (seen.has(p)) return;
      seen.add(p);
      const x = p.x;
      p.x = p.z;
      p.z = width - x;
    };
    const direction = (p: { ax: number; az: number }): void => {
      const x = p.ax;
      p.ax = p.az;
      p.az = -x;
    };
    const yaw = (p: { rot: number }): void => { p.rot += Math.PI / 2; };
    const vertex = (i: number): number => (hw - 1 - i % hw) * hd + Math.floor(i / hw);
    const heights = new Float32Array(map.heights.length);
    const kinds = new Uint8Array(map.kinds.length);
    for (let i = 0; i < heights.length; i++) {
      const j = vertex(i);
      heights[j] = map.heights[i]!;
      kinds[j] = map.kinds[i]!;
    }
    map.heights = heights;
    map.kinds = kinds;
    map.hw = hd;
    map.hd = hw;
    map.width = map.depth;
    map.depth = width;

    for (const p of [...map.starts, ...map.deposits, ...map.regions, ...map.rares]) point(p);
    for (const p of [...map.trees, ...map.rocks, ...map.sites]) { point(p); yaw(p); }
    for (const b of map.bridges) {
      const a = { x: b.x1, z: b.z1 };
      const c = { x: b.x2, z: b.z2 };
      point(a); point(c);
      b.x1 = a.x; b.z1 = a.z; b.x2 = c.x; b.z2 = c.z;
    }
    if (map.flood !== null) {
      const dam = { x: map.flood.damX, z: map.flood.damZ };
      point(dam);
      map.flood.damX = dam.x;
      map.flood.damZ = dam.z;
      map.flood.damRot += Math.PI / 2;
      map.flood.vertices = map.flood.vertices.map(vertex);
    }

    for (const river of new Set([info.river, ...info.rivers])) {
      for (let i = 0; i < river.xs.length; i++) {
        const x = river.xs[i]!;
        river.xs[i] = river.zs[i]!;
        river.zs[i] = width - x;
      }
    }
    for (const p of [...info.crossings, ...info.cities]) point(p);
    for (const p of info.starts) {
      point(p); yaw(p); point(p.woodcutter);
      if (p.pond !== null) point(p.pond);
    }
    for (const p of info.passes) {
      point(p); direction(p);
      const fort = { x: p.fortX, z: p.fortZ };
      point(fort);
      p.fortX = fort.x; p.fortZ = fort.z;
    }
    if (info.island !== null) {
      point(info.island);
      info.island.fords.forEach(point);
    }
    if (info.hub !== null) {
      point(info.hub);
      for (const p of info.hub.ramps) { point(p); direction(p); }
    }
    if (info.basin !== null) {
      point(info.basin);
      info.basin.entrances = info.basin.entrances.map((a) => a + Math.PI / 2);
    }

    const old = map.nav;
    const nav = new NavGrid(old.rows, old.cols, old.cell);
    for (let z = 0; z < old.rows; z++) {
      for (let x = 0; x < old.cols; x++) nav.speed[(old.cols - 1 - x) * old.rows + z] = old.speed[z * old.cols + x]!;
    }
    map.nav = nav;
  }
  map.nav.prepareLandmarks();
}
