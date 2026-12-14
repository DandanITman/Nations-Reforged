// Wooden bridges (docs/TECH.md section 10): plank deck, stringers, pile bents down to the riverbed and
// railings. All bridges merge into one vertex-coloured mesh (one draw call).

import * as THREE from 'three';
import { heightAt } from '../../sim/map/heightfield';
import type { Bridge, MapData } from '../../sim/map/types';
import { GeoBuilder, type V3 } from './geo';
import { rnd } from './noise';
import { WOOD } from './palette';

/** Plank pitch along the deck (m). */
const PLANK_PITCH = 0.46;
const PLANK_GAP = 0.05;
const PLANK_THICK = 0.12;
const STRINGER_HALF_H = 0.15;
const CAP_HALF_H = 0.13;
/** Pile bents (cap beam plus two posts) about this far apart (m). */
const BENT_SPACING = 5;
/** Rail posts about this far apart (m). */
const RAIL_SPACING = 2.4;
const RAIL_HEIGHT = 1.05;
/** Posts reach this far into the ground (m). */
const POST_FOOT = 0.6;

function addBridge(gb: GeoBuilder, map: MapData, br: Bridge, bi: number, seed: number): void {
  const dx = br.x2 - br.x1;
  const dz = br.z2 - br.z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.5 || br.width <= 0) return;
  const u: V3 = [dx / len, 0, dz / len];
  const v: V3 = [0, 1, 0];
  const w: V3 = [dz / len, 0, -dx / len];
  const half = br.width / 2;
  const top = br.deckY;
  const at = (s: number, lat: number, y: number): V3 => [br.x1 + u[0] * s + w[0] * lat, y, br.z1 + u[2] * s + w[2] * lat];
  const r = (k: number, ch: number): number => rnd(bi * 4096 + k, ch, seed);

  // Deck planks across the bridge, slightly uneven in length and tone.
  const deckLen = len + 0.4;
  const planks = Math.max(1, Math.round(deckLen / PLANK_PITCH));
  const pitch = deckLen / planks;
  for (let k = 0; k < planks; k++) {
    const s = -0.2 + pitch * (k + 0.5);
    let shade = 0.84 + 0.26 * r(k, 0);
    if (r(k, 1) < 0.12) shade *= 0.8;
    const overhang = 0.08 + 0.1 * r(k, 2);
    gb.box(at(s, (r(k, 3) - 0.5) * 0.08, top - PLANK_THICK / 2), u, v, w, (pitch - PLANK_GAP) / 2, PLANK_THICK / 2, half + overhang, WOOD.plank, shade);
  }

  // Stringers under the planks, full length.
  const stringerY = top - PLANK_THICK - STRINGER_HALF_H;
  for (const lat of [-half + 0.35, 0, half - 0.35]) {
    gb.box(at(len / 2, lat, stringerY), u, v, w, len / 2 + 0.25, STRINGER_HALF_H, 0.13, WOOD.beam);
  }

  // Pile bents: a cap beam under the stringers and two posts down into the ground or riverbed.
  const capTop = stringerY - STRINGER_HALF_H;
  const postTop = capTop - CAP_HALF_H * 2;
  const bents = Math.max(1, Math.ceil(len / BENT_SPACING));
  for (let k = 0; k <= bents; k++) {
    const s = 0.5 + ((len - 1) * k) / bents;
    gb.box(at(s, 0, capTop - CAP_HALF_H), u, v, w, 0.17, CAP_HALF_H, half + 0.25, WOOD.beam, 0.9);
    for (const lat of [-(half - 0.05), half - 0.05]) {
      const foot = at(s, lat, 0);
      const ground = heightAt(map, foot[0], foot[2]);
      const bottom = ground - POST_FOOT;
      if (ground >= postTop - 0.1) continue;
      gb.box(at(s, lat, (postTop + bottom) / 2), u, v, w, 0.16, (postTop - bottom) / 2, 0.16, WOOD.post, 0.9 + 0.15 * r(k * 2 + (lat > 0 ? 1 : 0), 4));
    }
  }

  // Railings: posts (taller at the ends), a top rail and a mid rail on each side.
  const posts = Math.max(2, Math.round(len / RAIL_SPACING));
  for (const sideSign of [-1, 1]) {
    const lat = sideSign * (half + 0.06);
    for (let k = 0; k <= posts; k++) {
      const end = k === 0 || k === posts;
      const h = end ? RAIL_HEIGHT + 0.25 : RAIL_HEIGHT;
      const rad = end ? 0.13 : 0.08;
      gb.box(at((len * k) / posts, lat, top + h / 2), u, v, w, rad, h / 2, rad, WOOD.post);
    }
    gb.box(at(len / 2, lat, top + RAIL_HEIGHT - 0.06), u, v, w, len / 2, 0.06, 0.06, WOOD.rail);
    gb.box(at(len / 2, lat, top + 0.55), u, v, w, len / 2, 0.045, 0.045, WOOD.rail, 0.9);
  }
}

/** Builds one mesh holding every bridge, or null when the map has none. */
export function buildBridges(map: MapData, material: THREE.Material): THREE.Mesh | null {
  if (map.bridges.length === 0) return null;
  const seed = Math.imul(map.seed, 0x510e527f) ^ 0x3c4d;
  const gb = new GeoBuilder();
  map.bridges.forEach((br, i) => addBridge(gb, map, br, i, seed));
  if (gb.vertexCount === 0) return null;
  const mesh = new THREE.Mesh(gb.build(), material);
  mesh.name = 'bridges';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
