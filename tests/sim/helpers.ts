// Shared fixtures for sim tests.

import type { PlayerInfo } from '../../src/data/players';
import { NavGrid } from '../../src/sim/nav/NavGrid';
import { TerrainKind, type MapData } from '../../src/sim/map/types';
import type { Squad } from '../../src/sim/types';

export const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
];

/** Flat, all-grass map of `size` meters with a walkable nav grid (2 m cells) and a blocked rim. */
export function flatMap(size = 200): MapData {
  const res = 4;
  const hw = size / res + 1;
  const nav = new NavGrid(size / 2, size / 2, 2);
  for (let cz = 0; cz < nav.rows; cz++) {
    for (let cx = 0; cx < nav.cols; cx++) {
      if (cx < 2 || cz < 2 || cx >= nav.cols - 2 || cz >= nav.rows - 2) nav.setCell(cx, cz, 0);
    }
  }
  return {
    seed: 0,
    width: size,
    depth: size,
    heightRes: res,
    hw,
    hd: hw,
    heights: new Float32Array(hw * hw).fill(5),
    kinds: new Uint8Array(hw * hw).fill(TerrainKind.Grass),
    waterLevel: 0,
    trees: [],
    rocks: [],
    bridges: [],
    deposits: [],
    regions: [],
    starts: [
      { x: size * 0.25, z: size * 0.75, radius: 20 },
      { x: size * 0.75, z: size * 0.25, radius: 20 },
    ],
    kind: 'nileValley',
    sites: [],
    flood: null,
    rares: [],
    nav,
  };
}

/** World position of a soldier's slot for the squad's current layout. */
export function slotWorld(sq: Squad, offsets: { x: number; z: number }[], slot: number): { x: number; z: number } {
  const o = offsets[slot]!;
  const c = Math.cos(sq.facing);
  const s = Math.sin(sq.facing);
  return { x: sq.anchor.x + o.x * c + o.z * s, z: sq.anchor.z - o.x * s + o.z * c };
}

/** Absolute shortest angle between two facings. */
export function angleGap(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}
