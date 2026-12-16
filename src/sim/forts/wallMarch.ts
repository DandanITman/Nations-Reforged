// Great Wall movement follows the ordered, funded sections including gatehouses and beacon
// towers. In particular it must not interpolate across a U-shaped wall or a breach.
import type { Vec2 } from '../../core/math';
import type { Building } from '../types';
import type { World } from '../World';
import { greatWallOf } from './greatWall';

export interface WallMarch {
  path: Building[];
  arc: number[];
  distance: number;
  link: number;
  x: number;
  z: number;
  piece: Building;
  underfoot: Building[];
  entry: Vec2;
  exit: Vec2;
}

export function intact(world: World, pieces: Building[], from: number, to: number, owner: number): boolean {
  for (let i = Math.min(from, to); i <= Math.max(from, to); i++) {
    const piece = pieces[i];
    if (!piece || piece.state !== 'done' || piece.owner !== owner || world.getBuilding(piece.id) !== piece) return false;
  }
  return true;
}

export function wallMarch(world: World, start: Building, end: Building): WallMarch | null {
  const chain = greatWallOf(world, start.owner)?.pieces;
  const first = start.fort?.greatWall;
  const last = end.fort?.greatWall;
  if (!chain || first === undefined || last === undefined || first === last || chain[first] !== start ||
      chain[last] !== end || !intact(world, chain, first, last, start.owner)) return null;
  const path = chain.slice(Math.min(first, last), Math.max(first, last) + 1);
  if (first > last) path.reverse();
  const arc = [0];
  let distance = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!;
    distance += Math.hypot(b.x - a.x, b.z - a.z);
    arc.push(distance);
  }
  const tangent = (i: number) => {
    const a = path[i]!, b = path[i + 1]!, length = arc[i + 1]! - arc[i]!;
    return { x: (b.x - a.x) / length, z: (b.z - a.z) / length };
  };
  return { path, arc, distance, link: 0, x: start.x, z: start.z, piece: start, underfoot: [],
    entry: tangent(0), exit: tangent(path.length - 2) };
}

export function alongMarch(route: WallMarch, fraction: number): void {
  const distance = route.distance * fraction;
  while (route.link < route.path.length - 2 && route.arc[route.link + 1]! < distance) route.link++;
  const k = route.link;
  const t = (distance - route.arc[k]!) / (route.arc[k + 1]! - route.arc[k]!);
  const a = route.path[k]!, b = route.path[k + 1]!;
  route.x = a.x + (b.x - a.x) * t;
  route.z = a.z + (b.z - a.z) * t;
  route.piece = t < 0.5 ? a : b;
}

/** Carry each soldier's rank and file along the polyline. At corners the front rank
 * turns before the rear, instead of rotating the whole column across open ground. */
export function marchSoldier(route: WallMarch, index: number, u: number, fx: number, fz: number,
  tx: number, tz: number, out: Vec2): void {
  const { path, arc, entry, exit } = route;
  const from = path[0]!, to = path[path.length - 1]!;
  fx -= from.x; fz -= from.z;
  tx -= to.x; tz -= to.z;
  const distance = route.distance * u + (fx * entry.x + fz * entry.z) * (1 - u) + (tx * exit.x + tz * exit.z) * u;
  let link = route.link;
  while (link > 0 && arc[link]! > distance) link--;
  while (link < path.length - 2 && arc[link + 1]! < distance) link++;
  const a = path[link]!, b = path[link + 1]!;
  const length = arc[link + 1]! - arc[link]!;
  const at = distance - arc[link]!;
  const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
  const lane = (fz * entry.x - fx * entry.z) * (1 - u) + (tz * exit.x - tx * exit.z) * u;
  // Fan back out after passing through a beacon tower.
  const width = Math.min(1, a.type === 'tower' ? at / 2 : 1, b.type === 'tower' ? (length - at) / 2 : 1);
  out.x = a.x + dx * at - dz * lane * width;
  out.z = a.z + dz * at + dx * lane * width;
  route.underfoot[index] = at < length / 2 ? a : b;
}
