// Visual trajectories start at the model's actual firing openings. Combat keeps its original
// target, hit roll and arrival time, so changing a model cannot change a saved match's outcome.
import { combatStateOf, type Flight } from '../../sim/combat/state';
import { GRAVITY } from '../../sim/combat/constants';
import type { Projectile } from '../../sim/types';
import { SIM_DT, type World } from '../../sim/World';
import { shownBuilding } from '../buildings/looks';
import { ARROW_LEN, BOLT_LEN } from './arrowMesh';
import type { StreakLayer } from './StreakLayer';

interface Release {
  flight: Flight;
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  dirX: number;
  dirZ: number;
}

const releases = new WeakMap<Projectile, Release>();
const flights = new WeakMap<Projectile, Flight>();
export interface ArrowPose { x: number; y: number; z: number; vx: number; vy: number; vz: number }

/** Select the nearest opening that faces the shot, using the same instance transform as the mesh. */
export function updateStructureArrows(world: World): void {
  for (const f of combatStateOf(world).flights) {
    const p = f.proj;
    if (p.building < 0) continue;
    if (!flights.has(p)) flights.set(p, f);
    if (p.kind !== 'arrow' || releases.has(p)) continue;
    const b = world.getBuilding(p.building);
    if (!b || (b.type !== 'tower' && !b.type.endsWith('_fort') && b.type !== 'royal_keep' && b.type !== 'castra')) continue;
    const shown = shownBuilding(world, b.id);
    if (!shown?.model) continue;
    const ports = shown.model.arrowPorts;
    if (!ports?.length) continue;
    const tx = f.x0 + f.vx0 * f.T, tz = f.z0 + f.vz0 * f.T;
    const c = Math.cos(b.rot), s = Math.sin(b.rot);
    let best = Infinity;
    let hasFacing = false;
    let release: Release | null = null;
    for (let i = 0; i < ports.length; i += 5) {
      const lx = ports[i]!, ly = ports[i + 1]!, lz = ports[i + 2]!;
      const lnx = ports[i + 3]!, lnz = ports[i + 4]!;
      let x: number, y: number, z: number, nx: number, nz: number;
      if ('mat' in shown) {
        const m = shown.mat;
        x = m[0]! * lx + m[8]! * lz + m[12]!;
        y = m[1]! * lx + m[5]! * ly + m[9]! * lz + m[13]!;
        z = m[2]! * lx + m[10]! * lz + m[14]!;
        const sx2 = m[0]! ** 2 + m[2]! ** 2, sz2 = m[8]! ** 2 + m[10]! ** 2;
        nx = m[0]! * lnx / sx2 + m[8]! * lnz / sz2;
        nz = m[2]! * lnx / sx2 + m[10]! * lnz / sz2;
      } else {
        const kx = b.w / shown.model.w, kz = b.d / shown.model.d;
        x = b.x + c * lx * kx + s * lz * kz;
        y = shown.y + ly;
        z = b.z - s * lx * kx + c * lz * kz;
        nx = c * lnx / kx + s * lnz / kz;
        nz = -s * lnx / kx + c * lnz / kz;
      }
      const dx = tx - x, dz = tz - z;
      const d = Math.hypot(dx, dz);
      const facing = (dx * nx + dz * nz) / Math.max(1e-6, d * Math.hypot(nx, nz));
      // A very close miss can end inside the building. Still use a real opening in that case.
      const faces = facing > 0.05;
      if (hasFacing && !faces) continue;
      const score = d * d + 100 * (1 - facing) - y * 0.01;
      if (hasFacing === faces && score >= best) continue;
      best = score;
      hasFacing = faces;
      release = {
        flight: f, x, y, z, dx: x - f.x0, dy: y - f.y0, dz: z - f.z0,
        dirX: d > 1e-6 ? dx / d : 0, dirZ: d > 1e-6 ? dz / d : 0,
      };
    }
    if (release) releases.set(p, release);
  }
}

/** Limit the wake to the visible part of the flight, starting at the firing port. */
export function shotAge(p: Projectile, alpha: number): number {
  const flight = flights.get(p);
  return flight ? Math.max(0, flight.t - (1 - alpha) * SIM_DT) : Infinity;
}

/**
 * Keep a dark arrowhead and a short, feather-coloured wake visible at battle zoom.
 * Returns the mesh scale. The wake ends at the fletching and uses normal blending
 * so it reads as movement rather than a glowing musket tracer.
 */
export function shaftWake(
  trails: StreakLayer, p: Projectile, alpha: number, distance: number,
  x: number, y: number, z: number, vx: number, vy: number, vz: number, speed: number,
): number {
  const bolt = p.kind === 'bolt';
  const scale = Math.max(1, Math.min(bolt ? 2.2 : 3.6, distance / (bolt ? 72 : 48)));
  const nock = (bolt ? BOLT_LEN : ARROW_LEN) * scale / speed;
  const tail = Math.min(shotAge(p, alpha), bolt ? 0.18 : 0.26, nock + distance * 0.085 / speed);
  if (tail <= nock || p.fire) return scale;
  const w = Math.min(0.6, distance * (bolt ? 0.0035 : 0.0028));
  const tx = x - vx * tail, ty = y - vy * tail - 0.5 * GRAVITY * tail * tail, tz = z - vz * tail;
  const hx = x - vx * nock, hy = y - vy * nock, hz = z - vz * nock;
  // The dark edge keeps the pale centre visible over stone and sand.
  trails.push(tx, ty, tz, w * 0.5, hx, hy, hz, w * 1.65, 0.035, 0.02, 0.01, 0.65);
  trails.push(tx, ty, tz, w * 0.25, hx, hy, hz, w, 1, 0.92, 0.69, 0.95);
  return scale;
}

/** The release effect uses exactly the same opening as the arrow. */
export function structureArrowRelease(world: World, id: number): Readonly<Pick<Release, 'x' | 'y' | 'z' | 'dirX' | 'dirZ'>> | undefined {
  const p = world.projectiles.find((shot) => shot.id === id);
  return p ? releases.get(p) : undefined;
}

/** Smooth ballistic correction: full offset at release, zero at the unchanged impact time. */
export function structureArrowPose(p: Projectile, alpha: number, out: ArrowPose): boolean {
  const release = releases.get(p);
  if (!release) return false;
  const f = release.flight;
  const t = Math.max(0, f.t - (1 - alpha) * SIM_DT);
  const remaining = Math.max(0, 1 - t / f.T);
  out.x = f.x0 + f.vx0 * t + release.dx * remaining;
  out.y = f.y0 + f.vy0 * t - 0.5 * GRAVITY * t * t + release.dy * remaining;
  out.z = f.z0 + f.vz0 * t + release.dz * remaining;
  out.vx = f.vx0 - release.dx / f.T;
  out.vy = f.vy0 - GRAVITY * t - release.dy / f.T;
  out.vz = f.vz0 - release.dz / f.T;
  return true;
}
